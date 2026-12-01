# So baust du ein neues Modul

Ein Modul ist ein Ordner unter `modules/` mit einer `index.js`, die ein Objekt exportiert.
Der Kern kümmert sich um Menü, Seitenwechsel, Speichern, Rückgängig und Druck.

## 1. Ordner anlegen

```
modules/kasse/index.js
```

## 2. Modul beschreiben

```js
import { h, anhaengen } from '../../core/ui.js';
import { betrag, ausCent } from '../../core/format.js';

function seite(el, ctx, params) {
  const { store } = ctx;
  const bar = store.daten.buchungen.filter(b => b.kontoId === 'kasse');
  anhaengen(el,
    h('div.seitenkopf', h('h1', 'Kasse'),
      h('div.aktionen', h('button', { onclick: () => ctx.drucke('kassenbuch', {}) }, '🖨 Drucken'))),
    h('p', `${bar.length} Barbuchungen`),
  );
}

export default {
  id: 'kasse',                       // eindeutig, wird in den Einstellungen zum An-/Abschalten genutzt
  titel: 'Kasse',
  beschreibung: 'Bar-Einnahmen und -Ausgaben',
  reihenfolge: 50,
  // abschaltbar: false,             // nur für Pflichtmodule
  seiten: [{ pfad: 'kasse', titel: 'Kasse', symbol: '💶', reihenfolge: 50, render: seite }], // menue: 'mehr' = im Menü „Mehr“, menue: false = versteckt
  kacheln: [{ titel: 'Kassenstand', reihenfolge: 20, render: (el, ctx) => { /* erscheint auf der Startseite */ } }],
  berichte: [{ id: 'kassenbuch', titel: 'Kassenbuch', format: 'hoch', render: (el, ctx, opt) => { /* A4-Inhalt */ } }],
  init(ctx) { /* optional, einmal beim Start */ },
  hinweise(ctx) { return [{ art: 'rot', text: 'Kasse stimmt nicht', link: '#/kasse' }]; }, // optional, erscheint in der Übersicht
};
```

## 3. Eintragen

Eine Zeile in `modules/module.js` ergänzen:

```js
'../modules/kasse/index.js',
```

(Ein Browser kann Ordner nicht selbst auflisten; deshalb diese eine Zeile. Sonst wird nichts am Rest geändert.)

## Regeln

- **Daten nur über `store.aendere(label, d => { … })` ändern.** Dann funktionieren Rückgängig,
  Änderungsverlauf, lokaler Zwischenspeicher und Drive-Sicherung automatisch. `label` ist deutsch und
  erscheint beim Rückgängig-Knopf.
- Nach jeder Änderung zeichnet der Kern die aktuelle Seite neu (Scrollposition und Fokus bleiben,
  wenn Eingabefelder ein `data-fokus`-Attribut haben).
- Seiten-Parameter (Filter, Jahr …) über `ctx.setzeParameter({…})` in die Adresse schreiben, lesen über
  den dritten `render`-Parameter.
- Berechnungen gehören als reine Funktionen in eine eigene Datei (z. B. `modules/kasse/rechnen.js`)
  und bekommen Tests in `tests/`. Beträge intern in Cent rechnen (`inCent`, `ausCent`).
- Druck: `ctx.drucke(berichtId, optionen)` – der Kern baut Kopfzeile, A4-Format (`format: 'hoch' | 'quer'`)
  und öffnet den Druckdialog.

## Neue Felder im Datenformat

1. `DATEN_VERSION` in `core/model.js` um 1 erhöhen.
2. In `MIGRATIONEN` eine Funktion für die alte Version ergänzen, die die Daten umbaut und `version` erhöht:
   ```js
   1: d => { d.kassenabschluesse = []; d.version = 2; return d; },
   ```
3. Standardwert in `leereDaten()` ergänzen und einen Test in `tests/model.test.mjs` schreiben.

Ältere Sicherungen werden beim Laden automatisch migriert. Daten einer neueren Version lehnt eine
ältere App ab, damit nichts verloren geht.

## Kontext `ctx`

| Feld | Bedeutung |
|---|---|
| `store` | Daten (`store.daten`), `aendere`, `rueckgaengig`, Abfragen wie `kostenart(id)`, `bereicheSortiert()` |
| `calc`, `format`, `model`, `ui` | Kernfunktionen |
| `navigiere(pfad, params)` | Seite wechseln |
| `drucke(berichtId, opt)` | A4-Bericht drucken |
| `kacheln()`, `berichte()` | Kacheln/Berichte aller aktiven Module |
| `hinweise()` | Hinweise aller aktiven Module (für die Übersicht) |
| `modus()` | `'voll'` oder `'einfach'` |
| `sync`, `app` | Speicherung und App-Rahmen (selten nötig) |
