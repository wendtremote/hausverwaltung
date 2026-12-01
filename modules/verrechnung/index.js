// Modul: Interne Verrechnung – wer schuldet welchem Bereich wie viel, mit Protokoll und Ausgleich per Klick.
import { anhaengen, h, optionen, meldung, dialog } from '../../core/ui.js';
import { betrag, ausCent, datum, heuteIso, parseBetrag } from '../../core/format.js';
import { neueId } from '../../core/model.js';
import { verrechnungsSalden, gegenBereichVon } from './rechnen.js';

const ART_TEXT = { zahlung: 'über fremdes Konto', umbuchung: 'Umbuchung', ausgleich: 'Ausgleich per Klick' };

function bezug(ctx, p) {
  const { store } = ctx;
  if (p.art === 'ausgleich') return p.ausgleich.notiz || 'Ausgleich';
  const b = p.buchung;
  const teile = [p.kostenart?.name || '?'];
  if (p.art === 'zahlung') teile.push(`(${store.bereich(b.bereichId)?.name}, ${p.cent && b.kontoId ? 'Konto ' + (store.konto(b.kontoId)?.name || b.kontoId) : ''})`);
  if (p.gegenbuchung) teile.push('· Gegenbuchung ' + datum(p.gegenbuchung.datum));
  if (b.kommentar) teile.push('· ' + b.kommentar.slice(0, 60));
  return teile.join(' ');
}

async function ausgleichen(ctx, s) {
  const { store } = ctx;
  const bt = h('input.betrag', { type: 'text', inputmode: 'decimal', value: betrag(ausCent(s.saldo)) });
  const dt = h('input.datum', { type: 'date', value: heuteIso() });
  const nz = h('input', { type: 'text', placeholder: 'z. B. Überweisung vom … oder „verrechnet“', style: { width: '100%' } });
  const w = await dialog({ titel: 'Verrechnung ausgleichen', inhalt: h('div.formular',
    h('p', `${store.bereich(s.schuldnerId)?.name} schuldet ${store.bereich(s.glaeubigerId)?.name} ${betrag(ausCent(s.saldo))} €.`),
    h('label', 'Betrag', bt), h('label', 'Datum', dt), h('label', 'Notiz', nz),
    h('p.hilfe', 'Für eine echte Überweisung zwischen den Konten genügt der Kontoauszug-Import: die Umbuchung wird dort erkannt. Dieser Knopf ist für Ausgleiche ohne Überweisung (z. B. „verrechnet mit …“).')),
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Ausgleichen', wert: true, art: 'primaer', pruefe: () => { const v = parseBetrag(bt.value); return v > 0 || (meldung('Bitte einen Betrag eingeben.', { art: 'fehler' }), false); } }] });
  if (!w) return;
  store.aendere('Verrechnung ausgeglichen', d => { d.ausgleiche.push({ id: neueId('aus'), datum: dt.value || heuteIso(), schuldnerId: s.schuldnerId, glaeubigerId: s.glaeubigerId, betrag: parseBetrag(bt.value), notiz: nz.value }); });
  meldung('Ausgleich gebucht.', { art: 'ok', aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
}

function protokoll(ctx, s, { druck = false } = {}) {
  const { store } = ctx;
  let lauf = 0;
  return h('table' + (druck ? '.druck-tabelle' : '.einfach.protokoll'),
    h('thead', h('tr', h('th', 'Datum'), h('th', 'Art'), h('th', 'Bezug'), h('th', 'Schuldner → Gläubiger'), h('th.zahl', 'Betrag'), h('th.zahl', `Saldo (${store.bereich(s.b)?.name} schuldet)`), h('th', 'Status'), druck ? null : h('th'))),
    h('tbody', s.posten.map(p => {
      lauf += p.vz * p.cent;
      return h('tr' + (p.ausgeglichen ? '.ausgeglichen' : ''),
        h('td', datum(p.datum)), h('td', ART_TEXT[p.art]), h('td.klein', bezug(ctx, p)),
        h('td', `${store.bereich(p.schuldnerId)?.name} → ${store.bereich(p.glaeubigerId)?.name}`),
        h('td.zahl', betrag(ausCent(p.cent))), h('td.zahl' + (lauf < 0 ? '.neg' : ''), betrag(ausCent(lauf))),
        h('td', p.ausgeglichen ? '✓ ausgeglichen' : p.rest < p.cent ? `offen ${betrag(ausCent(p.rest))}` : 'offen'),
        druck ? null : h('td', p.art === 'ausgleich' ? h('button.symbol.loeschen', { type: 'button', title: 'Ausgleich löschen', onclick: () => store.aendere('Ausgleich gelöscht', d => { d.ausgleiche = d.ausgleiche.filter(a => a.id !== p.ausgleich.id); }) }, '🗑')
          : h('a', { href: `#/journal?jahr=${p.datum.slice(0, 4)}&text=${encodeURIComponent(p.buchung.kommentar || '')}&kostenartId=${p.buchung.kostenartId}` }, '→')));
    })));
}

function render(el, ctx) {
  const { store } = ctx;
  const salden = verrechnungsSalden(store.daten);
  const offen = salden.filter(s => s.saldo);
  const umbArten = store.daten.kostenarten.filter(k => k.gruppeId === 'umbuchung' && !k.eigeneKonten && store.daten.buchungen.some(b => b.kostenartId === k.id));
  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Interne Verrechnung'),
      h('div.aktionen', h('button', { type: 'button', onclick: () => ctx.drucke('verrechnung', {}) }, '🖨 Drucken'))),
    h('p.hilfe', 'Zahlt ein Konto für einen anderen Bereich (z. B. Grundsteuer von Haus 2 über das Konto von Haus 1), schuldet der andere Bereich den Betrag. Umbuchungen zwischen den Bereichen gleichen das aus. Das Ergebnis jedes Bereichs bleibt davon unberührt.'),
    h('section.karte', h('h2', 'Offene Salden'),
      offen.length ? h('table.einfach.salden', h('tbody', offen.map(s => h('tr',
        h('td', h('strong', store.bereich(s.schuldnerId)?.name), ' schuldet ', h('strong', store.bereich(s.glaeubigerId)?.name)),
        h('td.zahl.gross', betrag(ausCent(s.saldo)) + ' €'),
        h('td', h('button.primaer.klein', { type: 'button', onclick: () => ausgleichen(ctx, s) }, 'Ausgleichen …')))))) : h('p.ok', '✓ Keine offenen Verrechnungen zwischen den Bereichen.')),
    salden.map(s => h('section.karte', h('h2', `${store.bereich(s.a)?.name} ↔ ${store.bereich(s.b)?.name}`, h('small.leise', ` · ${s.posten.length} Posten`)),
      h('div.tabelle-scroll', protokoll(ctx, s)))),
    !salden.length ? h('p.leer', 'Noch keine Verrechnungsposten. Sie entstehen, wenn eine Buchung über ein Konto eines anderen Bereichs läuft (Heimatbereich unter Einstellungen → Konten) oder bei Umbuchungen zwischen den Bereichen.') : null,
    umbArten.length ? h('section.karte', h('h2', 'Umbuchungen zwischen Bereichen'),
      h('p.hilfe', 'Für jede Umbuchungs-Zeile: an welchen Bereich geht das Geld? Positiver Betrag = Geld geht an den Gegenbereich, negativer = kommt von dort. Eine passende Gegenbuchung im anderen Bereich wird nicht doppelt gezählt.'),
      h('table.einfach', h('tbody', umbArten.map(k => h('tr', h('td', store.bereich(k.bereichId)?.name), h('td', k.name),
        h('td', h('select', { onchange: e => store.aendere('Gegenbereich geändert', d => { d.kostenarten.find(x => x.id === k.id).gegenBereichId = e.target.value; }) },
          optionen(store.bereicheSortiert().filter(b => b.id !== k.bereichId).map(b => ({ wert: b.id, text: '→ ' + b.name })), gegenBereichVon(k, store.daten) || '', { leer: '– nur Gegenbuchung / kein Bereich –' })))))))) : null,
  );
}

function druck(el, ctx) {
  const { store } = ctx;
  const salden = verrechnungsSalden(store.daten);
  anhaengen(el,
    h('h2', 'Offene Salden'),
    salden.some(s => s.saldo) ? h('table.druck-tabelle', h('tbody', salden.filter(s => s.saldo).map(s => h('tr', h('td', `${store.bereich(s.schuldnerId)?.name} schuldet ${store.bereich(s.glaeubigerId)?.name}`), h('td.zahl', betrag(ausCent(s.saldo)) + ' €'))))) : h('p', 'Keine offenen Salden.'),
    salden.map(s => [h('h2', `Protokoll ${store.bereich(s.a)?.name} ↔ ${store.bereich(s.b)?.name}`), protokoll(ctx, s, { druck: true })]),
  );
}

export default {
  id: 'verrechnung',
  titel: 'Interne Verrechnung',
  beschreibung: 'Schulden zwischen den Bereichen, wenn ein Konto für einen anderen Bereich zahlt.',
  reihenfolge: 60,
  seiten: [{ pfad: 'verrechnung', titel: 'Verrechnung', symbol: '⇄', reihenfolge: 60, menue: 'mehr', render }],
  berichte: [{ id: 'verrechnung', titel: 'Interne Verrechnung', format: 'quer', render: druck }],
  kacheln: [{ titel: 'Interne Verrechnung', reihenfolge: 50, render(el, ctx) {
    const offen = verrechnungsSalden(ctx.store.daten).filter(s => s.saldo);
    anhaengen(el, offen.length ? h('ul.hinweise', offen.map(s => h('li', `${ctx.store.bereich(s.schuldnerId)?.name} schuldet ${ctx.store.bereich(s.glaeubigerId)?.name}: `, h('strong', betrag(ausCent(s.saldo)) + ' €')))) : h('p.ok', '✓ ausgeglichen'), h('a', { href: '#/verrechnung' }, 'Details →'));
  } }],
  hinweise(ctx) {
    return verrechnungsSalden(ctx.store.daten).filter(s => s.saldo).map(s => ({ art: 'info', text: `Verrechnung offen: ${ctx.store.bereich(s.schuldnerId)?.name} schuldet ${ctx.store.bereich(s.glaeubigerId)?.name} ${betrag(ausCent(s.saldo))} €`, link: '#/verrechnung' }));
  },
};
