// Prüfliste des CSV-Imports: Vorschläge je Umsatz, Regeln, Übernahme als Buchungen.
import { inCent } from '../../core/format.js';
import { indexe, artVon, kontoWirkung } from '../../core/calc.js';
import { neueBuchung, neueKostenart, neueRegel, neuesDarlehen } from '../../core/model.js';
import { darlehenVerlauf, darlehenVorschlaege } from '../darlehen/rechnen.js';
import { BARGELD, bargeldKostenart, loeseKostenart, bargeldTeilen } from '../../core/bargeld.js';

export const DOPPEL_TEXT = 'Betrag möglicherweise schon aufgenommen oder doppelt';

const norm = s => (s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
const tage = (a, b) => Math.abs((new Date(a) - new Date(b)) / 864e5);
const ALLGEMEIN = new Set(['darlehen', 'zinsen', 'tilgung', 'kosten', 'miete', 'summe', 'rechnung', 'abschlag', 'zahlung', 'gmbh', 'stadt', 'versicherung', 'energie', 'haus', 'konto', 'sonstige', 'privat', 'strasse', 'str', 'oberhausen', 'duisburg', 'nebenkosten', 'vorauszahlung', 'eingang', 'ausgang', 'bank',
  'commerzbank', 'sparkasse', 'volksbank', 'und', 'der', 'die', 'das', 'fuer', 'von', 'mit', 'eur', 'gbr', 'zum', 'zur', 'vom', 'ein', 'per', 'sepa', 'lastschrift', 'gutschrift', 'ueberweisung', 'dauerauftrag']);

/** Andere Wörter der Banken für dieselbe Sache */
const SYNONYME = [[/grundbesitzabgabe|grundabgabe/, 'grundsteuer'], [/abfallgebuehr|muellgebuehr/, 'muellabfuhr']];

/** Bereiche, deren Straße (aus der Beschreibung) im Text vorkommt – auch abgekürzt oder getrennt („GARTENSTR.“, „GART ENSTRASSE“) */
export function bereicheImText(daten, text) {
  const ohne = text.replace(/\s/g, '');
  const ids = new Set();
  for (const b of daten.bereiche || []) {
    for (const w of norm(b.beschreibung).split(' ')) {
      const stamm = w.replace(/(strasse|str|weg|platz|allee)$/, '');
      if (/^[a-z]{5,}$/.test(stamm) && ohne.includes(stamm)) ids.add(b.id);
    }
  }
  return ids;
}

/** Text eines Umsatzes für den Vergleich */
export function umsatzText(u) { return norm(`${u.name} ${u.zweck} ${u.text}`); }

function woerter(name) {
  return norm(name).split(' ').filter(w => (w.length >= 3 && !ALLGEMEIN.has(w) && !/^\d+$/.test(w)) || /^\d{6,}$/.test(w));
}
/** Kommt das Wort im Text vor? Kurze Wörter (z. B. RWW, LVM) nur als ganzes Wort */
const hatWort = (text, w) => (w.length <= 3 ? (' ' + text + ' ').includes(' ' + w + ' ') : text.includes(w));

/** Passt eine Regel auf den Umsatz? */
export function regelPasst(r, u, kontoId) {
  if (!r.enthaelt || !r.kostenartId) return false;
  if (r.kontoId && r.kontoId !== kontoId) return false;
  if (r.richtung === 'ein' && u.betrag < 0) return false;
  if (r.richtung === 'aus' && u.betrag > 0) return false;
  const such = norm(r.enthaelt);
  if (!such) return false;
  const feld = r.feld === 'name' ? norm(u.name) : r.feld === 'zweck' ? norm(u.zweck) : r.feld === 'iban' ? norm(u.iban) : umsatzText(u) + ' ' + norm(u.iban);
  if (feld.includes(such)) return true;
  // Filial- oder Terminalnummern („0652 EDEKA …“) gehören nicht zur Regel: ohne kurze Zahlen noch einmal vergleichen
  if (r.feld === 'iban') return false;
  const ohneNr = such.split(' ').filter(w => !/^\d{1,5}$/.test(w)).join(' ');
  return ohneNr !== such && ohneNr.length >= 3 && feld.includes(ohneNr);
}

/**
 * Aufteilung Einkauf + Bargeld, die die Bank in den Text schreibt (Bargeld an der Kasse),
 * z. B. Volksbank „Zahlung 86,20 EUR Auszahlung 200,00 EUR“. Ergebnis in Cent { einkauf, bar } oder null.
 */
export function bargeldAusText(u) {
  const t = `${u.name || ''} ${u.zweck || ''} ${u.details || ''}`.replace(/\s+/g, ' ');
  const z = '(\\d{1,3}(?:\\.\\d{3})*,\\d{2}|\\d+,\\d{2})';
  const ein = '(?:zahlung|einkauf|umsatz|warenwert)', bar = '(?:auszahlung|bargeld|bargeldauszahlung|cashback|barauszahlung)';
  const c = x => Math.round(+x.replace(/\./g, '').replace(',', '.') * 100);
  let m = new RegExp(`(?<![a-z])${ein}:?\\s*${z}\\s*(?:eur|€)?[\\s,;/+]*(?:und\\s*)?${bar}:?\\s*${z}`, 'i').exec(t);
  if (m) return { einkauf: c(m[1]), bar: c(m[2]) };
  m = new RegExp(`${bar}:?\\s*${z}\\s*(?:eur|€)?[\\s,;/+]*(?:und\\s*)?(?<![a-z])${ein}:?\\s*${z}`, 'i').exec(t);
  if (m) return { bar: c(m[1]), einkauf: c(m[2]) };
  return null;
}

// ---------------- Vertragsnummern (Versorger, Versicherungen …) ----------------
const NR_LABEL = '(?:vertrags?[ .-]?(?:konto)?[ .-]?(?:nummer|nr\\.?)?|vk[ .-]?(?:nr\\.?)?|kunden[ .-]?(?:nummer|nr\\.?|konto)|kd[ .-]?nr\\.?|kdnr\\.?|versicherungs[ .-]?(?:schein)?[ .-]?(?:nummer|nr\\.?)|vers[ .-]?nr\\.?|policen?[ .-]?(?:nummer|nr\\.?)|abnahmestelle|zaehlpunkt|z(?:ä|ae)hlernummer|buchungszeichen|kassenzeichen|objekt[ .-]?(?:nummer|nr\\.?))';
const NR_RE = new RegExp(`(?<![a-z])${NR_LABEL}\\s*[:.#]?\\s*([A-Z0-9][A-Z0-9/-]{3,24})`, 'gi');
const GRUPPEN_OHNE_NR = new Set(['darlehen_zins', 'darlehen_tilgung', 'umbuchung', 'miete']);
const nurNr = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Vertrags-, Kunden- oder Versicherungsnummern aus dem Bank-Text (mindestens 5 Ziffern, keine IBAN) */
export function vertragsnummernAusText(u) {
  const t = `${u.name || ''} ${u.zweck || ''} ${u.details || ''}`.replace(/\s+/g, ' ');
  const aus = new Set();
  for (const m of t.matchAll(NR_RE)) {
    const nr = m[1].replace(/[/-]+$/, '');
    if ((nr.match(/\d/g) || []).length < 5) continue;
    if (/^[A-Z]{2}\d{2}[A-Z0-9]{11,}$/i.test(nr)) continue; // IBAN
    aus.add(nr.toUpperCase());
  }
  return [...aus];
}

/** Hinterlegte Nummern einer Kostenart (Feld Vertragsnummer und beim Einlesen gelernte Nummern) */
export function nummernVon(k) {
  return [...new Set([...(k.bankNummern || []), ...(k.vertragsnummer && !GRUPPEN_OHNE_NR.has(k.gruppeId) ? String(k.vertragsnummer).split(/[,;]\s*/) : [])].map(nurNr).filter(n => n.length >= 5))];
}

/** Kommt die Nummer im Text als eigene Zeichenfolge vor (nicht Teil einer längeren Zahl)? */
function nummerImText(nr, text) {
  const roh = String(text || '').toUpperCase();
  const muster = nr.split('').map(c => c.replace(/[^A-Z0-9]/g, '')).join('[\\s./-]?');
  return new RegExp(`(?<![A-Z0-9])${muster}(?![0-9])`).test(roh);
}

/** Kostenarten, deren hinterlegte Nummer im Umsatz vorkommt; bei mehreren entscheidet der Bereich des Kontos */
export function kostenartenMitNummer(daten, kontoId, u) {
  const text = `${u.name || ''} ${u.zweck || ''} ${u.details || ''}`;
  let treffer = [];
  for (const k of daten.kostenarten) {
    if (k.ausgeblendet || GRUPPEN_OHNE_NR.has(k.gruppeId)) continue;
    const nr = nummernVon(k).find(n => nummerImText(n, text));
    if (nr) treffer.push({ k, nr });
  }
  if (treffer.length > 1) {
    const heimat = daten.konten.find(k => k.id === kontoId)?.heimatBereichId;
    const imBereich = treffer.filter(t => t.k.bereichId === heimat);
    if (imBereich.length === 1) treffer = imBereich;
    else { const laengste = Math.max(...treffer.map(t => t.nr.length)); treffer = treffer.filter(t => t.nr.length === laengste); }
  }
  return treffer;
}

/** Nummern aus dem Umsatz bei der Kostenart hinterlegen (bei anderen Kostenarten entfernt: die neue Zuordnung gilt). Liefert die Anzahl neuer Nummern. */
export function lerneNummern(d, k, u) {
  if (!k || GRUPPEN_OHNE_NR.has(k.gruppeId)) return 0;
  let n = 0;
  for (const nr of vertragsnummernAusText(u)) {
    const kurz = nurNr(nr);
    for (const x of d.kostenarten) if (x.id !== k.id && x.bankNummern?.length) x.bankNummern = x.bankNummern.filter(y => nurNr(y) !== kurz);
    if (nummernVon(k).includes(kurz)) continue;
    k.bankNummern = [...(k.bankNummern || []), nr];
    n++;
  }
  return n;
}

/** Kostenart für den Einkaufsteil: aus der Regel, aus früheren Aufteilungen beim selben Händler, sonst „Lebensmittel“ */
function einkaufKostenart(daten, u, regel, idx) {
  if (regel && idx.kostenart.has(regel.kostenartId)) return regel.kostenartId;
  const bargeld = k => !k || k.bargeld || /bar ?(geld)?-? ?abheb|bargeld/i.test(k.name);
  const haendler = woerter(u.name)[0];
  if (haendler) {
    const b = [...daten.buchungen].reverse().find(b => b.teilNr && b.bankName && norm(b.bankName).includes(haendler) && !bargeld(idx.kostenart.get(b.kostenartId)));
    if (b) return b.kostenartId;
  }
  const k = daten.kostenarten.find(k => k.bereichId === 'privat' && !k.ausgeblendet && /lebensmittel/i.test(k.name));
  return k?.id || null;
}

/** Wirkung (Cent, + = Geld kommt) einer Buchung, die aus dem Umsatz entstehen würde, passt zum Vorzeichen? */
const betragFuerArt = (art, cent) => (art === 'einnahme' ? cent : -cent);

/**
 * Vorschlag für einen Umsatz.
 * farbe: gruen (sicher), gelb (Vorschlag), weiss (unbekannt), gebucht (schon vorhanden, ausgeblendet)
 */
export function schlageVor(daten, kontoId, u, { idx = indexe(daten) } = {}) {
  const v = vorschlag(daten, kontoId, u, idx);
  if (v.farbe === 'gebucht') return v;
  const d = moeglichesDoppel(daten, kontoId, u, idx);
  if (!d) return v;
  return { ...v, farbe: v.farbe === 'gruen' ? 'gelb' : v.farbe, warnung: DOPPEL_TEXT, doppel: d };
}

/**
 * Gleicher Betrag schon gebucht (3 Tage) oder in einer anderen Zeile der Prüfliste (2 Tage)?
 * Liefert { art: 'buchung'|'pruefliste', id, datum } oder null. Christian entscheidet dann selbst (übernehmen oder ignorieren).
 */
export function moeglichesDoppel(daten, kontoId, u, idx = indexe(daten)) {
  const cent = inCent(u.betrag);
  const b = daten.buchungen.find(b => b.status === 'bezahlt' && (b.kontoId === kontoId || !b.kontoId) && (!b.bankSchluessel || b.bankSchluessel !== u.schluessel)
    && kontoWirkung(b, idx) === cent && tage(b.datum, u.datum) <= 3);
  if (b) return { art: 'buchung', id: b.id, datum: b.datum };
  const o = (daten.bankOffen || []).find(x => x.schluessel !== u.schluessel && x.kontoId === kontoId && inCent(x.betrag) === cent && tage(x.datum, u.datum) <= 2 && (x.zeile !== u.zeile || x.datei !== u.datei));
  if (o && u.schluessel && o.schluessel < u.schluessel) return { art: 'pruefliste', id: o.schluessel, datum: o.datum };
  return null;
}

function vorschlag(daten, kontoId, u, idx) {
  const cent = inCent(u.betrag);
  const konten = daten.konten;
  // 1. Umbuchung zwischen eigenen Konten (IBAN des Gegenkontos ist ein eigenes Konto)
  const eigen = u.iban && konten.find(k => k.id !== kontoId && k.iban && k.iban.replace(/\s+/g, '').toUpperCase() === u.iban);
  if (eigen) {
    const gegen = daten.buchungen.find(b => b.status === 'bezahlt' && b.kontoId === eigen.id && b.gegenKontoId === kontoId && kontoWirkung(b, idx) === -cent && tage(b.datum, u.datum) <= 5);
    if (gegen) return { farbe: 'gebucht', grund: `Gegenbuchung der Umbuchung vom ${eigen.name} ist schon vorhanden`, buchungId: gegen.id };
    return { farbe: 'gruen', grund: `Umbuchung ${cent < 0 ? 'an' : 'von'} eigenes Konto ${eigen.name}`, kostenartId: '_umbuchung', gegenKontoId: eigen.id };
  }
  // 2. Schon gebucht (gleicher Betrag, nahes Datum) wird nicht mehr still ausgeblendet, sondern als möglicher Doppel markiert (siehe schlageVor)
  // 3. Regel
  const regeln = [...(daten.regeln || [])].sort((a, b) => (b.kontoId ? 1 : 0) - (a.kontoId ? 1 : 0) || b.enthaelt.length - a.enthaelt.length);
  const regel = regeln.find(r => regelPasst(r, u, kontoId) && idx.kostenart.has(r.kostenartId));
  // 2b. Vertrags-/Kundennummer, die bei einer Kostenart hinterlegt ist: eindeutig
  const mitNr = kostenartenMitNummer(daten, kontoId, u);
  if (mitNr.length === 1) {
    const k = mitNr[0].k;
    const plan = daten.buchungen.filter(b => b.status === 'geplant' && b.kostenartId === k.id && (!b.kontoId || b.kontoId === kontoId) && tage(b.datum, u.datum) <= 12).sort((a, b) => tage(a.datum, u.datum) - tage(b.datum, u.datum))[0];
    return { farbe: 'gruen', grund: `Vertragsnummer ${mitNr[0].nr} → ${k.name}`, kostenartId: k.id, mieterId: k.mieterId || null, personId: k.personId || null, planBuchungId: plan?.id || null, nummer: mitNr[0].nr };
  }
  // 3a. Bargeld an der Kasse: Aufteilung laut Bank (geht jeder Rundungsregel vor)
  const barText = cent < 0 ? bargeldAusText(u) : null;
  if (barText && barText.bar > 0 && barText.einkauf > 0 && barText.bar + barText.einkauf === -cent) {
    const bk = bargeldKostenart(daten);
    const ek = einkaufKostenart(daten, u, regel, idx);
    const g = `Bargeld ${(barText.bar / 100).toFixed(2).replace('.', ',')} + Einkauf ${(barText.einkauf / 100).toFixed(2).replace('.', ',')} laut Bank`;
    if (ek) return { farbe: 'gruen', grund: g + ` → ${idx.kostenart.get(ek)?.name || 'Einkauf'}`, kostenartId: '_teile', regelId: regel?.id || null,
      teile: [{ kostenartId: bk?.id || BARGELD, cent: barText.bar }, { kostenartId: ek, cent: barText.einkauf }] };
    return { farbe: 'gelb', grund: g + ' – Kostenart für den Einkauf fehlt (bitte „✂ Aufteilen“)', frage: true };
  }
  // 4. Passende geplante Zahlung
  const geplant = daten.buchungen.filter(b => b.status === 'geplant' && (!b.kontoId || b.kontoId === kontoId) && tage(b.datum, u.datum) <= 12);
  const passtPlan = b => betragFuerArt(artVon(b, idx), cent) === inCent(b.betrag);
  if (regel?.bargeld) {
    // Aufteilungsregel: Bargeld auf volle Beträge abrunden, Rest ist Einkauf
    const t = bargeldTeilen(Math.abs(cent), regel.bargeld.runden || 100);
    const bk = bargeldKostenart(daten);
    if (!t.passt) return { farbe: 'gelb', grund: `Regel ${regelText(regel, idx)}: Betrag passt nicht zur Aufteilung (Bargeld auf volle ${regel.bargeld.runden || 100} €) – bitte selbst aufteilen oder zuordnen`, regelId: regel.id, frage: true };
    return { farbe: 'gruen', grund: `Regel: Bargeld ${(t.bar / 100).toFixed(2).replace('.', ',')} + Einkauf ${(t.rest / 100).toFixed(2).replace('.', ',')}`, kostenartId: '_teile', regelId: regel.id,
      teile: [{ kostenartId: bk?.id || BARGELD, cent: t.bar }, { kostenartId: regel.kostenartId, cent: t.rest }] };
  }
  if (regel) {
    const plan = geplant.filter(b => b.kostenartId === regel.kostenartId).sort((a, b) => tage(a.datum, u.datum) - tage(b.datum, u.datum))[0];
    return { farbe: 'gruen', grund: `Regel: ${regelText(regel, idx)}`, kostenartId: regel.kostenartId, mieterId: regel.mieterId, personId: regel.personId, regelId: regel.id, planBuchungId: plan?.id || null };
  }
  const exakt = geplant.filter(passtPlan).sort((a, b) => tage(a.datum, u.datum) - tage(b.datum, u.datum));
  if (exakt.length) {
    const b = exakt[0];
    return { farbe: exakt.length === 1 || tage(b.datum, u.datum) < tage(exakt[1].datum, u.datum) ? 'gruen' : 'gelb', grund: `geplante Zahlung vom ${b.datum.split('-').reverse().join('.')}`, kostenartId: b.kostenartId, mieterId: b.mieterId, personId: b.personId, planBuchungId: b.id };
  }
  const text = umsatzText(u);
  // 4b. Darlehensrate (eine Abbuchung = Zins + Tilgung): Vertragsnummer im Text, Aufteilung im Text oder Betrag = Rate
  if (cent < 0) {
    const v = darlehensVorschlag(daten, kontoId, u, geplant);
    if (v) return v;
  }
  // 5. Mieter am Namen erkennen (nur Eingänge)
  if (cent > 0) {
    for (const m of daten.mieter || []) {
      const ws = woerter(m.name).filter(w => !/^(\d?(eg|og|dg)|anbau|hochpaterre|hochparterre)$/.test(w));
      if (!ws.length || !ws.some(w => hatWort(text, w))) continue;
      // „Nebenkosten 2025“ ohne „Miete“ = Nachzahlung aus der Abrechnung
      const gruppe = /nebenkosten|betriebskosten|nachzahlung/.test(text) && !/\bmiete\b/.test(text) && daten.kostenarten.some(x => x.mieterId === m.id && x.gruppeId === 'nebenkosten') ? 'nebenkosten' : 'miete';
      const k = daten.kostenarten.find(x => x.mieterId === m.id && x.gruppeId === gruppe && !x.ausgeblendet) || daten.kostenarten.find(x => x.mieterId === m.id && x.gruppeId === gruppe);
      if (k) return { farbe: 'gelb', grund: `Mieter ${m.name}${gruppe === 'nebenkosten' ? ', Nebenkosten-Abrechnung' : ''}?`, kostenartId: k.id, mieterId: m.id };
    }
  }
  // 5b. Bargeld-Abhebung am Geldautomaten
  if (cent < 0 && /\b(bargeld|bargeldauszahlung|auszahlung gaa|geldautomat|gaa|atm|bar ?abhebung)\b/.test(text)) {
    const bk = bargeldKostenart(daten);
    return { farbe: 'gelb', grund: 'Bargeld-Abhebung?', kostenartId: bk?.id || BARGELD };
  }
  // 6. Frühere Umsätze mit gleichem Namen
  const nameN = norm(u.name);
  if (nameN.length >= 4) {
    const frueher = [...daten.buchungen].reverse().find(b => b.bankName && norm(b.bankName) === nameN && idx.kostenart.has(b.kostenartId));
    if (frueher) return { farbe: 'gelb', grund: 'wie frühere Zahlung an/von ' + u.name, kostenartId: frueher.kostenartId, mieterId: frueher.mieterId, personId: frueher.personId };
  }
  // 7. Name der Kostenart im Text; bei ähnlichem Betrag einer geplanten Zahlung bevorzugt
  let best = null;
  const textS = text + SYNONYME.filter(([re]) => re.test(text)).map(([, w]) => ' ' + w).join('');
  const hausImText = bereicheImText(daten, text);
  for (const k of daten.kostenarten) {
    // Darlehenszeilen nur über die Darlehensnummer (4b), nicht über Wörter wie die Straße im Namen
    if (k.ausgeblendet || k.gruppeId === 'darlehen_zins' || k.gruppeId === 'darlehen_tilgung') continue;
    const ws = woerter(k.name);
    const treffer = ws.filter(w => hatWort(textS, w));
    const n = treffer.length;
    if (!n) continue;
    const art = idx.gruppe.get(k.gruppeId)?.art;
    if ((art === 'einnahme' && cent < 0) || (art === 'ausgabe' && cent > 0)) continue;
    const plan = geplant.find(b => b.kostenartId === k.id && Math.abs(inCent(b.betrag) - Math.abs(cent)) <= Math.abs(cent) * 0.25);
    const wert = n * 10 + (plan ? 5 : 0) + Math.min(5, treffer.join('').length / 4) + (hausImText.has(k.bereichId) ? 3 : 0);
    if (!best || wert > best.wert) best = { wert, k, plan };
  }
  if (best) return { farbe: 'gelb', grund: best.plan ? `ähnlich geplanter Zahlung (${best.k.name})` : `Name passt zu „${best.k.name}“`, kostenartId: best.k.id, planBuchungId: best.plan?.id || null, mieterId: best.k.mieterId || null, personId: best.k.personId || null };
  return { farbe: 'weiss', grund: '' };
}

const euroText = c => (c / 100).toFixed(2).replace('.', ',');
const nurZiffern = s => norm(s).replace(/\s/g, '');
const NEU = 'neu:';

/**
 * Darlehen, auf die eine Rate gebucht werden kann: angelegte Darlehen und – noch nicht angelegt – Zins-/Tilgungs-Kostenarten
 * mit derselben Darlehensnummer (Name oder Feld Vertragsnummer). Diese bekommen die Id „neu:<bereich>:<nummer>“
 * und werden beim Übernehmen unter Darlehen angelegt.
 */
export function darlehenKandidaten(daten) {
  const angelegt = (daten.darlehen || []).filter(dl => !dl.erledigt && dl.zinsKostenartIds.length && dl.tilgungKostenartIds.length);
  const neu = darlehenVorschlaege(daten).filter(v => v.zinsKostenartIds.length && v.tilgungKostenartIds.length)
    .map(v => ({ ...neuesDarlehen({ ...v, id: NEU + v.bereichId + ':' + v.vertragsnummer }), neu: true }));
  return [...angelegt, ...neu];
}

/** Darlehen zu einer Id aus der Prüfliste (angelegt oder „neu:…“) */
export function findeDarlehen(daten, id) {
  return (daten.darlehen || []).find(x => x.id === id) || (id.startsWith(NEU) ? darlehenKandidaten(daten).find(x => x.id === id) : null) || null;
}

/** Vorschlag für eine Darlehensrate oder null */
function darlehensVorschlag(daten, kontoId, u, geplant) {
  const cent = inCent(u.betrag);
  // Nummer als eigene Ziffernfolge im Text (Leerzeichen dazwischen erlaubt, nicht Teil einer längeren Zahl wie einer Gläubiger-ID)
  // oder als Ende der IBAN des Gegenkontos (Sparkasse: Darlehenskonto = IBAN)
  const text = `${u.name} ${u.zweck} ${u.text} ${u.details || ''}`;
  const iban = (u.iban || '').replace(/\s/g, '');
  const kandidaten = darlehenKandidaten(daten);
  const mitNr = dl => {
    const nr = nurZiffern(dl.vertragsnummer);
    if (nr.length < 5 || !/^\d+$/.test(nr)) return nr.length >= 5 && nurZiffern(text).includes(nr);
    return new RegExp(`(?<![\\d])${nr.split('').join('\\s?')}(?![\\d])`).test(text) || (/^[A-Z]{2}\d{2}/.test(iban) && iban.endsWith(nr));
  };
  let treffer = kandidaten.filter(mitNr);
  // Gleiche Nummer in mehreren Bereichen: der Bereich des Kontos entscheidet
  if (treffer.length > 1) {
    const heimat = daten.konten.find(k => k.id === kontoId)?.heimatBereichId;
    const imBereich = treffer.filter(dl => dl.bereichId && dl.bereichId === heimat);
    if (imBereich.length === 1) treffer = imBereich;
  }
  const t = aufteilungAusText(u);
  const zeige = (dl, a, farbe, zusatz = '') => {
    const wie = a.ausText ? ' (laut Bank)' : a.planTreffer ? ' (wie geplant)' : a.geschaetzt || !a.rateTreffer ? ' (Aufteilung geschätzt – bitte prüfen)' : '';
    return { farbe, grund: `Darlehensrate ${dl.name}: Zins ${euroText(a.zins)} + Tilgung ${euroText(a.tilgung)}${wie}${dl.neu ? ' – wird unter Darlehen angelegt' : ''}${zusatz}`,
      kostenartId: '_darlehen:' + dl.id, aufteilung: { zins: a.zins, tilgung: a.tilgung, zinsPlanId: a.zinsPlanId, tilgungPlanId: a.tilgungPlanId } };
  };
  if (treffer.length > 1) {
    const a = darlehenAufteilung(daten, treffer[0], u, { geplant });
    return zeige(treffer[0], a, 'gelb', ` – Nummer passt zu ${treffer.length} Darlehen, bitte wählen`);
  }
  if (treffer.length === 1) {
    const dl = treffer[0];
    const a = darlehenAufteilung(daten, dl, u, { geplant });
    // sicher nur, wenn die Bank die Aufteilung nennt oder geplante Zins-/Tilgungsbuchungen genau passen
    const sicher = a.ausText || a.planTreffer || (!dl.neu && a.rateTreffer && !a.geschaetzt);
    const abweichung = t && !a.ausText ? ` – Zins ${euroText(t.zins)} + Tilgung ${euroText(t.tilgung)} laut Bank ergibt nicht den Betrag` : '';
    return zeige(dl, a, sicher ? 'gruen' : 'gelb', abweichung);
  }
  // ohne Nummer: nur angelegte Darlehen, deren Rate oder geplante Buchungen genau passen
  for (const dl of kandidaten.filter(x => !x.neu)) {
    const a = darlehenAufteilung(daten, dl, u, { geplant });
    if (a.rateTreffer || a.planTreffer) return zeige(dl, a, 'gruen');
  }
  if (t && t.zins + t.tilgung === -cent) {
    const az = /\b(?:az|vertrag|darl(?:ehen)?\.?-?\s*leistung|darlehen)\.?:?\s*(\d[\d ]{5,}\d)/i.exec(`${u.zweck} ${u.details || ''}`)?.[1]?.replace(/\s/g, '');
    return { farbe: 'weiss', grund: `Darlehensrate${az ? ' ' + az : ''} (Zins ${euroText(t.zins)} + Tilgung ${euroText(t.tilgung)} laut Bank), aber keine Zins-/Tilgungszeile mit dieser Nummer – unter Kostenarten oder Darlehen anlegen${az ? ' mit Vertragsnummer ' + az : ''}` };
  }
  return null;
}

/** Aufteilung, die die Bank in den Text schreibt, z. B. „Tilgung 618,13 Zinsen 74,22“ (Cent) oder null */
export function aufteilungAusText(u) {
  const t = `${u.zweck || ''} ${u.details || ''}`;
  const z = '(\\d{1,3}(?:\\.\\d{3})*,\\d{2}|\\d+,\\d{2})';
  const tl = 'tilg(?:ung)?\\.?:?\\s*(?:eur\\s*)?', zs = 'zins(?:en)?\\.?:?\\s*(?:eur\\s*)?', zw = '\\s*(?:eur|€)?\\s*[,;/+]?\\s*(?:und\\s*)?';
  const m1 = new RegExp(`${tl}${z}${zw}${zs}${z}`, 'i').exec(t);
  const m2 = !m1 && new RegExp(`${zs}${z}${zw}${tl}${z}`, 'i').exec(t);
  const c = x => Math.round(+x.replace(/\./g, '').replace(',', '.') * 100);
  if (m1) return { tilgung: c(m1[1]), zins: c(m1[2]) };
  if (m2) return { zins: c(m2[1]), tilgung: c(m2[2]) };
  return null;
}

/**
 * Aufteilung einer Darlehensrate in Zins und Tilgung (Cent):
 * 0. Aufteilung im Text der Bank (Commerzbank: „Tilgung … Zinsen …“)
 * 1. passende geplante Zins- und Tilgungsbuchung, deren Summe stimmt
 * 2. Prognose aus Restschuld und Zinssatz für den Monat
 * 3. sonst Zins wie zuletzt gebucht (geschätzt)
 */
export function darlehenAufteilung(daten, dl, u, { geplant = null } = {}) {
  const gesamt = -inCent(u.betrag);
  const plaene = (geplant || daten.buchungen.filter(b => b.status === 'geplant' && tage(b.datum, u.datum) <= 12));
  const nah = ids => plaene.filter(b => ids.includes(b.kostenartId)).sort((a, b) => tage(a.datum, u.datum) - tage(b.datum, u.datum))[0];
  const zp = nah(dl.zinsKostenartIds), tp = nah(dl.tilgungKostenartIds);
  const v = darlehenVerlauf(daten, dl, { heute: u.datum });
  const rateTreffer = !!v.rate && v.rate === gesamt;
  const t = aufteilungAusText(u);
  if (t && t.zins + t.tilgung === gesamt) return { zins: t.zins, tilgung: t.tilgung, zinsPlanId: zp?.id || null, tilgungPlanId: tp?.id || null, planTreffer: !!(zp && tp && inCent(zp.betrag) + inCent(tp.betrag) === gesamt), rateTreffer, ausText: true };
  if (zp && tp && inCent(zp.betrag) + inCent(tp.betrag) === gesamt) return { zins: inCent(zp.betrag), tilgung: inCent(tp.betrag), zinsPlanId: zp.id, tilgungPlanId: tp.id, planTreffer: true, rateTreffer };
  const monat = u.datum.slice(0, 7);
  const p = v.prognose.find(x => x.monat === monat) || v.prognose[0];
  let zins = p ? p.zins : (v.monate[v.monate.length - 1]?.zins ?? 0);
  zins = Math.min(zins, gesamt);
  return { zins, tilgung: gesamt - zins, zinsPlanId: zp?.id || null, tilgungPlanId: tp?.id || null, planTreffer: false, rateTreffer, geschaetzt: !p };
}

export function regelText(r, idx) {
  const feld = { name: 'Name', zweck: 'Verwendungszweck', iban: 'IBAN', alles: 'Text' }[r.feld] || 'Text';
  const k = idx?.kostenart.get(r.kostenartId);
  return `${feld} enthält „${r.enthaelt}“${r.richtung ? (r.richtung === 'ein' ? ' (Eingang)' : ' (Ausgang)') : ''} → ${r.bargeld ? `Bargeld auf volle ${r.bargeld.runden || 100} €, Rest ` : ''}${k ? k.name : '?'}`;
}

/** Regelvorschlag aus einem Umsatz: markantester Teil des Namens */
export function regelVorschlag(u, wahl, kontoId) {
  const name = (u.name || '').trim();
  // ohne Filial- und Terminalnummern („0652 EDEKA PASCHMANN“ → „EDEKA PASCHMANN“), damit die Regel auch bei anderen Filialen greift
  let enthaelt = name.split(/\s+/).filter(w => w.length >= 3 && !/^\d+$/.test(w) && !/^(gmbh|ag|kg|co|und|der|die|das|e\.?v\.?)$/i.test(w)).slice(0, 2).join(' ');
  let feld = 'name';
  if (!enthaelt) { feld = 'zweck'; enthaelt = (u.zweck || '').split(/\s+/).filter(w => w.length >= 4).slice(0, 2).join(' '); }
  return neueRegel({ feld, enthaelt, kostenartId: wahl.kostenartId, mieterId: wahl.mieterId || null, personId: wahl.personId || null, richtung: u.betrag < 0 ? 'aus' : 'ein', kontoId: null });
}

/** Umbuchungs-Kostenart für eigene Konten im Bereich (anlegen, falls nötig) */
export function umbuchungsKostenart(d, bereichId) {
  let k = d.kostenarten.find(x => x.bereichId === bereichId && x.gruppeId === 'umbuchung' && x.eigeneKonten);
  if (!k) {
    k = { ...neueKostenart({ name: 'Umbuchung zwischen eigenen Konten', bereichId, gruppeId: 'umbuchung', sort: 999 }), eigeneKonten: true };
    d.kostenarten.push(k);
  }
  return k;
}

/**
 * Ausgewählte Zeilen der Prüfliste übernehmen (innerhalb von store.aendere aufrufen).
 * zeilen: [{ offen (Eintrag aus bankOffen), wahl: {kostenartId, mieterId, personId, planBuchungId, gegenKontoId} }]
 * Liefert die Anzahl neuer und bestätigter Buchungen.
 */
export function uebernehmeZeilen(d, zeilen) {
  const idx = indexe(d);
  let neu = 0, bestaetigt = 0, nummern = 0;
  const erledigt = new Set();
  const neuAngelegt = new Map(); // „neu:…“ → in diesem Durchgang angelegtes Darlehen
  for (const { offen: u, wahl } of zeilen) {
    if (!wahl?.kostenartId) continue;
    const konto = d.konten.find(k => k.id === u.kontoId);
    const cent = inCent(u.betrag);
    const bankText = [u.name, u.zweck].filter(Boolean).join(' · ').slice(0, 300);
    const kommentar = ''; // Bank-Text steht in bankText (Tooltip), Kommentar bleibt für eigene Notizen frei
    if (wahl.kostenartId.startsWith('_darlehen:')) {
      const dlId = wahl.kostenartId.slice(10);
      let dl = neuAngelegt.get(dlId) || findeDarlehen(d, dlId);
      if (!dl) continue;
      if (dl.neu) {
        // Darlehen aus den Zins-/Tilgungszeilen anlegen, damit es in der Darlehensliste erscheint
        const { neu: _, ...rest } = dl;
        const bank = /commerzbank|sparkasse|volksbank/i.exec(u.name || '')?.[0] || dl.bank || '';
        dl = { ...rest, id: neuesDarlehen().id, bank };
        d.darlehen = d.darlehen || [];
        d.darlehen.push(dl);
        neuAngelegt.set(dlId, dl);
      }
      const a = wahl.aufteilung || darlehenAufteilung(d, dl, u);
      for (const [teil, kId, planId] of [['zins', dl.zinsKostenartIds[0], a.zinsPlanId], ['tilgung', dl.tilgungKostenartIds[0], a.tilgungPlanId]]) {
        const cents = a[teil];
        const plan = planId && d.buchungen.find(b => b.id === planId && b.status === 'geplant');
        if (plan) { Object.assign(plan, { status: 'bezahlt', betrag: cents / 100, datum: u.datum, kontoId: u.kontoId, bankSchluessel: u.schluessel, bankName: u.name, bankText, geaendertAm: new Date().toISOString() }); bestaetigt++; }
        else {
          const k = d.kostenarten.find(x => x.id === kId);
          if (!k) continue;
          d.buchungen.push({ ...neueBuchung({ datum: u.datum, bereichId: k.bereichId, kostenartId: k.id, betrag: cents / 100, kontoId: u.kontoId, status: 'bezahlt', kommentar, quelle: 'csv' }), bankSchluessel: u.schluessel, bankName: u.name, bankText });
          neu++;
        }
      }
    } else if (wahl.kostenartId === '_umbuchung') {
      const k = umbuchungsKostenart(d, konto?.heimatBereichId || 'privat');
      d.buchungen.push({ ...neueBuchung({ datum: u.datum, bereichId: k.bereichId, kostenartId: k.id, betrag: -cent / 100, kontoId: u.kontoId, status: 'bezahlt', kommentar, quelle: 'csv' }), gegenKontoId: wahl.gegenKontoId || null, bankSchluessel: u.schluessel, bankName: u.name, bankText });
      neu++;
    } else if (wahl.kostenartId === '_teile') {
      // Aufgeteilte Zahlung: je Teil eine Buchung (Teile als positive Cent in Richtung des Umsatzes)
      const vz = cent < 0 ? -1 : 1;
      let n = 0;
      for (const t of wahl.teile || []) {
        const kId = loeseKostenart(d, t.kostenartId);
        const k = d.kostenarten.find(x => x.id === kId);
        if (!k || !t.cent) continue;
        const art = (idx.gruppe.get(k.gruppeId) || d.gruppen.find(g => g.id === k.gruppeId))?.art;
        const c = vz * t.cent;
        d.buchungen.push({ ...neueBuchung({ datum: u.datum, bereichId: k.bereichId, kostenartId: k.id, betrag: (art === 'einnahme' ? c : -c) / 100, kontoId: u.kontoId, status: 'bezahlt', kommentar: '', quelle: 'csv',
          mieterId: k.mieterId ?? null, personId: k.personId ?? null }), bankSchluessel: u.schluessel, bankName: u.name, bankText: bankText + ' (aufgeteilt)', teilNr: ++n });
        neu++;
      }
      if (wahl.regelId) { const r = d.regeln.find(x => x.id === wahl.regelId); if (r) r.treffer = (r.treffer || 0) + 1; }
    } else {
      const kId = loeseKostenart(d, wahl.kostenartId);
      const k = d.kostenarten.find(x => x.id === kId);
      if (!k) continue;
      const art = (idx.gruppe.get(k.gruppeId) || d.gruppen.find(g => g.id === k.gruppeId))?.art;
      const betrag = (art === 'einnahme' ? cent : -cent) / 100;
      nummern += lerneNummern(d, k, u);
      const plan = wahl.planBuchungId && d.buchungen.find(b => b.id === wahl.planBuchungId && b.status === 'geplant');
      if (plan) {
        Object.assign(plan, { status: 'bezahlt', betrag, datum: u.datum, kontoId: u.kontoId, bankSchluessel: u.schluessel, bankName: u.name, bankText, geaendertAm: new Date().toISOString() });
        plan.bankText = bankText;
        if (wahl.mieterId) plan.mieterId = wahl.mieterId;
        if (wahl.personId) plan.personId = wahl.personId;
        bestaetigt++;
      } else {
        d.buchungen.push({ ...neueBuchung({ datum: u.datum, bereichId: k.bereichId, kostenartId: k.id, betrag, kontoId: u.kontoId, status: 'bezahlt', kommentar, quelle: 'csv',
          mieterId: wahl.mieterId ?? k.mieterId ?? null, personId: wahl.personId ?? k.personId ?? null }), bankSchluessel: u.schluessel, bankName: u.name, bankText });
        neu++;
      }
      if (wahl.regelId) { const r = d.regeln.find(x => x.id === wahl.regelId); if (r) r.treffer = (r.treffer || 0) + 1; }
    }
    erledigt.add(u.schluessel);
  }
  d.bankErledigt.push(...erledigt);
  d.bankOffen = d.bankOffen.filter(u => !erledigt.has(u.schluessel));
  return { neu, bestaetigt, nummern };
}
