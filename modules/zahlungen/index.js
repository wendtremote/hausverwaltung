// Modul: Wiederkehrende und geplante Zahlungen – Vorlagen, Anstehende Zahlungen, mit einem Klick bezahlt.
import { anhaengen, h, optionen, meldung, bestaetige } from '../../core/ui.js';
import { betrag, ausCent, datum, MONATE_KURZ, heuteIso, parseBetrag } from '../../core/format.js';
import { neueVorlage } from '../../core/model.js';
import { kostenartOptionen, kontoOptionen, aendereBuchung, loescheBuchungen } from '../../core/widgets.js';
import { erzeugeGeplante, anstehend, termine, horizont, vorlagenVorschlaege } from './rechnen.js';

const RHYTHMUS = { monatlich: 'monatlich', quartalsweise: 'quartalsweise', halbjaehrlich: 'halbjährlich', jaehrlich: 'jährlich', frei: 'frei (Monate wählen)' };

/** Erzeugt fehlende geplante Buchungen (als rückgängig machbare Änderung) */
export function aktualisiereGeplante(store, { leise = true } = {}) {
  const probe = structuredClone(store.daten);
  const n = erzeugeGeplante(probe);
  if (!n) { if (!leise) meldung('Alle geplanten Zahlungen sind bereits angelegt.'); return 0; }
  store.aendere(`${n} geplante Zahlung(en) aus Vorlagen angelegt`, d => { erzeugeGeplante(d); });
  if (!leise) meldung(`${n} geplante Zahlung(en) angelegt.`, { art: 'ok', aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
  return n;
}

function zahlZeile(ctx, b, heute) {
  const { store } = ctx;
  const k = store.kostenart(b.kostenartId);
  const g = store.gruppe(k?.gruppeId);
  const feld = h('input.betrag', { type: 'text', value: betrag(b.betrag), title: 'Betrag vor dem Bezahlen korrigierbar', 'data-fokus': b.id + ':betrag' });
  const konto = h('select', { 'data-fokus': b.id + ':konto' }, kontoOptionen(store, b.kontoId));
  const datumFeld = h('input.datum', { type: 'date', value: b.datum < heute ? heute : b.datum, title: 'Zahlungsdatum' });
  const bezahlt = () => {
    const v = parseBetrag(feld.value);
    if (v === null) return meldung('Ungültiger Betrag', { art: 'fehler' });
    aendereBuchung(store, b.id, { status: 'bezahlt', betrag: v, kontoId: konto.value || null, datum: datumFeld.value || b.datum }, `Bezahlt: ${k?.name}`);
    meldung(`${k?.name}: als bezahlt gebucht.`, { art: 'ok', aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
  };
  feld.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); bezahlt(); } });
  return h('tr' + (b.datum < heute ? '.ueberfaellig' : ''),
    h('td', datum(b.datum)),
    h('td.leise', store.bereich(b.bereichId)?.name),
    h('td', k?.name, b.vorlageId ? h('small.leise', ' ↻') : null),
    h('td.leise', g?.art === 'einnahme' ? 'Eingang' : 'Ausgang'),
    h('td.zahl', feld),
    h('td', konto),
    h('td', datumFeld),
    h('td', h('button.primaer.klein', { type: 'button', onclick: bezahlt }, '✓ bezahlt')),
    h('td', h('button.symbol.loeschen', { type: 'button', title: 'Diesen Termin löschen (wird nicht neu angelegt)', onclick: () => loescheBuchungen(store, [b.id]) }, '🗑')),
  );
}

function liste(ctx, titel, bs, heute, leerText) {
  const summe = bs.reduce((s, b) => s + Math.round(b.betrag * 100), 0);
  return h('section.karte',
    h('h2', titel, h('small.leise', ` · ${bs.length} Zahlung(en), ${betrag(ausCent(summe))} €`)),
    bs.length ? h('div.tabelle-scroll', h('table.einfach.zahlungen', h('thead', h('tr', h('th', 'Fällig'), h('th', 'Bereich'), h('th', 'Wofür'), h('th', ''), h('th.zahl', 'Betrag'), h('th', 'Konto'), h('th', 'Bezahlt am'), h('th'), h('th'))),
      h('tbody', bs.map(b => zahlZeile(ctx, b, heute))))) : h('p.leise', leerText));
}

function render(el, ctx, params) {
  const { store } = ctx;
  const heute = heuteIso();
  const ansicht = params.ansicht === 'vorlagen' ? 'vorlagen' : 'anstehend';
  const setze = p => { ctx.setzeParameter(p); ctx.app.zeigeSeite({ scrollBehalten: true }); };
  anhaengen(el, h('div.seitenkopf', h('h1', 'Zahlungen'),
    h('div.aktionen',
      h('div.tabs',
        h('button' + (ansicht === 'anstehend' ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ ansicht: '' }) }, 'Anstehende Zahlungen'),
        h('button' + (ansicht === 'vorlagen' ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ ansicht: 'vorlagen' }) }, `Wiederkehrende Vorlagen (${store.daten.vorlagen.length})`)),
      h('button', { type: 'button', onclick: () => ctx.drucke('anstehend', {}) }, '🖨 Drucken'))));
  if (ansicht === 'vorlagen') return vorlagen(el, ctx);
  const a = anstehend(store.daten, { heute });
  anhaengen(el,
    h('p.hilfe', 'Betrag, Konto und Datum lassen sich vor dem Klick auf „✓ bezahlt“ korrigieren. ↻ = aus einer wiederkehrenden Vorlage.'),
    liste(ctx, 'Überfällig', a.ueberfaellig, heute, 'Nichts überfällig.'),
    liste(ctx, 'Diesen Monat', a.dieserMonat, heute, 'Keine weiteren Zahlungen in diesem Monat.'),
    liste(ctx, 'Nächsten Monat', a.naechsterMonat, heute, 'Keine geplanten Zahlungen im nächsten Monat.'),
  );
}

function vorlagen(el, ctx) {
  const { store } = ctx;
  const aendere = (id, felder, label = 'Vorlage geändert') => store.aendere(label, d => Object.assign(d.vorlagen.find(v => v.id === id), felder));
  const monatFeld = (wert, fn) => h('input', { type: 'month', value: wert || '', onchange: e => fn(e.target.value || null) });
  const zeilen = store.daten.vorlagen.map(v => {
    const k = store.kostenart(v.kostenartId);
    const naechste = termine(v, horizont()).filter(t => t >= heuteIso().slice(0, 7)).slice(0, 3);
    return h('tr' + (v.aktiv ? '' : '.ausgeblendet'),
      h('td', h('input', { type: 'checkbox', checked: v.aktiv, title: 'aktiv', onchange: e => aendere(v.id, { aktiv: e.target.checked }, e.target.checked ? 'Vorlage aktiviert' : 'Vorlage pausiert') })),
      h('td', h('select.kostenart', { onchange: e => aendere(v.id, { kostenartId: e.target.value }) }, kostenartOptionen(store, { wert: v.kostenartId })), k ? h('div.leise.klein', store.bereich(k.bereichId)?.name) : null),
      h('td', h('input.betrag', { type: 'text', value: betrag(v.betrag), onchange: e => { const x = parseBetrag(e.target.value); if (x === null) return meldung('Ungültiger Betrag', { art: 'fehler' }); aendere(v.id, { betrag: x }); } })),
      h('td', h('select', { onchange: e => aendere(v.id, { rhythmus: e.target.value }) }, optionen(Object.entries(RHYTHMUS).map(([w, t]) => ({ wert: w, text: t })), v.rhythmus)),
        v.rhythmus === 'frei' ? h('div.monatswahl', MONATE_KURZ.map((m, i) => h('label.check.klein', h('input', { type: 'checkbox', checked: (v.monate || []).includes(i + 1), onchange: e => aendere(v.id, { monate: e.target.checked ? [...(v.monate || []), i + 1].sort((a, b) => a - b) : (v.monate || []).filter(x => x !== i + 1) }) }), m))) : null),
      h('td', h('input', { type: 'number', min: 1, max: 28, value: v.tag, style: { width: '4em' }, onchange: e => aendere(v.id, { tag: Math.min(28, Math.max(1, +e.target.value || 1)) }) })),
      h('td', monatFeld(v.start, x => aendere(v.id, { start: x }))),
      h('td', monatFeld(v.ende, x => aendere(v.id, { ende: x }))),
      h('td', h('select', { onchange: e => aendere(v.id, { kontoId: e.target.value || null }) }, kontoOptionen(store, v.kontoId))),
      h('td.leise.klein', naechste.map(t => `${MONATE_KURZ[+t.slice(5) - 1]} ${t.slice(2, 4)}`).join(', ') || '–'),
      h('td', h('button.symbol.loeschen', { type: 'button', title: 'Vorlage löschen', onclick: async () => {
        const offen = store.daten.buchungen.filter(b => b.vorlageId === v.id && b.status === 'geplant');
        if (!await bestaetige(`Vorlage löschen?${offen.length ? ` Die ${offen.length} noch geplanten Buchungen daraus werden ebenfalls entfernt.` : ''}`, { ja: 'Löschen', gefahr: true })) return;
        store.aendere('Vorlage gelöscht', d => { d.vorlagen = d.vorlagen.filter(x => x.id !== v.id); d.buchungen = d.buchungen.filter(b => !(b.vorlageId === v.id && b.status === 'geplant')); });
      } }, '🗑')),
    );
  });
  const vorschlaege = vorlagenVorschlaege(store.daten);
  anhaengen(el,
    h('p.hilfe', `Aus aktiven Vorlagen legt die App automatisch geplante Buchungen bis ${MONATE_KURZ[+horizont().slice(5) - 1]} ${horizont().slice(0, 4)} an. Monate, in denen die Kostenart schon gebucht ist, werden übersprungen. Gelöschte Termine kommen nicht wieder.`),
    h('section.karte',
      h('div.ka-kopf', h('h2', 'Vorlagen'), h('div.zeile',
        h('button.klein', { type: 'button', onclick: () => store.aendere('Vorlage angelegt', d => { d.vorlagen.push(neueVorlage({})); }) }, '+ Neue Vorlage'),
        h('button.klein.primaer', { type: 'button', onclick: () => aktualisiereGeplante(store, { leise: false }) }, 'Geplante Buchungen jetzt anlegen'))),
      zeilen.length ? h('div.tabelle-scroll', h('table.einfach.vorlagen', h('thead', h('tr', h('th', 'Aktiv'), h('th', 'Kostenart'), h('th.zahl', 'Betrag'), h('th', 'Rhythmus'), h('th', 'Tag'), h('th', 'ab Monat'), h('th', 'bis Monat'), h('th', 'Konto'), h('th', 'Nächste'), h('th'))), h('tbody', zeilen)))
        : h('p.leise', 'Noch keine Vorlagen. Unten stehen Vorschläge aus Ihren bisherigen Buchungen.'),
    ),
    vorschlaege.length ? h('section.karte',
      h('h2', 'Vorschläge aus den bisherigen Buchungen'),
      h('p.hilfe', 'Diese Kostenarten wurden regelmäßig gebucht. Mit einem Klick wird daraus eine Vorlage (Betrag und Start lassen sich danach ändern).'),
      h('table.einfach', h('thead', h('tr', h('th', 'Kostenart'), h('th', 'Bereich'), h('th', 'Rhythmus'), h('th.zahl', 'letzter Betrag'), h('th', 'ab'), h('th'))),
        h('tbody', vorschlaege.map(x => h('tr',
          h('td', x.kostenart.name), h('td.leise', store.bereich(x.kostenart.bereichId)?.name), h('td', RHYTHMUS[x.rhythmus]), h('td.zahl', betrag(x.betrag)), h('td', `${MONATE_KURZ[+x.start.slice(5) - 1]} ${x.start.slice(0, 4)}`),
          h('td', h('button.klein', { type: 'button', onclick: () => store.aendere(`Vorlage für ${x.kostenart.name}`, d => { d.vorlagen.push(neueVorlage({ kostenartId: x.kostenart.id, betrag: x.betrag, rhythmus: x.rhythmus, start: x.start })); }) }, 'Als Vorlage übernehmen'))))),
      ),
      h('button.klein', { type: 'button', onclick: () => store.aendere(`${vorschlaege.length} Vorlagen übernommen`, d => { for (const x of vorschlaege) d.vorlagen.push(neueVorlage({ kostenartId: x.kostenart.id, betrag: x.betrag, rhythmus: x.rhythmus, start: x.start })); }) }, 'Alle Vorschläge übernehmen'),
    ) : null,
  );
}

function druck(el, ctx) {
  const { store } = ctx;
  const heute = heuteIso();
  const a = anstehend(store.daten, { heute });
  const tab = (titel, bs) => [h('h2', titel), bs.length ? h('table.druck-tabelle', h('thead', h('tr', h('th', 'Fällig'), h('th', 'Bereich'), h('th', 'Wofür'), h('th.zahl', 'Betrag'), h('th', 'Konto'), h('th', 'erledigt'))),
    h('tbody', bs.map(b => h('tr', h('td', datum(b.datum)), h('td', store.bereich(b.bereichId)?.name), h('td', store.kostenart(b.kostenartId)?.name), h('td.zahl', betrag(b.betrag)), h('td', store.konto(b.kontoId)?.name ?? ''), h('td', '☐'))))) : h('p', 'Keine.')];
  anhaengen(el, tab('Überfällig', a.ueberfaellig), tab('Diesen Monat', a.dieserMonat), tab('Nächsten Monat', a.naechsterMonat));
}

export default {
  id: 'zahlungen',
  titel: 'Wiederkehrende Zahlungen',
  beschreibung: 'Vorlagen, anstehende und überfällige Zahlungen.',
  reihenfolge: 35,
  seiten: [{ pfad: 'zahlungen', titel: 'Zahlungen', symbol: '↻', reihenfolge: 35, render }],
  berichte: [{ id: 'anstehend', titel: 'Anstehende Zahlungen', format: 'hoch', render: druck }],
  init(ctx) {
    // Beim Start und nach jedem Laden (z. B. aus Drive) fehlende geplante Buchungen anlegen
    const lauf = () => { try { aktualisiereGeplante(ctx.store); } catch (e) { console.error(e); } };
    setTimeout(lauf, 0);
    ctx.store.abonniere(grund => { if (grund === 'ersetzt') setTimeout(lauf, 0); });
  },
  kacheln: [{
    titel: 'Anstehende Zahlungen', reihenfolge: 20,
    render(el, ctx) {
      const a = anstehend(ctx.store.daten);
      const summe = l => betrag(ausCent(l.reduce((s, b) => s + Math.round(b.betrag * 100), 0)));
      anhaengen(el, h('ul.hinweise',
        h('li' + (a.ueberfaellig.length ? '.rot' : ''), `${a.ueberfaellig.length} überfällig (${summe(a.ueberfaellig)} €)`),
        h('li', `${a.dieserMonat.length} noch in diesem Monat (${summe(a.dieserMonat)} €)`),
        h('li', `${a.naechsterMonat.length} im nächsten Monat (${summe(a.naechsterMonat)} €)`)),
        h('a', { href: '#/zahlungen' }, 'Zu den Zahlungen →'));
    },
  }],
};
