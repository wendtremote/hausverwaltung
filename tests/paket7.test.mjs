// Sammelliste Punkte 18–25 – nur erfundene Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leereDaten, neueKostenart, neuerMieter, neueRegel, neueBuchung, migriere, DATEN_VERSION } from '../core/model.js';
import { schlageVor, uebernehmeZeilen, bargeldAusText, vertragsnummernAusText, regelPasst, regelVorschlag } from '../modules/bankimport/zuordnung.js';
import { lerneAusUmbuchung, umsatzAusBuchung } from '../modules/bankimport/lernen-logik.js';
import { indexe } from '../core/calc.js';
import { mietampel, mieterwechsel, imVertrag } from '../modules/mieter/rechnen.js';
import { sucheKontakte } from '../modules/telefonbuch/rechnen.js';

const ka = (d, id, name, bereichId, gruppeId, extra = {}) => { const k = { ...neueKostenart({ name, bereichId, gruppeId, ...extra }), ...extra, id }; d.kostenarten.push(k); return k; };

test('25: Bargeld + Einkauf laut Bank (Volksbank), ohne Regel, Kostenart aus früherer Aufteilung', () => {
  const d = leereDaten();
  ka(d, 'kb', 'Barabhebung', 'privat', 'kosten');
  ka(d, 'kl', 'Lebensmittel', 'privat', 'kosten');
  const u = { datum: '2026-12-01', betrag: -286.2, name: '0653 EDEKA MUSTERMANN', zweck: '0653 EDEKA MUSTERMANN/MUSTERSTADT/DE 01.12.2026 Zahlung 86,20 EUR Auszahlung 200,00 EUR', text: 'Kartenzahlung', iban: '' };
  assert.deepEqual(bargeldAusText(u), { einkauf: 8620, bar: 20000 });
  const v = schlageVor(d, 'volksbank', u);
  assert.equal(v.farbe, 'gruen'); assert.equal(v.kostenartId, '_teile');
  assert.deepEqual(v.teile, [{ kostenartId: 'kb', cent: 20000 }, { kostenartId: 'kl', cent: 8620 }]);
  // Rundungsregel greift nicht vor der Angabe der Bank (z. B. 50 € Bargeld)
  d.regeln.push(neueRegel({ feld: 'name', enthaelt: '0652 EDEKA', kostenartId: 'kl', bargeld: { runden: 100 } }));
  const u2 = { ...u, betrag: -136.2, zweck: 'EDEKA Zahlung 86,20 EUR Auszahlung 50,00 EUR' };
  assert.deepEqual(schlageVor(d, 'volksbank', u2).teile, [{ kostenartId: 'kb', cent: 5000 }, { kostenartId: 'kl', cent: 8620 }]);
  assert.equal(bargeldAusText({ zweck: 'Auszahlung 200,00 EUR' }), null);
});

test('25: Regel mit Filialnummer greift auch bei anderer Filiale; neue Regeln ohne Nummer', () => {
  const r = neueRegel({ feld: 'name', enthaelt: '0652 EDEKA', kostenartId: 'kl' });
  assert.ok(regelPasst(r, { name: '0653 EDEKA MUSTERMANN', betrag: -10 }, 'volksbank'));
  assert.equal(regelVorschlag({ name: '0652 EDEKA PASCHMANN', betrag: -1 }, { kostenartId: 'kl' }).enthaelt, 'EDEKA PASCHMANN');
});

test('23: Vertragsnummer gelernt und danach eindeutig zugeordnet (auch bei zwei Häusern)', () => {
  const d = leereDaten();
  ka(d, 'w1', 'Wasser Musterwasser', 'haus1', 'kosten');
  ka(d, 'w2', 'Wasser Musterwasser', 'haus2', 'kosten');
  const u = { datum: '2026-11-15', betrag: -45, name: 'Musterwasser GmbH', zweck: 'Abschlag 11/2026 Vertragskonto 123456789 Kundennummer: 4711-0815', text: '', iban: '' };
  assert.deepEqual(vertragsnummernAusText(u), ['123456789', '4711-0815']);
  assert.deepEqual(vertragsnummernAusText({ zweck: 'Vertrag DE89370400440532013000' }), []);
  const offen = { ...u, kontoId: 'sparkasse', schluessel: 'x1' };
  d.bankOffen.push(offen);
  const r = uebernehmeZeilen(d, [{ offen, wahl: { kostenartId: 'w2' } }]);
  assert.equal(r.nummern, 2);
  assert.deepEqual(d.kostenarten.find(k => k.id === 'w2').bankNummern, ['123456789', '4711-0815']);
  const v = schlageVor(d, 'commerzbank', { ...u, datum: '2026-12-15', zweck: 'Abschlag 12/2026 VK 123 456 789' });
  assert.equal(v.farbe, 'gruen'); assert.equal(v.kostenartId, 'w2'); assert.match(v.grund, /Vertragsnummer/);
  // Längere Zahl, die die Nummer nur enthält, zählt nicht
  assert.notEqual(schlageVor(d, 'commerzbank', { ...u, name: 'Andere AG', zweck: 'Ref 91234567890' }).kostenartId, 'w2');
});

test('20/22: Umbuchung im Journal – Regel zeigt auf neue Kostenart, Nummer wandert mit', () => {
  const d = leereDaten();
  ka(d, 'alt', 'Strom Haus 1', 'haus1', 'kosten', { bankNummern: ['555666777'] });
  ka(d, 'neu', 'Strom Haus 2', 'haus2', 'kosten');
  d.regeln.push(neueRegel({ feld: 'name', enthaelt: 'Musterenergie', kostenartId: 'alt' }));
  const b = { ...neueBuchung({ datum: '2026-11-03', bereichId: 'haus2', kostenartId: 'neu', betrag: 80, kontoId: 'sparkasse', status: 'bezahlt' }), bankName: 'Musterenergie AG', bankText: 'Musterenergie AG · Abschlag Vertragskonto 555666777' };
  d.buchungen.push(b);
  const u = umsatzAusBuchung(b, indexe(d));
  assert.equal(u.betrag, -80); assert.match(u.zweck, /^Abschlag/);
  const erg = lerneAusUmbuchung(d, [b.id]);
  assert.equal(erg.regeln, 1); assert.equal(erg.nummern, 1);
  assert.equal(d.regeln[0].kostenartId, 'neu');
  assert.deepEqual(d.kostenarten.find(k => k.id === 'alt').bankNummern, []);
  // ohne passende Regel: Angebot „Regel merken“
  const d2 = leereDaten(); ka(d2, 'x', 'Versicherung', 'privat', 'kosten');
  const b2 = { ...neueBuchung({ datum: '2026-11-03', bereichId: 'privat', kostenartId: 'x', betrag: 20, kontoId: 'volksbank', status: 'bezahlt' }), bankName: 'Muster Versicherung', bankText: 'Muster Versicherung · Beitrag' };
  d2.buchungen.push(b2);
  assert.equal(lerneAusUmbuchung(d2, [b2.id]).ohneRegel.length, 1);
});

test('18/19: Mieterwechsel ab Datum und Leerstand von Monat bis Monat', () => {
  const d = leereDaten();
  const alt = neuerMieter({ id: 'm1', name: 'Alt', bereichId: 'haus1', einheit: 'EG', von: '2020-01-01', sollmiete: 500 });
  d.mieter.push(alt);
  ka(d, 'ka1', 'Alt', 'haus1', 'miete', { mieterId: 'm1', sort: 5 });
  const neu = mieterwechsel(d, 'm1', { name: 'Neu', einzug: '2026-09-01', sollmiete: 550 });
  assert.equal(alt.bis, '2026-08-31'); assert.equal(alt.nachfolgerId, neu.id);
  assert.equal(neu.einheit, 'EG'); assert.equal(neu.von, '2026-09-01');
  const kNeu = d.kostenarten.find(k => k.mieterId === neu.id);
  assert.equal(kNeu.gruppeId, 'miete'); assert.equal(kNeu.sort, 5.5);
  neu.leerstand = [{ von: '2026-10', bis: '2026-11' }];
  assert.ok(!imVertrag(neu, '2026-10')); assert.ok(imVertrag(neu, '2026-12'));
  const am = mietampel(d, neu, 2026, { heute: '2026-12-20' });
  assert.equal(am[9].status, 'leerstand'); assert.equal(am[10].status, 'leerstand'); assert.equal(am[8].status, 'rot'); assert.equal(am[7].status, 'keinVertrag');
});

test('21: Telefonbuch-Suche nach Name, Kategorie und Nummer', () => {
  const d = leereDaten();
  d.kontakte = [
    { id: 'a', name: 'Max Muster', firma: 'Muster Sanitär', kategorie: 'Handwerker', telefon: '0201 / 12 34 56', mobil: '', notiz: 'Heizung Notdienst' },
    { id: 'b', name: 'Erika Beispiel', kategorie: 'Mieter', telefon: '+49 171 9876543' },
  ];
  assert.deepEqual(sucheKontakte(d, 'sanitär').map(k => k.id), ['a']);
  assert.deepEqual(sucheKontakte(d, 'heizung notdienst').map(k => k.id), ['a']);
  assert.deepEqual(sucheKontakte(d, '123456').map(k => k.id), ['a']);
  assert.deepEqual(sucheKontakte(d, '0171 98765').map(k => k.id), ['b']);
  assert.deepEqual(sucheKontakte(d, '', 'Mieter').map(k => k.id), ['b']);
});

test('Datenformat 6: Telefonbuch und Leerstand werden ergänzt', () => {
  const d = migriere({ schema: 'hausverwaltung', version: 5, buchungen: [], kostenarten: [], mieter: [{ id: 'm', name: 'A', bereichId: 'haus1' }] });
  assert.equal(d.version, DATEN_VERSION); assert.deepEqual(d.kontakte, []); assert.deepEqual(d.mieter[0].leerstand, []);
});

test('21: Telefonbuch-Import legt Doppelte zusammen und behält alle Nummern', async () => {
  const { fuegeKontakteEin } = await import('../modules/telefonbuch/rechnen.js');
  const { neuerKontakt } = await import('../core/model.js');
  const k = [neuerKontakt({ name: 'Max Muster', mobil: '0171 1111111' })];
  const zeilen = [['Name', 'Firma', 'Kategorie', 'Telefon', 'Mobil', 'Weitere', 'E-Mail', 'Notiz'],
    ['Max Muster', '', '', '0201 222222', '0171 1111111', '', '', 'Handwerker'],
    ['Nachbarin', '', 'Privat', '', '0170 3333333', '0176 4444444', '', ''],
    ['Nachbarin', '', '', '', '0170 3333333', '', '', ''],
    ['M. Muster (Firma)', '', '', '', '0171 111 1111', '0172 5555555', '', '']];
  const r = fuegeKontakteEin(k, zeilen, neuerKontakt);
  assert.deepEqual(r, { neu: 1, ergaenzt: 2, gleich: 1 });
  assert.equal(k.length, 2);
  assert.equal(k[0].telefon, '0201 222222'); assert.deepEqual(k[0].weitere, ['0172 5555555']);
  assert.equal(k[1].mobil, '0170 3333333'); assert.deepEqual(k[1].weitere, ['0176 4444444']);
});
