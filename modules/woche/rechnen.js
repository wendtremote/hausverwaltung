// Wochenbericht: Geld der Woche, fehlende Mieten, anstehende Zahlungen, offene Punkte, Abweichungen.
import { inCent, heuteIso } from '../../core/format.js';
import { indexe, artVon } from '../../core/calc.js';
import { woche, plusTage, abweichungen } from '../auswertung/rechnen.js';
import { mietHinweise } from '../mieter/rechnen.js';
import { offenePunkte } from '../offen/rechnen.js';

const nachDatum = (a, b) => a.datum.localeCompare(b.datum) || a.id.localeCompare(b.id);
const summe = l => l.reduce((s, b) => s + inCent(b.betrag), 0);

export function wochenbericht(daten, { tag = heuteIso() } = {}) {
  const w = woche(tag);
  const idx = indexe(daten);
  const bezahlt = daten.buchungen.filter(b => b.status === 'bezahlt' && b.datum >= w.von && b.datum <= w.bis).sort(nachDatum);
  const eingaenge = bezahlt.filter(b => artVon(b, idx) === 'einnahme');
  const ausgaenge = bezahlt.filter(b => artVon(b, idx) === 'ausgabe');
  const sonstige = bezahlt.filter(b => !['einnahme', 'ausgabe'].includes(artVon(b, idx)));
  const nVon = plusTage(w.bis, 1), nBis = plusTage(w.bis, 7);
  const geplant = daten.buchungen.filter(b => b.status === 'geplant').sort(nachDatum);
  // Fehlende Mieten zum Ende der Woche (bzw. heute, falls die Woche noch läuft)
  const stichtag = w.bis < heuteIso() ? w.bis : (tag > heuteIso() ? tag : heuteIso());
  return {
    woche: w, stichtag,
    eingaenge, ausgaenge, sonstige,
    summeEin: summe(eingaenge), summeAus: summe(ausgaenge),
    naechste: { von: nVon, bis: nBis, buchungen: geplant.filter(b => b.datum >= nVon && b.datum <= nBis) },
    ueberfaellig: geplant.filter(b => b.datum < stichtag),
    mieten: mietHinweise(daten, { heute: stichtag }),
    abweichungen: abweichungen(daten, { von: w.von, bis: w.bis }),
    offen: offenePunkte(daten),
    bankOffen: (daten.bankOffen || []).length,
  };
}
