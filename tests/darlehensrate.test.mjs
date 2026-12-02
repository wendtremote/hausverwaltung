// Darlehensraten aus dem Kontoauszug: Nummer erkennen, Zins/Tilgung laut Bank, Darlehen anlegen – nur erfundene Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leereDaten, neueKostenart, neueBuchung, neuesDarlehen } from '../core/model.js';
import { schlageVor, uebernehmeZeilen, aufteilungAusText } from '../modules/bankimport/zuordnung.js';
import { umsatzSchluessel } from '../modules/bankimport/csv.js';

// Wie nach dem Import der alten Tabelle: Zins- und Tilgungszeilen mit der Nummer im Namen, noch kein Darlehen angelegt
function daten() {
  const d = leereDaten();
  const ka = (id, name, bereichId, gruppeId) => d.kostenarten.push(neueKostenart({ id, name, bereichId, gruppeId }));
  ka('z1', 'Darlehen 1111222233 Musterbank 50.000 € Zinsen', 'haus1', 'darlehen_zins');
  ka('t1', 'Darlehen 1111222233 Tilgung', 'haus1', 'darlehen_tilgung');
  ka('z2', 'Darlehen 4444555566 Musterbank 30.000 €', 'haus1', 'darlehen_zins');
  ka('t2', 'Darlehen 4444555566 Tilgung', 'haus1', 'darlehen_tilgung');
  ka('z3', 'Darlehen 7777888899 Musterweg (40.000,00 €)', 'privat', 'darlehen_zins');
  ka('t3', 'Darlehen 7777888899 Musterweg', 'privat', 'darlehen_tilgung');
  ka('z4', 'Darlehen 1212121212 Sparkasse Zinsen', 'haus2', 'darlehen_zins');
  ka('t4', 'Darlehen 1212121212 Sparkasse Tilgung', 'haus2', 'darlehen_tilgung');
  ka('gs', 'Grundsteuer', 'haus1', 'kosten');
  return d;
}
const commerz = (az, tilg, zins, betrag) => ({ datum: '2026-11-30', betrag, name: 'Musterbank AG', iban: 'DE89370400440532013000', text: 'Lastschrift',
  zweck: `LEISTUNGEN PER 30.11.2026, IBAN DE89370400440532013000, AZ ${az}, IN EUR: Tilgung ${tilg} Zinsen ${zins}` });
const offen = (kontoId, u) => ({ ...u, kontoId, schluessel: umsatzSchluessel(kontoId, u) });

test('Rate ohne angelegtes Darlehen: Nummer aus dem Text, Aufteilung laut Bank, grün', () => {
  const d = daten();
  const v = schlageVor(d, 'commerzbank', commerz('1111222233', '618,13', '74,22', -692.35));
  assert.equal(v.farbe, 'gruen');
  assert.equal(v.kostenartId, '_darlehen:neu:haus1:1111222233');
  assert.deepEqual([v.aufteilung.zins, v.aufteilung.tilgung], [7422, 61813]);
  assert.match(v.grund, /laut Bank/);
  assert.match(v.grund, /wird unter Darlehen angelegt/);
  // die andere Nummer führt zum anderen Darlehen
  const v2 = schlageVor(d, 'commerzbank', commerz('4444555566', '185,69', '72,64', -258.33));
  assert.equal(v2.kostenartId, '_darlehen:neu:haus1:4444555566');
  assert.deepEqual([v2.aufteilung.zins, v2.aufteilung.tilgung], [7264, 18569]);
});

test('Übernehmen: Zins und Tilgung gebucht, Darlehen einmal angelegt', () => {
  const d = daten();
  const u1 = commerz('1111222233', '618,13', '74,22', -692.35);
  const u2 = { ...commerz('1111222233', '619,00', '73,35', -692.35), datum: '2026-12-30' };
  const zeilen = [u1, u2].map(u => ({ offen: offen('commerzbank', u), wahl: schlageVor(d, 'commerzbank', u) }));
  d.bankOffen = zeilen.map(z => z.offen);
  const r = uebernehmeZeilen(d, zeilen);
  assert.equal(r.neu, 4);
  assert.equal(d.darlehen.length, 1);
  const dl = d.darlehen[0];
  assert.equal(dl.vertragsnummer, '1111222233');
  assert.equal(dl.bereichId, 'haus1');
  assert.deepEqual([dl.zinsKostenartIds, dl.tilgungKostenartIds], [['z1'], ['t1']]);
  assert.ok(!dl.id.startsWith('neu:') && !('neu' in dl));
  const b = d.buchungen.filter(x => x.datum === '2026-11-30');
  assert.deepEqual(b.map(x => [x.kostenartId, x.betrag, x.kontoId]).sort(), [['t1', 618.13, 'commerzbank'], ['z1', 74.22, 'commerzbank']]);
  assert.equal(d.bankOffen.length, 0);
  // nächster Import: jetzt das angelegte Darlehen
  const v = schlageVor(d, 'commerzbank', { ...u1, datum: '2027-01-30' });
  assert.equal(v.kostenartId, '_darlehen:' + dl.id);
  assert.equal(v.farbe, 'gruen');
});

test('Sparkassen-Lastschrift auf einem anderen Konto: „Darl.-Leistung … Tilgung … Zinsen …“', () => {
  const d = daten();
  const u = { datum: '2026-11-30', betrag: -493.77, name: 'Max Muster', iban: 'DE74356500007777888899', text: 'Basislastschrift',
    zweck: 'Rechnung Darl.-Leistung 7777888899 Tilgung 205,48 Zinsen 288,29 EREF: 20261130-RL081-00012345678 MREF: E777788889901.01.20200001' };
  const v = schlageVor(d, 'volksbank', u);
  assert.equal(v.farbe, 'gruen');
  assert.equal(v.kostenartId, '_darlehen:neu:privat:7777888899');
  assert.deepEqual([v.aufteilung.zins, v.aufteilung.tilgung], [28829, 20548]);
  // Nummer nur in der IBAN des Darlehenskontos
  const v2 = schlageVor(d, 'volksbank', { ...u, zweck: 'Darlehensleistung Tilgung 205,48 Zinsen 288,29' });
  assert.equal(v2.kostenartId, '_darlehen:neu:privat:7777888899');
});

test('Andere Schreibweisen der Aufteilung', () => {
  const a = z => aufteilungAusText({ zweck: z });
  assert.deepEqual(a('Zinsen EUR 74,22, Tilgung EUR 618,13'), { zins: 7422, tilgung: 61813 });
  assert.deepEqual(a('Tilg. 1.218,13 EUR / Zins 74,22 EUR'), { zins: 7422, tilgung: 121813 });
  assert.deepEqual(a('ZINSEN 10,00 UND TILGUNG 90,00'), { zins: 1000, tilgung: 9000 });
  assert.equal(a('Darlehen 1234567890 Rate'), null);
});

test('Unsichere Fälle bleiben gelb in der Prüfliste', () => {
  const d = daten();
  // Aufteilung laut Bank ergibt nicht den Betrag
  const v = schlageVor(d, 'commerzbank', commerz('1111222233', '600,00', '74,22', -692.35));
  assert.equal(v.farbe, 'gelb');
  assert.match(v.grund, /ergibt nicht den Betrag/);
  // Nummer erkannt, aber keine Aufteilung im Text und nichts geplant: geschätzt
  d.buchungen.push(neueBuchung({ datum: '2026-10-30', bereichId: 'haus1', kostenartId: 'z1', betrag: 75, status: 'bezahlt' }));
  d.buchungen.push(neueBuchung({ datum: '2026-10-30', bereichId: 'haus1', kostenartId: 't1', betrag: 617.35, status: 'bezahlt' }));
  const v2 = schlageVor(d, 'commerzbank', { datum: '2026-11-30', betrag: -692.35, name: 'Musterbank AG', iban: '', text: '', zweck: 'Rate Darlehen 1111222233' });
  assert.equal(v2.farbe, 'gelb');
  assert.equal(v2.kostenartId, '_darlehen:neu:haus1:1111222233');
  assert.match(v2.grund, /geschätzt/);
  assert.equal(v2.aufteilung.zins + v2.aufteilung.tilgung, 69235);
});

test('Geplante Zins- und Tilgungsbuchungen werden bestätigt', () => {
  const d = daten();
  const z = neueBuchung({ datum: '2026-11-30', bereichId: 'haus2', kostenartId: 'z4', betrag: 17, status: 'geplant' });
  const t = neueBuchung({ datum: '2026-11-30', bereichId: 'haus2', kostenartId: 't4', betrag: 583, status: 'geplant' });
  d.buchungen.push(z, t);
  const u = { datum: '2026-11-28', betrag: -600, name: 'Sparkasse', iban: '', text: '', zweck: 'Darlehen 1212121212 Zinsen 17,00 Tilgung 583,00' };
  const v = schlageVor(d, 'sparkasse', u);
  assert.equal(v.farbe, 'gruen');
  const r = uebernehmeZeilen(d, [{ offen: offen('sparkasse', u), wahl: v }]);
  assert.equal(r.bestaetigt, 2);
  assert.equal(z.status, 'bezahlt'); assert.equal(t.status, 'bezahlt'); assert.equal(t.datum, '2026-11-28');
});

test('Gleiche Nummer in zwei Bereichen: Bereich des Kontos entscheidet, sonst gelb', () => {
  const d = daten();
  d.kostenarten.push(neueKostenart({ id: 'z5', name: 'Darlehen 1111222233 Zinsen', bereichId: 'haus2', gruppeId: 'darlehen_zins' }));
  d.kostenarten.push(neueKostenart({ id: 't5', name: 'Darlehen 1111222233 Tilgung', bereichId: 'haus2', gruppeId: 'darlehen_tilgung' }));
  const u = commerz('1111222233', '618,13', '74,22', -692.35);
  assert.equal(schlageVor(d, 'commerzbank', u).kostenartId, '_darlehen:neu:haus1:1111222233');
  assert.equal(schlageVor(d, 'sparkasse', u).kostenartId, '_darlehen:neu:haus2:1111222233');
  const v = schlageVor(d, 'volksbank', u); // Heimat Privat: beide möglich
  assert.equal(v.farbe, 'gelb');
  assert.match(v.grund, /2 Darlehen/);
});

test('Nummer als Teil einer längeren Zahl (Gläubiger-ID) zählt nicht', () => {
  const d = daten();
  const u = { datum: '2026-11-16', betrag: -410, name: 'Musterstadt', iban: '', text: 'Lastschrift', zweck: 'Grundbesitzabgaben Gläubiger-ID: DE98ZZZ01111222233' };
  assert.equal(schlageVor(d, 'commerzbank', u).kostenartId, 'gs');
});

test('Schon angelegtes Darlehen hat Vorrang vor den Zeilen', () => {
  const d = daten();
  d.darlehen.push(neuesDarlehen({ id: 'dlA', name: 'Darlehen A', vertragsnummer: '1111222233', bereichId: 'haus1', zinsKostenartIds: ['z1'], tilgungKostenartIds: ['t1'] }));
  const v = schlageVor(d, 'commerzbank', commerz('1111222233', '618,13', '74,22', -692.35));
  assert.equal(v.kostenartId, '_darlehen:dlA');
});

// Sparkassen-Export (CSV-CAMT): „EINZUG RATE/ANNUITAET“, Nummer im Zweck und in der IBAN des Darlehenskontos
const SPK = '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Sammlerreferenz";"Lastschrift Ursprungsbetrag";"Auslagenersatz Ruecklastschrift";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info";"Kategorie"\r\n'
  + '"DE11111111111111111111";"30.11.26";"30.11.26";"EINZUG RATE/ANNUITAET";"Rechnung Darl.-Leistung 1212121212 Für 01.11.2026 - 30.11.2026 Tilgung 583,01 Zinsen 16,99 20261130-RL081-00012345678 ";"";"";"";"20261130-RL081-00012345678";"";"";"Musterkasse";"DE90356500001212121212";"WELADED1WES";"-600,00";"EUR";"Umsatz gebucht";""\r\n'
  + '"DE11111111111111111111";"23.11.26";"23.11.26";"FOLGELASTSCHRIFT";"Abschlag Strom Lindenweg 3 ";"";"";"";"";"";"";"Musterwerke GmbH";"DE21500500000012345005";"";"-42,00";"EUR";"Umsatz gebucht";""\r\n';

test('Sparkasse: Rate „Darl.-Leistung … Tilgung … Zinsen …“ wird grün, Straße im Darlehensnamen zieht keine anderen Zahlungen an', async () => {
  const { leseKontoauszug } = await import('../modules/bankimport/csv.js');
  const d = daten();
  d.bereiche[1].beschreibung = 'Lindenweg 3';
  d.kostenarten.find(k => k.id === 'z4').name = 'Darlehen 1212121212 Sparkasse Lindenweg Zinsen';
  d.kostenarten.push(neueKostenart({ id: 'strom', name: 'Strom Musterwerke', bereichId: 'haus2', gruppeId: 'kosten' }));
  const [rate, strom] = leseKontoauszug(SPK).umsaetze;
  const v = schlageVor(d, 'sparkasse', rate);
  assert.equal(v.farbe, 'gruen');
  assert.equal(v.kostenartId, '_darlehen:neu:haus2:1212121212');
  assert.deepEqual([v.aufteilung.zins, v.aufteilung.tilgung], [1699, 58301]);
  assert.equal(schlageVor(d, 'sparkasse', strom).kostenartId, 'strom');
  d.kostenarten = d.kostenarten.filter(k => k.id !== 'strom');
  assert.notEqual(schlageVor(d, 'sparkasse', strom).kostenartId, 'z4');
});
