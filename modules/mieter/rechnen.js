// Berechnungen rund um Mieter: Soll je Monat, Zahlungen, Mietampel, Mieterkonto.
import { inCent, heuteIso } from '../../core/format.js';
import { neueKostenart, neueId } from '../../core/model.js';

const mk = (j, m) => `${j}-${String(m).padStart(2, '0')}`;

/** Ist der Mieter im Monat (YYYY-MM) unter Vertrag? */
export function imVertrag(mieter, monat) {
  const anfang = monat + '-01', ende = monat + '-31';
  if (mieter.von && mieter.von > ende) return false;
  if (mieter.bis && mieter.bis < anfang) return false;
  if (imLeerstand(mieter, monat)) return false;
  return true;
}

/** Leerstand im Monat (YYYY-MM)? mieter.leerstand = [{ von: 'YYYY-MM', bis: 'YYYY-MM' }] – keine Miete erwartet */
export function imLeerstand(mieter, monat) {
  return (mieter.leerstand || []).some(l => l.von && monat >= l.von && monat <= (l.bis || l.von));
}

/**
 * Mieterwechsel: Vormieter endet am Tag vor dem Einzug (oder am angegebenen Auszug), Nachmieter mit derselben Einheit
 * beginnt am Einzug. Legt Mietzeile (und NK-Zeile, wenn der Vormieter eine hat) direkt unter denen des Vormieters an.
 * Liefert den neuen Mieter. Ändert d.
 */
export function mieterwechsel(d, vormieterId, { name, einzug, auszug = null, sollmiete = null, nebenkosten = null }) {
  const alt = d.mieter.find(m => m.id === vormieterId);
  if (!alt || !einzug) return null;
  const tagVorher = new Date(new Date(einzug + 'T12:00:00').getTime() - 864e5).toISOString().slice(0, 10);
  alt.bis = auszug && auszug < einzug ? auszug : tagVorher;
  const neu = { id: neueId('m'), name: name || 'Nachmieter', bereichId: alt.bereichId, einheit: alt.einheit || '', notiz: '', von: einzug, bis: null,
    sollmiete, nebenkosten, erhoehungen: [], leerstand: [], vorgaengerId: alt.id };
  alt.nachfolgerId = neu.id;
  d.mieter.push(neu);
  for (const k of d.kostenarten.filter(x => x.mieterId === alt.id && (x.gruppeId === 'miete' || x.gruppeId === 'nebenkosten') && !x.ausgeblendet)) {
    const kopie = neueKostenart({ name: neu.name, bereichId: k.bereichId, gruppeId: k.gruppeId, mieterId: neu.id, sort: (k.sort || 0) + 0.5 });
    d.kostenarten.push(kopie);
  }
  return neu;
}

/** Soll-Teile in Cent für einen Monat: { miete, nk } (null = nicht hinterlegt); null, wenn außerhalb des Vertrags */
export function sollTeile(mieter, monat) {
  if (!imVertrag(mieter, monat)) return null;
  let miete = mieter.sollmiete, nk = mieter.nebenkosten;
  const stufen = [...(mieter.erhoehungen || [])].sort((a, b) => a.ab.localeCompare(b.ab));
  for (const e of stufen) {
    if (e.ab.slice(0, 7) <= monat) {
      if (e.sollmiete !== null && e.sollmiete !== undefined) miete = e.sollmiete;
      if (e.nebenkosten !== null && e.nebenkosten !== undefined) nk = e.nebenkosten;
    }
  }
  const c = v => (v === null || v === undefined ? null : inCent(v));
  return { miete: c(miete), nk: c(nk) };
}

/** Soll (Miete + Nebenkostenvorauszahlung) in Cent für einen Monat; null = kein Soll hinterlegt */
export function sollImMonat(mieter, monat) {
  const t = sollTeile(mieter, monat);
  if (!t) return 0;
  if (t.miete === null && t.nk === null) return null;
  return (t.miete || 0) + (t.nk || 0);
}

/** Bezahlte Mietzahlungen eines Mieters (Gruppe Mieteinnahmen) */
export function zahlungenVon(daten, mieterId) {
  const kas = new Map(daten.kostenarten.map(k => [k.id, k]));
  return daten.buchungen.filter(b => {
    if (b.status !== 'bezahlt') return false;
    const k = kas.get(b.kostenartId);
    // Kaltmiete/Gesamtmiete und der abgeteilte Nebenkosten-Anteil (nicht: Nachzahlungen aus Abrechnungen)
    if (!k || !(k.gruppeId === 'miete' || (k.gruppeId === 'nebenkosten' && b.mietanteil === 'nk'))) return false;
    return (b.mieterId || k.mieterId) === mieterId;
  }).sort((a, b) => a.datum.localeCompare(b.datum));
}

/**
 * Mietampel eines Mieters für ein Jahr.
 * status: 'gruen' (voll), 'gelb' (Teilzahlung), 'rot' (nichts, fällig), 'offen' (noch nicht fällig, nichts gezahlt),
 *         'keinVertrag', 'keinSoll' (Zahlungen ohne hinterlegtes Soll)
 */
export function mietampel(daten, mieter, jahr, { heute = heuteIso() } = {}) {
  const zahlungen = zahlungenVon(daten, mieter.id);
  const heuteMonat = heute.slice(0, 7);
  // Überzahlung bleibt als Guthaben stehen und deckt die Folgemonate (innerhalb des Jahres)
  let guthaben = 0;
  return Array.from({ length: 12 }, (_, i) => {
    const monat = mk(jahr, i + 1);
    const imMonat = zahlungen.filter(b => b.datum.startsWith(monat));
    const ist = imMonat.reduce((s, b) => s + inCent(b.betrag), 0);
    const soll = sollImMonat(mieter, monat);
    const faellig = monat <= heuteMonat;
    const guthabenVorher = guthaben;
    let status, ausGuthaben = 0;
    if (!imVertrag(mieter, monat)) status = ist ? 'keinSoll' : imLeerstand(mieter, monat) ? 'leerstand' : 'keinVertrag';
    else if (soll === null) status = ist ? 'keinSoll' : (faellig ? 'keinSoll' : 'offen');
    else {
      const fehlt = Math.max(0, soll - ist);
      ausGuthaben = Math.min(fehlt, guthaben);
      if (ist > 0 || faellig || ausGuthaben >= soll) guthaben = guthaben - ausGuthaben + Math.max(0, ist - soll);
      else ausGuthaben = 0; // künftiger Monat ohne Zahlung und ohne volles Guthaben: noch offen
      const gedeckt = ist + ausGuthaben;
      if (soll === 0 || gedeckt >= soll) status = 'gruen';
      else if (gedeckt > 0) status = 'gelb';
      else status = faellig ? 'rot' : 'offen';
    }
    return {
      monat, soll, ist, faellig, status, zahlungen: imMonat,
      rest: soll !== null ? Math.max(0, soll - ist - ausGuthaben) : null,
      ueber: soll !== null ? Math.max(0, ist - soll) : 0,
      ausGuthaben, guthabenVorher, guthaben: soll !== null ? guthaben : guthabenVorher,
    };
  });
}

/**
 * Mieterkonto: laufender Saldo (Zahlungen − Soll) ab Vertragsbeginn bzw. ab "ab".
 * Positiv = Guthaben, negativ = Rückstand. Nur fällige Monate (bis heute) zählen.
 */
export function mieterkonto(daten, mieter, { ab = null, bis = null, heute = heuteIso() } = {}) {
  const zahlungen = zahlungenVon(daten, mieter.id);
  const endeMonat = (bis || heute).slice(0, 7);
  const ersteZahlung = zahlungen[0]?.datum.slice(0, 7);
  let start = (ab || mieter.von || (ersteZahlung ? ersteZahlung : endeMonat)).slice(0, 7);
  if (mieter.von && mieter.von.slice(0, 7) > start) start = mieter.von.slice(0, 7);
  const zeilen = [];
  let saldo = 0;
  let [j, m] = start.split('-').map(Number);
  let schutz = 0;
  while (mk(j, m) <= endeMonat && schutz++ < 600) {
    const monat = mk(j, m);
    const soll = sollImMonat(mieter, monat) ?? 0;
    const zs = zahlungen.filter(b => b.datum.startsWith(monat));
    const ist = zs.reduce((s, b) => s + inCent(b.betrag), 0);
    saldo += ist - soll;
    zeilen.push({ monat, soll, ist, saldo, zahlungen: zs });
    m++; if (m > 12) { m = 1; j++; }
  }
  return { zeilen, saldo };
}

/** Vorschlag für die Sollmiete: häufigster Monatsbetrag der letzten 6 bezahlten Monate */
export function sollVorschlag(daten, mieter) {
  const zahlungen = zahlungenVon(daten, mieter.id);
  const jeMonat = new Map();
  for (const b of zahlungen) jeMonat.set(b.datum.slice(0, 7), (jeMonat.get(b.datum.slice(0, 7)) || 0) + inCent(b.betrag));
  const letzte = [...jeMonat.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-6).map(x => x[1]);
  if (!letzte.length) return null;
  const zaehl = new Map();
  for (const c of letzte) zaehl.set(c, (zaehl.get(c) || 0) + 1);
  const [cent] = [...zaehl.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
  return cent / 100;
}

/** Hinweise: Rückstände und fehlende Mieten im aktuellen Monat */
export function mietHinweise(daten, { heute = heuteIso() } = {}) {
  const monat = heute.slice(0, 7);
  const jahr = +heute.slice(0, 4);
  const out = [];
  for (const m of daten.mieter) {
    if (!imVertrag(m, monat)) continue;
    const soll = sollImMonat(m, monat);
    if (soll === null) continue;
    const ampel = mietampel(daten, m, jahr, { heute })[+monat.slice(5) - 1];
    if (ampel.status === 'rot') out.push({ mieter: m, art: 'fehlt', betrag: soll });
    else if (ampel.status === 'gelb') out.push({ mieter: m, art: 'teil', betrag: ampel.rest });
    else if (ampel.ist > soll && soll > 0) out.push({ mieter: m, art: 'abweichung', betrag: ampel.ist - soll });
  }
  return out;
}

/** Kostenart (Mieteinnahmen) eines Mieters finden */
export function mietKostenart(daten, mieter) {
  return daten.kostenarten.find(k => k.mieterId === mieter.id && k.gruppeId === 'miete' && !k.ausgeblendet)
    || daten.kostenarten.find(k => k.mieterId === mieter.id && k.gruppeId === 'miete');
}

/** Nebenkosten-Kostenart (Gruppe Nebenkosten) eines Mieters, bei Bedarf anlegen (nur in einer Änderung aufrufen) */
export function nkKostenart(d, mieter, { anlegen = false } = {}) {
  let k = d.kostenarten.find(x => x.mieterId === mieter.id && x.gruppeId === 'nebenkosten' && !x.ausgeblendet)
    || d.kostenarten.find(x => x.mieterId === mieter.id && x.gruppeId === 'nebenkosten');
  if (!k && anlegen) {
    const m = mietKostenart(d, mieter);
    k = neueKostenart({ id: 'k_nk_' + mieter.id, name: mieter.name, bereichId: mieter.bereichId, gruppeId: 'nebenkosten', mieterId: mieter.id, sort: m?.sort ?? 5, notiz: 'Nebenkosten-Vorauszahlung' });
    d.kostenarten.push(k);
  }
  return k;
}

/**
 * Mietzahlungen in Kaltmiete und Nebenkosten aufteilen (verändert d).
 * Gilt für neue Zahlungen (CSV, von Hand, einfache Ansicht) auf die Mietzeile eines Mieters – nicht für die aus der alten Tabelle,
 * dort sind Miete und Nebenkosten schon getrennt.
 * Ist beim Mieter keine Nebenkosten-Vorauszahlung hinterlegt, bleibt der Betrag Gesamtmiete (mietanteil 'gesamt');
 * wird sie später eingetragen, werden diese Zahlungen hier automatisch aufgeteilt.
 * Nebenkosten-Anteil = höchstens die NK-Vorauszahlung des Monats, der Rest ist Kaltmiete.
 */
export function teileMietzahlungen(d) {
  let geteilt = 0;
  const kas = new Map(d.kostenarten.map(k => [k.id, k]));
  const mieter = new Map(d.mieter.map(m => [m.id, m]));
  const neu = [];
  for (const b of d.buchungen) {
    if (b.status !== 'bezahlt' || (b.mietanteil && b.mietanteil !== 'gesamt')) continue;
    if (!b.mietanteil && String(b.quelle || '').startsWith('ods')) continue;
    const k = kas.get(b.kostenartId);
    if (!k || k.gruppeId !== 'miete') continue;
    const m = mieter.get(b.mieterId || k.mieterId);
    if (!m) continue;
    const cent = inCent(b.betrag);
    const t = sollTeile(m, b.datum.slice(0, 7));
    if (!t || !t.nk || cent <= 0) { if (!b.mietanteil) b.mietanteil = 'gesamt'; continue; }
    const nkTeil = Math.min(t.nk, cent);
    const nk = nkKostenart(d, m, { anlegen: true });
    kas.set(nk.id, nk);
    b.geaendertAm = new Date().toISOString();
    if (nkTeil === cent) { Object.assign(b, { kostenartId: nk.id, bereichId: nk.bereichId, mietanteil: 'nk', mieterId: m.id }); geteilt++; continue; }
    b.betrag = (cent - nkTeil) / 100;
    b.mietanteil = 'kalt';
    neu.push({ ...b, id: 'b_nk_' + b.id, mieterId: m.id, kostenartId: nk.id, bereichId: nk.bereichId, betrag: nkTeil / 100, mietanteil: 'nk', belege: [], teilVon: b.id });
    geteilt++;
  }
  d.buchungen.push(...neu);
  return geteilt;
}
