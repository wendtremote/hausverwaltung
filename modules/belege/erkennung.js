// Belege auswerten: aus dem erkannten Text Art, Absender, Datum, Betrag und Bereich vorschlagen.
// Reine Funktionen ohne Oberfläche (getestet). Die eigentliche Texterkennung steckt in erkenner.js.
import { inCent, heuteIso } from '../../core/format.js';

export const BELEG_ARTEN = ['Jahresabrechnung', 'Abrechnung', 'Bescheid', 'Rechnung', 'Mahnung', 'Vertrag', 'Versicherung', 'Kontoauszug', 'Darlehen', 'Beleg'];

const ART_MUSTER = [
  ['Jahresabrechnung', /jahres(end)?abrechnung|verbrauchsabrechnung|heizkostenabrechnung|betriebskostenabrechnung|nebenkostenabrechnung/i],
  ['Bescheid', /bescheid|festsetzung/i],
  ['Mahnung', /mahnung|zahlungserinnerung/i],
  ['Darlehen', /darlehen|kreditvertrag|tilgungsplan|jahreskontoauszug.*darlehen|zinsbescheinigung/i],
  ['Versicherung', /versicherungsschein|beitragsrechnung|police|versicherungsnummer/i],
  ['Kontoauszug', /kontoauszug|kontostand|buchungstag/i],
  ['Vertrag', /mietvertrag|vertrag\b|vereinbarung/i],
  ['Abrechnung', /abrechnung(?!s?(zeitraum|periode|jahr))/i],
  ['Rechnung', /rechnung|invoice|rechnungsnummer|rechnungs-nr/i],
];

// Bekannte Absender (allgemein, keine persönlichen Daten). Ergänzt um die Kostenarten der Nutzerin/des Nutzers.
const ABSENDER = ['RWW', 'Stadtwerke', 'ista', 'Techem', 'Kalorimeta', 'Brunata', 'Minol', 'LVM', 'Allianz', 'HUK', 'Provinzial', 'ERGO', 'AXA', 'Generali', 'Gothaer', 'Signal Iduna', 'Westfälische',
  'Telekom', 'Vodafone', 'E.ON', 'RWE', 'EnBW', 'Vattenfall', 'innogy', 'Wirtschaftsbetriebe', 'Entsorgung', 'Stadtverwaltung', 'Finanzamt', 'Schornsteinfeger', 'Bezirksschornsteinfeger',
  'Sparkasse', 'Volksbank', 'Commerzbank', 'Deutsche Bank', 'Postbank', 'ING', 'DKB', 'Santander', 'Targobank', 'Haus & Grund'];

const THEMEN = [
  ['Grundsteuer', /grundsteuer|grundbesitzabgaben/i],
  ['Abwasser', /abwasser|schmutzwasser|niederschlagswasser|entwässerung/i],
  ['Wasser', /trinkwasser|wasserversorgung|frischwasser|\bwasser\b|rww/i],
  ['Müll', /müll|abfall|restmüll|entsorgung/i],
  ['Heizung', /heizung|fernwärme|heizkosten|wärme/i],
  ['Strom', /\bstrom\b|kwh|allgemeinstrom|elektrizität/i],
  ['Gas', /\bgas\b|erdgas/i],
  ['Schornsteinfeger', /schornstein|kaminkehr|feuerstätten/i],
  ['Gebäudeversicherung', /gebäudeversicherung|wohngebäude|feuerversicherung/i],
  ['Haftpflicht', /haftpflicht/i],
  ['Darlehen', /darlehen|zinsbescheinigung|tilgung/i],
  ['Reparatur', /reparatur|instandsetzung|handwerker|montage|arbeitszeit/i],
];

const STOPP = new Set(['haus', 'kosten', 'miete', 'darlehen', 'zinsen', 'tilgung', 'sonstige', 'sonstiges', 'gebühr', 'gebühren', 'neue', 'kostenart', 'abrechnung', 'konto', 'bank']);

/** Zahl aus "1.234,56" / "1234,56" / "1.234,56-" */
function zahl(s) {
  const neg = /-\s*$/.test(s) || /^-/.test(s);
  const n = Number(s.replace(/[-\s€]/g, '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

function datumAusText(text, heute) {
  const out = [];
  const re = /\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})\b/g;
  let m;
  while ((m = re.exec(text))) {
    let [, t, mo, j] = m;
    if (j.length === 2) j = '20' + j;
    if (+mo < 1 || +mo > 12 || +t < 1 || +t > 31 || +j < 1990 || +j > 2100) continue;
    const iso = `${j}-${mo.padStart(2, '0')}-${t.padStart(2, '0')}`;
    const davor = text.slice(Math.max(0, m.index - 40), m.index).toLowerCase();
    out.push({ iso, gewicht: /datum|vom|ausgestellt|erstellt|rechnungsdatum|bescheiddatum/.test(davor) ? 2 : /zeitraum|bis|von|geburts|fällig|lieferung/.test(davor) ? 0 : 1 });
  }
  const gueltig = out.filter(d => d.iso <= heute);
  if (!gueltig.length) return null;
  gueltig.sort((a, b) => b.gewicht - a.gewicht || b.iso.localeCompare(a.iso));
  return gueltig[0].iso;
}

function betragAusText(text) {
  const kandidaten = [];
  const re = /(-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2})\s?(-)?\s?(€|eur|euro)?/gi;
  let m;
  while ((m = re.exec(text))) {
    const n = zahl(m[1] + (m[2] || ''));
    if (n === null || Math.abs(n) > 1e7) continue;
    const davor = text.slice(Math.max(0, m.index - 60), m.index).toLowerCase();
    let gewicht = m[3] ? 1 : 0;
    if (/gesamtbetrag|rechnungsbetrag|zu zahlen|zahlbetrag|endbetrag|gesamtsumme|bruttobetrag|nachzahlung|abschlag|festgesetzt|jahresbetrag|beitrag|summe|guthaben|zahlen sie/.test(davor)) gewicht += 3;
    if (/netto|mwst|ust|steuer \d|zwischensumme|vorjahr|einheiten|verbrauch|kwh|zählerstand|m³|qm/.test(davor)) gewicht -= 2;
    kandidaten.push({ n, gewicht, guthaben: /guthaben|erstattung/.test(davor) });
  }
  if (!kandidaten.length) return null;
  kandidaten.sort((a, b) => b.gewicht - a.gewicht || Math.abs(b.n) - Math.abs(a.n));
  const k = kandidaten[0];
  return { betrag: Math.abs(k.n), guthaben: k.guthaben };
}

const woerterVon = s => String(s || '').toLowerCase().split(/[^a-z0-9äöüß]+/).filter(w => w.length >= 3 && !STOPP.has(w) && !/^\d+$/.test(w));
const strasse = w => w.replace(/(stra(ss|ß)e|str)$/, '');

/** Bereich aus Adresse/Text: Beschreibung (Straße) der Bereiche, Name, Einheiten der Mieter */
function bereichAusText(text, daten) {
  const t = text.toLowerCase();
  let best = null, punkte = 0;
  for (const b of daten.bereiche) {
    let p = 0;
    for (const w of (b.beschreibung || '').toLowerCase().split(/[\s,./-]+/).map(strasse).filter(w => w.length >= 4 && !/^(haus)$/.test(w))) if (t.includes(w)) p += 3;
    if (t.includes(b.name.toLowerCase())) p += 2;
    for (const m of daten.mieter.filter(x => x.bereichId === b.id)) if (m.name && m.name.length >= 4 && t.includes(m.name.toLowerCase())) p += 1;
    if (p > punkte) { punkte = p; best = b.id; }
  }
  return best;
}

function kostenartAusText(text, daten, bereichId) {
  const t = text.toLowerCase();
  let best = null, punkte = 0;
  for (const k of daten.kostenarten) {
    if (k.ausgeblendet && !daten.buchungen.some(b => b.kostenartId === k.id)) continue;
    let p = 0;
    for (const w of woerterVon(k.name)) if (w.length >= 4 ? t.includes(w) : new RegExp(`\\b${w}\\b`).test(t)) p += w.length >= 6 ? 2 : 1;
    if (k.vertragsnummer && t.replace(/\s/g, '').includes(String(k.vertragsnummer).replace(/\s/g, ''))) p += 5;
    if (bereichId && k.bereichId === bereichId) p += p ? 1 : 0;
    if (p > punkte) { punkte = p; best = k; }
  }
  return punkte >= 2 ? best : null;
}

const sauber = s => String(s || '').normalize('NFC').replace(/[äÄöÖüÜß]/g, c => ({ ä: 'ae', Ä: 'Ae', ö: 'oe', Ö: 'Oe', ü: 'ue', Ü: 'Ue', ß: 'ss' })[c]).replace(/[^A-Za-z0-9-]+/g, '').slice(0, 30);

/** Dateiname nach Schema Jahr_Bereich_Thema_Absender_Art.ext */
export function belegName({ jahr, bereichName, thema, absender, art, endung = 'pdf' }) {
  return [jahr, bereichName, thema, absender, art].map(sauber).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join('_') + '.' + endung;
}

/**
 * Text eines Belegs auswerten.
 * Liefert { art, absender, thema, datum, betrag, guthaben, bereichId, kostenartId, jahr, name }
 */
export function analysiereBelegText(text, daten, { dateiname = '', heute = heuteIso() } = {}) {
  const t = `${text || ''}\n${dateiname.replace(/[_.-]+/g, ' ')}`;
  const art = (ART_MUSTER.find(([, re]) => re.test(t)) || ['Beleg'])[0];
  const thema = (THEMEN.find(([, re]) => re.test(t)) || [''])[0];
  const absenderListe = [...ABSENDER];
  let absender = absenderListe.find(a => new RegExp(`(^|[^a-zäöü])${a.replace(/[.&]/g, m => '\\' + m)}([^a-zäöü]|$)`, 'i').test(t)) || '';
  if (!absender) {
    const zeile = (text || '').split(/\r?\n/).map(z => z.trim()).find(z => /\b(gmbh|ag|kg|e\.?\s?v\.?|stadt|gemeinde|amt)\b/i.test(z) && z.length < 60);
    if (zeile) absender = zeile.replace(/\s*(gmbh|ag|kg|& co\.?).*$/i, '').trim();
  }
  const datum = datumAusText(t, heute);
  const b = betragAusText(text || '');
  const bereichId = bereichAusText(t, daten);
  const k = kostenartAusText(t, daten, bereichId);
  const bereich = bereichId || k?.bereichId || null;
  const jahrAusName = /\b(20\d{2})\b/.exec(dateiname)?.[1];
  const jahr = datum ? (art === 'Jahresabrechnung' || art === 'Bescheid') && jahrAusName ? +jahrAusName : +datum.slice(0, 4) : jahrAusName ? +jahrAusName : +heute.slice(0, 4);
  const endung = (/\.([a-z0-9]{2,4})$/i.exec(dateiname)?.[1] || 'pdf').toLowerCase();
  const bereichName = daten.bereiche.find(x => x.id === bereich)?.name || '';
  return {
    art, absender, thema: thema || '', datum, betrag: b?.betrag ?? null, guthaben: !!b?.guthaben,
    bereichId: bereich, kostenartId: k?.id || null, jahr,
    name: belegName({ jahr, bereichName, thema: thema || (k ? k.name.split(/\s+/)[0] : ''), absender, art, endung }),
  };
}

/** Buchungen, zu denen ein Beleg passen könnte (gleicher Betrag, zeitnah) */
export function passendeBuchungen(daten, beleg, { tage = 75 } = {}) {
  if (beleg.betrag === null || beleg.betrag === undefined) return [];
  const c = Math.abs(inCent(beleg.betrag));
  const bezug = beleg.datum || `${beleg.jahr}-06-30`;
  const ms = iso => Date.parse(iso + 'T12:00:00Z');
  return daten.buchungen
    .filter(b => Math.abs(inCent(b.betrag)) === c && (!beleg.bereichId || b.bereichId === beleg.bereichId) && Math.abs(ms(b.datum) - ms(bezug)) <= tage * 864e5)
    .sort((a, b) => (a.status === 'geplant') - (b.status === 'geplant') || Math.abs(ms(a.datum) - ms(bezug)) - Math.abs(ms(b.datum) - ms(bezug)));
}

/** Checkliste je Bereich: welcher Punkt ist durch einen Beleg im Jahr abgedeckt? */
export function belegCheckliste(daten, jahr) {
  const liste = daten.einstellungen?.belegCheckliste || {};
  const out = [];
  for (const b of [...daten.bereiche].sort((x, y) => x.sort - y.sort)) {
    const punkte = liste[b.id] || [];
    if (!punkte.length) continue;
    const belege = (daten.belege || []).filter(x => x.jahr === jahr && x.bereichId === b.id);
    out.push({ bereich: b, punkte: punkte.map(p => {
      const w = p.toLowerCase();
      const treffer = belege.filter(x => x.checkpunkt === p || (!x.checkpunkt && `${x.name} ${x.absender} ${x.art} ${x.thema || ''}`.toLowerCase().includes(w.slice(0, Math.max(4, w.length - 2)))));
      return { punkt: p, belege: treffer, vorhanden: treffer.length > 0 };
    }) });
  }
  return out;
}

/** Ablagepfad in Drive: Belege/<Jahr>/<Bereich> */
export const ablagePfad = (daten, beleg) => ['Belege', String(beleg.jahr || 'ohne Jahr'), daten.bereiche.find(b => b.id === beleg.bereichId)?.name || 'Ohne Bereich'];
