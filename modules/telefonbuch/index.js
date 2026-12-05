// Modul: Telefonbuch – Kontakte (Mieter, Handwerker, Ämter, Versorger …) mit Suche.
import { anhaengen, h, optionen, meldung, bestaetige } from '../../core/ui.js';
import { neuerKontakt } from '../../core/model.js';
import { sucheKontakte, KATEGORIEN, telLink, fuegeKontakteEin } from './rechnen.js';
import { dekodiere, zerlegeCsv, erkenneTrenner } from '../bankimport/csv.js';

const zustand = { suche: '', kategorie: '' };

function render(el, ctx, params) {
  const { store } = ctx;
  const kontakte = store.daten.kontakte || [];
  const aendere = (id, felder, label = 'Kontakt geändert') => store.aendere(label, d => Object.assign(d.kontakte.find(k => k.id === id), felder));
  const liste = sucheKontakte(store.daten, zustand.suche, zustand.kategorie);
  const such = h('input.suche', { type: 'search', value: zustand.suche, placeholder: 'Suchen: Name, Firma, Nummer, Notiz …', 'data-fokus': 'tel:suche',
    oninput: e => { zustand.suche = e.target.value; ctx.app.zeigeSeite({ scrollBehalten: true }); } });
  const kategorien = [...new Set([...KATEGORIEN, ...kontakte.map(k => k.kategorie).filter(Boolean)])];
  const neu = () => {
    const k = neuerKontakt({ kategorie: zustand.kategorie || '', name: zustand.suche.trim() && !/\d/.test(zustand.suche) ? zustand.suche.trim() : '' });
    store.aendere('Kontakt angelegt', d => { d.kontakte = d.kontakte || []; d.kontakte.unshift(k); });
    zustand.suche = ''; zustand.kategorie = '';
    setTimeout(() => document.querySelector(`[data-fokus="${k.id}:name"]`)?.focus(), 40);
  };
  const ausMietern = () => {
    let n = 0;
    store.aendere('Mieter ins Telefonbuch übernommen', d => {
      d.kontakte = d.kontakte || [];
      for (const m of d.mieter) {
        if (m.bis && m.bis < new Date().toISOString().slice(0, 10)) continue;
        if (d.kontakte.some(k => k.mieterId === m.id)) continue;
        d.kontakte.push(neuerKontakt({ name: m.name, kategorie: 'Mieter', mieterId: m.id, adresse: [d.bereiche.find(b => b.id === m.bereichId)?.beschreibung, m.einheit].filter(Boolean).join(', ') }));
        n++;
      }
    });
    meldung(n ? `${n} Mieter übernommen – Nummern bitte ergänzen.` : 'Alle aktuellen Mieter stehen schon im Telefonbuch.', { art: 'ok' });
  };
  const datei = h('input', { type: 'file', accept: '.csv,.txt,text/csv', hidden: true, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    const text = dekodiere(await f.arrayBuffer());
    const zeilen = zerlegeCsv(text, erkenneTrenner(text));
    let erg;
    store.aendere(`Telefonbuch importiert (${f.name})`, d => { d.kontakte = d.kontakte || []; erg = fuegeKontakteEin(d.kontakte, zeilen, neuerKontakt); });
    meldung(`${erg.neu} Kontakte neu, ${erg.ergaenzt} ergänzt, ${erg.gleich} schon vorhanden.`, { art: 'ok', dauer: 8000, aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
  } });
  const feld = (k, name, titel, attrs = {}) => h('label.feld' + (attrs.breit ? '.breit' : ''), h('span', titel),
    h('input', { type: attrs.typ || 'text', value: k[name] || '', 'data-fokus': `${k.id}:${name}`, placeholder: attrs.platzhalter || '', onchange: e => aendere(k.id, { [name]: e.target.value.trim() }) }));
  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Telefonbuch'),
      h('div.aktionen', h('button.primaer', { type: 'button', onclick: neu }, '+ Neuer Kontakt'),
        h('button', { type: 'button', title: 'CSV mit Spalten Name;Firma;Kategorie;Telefon;Mobil;Weitere;E-Mail;Notiz – Doppelte werden zusammengelegt', onclick: () => datei.click() }, '⇪ Importieren'), datei,
        store.daten.mieter.length ? h('button', { type: 'button', title: 'Aktuelle Mieter als Kontakte anlegen (ohne doppelte)', onclick: ausMietern }, 'Mieter übernehmen') : null)),
    h('div.filterleiste', such,
      h('label.feld', h('span', 'Kategorie'), h('select', { onchange: e => { zustand.kategorie = e.target.value; ctx.app.zeigeSeite({ scrollBehalten: true }); } },
        optionen(kategorien.map(x => ({ wert: x, text: x })), zustand.kategorie, { leer: 'Alle' }))),
      h('span.leise', `${liste.length} von ${kontakte.length}`)),
  );
  if (!kontakte.length) return anhaengen(el, h('p.leer', 'Noch keine Kontakte. „+ Neuer Kontakt“ oder „Mieter übernehmen“.'));
  if (!liste.length) return anhaengen(el, h('p.leer', 'Nichts gefunden.'));
  const kat = h('datalist#tel-kategorien', kategorien.map(x => h('option', { value: x })));
  anhaengen(el, kat, h('div.kontakte', liste.map(k => h('section.karte.kontakt',
    h('div.kontakt-kopf',
      h('strong', k.name || k.firma || '(ohne Namen)'), k.firma && k.name ? h('span.leise', ' · ' + k.firma) : null, k.kategorie ? h('span.marke-klein', k.kategorie) : null,
      h('span.kontakt-schnell', k.telefon ? h('a', { href: telLink(k.telefon), title: 'Anrufen' }, '📞 ' + k.telefon) : null, k.mobil ? h('a', { href: telLink(k.mobil), title: 'Anrufen' }, '📱 ' + k.mobil) : null,
        (k.weitere || []).map(nr => h('a', { href: telLink(nr), title: 'Anrufen' }, '☎ ' + nr)),
        k.email ? h('a', { href: 'mailto:' + k.email }, '✉ ' + k.email) : null)),
    k.notiz ? h('div.klein.leise', k.notiz) : null,
    h('details', { open: !k.name && !k.firma && !k.telefon }, h('summary.klein', 'bearbeiten'),
      h('div.mieter-zeile',
        feld(k, 'name', 'Name'), feld(k, 'firma', 'Firma'),
        h('label.feld', h('span', 'Kategorie'), h('input', { type: 'text', value: k.kategorie || '', list: 'tel-kategorien', 'data-fokus': `${k.id}:kategorie`, onchange: e => aendere(k.id, { kategorie: e.target.value.trim() }) })),
        feld(k, 'telefon', 'Telefon', { typ: 'tel' }), feld(k, 'mobil', 'Mobil', { typ: 'tel' }),
        h('label.feld', h('span', 'Weitere Nummern'), h('input', { type: 'text', value: (k.weitere || []).join(', '), placeholder: 'mit Komma trennen', 'data-fokus': `${k.id}:weitere`, onchange: e => aendere(k.id, { weitere: e.target.value.split(',').map(x => x.trim()).filter(Boolean) }) })), feld(k, 'email', 'E-Mail', { typ: 'email' }),
        feld(k, 'adresse', 'Adresse', { breit: true }), feld(k, 'notiz', 'Notiz', { breit: true, platzhalter: 'z. B. Heizung, Notdienst, Kundennummer' })),
      h('div.zeile', h('button.klein.gefahr', { type: 'button', onclick: async () => { if (await bestaetige(`Kontakt „${k.name || k.firma || 'ohne Namen'}“ löschen?`, { ja: 'Löschen', gefahr: true })) store.aendere('Kontakt gelöscht', d => { d.kontakte = d.kontakte.filter(x => x.id !== k.id); }); } }, 'Löschen'))),
  ))));
}

export default {
  id: 'telefonbuch',
  titel: 'Telefonbuch',
  beschreibung: 'Telefonnummern von Mietern, Handwerkern, Ämtern und Versorgern mit Suche.',
  reihenfolge: 85,
  seiten: [{ pfad: 'telefonbuch', titel: 'Telefonbuch', symbol: '📇', reihenfolge: 85, menue: 'mehr', render }],
};
