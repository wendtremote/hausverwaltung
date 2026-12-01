import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datumImMonat, verschiebeBuchungen } from '../core/verschieben.js';
import { kostenartWahl, kostenartFuerEmpfaenger } from '../modules/journal/schnell-logik.js';
import { migriere } from '../core/model.js';

test('datumImMonat begrenzt auf Monatslänge', () => {
  assert.equal(datumImMonat('2026-01-31', 2026, 2), '2026-02-28');
  assert.equal(datumImMonat('2026-01-31', 2028, 2), '2028-02-29');
  assert.equal(datumImMonat('2026-03-15', 2026, 7), '2026-07-15');
});

test('verschiebeBuchungen übernimmt Kostenart, Bereich und Monat, Betrag und Kommentar bleiben', () => {
  const d = {
    kostenarten: [{ id: 'k1', bereichId: 'b1', mieterId: 'm1' }, { id: 'k2', bereichId: 'b2' }],
    buchungen: [{ id: 'x', kostenartId: 'k1', bereichId: 'b1', mieterId: 'm1', datum: '2026-03-31', betrag: -12.5, kommentar: 'Hallo' }],
  };
  assert.equal(verschiebeBuchungen(d, ['x'], { kostenartId: 'k2', jahr: 2026, monat: 4 }), 1);
  const b = d.buchungen[0];
  assert.equal(b.kostenartId, 'k2'); assert.equal(b.bereichId, 'b2'); assert.equal(b.datum, '2026-04-30');
  assert.equal(b.betrag, -12.5); assert.equal(b.kommentar, 'Hallo'); assert.equal(b.mieterId, null);
  assert.equal(verschiebeBuchungen(d, ['x'], { kostenartId: 'k2', jahr: 2026, monat: 4 }), 0);
});

test('Schnellerfassung: zuletzt benutzte Kostenart zuerst, Vorschlag für gleichen Empfänger', () => {
  const d = {
    gruppen: [{ id: 'g', name: 'Kosten' }],
    kostenarten: [{ id: 'a', name: 'Strom', bereichId: 'b', gruppeId: 'g' }, { id: 'c', name: 'Wasser', bereichId: 'b', gruppeId: 'g' }, { id: 'z', name: 'Alt', bereichId: 'b', gruppeId: 'g', ausgeblendet: true }],
    buchungen: [{ bereichId: 'b', kostenartId: 'a', datum: '2026-01-01', kommentar: 'Stadtwerke' }, { bereichId: 'b', kostenartId: 'c', datum: '2026-05-01', kommentar: 'Wasserwerk Muster' }],
  };
  assert.deepEqual(kostenartWahl(d, 'b').map(w => w.id), ['c', 'a']);
  assert.equal(kostenartWahl(d, 'b')[0].text, 'Wasser (Kosten)');
  assert.equal(kostenartFuerEmpfaenger(d, 'b', 'stadt'), 'a');
  assert.equal(kostenartFuerEmpfaenger(d, 'b', 'st'), null);
});

test('Migration 4→5: Bank-Text aus dem Kommentar in eigenes Feld', () => {
  const roh = { version: 4, buchungen: [{ id: 'a', quelle: 'csv', kommentar: 'MUSTERBANK · Miete' }, { id: 'b', quelle: 'hand', kommentar: 'selbst' }] };
  const d = migriere(roh);
  const a = d.buchungen.find(b => b.id === 'a'), b = d.buchungen.find(x => x.id === 'b');
  assert.equal(a.bankText, 'MUSTERBANK · Miete'); assert.ok(!a.kommentar);
  assert.equal(b.kommentar, 'selbst'); assert.ok(!b.bankText);
});
