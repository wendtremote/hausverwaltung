// Meldet die Lese-Werkzeuge beim MCP-Server an. Alle hier sind nur lesend (readOnlyHint); Schreiben: schreibwerkzeuge.js.
import { z } from 'zod';
import * as w from './werkzeuge.js';

const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum als JJJJ-MM-TT').optional();
const jahr = z.number().int().min(2000).max(2100).optional().describe('Jahr, z. B. 2026 (Standard: aktuelles Jahr)');
const modus = z.enum(['ist', 'prognose']).optional().describe('ist = nur bezahlt, prognose = bezahlt + geplant');
const bereich = z.string().optional().describe('Bereich: "Haus 1", "Haus 2" oder "Privat"');
const LESEN = { readOnlyHint: true, openWorldHint: false };

function antwort(wert) {
  return { content: [{ type: 'text', text: JSON.stringify(wert, null, 1) }] };
}

/**
 * @param server McpServer
 * @param holeDaten async () => { daten, datei }
 */
export function registriereWerkzeuge(server, holeDaten) {
  const werkzeug = (name, titel, beschreibung, schema, fn) => {
    server.registerTool(name, { title: titel, description: beschreibung, inputSchema: schema, annotations: { ...LESEN, title: titel } }, async args => {
      try {
        const { daten, datei } = await holeDaten();
        return antwort(fn(daten, args || {}, datei));
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: e instanceof w.Hinweis ? e.message : `Fehler: ${e.message}` }] };
      }
    });
  };

  werkzeug('stand', 'Datenstand', 'Stand der Daten (letzte Sicherung, Revision) sowie Bereiche, Konten und Personen mit ihren Namen.', {},
    (d, _a, datei) => ({ ...w.stand(d), driveGeaendert: datei.geaendert }));

  werkzeug('uebersicht', 'Übersicht', 'Wie die Startseite der App: Ergebnis je Bereich (Einnahmen, Kosten, Ergebnis), Forderungen an Personen, Kontostände und Hinweise (überfällig, fehlende Mieten). Standard: 1. Januar bis heute, nur bezahlt.',
    { von: datum, bis: datum, modus }, (d, a) => w.uebersicht(d, a));

  werkzeug('buchungen_suchen', 'Buchungen suchen', 'Sucht im Journal. Text sucht in Kostenart, Kommentar, Bank-Text und Betrag. Liefert Anzahl, Summe und die neuesten Treffer.',
    {
      text: z.string().optional(), von: datum, bis: datum, bereich,
      kostenart: z.string().optional().describe('Name oder Teil des Namens der Kostenart'),
      mieter: z.string().optional().describe('Name oder Teil des Namens des Mieters'),
      status: z.enum(['bezahlt', 'geplant']).optional(),
      handlungsbedarf: z.boolean().optional().describe('nur Buchungen mit offenem Handlungsbedarf'),
      limit: z.number().int().min(1).max(500).optional().describe('höchstens so viele Buchungen zeigen (Standard 50)'),
    }, (d, a) => w.buchungenSuchen(d, a));

  werkzeug('monatsmatrix', 'Monatsmatrix', 'Monatsmatrix eines Bereichs wie in der App: je Kostenart 12 Monatswerte und Summe, dazu Einnahmen, Ausgaben, Ergebnis und kumuliertes Ergebnis je Monat.',
    { bereich: z.string().describe('Bereich: "Haus 1", "Haus 2" oder "Privat"'), jahr, modus }, (d, a) => w.monatsmatrix(d, a));

  werkzeug('mietampel', 'Mietampel', 'Mietstatus je Mieter und Monat (bezahlt, teilweise, fehlt, Soll fehlt) mit Soll, Ist und Rückstand.',
    { jahr, bereich }, (d, a) => w.mietampelAlle(d, a));

  werkzeug('mieterkonto', 'Mieterkonto', 'Laufendes Konto eines Mieters: Soll, Zahlungen und Saldo je Monat.',
    { mieter: z.string().describe('Name oder Teil des Namens'), ab: datum, bis: datum }, (d, a) => w.mieterkontoAnzeigen(d, a));

  werkzeug('offene_punkte', 'Offene Punkte', 'Offene Aufgaben und Buchungen mit Handlungsbedarf, nach Frist sortiert.',
    { mitErledigten: z.boolean().optional() }, (d, a) => w.offenePunkteListe(d, a));

  werkzeug('jahresauswertung', 'Jahresauswertung', 'Jahressummen je Bereich und Gruppe. Mit steuer=true zusätzlich die Steuerliste (Anlage V) für Haus 1 und Haus 2.',
    { jahr, modus, steuer: z.boolean().optional() }, (d, a) => w.jahresauswertung(d, a));

  werkzeug('vermoegen', 'Vermögen', 'Vermögensübersicht zum Stichtag: Kontostände, Forderungen an Personen, Restschulden (soweit bekannt).',
    { stichtag: datum }, (d, a) => w.vermoegenAnzeigen(d, a));

  werkzeug('verrechnung', 'Interne Verrechnung', 'Wer schuldet wem zwischen den Bereichen (z. B. Haus 2 an Haus 1).', {}, d => w.verrechnung(d));

  werkzeug('kostenarten', 'Kostenarten', 'Liste der Kostenarten (Zeilen der Monatsmatrix) mit Bereich und Gruppe.', { bereich }, (d, a) => w.kostenartenListe(d, a));
}
