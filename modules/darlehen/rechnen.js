// Bankdarlehen: Restschuld-Verlauf aus gebuchten Zins- und Tilgungszahlungen, Prognose bis zum Ende.
import { inCent, heuteIso } from '../../core/format.js';

const monatVon = iso => iso.slice(0, 7);
const naechsterMonat = m => { let [j, mo] = m.split('-').map(Number); mo++; if (mo > 12) { mo = 1; j++; } return `${j}-${String(mo).padStart(2, '0')}`; };

/** Betrag aus einer Bezeichnung wie "Bank 50.000 €" oder "(12.345,00 €)" lesen */
export function betragAusName(name) {
  const m = /(\d{1,3}(?:\.\d{3})+|\d{4,})(?:,(\d{2}))?\s*€/.exec(name || '');
  if (!m) return null;
  return +(m[1].replace(/\./g, '') + '.' + (m[2] || '00'));
}

/** Vorschläge: Kostenarten mit Vertragsnummer in den Darlehensgruppen, die noch keinem Darlehen zugeordnet sind */
export function darlehenVorschlaege(daten) {
  const belegt = new Set((daten.darlehen || []).flatMap(d => [...d.zinsKostenartIds, ...d.tilgungKostenartIds]));
  const je = new Map();
  for (const k of daten.kostenarten) {
    if (!['darlehen_zins', 'darlehen_tilgung'].includes(k.gruppeId) || belegt.has(k.id)) continue;
    const nr = k.vertragsnummer || (/\b(\d{8,12})\b/.exec(k.name) || [])[1];
    if (!nr) continue;
    const key = k.bereichId + '|' + nr;
    if (!je.has(key)) je.set(key, { vertragsnummer: nr, bereichId: k.bereichId, zinsKostenartIds: [], tilgungKostenartIds: [], namen: [] });
    const v = je.get(key);
    (k.gruppeId === 'darlehen_zins' ? v.zinsKostenartIds : v.tilgungKostenartIds).push(k.id);
    v.namen.push(k.name);
  }
  return [...je.values()].map(v => {
    const bank = /commerzbank|sparkasse|volksbank|bausparkasse/i.exec(v.namen.join(' '))?.[0] || '';
    const betrag = v.namen.map(betragAusName).find(x => x) ?? null;
    const zusatz = v.namen.join(' ').replace(/darlehen|zinsen?|tilgung|commerzbank|sparkasse|volksbank|\(?[\d.,]+\s*€\)?|\d{8,12}/gi, ' ').replace(/\s+/g, ' ').trim();
    const worte = [...new Set(zusatz.split(' ').filter(w => w.length > 1))].slice(0, 3).join(' ');
    return { ...v, bank, betrag, name: `Darlehen ${v.vertragsnummer}${worte ? ' ' + worte : ''}` };
  });
}

/**
 * Verlauf eines Darlehens.
 * Liefert gebuchte Monate (Zins, Tilgung, Restschuld danach), Restschuld heute, Zinssatz, Rate und Prognose bis zum Ende.
 */
export function darlehenVerlauf(daten, dl, { heute = heuteIso() } = {}) {
  const zinsIds = new Set(dl.zinsKostenartIds), tilgIds = new Set(dl.tilgungKostenartIds);
  const monate = new Map();
  for (const b of daten.buchungen) {
    if (b.status !== 'bezahlt' || b.datum > heute) continue;
    const z = zinsIds.has(b.kostenartId), t = tilgIds.has(b.kostenartId);
    if (!z && !t) continue;
    const m = monatVon(b.datum);
    if (!monate.has(m)) monate.set(m, { monat: m, zins: 0, tilgung: 0 });
    monate.get(m)[z ? 'zins' : 'tilgung'] += inCent(b.betrag);
  }
  const liste = [...monate.values()].sort((a, b) => a.monat.localeCompare(b.monat));
  const letzte = liste[liste.length - 1] || null;
  let zinssatz = dl.zinssatz ? +dl.zinssatz : null;
  let geschaetzt = false;
  let basis = null; // { monat, rest } Restschuld NACH diesem Monat

  if (dl.restschuld !== null && dl.restschuld !== undefined && dl.restschuld !== '' && dl.stichtag) {
    // Restschuld laut Bank am Stichtag. Tilgungen nach dem Stichtag mindern sie.
    const st = monatVon(dl.stichtag);
    let rest = inCent(dl.restschuld);
    // rückwärts: Restschuld vor dem Stichtag = Rest + Tilgungen bis Stichtag
    const vor = liste.filter(x => x.monat <= st);
    let r = rest;
    for (let i = vor.length - 1; i >= 0; i--) { vor[i].rest = r; r += vor[i].tilgung; }
    for (const x of liste.filter(x => x.monat > st)) { rest -= x.tilgung; x.rest = rest; }
    basis = { monat: letzte && letzte.monat > st ? letzte.monat : st, rest: letzte && letzte.monat > st ? letzte.rest : inCent(dl.restschuld) };
    if (!zinssatz && letzte && letzte.zins && letzte.rest !== undefined) {
      const vorher = letzte.rest + letzte.tilgung;
      if (vorher > 0) zinssatz = Math.round(letzte.zins * 12 / vorher * 10000) / 100;
    }
  } else if (zinssatz && letzte && letzte.zins) {
    // Restschuld aus Zins und Zinssatz schätzen: Zins des Monats = Restschuld vorher × Zinssatz / 12
    geschaetzt = true;
    const vorher = Math.round(letzte.zins * 1200 / zinssatz);
    let r = vorher - letzte.tilgung;
    letzte.rest = r;
    for (let i = liste.length - 2; i >= 0; i--) { r += liste[i + 1].tilgung; liste[i].rest = r; }
    basis = { monat: letzte.monat, rest: letzte.rest };
  }

  const rate = dl.rate ? inCent(dl.rate) : (letzte ? letzte.zins + letzte.tilgung : null);
  // Prognose
  const prognose = [];
  let ende = null, endlos = false;
  if (basis && zinssatz && rate) {
    let rest = basis.rest, m = basis.monat, n = 0;
    while (rest > 0 && n++ < 600) {
      m = naechsterMonat(m);
      const zins = Math.round(rest * zinssatz / 1200);
      let tilgung = rate - zins;
      if (tilgung <= 0) { endlos = true; break; }
      if (tilgung > rest) tilgung = rest;
      rest -= tilgung;
      prognose.push({ monat: m, zins, tilgung, rest });
    }
    if (!endlos && rest <= 0) ende = m;
  }
  const restHeute = basis ? basis.rest : null;
  const jahre = new Map();
  for (const x of [...liste.map(x => ({ ...x, ist: true })), ...prognose]) {
    const j = x.monat.slice(0, 4);
    if (!jahre.has(j)) jahre.set(j, { jahr: +j, zins: 0, tilgung: 0, rest: null, prognose: false });
    const y = jahre.get(j);
    y.zins += x.zins; y.tilgung += x.tilgung;
    if (x.rest !== undefined) y.rest = x.rest;
    if (!x.ist) y.prognose = true;
  }
  return {
    monate: liste, prognose, restHeute, zinssatz, rate, ende, endlos, geschaetzt,
    jahre: [...jahre.values()].sort((a, b) => a.jahr - b.jahr),
    letzteZahlung: letzte?.monat || null,
    fehlt: !basis ? (zinssatz ? 'buchungen' : 'restschuld') : null,
  };
}
