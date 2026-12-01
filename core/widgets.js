// Wiederverwendbare Eingabe-Bausteine für Buchungen (von Matrix und Journal genutzt).
import { h, optionen, bestaetige, meldung } from './ui.js';
import { betrag, parseBetrag, datum, parseDatum } from './format.js';
import { neueBuchung } from './model.js';

/** Auswahlliste der Kostenarten, gruppiert nach Bereich und Gruppe */
export function kostenartOptionen(store, { bereichId = null, wert = null, mitAusgeblendeten = false, leer = '– Kostenart wählen –' } = {}) {
  const liste = [];
  for (const b of store.bereicheSortiert()) {
    if (bereichId && b.id !== bereichId) continue;
    for (const g of store.gruppenSortiert()) {
      const ks = store.kostenartenVon(b.id, { mitAusgeblendeten: true })
        .filter(k => k.gruppeId === g.id && (mitAusgeblendeten || !k.ausgeblendet || k.id === wert));
      if (!ks.length) continue;
      liste.push({ gruppe: (bereichId ? '' : b.name + ' – ') + g.name, optionen: ks.map(k => ({ wert: k.id, text: k.name + (k.ausgeblendet ? ' (ausgeblendet)' : '') })) });
    }
  }
  return optionen(liste, wert, { leer });
}

export function kontoOptionen(store, wert) {
  const ks = store.daten.konten.filter(k => !k.aufgeloest || k.id === wert);
  return optionen(ks.map(k => ({ wert: k.id, text: k.name + (k.aufgeloest ? ' (aufgelöst)' : '') })), wert, { leer: '–' });
}

export function bereichOptionen(store, wert, leer) {
  return optionen(store.bereicheSortiert().map(b => ({ wert: b.id, text: b.name })), wert, leer !== undefined ? { leer } : {});
}

/** Ändert ein Feld einer Buchung über den Store (rückgängig machbar) */
export function aendereBuchung(store, id, felder, label) {
  store.aendere(label ?? 'Buchung geändert', d => {
    const b = d.buchungen.find(x => x.id === id);
    if (!b) return;
    const alteKa = felder.kostenartId && d.kostenarten.find(x => x.id === b.kostenartId);
    // Person/Mieter, die nur von der alten Kostenart kamen, nicht mitnehmen
    if (alteKa?.personId && b.personId === alteKa.personId && !('personId' in felder)) b.personId = null;
    if (alteKa?.mieterId && b.mieterId === alteKa.mieterId && !('mieterId' in felder)) b.mieterId = null;
    Object.assign(b, felder, { geaendertAm: new Date().toISOString() });
    if (felder.kostenartId) {
      const k = d.kostenarten.find(x => x.id === felder.kostenartId);
      if (k) { b.bereichId = k.bereichId; if (k.personId && !b.personId) b.personId = k.personId; if (k.mieterId && !b.mieterId) b.mieterId = k.mieterId; }
    }
  });
}

export function loescheBuchungen(store, ids, label) {
  const set = new Set(ids);
  store.aendere(label ?? (ids.length === 1 ? 'Buchung gelöscht' : `${ids.length} Buchungen gelöscht`), d => {
    for (const b of d.buchungen) {
      // Termine aus wiederkehrenden Vorlagen merken, damit sie nicht neu angelegt werden
      if (!set.has(b.id) || !b.vorlageId || !b.termin) continue;
      const v = (d.vorlagen || []).find(x => x.id === b.vorlageId);
      if (v && !v.ausgelassen.includes(b.termin)) v.ausgelassen.push(b.termin);
    }
    d.buchungen = d.buchungen.filter(b => !set.has(b.id));
  });
  meldung(ids.length === 1 ? 'Buchung gelöscht.' : `${ids.length} Buchungen gelöscht.`, { aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
}

export function legeBuchungAn(store, werte, label = 'Buchung angelegt') {
  const k = store.kostenart(werte.kostenartId);
  const b = neueBuchung({ ...werte, bereichId: k?.bereichId ?? werte.bereichId, personId: werte.personId ?? k?.personId ?? null, mieterId: werte.mieterId ?? k?.mieterId ?? null });
  store.aendere(label, d => { d.buchungen.push(b); });
  return b;
}

/** Eingabefeld für Beträge (deutsches Format, Summen wie 100+20 erlaubt) */
export function betragFeld(wert, onWert, attrs = {}) {
  const el = h('input.betrag', { type: 'text', inputmode: 'decimal', value: wert === null || wert === undefined ? '' : betrag(wert), autocomplete: 'off', ...attrs });
  el.addEventListener('focus', () => el.select());
  el.addEventListener('change', () => {
    const v = parseBetrag(el.value);
    if (v === null) { el.classList.add('ungueltig'); meldung('Ungültiger Betrag: ' + el.value, { art: 'fehler' }); return; }
    el.classList.remove('ungueltig');
    onWert(v);
  });
  return el;
}

export function datumFeld(iso, onWert, attrs = {}) {
  const el = h('input.datum', { type: 'date', value: iso || '', ...attrs });
  el.addEventListener('change', () => {
    const v = parseDatum(el.value);
    if (v) onWert(v);
  });
  return el;
}

export function statusKnopf(status, onWert, attrs = {}) {
  return h('button.status-knopf.' + status, {
    type: 'button', title: 'Klicken zum Umschalten', ...attrs,
    onclick: () => onWert(status === 'bezahlt' ? 'geplant' : 'bezahlt'),
  }, status === 'bezahlt' ? '✓ bezahlt' : '◷ geplant');
}

export async function frageLoeschen(anzahl) {
  return bestaetige(anzahl === 1 ? 'Diese Buchung löschen?' : `${anzahl} Buchungen löschen?`, { ja: 'Löschen', gefahr: true });
}

export { betrag, datum };
