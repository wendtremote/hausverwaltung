// Modul: Darlehen – Bankdarlehen (Zins, Tilgung; Restschuld und Ende nur mit freiwilligen Angaben) und Darlehen an Personen (Darlehenskonto).
import { anhaengen, h, optionen, meldung, dialog, bestaetige } from '../../core/ui.js';
import { betrag, ausCent, datum, heuteIso, parseBetrag, MONATE } from '../../core/format.js';
import { indexe, forderungen, forderungsWirkung, wirkArt } from '../../core/calc.js';
import { neuesDarlehen, neueId, neueKostenart } from '../../core/model.js';
import { kontoOptionen, legeBuchungAn } from '../../core/widgets.js';
import { darlehenVerlauf, darlehenVorschlaege } from './rechnen.js';

const monatText = m => m ? `${MONATE[+m.slice(5) - 1]} ${m.slice(0, 4)}` : '–';
const geld = c => c === null || c === undefined ? '–' : betrag(ausCent(c)) + ' €';

function render(el, ctx, params) {
  const ansicht = params.ansicht === 'personen' ? 'personen' : 'bank';
  const tab = (id, text) => h('button' + (ansicht === id ? '.aktiv' : ''), { type: 'button', onclick: () => ctx.navigiere('darlehen', { ansicht: id }) }, text);
  anhaengen(el, h('div.seitenkopf', h('h1', 'Darlehen'),
    h('div.tabs', tab('bank', `Bankdarlehen (${ctx.store.daten.darlehen.length})`), tab('personen', `Darlehen an Personen (${ctx.store.daten.personen.length})`))));
  if (ansicht === 'personen') personenSeite(el, ctx, params); else bankSeite(el, ctx);
}

// ---------------- Bankdarlehen ----------------
function bankSeite(el, ctx) {
  const { store } = ctx;
  const vorschlaege = darlehenVorschlaege(store.daten);
  const aendere = (id, felder, label = 'Darlehen geändert') => store.aendere(label, d => Object.assign(d.darlehen.find(x => x.id === id), felder));
  const zahlFeld = (wert, fn, attrs = {}) => h('input.betrag', { type: 'text', inputmode: 'decimal', value: wert === null || wert === undefined || wert === '' ? '' : betrag(wert), ...attrs, onchange: e => { const v = e.target.value.trim() === '' ? null : parseBetrag(e.target.value); if (v !== null || e.target.value.trim() === '') fn(v); } });
  if (vorschlaege.length) {
    anhaengen(el, h('div.banner.info', `${vorschlaege.length} Darlehen in den Kostenarten gefunden (Zins- und Tilgungszeilen mit Vertragsnummer). `,
      h('button.primaer.klein', { type: 'button', onclick: () => {
        store.aendere(`${vorschlaege.length} Darlehen angelegt`, d => { for (const v of vorschlaege) d.darlehen.push(neuesDarlehen(v)); });
        meldung('Darlehen angelegt.', { art: 'ok' });
      } }, 'Alle anlegen')));
  }
  const summe = { rest: 0, rate: 0 };
  const jahr = +heuteIso().slice(0, 4);
  const karten = store.daten.darlehen.map(dl => {
    const v = darlehenVerlauf(store.daten, dl);
    const imJahr = v.jahre.find(j => j.jahr === jahr && !j.prognose) || v.jahre.find(j => j.jahr === jahr) || { zins: 0, tilgung: 0 };
    if (v.restHeute) summe.rest += v.restHeute;
    if (v.rate && !dl.erledigt) summe.rate += v.rate;
    const kaListe = gruppe => store.daten.kostenarten.filter(k => k.gruppeId === gruppe && (!dl.bereichId || k.bereichId === dl.bereichId));
    const kaWahl = (feld, gruppe) => h('select', { multiple: true, size: 2, onchange: e => aendere(dl.id, { [feld]: [...e.target.selectedOptions].map(o => o.value) }) },
      kaListe(gruppe).map(k => h('option', { value: k.id, selected: dl[feld].includes(k.id) }, k.name)));
    return h('section.karte.darlehen-karte',
      h('div.ka-kopf', h('h2', dl.name, dl.bank ? h('small.leise', ' · ' + dl.bank) : null, dl.bereichId ? h('small.leise', ' · ' + store.bereich(dl.bereichId)?.name) : null),
        h('div.aktionen', h('button.klein', { type: 'button', onclick: () => ctx.drucke('darlehen', { id: dl.id }) }, '🖨 Verlauf'),
          h('button.symbol.loeschen', { type: 'button', title: 'Darlehen entfernen (Buchungen bleiben)', onclick: async () => { if (await bestaetige(`Darlehen „${dl.name}“ entfernen? Die Buchungen bleiben erhalten.`, { ja: 'Entfernen', gefahr: true })) store.aendere('Darlehen entfernt', d => { d.darlehen = d.darlehen.filter(x => x.id !== dl.id); }); } }, '🗑'))),
      h('div.darlehen-zahlen',
        h('div', h('small', 'Monatsrate'), h('div.gross-zahl', geld(v.rate))),
        h('div', h('small', `Zinsen ${jahr}`), h('div.mittel-zahl', geld(imJahr.zins))),
        h('div', h('small', `Tilgung ${jahr}`), h('div.mittel-zahl', geld(imJahr.tilgung))),
        h('div', h('small', 'Letzte Zahlung'), h('div.mittel-zahl', monatText(v.letzteZahlung))),
        // Restschuld, Zinssatz und Ende nur, wenn Angaben dazu vorhanden sind (freiwillig)
        v.restHeute !== null ? h('div', h('small', 'Restschuld' + (v.geschaetzt ? ' (geschätzt)' : '')), h('div.mittel-zahl', geld(v.restHeute))) : null,
        v.zinssatz ? h('div', h('small', 'Zinssatz'), h('div.mittel-zahl', betrag(v.zinssatz) + ' %')) : null,
        v.restHeute !== null && (v.ende || v.endlos) ? h('div', h('small', 'Voraussichtlich getilgt'), h('div.mittel-zahl', v.endlos ? 'nie (Rate deckt Zins nicht)' : monatText(v.ende))) : null),
      h('details', h('summary', 'Angaben bearbeiten'),
        h('p.hilfe', 'Alle Angaben sind freiwillig. Wer die Restschuld laut Bank oder den Zinssatz einträgt, sieht zusätzlich Restschuld und voraussichtliches Ende.'),
        h('div.filterleiste',
          h('label.feld.breit', h('span', 'Name'), h('input', { type: 'text', value: dl.name, onchange: e => aendere(dl.id, { name: e.target.value }) })),
          h('label.feld', h('span', 'Bank'), h('input', { type: 'text', value: dl.bank, onchange: e => aendere(dl.id, { bank: e.target.value }) })),
          h('label.feld', h('span', 'Vertragsnummer'), h('input', { type: 'text', value: dl.vertragsnummer, onchange: e => aendere(dl.id, { vertragsnummer: e.target.value }) })),
          h('label.feld', h('span', 'Bereich'), h('select', { onchange: e => aendere(dl.id, { bereichId: e.target.value || null }) }, optionen(store.bereicheSortiert().map(b => ({ wert: b.id, text: b.name })), dl.bereichId, { leer: '–' })))),
        h('div.filterleiste',
          h('label.feld', h('span', 'Darlehensbetrag'), zahlFeld(dl.betrag, x => aendere(dl.id, { betrag: x }))),
          h('label.feld', h('span', 'Restschuld laut Bank'), zahlFeld(dl.restschuld, x => aendere(dl.id, { restschuld: x }))),
          h('label.feld', h('span', 'am (Stichtag)'), h('input.datum', { type: 'date', value: dl.stichtag || '', onchange: e => aendere(dl.id, { stichtag: e.target.value || null }) })),
          h('label.feld', h('span', 'Zinssatz % p. a.'), zahlFeld(dl.zinssatz, x => aendere(dl.id, { zinssatz: x }), { placeholder: v.zinssatz ? 'errechnet ' + betrag(v.zinssatz) : '' })),
          h('label.feld', h('span', 'Monatsrate'), zahlFeld(dl.rate, x => aendere(dl.id, { rate: x }), { placeholder: v.rate ? 'gebucht ' + betrag(ausCent(v.rate)) : '' }))),
        h('div.filterleiste',
          h('label.feld', h('span', 'Zins-Kostenarten'), kaWahl('zinsKostenartIds', 'darlehen_zins')),
          h('label.feld', h('span', 'Tilgungs-Kostenarten'), kaWahl('tilgungKostenartIds', 'darlehen_tilgung')),
          h('label.feld.breit', h('span', 'Notiz'), h('input', { type: 'text', value: dl.notiz, onchange: e => aendere(dl.id, { notiz: e.target.value }) })))),
      v.jahre.length ? h('details', h('summary', 'Verlauf je Jahr'), jahresTabelle(v)) : null,
    );
  });
  anhaengen(el,
    store.daten.darlehen.length ? h('section.karte', h('div.zeile', h('span', 'Raten zusammen: ', h('strong', geld(summe.rate)), ' im Monat'), summe.rest ? h('span.leise', ` · Restschulden (soweit eingetragen) ${geld(summe.rest)}`) : null,
      h('button.klein', { type: 'button', onclick: () => ctx.drucke('darlehen', {}) }, '🖨 Übersicht drucken'))) : null,
    karten,
    h('div.aktionen', h('button', { type: 'button', onclick: () => store.aendere('Darlehen angelegt', d => { d.darlehen.push(neuesDarlehen()); }) }, '+ Darlehen von Hand anlegen')),
    !store.daten.darlehen.length && !vorschlaege.length ? h('p.leer', 'Noch keine Darlehen. Nach dem Import der alten Tabelle werden die Darlehenszeilen automatisch erkannt.') : null,
    h('p.fussnote', 'Zinsen und Tilgung kommen aus den gebuchten Zahlungen. Ist eine Restschuld eingetragen, wird sie um die danach gebuchten Tilgungen gemindert; die Prognose rechnet mit gleichbleibender Rate.'),
  );
}

function jahresTabelle(v, druck = false) {
  const mitRest = v.jahre.some(j => j.rest !== null);
  return h('table' + (druck ? '.druck-tabelle' : '.einfach'),
    h('thead', h('tr', h('th', 'Jahr'), h('th.zahl', 'Zinsen'), h('th.zahl', 'Tilgung'), h('th.zahl', 'Rate gesamt'), mitRest ? h('th.zahl', 'Restschuld Jahresende') : null, h('th', ''))),
    h('tbody', v.jahre.map(j => h('tr' + (j.prognose ? '.geplant' : ''), h('td', j.jahr), h('td.zahl', geld(j.zins)), h('td.zahl', geld(j.tilgung)), h('td.zahl', geld(j.zins + j.tilgung)), mitRest ? h('td.zahl', j.rest === null ? '–' : geld(j.rest)) : null, h('td.leise', j.prognose ? 'Prognose' : 'gebucht')))));
}

function druckDarlehen(el, ctx, opt) {
  const { store } = ctx;
  const jahr = +heuteIso().slice(0, 4);
  const liste = opt.id ? store.daten.darlehen.filter(d => d.id === opt.id) : store.daten.darlehen;
  const verlauf = new Map(liste.map(dl => [dl.id, darlehenVerlauf(store.daten, dl)]));
  const imJahr = v => v.jahre.find(j => j.jahr === jahr) || { zins: 0, tilgung: 0 };
  const mitRest = [...verlauf.values()].some(v => v.restHeute !== null);
  if (!opt.id) {
    anhaengen(el, h('table.druck-tabelle', h('thead', h('tr', h('th', 'Darlehen'), h('th', 'Bereich'), h('th.zahl', 'Rate'), h('th.zahl', `Zinsen ${jahr}`), h('th.zahl', `Tilgung ${jahr}`), mitRest ? h('th.zahl', 'Restschuld') : null)),
      h('tbody', liste.map(dl => { const v = verlauf.get(dl.id); return h('tr', h('td', dl.name), h('td', store.bereich(dl.bereichId)?.name || ''), h('td.zahl', geld(v.rate)), h('td.zahl', geld(imJahr(v).zins)), h('td.zahl', geld(imJahr(v).tilgung)), mitRest ? h('td.zahl', v.restHeute === null ? '–' : geld(v.restHeute) + (v.geschaetzt ? '*' : '')) : null); }))),
      mitRest ? h('p.fussnote', '* geschätzt aus Zins und Zinssatz') : null);
  }
  for (const dl of liste) {
    const v = verlauf.get(dl.id);
    const teile = [`Rate ${geld(v.rate)}`, `Zinsen ${jahr}: ${geld(imJahr(v).zins)}`, `Tilgung ${jahr}: ${geld(imJahr(v).tilgung)}`];
    if (v.restHeute !== null) teile.push(`Restschuld ${geld(v.restHeute)}${v.geschaetzt ? ' (geschätzt)' : ''}`, `voraussichtlich getilgt ${monatText(v.ende)}`);
    const mitRestM = v.monate.some(m => m.rest !== undefined);
    anhaengen(el, h('h2', dl.name, h('small', ` ${dl.bank || ''} ${dl.vertragsnummer ? '· Nr. ' + dl.vertragsnummer : ''}`)),
      h('p', teile.join(' · ')),
      jahresTabelle(v, true),
      opt.id ? h('div', h('h3', 'Gebuchte Monate'), h('table.druck-tabelle', h('thead', h('tr', h('th', 'Monat'), h('th.zahl', 'Zins'), h('th.zahl', 'Tilgung'), mitRestM ? h('th.zahl', 'Restschuld danach') : null)),
        h('tbody', v.monate.map(m => h('tr', h('td', monatText(m.monat)), h('td.zahl', geld(m.zins)), h('td.zahl', geld(m.tilgung)), mitRestM ? h('td.zahl', m.rest === undefined ? '–' : geld(m.rest)) : null))))) : null);
  }
}

// ---------------- Darlehen an Personen ----------------
export function darlehenskonto(daten, personId) {
  const idx = indexe(daten);
  let saldo = 0;
  const zeilen = daten.buchungen
    .filter(b => b.status === 'bezahlt' && wirkArt(b, idx) === 'forderung' && (b.personId || idx.kostenart.get(b.kostenartId)?.personId) === personId)
    .sort((a, b) => a.datum.localeCompare(b.datum))
    .map(b => { const w = forderungsWirkung(b, idx); saldo += w; return { buchung: b, kostenart: idx.kostenart.get(b.kostenartId), verliehen: w > 0 ? w : 0, zurueck: w < 0 ? -w : 0, saldo }; });
  return { zeilen, saldo };
}

function personenKostenart(d, person) {
  let k = d.kostenarten.find(x => x.personId === person.id && x.gruppeId === 'darlehen_personen' && x.bereichId === 'privat' && !x.ausgeblendet)
    || d.kostenarten.find(x => x.personId === person.id && x.gruppeId === 'darlehen_personen');
  if (!k) { k = neueKostenart({ name: 'Darlehen ' + person.name, bereichId: 'privat', gruppeId: 'darlehen_personen', personId: person.id }); d.kostenarten.push(k); }
  return k;
}

async function zahlungDialog(ctx, person, art) {
  const { store } = ctx;
  const bt = h('input.betrag', { type: 'text', inputmode: 'decimal', placeholder: '0,00' });
  const dt = h('input.datum', { type: 'date', value: heuteIso() });
  const kt = h('select', kontoOptionen(store, null));
  const tx = h('input', { type: 'text', placeholder: art === 'aus' ? 'z. B. Heimkosten März' : 'z. B. Rückzahlung bar', style: { width: '100%' } });
  const w = await dialog({ titel: art === 'aus' ? `Geld für ${person.name} (verliehen)` : `Rückzahlung von ${person.name}`, inhalt: h('div.formular',
    h('label', 'Betrag', bt), h('label', 'Datum', dt), h('label', 'Konto', kt), h('label', 'Text', tx),
    art === 'aus' ? h('p.hilfe', 'Tipp: Eine Rechnung, die Sie für die Person bezahlen (z. B. Heimkosten), können Sie auch ganz normal als Privatausgabe buchen und im Journal „Darlehensnehmer“ setzen.') : null),
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Buchen', wert: true, art: 'primaer', pruefe: () => { const v = parseBetrag(bt.value); return v > 0 || (meldung('Bitte einen Betrag eingeben.', { art: 'fehler' }), false); } }] });
  if (!w) return;
  const v = parseBetrag(bt.value);
  let kId;
  store.aendere('Kostenart für Darlehen geprüft', d => { kId = personenKostenart(d, person).id; }, { verlauf: false });
  legeBuchungAn(store, { datum: dt.value || heuteIso(), kostenartId: kId, betrag: art === 'aus' ? v : -v, kontoId: kt.value || null, status: 'bezahlt', personId: person.id, kommentar: tx.value }, art === 'aus' ? `Darlehen an ${person.name}` : `Rückzahlung ${person.name}`);
  meldung('Gebucht.', { art: 'ok' });
}

function personenSeite(el, ctx, params) {
  const { store } = ctx;
  const fo = forderungen(store.daten);
  const aendere = (id, felder) => store.aendere('Person geändert', d => Object.assign(d.personen.find(p => p.id === id), felder));
  anhaengen(el,
    h('p.hilfe', 'Geld, das Sie für eine Person auslegen (z. B. Heimkosten) oder ihr leihen, steht hier als offene Forderung. Rückzahlungen mindern sie. Diese Beträge zählen nicht im Ergebnis; im Bereich Privat stehen sie als „davon verliehen“.'),
    h('section.karte', h('h2', 'Offene Forderungen'),
      h('table.einfach', h('tbody', fo.liste.map(x => h('tr', h('td', h('a', { href: `#/darlehen?ansicht=personen&person=${x.personId}` }, x.name)), h('td.zahl' + (x.saldo < 0 ? '.neg' : ''), geld(x.saldo))))),
        h('tfoot', h('tr', h('th', 'Summe'), h('td.zahl', h('strong', geld(fo.summe)))))),
      h('button.klein', { type: 'button', onclick: () => { const id = neueId('p'); store.aendere('Person angelegt', d => { d.personen.push({ id, name: 'Neue Person', notiz: '', vereinbarung: '' }); }); ctx.navigiere('darlehen', { ansicht: 'personen', person: id }); } }, '+ Person')),
  );
  for (const p of store.daten.personen) {
    if (params.person && params.person !== p.id) continue;
    const konto = darlehenskonto(store.daten, p.id);
    anhaengen(el, h('section.karte' + (params.person === p.id ? '.markiert' : ''), { id: 'p-' + p.id },
      h('div.ka-kopf', h('h2', p.name, ' ', h('span' + (konto.saldo > 0 ? '.gelb' : '.ok'), geld(konto.saldo))),
        h('div.aktionen',
          h('button.klein', { type: 'button', onclick: () => zahlungDialog(ctx, p, 'aus') }, '+ verliehen / ausgelegt'),
          h('button.klein', { type: 'button', onclick: () => zahlungDialog(ctx, p, 'ein') }, '+ Rückzahlung'),
          h('button.klein', { type: 'button', onclick: () => ctx.drucke('personendarlehen', { personId: p.id }) }, '🖨 Nachweis'))),
      h('div.filterleiste',
        h('label.feld', h('span', 'Name'), h('input', { type: 'text', value: p.name, onchange: e => aendere(p.id, { name: e.target.value }) })),
        h('label.feld.breit', h('span', 'Vereinbarung'), h('input', { type: 'text', value: p.vereinbarung || '', placeholder: 'z. B. zinslos, Rückzahlung nach Verkauf …', onchange: e => aendere(p.id, { vereinbarung: e.target.value }) })),
        h('label.feld.breit', h('span', 'Notiz'), h('input', { type: 'text', value: p.notiz || '', onchange: e => aendere(p.id, { notiz: e.target.value }) }))),
      konto.zeilen.length ? h('div.tabelle-scroll', kontoTabelle(ctx, konto)) : h('p.leise', 'Noch keine Buchungen.'),
    ));
  }
  if (params.person) anhaengen(el, h('p', h('a', { href: '#/darlehen?ansicht=personen' }, '← alle Personen')));
}

function kontoTabelle(ctx, konto, druck = false) {
  const { store } = ctx;
  return h('table' + (druck ? '.druck-tabelle' : '.einfach'),
    h('thead', h('tr', h('th', 'Datum'), h('th', 'Wofür'), h('th', 'Text'), h('th.zahl', 'verliehen'), h('th.zahl', 'zurückgezahlt'), h('th.zahl', 'offen'))),
    h('tbody', konto.zeilen.map(z => h('tr', h('td', datum(z.buchung.datum)), h('td', z.kostenart?.name || '', z.kostenart?.bereichId !== 'privat' ? h('small.leise', ' (' + store.bereich(z.kostenart?.bereichId)?.name + ')') : null), h('td.klein', z.buchung.kommentar || ''),
      h('td.zahl', z.verliehen ? betrag(ausCent(z.verliehen)) : ''), h('td.zahl', z.zurueck ? betrag(ausCent(z.zurueck)) : ''), h('td.zahl', betrag(ausCent(z.saldo)))))),
    h('tfoot', h('tr', h('th', { colspan: 3 }, 'Offener Betrag'), h('td.zahl', betrag(ausCent(konto.zeilen.reduce((s, z) => s + z.verliehen, 0)))), h('td.zahl', betrag(ausCent(konto.zeilen.reduce((s, z) => s + z.zurueck, 0)))), h('td.zahl', h('strong', betrag(ausCent(konto.saldo)) + ' €')))));
}

function druckPerson(el, ctx, opt) {
  const p = ctx.store.person(opt.personId);
  if (!p) return;
  const konto = darlehenskonto(ctx.store.daten, p.id);
  anhaengen(el,
    h('table.druck-tabelle.kopfdaten', h('tbody', h('tr', h('th', 'Darlehensnehmer'), h('td', p.name)), p.vereinbarung ? h('tr', h('th', 'Vereinbarung'), h('td', p.vereinbarung)) : null, h('tr', h('th', 'Offener Betrag'), h('td', h('strong', geld(konto.saldo)))))),
    h('h2', 'Einzelbuchungen'), kontoTabelle(ctx, konto, true),
    h('p.fussnote', 'Positiv = an die Person ausgezahlt bzw. für sie bezahlt, abzüglich Rückzahlungen.'));
}

export default {
  id: 'darlehen',
  titel: 'Darlehen',
  beschreibung: 'Bankdarlehen mit Zins und Tilgung (Restschuld freiwillig), Darlehen an Personen mit Darlehenskonto.',
  reihenfolge: 65,
  seiten: [{ pfad: 'darlehen', titel: 'Darlehen', symbol: '🏛', reihenfolge: 65, menue: 'mehr', render }],
  berichte: [
    { id: 'darlehen', format: 'hoch', render: druckDarlehen, titel: (ctx, o) => o.id ? 'Darlehen – ' + (ctx.store.daten.darlehen.find(d => d.id === o.id)?.name || '') : 'Bankdarlehen – Übersicht' },
    { id: 'personendarlehen', format: 'hoch', render: druckPerson, titel: (ctx, o) => 'Darlehenskonto – ' + (ctx.store.person(o.personId)?.name || '') },
  ],
  kacheln: [{ titel: 'Darlehen', reihenfolge: 60, render(el, ctx) {
    let rate = 0;
    for (const dl of ctx.store.daten.darlehen) { const v = darlehenVerlauf(ctx.store.daten, dl); if (v.rate && !dl.erledigt) rate += v.rate; }
    anhaengen(el, h('p', 'Darlehensraten: ', h('strong', geld(rate)), ' im Monat'),
      h('p', 'Forderungen an Personen: ', h('strong', geld(forderungen(ctx.store.daten).summe))), h('a', { href: '#/darlehen' }, 'Details →'));
  } }],
  hinweise(ctx) {
    const n = darlehenVorschlaege(ctx.store.daten).length;
    return n ? [{ art: 'info', text: `${n} Darlehen in den Kostenarten erkannt – anlegen?`, link: '#/darlehen' }] : [];
  },
};
