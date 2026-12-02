// Volksbank-Vorlage – nur erfundene Daten. Eine echte Datei kann zusätzlich lokal geprüft werden:
//   VOLKSBANK_CSV=/pfad/zur/Umsaetze.csv node --test tests/volksbank.test.mjs
// (echte Bankdateien nie ins Repository legen)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { leereDaten, neueKostenart, neuesDarlehen } from '../core/model.js';
import { dekodiere, leseKontoauszug, umsatzSchluessel } from '../modules/bankimport/csv.js';
import { schlageVor, aufteilungAusText } from '../modules/bankimport/zuordnung.js';

const EIGEN = 'DE11111111111111111111';
const VOR = `Kontokorrent-/Girokonto;${EIGEN};GENODEXXXXX;Musterbank Volksbank eG`;
const KOPF = 'Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung;Bemerkung;Kategorie;Gekennzeichneter Umsatz;Glaeubiger ID;Mandatsreferenz';
// neueste Buchung oben, wie im Export der Bank
const CSV = '﻿' + KOPF + '\r\n'
  + `${VOR};30.11.2026;30.11.2026;;;;Abschluss;Abschluss per 30.11.2026;-12,50;EUR;10287,50;;Depot- & Kontoführung;;;\r\n`
  + `${VOR};30.11.2026;01.12.2026;Max Muster;DE89370400440532013000;COBADEFFXXX;Echtzeitüberweisung;Miete Dezember 2026 IBAN: DE89370400440532013000 BIC: COBADEFFXXX;800,00;EUR;10300,00;;Sonstige Einnahmen;;;\r\n`
  + `${VOR};28.11.2026;28.11.2026;Musterbank eG;DE02120300000000202051;BYLADEM1001;Basislastschrift;Rechnung Darl.-Leistung 1234567890 Tilgung 205,48 Zinsen 288,29 EREF: 123 MREF: 456 CRED: DE98ZZZ09999999999;-493,77;EUR;9500,00;;Kredit;;DE98ZZZ09999999999;456\r\n`
  + `${VOR};27.11.2026;27.11.2026;Tankstelle Muster;DE02120300000000202051;BYLADEM1001;Kartenzahlung girocard;TANKSTELLE 12/ Musterstadt/DE                    27.11.2026 um 11:52:57 Uhr;-50,86;EUR;9993,77;;Tanken;;;\r\n`
  + `${VOR};02.11.2026;02.11.2026;Putz GmbH;DE02120300000000202051;BYLADEM1001;Dauerauftragsbelast;Treppenhaus Gartenstraße 5 /*DA-1*;-65,00;EUR;10044,63;;Miete;;;\r\n`
  + '\r\n';

test('Volksbank: Vorlage erkannt, eigene IBAN, Gegenkonto, Abschluss als Umsatz', () => {
  const r = leseKontoauszug(CSV);
  assert.equal(r.vorlage?.id, 'volksbank');
  assert.equal(r.kontoIban, EIGEN);
  assert.equal(r.fehler.length, 0);
  assert.equal(r.umsaetze.length, 5);
  const [abschluss, miete, rate, karte, da] = r.umsaetze;
  assert.equal(abschluss.text, 'Abschluss');
  assert.equal(abschluss.betrag, -12.5);
  assert.equal(abschluss.saldo, 10287.5);
  assert.equal(miete.datum, '2026-11-30');          // Buchungstag, nicht Valuta
  assert.equal(miete.name, 'Max Muster');
  assert.equal(miete.iban, 'DE89370400440532013000'); // Gegenkonto, nicht die eigene IBAN
  assert.equal(miete.betrag, 800);
  assert.equal(rate.kategorie, 'Kredit');
  assert.equal(karte.zweck, 'TANKSTELLE 12/ Musterstadt/DE 27.11.2026 um 11:52:57 Uhr');
  assert.equal(da.text, 'Dauerauftragsbelast');
});

test('Volksbank: Saldo nach Buchung passt Zeile für Zeile', () => {
  const u = leseKontoauszug(CSV).umsaetze;
  for (let i = 0; i < u.length - 1; i++) assert.equal(Math.round((u[i + 1].saldo + u[i].betrag) * 100), Math.round(u[i].saldo * 100), `Zeile ${u[i].zeile}`);
});

test('Volksbank: Darlehensrate mit Tilgung/Zinsen aus dem Verwendungszweck', () => {
  const d = leereDaten();
  d.kostenarten.push(neueKostenart({ id: 'kz', name: 'Darlehen 1234567890 Zinsen', bereichId: 'haus1', gruppeId: 'darlehen_zins', vertragsnummer: '1234567890' }));
  d.kostenarten.push(neueKostenart({ id: 'kt', name: 'Darlehen 1234567890 Tilgung', bereichId: 'haus1', gruppeId: 'darlehen_tilgung', vertragsnummer: '1234567890' }));
  d.darlehen.push(neuesDarlehen({ id: 'dl1', name: 'Darlehen 1234567890', vertragsnummer: '1234567890', zinsKostenartIds: ['kz'], tilgungKostenartIds: ['kt'] }));
  const rate = leseKontoauszug(CSV).umsaetze[2];
  assert.deepEqual(aufteilungAusText(rate), { tilgung: 20548, zins: 28829 });
  const v = schlageVor(d, 'volksbank', rate);
  assert.equal(v.kostenartId, '_darlehen:dl1');
  assert.deepEqual([v.aufteilung.zins, v.aufteilung.tilgung], [28829, 20548]);
});

test('Volksbank: Dublettenschlüssel eindeutig und stabil', () => {
  const a = leseKontoauszug(CSV).umsaetze.map(u => umsatzSchluessel('k1', u));
  const b = leseKontoauszug(CSV).umsaetze.map(u => umsatzSchluessel('k1', u));
  assert.equal(new Set(a).size, a.length);
  assert.deepEqual(a, b);
});

test('Volksbank: echte Datei (nur lokal, VOLKSBANK_CSV)', { skip: !process.env.VOLKSBANK_CSV }, () => {
  const r = leseKontoauszug(dekodiere(fs.readFileSync(process.env.VOLKSBANK_CSV)));
  assert.equal(r.vorlage?.id, 'volksbank');
  assert.equal(r.fehler.length, 0);
  const u = r.umsaetze;
  for (let i = 0; i < u.length - 1; i++) assert.equal(Math.round((u[i + 1].saldo + u[i].betrag) * 100), Math.round(u[i].saldo * 100), `Zeile ${u[i].zeile}`);
  if (process.env.VOLKSBANK_ANZAHL) assert.equal(u.length, +process.env.VOLKSBANK_ANZAHL);
  if (process.env.VOLKSBANK_SALDO) assert.equal(u[0].saldo, +process.env.VOLKSBANK_SALDO);
  console.log(`${u.length} Umsätze, Saldo ${u[0].datum}: ${u[0].saldo}`);
});
