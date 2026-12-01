import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../core/store.js';
import { Sync, SpeicherBackend } from '../core/sync.js';
import { testDaten, SpeicherAttrappe } from './hilfen.mjs';

function geraet(backend, konflikt = async () => 'abbrechen') {
  const store = new Store({ speicher: new SpeicherAttrappe() });
  const sync = new Sync(store, backend, { konflikt });
  return { store, sync };
}

test('Erste Sicherung legt Datei und Version an', async () => {
  const be = new SpeicherBackend();
  const a = geraet(be);
  a.store.ersetze(testDaten(), { alsAenderung: false });
  a.store.aendere('x', d => { d.buchungen.pop(); });
  assert.equal((await a.sync.beimStart()).aktion, 'keineDatei');
  const r = await a.sync.sichere({ manuell: true });
  assert.equal(r.aktion, 'gesichert');
  assert.equal(be.datei.revision, 1);
  assert.equal(a.store.sync.ungesichert, 0);
  assert.equal(be.versionen.length, 1);
});

test('Anderes Gerät lädt beim Öffnen den neuesten Stand', async () => {
  const be = new SpeicherBackend();
  const a = geraet(be);
  a.store.ersetze(testDaten(), { alsAenderung: false });
  await a.sync.sichere({ manuell: true });
  const b = geraet(be);
  const r = await b.sync.beimStart();
  assert.equal(r.aktion, 'geladen');
  assert.equal(b.store.daten.buchungen.length, a.store.daten.buchungen.length);
  assert.equal(b.store.sync.basisRevision, 1);
});

test('Konflikt: Drive neuer und lokal ungesichert → Rückfrage, Drive übernehmen', async () => {
  const be = new SpeicherBackend();
  let gefragt = 0;
  const a = geraet(be);
  a.store.ersetze(testDaten(), { alsAenderung: false });
  await a.sync.sichere({ manuell: true });
  const b = geraet(be, async () => { gefragt++; return 'drive'; });
  await b.sync.beimStart();
  // A ändert und sichert
  a.store.aendere('A', d => { d.buchungen.pop(); });
  await a.sync.sichere();
  // B ändert lokal, ohne den neuen Stand zu kennen
  b.store.aendere('B', d => { d.buchungen.push({ ...d.buchungen[0], id: 'neu' }); });
  const versionenVorher = be.versionen.length;
  const r = await b.sync.sichere();
  assert.equal(gefragt, 1);
  assert.equal(r.aktion, 'driveUebernommen');
  assert.equal(b.store.daten.buchungen.length, a.store.daten.buchungen.length);
  assert.ok(be.versionen.length > versionenVorher, 'lokaler Stand als Version gesichert');
  assert.equal(be.versionen[0].name, 'Lokaler Stand vor Konflikt');
});

test('Konflikt: eigenen Stand behalten überschreibt Drive, alter Drive-Stand bleibt als Version', async () => {
  const be = new SpeicherBackend();
  const a = geraet(be);
  a.store.ersetze(testDaten(), { alsAenderung: false });
  await a.sync.sichere({ manuell: true });
  const b = geraet(be, async () => 'lokal');
  await b.sync.beimStart();
  a.store.aendere('A', d => { d.buchungen.pop(); });
  await a.sync.sichere();
  b.store.aendere('B', d => { d.buchungen = d.buchungen.slice(0, 2); });
  await b.sync.sichere();
  assert.equal(be.datei.daten.buchungen.length, 2);
  assert.equal(be.datei.revision, 3);
  assert.ok(be.versionen.some(v => v.name === 'Drive-Stand vor Überschreiben'));
});

test('Konflikt abbrechen ändert nichts', async () => {
  const be = new SpeicherBackend();
  const a = geraet(be);
  a.store.ersetze(testDaten(), { alsAenderung: false });
  await a.sync.sichere({ manuell: true });
  const b = geraet(be, async () => 'abbrechen');
  await b.sync.beimStart();
  a.store.aendere('A', d => { d.buchungen.pop(); });
  await a.sync.sichere();
  b.store.aendere('B', d => { d.buchungen = []; });
  const r = await b.sync.sichere();
  assert.equal(r.aktion, 'abgebrochen');
  assert.equal(be.datei.revision, 2);
  assert.equal(b.store.daten.buchungen.length, 0);
});

test('Versionsverlauf wird auf die eingestellte Anzahl begrenzt; Auto-Sicherung legt seltener Versionen an', async () => {
  const be = new SpeicherBackend();
  let t = Date.parse('2026-12-01T10:00:00Z');
  const store = new Store({ speicher: new SpeicherAttrappe() });
  const sync = new Sync(store, be, { jetzt: () => new Date(t) });
  store.ersetze(testDaten(), { alsAenderung: false });
  store.aendere('e', d => { d.einstellungen.versionenBehalten = 5; d.einstellungen.versionAbstandMinuten = 60; });
  for (let i = 0; i < 8; i++) { store.aendere('m' + i, d => { d.buchungen.pop(); }); await sync.sichere({ manuell: true }); t += 1000; }
  assert.equal(be.versionen.length, 5);
  const vorher = be.versionen.length;
  // automatische Sicherungen innerhalb von 60 Minuten: keine neue Version
  be.versionen = be.versionen.slice(0, 2);
  for (let i = 0; i < 3; i++) { store.aendere('a' + i, d => { d.buchungen.pop(); }); await sync.sichere(); t += 5 * 60000; }
  assert.equal(be.versionen.length, 2);
  t += 60 * 60000;
  store.aendere('spät', d => { d.buchungen.pop(); });
  await sync.sichere();
  assert.equal(be.versionen.length, 3);
  void vorher;
});

test('Version wiederherstellen ist rückgängig machbar und gilt als ungesichert', async () => {
  const be = new SpeicherBackend();
  const a = geraet(be);
  a.store.ersetze(testDaten(), { alsAenderung: false });
  await a.sync.sichere({ manuell: true });
  const id = be.versionen[0].id;
  a.store.aendere('alles weg', d => { d.buchungen = []; });
  await a.sync.sichere({ manuell: true });
  await a.sync.stelleVersionWiederHer(id);
  assert.equal(a.store.daten.buchungen.length, testDaten().buchungen.length);
  assert.ok(a.store.sync.ungesichert > 0);
  a.store.rueckgaengig();
  assert.equal(a.store.daten.buchungen.length, 0);
});
