// Änderungspaket (Sammelliste): Aufteilen, Bargeld, Nebenkosten, Doppel-Warnung, Guthaben – nur erfundene Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leereDaten, neueKostenart, neueBuchung, neuerMieter, neueRegel } from '../core/model.js';
import { bargeldTeilen, bargeldKostenart, BARGELD } from '../core/bargeld.js';
import { schlageVor, uebernehmeZeilen, DOPPEL_TEXT } from '../modules/bankimport/zuordnung.js';
import { umsatzSchluessel } from '../modules/bankimport/csv.js';
import { mietampel, teileMietzahlungen, zahlungenVon } from '../modules/mieter/rechnen.js';

function daten() {
  const d = leereDaten();
  const ka = (id, name, bereichId, gruppeId, extra = {}) => d.kostenarten.push(neueKostenart({ id, name, bereichId, gruppeId, ...extra }));
  ka('kl', 'Lebensmittel', 'privat', 'kosten');
  ka('kw', 'Wasser', 'haus1', 'kosten');
  d.mieter.push(neuerMieter({ id: 'm1', name: 'Eg. Muster', bereichId: 'haus1', sollmiete: 900 }));
  ka('km', 'Eg. Muster', 'haus1', 'miete', { mieterId: 'm1' });
  return d;
}
const offen = (u, n = 0) => ({ ...u, kontoId: 'commerzbank', schluessel: umsatzSchluessel('commerzbank', u, n) });
const buche = (d, kostenartId, datum, betrag, extra = {}) => { const b = { ...neueBuchung({ kostenartId, bereichId: d.kostenarten.find(k => k.id === kostenartId).bereichId, datum, betrag, ...extra }) }; d.buchungen.push(b); return b; };

test('Bargeld: auf volle 100 € abrunden, Rest Einkauf; passt nicht → nachfragen', () => {
  assert.deepEqual(bargeldTeilen(12433), { bar: 10000, rest: 2433, passt: true });
  assert.deepEqual(bargeldTeilen(25400), { bar: 20000, rest: 5400, passt: true });
  assert.equal(bargeldTeilen(4500).passt, false);   // nur Einkauf?
  assert.equal(bargeldTeilen(20000).passt, false);  // nur Bargeld?
});

test('Aufteilungsregel: Supermarkt mit Bargeld wird aufgeteilt und als zwei Buchungen übernommen', () => {
  const d = daten();
  d.regeln.push(neueRegel({ feld: 'name', enthaelt: 'Supermarkt', kostenartId: 'kl', bargeld: { runden: 100 } }));
  const u = offen({ datum: '2026-11-07', betrag: -124.33, name: 'Supermarkt Muster', iban: '', zweck: 'Einkauf', text: '' });
  const v = schlageVor(d, 'commerzbank', u);
  assert.equal(v.farbe, 'gruen');
  assert.equal(v.kostenartId, '_teile');
  assert.deepEqual(v.teile, [{ kostenartId: BARGELD, cent: 10000 }, { kostenartId: 'kl', cent: 2433 }]);
  d.bankOffen.push(u);
  const r = uebernehmeZeilen(d, [{ offen: u, wahl: v }]);
  assert.equal(r.neu, 2);
  const bk = bargeldKostenart(d);
  assert.equal(bk.name, 'Bargeld-Abhebung');
  assert.deepEqual(d.buchungen.map(b => [b.kostenartId, b.betrag]), [[bk.id, 100], ['kl', 24.33]]);
  // passt nicht (45 €): gelb, keine Zuordnung, App fragt nach
  const v2 = schlageVor(d, 'commerzbank', offen({ datum: '2026-11-08', betrag: -45, name: 'Supermarkt Muster', iban: '', zweck: '', text: '' }));
  assert.equal(v2.farbe, 'gelb'); assert.equal(v2.kostenartId, undefined); assert.match(v2.grund, /passt nicht/);
});

test('Aufteilen von Hand: Teile in Richtung des Umsatzes, bestehende Bargeld-Kostenart wird genutzt', () => {
  const d = daten();
  d.kostenarten.push(neueKostenart({ id: 'kb', name: 'Barabhebung', bereichId: 'privat', gruppeId: 'kosten' }));
  assert.equal(bargeldKostenart(d).id, 'kb');
  const u = offen({ datum: '2026-11-09', betrag: -254, name: 'Markt', iban: '', zweck: '', text: '' });
  uebernehmeZeilen(d, [{ offen: u, wahl: { kostenartId: '_teile', teile: [{ kostenartId: BARGELD, cent: 20000 }, { kostenartId: 'kl', cent: 5400 }] } }]);
  assert.deepEqual(d.buchungen.map(b => [b.kostenartId, b.betrag]), [['kb', 200], ['kl', 54]]);
  assert.equal(d.kostenarten.filter(k => /bar/i.test(k.name)).length, 1);
});

test('Doppel-Warnung: gleicher Betrag schon gebucht oder zweimal in der Prüfliste', () => {
  const d = daten();
  buche(d, 'kw', '2026-11-02', 45.1, { kontoId: 'commerzbank' });
  const u = offen({ datum: '2026-11-03', betrag: -45.1, name: 'Wasserwerk', iban: '', zweck: 'Abschlag Wasser', text: '' });
  const v = schlageVor(d, 'commerzbank', u);
  assert.equal(v.warnung, DOPPEL_TEXT);
  assert.equal(v.doppel.art, 'buchung');
  assert.notEqual(v.farbe, 'gruen');
  // zwei gleiche Zeilen aus zwei Dateien: die zweite wird markiert
  const d2 = daten();
  const a = { ...offen({ datum: '2026-11-05', betrag: -12, name: 'Laden', iban: '', zweck: 'x', text: '' }), datei: 'a.csv', zeile: 2 };
  const b = { ...offen({ datum: '2026-11-05', betrag: -12, name: 'Laden GmbH', iban: '', zweck: 'y', text: '' }), datei: 'b.csv', zeile: 7 };
  d2.bankOffen.push(a, b);
  const warn = [a, b].map(x => schlageVor(d2, 'commerzbank', x).warnung).filter(Boolean);
  assert.equal(warn.length, 1);
});

test('Nebenkosten: ohne Aufteilung Gesamtmiete, nach Eintragen der NK-Vorauszahlung automatisch geteilt', () => {
  const d = daten();
  const b = buche(d, 'km', '2026-10-01', 1000, { mieterId: 'm1', quelle: 'csv' });
  teileMietzahlungen(d);
  assert.equal(b.mietanteil, 'gesamt');
  assert.equal(d.buchungen.length, 1);
  d.mieter[0].sollmiete = 800; d.mieter[0].nebenkosten = 200;
  assert.equal(teileMietzahlungen(d), 1);
  const nk = d.buchungen.find(x => x.mietanteil === 'nk');
  assert.equal(b.betrag, 800); assert.equal(b.mietanteil, 'kalt');
  assert.equal(nk.betrag, 200);
  assert.equal(d.kostenarten.find(k => k.id === nk.kostenartId).gruppeId, 'nebenkosten');
  // Mietampel zählt beide Teile, Summe bleibt 1.000
  assert.equal(zahlungenVon(d, 'm1').reduce((s, x) => s + x.betrag, 0), 1000);
  assert.equal(mietampel(d, d.mieter[0], 2026, { heute: '2026-10-15' })[9].status, 'gruen');
  // kein zweites Teilen; Buchungen aus der alten Tabelle bleiben unberührt
  assert.equal(teileMietzahlungen(d), 0);
  const alt = buche(d, 'km', '2026-09-01', 1000, { mieterId: 'm1', quelle: 'ods:Kostentabelle_2026' });
  teileMietzahlungen(d);
  assert.equal(alt.betrag, 1000); assert.equal(alt.mietanteil, undefined);
});

test('Überzahlung bleibt als Guthaben und deckt den Folgemonat', () => {
  const d = daten();
  buche(d, 'km', '2026-05-03', 1000, { mieterId: 'm1' });
  buche(d, 'km', '2026-06-03', 800, { mieterId: 'm1' });
  const a = mietampel(d, d.mieter[0], 2026, { heute: '2026-07-15' });
  assert.equal(a[4].status, 'gruen'); assert.equal(a[4].guthaben, 10000);
  assert.equal(a[5].status, 'gruen'); assert.equal(a[5].ausGuthaben, 10000); assert.equal(a[5].guthaben, 0);
  assert.equal(a[6].status, 'rot');
  // Guthaben reicht für einen ganzen künftigen Monat
  buche(d, 'km', '2026-07-01', 1800, { mieterId: 'm1' });
  const b = mietampel(d, d.mieter[0], 2026, { heute: '2026-07-15' });
  assert.equal(b[6].status, 'gruen'); assert.equal(b[7].status, 'gruen'); assert.equal(b[7].ausGuthaben, 90000); assert.equal(b[8].status, 'offen');
});

test('Handlungsbedarf per Häkchen erscheint unter Offene Punkte', async () => {
  const { offenePunkte } = await import('../modules/offen/rechnen.js');
  const d = daten();
  const b = buche(d, 'kw', '2026-11-02', 45.1);
  b.handlungsbedarf = { text: '', frist: null, erledigt: false };
  const p = offenePunkte(d);
  assert.equal(p.length, 1);
  assert.match(p[0].text, /Handlungsbedarf: Wasser 45,1 € vom 02.11.2026/);
  b.handlungsbedarf = { ...b.handlungsbedarf, erledigt: true };
  assert.equal(offenePunkte(d).length, 0);
  assert.equal(offenePunkte(d, { mitErledigten: true }).length, 1);
});
