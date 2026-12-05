// Modul: Mieter und Mietampel – Sollmiete, Teil- und Barzahlungen, Mieterkonto.
import { anhaengen, h, optionen, meldung, popover, schliessePopover, bestaetige, dialog } from '../../core/ui.js';
import { betrag, ausCent, datum, MONATE, MONATE_KURZ, heuteIso, parseBetrag, isoAus } from '../../core/format.js';
import { neuerMieter, neueKostenart } from '../../core/model.js';
import { legeBuchungAn, betragFeld, kontoOptionen, loescheBuchungen } from '../../core/widgets.js';
import { mietampel, mieterkonto, sollImMonat, sollVorschlag, mietHinweise, mietKostenart, imVertrag, teileMietzahlungen, mieterwechsel } from './rechnen.js';

const STATUS_TEXT = { gruen: 'voll bezahlt', gelb: 'Teilzahlung', rot: 'nichts eingegangen', offen: 'noch nicht fällig', keinVertrag: 'kein Vertrag', keinSoll: 'Soll fehlt', leerstand: 'Leerstand' };

function render(el, ctx, params) {
  const { store } = ctx;
  const ansicht = params.ansicht === 'verwalten' ? 'verwalten' : params.ansicht === 'konto' && store.mieter(params.id) ? 'konto' : 'ampel';
  const setze = p => { ctx.setzeParameter(p); ctx.app.zeigeSeite({ scrollBehalten: true }); };
  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Mieter'),
      h('div.aktionen', h('div.tabs',
        h('button' + (ansicht === 'ampel' ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ ansicht: '' }) }, 'Mietampel'),
        h('button' + (ansicht === 'verwalten' ? '.aktiv' : ''), { type: 'button', onclick: () => setze({ ansicht: 'verwalten', id: '' }) }, 'Mieter & Verträge'),
        ansicht === 'konto' ? h('button.aktiv', { type: 'button' }, 'Mieterkonto') : null))),
  );
  if (ansicht === 'konto') kontoSeite(el, ctx, params);
  else if (ansicht === 'verwalten') verwalten(el, ctx, params); else ampelSeite(el, ctx, params);
}

// ---------------- Mietampel ----------------
function ampelSeite(el, ctx, params) {
  const { store } = ctx;
  const jahr = +(params.jahr || new Date().getFullYear());
  const heute = heuteIso();
  const setze = p => { ctx.setzeParameter(p); ctx.app.zeigeSeite({ scrollBehalten: true }); };
  const ohneSoll = store.daten.mieter.filter(m => imVertrag(m, heute.slice(0, 7)) && sollImMonat(m, heute.slice(0, 7)) === null);
  const jahre = [...new Set([...store.jahre(), jahr])].sort();
  anhaengen(el,
    h('div.filterleiste',
      h('label.feld', h('span', 'Jahr'), h('select', { onchange: e => setze({ jahr: e.target.value }) }, optionen(jahre.map(j => ({ wert: j, text: j })), jahr))),
      h('div.legende', h('span.l-ampel.gruen', 'voll bezahlt'), h('span.l-ampel.gelb', 'Teilzahlung (Rest)'), h('span.l-ampel.rot', 'nichts eingegangen'), h('span.l-ampel.offen', 'noch nicht fällig'), h('span.l-ampel.leerstand', 'Leerstand')),
      h('button', { type: 'button', onclick: () => ctx.drucke('mietampel', { jahr }) }, '🖨 Mietampel drucken'),
    ),
    ohneSoll.length ? h('div.banner.warn', `Für ${ohneSoll.length} Mieter ist noch keine Sollmiete hinterlegt. `,
      h('button.primaer.klein', { type: 'button', onclick: () => sollAusZahlungen(ctx, ohneSoll) }, 'Soll aus bisherigen Zahlungen übernehmen'),
      h('button.link', { type: 'button', onclick: () => setze({ ansicht: 'verwalten' }) }, 'selbst eintragen')) : null,
    h('p.hilfe', 'Klick auf einen Monat: Zahlungen ansehen oder eine Zahlung (auch bar oder in Teilen) erfassen.'),
  );
  for (const b of store.bereicheSortiert()) {
    const ms = store.daten.mieter.filter(m => m.bereichId === b.id);
    if (!ms.length) continue;
    anhaengen(el, h('section.karte', h('h2', b.name, b.beschreibung ? h('small.leise', ' · ' + b.beschreibung) : null),
      h('div.tabelle-scroll', ampelTabelle(ctx, ms, jahr, heute, true))));
  }
  if (!store.daten.mieter.length) anhaengen(el, h('p.leer', 'Noch keine Mieter. Unter „Mieter & Verträge“ anlegen oder die alte Tabelle importieren.'));
}

export function ampelTabelle(ctx, mieterListe, jahr, heute, interaktiv) {
  const kopf = h('tr', h('th', 'Mieter'), h('th.zahl', 'Soll/Monat'), MONATE_KURZ.map((m, i) => h('th.mitte', { title: MONATE[i] }, m)), h('th.zahl', 'Saldo'));
  const zeilen = mieterListe.map(m => {
    const am = mietampel(ctx.store.daten, m, jahr, { heute });
    const konto = mieterkonto(ctx.store.daten, m, { heute });
    const sollAkt = sollImMonat(m, (jahr === +heute.slice(0, 4) ? heute.slice(0, 7) : `${jahr}-12`));
    return h('tr',
      h('th', interaktiv ? h('a', { href: `#/mieter?ansicht=konto&id=${m.id}&jahr=${jahr}`, title: 'Mieterkonto öffnen' }, m.name) : m.name, m.einheit ? h('small.leise', ' ' + m.einheit) : null),
      h('td.zahl', sollAkt === null ? h('span.leise', '–') : betrag(ausCent(sollAkt))),
      am.map(z => {
        const td = h('td.ampel-zelle.' + z.status, { title: `${MONATE[+z.monat.slice(5) - 1]}: ${STATUS_TEXT[z.status]}${z.soll ? `\nSoll ${betrag(ausCent(z.soll))}` : ''}\nGezahlt ${betrag(ausCent(z.ist))}${z.ausGuthaben ? `\nAus Guthaben ${betrag(ausCent(z.ausGuthaben))}` : ''}${z.guthaben ? `\nGuthaben danach ${betrag(ausCent(z.guthaben))}` : ''}${z.zahlungen.length ? '\n' + z.zahlungen.map(b => `${datum(b.datum)} ${betrag(b.betrag)} ${b.kontoId === 'kasse' ? '(bar)' : ''}`).join('\n') : ''}`, tabindex: interaktiv ? 0 : null },
          z.status === 'gelb' ? h('span', '−' + betrag(ausCent(z.rest))) : z.status === 'gruen' && z.ueber ? h('span', '+' + betrag(ausCent(z.ueber))) : z.status === 'gruen' && z.ausGuthaben ? h('span', { title: 'aus Guthaben' }, '✓ G') : z.status === 'gruen' ? '✓' : z.status === 'rot' ? '✗' : z.status === 'leerstand' ? 'L' : z.status === 'keinSoll' && z.ist ? betrag(ausCent(z.ist)) : '');
        if (interaktiv) td.addEventListener('click', () => zahlungsEditor(ctx, td, m, z.monat));
        return td;
      }),
      h('td.zahl' + (konto.saldo < 0 ? '.neg' : konto.saldo > 0 ? '.pos' : ''), { title: 'Laufender Saldo seit Vertragsbeginn bzw. erster Zahlung: negativ = Rückstand, positiv = Guthaben' },
        interaktiv ? h('a', { href: '#', onclick: e => { e.preventDefault(); ctx.drucke('mieterkonto', { mieterId: m.id }); } , title: 'Mieterkonto drucken' }, betrag(ausCent(konto.saldo))) : betrag(ausCent(konto.saldo))),
    );
  });
  return h('table.mietampel', h('thead', kopf), h('tbody', zeilen));
}

function zahlungsEditor(ctx, anker, mieter, monat) {
  const { store } = ctx;
  const inhalt = h('div.zell-editor');
  const zeichne = () => {
    inhalt.replaceChildren();
    const [j, mo] = monat.split('-').map(Number);
    const z = mietampel(store.daten, mieter, j)[mo - 1];
    const ka = mietKostenart(store.daten, mieter);
    const heute = heuteIso();
    const standardDatum = heute.startsWith(monat) ? heute : isoAus(j, mo, 1);
    const neuBetrag = betragFeld(z.rest ? ausCent(z.rest) : (z.soll ? null : null), () => {}, { 'data-pf': 'neu', placeholder: '0,00' });
    const neuDatum = h('input.datum', { type: 'date', value: standardDatum });
    const neuKonto = h('select', kontoOptionen(store, z.zahlungen.at(-1)?.kontoId || ''));
    const neuKomm = h('input.kommentar', { type: 'text', placeholder: 'Kommentar' });
    const add = () => {
      const v = parseBetrag(neuBetrag.value);
      if (v === null) return meldung('Bitte Betrag eingeben.', { art: 'fehler' });
      const k = ka || legeMietKostenartAn(store, mieter);
      legeBuchungAn(store, { datum: neuDatum.value || standardDatum, kostenartId: k.id, mieterId: mieter.id, betrag: v, kontoId: neuKonto.value || null, status: 'bezahlt', kommentar: neuKomm.value }, `Mietzahlung ${mieter.name}`);
      zeichne();
    };
    neuBetrag.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    anhaengen(inhalt,
      h('div.pop-kopf', h('strong', mieter.name), h('span', ` · ${MONATE[mo - 1]} ${j}`), h('button.symbol.schliessen', { type: 'button', onclick: () => schliessePopover() }, '×')),
      h('p', 'Soll: ', h('strong', z.soll === null ? 'nicht hinterlegt' : betrag(ausCent(z.soll)) + ' €'), ' · Gezahlt: ', h('strong', betrag(ausCent(z.ist)) + ' €'),
        z.rest ? [' · Rest: ', h('strong.rot', betrag(ausCent(z.rest)) + ' €')] : null),
      z.zahlungen.length ? h('table.pop-tabelle', h('tbody', z.zahlungen.map(b => h('tr',
        h('td', datum(b.datum)), h('td.zahl', betrag(b.betrag)), h('td', store.konto(b.kontoId)?.name ?? '–'), h('td.leise', b.kommentar),
        h('td', h('button.symbol.loeschen', { type: 'button', title: 'Löschen', onclick: () => { loescheBuchungen(store, [b.id]); zeichne(); } }, '🗑')))))) : h('p.leise', 'Keine Zahlung in diesem Monat.'),
      h('div.pop-neu', h('span', 'Zahlung erfassen:'), neuDatum, neuBetrag, neuKonto, neuKomm, h('button.primaer', { type: 'button', onclick: add }, '+')),
      h('p.hilfe', 'Tipp: Bar/Kasse wählen für Barzahlungen. Mehrere Teilzahlungen einfach nacheinander erfassen.'),
    );
  };
  zeichne();
  popover(anker, inhalt);
  inhalt.querySelector('[data-pf="neu"]')?.focus();
  inhalt.addEventListener('keydown', e => { if (e.key === 'Escape') schliessePopover(); });
}

function legeMietKostenartAn(store, mieter) {
  const k = neueKostenart({ name: mieter.name, bereichId: mieter.bereichId, gruppeId: 'miete', mieterId: mieter.id, sort: 5 });
  store.aendere('Mietzeile angelegt', d => { d.kostenarten.push(k); });
  return k;
}

function sollAusZahlungen(ctx, liste) {
  const { store } = ctx;
  let n = 0;
  store.aendere('Sollmiete aus Zahlungen übernommen', d => {
    for (const m of liste) {
      const v = sollVorschlag(d, m);
      if (v === null) continue;
      const x = d.mieter.find(y => y.id === m.id);
      x.sollmiete = v; n++;
    }
  });
  meldung(n ? `Für ${n} Mieter wurde die Sollmiete aus den letzten Zahlungen übernommen. Bitte unter „Mieter & Verträge“ prüfen.` : 'Keine Zahlungen gefunden, aus denen sich ein Soll ableiten lässt.', { dauer: 7000, aktion: n ? { text: 'Rückgängig', fn: () => store.rueckgaengig() } : undefined });
}

// ---------------- Mieterkonto (alle Infos zu einem Mieter) ----------------
function kontoSeite(el, ctx, params) {
  const { store } = ctx;
  const m = store.mieter(params.id);
  const heute = heuteIso();
  const jahr = +(params.jahr || heute.slice(0, 4));
  const setze = p => { ctx.setzeParameter(p); ctx.app.zeigeSeite({ scrollBehalten: true }); };
  const konto = mieterkonto(store.daten, m, { heute });
  const sollJetzt = sollImMonat(m, heute.slice(0, 7));
  const b = store.bereich(m.bereichId);
  const vor = m.vorgaengerId && store.mieter(m.vorgaengerId), nach = m.nachfolgerId && store.mieter(m.nachfolgerId);
  const kontakte = (store.daten.kontakte || []).filter(k => k.mieterId === m.id);
  const zeile = (titel, ...inhalt) => h('tr', h('th', titel), h('td', ...inhalt));
  const jahre = [...new Set([...store.jahre(), jahr])].sort();
  const andere = store.daten.mieter.filter(x => x.bereichId === m.bereichId);
  // Kontoauszug neueste zuerst, im gewählten Jahr
  const zeilen = konto.zeilen.filter(z => z.monat.startsWith(String(jahr))).reverse();
  const zahlungen = konto.zeilen.flatMap(z => z.zahlungen).filter(x => x.datum.startsWith(String(jahr))).reverse();
  anhaengen(el,
    h('div.filterleiste',
      h('label.feld', h('span', 'Mieter'), h('select', { onchange: e => setze({ id: e.target.value }) }, optionen(andere.map(x => ({ wert: x.id, text: x.name + (x.einheit ? ' · ' + x.einheit : '') })), m.id))),
      h('label.feld', h('span', 'Jahr'), h('select', { onchange: e => setze({ jahr: e.target.value }) }, optionen(jahre.map(j => ({ wert: j, text: j })), jahr))),
      h('div.aktionen',
        h('button', { type: 'button', onclick: () => ctx.navigiere('mieter', { ansicht: 'verwalten', markiert: m.id }) }, '✎ Vertrag bearbeiten'),
        h('button', { type: 'button', onclick: () => ctx.navigiere('matrix', { bereich: m.bereichId, jahr, mieter: m.id }) }, '▦ In der Matrix'),
        h('button', { type: 'button', onclick: () => ctx.navigiere('journal', { jahr: 'alle', mieterId: m.id }) }, '📒 Journal'),
        h('button', { type: 'button', onclick: () => ctx.drucke('mieterkonto', { mieterId: m.id }) }, '🖨 Drucken'))),
    h('div.konto-raster',
      h('section.karte', h('h2', m.name, m.einheit ? h('small.leise', ' · ' + m.einheit) : null),
        h('table.einfach.kopfdaten', h('tbody',
          zeile('Objekt', [b?.name, b?.beschreibung].filter(Boolean).join(' · ')),
          zeile('Mietvertrag', m.von ? `seit ${datum(m.von)}` : 'Beginn nicht hinterlegt', m.bis ? ` bis ${datum(m.bis)}` : ''),
          zeile('Soll aktuell', sollJetzt === null ? h('span.gelb', 'nicht hinterlegt') : `${betrag(ausCent(sollJetzt))} € monatlich`,
            m.nebenkosten != null ? h('span.leise', ` (kalt ${betrag(m.sollmiete || 0)} + NK ${betrag(m.nebenkosten)})`) : null),
          (m.erhoehungen || []).length ? zeile('Mieterhöhungen', m.erhoehungen.map(e => `ab ${datum(e.ab)}: ${e.sollmiete != null ? betrag(e.sollmiete) : '–'}${e.nebenkosten != null ? ' + NK ' + betrag(e.nebenkosten) : ''}`).join(' · ')) : null,
          (m.leerstand || []).length ? zeile('Leerstand', m.leerstand.map(l => `${l.von.split('-').reverse().join('/')}–${(l.bis || l.von).split('-').reverse().join('/')}`).join(', ')) : null,
          vor ? zeile('Vormieter', h('a', { href: `#/mieter?ansicht=konto&id=${vor.id}` }, vor.name)) : null,
          nach ? zeile('Nachfolger', h('a', { href: `#/mieter?ansicht=konto&id=${nach.id}` }, nach.name), nach.von ? ` ab ${datum(nach.von)}` : '') : null,
          kontakte.map(k => zeile('Kontakt', [k.telefon && h('a', { href: 'tel:' + k.telefon.replace(/[^\d+]/g, '') }, '📞 ' + k.telefon), k.mobil && h('a', { href: 'tel:' + k.mobil.replace(/[^\d+]/g, '') }, ' 📱 ' + k.mobil), k.email && h('a', { href: 'mailto:' + k.email }, ' ✉ ' + k.email)].filter(Boolean), !k.telefon && !k.mobil && !k.email ? h('a', { href: '#/telefonbuch' }, 'im Telefonbuch ergänzen') : null)),
          m.notiz ? zeile('Notiz', m.notiz) : null))),
      h('section.karte.saldo-karte', h('h2', 'Saldo'),
        h('div.gross-zahl' + (konto.saldo < 0 ? '.neg' : konto.saldo > 0 ? '.pos' : ''), betrag(ausCent(konto.saldo)) + ' €'),
        h('p', konto.saldo < 0 ? 'Rückstand' : konto.saldo > 0 ? 'Guthaben' : 'Ausgeglichen'),
        h('p.hilfe', 'Summe der Zahlungen minus Soll seit Vertragsbeginn bzw. erster Zahlung, bis heute.'))),
    h('section.karte', h('h2', `Mietampel ${jahr}`), h('p.hilfe', 'Klick auf einen Monat: Zahlungen ansehen oder erfassen.'), h('div.tabelle-scroll', ampelTabelle(ctx, [m], jahr, heute, true))),
    h('section.karte', h('h2', `Kontoauszug ${jahr}`),
      zeilen.length ? h('div.tabelle-scroll', h('table.einfach', h('thead', h('tr', h('th', 'Monat'), h('th.zahl', 'Soll'), h('th', 'Zahlungen'), h('th.zahl', 'Gezahlt'), h('th.zahl', 'Saldo'))),
        h('tbody', zeilen.map(z => h('tr', h('td', `${MONATE[+z.monat.slice(5) - 1]} ${z.monat.slice(0, 4)}`), h('td.zahl', betrag(ausCent(z.soll))),
          h('td.klein', z.zahlungen.map(x => `${datum(x.datum)}: ${betrag(x.betrag)}${x.kontoId === 'kasse' ? ' bar' : ''}`).join(', ')),
          h('td.zahl', betrag(ausCent(z.ist))), h('td.zahl' + (z.saldo < 0 ? '.neg' : z.saldo > 0 ? '.pos' : ''), betrag(ausCent(z.saldo)))))))) : h('p.leise', 'Keine Monate in diesem Jahr (vor Vertragsbeginn oder nach Ende).')),
    h('section.karte', h('h2', `Zahlungen ${jahr} (${zahlungen.length})`),
      zahlungen.length ? h('div.tabelle-scroll', h('table.einfach', h('thead', h('tr', h('th', 'Datum'), h('th', 'Konto'), h('th', 'Text'), h('th.zahl', 'Betrag'))),
        h('tbody', zahlungen.map(x => h('tr', h('td', datum(x.datum)), h('td', store.konto(x.kontoId)?.name || '–'), h('td.klein', x.kommentar || x.bankText || ''), h('td.zahl.pos', betrag(x.betrag))))))) : h('p.leise', 'Keine Zahlungen in diesem Jahr.')),
  );
}

// ---------------- Verwaltung ----------------
function verwalten(el, ctx, params) {
  const { store } = ctx;
  const aendere = (id, felder, label = 'Mieter geändert') => store.aendere(label, d => Object.assign(d.mieter.find(m => m.id === id), felder));
  const geldFeld = (wert, fn, attrs = {}) => h('input.betrag', { type: 'text', value: wert === null || wert === undefined ? '' : betrag(wert), placeholder: '–', ...attrs, onchange: e => {
    const t = e.target.value.trim(); const v = t ? parseBetrag(t) : null;
    if (t && v === null) return meldung('Ungültiger Betrag', { art: 'fehler' });
    fn(v);
  } });
  for (const b of store.bereicheSortiert()) {
    const ms = store.daten.mieter.filter(m => m.bereichId === b.id);
    const karte = h('section.karte',
      h('div.ka-kopf', h('h2', b.name), h('button.klein', { type: 'button', onclick: () => neu(store, b.id) }, '+ Neuer Mieter')));
    if (!ms.length) anhaengen(karte, h('p.leise', 'Keine Mieter in diesem Bereich.'));
    for (const m of ms) {
      const vorschlag = sollVorschlag(store.daten, m);
      anhaengen(karte, h('div.mieter-karte' + (params.markiert === m.id ? '.markiert' : ''), { id: 'm-' + m.id },
        h('div.mieter-zeile',
          h('label.feld', h('span', 'Name'), h('input', { type: 'text', value: m.name, 'data-fokus': m.id + ':name', onchange: e => aendere(m.id, { name: e.target.value }) })),
          h('label.feld', h('span', 'Einheit'), h('input', { type: 'text', value: m.einheit, size: 10, placeholder: 'z. B. EG links', 'data-fokus': m.id + ':einheit', onchange: e => aendere(m.id, { einheit: e.target.value }) })),
          h('label.feld', h('span', 'Mietbeginn'), h('input.datum', { type: 'date', value: m.von || '', onchange: e => aendere(m.id, { von: e.target.value || null }) })),
          h('label.feld', h('span', 'Mietende'), h('input.datum', { type: 'date', value: m.bis || '', onchange: e => aendere(m.id, { bis: e.target.value || null }) })),
          h('label.feld', { title: 'Kaltmiete. Ohne NK-Vorauszahlung gilt der Betrag als Gesamtmiete.' }, h('span', 'Sollmiete (kalt)'), geldFeld(m.sollmiete, v => aendere(m.id, { sollmiete: v }, 'Sollmiete geändert'), { 'data-fokus': m.id + ':soll' })),
          h('label.feld', { title: 'Eingehende Mietzahlungen werden automatisch in Kaltmiete und Nebenkosten aufgeteilt, auch bisherige Zahlungen ohne Aufteilung.' }, h('span', 'NK-Vorauszahlung'), geldFeld(m.nebenkosten, v => aendere(m.id, { nebenkosten: v }, 'Nebenkosten geändert'), { 'data-fokus': m.id + ':nk' })),
          h('label.feld.breit', h('span', 'Notiz'), h('input', { type: 'text', value: m.notiz, 'data-fokus': m.id + ':notiz', onchange: e => aendere(m.id, { notiz: e.target.value }) })),
        ),
        m.sollmiete === null && vorschlag !== null ? h('p.hinweis', `Vorschlag aus den letzten Zahlungen: ${betrag(vorschlag)} € `, h('button.klein', { type: 'button', onclick: () => aendere(m.id, { sollmiete: vorschlag }, 'Sollmiete übernommen') }, 'übernehmen')) : null,
        h('div.erhoehungen',
          h('strong', 'Mieterhöhungen: '),
          (m.erhoehungen || []).length ? null : h('span.leise', 'keine '),
          (m.erhoehungen || []).map((e, i) => h('span.erhoehung',
            'ab ', h('input.datum', { type: 'date', value: e.ab, onchange: ev => aendere(m.id, { erhoehungen: m.erhoehungen.map((x, j) => j === i ? { ...x, ab: ev.target.value } : x) }, 'Mieterhöhung geändert') }),
            ' Miete ', geldFeld(e.sollmiete, v => aendere(m.id, { erhoehungen: m.erhoehungen.map((x, j) => j === i ? { ...x, sollmiete: v } : x) }, 'Mieterhöhung geändert')),
            ' NK ', geldFeld(e.nebenkosten, v => aendere(m.id, { erhoehungen: m.erhoehungen.map((x, j) => j === i ? { ...x, nebenkosten: v } : x) }, 'Mieterhöhung geändert')),
            h('button.symbol.loeschen', { type: 'button', title: 'Entfernen', onclick: () => aendere(m.id, { erhoehungen: m.erhoehungen.filter((_, j) => j !== i) }, 'Mieterhöhung entfernt') }, '🗑'))),
          h('button.klein', { type: 'button', onclick: () => aendere(m.id, { erhoehungen: [...(m.erhoehungen || []), { ab: heuteIso(), sollmiete: m.sollmiete, nebenkosten: m.nebenkosten }] }, 'Mieterhöhung angelegt') }, '+ Erhöhung ab Stichtag'),
        ),
        h('div.erhoehungen',
          h('strong', 'Leerstand: '),
          (m.leerstand || []).length ? null : h('span.leise', 'keiner '),
          (m.leerstand || []).map((l, i) => h('span.erhoehung',
            'von ', h('input', { type: 'month', value: l.von || '', onchange: ev => aendere(m.id, { leerstand: m.leerstand.map((x, j) => j === i ? { ...x, von: ev.target.value } : x) }, 'Leerstand geändert') }),
            ' bis ', h('input', { type: 'month', value: l.bis || '', onchange: ev => aendere(m.id, { leerstand: m.leerstand.map((x, j) => j === i ? { ...x, bis: ev.target.value } : x) }, 'Leerstand geändert') }),
            h('button.symbol.loeschen', { type: 'button', title: 'Entfernen', onclick: () => aendere(m.id, { leerstand: m.leerstand.filter((_, j) => j !== i) }, 'Leerstand entfernt') }, '🗑'))),
          h('button.klein', { type: 'button', title: 'In diesen Monaten wird keine Miete erwartet (Mietampel grau statt rot)', onclick: () => { const mo = heuteIso().slice(0, 7); aendere(m.id, { leerstand: [...(m.leerstand || []), { von: mo, bis: mo }] }, 'Leerstand angelegt'); } }, '+ Leerstand von–bis'),
        ),
        m.nachfolgerId || m.vorgaengerId ? h('p.leise.klein', m.vorgaengerId ? `Nachmieter von ${store.daten.mieter.find(x => x.id === m.vorgaengerId)?.name || '?'}. ` : '', m.nachfolgerId ? `Nachfolger: ${store.daten.mieter.find(x => x.id === m.nachfolgerId)?.name || '?'}.` : '') : null,
        h('div.zeile',
          m.nachfolgerId ? null : h('button.klein', { type: 'button', title: 'Mieterwechsel: Nachfolger ab einem Datum eintragen', onclick: () => wechselDialog(ctx, m) }, '⇄ Nachfolger eintragen'),
          h('button.klein', { type: 'button', onclick: () => ctx.drucke('mieterkonto', { mieterId: m.id }) }, '🖨 Mieterkonto drucken'),
          h('button.klein', { type: 'button', onclick: () => ctx.navigiere('journal', { jahr: 'alle', mieterId: m.id }) }, 'Zahlungen im Journal'),
          h('button.klein.gefahr', { type: 'button', onclick: async () => {
            const n = store.daten.buchungen.filter(x => x.mieterId === m.id).length;
            if (n) return meldung(`${m.name} hat ${n} Buchungen. Bitte stattdessen ein Mietende eintragen.`, { art: 'fehler', dauer: 6000 });
            if (await bestaetige(`Mieter „${m.name}“ löschen?`, { ja: 'Löschen', gefahr: true })) store.aendere('Mieter gelöscht', d => { d.mieter = d.mieter.filter(x => x.id !== m.id); for (const k of d.kostenarten) if (k.mieterId === m.id) k.mieterId = null; });
          } }, 'Löschen'),
        ),
      ));
    }
    anhaengen(el, karte);
  }
  if (params.markiert) setTimeout(() => document.getElementById('m-' + params.markiert)?.scrollIntoView({ block: 'center' }), 50);
}

async function wechselDialog(ctx, m) {
  const { store } = ctx;
  const name = h('input', { type: 'text', placeholder: 'Name des Nachmieters' });
  const einzug = h('input', { type: 'date', value: (() => { const n = new Date(); const j = n.getMonth() === 11 ? n.getFullYear() + 1 : n.getFullYear(); return `${j}-${String((n.getMonth() + 1) % 12 + 1).padStart(2, '0')}-01`; })() });
  const auszug = h('input', { type: 'date', title: 'Leer lassen = Tag vor dem Einzug' });
  const geld = wert => h('input.betrag', { type: 'text', value: wert === null || wert === undefined ? '' : betrag(wert), placeholder: '–' });
  const soll = geld(m.sollmiete), nk = geld(m.nebenkosten);
  const w = await dialog({ titel: `Mieterwechsel: Nachfolger von ${m.name}`, inhalt: h('div.formular',
    h('p.hilfe', `${m.name} endet am Tag vor dem Einzug (oder am Auszugsdatum). Liegen dazwischen ganze Monate, sind sie Leerstand. Der Nachmieter bekommt eigene Zeilen in der Monatsmatrix direkt darunter.`),
    h('label', 'Name', name), h('label', 'Einzug Nachmieter', einzug), h('label', `Auszug ${m.name} (optional)`, auszug),
    h('label', 'Sollmiete (kalt)', soll), h('label', 'NK-Vorauszahlung', nk)),
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Nachfolger eintragen', art: 'primaer', pruefe: () => !!name.value.trim() && !!einzug.value || (meldung('Bitte Name und Einzug angeben', { art: 'fehler' }), false), wert: () => true }] });
  if (!w) return;
  const zahl = f => f.value.trim() ? parseBetrag(f.value) : null;
  const a = auszug.value || null;
  store.aendere('Mieterwechsel', d => {
    const neu = mieterwechsel(d, m.id, { name: name.value.trim(), einzug: einzug.value, auszug: a, sollmiete: zahl(soll), nebenkosten: zahl(nk) });
    // ganze Monate zwischen Auszug und Einzug als Leerstand beim Vormieter vermerken
    if (neu && a) {
      const alt = d.mieter.find(x => x.id === m.id);
      const [j1, m1] = a.slice(0, 7).split('-').map(Number), [j2, m2] = einzug.value.slice(0, 7).split('-').map(Number);
      const von = new Date(j1, m1, 1), bis = new Date(j2, m2 - 2, 1);
      if (von <= bis) { const f = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; alt.leerstand = [...(alt.leerstand || []), { von: f(von), bis: f(bis) }]; alt.bis = new Date(new Date(einzug.value + 'T12:00:00').getTime() - 864e5).toISOString().slice(0, 10); }
    }
  });
  meldung(`Nachfolger ${name.value.trim()} ab ${datum(einzug.value)} eingetragen.`, { art: 'ok', aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
}

function neu(store, bereichId) {
  const m = neuerMieter({ bereichId, von: heuteIso() });
  const k = neueKostenart({ name: m.name, bereichId, gruppeId: 'miete', mieterId: m.id, sort: 5 });
  store.aendere('Mieter angelegt', d => { d.mieter.push(m); d.kostenarten.push(k); });
  setTimeout(() => { const i = document.querySelector(`[data-fokus="${m.id}:name"]`); i?.focus(); i?.select(); }, 40);
}

// ---------------- Berichte ----------------
function druckKonto(el, ctx, { mieterId }) {
  const { store } = ctx;
  const m = store.mieter(mieterId);
  if (!m) return;
  const k = mieterkonto(store.daten, m);
  anhaengen(el,
    h('table.druck-tabelle.kopfdaten', h('tbody',
      h('tr', h('th', 'Mieter'), h('td', m.name)),
      h('tr', h('th', 'Objekt'), h('td', [store.bereich(m.bereichId)?.name, store.bereich(m.bereichId)?.beschreibung, m.einheit].filter(Boolean).join(' · '))),
      h('tr', h('th', 'Mietvertrag'), h('td', m.von ? `seit ${datum(m.von)}` : 'Beginn nicht hinterlegt', m.bis ? ` bis ${datum(m.bis)}` : '')),
      h('tr', h('th', 'Aktuelles Soll'), h('td', (() => { const s = sollImMonat(m, heuteIso().slice(0, 7)); return s === null ? 'nicht hinterlegt' : betrag(ausCent(s)) + ' € monatlich'; })())),
    )),
    h('h2', 'Kontoauszug'),
    h('table.druck-tabelle', h('thead', h('tr', h('th', 'Monat'), h('th.zahl', 'Soll'), h('th', 'Zahlungen'), h('th.zahl', 'Gezahlt'), h('th.zahl', 'Saldo'))),
      h('tbody', k.zeilen.map(z => h('tr',
        h('td', `${MONATE[+z.monat.slice(5) - 1]} ${z.monat.slice(0, 4)}`),
        h('td.zahl', betrag(ausCent(z.soll))),
        h('td.komm', z.zahlungen.map(b => `${datum(b.datum)}: ${betrag(b.betrag)}${b.kontoId === 'kasse' ? ' bar' : ''}`).join(', ')),
        h('td.zahl', betrag(ausCent(z.ist))),
        h('td.zahl' + (z.saldo < 0 ? '.neg' : ''), betrag(ausCent(z.saldo)))))),
      h('tfoot', h('tr', h('td', { colspan: 4 }, k.saldo < 0 ? 'Rückstand' : k.saldo > 0 ? 'Guthaben' : 'Ausgeglichen'), h('td.zahl', betrag(ausCent(k.saldo)) + ' €')))),
    h('p.fussnote', 'Saldo = Summe der Zahlungen minus Summe des Solls (Miete + Nebenkostenvorauszahlung). Negativ = Rückstand.'),
  );
}

function druckAmpel(el, ctx, { jahr }) {
  const { store } = ctx;
  for (const b of store.bereicheSortiert()) {
    const ms = store.daten.mieter.filter(m => m.bereichId === b.id);
    if (!ms.length) continue;
    anhaengen(el, h('h2', b.name), ampelTabelle(ctx, ms, jahr, heuteIso(), false));
  }
  anhaengen(el, h('p.fussnote', '✓ voll bezahlt · −Betrag = Rest offen · ✗ nichts eingegangen · Saldo: negativ = Rückstand'));
}

export default {
  id: 'mieter',
  titel: 'Mieter & Mietampel',
  beschreibung: 'Sollmiete, Teil- und Barzahlungen, Mieterkonto.',
  reihenfolge: 25,
  // Neue Mietzahlungen automatisch in Kaltmiete und Nebenkosten aufteilen (auch rückwirkend, sobald die NK-Vorauszahlung eingetragen wird)
  init(ctx) { if (!ctx.store.nachbearbeiter.includes(teileMietzahlungen)) ctx.store.nachbearbeiter.push(teileMietzahlungen); },
  seiten: [{ pfad: 'mieter', titel: 'Mieter', symbol: '👥', reihenfolge: 25, render }],
  berichte: [
    { id: 'mieterkonto', format: 'hoch', render: druckKonto, titel: (ctx, o) => 'Mieterkontoauszug – ' + (ctx.store.mieter(o.mieterId)?.name ?? '') },
    { id: 'mietampel', format: 'quer', render: druckAmpel, titel: (ctx, o) => `Mietampel ${o.jahr}` },
  ],
  kacheln: [{
    titel: 'Mietstatus diesen Monat', reihenfolge: 10,
    render(el, ctx) {
      const heute = heuteIso();
      const monat = heute.slice(0, 7);
      const ms = ctx.store.daten.mieter.filter(m => imVertrag(m, monat));
      if (!ms.length) return anhaengen(el, h('p.leise', 'Keine Mieter.'));
      anhaengen(el, h('ul.mietstatus', ms.map(m => {
        const z = mietampel(ctx.store.daten, m, +heute.slice(0, 4), { heute })[+monat.slice(5) - 1];
        return h('li', h('a.mietstatus-link', { href: `#/matrix?bereich=${m.bereichId}&jahr=${heute.slice(0, 4)}&mieter=${m.id}`, title: 'In der Monatsmatrix zeigen' },
          h('span.punkt.' + z.status), m.name, ' ', h('small.leise', STATUS_TEXT[z.status] + (z.status === 'gelb' ? ` (Rest ${betrag(ausCent(z.rest))} €)` : '') + (z.ausGuthaben ? ' (aus Guthaben)' : ''))));
      })), h('a', { href: '#/mieter' }, 'Zur Mietampel →'));
    },
  }],
  hinweise(ctx) {
    const hw = mietHinweise(ctx.store.daten);
    return hw.map(x => ({
      art: x.art === 'fehlt' ? 'rot' : 'gelb',
      text: x.art === 'fehlt' ? `Miete fehlt: ${x.mieter.name} (${betrag(ausCent(x.betrag))} €)` : x.art === 'teil' ? `Teilzahlung: ${x.mieter.name}, Rest ${betrag(ausCent(x.betrag))} €` : `Abweichung vom Soll: ${x.mieter.name} hat ${betrag(ausCent(x.betrag))} € mehr gezahlt`,
      link: '#/mieter',
    }));
  },
};

