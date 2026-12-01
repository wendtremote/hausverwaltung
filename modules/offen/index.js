// Modul: Offene Punkte – Handlungsbedarf an Buchungen und Kostenarten, freie Aufgaben, offene Verrechnungen.
import { anhaengen, h, optionen, meldung, dialog } from '../../core/ui.js';
import { betrag, ausCent, datum, heuteIso } from '../../core/format.js';
import { neueAufgabe } from '../../core/model.js';
import { aendereBuchung } from '../../core/widgets.js';
import { verrechnungsSalden } from '../verrechnung/rechnen.js';
import { offenePunkte } from './rechnen.js';

export { offenePunkte };

export async function aufgabeDialog(ctx, { aufgabe = null, kostenartId = null } = {}) {
  const { store } = ctx;
  const a = aufgabe || neueAufgabe({ kostenartId });
  const text = h('input', { type: 'text', value: a.text, placeholder: 'z. B. Abo kündigen', style: { width: '100%' } });
  const frist = h('input.datum', { type: 'date', value: a.frist || '' });
  const notiz = h('textarea', { rows: 2 }, a.notiz || '');
  const ber = h('select', optionen(store.bereicheSortiert().map(b => ({ wert: b.id, text: b.name })), a.bereichId, { leer: '–' }));
  const k = a.kostenartId && store.kostenart(a.kostenartId);
  const w = await dialog({ titel: aufgabe ? 'Offenen Punkt bearbeiten' : 'Neuer offener Punkt', inhalt: h('div.formular',
    k ? h('p', 'Zur Kostenart: ', h('strong', k.name), ` (${store.bereich(k.bereichId)?.name})`) : h('label', 'Bereich (optional)', ber),
    h('label', 'Was ist zu tun?', text), h('label', 'Frist (optional)', frist), h('label', 'Notiz', notiz)),
    knoepfe: [...(aufgabe ? [{ text: 'Löschen', wert: 'weg', art: 'gefahr' }] : []), { text: 'Abbrechen', wert: null }, { text: 'Speichern', wert: 'ok', art: 'primaer', pruefe: () => text.value.trim() !== '' || (meldung('Bitte eintragen, was zu tun ist.', { art: 'fehler' }), false) }] });
  if (w === 'weg') return store.aendere('Offenen Punkt gelöscht', d => { d.aufgaben = d.aufgaben.filter(x => x.id !== a.id); });
  if (w !== 'ok') return;
  const felder = { text: text.value.trim(), frist: frist.value || null, notiz: notiz.value, bereichId: k ? k.bereichId : (ber.value || null) };
  store.aendere(aufgabe ? 'Offenen Punkt geändert' : 'Offenen Punkt angelegt', d => {
    const x = d.aufgaben.find(y => y.id === a.id);
    if (x) Object.assign(x, felder); else d.aufgaben.push({ ...a, ...felder });
  });
}

function abhaken(ctx, p, an) {
  const { store } = ctx;
  const jetzt = an ? heuteIso() : null;
  if (p.typ === 'buchung') aendereBuchung(store, p.id, { handlungsbedarf: { ...p.buchung.handlungsbedarf, erledigt: an, erledigtAm: jetzt } }, an ? 'Handlungsbedarf erledigt' : 'Handlungsbedarf wieder offen');
  else store.aendere(an ? 'Offener Punkt erledigt' : 'Offener Punkt wieder offen', d => { Object.assign(d.aufgaben.find(x => x.id === p.id), { erledigt: an, erledigtAm: jetzt }); });
  if (an) meldung('Erledigt.', { art: 'ok', aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
}

function render(el, ctx, params) {
  const { store } = ctx;
  const heute = heuteIso();
  const mitErledigten = params.erledigt === '1';
  const bereich = params.bereich || '';
  const punkte = offenePunkte(store.daten, { mitErledigten }).filter(p => !bereich || p.bereichId === bereich);
  const setze = p => { ctx.setzeParameter(p); ctx.app.zeigeSeite({ scrollBehalten: true }); };
  const offen = punkte.filter(p => !p.erledigt);
  const ueber = offen.filter(p => p.frist && p.frist < heute).length;
  const salden = ctx.app.modulAktiv('verrechnung') ? verrechnungsSalden(store.daten).filter(s => s.saldo) : [];
  const bank = ctx.app.modulAktiv('bankimport') ? store.daten.bankOffen.length : 0;

  const zeile = p => h('tr' + (p.erledigt ? '.erledigt' : p.frist && p.frist < heute ? '.ueberfaellig' : ''),
    h('td.sel', h('input', { type: 'checkbox', checked: p.erledigt, title: p.erledigt ? 'wieder öffnen' : 'abhaken = erledigt', onchange: e => abhaken(ctx, p, e.target.checked) })),
    h('td.frist', p.frist ? datum(p.frist) : h('span.leise', 'ohne Frist'), p.frist && p.frist < heute && !p.erledigt ? h('div.klein', 'überfällig') : null),
    h('td', h('strong', p.text), p.notiz ? h('div.klein.leise', p.notiz) : null, p.erledigt && p.erledigtAm ? h('div.klein.leise', 'erledigt am ' + datum(p.erledigtAm)) : null),
    h('td.klein', p.typ === 'buchung' ? [`Buchung ${datum(p.buchung.datum)} · ${p.kostenart?.name || ''} · ${betrag(p.buchung.betrag)} €`] : p.typ === 'kostenart' ? ['Kostenart ', p.kostenart?.name] : 'Aufgabe'),
    h('td.leise', store.bereich(p.bereichId)?.name || ''),
    h('td', p.typ === 'buchung'
      ? h('a', { href: `#/journal?jahr=${p.buchung.datum.slice(0, 4)}&hb=1` }, 'im Journal')
      : h('button.symbol', { type: 'button', title: 'Bearbeiten', onclick: () => aufgabeDialog(ctx, { aufgabe: p.aufgabe }) }, '✎')));

  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Offene Punkte'),
      h('div.aktionen', h('button.primaer', { type: 'button', onclick: () => aufgabeDialog(ctx) }, '+ Neuer Punkt'),
        h('button', { type: 'button', onclick: () => ctx.drucke('offenepunkte', {}) }, '🖨 Drucken'))),
    h('div.filterleiste',
      h('label.feld', h('span', 'Bereich'), h('select', { onchange: e => setze({ bereich: e.target.value }) }, optionen(store.bereicheSortiert().map(b => ({ wert: b.id, text: b.name })), bereich, { leer: 'alle' }))),
      h('label.check', h('input', { type: 'checkbox', checked: mitErledigten, onchange: e => setze({ erledigt: e.target.checked ? '1' : '' }) }), ' erledigte anzeigen'),
      h('span.filter-info', `${offen.length} offen${ueber ? `, ${ueber} überfällig` : ''}`)),
    h('section.karte',
      punkte.length ? h('div.tabelle-scroll', h('table.einfach.offene-punkte', h('thead', h('tr', h('th'), h('th', 'Frist'), h('th', 'Was'), h('th', 'Bezug'), h('th', 'Bereich'), h('th'))), h('tbody', punkte.map(zeile))))
        : h('p.leer', 'Keine offenen Punkte. 🎉'),
      h('p.fussnote', 'Handlungsbedarf an einer Buchung: im Journal über ⚑. An einer Kostenart: in der Monatsmatrix Rechtsklick auf den Zeilennamen.')),
    salden.length || bank ? h('section.karte', h('h2', 'Außerdem offen'),
      h('ul.hinweise',
        salden.map(s => h('li', h('a', { href: '#/verrechnung' }, `${store.bereich(s.schuldnerId)?.name} schuldet ${store.bereich(s.glaeubigerId)?.name} ${betrag(ausCent(s.saldo))} €`), ' (interne Verrechnung)')),
        bank ? h('li', h('a', { href: '#/bank' }, `${bank} Umsätze in der Prüfliste der Kontoauszüge`)) : null)) : null,
  );
}

function druck(el, ctx) {
  const { store } = ctx;
  const heute = heuteIso();
  const punkte = offenePunkte(store.daten);
  const salden = verrechnungsSalden(store.daten).filter(s => s.saldo);
  anhaengen(el,
    h('table.druck-tabelle', h('thead', h('tr', h('th', 'Frist'), h('th', 'Was'), h('th', 'Bezug'), h('th', 'Bereich'), h('th', 'erledigt'))),
      h('tbody', punkte.map(p => h('tr', h('td' + (p.frist && p.frist < heute ? '.neg' : ''), p.frist ? datum(p.frist) : '–'), h('td', p.text, p.notiz ? h('div.komm', p.notiz) : null),
        h('td.komm', p.typ === 'buchung' ? `Buchung ${datum(p.buchung.datum)} ${p.kostenart?.name || ''} ${betrag(p.buchung.betrag)} €` : p.kostenart?.name || ''), h('td', store.bereich(p.bereichId)?.name || ''), h('td', '☐'))))),
    salden.length ? [h('h2', 'Offene interne Verrechnungen'), h('ul', salden.map(s => h('li', `${store.bereich(s.schuldnerId)?.name} schuldet ${store.bereich(s.glaeubigerId)?.name} ${betrag(ausCent(s.saldo))} €`)))] : null,
  );
}

export default {
  id: 'offen',
  titel: 'Offene Punkte',
  beschreibung: 'Handlungsbedarf mit Frist an Buchungen und Kostenarten, freie Aufgaben, abhaken.',
  reihenfolge: 70,
  aufgabeDialog,
  seiten: [{ pfad: 'offen', titel: 'Offene Punkte', symbol: '⚑', reihenfolge: 70, render }],
  berichte: [{ id: 'offenepunkte', titel: 'Offene Punkte', format: 'hoch', render: druck }],
  kacheln: [{ titel: 'Offene Punkte', reihenfolge: 30, render(el, ctx) {
    const heute = heuteIso();
    const p = offenePunkte(ctx.store.daten).slice(0, 5);
    anhaengen(el, p.length ? h('ul.hinweise', p.map(x => h('li' + (x.frist && x.frist < heute ? '.rot' : ''), x.frist ? datum(x.frist) + ': ' : '', x.text))) : h('p.ok', '✓ nichts offen'), h('a', { href: '#/offen' }, 'Alle →'));
  } }],
  hinweise(ctx) {
    const heute = heuteIso();
    const p = offenePunkte(ctx.store.daten);
    if (!p.length) return [];
    const ueber = p.filter(x => x.frist && x.frist < heute).length;
    return [{ art: ueber ? 'rot' : '', text: `Offene Punkte: ${p.length} offen${ueber ? `, ${ueber} überfällig` : ''}`, link: '#/offen' }];
  },
};
