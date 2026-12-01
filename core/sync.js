// Abgleich zwischen lokalem Stand und einem Speicher-Backend (Google Drive).
// Die Logik ist vom Backend getrennt und wird mit einem Speicher-Backend im Test geprüft.
import { APP_VERSION } from './model.js';

export function geraeteName() {
  const ua = globalThis.navigator?.userAgent ?? 'unbekannt';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Gerät';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' / ');
}

export class Sync {
  /**
   * @param {import('./store.js').Store} store
   * @param backend Objekt mit holeMeta, lade, speichere, legeVersionAn, listeVersionen, ladeVersion, loescheVersion
   * @param konflikt async ({drive, lokal}) => 'drive' | 'lokal' | 'abbrechen'
   */
  constructor(store, backend, { konflikt, jetzt = () => new Date() } = {}) {
    this.store = store;
    this.backend = backend;
    this.konflikt = konflikt ?? (async () => 'abbrechen');
    this.jetzt = jetzt;
    this.laeuft = false;
    this.timer = null;
  }

  get verbunden() { return !!this.backend?.angemeldet; }

  /** Beim Öffnen: neuesten Stand aus Drive holen, bei Bedarf Konflikt melden. */
  async beimStart() {
    const meta = await this.backend.holeMeta();
    const sync = this.store.sync;
    if (!meta) {
      // Noch keine Datei in Drive: lokalen Stand bei nächster Sicherung hochladen
      return { aktion: 'keineDatei' };
    }
    const lokalHatAenderungen = sync.ungesichert > 0;
    if (meta.revision === sync.basisRevision) {
      return { aktion: lokalHatAenderungen ? 'lokalNeuer' : 'aktuell' };
    }
    if (!lokalHatAenderungen) {
      await this.ladeAusDrive(meta);
      return { aktion: 'geladen', meta };
    }
    return this.loeseKonflikt(meta);
  }

  async ladeAusDrive(meta) {
    const { daten } = await this.backend.lade();
    this.store.ersetze(daten, {
      label: 'Stand aus Google Drive geladen',
      sync: { basisRevision: meta.revision, driveGeaendert: meta.geaendert, ungesichert: 0 },
    });
  }

  async loeseKonflikt(meta) {
    const wahl = await this.konflikt({
      drive: meta,
      lokal: { ungesichert: this.store.sync.ungesichert, basisRevision: this.store.sync.basisRevision },
    });
    if (wahl === 'drive') {
      // Lokalen Stand zur Sicherheit als Version ablegen
      await this.backend.legeVersionAn(this.store.daten, { grund: 'Lokaler Stand vor Konflikt' });
      await this.ladeAusDrive(meta);
      return { aktion: 'driveUebernommen', meta };
    }
    if (wahl === 'lokal') {
      const { daten } = await this.backend.lade();
      await this.backend.legeVersionAn(daten, { grund: 'Drive-Stand vor Überschreiben' });
      await this.sichere({ manuell: true, erzwingen: true });
      return { aktion: 'lokalGesichert' };
    }
    return { aktion: 'abgebrochen' };
  }

  /** Sichert nach Drive. manuell=true legt immer eine Version an. */
  async sichere({ manuell = false, erzwingen = false } = {}) {
    if (this.laeuft) return { aktion: 'laeuftSchon' };
    this.laeuft = true;
    try {
      const meta = await this.backend.holeMeta();
      const basis = this.store.sync.basisRevision;
      if (meta && !erzwingen && meta.revision !== basis) {
        this.laeuft = false;
        return await this.loeseKonflikt(meta);
      }
      const jetzt = this.jetzt();
      const neueRevision = (meta?.revision ?? 0) + 1;
      const zaehlerVorher = this.store.sync.ungesichert;
      const daten = structuredClone(this.store.daten);
      daten.meta = { ...daten.meta, revision: neueRevision, gespeichertAm: jetzt.toISOString(), geraet: geraeteName(), appVersion: APP_VERSION };
      const neu = await this.backend.speichere(daten, { revision: neueRevision });
      // Revision auch im laufenden Stand vermerken (ohne neue Änderung auszulösen)
      this.store.daten.meta = daten.meta;
      const sync = {
        basisRevision: neueRevision,
        driveGeaendert: neu?.geaendert ?? jetzt.toISOString(),
        ungesichert: Math.max(0, this.store.sync.ungesichert - zaehlerVorher),
        letzteSicherung: jetzt.toISOString(),
      };
      const abstand = (this.store.daten.einstellungen.versionAbstandMinuten ?? 60) * 60000;
      const letzte = this.store.sync.letzteVersion ? new Date(this.store.sync.letzteVersion).getTime() : 0;
      if (manuell || jetzt.getTime() - letzte >= abstand) {
        await this.backend.legeVersionAn(daten, { grund: manuell ? 'Manuelle Sicherung' : 'Automatische Sicherung' });
        sync.letzteVersion = jetzt.toISOString();
        await this.raeumeVersionenAuf();
      }
      this.store.setzeSync(sync);
      return { aktion: 'gesichert', revision: neueRevision };
    } finally {
      this.laeuft = false;
    }
  }

  async raeumeVersionenAuf() {
    const behalten = this.store.daten.einstellungen.versionenBehalten ?? 30;
    const liste = await this.backend.listeVersionen();
    const alt = liste.slice(behalten); // Liste ist neueste zuerst
    for (const v of alt) await this.backend.loescheVersion(v.id);
  }

  async stelleVersionWiederHer(id) {
    const daten = await this.backend.ladeVersion(id);
    this.store.ersetze(daten, { label: 'Version wiederhergestellt' });
    // Wiederhergestellter Stand gilt als neue Änderung, damit er gesichert wird
    this.store.setzeSync({ ungesichert: this.store.sync.ungesichert + 1 });
  }

  /** Automatische Sicherung starten/neu einstellen */
  starteAuto(onFehler) {
    this.stoppeAuto();
    const min = this.store.daten.einstellungen.autoSicherungMinuten;
    if (!min) return;
    this.timer = setInterval(async () => {
      if (!this.verbunden || this.store.sync.ungesichert === 0) return;
      try { await this.sichere({ manuell: false }); } catch (e) { onFehler?.(e); }
    }, min * 60000);
  }

  stoppeAuto() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}

/** Speicher-Backend im Arbeitsspeicher – für Tests und zum Ausprobieren ohne Google. */
export class SpeicherBackend {
  constructor() { this.datei = null; this.versionen = []; this.angemeldet = true; this.n = 0; }
  async holeMeta() { return this.datei ? { revision: this.datei.revision, geaendert: this.datei.geaendert, geraet: this.datei.daten.meta?.geraet } : null; }
  async lade() { return { daten: structuredClone(this.datei.daten) }; }
  async speichere(daten, { revision }) {
    this.datei = { daten: structuredClone(daten), revision, geaendert: new Date(Date.now() + this.n++).toISOString() };
    return { revision, geaendert: this.datei.geaendert };
  }
  async legeVersionAn(daten, { grund }) {
    this.versionen.unshift({ id: 'v' + (++this.n), name: grund, zeit: new Date().toISOString(), revision: daten.meta?.revision, daten: structuredClone(daten) });
  }
  async listeVersionen() { return this.versionen.map(({ daten, ...rest }) => rest); }
  async ladeVersion(id) { return structuredClone(this.versionen.find(v => v.id === id).daten); }
  async loescheVersion(id) { this.versionen = this.versionen.filter(v => v.id !== id); }
}
