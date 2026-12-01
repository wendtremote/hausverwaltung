// Reine Berechnungen ohne Oberfläche – alle Beträge intern in Cent.
import { inCent, heuteIso, isoAus } from './format.js';

export function indexe(daten) {
  const gruppe = new Map(daten.gruppen.map(g => [g.id, g]));
  const kostenart = new Map(daten.kostenarten.map(k => [k.id, k]));
  return { gruppe, kostenart };
}

/** Art (einnahme/ausgabe/neutral/forderung) einer Buchung */
export function artVon(buchung, idx) {
  const k = idx.kostenart.get(buchung.kostenartId);
  const g = k && idx.gruppe.get(k.gruppeId);
  return g ? g.art : 'neutral';
}

/**
 * Wirksame Art einer Buchung. Wie artVon, aber Buchungen mit Darlehensnehmer (personId) in einer
 * Einnahme- oder Ausgabengruppe gelten als Darlehen an diese Person (z. B. Heimkosten, Rückzahlung).
 */
export function wirkArt(buchung, idx) {
  const art = artVon(buchung, idx);
  if (buchung.personId && (art === 'ausgabe' || art === 'einnahme')) return 'forderung';
  return art;
}

/** Wirkung auf die offene Forderung gegenüber einer Person in Cent (+ = verliehen, − = zurückgezahlt) */
export function forderungsWirkung(buchung, idx) {
  const art = artVon(buchung, idx);
  const c = inCent(buchung.betrag);
  if (art === 'forderung') return c;
  if (buchung.personId && art === 'ausgabe') return c;
  if (buchung.personId && art === 'einnahme') return -c;
  return 0;
}

/**
 * Wirkung einer bezahlten Buchung auf den Stand ihres Kontos in Cent (+ = Geld kommt aufs Konto).
 * Einnahmen +, Ausgaben −, verliehenes Geld −, Umbuchungen: positiver Betrag = Geld geht ab, negativer = kommt an.
 */
export function kontoWirkung(buchung, idx) {
  const c = inCent(buchung.betrag);
  if (buchung.kassenzugang) return c;
  return artVon(buchung, idx) === 'einnahme' ? c : -c;
}

/** Kontostand laut App: Anfangsbestand + Wirkung aller bezahlten Buchungen bis einschließlich "bis" */
export function kontostand(daten, kontoId, { bis = '9999-12-31' } = {}) {
  const idx = indexe(daten);
  const konto = daten.konten.find(k => k.id === kontoId) || {};
  let cent = inCent(konto.anfangsbestand || 0);
  let anzahl = 0;
  for (const b of daten.buchungen) {
    if (b.kontoId !== kontoId || b.status !== 'bezahlt' || b.datum > bis) continue;
    if (konto.anfangsdatum && b.datum < konto.anfangsdatum) continue;
    cent += kontoWirkung(b, idx); anzahl++;
  }
  return { cent, anzahl };
}

/** Zählt die Buchung in der gewählten Sicht? modus: 'ist' | 'prognose' */
export function zaehlt(buchung, modus) {
  return modus === 'prognose' ? true : buchung.status === 'bezahlt';
}

export function istUeberfaellig(buchung, heute = heuteIso()) {
  return buchung.status === 'geplant' && buchung.datum < heute;
}

/** Zeitraum bestimmen. art: 'monat' | 'jahrBisHeute' | 'jahr' */
export function zeitraum(art, jahr, heute = heuteIso()) {
  const hj = +heute.slice(0, 4);
  if (art === 'monat') {
    const m = hj === jahr ? +heute.slice(5, 7) : 12;
    return { von: isoAus(jahr, m, 1), bis: monatsEnde(jahr, m) };
  }
  if (art === 'jahrBisHeute') {
    const bis = hj === jahr ? heute : (jahr < hj ? `${jahr}-12-31` : `${jahr}-01-00`);
    return { von: `${jahr}-01-01`, bis };
  }
  return { von: `${jahr}-01-01`, bis: `${jahr}-12-31` };
}

export function monatsEnde(jahr, monat) {
  const tage = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  return isoAus(jahr, monat, tage);
}

/**
 * Ergebnis je Bereich und gesamt.
 * Umbuchungen (neutral) und Darlehen an Personen (forderung) zählen nicht im Ergebnis.
 */
export function ergebnisse(daten, { von, bis, modus = 'ist' }) {
  const idx = indexe(daten);
  const leer = () => ({ einnahmen: 0, ausgaben: 0, ergebnis: 0, neutral: 0, verliehen: 0, geplant: 0 });
  const je = {};
  for (const b of daten.bereiche) je[b.id] = leer();
  const gesamt = leer();
  for (const b of daten.buchungen) {
    if (b.datum < von || b.datum > bis) continue;
    if (!zaehlt(b, modus)) continue;
    const ziel = je[b.bereichId] || (je[b.bereichId] = leer());
    const c = inCent(b.betrag);
    const art = wirkArt(b, idx);
    for (const z of [ziel, gesamt]) {
      if (art === 'einnahme') z.einnahmen += c;
      else if (art === 'ausgabe') z.ausgaben += c;
      else if (art === 'forderung') z.verliehen += forderungsWirkung(b, idx);
      else z.neutral += c;
      if (b.status === 'geplant') z.geplant += c;
    }
  }
  for (const z of [...Object.values(je), gesamt]) z.ergebnis = z.einnahmen - z.ausgaben;
  return { je, gesamt };
}

/** Offene Forderungen aus Darlehen an Personen (alle Jahre bis "bis") */
export function forderungen(daten, { bis = '9999-12-31', modus = 'ist' } = {}) {
  const idx = indexe(daten);
  const salden = new Map();
  for (const b of daten.buchungen) {
    if (b.datum > bis || !zaehlt(b, modus)) continue;
    if (wirkArt(b, idx) !== 'forderung') continue;
    const k = idx.kostenart.get(b.kostenartId);
    const pid = b.personId || k?.personId || 'unbekannt';
    salden.set(pid, (salden.get(pid) || 0) + forderungsWirkung(b, idx));
  }
  const personen = new Map(daten.personen.map(p => [p.id, p]));
  const liste = [...salden.entries()].map(([pid, cent]) => ({
    personId: pid, name: personen.get(pid)?.name ?? 'Ohne Person', saldo: cent,
  }));
  for (const p of daten.personen) if (!salden.has(p.id)) liste.push({ personId: p.id, name: p.name, saldo: 0 });
  liste.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { liste, summe: liste.reduce((s, x) => s + x.saldo, 0) };
}

/**
 * Monatsmatrix eines Bereichs und Jahres.
 * Liefert Gruppen mit Zeilen (Kostenarten) und 12 Monatszellen + Summe, Summenzeilen und Ergebniszeilen.
 */
export function matrix(daten, bereichId, jahr, { heute = heuteIso(), modus = 'prognose', mitAusgeblendeten = false } = {}) {
  const idx = indexe(daten);
  const zelleLeer = () => ({ cent: 0, anzahl: 0, geplant: 0, bezahlt: 0, ueberfaellig: 0, kommentare: 0, buchungen: [] });
  const zeilen = new Map();
  const kas = daten.kostenarten.filter(k => k.bereichId === bereichId);
  const jahrPrefix = String(jahr);
  const benutzt = new Set();
  for (const b of daten.buchungen) {
    if (b.bereichId !== bereichId || !b.datum.startsWith(jahrPrefix)) continue;
    benutzt.add(b.kostenartId);
  }
  for (const k of kas) {
    if (k.ausgeblendet && !mitAusgeblendeten && !benutzt.has(k.id)) continue;
    zeilen.set(k.id, { kostenart: k, monate: Array.from({ length: 12 }, zelleLeer), summe: 0 });
  }
  for (const b of daten.buchungen) {
    if (b.bereichId !== bereichId || !b.datum.startsWith(jahrPrefix)) continue;
    const z = zeilen.get(b.kostenartId);
    if (!z) continue;
    const m = +b.datum.slice(5, 7) - 1;
    const zelle = z.monate[m];
    const c = inCent(b.betrag);
    zelle.anzahl++;
    zelle.buchungen.push(b);
    if (b.kommentar) zelle.kommentare++;
    if (b.status === 'geplant') {
      zelle.geplant++;
      if (b.datum < heute) zelle.ueberfaellig++;
    } else zelle.bezahlt++;
    if (zaehlt(b, modus)) { zelle.cent += c; z.summe += c; }
  }
  const gruppen = [...daten.gruppen].sort((a, b) => a.sort - b.sort).map(g => {
    const zs = [...zeilen.values()].filter(z => z.kostenart.gruppeId === g.id)
      .sort((a, b) => a.kostenart.sort - b.kostenart.sort || a.kostenart.name.localeCompare(b.kostenart.name, 'de'));
    const summen = Array(12).fill(0);
    for (const z of zs) z.monate.forEach((c, i) => { summen[i] += c.cent; });
    return { gruppe: g, zeilen: zs, summen, summe: summen.reduce((a, b) => a + b, 0) };
  }).filter(g => g.zeilen.length > 0);

  const ergebnis = Array(12).fill(0);
  const einnahmen = Array(12).fill(0);
  const ausgaben = Array(12).fill(0);
  const verliehen = Array(12).fill(0); // Ausgaben/Einnahmen mit Darlehensnehmer: nicht im Ergebnis
  for (const g of gruppen) {
    g.summen.forEach((c, i) => {
      if (g.gruppe.art === 'einnahme') { einnahmen[i] += c; ergebnis[i] += c; }
      if (g.gruppe.art === 'ausgabe') { ausgaben[i] += c; ergebnis[i] -= c; }
    });
    // Wirkung der Gruppe auf das Ergebnis je Monat (+ Einnahme, − Ausgabe, ohne Darlehensnehmer-Buchungen)
    g.wirkung = g.summen.map(c => (g.gruppe.art === 'einnahme' ? c : g.gruppe.art === 'ausgabe' ? -c : 0));
    for (const z of g.zeilen) z.monate.forEach((zelle, i) => {
      for (const b of zelle.buchungen) {
        if (!b.personId || !zaehlt(b, modus) || (g.gruppe.art !== 'einnahme' && g.gruppe.art !== 'ausgabe')) continue;
        const c = inCent(b.betrag);
        if (g.gruppe.art === 'einnahme') { einnahmen[i] -= c; ergebnis[i] -= c; verliehen[i] -= c; g.wirkung[i] -= c; }
        else { ausgaben[i] -= c; ergebnis[i] += c; verliehen[i] += c; g.wirkung[i] += c; }
      }
    });
  }
  const kumuliert = [];
  ergebnis.reduce((s, c, i) => (kumuliert[i] = s + c), 0);
  const sum = a => a.reduce((x, y) => x + y, 0);
  return {
    gruppen,
    einnahmen, ausgaben, ergebnis, kumuliert, verliehen, summeVerliehen: sum(verliehen),
    summeEinnahmen: sum(einnahmen), summeAusgaben: sum(ausgaben), summeErgebnis: sum(ergebnis),
  };
}

/** Hinweise für die Startseite */
export function hinweise(daten, { heute = heuteIso(), tageVoraus = 30 } = {}) {
  const idx = indexe(daten);
  const grenze = new Date(heute + 'T00:00:00Z');
  grenze.setUTCDate(grenze.getUTCDate() + tageVoraus);
  const bisIso = grenze.toISOString().slice(0, 10);
  const ueberfaellig = [];
  const anstehend = [];
  const handlungsbedarf = [];
  for (const b of daten.buchungen) {
    if (b.status === 'geplant') {
      if (b.datum < heute) ueberfaellig.push(b);
      else if (b.datum <= bisIso) anstehend.push(b);
    }
    if (b.handlungsbedarf && !b.handlungsbedarf.erledigt) handlungsbedarf.push(b);
  }
  // Fehlende Mieten (einfache Regel bis zur Mieter-Erweiterung in Phase 2):
  // Mietzeile hatte im Vormonat eine bezahlte Buchung, im aktuellen Monat aber keine.
  const jahr = +heute.slice(0, 4), monat = +heute.slice(5, 7);
  const vm = monat === 1 ? { j: jahr - 1, m: 12 } : { j: jahr, m: monat - 1 };
  const praefix = (j, m) => `${j}-${String(m).padStart(2, '0')}`;
  const pAkt = praefix(jahr, monat), pVor = praefix(vm.j, vm.m);
  const mietArten = daten.kostenarten.filter(k => !k.ausgeblendet && idx.gruppe.get(k.gruppeId)?.id === 'miete');
  const fehlendeMieten = [];
  for (const k of mietArten) {
    const bs = daten.buchungen.filter(b => b.kostenartId === k.id);
    const vor = bs.some(b => b.datum.startsWith(pVor) && b.status === 'bezahlt');
    const akt = bs.some(b => b.datum.startsWith(pAkt) && b.status === 'bezahlt');
    if (vor && !akt) fehlendeMieten.push(k);
  }
  const summe = l => l.reduce((s, b) => s + inCent(b.betrag), 0);
  return {
    ueberfaellig: ueberfaellig.sort((a, b) => a.datum.localeCompare(b.datum)),
    anstehend: anstehend.sort((a, b) => a.datum.localeCompare(b.datum)),
    summeUeberfaellig: summe(ueberfaellig),
    summeAnstehend: summe(anstehend),
    handlungsbedarf,
    fehlendeMieten,
  };
}

/** Filter für das Buchungsjournal */
export function filtereBuchungen(daten, f = {}) {
  const idx = indexe(daten);
  const text = (f.text || '').trim().toLowerCase();
  return daten.buchungen.filter(b => {
    if (f.von && b.datum < f.von) return false;
    if (f.bis && b.datum > f.bis) return false;
    if (f.bereichId && b.bereichId !== f.bereichId) return false;
    if (f.kostenartId && b.kostenartId !== f.kostenartId) return false;
    if (f.gruppeId && idx.kostenart.get(b.kostenartId)?.gruppeId !== f.gruppeId) return false;
    if (f.kontoId && (f.kontoId === '_ohne' ? b.kontoId : b.kontoId !== f.kontoId)) return false;
    if (f.status && b.status !== f.status) return false;
    if (f.mieterId && b.mieterId !== f.mieterId) return false;
    if (f.personId && b.personId !== f.personId) return false;
    if (f.handlungsbedarf && !(b.handlungsbedarf && !b.handlungsbedarf.erledigt)) return false;
    if (text) {
      const k = idx.kostenart.get(b.kostenartId);
      const heu = `${k?.name ?? ''} ${b.kommentar ?? ''} ${b.bankText ?? ''} ${b.betrag} ${String(b.betrag).replace('.', ',')}`.toLowerCase();
      if (!heu.includes(text)) return false;
    }
    return true;
  }).sort((a, b) => (f.sortierung === 'alt' ? 1 : -1) * a.datum.localeCompare(b.datum) || a.id.localeCompare(b.id));
}

export function summeCent(buchungen) {
  return buchungen.reduce((s, b) => s + inCent(b.betrag), 0);
}

/** Ids der Buchungen, zu denen ein Beleg abgelegt ist (für 📎 in Journal und Matrix) */
const belegCache = new WeakMap();
export function buchungenMitBeleg(daten) {
  const liste = daten.belege || [];
  let c = belegCache.get(liste);
  if (!c) { c = new Set(liste.flatMap(b => b.buchungIds || [])); belegCache.set(liste, c); }
  return c;
}
