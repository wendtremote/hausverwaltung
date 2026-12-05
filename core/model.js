// Datenmodell: Aufbau, Standardwerte, Versionsnummer und automatische Migration.
// Jede Änderung am Format erhöht DATEN_VERSION und bekommt eine Migration in MIGRATIONEN.

export const SCHEMA = 'hausverwaltung';
export const DATEN_VERSION = 6;
export const APP_VERSION = '4.7.2 (Mieterkonto, Telefonbuch-Import)';
export const APP_STAND = '05.12.2026';

/** Gruppen-Arten: wie eine Gruppe im Ergebnis zählt */
export const ARTEN = {
  einnahme: 'Einnahme (zählt +)',
  ausgabe: 'Ausgabe (zählt −)',
  neutral: 'Neutral (Umbuchung, zählt nicht)',
  forderung: 'Darlehen an Personen (Forderung, zählt nicht)',
};

export const RHYTHMEN = {
  '': '–',
  monatlich: 'monatlich',
  quartalsweise: 'quartalsweise',
  halbjaehrlich: 'halbjährlich',
  jaehrlich: 'jährlich',
  frei: 'frei',
};

let zaehler = 0;
export function neueId(prefix = 'x') {
  zaehler = (zaehler + 1) % 1e6;
  const zufall = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${zaehler.toString(36)}${zufall}`;
}

export function standardGruppen() {
  return [
    { id: 'miete', name: 'Mieteinnahmen', art: 'einnahme', summenText: 'Summe Miete', sort: 10 },
    { id: 'nebenkosten', name: 'Nebenkosten', art: 'einnahme', summenText: 'Summe Nebenkosten', sort: 20 },
    { id: 'einnahmen', name: 'Sonstige Einnahmen', art: 'einnahme', summenText: 'Summe Einnahmen', sort: 30 },
    { id: 'kosten', name: 'Kosten', art: 'ausgabe', summenText: 'Summe Kosten', sort: 40 },
    { id: 'darlehen_zins', name: 'Darlehen Zins', art: 'ausgabe', summenText: 'Summe Darlehen Zins', sort: 50 },
    { id: 'darlehen_tilgung', name: 'Darlehen Tilgung', art: 'ausgabe', summenText: 'Summe Darlehen Tilgung', sort: 60 },
    { id: 'reparaturen', name: 'Reparaturen', art: 'ausgabe', summenText: 'Summe Reparaturen', sort: 70 },
    { id: 'privatentnahmen', name: 'Privatentnahmen', art: 'neutral', summenText: 'Summe Privatentnahmen', sort: 80 },
    { id: 'umbuchung', name: 'Umbuchung', art: 'neutral', summenText: 'Summe Umbuchungen', sort: 90 },
    { id: 'darlehen_personen', name: 'Darlehen an Personen', art: 'forderung', summenText: 'Summe verliehen', sort: 100 },
  ];
}

export function leereDaten() {
  const jetzt = new Date().toISOString();
  return {
    schema: SCHEMA,
    version: DATEN_VERSION,
    meta: { revision: 0, erstelltAm: jetzt, gespeichertAm: null, geraet: null, appVersion: APP_VERSION },
    einstellungen: {
      autoSicherungMinuten: 5,      // 0 = nur manuell
      versionenBehalten: 30,
      versionAbstandMinuten: 60,   // automatische Sicherungen legen höchstens so oft eine Version an
      aenderungsverlauf: true,
      module: {},                  // { modulId: false } = abgeschaltet
      einfach: standardEinfach(),
      csvZuordnung: {},            // { kontoId: { trenner, spalten: {datum, betrag, …} } }
      belegErkennung: 'browser',   // Erkennungsmethode für Belege: 'browser' (kostenlos) | 'aus' | später 'ki'
      belegCheckliste: standardCheckliste(),
    },
    bereiche: [
      { id: 'haus1', name: 'Haus 1', beschreibung: '', sort: 10 },
      { id: 'haus2', name: 'Haus 2', beschreibung: '', sort: 20 },
      { id: 'privat', name: 'Privat', beschreibung: '', sort: 30 },
    ],
    gruppen: standardGruppen(),
    konten: [
      { id: 'kasse', name: 'Bar/Kasse', typ: 'bar', heimatBereichId: 'privat', aufgeloest: false, iban: '', anfangsbestand: 0, anfangsdatum: null, abgleiche: [] },
      { id: 'sparkasse', name: 'Sparkasse', typ: 'bank', heimatBereichId: 'haus2', aufgeloest: false, iban: '', anfangsbestand: 0, anfangsdatum: null, abgleiche: [] },
      { id: 'volksbank', name: 'Volksbank', typ: 'bank', heimatBereichId: 'privat', aufgeloest: false, iban: '', anfangsbestand: 0, anfangsdatum: null, abgleiche: [] },
      { id: 'commerzbank', name: 'Commerzbank', typ: 'bank', heimatBereichId: 'haus1', aufgeloest: false, iban: '', anfangsbestand: 0, anfangsdatum: null, abgleiche: [] },
    ],
    kostenarten: [],
    mieter: [],
    personen: [],
    vorlagen: [],
    buchungen: [],
    aenderungen: [],
    // Phase 3
    regeln: [],          // Zuordnungsregeln für den CSV-Import
    bankOffen: [],       // noch nicht übernommene Umsätze aus CSV-Dateien (Prüfliste)
    bankErledigt: [],    // Schlüssel bereits übernommener oder ignorierter Umsätze (Dublettenschutz)
    ausgleiche: [],      // Ausgleich interner Verrechnung per Klick
    darlehen: [],        // Bankdarlehen
    aufgaben: [],        // Offene Punkte ohne Buchung (oder mit Bezug auf eine Kostenart)
    // Phase 4
    belege: [],          // Belegablage (Dateien liegen in Google Drive oder lokal im Browser)
    jahresabschluesse: [], // Protokoll der Jahreswechsel
    kontakte: [],        // Telefonbuch
  };
}

/** Regel für den CSV-Import: "Feld enthält Text" → Kostenart */
export function neueRegel(werte = {}) {
  return {
    id: werte.id ?? neueId('r'),
    feld: werte.feld ?? 'name',          // name | zweck | iban | alles
    enthaelt: werte.enthaelt ?? '',
    richtung: werte.richtung ?? '',      // '' | 'ein' | 'aus'
    kontoId: werte.kontoId ?? null,      // nur für dieses Konto (null = alle)
    kostenartId: werte.kostenartId ?? null,
    mieterId: werte.mieterId ?? null,
    personId: werte.personId ?? null,
    treffer: werte.treffer ?? 0,
    ...(werte.bargeld ? { bargeld: werte.bargeld } : {}), // Aufteilung: { runden: 100 } = Bargeld auf volle 100 €, Rest = kostenartId
    angelegtAm: werte.angelegtAm ?? new Date().toISOString(),
  };
}

/** Bankdarlehen */
export function neuesDarlehen(werte = {}) {
  return {
    id: werte.id ?? neueId('dl'),
    name: werte.name ?? 'Neues Darlehen',
    bank: werte.bank ?? '',
    vertragsnummer: werte.vertragsnummer ?? '',
    bereichId: werte.bereichId ?? null,
    betrag: werte.betrag ?? null,        // ursprünglicher Darlehensbetrag
    zinssatz: werte.zinssatz ?? null,    // % p. a. (leer = aus Restschuld und Zins errechnet)
    rate: werte.rate ?? null,            // Monatsrate Zins + Tilgung (leer = letzte gebuchte Rate)
    stichtag: werte.stichtag ?? null,    // Restschuld laut Bank an diesem Tag
    restschuld: werte.restschuld ?? null,
    zinsKostenartIds: werte.zinsKostenartIds ?? [],
    tilgungKostenartIds: werte.tilgungKostenartIds ?? [],
    notiz: werte.notiz ?? '',
    erledigt: werte.erledigt ?? false,
  };
}

/** Offener Punkt (Aufgabe) */
export function neueAufgabe(werte = {}) {
  return {
    id: werte.id ?? neueId('a'),
    text: werte.text ?? '',
    frist: werte.frist ?? null,
    notiz: werte.notiz ?? '',
    bereichId: werte.bereichId ?? null,
    kostenartId: werte.kostenartId ?? null,
    erledigt: werte.erledigt ?? false,
    erledigtAm: werte.erledigtAm ?? null,
    angelegtAm: werte.angelegtAm ?? new Date().toISOString(),
  };
}

/** Benötigte Belege je Haus und Jahr (konfigurierbar unter Belege → Checkliste) */
export function standardCheckliste() {
  const haus = ['Grundsteuer', 'Wasser', 'Abwasser', 'Müll', 'Strom', 'Heizung', 'Gebäudeversicherung', 'Haftpflicht', 'Schornsteinfeger', 'Darlehen'];
  return { haus1: [...haus], haus2: [...haus], privat: [] };
}

/** Beleg (Metadaten; die Datei selbst liegt im Belegspeicher) */
export function neuerBeleg(werte = {}) {
  return {
    id: werte.id ?? neueId('bel'),
    dateiId: werte.dateiId ?? null,       // Id im Speicher (Drive-Datei-Id oder lokale Id)
    speicher: werte.speicher ?? 'drive',  // drive | lokal
    name: werte.name ?? '',
    mime: werte.mime ?? '',
    groesse: werte.groesse ?? 0,
    jahr: werte.jahr ?? null,
    bereichId: werte.bereichId ?? null,
    art: werte.art ?? '',
    absender: werte.absender ?? '',
    datum: werte.datum ?? null,
    betrag: werte.betrag ?? null,
    buchungIds: werte.buchungIds ?? [],
    status: werte.status ?? 'neu',        // neu (noch bestätigen) | bestaetigt
    link: werte.link ?? null,
    textAuszug: werte.textAuszug ?? '',
    hochgeladenAm: werte.hochgeladenAm ?? new Date().toISOString(),
  };
}

/** Einstellungen der einfachen Ansicht */
export function standardEinfach() {
  return {
    pinAktiv: true,
    pinHash: null,            // SHA-256 der PIN; null = noch keine PIN gesetzt
    kacheln: { ergebnis: true, mietstatus: true, anstehend: true, tabelle: true },
  };
}

/** Neuer Mieter mit Mietvertrag */
export function neuerMieter(werte = {}) {
  return {
    id: werte.id ?? neueId('m'),
    name: werte.name ?? 'Neuer Mieter',
    bereichId: werte.bereichId,
    einheit: werte.einheit ?? '',
    notiz: werte.notiz ?? '',
    von: werte.von ?? null,          // 'YYYY-MM-DD' Beginn Mietvertrag
    bis: werte.bis ?? null,          // null = unbefristet
    sollmiete: werte.sollmiete ?? null,     // Miete (kalt bzw. wie bisher in der Tabelle) je Monat
    nebenkosten: werte.nebenkosten ?? null, // Nebenkostenvorauszahlung je Monat
    erhoehungen: werte.erhoehungen ?? [],   // [{ab:'YYYY-MM-DD', sollmiete, nebenkosten}]
    leerstand: werte.leerstand ?? [],       // [{von:'YYYY-MM', bis:'YYYY-MM'}] keine Miete erwartet
  };
}

/** Vorlage für wiederkehrende Zahlungen */
export function neueVorlage(werte = {}) {
  const heute = new Date();
  return {
    id: werte.id ?? neueId('v'),
    kostenartId: werte.kostenartId ?? null,
    betrag: werte.betrag ?? 0,
    rhythmus: werte.rhythmus ?? 'monatlich',   // monatlich | quartalsweise | halbjaehrlich | jaehrlich | frei
    monate: werte.monate ?? [],                // nur bei "frei": Monatsnummern 1–12
    start: werte.start ?? `${heute.getFullYear()}-${String(heute.getMonth() + 1).padStart(2, '0')}`, // 'YYYY-MM'
    ende: werte.ende ?? null,                  // 'YYYY-MM' oder null
    tag: werte.tag ?? 1,                       // Fälligkeitstag 1–28
    kontoId: werte.kontoId ?? null,
    kommentar: werte.kommentar ?? '',
    aktiv: werte.aktiv ?? true,
    ausgelassen: werte.ausgelassen ?? [],      // gelöschte Termine 'YYYY-MM' werden nicht neu erzeugt
  };
}

/** Migrationen: Schlüssel = Ausgangsversion, Funktion liefert Daten der nächsten Version. */
export const MIGRATIONEN = {
  // 1 → 2 (Phase 2): Mietverträge, Vorlagen, Kasse, einfache Ansicht
  1: d => {
    d.mieter = (d.mieter || []).map(m => ({ ...neuerMieter({ id: m.id, bereichId: m.bereichId }), ...m, erhoehungen: m.erhoehungen || [] }));
    d.vorlagen = d.vorlagen || [];
    d.konten = (d.konten || []).map(k => k.typ === 'bar' ? { anfangsbestand: 0, anfangsdatum: null, ...k } : k);
    d.einstellungen = d.einstellungen || {};
    d.einstellungen.einfach = { ...standardEinfach(), ...(d.einstellungen.einfach || {}) };
    d.version = 2;
    return d;
  },
  // 2 → 3 (Phase 3): CSV-Import, Verrechnung, Darlehen, offene Punkte
  2: d => {
    for (const k of ['regeln', 'bankOffen', 'bankErledigt', 'ausgleiche', 'darlehen', 'aufgaben']) d[k] = d[k] || [];
    d.konten = (d.konten || []).map(k => ({ iban: '', anfangsbestand: 0, anfangsdatum: null, abgleiche: [], ...k }));
    d.einstellungen = d.einstellungen || {};
    d.einstellungen.csvZuordnung = d.einstellungen.csvZuordnung || {};
    d.version = 3;
    return d;
  },
  // 3 → 4 (Phase 4): Belege, Jahreswechsel
  3: d => {
    d.belege = d.belege || [];
    d.jahresabschluesse = d.jahresabschluesse || [];
    d.einstellungen = d.einstellungen || {};
    d.einstellungen.belegErkennung = d.einstellungen.belegErkennung || 'browser';
    d.einstellungen.belegCheckliste = d.einstellungen.belegCheckliste || standardCheckliste();
    d.version = 4;
    return d;
  },
  // 4 → 5: Bank-Text aus dem Kontoauszug steht im eigenen Feld bankText statt im Kommentar
  4: d => {
    for (const b of d.buchungen || []) {
      if (b.bankText === undefined && b.quelle === 'csv' && b.kommentar && (!b.bankName || b.kommentar.startsWith(b.bankName))) {
        b.bankText = b.kommentar.replace(/ \(aufgeteilt\)$/, '');
        b.kommentar = '';
      }
    }
    d.version = 5;
    return d;
  },
  // 5 → 6: Telefonbuch, Leerstand je Mieter
  5: d => {
    d.kontakte = d.kontakte || [];
    d.mieter = (d.mieter || []).map(m => ({ leerstand: [], ...m }));
    d.version = 6;
    return d;
  },
};

/** Kontakt im Telefonbuch */
export function neuerKontakt(werte = {}) {
  return {
    id: werte.id ?? neueId('t'),
    name: werte.name ?? '',
    firma: werte.firma ?? '',
    kategorie: werte.kategorie ?? '',   // z. B. Mieter, Handwerker, Amt, Versorger, Bank, Privat
    telefon: werte.telefon ?? '',
    mobil: werte.mobil ?? '',
    weitere: werte.weitere ?? [],     // weitere Nummern
    email: werte.email ?? '',
    adresse: werte.adresse ?? '',
    notiz: werte.notiz ?? '',
    mieterId: werte.mieterId ?? null,
  };
}

/**
 * Bringt beliebige gespeicherte Daten auf den aktuellen Stand.
 * Fehlende Felder werden ergänzt, Migrationen der Reihe nach angewendet.
 */
export function migriere(roh, migrationen = MIGRATIONEN, zielVersion = DATEN_VERSION) {
  if (!roh || typeof roh !== 'object') throw new Error('Keine gültigen Daten');
  if (roh.schema && roh.schema !== SCHEMA) throw new Error('Unbekanntes Datenformat: ' + roh.schema);
  let d = structuredClone(roh);
  d.schema = SCHEMA;
  if (typeof d.version !== 'number') d.version = 1;
  if (d.version > zielVersion) {
    throw new Error(`Die Daten stammen von einer neueren App-Version (Format ${d.version}). Bitte App aktualisieren.`);
  }
  while (d.version < zielVersion) {
    const m = migrationen[d.version];
    if (!m) throw new Error('Keine Migration ab Version ' + d.version);
    const vorher = d.version;
    d = m(d);
    if (d.version <= vorher) throw new Error('Migration hat die Version nicht erhöht: ' + vorher);
  }
  return ergaenzeFehlendes(d);
}

function ergaenzeFehlendes(d) {
  const basis = leereDaten();
  for (const k of Object.keys(basis)) {
    if (d[k] === undefined) d[k] = basis[k];
  }
  d.meta = { ...basis.meta, ...d.meta };
  d.einstellungen = { ...basis.einstellungen, ...d.einstellungen };
  d.einstellungen.module = { ...(d.einstellungen.module || {}) };
  const ef = d.einstellungen.einfach || {};
  d.einstellungen.einfach = { ...standardEinfach(), ...ef, kacheln: { ...standardEinfach().kacheln, ...(ef.kacheln || {}) } };
  return d;
}

/** Leichte Plausibilitätsprüfung; liefert Liste von Problemen (leer = ok). */
export function pruefe(d) {
  const probleme = [];
  const ids = new Set(d.kostenarten.map(k => k.id));
  const bereiche = new Set(d.bereiche.map(b => b.id));
  const gruppen = new Set(d.gruppen.map(g => g.id));
  for (const k of d.kostenarten) {
    if (!bereiche.has(k.bereichId)) probleme.push(`Kostenart „${k.name}“ hat unbekannten Bereich`);
    if (!gruppen.has(k.gruppeId)) probleme.push(`Kostenart „${k.name}“ hat unbekannte Gruppe`);
  }
  for (const b of d.buchungen) {
    if (!ids.has(b.kostenartId)) probleme.push(`Buchung ${b.datum} ${b.betrag} hat unbekannte Kostenart`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.datum || '')) probleme.push(`Buchung ${b.id} hat ungültiges Datum`);
    if (typeof b.betrag !== 'number' || !Number.isFinite(b.betrag)) probleme.push(`Buchung ${b.id} hat ungültigen Betrag`);
  }
  return probleme;
}

/** Neue Buchung mit Standardwerten */
export function neueBuchung(werte = {}) {
  const jetzt = new Date().toISOString();
  return {
    id: neueId('b'),
    datum: werte.datum,
    bereichId: werte.bereichId,
    kostenartId: werte.kostenartId,
    mieterId: werte.mieterId ?? null,
    personId: werte.personId ?? null,
    betrag: Math.round((werte.betrag ?? 0) * 100) / 100,
    kontoId: werte.kontoId ?? null,
    status: werte.status ?? 'bezahlt',
    kommentar: werte.kommentar ?? '',
    handlungsbedarf: werte.handlungsbedarf ?? null,
    belege: werte.belege ?? [],
    quelle: werte.quelle ?? 'manuell',
    vorlageId: werte.vorlageId ?? null,
    termin: werte.termin ?? null,     // 'YYYY-MM' bei Buchungen aus Vorlagen
    ...(werte.kassenzugang ? { kassenzugang: true } : {}), // Bargeld in die Kasse (Umbuchung)
    erstelltAm: jetzt,
    geaendertAm: jetzt,
  };
}

export function neueKostenart(werte = {}) {
  return {
    id: werte.id ?? neueId('k'),
    name: werte.name ?? 'Neue Kostenart',
    bereichId: werte.bereichId,
    gruppeId: werte.gruppeId ?? 'kosten',
    sort: werte.sort ?? 0,
    ausgeblendet: werte.ausgeblendet ?? false,
    vertragsnummer: werte.vertragsnummer ?? '',
    rhythmus: werte.rhythmus ?? '',
    standardbetrag: werte.standardbetrag ?? null,
    notiz: werte.notiz ?? '',
    mieterId: werte.mieterId ?? null,
    personId: werte.personId ?? null,
  };
}
