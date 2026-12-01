// Modul: Kasse (Bargeld) – Bar-Einnahmen und -Ausgaben, Kassenstand, Kassenbuch.
import { anhaengen, h, optionen, meldung } from '../../core/ui.js';
import { betrag, ausCent, datum, MONATE, heuteIso, parseBetrag, inCent } from '../../core/format.js';
import { neueKostenart } from '../../core/model.js';
import { kostenartOptionen, legeBuchungAn, loescheBuchungen } from '../../core/widgets.js';
import { kassenbuch } from './rechnen.js';

function zeitraumAus(p) {
  const jahr = p.jahr || String(new Date().getFullYear());
  if (p.monat) { const m = String(p.monat).padStart(2, '0'); return { von: `${jahr}-${m}-01`, bis: `${jahr}-${m}-31`, jahr, monat: p.monat }; }
  return { von: `${jahr}-01-01`, bis: `${jahr}-12-31`, jahr, monat: '' };
}

/** Kostenart für Bargeld-Umbuchungen (Abhebung in die Kasse / Einzahlung aufs Konto) */
function umbuchungsArt(store) {
  let k = store.daten.kostenarten.find(x => x.gruppeId === 'umbuchung' && x.bereichId === 'privat' && x.name === 'Bargeld Kasse ↔ Konto');
  if (!k) {
    k = neueKostenart({ name: 'Bargeld Kasse ↔ Konto', bereichId: 'privat', gruppeId: 'umbuchung', notiz: 'Abhebungen und Einzahlungen der Kasse (zählt nicht im Ergebnis)' });
    store.aendere('Kostenart für Bargeld angelegt', d => { d.kostenarten.push(k); });
  }
  return k;
}

function render(el, ctx, params) {
  const { store } = ctx;
  const z = zeitraumAus(params);
  const konto = store.konto('kasse');
  if (!konto) return anhaengen(el, h('p', 'Kein Bar-Konto „kasse“ vorhanden.'));
  const kb = kassenbuch(store.daten, 'kasse', { von: z.von, bis: z.bis });
  const gesamt = kassenbuch(store.daten, 'kasse');
  const setze = p => { ctx.setzeParameter(p); ctx.app.zeigeSeite({ scrollBehalten: true }); };

  // Erfassen
  const art = h('select', optionen([{ wert: 'aus', text: 'Ausgabe (bar bezahlt)' }, { wert: 'ein', text: 'Einnahme (bar erhalten)' }, { wert: 'zu', text: 'Geld in die Kasse (z. B. Abhebung)' }, { wert: 'ab', text: 'Geld aus der Kasse aufs Konto' }], 'aus'));
  const ka = h('select', kostenartOptionen(store, {}));
  const bt = h('input.betrag', { type: 'text', inputmode: 'decimal', placeholder: '0,00' });
  const dt = h('input.datum', { type: 'date', value: heuteIso() });
  const tx = h('input.kommentar', { type: 'text', placeholder: 'Text / Beleg' });
  art.addEventListener('change', () => { ka.disabled = ['zu', 'ab'].includes(art.value); });
  const add = () => {
    const v = parseBetrag(bt.value);
    if (v === null || v <= 0) return meldung('Bitte einen Betrag eingeben.', { art: 'fehler' });
    if (art.value === 'zu' || art.value === 'ab') {
      const k = umbuchungsArt(store);
      legeBuchungAn(store, { datum: dt.value, kostenartId: k.id, betrag: v, kontoId: 'kasse', status: 'bezahlt', kassenzugang: art.value === 'zu', kommentar: tx.value || (art.value === 'zu' ? 'Bargeld in die Kasse' : 'Bargeld aufs Konto') }, art.value === 'zu' ? 'Kasse: Geld eingelegt' : 'Kasse: Geld entnommen');
    } else {
      if (!ka.value) return meldung('Bitte wählen, wofür.', { art: 'fehler' });
      const g = store.gruppe(store.kostenart(ka.value)?.gruppeId);
      if (art.value === 'ein' && g?.art !== 'einnahme') return meldung('Für eine Einnahme bitte eine Einnahme-Kostenart wählen (z. B. eine Miete).', { art: 'fehler' });
      if (art.value === 'aus' && g?.art === 'einnahme') return meldung('Für eine Ausgabe bitte eine Ausgabe-Kostenart wählen.', { art: 'fehler' });
      legeBuchungAn(store, { datum: dt.value, kostenartId: ka.value, betrag: v, kontoId: 'kasse', status: 'bezahlt', kommentar: tx.value }, 'Barbuchung');
    }
    meldung('In der Kasse gebucht.', { art: 'ok' });
  };
  bt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });

  // Kassensturz
  const gezaehlt = h('input.betrag', { type: 'text', inputmode: 'decimal', placeholder: 'gezählt' });
  const ergebnis = h('span');
  gezaehlt.addEventListener('input', () => {
    const v = parseBetrag(gezaehlt.value);
    ergebnis.textContent = v === null ? '' : (inCent(v) === gesamt.bestand ? '✓ stimmt' : `Differenz ${betrag(ausCent(inCent(v) - gesamt.bestand))} €`);
    ergebnis.className = v === null ? '' : inCent(v) === gesamt.bestand ? 'ok' : 'rot';
  });

  const jahre = [...new Set([...store.jahre(), +z.jahr])].sort();
  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Kasse'),
      h('div.aktionen', h('button', { type: 'button', onclick: () => ctx.drucke('kassenbuch', { von: z.von, bis: z.bis, jahr: z.jahr, monat: z.monat }) }, '🖨 Kassenbuch drucken'))),
    h('div.spalten',
      h('section.karte.kassenstand', h('h2', 'Kassenstand heute'), h('div.gross-zahl' + (gesamt.bestand < 0 ? '.neg' : ''), betrag(ausCent(gesamt.bestand)) + ' €'),
        h('div.zeile', 'Kassensturz: ', gezaehlt, ergebnis),
        h('details', h('summary', 'Anfangsbestand'),
          h('div.zeile', 'Bestand ', h('input.betrag', { type: 'text', value: betrag(konto.anfangsbestand || 0), onchange: e => { const v = parseBetrag(e.target.value); if (v === null) return; store.aendere('Anfangsbestand Kasse geändert', d => { d.konten.find(k => k.id === 'kasse').anfangsbestand = v; }); } }),
            ' am ', h('input.datum', { type: 'date', value: konto.anfangsdatum || '', onchange: e => store.aendere('Anfangsdatum Kasse geändert', d => { d.konten.find(k => k.id === 'kasse').anfangsdatum = e.target.value || null; }) })),
          h('p.hilfe', 'Buchungen vor dem Anfangsdatum zählen nicht zum Kassenstand.'))),
      h('section.karte', h('h2', 'Barbuchung erfassen'),
        h('div.formular', h('label', 'Art', art), h('label', 'Wofür', ka), h('div.zeile', h('label.feld', h('span', 'Betrag'), bt), h('label.feld', h('span', 'Datum'), dt)), h('label', 'Text', tx),
          h('button.primaer', { type: 'button', onclick: add }, 'Buchen'))),
    ),
    h('div.filterleiste',
      h('label.feld', h('span', 'Jahr'), h('select', { onchange: e => setze({ jahr: e.target.value }) }, optionen(jahre.map(j => ({ wert: j, text: j })), z.jahr))),
      h('label.feld', h('span', 'Monat'), h('select', { onchange: e => setze({ monat: e.target.value }) }, optionen(MONATE.map((m, i) => ({ wert: i + 1, text: m })), z.monat, { leer: 'ganzes Jahr' })))),
    h('section.karte', h('h2', 'Kassenbuch'), kassenTabelle(ctx, kb, true)),
  );
}

function kassenTabelle(ctx, kb, interaktiv) {
  const { store } = ctx;
  return h('table' + (interaktiv ? '.einfach' : '.druck-tabelle'),
    h('thead', h('tr', h('th', 'Datum'), h('th', 'Bereich'), h('th', 'Wofür'), h('th', 'Text'), h('th.zahl', 'Einnahme'), h('th.zahl', 'Ausgabe'), h('th.zahl', 'Bestand'), interaktiv ? h('th') : null)),
    h('tbody',
      h('tr.leise', h('td', { colspan: 6 }, 'Vortrag'), h('td.zahl', betrag(ausCent(kb.vortrag))), interaktiv ? h('td') : null),
      kb.zeilen.map(z => h('tr',
        h('td', datum(z.buchung.datum)), h('td', store.bereich(z.buchung.bereichId)?.name), h('td', z.kostenart?.name), h('td.komm', z.buchung.kommentar),
        h('td.zahl.pos', z.ein ? betrag(ausCent(z.ein)) : ''), h('td.zahl.neg', z.aus ? betrag(ausCent(z.aus)) : ''), h('td.zahl', betrag(ausCent(z.bestand))),
        interaktiv ? h('td', h('button.symbol.loeschen', { type: 'button', title: 'Löschen', onclick: () => loescheBuchungen(store, [z.buchung.id]) }, '🗑')) : null))),
    h('tfoot', h('tr', h('th', { colspan: 4 }, 'Summe / Endbestand'), h('td.zahl', betrag(ausCent(kb.summeEin))), h('td.zahl', betrag(ausCent(kb.summeAus))), h('td.zahl', betrag(ausCent(kb.bestand))), interaktiv ? h('td') : null)),
  );
}

function druck(el, ctx, { von, bis }) {
  const kb = kassenbuch(ctx.store.daten, 'kasse', { von, bis });
  anhaengen(el, h('p.druck-untertitel', `Zeitraum ${datum(von)} bis ${datum(bis > heuteIso() ? heuteIso() : bis)}`), kassenTabelle(ctx, kb, false),
    h('p.fussnote', 'Nur bezahlte Barbuchungen. Bestand = Anfangsbestand + Einnahmen − Ausgaben.'),
    h('p', { style: { marginTop: '15mm' } }, 'Geprüft: ____________________   Datum: ____________'));
}

export default {
  id: 'kasse',
  titel: 'Kasse (Bar)',
  beschreibung: 'Bar-Einnahmen und -Ausgaben, Kassenstand, Kassenbuch.',
  reihenfolge: 45,
  seiten: [{ pfad: 'kasse', titel: 'Kasse', symbol: '💶', reihenfolge: 45, render }],
  berichte: [{ id: 'kassenbuch', format: 'hoch', render: druck, titel: (ctx, o) => `Kassenbuch ${o.monat ? MONATE[o.monat - 1] + ' ' : ''}${o.jahr}` }],
  kacheln: [{ titel: 'Kassenstand', reihenfolge: 30, render(el, ctx) {
    const kb = kassenbuch(ctx.store.daten, 'kasse');
    anhaengen(el, h('div.gross-zahl', betrag(ausCent(kb.bestand)) + ' €'), h('a', { href: '#/kasse' }, 'Zur Kasse →'));
  } }],
};
