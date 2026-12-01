// Verschieben von Buchungen in ein anderes Feld der Monatsmatrix (Drag & Drop). Reine Logik, ohne DOM.

/** Gleicher Tag im Zielmonat, auf die Monatslänge begrenzt (31.01. → 28./29.02.) */
export function datumImMonat(iso, jahr, monat) {
  const tag = Number(String(iso || '').slice(8, 10)) || 1;
  const letzter = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  return `${jahr}-${String(monat).padStart(2, '0')}-${String(Math.min(tag, letzter)).padStart(2, '0')}`;
}

/**
 * Verschiebt Buchungen in das Feld (Kostenart, Monat). Übernimmt Kostenart, Bereich, Monat und Datum des Ziels,
 * Betrag und Kommentar bleiben. Gibt die Anzahl verschobener Buchungen zurück.
 */
export function verschiebeBuchungen(d, ids, { kostenartId, jahr, monat }) {
  const ziel = d.kostenarten.find(k => k.id === kostenartId);
  if (!ziel) return 0;
  let n = 0;
  for (const id of ids) {
    const b = d.buchungen.find(x => x.id === id);
    if (!b) continue;
    const datum = datumImMonat(b.datum, jahr, monat);
    if (b.kostenartId === ziel.id && b.datum === datum) continue;
    const alt = d.kostenarten.find(k => k.id === b.kostenartId);
    if (alt && alt.id !== ziel.id) {
      // Person/Mieter, die nur von der alten Kostenart kamen, nicht mitnehmen
      if (alt.personId && b.personId === alt.personId) b.personId = null;
      if (alt.mieterId && b.mieterId === alt.mieterId) b.mieterId = null;
      if (ziel.personId && !b.personId) b.personId = ziel.personId;
      if (ziel.mieterId && !b.mieterId) b.mieterId = ziel.mieterId;
    }
    Object.assign(b, { kostenartId: ziel.id, bereichId: ziel.bereichId, datum, geaendertAm: new Date().toISOString() });
    n++;
  }
  return n;
}
