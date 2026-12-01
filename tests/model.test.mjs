import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leereDaten, migriere, pruefe, DATEN_VERSION } from '../core/model.js';
import { Store } from '../core/store.js';
import { testDaten, SpeicherAttrappe } from './hilfen.mjs';

test('Leere Daten sind gültig und haben die aktuelle Version', () => {
  const d = leereDaten();
  assert.equal(d.version, DATEN_VERSION);
  assert.deepEqual(pruefe(d), []);
  assert.deepEqual(pruefe(testDaten()), []);
});

test('Migration läuft schrittweise und ergänzt fehlende Felder', () => {
  const alt = { schema: 'hausverwaltung', version: 1, buchungen: [], kostenarten: [] };
  const mig = {
    1: d => ({ ...d, version: 2, neu: 'a' }),
    2: d => ({ ...d, version: 3, neu: d.neu + 'b' }),
  };
  const d = migriere(alt, mig, 3);
  assert.equal(d.version, 3);
  assert.equal(d.neu, 'ab');
  assert.ok(Array.isArray(d.konten) && d.konten.length > 0, 'Standardkonten ergänzt');
  assert.equal(d.einstellungen.autoSicherungMinuten, 5);
});

test('Daten einer neueren App-Version werden abgelehnt', () => {
  assert.throws(() => migriere({ schema: 'hausverwaltung', version: 99 }), /neueren App-Version/);
  assert.throws(() => migriere({ schema: 'anderes', version: 1 }), /Unbekanntes Datenformat/);
});

test('Store: Änderung, Rückgängig, Wiederholen, lokaler Zwischenspeicher', () => {
  const sp = new SpeicherAttrappe();
  const s = new Store({ speicher: sp });
  s.ersetze(testDaten(), { alsAenderung: false });
  const n = s.daten.buchungen.length;
  s.aendere('Löschen', d => { d.buchungen.pop(); });
  assert.equal(s.daten.buchungen.length, n - 1);
  assert.equal(s.sync.ungesichert, 1);
  assert.equal(s.rueckgaengig(), 'Löschen');
  assert.equal(s.daten.buchungen.length, n);
  assert.equal(s.wiederholen(), 'Löschen');
  assert.equal(s.daten.buchungen.length, n - 1);
  // Änderungsverlauf
  assert.equal(s.daten.aenderungen.at(-1).text, 'Löschen');
  // lokal wieder laden
  const s2 = new Store({ speicher: sp });
  assert.ok(s2.ladeLokal());
  assert.equal(s2.daten.buchungen.length, n - 1);
  assert.equal(s2.sync.ungesichert, s.sync.ungesichert);
});

test('Store: Änderung ohne Wirkung erzeugt keinen Rückgängig-Schritt', () => {
  const s = new Store({ speicher: new SpeicherAttrappe() });
  s.aendere('nichts', () => {});
  assert.equal(s.kannRueckgaengig(), false);
});

test('Store: Fehler in einer Änderung lässt Daten unverändert', () => {
  const s = new Store({ speicher: new SpeicherAttrappe() });
  s.ersetze(testDaten(), { alsAenderung: false });
  const vorher = JSON.stringify(s.daten);
  assert.throws(() => s.aendere('kaputt', d => { d.buchungen = []; throw new Error('x'); }));
  assert.equal(JSON.stringify(s.daten), vorher);
});

test('Migration 1 → 4: Mietverträge, Vorlagen, einfache Ansicht, Phase-3-Listen', () => {
  const alt = { schema: 'hausverwaltung', version: 1, mieter: [{ id: 'm1', name: 'A', bereichId: 'haus1', einheit: '', notiz: '' }],
    konten: [{ id: 'kasse', name: 'Bar', typ: 'bar', heimatBereichId: 'privat', aufgeloest: false }], einstellungen: { autoSicherungMinuten: 2 } };
  const d = migriere(alt);
  assert.equal(d.version, DATEN_VERSION);
  assert.deepEqual(d.belege, []);
  assert.deepEqual(d.regeln, []);
  assert.deepEqual(d.konten[0].abgleiche, []);
  assert.equal(d.mieter[0].sollmiete, null);
  assert.deepEqual(d.mieter[0].erhoehungen, []);
  assert.deepEqual(d.vorlagen, []);
  assert.equal(d.konten[0].anfangsbestand, 0);
  assert.equal(d.einstellungen.autoSicherungMinuten, 2);
  assert.equal(d.einstellungen.einfach.pinAktiv, true);
  assert.equal(d.einstellungen.einfach.kacheln.mietstatus, true);
});
