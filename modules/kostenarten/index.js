// Modul: Kostenarten verwalten – anlegen, umbenennen, sortieren (Drag & Drop), ausblenden.
import { anhaengen, h, optionen, meldung, bestaetige, dialog } from '../../core/ui.js';
import { betrag, parseBetrag } from '../../core/format.js';
import { RHYTHMEN, neueKostenart, neueId } from '../../core/model.js';

let ziehId = null;

function render(el, ctx, params) {
  const { store } = ctx;
  const bereiche = store.bereicheSortiert();
  const bereichId = params.bereich && store.bereich(params.bereich) ? params.bereich : bereiche[0]?.id;
  const zeigeAusgeblendete = params.alle === '1';
  const setze = p => { ctx.setzeParameter(p); ctx.app.zeigeSeite({ scrollBehalten: true }); };
  const anzahl = new Map();
  for (const b of store.daten.buchungen) anzahl.set(b.kostenartId, (anzahl.get(b.kostenartId) || 0) + 1);

  const aendere = (id, felder, label = 'Kostenart geändert') => store.aendere(label, d => Object.assign(d.kostenarten.find(k => k.id === id), felder));

  const gruppenBloecke = store.gruppenSortiert().map(g => {
    const ks = store.kostenartenVon(bereichId, { mitAusgeblendeten: true }).filter(k => k.gruppeId === g.id && (zeigeAusgeblendete || !k.ausgeblendet));
    const tbody = h('tbody', { dataset: { gruppe: g.id } });
    tbody.addEventListener('dragover', e => { if (ziehId) { e.preventDefault(); tbody.classList.add('drop-ziel'); } });
    tbody.addEventListener('dragleave', () => tbody.classList.remove('drop-ziel'));
    tbody.addEventListener('drop', e => {
      e.preventDefault(); tbody.classList.remove('drop-ziel');
      const zielZeile = e.target.closest('tr[data-id]');
      verschiebe(store, ziehId, g.id, zielZeile?.dataset.id ?? null, bereichId);
      ziehId = null;
    });
    ks.forEach((k, i) => {
      const n = anzahl.get(k.id) || 0;
      const tr = h('tr' + (k.ausgeblendet ? '.ausgeblendet' : '') + (params.markiert === k.id ? '.markiert' : ''), { draggable: 'true', dataset: { id: k.id } },
        h('td.griff', { title: 'Ziehen zum Sortieren' }, '⠿'),
        h('td', h('input.name', { type: 'text', value: k.name, 'data-fokus': k.id + ':name', onchange: e => e.target.value.trim() && aendere(k.id, { name: e.target.value.trim() }, 'Kostenart umbenannt') })),
        h('td', h('select', { 'data-fokus': k.id + ':gruppe', onchange: e => aendere(k.id, { gruppeId: e.target.value }, 'Gruppe geändert') }, optionen(store.gruppenSortiert().map(x => ({ wert: x.id, text: x.name })), k.gruppeId))),
        h('td', h('input', { type: 'text', value: k.vertragsnummer || '', placeholder: '–', size: 12, 'data-fokus': k.id + ':vnr', title: 'Mehrere Nummern mit Komma trennen. Kommt eine Nummer im Kontoauszug vor, wird der Umsatz dieser Kostenart zugeordnet.', onchange: e => aendere(k.id, { vertragsnummer: e.target.value }) }),
          (k.bankNummern || []).length ? h('div.nummern', { title: 'Aus dem Kontoauszug gelernt' }, k.bankNummern.map(nr => h('span.nummer', nr,
            h('button.symbol', { type: 'button', title: 'Nummer entfernen', onclick: () => aendere(k.id, { bankNummern: k.bankNummern.filter(x => x !== nr) }, 'Vertragsnummer entfernt') }, '×')))) : null),
        h('td', h('select', { 'data-fokus': k.id + ':rh', onchange: e => aendere(k.id, { rhythmus: e.target.value }) }, optionen(Object.entries(RHYTHMEN).map(([w, t]) => ({ wert: w, text: t })), k.rhythmus))),
        h('td', h('input.betrag', { type: 'text', value: k.standardbetrag != null ? betrag(k.standardbetrag) : '', placeholder: '–', size: 9, 'data-fokus': k.id + ':std', onchange: e => { const v = e.target.value.trim() ? parseBetrag(e.target.value) : null; if (e.target.value.trim() && v === null) return meldung('Ungültiger Betrag', { art: 'fehler' }); aendere(k.id, { standardbetrag: v }); } })),
        h('td', g.art === 'forderung'
          ? h('select', { title: 'Darlehensnehmer', onchange: e => aendere(k.id, { personId: e.target.value || null }, 'Darlehensnehmer geändert') }, optionen(store.daten.personen.map(p => ({ wert: p.id, text: p.name })), k.personId, { leer: '– Person –' }))
          : (g.id === 'miete' || g.id === 'nebenkosten')
            ? h('select', { title: 'Mieter', onchange: e => aendere(k.id, { mieterId: e.target.value || null }, 'Mieter geändert') }, optionen(store.daten.mieter.filter(m => m.bereichId === bereichId).map(m => ({ wert: m.id, text: m.name })), k.mieterId, { leer: '– Mieter –' }))
            : null),
        h('td', h('input.notiz', { type: 'text', value: k.notiz || '', placeholder: 'Notiz', 'data-fokus': k.id + ':notiz', onchange: e => aendere(k.id, { notiz: e.target.value }) })),
        h('td.zahl.leise', { title: 'Anzahl Buchungen' }, n),
        h('td.aktionen-zelle',
          h('button.symbol', { type: 'button', title: 'Nach oben', disabled: i === 0, onclick: () => verschiebeSchritt(store, k.id, -1, bereichId) }, '▲'),
          h('button.symbol', { type: 'button', title: 'Nach unten', disabled: i === ks.length - 1, onclick: () => verschiebeSchritt(store, k.id, 1, bereichId) }, '▼'),
          h('button.symbol', { type: 'button', title: k.ausgeblendet ? 'Einblenden' : 'Ausblenden (bleibt in alten Jahren sichtbar)', onclick: () => aendere(k.id, { ausgeblendet: !k.ausgeblendet }, k.ausgeblendet ? 'Kostenart eingeblendet' : 'Kostenart ausgeblendet') }, k.ausgeblendet ? '👁' : '🚫'),
          h('button.symbol.loeschen', {
            type: 'button', title: n ? 'Hat Buchungen – bitte ausblenden statt löschen' : 'Löschen', disabled: n > 0,
            onclick: async () => { if (await bestaetige(`Kostenart „${k.name}“ löschen?`, { ja: 'Löschen', gefahr: true })) store.aendere('Kostenart gelöscht', d => { d.kostenarten = d.kostenarten.filter(x => x.id !== k.id); }); },
          }, '🗑'),
        ),
      );
      tr.addEventListener('dragstart', e => { ziehId = k.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k.id); tr.classList.add('zieht'); });
      tr.addEventListener('dragend', () => { tr.classList.remove('zieht'); });
      // Eingabefelder sollen Text markieren können, nicht die Zeile ziehen
      tr.querySelectorAll('input,select').forEach(x => {
        x.addEventListener('mousedown', () => { tr.draggable = false; });
        x.addEventListener('blur', () => { tr.draggable = true; });
      });
      tbody.appendChild(tr);
    });
    if (!ks.length) tbody.appendChild(h('tr.leer', h('td', { colspan: 10 }, 'Keine Kostenarten – hierher ziehen oder neu anlegen.')));
    return h('section.karte.ka-gruppe',
      h('div.ka-kopf', h('h2', g.name, h('small.leise', ' · ' + ({ einnahme: 'Einnahme', ausgabe: 'Ausgabe', neutral: 'zählt nicht', forderung: 'Forderung, zählt nicht' }[g.art]))),
        h('button.klein', { type: 'button', onclick: () => neu(store, bereichId, g.id) }, '+ Neue Kostenart')),
      h('table.kostenarten', h('thead', h('tr', h('th'), h('th', 'Bezeichnung'), h('th', 'Gruppe'), h('th', 'Vertragsnr.'), h('th', 'Rhythmus'), h('th', 'Standardbetrag'), h('th', g.art === 'forderung' ? 'Person' : (g.id === 'miete' || g.id === 'nebenkosten') ? 'Mieter' : ''), h('th', 'Notiz'), h('th', 'Buch.'), h('th'))), tbody),
    );
  });

  anhaengen(el, 
    h('div.seitenkopf', h('h1', 'Kostenarten'),
      h('div.aktionen', h('button', { type: 'button', onclick: () => ctx.drucke('kostenarten', { bereichId }) }, '🖨 Drucken'))),
    h('div.filterleiste',
      h('div.tabs', bereiche.map(b => h('button' + (b.id === bereichId ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ bereich: b.id }) }, b.name))),
      h('label.check', h('input', { type: 'checkbox', checked: zeigeAusgeblendete, onchange: e => setze({ alle: e.target.checked ? '1' : '' }) }), ' Ausgeblendete zeigen'),
      h('button.klein', { type: 'button', onclick: () => neuePerson(store) }, '+ Person (Darlehensnehmer)'),
    ),
    h('p.hilfe', 'Zeilen mit ⠿ ziehen, um die Reihenfolge zu ändern oder sie in eine andere Gruppe zu verschieben. Kostenarten mit Buchungen können nur ausgeblendet werden – in alten Jahren bleiben sie sichtbar.'),
    ...gruppenBloecke,
  );
  if (params.markiert) setTimeout(() => el.querySelector('tr.markiert')?.scrollIntoView({ block: 'center' }), 50);
}

function neu(store, bereichId, gruppeId) {
  const sort = Math.max(0, ...store.daten.kostenarten.filter(k => k.bereichId === bereichId && k.gruppeId === gruppeId).map(k => k.sort)) + 10;
  const k = neueKostenart({ bereichId, gruppeId, sort, name: 'Neue Kostenart' });
  store.aendere('Kostenart angelegt', d => { d.kostenarten.push(k); });
  setTimeout(() => { const i = document.querySelector(`[data-fokus="${k.id}:name"]`); i?.focus(); i?.select(); }, 30);
}

async function neuePerson(store) {
  const feld = h('input', { type: 'text', placeholder: 'Name' });
  const ok = await dialog({ titel: 'Neue Person (Darlehensnehmer)', inhalt: h('div.formular', h('label', 'Name', feld)), knoepfe: [{ text: 'Abbrechen', wert: false }, { text: 'Anlegen', wert: true, art: 'primaer' }] });
  const name = feld.value;
  if (!ok || !name?.trim()) return;
  store.aendere('Person angelegt', d => { d.personen.push({ id: neueId('p'), name: name.trim(), notiz: '', vereinbarung: '' }); });
  meldung(`Person „${name.trim()}“ angelegt.`, { art: 'ok' });
}

/** Neu sortieren: id vor zielId (oder ans Ende) in gruppeId */
export function verschiebe(store, id, gruppeId, zielId, bereichId) {
  if (!id || id === zielId) return;
  store.aendere('Kostenart verschoben', d => {
    const k = d.kostenarten.find(x => x.id === id);
    if (!k) return;
    k.gruppeId = gruppeId;
    const liste = d.kostenarten.filter(x => x.bereichId === bereichId && x.gruppeId === gruppeId && x.id !== id).sort((a, b) => a.sort - b.sort);
    const pos = zielId ? liste.findIndex(x => x.id === zielId) : -1;
    liste.splice(pos < 0 ? liste.length : pos, 0, k);
    liste.forEach((x, i) => { x.sort = (i + 1) * 10; });
  });
}

function verschiebeSchritt(store, id, richtung, bereichId) {
  const k = store.kostenart(id);
  const liste = store.daten.kostenarten.filter(x => x.bereichId === bereichId && x.gruppeId === k.gruppeId).sort((a, b) => a.sort - b.sort);
  const i = liste.findIndex(x => x.id === id);
  const j = i + richtung;
  if (j < 0 || j >= liste.length) return;
  store.aendere('Kostenart verschoben', d => {
    const ls = d.kostenarten.filter(x => x.bereichId === bereichId && x.gruppeId === k.gruppeId).sort((a, b) => a.sort - b.sort);
    [ls[i], ls[j]] = [ls[j], ls[i]];
    ls.forEach((x, n) => { x.sort = (n + 1) * 10; });
  });
}

function druck(el, ctx, { bereichId }) {
  const { store } = ctx;
  for (const b of store.bereicheSortiert()) {
    if (bereichId && b.id !== bereichId) continue;
    anhaengen(el, h('h2', b.name));
    for (const g of store.gruppenSortiert()) {
      const ks = store.kostenartenVon(b.id).filter(k => k.gruppeId === g.id);
      if (!ks.length) continue;
      anhaengen(el, h('h3', g.name), h('table.druck-tabelle', h('thead', h('tr', h('th', 'Bezeichnung'), h('th', 'Vertragsnr.'), h('th', 'Rhythmus'), h('th.zahl', 'Standardbetrag'), h('th', 'Notiz'))),
        h('tbody', ks.map(k => h('tr', h('td', k.name), h('td', k.vertragsnummer), h('td', RHYTHMEN[k.rhythmus] ?? ''), h('td.zahl', k.standardbetrag != null ? betrag(k.standardbetrag) : ''), h('td', k.notiz))))));
    }
  }
}

export default {
  id: 'kostenarten',
  titel: 'Kostenarten',
  beschreibung: 'Zeilenbezeichnungen verwalten: anlegen, umbenennen, sortieren, ausblenden.',
  reihenfolge: 40,
  seiten: [{ pfad: 'kostenarten', titel: 'Kostenarten', symbol: '☰', reihenfolge: 40, menue: 'mehr', render }],
  berichte: [{ id: 'kostenarten', titel: 'Kostenarten', format: 'hoch', render: druck }],
};
