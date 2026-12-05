// Modul: Kontoauszüge (CSV-Import) – Datei einlesen, Prüfliste mit Vorschlägen, lernende Regeln, Kontostand-Abgleich.
import { anhaengen, h, optionen, meldung, dialog, bestaetige, leere, auswahlHaken, alleKnoepfe } from '../../core/ui.js';
import { aufteilDialog, BARGELD } from '../../core/aufteilen.js';
import { neueRegel } from '../../core/model.js';
import { betrag, ausCent, datum, heuteIso, parseBetrag, inCent } from '../../core/format.js';
import { indexe, kontostand } from '../../core/calc.js';
import { kostenartOptionen } from '../../core/widgets.js';
import { dekodiere, leseKontoauszug, SPALTEN, signatur, umsatzSchluessel } from './csv.js';
import { leseEingefuegt, schonVorhanden, einfuegeSchluessel, erkenneKonto } from './einfuegen.js';
import { schlageVor, uebernehmeZeilen, regelVorschlag, regelText, darlehenAufteilung, findeDarlehen, darlehenKandidaten } from './zuordnung.js';

// Zustand der Seite (bleibt beim Neuzeichnen erhalten)
const zustand = { datei: null, gewaehlt: new Set(), gesehen: new Set(), zeigeGebuchte: false, regelFrage: new Set() };

const ohneLeer = liste => liste.filter(o => !(o.tagName === 'OPTION' && o.value === ''));
const bankKonten = store => store.daten.konten.filter(k => k.typ !== 'bar' && !k.aufgeloest);
const kontoName = (store, id) => store.konto(id)?.name || id;

function vorschlaege(store) {
  const idx = indexe(store.daten);
  return store.daten.bankOffen.map(u => {
    const v = schlageVor(store.daten, u.kontoId, u, { idx });
    const wahl = u.wahl ? { ...v, ...u.wahl, farbe: u.wahl.kostenartId ? 'gewaehlt' : v.farbe, manuell: true } : v;
    return { u, v, wahl };
  });
}

function render(el, ctx, params) {
  const { store } = ctx;
  const ansicht = ['pruefliste', 'regeln', 'abgleich'].includes(params.ansicht) ? params.ansicht : 'pruefliste';
  const tab = (id, text) => h('button' + (ansicht === id ? '.aktiv' : ''), { type: 'button', onclick: () => ctx.navigiere('bank', { ansicht: id }) }, text);
  const zeilen = vorschlaege(store);
  const sichtbar = zeilen.filter(z => z.v.farbe !== 'gebucht' || z.u.wahl);
  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Kontoauszüge'),
      h('div.tabs', tab('pruefliste', `Prüfliste (${sichtbar.length})`), tab('regeln', `Regeln (${store.daten.regeln.length})`), tab('abgleich', 'Kontostand-Abgleich'))),
  );
  if (ansicht === 'regeln') return regelSeite(el, ctx);
  if (ansicht === 'abgleich') return abgleichSeite(el, ctx);
  einlesen(el, ctx);
  pruefliste(el, ctx, zeilen);
}

// ---------------- Einlesen ----------------
function einlesen(el, ctx) {
  const { store } = ctx;
  const konten = bankKonten(store);
  const kontoSel = h('select', { onchange: e => { zustand.konto = e.target.value; } }, optionen(konten.map(k => ({ wert: k.id, text: k.name })), zustand.datei?.kontoId || zustand.konto || konten[0]?.id));
  const eingabe = h('input', { type: 'file', accept: '.csv,.txt,text/csv', hidden: true });
  const lies = async datei => {
    const text = dekodiere(await datei.arrayBuffer());
    // Konto an der IBAN im Kopf der Datei erkennen
    const erst = leseKontoauszug(text);
    const vorspann = erst.kopfZeile;
    const kopfText = erst.kontoIban + ' ' + text.split(/\r?\n/).slice(0, Math.min(vorspann, 12)).join(' ').replace(/(DE\d{2})[\s]?(\d{4})[\s]?(\d{4})[\s]?(\d{4})[\s]?(\d{4})[\s]?(\d{2})/g, '$1$2$3$4$5$6');
    // sonst an der Bank-Vorlage: Konto ohne IBAN, dessen Name die Bank nennt (z. B. „Commerzbank“)
    const erkannt = konten.find(k => k.iban && kopfText.includes(k.iban.replace(/\s/g, '').toUpperCase()))
      || (erst.vorlage ? konten.find(k => !k.iban && k.name.toLowerCase().includes(erst.vorlage.id)) : null);
    if (erkannt && erkannt.id !== kontoSel.value) { kontoSel.value = erkannt.id; meldung(`Konto ${erkannt.name} ${erkannt.iban ? 'an der IBAN' : 'am Namen der Bank'} erkannt.`); }
    const kontoId = kontoSel.value;
    zustand.konto = kontoId;
    const gespeichert = store.daten.einstellungen.csvZuordnung?.[kontoId];
    const r = leseKontoauszug(text, gespeichert);
    zustand.datei = { name: datei.name, text, kontoId, ...r, spalten: r.spalten, trenner: r.trenner, kopfZeile: r.kopfZeile };
    ctx.app.zeigeSeite({ scrollBehalten: true });
  };
  eingabe.addEventListener('change', () => eingabe.files[0] && lies(eingabe.files[0]));
  const ablage = h('div.ablage', h('p', h('strong', 'CSV-Datei hierher ziehen'), ' oder ', h('button', { type: 'button', onclick: () => eingabe.click() }, 'Datei wählen …')),
    h('p.hilfe', 'Den Umsatz-Export Ihrer Bank als CSV speichern (Online-Banking → Umsätze → Export / CSV). Bereits eingelesene Umsätze werden erkannt und nicht doppelt übernommen.'), eingabe);
  ablage.addEventListener('dragover', e => { e.preventDefault(); ablage.classList.add('aktiv'); });
  ablage.addEventListener('dragleave', () => ablage.classList.remove('aktiv'));
  ablage.addEventListener('drop', e => { e.preventDefault(); ablage.classList.remove('aktiv'); const f = e.dataTransfer.files[0]; if (f) lies(f); });
  // Umsätze aus der Umsatzliste des Online-Bankings kopieren und einfügen (statt CSV-Datei)
  const feld = h('textarea.einfuegen', { rows: 6, placeholder: 'Im Online-Banking die Umsatzliste markieren (Strg+A oder mit der Maus), kopieren (Strg+C) und hier einfügen (Strg+V).', oninput: () => { knopf.disabled = !feld.value.trim(); } });
  const liesText = text => {
    zustand.einfuegenOffen = true;
    const gelesen = leseEingefuegt(text);
    const erkannt = erkenneKonto(store.daten, text, gelesen, konten);
    if (erkannt) kontoSel.value = erkannt.kontoId;
    const kontoId = kontoSel.value;
    zustand.konto = kontoId;
    zustand.datei = { eingefuegt: true, name: `Eingefügt ${new Date().toLocaleString('de-DE')}`, text, kontoId, kontoGrund: erkannt?.grund || null, ...gelesen, fehler: [], infoZeilen: 0 };
    ctx.app.zeigeSeite({ scrollBehalten: true });
  };
  const knopf = h('button.primaer', { type: 'button', disabled: true, onclick: () => liesText(feld.value) }, 'Eingefügte Umsätze lesen');
  feld.addEventListener('paste', () => setTimeout(() => { if (feld.value.trim()) liesText(feld.value); }, 0));
  const einfuegen = h('details.einfuegen-box', { open: !!zustand.einfuegenOffen, ontoggle: e => { zustand.einfuegenOffen = e.target.open; } },
    h('summary', h('strong', 'Oder: Umsätze kopieren und einfügen')),
    h('p.hilfe', 'Die Bank wird möglichst selbst erkannt (an der IBAN, am Banknamen oder an schon vorhandenen Umsätzen). Schon vorhandene Umsätze (gleiches Konto, Datum und Betrag) werden übersprungen.'),
    feld, h('div.aktionen', knopf));
  const karte = h('section.karte', h('h2', 'Auszug einlesen'),
    h('div.filterleiste', h('label.feld', h('span', 'Konto'), kontoSel)),
    konten.length ? [ablage, einfuegen] : h('p', 'Bitte zuerst unter Einstellungen ein Bankkonto anlegen.'));
  if (zustand.datei) karte.append(vorschau(ctx));
  anhaengen(el, karte);
}

function vorschau(ctx) {
  const { store } = ctx;
  const f = zustand.datei;
  if (f.eingefuegt) return vorschauEingefuegt(ctx);
  const neuLesen = () => {
    const r = leseKontoauszug(f.text, { trenner: f.trenner, kopfZeile: f.kopfZeile, spalten: f.spalten, signatur: signatur(f.kopf) });
    Object.assign(zustand.datei, { umsaetze: r.umsaetze, fehler: r.fehler, kopf: r.kopf, infoZeilen: r.infoZeilen, kontoIban: r.kontoIban });
    ctx.app.zeigeSeite({ scrollBehalten: true });
  };
  const spaltenWahl = Object.entries(SPALTEN).map(([feld, text]) => h('label.feld', h('span', text),
    h('select', { onchange: e => { f.spalten = { ...f.spalten, [feld]: e.target.value === '' ? undefined : +e.target.value }; neuLesen(); } },
      optionen(f.kopf.map((k, i) => ({ wert: i, text: k || `Spalte ${i + 1}` })), f.spalten[feld], { leer: '– keine –' }))));
  const kopfWahl = h('label.feld', h('span', 'Kopfzeile ist Zeile'), h('input', { type: 'number', min: 1, value: f.kopfZeile + 1, style: { width: '5em' }, onchange: e => {
    f.kopfZeile = Math.max(0, +e.target.value - 1);
    const r = leseKontoauszug(f.text, { trenner: f.trenner, kopfZeile: f.kopfZeile });
    Object.assign(f, { kopf: r.kopf, spalten: r.spalten, umsaetze: r.umsaetze, fehler: r.fehler });
    ctx.app.zeigeSeite({ scrollBehalten: true });
  } }));
  const trennWahl = h('label.feld', h('span', 'Trennzeichen'), h('select', { onchange: e => {
    f.trenner = e.target.value;
    const r = leseKontoauszug(f.text, { trenner: f.trenner });
    Object.assign(f, { kopf: r.kopf, kopfZeile: r.kopfZeile, spalten: r.spalten, umsaetze: r.umsaetze, fehler: r.fehler });
    ctx.app.zeigeSeite({ scrollBehalten: true });
  } }, optionen([{ wert: ';', text: 'Semikolon ;' }, { wert: ',', text: 'Komma ,' }, { wert: '\t', text: 'Tabulator' }, { wert: '|', text: 'Strich |' }], f.trenner)));
  const ok = f.spalten.datum !== undefined && (f.spalten.betrag !== undefined || f.spalten.soll !== undefined || f.spalten.haben !== undefined);
  const beispiel = f.umsaetze.slice(0, 6);
  return h('div.csv-vorschau',
    h('h3', `Datei „${f.name}“ für ${kontoName(store, f.kontoId)}: ${f.umsaetze.length} Umsätze erkannt`,
      f.vorlage ? h('span.leise', ` · Vorlage ${f.vorlage.name}`) : null,
      f.infoZeilen ? h('span.leise', ` · ${f.infoZeilen} Hinweiszeile${f.infoZeilen > 1 ? 'n' : ''} der Bank ohne Betrag übersprungen`) : null,
      f.fehler.length ? h('span.gelb', ` · ${f.fehler.length} Zeilen nicht lesbar`) : null),
    h('details', { open: !ok }, h('summary', 'Spalten-Zuordnung prüfen'),
      h('p.hilfe', 'Die Zuordnung wird je Konto gespeichert und beim nächsten Auszug derselben Bank automatisch verwendet.'),
      h('div.filterleiste', trennWahl, kopfWahl), h('div.filterleiste.spaltenwahl', spaltenWahl)),
    beispiel.length ? h('div.tabelle-scroll', h('table.einfach', h('thead', h('tr', h('th', 'Datum'), h('th', 'Name'), h('th', 'Verwendungszweck'), h('th.zahl', 'Betrag'), h('th.zahl', 'Saldo'))),
      h('tbody', beispiel.map(u => h('tr', h('td', datum(u.datum)), h('td', u.name), h('td.klein', u.zweck.slice(0, 80)), h('td.zahl' + (u.betrag < 0 ? '.neg' : '.pos'), betrag(u.betrag)), h('td.zahl', u.saldo === null ? '' : betrag(u.saldo))))))) : h('p.rot', 'Keine Umsätze erkannt – bitte die Spalten-Zuordnung prüfen.'),
    h('div.aktionen', { style: { marginTop: '.6rem' } },
      h('button.primaer', { type: 'button', disabled: !ok || !f.umsaetze.length, onclick: () => uebernimmDatei(ctx) }, `In die Prüfliste übernehmen`),
      h('button', { type: 'button', onclick: () => { zustand.datei = null; ctx.app.zeigeSeite({ scrollBehalten: true }); } }, 'Abbrechen')),
  );
}

function vorschauEingefuegt(ctx) {
  const { store } = ctx;
  const f = zustand.datei;
  const konten = bankKonten(store);
  const da = schonVorhanden(store.daten, f.kontoId, f.umsaetze);
  const nDa = da.filter(Boolean).length;
  const kontoWahl = h('select', { onchange: e => { f.kontoId = e.target.value; f.kontoGrund = null; zustand.konto = f.kontoId; ctx.app.zeigeSeite({ scrollBehalten: true }); } },
    optionen(konten.map(k => ({ wert: k.id, text: k.name })), f.kontoId));
  return h('div.csv-vorschau',
    h('h3', `Eingefügt: ${f.umsaetze.length} Umsätze erkannt`, nDa ? h('span.leise', ` · ${nDa} schon vorhanden`) : null,
      f.vorlage ? h('span.leise', ` · Format ${f.vorlage.name}`) : null),
    h('div.filterleiste', h('label.feld', h('span', 'Konto'), kontoWahl),
      h('span.klein' + (f.kontoGrund ? '.ok' : '.gelb'), f.kontoGrund ? `✓ Konto ${kontoName(store, f.kontoId)} ${f.kontoGrund} erkannt` : 'Konto nicht sicher erkannt – bitte prüfen')),
    f.umsaetze.length ? h('div.tabelle-scroll', h('table.einfach', h('thead', h('tr', h('th', 'Datum'), h('th', 'Name'), h('th', 'Verwendungszweck'), h('th.zahl', 'Betrag'), h('th', ''))),
      h('tbody', f.umsaetze.map((u, i) => h('tr' + (da[i] ? '.leise' : ''), h('td', datum(u.datum)), h('td', u.name), h('td.klein', (u.zweck || u.text || '').slice(0, 80)),
        h('td.zahl' + (u.betrag < 0 ? '.neg' : '.pos'), betrag(u.betrag)), h('td.klein', da[i] ? '✓ schon vorhanden' : 'neu')))))) :
      h('p.rot', 'Keine Umsätze erkannt. Bitte die ganze Liste mit Datum und Betrag kopieren.'),
    h('div.aktionen', { style: { marginTop: '.6rem' } },
      h('button.primaer', { type: 'button', disabled: f.umsaetze.length === nDa, onclick: () => uebernimmDatei(ctx) }, `${f.umsaetze.length - nDa} neue in die Prüfliste übernehmen`),
      h('button', { type: 'button', onclick: () => { zustand.datei = null; ctx.app.zeigeSeite({ scrollBehalten: true }); } }, 'Abbrechen')));
}

function uebernimmEingefuegt(ctx) {
  const { store } = ctx;
  const f = zustand.datei;
  const kontoId = f.kontoId;
  const da = schonVorhanden(store.daten, kontoId, f.umsaetze);
  const zaehler = new Map();
  const jetzt = new Date().toISOString();
  const neu = [];
  f.umsaetze.forEach((u, i) => {
    if (da[i]) return;
    const basis = einfuegeSchluessel(kontoId, u, 0);
    const n = zaehler.get(basis) || 0; zaehler.set(basis, n + 1);
    neu.push({ ...u, kontoId, schluessel: einfuegeSchluessel(kontoId, u, n), datei: f.name, eingelesenAm: jetzt, quelle: 'einfuegen', wahl: null });
  });
  store.aendere(`Umsätze eingefügt: ${neu.length}`, d => { d.bankOffen.push(...neu); });
  for (const u of neu) zustand.gesehen.delete(u.schluessel);
  zustand.datei = null;
  meldung(`${neu.length} Umsätze in der Prüfliste${f.umsaetze.length - neu.length ? `, ${f.umsaetze.length - neu.length} schon vorhanden (übersprungen)` : ''}.`, { art: 'ok', dauer: 8000 });
}

function uebernimmDatei(ctx) {
  const { store } = ctx;
  const f = zustand.datei;
  if (f.eingefuegt) return uebernimmEingefuegt(ctx);
  const kontoId = f.kontoId;
  const erledigt = new Set(store.daten.bankErledigt);
  const offen = new Set(store.daten.bankOffen.map(u => u.schluessel));
  const zaehler = new Map();
  const neu = [];
  let doppelt = 0;
  // Früher eingefügte Umsätze (Schlüssel mit „~“, Text aus der Liste) zählen nach Konto + Datum + Betrag
  const eingefuegt = new Map();
  for (const s of [...erledigt, ...offen]) { const t = s.split('|'); if (t[0] === kontoId && t[3]?.startsWith('~')) { const k = t.slice(0, 3).join('|'); eingefuegt.set(k, (eingefuegt.get(k) || 0) + 1); } }
  for (const u of f.umsaetze) {
    const basis = umsatzSchluessel(kontoId, u, 0);
    const n = zaehler.get(basis) || 0; zaehler.set(basis, n + 1);
    const schluessel = umsatzSchluessel(kontoId, u, n);
    if (erledigt.has(schluessel) || offen.has(schluessel)) { doppelt++; continue; }
    const kurz = `${kontoId}|${u.datum}|${Math.round(u.betrag * 100)}`;
    if (eingefuegt.get(kurz) > 0) { eingefuegt.set(kurz, eingefuegt.get(kurz) - 1); doppelt++; continue; }
    neu.push({ ...u, kontoId, schluessel, datei: f.name, eingelesenAm: new Date().toISOString(), wahl: null });
  }
  // IBAN des eigenen Kontos aus dem Vorspann übernehmen, falls noch nicht eingetragen
  const konto = store.konto(kontoId);
  const ibanFrei = i => !!i && !store.daten.konten.some(k => k.id !== kontoId && k.iban && k.iban.replace(/\s/g, '').toUpperCase() === i);
  const ibanVorspann = konto.iban ? null : ibanFrei(f.kontoIban) ? f.kontoIban : (/\b(DE\d{2}(?:\s?\d{4}){4}\s?\d{2})\b/.exec(f.text.split(/\r?\n/).slice(0, f.kopfZeile).join(' '))?.[1]?.replace(/\s/g, ''));
  // Anfangsbestand aus der Saldo-Spalte (nur beim ersten Auszug eines Kontos)
  const mitSaldo = f.umsaetze.filter(u => u.saldo !== null).sort((a, b) => a.datum.localeCompare(b.datum) || a.zeile - b.zeile);
  const ersteZeile = mitSaldo.length ? (f.umsaetze[0].datum <= f.umsaetze[f.umsaetze.length - 1].datum ? mitSaldo[0] : [...mitSaldo].sort((a, b) => a.datum.localeCompare(b.datum) || b.zeile - a.zeile)[0]) : null;
  const letzteZeile = mitSaldo.length ? (f.umsaetze[0].datum <= f.umsaetze[f.umsaetze.length - 1].datum ? mitSaldo[mitSaldo.length - 1] : [...mitSaldo].sort((a, b) => b.datum.localeCompare(a.datum) || a.zeile - b.zeile)[0]) : null;
  const ersterAuszug = !konto.anfangsdatum && !store.daten.buchungen.some(b => b.kontoId === kontoId) && !store.daten.bankOffen.some(u => u.kontoId === kontoId);
  store.aendere(`Kontoauszug eingelesen: ${neu.length} Umsätze`, d => {
    d.bankOffen.push(...neu);
    d.einstellungen.csvZuordnung = { ...(d.einstellungen.csvZuordnung || {}), [kontoId]: { trenner: f.trenner, kopfZeile: f.kopfZeile, spalten: f.spalten, signatur: signatur(f.kopf) } };
    const k = d.konten.find(x => x.id === kontoId);
    if (ibanVorspann) k.iban = ibanVorspann;
    if (ersterAuszug && ersteZeile) { k.anfangsbestand = Math.round((ersteZeile.saldo - ersteZeile.betrag) * 100) / 100; k.anfangsdatum = ersteZeile.datum; }
    if (letzteZeile) { k.abgleiche = [...(k.abgleiche || []), { datum: letzteZeile.datum, stand: letzteZeile.saldo, quelle: f.name }].slice(-50); }
  });
  for (const u of neu) zustand.gesehen.delete(u.schluessel);
  zustand.datei = null;
  meldung(`${neu.length} Umsätze in der Prüfliste${doppelt ? `, ${doppelt} schon bekannt (übersprungen)` : ''}.` + (ibanVorspann ? ' IBAN des Kontos übernommen.' : '') + (ersterAuszug && ersteZeile ? ` Anfangsbestand ${betrag(ersteZeile.saldo - ersteZeile.betrag)} € zum ${datum(ersteZeile.datum)} gesetzt.` : ''), { art: 'ok', dauer: 8000 });
}

// ---------------- Prüfliste ----------------
const FARBE_TEXT = { gruen: 'sicher', gelb: 'Vorschlag', weiss: 'unbekannt', gebucht: 'schon gebucht', gewaehlt: 'gewählt' };

function pruefliste(el, ctx, zeilen) {
  const { store } = ctx;
  const idx = indexe(store.daten);
  const filterKonto = ctx.parameter().konto || '';
  let liste = zeilen.filter(z => !filterKonto || z.u.kontoId === filterKonto);
  const gebuchte = liste.filter(z => z.v.farbe === 'gebucht' && !z.u.wahl);
  if (!zustand.zeigeGebuchte) liste = liste.filter(z => !(z.v.farbe === 'gebucht' && !z.u.wahl));
  liste.sort((a, b) => a.u.datum.localeCompare(b.u.datum) || a.u.zeile - b.u.zeile);
  // grüne Zeilen beim ersten Anzeigen vorauswählen
  for (const z of liste) {
    if (zustand.gesehen.has(z.u.schluessel)) continue;
    zustand.gesehen.add(z.u.schluessel);
    if (z.wahl.farbe === 'gruen') zustand.gewaehlt.add(z.u.schluessel);
  }
  for (const s of [...zustand.gewaehlt]) if (!store.daten.bankOffen.some(u => u.schluessel === s)) zustand.gewaehlt.delete(s);
  const gewaehlt = liste.filter(z => zustand.gewaehlt.has(z.u.schluessel));
  const neuZeichnen = () => ctx.app.zeigeSeite({ scrollBehalten: true });
  const setzeWahl = (schluessel, wahl, label = 'Zuordnung gewählt') => store.aendere(label, d => {
    for (const s of [].concat(schluessel)) { const u = d.bankOffen.find(x => x.schluessel === s); if (u) u.wahl = wahl ? { ...(u.wahl || {}), ...wahl } : null; }
  }, { verlauf: false });

  const uebernehmen = (zeilen = gewaehlt) => {
    const auswahl = zeilen.filter(z => z.wahl.kostenartId);
    const ohne = zeilen.length - auswahl.length;
    if (!auswahl.length) return meldung('Bitte Zeilen mit Zuordnung auswählen.', { art: 'fehler' });
    let r;
    store.aendere(`${auswahl.length} Umsätze übernommen`, d => { r = uebernehmeZeilen(d, auswahl.map(z => ({ offen: z.u, wahl: z.wahl }))); });
    for (const z of auswahl) zustand.gewaehlt.delete(z.u.schluessel);
    meldung(`${r.neu} Buchungen angelegt${r.bestaetigt ? `, ${r.bestaetigt} geplante Zahlungen als bezahlt bestätigt` : ''}${r.nummern ? `, ${r.nummern} Vertragsnummer${r.nummern > 1 ? 'n' : ''} bei der Kostenart hinterlegt` : ''}.${ohne ? ` ${ohne} Zeilen ohne Zuordnung bleiben offen.` : ''}`, { art: 'ok', aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
  };
  const ignoriere = async schluessel => {
    if (!await bestaetige(schluessel.length === 1 ? 'Diesen Umsatz ohne Buchung als erledigt markieren?' : `${schluessel.length} Umsätze ohne Buchung als erledigt markieren?`, { ja: 'Ja, erledigt' })) return;
    const set = new Set(schluessel);
    store.aendere('Umsätze ignoriert', d => { d.bankErledigt.push(...set); d.bankOffen = d.bankOffen.filter(u => !set.has(u.schluessel)); });
    for (const s of set) zustand.gewaehlt.delete(s);
  };
  const aufteilen = async z => {
    const { u, wahl } = z;
    const gesamt = Math.abs(inCent(u.betrag));
    const vorher = wahl.kostenartId === '_teile' && wahl.teile?.length ? wahl.teile : wahl.kostenartId ? [{ kostenartId: wahl.kostenartId, cent: gesamt }] : [];
    const r = await aufteilDialog(store, { gesamt, teile: vorher, titel: `Aufteilen: ${u.name || 'Umsatz'} ${betrag(u.betrag)} €`, regelMoeglich: u.betrag < 0,
      info: 'Die Summe der Teile muss den Betrag ergeben. Beispiel Supermarkt mit Bargeld: „💶 Bargeld + Einkauf“ teilt auf volle 100 € Bargeld und den Rest als Einkauf.' });
    if (!r) return;
    setzeWahl(u.schluessel, { kostenartId: '_teile', teile: r.teile, planBuchungId: null, aufteilung: null }, 'Aufgeteilt');
    zustand.gewaehlt.add(u.schluessel);
    if (r.regel) {
      const einkauf = r.teile.find(t => t.kostenartId !== BARGELD && !idx.kostenart.get(t.kostenartId)?.bargeld && !/bar ?(geld)?-? ?abheb|bargeld/i.test(idx.kostenart.get(t.kostenartId)?.name || ''));
      const basis = regelVorschlag(u, { kostenartId: einkauf?.kostenartId }, u.kontoId);
      store.aendere('Aufteilungsregel angelegt', d => { d.regeln.push(neueRegel({ ...basis, id: undefined, bargeld: r.regel })); });
      meldung(`Regel gespeichert: ${basis.feld === 'name' ? 'Name' : 'Zweck'} enthält „${basis.enthaelt}“ → Bargeld auf volle 100 €, Rest ${idx.kostenart.get(einkauf?.kostenartId)?.name || 'Einkauf'}. Passt ein Betrag nicht, fragt die App nach.`, { art: 'ok', dauer: 9000 });
    }
  };
  const regelMerken = async z => {
    const r = regelVorschlag(z.u, z.wahl, z.u.kontoId);
    const feld = h('select', optionen([{ wert: 'name', text: 'Name' }, { wert: 'zweck', text: 'Verwendungszweck' }, { wert: 'iban', text: 'IBAN' }, { wert: 'alles', text: 'Name oder Zweck' }], r.feld));
    const text = h('input', { type: 'text', value: r.enthaelt });
    const nurKonto = h('input', { type: 'checkbox' });
    const w = await dialog({ titel: 'Regel merken?', inhalt: h('div.formular',
      h('p', 'Künftige Umsätze werden dann automatisch zugeordnet (grün):'),
      h('div.zeile', feld, h('span', 'enthält'), text),
      h('p', '→ ', h('strong', idx.kostenart.get(z.wahl.kostenartId)?.name || 'Umbuchung'), ` (${store.bereich(idx.kostenart.get(z.wahl.kostenartId)?.bereichId)?.name || ''})`),
      h('label.check', nurKonto, ' nur für ' + kontoName(store, z.u.kontoId))),
      knoepfe: [{ text: 'Nein', wert: null }, { text: 'Regel speichern', wert: true, art: 'primaer', pruefe: () => text.value.trim().length >= 2 || (meldung('Bitte mindestens 2 Zeichen angeben.', { art: 'fehler' }), false) }] });
    zustand.regelFrage.delete(z.u.schluessel);
    if (!w) return neuZeichnen();
    store.aendere('Regel angelegt', d => { d.regeln.push({ ...r, feld: feld.value, enthaelt: text.value.trim(), kontoId: nurKonto.checked ? z.u.kontoId : null }); });
    meldung('Regel gespeichert.', { art: 'ok' });
  };

  const kontoFilter = h('select', { onchange: e => { ctx.setzeParameter({ konto: e.target.value }); neuZeichnen(); } },
    optionen(bankKonten(store).map(k => ({ wert: k.id, text: k.name })), filterKonto, { leer: 'alle Konten' }));
  const massenKa = h('select', [h('option', { value: '' }, '– Zuordnung für Markierte –'), h('option', { value: '_umbuchung' }, 'Umbuchung eigenes Konto'), h('option', { value: BARGELD }, '💶 Bargeld-Abhebung'), ...ohneLeer(kostenartOptionen(store))]);
  massenKa.addEventListener('change', () => {
    if (!massenKa.value) return;
    const k = idx.kostenart.get(massenKa.value);
    setzeWahl(gewaehlt.map(z => z.u.schluessel), { kostenartId: massenKa.value, planBuchungId: null, mieterId: k?.mieterId || null, personId: k?.personId || null }, 'Zuordnung für mehrere gesetzt');
  });
  const alleGruenen = () => { for (const z of liste) if ((z.wahl.farbe === 'gruen' || z.wahl.farbe === 'gewaehlt') && !z.wahl.warnung) zustand.gewaehlt.add(z.u.schluessel); neuZeichnen(); };

  const dlListe = darlehenKandidaten(store.daten);
  const alleSchluessel = liste.map(z => z.u.schluessel);
  const zeile = (z, i) => {
    const { u, wahl } = z;
    const k = idx.kostenart.get(wahl.kostenartId);
    const art = k ? idx.gruppe.get(k.gruppeId)?.art : null;
    const cb = auswahlHaken(zustand.gewaehlt, alleSchluessel, i, neuZeichnen, { title: 'Markieren (Shift-Klick: von–bis)' });
    const istSonder = (wahl.kostenartId || '').startsWith('_');
    const ka = h('select.kostenart', { onchange: e => {
      const wert = e.target.value;
      const nk = idx.kostenart.get(wert);
      let aufteilung = null;
      if (wert.startsWith('_darlehen:')) { const dl = findeDarlehen(store.daten, wert.slice(10)); if (dl) { const a = darlehenAufteilung(store.daten, dl, u); aufteilung = { zins: a.zins, tilgung: a.tilgung, zinsPlanId: a.zinsPlanId, tilgungPlanId: a.tilgungPlanId }; } }
      setzeWahl(u.schluessel, wert ? { kostenartId: wert, planBuchungId: null, aufteilung, mieterId: nk?.mieterId || null, personId: nk?.personId || null, gegenKontoId: wert === '_umbuchung' ? wahl.gegenKontoId : null } : null);
      if (wert) { zustand.gewaehlt.add(u.schluessel); if (!wert.startsWith('_')) zustand.regelFrage.add(u.schluessel); }
    } }, [h('option', { value: '' }, '– zuordnen –'), h('option', { value: '_umbuchung', selected: wahl.kostenartId === '_umbuchung' }, '⇄ Umbuchung eigenes Konto'),
      u.betrag < 0 ? h('option', { value: BARGELD, selected: wahl.kostenartId === BARGELD }, '💶 Bargeld-Abhebung') : null,
      wahl.kostenartId === '_teile' ? h('option', { value: '_teile', selected: true }, `✂ aufgeteilt (${wahl.teile?.length || 0} Teile)`) : null,
      dlListe.length && u.betrag < 0 ? h('optgroup', { label: 'Darlehensrate (Zins + Tilgung)' }, dlListe.map(dl => h('option', { value: '_darlehen:' + dl.id, selected: wahl.kostenartId === '_darlehen:' + dl.id }, dl.name + (dl.neu ? ' (neu)' : '')))) : null,
      ...ohneLeer(kostenartOptionen(store, { wert: istSonder ? null : wahl.kostenartId }))]);
    if (!wahl.kostenartId) ka.value = '';
    else if (istSonder) ka.value = wahl.kostenartId;
    const extra = [];
    if (k?.gruppeId === 'miete') extra.push(h('select.klein', { title: 'Mieter', onchange: e => setzeWahl(u.schluessel, { ...wahl, mieterId: e.target.value || null }) }, optionen(store.daten.mieter.filter(m => m.bereichId === k.bereichId).map(m => ({ wert: m.id, text: m.name })), wahl.mieterId, { leer: '– Mieter –' })));
    if (wahl.kostenartId === '_umbuchung') extra.push(h('select.klein', { title: 'Gegenkonto', onchange: e => setzeWahl(u.schluessel, { ...wahl, gegenKontoId: e.target.value || null }) }, optionen(store.daten.konten.filter(x => x.id !== u.kontoId).map(x => ({ wert: x.id, text: x.name })), wahl.gegenKontoId, { leer: '– Gegenkonto –' })));
    if (art === 'ausgabe' || art === 'einnahme' || art === 'forderung') if (store.daten.personen.length && k.bereichId === 'privat') extra.push(h('select.klein', { title: 'Darlehensnehmer (Geld für eine Person, die es zurückzahlen soll)', onchange: e => setzeWahl(u.schluessel, { ...wahl, personId: e.target.value || null }) }, optionen(store.daten.personen.map(p => ({ wert: p.id, text: p.name })), wahl.personId, { leer: '– kein Darlehensnehmer –' })));
    if ((wahl.kostenartId || '').startsWith('_darlehen:') && wahl.aufteilung) {
      const teilFeld = (teil, titel) => h('label.klein', titel + ' ', h('input.betrag.klein', { type: 'text', inputmode: 'decimal', value: betrag(ausCent(wahl.aufteilung[teil])), onchange: e => {
        const v = parseBetrag(e.target.value); if (v === null) return;
        const c = inCent(v), gesamt = -inCent(u.betrag);
        const neu = teil === 'zins' ? { zins: c, tilgung: gesamt - c } : { tilgung: c, zins: gesamt - c };
        setzeWahl(u.schluessel, { ...wahl, aufteilung: { ...wahl.aufteilung, ...neu } }, 'Aufteilung geändert');
      } }));
      extra.push(h('div.aufteilung', teilFeld('zins', 'Zins'), ' ', teilFeld('tilgung', 'Tilgung')));
    }
    if (wahl.kostenartId === '_teile') extra.push(h('ul.teile-liste.klein', (wahl.teile || []).map(t => h('li', `${t.kostenartId === BARGELD ? 'Bargeld-Abhebung' : idx.kostenart.get(t.kostenartId)?.name || '?'}: ${betrag(ausCent(t.cent))} €`))));
    if (wahl.warnung) extra.push(h('div.doppel-warnung', '⚠ ', wahl.warnung, wahl.doppel ? ` (${wahl.doppel.art === 'buchung' ? 'Buchung' : 'Zeile in der Prüfliste'} vom ${datum(wahl.doppel.datum)})` : '', '. Übernehmen oder ignorieren?'));
    if (art === 'einnahme' && u.betrag < 0) extra.push(h('div.klein.gelb', 'Ausgang auf eine Einnahme-Kostenart: wird als Minderung (z. B. Rückerstattung) gebucht.'));
    if (art === 'ausgabe' && u.betrag > 0) extra.push(h('div.klein.gelb', 'Eingang auf eine Kosten-Kostenart: wird als Erstattung gebucht.'));
    const plan = wahl.planBuchungId && store.daten.buchungen.find(b => b.id === wahl.planBuchungId);
    return h('tr.bank-zeile.' + wahl.farbe + (zustand.gewaehlt.has(u.schluessel) ? '.gewaehlt' : '') + (wahl.warnung ? '.doppel' : ''),
      h('td.sel', cb),
      h('td', h('span.punkt.' + (wahl.farbe === 'gewaehlt' ? 'blau' : wahl.farbe), { title: FARBE_TEXT[wahl.farbe] })),
      h('td', datum(u.datum), h('div.klein.leise', kontoName(store, u.kontoId))),
      h('td.umsatz', h('strong', u.name || '–'), h('div.klein', u.zweck), u.iban ? h('div.klein.leise', u.iban) : null),
      h('td.zahl' + (u.betrag < 0 ? '.neg' : '.pos'), betrag(u.betrag)),
      h('td.zuordnung', ka, extra, h('div.klein.leise', wahl.manuell && !wahl.grund ? '' : wahl.grund || '', plan ? ` · plan ${betrag(plan.betrag)} €` : '')),
      h('td.aktionen-zelle',
        wahl.kostenartId ? h('button.klein.primaer', { type: 'button', title: 'Nur diese Zeile mit der gewählten Zuordnung buchen', onclick: () => uebernehmen([z]) }, '✓ Übernehmen') : null,
        h('button.klein', { type: 'button', title: 'Auf mehrere Kostenarten aufteilen (z. B. Einkauf und Bargeld)', onclick: () => aufteilen(z) }, '✂ Aufteilen'),
        // Regel anbieten, sobald eine normale Kostenart gewählt ist und die Zeile nicht schon über eine Regel grün ist
        wahl.kostenartId && !wahl.kostenartId.startsWith('_') && !wahl.regelId && (wahl.farbe !== 'gruen' || zustand.regelFrage.has(u.schluessel))
          ? h('button.klein', { type: 'button', title: 'Künftige Umsätze dieser Art automatisch so zuordnen (dann grün)', onclick: () => regelMerken(z) }, '📌 Regel merken') : null,
        h('button.klein.leise', { type: 'button', title: 'Ohne Buchung als erledigt markieren (z. B. schon anders erfasst)', onclick: () => ignoriere([u.schluessel]) }, '✕ Ignorieren')));
  };

  const summe = gewaehlt.reduce((s, z) => s + inCent(z.u.betrag), 0);
  const anzahl = { gruen: 0, gelb: 0, weiss: 0, gewaehlt: 0 };
  for (const z of liste) anzahl[z.wahl.farbe] = (anzahl[z.wahl.farbe] || 0) + 1;
  anhaengen(el, h('section.karte',
    h('div.ka-kopf', h('h2', 'Prüfliste'), h('div.legende', h('span', h('span.punkt.gruen'), `sicher (${anzahl.gruen})`), h('span', h('span.punkt.gelb'), `Vorschlag (${anzahl.gelb})`), h('span', h('span.punkt.weiss'), `unbekannt (${anzahl.weiss})`), anzahl.gewaehlt ? h('span', h('span.punkt.blau'), `von Hand (${anzahl.gewaehlt})`) : null)),
    h('div.filterleiste', h('label.feld', h('span', 'Konto'), kontoFilter),
      h('button', { type: 'button', onclick: alleGruenen }, 'Alle grünen auswählen'),
      ...alleKnoepfe(zustand.gewaehlt, alleSchluessel, neuZeichnen, { klein: false }),
      gebuchte.length ? h('label.check', h('input', { type: 'checkbox', checked: zustand.zeigeGebuchte, onchange: e => { zustand.zeigeGebuchte = e.target.checked; neuZeichnen(); } }), ` ${gebuchte.length} schon gebuchte anzeigen`) : null),
    gewaehlt.length ? h('div.massenleiste', h('strong', `${gewaehlt.length} markiert`), h('span', `Summe ${betrag(ausCent(summe))} €`), massenKa,
      h('button.gefahr.klein', { type: 'button', onclick: () => ignoriere(gewaehlt.map(z => z.u.schluessel)) }, 'Markierte ignorieren'),
      h('button.primaer', { type: 'button', onclick: () => uebernehmen() }, `✓ Übernehmen (${gewaehlt.filter(z => z.wahl.kostenartId).length})`)) : null,
    liste.length ? h('div.tabelle-scroll', h('table.einfach.pruefliste', h('thead', h('tr', h('th'), h('th'), h('th', 'Datum'), h('th', 'Umsatz'), h('th.zahl', 'Betrag'), h('th', 'Zuordnung'), h('th'))), h('tbody', liste.map(zeile))))
      : h('p.leer', store.daten.bankOffen.length ? 'Keine offenen Umsätze für diese Auswahl.' : 'Die Prüfliste ist leer. Oben einen Kontoauszug einlesen.'),
    gebuchte.length && !zustand.zeigeGebuchte ? h('p.fussnote', `${gebuchte.length} Umsätze sind schon gebucht (z. B. von Hand erfasst oder Gegenbuchung einer Umbuchung) und ausgeblendet. `,
      h('button.link', { type: 'button', onclick: () => ignoriere(gebuchte.map(z => z.u.schluessel)) }, 'Alle als erledigt markieren')) : null,
    h('p.fussnote', 'Nicht übernommene Zeilen bleiben in der Prüfliste. Umbuchungen zwischen eigenen Konten werden an der IBAN erkannt (IBAN der Konten unter Einstellungen → Konten) und zählen nicht als Einnahme oder Ausgabe.'),
  ));
}

// ---------------- Regeln ----------------
function regelSeite(el, ctx) {
  const { store } = ctx;
  const idx = indexe(store.daten);
  const aendere = (id, felder) => store.aendere('Regel geändert', d => Object.assign(d.regeln.find(r => r.id === id), felder));
  const zeilen = [...store.daten.regeln].sort((a, b) => (idx.kostenart.get(a.kostenartId)?.name || '').localeCompare(idx.kostenart.get(b.kostenartId)?.name || '', 'de')).map(r => h('tr',
    h('td', h('select', { onchange: e => aendere(r.id, { feld: e.target.value }) }, optionen([{ wert: 'name', text: 'Name' }, { wert: 'zweck', text: 'Verwendungszweck' }, { wert: 'iban', text: 'IBAN' }, { wert: 'alles', text: 'Name oder Zweck' }], r.feld))),
    h('td', h('input', { type: 'text', value: r.enthaelt, onchange: e => aendere(r.id, { enthaelt: e.target.value.trim() }) })),
    h('td', h('select', { onchange: e => aendere(r.id, { richtung: e.target.value }) }, optionen([{ wert: '', text: 'beide' }, { wert: 'ein', text: 'Eingang' }, { wert: 'aus', text: 'Ausgang' }], r.richtung))),
    h('td', h('select', { onchange: e => aendere(r.id, { kontoId: e.target.value || null }) }, optionen(bankKonten(store).map(k => ({ wert: k.id, text: k.name })), r.kontoId, { leer: 'alle' }))),
    h('td', h('select.kostenart', { onchange: e => { const k = idx.kostenart.get(e.target.value); aendere(r.id, { kostenartId: e.target.value, mieterId: k?.mieterId || null }); } }, kostenartOptionen(store, { wert: r.kostenartId }))),
    h('td.zahl', r.treffer || 0),
    h('td', h('button.symbol.loeschen', { type: 'button', title: 'Regel löschen', onclick: () => store.aendere('Regel gelöscht', d => { d.regeln = d.regeln.filter(x => x.id !== r.id); }) }, '🗑'))));
  anhaengen(el, h('section.karte',
    h('div.ka-kopf', h('h2', 'Zuordnungsregeln'), h('button.klein', { type: 'button', onclick: () => store.aendere('Regel angelegt', d => { d.regeln.push(neueRegel({ enthaelt: '' })); }) }, '+ Regel')),
    h('p.hilfe', 'Eine Regel ordnet Umsätze automatisch einer Kostenart zu (grün in der Prüfliste). Regeln entstehen meist über „Regel merken?“ in der Prüfliste. Längere Suchtexte haben Vorrang.'),
    zeilen.length ? h('div.tabelle-scroll', h('table.einfach.regeln', h('thead', h('tr', h('th', 'Feld'), h('th', 'enthält'), h('th', 'Richtung'), h('th', 'Konto'), h('th', '→ Kostenart'), h('th.zahl', 'Treffer'), h('th'))), h('tbody', zeilen))) : h('p.leer', 'Noch keine Regeln.'),
    store.daten.regeln.length ? h('p.fussnote', store.daten.regeln.slice(0, 3).map(r => regelText(r, idx)).join(' · ')) : null,
  ));
}

// ---------------- Kontostand-Abgleich ----------------
function abgleichSeite(el, ctx) {
  const { store } = ctx;
  for (const k of bankKonten(store)) {
    const letzter = (k.abgleiche || [])[k.abgleiche?.length - 1];
    const dt = h('input.datum', { type: 'date', value: letzter?.datum || heuteIso() });
    const st = h('input.betrag', { type: 'text', inputmode: 'decimal', placeholder: 'laut Auszug', value: letzter ? betrag(letzter.stand) : '' });
    const erg = h('div.abgleich-ergebnis');
    const zeige = () => {
      const app = kontostand(store.daten, k.id, { bis: dt.value || heuteIso() });
      const v = parseBetrag(st.value);
      const offen = store.daten.bankOffen.filter(u => u.kontoId === k.id && u.datum <= (dt.value || heuteIso()));
      anhaengen(leere(erg),
        h('div', 'Stand laut App: ', h('strong', betrag(ausCent(app.cent)) + ' €'), h('span.leise', ` (${app.anzahl} Buchungen${k.anfangsdatum ? `, Anfangsbestand ${betrag(k.anfangsbestand || 0)} € am ${datum(k.anfangsdatum)}` : ''})`)),
        v === null ? null : inCent(v) === app.cent ? h('div.ok', '✓ Stimmt überein.') : h('div.rot', `Differenz: ${betrag(ausCent(inCent(v) - app.cent))} € `,
          offen.length ? h('span', `– ${offen.length} Umsätze bis zu diesem Tag sind noch in der Prüfliste (zusammen ${betrag(ausCent(offen.reduce((s, u) => s + inCent(u.betrag), 0)))} €).`) : null,
          !k.anfangsdatum ? h('button.klein', { type: 'button', onclick: () => store.aendere('Anfangsbestand gesetzt', d => { const x = d.konten.find(y => y.id === k.id); x.anfangsbestand = ausCent(inCent(v) - app.cent + inCent(x.anfangsbestand || 0)); }) }, 'Differenz als Anfangsbestand übernehmen') : null),
      );
    };
    dt.addEventListener('change', zeige); st.addEventListener('input', zeige);
    zeige();
    anhaengen(el, h('section.karte',
      h('h2', k.name, k.iban ? h('small.leise', ' · ' + k.iban) : h('small.gelb', ' · IBAN fehlt (für die Erkennung von Umbuchungen unter Einstellungen → Konten eintragen)')),
      h('div.filterleiste', h('label.feld', h('span', 'Datum'), dt), h('label.feld', h('span', 'Kontostand laut Auszug'), st),
        h('button', { type: 'button', onclick: () => {
          const v = parseBetrag(st.value); if (v === null) return meldung('Bitte den Kontostand eingeben.', { art: 'fehler' });
          store.aendere('Kontostand-Abgleich gespeichert', d => { const x = d.konten.find(y => y.id === k.id); x.abgleiche = [...(x.abgleiche || []), { datum: dt.value, stand: v, quelle: 'von Hand' }].slice(-50); });
        } }, 'Merken'),
        h('label.feld', h('span', 'Anfangsbestand'), h('input.betrag', { type: 'text', inputmode: 'decimal', value: betrag(k.anfangsbestand || 0), onchange: e => { const v = parseBetrag(e.target.value); if (v !== null) store.aendere('Anfangsbestand geändert', d => { d.konten.find(y => y.id === k.id).anfangsbestand = v; }); } })),
        h('label.feld', h('span', 'ab Datum'), h('input.datum', { type: 'date', value: k.anfangsdatum || '', onchange: e => store.aendere('Anfangsdatum geändert', d => { d.konten.find(y => y.id === k.id).anfangsdatum = e.target.value || null; }) }))),
      erg,
      (k.abgleiche || []).length ? h('details', h('summary', `Frühere Abgleiche (${k.abgleiche.length})`), h('table.einfach', h('tbody', [...k.abgleiche].reverse().slice(0, 12).map(a => {
        const app = kontostand(store.daten, k.id, { bis: a.datum });
        const diff = inCent(a.stand) - app.cent;
        return h('tr', h('td', datum(a.datum)), h('td.zahl', betrag(a.stand)), h('td.zahl' + (diff ? '.rot' : '.ok'), diff ? 'Diff. ' + betrag(ausCent(diff)) : '✓'), h('td.leise', a.quelle || ''));
      })))) : null,
    ));
  }
  anhaengen(el, h('p.fussnote', 'Der Stand laut App ergibt sich aus dem Anfangsbestand und allen bezahlten Buchungen mit diesem Konto. Aus der alten Tabelle übernommene Beträge haben kein Konto und zählen hier nicht.'));
}

export default {
  id: 'bankimport',
  titel: 'Kontoauszüge (CSV-Import)',
  beschreibung: 'CSV der Bank einlesen, Prüfliste mit Vorschlägen, lernende Regeln, Kontostand-Abgleich.',
  reihenfolge: 47,
  seiten: [{ pfad: 'bank', titel: 'Kontoauszüge', symbol: '🏦', reihenfolge: 47, render }],
  kacheln: [{ titel: 'Kontoauszüge', reihenfolge: 40, render(el, ctx) {
    const n = vorschlaege(ctx.store).filter(z => z.v.farbe !== 'gebucht' || z.u.wahl).length;
    anhaengen(el, h('p', n ? `${n} Umsätze warten in der Prüfliste.` : 'Prüfliste leer.'), h('a', { href: '#/bank' }, 'Auszug einlesen →'));
  } }],
  hinweise(ctx) {
    const n = vorschlaege(ctx.store).filter(z => z.v.farbe !== 'gebucht' || z.u.wahl).length;
    return n ? [{ art: 'gelb', text: `${n} Umsätze aus Kontoauszügen noch nicht zugeordnet`, link: '#/bank' }] : [];
  },
};
