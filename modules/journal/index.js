// Modul: Buchungsjournal – alle Buchungen filtern, direkt bearbeiten, Mehrfachauswahl, Druck, CSV.
import { anhaengen, h, optionen, meldung, dialog, herunterladen, kontextmenue, alleKnoepfe } from '../../core/ui.js';
import { aufteilDialog, loeseKostenart } from '../../core/aufteilen.js';
import { schnellerfassung } from './schnell.js';
import { nachUmbuchung, regelDialog, umsatzAusBuchung } from '../bankimport/lernen.js';
import { neueBuchung as nb } from '../../core/model.js';
import { betrag, datum, ausCent, MONATE, heuteIso } from '../../core/format.js';
import { filtereBuchungen, indexe, artVon, buchungenMitBeleg } from '../../core/calc.js';
import {
  kostenartOptionen, kontoOptionen, bereichOptionen, aendereBuchung, loescheBuchungen, legeBuchungAn,
  betragFeld, datumFeld, statusKnopf, frageLoeschen,
} from '../../core/widgets.js';

const auswahl = new Set();
let letzterIndex = null;
let anzeigeLimit = 300;
let neuVorlage = { datum: heuteIso(), kostenartId: '', kontoId: '', status: 'bezahlt' };

function filterAusParametern(p) {
  const f = { ...p };
  if (p.jahr && p.jahr !== 'alle' && !p.von && !p.bis) {
    if (p.monat) {
      const m = String(p.monat).padStart(2, '0');
      f.von = `${p.jahr}-${m}-01`; f.bis = `${p.jahr}-${m}-31`;
    } else { f.von = `${p.jahr}-01-01`; f.bis = `${p.jahr}-12-31`; }
  }
  f.handlungsbedarf = p.hb === '1';
  return f;
}

function render(el, ctx, params) {
  const { store } = ctx;
  const p = { jahr: params.jahr ?? String(new Date().getFullYear()), ...params };
  const f = filterAusParametern(p);
  const liste = filtereBuchungen(store.daten, f);
  const idx = indexe(store.daten);
  for (const id of [...auswahl]) if (!store.daten.buchungen.some(b => b.id === id)) auswahl.delete(id);
  const setze = (k, v) => { ctx.setzeParameter({ [k]: v }); anzeigeLimit = 300; ctx.app.zeigeSeite({ scrollBehalten: true }); };

  // ----- Filter -----
  const jahre = store.jahre();
  const filter = h('div.filterleiste',
    feld('Jahr', h('select', { onchange: e => setze('jahr', e.target.value) }, optionen([{ wert: 'alle', text: 'Alle' }, ...jahre.map(j => ({ wert: j, text: j }))], p.jahr))),
    feld('Monat', h('select', { onchange: e => setze('monat', e.target.value) }, optionen(MONATE.map((m, i) => ({ wert: i + 1, text: m })), p.monat, { leer: 'Alle' }))),
    feld('Bereich', h('select', { onchange: e => { ctx.setzeParameter({ kostenartId: '' }); setze('bereichId', e.target.value); } }, bereichOptionen(store, p.bereichId, 'Alle'))),
    feld('Gruppe', h('select', { onchange: e => setze('gruppeId', e.target.value) }, optionen(store.gruppenSortiert().map(g => ({ wert: g.id, text: g.name })), p.gruppeId, { leer: 'Alle' }))),
    feld('Kostenart', h('select', { onchange: e => setze('kostenartId', e.target.value) }, kostenartOptionen(store, { bereichId: p.bereichId || null, wert: p.kostenartId, mitAusgeblendeten: true, leer: 'Alle' }))),
    feld('Konto', h('select', { onchange: e => setze('kontoId', e.target.value) }, optionen([{ wert: '_ohne', text: '(ohne Konto)' }, ...store.daten.konten.map(k => ({ wert: k.id, text: k.name }))], p.kontoId, { leer: 'Alle' }))),
    feld('Status', h('select', { onchange: e => setze('status', e.target.value) }, optionen([{ wert: 'bezahlt', text: 'bezahlt' }, { wert: 'geplant', text: 'geplant' }], p.status, { leer: 'Alle' }))),
    feld('Suche', h('input', { type: 'search', placeholder: 'Text oder Betrag', value: p.text || '', onchange: e => setze('text', e.target.value) })),
    h('label.check', h('input', { type: 'checkbox', checked: p.hb === '1', onchange: e => setze('hb', e.target.checked ? '1' : '') }), ' Handlungsbedarf'),
    h('button.link', { type: 'button', onclick: () => { ctx.navigiere('journal', {}); } }, 'Filter zurücksetzen'),
    (p.von || p.bis) ? h('span.filter-info', `Zeitraum: ${p.von ? datum(p.von) : '…'} bis ${p.bis ? datum(p.bis) : '…'}`) : null,
  );

  // ----- Neue Buchung -----
  const neuBetrag = betragFeld(null, () => {}, { placeholder: '0,00', 'data-fokus': 'neu:betrag' });
  const neuKommentar = h('input', { type: 'text', placeholder: 'Kommentar' });
  const neuDatum = h('input.datum', { type: 'date', value: neuVorlage.datum, onchange: e => { neuVorlage.datum = e.target.value; } });
  const neuKa = h('select', { onchange: e => { neuVorlage.kostenartId = e.target.value; const k = store.kostenart(e.target.value); if (k?.standardbetrag && !neuBetrag.value) neuBetrag.value = betrag(k.standardbetrag); } },
    kostenartOptionen(store, { bereichId: p.bereichId || null, wert: neuVorlage.kostenartId || p.kostenartId }));
  const neuKonto = h('select', { onchange: e => { neuVorlage.kontoId = e.target.value; } }, kontoOptionen(store, neuVorlage.kontoId));
  const neuStatus = h('select', { onchange: e => { neuVorlage.status = e.target.value; } }, optionen([{ wert: 'bezahlt', text: 'bezahlt' }, { wert: 'geplant', text: 'geplant' }], neuVorlage.status));
  const anlegen = () => {
    const kostenartId = neuKa.value;
    const { parseBetrag } = ctx.format;
    const v = parseBetrag(neuBetrag.value);
    if (!kostenartId) return meldung('Bitte eine Kostenart wählen.', { art: 'fehler' });
    if (v === null) return meldung('Bitte einen gültigen Betrag eingeben.', { art: 'fehler' });
    if (!neuDatum.value) return meldung('Bitte ein Datum eingeben.', { art: 'fehler' });
    neuVorlage = { datum: neuDatum.value, kostenartId, kontoId: neuKonto.value, status: neuStatus.value };
    legeBuchungAn(store, { datum: neuDatum.value, kostenartId, betrag: v, kontoId: neuKonto.value || null, status: neuStatus.value, kommentar: neuKommentar.value });
    meldung('Buchung angelegt.', { art: 'ok' });
    setTimeout(() => el.querySelector('[data-fokus="neu:betrag"]')?.focus(), 30);
  };
  neuBetrag.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); anlegen(); } });
  neuKommentar.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); anlegen(); } });
  const neuZeile = h('div.neu-buchung',
    h('strong', 'Neue Buchung:'), neuDatum, neuKa, neuBetrag, neuKonto, neuStatus, neuKommentar,
    h('button.primaer', { type: 'button', onclick: anlegen }, '+ Hinzufügen'));

  // ----- Massenänderung -----
  const ausgewaehlt = liste.filter(b => auswahl.has(b.id));
  const masse = (felder, text) => {
    const ids = ausgewaehlt.map(b => b.id);
    store.aendere(`${ids.length} Buchungen: ${text}`, d => {
      for (const b of d.buchungen) if (auswahl.has(b.id)) {
        Object.assign(b, felder, { geaendertAm: new Date().toISOString() });
        if (felder.kostenartId) b.bereichId = d.kostenarten.find(k => k.id === felder.kostenartId)?.bereichId ?? b.bereichId;
      }
    });
    meldung(`${ids.length} Buchungen geändert.`, { aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
    if (felder.kostenartId) nachUmbuchung(store, ids);
  };
  const massenleiste = ausgewaehlt.length ? h('div.massenleiste',
    h('strong', `${ausgewaehlt.length} ausgewählt`),
    h('button', { type: 'button', onclick: () => masse({ status: 'bezahlt' }, 'bezahlt') }, '✓ bezahlt'),
    h('button', { type: 'button', onclick: () => masse({ status: 'geplant' }, 'geplant') }, '◷ geplant'),
    h('label', 'Konto: ', h('select', { onchange: e => e.target.value && masse({ kontoId: e.target.value === '_ohne' ? null : e.target.value }, 'Konto gesetzt') },
      optionen([{ wert: '_ohne', text: '(kein Konto)' }, ...store.daten.konten.filter(k => !k.aufgeloest).map(k => ({ wert: k.id, text: k.name }))], '', { leer: 'setzen …' }))),
    h('label', 'Kostenart: ', h('select', { onchange: e => e.target.value && masse({ kostenartId: e.target.value }, 'Kostenart gesetzt') }, kostenartOptionen(store, {}))),
    h('button.gefahr', { type: 'button', onclick: async () => { if (await frageLoeschen(ausgewaehlt.length)) { loescheBuchungen(store, ausgewaehlt.map(b => b.id)); auswahl.clear(); } } }, 'Löschen'),
    h('button.link', { type: 'button', onclick: () => { auswahl.clear(); ctx.app.zeigeSeite({ scrollBehalten: true }); } }, 'Auswahl aufheben'),
  ) : null;

  // ----- Tabelle -----
  const alleGewaehlt = liste.length > 0 && liste.every(b => auswahl.has(b.id));
  const kopf = h('tr',
    h('th.sel', h('input', { type: 'checkbox', title: 'Alle auswählen', checked: alleGewaehlt, onchange: e => { liste.forEach(b => e.target.checked ? auswahl.add(b.id) : auswahl.delete(b.id)); ctx.app.zeigeSeite({ scrollBehalten: true }); } })),
    h('th', 'Datum'), h('th', 'Bereich'), h('th', 'Kostenart'), h('th.zahl', 'Betrag'), h('th', 'Konto'), h('th', 'Status'), h('th', 'Kommentar'), h('th.mitte', { title: 'Handlungsbedarf: Häkchen setzen, wenn bei dieser Buchung noch etwas zu tun ist' }, '⚑ zu tun'), h('th', ''));
  const heute = heuteIso();
  const mitBeleg = buchungenMitBeleg(store.daten);
  const zeilen = liste.slice(0, anzeigeLimit).map((b, i) => {
    const k = idx.kostenart.get(b.kostenartId);
    const art = artVon(b, idx);
    const sel = h('input', { type: 'checkbox', checked: auswahl.has(b.id) });
    sel.addEventListener('click', e => {
      if (e.shiftKey && letzterIndex !== null) {
        const [a, z] = [Math.min(letzterIndex, i), Math.max(letzterIndex, i)];
        for (let j = a; j <= z; j++) sel.checked ? auswahl.add(liste[j].id) : auswahl.delete(liste[j].id);
      } else sel.checked ? auswahl.add(b.id) : auswahl.delete(b.id);
      letzterIndex = i;
      ctx.app.zeigeSeite({ scrollBehalten: true });
    });
    const hb = b.handlungsbedarf && !b.handlungsbedarf.erledigt;
    const tr = h('tr' + (hb ? '.handlung' : '') + (b.bankText ? '.mit-bank' : '') + (auswahl.has(b.id) ? '.gewaehlt' : '') + (b.status === 'geplant' ? '.geplant' : '') + (b.status === 'geplant' && b.datum < heute ? '.ueberfaellig' : ''),
      h('td.sel', sel),
      h('td', datumFeld(b.datum, v => aendereBuchung(store, b.id, { datum: v }, 'Datum geändert'), { 'data-fokus': b.id + ':datum' })),
      h('td.bereich', store.bereich(b.bereichId)?.name ?? '?'),
      h('td', h('select.kostenart', { 'data-fokus': b.id + ':ka', onchange: e => { aendereBuchung(store, b.id, { kostenartId: e.target.value }, 'Kostenart geändert'); nachUmbuchung(store, [b.id]); } }, kostenartOptionen(store, { wert: b.kostenartId })),
        mitBeleg.has(b.id) ? h('a.beleg-link', { href: `#/belege?tab=ablage&jahr=${b.datum.slice(0, 4)}&bereich=${b.bereichId}`, title: 'Beleg vorhanden' }, '📎') : null,
        b.personId && art !== 'forderung' ? h('div.klein.gelb', { title: 'Darlehensnehmer: zählt als Darlehen an diese Person, nicht im Ergebnis' }, '→ verliehen an ' + (store.person(b.personId)?.name || '?')) : null),
      h('td.zahl', betragFeld(b.betrag, v => aendereBuchung(store, b.id, { betrag: v }, 'Betrag geändert'), { 'data-fokus': b.id + ':betrag', class: 'betrag art-' + art })),
      h('td', h('select', { 'data-fokus': b.id + ':konto', onchange: e => aendereBuchung(store, b.id, { kontoId: e.target.value || null }, 'Konto geändert') }, kontoOptionen(store, b.kontoId))),
      h('td', statusKnopf(b.status, v => aendereBuchung(store, b.id, { status: v }, v === 'bezahlt' ? 'Als bezahlt markiert' : 'Als geplant markiert'), { 'data-fokus': b.id + ':status' })),
      h('td', h('input.kommentar', { type: 'text', value: b.kommentar || '', 'data-fokus': b.id + ':komm', onchange: e => aendereBuchung(store, b.id, { kommentar: e.target.value }, 'Kommentar geändert') })),
      h('td.mitte.nowrap.handlung-zelle',
        h('input', { type: 'checkbox', checked: !!hb, title: hb ? `Handlungsbedarf${b.handlungsbedarf.text ? ': ' + b.handlungsbedarf.text : ''}${b.handlungsbedarf.frist ? ' (bis ' + datum(b.handlungsbedarf.frist) + ')' : ''} – Häkchen weg = erledigt` : 'Handlungsbedarf: hier ist noch etwas zu tun', onchange: e => setzeHandlung(store, b, e.target.checked) }),
        h('button.symbol' + (hb ? '.aktiv' : ''), { type: 'button', title: 'Was ist zu tun? Frist eintragen …', onclick: () => handlungsbedarfDialog(store, b) }, '✎')),
      h('td.nowrap', h('button.symbol', { type: 'button', title: 'In der Monatsmatrix zeigen', onclick: () => ctx.navigiere('matrix', { bereich: b.bereichId, jahr: b.datum.slice(0, 4), ka: b.kostenartId, monat: +b.datum.slice(5, 7) }) }, '▦'),
        b.bankName && !b.teilNr ? h('button.symbol', { type: 'button', title: 'Regel merken: künftige Kontoauszüge wie diese Buchung zuordnen', onclick: () => { const u = umsatzAusBuchung(b, indexe(store.daten)); if (u) regelDialog(store, u, b.kostenartId); } }, '📌') : null,
        h('button.symbol', { type: 'button', title: 'Auf mehrere Kostenarten aufteilen', onclick: () => teileBuchung(store, b) }, '✂'), h('button.symbol.loeschen', { type: 'button', title: 'Löschen (rückgängig machbar)', onclick: () => loescheBuchungen(store, [b.id]) }, '🗑')),
    );
    tr.addEventListener('contextmenu', ev => kontextmenue(ev, [
      { text: b.status === 'bezahlt' ? 'Als geplant markieren' : 'Als bezahlt markieren', fn: () => aendereBuchung(store, b.id, { status: b.status === 'bezahlt' ? 'geplant' : 'bezahlt' }) },
      { text: 'Duplizieren', fn: () => legeBuchungAn(store, { ...b, id: undefined }, 'Buchung dupliziert') },
      { text: '✂ Aufteilen …', fn: () => teileBuchung(store, b) },
      ...(store.daten.personen.length && art !== 'neutral' ? [{ text: 'Darlehensnehmer …', fn: () => darlehensnehmerDialog(store, b) }] : []),
      { text: 'In Monatsmatrix zeigen', fn: () => ctx.navigiere('matrix', { bereich: b.bereichId, jahr: b.datum.slice(0, 4) }) },
      { text: 'Handlungsbedarf …', fn: () => handlungsbedarfDialog(store, b) },
      '-',
      { text: 'Löschen', fn: () => loescheBuchungen(store, [b.id]) },
    ]));
    if (k?.ausgeblendet) tr.classList.add('ausgeblendet');
    if (b.bankText) tr.title = 'Bank-Text: ' + b.bankText; // Tooltip erscheint mit kurzer Verzögerung
    return tr;
  });

  let ein = 0, aus = 0, neutral = 0;
  for (const b of liste) {
    const c = Math.round(b.betrag * 100), a = artVon(b, idx);
    if (a === 'einnahme') ein += c; else if (a === 'ausgabe') aus += c; else neutral += c;
  }
  const fuss = h('div.summenzeile',
    h('span', `${liste.length} Buchung${liste.length === 1 ? '' : 'en'}`),
    h('span', 'Einnahmen: ', h('strong.pos', betrag(ausCent(ein)))),
    h('span', 'Ausgaben: ', h('strong.neg', betrag(ausCent(aus)))),
    h('span', 'Saldo: ', h('strong' + (ein - aus >= 0 ? '.pos' : '.neg'), betrag(ausCent(ein - aus)))),
    neutral ? h('span.leise', 'Umbuchungen/verliehen: ' + betrag(ausCent(neutral))) : null,
  );

  anhaengen(el, 
    h('div.seitenkopf', h('h1', 'Buchungsjournal'),
      h('div.aktionen',
        h('button', { type: 'button', onclick: () => ctx.drucke('journal', { filter: f, params: p }) }, '🖨 Drucken'),
        h('button', { type: 'button', onclick: () => csvExport(store, liste) }, '⇩ CSV'))),
    schnellerfassung(ctx), filter, neuZeile, massenleiste,
    liste.length ? h('div.zeile.auswahlzeile', ...alleKnoepfe(auswahl, liste.map(b => b.id), () => ctx.app.zeigeSeite({ scrollBehalten: true })), h('span.klein.leise', 'Shift-Klick auf ein Häkchen markiert alle Zeilen dazwischen.')) : null,
    h('div.tabelle-scroll', h('table.journal', h('thead', kopf), h('tbody', zeilen))),
    liste.length > anzeigeLimit ? h('button.mehr', { type: 'button', onclick: () => { anzeigeLimit += 500; ctx.app.zeigeSeite({ scrollBehalten: true }); } }, `Weitere ${Math.min(500, liste.length - anzeigeLimit)} anzeigen (${liste.length - anzeigeLimit} verborgen)`) : null,
    liste.length === 0 ? h('p.leer', 'Keine Buchungen für diese Auswahl.') : null,
    fuss,
    verlauf(store),
  );
}

function feld(label, input) { return h('label.feld', h('span', label), input); }

function verlauf(store) {
  if (!store.daten.einstellungen.aenderungsverlauf) return null;
  const a = store.daten.aenderungen.slice(-100).reverse();
  return h('details.verlauf', h('summary', `Änderungsverlauf (${store.daten.aenderungen.length})`),
    a.length ? h('ul', a.map(x => h('li', h('span.leise', ctxZeit(x.zeit)), ' ', x.text))) : h('p.leise', 'Noch keine Änderungen.'));
}
function ctxZeit(iso) { return new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }); }

async function darlehensnehmerDialog(store, b) {
  const sel = h('select', optionen(store.daten.personen.map(p => ({ wert: p.id, text: p.name })), b.personId, { leer: '– keiner –' }));
  const w = await dialog({ titel: 'Darlehensnehmer', inhalt: h('div.formular',
    h('p', 'Haben Sie das für eine Person bezahlt, die es zurückzahlen soll (z. B. Heimkosten)? Dann zählt die Buchung als Darlehen an diese Person und nicht im Ergebnis. Eine Einnahme mit Darlehensnehmer gilt als Rückzahlung.'),
    h('label', 'Person', sel)), knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Übernehmen', wert: true, art: 'primaer' }] });
  if (w) aendereBuchung(store, b.id, { personId: sel.value || null }, sel.value ? 'Darlehensnehmer gesetzt' : 'Darlehensnehmer entfernt');
}

/** Häkchen „Handlungsbedarf“: an = offen (Text und Frist bleiben erhalten), aus = erledigt */
function setzeHandlung(store, b, an) {
  const alt = b.handlungsbedarf || {};
  aendereBuchung(store, b.id, { handlungsbedarf: an ? { text: alt.text || '', frist: alt.frist || null, erledigt: false } : { ...alt, erledigt: true, erledigtAm: new Date().toISOString() } },
    an ? 'Handlungsbedarf markiert' : 'Handlungsbedarf erledigt');
}

async function handlungsbedarfDialog(store, b) {
  const hb = b.handlungsbedarf || {};
  const text = h('input', { type: 'text', value: hb.text || '', placeholder: 'z. B. Abo kündigen' });
  const frist = h('input', { type: 'date', value: hb.frist || '' });
  const w = await dialog({
    titel: 'Handlungsbedarf',
    inhalt: h('div.formular', h('label', 'Was ist zu tun?', text), h('label', 'Frist', frist)),
    knoepfe: [
      ...(b.handlungsbedarf ? [{ text: 'Markierung entfernen', wert: 'weg' }] : []),
      { text: 'Abbrechen', wert: null },
      { text: 'Speichern', wert: 'ok', art: 'primaer' },
    ],
  });
  if (w === 'weg') aendereBuchung(store, b.id, { handlungsbedarf: null }, 'Handlungsbedarf entfernt');
  if (w === 'ok') aendereBuchung(store, b.id, { handlungsbedarf: { text: text.value, frist: frist.value || null, erledigt: false } }, 'Handlungsbedarf markiert');
}

function csvExport(store, liste) {
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const kopf = ['Datum', 'Bereich', 'Gruppe', 'Kostenart', 'Betrag', 'Konto', 'Status', 'Kommentar', 'Bank-Text'];
  const zeilen = liste.map(b => {
    const k = store.kostenart(b.kostenartId);
    return [datum(b.datum), store.bereich(b.bereichId)?.name, store.gruppe(k?.gruppeId)?.name, k?.name, betrag(b.betrag), store.konto(b.kontoId)?.name ?? '', b.status, b.kommentar, b.bankText || ''].map(q).join(';');
  });
  herunterladen(`buchungen_${heuteIso()}.csv`, '﻿' + [kopf.map(q).join(';'), ...zeilen].join('\r\n'), 'text/csv;charset=utf-8');
}

function druck(el, ctx, { filter = {}, params = {} } = {}) {
  const { store } = ctx;
  const liste = filtereBuchungen(store.daten, { ...filter, sortierung: 'alt' });
  const idx = indexe(store.daten);
  const beschr = [
    params.jahr && params.jahr !== 'alle' ? 'Jahr ' + params.jahr : 'alle Jahre',
    params.monat ? MONATE[params.monat - 1] : null,
    params.bereichId ? store.bereich(params.bereichId)?.name : null,
    params.kostenartId ? store.kostenart(params.kostenartId)?.name : null,
    params.status, params.text ? `„${params.text}“` : null,
  ].filter(Boolean).join(' · ');
  let summe = 0;
  anhaengen(el, 
    h('p.druck-untertitel', beschr),
    h('table.druck-tabelle',
      h('thead', h('tr', h('th', 'Datum'), h('th', 'Bereich'), h('th', 'Kostenart'), h('th.zahl', 'Betrag'), h('th', 'Konto'), h('th', 'Status'), h('th', 'Kommentar'))),
      h('tbody', liste.map(b => {
        const a = artVon(b, idx);
        const c = Math.round(b.betrag * 100);
        summe += a === 'einnahme' ? c : a === 'ausgabe' ? -c : 0;
        return h('tr' + (b.status === 'geplant' ? '.geplant' : ''),
          h('td', datum(b.datum)), h('td', store.bereich(b.bereichId)?.name), h('td', idx.kostenart.get(b.kostenartId)?.name),
          h('td.zahl', (a === 'ausgabe' ? '−' : '') + betrag(b.betrag)), h('td', store.konto(b.kontoId)?.name ?? ''), h('td', b.status), h('td.komm', b.kommentar));
      })),
      h('tfoot', h('tr', h('td', { colspan: 3 }, `${liste.length} Buchungen · Saldo (Einnahmen − Ausgaben)`), h('td.zahl', betrag(ausCent(summe))), h('td', { colspan: 3 }))),
    ),
  );
}

export default {
  id: 'journal',
  titel: 'Buchungsjournal',
  beschreibung: 'Alle Buchungen als filterbare Liste mit direkter Bearbeitung.',
  reihenfolge: 30,
  seiten: [{ pfad: 'journal', titel: 'Journal', symbol: '📒', reihenfolge: 30, render }],
  berichte: [{ id: 'journal', titel: 'Buchungsjournal', format: 'hoch', render: druck }],
};

/** Eine Buchung auf mehrere Kostenarten aufteilen: die erste Kostenart bleibt in der Buchung, für die weiteren entstehen neue Buchungen */
async function teileBuchung(store, b) {
  const cent = Math.round(Math.abs(b.betrag) * 100);
  const vz = b.betrag < 0 ? -1 : 1;
  const r = await aufteilDialog(store, { gesamt: cent, teile: [{ kostenartId: b.kostenartId, cent }], titel: `Buchung aufteilen (${betrag(b.betrag)} €)`,
    info: 'Die erste Zeile bleibt die bisherige Buchung, für jede weitere entsteht eine neue Buchung mit gleichem Datum, Konto und Status.' });
  if (!r) return;
  store.aendere('Buchung aufgeteilt', d => {
    const x = d.buchungen.find(y => y.id === b.id);
    if (!x) return;
    r.teile.forEach((t, i) => {
      const kId = loeseKostenart(d, t.kostenartId);
      const k = d.kostenarten.find(y => y.id === kId);
      if (!k) return;
      if (i === 0) Object.assign(x, { kostenartId: k.id, bereichId: k.bereichId, betrag: vz * t.cent / 100, geaendertAm: new Date().toISOString() });
      else d.buchungen.push({ ...nb({ datum: x.datum, bereichId: k.bereichId, kostenartId: k.id, betrag: vz * t.cent / 100, kontoId: x.kontoId, status: x.status, kommentar: x.kommentar ? x.kommentar + ' (aufgeteilt)' : 'aufgeteilt', quelle: x.quelle, mieterId: k.mieterId ?? null, personId: k.personId ?? null }), ...(x.bankName ? { bankName: x.bankName } : {}) });
    });
  });
  meldung(`Buchung in ${r.teile.length} Teile aufgeteilt.`, { art: 'ok', aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
}
