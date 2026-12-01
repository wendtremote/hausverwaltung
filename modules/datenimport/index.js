// Modul: Datenübernahme aus der alten ODS-Tabelle (Reiter Kostentabelle_20xx).
import { anhaengen, h, optionen, meldung, leere, alleKnoepfe } from '../../core/ui.js';
import { betrag, ausCent, datum } from '../../core/format.js';
import { zipDatei, blattNamen, leseBlatt, metaDatum } from './ods.js';
import { wandleUm, uebernimm, analysiereBlatt, standardBereich } from './kostentabelle.js';

let zustand = null; // { name, xml, blaetter, metaDatum, auswahl:Set, geplantAb, zuordnung: {blatt: {i: bereichId}} }

function render(el, ctx) {
  const { store } = ctx;
  const ablage = h('div.ablage', { tabindex: 0 },
    h('p', h('strong', 'ODS-Datei hierher ziehen'), ' oder ', h('button.primaer.klein', { type: 'button', onclick: () => input.click() }, 'Datei auswählen')),
    h('p.leise', 'Die Datei wird nur in diesem Browser gelesen und nirgends hochgeladen.'));
  const input = h('input', { type: 'file', accept: '.ods', style: { display: 'none' }, onchange: e => lade(e.target.files[0]) });
  ablage.addEventListener('dragover', e => { e.preventDefault(); ablage.classList.add('aktiv'); });
  ablage.addEventListener('dragleave', () => ablage.classList.remove('aktiv'));
  ablage.addEventListener('drop', e => { e.preventDefault(); ablage.classList.remove('aktiv'); lade(e.dataTransfer.files[0]); });
  const bereich = h('div');

  async function lade(datei) {
    if (!datei) return;
    try {
      const buf = await datei.arrayBuffer();
      const xml = await zipDatei(buf, 'content.xml');
      if (!xml) throw new Error('content.xml fehlt – ist das eine ODS-Datei?');
      const meta = await zipDatei(buf, 'meta.xml');
      const md = metaDatum(meta);
      const blaetter = blattNamen(xml).filter(n => /^Kostentabelle_\d{4}$/.test(n));
      if (!blaetter.length) throw new Error('Keine Reiter „Kostentabelle_20xx“ gefunden.');
      const neuestes = blaetter.slice().sort().at(-1);
      let geplantAb = '';
      if (md) {
        const [y, m] = md.split('-').map(Number);
        geplantAb = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
      }
      zustand = { name: datei.name, xml, blaetter, metaDatum: md, auswahl: new Set([neuestes]), geplantAb, zuordnung: {}, raster: {}, korrigieren: true };
      zeichne();
    } catch (e) {
      console.error(e);
      meldung('Datei konnte nicht gelesen werden: ' + e.message, { art: 'fehler', dauer: 8000 });
    }
  }

  function raster(blatt) {
    return (zustand.raster[blatt] ??= leseBlatt(zustand.xml, blatt));
  }

  function berechne() {
    const arbeit = structuredClone(store.daten);
    const ergebnisse = [];
    for (const blatt of [...zustand.auswahl].sort().reverse()) {
      const jahr = +blatt.slice(-4);
      const zeilen = raster(blatt);
      const bloecke = analysiereBlatt(zeilen);
      const zu = (zustand.zuordnung[blatt] ??= Object.fromEntries(bloecke.map((b, i) => [i, standardBereich(b.titel, i)])));
      const quelle = 'ods:' + blatt;
      const erg = wandleUm(zeilen, { jahr, quelle, zuordnung: zu, geplantAb: zustand.geplantAb || null, korrigieren: zustand.korrigieren }, arbeit);
      const vorher = arbeit.buchungen.filter(b => b.quelle === quelle).length;
      const beschreibungen = {};
      bloecke.forEach((b, i) => { if (zu[i] && zu[i] !== 'privat') beschreibungen[zu[i]] = b.titel.replace(/^Haus\s+/i, ''); });
      uebernimm(arbeit, erg, { ersetzen: true, quelle, beschreibungen });
      ergebnisse.push({ blatt, jahr, erg, bloecke, vorher });
    }
    return { arbeit, ergebnisse };
  }

  function zeichne() {
    leere(bereich);
    if (!zustand) return;
    const { arbeit, ergebnisse } = berechne();
    const geplantFeld = h('input', { type: 'date', value: zustand.geplantAb, onchange: e => { zustand.geplantAb = e.target.value; zeichne(); } });
    anhaengen(bereich, 
      h('section.karte',
        h('h2', 'Datei: ', zustand.name),
        zustand.metaDatum ? h('p.leise', 'Zuletzt gespeichert am ' + datum(zustand.metaDatum)) : null,
        h('div.formular',
          h('div', h('strong', 'Welche Jahre übernehmen?'), ' ', ...alleKnoepfe(zustand.auswahl, zustand.blaetter, zeichne),
            h('div.check-liste', zustand.blaetter.map(b => h('label.check', h('input', {
              type: 'checkbox', checked: zustand.auswahl.has(b),
              onchange: e => { e.target.checked ? zustand.auswahl.add(b) : zustand.auswahl.delete(b); zeichne(); },
            }), ' ', b.replace('Kostentabelle_', ''))))),
          h('label', 'Beträge ab diesem Datum als „geplant“ übernehmen (leer = alles bezahlt)', geplantFeld),
          h('label.check', h('input', { type: 'checkbox', checked: zustand.korrigieren, onchange: e => { zustand.korrigieren = e.target.checked; zeichne(); } }),
            ' Erkannte Fehler der alten Tabelle beim Übernehmen korrigieren (die ODS-Datei selbst bleibt unverändert)'),
        ),
      ),
      ...ergebnisse.map(({ blatt, erg, bloecke, vorher }) => {
        const zu = zustand.zuordnung[blatt];
        const r = erg.bericht;
        const geplant = erg.buchungen.filter(b => b.status === 'geplant').length;
        return h('section.karte',
          h('h2', blatt),
          h('table.einfach',
            h('thead', h('tr', h('th', 'Block in der Tabelle'), h('th', 'übernehmen als'), h('th.zahl', 'Buchungen'), h('th.zahl', 'Summe Beträge'))),
            h('tbody', bloecke.map((b, i) => {
              const bs = erg.buchungen.filter(x => x.bereichId === zu[i]);
              return h('tr', h('td', b.titel),
                h('td', h('select', { onchange: e => { zu[i] = e.target.value; zeichne(); } }, optionen(store.bereicheSortiert().map(x => ({ wert: x.id, text: x.name })), zu[i], { leer: '– nicht übernehmen –' }))),
                h('td.zahl', bs.length), h('td.zahl', betrag(bs.reduce((s, x) => s + Math.round(x.betrag * 100), 0) / 100)));
            })),
          ),
          h('ul',
            h('li', `${r.zeilen} Zeilen gelesen, ${erg.buchungen.length} Buchungen (davon ${geplant} geplant)`),
            h('li', `Neu: ${erg.kostenarten.length} Kostenarten, ${erg.mieter.length} Mieter, ${erg.personen.length} Personen (${erg.personen.map(p => p.name).join(', ') || '–'})`),
            vorher ? h('li.gelb', `Ein früherer Import dieses Jahres (${vorher} Buchungen) wird ersetzt.`) : null,
            r.abweichungen.length
              ? h('li.rot', `${r.abweichungen.length} Zeile(n) weichen von der Summenspalte ab: `, r.abweichungen.map(a => `${a.name} (Tabelle ${betrag(ausCent(a.tabelle))}, Import ${betrag(ausCent(a.import))})`).join('; '))
              : h('li.gruen', '✓ Alle Zeilensummen stimmen mit der Summenspalte der Tabelle überein.'),
            ...r.hinweise.map(t => h('li.leise', t)),
          ),
          r.korrekturen.length ? h('div.korrekturen', h('h3', `Korrekturen gegenüber der alten Tabelle (${r.korrekturen.length})`), h('ul', r.korrekturen.map(t => h('li', t)))) : null,
        );
      }),
      h('div.aktionen',
        h('button.primaer.gross', {
          type: 'button', disabled: !ergebnisse.length,
          onclick: () => {
            const label = 'Import ' + ergebnisse.map(e => e.blatt).join(', ');
            store.aendere(label, d => {
              for (const k of ['bereiche', 'kostenarten', 'mieter', 'personen', 'buchungen']) d[k] = arbeit[k];
            });
            meldung(`${label}: ${ergebnisse.reduce((s, e) => s + e.erg.buchungen.length, 0)} Buchungen übernommen.`, { art: 'ok', dauer: 6000, aktion: { text: 'Rückgängig', fn: () => store.rueckgaengig() } });
            zustand = null;
            ctx.navigiere('matrix', { jahr: ergebnisse[0].jahr });
          },
        }, 'Übernehmen'),
        h('button', { type: 'button', onclick: () => { zustand = null; zeichne(); } }, 'Abbrechen'),
      ),
    );
  }

  anhaengen(el, 
    h('div.seitenkopf', h('h1', 'Alte Tabelle übernehmen')),
    h('p', 'Übernimmt die Reiter „Kostentabelle_20xx“: Kostenarten (Zeilen), Mieter, Darlehensnehmer und alle Monatsbeträge als Buchungen. ',
      'Zellen mit mehreren Beträgen (z. B. =111+117) werden einzelne Buchungen, Zellkommentare werden übernommen. ',
      'Ein erneuter Import desselben Jahres ersetzt den vorherigen – Ihre Änderungen an Kostenarten bleiben erhalten.'),
    ablage, input, bereich,
  );
  zeichne();
}

export default {
  id: 'datenimport',
  titel: 'Datenübernahme (ODS)',
  beschreibung: 'Einmaliger Import der alten Kostentabelle.',
  reihenfolge: 80,
  seiten: [{ pfad: 'datenimport', titel: 'Alte Tabelle importieren', symbol: '⇪', reihenfolge: 80, menue: 'mehr', render }],
};
