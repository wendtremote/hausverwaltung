// Schreib-Werkzeuge: Vorschau → Bestätigung → Sicherung → Speichern.
// 1. Jedes "…_vorschau"-Werkzeug rechnet die Änderung nur aus und schreibt nichts in die Daten.
//    Die Vorschau wird 15 Minuten in Cloudflare KV gemerkt und bekommt eine Id.
// 2. Erst "aenderung_bestaetigen" mit dieser Id führt sie aus – nur einmal, nur für dasselbe Google-Konto.
// 3. Vorher: Hat sich die Datei in Drive seit der Vorschau geändert (Revision oder Änderungszeit), wird abgelehnt.
// 4. Vorher: Der bisherige Stand wird im Drive-Ordner "Versionen" gesichert, wie es die App tut.
import { z } from 'zod';
import { migriere } from '../../core/model.js';
import { Hinweis } from './werkzeuge.js';
import { emailErlaubt } from './google.js';
import { holeMeta, ladeRoh, legeVersionAn, speichereDaten } from './drive.js';
import { planeBuchung, planeZuTun, wendeAn, fuerSpeichern } from './schreiben.js';

export const VORSCHAU_TTL = 15 * 60; // Sekunden
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum als JJJJ-MM-TT');
const VORSCHAU = { readOnlyHint: true, openWorldHint: false };
const SCHREIBEN = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const BITTE_BESTAETIGEN = 'Zeige dem Nutzer die Vorschau und frage ausdrücklich, ob sie so gespeichert werden soll. '
  + 'Nur wenn er ja sagt, "aenderung_bestaetigen" mit der vorschauId aufrufen.';

function antwort(wert) {
  return { content: [{ type: 'text', text: JSON.stringify(wert, null, 1) }] };
}

/**
 * @param server McpServer
 * @param umgebung { holeDaten, holeToken, kv, email, erlaubteEmail, jetzt? }
 */
export function registriereSchreibWerkzeuge(server, umgebung) {
  const { holeDaten, holeToken, kv, email, erlaubteEmail, jetzt = () => new Date() } = umgebung;

  const pruefeKonto = () => {
    if (!emailErlaubt(erlaubteEmail, email)) throw new Hinweis('Dieses Google-Konto darf nichts ändern.');
  };

  const vorschauWerkzeug = (name, titel, beschreibung, schema, plane) => {
    server.registerTool(name, { title: titel, description: beschreibung + ' Schreibt nichts. ' + BITTE_BESTAETIGEN, inputSchema: schema, annotations: { ...VORSCHAU, title: titel } }, async args => {
      try {
        pruefeKonto();
        const { daten, datei } = await holeDaten();
        const v = plane(daten, args || {});
        const id = crypto.randomUUID();
        const gueltigBis = new Date(jetzt().getTime() + VORSCHAU_TTL * 1000).toISOString();
        await kv.put(`vorschau:${id}`, JSON.stringify({
          email: String(email).toLowerCase(), aenderung: v.aenderung, zusammenfassung: v.zusammenfassung,
          datei: { id: datei.id, revision: datei.revision, geaendert: datei.geaendert, ordnerId: datei.ordnerId ?? null },
        }), { expirationTtl: VORSCHAU_TTL });
        return antwort({
          vorschauId: id, gueltigBis, gespeichert: false,
          aenderung: v.zusammenfassung, ...v.anzeige,
          datenstand: { revision: datei.revision, geaendert: datei.geaendert },
          naechsterSchritt: 'Noch nichts gespeichert. ' + BITTE_BESTAETIGEN,
        });
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: e instanceof Hinweis ? e.message : `Fehler: ${e.message}` }] };
      }
    });
  };

  vorschauWerkzeug('buchung_anlegen_vorschau', 'Buchung anlegen (Vorschau)',
    'Bereitet eine neue Buchung vor, wie die Schnellerfassung der App. Betrag positiv eingeben; ob Einnahme oder Ausgabe, ergibt sich aus der Kostenart. '
      + 'Bereich, Mieter und Person kommen von der Kostenart, wenn nicht angegeben. Status: Standard "bezahlt", bei Datum in der Zukunft "geplant". '
      + 'Die Vorschau zeigt die Buchung, die Monatssumme der Kostenart vorher/nachher und Hinweise (z. B. gleiche Buchung schon vorhanden).',
    {
      datum: datum.optional().describe('Datum JJJJ-MM-TT (Standard: heute)'),
      kostenart: z.string().describe('Name oder Id der Kostenart (siehe Werkzeug "kostenarten")'),
      betrag: z.number().describe('Betrag in Euro, z. B. 89.9'),
      bereich: z.string().optional().describe('"Haus 1", "Haus 2" oder "Privat", falls die Kostenart in mehreren Bereichen vorkommt'),
      konto: z.string().optional().describe('Konto, z. B. "Commerzbank" oder "Bar/Kasse"'),
      status: z.enum(['bezahlt', 'geplant']).optional(),
      kommentar: z.string().max(500).optional(),
      mieter: z.string().optional().describe('Mieter (nur nötig, wenn nicht schon an der Kostenart hinterlegt)'),
      person: z.string().optional().describe('Darlehensnehmer, wenn das Geld für eine Person ausgelegt wurde'),
      zuTun: z.string().max(300).optional().describe('gleich "zu tun" markieren: was ist noch zu tun?'),
      zuTunFrist: datum.optional().describe('Frist für "zu tun"'),
    }, (d, a) => planeBuchung(d, a));

  vorschauWerkzeug('zu_tun_vorschau', '„Zu tun“ setzen (Vorschau)',
    'Bereitet vor, bei einer Buchung "zu tun" (Handlungsbedarf, ⚑ im Journal) zu setzen oder als erledigt abzuhaken. Die Buchungs-Id liefert "buchungen_suchen".',
    {
      buchungId: z.string().describe('Id der Buchung'),
      an: z.boolean().optional().describe('true = zu tun setzen (Standard), false = als erledigt abhaken'),
      text: z.string().max(300).optional().describe('Was ist zu tun?'),
      frist: datum.optional().describe('Frist JJJJ-MM-TT'),
    }, (d, a) => planeZuTun(d, a));

  server.registerTool('aenderung_bestaetigen', {
    title: 'Änderung speichern',
    description: 'Speichert eine vorher gezeigte Vorschau in den Daten der App. NUR aufrufen, nachdem der Nutzer genau diese Vorschau gesehen und ausdrücklich zugestimmt hat. '
      + 'Jede Vorschau gilt einmal und 15 Minuten. Vor dem Speichern wird der bisherige Stand im Drive-Ordner "Versionen" gesichert. '
      + 'Wurde die Datei seit der Vorschau geändert (z. B. in der App), wird abgelehnt; dann neue Vorschau holen.',
    inputSchema: { vorschauId: z.string().describe('vorschauId aus der Vorschau') },
    annotations: { ...SCHREIBEN, title: 'Änderung speichern' },
  }, async ({ vorschauId }) => {
    try {
      pruefeKonto();
      const schluessel = `vorschau:${vorschauId}`;
      const roh = await kv.get(schluessel);
      if (!roh) throw new Hinweis('Diese Vorschau gibt es nicht (mehr): abgelaufen, schon ausgeführt oder falsche Id. Es wurde nichts geändert. Bitte eine neue Vorschau holen.');
      const v = JSON.parse(roh);
      if (v.email !== String(email).toLowerCase()) throw new Hinweis('Diese Vorschau gehört zu einem anderen Konto. Es wurde nichts geändert.');
      await kv.delete(schluessel); // jede Vorschau nur einmal

      const token = await holeToken();
      const meta = await holeMeta(token, v.datei.id);
      if (meta.revision !== v.datei.revision || meta.geaendert !== v.datei.geaendert) {
        throw new Hinweis(`Abgelehnt: Die Daten wurden seit der Vorschau geändert (Revision ${v.datei.revision} → ${meta.revision}). Es wurde nichts gespeichert. Bitte eine neue Vorschau holen.`);
      }
      const ordnerId = meta.ordnerId || v.datei.ordnerId;
      const vorher = await ladeRoh(token, v.datei.id);
      const zeit = jetzt();
      const neu = wendeAn(migriere(vorher), v.aenderung, zeit);
      const { daten, revision } = fuerSpeichern(neu, meta.revision, zeit);

      const sicherung = await legeVersionAn(token, ordnerId, vorher, { grund: `Vor Änderung über Claude: ${v.zusammenfassung}`, jetzt: zeit });
      // unmittelbar vor dem Schreiben noch einmal prüfen (Sicherung hat etwas gedauert)
      const nochmal = await holeMeta(token, v.datei.id);
      if (nochmal.revision !== meta.revision || nochmal.geaendert !== meta.geaendert) {
        throw new Hinweis('Abgelehnt: Die Daten wurden gerade eben geändert. Es wurde nichts gespeichert (nur eine Sicherung angelegt). Bitte eine neue Vorschau holen.');
      }
      const ergebnis = await speichereDaten(token, v.datei.id, daten, { revision });
      return antwort({
        gespeichert: true, aenderung: v.zusammenfassung,
        revision: { vorher: meta.revision, nachher: ergebnis.revision },
        sicherung: `Versionen/${sicherung.name}`,
        hinweis: 'Die App lädt den neuen Stand beim nächsten Öffnen oder Sichern. Hat die App gerade ungesicherte Änderungen, fragt sie, welcher Stand gelten soll.',
      });
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: e instanceof Hinweis ? e.message : `Fehler: ${e.message} – es wurde nichts gespeichert.` }] };
    }
  });
}
