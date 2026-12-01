// Schnellerfassung: zuschaltbarer Kasten über dem Journal, um viele Buchungen hintereinander von Hand zu erfassen.
// Reihenfolge: Datum → Betrag → Bereich → Kostenart (Suche beim Tippen) → Konto/bar → Status → Kommentar. Enter springt weiter.
import { h, optionen, meldung } from '../../core/ui.js';
import { betrag, heuteIso, parseBetrag, datum } from '../../core/format.js';
import { legeBuchungAn, kontoOptionen } from '../../core/widgets.js';
import { kostenartWahl, kostenartFuerEmpfaenger } from './schnell-logik.js';
export { kostenartWahl, kostenartFuerEmpfaenger };

const LS = 'hv.journal.schnell';
const zustand = { offen: lies(), datum: null, bereichId: null, kontoId: '', status: 'bezahlt', letzte: [] };
function lies() { try { return localStorage.getItem(LS) === '1'; } catch { return false; } }
function merke(v) { try { localStorage.setItem(LS, v ? '1' : '0'); } catch { /* egal */ } }

export function schnellerfassung(ctx) {
  const { store } = ctx;
  const bereiche = store.bereicheSortiert();
  if (!zustand.bereichId || !store.bereich(zustand.bereichId)) zustand.bereichId = bereiche[0]?.id;
  if (!zustand.datum) zustand.datum = heuteIso();
  const kopf = h('summary', '⚡ Schnellerfassung', h('small.leise', ' – viele Buchungen hintereinander, Enter springt ins nächste Feld'));
  const kasten = h('details.karte.schnell', { open: zustand.offen, ontoggle: e => { zustand.offen = e.target.open; merke(zustand.offen); } }, kopf);
  if (!zustand.offen) { kasten.addEventListener('toggle', () => { if (kasten.open) ctx.app.zeigeSeite({ scrollBehalten: true }); }, { once: true }); return kasten; }

  const wahl = kostenartWahl(store.daten, zustand.bereichId);
  const liste = h('datalist#schnell-ka', wahl.map(w => h('option', { value: w.text })));
  const fDatum = h('input.datum', { type: 'date', value: zustand.datum, 'data-fokus': 'schnell:datum', onchange: e => { zustand.datum = e.target.value; } });
  const fBetrag = h('input.betrag', { type: 'text', inputmode: 'decimal', placeholder: '0,00', 'data-fokus': 'schnell:betrag' });
  const fBereich = h('select', { onchange: e => { zustand.bereichId = e.target.value; ctx.app.zeigeSeite({ scrollBehalten: true }); setTimeout(() => document.querySelector('[data-fokus="schnell:ka"]')?.focus(), 40); } },
    optionen(bereiche.map(b => ({ wert: b.id, text: b.name })), zustand.bereichId));
  const fKa = h('input.schnell-ka', { type: 'text', list: 'schnell-ka', placeholder: 'Kostenart tippen …', 'data-fokus': 'schnell:ka', autocomplete: 'off' });
  const fKonto = h('select', { onchange: e => { zustand.kontoId = e.target.value; } }, kontoOptionen(store, zustand.kontoId));
  const fStatus = h('select', { onchange: e => { zustand.status = e.target.value; } }, optionen([{ wert: 'bezahlt', text: 'bezahlt' }, { wert: 'geplant', text: 'geplant' }], zustand.status));
  const fKomm = h('input.kommentar', { type: 'text', placeholder: 'Kommentar / Empfänger' });
  const hinweis = h('span.klein.leise');
  const kostenartId = () => {
    const t = fKa.value.trim().toLowerCase();
    if (!t) return null;
    return (wahl.find(w => w.text.toLowerCase() === t) || wahl.find(w => w.text.toLowerCase().startsWith(t)) || (wahl.filter(w => w.text.toLowerCase().includes(t)).length === 1 ? wahl.find(w => w.text.toLowerCase().includes(t)) : null))?.id || null;
  };
  fKa.addEventListener('input', () => { const id = kostenartId(); hinweis.textContent = fKa.value && !id ? 'keine eindeutige Kostenart' : ''; });
  // Vorschlag: gleiche Kostenart wie beim letzten Mal für diesen Empfänger
  fKomm.addEventListener('change', () => {
    if (fKa.value) return;
    const id = kostenartFuerEmpfaenger(store.daten, zustand.bereichId, fKomm.value);
    const w = id && wahl.find(x => x.id === id);
    if (w) { fKa.value = w.text; hinweis.textContent = 'Kostenart wie beim letzten Mal vorgeschlagen'; }
  });
  const speichern = () => {
    const v = parseBetrag(fBetrag.value);
    const id = kostenartId();
    if (!fDatum.value) return meldung('Bitte ein Datum eingeben.', { art: 'fehler' });
    if (v === null) { fBetrag.focus(); return meldung('Bitte einen gültigen Betrag eingeben.', { art: 'fehler' }); }
    if (!id) { fKa.focus(); return meldung('Bitte eine Kostenart aus der Liste wählen.', { art: 'fehler' }); }
    Object.assign(zustand, { datum: fDatum.value, kontoId: fKonto.value, status: fStatus.value });
    const b = legeBuchungAn(store, { datum: fDatum.value, kostenartId: id, betrag: v, kontoId: fKonto.value || null, status: fStatus.value, kommentar: fKomm.value.trim() }, 'Schnellerfassung');
    zustand.letzte = [{ id: b.id, text: `${datum(b.datum)} · ${store.kostenart(id)?.name} · ${betrag(v)} €` }, ...zustand.letzte].slice(0, 5);
    meldung('Gespeichert. Nächste Buchung …', { art: 'ok', dauer: 1800 });
    setTimeout(() => document.querySelector('[data-fokus="schnell:betrag"]')?.focus(), 40);
  };
  const reihe = [fDatum, fBetrag, fBereich, fKa, fKonto, fStatus, fKomm];
  reihe.forEach((f, i) => f.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (f === fKomm || (e.ctrlKey || e.metaKey)) return speichern();
    reihe[i + 1]?.focus();
  }));
  const feld = (titel, el) => h('label.feld', h('span', titel), el);
  kasten.append(
    h('div.schnell-felder', feld('Datum', fDatum), feld('Betrag', fBetrag), feld('Bereich', fBereich), feld('Kostenart', fKa), feld('Konto / bar', fKonto), feld('Status', fStatus), feld('Kommentar', fKomm),
      h('button.primaer', { type: 'button', onclick: speichern }, '✓ Speichern')),
    liste, hinweis,
    zustand.letzte.length ? h('div.schnell-letzte.klein.leise', 'Zuletzt erfasst: ', zustand.letzte.map(x => h('span', x.text)).reduce((a, x) => [...a, a.length ? ' · ' : '', x], [])) : null,
  );
  return kasten;
}
