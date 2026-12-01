// Modul: Jahreswechsel – Vorlagen fürs neue Jahr, offene Buchungen des alten Jahres, Mieter prüfen, Abschluss protokollieren.
import { anhaengen, h, optionen, meldung, bestaetige, auswahlHaken, alleKnoepfe } from '../../core/ui.js';
import { betrag, ausCent, datum, heuteIso, MONATE_KURZ } from '../../core/format.js';
import { jahreswechselPruefung, fuehreJahreswechselAus, centSumme } from './rechnen.js';

const RHYTHMUS = { monatlich: 'monatlich', quartalsweise: 'quartalsweise', halbjaehrlich: 'halbjährlich', jaehrlich: 'jährlich', frei: 'frei' };
const e = c => betrag(ausCent(c));
const zustand = { jahr: null, gewaehlt: new Set(), geplante: {} };

export function standardJahr(heute = heuteIso()) {
  const j = +heute.slice(0, 4), m = +heute.slice(5, 7);
  return m >= 10 ? j : j - 1;
}

function render(el, ctx, params) {
  const { store } = ctx;
  const jahr = +(params.jahr || standardJahr());
  const p = jahreswechselPruefung(store.daten, jahr);
  if (zustand.jahr !== jahr) Object.assign(zustand, { jahr, gewaehlt: new Set(p.vorschlaege.filter(v => v.gleichbleibend).map(v => v.kostenart.id)), geplante: {} });
  const jahre = [...new Set([...store.jahre(), new Date().getFullYear() - 1])].sort();
  const neu = () => ctx.app.zeigeSeite({ scrollBehalten: true });
  const mk = s => `${MONATE_KURZ[+s.slice(5) - 1]} ${s.slice(0, 4)}`;

  const ausfuehren = async () => {
    const gewaehlt = p.vorschlaege.filter(v => zustand.gewaehlt.has(v.kostenart.id)).map(v => v.kostenart.id);
    const zaehl = a => Object.values(zustand.geplante).filter(x => x === a).length;
    if (!await bestaetige(`Jahreswechsel ${jahr} → ${p.neu} ausführen? ${gewaehlt.length} neue Vorlagen, ${zaehl('verschieben')} Buchungen ins neue Jahr, ${zaehl('loeschen')} löschen. Danach werden die geplanten Zahlungen für ${p.neu} angelegt. Alles lässt sich mit „Rückgängig“ zurücknehmen.`, { ja: 'Ausführen' })) return;
    let ein;
    store.aendere(`Jahreswechsel ${jahr} → ${p.neu}`, d => { ein = fuehreJahreswechselAus(d, jahr, { vorschlaege: gewaehlt, geplante: zustand.geplante }); });
    zustand.jahr = null;
    meldung(`Jahreswechsel erledigt: ${ein.vorlagen} Vorlagen, ${ein.neueGeplante} geplante Zahlungen für ${p.neu} angelegt.`, { art: 'ok', dauer: 8000, aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
  };

  anhaengen(el,
    h('div.seitenkopf', h('h1', `Jahreswechsel ${jahr} → ${p.neu}`),
      h('div.aktionen', h('label.feld', h('span', 'altes Jahr'), h('select', { onchange: ev => ctx.navigiere('jahreswechsel', { jahr: ev.target.value }) }, optionen(jahre.map(j => ({ wert: j, text: j })), jahr))))),
    p.abschluss ? h('p.ok', `✓ Der Jahreswechsel wurde am ${datum(p.abschluss.am)} ausgeführt. Er kann jederzeit erneut ausgeführt werden (z. B. für spät gefundene Vorlagen); doppelte Buchungen entstehen dabei nicht.`)
      : h('p.hilfe', 'Einmal im Jahr, am besten Ende Dezember oder Anfang Januar. Das alte Jahr bleibt danach ganz normal bearbeitbar; der Abschluss hält nur die Ergebnisse und Kontostände zum 31.12. fest.'),

    h('section.karte', h('h2', `1. Wiederkehrende Zahlungen für ${p.neu}`),
      h('p.klein', `${store.daten.vorlagen.filter(v => v.aktiv).length} aktive Vorlagen. Daraus werden beim Ausführen die geplanten Zahlungen für ${p.neu} angelegt.`),
      p.vorschlaege.length ? [
        h('div.zeile', ...alleKnoepfe(zustand.gewaehlt, p.vorschlaege.map(x => x.kostenart.id), neu)),
        h('p.hilfe', 'Diese Kostenarten wurden regelmäßig gebucht, haben aber noch keine Vorlage. Angehakte werden als Vorlage übernommen. Vorausgewählt sind nur feste Beträge (z. B. Abschläge, Raten); schwankende wie Lebensmittel bei Bedarf selbst anhaken.'),
        h('table.einfach', h('thead', h('tr', h('th'), h('th', 'Kostenart'), h('th', 'Bereich'), h('th', 'Rhythmus'), h('th.zahl', 'Betrag'), h('th', 'ab'), h('th'))),
          h('tbody', p.vorschlaege.map(v => h('tr',
            h('td.sel', auswahlHaken(zustand.gewaehlt, p.vorschlaege.map(x => x.kostenart.id), p.vorschlaege.indexOf(v), neu)),
            h('td', v.kostenart.name), h('td.leise', store.bereich(v.kostenart.bereichId)?.name), h('td', RHYTHMUS[v.rhythmus]), h('td.zahl', betrag(v.betrag)), h('td', mk(v.start)), h('td.klein.leise', v.gleichbleibend ? 'fester Betrag' : 'Betrag schwankt')))))] : h('p.ok', '✓ Keine neuen Vorschläge.'),
      p.vorlagenEnden.length ? h('ul.hinweise', p.vorlagenEnden.map(v => h('li', `Vorlage ${store.kostenart(v.kostenartId)?.name || '?'} endet ${mk(v.ende)} – noch richtig?`))) : null,
      h('a', { href: '#/zahlungen?ansicht=vorlagen' }, 'Vorlagen bearbeiten →')),

    h('section.karte', h('h2', `2. Noch geplante Buchungen aus ${jahr}`),
      p.offeneGeplante.length ? [
        h('p.hilfe', `Zusammen ${e(centSumme(p.offeneGeplante))} €. Für jede Zeile wählen: so lassen (wird noch bezahlt), ins neue Jahr verschieben (auf Januar ${p.neu}) oder löschen (fällt weg).`),
        h('div.tabelle-scroll', h('table.einfach', h('thead', h('tr', h('th', 'Datum'), h('th', 'Bereich'), h('th', 'Kostenart'), h('th.zahl', 'Betrag'), h('th', 'Was tun?'))),
          h('tbody', p.offeneGeplante.map(b => h('tr', h('td', datum(b.datum)), h('td.leise', store.bereich(b.bereichId)?.name), h('td', store.kostenart(b.kostenartId)?.name), h('td.zahl', betrag(b.betrag)),
            h('td', h('select', { onchange: ev => { zustand.geplante[b.id] = ev.target.value; } }, optionen([{ wert: 'lassen', text: 'so lassen' }, { wert: 'verschieben', text: `→ Januar ${p.neu}` }, { wert: 'loeschen', text: 'löschen' }], zustand.geplante[b.id] || 'lassen')))))))),
        h('div.zeile', h('button.klein', { type: 'button', onclick: () => { for (const b of p.offeneGeplante) zustand.geplante[b.id] = 'loeschen'; ctx.app.zeigeSeite({ scrollBehalten: true }); } }, 'Alle löschen'),
          h('button.klein', { type: 'button', onclick: () => { zustand.geplante = {}; ctx.app.zeigeSeite({ scrollBehalten: true }); } }, 'Alle lassen'))]
        : h('p.ok', `✓ Keine offenen geplanten Buchungen mehr in ${jahr}.`)),

    h('section.karte', h('h2', '3. Mieter und Verträge'),
      (() => {
        const ohneSoll = p.mieter.filter(m => m.art === 'soll');
        const rest = p.mieter.filter(m => m.art !== 'soll');
        return p.mieter.length ? h('ul.hinweise',
          rest.map(m => h('li', h('strong', m.mieter.name), ` (${store.bereich(m.mieter.bereichId)?.name || ''}): ${m.text}`)),
          ohneSoll.length ? h('li', `${ohneSoll.length} Mieter ohne hinterlegte Sollmiete (${ohneSoll.map(m => m.mieter.name).join(', ')}). Mit Sollmiete zeigt die Mietampel fehlende Zahlungen an.`) : null) : h('p.ok', '✓ Nichts Besonderes.');
      })(),
      h('a', { href: '#/mieter' }, 'Mieter →')),

    p.bankOffen ? h('section.karte', h('h2', '4. Kontoauszüge'), h('p.gelb', `${p.bankOffen} Umsätze aus ${jahr} liegen noch in der Prüfliste.`), h('a', { href: '#/bank' }, 'Zur Prüfliste →')) : null,

    h('section.karte', h('button.primaer.gross', { type: 'button', onclick: ausfuehren }, `Jahreswechsel ${jahr} → ${p.neu} ausführen`),
      h('div.zeile', h('button', { type: 'button', onclick: () => ctx.drucke('jahresuebersicht', { stand: { jahr, modus: 'ist', jahre: store.jahre() } }) }, `🖨 Jahresübersicht ${jahr}`),
        h('a.knopf', { href: `#/auswertung?tab=steuer&jahr=${jahr}` }, `Steuerliste ${jahr} →`))),

    store.daten.jahresabschluesse.length ? h('section.karte', h('h2', 'Protokoll'),
      h('table.einfach', h('thead', h('tr', h('th', 'Jahr'), h('th', 'ausgeführt'), ...store.bereicheSortiert().map(b => h('th.zahl', 'Ergebnis ' + b.name)), h('th', 'Vorlagen / verschoben / gelöscht'))),
        h('tbody', [...store.daten.jahresabschluesse].reverse().map(a => h('tr', h('td', a.jahr), h('td', datum(a.am)),
          ...store.bereicheSortiert().map(b => h('td.zahl', e(a.ergebnisse?.[b.id]?.ergebnis || 0))), h('td.klein', `${a.vorlagen} / ${a.verschoben} / ${a.geloescht}`)))))) : null,
  );
}

export default {
  id: 'jahreswechsel',
  titel: 'Jahreswechsel',
  beschreibung: 'Vorlagen fürs neue Jahr, offene Buchungen des alten Jahres, Mieter prüfen, Abschluss mit Protokoll.',
  reihenfolge: 85,
  seiten: [{ pfad: 'jahreswechsel', titel: 'Jahreswechsel', symbol: '🎆', reihenfolge: 85, menue: 'mehr', render }],
  hinweise(ctx) {
    const heute = heuteIso();
    const m = +heute.slice(5, 7);
    if (m !== 12 && m !== 1) return [];
    const jahr = standardJahr(heute);
    if ((ctx.store.daten.jahresabschluesse || []).some(a => a.jahr === jahr)) return [];
    return [{ art: 'info', text: `Jahreswechsel ${jahr} → ${jahr + 1} vorbereiten`, link: `#/jahreswechsel?jahr=${jahr}` }];
  },
};
