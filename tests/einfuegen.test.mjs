// Umsätze per Kopieren & Einfügen – nur erfundene Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leereDaten } from '../core/model.js';
import { leseKontoauszug, umsatzSchluessel } from '../modules/bankimport/csv.js';
import { leseEingefuegt, leseListe, schonVorhanden, erkenneKonto, einfuegeSchluessel, leseDatumFeld } from '../modules/bankimport/einfuegen.js';

const EIGEN = 'DE11111111111111111111';
const HEUTE = new Date(2026, 11, 5);

// Kopiert aus einer Umsatztabelle im Browser: Zellen durch Tabulator getrennt
const TABELLE = 'Buchungstag\tWertstellung\tUmsatzart\tBuchungstext\tBetrag\n'
  + '30.11.2026\t30.11.2026\tÜberweisung\tMax Muster Miete Dezember 2026 End-to-End-Ref.: NOTPROVIDED\t800,00 EUR\n'
  + '30.11.2026\t30.11.2026\tLastschrift\tMusterbank AG LEISTUNGEN AZ 1234567890 Tilgung 1.218,13 Zinsen 74,22\t-1.292,35 EUR\n'
  + '28.11.2026\t28.11.2026\tAuszahlung\tGA NR00001234 BLZ 12345678\t-200,00 EUR\n'
  + '28.11.2026\t28.11.2026\tAuszahlung\tGA NR00001234 BLZ 12345678\t-200,00 EUR\n';

// Kopiert aus einer Liste mit Datumsüberschriften: jede Angabe in einer eigenen Zeile
const LISTE = 'Umsätze\nKontostand\n12.345,67 EUR\nMontag, 30. November 2026\nMax Muster\nMiete Dezember 2026\n+800,00 €\n'
  + 'Musterbank AG\nLEISTUNGEN AZ 1234567890 Tilgung 1.218,13 Zinsen 74,22\n−1.292,35 €\nGestern\nPutz GmbH\nTreppenhaus\n-99,00 €\n';

test('Tabelle aus dem Browser: Datum, Betrag, Umsatzart, Wertstellung übersprungen, gleiche Abhebungen einzeln', () => {
  const r = leseEingefuegt(TABELLE, HEUTE);
  assert.equal(r.umsaetze.length, 4);
  const [miete, rate, a1, a2] = r.umsaetze;
  assert.deepEqual([miete.datum, miete.betrag, miete.text], ['2026-11-30', 800, 'Überweisung']);
  assert.match(miete.name, /Max Muster Miete/);
  assert.equal(rate.betrag, -1292.35); // „Zinsen 74,22“ im Text ist kein Betrag
  assert.equal(a1.betrag, -200); assert.equal(a2.betrag, -200);
});

test('Liste mit Datumsüberschriften, Heute/Gestern, Kontostand ist kein Umsatz', () => {
  const u = leseListe(LISTE, HEUTE);
  assert.equal(u.length, 3);
  assert.deepEqual(u.map(x => [x.datum, x.betrag, x.name]), [['2026-11-30', 800, 'Max Muster'], ['2026-11-30', -1292.35, 'Musterbank AG'], ['2026-12-04', -99, 'Putz GmbH']]);
  assert.equal(u[0].zweck, 'Miete Dezember 2026');
  assert.equal(leseDatumFeld('3. Dez. 2026'), '2026-12-03');
});

test('Eine Zeile je Umsatz mit Datum vorn und Betrag hinten', () => {
  const u = leseListe('30.11.2026 Max Muster Miete Dezember +800,00 EUR\n27.11.2026 Tankstelle Muster -50,86 €', HEUTE);
  assert.deepEqual(u.map(x => [x.datum, x.betrag, x.name]), [['2026-11-30', 800, 'Max Muster Miete Dezember'], ['2026-11-27', -50.86, 'Tankstelle Muster']]);
});

test('Kopierter CSV-Inhalt der Commerzbank: Vorlage erkannt', () => {
  const csv = `Buchungstag;Wertstellung;Umsatzart;Buchungstext;Betrag;Währung;IBAN Kontoinhaber;Kategorie;Sender;Empfänger;Verwendungszweck\n30.11.2026;30.11.2026;Überweisung;Max Muster Miete;800;EUR;${EIGEN};Sonstiges;Max Muster;;Miete\n`;
  const r = leseEingefuegt(csv, HEUTE);
  assert.equal(r.art, 'tabelle'); assert.equal(r.vorlage?.id, 'commerzbank'); assert.equal(r.kontoIban, EIGEN);
});

function daten() {
  const d = leereDaten();
  // Commerzbank-CSV wurde schon eingelesen: eine Miete und eine von zwei Abhebungen
  const csv = leseKontoauszug(`Buchungstag;Wertstellung;Umsatzart;Buchungstext;Betrag;Währung;IBAN Kontoinhaber;Kategorie;Sender;Empfänger;Verwendungszweck\n30.11.2026;30.11.2026;Überweisung;Max Muster Miete Dezember 2026;800;EUR;${EIGEN};;Max Muster;;Miete Dezember 2026\n28.11.2026;28.11.2026;Auszahlung;GA NR00001234;-200;EUR;${EIGEN};;;;GA NR00001234\n`).umsaetze;
  d.bankErledigt.push(umsatzSchluessel('commerzbank', csv[0]));
  d.bankOffen.push({ ...csv[1], kontoId: 'commerzbank', schluessel: umsatzSchluessel('commerzbank', csv[1]) });
  return d;
}

test('Schon vorhanden: Konto + Datum + Betrag, gleiche Beträge zählen einzeln', () => {
  const d = daten();
  const r = leseEingefuegt(TABELLE, HEUTE);
  assert.deepEqual(schonVorhanden(d, 'commerzbank', r.umsaetze), [true, false, true, false]);
  assert.deepEqual(schonVorhanden(d, 'sparkasse', r.umsaetze), [false, false, false, false]);
});

test('Konto ohne Auswahl erkannt: an vorhandenen Umsätzen, am Banknamen, an der IBAN', () => {
  const d = daten();
  const konten = d.konten.filter(k => k.typ !== 'bar');
  const r = leseEingefuegt(TABELLE, HEUTE);
  assert.equal(erkenneKonto(d, TABELLE, r, konten).kontoId, 'commerzbank');
  const leer = leereDaten();
  assert.equal(erkenneKonto(leer, TABELLE, r, konten).kontoId, 'commerzbank'); // „End-to-End-Ref.“
  assert.equal(erkenneKonto(leer, 'Sparkasse Musterstadt\n' + LISTE, leseEingefuegt(LISTE, HEUTE), konten).kontoId, 'sparkasse');
  konten.find(k => k.id === 'volksbank').iban = 'DE22 2222 2222 2222 2222 22';
  assert.equal(erkenneKonto(leer, 'Konto DE22222222222222222222\n' + LISTE, leseEingefuegt(LISTE, HEUTE), konten).kontoId, 'volksbank');
});

test('Eingefügter Schlüssel ist markiert', () => {
  const s = einfuegeSchluessel('commerzbank', { datum: '2026-11-30', betrag: -12.5, name: 'A', zweck: 'B' });
  assert.equal(s, 'commerzbank|2026-11-30|-1250|~ab|0');
});
