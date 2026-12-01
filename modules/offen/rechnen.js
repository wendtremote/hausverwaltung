// Offene Punkte berechnen (ohne Oberfläche, damit auch in Tests und Berichten nutzbar).

/** Alle offenen (und auf Wunsch erledigten) Punkte, nach Frist sortiert */
export function offenePunkte(daten, { mitErledigten = false } = {}) {
  const ka = new Map(daten.kostenarten.map(k => [k.id, k]));
  const out = [];
  for (const a of daten.aufgaben || []) {
    if (a.erledigt && !mitErledigten) continue;
    out.push({ typ: a.kostenartId ? 'kostenart' : 'aufgabe', id: a.id, text: a.text, notiz: a.notiz, frist: a.frist, erledigt: a.erledigt, erledigtAm: a.erledigtAm, bereichId: a.bereichId || ka.get(a.kostenartId)?.bereichId || null, kostenart: ka.get(a.kostenartId) || null, aufgabe: a });
  }
  for (const b of daten.buchungen) {
    const hb = b.handlungsbedarf;
    if (!hb || (hb.erledigt && !mitErledigten)) continue;
    out.push({ typ: 'buchung', id: b.id, text: hb.text || `Handlungsbedarf: ${ka.get(b.kostenartId)?.name || 'Buchung'} ${String(b.betrag).replace('.', ',')} € vom ${b.datum.split('-').reverse().join('.')}`, notiz: '', frist: hb.frist || null, erledigt: !!hb.erledigt, erledigtAm: hb.erledigtAm || null, bereichId: b.bereichId, kostenart: ka.get(b.kostenartId) || null, buchung: b });
  }
  return out.sort((a, b) => (a.erledigt - b.erledigt) || (a.frist || '9999').localeCompare(b.frist || '9999') || a.text.localeCompare(b.text, 'de'));
}
