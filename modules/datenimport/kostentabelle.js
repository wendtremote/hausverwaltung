// Wandelt ein Blatt "Kostentabelle_20xx" der alten Tabelle in Kostenarten, Mieter, Personen und Buchungen um.
import { neueId, neueKostenart, neueBuchung, neuerMieter } from '../../core/model.js';
import { parseBetrag, inCent, isoAus } from '../../core/format.js';

const MONAT_SPALTE0 = 2; // Spalte C = Januar
const SUMME_SPALTE = 14; // Spalte O = Summe

/** Erkennt die Blöcke (Bereiche) und Abschnitte eines Blattes. */
export function analysiereBlatt(zeilen) {
  const bloecke = [];
  let block = null, abschnitt = null;
  zeilen.forEach((z, nr) => {
    const txt = i => (z[i]?.text ?? '').trim();
    const zahlenspiegel = z.findIndex(c => /^Zahlenspiegel/i.test(c?.text?.trim() ?? ''));
    if (zahlenspiegel >= 0) {
      const titel = txt(zahlenspiegel).replace(/^Zahlenspiegel\s*/i, '');
      block = { titel, zeile: nr, abschnitte: [] };
      bloecke.push(block);
      abschnitt = null;
      return;
    }
    if (!block) return;
    if (txt(MONAT_SPALTE0) === 'Januar' && txt(SUMME_SPALTE) === 'Summe') {
      abschnitt = { titel: txt(0), zeile: nr, zeilen: [] };
      block.abschnitte.push(abschnitt);
      return;
    }
    if (!abschnitt) return;
    const name = txt(0);
    if (/^Summe/i.test(name)) { abschnitt = null; return; }
    if (!name) return;
    abschnitt.zeilen.push({ nr, name, zellen: z });
  });
  return bloecke;
}

/** Standard-Zuordnung eines Blocks zu einem Bereich */
export function standardBereich(titel, index) {
  if (/privat/i.test(titel)) return 'privat';
  return index === 0 ? 'haus1' : 'haus2';
}

function gruppeFuerAbschnitt(titel) {
  const t = titel.toLowerCase();
  if (t.startsWith('mieteinnahmen')) return 'miete';
  if (t.startsWith('nebenkosten')) return 'nebenkosten';
  if (t.startsWith('einnahmen')) return 'einnahmen';
  if (t.startsWith('darlehen')) return 'darlehen';
  if (t.startsWith('reparatur')) return 'reparaturen';
  if (t.startsWith('privatentnahme')) return 'privatentnahmen';
  return 'kosten';
}

/** Gruppe und ggf. Person für eine Zeile bestimmen */
export function ordneZeileZu(abschnittsGruppe, name) {
  if (/^Darlehen an .*(str\.|straße|haus)|Kontenausgleich/i.test(name)) return { gruppeId: 'umbuchung' };
  if (abschnittsGruppe === 'darlehen') return { gruppeId: /tilgung/i.test(name) ? 'darlehen_tilgung' : 'darlehen_zins' };
  const p = name.match(/^Darlehen\s+(?:an\s+)?([A-Za-zÄÖÜäöüß][^\d]*)$/);
  if (p) return { gruppeId: 'darlehen_personen', person: p[1].trim() };
  return { gruppeId: abschnittsGruppe };
}

/** Zerlegt eine Zelle in Einzelbeträge (Formeln wie =111+117 werden einzelne Buchungen) */
export function zellBetraege(zelle) {
  if (!zelle) return [];
  let wert = zelle.wert;
  if (wert === null && zelle.text) {
    const p = parseBetrag(zelle.text);
    if (p === null) return [];
    wert = p;
  }
  if (wert === null || Math.abs(wert) < 0.005) return [];
  const f = zelle.formel?.replace(/^of:=/, '').replace(/\s/g, '');
  if (f && /^[+-]?\d+(\.\d+)?([+-]\d+(\.\d+)?)+$/.test(f)) {
    const teile = f.match(/[+-]?\d+(\.\d+)?/g).map(Number).filter(x => Math.abs(x) >= 0.005);
    const summe = teile.reduce((s, x) => s + inCent(x), 0);
    if (summe === inCent(wert) && teile.length > 1) return teile.map(x => Math.round(x * 100) / 100);
  }
  return [Math.round(wert * 100) / 100];
}

function vertragsnummer(name) {
  const m = name.match(/\b\d[\d.\-/]{5,}\d\b/);
  return m ? m[0] : '';
}

/**
 * Hauptfunktion.
 * @param zeilen Raster aus leseBlatt
 * @param opt {jahr, quelle, zuordnung: {blockIndex: bereichId|''}, geplantAb: 'YYYY-MM-DD' (Buchungen ab diesem Datum = geplant)}
 * @param daten vorhandene Daten (Kostenarten/Mieter/Personen werden wiederverwendet)
 */
export function wandleUm(zeilen, opt, daten) {
  const { jahr, quelle = `ods:Kostentabelle_${opt.jahr}`, geplantAb = null } = opt;
  const bloecke = analysiereBlatt(zeilen);
  const zuordnung = opt.zuordnung ?? Object.fromEntries(bloecke.map((b, i) => [i, standardBereich(b.titel, i)]));
  const kostenarten = [], mieter = [], personen = [], buchungen = [];
  const bericht = { zeilen: 0, buchungen: 0, abweichungen: [], hinweise: [], bloecke: [], korrekturen: [] };
  const zeilenInfo = [];
  const finde = (liste, neu, pred) => liste.find(pred) || neu.find(pred);

  bloecke.forEach((block, bi) => {
    const bereichId = zuordnung[bi];
    if (!bereichId) return;
    const blockBericht = { titel: block.titel, bereichId, summeEinnahmen: 0, summeAusgaben: 0 };
    bericht.bloecke.push(blockBericht);
    let sort = Math.max(0, ...daten.kostenarten.filter(k => k.bereichId === bereichId).map(k => k.sort)) + 10;
    for (const ab of block.abschnitte) {
      const abGruppe = gruppeFuerAbschnitt(ab.titel);
      for (const z of ab.zeilen) {
        bericht.zeilen++;
        let name = z.name;
        let { gruppeId, person } = ordneZeileZu(abGruppe, name);
        if (/^-?[\d.]+,\d{2}\s*€?$/.test(name)) {
          // Zeile ohne Bezeichnung, nur Darlehenssumme (z. B. "12.345,00 €"): an die vorherige Zeile anlehnen
          const vorher = ab.zeilen[ab.zeilen.indexOf(z) - 1]?.name ?? 'Darlehen';
          name = `${vorher} (${name})`;
          bericht.hinweise.push(`Zeile ${z.nr + 1}: Bezeichnung „${z.name}“ als „${name}“ übernommen.`);
        }
        const spalteB = z.zellen[1];
        const bText = spalteB?.text?.trim() ?? '';
        let rhythmus = '', notiz = '';
        if (/viermal|quartal/i.test(bText)) rhythmus = 'quartalsweise';
        else if (bText) notiz = spalteB.wert !== null ? `Alte Tabelle Spalte B: ${bText}` : bText;

        // Mieter
        let mieterId = null;
        if (gruppeId === 'miete' || gruppeId === 'nebenkosten') {
          let m = finde(daten.mieter, mieter, x => x.bereichId === bereichId && x.name === name);
          if (!m && gruppeId === 'miete') {
            m = neuerMieter({ name, bereichId, notiz });
            mieter.push(m);
          }
          mieterId = m?.id ?? null;
        }
        // Person (Darlehen an Personen)
        let personId = null;
        if (person) {
          let p = finde(daten.personen, personen, x => x.name.toLowerCase() === person.toLowerCase());
          if (!p) { p = { id: neueId('p'), name: person, notiz: '', vereinbarung: '' }; personen.push(p); }
          personId = p.id;
        }
        // Kostenart
        const gleicheGruppe = x => x.gruppeId === gruppeId || (abGruppe === 'darlehen' && /^darlehen_(zins|tilgung)$/.test(x.gruppeId));
        let k = finde(daten.kostenarten, kostenarten, x => x.bereichId === bereichId && gleicheGruppe(x) && x.name === name);
        if (!k) {
          k = neueKostenart({ name, bereichId, gruppeId, sort: sort += 10, rhythmus, notiz, vertragsnummer: vertragsnummer(name), mieterId, personId });
          kostenarten.push(k);
        }
        // Beträge
        let zeilenSumme = 0;
        const info = { blockIndex: bi, bereichId, abschnitt: abGruppe, kostenart: k, name, buchungen: [] };
        zeilenInfo.push(info);
        for (let m = 0; m < 12; m++) {
          const zelle = z.zellen[MONAT_SPALTE0 + m];
          const betraege = zellBetraege(zelle);
          betraege.forEach((betrag, i) => {
            const datum = isoAus(jahr, m + 1, 1);
            const nb = neueBuchung({
              datum, bereichId, kostenartId: k.id, mieterId, personId, betrag,
              status: geplantAb && datum >= geplantAb ? 'geplant' : 'bezahlt',
              kommentar: i === 0 && zelle.kommentar ? zelle.kommentar : '',
              quelle,
            });
            buchungen.push(nb); info.buchungen.push(nb);
            zeilenSumme += inCent(betrag);
          });
        }
        bericht.buchungen = buchungen.length;
        const summeZelle = z.zellen[SUMME_SPALTE];
        if (summeZelle?.wert !== null && summeZelle?.wert !== undefined && inCent(summeZelle.wert) !== zeilenSumme) {
          bericht.abweichungen.push({ zeile: z.nr + 1, name, tabelle: inCent(summeZelle.wert), import: zeilenSumme });
        }
      }
    }
  });
  // Summenzeilen der Tabelle prüfen (fehlende Formeln melden – die App rechnet ohnehin selbst)
  for (const block of bloecke) for (const ab of block.abschnitte) {
    const summenZeile = zeilen.slice((ab.zeilen.at(-1)?.nr ?? ab.zeile) + 1).find(r => /^Summe/i.test(r[0]?.text?.trim() ?? ''));
    const soll = summenZeile?.[SUMME_SPALTE]?.wert;
    if (soll === null || soll === undefined) continue;
    let ist = 0;
    for (const z of ab.zeilen) for (let m = 0; m < 12; m++) for (const x of zellBetraege(z.zellen[MONAT_SPALTE0 + m])) ist += inCent(x);
    if (ist !== inCent(soll)) {
      const fehlend = ab.zeilen.filter(z => (z.zellen[SUMME_SPALTE]?.wert ?? null) === null && z.zellen.slice(MONAT_SPALTE0, MONAT_SPALTE0 + 12).some(c => zellBetraege(c).length)).map(z => z.name);
      bericht.korrekturen.push(`${block.titel} / ${ab.titel}: Die Summenzeile der Tabelle ergibt ${fmt(inCent(soll))} €, richtig sind ${fmt(ist)} €` +
        (fehlend.length ? ` (in der Tabelle nicht mitgezählt: ${fehlend.join(', ')})` : '') + '. Die App rechnet mit dem richtigen Wert.');
    }
  }
  if (opt.korrigieren !== false) {
    korrigiereDarlehen(zeilenInfo, bericht);
    korrigiereKommentare(zeilenInfo, { bloecke, zuordnung, daten, kostenarten, personen, buchungen, bericht });
  }
  return { bloecke, kostenarten, mieter, personen, buchungen, bericht };
}

const fmt = cent => (cent / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MONATSNAMEN = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/**
 * Zins und Tilgung plausibel machen: Bei einem Annuitätendarlehen sinken die Zinsen und die Tilgung steigt.
 * Zeilenpaare mit derselben Darlehensnummer werden geprüft; vertauschte Monate oder Zeilen werden getauscht.
 */
export function korrigiereDarlehen(zeilenInfo, bericht) {
  const paare = new Map();
  for (const z of zeilenInfo) {
    if (z.abschnitt !== 'darlehen') continue;
    const nr = z.name.match(/\d{8,}/)?.[0];
    if (!nr) continue;
    const key = z.bereichId + ':' + nr;
    if (!paare.has(key)) paare.set(key, []);
    paare.get(key).push(z);
  }
  for (const [key, zs] of paare) {
    if (zs.length !== 2) continue;
    const nr = key.split(':')[1];
    let [a, b] = zs;
    const wert = (z, m) => z.buchungen.filter(x => +x.datum.slice(5, 7) === m + 1).reduce((s, x) => s + inCent(x.betrag), 0);
    const monate = [...Array(12).keys()].filter(m => wert(a, m) && wert(b, m));
    if (monate.length < 3) continue;
    // Dynamische Optimierung: je Monat entscheiden, ob getauscht wird, so dass beide Reihen möglichst glatt verlaufen
    const paarWerte = monate.map(m => [wert(a, m), wert(b, m)]);
    const kosten = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
    const variante = (w, t) => (t ? [w[1], w[0]] : w);
    let best = [[0, []], [0, []]];
    best = [[0, [0]], [0, [1]]];
    for (let i = 1; i < paarWerte.length; i++) {
      const neu = [];
      for (const t of [0, 1]) {
        const kand = [0, 1].map(v => [best[v][0] + kosten(variante(paarWerte[i - 1], best[v][1].at(-1)), variante(paarWerte[i], t)), [...best[v][1], t]]);
        neu.push(kand[0][0] <= kand[1][0] ? kand[0] : kand[1]);
      }
      best = neu;
    }
    let tausch = (best[0][0] <= best[1][0] ? best[0] : best[1])[1];
    // Reihe A nach Tausch: sinkt sie, ist sie der Zins
    const reiheA = paarWerte.map((w, i) => variante(w, tausch[i])[0]);
    const aSinkt = reiheA.at(-1) < reiheA[0];
    // je Monat: welcher Wert ist der Zins? (zinsVonA[i] = true → Wert aus Zeile A ist der Zins)
    const zinsVonA = tausch.map(t => (t === 0) === aSinkt);
    const meldungen = [];
    // Zielzeilen: die als Zins bzw. Tilgung beschriftete Zeile
    let zielZ = [a, b].find(z => z.kostenart.gruppeId === 'darlehen_zins');
    let zielT = [a, b].find(z => z.kostenart.gruppeId === 'darlehen_tilgung');
    if (!zielZ || !zielT) {
      // beide gleich beschriftet: die überwiegend steigende Zeile ist die Tilgung
      const aMehrheitZins = zinsVonA.filter(Boolean).length >= zinsVonA.length / 2;
      zielZ = aMehrheitZins ? a : b; zielT = aMehrheitZins ? b : a;
      zielZ.kostenart.gruppeId = 'darlehen_zins'; zielT.kostenart.gruppeId = 'darlehen_tilgung';
      meldungen.push(`Zeile „${zielT.name}“ als Tilgung gezählt`);
    }
    const verschoben = [];
    monate.forEach((m, i) => {
      const zinsZeile = zinsVonA[i] ? a : b;
      if (zinsZeile === zielZ) return;
      const bz = zielZ.buchungen.filter(x => +x.datum.slice(5, 7) === m + 1);
      const bt = zielT.buchungen.filter(x => +x.datum.slice(5, 7) === m + 1);
      for (const x of bz) x.kostenartId = zielT.kostenart.id;
      for (const x of bt) x.kostenartId = zielZ.kostenart.id;
      zielZ.buchungen = zielZ.buchungen.filter(x => !bz.includes(x)).concat(bt);
      zielT.buchungen = zielT.buchungen.filter(x => !bt.includes(x)).concat(bz);
      verschoben.push(MONATSNAMEN[m]);
    });
    if (verschoben.length === monate.length) meldungen.push(`die Beträge der Zeilen „${zielZ.name}“ und „${zielT.name}“ waren durchgehend vertauscht`);
    else if (verschoben.length) meldungen.push(`im ${verschoben.join(', ')} waren die Beträge zwischen Zins- und Tilgungszeile vertauscht`);
    if (meldungen.length) bericht.korrekturen.push(`Darlehen ${nr}: Zinsen sinken und Tilgung steigt bei einem Annuitätendarlehen von Monat zu Monat. Korrigiert: ${meldungen.join('; ')}. Bitte mit dem Kontoauszug prüfen.`);
  }
}

/**
 * Zellkommentare wie „1500 EUR Leihgabe Max Muster“ oder „700 EUR Renovierung Lohn Gartenstraße“:
 * Der genannte Teilbetrag wird als eigene Buchung beim richtigen Darlehensnehmer bzw. Bereich gebucht.
 */
export function korrigiereKommentare(zeilenInfo, { bloecke, zuordnung, daten, kostenarten, personen, buchungen, bericht }) {
  const allePersonen = [...daten.personen, ...personen];
  const stichworte = bloecke.map((b, i) => ({ bereichId: zuordnung[i], worte: b.titel.split(/\s+/).filter(w => w.length > 4 && !/^(haus|straße|strasse|privat)$/i.test(w)) }))
    .filter(x => x.bereichId && x.worte.length);
  const findeKa = (bereichId, gruppeId, name) => [...daten.kostenarten, ...kostenarten].find(k => k.bereichId === bereichId && k.gruppeId === gruppeId && k.name === name);
  for (const z of zeilenInfo) {
    for (const b of [...z.buchungen]) {
      if (!b.kommentar) continue;
      for (const zeile of b.kommentar.split(/\n/)) {
        const m = zeile.match(/^\s*(\d+(?:[.,]\d{1,2})?)\s*(?:EUR|€)\s+(.+?)\s*$/i);
        if (!m) continue;
        const cent = inCent(parseBetrag(m[1]));
        const text = m[2];
        // Betrag in derselben Zelle suchen: genau passende Einzelbuchung oder Teil einer Buchung
        const zelle = z.buchungen.filter(x => x.datum === b.datum);
        const passend = zelle.find(x => inCent(x.betrag) === cent);
        const quelleB = passend || (cent < inCent(b.betrag) ? b : null);
        if (!cent || !quelleB) continue;
        let ziel = null, beschreibung = '';
        const person = allePersonen.find(p => /leihgabe|darlehen|geliehen/i.test(text) && text.toLowerCase().includes(p.name.toLowerCase()));
        if (person) {
          const k = [...daten.kostenarten, ...kostenarten].find(k => k.gruppeId === 'darlehen_personen' && k.personId === person.id && k.bereichId === b.bereichId)
            || [...daten.kostenarten, ...kostenarten].find(k => k.gruppeId === 'darlehen_personen' && k.personId === person.id);
          if (k) { ziel = { k, personId: person.id }; beschreibung = `als Darlehen an ${person.name}`; }
        } else {
          const st = stichworte.find(x => x.bereichId !== b.bereichId && x.worte.some(w => text.toLowerCase().includes(w.toLowerCase().slice(0, 8))));
          if (st) {
            const name = text.split(/\s+/).filter(w => !st.worte.some(x => w.toLowerCase().startsWith(x.toLowerCase().slice(0, 8)))).join(' ') || 'Sonstiges';
            let k = findeKa(st.bereichId, 'reparaturen', name);
            if (!k) {
              k = neueKostenart({ name, bereichId: st.bereichId, gruppeId: 'reparaturen', sort: 9000, notiz: 'Aus Kommentar der alten Tabelle' });
              kostenarten.push(k);
            }
            ziel = { k, personId: null };
            beschreibung = `in ${st.bereichId === 'haus1' ? 'Haus 1' : st.bereichId === 'haus2' ? 'Haus 2' : st.bereichId} / ${name}`;
          }
        }
        if (!ziel) continue;
        const notiz = `Aus „${z.name}“ umgebucht: ${zeile.trim()}`;
        if (passend) {
          Object.assign(passend, { kostenartId: ziel.k.id, bereichId: ziel.k.bereichId, personId: ziel.personId, kommentar: notiz });
          z.buchungen = z.buchungen.filter(x => x !== passend);
        } else {
          b.betrag = (inCent(b.betrag) - cent) / 100;
          buchungen.push(neueBuchung({ datum: b.datum, bereichId: ziel.k.bereichId, kostenartId: ziel.k.id, personId: ziel.personId, betrag: cent / 100, status: b.status, kommentar: notiz, quelle: b.quelle }));
        }
        const rest = zelle.filter(x => x !== passend).reduce((t, x) => t + inCent(x.betrag), 0);
        bericht.korrekturen.push(`${z.name}, ${MONATSNAMEN[+b.datum.slice(5, 7) - 1]}: ${fmt(cent)} € laut Kommentar „${zeile.trim()}“ ${beschreibung} gebucht, ${fmt(rest)} € bleiben bei ${z.name}.`);
      }
    }
  }
}

/** Übernimmt das Ergebnis in die Daten. ersetzen=true entfernt frühere Buchungen derselben Quelle. */
export function uebernimm(daten, erg, { ersetzen = true, quelle, beschreibungen = {} } = {}) {
  if (ersetzen) daten.buchungen = daten.buchungen.filter(b => b.quelle !== quelle);
  daten.kostenarten.push(...erg.kostenarten);
  daten.mieter.push(...erg.mieter);
  daten.personen.push(...erg.personen);
  daten.buchungen.push(...erg.buchungen);
  for (const [id, text] of Object.entries(beschreibungen)) {
    const b = daten.bereiche.find(x => x.id === id);
    if (b && !b.beschreibung) b.beschreibung = text;
  }
}
