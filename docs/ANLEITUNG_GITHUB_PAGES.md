# Die App auf GitHub Pages stellen – Schritt für Schritt

GitHub Pages ist kostenlos. Danach erreichen Sie die App von jedem Gerät unter einer festen Adresse, z. B.
`https://ihrname.github.io/hausverwaltung/`.

**Wichtig zum Datenschutz:** Ins Internet kommt nur der Programmcode. Ihre Zahlen und Namen liegen nur
in Ihrem Browser und in Ihrem Google Drive. Laden Sie also **keine** `.ods`- oder `.json`-Datei mit echten
Daten zu GitHub hoch, nur den Inhalt dieses App-Ordners.

Rechnen Sie mit etwa 20 Minuten.

---

## Schritt 1: GitHub-Konto anlegen

1. <https://github.com/signup> öffnen.
2. E-Mail-Adresse, Passwort und einen **Benutzernamen** eingeben. Der Benutzername steht später in der
   Adresse der App (z. B. `ihrname` → `ihrname.github.io`). Kurz und ohne Umlaute wählen.
3. Den Bestätigungscode aus der E-Mail eingeben. Den kostenlosen Tarif („Free“) wählen.

## Schritt 2: Ein Repository (Projektordner) anlegen

1. Oben rechts auf **+** → **New repository** klicken.
2. **Repository name:** `hausverwaltung`
3. **Public** auswählen (bei „Private“ kostet GitHub Pages Geld).
4. Ein Häkchen bei **Add a README file** setzen.
5. **Create repository** klicken.

## Schritt 3: Die Dateien hochladen

1. Die Datei `Hausverwaltung-App.zip` auf Ihrem Computer entpacken (Rechtsklick → „Alle extrahieren“).
2. Den entstandenen Ordner `Hausverwaltung-App` öffnen. Darin liegen u. a. `index.html`, `config.js`
   und die Ordner `core`, `css`, `modules`, `docs`, `tests`.
3. Auf GitHub im Repository auf **Add file** → **Upload files** klicken.
4. **Den Inhalt** des Ordners (alle Dateien und Unterordner, nicht den Ordner selbst) in das Fenster ziehen.
   Prüfen: In der Liste muss `index.html` direkt auftauchen, nicht `Hausverwaltung-App/index.html`.
5. Unten auf **Commit changes** klicken und warten, bis alles hochgeladen ist.

## Schritt 4: GitHub Pages einschalten

1. Im Repository oben auf **Settings** (Zahnrad) klicken.
2. Links auf **Pages** klicken.
3. Bei **Source** „Deploy from a branch“ wählen, bei **Branch** `main` und `/ (root)`, dann **Save**.
4. Ein bis zwei Minuten warten und die Seite neu laden. Oben erscheint
   „Your site is live at **https://ihrname.github.io/hausverwaltung/**“.
5. Die Adresse anklicken. Die App sollte erscheinen (noch ohne Daten).

## Schritt 5: Die Adresse bei Google eintragen

Die Google-Einrichtung aus dem README (Abschnitt 2) erst bis zum Punkt „OAuth-Client-ID“ durchführen. Dort:

1. Bei **Autorisierte JavaScript-Quellen** auf **URI hinzufügen** klicken und
   `https://ihrname.github.io` eintragen, **ohne** `/hausverwaltung` und ohne Schrägstrich am Ende.
2. **Speichern**. Die Änderung kann bei Google bis zu 5 Minuten dauern.
3. Die **Client-ID** kopieren.

## Schritt 6: Client-ID in die App eintragen

Am einfachsten einmal für alle Geräte:

1. Auf GitHub im Repository die Datei **config.js** anklicken, dann oben rechts auf den **Stift** (Bearbeiten).
2. Zwischen die beiden Hochkommas die Client-ID einfügen, z. B.
   `window.HV_CONFIG = { googleClientId: '1234567890-abc.apps.googleusercontent.com' };`
3. **Commit changes** klicken. Nach ein bis zwei Minuten ist die Änderung online.

(Die Client-ID ist kein Geheimnis. Sie darf öffentlich sein, Zugriff auf Ihr Drive bekommt nur, wer sich
mit Ihrem Google-Konto anmeldet.)

## Schritt 7: Erster Start

1. Die App-Adresse öffnen und **Mit Drive verbinden** klicken, mit Ihrem Google-Konto anmelden, zulassen.
2. Menü **Import** → die ODS-Datei hineinziehen → **Übernehmen**.
3. Oben rechts **Jetzt sichern**. Ab jetzt liegen die Daten in Ihrem Google Drive im Ordner „Hausverwaltung“.
4. Auf Tablet und Handy dieselbe Adresse öffnen, verbinden, fertig. Tipp: Im Browser-Menü
   „Zum Startbildschirm hinzufügen“ wählen, dann gibt es ein App-Symbol.

## Spätere Updates

Neue Versionen der App laden Sie genauso hoch (Schritt 3). GitHub fragt nicht nach, sondern ersetzt
gleichnamige Dateien. Die Datei `config.js` mit Ihrer Client-ID dabei **nicht** überschreiben
(einfach nicht mit hochladen) oder danach wieder eintragen.

## Wenn etwas nicht klappt

| Meldung | Lösung |
|---|---|
| Seite zeigt 404 | Ein paar Minuten warten. Prüfen, dass `index.html` direkt im Repository liegt (Schritt 3.4). |
| „Fehler 400: redirect_uri_mismatch“ oder „origin not allowed“ | In Schritt 5 die Adresse genau so eintragen: `https://ihrname.github.io`, ohne Pfad. 5 Minuten warten. |
| „Zugriff blockiert: App wurde nicht überprüft“ / „access_denied“ | Im Google-Zustimmungsbildschirm Ihr Konto als **Testnutzer** eintragen. |
| „Google hat diese App nicht überprüft“ | Normal bei eigenen Apps: „Erweitert“ → „Weiter zu Hausverwaltung“. |
