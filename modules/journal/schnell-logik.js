// Reine Logik der Schnellerfassung (ohne DOM, testbar).

/** Kostenarten eines Bereichs, zuletzt benutzte zuerst (Vorschlag), Text „Name (Gruppe)“ zum Suchen */
export function kostenartWahl(daten, bereichId) {
  const zuletzt = new Map();
  for (const b of daten.buchungen) if (b.bereichId === bereichId && (zuletzt.get(b.kostenartId) || '') < (b.erstelltAm || b.datum)) zuletzt.set(b.kostenartId, b.erstelltAm || b.datum);
  const gruppe = new Map(daten.gruppen.map(g => [g.id, g]));
  return daten.kostenarten.filter(k => k.bereichId === bereichId && !k.ausgeblendet)
    .map(k => ({ id: k.id, text: `${k.name} (${gruppe.get(k.gruppeId)?.name || k.gruppeId})`, zuletzt: zuletzt.get(k.id) || '' }))
    .sort((a, b) => b.zuletzt.localeCompare(a.zuletzt) || a.text.localeCompare(b.text, 'de'));
}

/** Letzte Kostenart für denselben Empfänger (Kommentar oder Bank-Name beginnt gleich) */
export function kostenartFuerEmpfaenger(daten, bereichId, text) {
  const t = String(text || '').trim().toLowerCase();
  if (t.length < 3) return null;
  const b = [...daten.buchungen].reverse().find(x => x.bereichId === bereichId && [x.kommentar, x.bankName].some(s => s && s.toLowerCase().startsWith(t)));
  return b?.kostenartId || null;
}
