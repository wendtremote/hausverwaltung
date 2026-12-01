// Wiederkehrende Zahlungen: Termine berechnen und geplante Buchungen erzeugen.
import { neueBuchung } from '../../core/model.js';
import { heuteIso, isoAus, inCent } from '../../core/format.js';

const SCHRITT = { monatlich: 1, quartalsweise: 3, halbjaehrlich: 6, jaehrlich: 12 };
const mk = (j, m) => `${j}-${String(m).padStart(2, '0')}`;

/** Bis zu welchem Monat geplant wird: Ende des laufenden Jahres, mindestens aber der nächste Monat */
export function horizont(heute = heuteIso()) {
  const j = +heute.slice(0, 4), m = +heute.slice(5, 7);
  return m === 12 ? mk(j + 1, 1) : mk(j, 12);
}

/** Alle Fälligkeitsmonate einer Vorlage von start bis bis (je 'YYYY-MM') */
export function termine(v, bis) {
  const out = [];
  if (!v.start) return out;
  let [j, m] = v.start.split('-').map(Number);
  const ende = v.ende && v.ende < bis ? v.ende : bis;
  let n = 0;
  while (mk(j, m) <= ende && n++ < 1200) {
    const monat = mk(j, m);
    if (v.rhythmus === 'frei') { if ((v.monate || []).includes(m)) out.push(monat); m++; }
    else { out.push(monat); m += SCHRITT[v.rhythmus] || 1; }
    while (m > 12) { m -= 12; j++; }
  }
  return out;
}

/**
 * Erzeugt fehlende geplante Buchungen für alle aktiven Vorlagen (verändert daten).
 * Übersprungen wird ein Monat, wenn dort schon eine Buchung derselben Kostenart steht
 * oder der Termin früher gelöscht wurde. Liefert die Anzahl neuer Buchungen.
 */
export function erzeugeGeplante(daten, { heute = heuteIso(), bis = horizont(heute) } = {}) {
  let n = 0;
  const belegt = new Set(daten.buchungen.map(b => b.kostenartId + '|' + b.datum.slice(0, 7)));
  const vorhanden = new Set(daten.buchungen.filter(b => b.vorlageId).map(b => b.vorlageId + '|' + b.termin));
  for (const v of daten.vorlagen) {
    if (!v.aktiv || !v.kostenartId) continue;
    const k = daten.kostenarten.find(x => x.id === v.kostenartId);
    if (!k) continue;
    for (const t of termine(v, bis)) {
      if ((v.ausgelassen || []).includes(t) || vorhanden.has(v.id + '|' + t) || belegt.has(k.id + '|' + t)) continue;
      const [j, m] = t.split('-').map(Number);
      const tag = Math.min(Math.max(1, v.tag || 1), 28);
      daten.buchungen.push(neueBuchung({
        datum: isoAus(j, m, tag), bereichId: k.bereichId, kostenartId: k.id, betrag: v.betrag, kontoId: v.kontoId,
        status: 'geplant', kommentar: v.kommentar || '', quelle: 'vorlage', vorlageId: v.id, termin: t,
        mieterId: k.mieterId, personId: k.personId,
      }));
      belegt.add(k.id + '|' + t);
      n++;
    }
  }
  return n;
}

/** Geplante Buchungen: überfällig, dieser Monat, nächster Monat */
export function anstehend(daten, { heute = heuteIso() } = {}) {
  const j = +heute.slice(0, 4), m = +heute.slice(5, 7);
  const dieser = mk(j, m), naechster = m === 12 ? mk(j + 1, 1) : mk(j, m + 1);
  const geplant = daten.buchungen.filter(b => b.status === 'geplant').sort((a, b) => a.datum.localeCompare(b.datum));
  return {
    ueberfaellig: geplant.filter(b => b.datum < heute),
    dieserMonat: geplant.filter(b => b.datum >= heute && b.datum.startsWith(dieser)),
    naechsterMonat: geplant.filter(b => b.datum.startsWith(naechster)),
  };
}

/**
 * Vorschläge für Vorlagen: Kostenarten (keine Mieten), die in den letzten 12 Monaten
 * regelmäßig mit ähnlichem Betrag gebucht wurden und noch keine Vorlage haben.
 */
export function vorlagenVorschlaege(daten, { heute = heuteIso() } = {}) {
  const grenze = mk(+heute.slice(0, 4) - 1, +heute.slice(5, 7));
  const mitVorlage = new Set(daten.vorlagen.map(v => v.kostenartId));
  const gruppen = new Map(daten.gruppen.map(g => [g.id, g]));
  const out = [];
  for (const k of daten.kostenarten) {
    if (k.ausgeblendet || mitVorlage.has(k.id) || k.gruppeId === 'miete') continue;
    if (!['ausgabe', 'einnahme'].includes(gruppen.get(k.gruppeId)?.art)) continue;
    const jeMonat = new Map();
    for (const b of daten.buchungen) {
      if (b.kostenartId !== k.id || b.status !== 'bezahlt' || b.datum.slice(0, 7) < grenze) continue;
      jeMonat.set(b.datum.slice(0, 7), (jeMonat.get(b.datum.slice(0, 7)) || 0) + inCent(b.betrag));
    }
    const monate = [...jeMonat.keys()].sort();
    if (monate.length < 3) continue;
    const abst = monate.slice(1).map((x, i) => (+x.slice(0, 4) * 12 + +x.slice(5)) - (+monate[i].slice(0, 4) * 12 + +monate[i].slice(5)));
    const haeufig = [1, 3, 6, 12].map(s => [s, abst.filter(a => a === s).length]).sort((a, b) => b[1] - a[1])[0];
    if (haeufig[1] < Math.max(2, abst.length * 0.6)) continue;
    const rhythmus = { 1: 'monatlich', 3: 'quartalsweise', 6: 'halbjaehrlich', 12: 'jaehrlich' }[haeufig[0]];
    const letzter = monate.at(-1);
    let [j, m] = letzter.split('-').map(Number);
    m += haeufig[0]; while (m > 12) { m -= 12; j++; }
    out.push({ kostenart: k, betrag: jeMonat.get(letzter) / 100, rhythmus, start: mk(j, m), anzahl: monate.length });
  }
  return out;
}
