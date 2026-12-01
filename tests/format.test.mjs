import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBetrag, betrag, parseDatum, inCent } from '../core/format.js';

test('Beträge im deutschen Format lesen', () => {
  assert.equal(parseBetrag('1.234,56'), 1234.56);
  assert.equal(parseBetrag('1234,5'), 1234.5);
  assert.equal(parseBetrag('-53,96'), -53.96);
  assert.equal(parseBetrag('12,00 €'), 12);
  assert.equal(parseBetrag('1.234'), 1234);
  assert.equal(parseBetrag('1234.56'), 1234.56);
  assert.equal(parseBetrag('111+117,5'), 228.5);
  assert.equal(parseBetrag('=100-20,10'), 79.9);
  assert.equal(parseBetrag(''), null);
  assert.equal(parseBetrag('abc'), null);
  assert.equal(parseBetrag('1,2,3'), null);
});

test('Beträge formatieren', () => {
  assert.equal(betrag(1234.5), '1.234,50');
  assert.equal(betrag(-0.001), '0,00');
  assert.equal(betrag(0, { leerBeiNull: true }), '');
  assert.equal(betrag(3, { waehrung: true }), '3,00 €');
});

test('Cent-Rechnung ohne Rundungsfehler', () => {
  assert.equal(inCent(0.1) + inCent(0.2), inCent(0.3));
  assert.equal(inCent(1099.83), 109983);
});

test('Datum lesen', () => {
  assert.equal(parseDatum('15.03.2026'), '2026-03-15');
  assert.equal(parseDatum('1.2.26'), '2026-02-01');
  assert.equal(parseDatum('31.02.2026'), null);
  assert.equal(parseDatum('2026-12-01'), '2026-12-01');
  assert.equal(parseDatum('5.7.', 2025), '2025-07-05');
});
