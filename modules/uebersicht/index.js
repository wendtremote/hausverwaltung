// Modul: Hauptübersicht (Startseite) – Ergebnis je Bereich, Forderungen, Hinweise.
import { anhaengen, h, optionen, ampel } from '../../core/ui.js';
import { betrag, ausCent, datum, MONATE, heuteIso } from '../../core/format.js';
import { ergebnisse, forderungen, hinweise, zeitraum } from '../../core/calc.js';

const ZEITRAEUME = [
  { wert: 'monat', text: 'Aktueller Monat' },
  { wert: 'jahrBisHeute', text: 'Jahr bis heute' },
  { wert: 'jahr', text: 'Ganzes Jahr' },
];

function einstellung(params) {
  const jetzt = new Date().getFullYear();
  return {
    jahr: +(params.jahr || jetzt),
    art: ZEITRAEUME.some(z => z.wert === params.zeitraum) ? params.zeitraum : 'jahrBisHeute',
    modus: params.modus === 'prognose' ? 'prognose' : 'ist',
  };
}

function zeitraumText({ jahr, art }, heute) {
  if (art === 'monat') {
    const m = +heute.slice(0, 4) === jahr ? +heute.slice(5, 7) : 12;
    return `${MONATE[m - 1]} ${jahr}`;
  }
  if (art === 'jahrBisHeute') return `01.01.${jahr} bis ${+heute.slice(0, 4) === jahr ? datum(heute) : '31.12.' + jahr}`;
  return `Gesamtjahr ${jahr}`;
}

export function ergebnisTabelle(ctx, e, { druck = false } = {}) {
  const { store } = ctx;
  const zeile = (name, z, cls = '') => h('tr' + cls,
    h('th', name),
    h('td.zahl', betrag(ausCent(z.einnahmen))),
    h('td.zahl', betrag(ausCent(z.ausgaben))),
    h('td.zahl.ergebnis' + (z.ergebnis < 0 ? '.neg' : '.pos'), ampel(z.ergebnis), ' ', betrag(ausCent(z.ergebnis))),
    h('td.zahl.leise', z.neutral ? betrag(ausCent(z.neutral)) : '–', z.verliehen ? h('div.klein', { title: 'Darlehen an Personen: nicht im Ergebnis, offene Forderung' }, 'davon verliehen ' + betrag(ausCent(z.verliehen))) : null),
  );
  return h('table.uebersicht' + (druck ? '.druck-tabelle' : ''),
    h('thead', h('tr', h('th', 'Bereich'), h('th.zahl', 'Einnahmen'), h('th.zahl', 'Kosten'), h('th.zahl', 'Ergebnis'), h('th.zahl.leise', { title: 'Umbuchungen und Privatentnahmen zählen nicht im Ergebnis' }, 'nicht gezählt*'))),
    h('tbody', store.bereicheSortiert().map(b => zeile([b.name, b.beschreibung ? h('small', ` (${b.beschreibung})`) : null], e.je[b.id] || { einnahmen: 0, ausgaben: 0, ergebnis: 0, neutral: 0 }))),
    h('tfoot', zeile('Gesamt', e.gesamt, '.gesamt')),
  );
}

export function forderungsTabelle(ctx, fo) {
  return h('table.forderungen',
    h('thead', h('tr', h('th', 'Person'), h('th.zahl', 'Offener Betrag'))),
    h('tbody', fo.liste.map(x => h('tr', h('td', x.name), h('td.zahl', betrag(ausCent(x.saldo)))))),
    h('tfoot', h('tr', h('th', 'Summe Forderungen'), h('td.zahl', betrag(ausCent(fo.summe))))),
  );
}

function render(el, ctx, params) {
  const { store, app } = ctx;
  const heute = heuteIso();
  const s = einstellung(params);
  const zr = zeitraum(s.art, s.jahr, heute);
  const e = ergebnisse(store.daten, { ...zr, modus: s.modus });
  const fo = forderungen(store.daten, { bis: zr.bis, modus: s.modus });
  const hw = hinweise(store.daten, { heute });
  const setze = p => { ctx.setzeParameter(p); app.zeigeSeite({ scrollBehalten: true }); };

  const banner = [];
  if (!app.clientId) {
    banner.push(h('div.banner.warn', 'Google Drive ist noch nicht eingerichtet. Ihre Daten liegen bisher nur in diesem Browser. ',
      h('button.link', { type: 'button', onclick: () => ctx.navigiere('einstellungen') }, 'Jetzt einrichten')));
  } else if (!app.backend?.angemeldet) {
    banner.push(h('div.banner.warn', 'Nicht mit Google Drive verbunden. ',
      h('button.primaer.klein', { type: 'button', onclick: () => app.verbindeDrive() }, 'Mit Google Drive verbinden')));
  }
  if (!store.daten.buchungen.length) {
    banner.push(h('div.banner.info', 'Noch keine Buchungen vorhanden. ',
      h('button.primaer.klein', { type: 'button', onclick: () => ctx.navigiere('datenimport') }, 'Alte Tabelle (ODS) importieren')));
  }

  const hinweisListe = [];
  if (hw.ueberfaellig.length) hinweisListe.push(h('li.rot', h('a', { href: '#/journal?jahr=alle&status=geplant&bis=' + heute }, `${hw.ueberfaellig.length} geplante Zahlung(en) überfällig`), ` – zusammen ${betrag(ausCent(hw.summeUeberfaellig))} €`));
  if (hw.anstehend.length) hinweisListe.push(h('li', h('a', { href: `#/journal?jahr=alle&status=geplant&von=${heute}` }, `${hw.anstehend.length} Zahlung(en) in den nächsten 30 Tagen`), ` – zusammen ${betrag(ausCent(hw.summeAnstehend))} €`));
  // Mit Mieter-Modul kommen die Miet-Hinweise aus der Mietampel (genauer, mit Soll); sonst die einfache Prüfung.
  const mitMietern = app.modulAktiv('mieter') && store.daten.mieter.length > 0;
  if (!mitMietern) for (const k of hw.fehlendeMieten) hinweisListe.push(h('li.gelb', `Miete diesen Monat noch nicht eingegangen: ${k.name} (${store.bereich(k.bereichId)?.name})`));
  for (const x of ctx.hinweise()) hinweisListe.push(h('li' + (x.art ? '.' + x.art : ''), x.link ? h('a', { href: x.link }, x.text) : x.text));
  if (hw.handlungsbedarf.length && !app.modulAktiv('offen')) {
    const ueber = hw.handlungsbedarf.filter(b => b.handlungsbedarf.frist && b.handlungsbedarf.frist < heute).length;
    hinweisListe.push(h('li' + (ueber ? '.rot' : ''), h('a', { href: '#/journal?jahr=alle&hb=1' }, `${hw.handlungsbedarf.length} offen${ueber ? `, ${ueber} überfällig` : ''}`), ' (Handlungsbedarf)'));
  }

  const kacheln = ctx.kacheln();
  anhaengen(el, 
    ...banner,
    h('div.seitenkopf', h('h1', 'Übersicht'),
      h('div.aktionen', h('button', { type: 'button', onclick: () => ctx.drucke('uebersicht', s) }, '🖨 Übersicht drucken'))),
    h('div.filterleiste',
      h('label.feld', h('span', 'Jahr'), h('select', { onchange: ev => setze({ jahr: ev.target.value }) }, optionen(store.jahre().map(j => ({ wert: j, text: j })), s.jahr))),
      h('div.tabs', ZEITRAEUME.map(z => h('button' + (z.wert === s.art ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ zeitraum: z.wert }) }, z.text))),
      h('div.tabs', [{ wert: 'ist', text: 'Ist' }, { wert: 'prognose', text: 'Ist + geplant (Prognose)' }].map(z => h('button' + (z.wert === s.modus ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ modus: z.wert }) }, z.text))),
    ),
    h('section.karte',
      h('h2', 'Ergebnis ', h('span.leise', zeitraumText(s, heute), s.modus === 'prognose' ? ' · inkl. geplanter Beträge' : ' · nur bezahlt')),
      ergebnisTabelle(ctx, e),
      h('p.fussnote', '* Umbuchungen zwischen den Bereichen und Privatentnahmen zählen nicht im Ergebnis. Darlehen an Personen sind nicht im Gesamtergebnis enthalten.'),
    ),
    h('div.spalten',
      h('section.karte',
        h('h2', 'Offene Forderungen aus Darlehen an Personen'),
        fo.liste.length ? forderungsTabelle(ctx, fo) : h('p.leise', 'Keine Darlehen an Personen erfasst.'),
        h('p.fussnote', `Stand bis ${datum(zr.bis > heute ? heute : zr.bis)}, alle Jahre. Nicht im Gesamtergebnis enthalten.`),
      ),
      h('section.karte',
        h('h2', 'Hinweise'),
        hinweisListe.length ? h('ul.hinweise', hinweisListe) : h('p.leise', 'Alles erledigt – keine offenen Hinweise.'),
      ),
    ),
    kacheln.length ? h('div.kacheln', kacheln.map(k => { const box = h('section.karte.kachel', h('h2', k.titel)); k.render(box, ctx); return box; })) : null,
  );
}

function druck(el, ctx, s) {
  const { store } = ctx;
  const heute = heuteIso();
  const zr = zeitraum(s.art, s.jahr, heute);
  const e = ergebnisse(store.daten, { ...zr, modus: s.modus });
  const fo = forderungen(store.daten, { bis: zr.bis, modus: s.modus });
  const hw = hinweise(store.daten, { heute });
  anhaengen(el, 
    h('p.druck-untertitel', zeitraumText(s, heute), s.modus === 'prognose' ? ' · Ist + geplant' : ' · nur bezahlte Beträge'),
    h('h2', 'Ergebnis je Bereich'),
    ergebnisTabelle(ctx, e, { druck: true }),
    h('p.fussnote', '* Umbuchungen und Privatentnahmen zählen nicht im Ergebnis.'),
    h('h2', 'Offene Forderungen aus Darlehen an Personen'),
    fo.liste.length ? forderungsTabelle(ctx, fo) : h('p', 'Keine.'),
    h('p.fussnote', 'Nicht im Gesamtergebnis enthalten.'),
    h('h2', 'Hinweise'),
    h('ul',
      h('li', `Überfällige geplante Zahlungen: ${hw.ueberfaellig.length} (${betrag(ausCent(hw.summeUeberfaellig))} €)`),
      h('li', `Anstehende Zahlungen (30 Tage): ${hw.anstehend.length} (${betrag(ausCent(hw.summeAnstehend))} €)`),
      ...(ctx.app.modulAktiv('mieter') && store.daten.mieter.length ? [] : hw.fehlendeMieten.map(k => h('li', `Miete fehlt: ${k.name}`))),
      ...ctx.hinweise().map(x => h('li', x.text)),
      h('li', `Handlungsbedarf offen: ${hw.handlungsbedarf.length}`)),
    hw.ueberfaellig.length ? h('div',
      h('h3', 'Überfällige geplante Zahlungen'),
      h('table.druck-tabelle', h('tbody', hw.ueberfaellig.slice(0, 40).map(b => h('tr', h('td', datum(b.datum)), h('td', store.bereich(b.bereichId)?.name), h('td', store.kostenart(b.kostenartId)?.name), h('td.zahl', betrag(b.betrag))))))) : null,
  );
}

export default {
  id: 'uebersicht',
  titel: 'Hauptübersicht',
  abschaltbar: false,
  reihenfolge: 10,
  seiten: [{ pfad: '', titel: 'Übersicht', symbol: '◎', reihenfolge: 10, render }],
  berichte: [{ id: 'uebersicht', titel: 'Übersicht Hausverwaltung', format: 'hoch', render: druck }],
};
