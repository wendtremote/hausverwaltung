// App-Kern: lädt Module, baut Navigation, steuert Seiten, Speicherung und Druck.
import { Store } from './store.js';
import { Sync } from './sync.js';
import { GoogleDriveBackend } from './drive.js';
import * as format from './format.js';
import * as calc from './calc.js';
import * as model from './model.js';
import * as ui from './ui.js';
import { MODULE } from '../modules/module.js';

const { h } = ui;
const CLIENT_ID_KEY = 'hv.google.clientId';

class App {
  constructor() {
    this.store = new Store();
    this.module = [];
    this.seiten = new Map();
    this.berichte = new Map();
    this.aktuell = null;
    this.ctx = {
      store: this.store, ui, format, calc, model,
      app: this,
      navigiere: (pfad, params) => this.navigiere(pfad, params),
      drucke: (b, opt) => this.drucke(b, opt),
      berichte: () => [...this.berichte.values()].filter(b => this.modulAktiv(b.modulId)),
      kacheln: () => this.module.filter(m => this.modulAktiv(m.id)).flatMap(m => (m.kacheln || []).map(k => ({ ...k, modulId: m.id })))
        .sort((a, b) => (a.reihenfolge ?? 50) - (b.reihenfolge ?? 50)),
      parameter: () => this.leseHash().params,
      setzeParameter: p => this.setzeParameter(p),
      // Hinweise aller aktiven Module für die Startseite: [{text, art: 'rot'|'gelb'|'info', link}]
      hinweise: () => this.module.filter(m => this.modulAktiv(m.id) && m.hinweise).flatMap(m => { try { return m.hinweise(this.ctx) || []; } catch (e) { console.error(e); return []; } }),
      modus: () => this.modus,
    };
    this.modus = 'voll';
  }

  async start() {
    this.store.ladeLokal();
    for (const pfad of MODULE) {
      try {
        const m = (await import(pfad)).default;
        this.registriere(m);
      } catch (e) {
        console.error('Modul konnte nicht geladen werden:', pfad, e);
        ui.meldung('Modul nicht geladen: ' + pfad, { art: 'fehler', dauer: 8000 });
      }
    }
    this.module.sort((a, b) => (a.reihenfolge ?? 50) - (b.reihenfolge ?? 50));
    this.modus = this.seiten.has('einfach') ? leseStartModus() : 'voll';
    for (const m of this.module) m.init?.(this.ctx);
    this.baueRahmen();
    this.richteSyncEin();
    let zeitgeber;
    this.store.abonniere(grund => {
      this.zeigeStatus();
      if (grund === 'sync') return;
      clearTimeout(zeitgeber);
      zeitgeber = setTimeout(() => this.zeigeSeite({ scrollBehalten: true }), 0);
    });
    addEventListener('hashchange', () => this.zeigeSeite());
    addEventListener('keydown', e => this.tasten(e));
    addEventListener('beforeunload', e => {
      if (this.store.sync.ungesichert > 0 && this.sync?.verbunden) { e.preventDefault(); e.returnValue = ''; }
    });
    this.zeigeSeite();
    this.zeigeStatus();
    if (this.sync.verbunden) this.verbindeDrive({ stumm: true });
  }

  registriere(m) {
    if (!m?.id) throw new Error('Modul ohne id');
    this.module.push(m);
    for (const s of m.seiten || []) this.seiten.set(s.pfad, { ...s, modulId: m.id });
    for (const b of m.berichte || []) this.berichte.set(b.id, { ...b, modulId: m.id });
  }

  modulAktiv(id) {
    const m = this.module.find(x => x.id === id);
    if (!m) return false;
    if (m.abschaltbar === false) return true;
    return this.store.daten.einstellungen.module[id] !== false;
  }

  baueRahmen() {
    const root = document.getElementById('app');
    ui.leere(root);
    this.nav = h('nav.hauptmenue', { 'aria-label': 'Hauptmenü' });
    this.status = h('div.status');
    this.knopfRueck = h('button.symbol', { type: 'button', title: 'Rückgängig (Strg+Z)', onclick: () => this.rueckgaengig() }, '↶');
    this.knopfVor = h('button.symbol', { type: 'button', title: 'Wiederholen (Strg+Y)', onclick: () => this.wiederholen() }, '↷');
    this.knopfSichern = h('button.primaer.klein', { type: 'button', onclick: () => this.jetztSichern() }, 'Jetzt sichern');
    this.knopfModus = h('button.klein.modus', { type: 'button', onclick: () => this.wechsleModus() });
    const thema = () => document.documentElement.dataset.thema || 'dunkel';
    const themaText = () => (thema() === 'dunkel' ? '☀' : '🌙');
    this.knopfThema = h('button.klein.modus.thema', { type: 'button', title: 'Hell / Dunkel umschalten', onclick: () => {
      const neu = thema() === 'dunkel' ? 'hell' : 'dunkel';
      document.documentElement.dataset.thema = neu;
      try { localStorage.setItem('hv.thema', neu); } catch { /* egal */ }
      this.knopfThema.textContent = themaText();
    } }, themaText());
    root.append(
      h('header.kopf',
        h('a.marke', { href: '#/' }, h('span.logo', '🏠'), h('span', 'Hausverwaltung')),
        this.nav,
        h('div.kopf-rechts', this.knopfRueck, this.knopfVor, this.status, this.knopfSichern, this.knopfThema, this.knopfModus),
      ),
      this.main = h('main#seite'),
    );
    if (!document.getElementById('druckbereich')) document.body.appendChild(h('div#druckbereich'));
    this.baueMenue();
    this.zeigeModus();
  }

  // ---------- Einfache / volle Ansicht ----------
  zeigeModus() {
    const einfach = this.modus === 'einfach';
    document.body.classList.toggle('einfach', einfach);
    if (this.knopfModus) {
      this.knopfModus.hidden = !this.seiten.has('einfach') || !this.modulAktiv('einfach');
      this.knopfModus.textContent = einfach ? '⚙ Volle Ansicht' : '◉ Einfache Ansicht';
      this.knopfModus.title = einfach ? 'In die volle Ansicht wechseln (PIN)' : 'Große, einfache Ansicht';
    }
  }

  setzeModus(m) {
    this.modus = m;
    try { localStorage.setItem('hv.modus', m); } catch { /* egal */ }
    this.zeigeModus();
    this.navigiere(m === 'einfach' ? 'einfach' : '');
    this.zeigeSeite();
  }

  async wechsleModus() {
    if (this.modus === 'einfach') {
      const mod = this.module.find(x => x.id === 'einfach');
      if (mod?.zurVollenAnsicht) await mod.zurVollenAnsicht(this.ctx); else this.setzeModus('voll');
    } else this.setzeModus('einfach');
  }

  baueMenue() {
    ui.leere(this.nav);
    const eintraege = [...this.seiten.values()].filter(s => s.menue !== false && this.modulAktiv(s.modulId))
      .sort((a, b) => (a.reihenfolge ?? 50) - (b.reihenfolge ?? 50));
    // Seiten mit menue: 'mehr' landen im Menü „Mehr“, damit die Leiste übersichtlich bleibt
    const haupt = eintraege.filter(s => s.menue !== 'mehr'), mehr = eintraege.filter(s => s.menue === 'mehr');
    for (const s of haupt) {
      this.nav.appendChild(h('a', { href: '#/' + s.pfad, dataset: { pfad: s.pfad } }, s.symbol ? h('span.sym', s.symbol) : null, s.titel));
    }
    if (mehr.length) {
      const knopf = h('a.mehr', { href: '#', dataset: { mehr: mehr.map(s => s.pfad).join('|') }, onclick: ev => {
        ev.preventDefault();
        const r = knopf.getBoundingClientRect();
        ui.kontextmenue({ preventDefault() {}, clientX: r.left, clientY: r.bottom + 4 }, mehr.map(s => ({ text: (s.symbol ? s.symbol + '  ' : '') + s.titel, fn: () => this.navigiere(s.pfad) })));
      } }, h('span.sym', '⋯'), 'Mehr');
      this.nav.appendChild(knopf);
    }
  }

  leseHash() {
    const roh = location.hash.replace(/^#\/?/, '');
    const [pfad, query] = roh.split('?');
    const params = Object.fromEntries(new URLSearchParams(query || ''));
    return { pfad: pfad || '', params };
  }

  navigiere(pfad, params = {}) {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    location.hash = '#/' + pfad + (q ? '?' + q : '');
  }

  setzeParameter(p) {
    const { pfad, params } = this.leseHash();
    const neu = { ...params, ...p };
    const q = new URLSearchParams(Object.entries(neu).filter(([, v]) => v !== '' && v != null)).toString();
    history.replaceState(null, '', '#/' + pfad + (q ? '?' + q : ''));
  }

  zeigeSeite({ scrollBehalten = false } = {}) {
    this.raeumeDruckAuf();
    const { pfad, params } = this.leseHash();
    let seite = this.seiten.get(pfad);
    if (this.modus === 'einfach' && this.modulAktiv('einfach') && !pfad.startsWith('einfach')) seite = this.seiten.get('einfach');
    if (this.modus !== 'einfach' && pfad.startsWith('einfach')) seite = this.seiten.get('');
    if (!seite || !this.modulAktiv(seite.modulId)) seite = this.seiten.get('');
    const scroll = scrollBehalten ? [scrollX, scrollY] : null;
    const fokusId = scrollBehalten ? document.activeElement?.dataset?.fokus : null;
    this.aktuell = seite;
    for (const a of this.nav.querySelectorAll('a')) a.classList.toggle('aktiv', a.dataset.mehr ? a.dataset.mehr.split('|').includes(seite?.pfad) : a.dataset.pfad === seite?.pfad);
    ui.leere(this.main);
    if (!seite) { this.main.append(h('p', 'Keine Seite gefunden.')); return; }
    document.title = (seite.titel ? seite.titel + ' – ' : '') + 'Hausverwaltung';
    try {
      seite.render(this.main, this.ctx, params);
    } catch (e) {
      console.error(e);
      this.main.append(h('div.fehlerbox', 'Fehler beim Anzeigen: ' + e.message));
    }
    if (scroll) scrollTo(...scroll); else scrollTo(0, 0);
    if (fokusId) this.main.querySelector(`[data-fokus="${fokusId}"]`)?.focus();
  }

  tasten(e) {
    const imFeld = e.target.closest?.('input,textarea,select,[contenteditable]');
    if ((e.ctrlKey || e.metaKey) && !imFeld) {
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); this.rueckgaengig(); }
      else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); this.wiederholen(); }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.jetztSichern(); }
  }

  rueckgaengig() {
    const l = this.store.rueckgaengig();
    if (l) ui.meldung('Rückgängig: ' + l, { aktion: { text: 'Wiederholen', fn: () => this.wiederholen() } });
  }
  wiederholen() {
    const l = this.store.wiederholen();
    if (l) ui.meldung('Wiederholt: ' + l);
  }

  // ---------- Speicherung ----------
  get clientId() { try { return localStorage.getItem(CLIENT_ID_KEY) || globalThis.HV_CONFIG?.googleClientId || ''; } catch { return ''; } }
  set clientId(v) { try { localStorage.setItem(CLIENT_ID_KEY, v); } catch { /* egal */ } this.richteSyncEin(); }

  richteSyncEin() {
    this.sync?.stoppeAuto();
    this.backend = new GoogleDriveBackend(this.clientId);
    this.sync = new Sync(this.store, this.backend, { konflikt: info => this.konfliktDialog(info) });
    this.ctx.sync = this.sync;
    this.sync.starteAuto(e => this.syncFehler(e));
  }

  async verbindeDrive({ stumm = false } = {}) {
    try {
      if (!this.backend.angemeldet) await this.backend.anmelden({ stumm });
      this.zeigeStatus('Verbinde …');
      const r = await this.sync.beimStart();
      if (r.aktion === 'geladen') ui.meldung('Neuester Stand aus Google Drive geladen.', { art: 'ok' });
      if (r.aktion === 'keineDatei') {
        ui.meldung('Verbunden. In Google Drive liegt noch keine Datei – sie wird jetzt angelegt.');
        await this.sync.sichere({ manuell: true });
      }
      if (r.aktion === 'lokalNeuer' && this.store.daten.einstellungen.autoSicherungMinuten) await this.sync.sichere();
      this.sync.starteAuto(e => this.syncFehler(e));
    } catch (e) {
      if (!stumm) this.syncFehler(e);
    }
    this.zeigeStatus();
  }

  async jetztSichern() {
    if (!this.backend.angemeldet) return this.verbindeDrive();
    try {
      this.zeigeStatus('Sichere …');
      const r = await this.sync.sichere({ manuell: true });
      if (r.aktion === 'gesichert') ui.meldung('In Google Drive gesichert.', { art: 'ok' });
    } catch (e) { this.syncFehler(e); }
    this.zeigeStatus();
  }

  syncFehler(e) {
    console.error(e);
    ui.meldung(e.message || String(e), { art: 'fehler', dauer: 8000, aktion: e.code === 'auth' ? { text: 'Neu verbinden', fn: () => this.verbindeDrive() } : undefined });
    this.zeigeStatus();
  }

  async konfliktDialog({ drive, lokal }) {
    return ui.dialog({
      titel: 'Achtung: Google Drive hat einen neueren Stand',
      inhalt: h('div',
        h('p', 'Die Datei in Google Drive wurde seit dem letzten Laden auf diesem Gerät geändert' +
          ([drive.geraet && `von „${drive.geraet}“`, drive.geaendert && `am ${format.zeitstempel(drive.geaendert)}`].filter(Boolean).join(' ').replace(/^(.)/, ' (zuletzt $1') + (drive.geraet || drive.geaendert ? ')' : '')) + '.'),
        h('p', `Auf diesem Gerät gibt es ${lokal.ungesichert} ungesicherte Änderung(en).`),
        h('p.hinweis', 'Egal wie Sie sich entscheiden: Der jeweils andere Stand wird vorher im Versionsverlauf abgelegt und kann wiederhergestellt werden.'),
      ),
      knoepfe: [
        { text: 'Abbrechen', wert: 'abbrechen' },
        { text: 'Meinen Stand behalten', wert: 'lokal' },
        { text: 'Drive-Stand laden', wert: 'drive', art: 'primaer' },
      ],
    }).then(w => w || 'abbrechen');
  }

  zeigeStatus(text) {
    if (!this.status) return;
    this.knopfRueck.disabled = !this.store.kannRueckgaengig();
    this.knopfVor.disabled = !this.store.kannWiederholen();
    this.knopfRueck.title = this.store.kannRueckgaengig() ? `Rückgängig: ${this.store.naechstesRueckgaengig()} (Strg+Z)` : 'Nichts rückgängig zu machen';
    this.knopfVor.title = this.store.kannWiederholen() ? `Wiederholen: ${this.store.naechstesWiederholen()} (Strg+Y)` : 'Nichts zu wiederholen';
    const s = this.store.sync;
    const verbunden = this.backend?.angemeldet;
    let t, art;
    if (text) { t = text; art = 'laeuft'; }
    else if (!verbunden) { t = s.ungesichert ? `Nicht mit Drive verbunden · ${s.ungesichert} ungesichert` : 'Nicht mit Drive verbunden'; art = 'warn'; }
    else if (s.ungesichert) { t = `${s.ungesichert} ungesicherte Änderung${s.ungesichert === 1 ? '' : 'en'}`; art = 'warn'; }
    else { t = s.letzteSicherung ? 'Gesichert ' + format.zeitstempel(s.letzteSicherung).split(', ')[1] : 'Gesichert'; art = 'ok'; }
    this.status.className = 'status ' + art;
    this.status.textContent = t;
    this.status.title = s.letzteSicherung ? 'Letzte Sicherung: ' + format.zeitstempel(s.letzteSicherung) : '';
    this.knopfSichern.textContent = verbunden ? 'Jetzt sichern' : 'Mit Drive verbinden';
  }

  // ---------- Druck ----------
  /**
   * Druckt einen Bericht im A4-Format.
   * b: Bericht-ID oder {titel, format: 'hoch'|'quer', render(el, ctx, opt)}
   */
  drucke(b, opt = {}) {
    const bericht = typeof b === 'string' ? this.berichte.get(b) : b;
    if (!bericht) return ui.meldung('Bericht nicht gefunden', { art: 'fehler' });
    const bereich = document.getElementById('druckbereich');
    ui.leere(bereich);
    const format_ = opt.format || bericht.format || 'hoch';
    const titel = typeof bericht.titel === 'function' ? bericht.titel(this.ctx, opt) : bericht.titel;
    const seite = h('div.druckseite',
      h('div.druckkopf', h('div.druck-titel', titel), h('div.druck-datum', 'Stand: ' + format.zeitstempel(new Date().toISOString()))),
      h('div.druckinhalt'),
    );
    bericht.render(seite.querySelector('.druckinhalt'), this.ctx, opt);
    bereich.appendChild(seite);
    let stil = document.getElementById('druckformat');
    if (!stil) { stil = h('style#druckformat'); document.head.appendChild(stil); }
    stil.textContent = `@page { size: A4 ${format_ === 'quer' ? 'landscape' : 'portrait'}; margin: 12mm 10mm 14mm 10mm; }`;
    document.body.classList.remove('druck-hoch', 'druck-quer');
    document.body.classList.add('druckmodus', 'druck-' + format_);
    // Aufgeräumt wird erst beim nächsten Seitenwechsel – manche Browser (z. B. iPad)
    // melden "afterprint", bevor sie wirklich gedruckt haben.
    setTimeout(() => window.print(), 50);
  }

  raeumeDruckAuf() {
    if (!document.body.classList.contains('druckmodus')) return;
    document.body.classList.remove('druckmodus', 'druck-hoch', 'druck-quer');
    ui.leere(document.getElementById('druckbereich'));
  }
}

function leseStartModus() {
  try {
    if (localStorage.getItem('hv.start') === 'einfach') return 'einfach';
    return localStorage.getItem('hv.modus') === 'einfach' ? 'einfach' : 'voll';
  } catch { return 'voll'; }
}

export const app = new App();
globalThis.hvApp = app;
app.start().catch(e => {
  console.error(e);
  document.getElementById('app').textContent = 'Die App konnte nicht starten: ' + e.message;
});
