// Modul: Belegablage – hochladen, Text erkennen, Vorschlag prüfen, ablegen (Drive: Belege/<Jahr>/<Bereich>),
// mit Buchungen verknüpfen, Checkliste der benötigten Unterlagen, Beleg-PDF je Haus und Jahr.
import { anhaengen, h, optionen, meldung, bestaetige, herunterladen, dialog, leere } from '../../core/ui.js';
import { betrag, datum, parseBetrag } from '../../core/format.js';
import { neuerBeleg } from '../../core/model.js';
import { analysiereBelegText, passendeBuchungen, belegCheckliste, ablagePfad, belegName, BELEG_ARTEN } from './erkennung.js';
import { erkenner, ERKENNER } from './erkenner.js';
import { aktuellerSpeicher, speicherVon } from './speicher.js';

const zustand = { laufend: [], ordnerFunde: null };
const TABS = { eingang: 'Eingang', ablage: 'Ablage', checkliste: 'Checkliste' };

/** Belege, die mit einer Buchung verknüpft sind: Map buchungId → [beleg] (für 📎 im Journal und in der Matrix) */
export function belegeJeBuchung(daten) {
  const m = new Map();
  for (const b of daten.belege || []) for (const id of b.buchungIds || []) { if (!m.has(id)) m.set(id, []); m.get(id).push(b); }
  return m;
}

// ---------- Hochladen und erkennen ----------
async function verarbeite(ctx, datei, { vorhanden = null } = {}) {
  const { store, app } = ctx;
  const lauf = { name: datei.name, text: 'wird gespeichert …' };
  zustand.laufend.push(lauf);
  const zeige = t => { lauf.text = t; const z = document.querySelector(`[data-lauf="${CSS.escape(datei.name)}"]`); if (z) z.textContent = `${datei.name}: ${t}`; };
  app.zeigeSeite({ scrollBehalten: true });
  try {
    const ablage = vorhanden || await aktuellerSpeicher(app).speichere(datei, { name: datei.name, pfad: ['Belege', 'Eingang'] });
    let text = '';
    const methode = store.daten.einstellungen.belegErkennung || 'browser';
    try { zeige('Text wird erkannt …'); text = await erkenner(methode).erkenne(datei, { name: datei.name, fortschritt: zeige }); }
    catch (e) { console.warn(e); meldung(`Texterkennung für ${datei.name} nicht möglich (${e.message}). Bitte die Angaben von Hand eintragen.`, { art: 'fehler', dauer: 7000 }); }
    const v = analysiereBelegText(text, store.daten, { dateiname: datei.name });
    const beleg = neuerBeleg({ ...ablage, name: v.name, originalName: datei.name, mime: datei.type, groesse: datei.size, jahr: v.jahr, bereichId: v.bereichId, art: v.art, absender: v.absender, datum: v.datum, betrag: v.betrag, textAuszug: text.slice(0, 3000), status: 'neu' });
    beleg.thema = v.thema; beleg.kostenartId = v.kostenartId; beleg.originalName = datei.name;
    const treffer = passendeBuchungen(store.daten, beleg);
    const bezahlt = treffer.filter(x => x.status === 'bezahlt');
    if (bezahlt.length === 1) beleg.buchungIds = [bezahlt[0].id]; // nur eindeutige, bezahlte Buchung automatisch verknüpfen
    store.aendere(`Beleg hochgeladen: ${datei.name}`, d => { d.belege.push(beleg); });
  } catch (e) {
    console.error(e);
    meldung(`${datei.name}: ${e.message}`, { art: 'fehler', dauer: 8000 });
  } finally {
    zustand.laufend = zustand.laufend.filter(x => x !== lauf);
    app.zeigeSeite({ scrollBehalten: true });
  }
}

async function verarbeiteAlle(ctx, dateien) {
  for (const f of dateien) await verarbeite(ctx, f); // nacheinander: schont Speicher und Texterkennung
}

function hochladen(ctx) {
  const { app } = ctx;
  const eingabe = h('input', { type: 'file', multiple: true, accept: '.pdf,application/pdf,image/*', hidden: true });
  eingabe.addEventListener('change', () => { verarbeiteAlle(ctx, [...eingabe.files]); eingabe.value = ''; });
  const kamera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  kamera.addEventListener('change', () => { verarbeiteAlle(ctx, [...kamera.files]); kamera.value = ''; });
  const zone = h('div.ablage',
    h('p', h('strong', 'Belege hierher ziehen'), ' oder ', h('button', { type: 'button', onclick: () => eingabe.click() }, 'Dateien wählen …'), ' ', h('button', { type: 'button', onclick: () => kamera.click(), title: 'Auf Handy und Tablet: Foto aufnehmen' }, '📷 Foto')),
    h('p.hilfe', `PDF, Scans oder Fotos. Ablage: ${app.backend?.angemeldet ? 'Google Drive, Ordner „Hausverwaltung/Belege“' : 'nur in diesem Browser (für Drive oben rechts verbinden)'}. Die App liest den Text, schlägt Jahr, Haus, Art, Absender, Datum und Betrag vor und sucht die passende Buchung.`),
    eingabe, kamera,
    zustand.laufend.map(l => h('div.lauf', { 'data-lauf': l.name }, `${l.name}: ${l.text}`)));
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('aktiv'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('aktiv'));
  zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('aktiv'); verarbeiteAlle(ctx, [...e.dataTransfer.files]); });
  return zone;
}

// ---------- Ansehen ----------
async function ansehen(ctx, b) {
  if (b.speicher === 'drive' && b.link) return window.open(b.link, '_blank', 'noopener');
  try {
    const blob = await speicherVon(ctx.app, b).hole(b);
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { meldung(e.message, { art: 'fehler' }); }
}

function buchungText(ctx, x) {
  return `${datum(x.datum)} · ${ctx.store.kostenart(x.kostenartId)?.name || '?'} · ${betrag(x.betrag)} €${x.status === 'geplant' ? ' (geplant)' : ''}`;
}

// ---------- Eingang: Vorschläge prüfen ----------
function eingangKarte(ctx, b) {
  const { store } = ctx;
  const feld = (titel, el) => h('label.feld', h('span', titel), el);
  const jahr = h('input', { type: 'number', value: b.jahr || '', min: 1990, max: 2100, style: { width: '6rem' } });
  const bereich = h('select', optionen(store.bereicheSortiert().map(x => ({ wert: x.id, text: x.name })), b.bereichId || '', { leer: '–' }));
  const art = h('select', optionen(BELEG_ARTEN.map(a => ({ wert: a, text: a })), b.art));
  const absender = h('input', { type: 'text', value: b.absender || '', placeholder: 'z. B. Stadtwerke' });
  const dt = h('input.datum', { type: 'date', value: b.datum || '' });
  const bt = h('input.betrag', { type: 'text', inputmode: 'decimal', value: b.betrag !== null && b.betrag !== undefined ? betrag(b.betrag) : '' });
  const name = h('input.breit', { type: 'text', value: b.name });
  const check = () => h('select', optionen((store.daten.einstellungen.belegCheckliste?.[bereich.value] || []).map(p => ({ wert: p, text: p })), b.checkpunkt || '', { leer: 'automatisch' }));
  let checkSel = check();
  const checkFeld = feld('Checkliste', checkSel);
  const kandidaten = () => passendeBuchungen(store.daten, { ...b, bereichId: bereich.value || null, betrag: parseBetrag(bt.value), datum: dt.value || null, jahr: +jahr.value });
  const buchungSel = h('select');
  const fuelleBuchungen = () => {
    const k = kandidaten();
    const verkn = b.buchungIds.map(id => store.daten.buchungen.find(x => x.id === id)).filter(Boolean);
    const alle = [...verkn, ...k.filter(x => !verkn.includes(x))];
    leere(buchungSel);
    anhaengen(buchungSel, optionen(alle.map(x => ({ wert: x.id, text: buchungText(ctx, x) })), b.buchungIds[0] || '', { leer: alle.length ? '– keine Buchung –' : '– keine passende Buchung gefunden –' }));
  };
  fuelleBuchungen();
  const neuName = () => {
    const endung = (/\.([a-z0-9]{2,4})$/i.exec(b.name)?.[1] || 'pdf').toLowerCase();
    name.value = belegName({ jahr: jahr.value, bereichName: store.bereich(bereich.value)?.name || '', thema: b.thema || '', absender: absender.value, art: art.value, endung });
  };
  for (const x of [jahr, bereich, art, absender]) x.addEventListener('change', neuName);
  bereich.addEventListener('change', () => { const neu = check(); checkSel.replaceWith(neu); checkSel = neu; fuelleBuchungen(); });
  for (const x of [bt, dt]) x.addEventListener('change', fuelleBuchungen);

  const werte = () => ({ jahr: +jahr.value || null, bereichId: bereich.value || null, art: art.value, absender: absender.value.trim(), datum: dt.value || null, betrag: bt.value.trim() ? parseBetrag(bt.value) : null, name: name.value.trim() || b.name, checkpunkt: checkSel.value || null, buchungIds: buchungSel.value ? [buchungSel.value] : [] });
  const bestaetigen = async () => {
    const w = werte();
    if (!w.jahr || !w.bereichId) return meldung('Bitte Jahr und Bereich angeben.', { art: 'fehler' });
    knopf.disabled = true; knopf.textContent = 'wird abgelegt …';
    try {
      const ab = await speicherVon(ctx.app, b).legeAb(b, { name: w.name, pfad: ablagePfad(store.daten, w) });
      store.aendere(`Beleg abgelegt: ${w.name}`, d => { Object.assign(d.belege.find(x => x.id === b.id), w, ab, { status: 'bestaetigt' }); });
      meldung(`Abgelegt unter ${ablagePfad(store.daten, w).join(' / ')}.`, { art: 'ok' });
    } catch (e) { meldung(e.message, { art: 'fehler', dauer: 7000 }); knopf.disabled = false; knopf.textContent = 'Bestätigen und ablegen'; }
  };
  const knopf = h('button.primaer', { type: 'button', onclick: bestaetigen }, 'Bestätigen und ablegen');
  return h('section.karte.beleg-eingang',
    h('div.ka-kopf', h('h3', '📄 ', b.originalName || b.name), h('div.zeile',
      h('button.klein', { type: 'button', onclick: () => ansehen(ctx, b) }, 'Ansehen'),
      h('button.klein', { type: 'button', onclick: () => store.aendere('Beleg geändert', d => { Object.assign(d.belege.find(x => x.id === b.id), werte()); }) }, 'Zwischenspeichern'),
      h('button.klein.gefahr', { type: 'button', onclick: () => loeschen(ctx, b) }, 'Entfernen'))),
    h('div.filterleiste', feld('Jahr', jahr), feld('Bereich', bereich), feld('Art', art), feld('Absender', absender), feld('Datum', dt), feld('Betrag', bt), checkFeld),
    h('div.filterleiste', feld('Buchung', buchungSel), h('label.feld.breit', h('span', 'Dateiname'), name)),
    b.textAuszug ? h('details', h('summary.klein', 'Erkannter Text'), h('pre.beleg-text', b.textAuszug.slice(0, 1500))) : h('p.klein.leise', 'Kein Text erkannt – bitte die Angaben prüfen.'),
    h('div.zeile', knopf));
}

async function loeschen(ctx, b) {
  if (!await bestaetige(`Beleg „${b.name}“ aus der Liste entfernen?${b.speicher === 'drive' ? ' Die Datei bleibt in Google Drive erhalten.' : ' Die Datei wird aus diesem Browser gelöscht.'}`, { ja: 'Entfernen', gefahr: true })) return;
  try { await speicherVon(ctx.app, b).loesche(b); } catch { /* Datei schon weg */ }
  ctx.store.aendere('Beleg entfernt', d => { d.belege = d.belege.filter(x => x.id !== b.id); });
}

// ---------- Ablage ----------
function ablageListe(ctx, s) {
  const { store } = ctx;
  const liste = store.daten.belege.filter(b => b.status === 'bestaetigt' && (!s.jahr || b.jahr === s.jahr) && (!s.bereich || b.bereichId === s.bereich))
    .sort((a, b) => (a.bereichId || '').localeCompare(b.bereichId || '') || (a.datum || '').localeCompare(b.datum || ''));
  if (!liste.length) return h('p.leer', 'Keine abgelegten Belege für diese Auswahl.');
  return h('div.tabelle-scroll', h('table.einfach.belege', h('thead', h('tr', h('th', 'Datum'), h('th', 'Bereich'), h('th', 'Art'), h('th', 'Absender'), h('th', 'Datei'), h('th.zahl', 'Betrag'), h('th', 'Buchung'), h('th'))),
    h('tbody', liste.map(b => {
      const bu = b.buchungIds.map(id => store.daten.buchungen.find(x => x.id === id)).filter(Boolean);
      return h('tr', h('td', b.datum ? datum(b.datum) : '–'), h('td.leise', store.bereich(b.bereichId)?.name || ''), h('td', b.art), h('td', b.absender),
        h('td', h('a', { href: '#', onclick: ev => { ev.preventDefault(); ansehen(ctx, b); } }, b.name), b.speicher === 'lokal' ? h('small.leise', ' (nur Browser)') : null),
        h('td.zahl', b.betrag !== null && b.betrag !== undefined ? betrag(b.betrag) : ''),
        h('td.klein', bu.length ? bu.map(x => h('div', h('a', { href: `#/journal?jahr=${x.datum.slice(0, 4)}&kostenartId=${x.kostenartId}` }, buchungText(ctx, x)))) : h('span.leise', '–')),
        h('td', h('button.symbol', { type: 'button', title: 'Bearbeiten', onclick: () => store.aendere('Beleg wieder in den Eingang', d => { d.belege.find(x => x.id === b.id).status = 'neu'; }) }, '✎'),
          h('button.symbol.loeschen', { type: 'button', title: 'Entfernen', onclick: () => loeschen(ctx, b) }, '🗑')));
    }))));
}

// ---------- Ordner prüfen (Drive) ----------
async function ordnerPruefen(ctx) {
  const { store, app } = ctx;
  if (!app.backend?.angemeldet) return meldung('Bitte zuerst mit Google Drive verbinden.', { art: 'fehler' });
  try {
    meldung('Ordner „Hausverwaltung/Belege“ wird durchsucht …');
    const wurzel = await app.backend.ordnerPfad(['Belege']);
    const dateien = await app.backend.dateienUnter(wurzel, ['Belege']);
    const bekannt = new Set(store.daten.belege.map(b => b.dateiId));
    zustand.ordnerFunde = dateien.filter(f => !bekannt.has(f.id) && !/\.(json)$/i.test(f.name));
    if (!zustand.ordnerFunde.length) meldung(app.backend.vollzugriff ? 'Keine neuen Dateien gefunden.' : 'Keine neuen Dateien gefunden. Von Hand in Drive kopierte Dateien sieht die App nur mit erweitertem Zugriff (siehe unten).', { art: 'ok', dauer: 7000 });
    app.zeigeSeite({ scrollBehalten: true });
  } catch (e) { meldung('Ordner prüfen fehlgeschlagen: ' + e.message, { art: 'fehler' }); }
}

async function fundUebernehmen(ctx, f) {
  const blob = await ctx.app.backend.ladeDatei(f.id);
  const datei = new File([blob], f.name, { type: f.mimeType || blob.type });
  zustand.ordnerFunde = zustand.ordnerFunde.filter(x => x.id !== f.id);
  await verarbeite(ctx, datei, { vorhanden: { dateiId: f.id, speicher: 'drive', link: f.webViewLink || null } });
}

// ---------- Checkliste ----------
function checkliste(ctx, s, { druck = false } = {}) {
  const { store } = ctx;
  const cl = belegCheckliste(store.daten, s.jahr);
  if (!cl.length) return h('p.leer', 'Keine Checkliste eingerichtet.');
  return cl.map(c => h(druck ? 'div' : 'section.karte', h(druck ? 'h2' : 'h2', `${c.bereich.name} ${s.jahr}`, h('small.leise', ` · ${c.punkte.filter(p => p.vorhanden).length} von ${c.punkte.length} vorhanden`)),
    h('table' + (druck ? '.druck-tabelle' : '.einfach.checkliste'), h('tbody', c.punkte.map(p => h('tr' + (p.vorhanden ? '.da' : '.fehlt'),
      h('td.status', p.vorhanden ? '✓' : '✗'), h('td', h('strong', p.punkt)), h('td.klein', p.belege.length ? p.belege.map(b => b.name).join(', ') : h('span.leise', 'fehlt noch'))))))));
}

function checklisteBearbeiten(ctx) {
  const { store } = ctx;
  const felder = store.bereicheSortiert().map(b => [b, h('textarea', { rows: 8 }, (store.daten.einstellungen.belegCheckliste?.[b.id] || []).join('\n'))]);
  dialog({ titel: 'Checkliste der benötigten Belege', breit: true, inhalt: h('div.formular',
    h('p.hilfe', 'Ein Punkt pro Zeile. Ein Beleg zählt für einen Punkt, wenn sein Name, Absender oder seine Art das Wort enthält, oder wenn der Punkt beim Ablegen ausgewählt wurde.'),
    h('div.spalten', felder.map(([b, t]) => h('label', b.name, t)))),
  knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', wert: true, art: 'primaer' }] }).then(ok => {
    if (!ok) return;
    store.aendere('Beleg-Checkliste geändert', d => {
      d.einstellungen.belegCheckliste = Object.fromEntries(felder.map(([b, t]) => [b.id, t.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean)]));
    });
  });
}

// ---------- Beleg-PDF ----------
async function pdfErstellen(ctx, s) {
  const { store, app } = ctx;
  if (!s.bereich) return meldung('Bitte oben ein Haus bzw. einen Bereich wählen.', { art: 'fehler' });
  const belege = store.daten.belege.filter(b => b.status === 'bestaetigt' && b.jahr === s.jahr && b.bereichId === s.bereich).sort((a, b) => (a.datum || '').localeCompare(b.datum || '') || a.name.localeCompare(b.name));
  if (!belege.length) return meldung('Keine abgelegten Belege für dieses Jahr und diesen Bereich.', { art: 'fehler' });
  const bname = store.bereich(s.bereich)?.name || '';
  try {
    const eintraege = [];
    for (const [i, b] of belege.entries()) {
      meldung(`Beleg ${i + 1} von ${belege.length} wird geladen …`, { dauer: 1500 });
      try { eintraege.push({ beleg: b, blob: await speicherVon(app, b).hole(b) }); } catch (e) { eintraege.push({ beleg: b, blob: null, fehler: e.message }); }
    }
    const { belegPdf } = await import('./belegpdf.js');
    const bytes = await belegPdf({ titel: `Belege ${bname} ${s.jahr}`, unterzeile: store.bereich(s.bereich)?.beschreibung || '', eintraege, fortschritt: t => meldung(t, { dauer: 1200 }) });
    herunterladen(`Belege_${bname.replace(/\s+/g, '')}_${s.jahr}.pdf`, new Blob([bytes], { type: 'application/pdf' }));
    meldung(`Beleg-PDF mit ${belege.length} Belegen erstellt.`, { art: 'ok' });
  } catch (e) { console.error(e); meldung('Beleg-PDF fehlgeschlagen: ' + e.message, { art: 'fehler', dauer: 8000 }); }
}

// ---------- Seite ----------
function render(el, ctx, params) {
  const { store, app } = ctx;
  const neu = store.daten.belege.filter(b => b.status === 'neu');
  const tab = TABS[params.tab] ? params.tab : (neu.length || zustand.laufend.length ? 'eingang' : 'ablage');
  const jahr = +(params.jahr || new Date().getFullYear());
  const s = { jahr, bereich: params.bereich || '' };
  const setze = p => { ctx.setzeParameter(p); app.zeigeSeite({ scrollBehalten: true }); };
  const knopf = id => h('button' + (tab === id ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ tab: id }) }, TABS[id] + (id === 'eingang' && neu.length ? ` (${neu.length})` : ''));
  const jahre = [...new Set([...store.jahre(), ...store.daten.belege.map(b => b.jahr).filter(Boolean)])].sort();
  const filter = h('div.filterleiste',
    h('label.feld', h('span', 'Jahr'), h('select', { onchange: ev => setze({ jahr: ev.target.value }) }, optionen(jahre.map(j => ({ wert: j, text: j })), jahr))),
    tab !== 'checkliste' ? h('label.feld', h('span', 'Bereich'), h('select', { onchange: ev => setze({ bereich: ev.target.value }) }, optionen(store.bereicheSortiert().map(b => ({ wert: b.id, text: b.name })), s.bereich, { leer: 'alle' }))) : null,
    tab === 'ablage' ? h('button', { type: 'button', title: 'Alle abgelegten Belege des gewählten Hauses und Jahres als eine PDF mit Deckblatt und Inhaltsverzeichnis', onclick: () => pdfErstellen(ctx, s) }, '⇩ Beleg-PDF') : null,
    tab === 'checkliste' ? [h('button', { type: 'button', onclick: () => ctx.drucke('belegcheckliste', { stand: s }) }, '🖨 Drucken'), h('button', { type: 'button', onclick: () => checklisteBearbeiten(ctx) }, 'Checkliste bearbeiten …')] : null);

  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Belege'), h('div.tabs', Object.keys(TABS).map(knopf))),
    tab === 'eingang' ? [
      hochladen(ctx),
      neu.length ? neu.map(b => eingangKarte(ctx, b)) : !zustand.laufend.length ? h('p.leer', 'Keine Belege zu prüfen.') : null,
      app.backend?.angemeldet ? h('section.karte', h('h2', 'Google-Drive-Ordner prüfen'),
        h('p.hilfe', 'Findet Dateien im Ordner „Hausverwaltung/Belege“, die noch nicht in der Liste stehen (z. B. von einem anderen Gerät hochgeladen).'),
        h('div.zeile', h('button', { type: 'button', onclick: () => ordnerPruefen(ctx) }, 'Ordner prüfen'),
          h('label.check', h('input', { type: 'checkbox', checked: app.backend.vollzugriff, onchange: async ev => { app.backend.vollzugriff = ev.target.checked; if (ev.target.checked) { try { await app.backend.anmelden(); meldung('Erweiterter Zugriff erteilt.', { art: 'ok' }); } catch (e) { meldung(e.message, { art: 'fehler' }); } } } }),
            ' auch von Hand in Drive kopierte Dateien sehen (erweiterter Drive-Zugriff)')),
        zustand.ordnerFunde?.length ? h('table.einfach', h('tbody', zustand.ordnerFunde.map(f => h('tr', h('td', f.pfad.join(' / ')), h('td', f.name), h('td', h('button.klein', { type: 'button', onclick: () => fundUebernehmen(ctx, f) }, 'Übernehmen'))))))
          : null) : null,
      h('details.karte', h('summary', 'Texterkennung'),
        h('div.formular', h('label', 'Methode', h('select', { onchange: ev => store.aendere('Belegerkennung geändert', d => { d.einstellungen.belegErkennung = ev.target.value; }) },
          Object.entries(ERKENNER).map(([id, e]) => h('option', { value: id, selected: (store.daten.einstellungen.belegErkennung || 'browser') === id, disabled: e.verfuegbar === false }, e.titel)))),
        h('p.hilfe', erkenner(store.daten.einstellungen.belegErkennung || 'browser').beschreibung, ' Die erste Texterkennung eines Scans dauert etwas länger, weil die Sprachdaten geladen werden.'))),
    ] : null,
    tab === 'ablage' ? [filter, h('section.karte', ablageListe(ctx, s))] : null,
    tab === 'checkliste' ? [filter, checkliste(ctx, s)] : null,
  );
}

export default {
  id: 'belege',
  titel: 'Belegablage',
  beschreibung: 'Belege hochladen, Text im Browser erkennen, ablegen und mit Buchungen verknüpfen, Checkliste, Beleg-PDF je Haus und Jahr.',
  reihenfolge: 75,
  belegeJeBuchung,
  seiten: [{ pfad: 'belege', titel: 'Belege', symbol: '📎', reihenfolge: 75, render }],
  berichte: [{ id: 'belegcheckliste', titel: (ctx, o) => `Beleg-Checkliste ${o.stand?.jahr || new Date().getFullYear()}`, format: 'hoch',
    render: (el, ctx, o) => anhaengen(el, checkliste(ctx, o.stand || { jahr: new Date().getFullYear() }, { druck: true })) }],
  kacheln: [{ titel: 'Belege', reihenfolge: 70, render(el, ctx) {
    const jahr = new Date().getFullYear();
    const cl = belegCheckliste(ctx.store.daten, jahr);
    const neu = ctx.store.daten.belege.filter(b => b.status === 'neu').length;
    anhaengen(el, cl.map(c => h('p', `${c.bereich.name}: `, h('strong', `${c.punkte.filter(p => p.vorhanden).length}/${c.punkte.length}`), ' Belege da')),
      neu ? h('p.gelb', `${neu} neue Belege prüfen`) : null, h('a', { href: '#/belege' }, 'Belege →'));
  } }],
  hinweise(ctx) {
    const neu = ctx.store.daten.belege.filter(b => b.status === 'neu').length;
    return neu ? [{ art: 'info', text: `${neu} hochgeladene Belege warten auf Bestätigung`, link: '#/belege?tab=eingang' }] : [];
  },
};

