# Hausverwaltung MCP

Ein kleiner Dienst, über den Claude die Daten der Hausverwaltungs-App lesen kann: Buchungen, Monatsmatrix,
Mietampel, Mieterkonten, offene Punkte, Jahresauswertung mit Steuerliste, Vermögen und interne Verrechnung.
Er läuft als Cloudflare Worker (Gratis-Tarif) und liest die Datei `hausverwaltung-daten.json` aus dem
Google-Drive-Ordner „Hausverwaltung“. Gerechnet wird mit demselben Code wie in der App (`core/`, `modules/*/rechnen.js`).

**Ändern nur mit Vorschau und Bestätigung.** Die Lese-Werkzeuge ändern nichts. Zum Schreiben gibt es bisher zwei Änderungen
(Buchung anlegen, „zu tun“ setzen), siehe [Schreibmodus](#schreibmodus).

## Sicherheit

- Im Code stehen keine Schlüssel und keine E-Mail-Adressen. Alles Geheime liegt nur in den Cloudflare-Einstellungen.
- Anmelden kann sich nur das Google-Konto aus `ERLAUBTE_EMAIL`.
- Google-Berechtigung `drive.file`: Der Dienst sieht nur Dateien, die die App angelegt hat, nicht den Rest von Drive.
- Die Google-Token werden verschlüsselt in Cloudflare KV gespeichert (Bibliothek `@cloudflare/workers-oauth-provider`).
- Mieternamen und Beträge gelangen beim Abfragen in den Chat mit Claude.

## Einrichtung (einmalig)

### 1. Cloudflare-Konto
Auf dash.cloudflare.com ein kostenloses Konto anlegen. Unter **Workers & Pages** steht deine Subdomain (`NAME.workers.dev`).
Der Dienst ist danach erreichbar unter `https://hausverwaltung-mcp.NAME.workers.dev`.

### 2. Zweite OAuth-Client-ID bei Google
In der Google Cloud Console, im **selben Projekt** wie die Client-ID der App:
1. **APIs & Dienste → Anmeldedaten → Anmeldedaten erstellen → OAuth-Client-ID**, Typ **Webanwendung**, Name „Hausverwaltung MCP“.
2. **Autorisierte Weiterleitungs-URI:** `https://hausverwaltung-mcp.NAME.workers.dev/callback`
3. Client-ID und Clientschlüssel notieren (nicht weitergeben).
4. **OAuth-Zustimmungsbildschirm → Veröffentlichungsstatus „In Produktion“**. Im Testmodus läuft die Anmeldung nach 7 Tagen ab.

### 3. Worker aus GitHub bauen lassen
1. Cloudflare: **Workers & Pages → Erstellen → Repository importieren** und GitHub verbinden, Repository `hausverwaltung` wählen.
2. Projektname: `hausverwaltung-mcp`. **Stammverzeichnis (Root directory): `mcp`**. Build-Befehl leer lassen, Deploy-Befehl `npx wrangler deploy`. Branch: `main`.
3. Nach dem ersten Deploy: **Einstellungen → Variablen und Geheimnisse**, drei Einträge, jeweils Typ **Geheimnis (Secret)**:
   - `GOOGLE_CLIENT_ID`: Client-ID aus Schritt 2
   - `GOOGLE_CLIENT_SECRET`: Clientschlüssel aus Schritt 2
   - `ERLAUBTE_EMAIL`: das Google-Konto, mit dem die App verbunden ist
4. Danach einmal **Neu bereitstellen**. Unter `https://hausverwaltung-mcp.NAME.workers.dev/` erscheint eine kurze Startseite.

Den KV-Speicher `OAUTH_KV` legt wrangler beim ersten Deploy selbst an.

### 4. Connector in Claude
**Claude → Einstellungen → Connectors → Eigenen Connector hinzufügen**
- Name: `Hausverwaltung`
- URL: `https://hausverwaltung-mcp.NAME.workers.dev/mcp`

Dann auf **Verbinden** klicken, mit dem Google-Konto der App anmelden und zustimmen.

## Werkzeuge

| Werkzeug | Inhalt |
|---|---|
| `stand` | letzte Sicherung, Revision, Bereiche, Konten, Personen |
| `uebersicht` | Ergebnis je Bereich, Forderungen, Kontostände, Hinweise (wie die Startseite) |
| `buchungen_suchen` | Journal durchsuchen (Text, Zeitraum, Bereich, Kostenart, Mieter, Status) |
| `monatsmatrix` | Monatsmatrix eines Bereichs und Jahres |
| `mietampel` | Mietstatus je Mieter und Monat |
| `mieterkonto` | Soll, Zahlungen und Saldo eines Mieters |
| `offene_punkte` | offene Aufgaben und Handlungsbedarf |
| `jahresauswertung` | Jahressummen, auf Wunsch mit Steuerliste (Anlage V) |
| `vermoegen` | Konten, Forderungen, Restschulden zum Stichtag |
| `verrechnung` | interne Verrechnung zwischen den Bereichen |
| `kostenarten` | Liste der Kostenarten |
| `buchung_anlegen_vorschau` | neue Buchung vorbereiten (schreibt nichts) |
| `zu_tun_vorschau` | „zu tun“ an einer Buchung setzen oder abhaken – vorbereiten (schreibt nichts) |
| `aenderung_bestaetigen` | eine gezeigte Vorschau speichern |

## Schreibmodus

Jede Änderung läuft in zwei Schritten:

1. **Vorschau.** Ein `…_vorschau`-Werkzeug rechnet die Änderung mit dem Code der App aus (z. B. Aufteilung einer Mietzahlung
   in Kaltmiete und Nebenkosten) und zeigt, was sich ändern würde: neue oder geänderte Buchungen, Monatssumme vorher/nachher,
   Hinweise wie „gleiche Buchung gibt es schon“. In den Daten wird **nichts** geändert. Die Vorschau bekommt eine `vorschauId`
   und gilt 15 Minuten (gemerkt in Cloudflare KV).
2. **Bestätigen.** Erst nach deinem Ja ruft Claude `aenderung_bestaetigen` mit dieser Id auf. Claude fragt dafür außerdem
   um Erlaubnis, weil das Werkzeug nicht als „nur lesen“ gekennzeichnet ist. Dann:
   - Prüfung, dass das Google-Konto in `ERLAUBTE_EMAIL` steht und die Vorschau von diesem Konto stammt.
   - **Sperre:** Hat sich die Datei seit der Vorschau geändert (Revision oder Änderungszeit in Drive), wird abgelehnt und nichts gespeichert.
   - **Sicherung:** Der bisherige Stand wird als `Versionen/daten_JJJJ-MM-TT_HH-MM-SS.json` abgelegt, wie in der App
     (Grund „Vor Änderung über Claude: …“). Wiederherstellen geht in der App unter Einstellungen → „Versionen anzeigen“.
   - Speichern mit Revision + 1, Gerät „Claude (MCP)“, Eintrag im Änderungsverlauf „… (über Claude)“.
   - Jede Vorschau gilt nur einmal.

Die App merkt die neue Revision: Beim nächsten Öffnen lädt sie den neuen Stand. Hat sie gerade ungesicherte Änderungen,
fragt sie beim Sichern wie gewohnt, welcher Stand gelten soll (nichts wird still überschrieben).
Alte Versionen räumt weiterhin die App auf (Einstellung „Versionen im Verlauf behalten“).

## Entwicklung

```
cd mcp
npm install
npm test           # Tests mit erfundenen Daten
npx wrangler dev   # lokal; Werte für die drei Geheimnisse in mcp/.dev.vars (nicht einchecken)
```
