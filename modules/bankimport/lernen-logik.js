// Nachträglich lernen (ohne Oberfläche, testbar): Wird die Kostenart einer Buchung aus dem Kontoauszug geändert,
// ziehen passende Regeln und Vertragsnummern mit.
import { indexe, kontoWirkung } from '../../core/calc.js';
import { regelPasst, lerneNummern } from './zuordnung.js';

/** Umsatz (wie aus der CSV) aus einer Buchung, die beim Einlesen entstanden ist; null, wenn sie keinen Bank-Text hat */
export function umsatzAusBuchung(b, idx) {
  if (!b || !(b.bankName || b.bankText)) return null;
  const name = b.bankName || '';
  let zweck = (b.bankText || '').replace(/ \(aufgeteilt\)$/, '');
  if (name && zweck.startsWith(name)) zweck = zweck.slice(name.length).replace(/^ · /, '');
  return { name, zweck, text: '', iban: '', betrag: kontoWirkung(b, idx) / 100, datum: b.datum, kontoId: b.kontoId };
}

/** Regeln, die auf den Umsatz passen und auf eine andere Kostenart zeigen (keine Bargeld-Aufteilungsregeln) */
export function veralteteRegeln(daten, u, kostenartId) {
  return (daten.regeln || []).filter(r => !r.bargeld && r.kostenartId !== kostenartId && regelPasst(r, u, u.kontoId));
}

/**
 * Nach dem Ändern der Kostenart (in derselben Änderung aufrufen): passende Regeln zeigen auf die neue Kostenart,
 * Vertragsnummern aus dem Bank-Text wandern zur neuen Kostenart. Liefert { regeln, nummern, ohneRegel: [u] }.
 */
export function lerneAusUmbuchung(d, buchungIds) {
  const idx = indexe(d);
  const erg = { regeln: 0, nummern: 0, ohneRegel: [] };
  for (const id of buchungIds) {
    const b = d.buchungen.find(x => x.id === id);
    const u = umsatzAusBuchung(b, idx);
    if (!u || b.teilNr) continue; // aufgeteilte Zahlungen nicht (Regel gilt für das Ganze)
    const k = idx.kostenart.get(b.kostenartId);
    if (!k) continue;
    erg.nummern += lerneNummern(d, k, u);
    const alt = veralteteRegeln(d, u, k.id);
    for (const r of alt) { r.kostenartId = k.id; r.mieterId = k.mieterId || null; r.personId = k.personId || null; r.geaendertAm = new Date().toISOString(); erg.regeln++; }
    if (!alt.length && !(d.regeln || []).some(r => r.kostenartId === k.id && regelPasst(r, u, u.kontoId))) erg.ohneRegel.push({ u, kostenartId: k.id });
  }
  return erg;
}
