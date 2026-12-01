import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { zipDatei, leseBlatt, blattNamen, metaDatum } from '../modules/datenimport/ods.js';
import { wandleUm, uebernimm, zellBetraege, ordneZeileZu, analysiereBlatt } from '../modules/datenimport/kostentabelle.js';
import { leereDaten, pruefe } from '../core/model.js';
import { ergebnisse, forderungen } from '../core/calc.js';

// Minimale ZIP-Datei (unkomprimiert) für Tests bauen
function zip(dateien) {
  const enc = new TextEncoder();
  const teile = [], zentral = [];
  let off = 0;
  for (const [name, text] of Object.entries(dateien)) {
    const n = enc.encode(name), d = enc.encode(text);
    const lokal = new Uint8Array(30 + n.length + d.length); const dv = new DataView(lokal.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint32(18, d.length, true); dv.setUint32(22, d.length, true); dv.setUint16(26, n.length, true);
    lokal.set(n, 30); lokal.set(d, 30 + n.length);
    const z = new Uint8Array(46 + n.length); const zv = new DataView(z.buffer);
    zv.setUint32(0, 0x02014b50, true); zv.setUint32(20, d.length, true); zv.setUint32(24, d.length, true); zv.setUint16(28, n.length, true); zv.setUint32(42, off, true);
    z.set(n, 46);
    teile.push(lokal); zentral.push(z); off += lokal.length;
  }
  const zl = zentral.reduce((s, x) => s + x.length, 0);
  const ende = new Uint8Array(22); const ev = new DataView(ende.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, zentral.length, true); ev.setUint16(10, zentral.length, true); ev.setUint32(12, zl, true); ev.setUint32(16, off, true);
  return Buffer.concat([...teile, ...zentral, ende]);
}

const zelle = (wert, formel, kommentar) =>
  `<table:table-cell office:value-type="float" office:value="${wert}"${formel ? ` table:formula="${formel}"` : ''}>` +
  (kommentar ? `<office:annotation><dc:creator>x</dc:creator><text:p>${kommentar}</text:p></office:annotation>` : '') +
  `<text:p>${String(wert).replace('.', ',')}</text:p></table:table-cell>`;
const txt = t => `<table:table-cell office:value-type="string"><text:p>${t}</text:p></table:table-cell>`;
const leer = (n = 1) => `<table:table-cell table:number-columns-repeated="${n}"/>`;
const monate = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const kopf = name => `<table:table-row>${txt(name)}${leer()}${monate.map(txt).join('')}${txt('Summe')}</table:table-row>`;
const zeile = (name, b, werte, summe) => `<table:table-row>${txt(name)}${b ? txt(b) : leer()}${werte.join('')}${summe !== undefined ? zelle(summe) : ''}</table:table-row>`;

const contentXml = `<?xml version="1.0"?><office:document-content><office:body><office:spreadsheet>
<table:table table:name="Kostentabelle_2026">
<table:table-row>${txt('2026')}${leer()}${txt('Zahlenspiegel Haus Teststraße')}</table:table-row>
${kopf('Mieteinnahmen / Mieter')}
${zeile('Eg. Muster', null, [zelle(500), zelle(500), leer(10)], 1000)}
<table:table-row>${txt('Summe Miete')}</table:table-row>
<table:table-row table:number-rows-repeated="3"><table:table-cell table:number-columns-repeated="1024"/></table:table-row>
${kopf('Kosten')}
${zeile('Grundsteuer', 'viermal im Jahr', [leer(), zelle(100), leer(), leer(), leer(), leer(), leer(), leer(), zelle(100), leer(3)], 200)}
${zeile('Wasser &amp; Co 123.456.789', null, [zelle(228, 'of:=111+117', 'zwei Zahlungen'), leer(11)], 228)}
<table:table-row>${txt('Summe Kosten')}</table:table-row>
${kopf('Reparaturen')}
${zeile('Darlehen an Gartenstr.', null, [zelle(2000), leer(11)], 2000)}
<table:table-row>${txt('Summe Reparaturen')}</table:table-row>
<table:table-row>${txt('2026')}${leer()}${txt('Zahlenspiegel Privat')}</table:table-row>
${kopf('Kosten')}
${zeile('Lebensmittel', null, [zelle(50), leer(11)], 50)}
<table:table-row>${txt('Summe Kosten')}</table:table-row>
${kopf('Reparaturen')}
${zeile('Darlehen Anna', null, [leer(4), zelle(1213.33), zelle(-200), leer(6)], 1013.33)}
<table:table-row>${txt('Summe Reparaturen')}</table:table-row>
</table:table>
<table:table table:name="Anderes"></table:table>
</office:spreadsheet></office:body></office:document-content>`;

test('ODS lesen: Blätter, Zellen, Formeln, Kommentare, Datum', async () => {
  const buf = zip({ 'content.xml': contentXml, 'meta.xml': '<x><dc:date>2026-08-08T10:00:00</dc:date></x>' });
  const xml = await zipDatei(buf, 'content.xml');
  assert.deepEqual(blattNamen(xml), ['Kostentabelle_2026', 'Anderes']);
  assert.equal(metaDatum(await zipDatei(buf, 'meta.xml')), '2026-08-08');
  const z = leseBlatt(xml, 'Kostentabelle_2026');
  const wasser = z.find(r => r[0]?.text?.startsWith('Wasser'));
  assert.equal(wasser[0].text, 'Wasser & Co 123.456.789');
  assert.equal(wasser[2].formel, 'of:=111+117');
  assert.equal(wasser[2].kommentar, 'zwei Zahlungen');
  assert.equal(wasser[2].text, '228');
});

test('Umwandlung: Bereiche, Gruppen, geteilte Formeln, geplant ab Stichtag, Summenprüfung', async () => {
  const xml = await zipDatei(zip({ 'content.xml': contentXml }), 'content.xml');
  const z = leseBlatt(xml, 'Kostentabelle_2026');
  const d = leereDaten();
  const erg = wandleUm(z, { jahr: 2026, geplantAb: '2026-09-01' }, d);
  assert.deepEqual(erg.bloecke.map(b => b.titel), ['Haus Teststraße', 'Privat']);
  assert.deepEqual(erg.bericht.abweichungen, []);
  const ka = n => erg.kostenarten.find(k => k.name.startsWith(n));
  assert.equal(ka('Eg. Muster').gruppeId, 'miete');
  assert.equal(ka('Grundsteuer').rhythmus, 'quartalsweise');
  assert.equal(ka('Wasser').vertragsnummer, '123.456.789');
  assert.equal(ka('Darlehen an Gartenstr').gruppeId, 'umbuchung');
  assert.equal(ka('Darlehen Anna').gruppeId, 'darlehen_personen');
  assert.equal(ka('Darlehen Anna').bereichId, 'privat');
  assert.equal(erg.personen[0].name, 'Anna');
  assert.equal(erg.mieter[0].name, 'Eg. Muster');
  const wasser = erg.buchungen.filter(b => b.kostenartId === ka('Wasser').id);
  assert.deepEqual(wasser.map(b => b.betrag), [111, 117]);
  assert.equal(wasser[0].kommentar, 'zwei Zahlungen');
  const gs = erg.buchungen.filter(b => b.kostenartId === ka('Grundsteuer').id);
  assert.deepEqual(gs.map(b => [b.datum, b.status]), [['2026-02-01', 'bezahlt'], ['2026-09-01', 'geplant']]);
  uebernimm(d, erg, { quelle: 'ods:Kostentabelle_2026' });
  assert.deepEqual(pruefe(d), []);
  const e = ergebnisse(d, { von: '2026-01-01', bis: '2026-12-31', modus: 'prognose' });
  assert.equal(e.je.haus1.ergebnis, 100000 - 20000 - 22800);
  assert.equal(e.je.haus1.neutral, 200000);
  assert.equal(forderungen(d).summe, 101333);
});

test('Erneuter Import ersetzt den vorherigen und nutzt vorhandene Kostenarten', async () => {
  const xml = await zipDatei(zip({ 'content.xml': contentXml }), 'content.xml');
  const z = leseBlatt(xml, 'Kostentabelle_2026');
  const d = leereDaten();
  const q = 'ods:Kostentabelle_2026';
  uebernimm(d, wandleUm(z, { jahr: 2026, quelle: q }, d), { quelle: q });
  const n = d.buchungen.length, k = d.kostenarten.length;
  d.kostenarten[0].name = d.kostenarten[0].name; // unverändert
  uebernimm(d, wandleUm(z, { jahr: 2026, quelle: q }, d), { quelle: q });
  assert.equal(d.buchungen.length, n);
  assert.equal(d.kostenarten.length, k);
});

test('Zuordnungsregeln', () => {
  assert.deepEqual(ordneZeileZu('darlehen', 'Darlehen 1234567890 Tilgung'), { gruppeId: 'darlehen_tilgung' });
  assert.deepEqual(ordneZeileZu('darlehen', 'Darlehen 1234567890 Bank 50.000 € Zinsen'), { gruppeId: 'darlehen_zins' });
  assert.deepEqual(ordneZeileZu('privatentnahmen', 'Darlehen Kontenausgleich'), { gruppeId: 'umbuchung' });
  assert.deepEqual(ordneZeileZu('reparaturen', 'Darlehen Max Muster'), { gruppeId: 'darlehen_personen', person: 'Max Muster' });
  assert.deepEqual(ordneZeileZu('kosten', 'Darlehen an Anna'), { gruppeId: 'darlehen_personen', person: 'Anna' });
  assert.deepEqual(zellBetraege({ wert: 286.7, formel: 'of:=119.7+50+117' }), [119.7, 50, 117]);
  assert.deepEqual(zellBetraege({ wert: 300, formel: 'of:=[.H6]+[.E7]' }), [300]);
  assert.deepEqual(zellBetraege({ wert: null, text: '1400,00' }), [1400]);
  assert.deepEqual(zellBetraege({ wert: 0, text: '0,00' }), []);
});

// Echte Datei (nur wenn HV_ODS gesetzt ist): jede Summenzeile muss mit den importierten Buchungen übereinstimmen.
const ECHT = process.env.HV_ODS;
test('Echte Kostentabelle: Summenzeilen wie in der alten Tabelle', { skip: !(ECHT && existsSync(ECHT)) && 'HV_ODS nicht gesetzt' }, async () => {
  const xml = await zipDatei(await readFile(ECHT), 'content.xml');
  const blatt = blattNamen(xml).filter(n => /^Kostentabelle_\d{4}$/.test(n)).sort().at(-1);
  const z = leseBlatt(xml, blatt);
  const d = leereDaten();
  const erg = wandleUm(z, { jahr: +blatt.slice(-4) }, d);
  assert.deepEqual(erg.bericht.abweichungen, []);
  // Summenzeile je Abschnitt (Spalte O) gegen Summe der Buchungen dieses Abschnitts
  const bloecke = analysiereBlatt(z);
  let geprueft = 0;
  for (const b of bloecke) for (const ab of b.abschnitte) {
    const ende = z.slice(ab.zeilen.at(-1)?.nr ?? ab.zeile).find(r => /^Summe/i.test(r[0]?.text ?? ''));
    const soll = ende?.[14]?.wert;
    if (soll === null || soll === undefined) continue;
    // Abschnitte mit Zeilen ohne eigene Summe überspringen (dort fehlt in der alten Tabelle die Formel)
    if (ab.zeilen.some(r => r.zellen.slice(2, 14).some(c => zellBetraege(c).length) && (r.zellen[14]?.wert ?? null) === null)) continue;
    const ist = ab.zeilen.reduce((s, r) => s + [...Array(12).keys()].reduce((t, m) => t + zellBetraege(r.zellen[2 + m]).reduce((u, x) => u + Math.round(x * 100), 0), 0), 0);
    assert.equal(ist, Math.round(soll * 100), `${b.titel} / ${ab.titel}`);
    geprueft++;
  }
  assert.ok(geprueft > 5);
});

test('Korrekturen: vertauschte Zins/Tilgung und Kommentar-Umbuchungen', async () => {
  const z = n => Array.from({ length: n });
  const darl = `${kopf('Darlehen')}
${zeile('Darlehen 12345678 Zinsen', null, [zelle(100), zelle(300.5), zelle(301), zelle(301.5), leer(8)], 1003)}
${zeile('Darlehen 12345678 Tilgung', null, [zelle(300), zelle(99.5), zelle(99), zelle(98.5), leer(8)], 597)}
<table:table-row>${txt('Summe Darlehen')}</table:table-row>`;
  const priv = `${kopf('Kosten')}
${zeile('Auszahlung', null, [leer(), zelle(2700, 'of:=1500+1200', '1500 EUR Leihgabe Anna'), zelle(1000, null, '300 EUR Lohn Teststraße'), leer(9)], 3700)}
<table:table-row>${txt('Summe Kosten')}</table:table-row>`;
  const r = kopf('Reparaturen');
  let xml = contentXml.replace(r, darl + '\n' + r);
  const kk = kopf('Kosten');
  const zweites = xml.indexOf(kk, xml.indexOf(kk) + 1);
  xml = xml.slice(0, zweites) + priv + '\n' + xml.slice(zweites);
  void z;
  const ods = zip({ 'content.xml': xml });
  const zeilen = leseBlatt(await zipDatei(ods, 'content.xml'), 'Kostentabelle_2026');
  const d = leereDaten();
  const erg = wandleUm(zeilen, { jahr: 2026 }, d);
  const ka = n => erg.kostenarten.find(k => k.name === n);
  const werte = (n) => erg.buchungen.filter(b => b.kostenartId === ka(n).id).sort((x, y) => x.datum.localeCompare(y.datum)).map(b => b.betrag);
  assert.deepEqual(werte('Darlehen 12345678 Zinsen'), [100, 99.5, 99, 98.5]);
  assert.deepEqual(werte('Darlehen 12345678 Tilgung'), [300, 300.5, 301, 301.5]);
  assert.ok(erg.bericht.korrekturen.some(t => t.includes('12345678')));
  // Leihgabe zur Person
  const anna = erg.buchungen.filter(b => b.kostenartId === ka('Darlehen Anna').id);
  assert.ok(anna.some(b => b.betrag === 1500 && b.datum === '2026-02-01'));
  assert.deepEqual(werte('Auszahlung'), [1200, 700]);
  // Lohn in anderen Bereich
  const lohn = erg.kostenarten.find(k => k.name === 'Lohn' && k.bereichId === 'haus1');
  assert.ok(lohn);
  assert.equal(erg.buchungen.find(b => b.kostenartId === lohn.id).betrag, 300);
  // ohne Korrektur bleibt alles wie in der Tabelle
  const roh = wandleUm(zeilen, { jahr: 2026, korrigieren: false }, leereDaten());
  assert.equal(roh.bericht.korrekturen.length, 0);
});
