// Umsätze per Kopieren & Einfügen: Text aus der Umsatzliste des Online-Bankings lesen,
// schon vorhandene Umsätze erkennen und das Konto (die Bank) selbst bestimmen.
import { leseKontoauszug, leseZahl, leseDatum, ibanAusText } from './csv.js';
import { indexe, kontoWirkung } from '../../core/calc.js';

const MONATE = { jan: 1, feb: 2, mar: 3, maer: 3, mrz: 3, apr: 4, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
const klein = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');

/** Betrag als eigenes Feld: "-1.292,35 EUR", "− 1.292,35 €", "1.292,35-", "+800,00" (immer mit Komma und zwei Nachkommastellen) */
const BETRAG = /^([+\-−–]\s?)?\d{1,3}(\.\d{3})*,\d{2}\s?(-)?\s?(eur|€)?$|^([+\-−–]\s?)?\d+,\d{2}\s?(-)?\s?(eur|€)?$/i;
export function leseBetragFeld(t) {
  const s = String(t || '').trim().replace(/[−–]/g, '-').replace(/ /g, ' ');
  if (!BETRAG.test(s)) return null;
  return leseZahl(s.replace(/^([+-])\s/, '$1'));
}

/** Datum als eigenes Feld: 30.11.2026, 30.11.26, „Montag, 30. November 2026“, „30. Nov. 2026“, „Heute“, „Gestern“ */
export function leseDatumFeld(t, heute = new Date()) {
  const s = String(t || '').trim();
  const kurz = leseDatum(s);
  if (kurz) return kurz;
  const k = klein(s).replace(/^(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag),?\s*/, '');
  if (k === 'heute' || k === 'gestern' || k === 'vorgestern') {
    const d = new Date(heute); d.setDate(d.getDate() - (k === 'heute' ? 0 : k === 'gestern' ? 1 : 2));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const m = /^(\d{1,2})\.?\s+([a-z]{3,9})\.?\s+(\d{4})$/.exec(k);
  if (!m) return null;
  const mo = MONATE[m[2].slice(0, 4)] || MONATE[m[2].slice(0, 3)];
  if (!mo || +m[1] < 1 || +m[1] > 31) return null;
  return `${m[3]}-${String(mo).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
}

const UMSATZART = /^(lastschrift|basislastschrift|folgelastschrift|erstlastschrift|ueberweisung|echtzeitueberweisung|dauerauftrag|dauerauftragsbelast|gutschrift|gutschr\.? ueberweisung|zinsen\/entgelte|entgelt|abschluss|kartenzahlung|kartenzahlung girocard|auszahlung|einzahlung|bargeldauszahlung|gehalt\/rente|sepa-ueberweisung|sepa-lastschrift|retoure|storno)$/;
const KOPFWORT = /^(buchungstag|buchungsdatum|wertstellung|valuta|valutadatum|datum|umsatzart|buchungstext|verwendungszweck|betrag|betrag \(eur\)|waehrung|eur|€|empfaenger|auftraggeber|sender|kategorie|details|umsatzdetails|name|beschreibung|art|iban kontoinhaber|vorgemerkt|vorgemerkte umsaetze|gebuchte umsaetze|umsaetze|mehr anzeigen|weitere umsaetze laden)$/;
const SALDO = /kontostand|saldo|verfuegbar|dispositionskredit|kreditlinie/;

/**
 * Freie Liste lesen (jede Tabellenzelle bzw. Zeile ist ein Feld). Ein Datum gilt bis zum nächsten Datum,
 * ein Betrag schließt einen Umsatz ab; der Text davor ist Name (erste Zeile) und Verwendungszweck (Rest).
 */
export function leseListe(text, heute = new Date()) {
  const felder = [];
  for (const zeile of String(text || '').replace(/\r/g, '').split('\n')) {
    for (let f of zeile.split('\t')) {
      f = f.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
      if (!f) continue;
      // „30.11.2026 Max Muster …“ oder „Max Muster … -800,00 EUR“ in einer Zeile: Datum vorn und Betrag hinten abtrennen
      const vorn = /^(\d{1,2}\.\d{1,2}\.\d{2,4})\s+(.+)$/.exec(f);
      if (vorn) { felder.push(vorn[1]); f = vorn[2]; }
      // (nur mit Vorzeichen oder Währung, damit „Tilgung 1.218,13 Zinsen 74,22“ im Text bleibt)
      const hinten = /^(.*\S)\s+((?:[+\-−–]\s?\d{1,3}(?:\.\d{3})*,\d{2}\s?(?:EUR|€)?)|(?:[+\-−–]?\s?\d{1,3}(?:\.\d{3})*,\d{2}\s?-?\s?(?:EUR|€)))$/i.exec(f);
      if (hinten && leseBetragFeld(hinten[2]) !== null) { felder.push(hinten[1], hinten[2]); continue; }
      felder.push(f);
    }
  }
  const umsaetze = [];
  let datum = null, letztesWarDatum = false, puffer = [], betragZuerst = false, letzter = null;
  const neuerUmsatz = (betrag, teile) => {
    const art = teile.find(t => UMSATZART.test(klein(t))) || '';
    const rest = teile.filter(t => t !== art);
    const u = { datum, betrag, name: rest[0] || '', zweck: rest.slice(1).join(' '), text: art, saldo: null, zeile: umsaetze.length + 1 };
    u.iban = ibanAusText(rest.join(' '));
    umsaetze.push(u);
    return u;
  };
  for (const f of felder) {
    const k = klein(f);
    const d = leseDatumFeld(f, heute);
    if (d) {
      if (!letztesWarDatum) datum = d; // zweites Datum direkt dahinter = Wertstellung
      letztesWarDatum = true;
      if (!betragZuerst) puffer = puffer.filter(t => !SALDO.test(klein(t)));
      continue;
    }
    letztesWarDatum = false;
    const b = leseBetragFeld(f);
    if (b !== null) {
      if (puffer.some(t => SALDO.test(klein(t)))) { puffer = []; continue; } // Kontostand, kein Umsatz
      if (!datum || b === 0) { puffer = []; continue; }
      if (!puffer.length && !umsaetze.length) betragZuerst = true;
      letzter = neuerUmsatz(b, betragZuerst ? [] : puffer);
      puffer = [];
      continue;
    }
    if (KOPFWORT.test(k)) continue;
    if (betragZuerst && letzter) {
      if (SALDO.test(k)) continue;
      if (!letzter.text && UMSATZART.test(k)) letzter.text = f;
      else if (!letzter.name) letzter.name = f;
      else letzter.zweck = (letzter.zweck + ' ' + f).trim();
      if (!letzter.iban) letzter.iban = ibanAusText(f);
    } else puffer.push(f);
  }
  return umsaetze;
}

/**
 * Eingefügten Text lesen: als Tabelle mit Kopfzeile (z. B. kopierter CSV-Inhalt) oder als freie Liste.
 * Ergebnis: { art: 'tabelle'|'liste', umsaetze, vorlage, kontoIban }
 */
export function leseEingefuegt(text, heute = new Date()) {
  const liste = leseListe(text, heute);
  let tabelle = null;
  try {
    const r = leseKontoauszug(text);
    const ok = r.spalten.datum !== undefined && (r.spalten.betrag !== undefined || r.spalten.soll !== undefined || r.spalten.haben !== undefined);
    if (ok && r.umsaetze.length) tabelle = r;
  } catch { /* kein Tabellenformat */ }
  if (tabelle && (tabelle.vorlage || (tabelle.spalten.name !== undefined && tabelle.umsaetze.length >= liste.length) || !liste.length)) {
    return { art: 'tabelle', umsaetze: tabelle.umsaetze, vorlage: tabelle.vorlage, kontoIban: tabelle.kontoIban || '' };
  }
  return { art: 'liste', umsaetze: liste, vorlage: null, kontoIban: '' };
}

/** Kurzform eines Umsatzschlüssels: konto|datum|cent */
const kern = s => s.split('|').slice(0, 3).join('|');

/**
 * Welche eingefügten Umsätze sind schon da? Verglichen wird Konto + Datum + Betrag auf den Cent
 * (der Text aus der Liste weicht vom CSV-Text ab). Gleiche Beträge am selben Tag zählen einzeln:
 * zwei Abhebungen à 200 € sind nur dann „schon da“, wenn auch zwei vorhanden sind.
 * Vorhanden = schon eingelesen (Prüfliste oder erledigt) oder von Hand mit genau diesem Konto und Datum gebucht.
 * Liefert ein Array mit true/false je Umsatz.
 */
export function schonVorhanden(daten, kontoId, umsaetze) {
  const vorrat = new Map();
  const plus = k => vorrat.set(k, (vorrat.get(k) || 0) + 1);
  for (const s of daten.bankErledigt || []) if (s.startsWith(kontoId + '|')) plus(kern(s));
  for (const u of daten.bankOffen || []) if (u.kontoId === kontoId) plus(kern(u.schluessel));
  const idx = indexe(daten);
  const schonImSchluessel = new Set([...(daten.bankErledigt || []), ...(daten.bankOffen || []).map(u => u.schluessel)]);
  for (const b of daten.buchungen || []) {
    if (b.status !== 'bezahlt' || b.kontoId !== kontoId) continue;
    if (b.bankSchluessel && schonImSchluessel.has(b.bankSchluessel)) continue; // schon über den Schlüssel gezählt
    if (b.teilNr > 1) continue;
    plus(`${kontoId}|${b.datum}|${kontoWirkung(b, idx)}`);
  }
  return umsaetze.map(u => {
    const k = `${kontoId}|${u.datum}|${Math.round(u.betrag * 100)}`;
    const n = vorrat.get(k) || 0;
    if (n > 0) { vorrat.set(k, n - 1); return true; }
    return false;
  });
}

/** Schlüssel eines eingefügten Umsatzes („~“ markiert: Text aus der Liste, nicht aus der CSV) */
export function einfuegeSchluessel(kontoId, u, n = 0) {
  const t = klein(`${u.name} ${u.zweck}`).replace(/[^a-z0-9]/g, '').slice(0, 60);
  return `${kontoId}|${u.datum}|${Math.round(u.betrag * 100)}|~${t}|${n}`;
}

/**
 * Konto (Bank) selbst erkennen. Reihenfolge: IBAN eines Kontos im Text, Bank-Vorlage der Kopfzeile,
 * Bankname im Text, sonst das Konto, bei dem die meisten Umsätze schon vorhanden sind.
 * Liefert { kontoId, grund } oder null.
 */
export function erkenneKonto(daten, text, gelesen, konten) {
  const kompakt = String(text || '').toUpperCase().replace(/\s+/g, '');
  const iban = konten.find(k => k.iban && (kompakt.includes(k.iban.replace(/\s/g, '').toUpperCase()) || gelesen.kontoIban === k.iban.replace(/\s/g, '').toUpperCase()));
  if (iban) return { kontoId: iban.id, grund: 'an der IBAN' };
  const nachName = id => konten.find(k => klein(k.name).includes(id));
  if (gelesen.vorlage && nachName(gelesen.vorlage.id)) return { kontoId: nachName(gelesen.vorlage.id).id, grund: `an der Vorlage ${gelesen.vorlage.name}` };
  const t = klein(text);
  for (const bank of ['commerzbank', 'sparkasse', 'volksbank']) if (t.includes(bank) && nachName(bank)) return { kontoId: nachName(bank).id, grund: `am Banknamen im Text` };
  let best = null, bestN = 0, gleich = false;
  for (const k of konten) {
    const n = schonVorhanden(daten, k.id, gelesen.umsaetze).filter(Boolean).length;
    if (n > bestN) { best = k; bestN = n; gleich = false; } else if (n && n === bestN) gleich = true;
  }
  if (best && !gleich) return { kontoId: best.id, grund: `an ${bestN} schon vorhandenen Umsätzen` };
  // Typisch für die Commerzbank: „End-to-End-Ref.“ im Buchungstext
  if (/end-to-end-ref\./i.test(text) && nachName('commerzbank')) return { kontoId: nachName('commerzbank').id, grund: 'am Buchungstext (typisch Commerzbank)' };
  return null;
}
