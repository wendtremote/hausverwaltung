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
    const nummern = [k.telefon, k.mobil].map(ziffern).join(' ');
    return woerter.every(w => text.includes(w) || (/\d/.test(w) && ziffern(w).length >= 3 && nummern.includes(ziffern(w))));
  }).sort((a, b) => norm(a.name || a.firma).localeCompare(norm(b.name || b.firma), 'de'));
}

/** tel:-Link aus einer Nummer */
export function telLink(nr) { return 'tel:' + String(nr || '').replace(/[^\d+]/g, ''); }
