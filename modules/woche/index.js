// Modul: Samstags-Assistent – die wöchentliche Routine Schritt für Schritt, dazu der Wochenbericht (A4).
import { anhaengen, h } from '../../core/ui.js';
import { betrag, ausCent, datum, heuteIso, inCent } from '../../core/format.js';
import { indexe, kontostand } from '../../core/calc.js';
import { schlageVor } from '../bankimport/zuordnung.js';
import { plusTage } from '../auswertung/rechnen.js';
import { wochenbericht } from './rechnen.js';

const e = c => betrag(ausCent(c));
const WTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const tagKurz = iso => `${WTAGE[new Date(iso + 'T12:00:00Z').getUTCDay()]} ${datum(iso).slice(0, 6)}`;

/** Stand der Kontoauszüge: sichere und übrige Umsätze in der Prüfliste, letzter Abgleich je Konto */
function bankStand(daten) {
  const idx = indexe(daten);
  let gruen = 0, rest = 0;
  for (const u of daten.bankOffen || []) {
    const v = schlageVor(daten, u.kontoId, u, { idx });
    if (v.farbe === 'gebucht' && !u.wahl) continue;
    if (v.farbe === 'gruen' && !u.wahl) gruen++; else rest++;
  }
  const konten = daten.konten.filter(k => k.typ !== 'bar' && !k.aufgeloest).map(k => {
    const a = (k.abgleiche || []).at(-1);
    if (!a) return { konto: k, abgleich: null, diff: null };
    const app = kontostand(daten, k.id, { bis: a.datum }).cent;
    return { konto: k, abgleich: a, diff: inCent(a.stand) - app };
  });
  const eingelesen = (daten.bankOffen || []).map(u => u.eingelesenAm).concat(konten.map(k => k.abgleich?.datum)).filter(Boolean).sort().at(-1) || null;
  return { gruen, rest, konten, eingelesen };
}

function schritt(nr, titel, { fertig, text, aktion }) {
  return h('li.schritt' + (fertig ? '.fertig' : ''),
    h('span.schritt-nr', fertig ? '✓' : String(nr)),
    h('div.schritt-text', h('strong', titel), text ? h('div.klein', text) : null),
    aktion ? h('div.schritt-aktion', aktion) : null);
}

function render(el, ctx, params) {
  const { store } = ctx;
  const tag = params.tag || heuteIso();
  const wb = wochenbericht(store.daten, { tag });
  const bank = ctx.app.modulAktiv('bankimport') ? bankStand(store.daten) : null;
  const geh = n => ctx.navigiere('woche', { tag: plusTage(wb.woche.von, 7 * n) });
  const abgleichOffen = bank ? bank.konten.filter(k => k.abgleich && k.diff) : [];
  const ohneAbgleich = bank ? bank.konten.filter(k => !k.abgleich) : [];
  const ueberfaelligePunkte = wb.offen.filter(p => p.frist && p.frist <= wb.woche.bis);
  const link = (href, text) => h('a.knopf', { href }, text);
  const schritte = [];
  if (bank) {
    schritte.push(
      ['Kontoauszüge einlesen', { fertig: false, text: bank.eingelesen ? `Zuletzt eingelesen bzw. abgeglichen: ${datum(bank.eingelesen.slice(0, 10))}. Die CSV-Dateien der Banken herunterladen und hier hineinziehen.` : 'Die CSV-Dateien der Banken herunterladen und auf der Seite „Kontoauszüge“ hineinziehen.', aktion: link('#/bank', 'Kontoauszüge →') }],
      ['Sichere Umsätze (grün) bestätigen', { fertig: !bank.gruen, text: bank.gruen ? `${bank.gruen} Umsätze sind sicher erkannt: „Alle grünen auswählen“, dann „Übernehmen“.` : 'Keine sicheren Umsätze offen.', aktion: bank.gruen ? link('#/bank', 'Zur Prüfliste →') : null }],
      ['Restliche Umsätze zuordnen', { fertig: !bank.rest, text: bank.rest ? `${bank.rest} Umsätze brauchen eine Kostenart (gelb = Vorschlag, weiß = unbekannt).` : 'Prüfliste ist leer.', aktion: bank.rest ? link('#/bank', 'Zuordnen →') : null }],
      ['Kontostand abgleichen', { fertig: !abgleichOffen.length && !ohneAbgleich.length, text: [
        ...bank.konten.filter(k => k.abgleich).map(k => `${k.konto.name}: ${k.diff ? `Differenz ${e(k.diff)} €` : 'stimmt'} (${datum(k.abgleich.datum)})`),
        ...ohneAbgleich.map(k => `${k.konto.name}: noch nie abgeglichen`)].join(' · ') || 'Keine Bankkonten.', aktion: link('#/bank?ansicht=abgleich', 'Abgleich →') }],
    );
  }
  schritte.push(
    ['Mieten prüfen', { fertig: !wb.mieten.filter(m => m.art !== 'abweichung').length, text: wb.mieten.length ? wb.mieten.map(m => `${m.mieter.name}: ${m.art === 'fehlt' ? 'fehlt' : m.art === 'teil' ? 'Rest offen' : 'mehr gezahlt'} ${e(m.betrag)} €`).join(' · ') : 'Alle Mieten des Monats sind da.', aktion: link('#/mieter', 'Mieter →') }],
    ['Offene Punkte ansehen', { fertig: !ueberfaelligePunkte.length, text: wb.offen.length ? `${wb.offen.length} offen, davon ${ueberfaelligePunkte.length} fällig bis ${datum(wb.woche.bis)}.` : 'Nichts offen.', aktion: link('#/offen', 'Offene Punkte →') }],
    ['Wochenbericht drucken', { fertig: false, text: 'Eine A4-Seite: Geld der Woche, fehlende Mieten, was nächste Woche ansteht, offene Punkte und auffällige Beträge.', aktion: h('button.primaer', { type: 'button', onclick: () => ctx.drucke('wochenbericht', { tag }) }, '🖨 Wochenbericht') }],
  );

  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Samstags-Assistent'),
      h('div.aktionen',
        h('button', { type: 'button', onclick: () => geh(-1), title: 'Woche zurück' }, '‹'),
        h('strong.woche-titel', `KW ${wb.woche.kw}: ${datum(wb.woche.von)} – ${datum(wb.woche.bis)}`),
        h('button', { type: 'button', onclick: () => geh(1), title: 'Woche vor' }, '›'),
        tag !== heuteIso() ? h('button.klein', { type: 'button', onclick: () => ctx.navigiere('woche', {}) }, 'diese Woche') : null)),
    h('p.hilfe', 'Einmal pro Woche von oben nach unten abarbeiten. Erledigte Schritte bekommen einen Haken, sobald die App es erkennt.'),
    h('section.karte', h('ol.schritte', schritte.map(([t, o], i) => schritt(i + 1, t, o)))),
    h('div.spalten',
      h('section.karte', h('h2', 'Geld dieser Woche'),
        h('p', 'Eingänge ', h('strong.pos', e(wb.summeEin) + ' €'), ' · Ausgänge ', h('strong.neg', e(wb.summeAus) + ' €')),
        h('a', { href: `#/journal?jahr=alle&von=${wb.woche.von}&bis=${wb.woche.bis}` }, 'Buchungen der Woche im Journal →')),
      h('section.karte', h('h2', 'Auffällige Beträge'),
        wb.abweichungen.length ? h('ul.hinweise', wb.abweichungen.map(a => h('li', abweichungText(ctx, a)))) : h('p.ok', '✓ Keine auffälligen Abweichungen.'))),
  );
}

export function abweichungText(ctx, a) {
  const k = ctx.store.kostenart(a.buchung.kostenartId);
  return `${k?.name || '?'} (${ctx.store.bereich(a.buchung.bereichId)?.name}): ${betrag(a.buchung.betrag)} € statt üblich ${e(a.ueblich)} € (${a.diff > 0 ? '+' : ''}${e(a.diff)} €) am ${datum(a.buchung.datum)}`;
}

function druck(el, ctx, { tag = heuteIso() } = {}) {
  const { store } = ctx;
  const wb = wochenbericht(store.daten, { tag });
  const zeile = b => { const k = store.kostenart(b.kostenartId); return h('tr', h('td', tagKurz(b.datum)), h('td', store.bereich(b.bereichId)?.name), h('td', k?.name, b.kommentar ? h('div.komm', b.kommentar.slice(0, 80)) : null), h('td.zahl', betrag(b.betrag))); };
  const tabelle = (liste, leer, fuss) => liste.length ? h('table.druck-tabelle', h('tbody', liste.map(zeile)), fuss ? h('tfoot', h('tr', h('td', { colspan: 3 }, fuss[0]), h('td.zahl', fuss[1]))) : null) : h('p.leise', leer);
  const naechste = wb.naechste.buchungen;
  anhaengen(el,
    h('p', h('strong', `KW ${wb.woche.kw}: ${datum(wb.woche.von)} – ${datum(wb.woche.bis)}`), ` · Eingänge ${e(wb.summeEin)} € · Ausgänge ${e(wb.summeAus)} €`),
    h('div.wb-raster',
      h('div', h('h2', 'Eingänge der Woche'), tabelle(wb.eingaenge, 'Keine.', ['Summe', e(wb.summeEin)])),
      h('div', h('h2', 'Ausgänge der Woche'), tabelle(wb.ausgaenge, 'Keine.', ['Summe', e(wb.summeAus)]))),
    wb.sonstige.length ? [h('h2', 'Umbuchungen und Sonstiges'), tabelle(wb.sonstige, '')] : null,
    h('h2', 'Mieten'),
    wb.mieten.length ? h('ul', wb.mieten.map(m => h('li', `${m.mieter.name}${m.mieter.einheit ? ' (' + m.mieter.einheit + ')' : ''}: ${m.art === 'fehlt' ? 'Miete fehlt' : m.art === 'teil' ? 'noch offen' : 'mehr gezahlt als Soll'} ${e(m.betrag)} €`))) : h('p', '✓ Alle Mieten des Monats sind da.'),
    h('h2', `Steht an: ${datum(wb.naechste.von)} – ${datum(wb.naechste.bis)}`),
    tabelle(naechste, 'Keine geplanten Zahlungen.', naechste.length ? ['Summe', e(naechste.reduce((s, b) => s + inCent(b.betrag), 0))] : null),
    wb.ueberfaellig.length ? [h('h2.neg', `Überfällig (${wb.ueberfaellig.length})`), tabelle(wb.ueberfaellig.slice(0, 15), '')] : null,
    h('h2', 'Auffällige Beträge'),
    wb.abweichungen.length ? h('ul', wb.abweichungen.map(a => h('li', abweichungText(ctx, a)))) : h('p', 'Keine.'),
    h('h2', 'Offene Punkte'),
    wb.offen.length ? h('table.druck-tabelle', h('tbody', wb.offen.slice(0, 15).map(p => h('tr', h('td', '☐'), h('td' + (p.frist && p.frist < heuteIso() ? '.neg' : ''), p.frist ? datum(p.frist) : '–'), h('td', p.text), h('td', store.bereich(p.bereichId)?.name || ''))))) : h('p', 'Keine.'),
    wb.bankOffen ? h('p.fussnote', `${wb.bankOffen} Umsätze liegen noch in der Prüfliste der Kontoauszüge.`) : null,
  );
}

export default {
  id: 'woche',
  titel: 'Samstags-Assistent',
  beschreibung: 'Wöchentliche Routine Schritt für Schritt und Wochenbericht (A4) mit auffälligen Beträgen.',
  reihenfolge: 15,
  seiten: [{ pfad: 'woche', titel: 'Samstag', symbol: '📅', reihenfolge: 15, render }],
  berichte: [{ id: 'wochenbericht', titel: (ctx, o) => { const w = wochenbericht(ctx.store.daten, { tag: o.tag || heuteIso() }).woche; return `Wochenbericht KW ${w.kw} (${datum(w.von)} – ${datum(w.bis)})`; }, format: 'hoch', render: druck }],
  hinweise(ctx) {
    const wb = wochenbericht(ctx.store.daten);
    return wb.abweichungen.slice(0, 3).map(a => ({ art: 'gelb', text: 'Auffälliger Betrag: ' + abweichungText(ctx, a), link: '#/woche' }));
  },
};
