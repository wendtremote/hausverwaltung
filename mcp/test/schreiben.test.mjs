// Tests des Schreibmodus mit erfundenen Testdaten und nachgebautem Google Drive (keine echten Daten).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { testDaten } from '../../tests/hilfen.mjs';
import { neuerMieter, migriere } from '../../core/model.js';
import { planeBuchung, planeZuTun, wendeAn, findeKostenart } from '../src/schreiben.js';
import { registriereSchreibWerkzeuge } from '../src/schreibwerkzeuge.js';
import { emailErlaubt } from '../src/google.js';
import { Hinweis } from '../src/werkzeuge.js';

const HEUTE = '2026-06-15';
const KONTO = 'test@example.org';

function daten() {
  const d = testDaten();
  d.meta.revision = 7;
  d.mieter.push(neuerMieter({ id: 'm1', name: 'EG Muster', bereichId: 'haus1', von: '2026-01-01', sollmiete: 600, nebenkosten: 150 }));
  d.kostenarten.find(k => k.id === 'miete1').mieterId = 'm1';
  for (const b of d.buchungen) b.quelle = 'ods'; // wie aus der alten Tabelle: nicht automatisch teilen
  return d;
}

test('Buchung planen: Werte wie in der App, Kostenart bestimmt Bereich', () => {
  const d = daten();
  const v = planeBuchung(d, { datum: '2026-06-10', kostenart: 'lebensmittel', betrag: 23.456, konto: 'Bar/Kasse', kommentar: 'Markt' }, HEUTE);
  assert.equal(v.aenderung.buchung.betrag, 23.46);
  assert.equal(v.aenderung.buchung.bereichId, 'privat');
  assert.equal(v.aenderung.buchung.status, 'bezahlt');
  assert.equal(v.aenderung.buchung.kontoId, 'kasse');
  assert.equal(v.anzeige.neueBuchungen.length, 1);
  assert.equal(v.anzeige.neueBuchungen[0].zaehltAls, 'Ausgabe');
  assert.deepEqual(v.anzeige.monatssumme, { kostenart: 'lebensmittel', monat: '2026-06', vorher: 0, nachher: 23.46 });
  assert.equal(d.buchungen.length, 15, 'die Vorschau verändert die Daten nicht');
  // Zukunft = geplant
  assert.equal(planeBuchung(d, { datum: '2026-07-01', kostenart: 'rente', betrag: 10 }, HEUTE).aenderung.buchung.status, 'geplant');
});

test('Buchung planen: Fehler und Hinweise', () => {
  const d = daten();
  assert.throws(() => planeBuchung(d, { datum: '2026-02-30', kostenart: 'rente', betrag: 1 }, HEUTE), Hinweis);
  assert.throws(() => planeBuchung(d, { kostenart: 'rente', betrag: 0 }, HEUTE), Hinweis);
  assert.throws(() => planeBuchung(d, { kostenart: 'gibtsnicht', betrag: 1 }, HEUTE), Hinweis);
  assert.throws(() => findeKostenart(d, 'miete'), /Mehrere/);
  assert.equal(findeKostenart(d, 'miete', 'haus2').id, 'miete2');
  const doppelt = planeBuchung(d, { datum: '2026-01-20', kostenart: 'lebensmittel', betrag: 417.05, konto: 'kasse' }, HEUTE);
  assert.ok(doppelt.anzeige.hinweise.some(h => h.includes('gleiche Buchung')));
});

test('Mietzahlung wird wie in der App in Kaltmiete und Nebenkosten geteilt', () => {
  const d = daten();
  const v = planeBuchung(d, { datum: '2026-06-03', kostenart: 'miete1', betrag: 750, konto: 'commerzbank' }, HEUTE);
  assert.equal(v.anzeige.neueBuchungen.length, 2);
  const summe = v.anzeige.neueBuchungen.reduce((s, b) => s + b.betrag, 0);
  assert.equal(summe, 750);
  assert.ok(v.anzeige.neueBuchungen.some(b => b.betrag === 150 && b.mieter === 'EG Muster'));
});

test('zu tun setzen und erledigen wie das Häkchen im Journal', () => {
  const d = daten();
  const b = d.buchungen[3];
  const v = planeZuTun(d, { buchungId: b.id, text: 'Bescheid prüfen', frist: '2026-07-01' });
  assert.equal(v.anzeige.geaenderteBuchungen.length, 1);
  assert.equal(v.anzeige.geaenderteBuchungen[0].nachher.zuTun, 'Bescheid prüfen (bis 01.07.2026)');
  const n = wendeAn(structuredClone(d), v.aenderung);
  assert.deepEqual(n.buchungen[3].handlungsbedarf, { text: 'Bescheid prüfen', frist: '2026-07-01', erledigt: false });
  assert.match(n.aenderungen.at(-1).text, /Handlungsbedarf markiert.*über Claude/);
  assert.throws(() => planeZuTun(d, { buchungId: b.id, an: false }), /nichts offen/);
  const fertig = planeZuTun(n, { buchungId: b.id, an: false });
  const n2 = wendeAn(structuredClone(n), fertig.aenderung);
  assert.equal(n2.buchungen[3].handlungsbedarf.erledigt, true);
  assert.equal(n2.buchungen[3].handlungsbedarf.text, 'Bescheid prüfen');
  assert.throws(() => planeZuTun(d, { buchungId: 'nix' }), Hinweis);
});

test('E-Mail-Freigabe', () => {
  assert.equal(emailErlaubt('A@x.de, b@y.de', 'a@X.de'), true);
  assert.equal(emailErlaubt('a@x.de', 'c@x.de'), false);
  assert.equal(emailErlaubt('', 'a@x.de'), false);
  assert.equal(emailErlaubt('a@x.de', undefined), false);
});

// ---------------------------------------------------------------------------
// Ablauf Vorschau → Bestätigen mit nachgebautem Drive und KV

function nachgebautesDrive(start) {
  const drive = { datei: structuredClone(start), revision: 7, geaendert: '2026-06-01T10:00:00Z', versionen: [], ordner: [], aufrufe: [] };
  drive.fremdeAenderung = () => { drive.revision++; drive.geaendert = '2026-06-01T11:00:00Z'; };
  drive.fetch = async (url, opt = {}) => {
    const u = new URL(String(url));
    const m = opt.method || 'GET';
    drive.aufrufe.push(`${m} ${u.pathname}`);
    if (u.pathname === '/drive/v3/files' && m === 'GET') {
      const q = u.searchParams.get('q');
      if (q.includes("name='Hausverwaltung'")) return Response.json({ files: [{ id: 'ordner1' }] });
      if (q.includes("name='Versionen'")) return Response.json({ files: drive.ordner.map(id => ({ id })) });
      return Response.json({ files: [{ id: 'datei1', modifiedTime: drive.geaendert, appProperties: { revision: String(drive.revision) }, parents: ['ordner1'] }] });
    }
    if (u.pathname === '/drive/v3/files' && m === 'POST') { drive.ordner.push('versionen1'); return Response.json({ id: 'versionen1' }); }
    if (u.pathname === '/drive/v3/files/datei1' && u.searchParams.get('alt') === 'media') return Response.json(structuredClone(drive.datei));
    if (u.pathname === '/drive/v3/files/datei1') return Response.json({ id: 'datei1', modifiedTime: drive.geaendert, appProperties: { revision: String(drive.revision) }, parents: ['ordner1'] });
    const teil = name => JSON.parse(opt.body.split('\r\n\r\n')[name === 'meta' ? 1 : 2].split('\r\n--')[0]);
    if (u.pathname === '/upload/drive/v3/files' && m === 'POST') {
      drive.versionen.push({ meta: teil('meta'), daten: teil('daten') });
      return Response.json({ id: 'v' + drive.versionen.length, name: teil('meta').name });
    }
    if (u.pathname === '/upload/drive/v3/files/datei1' && m === 'PATCH') {
      drive.datei = teil('daten');
      drive.revision = Number(teil('meta').appProperties.revision);
      drive.geaendert = '2026-06-01T12:00:00Z';
      return Response.json({ id: 'datei1', modifiedTime: drive.geaendert });
    }
    throw new Error('unerwartet: ' + m + ' ' + url);
  };
  return drive;
}

function kvAttrappe() {
  const m = new Map();
  return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); } };
}

async function verbinde(drive, kv, { email = KONTO } = {}) {
  const { ladeDaten } = await import('../src/drive.js');
  const server = new McpServer({ name: 't', version: '0' });
  registriereSchreibWerkzeuge(server, {
    holeDaten: () => ladeDaten('tok'), holeToken: async () => 'tok', kv, email, erlaubteEmail: KONTO,
    jetzt: () => new Date('2026-06-15T08:00:00Z'),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
  const ruf = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    return { fehler: !!r.isError, text: r.content[0].text, json: r.isError ? null : JSON.parse(r.content[0].text) };
  };
  return { client, ruf };
}

async function mitDrive(drive, fn) {
  const echt = globalThis.fetch;
  globalThis.fetch = drive.fetch;
  try { await fn(); } finally { globalThis.fetch = echt; }
}

test('Vorschau schreibt nichts, Bestätigung sichert zuerst und speichert dann mit neuer Revision', async () => {
  const drive = nachgebautesDrive(daten());
  const kv = kvAttrappe();
  await mitDrive(drive, async () => {
    const { client, ruf } = await verbinde(drive, kv);
    const tools = (await client.listTools()).tools;
    assert.equal(tools.find(t => t.name === 'buchung_anlegen_vorschau').annotations.readOnlyHint, true);
    assert.equal(tools.find(t => t.name === 'aenderung_bestaetigen').annotations.readOnlyHint, false);

    const v = await ruf('buchung_anlegen_vorschau', { datum: '2026-06-10', kostenart: 'lebensmittel', betrag: 12.5, konto: 'Bar/Kasse' });
    assert.equal(v.fehler, false, v.text);
    assert.equal(v.json.gespeichert, false);
    assert.ok(v.json.vorschauId);
    assert.ok(!drive.aufrufe.some(a => a.startsWith('POST /upload') || a.startsWith('PATCH')), 'Vorschau schreibt nichts nach Drive');

    const r = await ruf('aenderung_bestaetigen', { vorschauId: v.json.vorschauId });
    assert.equal(r.fehler, false, r.text);
    assert.equal(r.json.gespeichert, true);
    assert.deepEqual(r.json.revision, { vorher: 7, nachher: 8 });
    // Reihenfolge: erst Sicherung, dann Speichern
    const sicherung = drive.aufrufe.indexOf('POST /upload/drive/v3/files');
    const speichern = drive.aufrufe.indexOf('PATCH /upload/drive/v3/files/datei1');
    assert.ok(sicherung >= 0 && speichern > sicherung);
    assert.equal(drive.versionen.length, 1);
    assert.equal(drive.versionen[0].daten.buchungen.length, 15, 'Sicherung = Stand vor der Änderung');
    assert.match(drive.versionen[0].meta.name, /^daten_2026-06-15_10-00-00\.json$/);
    assert.match(drive.versionen[0].meta.appProperties.grund, /Vor Änderung über Claude/);
    const neu = migriere(drive.datei);
    assert.equal(neu.buchungen.length, 16);
    assert.equal(neu.meta.revision, 8);
    assert.equal(neu.meta.geraet, 'Claude (MCP)');
    assert.equal(drive.revision, 8);

    // dieselbe Vorschau ein zweites Mal: abgelehnt
    const nochmal = await ruf('aenderung_bestaetigen', { vorschauId: v.json.vorschauId });
    assert.equal(nochmal.fehler, true);
    assert.match(nochmal.text, /gibt es nicht/);
    assert.equal(migriere(drive.datei).buchungen.length, 16);
  });
});

test('Bestätigen wird abgelehnt, wenn die Datei seit der Vorschau geändert wurde', async () => {
  const drive = nachgebautesDrive(daten());
  const kv = kvAttrappe();
  await mitDrive(drive, async () => {
    const { ruf } = await verbinde(drive, kv);
    const b = drive.datei.buchungen[3];
    const v = await ruf('zu_tun_vorschau', { buchungId: b.id, text: 'Rechnung anfordern' });
    assert.equal(v.fehler, false, v.text);
    drive.fremdeAenderung(); // z. B. in der App gesichert
    const r = await ruf('aenderung_bestaetigen', { vorschauId: v.json.vorschauId });
    assert.equal(r.fehler, true);
    assert.match(r.text, /seit der Vorschau geändert/);
    assert.equal(drive.versionen.length, 0);
    assert.ok(!drive.aufrufe.some(a => a.startsWith('PATCH')));
  });
});

test('Anderes Google-Konto darf weder Vorschau noch Bestätigung', async () => {
  const drive = nachgebautesDrive(daten());
  const kv = kvAttrappe();
  await mitDrive(drive, async () => {
    const { ruf } = await verbinde(drive, kv, { email: 'fremd@example.org' });
    const v = await ruf('buchung_anlegen_vorschau', { kostenart: 'rente', betrag: 1 });
    assert.equal(v.fehler, true);
    const r = await ruf('aenderung_bestaetigen', { vorschauId: 'x' });
    assert.equal(r.fehler, true);
    assert.equal(kv.m.size, 0);
  });
});

test('Vorschau eines anderen Kontos kann nicht bestätigt werden', async () => {
  const drive = nachgebautesDrive(daten());
  const kv = kvAttrappe();
  await mitDrive(drive, async () => {
    const { ruf } = await verbinde(drive, kv);
    const v = await ruf('buchung_anlegen_vorschau', { kostenart: 'rente', betrag: 1, datum: '2026-06-01' });
    const id = v.json.vorschauId;
    const eintrag = JSON.parse(kv.m.get(`vorschau:${id}`));
    kv.m.set(`vorschau:${id}`, JSON.stringify({ ...eintrag, email: 'fremd@example.org' }));
    const r = await ruf('aenderung_bestaetigen', { vorschauId: id });
    assert.equal(r.fehler, true);
    assert.match(r.text, /anderen Konto/);
  });
});
