// Modul: Einstellungen – Google Drive, Sicherung, Stammdaten (Bereiche, Konten, Gruppen, Personen), Module.
import { anhaengen, h, optionen, meldung, bestaetige, herunterladen, leere } from '../../core/ui.js';
import { zeitstempel, heuteIso } from '../../core/format.js';
import { ARTEN, neueId, DATEN_VERSION, APP_VERSION, standardEinfach } from '../../core/model.js';
import { pinDialog, setzeStartEinfach, startEinfach } from '../einfach/index.js';

function render(el, ctx) {
  const { store, app } = ctx;
  const e = store.daten.einstellungen;
  const setzeEinst = (felder, label = 'Einstellung geändert') => store.aendere(label, d => Object.assign(d.einstellungen, felder), { verlauf: false });

  // ---- Google Drive ----
  const clientFeld = h('input.breit', { type: 'text', value: app.clientId, placeholder: '1234567890-abc….apps.googleusercontent.com' });
  const versionenBox = h('div');
  const drive = h('section.karte',
    h('h2', 'Google Drive'),
    h('div.formular',
      h('label', 'OAuth-Client-ID (einmalig je Gerät, siehe Anleitung im README)', h('div.zeile', clientFeld,
        h('button', { type: 'button', onclick: () => { app.clientId = clientFeld.value.trim(); meldung('Client-ID gespeichert.', { art: 'ok' }); app.zeigeStatus(); ctx.app.zeigeSeite({ scrollBehalten: true }); } }, 'Speichern'))),
      h('div.zeile',
        app.backend?.angemeldet
          ? [h('span.ok', '✓ Verbunden'), h('button', { type: 'button', onclick: () => { app.backend.abmelden(); app.zeigeStatus(); ctx.app.zeigeSeite({ scrollBehalten: true }); } }, 'Trennen')]
          : h('button.primaer', { type: 'button', disabled: !app.clientId, onclick: () => app.verbindeDrive() }, 'Mit Google Drive verbinden'),
        h('button', { type: 'button', disabled: !app.backend?.angemeldet, onclick: () => app.jetztSichern() }, 'Jetzt sichern'),
        h('span.leise', store.sync.letzteSicherung ? 'Letzte Sicherung: ' + zeitstempel(store.sync.letzteSicherung) : 'Noch nie gesichert'),
      ),
      h('label', 'Automatisch sichern', h('select', {
        onchange: ev => { setzeEinst({ autoSicherungMinuten: +ev.target.value }, 'Auto-Sicherung geändert'); app.sync.starteAuto(err => app.syncFehler(err)); },
      }, optionen([{ wert: 0, text: 'nur manuell (Knopf „Jetzt sichern“)' }, ...[2, 5, 10, 15, 30, 60].map(m => ({ wert: m, text: `alle ${m} Minuten` }))], e.autoSicherungMinuten))),
      h('label', 'Versionen im Verlauf behalten', h('input', { type: 'number', min: 5, max: 200, value: e.versionenBehalten, onchange: ev => setzeEinst({ versionenBehalten: Math.max(5, +ev.target.value || 30) }) })),
      h('label', 'Automatische Sicherungen legen höchstens alle … Minuten eine Version an (manuelle immer)', h('input', { type: 'number', min: 0, max: 1440, value: e.versionAbstandMinuten, onchange: ev => setzeEinst({ versionAbstandMinuten: Math.max(0, +ev.target.value || 0) }) })),
    ),
    h('h3', 'Versionsverlauf'),
    h('button', { type: 'button', disabled: !app.backend?.angemeldet, onclick: () => zeigeVersionen(ctx, versionenBox) }, 'Versionen anzeigen'),
    versionenBox,
  );

  // ---- Lokale Sicherung ----
  const dateiInput = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (await bestaetige(`Alle aktuellen Daten durch „${f.name}“ ersetzen? (Rückgängig möglich)`, { ja: 'Ersetzen', gefahr: true })) {
        store.ersetze(d, { label: 'Sicherung aus Datei geladen' });
        store.setzeSync({ ungesichert: store.sync.ungesichert + 1 });
        meldung('Daten geladen.', { art: 'ok' });
      }
    } catch (err) { meldung('Datei ungültig: ' + err.message, { art: 'fehler' }); }
  } });
  const lokal = h('section.karte',
    h('h2', 'Datensicherung als Datei'),
    h('p.leise', 'Zusätzlich zu Google Drive: kompletter Datenstand als JSON-Datei.'),
    h('div.zeile',
      h('button', { type: 'button', onclick: () => herunterladen(`hausverwaltung_${heuteIso()}.json`, JSON.stringify(store.daten, null, 1)) }, '⇩ Herunterladen'),
      h('button', { type: 'button', onclick: () => dateiInput.click() }, '⇧ Aus Datei laden'), dateiInput),
  );

  // ---- Stammdaten ----
  const liste = (titel, sammlung, spalten, neu, hinweis) => h('section.karte',
    h('h2', titel), hinweis ? h('p.leise', hinweis) : null,
    h('table.einfach', h('thead', h('tr', spalten.map(s => h('th', s.titel)))),
      h('tbody', store.daten[sammlung].map(obj => h('tr' + (obj.aufgeloest ? '.ausgeblendet' : ''), spalten.map(s => h('td', s.feld(obj, (felder, label) => store.aendere(label || `${titel} geändert`, d => Object.assign(d[sammlung].find(x => x.id === obj.id), felder))))))))),
    neu ? h('button.klein', { type: 'button', onclick: () => store.aendere(`${titel}: neu`, d => { d[sammlung].push(neu()); }) }, '+ Neu') : null,
  );
  const text = (k, attrs = {}) => (o, set) => h('input', { type: 'text', value: o[k] ?? '', ...attrs, onchange: ev => set({ [k]: ev.target.value }) });
  const bereichSel = k => (o, set) => h('select', { onchange: ev => set({ [k]: ev.target.value }) }, optionen(store.bereicheSortiert().map(b => ({ wert: b.id, text: b.name })), o[k]));

  const bereiche = liste('Bereiche', 'bereiche', [
    { titel: 'Name', feld: text('name') },
    { titel: 'Beschreibung', feld: text('beschreibung', { placeholder: 'z. B. Straße' }) },
    { titel: 'Reihenfolge', feld: (o, set) => h('input', { type: 'number', value: o.sort, style: { width: '5em' }, onchange: ev => set({ sort: +ev.target.value }) }) },
  ], () => ({ id: neueId('ber'), name: 'Neuer Bereich', beschreibung: '', sort: 100 }));

  const konten = liste('Konten', 'konten', [
    { titel: 'Name', feld: text('name') },
    { titel: 'Art', feld: (o, set) => h('select', { onchange: ev => set({ typ: ev.target.value }) }, optionen([{ wert: 'bank', text: 'Bankkonto' }, { wert: 'bar', text: 'Bar/Kasse' }], o.typ)) },
    { titel: 'IBAN', feld: text('iban', { placeholder: 'DE…', size: 26 }) },
    { titel: 'Heimatbereich', feld: bereichSel('heimatBereichId') },
    { titel: 'Aufgelöst', feld: (o, set) => h('input', { type: 'checkbox', checked: o.aufgeloest, title: 'Aufgelöste Konten bleiben für alte Buchungen erhalten', onchange: ev => set({ aufgeloest: ev.target.checked }, ev.target.checked ? 'Konto aufgelöst' : 'Konto reaktiviert') }) },
  ], () => ({ id: neueId('kto'), name: 'Neues Konto', typ: 'bank', heimatBereichId: 'privat', aufgeloest: false }),
  'Heimatbereich: Zahlt ein Konto für einen anderen Bereich, entsteht ein Posten in der internen Verrechnung. Die IBAN wird gebraucht, um Umbuchungen zwischen eigenen Konten im Kontoauszug zu erkennen.');

  const gruppen = liste('Gruppen', 'gruppen', [
    { titel: 'Name', feld: text('name') },
    { titel: 'Zählt im Ergebnis als', feld: (o, set) => h('select', { onchange: ev => set({ art: ev.target.value }) }, optionen(Object.entries(ARTEN).map(([w, t]) => ({ wert: w, text: t })), o.art)) },
    { titel: 'Text der Summenzeile', feld: text('summenText') },
    { titel: 'Reihenfolge', feld: (o, set) => h('input', { type: 'number', value: o.sort, style: { width: '5em' }, onchange: ev => set({ sort: +ev.target.value }) }) },
  ], () => ({ id: neueId('g'), name: 'Neue Gruppe', art: 'ausgabe', summenText: 'Summe', sort: 200 }));

  const personen = liste('Personen (Darlehen an Personen)', 'personen', [
    { titel: 'Name', feld: text('name') },
    { titel: 'Vereinbarung', feld: text('vereinbarung') },
    { titel: 'Notiz', feld: text('notiz') },
  ], () => ({ id: neueId('p'), name: 'Neue Person', notiz: '', vereinbarung: '' }));

  // ---- Module ----
  const module = h('section.karte', h('h2', 'Module'),
    h('div.check-liste', app.module.filter(m => m.abschaltbar !== false).map(m => h('label.check',
      h('input', { type: 'checkbox', checked: app.modulAktiv(m.id), disabled: m.id === 'einstellungen', onchange: ev => { setzeEinst({ module: { ...e.module, [m.id]: ev.target.checked } }, 'Module geändert'); app.baueMenue(); } }),
      ' ', h('strong', m.titel), m.beschreibung ? h('span.leise', ' – ' + m.beschreibung) : null))),
    h('label.check', h('input', { type: 'checkbox', checked: e.aenderungsverlauf, onchange: ev => setzeEinst({ aenderungsverlauf: ev.target.checked }) }), ' Änderungsverlauf führen (im Journal unten sichtbar)'),
  );

  // ---- Einfache Ansicht ----
  const ef = { ...standardEinfach(), ...(e.einfach || {}) };
  const setzeEf = (felder, label) => setzeEinst({ einfach: { ...ef, ...felder } }, label || 'Einfache Ansicht geändert');
  const KACHELN = [['ergebnis', 'So steht es (Ergebnis je Bereich)'], ['mietstatus', 'Mieten diesen Monat'], ['anstehend', 'Demnächst zu zahlen'], ['tabelle', 'Knopf „Monatstabelle ansehen“']];
  const einfach = app.modulAktiv('einfach') ? h('section.karte', h('h2', 'Einfache Ansicht'),
    h('p.hilfe', 'Große Knöpfe, geführte Eingabe von Einnahmen und Ausgaben, Übersicht drucken. Zurück in die volle Ansicht nur mit PIN.'),
    h('div.zeile',
      h('button', { type: 'button', onclick: () => pinDialog(ctx) }, ef.pinHash ? 'PIN ändern' : 'PIN festlegen'),
      h('span' + (ef.pinHash ? '.ok' : '.gelb'), ef.pinHash ? '✓ PIN ist festgelegt' : 'Noch keine PIN – der Wechsel zurück ist ungeschützt.')),
    h('label.check', h('input', { type: 'checkbox', checked: ef.pinAktiv, onchange: ev => setzeEf({ pinAktiv: ev.target.checked }, ev.target.checked ? 'PIN-Abfrage eingeschaltet' : 'PIN-Abfrage ausgeschaltet') }), ' PIN beim Wechsel in die volle Ansicht abfragen'),
    h('h3', 'Kacheln auf der Startseite'),
    h('div.check-liste', KACHELN.map(([k, t]) => h('label.check', h('input', { type: 'checkbox', checked: ef.kacheln[k] !== false, onchange: ev => setzeEf({ kacheln: { ...ef.kacheln, [k]: ev.target.checked } }) }), ' ' + t))),
    h('h3', 'Dieses Gerät'),
    h('label.check', h('input', { type: 'checkbox', checked: startEinfach(), onchange: ev => { setzeStartEinfach(ev.target.checked); meldung(ev.target.checked ? 'Dieses Gerät startet ab jetzt in der einfachen Ansicht.' : 'Dieses Gerät startet wieder normal.', { art: 'ok' }); } }), ' Dieses Gerät startet immer in der einfachen Ansicht (z. B. das Tablet im Büro)'),
    h('div.zeile', h('button.primaer', { type: 'button', onclick: () => app.setzeModus('einfach') }, '◉ Einfache Ansicht jetzt öffnen')),
  ) : null;

  const info = h('section.karte', h('h2', 'Info'),
    h('p', `App-Version ${APP_VERSION} · Datenformat ${DATEN_VERSION} · ${store.daten.buchungen.length} Buchungen · ${store.daten.kostenarten.length} Kostenarten`),
    h('button.gefahr.klein', { type: 'button', onclick: async () => {
      if (!await bestaetige('Alle Daten in DIESEM Browser löschen? Die Sicherung in Google Drive bleibt erhalten.', { ja: 'Löschen', gefahr: true })) return;
      localStorage.removeItem('hv.daten.v1'); localStorage.removeItem('hv.sync.v1'); location.reload();
    } }, 'Lokale Daten löschen'),
  );

  anhaengen(el, h('div.seitenkopf', h('h1', 'Einstellungen')), drive, lokal, bereiche, konten, gruppen, personen, einfach, module, info);
}

async function zeigeVersionen(ctx, box) {
  const { app, store } = ctx;
  leere(box).append(h('p.leise', 'Lade …'));
  try {
    const liste = await app.backend.listeVersionen();
    leere(box).append(liste.length ? h('table.einfach', h('thead', h('tr', h('th', 'Zeitpunkt'), h('th', 'Anlass'), h('th', 'Rev.'), h('th'))),
      h('tbody', liste.map(v => h('tr', h('td', zeitstempel(v.zeit)), h('td', v.name), h('td', v.revision ?? ''),
        h('td',
          h('button.klein', { type: 'button', onclick: async () => {
            if (!await bestaetige(`Version vom ${zeitstempel(v.zeit)} wiederherstellen? Der aktuelle Stand bleibt über „Rückgängig“ erreichbar.`, { ja: 'Wiederherstellen' })) return;
            await app.sync.stelleVersionWiederHer(v.id);
            meldung('Version wiederhergestellt. Bitte „Jetzt sichern“, um sie in Drive zu übernehmen.', { art: 'ok', dauer: 7000 });
          } }, 'Wiederherstellen'),
          h('button.klein', { type: 'button', onclick: async () => herunterladen(v.datei || 'version.json', JSON.stringify(await app.backend.ladeVersion(v.id), null, 1)) }, '⇩')))))) : h('p.leise', 'Noch keine Versionen.'));
  } catch (e) { leere(box).append(h('p.rot', e.message)); }
  void store;
}

export default {
  id: 'einstellungen',
  titel: 'Einstellungen',
  abschaltbar: false,
  reihenfolge: 90,
  seiten: [{ pfad: 'einstellungen', titel: 'Einstellungen', symbol: '⚙', reihenfolge: 90, render }],
};
