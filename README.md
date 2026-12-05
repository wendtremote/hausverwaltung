# Hausverwaltung & Vermögensspiegel – Phase 4

Browser-App, die die alte Tabelle „Kostentabelle_20xx“ ersetzt. Sie läuft komplett im Browser
(ohne eigenen Server) und speichert die Daten als versionierte JSON-Datei in **Ihrem Google Drive**.

**Enthalten in Phase 1:** Kern mit Modulsystem und versioniertem Datenformat, Google-Drive-Speicherung
(automatisch alle X Minuten oder per Knopf, Konfliktwarnung, Versionsverlauf), lokaler Zwischenspeicher,
Rückgängig/Wiederholen, Kostenarten-Verwaltung, Buchungsjournal, Monatsmatrix, Hauptübersicht,
A4-Druckansichten und der Import der alten ODS-Tabelle.

**Neu in Phase 2:** Mieter mit Mietampel (auch Teil- und Barzahlungen), Mieterkonto mit A4-Auszug,
Mieterhöhungen ab Stichtag, wiederkehrende und geplante Zahlungen (Vorlagen, „✓ bezahlt“ mit einem Klick),
Kasse mit Kassenbuch und Kassensturz sowie die einfache Ansicht mit 4-stelliger PIN.

**Neu im Änderungspaket 1:** Aufteilen einer Zahlung auf mehrere Kostenarten (Prüfliste: „✂ Aufteilen“,
Journal: ✂ je Zeile), Bargeld-Abhebung als eigene Kostenart mit Regel „Bargeld auf volle 100 €, Rest Einkauf“
(passt ein Betrag nicht, fragt die App nach), Mietzahlungen werden in Kaltmiete und Nebenkosten-Vorauszahlung
aufgeteilt (ohne hinterlegte NK als Gesamtmiete, später automatisch nachgeteilt), Warnung „Betrag möglicherweise
schon aufgenommen oder doppelt“ beim Einlesen, Shift-Klick und „Alles markieren / aufheben“, Überzahlung der
Mieter als Guthaben für die Folgemonate, breitere einfache Ansicht, dunkles Design (☀/🌙 oben rechts).

**Neu in Phase 3:** CSV-Import der Kontoauszüge mit Prüfliste (grün/gelb/weiß), lernenden Regeln,
Dublettenschutz, Erkennung von Umbuchungen zwischen eigenen Konten und Darlehensraten (Zins + Tilgung)
sowie Kontostand-Abgleich; interne Verrechnung zwischen den Bereichen; Bankdarlehen mit Restschuld,
Zinssatz und voraussichtlichem Ende; Darlehen an Personen mit Darlehenskonto; offene Punkte.

**Neu in Phase 4:** Belegablage mit kostenloser Texterkennung im Browser (PDF, Scan, Foto), Vorschlag für
Jahr, Haus, Art, Absender, Datum, Betrag und Dateiname, Verknüpfung mit der Buchung (📎), Checkliste der
benötigten Unterlagen, Beleg-PDF je Haus und Jahr mit Deckblatt und Inhaltsverzeichnis; Samstags-Assistent
und Wochenbericht (A4) mit auffälligen Beträgen; Auswertungen (Jahresübersicht, Jahresvergleich,
Vermögensübersicht, Steuerliste Anlage V); Export nach Excel/LibreOffice und CSV; Jahreswechsel.

---

## 1. Starten

Die App besteht nur aus Dateien (HTML, CSS, JavaScript). Sie muss über eine Web-Adresse geöffnet werden
(nicht per Doppelklick auf `index.html`), weil Google die Anmeldung nur für feste Adressen erlaubt.

**Zum Ausprobieren auf dem eigenen PC** (Python ist auf Mac/Linux meist vorhanden):

```bash
cd Hausverwaltung-App
python3 -m http.server 8765
```

Dann im Browser `http://localhost:8765` öffnen.

**Für alle Geräte (PC, Tablet, Handy)** den Ordner einmal ins Internet stellen, z. B.:

- **GitHub Pages** (kostenlos): Repository anlegen, Inhalt dieses Ordners hochladen,
  unter *Settings → Pages* „Deploy from branch“ wählen. Adresse: `https://<name>.github.io/<repo>/`
- **Netlify Drop** (kostenlos, ohne Konto zum Testen): Ordner auf <https://app.netlify.com/drop> ziehen.

Die Daten liegen nicht auf dieser Webseite, sondern nur im Browser und in Ihrem Google Drive.

## 2. Google Drive einrichten (einmalig, ca. 10 Minuten)

1. <https://console.cloud.google.com/> öffnen und mit Ihrem Google-Konto anmelden.
2. Oben „Projekt auswählen“ → **Neues Projekt**, Name z. B. „Hausverwaltung“.
3. Menü **APIs & Dienste → Bibliothek** → „Google Drive API“ suchen → **Aktivieren**.
4. **APIs & Dienste → OAuth-Zustimmungsbildschirm** (bzw. „Google Auth Platform“):
   Typ **Extern**, App-Name „Hausverwaltung“, Ihre E-Mail eintragen. Unter **Testnutzer**
   Ihr Google-Konto hinzufügen (und später ggf. das Konto des zweiten Nutzers).
5. **APIs & Dienste → Anmeldedaten → Anmeldedaten erstellen → OAuth-Client-ID**:
   - Anwendungstyp: **Webanwendung**
   - **Autorisierte JavaScript-Quellen**: die Adresse(n), unter der die App läuft, ohne Pfad, z. B.
     `https://<name>.github.io` und zum Testen `http://localhost:8765`
   - Weiterleitungs-URIs: leer lassen
6. Die angezeigte **Client-ID** (`…apps.googleusercontent.com`) kopieren und entweder
   - in der App unter **Einstellungen → Google Drive** eintragen (gilt je Gerät), oder
   - fest in `config.js` eintragen (gilt dann auf allen Geräten).
7. In der App **„Mit Drive verbinden“** klicken und den Zugriff erlauben.
   Google zeigt bei Apps im Testmodus einen Hinweis „Google hat diese App nicht überprüft“ –
   über „Weiter“ bestätigen; es ist Ihre eigene App.

Die App nutzt nur die Berechtigung **„drive.file“**: Sie sieht ausschließlich Dateien, die sie selbst
angelegt hat, nicht den Rest Ihres Drives. In Drive entsteht:

```
Hausverwaltung/
  hausverwaltung-daten.json      ← aktueller Stand
  Versionen/daten_2026-12-01_16-40-12.json …   ← Versionsverlauf (Standard: letzte 30)
```

## 3. Bedienung in Kürze

- **Speichern:** Jede Änderung wird sofort im Browser zwischengespeichert. Nach Drive geht sie
  automatisch (Standard alle 5 Minuten, einstellbar oder „nur manuell“) oder per **„Jetzt sichern“**
  (auch Strg+S). Oben rechts steht, ob alles gesichert ist.
- **Konfliktwarnung:** Ist die Drive-Datei neuer als der Stand auf diesem Gerät (z. B. weil am Tablet
  gearbeitet wurde) und gibt es hier ungesicherte Änderungen, fragt die App nach. Der jeweils andere Stand
  wird vorher als Version abgelegt, es geht also nichts verloren.
- **Versionsverlauf:** Einstellungen → Google Drive → „Versionen anzeigen“ → Wiederherstellen oder herunterladen.
- **Rückgängig/Wiederholen:** Pfeile oben (Strg+Z / Strg+Y), auch für Löschen und Import.
- **Monatsmatrix:** Klick auf eine Zelle öffnet die Buchungen des Monats (ändern, löschen, neu – Enter
  speichert, „100+20“ ist erlaubt). Rechtsklick: bezahlt/geplant, Kommentar, in Folgemonate kopieren,
  Zelle leeren. Geplante Beträge sind grau und kursiv, überfällige rot, 💬 = eigener Kommentar.
  Eine Zelle mit Buchungen lässt sich in ein anderes Feld ziehen (Drag & Drop): Die Buchung übernimmt
  Kostenart, Bereich und Monat des Ziels, Betrag und Kommentar bleiben; steht im Änderungsverlauf.
- **Journal:** Alles direkt in der Zeile ändern. Häkchen (mit Shift für Bereiche) für Massenänderungen.
  „⚡ Schnellerfassung“ oben aufklappen, um viele Buchungen hintereinander zu erfassen (Enter springt weiter).
  Der Text aus dem Kontoauszug steht im eigenen Feld „Bank-Text“ und erscheint beim Drüberfahren.
- **Mieter:** Die Mietampel zeigt je Monat grün (voll), gelb (Teilzahlung, Rest), rot (nichts eingegangen).
  Klick auf einen Monat zeigt die Zahlungen und erfasst neue, auch bar oder in Teilen. Der Saldo rechts
  ist das Mieterkonto (negativ = Rückstand), Klick darauf druckt den Kontoauszug. Unter „Mieter & Verträge“
  stehen Vertragsbeginn/-ende, Sollmiete, Nebenkosten und Erhöhungen ab Stichtag. Nach dem Import ist noch
  keine Sollmiete hinterlegt: „Soll aus bisherigen Zahlungen übernehmen“ schlägt sie vor (bitte prüfen).
- **Zahlungen:** Überfällig / diesen Monat / nächsten Monat, jeweils mit „✓ bezahlt“ (Betrag, Konto und
  Datum vorher änderbar). Wiederkehrende Vorlagen (monatlich, vierteljährlich, jährlich, freie Monate)
  legen die geplanten Buchungen bis 12 Monate im Voraus an. Die App schlägt Vorlagen aus regelmäßigen
  Buchungen vor.
- **Kasse:** Bar bezahlen, bar einnehmen, Geld von der Bank in die Kasse und zurück. Kassenbuch je Monat,
  Kassensturz (gezählter Betrag gegen Soll-Bestand), Anfangsbestand optional.
- **Einfache Ansicht:** Große Knöpfe „Einnahme erfassen“, „Ausgabe erfassen“, „Übersicht drucken“ und eine
  geführte Eingabe in fünf Schritten. Zurück in die volle Ansicht nur mit PIN (Einstellungen → Einfache
  Ansicht). Dort lässt sich auch einstellen, dass ein Gerät (z. B. ein Tablet) immer so startet.
  Die PIN ist ein Bedienschutz, keine Verschlüsselung.
- **Kontoauszüge:** Im Online-Banking die Umsätze als CSV exportieren, auf der Seite „Kontoauszüge“
  hineinziehen. Die Spalten werden erkannt (beim ersten Mal prüfen; die Zuordnung wird je Konto gemerkt).
  In der Prüfliste ist **grün** sicher (Regel, passende geplante Zahlung, Umbuchung, Darlehensrate) und
  vorausgewählt, **gelb** ein Vorschlag, **weiß** unbekannt. Schon bekannte Umsätze werden übersprungen.
  Nach einer Zuordnung von Hand fragt „Regel merken?“. Nicht übernommene Zeilen bleiben stehen.
  Für die Erkennung von Umbuchungen die IBAN der Konten unter Einstellungen → Konten eintragen
  (wird beim ersten Auszug meist automatisch übernommen).
  **Umsätze einfügen** (statt CSV): im Online-Banking die Umsatzliste markieren, kopieren und unter
  „Oder: Umsätze kopieren und einfügen“ einfügen. Gelesen werden Tabellen (Zellen mit Tabulator) und Listen
  mit Datumsüberschriften („Heute“, „Montag, 30. November 2026“). Das Konto wird selbst erkannt (IBAN,
  Bankname, schon vorhandene Umsätze, „End-to-End-Ref.“ = Commerzbank). Schon vorhanden ist ein Umsatz mit
  gleichem Konto, Datum und Betrag; gleiche Beträge am selben Tag zählen einzeln. Eine später eingelesene
  CSV erkennt eingefügte Umsätze ebenso.
  **Vertragsnummern:** Steht im Kontoauszug eine Vertrags-, Kunden- oder Versicherungsnummer (z. B. „Vertragskonto 123…“),
  merkt die App sie sich beim Übernehmen bei der Kostenart (unter Kostenarten sichtbar, mit × entfernbar). Spätere Umsätze mit
  dieser Nummer werden eindeutig zugeordnet (grün). **Bargeld an der Kasse:** Schreibt die Bank „Zahlung 86,20 EUR Auszahlung
  200,00 EUR“ in den Text, wird automatisch in Barabhebung und Einkauf (Kostenart aus der Regel, aus früheren Aufteilungen
  beim selben Händler oder „Lebensmittel“) aufgeteilt. **Nachträglich umbuchen:** Wird die Kostenart einer Buchung aus dem
  Kontoauszug im Journal oder per Drag & Drop in der Matrix geändert, zeigen passende Regeln und Vertragsnummern auf die neue
  Kostenart; gibt es keine Regel, bietet die App „📌 Regel merken“ an (📌 auch je Zeile im Journal).
  **Commerzbank:** feste Vorlage. Das Konto wird an der eigenen IBAN (bzw. am Kontonamen „Commerzbank“)
  erkannt, der Name kommt bei Eingängen aus „Sender“, bei Ausgängen aus „Empfänger“, Hinweiszeilen der
  Bank ohne Betrag werden übersprungen. Darlehensraten mit „Tilgung … Zinsen …“ im Text werden genau
  so aufgeteilt, wie die Bank es angibt; das Darlehen wird an der Vertragsnummer („AZ …“) gefunden.
  **Darlehensraten (alle Banken):** Die Darlehensnummer wird im Verwendungszweck („AZ …“, „Darl.-Leistung …“)
  oder am Ende der IBAN des Darlehenskontos erkannt und mit der Vertragsnummer der Darlehen bzw. der Nummer
  im Namen der Zins-/Tilgungszeilen verglichen. Ist das Darlehen noch nicht unter „Darlehen“ angelegt, wird
  es beim Übernehmen aus diesen Zeilen angelegt. Grün nur, wenn die Bank die Aufteilung nennt und die Summe
  stimmt (oder geplante Zins-/Tilgungsbuchungen genau passen); sonst gelb zum Prüfen.
  **Volksbank / VR-Bank:** feste Vorlage für den Export „Umsätze“ (Spalten „IBAN Auftragskonto“,
  „Name Zahlungsbeteiligter“ …). „IBAN Auftragskonto“ ist das eigene Konto, das Gegenkonto kommt aus
  „IBAN Zahlungsbeteiligter“. Datum ist der Buchungstag (nicht die Valuta). Die Zeile „Abschluss“ ist das
  Kontoentgelt und wird normal übernommen; der Saldo der neuesten Zeile wird als Kontostand zum Abgleich gemerkt.
- **Verrechnung** (unter „Mehr“)**:** Zahlt das Konto von Haus 1 etwas für Haus 2, schuldet Haus 2 den Betrag (Heimatbereich der
  Konten unter Einstellungen). Umbuchungen gleichen aus; „Ausgleichen …“ für Ausgleiche ohne Überweisung.
- **Darlehen** (unter „Mehr“)**:** Die Darlehenszeilen der alten Tabelle werden erkannt („Alle anlegen“). Angezeigt werden Rate,
  Zinsen und Tilgung. Restschuld und voraussichtliches Ende erscheinen nur, wenn man freiwillig die Restschuld
  laut Bank oder den Zinssatz einträgt.
  Darlehen an Personen: Zahlung mit „Darlehensnehmer“ (Journal, Rechtsklick) zählt nicht im Ergebnis,
  sondern als Forderung; Rückzahlungen mindern sie. A4-Nachweis je Person.
- **Offene Punkte:** freie Aufgaben mit Frist, ⚑ an Buchungen (Journal) und Kostenarten (Matrix, Rechtsklick).
- **Samstag:** Der Samstags-Assistent führt durch die Woche: Auszüge einlesen, grüne bestätigen, Rest zuordnen,
  Kontostand abgleichen, Mieten und offene Punkte prüfen, Wochenbericht drucken. Erledigtes bekommt einen Haken.
  „Auffällig“ ist ein Betrag, der um mindestens 20 % und 20 € vom Üblichen (Median der letzten 6 Zahlungen) abweicht.
- **Belege:** Dateien hineinziehen oder 📷 Foto. Der Text wird im Browser gelesen (PDF direkt, Scans und Fotos per
  Texterkennung; nichts geht an fremde Dienste). Vorschläge prüfen, „Bestätigen und ablegen“: mit Drive landet die
  Datei in `Hausverwaltung/Belege/<Jahr>/<Bereich>/`, ohne Drive nur in diesem Browser. Die Erkennungsmethode ist
  austauschbar (später z. B. KI). „Ordner prüfen“ findet Dateien, die auf einem anderen Gerät hochgeladen wurden;
  von Hand in Drive kopierte Dateien sieht die App nur mit dem erweiterten Drive-Zugriff (Häkchen dort).
  Checkliste je Haus und Jahr (bearbeitbar), Beleg-PDF unter „Ablage“.
- **Auswertungen:** Jahresübersicht, Jahresvergleich (Gruppen und Kostenarten mit Differenz), Vermögen zum Stichtag,
  Steuerliste Anlage V je Haus (nur bezahlte Beträge; Kategorie je Kostenart änderbar). „Excel“ erzeugt eine Datei
  mit Übersicht, Monatsmatrix je Bereich, Steuerlisten und Journal (öffnet auch in LibreOffice, dort als .ods
  speicherbar); „CSV“ einzelne Listen mit Semikolon und Dezimalkomma.
- **Jahreswechsel** (unter „Mehr“, im Dezember/Januar als Hinweis): Vorlagen fürs neue Jahr (feste Beträge
  vorausgewählt), noch geplante Buchungen lassen/verschieben/löschen, Mieter prüfen, Ergebnisse und Kontostände
  zum 31.12. protokollieren. Rückgängig machbar, beliebig oft wiederholbar.
- **Drucken:** Jede Seite hat einen Druckknopf (A4; Matrix im Querformat). Im Druckdialog
  „Als PDF speichern“ wählen, um ein PDF zu erhalten.

## 4. Alte Tabelle übernehmen

Menü **Import** → ODS-Datei hineinziehen → Jahre wählen (Standard: das neueste) → Vorschau prüfen →
**Übernehmen**. Dabei gilt:

- Jede Zeile wird eine Kostenart, jeder Monatsbetrag eine Buchung (Datum = 1. des Monats).
  Zellen mit Formeln wie `=111+117` werden einzelne Buchungen; Zellkommentare werden übernommen.
- Beträge ab dem Monat nach dem Speicherdatum der Datei werden als **geplant** übernommen (änderbar).
- Zeilen wie „Darlehen an …str.“ oder „Darlehen Kontenausgleich“ werden als **Umbuchung** übernommen
  und zählen nicht im Ergebnis. Zeilen „Darlehen <Name>“ außerhalb des Darlehens-Abschnitts werden
  **Darlehen an Personen** (Forderung, nicht im Gesamtergebnis).
- Die Vorschau prüft jede Zeile gegen die Summenspalte der alten Tabelle.
- Ein erneuter Import desselben Jahres ersetzt den vorherigen Import dieses Jahres.

## 5. Für Entwickler

- Reines JavaScript (ES-Module), kein Build-Schritt. Fremdbibliotheken nur für Belege, unverändert im Ordner `lib/`
  (pdf.js, pdf-lib, Tesseract mit deutschen Sprachdaten; siehe lib/README.md), geladen erst bei Bedarf.
- Tests: `node --test tests/*.test.mjs` oder `npm test` (Node 20 oder neuer). Mit `HV_ODS=/pfad/datei.ods`
  läuft zusätzlich ein Test gegen eine echte Tabelle (prüft alle Summenzeilen). Die Testdaten sind erfunden.
- **Datenschutz:** Der Ordner enthält keine echten Daten. Echte Daten liegen nur im Browser
  und in Ihrem Google Drive. Laden Sie keine ODS- oder JSON-Datei mit echten Daten ins Repository hoch.
- Aufbau:

```
index.html, config.js
core/      app.js (Rahmen, Navigation, Speicherung, Druck), store.js (Daten, Rückgängig, Zwischenspeicher),
           model.js (Datenformat, Version, Migrationen), calc.js (alle Berechnungen),
           sync.js (Abgleich/Konflikte/Versionen), drive.js (Google Drive), format.js, ui.js, widgets.js
modules/   uebersicht, matrix, journal, kostenarten, datenimport, einstellungen,
           mieter, zahlungen, kasse, einfach, bankimport, verrechnung, darlehen, offen,
           auswertung, woche, jahreswechsel, belege  (+ module.js = Liste)
css/       app.css (Bildschirm), druck.css (A4)
lib/       Fremdbibliotheken für die Belegablage
tests/     automatische Tests
docs/      MODUL_ENTWICKELN.md
```

Siehe **docs/MODUL_ENTWICKELN.md** für neue Module und **docs/ANLEITUNG_GITHUB_PAGES.md** für die Veröffentlichung.

**Neu in 4.7.0:** Mieterwechsel („⇄ Nachfolger eintragen“ unter Mieter & Verträge: Vormieter endet am Tag vor dem
Einzug, Nachmieter bekommt eigene Zeilen direkt darunter), Leerstand von Monat bis Monat (Mietampel „L“ statt rot),
Telefonbuch mit Suche (unter „Mehr“, Suche auch nach Teilen einer Nummer, „Mieter übernehmen“), Ladebalken beim Start,
Versionsanzeige unter der Kopfleiste. Datenformat 6.
