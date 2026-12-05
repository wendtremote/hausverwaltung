// Modul: Monatsmatrix – Ansicht wie die gewohnte Kostentabelle.
import { anhaengen, h, optionen, kontextmenue, popover, schliessePopover, dialog, meldung } from '../../core/ui.js';
import { betrag, ausCent, MONATE, MONATE_KURZ, heuteIso, isoAus } from '../../core/format.js';
import { matrix, buchungenMitBeleg } from '../../core/calc.js';
import { verschiebeBuchungen } from '../../core/verschieben.js';
import { nachUmbuchung } from '../bankimport/lernen.js';
import { aendereBuchung, loescheBuchungen, legeBuchungAn, betragFeld, datumFeld, statusKnopf, kontoOptionen } from '../../core/widgets.js';

let laufend = (() => { try { return localStorage.getItem('hv.matrix.laufend') === '1'; } catch { return false; } })();
// Laufende Summe; Monate nach dem letzten Monat mit Werten bleiben leer (null)
const lauf = (werte, bis = werte.findLastIndex(c => c)) => { let x = 0; return werte.map((c, i) => (i > bis ? null : (x += c))); };
const zahlOderLeer = c => (c === null ? '' : betrag(ausCent(c)));
const ARTHINWEIS = { neutral: 'zählt nicht im Ergebnis', forderung: 'zählt nicht im Ergebnis – Forderung' };

function render(el, ctx, params) {
  const { store } = ctx;
  const bereiche = store.bereicheSortiert();
  const bereichId = params.bereich && store.bereich(params.bereich) ? params.bereich : bereiche[0]?.id;
  const jahr = +(params.jahr || new Date().getFullYear());
  const modus = params.modus === 'ist' ? 'ist' : 'prognose';
  const heute = heuteIso();
  const setze = p => { ctx.setzeParameter(p); ctx.app.zeigeSeite({ scrollBehalten: true }); };
  const m = matrix(store.daten, bereichId, jahr, { heute, modus });

  if (params.mieter || params.ka) setTimeout(() => {
    const z = document.querySelector('[data-mieter-ziel]');
    z?.scrollIntoView({ block: 'center' });
    const zelle = z?.querySelectorAll('td.zelle')[(+params.monat || 1) - 1];
    zelle?.classList.add('ziel'); zelle?.focus({ preventScroll: true });
    zelle?.scrollIntoView({ block: 'center', inline: 'center' });
  }, 60);
  anhaengen(el, 
    h('div.seitenkopf', h('h1', 'Monatsmatrix ', h('span.leise', jahr)),
      h('div.aktionen',
        h('button', { type: 'button', onclick: () => ctx.drucke('matrix', { bereichId, jahr, modus }) }, '🖨 Drucken'),
        h('button', { type: 'button', onclick: () => ctx.drucke('matrix', { alle: true, jahr, modus }) }, '🖨 Alle Bereiche'))),
    h('div.filterleiste',
      h('div.tabs', bereiche.map(b => h('button' + (b.id === bereichId ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ bereich: b.id }) }, b.name, b.beschreibung ? h('small', ' ' + b.beschreibung) : null))),
      h('label.feld', h('span', 'Jahr'), h('select', { onchange: e => setze({ jahr: e.target.value }) }, optionen(jahrAuswahl(store, jahr).map(j => ({ wert: j, text: j })), jahr))),
      h('label.feld', h('span', 'Werte'), h('select', { onchange: e => setze({ modus: e.target.value }) }, optionen([{ wert: 'prognose', text: 'Ist + geplant' }, { wert: 'ist', text: 'Nur Ist (bezahlt)' }], modus))),
      h('label.check', { title: 'Zeigt unter jeder Summe, wie viel seit Januar zusammengekommen ist' }, h('input', { type: 'checkbox', checked: laufend, onchange: e => { laufend = e.target.checked; try { localStorage.setItem('hv.matrix.laufend', laufend ? '1' : '0'); } catch { /* egal */ } ctx.app.zeigeSeite({ scrollBehalten: true }); } }), ' laufende Summen seit Januar'),
      h('div.legende', h('span.l-bezahlt', '1.234,00 bezahlt'), h('span.l-geplant', '1.234,00 geplant'), h('span.l-ueberfaellig', '1.234,00 überfällig'), h('span', '💬 Kommentar')),
    ),
    h('p.hilfe', 'Klick auf eine Zelle: Beträge ansehen, ändern oder neu eintragen. Rechtsklick: weitere Aktionen. „seit Januar“ = alle Monate bis einschließlich dieses Monats zusammengezählt (z. B. bei April: Januar + Februar + März + April). Rechts: Jahressumme und Durchschnitt je Monat.'),
    h('div.tabelle-scroll.matrix-scroll', tabelle(ctx, m, { bereichId, jahr, heute, interaktiv: true, mieterId: params.mieter || null, kostenartId: params.ka || null })),
  );
}

function jahrAuswahl(store, jahr) {
  const s = new Set(store.jahre()); s.add(jahr); s.add(jahr + 1);
  return [...s].sort();
}

/** Tabelle bauen – für Bildschirm (interaktiv) und Druck */
export function tabelle(ctx, m, { bereichId, jahr, heute, interaktiv, mieterId = null, kostenartId = null }) {
  const { store } = ctx;
  const kopf = h('tr', h('th.ka', 'Kostenart'), MONATE.map((mn, i) => h('th.zahl', { title: mn }, MONATE_KURZ[i])), h('th.zahl.summe', 'Summe'), h('th.zahl.schnitt', { title: 'Durchschnitt je Monat (Jahressumme ÷ Monate mit Werten)' }, 'Ø Monat'));
  const body = [];
  const schnitt = werte => { const n = werte.filter(c => c).length; return n ? Math.round(werte.reduce((a, b) => a + b, 0) / n) : 0; };
  const schnittZelle = werte => h('td.zahl.schnitt', schnitt(werte) ? betrag(ausCent(schnitt(werte))) : '');
  const zwischen = Array(12).fill(0);
  m.gruppen.forEach((g, gi) => {
    body.push(h('tr.gruppe', h('th', { colspan: 15 }, g.gruppe.name, ARTHINWEIS[g.gruppe.art] ? h('small', ` (${ARTHINWEIS[g.gruppe.art]})`) : null)));
    for (const z of g.zeilen) {
      if (!interaktiv && z.monate.every(c => !c.anzahl)) continue; // Druck: leere Zeilen weglassen
      const k = z.kostenart;
      const offen = interaktiv && (store.daten.aufgaben || []).find(a => a.kostenartId === k.id && !a.erledigt);
      const label = h('th.ka' + (k.ausgeblendet ? '.ausgeblendet' : ''), { title: [k.vertragsnummer && 'Vertrag: ' + k.vertragsnummer, k.notiz, offen && '⚑ ' + offen.text + (offen.frist ? ' (bis ' + offen.frist.split('-').reverse().join('.') + ')' : '')].filter(Boolean).join('\n') || null }, offen ? h('span.flagge', '⚑ ') : null,
        interaktiv && k.mieterId && store.mieter(k.mieterId) ? h('a.mieter-link', { href: `#/mieter?ansicht=konto&id=${k.mieterId}&jahr=${jahr}`, title: 'Mieterkonto öffnen' }, k.name) : k.name);
      if (interaktiv) label.addEventListener('contextmenu', ev => kontextmenue(ev, [
        ...(k.mieterId && store.mieter(k.mieterId) ? [{ text: 'Mieterkonto öffnen', fn: () => ctx.navigiere('mieter', { ansicht: 'konto', id: k.mieterId, jahr }) }] : []),
        { text: 'Kostenart bearbeiten', fn: () => ctx.navigiere('kostenarten', { bereich: k.bereichId, markiert: k.id }) },
        { text: 'Buchungen im Journal', fn: () => ctx.navigiere('journal', { jahr, kostenartId: k.id, bereichId: k.bereichId }) },
        ...(ctx.app.modulAktiv('offen') ? [{ text: 'Handlungsbedarf / offener Punkt …', fn: () => ctx.app.module.find(x => x.id === 'offen')?.aufgabeDialog(ctx, { kostenartId: k.id }) }] : []),
        { text: k.ausgeblendet ? 'Wieder einblenden' : 'Ausblenden', fn: () => store.aendere(k.ausgeblendet ? 'Kostenart eingeblendet' : 'Kostenart ausgeblendet', d => { const x = d.kostenarten.find(y => y.id === k.id); x.ausgeblendet = !x.ausgeblendet; }) },
      ]));
      const zellen = z.monate.map((c, mi) => zelle(ctx, c, { k, jahr, monat: mi + 1, heute, interaktiv }));
      const mark = (!!mieterId && k.mieterId === mieterId) || (!!kostenartId && k.id === kostenartId);
      body.push(h('tr.ka-zeile' + (mark ? '.markiert' : ''), mark ? { 'data-mieter-ziel': '1' } : {}, label, zellen, h('td.zahl.summe', betrag(ausCent(z.summe), { leerBeiNull: true })), schnittZelle(z.monate.map(c => c.cent))));
    }
    body.push(h('tr.summe.art-' + g.gruppe.art, h('th', g.gruppe.summenText || 'Summe ' + g.gruppe.name), g.summen.map(c => h('td.zahl', betrag(ausCent(c)))), h('td.zahl.summe', betrag(ausCent(g.summe))), schnittZelle(g.summen)));
    // Zwischensumme nach jedem Block: Einnahmen zusammen, dann je Kostenblock (Darlehen Zins + Tilgung = ein Block)
    if (g.gruppe.art === 'einnahme' || g.gruppe.art === 'ausgabe') {
      g.wirkung.forEach((c, i) => { zwischen[i] += c; });
      const naechste = m.gruppen[gi + 1];
      const darlehen = x => x?.gruppe.art === 'ausgabe' && x.gruppe.id.startsWith('darlehen_');
      const rest = m.gruppen.slice(gi + 1).some(x => x.gruppe.art === 'einnahme' || x.gruppe.art === 'ausgabe');
      let titel = null;
      if (g.gruppe.art === 'einnahme') {
        if (naechste?.gruppe.art !== 'einnahme' && m.gruppen.filter(x => x.gruppe.art === 'einnahme').length > 1) titel = '= Summe aller Einnahmen';
      } else if (!(darlehen(g) && darlehen(naechste))) {
        titel = rest ? `= Zwischensumme nach ${darlehen(g) ? 'Darlehen' : g.gruppe.name}` : '= Gewinn / Verlust';
      }
      if (titel) {
        const ges = zwischen.reduce((x, y) => x + y, 0);
        body.push(h('tr.zwischen' + (rest ? '' : '.letzte'), h('th', { title: 'Einnahmen minus alle Ausgaben bis zu dieser Zeile' }, titel),
          zwischen.map(c => h('td.zahl' + (c < 0 ? '.neg' : ''), betrag(ausCent(c)))), h('td.zahl.summe' + (ges < 0 ? '.neg' : ''), betrag(ausCent(ges))), h('td.schnitt')));
      }
    }
    if (laufend && g.summen.some(c => c)) body.push(h('tr.lauf', h('th', '… seit Januar'), lauf(g.summen).map(c => h('td.zahl' + (c < 0 ? '.neg' : ''), zahlOderLeer(c))), h('td.zahl.summe'), h('td.schnitt')));
  });
  const reihe = (titel, werte, gesamt, cls, { mitSchnitt = true, titelHinweis = null } = {}) => h('tr.' + cls, h('th', titelHinweis ? { title: titelHinweis } : null, titel), werte.map(c => h('td.zahl' + (c < 0 ? '.neg' : ''), zahlOderLeer(c))), h('td.zahl.summe' + (gesamt < 0 ? '.neg' : ''), gesamt === null ? '' : betrag(ausCent(gesamt))), mitSchnitt ? schnittZelle(werte) : h('td.schnitt'));
  body.push(
    h('tr.abstand', h('td', { colspan: 15 })),
    reihe('Einnahmen gesamt', m.einnahmen, m.summeEinnahmen, 'ergebnis-hilfe', { titelHinweis: 'Alle Einnahme-Gruppen (z. B. Miete, Nebenkosten, sonstige Einnahmen)' }),
    laufend ? reihe('… seit Januar', lauf(m.einnahmen), null, 'lauf', { mitSchnitt: false }) : null,
    reihe('Ausgaben gesamt', m.ausgaben, m.summeAusgaben, 'ergebnis-hilfe', { titelHinweis: 'Alle Ausgabe-Gruppen (Kosten, Darlehen Zins und Tilgung, Reparaturen). Umbuchungen und Privatentnahmen zählen nicht.' }),
    laufend ? reihe('… seit Januar', lauf(m.ausgaben), null, 'lauf', { mitSchnitt: false }) : null,
    m.verliehen?.some(c => c) ? reihe('davon verliehen (Darlehensnehmer, nicht im Ergebnis)', m.verliehen, m.summeVerliehen, 'ergebnis-hilfe') : null,
    reihe('Gewinn / Verlust im Monat', m.ergebnis, m.summeErgebnis, 'ergebnis', { titelHinweis: 'Einnahmen minus Ausgaben des Monats' }),
    reihe('Gewinn / Verlust seit Januar', lauf(m.ergebnis, Math.max(m.einnahmen.findLastIndex(c => c), m.ausgaben.findLastIndex(c => c))), m.summeErgebnis, 'ergebnis.kumuliert', { mitSchnitt: false, titelHinweis: 'Alle Monate bis einschließlich dieses Monats zusammengezählt. Der Wert im Dezember ist das Jahresergebnis.' }),
  );
  if (!m.gruppen.length) body.unshift(h('tr', h('td.leer', { colspan: 15 }, 'Noch keine Kostenarten in diesem Bereich. Legen Sie sie unter „Kostenarten“ an oder importieren Sie die alte Tabelle.')));
  return h('table.matrix', h('thead', kopf), h('tbody', body));
}

function zelle(ctx, c, { k, jahr, monat, heute, interaktiv }) {
  let cls = 'td.zahl.zelle';
  if (c.anzahl) {
    if (c.geplant && !c.bezahlt) cls += '.geplant';
    else if (c.geplant) cls += '.teils-geplant';
    if (c.ueberfaellig) cls += '.ueberfaellig';
  }
  const anzeige = c.anzahl ? betrag(ausCent(c.cent)) : '';
  const titel = c.buchungen.map(b => `${betrag(b.betrag)} ${b.status}${b.kommentar ? ' – ' + b.kommentar : ''}${b.bankText ? '\n   Bank: ' + b.bankText : ''}`).join('\n');
  const td = h(cls, { title: titel || null, tabindex: interaktiv ? 0 : null },
    c.anzahl > 1 ? h('span.anzahl', { title: `${c.anzahl} Buchungen` }, c.anzahl) : null,
    anzeige,
    c.kommentare ? h('span.komm', '💬') : null,
    c.buchungen.some(b => buchungenMitBeleg(ctx.store.daten).has(b.id)) ? h('span.komm', { title: 'Beleg vorhanden' }, '📎') : null,
  );
  if (!interaktiv) return td;
  const oeffne = () => zellEditor(ctx, td, { k, jahr, monat, heute });
  td.addEventListener('click', oeffne);
  td.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); oeffne(); } });
  td.addEventListener('contextmenu', ev => zellMenue(ctx, ev, c, { k, jahr, monat }));
  ziehenUndAblegen(ctx, td, c, { k, jahr, monat });
  return td;
}

// Drag & Drop: Buchung aus einem Feld in ein anderes ziehen (übernimmt Kostenart, Bereich, Monat; Betrag und Kommentar bleiben)
const ZIEH_TYP = 'application/x-hv-buchungen';
function ziehenUndAblegen(ctx, td, c, { k, jahr, monat }) {
  if (c.anzahl) {
    td.draggable = true;
    td.title = (td.title ? td.title + '\n' : '') + '↔ Ziehen, um in ein anderes Feld zu verschieben';
    td.addEventListener('dragstart', e => {
      schliessePopover();
      e.dataTransfer.setData(ZIEH_TYP, JSON.stringify(c.buchungen.map(b => b.id)));
      e.dataTransfer.effectAllowed = 'move';
      td.classList.add('gezogen');
    });
    td.addEventListener('dragend', () => { td.classList.remove('gezogen'); document.querySelectorAll('td.zelle.ablage').forEach(x => x.classList.remove('ablage')); });
  }
  td.addEventListener('dragover', e => { if (e.dataTransfer.types.includes(ZIEH_TYP)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; td.classList.add('ablage'); } });
  td.addEventListener('dragleave', () => td.classList.remove('ablage'));
  td.addEventListener('drop', async e => {
    td.classList.remove('ablage');
    let ids;
    try { ids = JSON.parse(e.dataTransfer.getData(ZIEH_TYP) || '[]'); } catch { return; }
    if (!ids.length) return;
    e.preventDefault();
    await verschiebeNach(ctx, ids, { k, jahr, monat });
  });
}

async function verschiebeNach(ctx, ids, { k, jahr, monat }) {
  const { store } = ctx;
  let bs = ids.map(id => store.daten.buchungen.find(b => b.id === id)).filter(Boolean);
  if (bs.every(b => b.kostenartId === k.id && b.datum.slice(0, 7) === `${jahr}-${String(monat).padStart(2, '0')}`)) return;
  if (bs.length > 1) {
    const haken = bs.map(() => h('input', { type: 'checkbox', checked: true }));
    const gewaehlt = await dialog({
      titel: 'Welche Buchungen verschieben?',
      inhalt: h('div.formular', h('p.hilfe', `Ziel: ${k.name} · ${MONATE[monat - 1]} ${jahr}`),
        bs.map((b, i) => h('label.check', haken[i], ` ${ctx.format.datum(b.datum)} · ${betrag(b.betrag)} €${b.kommentar ? ' – ' + b.kommentar : ''}`))),
      knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Verschieben', art: 'primaer', wert: () => bs.filter((_, i) => haken[i].checked) }],
    });
    if (!gewaehlt?.length) return;
    bs = gewaehlt;
  }
  const von = store.kostenart(bs[0].kostenartId);
  const vonMonat = Number(bs[0].datum.slice(5, 7));
  const beschreibung = bs.length === 1 ? `${betrag(bs[0].betrag)} €` : `${bs.length} Buchungen`;
  const label = `Buchung verschoben (${beschreibung}): ${von?.name || '?'} ${MONATE_KURZ[vonMonat - 1]} ${bs[0].datum.slice(0, 4)} → ${k.name} ${MONATE_KURZ[monat - 1]} ${jahr}`;
  const umgebucht = bs.some(b => b.kostenartId !== k.id);
  const n = store.aendere(label, d => verschiebeBuchungen(d, bs.map(b => b.id), { kostenartId: k.id, jahr, monat }));
  if (n) meldung(`${n === 1 ? 'Buchung' : n + ' Buchungen'} verschoben nach ${k.name}, ${MONATE[monat - 1]} ${jahr}. Rückgängig mit Strg+Z.`, { art: 'ok', dauer: 4000 });
  if (n && umgebucht) nachUmbuchung(store, bs.map(b => b.id));
}

function buchungenDerZelle(store, k, jahr, monat) {
  const p = `${jahr}-${String(monat).padStart(2, '0')}`;
  return store.daten.buchungen.filter(b => b.kostenartId === k.id && b.datum.startsWith(p)).sort((a, b) => a.datum.localeCompare(b.datum));
}

function zellEditor(ctx, anker, { k, jahr, monat, heute }) {
  const { store } = ctx;
  const inhalt = h('div.zell-editor');
  const zeichne = () => {
    inhalt.replaceChildren();
    const bs = buchungenDerZelle(store, k, jahr, monat);
    const standardDatum = isoAus(jahr, monat, 1);
    const standardStatus = standardDatum <= heute ? 'bezahlt' : 'geplant';
    inhalt.append(
      h('div.pop-kopf', h('strong', k.name), h('span', ` · ${MONATE[monat - 1]} ${jahr}`), h('button.symbol.schliessen', { type: 'button', title: 'Schließen (Esc)', onclick: () => schliessePopover() }, '×')),
      bs.length ? h('table.pop-tabelle', h('tbody', bs.map(b => h('tr' + (b.status === 'geplant' ? '.geplant' : ''),
        h('td', datumFeld(b.datum, v => { aendereBuchung(store, b.id, { datum: v }, 'Datum geändert'); zeichne(); })),
        h('td', betragFeld(b.betrag, v => { aendereBuchung(store, b.id, { betrag: v }, 'Betrag geändert'); zeichne(); }, { 'data-pf': 'b' })),
        h('td', statusKnopf(b.status, v => { aendereBuchung(store, b.id, { status: v }, v === 'bezahlt' ? 'Als bezahlt markiert' : 'Als geplant markiert'); zeichne(); })),
        h('td', h('select', { title: 'Konto', onchange: e => { aendereBuchung(store, b.id, { kontoId: e.target.value || null }, 'Konto geändert'); } }, kontoOptionen(store, b.kontoId))),
        h('td', h('input.kommentar', { type: 'text', placeholder: 'Kommentar', value: b.kommentar || '', onchange: e => { aendereBuchung(store, b.id, { kommentar: e.target.value }, 'Kommentar geändert'); } })),
        h('td', h('button.symbol.loeschen', { type: 'button', title: 'Löschen', onclick: () => { loescheBuchungen(store, [b.id]); zeichne(); } }, '🗑')),
      )))) : h('p.leise', 'Noch keine Buchung in diesem Monat.'),
    );
    const neuBetrag = betragFeld(null, () => {}, { placeholder: k.standardbetrag ? betrag(k.standardbetrag) : '0,00', 'data-pf': 'neu' });
    const neuStatus = h('select', optionen([{ wert: 'bezahlt', text: 'bezahlt' }, { wert: 'geplant', text: 'geplant' }], standardStatus));
    const neuKonto = h('select', { title: 'Konto' }, kontoOptionen(store, ''));
    const neuKomm = h('input.kommentar', { type: 'text', placeholder: 'Kommentar' });
    const add = () => {
      const roh = neuBetrag.value || (k.standardbetrag ? String(k.standardbetrag) : '');
      const v = ctx.format.parseBetrag(roh);
      if (v === null) return meldung('Bitte Betrag eingeben.', { art: 'fehler' });
      legeBuchungAn(store, { datum: standardDatum, kostenartId: k.id, betrag: v, status: neuStatus.value, kontoId: neuKonto.value || null, kommentar: neuKomm.value });
      zeichne();
      inhalt.querySelector('[data-pf="neu"]')?.focus();
    };
    for (const x of [neuBetrag, neuKomm]) x.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    inhalt.append(h('div.pop-neu', h('span', bs.length ? 'Weitere Buchung:' : 'Neue Buchung:'), neuBetrag, neuStatus, neuKonto, neuKomm, h('button.primaer', { type: 'button', onclick: add }, '+')));
    inhalt.append(h('div.pop-fuss', h('button.link', { type: 'button', onclick: () => { schliessePopover(); ctx.navigiere('journal', { jahr, monat, kostenartId: k.id, bereichId: k.bereichId }); } }, 'Im Journal öffnen')));
  };
  zeichne();
  popover(anker, inhalt);
  const bs = buchungenDerZelle(store, k, jahr, monat);
  const ziel = inhalt.querySelector(bs.length === 1 ? '[data-pf="b"]' : '[data-pf="neu"]');
  ziel?.focus();
  inhalt.addEventListener('keydown', e => { if (e.key === 'Escape') schliessePopover(); });
}

function zellMenue(ctx, ev, c, { k, jahr, monat }) {
  const { store } = ctx;
  const bs = buchungenDerZelle(store, k, jahr, monat);
  const ids = bs.map(b => b.id);
  const setzeStatus = s => store.aendere(s === 'bezahlt' ? 'Als bezahlt markiert' : 'Als geplant markiert', d => { for (const b of d.buchungen) if (ids.includes(b.id)) b.status = s; });
  kontextmenue(ev, [
    { text: '✓ Als bezahlt markieren', deaktiviert: !bs.some(b => b.status === 'geplant'), fn: () => setzeStatus('bezahlt') },
    { text: '◷ Als geplant markieren', deaktiviert: !bs.some(b => b.status === 'bezahlt'), fn: () => setzeStatus('geplant') },
    { text: '💬 Kommentar …', deaktiviert: !bs.length, fn: () => kommentarDialog(ctx, bs[0]) },
    { text: 'In Folgemonate kopieren (als geplant)', deaktiviert: !bs.length || monat === 12, fn: () => kopiereFolgemonate(ctx, k, jahr, monat, bs) },
    '-',
    { text: 'Im Journal zeigen', fn: () => ctx.navigiere('journal', { jahr, monat, kostenartId: k.id, bereichId: k.bereichId }) },
    { text: 'Zelle leeren', deaktiviert: !bs.length, fn: () => loescheBuchungen(ctx.store, ids, 'Zelle geleert') },
  ]);
}

async function kommentarDialog(ctx, b) {
  const t = h('textarea', { rows: 4 }, b.kommentar || '');
  const w = await dialog({ titel: 'Kommentar', inhalt: t, knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', wert: 'ok', art: 'primaer' }] });
  if (w === 'ok') aendereBuchung(ctx.store, b.id, { kommentar: t.value }, 'Kommentar geändert');
}

function kopiereFolgemonate(ctx, k, jahr, monat, bs) {
  const summe = bs.reduce((s, b) => s + Math.round(b.betrag * 100), 0) / 100;
  const vorhanden = new Set(ctx.store.daten.buchungen.filter(b => b.kostenartId === k.id && b.datum.startsWith(String(jahr))).map(b => +b.datum.slice(5, 7)));
  let n = 0;
  ctx.store.aendere(`${k.name}: in Folgemonate kopiert`, d => {
    for (let m = monat + 1; m <= 12; m++) {
      if (vorhanden.has(m)) continue;
      const nb = ctx.model.neueBuchung({ datum: isoAus(jahr, m, 1), bereichId: k.bereichId, kostenartId: k.id, betrag: summe, status: 'geplant', kontoId: bs[0].kontoId, mieterId: k.mieterId, personId: k.personId });
      d.buchungen.push(nb); n++;
    }
  });
  meldung(n ? `${n} geplante Buchung(en) angelegt (Monate mit vorhandenen Werten übersprungen).` : 'Alle Folgemonate haben schon Werte.', { aktion: n ? { text: 'Rückgängig', fn: () => ctx.store.rueckgaengig() } : undefined });
}

function druck(el, ctx, { bereichId, jahr, modus = 'prognose', alle = false }) {
  const { store } = ctx;
  const heute = heuteIso();
  const ids = alle ? store.bereicheSortiert().map(b => b.id) : [bereichId];
  ids.forEach((id, i) => {
    const b = store.bereich(id);
    const m = matrix(store.daten, id, jahr, { heute, modus });
    anhaengen(el, h('section.druck-block' + (i > 0 ? '.neue-seite' : ''),
      h('h2', `${b.name}${b.beschreibung ? ' – ' + b.beschreibung : ''} · ${jahr}`, h('small', (modus === 'ist' ? ' (nur bezahlt' : ' (Ist + geplant; geplant kursiv') + '; Zeilen ohne Beträge ausgelassen)')),
      tabelle(ctx, m, { bereichId: id, jahr, heute, interaktiv: false })));
  });
}

export default {
  id: 'matrix',
  titel: 'Monatsmatrix',
  beschreibung: 'Zeilen = Kostenarten, Spalten = Monate – wie die gewohnte Tabelle.',
  reihenfolge: 20,
  seiten: [{ pfad: 'matrix', titel: 'Monatsmatrix', symbol: '▦', reihenfolge: 20, render }],
  berichte: [{
    id: 'matrix', format: 'quer', render: druck,
    titel: (ctx, o) => o.alle ? `Monatsmatrix ${o.jahr} – alle Bereiche` : `Monatsmatrix ${o.jahr} – ${ctx.store.bereich(o.bereichId)?.name ?? ''}`,
  }],
};
