// Phase 4: Auswertungen, Steuerliste, Wochenbericht, Jahreswechsel, Belege, Excel-Export. Nur erfundene Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leereDaten, neueKostenart, neueBuchung, neuerMieter, neueVorlage, neuerBeleg } from '../core/model.js';
import { steuerliste, steuerKategorie, abweichungen, woche, plusTage, vermoegen, jahresUebersicht, jahresVergleich } from '../modules/auswertung/rechnen.js';
import { wochenbericht } from '../modules/woche/rechnen.js';
import { jahreswechselPruefung, fuehreJahreswechselAus } from '../modules/jahreswechsel/rechnen.js';
import { analysiereBelegText, passendeBuchungen, belegCheckliste, belegName, ablagePfad } from '../modules/belege/erkennung.js';
import { crc32, xlsx, csv, zip } from '../core/xlsx.js';
import { buchungenMitBeleg } from '../core/calc.js';

function daten() {
  const d = leereDaten();
  d.bereiche[0].beschreibung = 'Gartenstraße 5';
  d.bereiche[1].beschreibung = 'Lindenweg 12';
  const ka = (id, name, bereichId, gruppeId, extra = {}) => d.kostenarten.push(neueKostenart({ id, name, bereichId, gruppeId, ...extra }));
  ka('m1', 'EG Muster', 'haus1', 'miete', { mieterId: 'mi1' });
  ka('nk1', 'NK EG Muster', 'haus1', 'nebenkosten');
  ka('gs1', 'Grundsteuer', 'haus1', 'kosten');
  ka('fw1', 'Fernwärme Stadtwerke', 'haus1', 'kosten');
  ka('kf1', 'Kontoführung', 'haus1', 'kosten');
  ka('z1', 'Darlehen 1234567890 Zinsen', 'haus1', 'darlehen_zins');
  ka('t1', 'Darlehen 1234567890 Tilgung', 'haus1', 'darlehen_tilgung');
  ka('r1', 'Dachrinne', 'haus1', 'reparaturen');
  ka('u1', 'Umbuchung an Privat', 'haus1', 'umbuchung');
  ka('steuer', 'Steuerberater', 'haus1', 'kosten', { steuerKategorie: 'verwaltung' });
  ka('wa2', 'RWW Wasser', 'haus2', 'kosten');
  d.mieter.push(neuerMieter({ id: 'mi1', name: 'Max Muster', bereichId: 'haus1', sollmiete: 700, nebenkosten: 150, von: '2020-01-01' }));
  const b = (kostenartId, datum, betrag, extra = {}) => d.buchungen.push(neueBuchung({ kostenartId, bereichId: d.kostenarten.find(k => k.id === kostenartId).bereichId, datum, betrag, status: 'bezahlt', ...extra }));
  for (let m = 1; m <= 11; m++) {
    const mm = String(m).padStart(2, '0');
    b('m1', `2026-${mm}-01`, 700); b('nk1', `2026-${mm}-01`, 150);
    b('fw1', `2026-${mm}-05`, m === 11 ? 541 : 365);
    b('z1', `2026-${mm}-30`, 80); b('t1', `2026-${mm}-30`, 320);
    b('kf1', `2026-${mm}-28`, 9.9);
  }
  b('gs1', '2026-02-15', 310.5); b('gs1', '2026-05-15', 310.5);
  b('r1', '2026-06-10', 1200);
  b('u1', '2026-07-01', 1000);
  b('steuer', '2026-03-01', 250);
  b('wa2', '2026-04-01', 420);
  b('m1', '2025-12-01', 700); b('fw1', '2025-12-05', 350);
  return d;
}

test('Woche: Montag bis Sonntag und Kalenderwoche nach ISO', () => {
  assert.deepEqual(woche('2026-11-28'), { von: '2026-11-23', bis: '2026-11-29', kw: 48 });
  assert.deepEqual(woche('2026-01-01'), { von: '2025-12-29', bis: '2026-01-04', kw: 1 });
  assert.equal(woche('2027-01-03').kw, 53);
  assert.equal(plusTage('2026-12-31', 1), '2027-01-01');
});

test('Steuerliste Anlage V: Kategorien, Personen- und Umbuchungen nicht abziehbar, Überschreibung', () => {
  const d = daten();
  const st = steuerliste(d, 'haus1', 2026);
  const kat = Object.fromEntries(st.kategorien.map(k => [k.id, k.summe]));
  assert.equal(kat.miete, 11 * 70000);
  assert.equal(kat.umlagen, 11 * 15000);
  assert.equal(kat.zinsen, 11 * 8000);
  assert.equal(kat.erhaltung, 120000);
  assert.equal(kat.laufend, 62100 + 10 * 36500 + 54100); // Grundsteuer + Fernwärme
  assert.equal(kat.verwaltung, 11 * 990 + 25000);         // Kontoführung + Steuerberater (eingestellt)
  assert.equal(kat.nicht, 11 * 32000 + 100000);          // Tilgung + Umbuchung
  assert.equal(st.einnahmen, kat.miete + kat.umlagen);
  assert.equal(st.ueberschuss, st.einnahmen - st.werbungskosten);
  // Haus 2 getrennt, Vorjahr nicht enthalten
  assert.equal(steuerliste(d, 'haus2', 2026).werbungskosten, 42000);
  assert.equal(steuerliste(d, 'haus1', 2025).kategorien.find(k => k.id === 'laufend').summe, 35000);
  // geplante Buchungen zählen nicht (Zu- und Abflussprinzip)
  d.buchungen.push(neueBuchung({ kostenartId: 'r1', bereichId: 'haus1', datum: '2026-12-10', betrag: 999, status: 'geplant' }));
  assert.equal(steuerliste(d, 'haus1', 2026).kategorien.find(k => k.id === 'erhaltung').summe, 120000);
  assert.equal(steuerKategorie({ name: 'Wohngebäudeversicherung' }, { id: 'kosten', art: 'ausgabe' }), 'laufend');
  assert.equal(steuerKategorie({ name: 'Telefon' }, { id: 'kosten', art: 'ausgabe' }), 'verwaltung');
});

test('Abweichungen: Fernwärme 541 statt 365 wird gemeldet, kleine Schwankungen nicht', () => {
  const d = daten();
  const a = abweichungen(d, { von: '2026-11-01', bis: '2026-11-30' });
  assert.equal(a.length, 1);
  assert.equal(a[0].buchung.kostenartId, 'fw1');
  assert.equal(a[0].ueblich, 36500);
  assert.equal(a[0].diff, 17600);
  assert.equal(abweichungen(d, { von: '2026-10-01', bis: '2026-10-31' }).length, 0);
});

test('Wochenbericht: Ein- und Ausgänge, nächste Woche, fehlende Miete, Abweichungen', () => {
  const d = daten();
  d.buchungen.push(neueBuchung({ kostenartId: 'gs1', bereichId: 'haus1', datum: '2026-11-11', betrag: 310.5, status: 'geplant' }));
  const wb = wochenbericht(d, { tag: '2026-11-04' }); // Woche 02.–08.11.
  assert.equal(wb.woche.von, '2026-11-02');
  assert.equal(wb.summeEin, 0);
  assert.equal(wb.ausgaenge.length, 1); // Fernwärme am 05.11.
  assert.equal(wb.abweichungen.length, 1);
  assert.equal(wb.naechste.buchungen.length, 1);
  const dez = wochenbericht(d, { tag: '2026-12-09' });
  assert.ok(dez.mieten.some(m => m.mieter.id === 'mi1' && m.art === 'fehlt'), 'Dezembermiete fehlt');
});

test('Vermögensübersicht und Jahresübersicht/-vergleich', () => {
  const d = daten();
  const k = d.konten.find(x => x.id === 'commerzbank');
  k.anfangsbestand = 5000; k.anfangsdatum = '2025-12-31';
  for (const b of d.buchungen) if (b.bereichId === 'haus1') b.kontoId = 'commerzbank';
  d.personen.push({ id: 'p1', name: 'Anna' });
  d.kostenarten.push(neueKostenart({ id: 'dp', name: 'Darlehen Anna', bereichId: 'privat', gruppeId: 'darlehen_personen', personId: 'p1' }));
  d.buchungen.push(neueBuchung({ kostenartId: 'dp', bereichId: 'privat', datum: '2026-03-01', betrag: 2000, status: 'bezahlt', kontoId: 'volksbank' }));
  const v = vermoegen(d, { stichtag: '2026-12-31' });
  assert.equal(v.summeForderungen, 200000);
  assert.ok(v.unvollstaendig, 'Volksbank ohne Anfangsbestand');
  assert.equal(v.konten.find(x => x.konto.id === 'commerzbank').bekannt, true);
  const ue = jahresUebersicht(d, 2026);
  const h1 = ue.find(x => x.bereich.id === 'haus1');
  assert.equal(h1.einnahmen, 11 * 85000);
  const vg = jahresVergleich(d, [2025, 2026]);
  const fw = vg.gruppen.find(g => g.bereich.id === 'haus1' && g.gruppe.id === 'kosten').zeilen.find(z => z.kostenart.id === 'fw1');
  assert.deepEqual([fw.a, fw.b], [35000, 10 * 36500 + 54100]);
});

test('Jahreswechsel: Vorlagen vorschlagen, geplante Buchungen verschieben/löschen, Protokoll', () => {
  const d = daten();
  d.vorlagen.push(neueVorlage({ id: 'v1', kostenartId: 'm1', betrag: 700, start: '2026-01' }));
  d.buchungen.push({ ...neueBuchung({ kostenartId: 'gs1', bereichId: 'haus1', datum: '2026-11-15', betrag: 310.5, status: 'geplant' }), id: 'g1' });
  d.buchungen.push({ ...neueBuchung({ kostenartId: 'r1', bereichId: 'haus1', datum: '2026-12-20', betrag: 50, status: 'geplant' }), id: 'g2' });
  const p = jahreswechselPruefung(d, 2026);
  assert.equal(p.offeneGeplante.length, 2);
  assert.ok(p.vorschlaege.some(v => v.kostenart.id === 'fw1' && v.rhythmus === 'monatlich' && v.start === '2027-01'));
  const e = fuehreJahreswechselAus(d, 2026, { vorschlaege: ['fw1'], geplante: { g1: 'verschieben', g2: 'loeschen' } }, { heute: '2026-12-30' });
  assert.equal(e.vorlagen, 1);
  assert.equal(d.buchungen.find(b => b.id === 'g1').datum, '2027-01-15');
  assert.equal(d.buchungen.some(b => b.id === 'g2'), false);
  // Miete aus vorhandener Vorlage und Fernwärme aus der neuen Vorlage für 2027 geplant
  assert.equal(d.buchungen.filter(b => b.kostenartId === 'm1' && b.datum.startsWith('2027') && b.status === 'geplant').length, 12);
  assert.equal(d.buchungen.filter(b => b.kostenartId === 'fw1' && b.datum.startsWith('2027')).length, 12);
  assert.equal(d.jahresabschluesse.length, 1);
  assert.equal(d.jahresabschluesse[0].ergebnisse.haus1.einnahmen, 11 * 85000);
  // zweites Ausführen: keine Dubletten, Protokoll ersetzt
  const n = d.buchungen.length;
  fuehreJahreswechselAus(d, 2026, {}, { heute: '2026-12-31' });
  assert.equal(d.buchungen.length, n);
  assert.equal(d.jahresabschluesse.length, 1);
  assert.ok(jahreswechselPruefung(d, 2026).abschluss);
});

test('Beleg-Text auswerten: Art, Absender, Datum, Betrag, Haus, Dateiname', () => {
  const d = daten();
  const text = `RWW Rheinisch-Westfälische Wasserwerksgesellschaft mbH
Herrn Max Muster
Lindenweg 12
Jahresabrechnung Trinkwasser 2026
Rechnungsdatum: 15.01.2027
Verbrauchszeitraum 01.01.2026 bis 31.12.2026
Verbrauch 120 m³ 312,00
Nettobetrag 392,52
Gesamtbetrag 420,00 €
Abschlag bezahlt 400,00 €
Nachzahlung 20,00 €`;
  const v = analysiereBelegText(text, d, { dateiname: 'scan_0042.pdf', heute: '2027-02-01' });
  assert.equal(v.art, 'Jahresabrechnung');
  assert.equal(v.absender, 'RWW');
  assert.equal(v.datum, '2027-01-15');
  assert.equal(v.bereichId, 'haus2');
  assert.equal(v.thema, 'Wasser');
  assert.ok([420, 20].includes(v.betrag), 'Gesamtbetrag oder Nachzahlung');
  assert.equal(v.kostenartId, 'wa2');
  assert.match(v.name, /^\d{4}_Haus2_Wasser_RWW_Jahresabrechnung\.pdf$/);
  // ohne Text: nur aus dem Dateinamen
  const w = analysiereBelegText('', d, { dateiname: 'Grundsteuer 2026 Bescheid.pdf', heute: '2026-03-01' });
  assert.equal(w.art, 'Bescheid'); assert.equal(w.jahr, 2026); assert.equal(w.thema, 'Grundsteuer');
  assert.equal(belegName({ jahr: 2026, bereichName: 'Haus 1', thema: 'Müll', absender: 'Wirtschaftsbetriebe', art: 'Bescheid' }), '2026_Haus1_Muell_Wirtschaftsbetriebe_Bescheid.pdf');
});

test('Belege: passende Buchung, Checkliste, Ablagepfad, 📎-Index', () => {
  const d = daten();
  const bel = neuerBeleg({ jahr: 2026, bereichId: 'haus1', betrag: 310.5, datum: '2026-02-10', name: '2026_Haus1_Grundsteuer_Stadt_Bescheid.pdf', art: 'Bescheid' });
  const p = passendeBuchungen(d, bel);
  assert.equal(p[0].datum, '2026-02-15');
  bel.buchungIds = [p[0].id]; bel.status = 'bestaetigt';
  d.belege.push(bel);
  const cl = belegCheckliste(d, 2026);
  const h1 = cl.find(c => c.bereich.id === 'haus1');
  assert.equal(h1.punkte.find(x => x.punkt === 'Grundsteuer').vorhanden, true);
  assert.equal(h1.punkte.find(x => x.punkt === 'Wasser').vorhanden, false);
  assert.equal(cl.some(c => c.bereich.id === 'privat'), false, 'leere Checkliste wird nicht gezeigt');
  assert.deepEqual(ablagePfad(d, bel), ['Belege', '2026', 'Haus 1']);
  assert.ok(buchungenMitBeleg(d).has(p[0].id));
});

test('Excel-Export: gültige ZIP/XLSX-Datei, CSV mit deutschem Zahlformat', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const bytes = xlsx([{ name: 'Übersicht', zeilen: [[{ fett: true, text: 'A & B' }, 'x<y'], [1234.5, -2, null, 'ä']], breiten: [20, 10] }, { name: 'Zwei/Drei', zeilen: [['ok']] }]);
  const dir = mkdtempSync(join(tmpdir(), 'hvx-'));
  const datei = join(dir, 't.xlsx');
  writeFileSync(datei, bytes);
  const py = `import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(','.join(z.namelist()))\nprint(z.read('xl/worksheets/sheet1.xml').decode())\nprint(z.read('xl/workbook.xml').decode())`;
  const aus = execFileSync('python3', ['-c', py, datei], { encoding: 'utf8' });
  assert.match(aus, /xl\/worksheets\/sheet2\.xml/);
  assert.match(aus, /A &amp; B/);
  assert.match(aus, /<v>1234.5<\/v>/);
  assert.match(aus, /name="Zwei Drei"/);
  assert.equal(csv([['a;b', 1.5, null], [{ text: 'x' }, -2]]), '﻿"a;b";1,5;\r\nx;-2');
  assert.equal(zip([{ name: 'a.txt', daten: 'hallo' }]).length, 30 + 5 + 5 + 46 + 5 + 22);
});

test('Monatsmatrix: Zwischensummen der Gruppen laufen genau auf das Ergebnis aus', async () => {
  const { matrix, ergebnisse } = await import('../core/calc.js');
  const d = daten();
  d.personen.push({ id: 'p1', name: 'Anna' });
  d.buchungen.push(neueBuchung({ kostenartId: 'r1', bereichId: 'haus1', datum: '2026-08-01', betrag: 300, status: 'bezahlt', personId: 'p1' }));
  const m = matrix(d, 'haus1', 2026, { modus: 'ist' });
  const zwischen = Array(12).fill(0);
  for (const g of m.gruppen) g.wirkung.forEach((c, i) => { zwischen[i] += c; });
  assert.deepEqual(zwischen, m.ergebnis);
  assert.equal(m.summeErgebnis, ergebnisse(d, { von: '2026-01-01', bis: '2026-12-31' }).je.haus1.ergebnis);
});
