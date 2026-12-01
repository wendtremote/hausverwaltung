// Berechnungen rund um Mieter: Soll je Monat, Zahlungen, Mietampel, Mieterkonto.
import { inCent, heuteIso } from '../../core/format.js';

const mk = (j, m) => `${j}-${String(m).padStart(2, '0')}`;

/** Ist der Mieter im Monat (YYYY-MM) unter Vertrag? */
export function imVertrag(mieter, monat) {
  const anfang = monat + '-01', ende = monat + '-31';
  if (mieter.von && mieter.von > ende) return false;
  if (mieter.bis && mieter.bis < anfang) return false;
  return true;
}

/** Soll (Miete + Nebenkostenvorauszahlung) in Cent für einen Monat; null = kein Soll hinterlegt */
export function sollImMonat(mieter, monat) {
  if (!imVertrag(mieter, monat)) return 0;
  let miete = mieter.sollmiete, nk = mieter.nebenkosten;
  const stufen = [...(mieter.erhoehungen || [])].sort((a, b) => a.ab.localeCompare(b.ab));
  for (const e of stufen) {
    if (e.ab.slice(0, 7) <= monat) {
      if (e.sollmiete !== null && e.sollmiete !== undefined) miete = e.sollmiete;
      if (e.nebenkosten !== null && e.nebenkosten !== undefined) nk = e.nebenkosten;
    }
  }
  if ((miete === null || miete === undefined) && (nk === null || nk === undefined)) return null;
  return inCent(miete || 0) + inCent(nk || 0);
}

/** Bezahlte Mietzahlungen eines Mieters (Gruppe Mieteinnahmen) */
export function zahlungenVon(daten, mieterId) {
  const kas = new Map(daten.kostenarten.map(k => [k.id, k]));
  return daten.buchungen.filter(b => {
    if (b.status !== 'bezahlt') return false;
    const k = kas.get(b.kostenartId);
    if (!k || k.gruppeId !== 'miete') return false;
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
  return Array.from({ length: 12 }, (_, i) => {
    const monat = mk(jahr, i + 1);
    const imMonat = zahlungen.filter(b => b.datum.startsWith(monat));
    const ist = imMonat.reduce((s, b) => s + inCent(b.betrag), 0);
    const soll = sollImMonat(mieter, monat);
    const faellig = monat <= heuteMonat;
    let status;
    if (!imVertrag(mieter, monat)) status = ist ? 'keinSoll' : 'keinVertrag';
    else if (soll === null) status = ist ? 'keinSoll' : (faellig ? 'keinSoll' : 'offen');
    else if (soll === 0) status = 'gruen';
    else if (ist >= soll) status = 'gruen';
    else if (ist > 0) status = 'gelb';
    else status = faellig ? 'rot' : 'offen';
    return { monat, soll, ist, rest: soll !== null ? Math.max(0, soll - ist) : null, ueber: soll !== null ? Math.max(0, ist - soll) : 0, status, zahlungen: imMonat, faellig };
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
