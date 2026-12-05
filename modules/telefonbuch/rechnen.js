// Telefonbuch: Suche (ohne Oberfläche, testbar).

export const KATEGORIEN = ['Mieter', 'Handwerker', 'Hausmeister', 'Amt', 'Versorger', 'Versicherung', 'Bank', 'Privat'];

const norm = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const ziffern = s => String(s || '').replace(/\D/g, '').replace(/^49/, '0').replace(/^00/, '0');

/**
 * Kontakte suchen: jedes Wort muss in Name, Firma, Kategorie, Adresse, Notiz, E-Mail oder Mieter vorkommen;
 * Ziffernfolgen werden auch in Telefonnummern gesucht (Leerzeichen, Striche, +49 egal). Sortiert nach Name.
 */
export function sucheKontakte(daten, suche = '', kategorie = '') {
  const mieter = new Map((daten.mieter || []).map(m => [m.id, m]));
  const woerter = norm(suche).split(/\s+/).filter(Boolean);
  return (daten.kontakte || []).filter(k => {
    if (kategorie && k.kategorie !== kategorie) return false;
    if (!woerter.length) return true;
    const text = norm([k.name, k.firma, k.kategorie, k.adresse, k.notiz, k.email, mieter.get(k.mieterId)?.name, mieter.get(k.mieterId)?.einheit].join(' '));
    const nummern = [k.telefon, k.mobil, ...(k.weitere || [])].map(ziffern).join(' ');
    return woerter.every(w => text.includes(w) || (/\d/.test(w) && ziffern(w).length >= 3 && nummern.includes(ziffern(w))));
  }).sort((a, b) => norm(a.name || a.firma).localeCompare(norm(b.name || b.firma), 'de'));
}

/** tel:-Link aus einer Nummer */
export function telLink(nr) { return 'tel:' + String(nr || '').replace(/[^\d+]/g, ''); }

const nurZiffern = s => ziffern(s);
/** Alle Nummern eines Kontakts (Telefon, Mobil, weitere) */
export function nummernVon(k) { return [k.telefon, k.mobil, ...(k.weitere || [])].filter(Boolean); }
const istMobil = nr => /^01[5-7]/.test(nurZiffern(nr));

/**
 * Kontakte aus einer Tabelle (CSV mit Kopfzeile: Name;Firma;Kategorie;Telefon;Mobil;Weitere;E-Mail;Notiz;Adresse)
 * zusammenführen. Doppelte (gleicher Name oder gleiche Nummer) werden zusammengelegt, zusätzliche Nummern
 * kommen unter „weitere“. Ändert vorhandene (Array) und liefert { neu, ergaenzt, gleich }.
 */
export function fuegeKontakteEin(vorhandene, zeilen, neuerKontakt) {
  const kopf = (zeilen[0] || []).map(norm);
  const spalte = (...namen) => kopf.findIndex(k => namen.some(n => k.startsWith(n)));
  const ix = { name: spalte('name'), firma: spalte('firma'), kategorie: spalte('kategorie'), telefon: spalte('telefon', 'festnetz'), mobil: spalte('mobil', 'handy'),
    weitere: spalte('weitere'), email: spalte('e-mail', 'email', 'mail'), notiz: spalte('notiz', 'bemerkung'), adresse: spalte('adresse') };
  const erg = { neu: 0, ergaenzt: 0, gleich: 0 };
  for (const z of zeilen.slice(1)) {
    const w = f => (ix[f] >= 0 ? String(z[ix[f]] || '').trim() : '');
    const nummern = [w('telefon'), w('mobil'), ...w('weitere').split(/[,/]\s*(?=\+?\d)|\s+oder\s+|\|/)].map(s => s.trim()).filter(s => nurZiffern(s).length >= 5);
    if (!w('name') && !w('firma') && !nummern.length) continue;
    const ziff = new Set(nummern.map(nurZiffern));
    const name = norm(w('name') || w('firma'));
    let istNeu = false;
    let k = vorhandene.find(x => (name && norm(x.name || x.firma) === name) || nummernVon(x).some(n => ziff.has(nurZiffern(n))));
    if (!k) {
      k = neuerKontakt({ name: w('name'), firma: w('firma'), kategorie: w('kategorie'), email: w('email'), notiz: w('notiz'), adresse: w('adresse') });
      k.weitere = [];
      vorhandene.push(k); erg.neu++; istNeu = true;
    }
    let geaendert = false;
    for (const f of ['firma', 'kategorie', 'email', 'adresse']) if (w(f) && !k[f]) { k[f] = w(f); geaendert = true; }
    if (w('notiz') && !norm(k.notiz).includes(norm(w('notiz')))) { k.notiz = [k.notiz, w('notiz')].filter(Boolean).join('; '); geaendert = true; }
    const da = new Set(nummernVon(k).map(nurZiffern));
    for (const nr of nummern) {
      if (da.has(nurZiffern(nr))) continue;
      da.add(nurZiffern(nr));
      if (istMobil(nr) && !k.mobil) k.mobil = nr;
      else if (!istMobil(nr) && !k.telefon) k.telefon = nr;
      else k.weitere = [...(k.weitere || []), nr];
      geaendert = true;
    }
    if (!istNeu) { if (geaendert) erg.ergaenzt++; else erg.gleich++; }
  }
  return erg;
}
