// Zentraler Datenspeicher: hält die Daten, protokolliert Änderungen,
// bietet Rückgängig/Wiederholen und speichert lokal zwischen.
import { leereDaten, migriere } from './model.js';

const LOKAL_SCHLUESSEL = 'hv.daten.v1';
const LOKAL_META = 'hv.sync.v1';
const MAX_RUECKGAENGIG = 40;

export class Store {
  constructor({ speicher = globalThis.localStorage } = {}) {
    this.speicher = speicher;
    this.daten = leereDaten();
    this.rueck = [];   // [{label, vorher}]
    this.vor = [];
    this.hoerer = new Set();
    this.nachbearbeiter = []; // fn(daten) nach jeder Änderung, z. B. Mietzahlungen aufteilen
    this.sync = { basisRevision: null, driveGeaendert: null, ungesichert: 0, letzteSicherung: null, letzteVersion: null };
  }

  /** Änderungen abonnieren: fn(grund) */
  abonniere(fn) { this.hoerer.add(fn); return () => this.hoerer.delete(fn); }
  melde(grund) { for (const fn of this.hoerer) { try { fn(grund); } catch (e) { console.error(e); } } }

  /** Lädt den lokalen Zwischenspeicher, falls vorhanden */
  ladeLokal() {
    try {
      const roh = this.speicher?.getItem(LOKAL_SCHLUESSEL);
      const meta = this.speicher?.getItem(LOKAL_META);
      if (meta) this.sync = { ...this.sync, ...JSON.parse(meta) };
      if (roh) { this.daten = migriere(JSON.parse(roh)); return true; }
    } catch (e) { console.error('Lokaler Zwischenspeicher unlesbar', e); }
    return false;
  }

  speichereLokal() {
    try {
      this.speicher?.setItem(LOKAL_SCHLUESSEL, JSON.stringify(this.daten));
      this.speicher?.setItem(LOKAL_META, JSON.stringify(this.sync));
    } catch (e) {
      console.error('Lokales Speichern fehlgeschlagen', e);
      this.melde('lokalFehler');
    }
  }

  /**
   * Führt eine Änderung aus. fn bekommt die Daten zum direkten Bearbeiten.
   * label erscheint bei „Rückgängig“ und im Änderungsverlauf.
   */
  aendere(label, fn, { verlauf = true } = {}) {
    const vorher = JSON.stringify(this.daten);
    let ergebnis;
    try {
      ergebnis = fn(this.daten);
      for (const f of this.nachbearbeiter) f(this.daten);
    } catch (e) {
      this.daten = JSON.parse(vorher);
      throw e;
    }
    if (JSON.stringify(this.daten) === vorher) return ergebnis;
    this.rueck.push({ label, vorher });
    if (this.rueck.length > MAX_RUECKGAENGIG) this.rueck.shift();
    this.vor = [];
    if (verlauf && this.daten.einstellungen.aenderungsverlauf) {
      this.daten.aenderungen.push({ zeit: new Date().toISOString(), text: label });
      if (this.daten.aenderungen.length > 1000) this.daten.aenderungen.splice(0, this.daten.aenderungen.length - 1000);
    }
    this.nachAenderung('aenderung');
    return ergebnis;
  }

  nachAenderung(grund) {
    this.sync.ungesichert++;
    this.speichereLokal();
    this.melde(grund);
  }

  kannRueckgaengig() { return this.rueck.length > 0; }
  kannWiederholen() { return this.vor.length > 0; }
  naechstesRueckgaengig() { return this.rueck.at(-1)?.label; }
  naechstesWiederholen() { return this.vor.at(-1)?.label; }

  rueckgaengig() {
    const s = this.rueck.pop();
    if (!s) return null;
    this.vor.push({ label: s.label, vorher: JSON.stringify(this.daten) });
    this.daten = JSON.parse(s.vorher);
    this.nachAenderung('rueckgaengig');
    return s.label;
  }

  wiederholen() {
    const s = this.vor.pop();
    if (!s) return null;
    this.rueck.push({ label: s.label, vorher: JSON.stringify(this.daten) });
    this.daten = JSON.parse(s.vorher);
    this.nachAenderung('wiederholen');
    return s.label;
  }

  /** Ersetzt alle Daten (z. B. nach Laden aus Drive). Leert Rückgängig nicht – Ersetzen ist rückgängig machbar. */
  ersetze(neu, { label = 'Daten ersetzt', alsAenderung = true, sync = null } = {}) {
    const daten = migriere(neu);
    if (alsAenderung) {
      this.rueck.push({ label, vorher: JSON.stringify(this.daten) });
      if (this.rueck.length > MAX_RUECKGAENGIG) this.rueck.shift();
      this.vor = [];
    }
    this.daten = daten;
    if (sync) this.sync = { ...this.sync, ...sync };
    this.speichereLokal();
    this.melde('ersetzt');
  }

  setzeSync(teil) {
    this.sync = { ...this.sync, ...teil };
    this.speichereLokal();
    this.melde('sync');
  }

  // Bequeme Abfragen
  bereich(id) { return this.daten.bereiche.find(b => b.id === id); }
  kostenart(id) { return this.daten.kostenarten.find(k => k.id === id); }
  gruppe(id) { return this.daten.gruppen.find(g => g.id === id); }
  konto(id) { return this.daten.konten.find(k => k.id === id); }
  person(id) { return this.daten.personen.find(p => p.id === id); }
  mieter(id) { return this.daten.mieter.find(m => m.id === id); }
  bereicheSortiert() { return [...this.daten.bereiche].sort((a, b) => a.sort - b.sort); }
  gruppenSortiert() { return [...this.daten.gruppen].sort((a, b) => a.sort - b.sort); }
  kostenartenVon(bereichId, { mitAusgeblendeten = false } = {}) {
    const gs = new Map(this.daten.gruppen.map(g => [g.id, g.sort]));
    return this.daten.kostenarten
      .filter(k => k.bereichId === bereichId && (mitAusgeblendeten || !k.ausgeblendet))
      .sort((a, b) => (gs.get(a.gruppeId) ?? 0) - (gs.get(b.gruppeId) ?? 0) || a.sort - b.sort);
  }
  jahre() {
    const s = new Set(this.daten.buchungen.map(b => +b.datum.slice(0, 4)));
    s.add(new Date().getFullYear());
    return [...s].sort((a, b) => a - b);
  }
}
