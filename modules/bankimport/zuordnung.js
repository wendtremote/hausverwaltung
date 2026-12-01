// Prüfliste des CSV-Imports: Vorschläge je Umsatz, Regeln, Übernahme als Buchungen.
import { inCent } from '../../core/format.js';
import { indexe, artVon, kontoWirkung } from '../../core/calc.js';
import { neueBuchung, neueKostenart, neueRegel } from '../../core/model.js';
import { darlehenVerlauf } from '../darlehen/rechnen.js';
import { BARGELD, bargeldKostenart, loeseKostenart, bargeldTeilen } from '../../core/bargeld.js';

export const DOPPEL_TEXT = 'Betrag möglicherweise schon aufgenommen oder doppelt';

const norm = s => (s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
const tage = (a, b) => Math.abs((new Date(a) - new Date(b)) / 864e5);
const ALLGEMEIN = new Set(['darlehen', 'zinsen', 'tilgung', 'kosten', 'miete', 'summe', 'rechnung', 'abschlag', 'zahlung', 'gmbh', 'stadt', 'versicherung', 'energie', 'haus', 'konto', 'sonstige', 'privat', 'strasse', 'str', 'oberhausen', 'duisburg', 'nebenkosten', 'vorauszahlung', 'eingang', 'ausgang', 'bank',
  'commerzbank', 'sparkasse', 'volksbank', 'und', 'der', 'die', 'das', 'fuer', 'von', 'mit', 'eur', 'gbr', 'zum', 'zur', 'vom', 'ein', 'per', 'sepa', 'lastschrift', 'gutschrift', 'ueberweisung', 'dauerauftrag']);

/** Andere Wörter der Banken für dieselbe Sache */
const SYNONYME = [[/grundbesitzabgabe|grundabgabe/, 'grundsteuer'], [/abfallgebuehr|muellgebuehr/, 'muellabfuhr']];

/** Bereiche, deren Straße (aus der Beschreibung) im Text vorkommt – auch abgekürzt oder getrennt („GARTENSTR.“, „GART ENSTRASSE“) */
export function bereicheImText(daten, text) {
  const ohne = text.replace(/\s/g, '');
  const ids = new Set();
  for (const b of daten.bereiche || []) {
    for (const w of norm(b.beschreibung).split(' ')) {
      const stamm = w.replace(/(strasse|str|weg|platz|allee)$/, '');
      if (/^[a-z]{5,}$/.test(stamm) && ohne.includes(stamm)) ids.add(b.id);
    }
  }
  return ids;
}

/** Text eines Umsatzes für den Vergleich */
export function umsatzText(u) { return norm(`${u.name} ${u.zweck} ${u.text}`); }

function woerter(name) {
  return norm(name).split(' ').filter(w => (w.length >= 3 && !ALLGEMEIN.has(w) && !/^\d+$/.test(w)) || /^\d{6,}$/.test(w));
}
/** Kommt das Wort im Text vor? Kurze Wörter (z. B. RWW, LVM) nur als ganzes Wort */
const hatWort = (text, w) => (w.length <= 3 ? (' ' + text + ' ').includes(' ' + w + ' ') : text.includes(w));

/** Passt eine Regel auf den Umsatz? */
export function regelPasst(r, u, kontoId) {
  if (!r.enthaelt || !r.kostenartId) return false;
  if (r.kontoId && r.kontoId !== kontoId) return false;
  if (r.richtung === 'ein' && u.betrag < 0) return false;
  if (r.richtung === 'aus' && u.betrag > 0) return false;
  const such = norm(r.enthaelt);
  if (!such) return false;
  const feld = r.feld === 'name' ? norm(u.name) : r.feld === 'zweck' ? norm(u.zweck) : r.feld === 'iban' ? norm(u.iban) : umsatzText(u) + ' ' + norm(u.iban);
  return feld.includes(such);
}

/** Wirkung (Cent, + = Geld kommt) einer Buchung, die aus dem Umsatz entstehen würde, passt zum Vorzeichen? */
const betragFuerArt = (art, cent) => (art === 'einnahme' ? cent : -cent);

/**
 * Vorschlag für einen Umsatz.
 * farbe: gruen (sicher), gelb (Vorschlag), weiss (unbekannt), gebucht (schon vorhanden, ausgeblendet)
 */
export function schlageVor(daten, kontoId, u, { idx = indexe(daten) } = {}) {
  const v = vorschlag(daten, kontoId, u, idx);
  if (v.farbe === 'gebucht') return v;
  const d = moeglichesDoppel(daten, kontoId, u, idx);
  if (!d) return v;
  return { ...v, farbe: v.farbe === 'gruen' ? 'gelb' : v.farbe, warnung: DOPPEL_TEXT, doppel: d };
}

/**
 * Gleicher Betrag schon gebucht (3 Tage) oder in einer anderen Zeile der Prüfliste (2 Tage)?
 * Liefert { art: 'buchung'|'pruefliste', id, datum } oder null. Christian entscheidet dann selbst (übernehmen oder ignorieren).
 */
export function moeglichesDoppel(daten, kontoId, u, idx = indexe(daten)) {
  const cent = inCent(u.betrag);
  const b = daten.buchungen.find(b => b.status === 'bezahlt' && (b.kontoId === kontoId || !b.kontoId) && (!b.bankSchluessel || b.bankSchluessel !== u.schluessel)
    && kontoWirkung(b, idx) === cent && tage(b.datum, u.datum) <= 3);
  if (b) return { art: 'buchung', id: b.id, datum: b.datum };
  const o = (daten.bankOffen || []).find(x => x.schluessel !== u.schluessel && x.kontoId === kontoId && inCent(x.betrag) === cent && tage(x.datum, u.datum) <= 2 && (x.zeile !== u.zeile || x.datei !== u.datei));
  if (o && u.schluessel && o.schluessel < u.schluessel) return { art: 'pruefliste', id: o.schluessel, datum: o.datum };
  return null;
}

function vorschlag(daten, kontoId, u, idx) {
  const cent = inCent(u.betrag);
  const konten = daten.konten;
  // 1. Umbuchung zwischen eigenen Konten (IBAN des Gegenkontos ist ein eigenes Konto)
  const eigen = u.iban && konten.find(k => k.id !== kontoId && k.iban && k.iban.replace(/\s+/g, '').toUpperCase() === u.iban);
  if (eigen) {
    const gegen = daten.buchungen.find(b => b.status === 'bezahlt' && b.kontoId === eigen.id && b.gegenKontoId === kontoId && kontoWirkung(b, idx) === -cent && tage(b.datum, u.datum) <= 5);
    if (gegen) return { farbe: 'gebucht', grund: `Gegenbuchung der Umbuchung vom ${eigen.name} ist schon vorhanden`, buchungId: gegen.id };
    return { farbe: 'gruen', grund: `Umbuchung ${cent < 0 ? 'an' : 'von'} eigenes Konto ${eigen.name}`, kostenartId: '_umbuchung', gegenKontoId: eigen.id };
  }
  // 2. Schon gebucht (gleicher Betrag, nahes Datum) wird nicht mehr still ausgeblendet, sondern als möglicher Doppel markiert (siehe schlageVor)
  // 3. Regel
  const regeln = [...(daten.regeln || [])].sort((a, b) => (b.kontoId ? 1 : 0) - (a.kontoId ? 1 : 0) || b.enthaelt.length - a.enthaelt.length);
  const regel = regeln.find(r => regelPasst(r, u, kontoId) && idx.kostenart.has(r.kostenartId));
  // 4. Passende geplante Zahlung
  const geplant = daten.buchungen.filter(b => b.status === 'geplant' && (!b.kontoId || b.kontoId === kontoId) && tage(b.datum, u.datum) <= 12);
  const passtPlan = b => betragFuerArt(artVon(b, idx), cent) === inCent(b.betrag);
  if (regel?.bargeld) {
    // Aufteilungsregel: Bargeld auf volle Beträge abrunden, Rest ist Einkauf
    const t = bargeldTeilen(Math.abs(cent), regel.bargeld.runden || 100);
    const bk = bargeldKostenart(daten);
    if (!t.passt) return { farbe: 'gelb', grund: `Regel ${regelText(regel, idx)}: Betrag passt nicht zur Aufteilung (Bargeld auf volle ${regel.bargeld.runden || 100} €) – bitte selbst aufteilen oder zuordnen`, regelId: regel.id, frage: true };
    return { farbe: 'gruen', grund: `Regel: Bargeld ${(t.bar / 100).toFixed(2).replace('.', ',')} + Einkauf ${(t.rest / 100).toFixed(2).replace('.', ',')}`, kostenartId: '_teile', regelId: regel.id,
      teile: [{ kostenartId: bk?.id || BARGELD, cent: t.bar }, { kostenartId: regel.kostenartId, cent: t.rest }] };
  }
  if (regel) {
    const plan = geplant.filter(b => b.kostenartId === regel.kostenartId).sort((a, b) => tage(a.datum, u.datum) - tage(b.datum, u.datum))[0];
    return { farbe: 'gruen', grund: `Regel: ${regelText(regel, idx)}`, kostenartId: regel.kostenartId, mieterId: regel.mieterId, personId: regel.personId, regelId: regel.id, planBuchungId: plan?.id || null };
  }
  const exakt = geplant.filter(passtPlan).sort((a, b) => tage(a.datum, u.datum) - tage(b.datum, u.datum));
  if (exakt.length) {
    const b = exakt[0];
    return { farbe: exakt.length === 1 || tage(b.datum, u.datum) < tage(exakt[1].datum, u.datum) ? 'gruen' : 'gelb', grund: `geplante Zahlung vom ${b.datum.split('-').reverse().join('.')}`, kostenartId: b.kostenartId, mieterId: b.mieterId, personId: b.personId, planBuchungId: b.id };
  }
  const text = umsatzText(u);
  // 4b. Darlehensrate (eine Abbuchung = Zins + Tilgung): Vertragsnummer im Text, Aufteilung im Text oder Betrag = Rate
  if (cent < 0) {
    const kandidaten = (daten.darlehen || []).filter(dl => !dl.erledigt && dl.zinsKostenartIds.length && dl.tilgungKostenartIds.length);
    const mitNr = dl => !!dl.vertragsnummer && norm(dl.vertragsnummer).replace(/\s/g, '').length >= 5 && text.replace(/\s/g, '').includes(norm(dl.vertragsnummer).replace(/\s/g, ''));
    for (const dl of [...kandidaten.filter(mitNr), ...kandidaten.filter(dl => !mitNr(dl))]) {
      const nr = mitNr(dl);
      const a = darlehenAufteilung(daten, dl, u, { geplant });
      if (!nr && !a.rateTreffer && !a.planTreffer) continue;
      const wie = a.ausText ? ' (laut Bank)' : a.geschaetzt ? ' (Aufteilung geschätzt)' : '';
      return { farbe: 'gruen', grund: `Darlehensrate ${dl.name}: Zins ${(a.zins / 100).toFixed(2).replace('.', ',')} + Tilgung ${(a.tilgung / 100).toFixed(2).replace('.', ',')}${wie}`,
        kostenartId: '_darlehen:' + dl.id, aufteilung: { zins: a.zins, tilgung: a.tilgung, zinsPlanId: a.zinsPlanId, tilgungPlanId: a.tilgungPlanId } };
    }
    const t = aufteilungAusText(u);
    if (t && t.zins + t.tilgung === -cent) {
      const az = /\b(?:az|vertrag|darlehen)\.?:?\s*(\d[\d ]{5,}\d)/i.exec(`${u.zweck} ${u.details || ''}`)?.[1]?.replace(/\s/g, '');
      return { farbe: 'weiss', grund: `Darlehensrate${az ? ' ' + az : ''} (Zins ${(t.zins / 100).toFixed(2).replace('.', ',')} + Tilgung ${(t.tilgung / 100).toFixed(2).replace('.', ',')} laut Bank), aber kein passendes Darlehen – unter Darlehen anlegen${az ? ' mit Vertragsnummer ' + az : ''}` };
    }
  }
  // 5. Mieter am Namen erkennen (nur Eingänge)
  if (cent > 0) {
    for (const m of daten.mieter || []) {
      const ws = woerter(m.name).filter(w => !/^(\d?(eg|og|dg)|anbau|hochpaterre|hochparterre)$/.test(w));
      if (!ws.length || !ws.some(w => hatWort(text, w))) continue;
      // „Nebenkosten 2025“ ohne „Miete“ = Nachzahlung aus der Abrechnung
      const gruppe = /nebenkosten|betriebskosten|nachzahlung/.test(text) && !/\bmiete\b/.test(text) && daten.kostenarten.some(x => x.mieterId === m.id && x.gruppeId === 'nebenkosten') ? 'nebenkosten' : 'miete';
      const k = daten.kostenarten.find(x => x.mieterId === m.id && x.gruppeId === gruppe && !x.ausgeblendet) || daten.kostenarten.find(x => x.mieterId === m.id && x.gruppeId === gruppe);
      if (k) return { farbe: 'gelb', grund: `Mieter ${m.name}${gruppe === 'nebenkosten' ? ', Nebenkosten-Abrechnung' : ''}?`, kostenartId: k.id, mieterId: m.id };
    }
  }
  // 5b. Bargeld-Abhebung am Geldautomaten
  if (cent < 0 && /\b(bargeld|bargeldauszahlung|auszahlung gaa|geldautomat|gaa|atm|bar ?abhebung)\b/.test(text)) {
    const bk = bargeldKostenart(daten);
    return { farbe: 'gelb', grund: 'Bargeld-Abhebung?', kostenartId: bk?.id || BARGELD };
  }
  // 6. Frühere Umsätze mit gleichem Namen
  const nameN = norm(u.name);
  if (nameN.length >= 4) {
    const frueher = [...daten.buchungen].reverse().find(b => b.bankName && norm(b.bankName) === nameN && idx.kostenart.has(b.kostenartId));
    if (frueher) return { farbe: 'gelb', grund: 'wie frühere Zahlung an/von ' + u.name, kostenartId: frueher.kostenartId, mieterId: frueher.mieterId, personId: frueher.personId };
  }
  // 7. Name der Kostenart im Text; bei ähnlichem Betrag einer geplanten Zahlung bevorzugt
  let best = null;
  const textS = text + SYNONYME.filter(([re]) => re.test(text)).map(([, w]) => ' ' + w).join('');
  const hausImText = bereicheImText(daten, text);
  for (const k of daten.kostenarten) {
    if (k.ausgeblendet) continue;
    const ws = woerter(k.name);
    const treffer = ws.filter(w => hatWort(textS, w));
    const n = treffer.length;
    if (!n) continue;
    const art = idx.gruppe.get(k.gruppeId)?.art;
    if ((art === 'einnahme' && cent < 0) || (art === 'ausgabe' && cent > 0)) continue;
    const plan = geplant.find(b => b.kostenartId === k.id && Math.abs(inCent(b.betrag) - Math.abs(cent)) <= Math.abs(cent) * 0.25);
    const wert = n * 10 + (plan ? 5 : 0) + Math.min(5, treffer.join('').length / 4) + (hausImText.has(k.bereichId) ? 3 : 0);
    if (!best || wert > best.wert) best = { wert, k, plan };
  }
  if (best) return { farbe: 'gelb', grund: best.plan ? `ähnlich geplanter Zahlung (${best.k.name})` : `Name passt zu „${best.k.name}“`, kostenartId: best.k.id, planBuchungId: best.plan?.id || null, mieterId: best.k.mieterId || null, personId: best.k.personId || null };
  return { farbe: 'weiss', grund: '' };
}

/** Aufteilung, die die Bank in den Text schreibt, z. B. „Tilgung 618,13 Zinsen 74,22“ (Cent) oder null */
export function aufteilungAusText(u) {
  const t = `${u.zweck || ''} ${u.details || ''}`;
  const z = '(\\d{1,3}(?:\\.\\d{3})*,\\d{2}|\\d+,\\d{2})';
  const m1 = new RegExp(`tilgung:?\\s*${z}\\s*(?:eur\\s*)?,?\\s*zinsen:?\\s*${z}`, 'i').exec(t);
  const m2 = !m1 && new RegExp(`zinsen:?\\s*${z}\\s*(?:eur\\s*)?,?\\s*tilgung:?\\s*${z}`, 'i').exec(t);
  const c = x => Math.round(+x.replace(/\./g, '').replace(',', '.') * 100);
  if (m1) return { tilgung: c(m1[1]), zins: c(m1[2]) };
  if (m2) return { zins: c(m2[1]), tilgung: c(m2[2]) };
  return null;
}

/**
 * Aufteilung einer Darlehensrate in Zins und Tilgung (Cent):
 * 0. Aufteilung im Text der Bank (Commerzbank: „Tilgung … Zinsen …“)
 * 1. passende geplante Zins- und Tilgungsbuchung, deren Summe stimmt
 * 2. Prognose aus Restschuld und Zinssatz für den Monat
 * 3. sonst Zins wie zuletzt gebucht (geschätzt)
 */
export function darlehenAufteilung(daten, dl, u, { geplant = null } = {}) {
  const gesamt = -inCent(u.betrag);
  const plaene = (geplant || daten.buchungen.filter(b => b.status === 'geplant' && tage(b.datum, u.datum) <= 12));
  const nah = ids => plaene.filter(b => ids.includes(b.kostenartId)).sort((a, b) => tage(a.datum, u.datum) - tage(b.datum, u.datum))[0];
  const zp = nah(dl.zinsKostenartIds), tp = nah(dl.tilgungKostenartIds);
  const v = darlehenVerlauf(daten, dl, { heute: u.datum });
  const rateTreffer = !!v.rate && v.rate === gesamt;
  const t = aufteilungAusText(u);
  if (t && t.zins + t.tilgung === gesamt) return { zins: t.zins, tilgung: t.tilgung, zinsPlanId: zp?.id || null, tilgungPlanId: tp?.id || null, planTreffer: !!(zp && tp && inCent(zp.betrag) + inCent(tp.betrag) === gesamt), rateTreffer, ausText: true };
  if (zp && tp && inCent(zp.betrag) + inCent(tp.betrag) === gesamt) return { zins: inCent(zp.betrag), tilgung: inCent(tp.betrag), zinsPlanId: zp.id, tilgungPlanId: tp.id, planTreffer: true, rateTreffer };
  const monat = u.datum.slice(0, 7);
  const p = v.prognose.find(x => x.monat === monat) || v.prognose[0];
  let zins = p ? p.zins : (v.monate[v.monate.length - 1]?.zins ?? 0);
  zins = Math.min(zins, gesamt);
  return { zins, tilgung: gesamt - zins, zinsPlanId: zp?.id || null, tilgungPlanId: tp?.id || null, planTreffer: false, rateTreffer, geschaetzt: !p };
}

export function regelText(r, idx) {
  const feld = { name: 'Name', zweck: 'Verwendungszweck', iban: 'IBAN', alles: 'Text' }[r.feld] || 'Text';
  const k = idx?.kostenart.get(r.kostenartId);
  return `${feld} enthält „${r.enthaelt}“${r.richtung ? (r.richtung === 'ein' ? ' (Eingang)' : ' (Ausgang)') : ''} → ${r.bargeld ? `Bargeld auf volle ${r.bargeld.runden || 100} €, Rest ` : ''}${k ? k.name : '?'}`;
}

/** Regelvorschlag aus einem Umsatz: markantester Teil des Namens */
export function regelVorschlag(u, wahl, kontoId) {
  const name = (u.name || '').trim();
  let enthaelt = name.split(/\s+/).filter(w => w.length >= 3 && !/^(gmbh|ag|kg|co|und|der|die|das|e\.?v\.?)$/i.test(w)).slice(0, 2).join(' ');
  let feld = 'name';
  if (!enthaelt) { feld = 'zweck'; enthaelt = (u.zweck || '').split(/\s+/).filter(w => w.length >= 4).slice(0, 2).join(' '); }
  return neueRegel({ feld, enthaelt, kostenartId: wahl.kostenartId, mieterId: wahl.mieterId || null, personId: wahl.personId || null, richtung: u.betrag < 0 ? 'aus' : 'ein', kontoId: null });
}

/** Umbuchungs-Kostenart für eigene Konten im Bereich (anlegen, falls nötig) */
export function umbuchungsKostenart(d, bereichId) {
  let k = d.kostenarten.find(x => x.bereichId === bereichId && x.gruppeId === 'umbuchung' && x.eigeneKonten);
  if (!k) {
    k = { ...neueKostenart({ name: 'Umbuchung zwischen eigenen Konten', bereichId, gruppeId: 'umbuchung', sort: 999 }), eigeneKonten: true };
    d.kostenarten.push(k);
  }
  return k;
}

/**
 * Ausgewählte Zeilen der Prüfliste übernehmen (innerhalb von store.aendere aufrufen).
 * zeilen: [{ offen (Eintrag aus bankOffen), wahl: {kostenartId, mieterId, personId, planBuchungId, gegenKontoId} }]
 * Liefert die Anzahl neuer und bestätigter Buchungen.
 */
export function uebernehmeZeilen(d, zeilen) {
  const idx = indexe(d);
  let neu = 0, bestaetigt = 0;
  const erledigt = new Set();
  for (const { offen: u, wahl } of zeilen) {
    if (!wahl?.kostenartId) continue;
    const konto = d.konten.find(k => k.id === u.kontoId);
    const cent = inCent(u.betrag);
    const bankText = [u.name, u.zweck].filter(Boolean).join(' · ').slice(0, 300);
    const kommentar = ''; // Bank-Text steht in bankText (Tooltip), Kommentar bleibt für eigene Notizen frei
    if (wahl.kostenartId.startsWith('_darlehen:')) {
      const dl = (d.darlehen || []).find(x => x.id === wahl.kostenartId.slice(10));
      if (!dl) continue;
      const a = wahl.aufteilung || darlehenAufteilung(d, dl, u);
      for (const [teil, kId, planId] of [['zins', dl.zinsKostenartIds[0], a.zinsPlanId], ['tilgung', dl.tilgungKostenartIds[0], a.tilgungPlanId]]) {
        const cents = a[teil];
        const plan = planId && d.buchungen.find(b => b.id === planId && b.status === 'geplant');
        if (plan) { Object.assign(plan, { status: 'bezahlt', betrag: cents / 100, datum: u.datum, kontoId: u.kontoId, bankSchluessel: u.schluessel, bankName: u.name, bankText, geaendertAm: new Date().toISOString() }); bestaetigt++; }
        else {
          const k = d.kostenarten.find(x => x.id === kId);
          if (!k) continue;
          d.buchungen.push({ ...neueBuchung({ datum: u.datum, bereichId: k.bereichId, kostenartId: k.id, betrag: cents / 100, kontoId: u.kontoId, status: 'bezahlt', kommentar, quelle: 'csv' }), bankSchluessel: u.schluessel, bankName: u.name, bankText });
          neu++;
        }
      }
    } else if (wahl.kostenartId === '_umbuchung') {
      const k = umbuchungsKostenart(d, konto?.heimatBereichId || 'privat');
      d.buchungen.push({ ...neueBuchung({ datum: u.datum, bereichId: k.bereichId, kostenartId: k.id, betrag: -cent / 100, kontoId: u.kontoId, status: 'bezahlt', kommentar, quelle: 'csv' }), gegenKontoId: wahl.gegenKontoId || null, bankSchluessel: u.schluessel, bankName: u.name, bankText });
      neu++;
    } else if (wahl.kostenartId === '_teile') {
      // Aufgeteilte Zahlung: je Teil eine Buchung (Teile als positive Cent in Richtung des Umsatzes)
      const vz = cent < 0 ? -1 : 1;
      let n = 0;
      for (const t of wahl.teile || []) {
        const kId = loeseKostenart(d, t.kostenartId);
        const k = d.kostenarten.find(x => x.id === kId);
        if (!k || !t.cent) continue;
        const art = (idx.gruppe.get(k.gruppeId) || d.gruppen.find(g => g.id === k.gruppeId))?.art;
        const c = vz * t.cent;
        d.buchungen.push({ ...neueBuchung({ datum: u.datum, bereichId: k.bereichId, kostenartId: k.id, betrag: (art === 'einnahme' ? c : -c) / 100, kontoId: u.kontoId, status: 'bezahlt', kommentar: '', quelle: 'csv',
          mieterId: k.mieterId ?? null, personId: k.personId ?? null }), bankSchluessel: u.schluessel, bankName: u.name, bankText: bankText + ' (aufgeteilt)', teilNr: ++n });
        neu++;
      }
      if (wahl.regelId) { const r = d.regeln.find(x => x.id === wahl.regelId); if (r) r.treffer = (r.treffer || 0) + 1; }
    } else {
      const kId = loeseKostenart(d, wahl.kostenartId);
      const k = d.kostenarten.find(x => x.id === kId);
      if (!k) continue;
      const art = (idx.gruppe.get(k.gruppeId) || d.gruppen.find(g => g.id === k.gruppeId))?.art;
      const betrag = (art === 'einnahme' ? cent : -cent) / 100;
      const plan = wahl.planBuchungId && d.buchungen.find(b => b.id === wahl.planBuchungId && b.status === 'geplant');
      if (plan) {
        Object.assign(plan, { status: 'bezahlt', betrag, datum: u.datum, kontoId: u.kontoId, bankSchluessel: u.schluessel, bankName: u.name, bankText, geaendertAm: new Date().toISOString() });
        plan.bankText = bankText;
        if (wahl.mieterId) plan.mieterId = wahl.mieterId;
        if (wahl.personId) plan.personId = wahl.personId;
        bestaetigt++;
      } else {
        d.buchungen.push({ ...neueBuchung({ datum: u.datum, bereichId: k.bereichId, kostenartId: k.id, betrag, kontoId: u.kontoId, status: 'bezahlt', kommentar, quelle: 'csv',
          mieterId: wahl.mieterId ?? k.mieterId ?? null, personId: wahl.personId ?? k.personId ?? null }), bankSchluessel: u.schluessel, bankName: u.name, bankText });
        neu++;
      }
      if (wahl.regelId) { const r = d.regeln.find(x => x.id === wahl.regelId); if (r) r.treffer = (r.treffer || 0) + 1; }
    }
    erledigt.add(u.schluessel);
  }
  d.bankErledigt.push(...erledigt);
  d.bankOffen = d.bankOffen.filter(u => !erledigt.has(u.schluessel));
  return { neu, bestaetigt };
}
