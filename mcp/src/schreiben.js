// Schreib-Werkzeuge des MCP-Zugangs: reine Funktionen ohne Drive.
// Jede Änderung wird zuerst als Vorschau berechnet ("plane…") und erst mit einer eigenen Bestätigung ausgeführt
// ("wendeAn"). Gerechnet wird mit demselben Code wie in der App (core/model.js, core/calc.js, modules/mieter/rechnen.js).
import { neueBuchung, pruefe, APP_VERSION } from '../../core/model.js';
import { indexe, artVon, wirkArt, summeCent } from '../../core/calc.js';
import { teileMietzahlungen } from '../../modules/mieter/rechnen.js';
import { Hinweis, findeBereich, findeMieter, heuteBerlin } from './werkzeuge.js';

export const GERAET = 'Claude (MCP)';
const euro = c => Math.round(c) / 100;
const deDatum = iso => (iso ? iso.split('-').reverse().join('.') : '');
const deBetrag = n => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function gueltigesDatum(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return false;
  const d = new Date(iso + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/** Kostenart per Id oder Name finden, auf Wunsch nur in einem Bereich. Mehrdeutig = Hinweis mit Auswahl. */
export function findeKostenart(daten, wert, bereichId = null) {
  const w = String(wert || '').trim().toLowerCase();
  if (!w) throw new Hinweis('Bitte eine Kostenart angeben (Werkzeug "kostenarten" zeigt alle).');
  const bereichName = new Map(daten.bereiche.map(b => [b.id, b.name]));
  const kandidaten = daten.kostenarten.filter(k => !bereichId || k.bereichId === bereichId);
  const nenne = l => l.slice(0, 15).map(k => `${k.name} (${bereichName.get(k.bereichId) ?? k.bereichId})`).join(', ');
  const exakt = kandidaten.filter(k => k.id.toLowerCase() === w || k.name.toLowerCase() === w);
  const sichtbar = l => (l.filter(k => !k.ausgeblendet).length ? l.filter(k => !k.ausgeblendet) : l);
  if (exakt.length === 1) return exakt[0];
  if (exakt.length > 1) {
    if (sichtbar(exakt).length === 1) return sichtbar(exakt)[0];
    throw new Hinweis(`Mehrere Kostenarten heißen "${wert}": ${nenne(exakt)}. Bitte den Bereich angeben.`);
  }
  const teil = sichtbar(kandidaten.filter(k => k.name.toLowerCase().includes(w)));
  if (teil.length === 1) return teil[0];
  if (!teil.length) throw new Hinweis(`Keine Kostenart passt zu "${wert}"${bereichId ? ` in ${bereichName.get(bereichId)}` : ''}.`);
  throw new Hinweis(`Mehrere Kostenarten passen zu "${wert}": ${nenne(teil)}. Bitte genauer angeben.`);
}

function findeKonto(daten, wert) {
  const w = String(wert).trim().toLowerCase();
  const offen = daten.konten.filter(k => !k.aufgeloest);
  const k = offen.find(x => x.id.toLowerCase() === w || x.name.toLowerCase() === w)
    || (offen.filter(x => x.name.toLowerCase().includes(w)).length === 1 ? offen.find(x => x.name.toLowerCase().includes(w)) : null);
  if (!k) throw new Hinweis(`Konto "${wert}" nicht eindeutig gefunden. Vorhanden: ${offen.map(x => x.name).join(', ')}`);
  return k;
}

function findePerson(daten, wert) {
  const w = String(wert).trim().toLowerCase();
  const p = daten.personen.find(x => x.id.toLowerCase() === w || x.name.toLowerCase() === w)
    || (daten.personen.filter(x => x.name.toLowerCase().includes(w)).length === 1 ? daten.personen.find(x => x.name.toLowerCase().includes(w)) : null);
  if (!p) throw new Hinweis(`Person "${wert}" nicht eindeutig gefunden. Vorhanden: ${daten.personen.map(x => x.name).join(', ')}`);
  return p;
}

/** Läuft in der App nach jeder Änderung (Mieter-Modul): Mietzahlungen in Kaltmiete und Nebenkosten teilen */
function nachbearbeiten(d) {
  if (d.einstellungen?.module?.mieter !== false) teileMietzahlungen(d);
}

/**
 * Führt eine geplante Änderung auf einem Datenstand aus (verändert d) – genau wie die App:
 * Änderung, Nachbearbeitung, Eintrag im Änderungsverlauf.
 */
export function wendeAn(d, aenderung, jetzt = new Date()) {
  const zeit = jetzt.toISOString();
  if (aenderung.art === 'buchung_anlegen') {
    if (d.buchungen.some(b => b.id === aenderung.buchung.id)) throw new Hinweis('Diese Buchung wurde schon angelegt.');
    if (!d.kostenarten.some(k => k.id === aenderung.buchung.kostenartId)) throw new Hinweis('Die Kostenart gibt es nicht mehr.');
    d.buchungen.push(structuredClone(aenderung.buchung));
  } else if (aenderung.art === 'zu_tun') {
    const b = d.buchungen.find(x => x.id === aenderung.buchungId);
    if (!b) throw new Hinweis('Die Buchung gibt es nicht mehr.');
    b.handlungsbedarf = structuredClone(aenderung.handlungsbedarf);
    b.geaendertAm = zeit;
  } else {
    throw new Hinweis('Unbekannte Änderung: ' + aenderung.art);
  }
  nachbearbeiten(d);
  if (d.einstellungen.aenderungsverlauf) {
    d.aenderungen.push({ zeit, text: aenderung.label + ' (über Claude)' });
    if (d.aenderungen.length > 1000) d.aenderungen.splice(0, d.aenderungen.length - 1000);
  }
  const probleme = pruefe(d);
  if (probleme.length) throw new Hinweis('Die Änderung ergäbe ungültige Daten: ' + probleme.slice(0, 3).join('; '));
  return d;
}

/** Neuen Stand für das Speichern vorbereiten (meta wie Sync.sichere in der App) */
export function fuerSpeichern(d, revisionVorher, jetzt = new Date()) {
  const revision = revisionVorher + 1;
  d.meta = { ...d.meta, revision, gespeichertAm: jetzt.toISOString(), geraet: GERAET, appVersion: APP_VERSION };
  return { daten: d, revision };
}

function buchungText(b, daten) {
  const idx = indexe(daten);
  const k = idx.kostenart.get(b.kostenartId);
  const bereich = daten.bereiche.find(x => x.id === b.bereichId)?.name ?? b.bereichId;
  const konto = daten.konten.find(x => x.id === b.kontoId)?.name;
  const art = { einnahme: 'Einnahme', ausgabe: 'Ausgabe', neutral: 'Umbuchung (zählt nicht)', forderung: 'Darlehen an Person (verliehen)' }[wirkArt(b, idx)] ?? '';
  return {
    id: b.id, datum: b.datum, betrag: b.betrag, status: b.status, bereich, kostenart: k?.name ?? b.kostenartId,
    gruppe: idx.gruppe.get(k?.gruppeId)?.name ?? null, zaehltAls: art,
    ...(konto ? { konto } : {}),
    ...(b.mieterId ? { mieter: daten.mieter.find(m => m.id === b.mieterId)?.name ?? b.mieterId } : {}),
    ...(b.personId ? { person: daten.personen.find(p => p.id === b.personId)?.name ?? b.personId } : {}),
    ...(b.kommentar ? { kommentar: b.kommentar } : {}),
    ...(b.handlungsbedarf ? { zuTun: b.handlungsbedarf.erledigt ? 'erledigt' : (b.handlungsbedarf.text || 'ja') + (b.handlungsbedarf.frist ? ` (bis ${deDatum(b.handlungsbedarf.frist)})` : '') } : {}),
  };
}

/** Unterschiede bei den Buchungen zwischen zwei Ständen (für die Vorschau) */
function buchungsDiff(vorher, nachher) {
  const alt = new Map(vorher.buchungen.map(b => [b.id, JSON.stringify(b)]));
  const neu = [], geaendert = [];
  for (const b of nachher.buchungen) {
    if (!alt.has(b.id)) neu.push(b);
    else if (alt.get(b.id) !== JSON.stringify(b)) geaendert.push(b);
  }
  return { neu, geaendert };
}

function monatsSumme(daten, kostenartId, monat) {
  return euro(summeCent(daten.buchungen.filter(b => b.kostenartId === kostenartId && b.datum.startsWith(monat))));
}

/** Rechnet die Vorschau: wendet die Änderung auf einer Kopie an und beschreibt, was passieren würde. */
function vorschauVon(daten, aenderung, extra = {}) {
  const nachher = wendeAn(structuredClone(daten), aenderung);
  const diff = buchungsDiff(daten, nachher);
  return {
    aenderung,
    nachher,
    anzeige: {
      neueBuchungen: diff.neu.map(b => buchungText(b, nachher)),
      geaenderteBuchungen: diff.geaendert.map(b => ({ vorher: buchungText(daten.buchungen.find(x => x.id === b.id), daten), nachher: buchungText(b, nachher) })),
      ...extra,
    },
  };
}

/**
 * Vorschau "Buchung anlegen". Werte wie in der Schnellerfassung der App: Betrag positiv,
 * ob Einnahme oder Ausgabe ergibt sich aus der Gruppe der Kostenart.
 */
export function planeBuchung(daten, a, heute = heuteBerlin()) {
  const datum = a.datum || heute;
  if (!gueltigesDatum(datum)) throw new Hinweis(`Ungültiges Datum "${a.datum}". Bitte als JJJJ-MM-TT angeben.`);
  const betrag = Number(a.betrag);
  if (!Number.isFinite(betrag) || betrag === 0) throw new Hinweis('Bitte einen Betrag ungleich 0 angeben.');
  if (Math.abs(betrag) >= 10_000_000) throw new Hinweis('Der Betrag ist unplausibel hoch.');
  const bereich = a.bereich ? findeBereich(daten, a.bereich) : null;
  const k = findeKostenart(daten, a.kostenart, bereich?.id ?? null);
  const idx = indexe(daten);
  const art = artVon({ kostenartId: k.id }, idx);
  const hinweise = [];
  if (betrag < 0 && art !== 'neutral' && art !== 'forderung') hinweise.push('Negativer Betrag bei einer Einnahme/Ausgabe: Das ist eine Gutschrift bzw. Rückbuchung. Normalerweise wird der Betrag positiv eingetragen.');
  if (k.ausgeblendet) hinweise.push(`Die Kostenart "${k.name}" ist ausgeblendet.`);
  const konto = a.konto ? findeKonto(daten, a.konto) : null;
  const mieter = a.mieter ? findeMieter(daten, a.mieter) : null;
  const person = a.person ? findePerson(daten, a.person) : null;
  const status = a.status || (datum > heute ? 'geplant' : 'bezahlt');
  if (a.zuTunFrist && !gueltigesDatum(a.zuTunFrist)) throw new Hinweis('Ungültige Frist. Bitte als JJJJ-MM-TT angeben.');
  const zuTun = a.zuTun || a.zuTunFrist ? { text: String(a.zuTun || '').trim(), frist: a.zuTunFrist || null, erledigt: false } : null;

  // wie legeBuchungAn in core/widgets.js: Bereich, Mieter und Person kommen von der Kostenart, wenn nicht angegeben
  const b = neueBuchung({
    datum, kostenartId: k.id, betrag, status, kommentar: String(a.kommentar || '').trim(),
    bereichId: k.bereichId, kontoId: konto?.id ?? null,
    mieterId: mieter?.id ?? k.mieterId ?? null, personId: person?.id ?? k.personId ?? null,
    handlungsbedarf: zuTun, quelle: 'mcp',
  });
  const doppelt = daten.buchungen.filter(x => x.kostenartId === k.id && x.datum === datum && Math.round(x.betrag * 100) === Math.round(b.betrag * 100));
  if (doppelt.length) hinweise.push(`Achtung: Es gibt schon ${doppelt.length === 1 ? 'eine gleiche Buchung' : doppelt.length + ' gleiche Buchungen'} (gleiches Datum, Kostenart und Betrag).`);
  if (!konto && status === 'bezahlt') hinweise.push('Kein Konto angegeben: Die Buchung zählt dann für keinen Kontostand.');

  const label = `Buchung angelegt: ${k.name} ${deBetrag(b.betrag)} € am ${deDatum(datum)}`;
  const monat = datum.slice(0, 7);
  const v = vorschauVon(daten, { art: 'buchung_anlegen', label, buchung: b });
  v.anzeige.monatssumme = { kostenart: k.name, monat, vorher: monatsSumme(daten, k.id, monat), nachher: monatsSumme(v.nachher, k.id, monat) };
  if (v.anzeige.neueBuchungen.length > 1) hinweise.push('Die Zahlung wird wie in der App automatisch in Kaltmiete und Nebenkosten geteilt.');
  v.anzeige.hinweise = hinweise;
  v.zusammenfassung = label + (status === 'geplant' ? ' (geplant)' : '');
  return v;
}

/** Vorschau "zu tun" an einer Buchung setzen oder als erledigt markieren (wie das Häkchen ⚑ im Journal) */
export function planeZuTun(daten, a) {
  const b = daten.buchungen.find(x => x.id === a.buchungId);
  if (!b) throw new Hinweis(`Buchung "${a.buchungId}" nicht gefunden. Die Id steht bei "buchungen_suchen".`);
  if (a.frist && !gueltigesDatum(a.frist)) throw new Hinweis('Ungültige Frist. Bitte als JJJJ-MM-TT angeben.');
  const an = a.an !== false;
  const alt = b.handlungsbedarf || {};
  const hb = an
    ? { text: a.text !== undefined ? String(a.text).trim() : (alt.text || ''), frist: a.frist !== undefined ? (a.frist || null) : (alt.frist || null), erledigt: false }
    : { ...alt, text: alt.text || '', frist: alt.frist || null, erledigt: true, erledigtAm: new Date().toISOString() };
  if (!an && (!b.handlungsbedarf || b.handlungsbedarf.erledigt)) throw new Hinweis('Bei dieser Buchung ist nichts offen.');
  const ka = daten.kostenarten.find(k => k.id === b.kostenartId)?.name ?? 'Buchung';
  const label = `${an ? 'Handlungsbedarf markiert' : 'Handlungsbedarf erledigt'}: ${ka} ${deBetrag(b.betrag)} € vom ${deDatum(b.datum)}`;
  const v = vorschauVon(daten, { art: 'zu_tun', label, buchungId: b.id, handlungsbedarf: hb });
  v.anzeige.hinweise = [];
  v.zusammenfassung = label + (an && hb.text ? ` – ${hb.text}` : '') + (an && hb.frist ? ` (bis ${deDatum(hb.frist)})` : '');
  return v;
}
