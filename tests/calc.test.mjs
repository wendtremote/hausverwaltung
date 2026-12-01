import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ergebnisse, forderungen, matrix, zeitraum, hinweise, filtereBuchungen } from '../core/calc.js';
import { testDaten } from './hilfen.mjs';

const jahr = { von: '2026-01-01', bis: '2026-12-31' };

test('Ergebnis je Bereich – nur bezahlt (Ist)', () => {
  const e = ergebnisse(testDaten(), { ...jahr, modus: 'ist' });
  assert.equal(e.je.haus1.einnahmen, 180000);
  assert.equal(e.je.haus1.ausgaben, 109982 + 7450);
  assert.equal(e.je.haus1.ergebnis, 180000 - 117432);
  assert.equal(e.je.haus2.ergebnis, 65000);
  assert.equal(e.je.privat.ergebnis, 215037 - 41705 - 10 - 20);
});

test('Umbuchungen und Darlehen an Personen zählen nicht im Ergebnis', () => {
  const e = ergebnisse(testDaten(), { ...jahr, modus: 'ist' });
  assert.equal(e.je.haus1.neutral, 200000);
  assert.equal(e.je.haus2.neutral, -200000);
  assert.equal(e.je.privat.verliehen, 121333 + 50000 - 20000);
  const summe = e.je.haus1.ergebnis + e.je.haus2.ergebnis + e.je.privat.ergebnis;
  assert.equal(e.gesamt.ergebnis, summe);
});

test('Prognose enthält geplante Beträge', () => {
  const e = ergebnisse(testDaten(), { ...jahr, modus: 'prognose' });
  assert.equal(e.je.haus1.einnahmen, 270000);
  assert.equal(e.je.haus1.geplant, 90000);
});

test('Zeiträume', () => {
  assert.deepEqual(zeitraum('monat', 2026, '2026-12-01'), { von: '2026-12-01', bis: '2026-12-31' });
  assert.deepEqual(zeitraum('monat', 2026, '2026-02-10'), { von: '2026-02-01', bis: '2026-02-28' });
  assert.deepEqual(zeitraum('jahrBisHeute', 2026, '2026-03-05'), { von: '2026-01-01', bis: '2026-03-05' });
  assert.deepEqual(zeitraum('jahrBisHeute', 2025, '2026-03-05'), { von: '2025-01-01', bis: '2025-12-31' });
  assert.deepEqual(zeitraum('jahr', 2026, '2026-03-05'), { von: '2026-01-01', bis: '2026-12-31' });
  const e = ergebnisse(testDaten(), { ...zeitraum('monat', 2026, '2026-01-15'), modus: 'ist' });
  assert.equal(e.je.haus1.einnahmen, 90000);
});

test('Forderungen je Person, Rückzahlungen mindern', () => {
  const f = forderungen(testDaten());
  assert.equal(f.liste.length, 1);
  assert.equal(f.liste[0].name, 'Anna');
  assert.equal(f.summe, 151333);
  assert.equal(forderungen(testDaten(), { bis: '2026-04-30' }).summe, 121333);
});

test('Monatsmatrix: Summen, Ergebnis, kumuliert, überfällig', () => {
  const m = matrix(testDaten(), 'haus1', 2026, { heute: '2026-12-01', modus: 'prognose' });
  const miete = m.gruppen.find(g => g.gruppe.id === 'miete');
  assert.deepEqual(miete.summen.slice(0, 4), [90000, 90000, 90000, 0]);
  assert.equal(miete.summe, 270000);
  const zelleMaerz = miete.zeilen[0].monate[2];
  assert.equal(zelleMaerz.geplant, 1);
  assert.equal(zelleMaerz.ueberfaellig, 1);
  assert.equal(m.ergebnis[0], 90000 - 7450);
  assert.equal(m.ergebnis[1], 90000 - 109982);
  assert.equal(m.kumuliert[1], m.ergebnis[0] + m.ergebnis[1]);
  assert.equal(m.summeErgebnis, 270000 - 117432);
  // Umbuchung erscheint als Gruppe, zählt aber nicht
  assert.ok(m.gruppen.some(g => g.gruppe.id === 'umbuchung'));
  const ist = matrix(testDaten(), 'haus1', 2026, { heute: '2026-12-01', modus: 'ist' });
  assert.equal(ist.summeEinnahmen, 180000);
});

test('Matrix: mehrere Buchungen in einem Monat werden summiert', () => {
  const m = matrix(testDaten(), 'privat', 2026, { modus: 'ist' });
  const z = m.gruppen.find(g => g.gruppe.id === 'kosten').zeilen[0].monate[0];
  assert.equal(z.anzahl, 3);
  assert.equal(z.cent, 41705 + 30);
});

test('Hinweise: überfällig, anstehend, fehlende Miete', () => {
  const d = testDaten();
  const h1 = hinweise(d, { heute: '2026-03-15' });
  assert.equal(h1.ueberfaellig.length, 1);
  assert.equal(h1.summeUeberfaellig, 90000);
  assert.deepEqual(h1.fehlendeMieten.map(k => k.id), ['miete1']); // Feb bezahlt, März nur geplant
  const h2 = hinweise(d, { heute: '2026-02-20' });
  assert.equal(h2.anstehend.length, 1);
  assert.deepEqual(h2.fehlendeMieten.map(k => k.id), ['miete2']);
});

test('Journal-Filter', () => {
  const d = testDaten();
  assert.equal(filtereBuchungen(d, { bereichId: 'haus1' }).length, 6);
  assert.equal(filtereBuchungen(d, { status: 'geplant' }).length, 1);
  assert.equal(filtereBuchungen(d, { text: '1099,82' }).length, 1);
  assert.equal(filtereBuchungen(d, { von: '2026-02-01', bis: '2026-02-28' }).length, 3);
  assert.equal(filtereBuchungen(d, { gruppeId: 'umbuchung' }).length, 2);
  const s = filtereBuchungen(d, {});
  assert.ok(s[0].datum >= s.at(-1).datum, 'neueste zuerst');
});
