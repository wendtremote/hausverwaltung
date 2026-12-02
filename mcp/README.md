# Hausverwaltung MCP (nur lesen)

Ein kleiner Dienst, über den Claude die Daten der Hausverwaltungs-App lesen kann: Buchungen, Monatsmatrix,
Mietampel, Mieterkonten, offene Punkte, Jahresauswertung mit Steuerliste, Vermögen und interne Verrechnung.
Er läuft als Cloudflare Worker (Gratis-Tarif) und liest die Datei `hausverwaltung-daten.json` aus dem
Google-Drive-Ordner „Hausverwaltung“. Gerechnet wird mit demselben Code wie in der App (`core/`, `modules/*/rechnen.js`).

**Er ändert nichts.** Alle Werkzeuge sind als „nur lesen“ gekennzeichnet. Schreiben kommt später und nur mit Bestätigung.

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

## Entwicklung

```
cd mcp
npm install
npm test           # Tests mit erfundenen Daten
npx wrangler dev   # lokal; Werte für die drei Geheimnisse in mcp/.dev.vars (nicht einchecken)
```
