import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leereDaten, neueKostenart, neueBuchung, neuerMieter, neuesDarlehen, neueRegel } from '../core/model.js';
import { ergebnisse, forderungen, kontostand, matrix } from '../core/calc.js';
import { leseKontoauszug, leseZahl, leseDatum, dekodiere, umsatzSchluessel } from '../modules/bankimport/csv.js';
import { schlageVor, uebernehmeZeilen, regelVorschlag } from '../modules/bankimport/zuordnung.js';
import { verrechnungsSalden, gegenBereichVon } from '../modules/verrechnung/rechnen.js';
import { darlehenVerlauf, darlehenVorschlaege, betragAusName } from '../modules/darlehen/rechnen.js';

function daten() {
  const d = leereDaten();
  d.bereiche[1].beschreibung = 'Gartenstraße';
  d.konten.find(k => k.id === 'commerzbank').iban = 'DE11111111111111111111';
  d.konten.find(k => k.id === 'sparkasse').iban = 'DE22222222222222222222';
  d.mieter.push(neuerMieter({ id: 'm1', name: 'Eg. Muster', bereichId: 'haus1', sollmiete: 800 }));
  const ka = (id, name, bereichId, gruppeId, extra = {}) => d.kostenarten.push(neueKostenart({ id, name, bereichId, gruppeId, ...extra }));
  ka('km', 'Eg. Muster', 'haus1', 'miete', { mieterId: 'm1' });
  ka('kw', 'RWW Rheinwasser', 'haus1', 'kosten');
  ka('kg', 'Grundsteuer', 'haus2', 'kosten');
  ka('kh', 'Heimkosten', 'privat', 'kosten');
  ka('kd', 'Darlehen Anna', 'privat', 'darlehen_personen', { personId: 'p1' });
  ka('ku', 'Darlehen an Gartenstr.', 'haus1', 'umbuchung');
  ka('ku2', 'Darlehen Kontenausgleich', 'haus2', 'umbuchung');
  ka('kz', 'Darlehen 1234567890 Bank 50.000 € Zinsen', 'haus1', 'darlehen_zins', { vertragsnummer: '1234567890' });
  ka('kt', 'Darlehen 1234567890 Tilgung', 'haus1', 'darlehen_tilgung', { vertragsnummer: '1234567890' });
  d.personen.push({ id: 'p1', name: 'Anna', notiz: '', vereinbarung: '' });
  return d;
}
const buche = (d, kostenartId, datum, betrag, extra = {}) => {
  const b = neueBuchung({ kostenartId, bereichId: d.kostenarten.find(k => k.id === kostenartId).bereichId, datum, betrag, ...extra });
  d.buchungen.push(b); return b;
};

// ---------- CSV ----------
const CSV = `Kontoinhaber;Max Muster
Kontonummer;DE11111111111111111111

Buchungstag;Valuta;Auftraggeber/Empfänger;IBAN;Verwendungszweck;Betrag;Saldo
02.03.2026;02.03.2026;RWW Rheinisch-Westfälische Wasserwerke;DE99;Abschlag März;-45,10;1.954,90
03.03.2026;03.03.2026;Max Muster;DE98;"Miete März; Eg";800,00;2.754,90
05.03.2026;05.03.2026;Eigenes Konto;DE22222222222222222222;Übertrag;-500,00;2.254,90
06.03.2026;06.03.2026;Unbekannt GmbH;DE97;Rechnung 4711;-12,00;2.242,90
`;

test('CSV: Zahlen, Datum, Zeichensatz', () => {
  assert.equal(leseZahl('-1.234,56'), -1234.56);
  assert.equal(leseZahl('1234.56'), 1234.56);
  assert.equal(leseZahl('12,00-'), -12);
  assert.equal(leseZahl('1.234,56 EUR'), 1234.56);
  assert.equal(leseDatum('31.12.26'), '2026-12-31');
  assert.equal(leseDatum('2026-01-05'), '2026-01-05');
  const win = new Uint8Array([0x53, 0x74, 0x72, 0x61, 0xdf, 0x65]); // "Straße" in Windows-1252
  assert.equal(dekodiere(win), 'Straße');
});

test('CSV: Kopfzeile nach Vorspann und Spalten werden erkannt', () => {
  const r = leseKontoauszug(CSV);
  assert.equal(r.trenner, ';');
  assert.equal(r.kopfZeile, 2);
  assert.equal(r.umsaetze.length, 4);
  assert.equal(r.umsaetze[1].zweck, 'Miete März; Eg');
  assert.equal(r.umsaetze[0].betrag, -45.1);
  assert.equal(r.umsaetze[3].saldo, 2242.9);
  // getrennte Soll/Haben-Spalten
  const r2 = leseKontoauszug('Datum,Name,Soll,Haben\n01.02.2026,A,"10,00",\n02.02.2026,B,,"5,50"\n');
  assert.deepEqual(r2.umsaetze.map(u => u.betrag), [-10, 5.5]);
});

test('Prüfliste: Regel grün, Mieter gelb, Umbuchung, Dublette, unbekannt weiß', () => {
  const d = daten();
  d.regeln.push(neueRegel({ feld: 'name', enthaelt: 'RWW', kostenartId: 'kw' }));
  const u = leseKontoauszug(CSV).umsaetze;
  const v = u.map(x => schlageVor(d, 'commerzbank', x));
  assert.equal(v[0].farbe, 'gruen'); assert.equal(v[0].kostenartId, 'kw');
  assert.equal(v[1].farbe, 'gelb'); assert.equal(v[1].mieterId, 'm1');
  assert.equal(v[2].farbe, 'gruen'); assert.equal(v[2].kostenartId, '_umbuchung'); assert.equal(v[2].gegenKontoId, 'sparkasse');
  assert.equal(v[3].farbe, 'weiss');
  // von Hand schon gebucht → Warnung „möglicherweise doppelt“, Christian entscheidet
  buche(d, 'kw', '2026-03-03', 12, { kontoId: 'commerzbank' });
  const dv = schlageVor(d, 'commerzbank', u[3]);
  assert.equal(dv.warnung, 'Betrag möglicherweise schon aufgenommen oder doppelt');
  assert.notEqual(dv.farbe, 'gruen');
  // Regelvorschlag aus dem Namen
  assert.equal(regelVorschlag(u[3], { kostenartId: 'kw' }).enthaelt, 'Unbekannt');
});

test('Prüfliste: geplante Zahlung wird erkannt und beim Übernehmen bezahlt', () => {
  const d = daten();
  const plan = buche(d, 'kg', '2026-03-01', 120.5, { status: 'geplant' });
  const u = { datum: '2026-03-04', betrag: -120.5, name: 'Stadtkasse', iban: '', zweck: 'Grundsteuer Q1', text: '' };
  const v = schlageVor(d, 'sparkasse', u);
  assert.equal(v.farbe, 'gruen'); assert.equal(v.planBuchungId, plan.id);
  const offen = { ...u, kontoId: 'sparkasse', schluessel: umsatzSchluessel('sparkasse', u) };
  d.bankOffen.push(offen);
  const r = uebernehmeZeilen(d, [{ offen, wahl: v }]);
  assert.deepEqual(r, { neu: 0, bestaetigt: 1, nummern: 0 });
  assert.equal(plan.status, 'bezahlt'); assert.equal(plan.datum, '2026-03-04'); assert.equal(plan.kontoId, 'sparkasse');
  assert.equal(d.bankOffen.length, 0); assert.equal(d.bankErledigt.length, 1);
});

test('Übernahme: Vorzeichen je Art, Umbuchung mit Gegenkonto, Gegenbuchung wird erkannt', () => {
  const d = daten();
  const u = leseKontoauszug(CSV).umsaetze.map((x, i) => ({ ...x, kontoId: 'commerzbank', schluessel: umsatzSchluessel('commerzbank', x, i) }));
  uebernehmeZeilen(d, [
    { offen: u[0], wahl: { kostenartId: 'kw' } },
    { offen: u[1], wahl: { kostenartId: 'km', mieterId: 'm1' } },
    { offen: u[2], wahl: { kostenartId: '_umbuchung', gegenKontoId: 'sparkasse' } },
  ]);
  const [w, m, ub] = d.buchungen;
  assert.equal(w.betrag, 45.1); assert.equal(m.betrag, 800); assert.equal(ub.betrag, 500);
  assert.equal(ub.bereichId, 'haus1'); assert.equal(ub.gegenKontoId, 'sparkasse');
  // Kontostand: −45,10 + 800 − 500
  assert.equal(kontostand(d, 'commerzbank').cent, 25490);
  // Auszug der Sparkasse: Eingang 500 von der Commerzbank → schon gebucht
  const gegen = { datum: '2026-03-06', betrag: 500, name: 'Eigenes Konto', iban: 'DE11111111111111111111', zweck: 'Übertrag', text: '' };
  assert.equal(schlageVor(d, 'sparkasse', gegen).farbe, 'gebucht');
});

// ---------- Verrechnung ----------
test('Verrechnung: Zahlung über fremdes Konto, Umbuchung mit Gegenbuchung, Ausgleich per Klick', () => {
  const d = daten();
  assert.equal(gegenBereichVon(d.kostenarten.find(k => k.id === 'ku'), d), 'haus2');
  buche(d, 'kg', '2026-01-10', 300, { kontoId: 'commerzbank' }); // Haus 2 zahlt über Konto von Haus 1 → Haus 2 schuldet Haus 1
  let s = verrechnungsSalden(d);
  assert.equal(s.length, 1);
  assert.equal(s[0].schuldnerId, 'haus2'); assert.equal(s[0].glaeubigerId, 'haus1'); assert.equal(s[0].saldo, 30000);
  // Darlehen an Haus 2 (5000 raus) und Gegenbuchung in Haus 2 (−5000) zählen nur einmal
  buche(d, 'ku', '2026-02-01', 5000);
  buche(d, 'ku2', '2026-02-03', -5000);
  s = verrechnungsSalden(d);
  assert.equal(s[0].saldo, 530000);
  // Haus 2 überweist 1000 zurück: Ausgleich per Klick
  d.ausgleiche.push({ id: 'a1', datum: '2026-03-01', schuldnerId: 'haus2', glaeubigerId: 'haus1', betrag: 1000, notiz: '' });
  s = verrechnungsSalden(d);
  assert.equal(s[0].saldo, 430000);
  assert.equal(s[0].posten[0].ausgeglichen, true); // die 300 € (älteste Schuld) sind ausgeglichen
  assert.equal(s[0].posten[1].ausgeglichen, false);
  // Ergebnis von Haus 2 enthält die Grundsteuer, egal welches Konto
  const e = ergebnisse(d, { von: '2026-01-01', bis: '2026-12-31' });
  assert.equal(e.je.haus2.ausgaben, 30000);
  assert.equal(e.je.haus1.ausgaben, 0);
});

test('Verrechnung: Einnahme auf fremdem Konto – Heimatbereich schuldet', () => {
  const d = daten();
  buche(d, 'km', '2026-01-03', 800, { kontoId: 'sparkasse' }); // Miete Haus 1 kommt auf Konto von Haus 2
  const s = verrechnungsSalden(d);
  assert.equal(s[0].schuldnerId, 'haus2'); assert.equal(s[0].glaeubigerId, 'haus1'); assert.equal(s[0].saldo, 80000);
});

// ---------- Darlehen an Personen ----------
test('Darlehen an Personen: Heimkosten mit Darlehensnehmer, Rückzahlung, nicht im Ergebnis', () => {
  const d = daten();
  buche(d, 'kh', '2026-01-15', 2000, { personId: 'p1' }); // Heimkosten für Anna
  buche(d, 'kd', '2026-02-01', 1000);                      // direkt verliehen
  buche(d, 'kd', '2026-03-01', -500);                      // Rückzahlung
  const f = forderungen(d);
  assert.equal(f.liste.find(x => x.personId === 'p1').saldo, 250000);
  const e = ergebnisse(d, { von: '2026-01-01', bis: '2026-12-31' });
  assert.equal(e.je.privat.ausgaben, 0);
  assert.equal(e.je.privat.verliehen, 250000);
  const m = matrix(d, 'privat', 2026);
  assert.equal(m.summeErgebnis, 0);
  assert.equal(m.summeVerliehen, 200000);
});

// ---------- Bankdarlehen ----------
test('Bankdarlehen: Vorschlag aus Kostenarten, Restschuld, Zinssatz, Ende', () => {
  const d = daten();
  assert.equal(betragAusName('Bank 54.321 €'), 54321);
  assert.equal(betragAusName('Gartenweg (12.345,00 €)'), 12345);
  // Annuität: 50.000 € zu 2 % → Zins 83,33, Rate 500
  let rest = 5000000;
  for (let m = 1; m <= 6; m++) {
    const zins = Math.round(rest * 2 / 1200), tilg = 50000 - zins;
    buche(d, 'kz', `2026-0${m}-30`, zins / 100); buche(d, 'kt', `2026-0${m}-30`, tilg / 100);
    rest -= tilg;
  }
  const v = darlehenVorschlaege(d);
  assert.equal(v.length, 1);
  assert.equal(v[0].betrag, 50000);
  const dl = neuesDarlehen({ ...v[0], stichtag: '2026-06-30', restschuld: rest / 100 });
  const r = darlehenVerlauf(d, dl, { heute: '2026-07-15' });
  assert.equal(r.restHeute, rest);
  assert.equal(r.zinssatz, 2);
  assert.equal(r.rate, 50000);
  assert.equal(r.monate[0].rest, 5000000 - (50000 - 8333));
  assert.ok(r.ende > '2035-01' && r.ende < '2036-12', r.ende);
  // nur Zinssatz bekannt → Restschuld geschätzt
  const r2 = darlehenVerlauf(d, neuesDarlehen({ ...v[0], zinssatz: 2 }), { heute: '2026-07-15' });
  assert.equal(r2.geschaetzt, true);
  assert.ok(Math.abs(r2.restHeute - rest) < 300, `${r2.restHeute} ~ ${rest}`);
});

test('Prüfliste: Darlehensrate wird in Zins und Tilgung aufgeteilt (geplante Buchungen)', () => {
  const d = daten();
  d.darlehen.push(neuesDarlehen({ id: 'dl1', name: 'Darlehen 1234567890', vertragsnummer: '1234567890', zinsKostenartIds: ['kz'], tilgungKostenartIds: ['kt'] }));
  const z = buche(d, 'kz', '2026-11-30', 80.5, { status: 'geplant' });
  const t = buche(d, 'kt', '2026-11-30', 419.5, { status: 'geplant' });
  const u = { datum: '2026-11-30', betrag: -500, name: 'Bank AG', iban: '', zweck: 'Rate Darlehen 1234567890', text: '' };
  const v = schlageVor(d, 'commerzbank', u);
  assert.equal(v.farbe, 'gruen');
  assert.equal(v.kostenartId, '_darlehen:dl1');
  assert.deepEqual([v.aufteilung.zins, v.aufteilung.tilgung], [8050, 41950]);
  const offen = { ...u, kontoId: 'commerzbank', schluessel: umsatzSchluessel('commerzbank', u) };
  const r = uebernehmeZeilen(d, [{ offen, wahl: v }]);
  assert.equal(r.bestaetigt, 2);
  assert.equal(z.status, 'bezahlt'); assert.equal(t.status, 'bezahlt'); assert.equal(t.kontoId, 'commerzbank');
});

test('Prüfliste: kurze Namen wie RWW werden als ganzes Wort erkannt', () => {
  const d = daten();
  const v = schlageVor(d, 'commerzbank', { datum: '2026-03-02', betrag: -45.1, name: 'RWW Rheinisch-Westfälische Wasserwerke', iban: '', zweck: 'Abschlag', text: '' });
  assert.equal(v.kostenartId, 'kw');
  const v2 = schlageVor(d, 'commerzbank', { datum: '2026-03-02', betrag: -45.1, name: 'Brwwx', iban: '', zweck: '', text: '' });
  assert.notEqual(v2.kostenartId, 'kw');
});
