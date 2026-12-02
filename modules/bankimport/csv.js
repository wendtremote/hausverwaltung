// CSV-Kontoauszüge lesen: Zeichensatz, Trennzeichen, Kopfzeile und Spalten erkennen.
// Allgemein für jede Bank; feste Vorlagen je Bank (VORLAGEN) gehen vor, wenn ihre Kopfzeile erkannt wird.

/** Bytes in Text: UTF-8, sonst Windows-1252 (typisch für deutsche Banken) */
export function dekodiere(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1252').decode(u8); }
}

/** Eine CSV-Zeile bzw. den ganzen Text in Felder zerlegen (Anführungszeichen, Zeilenumbrüche in Feldern) */
export function zerlegeCsv(text, trenner) {
  const zeilen = [];
  let feld = '', zeile = [], inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { feld += '"'; i++; } else inQ = false; }
      else feld += c;
    } else if (c === '"') inQ = true;
    else if (c === trenner) { zeile.push(feld); feld = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      zeile.push(feld); zeilen.push(zeile); zeile = []; feld = '';
    } else feld += c;
  }
  if (feld !== '' || zeile.length) { zeile.push(feld); zeilen.push(zeile); }
  return zeilen.map(z => z.map(f => f.trim())).filter(z => z.some(f => f !== ''));
}

export function erkenneTrenner(text) {
  const probe = text.split(/\r?\n/).slice(0, 30).join('\n');
  const kandidaten = [';', ',', '\t', '|'];
  let best = ';', bestWert = -1;
  for (const t of kandidaten) {
    const z = zerlegeCsv(probe, t);
    const breiten = z.map(r => r.length).filter(n => n > 1);
    if (!breiten.length) continue;
    // häufigste Spaltenzahl × wie oft sie vorkommt
    const zaehl = new Map();
    for (const b of breiten) zaehl.set(b, (zaehl.get(b) || 0) + 1);
    const [n, oft] = [...zaehl.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    const wert = n * oft;
    if (wert > bestWert) { bestWert = wert; best = t; }
  }
  return best;
}

/** Bekannte Spaltenüberschriften (klein, ohne Umlaute/Sonderzeichen verglichen) */
const MUSTER = {
  datum: [/^buchungstag$/, /^buchungsdatum$/, /^datum$/, /^buchung$/, /^booking ?date$/, /^date$/],
  valuta: [/^valuta/, /^wertstellung/, /^wert$/],
  betrag: [/^betrag/, /^umsatz/, /^amount/, /^betrag \(eur\)$/],
  soll: [/^soll/, /^ausgang/, /^belastung/, /^lastschrift/],
  haben: [/^haben/, /^eingang/, /^gutschrift/],
  name: [/beguenstigter|zahlungspflichtiger/, /^name/, /empfaenger|auftraggeber/, /^gegenpartei/, /^zahlungsempfaenger/, /^payee/],
  iban: [/^iban/, /kontonummer\/iban/, /^konto(nummer)?$/, /^gegenkonto/],
  zweck: [/verwendungszweck/, /^zweck/, /^buchungsdetails/, /^beschreibung/, /^vorgang/, /^reference/],
  text: [/^buchungstext/, /^umsatzart/, /^transaktionstyp/, /^art$/],
  saldo: [/^saldo/, /^kontostand/],
};
export const SPALTEN = {
  datum: 'Buchungsdatum', valuta: 'Valuta (optional)', betrag: 'Betrag (+/−)', soll: 'Soll / Ausgang (falls getrennt)', haben: 'Haben / Eingang (falls getrennt)',
  name: 'Name (Empfänger/Auftraggeber)', name2: 'Name, 2. Spalte (z. B. Sender)', iban: 'IBAN Gegenkonto', zweck: 'Verwendungszweck', text: 'Buchungstext / Umsatzart', details: 'Langer Buchungstext (optional)', saldo: 'Saldo nach Buchung', eigeneIban: 'IBAN des eigenen Kontos',
};

const norm = s => (s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9/() ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Feste Vorlagen je Bank, erkannt an der Kopfzeile. Spalten werden über ihre Überschrift gefunden.
 * Zusätzliche Felder: name2 (zweite Namensspalte, z. B. Sender), details (langer Buchungstext),
 * eigeneIban (IBAN des eigenen Kontos, nicht des Gegenkontos), kategorie (Kategorie der Bank).
 */
export const VORLAGEN = [
  {
    id: 'commerzbank', name: 'Commerzbank',
    passt: n => ['iban kontoinhaber', 'umsatzart', 'buchungstext', 'verwendungszweck'].every(x => n.includes(x)),
    spalten: { datum: 'buchungstag', valuta: 'wertstellung', text: 'umsatzart', details: 'buchungstext', betrag: 'betrag', eigeneIban: 'iban kontoinhaber', kategorie: 'kategorie', name2: 'sender', name: 'empfaenger', zweck: 'verwendungszweck' },
  },
  {
    // Volksbank / VR-Bank (Export „Umsätze“ im neuen Online-Banking): neueste Buchung oben, Saldo je Zeile.
    // „IBAN Auftragskonto“ ist das eigene Konto, das Gegenkonto steht in „IBAN Zahlungsbeteiligter“.
    // Die Zeile „Abschluss“ ist das Kontoentgelt und wird wie jeder andere Umsatz übernommen.
    id: 'volksbank', name: 'Volksbank',
    passt: n => ['iban auftragskonto', 'name zahlungsbeteiligter', 'iban zahlungsbeteiligter', 'verwendungszweck'].every(x => n.includes(x)),
    spalten: { datum: 'buchungstag', valuta: 'valutadatum', name: 'name zahlungsbeteiligter', iban: 'iban zahlungsbeteiligter', text: 'buchungstext', zweck: 'verwendungszweck', betrag: 'betrag', saldo: 'saldo nach buchung', eigeneIban: 'iban auftragskonto', kategorie: 'kategorie' },
  },
];

/** Bank-Vorlage zur Kopfzeile: { id, name, spalten } oder null */
export function erkenneVorlage(kopf) {
  const n = (kopf || []).map(norm);
  const v = VORLAGEN.find(x => x.passt(n));
  if (!v) return null;
  const spalten = {};
  for (const [feld, titel] of Object.entries(v.spalten)) { const i = n.indexOf(titel); if (i >= 0) spalten[feld] = i; }
  return { id: v.id, name: v.name, spalten };
}

const IBAN = /\b([A-Z]{2}\d{2}[A-Z0-9]{11,30})\b/g;
/** Prüfziffer einer IBAN (Modulo 97) – trennt echte IBANs von Gläubiger-IDs und Aktenzeichen */
export function ibanGueltig(iban) {
  const t = String(iban || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(t) || (t.startsWith('DE') && !/^DE\d{20}$/.test(t))) return false;
  const z = (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55));
  let r = 0;
  for (const c of z) r = (r * 10 + +c) % 97;
  return r === 1;
}
/** Erste gültige IBAN im Text, die nicht die eigene ist */
export function ibanAusText(text, eigene = '') {
  for (const m of String(text || '').toUpperCase().matchAll(IBAN)) if (m[1] !== eigene && ibanGueltig(m[1])) return m[1];
  return '';
}

/** Kopfzeile suchen (Banken setzen oft einige Zeilen Kontoinformationen davor) */
export function findeKopf(zeilen) {
  let best = 0, bestWert = -1;
  for (let i = 0; i < Math.min(zeilen.length, 40); i++) {
    const z = zeilen[i].map(norm);
    let treffer = 0;
    for (const muster of Object.values(MUSTER)) if (z.some(f => muster.some(m => m.test(f)))) treffer++;
    if (treffer > bestWert) { bestWert = treffer; best = i; }
  }
  return bestWert >= 2 ? best : 0;
}

/** Spalten automatisch zuordnen: { datum: index, betrag: index, … } */
export function ratSpalten(kopf) {
  const n = kopf.map(norm);
  const out = {};
  const belegt = new Set();
  for (const [feld, muster] of Object.entries(MUSTER)) {
    for (const m of muster) {
      const i = n.findIndex((f, j) => !belegt.has(j) && m.test(f));
      if (i >= 0) { out[feld] = i; belegt.add(i); break; }
    }
  }
  return out;
}

/** Deutsches oder englisches Zahlformat lesen: "-1.234,56", "1234.56", "1.234,56 EUR", "(12,00)" */
export function leseZahl(s) {
  if (s === undefined || s === null) return null;
  let t = String(s).replace(/\s|EUR|€/gi, '');
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (t.endsWith('-')) { neg = true; t = t.slice(0, -1); }
  if (t.startsWith('+')) t = t.slice(1);
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1); }
  if (/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(t) || /^\d+,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const v = +t;
  return Math.round((neg ? -v : v) * 100) / 100;
}

/** Datum lesen: 31.12.2026, 31.12.26, 2026-12-31, 31/12/2026 */
export function leseDatum(s) {
  const t = String(s || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{2,4})$/.exec(t);
  if (!m) return null;
  let j = +m[3]; if (j < 100) j += 2000;
  const mo = +m[2], d = +m[1];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${j}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * CSV-Text lesen. zuordnung (optional) überschreibt die erkannten Spalten.
 * Ergebnis: { trenner, kopfZeile, kopf, spalten, umsaetze: [{datum, betrag, name, iban, zweck, text, saldo, roh}], fehler: [] }
 */
export function leseKontoauszug(text, zuordnung = null) {
  const trenner = zuordnung?.trenner || erkenneTrenner(text);
  const zeilen = zerlegeCsv(text, trenner);
  const kopfZeile = zuordnung?.kopfZeile ?? findeKopf(zeilen);
  const kopf = zeilen[kopfZeile] || [];
  const vorlage = erkenneVorlage(kopf);
  const geraten = vorlage ? vorlage.spalten : ratSpalten(kopf);
  // Gespeicherte Zuordnung gilt, wenn sie zur Datei passt (eine ältere, nur geratene Zuordnung ersetzt die Bank-Vorlage)
  const gespeichert = zuordnung?.spalten && zuordnung.signatur === signatur(kopf) && !(vorlage && zuordnung.spalten.eigeneIban === undefined);
  const spalten = gespeichert ? { ...zuordnung.spalten } : { ...geraten };
  const umsaetze = [], fehler = [];
  let kontoIban = '', infoZeilen = 0;
  for (let i = kopfZeile + 1; i < zeilen.length; i++) {
    const z = zeilen[i];
    const wert = f => (spalten[f] !== undefined && spalten[f] !== null && spalten[f] !== '' ? z[+spalten[f]] : undefined);
    const datum = leseDatum(wert('datum')) || leseDatum(wert('valuta'));
    let betrag = leseZahl(wert('betrag'));
    if (betrag === null && (spalten.soll !== undefined || spalten.haben !== undefined)) {
      const s = leseZahl(wert('soll')), hb = leseZahl(wert('haben'));
      if (s !== null || hb !== null) betrag = Math.round(((hb || 0) - Math.abs(s || 0)) * 100) / 100;
    }
    if (!datum && betrag === null) continue; // Leer- oder Summenzeile
    if (!datum || betrag === null) { fehler.push({ zeile: i + 1, text: z.join(' | ') }); continue; }
    if (betrag === 0) { infoZeilen++; continue; } // Hinweis der Bank ohne Geldbewegung
    const eigene = (wert('eigeneIban') || '').replace(/\s+/g, '').toUpperCase();
    if (eigene && !kontoIban) kontoIban = eigene;
    const n1 = wert('name') || '', n2 = wert('name2') || '';
    const zweck = (wert('zweck') || '').replace(/\s+/g, ' ');
    const details = (wert('details') || '').replace(/\s+/g, ' ');
    let iban = (wert('iban') || '').replace(/\s+/g, '').toUpperCase();
    if (!iban && (spalten.details !== undefined || spalten.iban === undefined)) iban = ibanAusText(zweck, eigene) || ibanAusText(details, eigene);
    const u = {
      datum, betrag,
      name: (betrag > 0 ? n2 || n1 : n1 || n2) || (details && zweck && details.includes(zweck) ? details.slice(0, details.indexOf(zweck)).trim() : ''),
      iban, zweck: zweck || details,
      text: wert('text') || '',
      saldo: leseZahl(wert('saldo')),
      zeile: i + 1,
    };
    if (details && details !== u.zweck) u.details = details;
    if (wert('kategorie')) u.kategorie = wert('kategorie');
    umsaetze.push(u);
  }
  return { trenner, kopfZeile, kopf, spalten, geraten, vorlage: vorlage ? { id: vorlage.id, name: vorlage.name } : null, kontoIban, infoZeilen, umsaetze, fehler };
}

/** Wiedererkennung einer Bank-Datei an ihren Spaltenüberschriften */
export function signatur(kopf) { return (kopf || []).map(norm).join('|'); }

/** Eindeutiger Schlüssel eines Umsatzes für den Dublettenschutz (n = laufende Nummer gleicher Umsätze in einer Datei) */
export function umsatzSchluessel(kontoId, u, n = 0) {
  const t = norm(`${u.name} ${u.zweck}`).replace(/\s/g, '').slice(0, 60);
  return `${kontoId}|${u.datum}|${Math.round(u.betrag * 100)}|${t}|${n}`;
}
