// Tests der Lese-Werkzeuge mit erfundenen Testdaten (keine echten Daten).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { testDaten } from '../../tests/hilfen.mjs';
import { neuerMieter } from '../../core/model.js';
import * as w from '../src/werkzeuge.js';
import { registriereWerkzeuge } from '../src/server.js';

const HEUTE = '2026-06-15';

function daten() {
  const d = testDaten();
  d.mieter.push(neuerMieter({ id: 'm1', name: 'EG Muster', bereichId: 'haus1', von: '2026-01-01', sollmiete: 900 }));
  d.kostenarten.find(k => k.id === 'miete1').mieterId = 'm1';
  return d;
}

test('Übersicht rechnet wie die App', () => {
  const u = w.uebersicht(daten(), { von: '2026-01-01', bis: '2026-12-31' }, HEUTE);
  assert.equal(u.ergebnis['Haus 1'].einnahmen, 1800);
  assert.equal(u.ergebnis['Haus 1'].ausgaben, 1174.32);
  assert.equal(u.forderungenAnPersonen.summe, 1513.33);
  assert.equal(u.hinweise.ueberfaellig.buchungen.length, 1);
});

test('Buchungen suchen nach Bereich und Text', () => {
  const d = daten();
  assert.equal(w.buchungenSuchen(d, { bereich: 'Haus 1' }).anzahl, 6);
  const r = w.buchungenSuchen(d, { kostenart: 'lebensmittel' });
  assert.equal(r.anzahl, 3);
  assert.equal(r.summe, 417.35);
  assert.throws(() => w.buchungenSuchen(d, { bereich: 'Haus 9' }), w.Hinweis);
});

test('Monatsmatrix und Mietampel', () => {
  const d = daten();
  const m = w.monatsmatrix(d, { bereich: 'haus1', jahr: 2026, modus: 'ist' }, HEUTE);
  assert.equal(m.summe.einnahmen, 1800);
  assert.equal(m.einnahmen[0], 900);
  const a = w.mietampelAlle(d, { jahr: 2026 }, HEUTE);
  assert.equal(a.mieter[0].monate[0].status, 'bezahlt');
  assert.equal(a.mieter[0].monate[2].status, 'fehlt');
  assert.equal(a.mieter[0].rueckstandBisHeute, 3600);
  const k = w.mieterkontoAnzeigen(d, { mieter: 'muster' }, HEUTE);
  assert.equal(k.saldo, -3600);
});

test('Jahresauswertung mit Steuerliste, Vermögen, Verrechnung', () => {
  const d = daten();
  const j = w.jahresauswertung(d, { jahr: 2026, steuer: true }, HEUTE);
  assert.equal(j.bereiche.length, 3);
  assert.equal(j.steuerliste.length, 2);
  assert.ok(w.vermoegenAnzeigen(d, {}, HEUTE).summeForderungen > 0);
  assert.ok(Array.isArray(w.verrechnung(d)));
  assert.ok(w.kostenartenListe(d, { bereich: 'Privat' }).length >= 2);
});

test('MCP-Server: Werkzeuge sind gelistet, nur lesend und liefern JSON', async () => {
  const server = new McpServer({ name: 'test', version: '0' });
  registriereWerkzeuge(server, async () => ({ daten: daten(), datei: { geaendert: '2026-06-01T10:00:00Z' } }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 11);
  assert.ok(tools.every(t => t.annotations?.readOnlyHint === true));
  const r = await client.callTool({ name: 'buchungen_suchen', arguments: { bereich: 'Haus 2' } });
  assert.equal(JSON.parse(r.content[0].text).anzahl, 2);
  const f = await client.callTool({ name: 'mieterkonto', arguments: { mieter: 'niemand' } });
  assert.equal(f.isError, true);
});

test('MCP-Endpunkt: lädt die Datei aus Drive und antwortet über HTTP', async () => {
  const { mcpHandler } = await import('../src/mcp.js');
  const aufrufe = [];
  const echt = globalThis.fetch;
  globalThis.fetch = async (url, opt) => {
    aufrufe.push(String(url));
    const u = String(url);
    if (u.includes('/files?')) {
      const q = decodeURIComponent(new URL(u).searchParams.get('q'));
      return Response.json({ files: q.includes('folder') ? [{ id: 'ordner1' }] : [{ id: 'datei1', modifiedTime: '2026-06-01T10:00:00Z', appProperties: { revision: '7' } }] });
    }
    if (u.includes('/files/datei1?alt=media')) {
      assert.equal(opt.headers.Authorization, 'Bearer g-token');
      return Response.json(daten());
    }
    throw new Error('unerwartet: ' + u);
  };
  try {
    const anfrage = body => new Request('https://x.example/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) });
    const ctx = { props: { accessToken: 'g-token', refreshToken: 'r', ablauf: Date.now() + 600000 } };
    const r = await mcpHandler.fetch(anfrage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'stand', arguments: {} } }), {}, ctx);
    assert.equal(r.status, 200);
    const j = await r.json();
    const stand = JSON.parse(j.result.content[0].text);
    assert.equal(stand.anzahl.mieter, 1);
    assert.equal(stand.driveGeaendert, '2026-06-01T10:00:00Z');
    assert.ok(aufrufe.some(u => u.includes('alt=media')));
  } finally {
    globalThis.fetch = echt;
  }
});
