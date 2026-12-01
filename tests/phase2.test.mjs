import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leereDaten, neueKostenart, neueBuchung, neuerMieter, neueVorlage } from '../core/model.js';
import { sollImMonat, mietampel, mieterkonto, sollVorschlag, mietHinweise } from '../modules/mieter/rechnen.js';
import { termine, erzeugeGeplante, anstehend, horizont, vorlagenVorschlaege } from '../modules/zahlungen/rechnen.js';
import { kassenbuch } from '../modules/kasse/rechnen.js';
import { pinHash, pinGueltig } from '../modules/einfach/pin.js';

function daten() {
  const d = leereDaten();
  const m = neuerMieter({ id: 'm1', name: 'Eg. Muster', bereichId: 'haus1', von: '2026-01-01', sollmiete: 800, nebenkosten: 100,
    erhoehungen: [{ ab: '2026-07-01', sollmiete: 850, nebenkosten: null }] });
  d.mieter.push(m);
  d.kostenarten.push(neueKostenart({ id: 'km', name: 'Eg. Muster', bereichId: 'haus1', gruppeId: 'miete', mieterId: 'm1' }));
  d.kostenarten.push(neueKostenart({ id: 'kw', name: 'Wasser', bereichId: 'haus1', gruppeId: 'kosten' }));
  d.kostenarten.push(neueKostenart({ id: 'kl', name: 'Lebensmittel', bereichId: 'privat', gruppeId: 'kosten' }));
  const b = (kostenartId, datum, betrag, extra = {}) => d.buchungen.push(neueBuchung({ kostenartId, bereichId: d.kostenarten.find(k => k.id === kostenartId).bereichId, datum, betrag, ...extra }));
  b('km', '2026-01-03', 900);
  b('km', '2026-02-03', 500);           // Teilzahlung
  b('km', '2026-02-20', 200, { kontoId: 'kasse' }); // Rest teilweise bar
  // März: nichts
  b('km', '2026-07-02', 950);
  return d;
}

test('Sollmiete mit Mieterhöhung ab Stichtag', () => {
  const m = daten().mieter[0];
  assert.equal(sollImMonat(m, '2026-06'), 90000);
  assert.equal(sollImMonat(m, '2026-07'), 95000);
  assert.equal(sollImMonat(m, '2025-12'), 0); // vor Vertragsbeginn
  assert.equal(sollImMonat({ ...m, sollmiete: null, nebenkosten: null, erhoehungen: [] }, '2026-03'), null);
});

test('Mietampel: grün, gelb mit Rest, rot, offen', () => {
  const d = daten();
  const am = mietampel(d, d.mieter[0], 2026, { heute: '2026-07-15' });
  assert.equal(am[0].status, 'gruen');
  assert.equal(am[1].status, 'gelb');
  assert.equal(am[1].rest, 20000);
  assert.equal(am[1].zahlungen.length, 2);
  assert.equal(am[2].status, 'rot');
  assert.equal(am[6].status, 'gruen');
  assert.equal(am[7].status, 'offen');
});

test('Mieterkonto: laufender Rückstand', () => {
  const d = daten();
  const k = mieterkonto(d, d.mieter[0], { heute: '2026-07-15' });
  assert.equal(k.zeilen.length, 7);
  // Soll: 6×900 + 950 = 6350; gezahlt: 900+700+950 = 2550
  assert.equal(k.saldo, (2550 - 6350) * 100);
  assert.equal(k.zeilen[1].saldo, -20000);
});

test('Hinweise und Soll-Vorschlag', () => {
  const d = daten();
  const hw = mietHinweise(d, { heute: '2026-03-10' });
  assert.equal(hw.length, 1);
  assert.equal(hw[0].art, 'fehlt');
  const m = { ...d.mieter[0], sollmiete: null };
  assert.equal(sollVorschlag(d, m), 950);
});

test('Termine einer Vorlage', () => {
  assert.deepEqual(termine(neueVorlage({ start: '2026-02', rhythmus: 'quartalsweise' }), '2026-12'), ['2026-02', '2026-05', '2026-08', '2026-11']);
  assert.deepEqual(termine(neueVorlage({ start: '2026-11', rhythmus: 'monatlich' }), '2027-01'), ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(termine(neueVorlage({ start: '2026-01', rhythmus: 'frei', monate: [3, 9] }), '2026-12'), ['2026-03', '2026-09']);
  assert.deepEqual(termine(neueVorlage({ start: '2026-01', ende: '2026-03', rhythmus: 'monatlich' }), '2026-12'), ['2026-01', '2026-02', '2026-03']);
  assert.equal(horizont('2026-05-10'), '2026-12');
  assert.equal(horizont('2026-12-01'), '2027-01');
});

test('Geplante Buchungen erzeugen: ohne Dubletten, belegte und gelöschte Monate übersprungen', () => {
  const d = daten();
  d.buchungen.push(neueBuchung({ kostenartId: 'kw', bereichId: 'haus1', datum: '2026-10-05', betrag: 130 }));
  d.vorlagen.push(neueVorlage({ id: 'v1', kostenartId: 'kw', betrag: 125, rhythmus: 'monatlich', start: '2026-09', tag: 15, ausgelassen: ['2026-11'] }));
  const n = erzeugeGeplante(d, { heute: '2026-09-01' });
  assert.equal(n, 2); // Sep, Dez (Okt belegt, Nov gelöscht)
  const g = d.buchungen.filter(b => b.vorlageId === 'v1');
  assert.deepEqual(g.map(b => b.datum), ['2026-09-15', '2026-12-15']);
  assert.ok(g.every(b => b.status === 'geplant'));
  assert.equal(erzeugeGeplante(d, { heute: '2026-09-01' }), 0);
  const a = anstehend(d, { heute: '2026-09-20' });
  assert.equal(a.ueberfaellig.length, 1);
  assert.equal(a.naechsterMonat.length, 0);
});

test('Vorschläge für Vorlagen aus regelmäßigen Buchungen', () => {
  const d = daten();
  for (const m of ['01', '02', '03', '04', '05']) d.buchungen.push(neueBuchung({ kostenartId: 'kw', bereichId: 'haus1', datum: `2026-${m}-02`, betrag: 122 }));
  const v = vorlagenVorschlaege(d, { heute: '2026-06-10' });
  assert.equal(v.length, 1);
  assert.equal(v[0].rhythmus, 'monatlich');
  assert.equal(v[0].start, '2026-06');
  assert.equal(v[0].betrag, 122);
});

test('Kassenbuch: Anfangsbestand, Ein- und Ausgaben, Vortrag', () => {
  const d = daten();
  d.konten.find(k => k.id === 'kasse').anfangsbestand = 50;
  d.buchungen.push(neueBuchung({ kostenartId: 'kl', bereichId: 'privat', datum: '2026-02-21', betrag: 30, kontoId: 'kasse' }));
  d.buchungen.push(neueBuchung({ kostenartId: 'kl', bereichId: 'privat', datum: '2026-03-01', betrag: 10, kontoId: 'kasse', status: 'geplant' }));
  const kb = kassenbuch(d);
  assert.equal(kb.zeilen.length, 2);
  assert.equal(kb.bestand, (50 + 200 - 30) * 100);
  const nurMaerz = kassenbuch(d, 'kasse', { von: '2026-02-21' });
  assert.equal(nurMaerz.vortrag, 25000);
  assert.equal(nurMaerz.zeilen.length, 1);
});

test('PIN: Hash und Prüfung', async () => {
  const hsh = await pinHash('1234');
  assert.equal(hsh.length, 64);
  assert.ok(await pinGueltig('1234', hsh));
  assert.ok(!(await pinGueltig('4321', hsh)));
});
