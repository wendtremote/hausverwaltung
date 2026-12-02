// Commerzbank-Vorlage – nur erfundene Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leereDaten, neueKostenart, neuerMieter, neuesDarlehen } from '../core/model.js';
import { leseKontoauszug, erkenneVorlage, ibanGueltig, ibanAusText } from '../modules/bankimport/csv.js';
import { schlageVor, aufteilungAusText, bereicheImText } from '../modules/bankimport/zuordnung.js';

const EIGEN = 'DE11111111111111111111';
const CSV = '﻿Buchungstag;Wertstellung;Umsatzart;Buchungstext;Betrag;Währung;IBAN Kontoinhaber;Kategorie;Sender;Empfänger;Verwendungszweck\r\n'
  + `30.11.2026;30.11.2026;Lastschrift;Musterbank AG LEISTUNGEN PER 30.11.2026, IBAN DE8 9370400440532013000, AZ 1234567890, IN EUR: Tilgung 1.218,13 Zinsen 74,2 2 End-to-End-Ref.;-1292,35;EUR;${EIGEN};Banken & Kredite;;Musterbank AG;"LEISTUNGEN PER 30.11.2026, IBAN DE89370400440532013000, AZ 1234567890, IN EUR: Tilgung 1.218,13 Zinsen 74,22"\r\n`
  + `30.11.2026;30.11.2026;Überweisung;Max Muster Miete Dezember 2026 End-to-End-Ref.: NOTPROVIDED;800;EUR;${EIGEN};Sonstiges;Max Muster;;Miete Dezember 2026\r\n`
  + `29.11.2026;29.11.2026;Zinsen/Entgelte;Sie haben ein gesetzliches Wahl- recht;0;EUR;${EIGEN};;Sie haben ein;;\r\n`
  + `17.11.2026;17.11.2026;Überweisung;Max Muster Nebenkosten 2025 End-to-End-Ref.: NOTPROVIDED;312,50;EUR;${EIGEN};Sonstiges;Max Muster;;Nebenkosten 2025\r\n`
  + `16.11.2026;16.11.2026;Lastschrift;Musterstadt ZB1234,Grundbesitzabgaben,GARTENSTR. 5 Gläubiger-ID: DE98ZZZ09999999999;-410,00;EUR;${EIGEN};Wohnen;;Musterstadt;"ZB1234,Grundbesitzabgaben,GARTENSTR. 5"\r\n`
  + `15.11.2026;15.11.2026;Dauerauftrag;PUTZ GMBH DE02120300000000202051 TREPPENHAUS GART ENSTRASSE 5;-99,00;EUR;${EIGEN};Instandhaltung;;PUTZ GMBH;TREPPENHAUS GART ENSTRASSE 5\r\n`;

function daten() {
  const d = leereDaten();
  d.bereiche[0].beschreibung = 'Gartenstraße 5';
  d.bereiche[1].beschreibung = 'Lindenweg 3';
  d.mieter.push(neuerMieter({ id: 'm1', name: 'Eg. Muster', bereichId: 'haus1', sollmiete: 800 }));
  const ka = (id, name, bereichId, gruppeId, extra = {}) => d.kostenarten.push(neueKostenart({ id, name, bereichId, gruppeId, ...extra }));
  ka('km', 'Eg. Muster', 'haus1', 'miete', { mieterId: 'm1' });
  ka('kn', 'Eg. Muster', 'haus1', 'nebenkosten', { mieterId: 'm1' });
  ka('kg1', 'Grundsteuer', 'haus1', 'kosten');
  ka('kg2', 'Grundsteuer', 'haus2', 'kosten');
  ka('kv', 'Haus und Grund Verein', 'haus1', 'kosten');
  ka('kp1', 'Treppenhausreinigung Putz', 'haus2', 'kosten');
  ka('kp2', 'Treppenhausreinigung Putz', 'haus1', 'kosten');
  ka('kz', 'Darlehen 1234567890 Musterbank Zinsen', 'haus1', 'darlehen_zins', { vertragsnummer: '1234567890' });
  ka('kt', 'Darlehen 1234567890 Tilgung', 'haus1', 'darlehen_tilgung', { vertragsnummer: '1234567890' });
  ka('kz2', 'Darlehen 9999999999 Zinsen', 'haus1', 'darlehen_zins', { vertragsnummer: '9999999999' });
  ka('kt2', 'Darlehen 9999999999 Tilgung', 'haus1', 'darlehen_tilgung', { vertragsnummer: '9999999999' });
  d.darlehen.push(neuesDarlehen({ id: 'dl2', name: 'Darlehen 9999999999', vertragsnummer: '9999999999', zinsKostenartIds: ['kz2'], tilgungKostenartIds: ['kt2'] }));
  d.darlehen.push(neuesDarlehen({ id: 'dl1', name: 'Darlehen 1234567890', vertragsnummer: '1234567890', zinsKostenartIds: ['kz'], tilgungKostenartIds: ['kt'] }));
  return d;
}

test('Commerzbank: Vorlage erkannt, Sender/Empfänger, eigene IBAN, Hinweiszeile übersprungen', () => {
  const r = leseKontoauszug(CSV);
  assert.equal(r.vorlage?.id, 'commerzbank');
  assert.equal(r.kontoIban, EIGEN);
  assert.equal(r.infoZeilen, 1);
  assert.equal(r.fehler.length, 0);
  assert.equal(r.umsaetze.length, 5);
  const [rate, miete, nk, stadt, putz] = r.umsaetze;
  assert.equal(rate.name, 'Musterbank AG');
  assert.equal(rate.iban, 'DE89370400440532013000'); // Gegenkonto aus dem Text, nicht die eigene IBAN
  assert.equal(rate.text, 'Lastschrift');
  assert.equal(miete.name, 'Max Muster');           // Eingang: Name aus „Sender“
  assert.equal(miete.iban, '');
  assert.equal(nk.betrag, 312.5);
  assert.equal(stadt.iban, '');                     // Gläubiger-ID ist keine IBAN
  assert.equal(putz.iban, 'DE02120300000000202051');
  assert.equal(erkenneVorlage(['Buchungstag', 'Betrag']), null);
});

test('IBAN-Prüfziffer', () => {
  assert.ok(ibanGueltig('DE89 3704 0044 0532 0130 00'));
  assert.ok(!ibanGueltig('DE89370400440532013001'));
  assert.ok(!ibanGueltig('DE98ZZZ09999999999'));
  assert.equal(ibanAusText('x DE89370400440532013000 y', 'DE89370400440532013000'), '');
});

test('Commerzbank: Darlehensrate mit Tilgung/Zinsen laut Bank, richtiges Darlehen über die Vertragsnummer', () => {
  const d = daten();
  const [rate] = leseKontoauszug(CSV).umsaetze;
  assert.deepEqual(aufteilungAusText(rate), { tilgung: 121813, zins: 7422 });
  const v = schlageVor(d, 'commerzbank', rate);
  assert.equal(v.farbe, 'gruen');
  assert.equal(v.kostenartId, '_darlehen:dl1');
  assert.deepEqual([v.aufteilung.zins, v.aufteilung.tilgung], [7422, 121813]);
  assert.match(v.grund, /laut Bank/);
  // Darlehen nicht angelegt, aber Zins-/Tilgungszeilen mit der Nummer vorhanden: trotzdem erkannt
  d.darlehen = d.darlehen.filter(x => x.id !== 'dl1');
  const v2 = schlageVor(d, 'commerzbank', rate);
  assert.equal(v2.farbe, 'gruen');
  assert.equal(v2.kostenartId, '_darlehen:neu:haus1:1234567890');
  // auch keine Zeilen mit der Nummer: Hinweis mit Vertragsnummer
  d.kostenarten = d.kostenarten.filter(k => !['kz', 'kt'].includes(k.id));
  const v3 = schlageVor(d, 'commerzbank', rate);
  assert.equal(v3.farbe, 'weiss');
  assert.match(v3.grund, /1234567890/);
});

test('Commerzbank: Nebenkosten-Nachzahlung, Grundbesitzabgaben und Haus an der Straße', () => {
  const d = daten();
  const [, miete, nk, stadt, putz] = leseKontoauszug(CSV).umsaetze;
  assert.equal(schlageVor(d, 'commerzbank', miete).kostenartId, 'km');
  assert.equal(schlageVor(d, 'commerzbank', nk).kostenartId, 'kn');
  assert.equal(schlageVor(d, 'commerzbank', stadt).kostenartId, 'kg1');
  assert.equal(schlageVor(d, 'commerzbank', putz).kostenartId, 'kp2');
  assert.deepEqual([...bereicheImText(d, 'treppenhaus gart enstrasse 5')], ['haus1']);
});
