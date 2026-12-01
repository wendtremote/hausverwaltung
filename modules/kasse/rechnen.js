// Kasse (Bargeld): Kassenbuch mit laufendem Bestand.
import { inCent } from '../../core/format.js';

/** Wirkung einer Buchung auf den Kassenbestand in Cent (+ = Geld kommt in die Kasse) */
export function kassenWirkung(b, art) {
  const c = inCent(b.betrag);
  if (art === 'einnahme') return c;
  if (art === 'kassenzugang') return c;
  return -c; // Ausgaben, Umbuchungen aus der Kasse, verliehenes Geld
}

/** Kassenbuch eines Bar-Kontos: Zeilen mit laufendem Bestand */
export function kassenbuch(daten, kontoId = 'kasse', { von = null, bis = null, nurBezahlt = true } = {}) {
  const konto = daten.konten.find(k => k.id === kontoId) || {};
  const kas = new Map(daten.kostenarten.map(k => [k.id, k]));
  const gr = new Map(daten.gruppen.map(g => [g.id, g]));
  const alle = daten.buchungen
    .filter(b => b.kontoId === kontoId && (!nurBezahlt || b.status === 'bezahlt') && (!konto.anfangsdatum || b.datum >= konto.anfangsdatum))
    .sort((a, b) => a.datum.localeCompare(b.datum) || a.erstelltAm.localeCompare(b.erstelltAm));
  let bestand = inCent(konto.anfangsbestand || 0);
  let vortrag = bestand;
  const zeilen = [];
  for (const b of alle) {
    const k = kas.get(b.kostenartId);
    const art = b.kassenzugang ? 'kassenzugang' : gr.get(k?.gruppeId)?.art;
    const w = kassenWirkung(b, art);
    if (von && b.datum < von) { bestand += w; vortrag = bestand; continue; }
    if (bis && b.datum > bis) continue;
    bestand += w;
    zeilen.push({ buchung: b, kostenart: k, ein: w > 0 ? w : 0, aus: w < 0 ? -w : 0, bestand });
  }
  return { zeilen, vortrag, bestand, summeEin: zeilen.reduce((s, z) => s + z.ein, 0), summeAus: zeilen.reduce((s, z) => s + z.aus, 0) };
}
