// Modul: Einfache Ansicht – große Kacheln, nur Einnahme/Ausgabe erfassen und Übersicht drucken.
// Geführte Eingabe Schritt für Schritt, ohne Fachbegriffe. Wechsel in die volle Ansicht mit PIN.
import { anhaengen, h, meldung, dialog, ampel } from '../../core/ui.js';
import { betrag, ausCent, datum, MONATE, heuteIso, parseBetrag } from '../../core/format.js';
import { ergebnisse, zeitraum, matrix } from '../../core/calc.js';
import { legeBuchungAn } from '../../core/widgets.js';
import { mietampel, imVertrag, sollImMonat } from '../mieter/rechnen.js';
import { anstehend } from '../zahlungen/rechnen.js';
import { tabelle as matrixTabelle } from '../matrix/index.js';
import { pinGueltig, pinHash, pinFormat } from './pin.js';

const MODUS_KEY = 'hv.modus';
const START_KEY = 'hv.start';
const lies = k => { try { return localStorage.getItem(k); } catch { return null; } };
const schreib = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* egal */ } };

export function startModus() { return lies(START_KEY) === 'einfach' ? 'einfach' : (lies(MODUS_KEY) || 'voll'); }
export function setzeStartEinfach(an) { schreib(START_KEY, an ? 'einfach' : null); }
export function startEinfach() { return lies(START_KEY) === 'einfach'; }

let assistent = null; // { art: 'ein'|'aus', schritt, bereichId, kostenartId, betrag, datum, kontoId, notiz }

// ---------- Startseite ----------
function start(el, ctx) {
  const { store, app } = ctx;
  const ef = store.daten.einstellungen.einfach;
  const heute = heuteIso();
  const jahr = +heute.slice(0, 4);
  assistent = null;
  const kacheln = [];
  if (ef.kacheln.ergebnis) {
    const e = ergebnisse(store.daten, { ...zeitraum('jahrBisHeute', jahr, heute), modus: 'ist' });
    kacheln.push(h('section.e-kachel.breit',
      h('h2', `So steht es ${jahr} (bis heute)`),
      h('div.e-ergebnisse', store.bereicheSortiert().map(b => {
        const z = e.je[b.id] || { ergebnis: 0 };
        return h('div.e-ergebnis.' + (z.ergebnis >= 0 ? 'plus' : 'minus'),
          h('div.e-name', b.name), ampel(z.ergebnis),
          h('div.e-betrag', betrag(ausCent(z.ergebnis)) + ' €'),
          h('div.e-wort', z.ergebnis >= 0 ? 'im Plus' : 'im Minus'));
      })),
    ));
  }
  if (ef.kacheln.mietstatus && app.modulAktiv('mieter')) {
    const monat = heute.slice(0, 7);
    const ms = store.daten.mieter.filter(m => imVertrag(m, monat));
    const text = { gruen: 'bezahlt', gelb: 'teilweise bezahlt', rot: 'fehlt noch', offen: '–', keinSoll: 'kein Soll', keinVertrag: '–', leerstand: 'Leerstand' };
    kacheln.push(h('section.e-kachel',
      h('h2', `Mieten im ${MONATE[+monat.slice(5) - 1]}`),
      !ms.length ? h('p', 'Keine Mieter eingetragen.')
      : ms.every(m => sollImMonat(m, monat) === null) ? h('p', 'Für die Mieter ist noch keine Sollmiete hinterlegt. Das lässt sich in der vollen Ansicht unter „Mieter“ mit einem Klick nachholen.')
      : h('ul.e-liste', ms.map(m => {
        const z = mietampel(store.daten, m, jahr, { heute })[+monat.slice(5) - 1];
        return h('li', h('span.punkt.' + z.status), h('span', h('a', { href: `#/einfach/tabelle?bereich=${m.bereichId}&jahr=${monat.slice(0, 4)}&mieter=${m.id}`, title: 'In der Monatstabelle zeigen' }, m.name)), h('strong', text[z.status] + (z.status === 'gelb' ? `, es fehlen ${betrag(ausCent(z.rest))} €` : '')));
      }))));
  }
  if (ef.kacheln.anstehend && app.modulAktiv('zahlungen')) {
    const a = anstehend(store.daten, { heute });
    const liste = [...a.ueberfaellig, ...a.dieserMonat, ...a.naechsterMonat].slice(0, 8);
    kacheln.push(h('section.e-kachel',
      h('h2', 'Demnächst zu zahlen'),
      liste.length ? h('ul.e-liste', liste.map(b => h('li' + (b.datum < heute ? '.rot' : ''),
        h('span', datum(b.datum)), h('span', store.kostenart(b.kostenartId)?.name), h('strong', betrag(b.betrag) + ' €')))) : h('p', 'Nichts offen.'),
      a.ueberfaellig.length ? h('p.rot', `${a.ueberfaellig.length} Zahlung(en) sind überfällig.`) : null));
  }
  anhaengen(el,
    h('div.e-knoepfe',
      h('button.e-gross.ein', { type: 'button', onclick: () => { assistent = { art: 'ein', schritt: 1 }; ctx.navigiere('einfach/erfassen'); } }, h('span.e-sym', '＋'), 'Einnahme erfassen'),
      h('button.e-gross.aus', { type: 'button', onclick: () => { assistent = { art: 'aus', schritt: 1 }; ctx.navigiere('einfach/erfassen'); } }, h('span.e-sym', '－'), 'Ausgabe erfassen'),
      h('button.e-gross.druck', { type: 'button', onclick: () => ctx.drucke('uebersicht', { jahr, art: 'jahrBisHeute', modus: 'ist' }) }, h('span.e-sym', '🖨'), 'Übersicht drucken'),
    ),
    h('div.e-kacheln', kacheln),
    ef.kacheln.tabelle ? h('div.e-mitte', h('button.e-mittel', { type: 'button', onclick: () => ctx.navigiere('einfach/tabelle') }, '▦ Monatstabelle ansehen')) : null,
  );
}

// ---------- Geführte Eingabe ----------
function erfassen(el, ctx) {
  const { store } = ctx;
  if (!assistent) assistent = { art: 'aus', schritt: 1 };
  const a = assistent;
  const ein = a.art === 'ein';
  const weiter = felder => { Object.assign(a, felder); a.schritt++; ctx.app.zeigeSeite(); };
  const zurueck = () => { if (a.schritt <= 1) { assistent = null; ctx.navigiere('einfach'); } else { a.schritt--; ctx.app.zeigeSeite(); } };
  const kopf = h('div.e-schritte', [1, 2, 3, 4, 5].map(n => h('span' + (n === a.schritt ? '.aktiv' : n < a.schritt ? '.fertig' : ''), n)));
  const titel = t => h('h1.e-titel', (ein ? 'Einnahme' : 'Ausgabe') + ': ' + t);
  const fuss = h('div.e-fuss', h('button.e-mittel', { type: 'button', onclick: zurueck }, '← Zurück'), h('button.e-mittel', { type: 'button', onclick: () => { assistent = null; ctx.navigiere('einfach'); } }, 'Abbrechen'));

  if (a.schritt === 1) {
    anhaengen(el, kopf, titel('Für welchen Bereich?'),
      h('div.e-wahl', store.bereicheSortiert().map(b => h('button.e-wahlknopf', { type: 'button', onclick: () => weiter({ bereichId: b.id, kostenartId: null }) }, b.name, b.beschreibung ? h('small', b.beschreibung) : null))), fuss);
  } else if (a.schritt === 2) {
    const arten = ein ? ['einnahme'] : ['ausgabe', 'forderung'];
    const ks = store.kostenartenVon(a.bereichId).filter(k => arten.includes(store.gruppe(k.gruppeId)?.art));
    const suche = h('input.e-eingabe', { type: 'search', placeholder: 'Suchen …' });
    const liste = h('div.e-wahl.viele');
    const zeichne = () => {
      const q = suche.value.trim().toLowerCase();
      liste.replaceChildren(...ks.filter(k => !q || k.name.toLowerCase().includes(q)).map(k => {
        const g = store.gruppe(k.gruppeId);
        const label = g?.id === 'miete' ? `Miete von ${k.name}` : g?.art === 'forderung' ? `${k.name} (verliehen)` : k.name;
        return h('button.e-wahlknopf', { type: 'button', onclick: () => weiter({ kostenartId: k.id }) }, label);
      }));
      if (!liste.children.length) liste.append(h('p', 'Nichts gefunden. Bitte anders suchen oder nachfragen.'));
    };
    suche.addEventListener('input', zeichne);
    zeichne();
    anhaengen(el, kopf, titel('Wofür?'), ks.length > 10 ? suche : null, liste, fuss);
    if (ks.length > 10) setTimeout(() => suche.focus(), 30);
  } else if (a.schritt === 3) {
    const feld = h('input.e-eingabe.e-betrag', { type: 'text', inputmode: 'decimal', placeholder: '0,00', value: a.betrag ? betrag(a.betrag) : '' });
    const tag = h('input.e-eingabe', { type: 'date', value: a.datum || heuteIso() });
    const ok = () => {
      const v = parseBetrag(feld.value);
      if (v === null || v <= 0) { meldung('Bitte einen Betrag eingeben, z. B. 25,50', { art: 'fehler' }); feld.focus(); return; }
      weiter({ betrag: v, datum: tag.value || heuteIso() });
    };
    feld.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    anhaengen(el, kopf, titel('Wie viel Euro?'),
      h('div.e-form', h('label', 'Betrag in Euro', h('div.e-euro', feld, h('span', '€'))), h('label', 'Datum', tag),
        h('button.e-gross.weiter', { type: 'button', onclick: ok }, 'Weiter →')), fuss);
    setTimeout(() => feld.focus(), 30);
  } else if (a.schritt === 4) {
    const konten = store.daten.konten.filter(k => !k.aufgeloest);
    const bar = konten.filter(k => k.typ === 'bar'), bank = konten.filter(k => k.typ !== 'bar');
    anhaengen(el, kopf, titel(ein ? 'Wie kam das Geld?' : 'Wie wurde bezahlt?'),
      h('div.e-wahl',
        bar.map(k => h('button.e-wahlknopf.bar', { type: 'button', onclick: () => weiter({ kontoId: k.id }) }, '💶 Bar', h('small', ein ? 'Geld in die Kasse' : 'aus der Kasse'))),
        bank.map(k => h('button.e-wahlknopf', { type: 'button', onclick: () => weiter({ kontoId: k.id }) }, '🏦 ' + k.name, h('small', 'Überweisung / Karte')))),
      fuss);
  } else if (a.schritt === 5) {
    const k = store.kostenart(a.kostenartId);
    const notiz = h('input.e-eingabe', { type: 'text', placeholder: 'Notiz (freiwillig)', value: a.notiz || '' });
    const speichern = () => {
      legeBuchungAn(store, { datum: a.datum, kostenartId: a.kostenartId, betrag: a.betrag, kontoId: a.kontoId, status: 'bezahlt', kommentar: notiz.value }, `${ein ? 'Einnahme' : 'Ausgabe'} erfasst: ${k?.name}`);
      a.schritt = 6; ctx.app.zeigeSeite();
    };
    anhaengen(el, kopf, titel('Bitte prüfen'),
      h('div.e-pruefen',
        h('p.e-satz', h('strong', betrag(a.betrag) + ' €'), ein ? ' erhalten für ' : ' bezahlt für ', h('strong', k?.name), ` (${store.bereich(a.bereichId)?.name})`),
        h('p.e-satz', 'am ', h('strong', datum(a.datum)), ', ', h('strong', store.konto(a.kontoId)?.typ === 'bar' ? 'bar' : 'über ' + store.konto(a.kontoId)?.name)),
        notiz,
        h('button.e-gross.weiter', { type: 'button', onclick: speichern }, '✓ Speichern')),
      fuss);
  } else {
    anhaengen(el,
      h('div.e-fertig', h('div.e-haken', '✓'), h('h1.e-titel', 'Gespeichert'),
        h('div.e-knoepfe',
          h('button.e-gross.' + a.art, { type: 'button', onclick: () => { assistent = { art: a.art, schritt: 1 }; ctx.app.zeigeSeite(); } }, ein ? 'Noch eine Einnahme' : 'Noch eine Ausgabe'),
          h('button.e-gross', { type: 'button', onclick: () => { assistent = null; ctx.navigiere('einfach'); } }, 'Zur Startseite')),
        h('button.e-mittel', { type: 'button', onclick: () => { ctx.store.rueckgaengig(); meldung('Die letzte Eingabe wurde zurückgenommen.'); assistent = null; ctx.navigiere('einfach'); } }, '↶ Doch nicht – zurücknehmen')));
  }
}

// ---------- Monatstabelle (nur lesen) ----------
function tabelle(el, ctx, params) {
  const { store } = ctx;
  const bereiche = store.bereicheSortiert();
  const bereichId = params.bereich && store.bereich(params.bereich) ? params.bereich : bereiche[0]?.id;
  const jahr = +(params.jahr || new Date().getFullYear());
  const m = matrix(store.daten, bereichId, jahr, { modus: 'prognose' });
  if (params.mieter) setTimeout(() => document.querySelector('[data-mieter-ziel]')?.scrollIntoView({ block: 'center' }), 60);
  anhaengen(el,
    h('div.e-fuss.oben', h('button.e-mittel', { type: 'button', onclick: () => ctx.navigiere('einfach') }, '← Zur Startseite'),
      h('button.e-mittel', { type: 'button', onclick: () => ctx.navigiere('einfach/tabelle', { bereich: bereichId, jahr: jahr - 1 }) }, '◀ ' + (jahr - 1)),
      h('strong.e-jahr', jahr),
      h('button.e-mittel', { type: 'button', onclick: () => ctx.navigiere('einfach/tabelle', { bereich: bereichId, jahr: jahr + 1 }) }, (jahr + 1) + ' ▶')),
    h('div.e-wahl.reihe', bereiche.map(b => h('button.e-wahlknopf' + (b.id === bereichId ? '.aktiv' : ''), { type: 'button', onclick: () => ctx.navigiere('einfach/tabelle', { bereich: b.id, jahr }) }, b.name))),
    h('div.tabelle-scroll.e-tabelle', matrixTabelle(ctx, m, { bereichId, jahr, heute: heuteIso(), interaktiv: false, mieterId: params.mieter || null })),
    h('p', 'Grau und schräg = geplant, noch nicht bezahlt.'),
  );
}

// ---------- Wechsel der Ansicht ----------
export async function zurVollenAnsicht(ctx) {
  const ef = ctx.store.daten.einstellungen.einfach;
  if (ef.pinAktiv && ef.pinHash) {
    const feld = h('input.e-eingabe.pin', { type: 'password', inputmode: 'numeric', maxlength: 4, autocomplete: 'off', placeholder: '••••' });
    const w = await dialog({ titel: 'PIN eingeben', inhalt: h('div', h('p', 'Für die volle Ansicht bitte die 4-stellige PIN eingeben.'), feld),
      knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'OK', wert: () => feld.value, art: 'primaer' }] });
    if (w === null) return false;
    if (!(await pinGueltig(w, ef.pinHash))) { meldung('Falsche PIN.', { art: 'fehler' }); return false; }
  }
  ctx.app.setzeModus('voll');
  return true;
}

export async function pinDialog(ctx) {
  const a = h('input', { type: 'password', inputmode: 'numeric', maxlength: 4, placeholder: 'neue PIN' });
  const b = h('input', { type: 'password', inputmode: 'numeric', maxlength: 4, placeholder: 'wiederholen' });
  const w = await dialog({ titel: 'PIN festlegen', inhalt: h('div.formular', h('p', 'Vier Ziffern. Ein leichter Schutz, damit in der einfachen Ansicht nichts aus Versehen verstellt wird.'), h('label', 'Neue PIN', a), h('label', 'Wiederholen', b)),
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', wert: true, art: 'primaer', pruefe: () => {
      if (!pinFormat(a.value)) { meldung('Die PIN muss aus genau 4 Ziffern bestehen.', { art: 'fehler' }); return false; }
      if (a.value !== b.value) { meldung('Die beiden Eingaben stimmen nicht überein.', { art: 'fehler' }); return false; }
      return true;
    } }] });
  if (!w) return;
  const hash = await pinHash(a.value);
  ctx.store.aendere('PIN geändert', d => { d.einstellungen.einfach.pinHash = hash; d.einstellungen.einfach.pinAktiv = true; }, { verlauf: true });
  meldung('PIN gespeichert. Sie gilt auf allen Geräten nach der nächsten Sicherung.', { art: 'ok' });
}

export default {
  id: 'einfach',
  titel: 'Einfache Ansicht',
  beschreibung: 'Große Kacheln und geführte Eingabe, Wechsel in die volle Ansicht mit PIN.',
  reihenfolge: 5,
  zurVollenAnsicht,
  seiten: [
    { pfad: 'einfach', titel: 'Einfache Ansicht', menue: false, render: start },
    { pfad: 'einfach/erfassen', titel: 'Erfassen', menue: false, render: erfassen },
    { pfad: 'einfach/tabelle', titel: 'Monatstabelle', menue: false, render: tabelle },
  ],
};

