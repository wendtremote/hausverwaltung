// Bargeld-Abhebungen: eigene Kostenart und Aufteilung „Bargeld auf volle Beträge, Rest Einkauf“ (ohne Oberfläche, testbar).
import { neueKostenart } from './model.js';

/** Platzhalter für „Bargeld-Abhebung“, solange es die Kostenart noch nicht gibt */
export const BARGELD = '_bargeld';
export const BARGELD_NAME = /bar ?(geld)?-? ?abheb|bargeld|geldautomat/i;

/** Kostenart für Bargeld-Abhebungen (Privat, Kosten); mit anlegen: true wird sie bei Bedarf angelegt (nur in einer Änderung) */
export function bargeldKostenart(d, { anlegen = false } = {}) {
  let k = d.kostenarten.find(x => x.bargeld && !x.ausgeblendet)
    || d.kostenarten.find(x => x.bereichId === 'privat' && BARGELD_NAME.test(x.name) && !x.ausgeblendet)
    || d.kostenarten.find(x => x.bereichId === 'privat' && BARGELD_NAME.test(x.name));
  if (!k && anlegen) {
    const bereichId = d.bereiche.some(b => b.id === 'privat') ? 'privat' : d.bereiche[0]?.id;
    k = { ...neueKostenart({ name: 'Bargeld-Abhebung', bereichId, gruppeId: 'kosten', sort: 900 }), bargeld: true };
    d.kostenarten.push(k);
  }
  return k || null;
}
/** Kostenart-Id auflösen ('_bargeld' → echte Kostenart, bei Bedarf angelegt) */
export function loeseKostenart(d, id) {
  return id === BARGELD ? bargeldKostenart(d, { anlegen: true })?.id : id;
}

/**
 * Bargeld-Anteil nach Regel: auf volle „runden“ € abrunden, der Rest ist Einkauf.
 * passt = false, wenn kein Bargeld (Betrag kleiner als runden) oder kein Einkauf übrig bleibt – dann fragt die App nach.
 */
export function bargeldTeilen(cent, runden = 100) {
  const r = Math.round(runden * 100);
  const bar = Math.floor(cent / r) * r;
  const rest = cent - bar;
  return { bar, rest, passt: bar > 0 && rest > 0 };
}

