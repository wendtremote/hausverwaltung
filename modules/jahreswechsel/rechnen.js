// Jahreswechsel: prüfen, was ins neue Jahr muss, und den Abschluss protokollieren.
import { inCent, heuteIso } from '../../core/format.js';
import { ergebnisse, kontostand } from '../../core/calc.js';
import { neueVorlage } from '../../core/model.js';
import { vorlagenVorschlaege, erzeugeGeplante } from '../zahlungen/rechnen.js';
import { imVertrag, sollImMonat } from '../mieter/rechnen.js';

const mk = (j, m) => `${j}-${String(m).padStart(2, '0')}`;

/** Feste Beträge (höchstens 10 % Schwankung im Jahr) – nur diese werden standardmäßig als Vorlage vorgeschlagen */
export function gleichbleibend(daten, kostenartId, jahr) {
  const je = new Map();
  for (const b of daten.buchungen) if (b.kostenartId === kostenartId && b.status === 'bezahlt' && b.datum.startsWith(String(jahr))) je.set(b.datum.slice(0, 7), (je.get(b.datum.slice(0, 7)) || 0) + Math.abs(inCent(b.betrag)));
  const w = [...je.values()];
  if (w.length < 2) return false;
  const min = Math.min(...w), max = Math.max(...w);
  return max > 0 && (max - min) / max <= 0.1;
}

/** Prüfliste für den Wechsel von "jahr" nach "jahr + 1" */
export function jahreswechselPruefung(daten, jahr) {
  const neu = jahr + 1;
  const vorschlaege = vorlagenVorschlaege(daten, { heute: `${jahr}-12-31` })
    .map(v => ({ ...v, start: v.start < mk(neu, 1) ? mk(neu, 1) : v.start, gleichbleibend: gleichbleibend(daten, v.kostenart.id, jahr) }));
  const offeneGeplante = daten.buchungen.filter(b => b.status === 'geplant' && b.datum.startsWith(String(jahr))).sort((a, b) => a.datum.localeCompare(b.datum));
  const vorlagenEnden = daten.vorlagen.filter(v => v.aktiv && v.ende && v.ende >= mk(jahr, 1) && v.ende < mk(neu, 12));
  const mieter = [];
  for (const m of daten.mieter) {
    const imNeuen = imVertrag(m, mk(neu, 1));
    if (m.bis && m.bis.startsWith(String(jahr))) mieter.push({ mieter: m, art: 'endet', text: `Vertrag endet am ${m.bis}` });
    else if (m.bis && m.bis.startsWith(String(neu))) mieter.push({ mieter: m, art: 'endet', text: `Vertrag endet im neuen Jahr (${m.bis})` });
    if (imNeuen && sollImMonat(m, mk(neu, 1)) === null) mieter.push({ mieter: m, art: 'soll', text: 'keine Sollmiete hinterlegt' });
    const erh = (m.erhoehungen || []).filter(e => e.ab.startsWith(String(neu)));
    for (const e of erh) mieter.push({ mieter: m, art: 'erhoehung', text: `Mieterhöhung ab ${e.ab}` });
  }
  const bankOffen = (daten.bankOffen || []).filter(u => u.datum.startsWith(String(jahr))).length;
  const abschluss = (daten.jahresabschluesse || []).find(a => a.jahr === jahr) || null;
  return { jahr, neu, vorschlaege, offeneGeplante, vorlagenEnden, mieter, bankOffen, abschluss };
}

/**
 * Führt den Jahreswechsel aus (verändert daten).
 * wahl: { vorschlaege: [kostenartId…], geplante: { buchungId: 'lassen'|'verschieben'|'loeschen' } }
 */
export function fuehreJahreswechselAus(daten, jahr, wahl = {}, { heute = heuteIso() } = {}) {
  const p = jahreswechselPruefung(daten, jahr);
  const neu = jahr + 1;
  let vorlagen = 0, verschoben = 0, geloescht = 0;
  for (const v of p.vorschlaege) {
    if (!(wahl.vorschlaege || []).includes(v.kostenart.id)) continue;
    daten.vorlagen.push(neueVorlage({ kostenartId: v.kostenart.id, betrag: v.betrag, rhythmus: v.rhythmus, start: v.start }));
    vorlagen++;
  }
  const g = wahl.geplante || {};
  for (const b of p.offeneGeplante) {
    if (g[b.id] === 'loeschen') { daten.buchungen = daten.buchungen.filter(x => x.id !== b.id); geloescht++; }
    else if (g[b.id] === 'verschieben') {
      const x = daten.buchungen.find(y => y.id === b.id);
      x.datum = `${neu}-01-${x.datum.slice(8, 10) > '28' ? '28' : x.datum.slice(8, 10)}`;
      if (x.termin) x.termin = mk(neu, 1);
      verschoben++;
    }
  }
  const neueGeplante = erzeugeGeplante(daten, { heute: `${neu}-01-01`, bis: mk(neu, 12) });
  const e = ergebnisse(daten, { von: `${jahr}-01-01`, bis: `${jahr}-12-31`, modus: 'ist' });
  const eintrag = {
    jahr, am: heute,
    ergebnisse: Object.fromEntries(daten.bereiche.map(b => [b.id, { einnahmen: e.je[b.id]?.einnahmen || 0, ausgaben: e.je[b.id]?.ausgaben || 0, ergebnis: e.je[b.id]?.ergebnis || 0 }])),
    kontostaende: Object.fromEntries(daten.konten.map(k => [k.id, kontostand(daten, k.id, { bis: `${jahr}-12-31` }).cent])),
    vorlagen, verschoben, geloescht, neueGeplante,
    offenGelassen: p.offeneGeplante.length - verschoben - geloescht,
  };
  daten.jahresabschluesse = [...(daten.jahresabschluesse || []).filter(a => a.jahr !== jahr), eintrag].sort((a, b) => a.jahr - b.jahr);
  return eintrag;
}

export const centSumme = l => l.reduce((s, b) => s + inCent(b.betrag), 0);
