// Nachträglich lernen: Wird die Kostenart einer Buchung aus dem Kontoauszug geändert (Journal, Matrix),
// ziehen Regeln und Vertragsnummern mit, und „📌 Regel merken“ ist auch im Nachhinein möglich.
import { h, optionen, meldung, dialog } from '../../core/ui.js';
import { neueRegel } from '../../core/model.js';
import { regelVorschlag } from './zuordnung.js';
import { lerneAusUmbuchung, umsatzAusBuchung } from './lernen-logik.js';

export { umsatzAusBuchung };

/** Dialog „Regel merken?“ für einen Umsatz und eine Kostenart (aus der Prüfliste oder nachträglich) */
export async function regelDialog(store, u, kostenartId) {
  const k = store.kostenart(kostenartId);
  const r = regelVorschlag(u, { kostenartId, mieterId: k?.mieterId, personId: k?.personId }, u.kontoId);
  const feld = h('select', optionen([{ wert: 'name', text: 'Name' }, { wert: 'zweck', text: 'Verwendungszweck' }, { wert: 'alles', text: 'Name oder Zweck' }], r.feld));
  const text = h('input', { type: 'text', value: r.enthaelt });
  const nurKonto = h('input', { type: 'checkbox' });
  const w = await dialog({ titel: 'Regel merken?', inhalt: h('div.formular',
    h('p', 'Künftige Umsätze werden dann beim Einlesen automatisch zugeordnet (grün):'),
    h('div.zeile', feld, h('span', 'enthält'), text),
    h('p', '→ ', h('strong', k?.name || '?'), ` (${store.bereich(k?.bereichId)?.name || ''})`),
    u.kontoId ? h('label.check', nurKonto, ' nur für ' + (store.konto(u.kontoId)?.name || u.kontoId)) : null),
    knoepfe: [{ text: 'Nein', wert: null }, { text: 'Regel speichern', wert: true, art: 'primaer', pruefe: () => text.value.trim().length >= 2 || (meldung('Bitte mindestens 2 Zeichen angeben.', { art: 'fehler' }), false) }] });
  if (!w) return false;
  store.aendere('Regel angelegt', d => { d.regeln.push({ ...neueRegel(r), feld: feld.value, enthaelt: text.value.trim(), kontoId: nurKonto.checked ? u.kontoId : null }); });
  meldung('Regel gespeichert. Künftige Kontoauszüge werden so zugeordnet.', { art: 'ok' });
  return true;
}

/**
 * Nach einer Umbuchung in Journal oder Matrix aufrufen: lernt Regeln/Nummern (eigene Änderung, rückgängig machbar)
 * und bietet für Buchungen ohne passende Regel „📌 Regel merken“ an.
 */
export function nachUmbuchung(store, buchungIds) {
  let erg;
  // erst auf einer Kopie prüfen, damit ohne Änderung kein leerer Schritt im Verlauf entsteht
  const probe = lerneAusUmbuchung(JSON.parse(JSON.stringify(store.daten)), buchungIds);
  if (probe.regeln || probe.nummern) store.aendere('Zuordnung für Kontoauszüge angepasst', d => { erg = lerneAusUmbuchung(d, buchungIds); });
  else erg = probe;
  const teile = [];
  if (erg.regeln) teile.push(`${erg.regeln} Regel${erg.regeln > 1 ? 'n' : ''} zeigt jetzt auf die neue Kostenart`);
  if (erg.nummern) teile.push(`${erg.nummern} Vertragsnummer${erg.nummern > 1 ? 'n' : ''} übernommen`);
  const erst = erg.ohneRegel[0];
  if (teile.length) meldung(teile.join(', ') + '.', { art: 'ok', dauer: 6000, aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
  else if (erst) meldung('Kostenart geändert. Künftige Kontoauszüge auch so zuordnen?', { dauer: 9000, aktion: { text: '📌 Regel merken', fn: () => regelDialog(store, erst.u, erst.kostenartId) } });
}
