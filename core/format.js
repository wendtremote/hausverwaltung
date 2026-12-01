// Formatierung und Eingabe-Auswertung (deutsch)
export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const MONATE_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

const eurFmt = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Betrag in Euro (Zahl) -> "1.234,56" */
export function betrag(n, { leerBeiNull = false, waehrung = false } = {}) {
  if (n === null || n === undefined || Number.isNaN(n)) return '';
  if (leerBeiNull && Math.abs(n) < 0.005) return '';
  const s = eurFmt.format(Math.abs(n) < 0.005 ? 0 : n);
  return waehrung ? s + ' €' : s;
}

/** Cent-Ganzzahl -> Euro-Zahl */
export const ausCent = c => Math.round(c) / 100;
/** Euro-Zahl -> Cent-Ganzzahl (vermeidet Rundungsfehler) */
export const inCent = e => Math.round((Number(e) || 0) * 100);

/**
 * Deutsche Betragseingabe auswerten: "1.234,56", "1234.56", "-53,96", "111+111", "12,5 €".
 * Liefert Euro-Zahl oder null bei ungültiger Eingabe.
 */
export function parseBetrag(text) {
  if (typeof text === 'number') return Number.isFinite(text) ? Math.round(text * 100) / 100 : null;
  if (text === null || text === undefined) return null;
  let s = String(text).trim().replace(/€/g, '').replace(/\s+/g, '');
  if (s.startsWith('=')) s = s.slice(1);
  if (s === '') return null;
  // einfache Summen/Differenzen erlauben (wie in der alten Tabelle)
  const teile = s.match(/[+-]?[^+-]+/g);
  if (!teile) return null;
  let summe = 0;
  for (const t of teile) {
    const v = parseEinzel(t);
    if (v === null) return null;
    summe += inCent(v);
  }
  return summe / 100;
}

function parseEinzel(t) {
  let vz = 1;
  if (t.startsWith('+')) t = t.slice(1);
  else if (t.startsWith('-')) { vz = -1; t = t.slice(1); }
  if (!/^[0-9.,]+$/.test(t)) return null;
  let norm;
  if (t.includes(',')) norm = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) norm = t.replace(/\./g, ''); // 1.234 -> Tausenderpunkt
  else norm = t;
  if (!/^\d*\.?\d*$/.test(norm) || norm === '' || norm === '.') return null;
  return vz * Number(norm);
}

/** ISO "2026-03-15" -> "15.03.2026" */
export function datum(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

/** "15.3.26", "15.03.2026", "2026-03-15" -> ISO oder null */
export function parseDatum(text, standardJahr = new Date().getFullYear()) {
  if (!text) return null;
  const s = String(text).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return isoAus(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?$/);
  if (m) {
    let y = m[3] ? +m[3] : standardJahr;
    if (y < 100) y += 2000;
    return isoAus(y, +m[2], +m[1]);
  }
  return null;
}

export function isoAus(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function heuteIso(now = new Date()) {
  return isoAus(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function zeitstempel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
