// Lese-Werkzeuge des MCP-Zugangs. Reine Funktionen: bekommen den Datenstand der App
// und liefern einfache Objekte (Beträge in Euro). Gerechnet wird mit demselben Code wie in der App.
import { ergebnisse, forderungen, hinweise, matrix, filtereBuchungen, kontostand, indexe } from '../../core/calc.js';
import { mietampel, mieterkonto } from '../../modules/mieter/rechnen.js';
import { offenePunkte } from '../../modules/offen/rechnen.js';
import { jahresUebersicht, steuerliste, vermoegen } from '../../modules/auswertung/rechnen.js';
import { verrechnungsSalden } from '../../modules/verrechnung/rechnen.js';

const euro = c => (c === null || c === undefined ? null : Math.round(c) / 100);
const kurz = (s, n = 160) => (s && s.length > n ? s.slice(0, n) + '…' : s || '');

/** Heutiges Datum in deutscher Zeit (der Worker läuft in UTC) */
export function heuteBerlin(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export class Hinweis extends Error {}

/** Bereich per Id oder Name ("Haus 1", "privat") finden */
export function findeBereich(daten, wert, { pflicht = false } = {}) {
  if (!wert) {
    if (pflicht) throw new Hinweis(`Bitte einen Bereich angeben: ${daten.bereiche.map(b => b.name).join(', ')}`);
    return null;
  }
  const w = String(wert).trim().toLowerCase();
  const b = daten.bereiche.find(x => x.id.toLowerCase() === w || x.name.toLowerCase() === w)
    || daten.bereiche.find(x => `${x.name} ${x.beschreibung || ''}`.toLowerCase().includes(w));
  if (!b) throw new Hinweis(`Bereich "${wert}" nicht gefunden. Vorhanden: ${daten.bereiche.map(x => x.name).join(', ')}`);
  return b;
}

/** Mieter per Id oder Teil des Namens finden */
export function findeMieter(daten, wert) {
  const w = String(wert || '').trim().toLowerCase();
  const exakt = daten.mieter.find(m => m.id.toLowerCase() === w || m.name.toLowerCase() === w);
  if (exakt) return exakt;
  const treffer = daten.mieter.filter(m => `${m.name} ${m.einheit || ''}`.toLowerCase().includes(w));
  if (treffer.length === 1) return treffer[0];
  if (!treffer.length) throw new Hinweis(`Kein Mieter passt zu "${wert}". Vorhanden: ${daten.mieter.map(m => m.name).join(', ')}`);
  throw new Hinweis(`Mehrere Mieter passen zu "${wert}": ${treffer.map(m => m.name).join(', ')}`);
}

function namen(daten) {
  const idx = indexe(daten);
  const bereich = new Map(daten.bereiche.map(b => [b.id, b.name]));
  const konto = new Map(daten.konten.map(k => [k.id, k.name]));
  const mieter = new Map(daten.mieter.map(m => [m.id, m.name]));
  const person = new Map(daten.personen.map(p => [p.id, p.name]));
  return { idx, bereich, konto, mieter, person };
}

function buchungKurz(b, n) {
  const k = n.idx.kostenart.get(b.kostenartId);
  return {
    id: b.id, datum: b.datum, betrag: b.betrag, status: b.status,
    bereich: n.bereich.get(b.bereichId) ?? b.bereichId,
    kostenart: k?.name ?? b.kostenartId,
    gruppe: n.idx.gruppe.get(k?.gruppeId)?.name ?? null,
    konto: n.konto.get(b.kontoId) ?? null,
    ...(b.mieterId || k?.mieterId ? { mieter: n.mieter.get(b.mieterId || k.mieterId) ?? null } : {}),
    ...(b.personId ? { person: n.person.get(b.personId) ?? null } : {}),
    ...(b.kommentar ? { kommentar: kurz(b.kommentar) } : {}),
    ...(b.bankText ? { bankText: kurz(b.bankText) } : {}),
    ...(b.handlungsbedarf && !b.handlungsbedarf.erledigt ? { handlungsbedarf: b.handlungsbedarf.text || true } : {}),
  };
}

const ergebnisEuro = z => ({ einnahmen: euro(z.einnahmen), ausgaben: euro(z.ausgaben), ergebnis: euro(z.ergebnis), verliehen: euro(z.verliehen), geplantEnthalten: euro(z.geplant) });

// ---------------------------------------------------------------------------

export function stand(daten) {
  const m = daten.meta || {};
  return {
    revision: m.revision ?? null, gespeichertAm: m.gespeichertAm ?? null, geraet: m.geraet ?? null, appVersion: m.appVersion ?? null,
    datenVersion: daten.version,
    anzahl: { buchungen: daten.buchungen.length, kostenarten: daten.kostenarten.length, mieter: daten.mieter.length, personen: daten.personen.length, darlehen: (daten.darlehen || []).length, belege: (daten.belege || []).length },
    bereiche: daten.bereiche.map(b => ({ id: b.id, name: b.name, beschreibung: b.beschreibung })),
    konten: daten.konten.filter(k => !k.aufgeloest).map(k => ({ id: k.id, name: k.name, typ: k.typ })),
    personen: daten.personen.map(p => ({ id: p.id, name: p.name })),
  };
}

export function uebersicht(daten, { von, bis, modus = 'ist' } = {}, heute = heuteBerlin()) {
  von = von || `${heute.slice(0, 4)}-01-01`;
  bis = bis || heute;
  const n = namen(daten);
  const e = ergebnisse(daten, { von, bis, modus });
  const fo = forderungen(daten, { bis, modus });
  const h = hinweise(daten, { heute });
  return {
    zeitraum: { von, bis, modus: modus === 'ist' ? 'nur bezahlt' : 'bezahlt + geplant' },
    ergebnis: {
      ...Object.fromEntries(daten.bereiche.map(b => [b.name, ergebnisEuro(e.je[b.id])])),
      Gesamt: ergebnisEuro(e.gesamt),
    },
    forderungenAnPersonen: { summe: euro(fo.summe), liste: fo.liste.map(x => ({ name: x.name, offen: euro(x.saldo) })) },
    kontostaende: daten.konten.filter(k => !k.aufgeloest).map(k => ({ konto: k.name, stand: euro(kontostand(daten, k.id, { bis: heute }).cent) })),
    hinweise: {
      ueberfaellig: { summe: euro(h.summeUeberfaellig), buchungen: h.ueberfaellig.slice(0, 25).map(b => buchungKurz(b, n)) },
      anstehend30Tage: { summe: euro(h.summeAnstehend), anzahl: h.anstehend.length },
      handlungsbedarf: h.handlungsbedarf.length,
      fehlendeMietenDiesenMonat: h.fehlendeMieten.map(k => k.name),
    },
    hinweisTexte: 'Umbuchungen und Privatentnahmen zählen nicht im Ergebnis; Darlehen an Personen stehen unter "verliehen".',
  };
}

export function buchungenSuchen(daten, f = {}) {
  const n = namen(daten);
  const filter = { text: f.text, von: f.von, bis: f.bis, status: f.status, handlungsbedarf: f.handlungsbedarf };
  if (f.bereich) filter.bereichId = findeBereich(daten, f.bereich).id;
  if (f.mieter) filter.mieterId = findeMieter(daten, f.mieter).id;
  if (f.kostenart) {
    const w = f.kostenart.toLowerCase();
    const ka = daten.kostenarten.filter(k => k.id === f.kostenart || k.name.toLowerCase().includes(w));
    if (!ka.length) throw new Hinweis(`Keine Kostenart passt zu "${f.kostenart}".`);
    const ids = new Set(ka.map(k => k.id));
    const alle = filtereBuchungen(daten, filter).filter(b => ids.has(b.kostenartId));
    return ergebnisListe(alle, f.limit, n);
  }
  return ergebnisListe(filtereBuchungen(daten, filter), f.limit, n);
}

function ergebnisListe(liste, limit = 50, n) {
  const summe = liste.reduce((s, b) => s + Math.round(b.betrag * 100), 0);
  return { anzahl: liste.length, summe: euro(summe), gezeigt: Math.min(liste.length, limit), buchungen: liste.slice(0, limit).map(b => buchungKurz(b, n)) };
}

export function monatsmatrix(daten, { bereich, jahr, modus = 'prognose' }, heute = heuteBerlin()) {
  const b = findeBereich(daten, bereich, { pflicht: true });
  jahr = jahr || +heute.slice(0, 4);
  const m = matrix(daten, b.id, jahr, { heute, modus });
  return {
    bereich: b.name, jahr, modus: modus === 'ist' ? 'nur bezahlt' : 'bezahlt + geplant',
    spalten: ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
    gruppen: m.gruppen.map(g => ({
      gruppe: g.gruppe.name, art: g.gruppe.art, summe: euro(g.summe), monate: g.summen.map(euro),
      zeilen: g.zeilen.map(z => ({
        kostenart: z.kostenart.name, summe: euro(z.summe), monate: z.monate.map(c => euro(c.cent)),
        offenGeplant: z.monate.reduce((s, c) => s + c.geplant, 0) || undefined,
      })),
    })),
    einnahmen: m.einnahmen.map(euro), ausgaben: m.ausgaben.map(euro), ergebnis: m.ergebnis.map(euro), kumuliert: m.kumuliert.map(euro),
    summe: { einnahmen: euro(m.summeEinnahmen), ausgaben: euro(m.summeAusgaben), ergebnis: euro(m.summeErgebnis), verliehen: euro(m.summeVerliehen) },
  };
}

const AMPEL = { gruen: 'bezahlt', gelb: 'teilweise', rot: 'fehlt', offen: 'noch nicht fällig', keinVertrag: 'kein Vertrag', keinSoll: 'Soll fehlt' };

export function mietampelAlle(daten, { jahr, bereich } = {}, heute = heuteBerlin()) {
  jahr = jahr || +heute.slice(0, 4);
  const b = findeBereich(daten, bereich);
  const mieter = daten.mieter.filter(m => !b || m.bereichId === b.id);
  return {
    jahr,
    legende: AMPEL,
    mieter: mieter.map(m => {
      const monate = mietampel(daten, m, jahr, { heute });
      return {
        name: m.name, einheit: m.einheit || undefined, bereich: daten.bereiche.find(x => x.id === m.bereichId)?.name,
        sollmiete: m.sollmiete, nebenkosten: m.nebenkosten,
        monate: monate.map(x => ({ monat: x.monat, status: AMPEL[x.status] || x.status, soll: euro(x.soll), ist: euro(x.ist), rest: euro(x.rest) })),
        rueckstandBisHeute: euro(monate.filter(x => x.faellig).reduce((s, x) => s + (x.rest || 0), 0)),
      };
    }),
  };
}

export function mieterkontoAnzeigen(daten, { mieter, ab, bis }, heute = heuteBerlin()) {
  const m = findeMieter(daten, mieter);
  const k = mieterkonto(daten, m, { ab, bis, heute });
  return {
    mieter: m.name, einheit: m.einheit || undefined, vertrag: { von: m.von, bis: m.bis }, sollmiete: m.sollmiete, nebenkosten: m.nebenkosten,
    saldo: euro(k.saldo), saldoBedeutung: 'positiv = Guthaben, negativ = Rückstand',
    monate: k.zeilen.map(z => ({ monat: z.monat, soll: euro(z.soll), ist: euro(z.ist), saldo: euro(z.saldo), zahlungen: z.zahlungen.map(b => ({ datum: b.datum, betrag: b.betrag })) })),
  };
}

export function offenePunkteListe(daten, { mitErledigten = false } = {}) {
  const bereich = new Map(daten.bereiche.map(b => [b.id, b.name]));
  return offenePunkte(daten, { mitErledigten }).map(p => ({
    typ: p.typ, text: p.text, notiz: p.notiz || undefined, frist: p.frist || undefined, erledigt: p.erledigt || undefined,
    bereich: bereich.get(p.bereichId) || undefined, kostenart: p.kostenart?.name,
  }));
}

export function jahresauswertung(daten, { jahr, modus = 'ist', steuer = false }, heute = heuteBerlin()) {
  jahr = jahr || +heute.slice(0, 4);
  const u = jahresUebersicht(daten, jahr, { modus });
  const out = {
    jahr, modus: modus === 'ist' ? 'nur bezahlt' : 'bezahlt + geplant',
    bereiche: u.map(x => ({
      bereich: x.bereich.name, einnahmen: euro(x.einnahmen), ausgaben: euro(x.ausgaben), ergebnis: euro(x.ergebnis), verliehen: euro(x.verliehen),
      gruppen: x.gruppen.map(g => ({ gruppe: g.gruppe.name, summe: euro(g.summe), zeilen: g.zeilen.map(z => ({ kostenart: z.kostenart.name, summe: euro(z.summe) })) })),
    })),
  };
  if (steuer) {
    out.steuerliste = daten.bereiche.filter(b => b.id !== 'privat').map(b => {
      const s = steuerliste(daten, b.id, jahr);
      return {
        bereich: b.name, einnahmen: euro(s.einnahmen), werbungskosten: euro(s.werbungskosten), ueberschuss: euro(s.ueberschuss),
        kategorien: s.kategorien.filter(k => k.summe).map(k => ({ kategorie: k.text, hinweis: k.hinweis, summe: euro(k.summe), zeilen: k.zeilen.map(z => ({ kostenart: z.kostenart.name, summe: euro(z.summe), anzahl: z.anzahl })) })),
      };
    });
    out.steuerHinweis = 'Nur bezahlte Buchungen. Vorbereitung für Anlage V, keine Steuerberatung.';
  }
  return out;
}

export function vermoegenAnzeigen(daten, { stichtag } = {}, heute = heuteBerlin()) {
  const v = vermoegen(daten, { stichtag: stichtag || heute });
  return {
    stichtag: v.stichtag,
    konten: v.konten.map(k => ({ konto: k.konto.name, stand: euro(k.cent), bekannt: k.bekannt })),
    forderungen: v.forderungen.liste.map(x => ({ name: x.name, offen: euro(x.saldo) })),
    darlehen: v.darlehen.map(d => ({ name: d.darlehen.name, restschuld: euro(d.rest) })),
    summeKonten: euro(v.summeKonten), summeForderungen: euro(v.summeForderungen), summeSchulden: euro(v.summeSchulden), netto: euro(v.netto),
    unvollstaendig: v.unvollstaendig,
  };
}

export function verrechnung(daten) {
  const bereich = new Map(daten.bereiche.map(b => [b.id, b.name]));
  return verrechnungsSalden(daten).map(p => ({
    text: `${bereich.get(p.schuldnerId) ?? p.schuldnerId} schuldet ${bereich.get(p.glaeubigerId) ?? p.glaeubigerId}`,
    saldo: euro(p.saldo), offenePosten: p.posten.filter(x => !x.ausgeglichen).length,
  }));
}

export function kostenartenListe(daten, { bereich } = {}) {
  const b = findeBereich(daten, bereich);
  const idx = indexe(daten);
  return daten.kostenarten.filter(k => !b || k.bereichId === b.id).map(k => ({
    id: k.id, name: k.name, bereich: daten.bereiche.find(x => x.id === k.bereichId)?.name, gruppe: idx.gruppe.get(k.gruppeId)?.name,
    ausgeblendet: k.ausgeblendet || undefined, rhythmus: k.rhythmus || undefined, standardbetrag: k.standardbetrag ?? undefined,
  }));
}
