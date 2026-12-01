// Auswertungen: Jahresübersicht, Jahresvergleich, Vermögensübersicht, Steuerliste (Anlage V), Abweichungen, Woche.
import { inCent, heuteIso, isoAus } from '../../core/format.js';
import { ergebnisse, forderungen, kontostand, matrix, indexe, artVon } from '../../core/calc.js';
import { darlehenVerlauf } from '../darlehen/rechnen.js';

/** Jahresübersicht je Bereich: Summen je Gruppe, Einnahmen, Ausgaben, Ergebnis */
export function jahresUebersicht(daten, jahr, { modus = 'ist' } = {}) {
  const bereiche = [...daten.bereiche].sort((a, b) => a.sort - b.sort);
  return bereiche.map(b => {
    const m = matrix(daten, b.id, jahr, { modus });
    return {
      bereich: b,
      gruppen: m.gruppen.map(g => ({ gruppe: g.gruppe, summe: g.summe, zeilen: g.zeilen.map(z => ({ kostenart: z.kostenart, summe: z.summe })) })),
      einnahmen: m.summeEinnahmen, ausgaben: m.summeAusgaben, ergebnis: m.summeErgebnis, verliehen: m.summeVerliehen,
    };
  });
}

/** Jahresvergleich: Ergebnis je Bereich und Jahr, dazu Gruppen-Summen zweier Jahre mit Differenz */
export function jahresVergleich(daten, jahre, { modus = 'ist' } = {}) {
  const proJahr = jahre.map(j => ({ jahr: j, e: ergebnisse(daten, { von: `${j}-01-01`, bis: `${j}-12-31`, modus }) }));
  const gruppen = [];
  if (jahre.length >= 2) {
    const [a, b] = jahre.slice(-2);
    for (const ber of [...daten.bereiche].sort((x, y) => x.sort - y.sort)) {
      const ma = matrix(daten, ber.id, a, { modus }), mb = matrix(daten, ber.id, b, { modus });
      const ids = new Set([...ma.gruppen, ...mb.gruppen].map(g => g.gruppe.id));
      for (const gid of ids) {
        const ga = ma.gruppen.find(g => g.gruppe.id === gid), gb = mb.gruppen.find(g => g.gruppe.id === gid);
        const zeilen = new Map();
        for (const [g, feld] of [[ga, 'a'], [gb, 'b']]) for (const z of g?.zeilen || []) {
          if (!zeilen.has(z.kostenart.id)) zeilen.set(z.kostenart.id, { kostenart: z.kostenart, a: 0, b: 0 });
          zeilen.get(z.kostenart.id)[feld] = z.summe;
        }
        gruppen.push({ bereich: ber, gruppe: (ga || gb).gruppe, a: ga?.summe || 0, b: gb?.summe || 0, zeilen: [...zeilen.values()].filter(z => z.a || z.b) });
      }
    }
  }
  return { proJahr, gruppen, jahrA: jahre.at(-2), jahrB: jahre.at(-1) };
}

/** Vermögensübersicht zum Stichtag: Konten, Kasse, Forderungen, Restschulden (soweit bekannt) */
export function vermoegen(daten, { stichtag = heuteIso() } = {}) {
  const konten = daten.konten.filter(k => !k.aufgeloest || kontostand(daten, k.id, { bis: stichtag }).cent).map(k => {
    const st = kontostand(daten, k.id, { bis: stichtag });
    const bekannt = st.anzahl > 0 || !!k.anfangsdatum || inCent(k.anfangsbestand || 0) !== 0;
    return { konto: k, cent: st.cent, bekannt };
  });
  const fo = forderungen(daten, { bis: stichtag });
  const darlehen = (daten.darlehen || []).filter(d => !d.erledigt).map(dl => ({ darlehen: dl, rest: darlehenVerlauf(daten, dl, { heute: stichtag }).restHeute }));
  const summeKonten = konten.filter(k => k.bekannt).reduce((s, k) => s + k.cent, 0);
  const summeSchulden = darlehen.filter(d => d.rest !== null).reduce((s, d) => s + d.rest, 0);
  return {
    stichtag, konten, forderungen: fo, darlehen,
    summeKonten, summeForderungen: fo.summe, summeSchulden,
    netto: summeKonten + fo.summe - summeSchulden,
    unvollstaendig: konten.some(k => !k.bekannt) || darlehen.some(d => d.rest === null),
  };
}

// ---------- Steuerliste (Anlage V) ----------
export const STEUER_KATEGORIEN = {
  miete: { text: 'Mieteinnahmen (ohne Umlagen)', seite: 'ein', hinweis: 'Anlage V, Mieteinnahmen' },
  umlagen: { text: 'Umlagen / Nebenkostenvorauszahlungen', seite: 'ein', hinweis: 'Anlage V, Umlagen' },
  sonstein: { text: 'Sonstige Einnahmen', seite: 'ein', hinweis: 'Anlage V, sonstige Einnahmen' },
  zinsen: { text: 'Schuldzinsen', seite: 'aus', hinweis: 'Anlage V, Werbungskosten: Schuldzinsen' },
  erhaltung: { text: 'Erhaltungsaufwand (Reparaturen)', seite: 'aus', hinweis: 'Anlage V, Werbungskosten: Erhaltungsaufwendungen' },
  laufend: { text: 'Laufende Kosten (Grundsteuer, Wasser, Müll, Strom, Heizung, Versicherungen, Reinigung …)', seite: 'aus', hinweis: 'Anlage V, Werbungskosten: Grundsteuer, Straßenreinigung, Müllabfuhr, Wasser, Entwässerung, Hausbeleuchtung, Heizung, Schornsteinreinigung, Hausversicherungen, Hauswart, Treppenreinigung' },
  verwaltung: { text: 'Verwaltungskosten, Kontoführung, Sonstiges', seite: 'aus', hinweis: 'Anlage V, Werbungskosten: sonstige' },
  nicht: { text: 'Nicht abziehbar (Tilgung, Privatentnahmen, Umbuchungen, Darlehen an Personen)', seite: 'info', hinweis: '' },
};
const LAUFEND = /grundsteuer|grundbesitz|wasser|abwasser|entw[äa]sser|m[üu]ll|abfall|wirtschaftsbetrieb|stra[ßs]enreinig|strom|energie|heiz|fernw[äa]rme|gas\b|warmwasser|schornstein|kaminkehr|versicherung|lvm|haftpflicht|reinigung|treppenhaus|hausmeister|hauswart|winterdienst|garten|kalorimeta|ista|techem|rww|beleuchtung|aufzug|fahrstuhl/i;

/** Steuerkategorie einer Kostenart (einstellbar über kostenart.steuerKategorie) */
export function steuerKategorie(k, gruppe) {
  if (k.steuerKategorie) return k.steuerKategorie;
  switch (gruppe?.id) {
    case 'miete': return 'miete';
    case 'nebenkosten': return 'umlagen';
    case 'einnahmen': return 'sonstein';
    case 'darlehen_zins': return 'zinsen';
    case 'reparaturen': return 'erhaltung';
    case 'darlehen_tilgung': case 'privatentnahmen': case 'umbuchung': case 'darlehen_personen': return 'nicht';
  }
  if (gruppe?.art === 'einnahme') return 'sonstein';
  if (gruppe?.art !== 'ausgabe') return 'nicht';
  return LAUFEND.test(k.name) ? 'laufend' : 'verwaltung';
}

/** Steuerliste eines Bereichs für ein Jahr (nur bezahlte Beträge im Jahr = Zu- und Abflussprinzip) */
export function steuerliste(daten, bereichId, jahr) {
  const idx = indexe(daten);
  const kat = Object.fromEntries(Object.keys(STEUER_KATEGORIEN).map(k => [k, { id: k, ...STEUER_KATEGORIEN[k], summe: 0, zeilen: new Map() }]));
  for (const b of daten.buchungen) {
    if (b.bereichId !== bereichId || b.status !== 'bezahlt' || !b.datum.startsWith(String(jahr))) continue;
    const k = idx.kostenart.get(b.kostenartId);
    if (!k) continue;
    let id = steuerKategorie(k, idx.gruppe.get(k.gruppeId));
    if (b.personId && ['ausgabe', 'einnahme'].includes(artVon(b, idx))) id = 'nicht';
    const c = inCent(b.betrag);
    const z = kat[id];
    z.summe += c;
    if (!z.zeilen.has(k.id)) z.zeilen.set(k.id, { kostenart: k, summe: 0, anzahl: 0 });
    const zz = z.zeilen.get(k.id); zz.summe += c; zz.anzahl++;
  }
  const liste = Object.values(kat).map(z => ({ ...z, zeilen: [...z.zeilen.values()].sort((a, b) => b.summe - a.summe) }));
  const einnahmen = liste.filter(z => z.seite === 'ein').reduce((s, z) => s + z.summe, 0);
  const werbungskosten = liste.filter(z => z.seite === 'aus').reduce((s, z) => s + z.summe, 0);
  return { kategorien: liste, einnahmen, werbungskosten, ueberschuss: einnahmen - werbungskosten };
}

// ---------- Woche und Abweichungen ----------
/** Montag bis Sonntag der Woche, in der "tag" liegt */
export function woche(tag = heuteIso()) {
  const d = new Date(tag + 'T12:00:00Z');
  const wt = (d.getUTCDay() + 6) % 7; // 0 = Montag
  const mo = new Date(d); mo.setUTCDate(d.getUTCDate() - wt);
  const so = new Date(mo); so.setUTCDate(mo.getUTCDate() + 6);
  const iso = x => isoAus(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate());
  // Kalenderwoche nach ISO 8601
  const t = new Date(Date.UTC(mo.getUTCFullYear(), mo.getUTCMonth(), mo.getUTCDate() + 3));
  const erste = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const kw = 1 + Math.round(((t - erste) / 864e5 - 3 + ((erste.getUTCDay() + 6) % 7)) / 7);
  return { von: iso(mo), bis: iso(so), kw };
}

export function plusTage(iso, n) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return isoAus(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

const median = l => { const s = [...l].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };

/**
 * Auffällige Abweichungen: bezahlte Buchungen im Zeitraum, deren Betrag deutlich vom Üblichen
 * (Median der letzten 6 bezahlten Buchungen derselben Kostenart) abweicht.
 */
export function abweichungen(daten, { von, bis, schwelleProzent = 20, schwelleCent = 2000 } = {}) {
  const out = [];
  const jeKa = new Map();
  for (const b of daten.buchungen) {
    if (b.status !== 'bezahlt') continue;
    if (!jeKa.has(b.kostenartId)) jeKa.set(b.kostenartId, []);
    jeKa.get(b.kostenartId).push(b);
  }
  for (const liste of jeKa.values()) liste.sort((a, b) => a.datum.localeCompare(b.datum));
  for (const b of daten.buchungen) {
    if (b.status !== 'bezahlt' || b.datum < von || b.datum > bis) continue;
    const frueher = jeKa.get(b.kostenartId).filter(x => x.datum < b.datum && x.id !== b.id).slice(-6).map(x => inCent(x.betrag));
    if (frueher.length < 3) continue;
    const ueblich = median(frueher);
    const c = inCent(b.betrag);
    const diff = c - ueblich;
    if (Math.abs(diff) >= schwelleCent && Math.abs(diff) >= Math.abs(ueblich) * schwelleProzent / 100) out.push({ buchung: b, ueblich, diff });
  }
  return out.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
}
