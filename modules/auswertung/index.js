// Modul: Auswertungen – Jahresübersicht, Jahresvergleich, Vermögensübersicht, Steuerliste (Anlage V), Export nach Excel und CSV.
import { anhaengen, h, optionen, meldung, herunterladen, kontextmenue } from '../../core/ui.js';
import { betrag, ausCent, datum, heuteIso, MONATE_KURZ } from '../../core/format.js';
import { matrix, filtereBuchungen } from '../../core/calc.js';
import { xlsx, csv } from '../../core/xlsx.js';
import { jahresUebersicht, jahresVergleich, vermoegen, steuerliste, steuerKategorie, STEUER_KATEGORIEN } from './rechnen.js';

const e = c => betrag(ausCent(c));
const eu = c => ausCent(c); // für Excel: Zahl in Euro
const TABS = { jahr: 'Jahresübersicht', vergleich: 'Jahresvergleich', vermoegen: 'Vermögen', steuer: 'Steuerliste' };

function stand(ctx, params) {
  const { store } = ctx;
  const jahr = +(params.jahr || new Date().getFullYear());
  const jahrA = +(params.a || jahr - 1), jahrB = +(params.b || jahr);
  const jahre = [...new Set([...store.jahre(), jahr, jahrA, jahrB])].sort((a, b) => a - b);
  const haeuser = store.bereicheSortiert().filter(b => b.id !== 'privat');
  return {
    tab: TABS[params.tab] ? params.tab : 'jahr',
    jahr, jahre,
    modus: params.modus === 'prognose' ? 'prognose' : 'ist',
    bereichId: params.bereich || haeuser[0]?.id || store.bereicheSortiert()[0]?.id,
    stichtag: params.stichtag || heuteIso(),
    jahrA, jahrB,
  };
}

// ---------- Tabellen (Bildschirm und Druck nutzen dieselben) ----------
function tabelleJahr(ctx, s, { druck = false } = {}) {
  const { store } = ctx;
  const ue = jahresUebersicht(store.daten, s.jahr, { modus: s.modus });
  const ges = ue.reduce((x, b) => ({ ein: x.ein + b.einnahmen, aus: x.aus + b.ausgaben, erg: x.erg + b.ergebnis }), { ein: 0, aus: 0, erg: 0 });
  return [
    h('table' + (druck ? '.druck-tabelle' : '.einfach.auswertung'),
      h('thead', h('tr', h('th', 'Bereich'), h('th.zahl', 'Einnahmen'), h('th.zahl', 'Ausgaben'), h('th.zahl', 'Ergebnis'), h('th.zahl', 'davon verliehen'))),
      h('tbody', ue.map(b => h('tr', h('td', b.bereich.name), h('td.zahl', e(b.einnahmen)), h('td.zahl', e(b.ausgaben)), h('td.zahl' + (b.ergebnis < 0 ? '.neg' : ''), h('strong', e(b.ergebnis))), h('td.zahl.leise', b.verliehen ? e(b.verliehen) : '')))),
      h('tfoot', h('tr', h('th', 'Gesamt'), h('th.zahl', e(ges.ein)), h('th.zahl', e(ges.aus)), h('th.zahl' + (ges.erg < 0 ? '.neg' : ''), e(ges.erg)), h('th')))),
    ue.map(b => h(druck ? 'div.druck-block' : 'section.karte', h(druck ? 'h3' : 'h2', b.bereich.name, h('small.leise', ` · Ergebnis ${e(b.ergebnis)} €`)),
      b.gruppen.length ? h('table' + (druck ? '.druck-tabelle' : '.einfach.auswertung'), h('tbody', b.gruppen.map(g => [
        h('tr.gruppe', h('td', h('strong', g.gruppe.name)), h('td.zahl', h('strong', e(g.summe)))),
        g.zeilen.filter(z => z.summe).map(z => h('tr', h('td.einzug', z.kostenart.name), h('td.zahl', e(z.summe)))),
      ]))) : h('p.leer', 'Keine Buchungen in diesem Jahr.'))),
  ];
}

function tabelleVergleich(ctx, s, { druck = false } = {}) {
  const { store } = ctx;
  const jahre = s.jahre.filter(j => j <= Math.max(s.jahrA, s.jahrB)).slice(-5);
  const v = jahresVergleich(store.daten, jahre, { modus: s.modus });
  const vg = jahresVergleich(store.daten, [s.jahrA, s.jahrB], { modus: s.modus });
  const T = 'table' + (druck ? '.druck-tabelle' : '.einfach.auswertung');
  const diff = (a, b) => { const d = b - a; return h('td.zahl' + (d > 0 ? '.pos' : d < 0 ? '.neg' : ''), d ? (d > 0 ? '+' : '') + e(d) : '–'); };
  return [
    h(druck ? 'h3' : 'h2', 'Ergebnis je Jahr'),
    h(T, h('thead', h('tr', h('th', 'Bereich'), v.proJahr.map(p => h('th.zahl', p.jahr)))),
      h('tbody', store.bereicheSortiert().map(b => h('tr', h('td', b.name), v.proJahr.map(p => { const c = p.e.je[b.id]?.ergebnis || 0; return h('td.zahl' + (c < 0 ? '.neg' : ''), e(c)); })))),
      h('tfoot', h('tr', h('th', 'Gesamt'), v.proJahr.map(p => h('th.zahl', e(p.e.gesamt.ergebnis)))))),
    h(druck ? 'h3' : 'h2', `${s.jahrA} gegen ${s.jahrB} nach Gruppen und Kostenarten`),
    h(T, h('thead', h('tr', h('th', 'Bereich'), h('th', 'Gruppe / Kostenart'), h('th.zahl', s.jahrA), h('th.zahl', s.jahrB), h('th.zahl', 'Differenz'))),
      h('tbody', vg.gruppen.map(g => [
        h('tr.gruppe', h('td', g.bereich.name), h('td', h('strong', g.gruppe.name)), h('td.zahl', e(g.a)), h('td.zahl', e(g.b)), diff(g.a, g.b)),
        g.zeilen.map(z => h('tr', h('td'), h('td.einzug', z.kostenart.name), h('td.zahl', e(z.a)), h('td.zahl', e(z.b)), diff(z.a, z.b))),
      ]))),
  ];
}

function tabelleVermoegen(ctx, s, { druck = false } = {}) {
  const { store } = ctx;
  const v = vermoegen(store.daten, { stichtag: s.stichtag });
  const T = 'table' + (druck ? '.druck-tabelle' : '.einfach.auswertung');
  const mitRest = v.darlehen.filter(d => d.rest !== null);
  return [
    h(T, h('thead', h('tr', h('th', 'Konten und Kasse'), h('th', 'Bereich'), h('th.zahl', 'Stand'))),
      h('tbody', v.konten.map(k => h('tr', h('td', k.konto.name, k.konto.aufgeloest ? h('small.leise', ' (aufgelöst)') : null), h('td', store.bereich(k.konto.heimatBereichId)?.name || ''),
        h('td.zahl' + (k.cent < 0 ? '.neg' : ''), k.bekannt ? e(k.cent) : h('span.leise', 'Anfangsbestand fehlt'))))),
      h('tfoot', h('tr', h('th', 'Summe Konten'), h('th'), h('th.zahl', e(v.summeKonten))))),
    v.forderungen.liste.some(f => f.saldo) ? h(T, h('thead', h('tr', h('th', 'Forderungen (verliehen an)'), h('th.zahl', 'offen'))),
      h('tbody', v.forderungen.liste.filter(f => f.saldo).map(f => h('tr', h('td', f.name), h('td.zahl', e(f.saldo))))),
      h('tfoot', h('tr', h('th', 'Summe Forderungen'), h('th.zahl', e(v.summeForderungen))))) : null,
    mitRest.length ? h(T, h('thead', h('tr', h('th', 'Bankdarlehen (Restschuld)'), h('th.zahl', 'Restschuld'))),
      h('tbody', mitRest.map(d => h('tr', h('td', d.darlehen.name), h('td.zahl.neg', '−' + e(d.rest))))),
      h('tfoot', h('tr', h('th', 'Summe Schulden'), h('th.zahl', '−' + e(v.summeSchulden))))) : null,
    h(T, h('tbody', h('tr.gross', h('th', `Vermögen netto am ${datum(v.stichtag)}`), h('th.zahl' + (v.netto < 0 ? '.neg' : ''), e(v.netto) + ' €')))),
    h('p.fussnote', 'Ohne Immobilienwerte. ',
      v.darlehen.some(d => d.rest === null) ? 'Darlehen ohne eingetragene Restschuld sind nicht abgezogen. ' : '',
      v.konten.some(k => !k.bekannt) ? 'Konten ohne Anfangsbestand fehlen in der Summe (Einstellungen → Konten, oder Kontoauszug mit Saldo importieren).' : ''),
  ];
}

function tabelleSteuer(ctx, s, { druck = false, bearbeiten = false } = {}) {
  const { store } = ctx;
  const st = steuerliste(store.daten, s.bereichId, s.jahr);
  const katWahl = k => h('select.klein', { title: 'Steuerkategorie ändern', onchange: ev => store.aendere('Steuerkategorie geändert', d => { const x = d.kostenarten.find(y => y.id === k.id); x.steuerKategorie = ev.target.value || null; }) },
    optionen(Object.entries(STEUER_KATEGORIEN).map(([id, kat]) => ({ wert: id, text: kat.text.split(' (')[0] })), k.steuerKategorie || '', { leer: `automatisch (${STEUER_KATEGORIEN[steuerKategorie({ ...k, steuerKategorie: null }, store.gruppe(k.gruppeId))].text.split(' (')[0]})` }));
  const leer = bearbeiten ? h('td') : null;
  const block = seite => st.kategorien.filter(k => k.seite === seite && (k.summe || !druck)).map(k => [
    h('tr.gruppe', h('td', h('strong', k.text), k.hinweis ? h('div.klein.leise', k.hinweis) : null), h('td.zahl', h('strong', e(k.summe))), leer),
    k.zeilen.map(z => h('tr', h('td.einzug', z.kostenart.name, h('small.leise', ` · ${z.anzahl} Zahlung${z.anzahl === 1 ? '' : 'en'}`)), h('td.zahl', e(z.summe)), bearbeiten ? h('td', katWahl(z.kostenart)) : null)),
  ]);
  const abschnitt = t => h('tr.abschnitt', h('th', { colspan: bearbeiten ? 3 : 2 }, t));
  const summe = (t, c, gross = false) => h('tr.summe' + (gross ? '.gross' : ''), h('th', t), h('th.zahl' + (c < 0 ? '.neg' : ''), e(c) + (gross ? ' €' : '')), bearbeiten ? h('th') : null);
  return [
    h('table' + (druck ? '.druck-tabelle' : '.einfach.auswertung.steuer'),
      h('thead', h('tr', h('th', 'Position'), h('th.zahl', 'Betrag'), bearbeiten ? h('th', 'Kategorie der Kostenart') : null)),
      h('tbody',
        abschnitt('Einnahmen'), block('ein'), summe('Summe Einnahmen', st.einnahmen),
        abschnitt('Werbungskosten'), block('aus'), summe('Summe Werbungskosten', st.werbungskosten),
        summe(st.ueberschuss >= 0 ? 'Überschuss' : 'Verlust', st.ueberschuss, true),
        abschnitt('Nur zur Information'), block('info'))),
    st.kategorien.find(k => k.id === 'umlagen').summe === 0 && st.einnahmen > 0 ? h('p.hilfe', 'Hinweis: Miete und Nebenkosten sind hier zusammen gebucht (wie in der alten Tabelle). In der Anlage V stehen die Umlagen getrennt; die Summe der Einnahmen bleibt gleich.') : null,
    h('p.fussnote', 'Nur bezahlte Beträge im Kalenderjahr (Zu- und Abflussprinzip). Nicht enthalten: Abschreibung (AfA) des Gebäudes. Die Zuordnung ist ein Vorschlag als Grundlage für die Steuererklärung, keine Steuerberatung.'),
  ];
}

// ---------- Export ----------
function journalZeilen(store, jahr) {
  const liste = filtereBuchungen(store.daten, { von: `${jahr}-01-01`, bis: `${jahr}-12-31`, sortierung: 'alt' });
  return [[{ fett: true, text: 'Datum' }, { fett: true, text: 'Bereich' }, { fett: true, text: 'Gruppe' }, { fett: true, text: 'Kostenart' }, { fett: true, text: 'Betrag' }, { fett: true, text: 'Konto' }, { fett: true, text: 'Status' }, { fett: true, text: 'Kommentar' }],
    ...liste.map(b => { const k = store.kostenart(b.kostenartId); return [datum(b.datum), store.bereich(b.bereichId)?.name || '', store.gruppe(k?.gruppeId)?.name || '', k?.name || '', b.betrag, store.konto(b.kontoId)?.name || '', b.status, b.kommentar || '']; })];
}

function matrixZeilen(store, bereichId, jahr, modus) {
  const m = matrix(store.daten, bereichId, jahr, { modus });
  const f = t => ({ fett: true, text: t });
  const out = [[f('Kostenart'), ...MONATE_KURZ.map(f), f('Summe')]];
  for (const g of m.gruppen) {
    out.push([f(g.gruppe.name), ...g.summen.map(eu), eu(g.summe)]);
    for (const z of g.zeilen) out.push(['  ' + z.kostenart.name, ...z.monate.map(c => c.cent ? eu(c.cent) : null), eu(z.summe)]);
    out.push([]);
  }
  out.push([f('Einnahmen'), ...m.einnahmen.map(eu), eu(m.summeEinnahmen)]);
  out.push([f('Ausgaben'), ...m.ausgaben.map(eu), eu(m.summeAusgaben)]);
  out.push([f('Ergebnis'), ...m.ergebnis.map(eu), eu(m.summeErgebnis)]);
  if (m.summeVerliehen) out.push([f('davon verliehen'), ...m.verliehen.map(eu), eu(m.summeVerliehen)]);
  return out;
}

function steuerZeilen(store, bereichId, jahr) {
  const st = steuerliste(store.daten, bereichId, jahr);
  const f = t => ({ fett: true, text: t });
  const out = [[f(`Steuerliste ${store.bereich(bereichId)?.name} ${jahr}`)], [f('Kategorie / Kostenart'), f('Betrag'), f('Anzahl'), f('Anlage V')]];
  for (const seite of ['ein', 'aus', 'info']) {
    out.push([f({ ein: 'Einnahmen', aus: 'Werbungskosten', info: 'Nicht abziehbar' }[seite])]);
    for (const k of st.kategorien.filter(x => x.seite === seite)) {
      out.push([f(k.text), eu(k.summe), null, k.hinweis]);
      for (const z of k.zeilen) out.push(['  ' + z.kostenart.name, eu(z.summe), z.anzahl]);
    }
    out.push([]);
  }
  out.push([f('Summe Einnahmen'), eu(st.einnahmen)], [f('Summe Werbungskosten'), eu(st.werbungskosten)], [f('Überschuss'), eu(st.ueberschuss)]);
  return out;
}

function uebersichtZeilen(store, s) {
  const f = t => ({ fett: true, text: t });
  const ue = jahresUebersicht(store.daten, s.jahr, { modus: s.modus });
  const out = [[f(`Jahresübersicht ${s.jahr}`)], [f('Bereich'), f('Einnahmen'), f('Ausgaben'), f('Ergebnis'), f('davon verliehen')]];
  for (const b of ue) out.push([b.bereich.name, eu(b.einnahmen), eu(b.ausgaben), eu(b.ergebnis), b.verliehen ? eu(b.verliehen) : null]);
  const v = jahresVergleich(store.daten, s.jahre.slice(-5), { modus: s.modus });
  out.push([], [f('Ergebnis je Jahr')], [f('Bereich'), ...v.proJahr.map(p => f(String(p.jahr)))]);
  for (const b of store.bereicheSortiert()) out.push([b.name, ...v.proJahr.map(p => eu(p.e.je[b.id]?.ergebnis || 0))]);
  out.push([f('Gesamt'), ...v.proJahr.map(p => eu(p.e.gesamt.ergebnis))]);
  return out;
}

export function exportiereExcel(ctx, s) {
  const { store } = ctx;
  const blaetter = [{ name: 'Übersicht', zeilen: uebersichtZeilen(store, s), breiten: [24, 14, 14, 14, 14, 14] }];
  for (const b of store.bereicheSortiert()) blaetter.push({ name: `${b.name} ${s.jahr}`, zeilen: matrixZeilen(store, b.id, s.jahr, s.modus), breiten: [34, ...Array(13).fill(11)] });
  for (const b of store.bereicheSortiert().filter(x => x.id !== 'privat')) blaetter.push({ name: `Steuer ${b.name}`, zeilen: steuerZeilen(store, b.id, s.jahr), breiten: [48, 14, 8, 60] });
  blaetter.push({ name: `Journal ${s.jahr}`, zeilen: journalZeilen(store, s.jahr), breiten: [11, 10, 20, 32, 12, 14, 9, 50] });
  herunterladen(`hausverwaltung_${s.jahr}.xlsx`, new Blob([xlsx(blaetter)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  meldung('Excel-Datei erstellt. Sie öffnet sich auch in LibreOffice (dort „Speichern unter … .ods“).', { art: 'ok', dauer: 6000 });
}

function exportiereCsv(ctx, s, was) {
  const { store } = ctx;
  const n = store.bereich(s.bereichId)?.name.replace(/\s+/g, '') || '';
  const [zeilen, name] = was === 'journal' ? [journalZeilen(store, s.jahr), `journal_${s.jahr}.csv`]
    : was === 'steuer' ? [steuerZeilen(store, s.bereichId, s.jahr), `steuerliste_${n}_${s.jahr}.csv`]
    : was === 'matrix' ? [matrixZeilen(store, s.bereichId, s.jahr, s.modus), `matrix_${n}_${s.jahr}.csv`]
    : [uebersichtZeilen(store, s), `jahresuebersicht_${s.jahr}.csv`];
  herunterladen(name, csv(zeilen), 'text/csv;charset=utf-8');
}

// ---------- Seite ----------
function render(el, ctx, params) {
  const { store } = ctx;
  const s = stand(ctx, params);
  const setze = p => { ctx.setzeParameter(p); ctx.app.zeigeSeite({ scrollBehalten: true }); };
  const tab = id => h('button' + (s.tab === id ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ tab: id }) }, TABS[id]);
  const jahrWahl = (key, wert) => h('select', { onchange: ev => setze({ [key]: ev.target.value }) }, optionen(s.jahre.map(j => ({ wert: j, text: j })), wert));
  const haeuser = store.bereicheSortiert();
  const filter = [];
  if (s.tab === 'jahr' || s.tab === 'steuer') filter.push(h('label.feld', h('span', 'Jahr'), jahrWahl('jahr', s.jahr)));
  if (s.tab === 'vergleich') filter.push(h('label.feld', h('span', 'Jahr A'), jahrWahl('a', s.jahrA)), h('label.feld', h('span', 'Jahr B'), jahrWahl('b', s.jahrB)));
  if (s.tab === 'steuer') filter.push(h('label.feld', h('span', 'Haus'), h('select', { onchange: ev => setze({ bereich: ev.target.value }) }, optionen(haeuser.map(b => ({ wert: b.id, text: b.name })), s.bereichId))));
  if (s.tab === 'vermoegen') filter.push(h('label.feld', h('span', 'Stichtag'), h('input.datum', { type: 'date', value: s.stichtag, onchange: ev => setze({ stichtag: ev.target.value }) })));
  if (s.tab === 'jahr' || s.tab === 'vergleich') filter.push(h('label.feld', h('span', 'Zählen'), h('select', { onchange: ev => setze({ modus: ev.target.value }) },
    optionen([{ wert: 'ist', text: 'nur bezahlte' }, { wert: 'prognose', text: 'mit geplanten (Prognose)' }], s.modus))));

  const inhalt = { jahr: () => tabelleJahr(ctx, s), vergleich: () => tabelleVergleich(ctx, s), vermoegen: () => tabelleVermoegen(ctx, s), steuer: () => tabelleSteuer(ctx, s, { bearbeiten: true }) }[s.tab]();
  const bericht = { jahr: 'jahresuebersicht', vergleich: 'jahresvergleich', vermoegen: 'vermoegen', steuer: 'steuerliste' }[s.tab];
  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Auswertungen'),
      h('div.aktionen',
        h('button', { type: 'button', onclick: () => ctx.drucke(bericht, { stand: s }) }, '🖨 Drucken'),
        h('button', { type: 'button', title: 'Übersicht, Monatsmatrix je Bereich, Steuerlisten und Journal des Jahres in einer Excel-Datei', onclick: () => exportiereExcel(ctx, s) }, '⇩ Excel'),
        h('button', { type: 'button', onclick: ev => csvMenue(ev, ctx, s) }, '⇩ CSV …'))),
    h('div.tabs', Object.keys(TABS).map(tab)),
    h('div.filterleiste', filter),
    s.tab === 'steuer' ? h('p.hilfe', 'Die Kategorie jeder Kostenart wird automatisch vorgeschlagen. Rechts in der Spalte „Kategorie“ lässt sie sich ändern; die Änderung gilt für alle Jahre.') : null,
    h('section.karte.auswertung', inhalt),
  );
}

function csvMenue(ev, ctx, s) {
  kontextmenue(ev, [
    { text: `Jahresübersicht ${s.jahr}`, fn: () => exportiereCsv(ctx, s, 'uebersicht') },
    { text: `Journal ${s.jahr} (alle Buchungen)`, fn: () => exportiereCsv(ctx, s, 'journal') },
    { text: `Monatsmatrix ${ctx.store.bereich(s.bereichId)?.name} ${s.jahr}`, fn: () => exportiereCsv(ctx, s, 'matrix') },
    { text: `Steuerliste ${ctx.store.bereich(s.bereichId)?.name} ${s.jahr}`, fn: () => exportiereCsv(ctx, s, 'steuer') },
  ]);
}

const druckStand = (ctx, opt) => opt.stand || stand(ctx, ctx.parameter());

export default {
  id: 'auswertung',
  titel: 'Auswertungen',
  beschreibung: 'Jahresübersicht, Jahresvergleich, Vermögensübersicht, Steuerliste (Anlage V), Export nach Excel und CSV.',
  reihenfolge: 80,
  seiten: [{ pfad: 'auswertung', titel: 'Auswertungen', symbol: '📊', reihenfolge: 80, render }],
  berichte: [
    { id: 'jahresuebersicht', titel: (ctx, o) => `Jahresübersicht ${druckStand(ctx, o).jahr}`, format: 'hoch', render: (el, ctx, o) => anhaengen(el, tabelleJahr(ctx, druckStand(ctx, o), { druck: true })) },
    { id: 'jahresvergleich', titel: (ctx, o) => `Jahresvergleich ${druckStand(ctx, o).jahrA} / ${druckStand(ctx, o).jahrB}`, format: 'hoch', render: (el, ctx, o) => anhaengen(el, tabelleVergleich(ctx, druckStand(ctx, o), { druck: true })) },
    { id: 'vermoegen', titel: (ctx, o) => `Vermögensübersicht ${datum(druckStand(ctx, o).stichtag)}`, format: 'hoch', render: (el, ctx, o) => anhaengen(el, tabelleVermoegen(ctx, druckStand(ctx, o), { druck: true })) },
    { id: 'steuerliste', titel: (ctx, o) => { const s = druckStand(ctx, o); return `Steuerliste ${ctx.store.bereich(s.bereichId)?.name} ${s.jahr} (Anlage V)`; }, format: 'hoch', render: (el, ctx, o) => anhaengen(el, tabelleSteuer(ctx, druckStand(ctx, o), { druck: true })) },
  ],
  kacheln: [{ titel: 'Vermögen', reihenfolge: 60, render(el, ctx) {
    const v = vermoegen(ctx.store.daten);
    anhaengen(el, h('p.mittel-zahl' + (v.netto < 0 ? '.neg' : ''), e(v.netto) + ' €'), h('p.klein.leise', `Konten ${e(v.summeKonten)} € · Forderungen ${e(v.summeForderungen)} €`), h('a', { href: '#/auswertung?tab=vermoegen' }, 'Details →'));
  } }],
};
