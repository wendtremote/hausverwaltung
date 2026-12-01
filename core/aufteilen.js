// Aufteilen einer Zahlung auf mehrere Kostenarten (Prüfliste und Journal) und Bargeld-Abhebungen.
import { h, dialog, meldung } from './ui.js';
import { betrag, parseBetrag } from './format.js';
import { kostenartOptionen } from './widgets.js';

import { BARGELD, BARGELD_NAME, bargeldTeilen } from './bargeld.js';
export { BARGELD, bargeldKostenart, loeseKostenart, bargeldTeilen } from './bargeld.js';

/**
 * Dialog „Aufteilen“. gesamt: Betrag in Cent (positiv). teile: [{kostenartId, cent}].
 * Ergebnis: { teile, regel: { runden } | null } oder null (abgebrochen).
 */
export async function aufteilDialog(store, { gesamt, teile = [], titel = 'Aufteilen', regelMoeglich = false, info = '' }) {
  const zeilen = (teile.length ? teile : [{ kostenartId: '', cent: gesamt }]).map(t => ({ ...t }));
  const liste = h('div.teile');
  const stand = h('p.teile-stand');
  const regelHaken = h('input', { type: 'checkbox' });
  const regelZeile = h('label.check.teile-regel', regelHaken, ' Als Regel merken: Bargeld auf volle 100 € abrunden, der Rest ist der Einkauf');
  const summe = () => zeilen.reduce((s, z) => s + (z.cent || 0), 0);
  const hatBargeld = () => zeilen.some(z => z.kostenartId === BARGELD || store.kostenart(z.kostenartId)?.bargeld || BARGELD_NAME.test(store.kostenart(z.kostenartId)?.name || ''));
  const zeichne = () => {
    liste.replaceChildren(...zeilen.map((z, i) => {
      const sel = h('select.kostenart', { onchange: e => { z.kostenartId = e.target.value; zeichne(); } },
        h('option', { value: BARGELD, selected: z.kostenartId === BARGELD }, '💶 Bargeld-Abhebung'), kostenartOptionen(store, { wert: z.kostenartId === BARGELD ? null : z.kostenartId }));
      if (!z.kostenartId) sel.value = '';
      const feld = h('input.betrag', { type: 'text', inputmode: 'decimal', value: z.cent ? betrag(z.cent / 100) : '', onchange: e => {
        const v = parseBetrag(e.target.value);
        z.cent = v === null ? 0 : Math.round(Math.abs(v) * 100);
        zeichne();
      } });
      return h('div.teil', sel, feld, h('span', '€'), zeilen.length > 1 ? h('button.symbol', { type: 'button', title: 'Teil entfernen', onclick: () => { zeilen.splice(i, 1); zeichne(); } }, '✕') : null);
    }));
    const diff = gesamt - summe();
    stand.replaceChildren(`Gesamt ${betrag(gesamt / 100)} € · aufgeteilt ${betrag(summe() / 100)} € · `,
      diff === 0 ? h('strong.gruen', 'passt ✓') : h('strong.rot', `${diff > 0 ? 'es fehlen' : 'zu viel'} ${betrag(Math.abs(diff) / 100)} €`));
    regelZeile.hidden = !(regelMoeglich && zeilen.length === 2 && hatBargeld());
  };
  const neuerTeil = () => { const rest = gesamt - summe(); zeilen.push({ kostenartId: '', cent: Math.max(0, rest) }); zeichne(); };
  const bargeld = () => {
    const t = bargeldTeilen(gesamt);
    const andere = zeilen.find(z => z.kostenartId && z.kostenartId !== BARGELD)?.kostenartId || '';
    zeilen.splice(0, zeilen.length, { kostenartId: BARGELD, cent: t.bar || gesamt }, ...(t.bar && t.rest ? [{ kostenartId: andere, cent: t.rest }] : []));
    zeichne();
  };
  zeichne();
  const ergebnis = await dialog({
    titel, breit: true,
    inhalt: h('div.formular',
      info ? h('p.hilfe', info) : null,
      liste,
      h('div.zeile', h('button.klein', { type: 'button', onclick: neuerTeil }, '+ Teil'), h('button.klein', { type: 'button', title: 'Bargeld auf volle 100 € abrunden, Rest als Einkauf', onclick: bargeld }, '💶 Bargeld + Einkauf')),
      stand, regelZeile),
    knoepfe: [{ text: 'Abbrechen', wert: null }, {
      text: 'Aufteilen', art: 'primaer',
      pruefe: () => {
        if (zeilen.some(z => !z.kostenartId || !z.cent)) { meldung('Bitte für jeden Teil Kostenart und Betrag angeben.', { art: 'fehler' }); return false; }
        if (summe() !== gesamt) { meldung(`Die Teile ergeben ${betrag(summe() / 100)} €, die Zahlung ist ${betrag(gesamt / 100)} €. Bitte angleichen.`, { art: 'fehler', dauer: 6000 }); return false; }
        return true;
      },
      wert: () => ({ teile: zeilen.map(z => ({ kostenartId: z.kostenartId, cent: z.cent })), regel: !regelZeile.hidden && regelHaken.checked ? { runden: 100 } : null }),
    }],
  });
  return ergebnis;
}
