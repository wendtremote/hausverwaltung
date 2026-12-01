// Interne Verrechnung zwischen Bereichen.
// Ein Posten heißt immer: "schuldnerId schuldet glaeubigerId betrag (Cent)".
// Quellen:
//  1. Zahlung über ein Konto eines anderen Bereichs (Heimatbereich des Kontos ≠ Bereich der Buchung)
//     – Ausgabe: der Bereich der Buchung schuldet dem Heimatbereich
//     – Einnahme: der Heimatbereich schuldet dem Bereich der Buchung
//  2. Umbuchung zwischen Bereichen (Geld fließt von A nach B): B schuldet A – das gleicht eine Schuld von A an B aus
//  3. Ausgleich per Klick (daten.ausgleiche): wirkt wie eine Umbuchung vom Schuldner an den Gläubiger
import { inCent } from '../../core/format.js';
import { indexe, artVon } from '../../core/calc.js';

/** Gegenbereich einer Umbuchungs-Kostenart: eingestellt oder aus dem Namen erkannt ("Darlehen an Gartenstr.") */
export function gegenBereichVon(k, daten) {
  if (!k) return null;
  if (k.gegenBereichId !== undefined) return k.gegenBereichId || null;
  const name = k.name.toLowerCase();
  for (const b of daten.bereiche) {
    if (b.id === k.bereichId) continue;
    const woerter = [b.name, ...(b.beschreibung || '').split(/[\s,./-]+/)].map(w => w.trim().toLowerCase().replace(/(stra(ss|ß)e|str)$/, ''))
      .filter(w => w.length >= 4 && !/^(stra(ss|ß)e|haus)$/.test(w));
    if (woerter.some(w => name.includes(w))) return b.id;
  }
  return null;
}

/** Alle Verrechnungsposten in zeitlicher Reihenfolge */
export function verrechnungsPosten(daten, { bis = '9999-12-31' } = {}) {
  const idx = indexe(daten);
  const konten = new Map(daten.konten.map(k => [k.id, k]));
  const posten = [];
  const umbuchungen = [];
  for (const b of daten.buchungen) {
    if (b.status !== 'bezahlt' || b.datum > bis) continue;
    const k = idx.kostenart.get(b.kostenartId);
    const art = artVon(b, idx);
    const c = inCent(b.betrag);
    if (!c) continue;
    if (k?.gruppeId === 'umbuchung' || (art === 'neutral' && (b.gegenKontoId || b.gegenBereichId))) {
      // Umbuchung: Gegenbereich aus Gegenkonto, Buchung oder Kostenart
      const gegen = b.gegenKontoId ? konten.get(b.gegenKontoId)?.heimatBereichId : (b.gegenBereichId || gegenBereichVon(k, daten));
      umbuchungen.push({ b, k, c, gegen: gegen && gegen !== b.bereichId ? gegen : null });
      continue;
    }
    if (art === 'neutral') continue; // Privatentnahmen u. ä. sind keine Schuld
    const konto = b.kontoId && konten.get(b.kontoId);
    const heimat = konto?.heimatBereichId;
    if (!heimat || heimat === b.bereichId) continue;
    // Geld floss über das Konto von "heimat" für den Bereich der Buchung
    const zahltFuer = art === 'einnahme' ? -c : c; // + = heimat hat für b.bereich bezahlt
    if (zahltFuer > 0) posten.push({ datum: b.datum, schuldnerId: b.bereichId, glaeubigerId: heimat, cent: zahltFuer, art: 'zahlung', buchung: b, kostenart: k, konto });
    else posten.push({ datum: b.datum, schuldnerId: heimat, glaeubigerId: b.bereichId, cent: -zahltFuer, art: 'zahlung', buchung: b, kostenart: k, konto });
  }
  // Umbuchungen: positiver Betrag = Geld geht vom Bereich der Buchung an den Gegenbereich.
  // Eine Gegenbuchung (negativer Betrag im Zielbereich, gleicher Betrag, bis 60 Tage Abstand) wird nicht doppelt gezählt.
  const verbraucht = new Set();
  const tage = (a, b) => Math.abs((new Date(a) - new Date(b)) / 864e5);
  const ausgehend = umbuchungen.filter(u => u.c > 0 && u.gegen);
  for (const u of umbuchungen.filter(u => u.c < 0)) {
    const paar = ausgehend.find(a => !verbraucht.has(a) && a.gegen === u.b.bereichId && (!u.gegen || u.gegen === a.b.bereichId) && a.c === -u.c && tage(a.b.datum, u.b.datum) <= 60);
    if (paar) { verbraucht.add(paar); paar.gegenbuchung = u.b; u.istGegenbuchung = true; }
  }
  for (const u of umbuchungen) {
    if (u.istGegenbuchung || !u.gegen) continue;
    const von = u.c > 0 ? u.b.bereichId : u.gegen, an = u.c > 0 ? u.gegen : u.b.bereichId;
    posten.push({ datum: u.b.datum, schuldnerId: an, glaeubigerId: von, cent: Math.abs(u.c), art: 'umbuchung', buchung: u.b, kostenart: u.k, gegenbuchung: u.gegenbuchung || null });
  }
  for (const a of daten.ausgleiche || []) {
    if (a.datum > bis) continue;
    // Schuldner zahlt an Gläubiger → Gläubiger "schuldet" in Gegenrichtung
    posten.push({ datum: a.datum, schuldnerId: a.glaeubigerId, glaeubigerId: a.schuldnerId, cent: inCent(a.betrag), art: 'ausgleich', ausgleich: a });
  }
  posten.sort((a, b) => a.datum.localeCompare(b.datum) || (a.art === 'ausgleich') - (b.art === 'ausgleich'));
  return posten;
}

const paarSchluessel = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Salden je Bereichspaar mit Einzelposten.
 * Posten werden der Reihe nach verrechnet (älteste Schuld zuerst); vollständig verrechnete gelten als ausgeglichen.
 * Ergebnis: [{ a, b, schuldnerId, glaeubigerId, saldo (Cent, ≥ 0), posten: [{…, rest, ausgeglichen}] }]
 */
export function verrechnungsSalden(daten, opt = {}) {
  const paare = new Map();
  for (const p of verrechnungsPosten(daten, opt)) {
    const key = paarSchluessel(p.schuldnerId, p.glaeubigerId);
    if (!paare.has(key)) { const [a, b] = key.split('|'); paare.set(key, { a, b, posten: [], offen: [] }); }
    const paar = paare.get(key);
    const vz = p.schuldnerId === paar.b ? 1 : -1; // + = b schuldet a
    const eintrag = { ...p, vz, rest: p.cent, ausgeglichen: false };
    paar.posten.push(eintrag);
    // gegen offene Posten der Gegenrichtung verrechnen
    let rest = p.cent;
    while (rest > 0 && paar.offen.length && paar.offen[0].vz !== vz) {
      const alt = paar.offen[0];
      const n = Math.min(alt.rest, rest);
      alt.rest -= n; rest -= n;
      if (alt.rest === 0) { alt.ausgeglichen = true; paar.offen.shift(); }
    }
    eintrag.rest = rest;
    if (rest === 0) eintrag.ausgeglichen = true;
    else paar.offen.push(eintrag);
  }
  return [...paare.values()].map(p => {
    const netto = p.offen.reduce((s, x) => s + x.vz * x.rest, 0);
    return { a: p.a, b: p.b, schuldnerId: netto >= 0 ? p.b : p.a, glaeubigerId: netto >= 0 ? p.a : p.b, saldo: Math.abs(netto), posten: p.posten };
  }).sort((x, y) => y.saldo - x.saldo);
}
