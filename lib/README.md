# Fremdbibliotheken (unverändert, nur für die Belegablage)

Werden erst geladen, wenn sie gebraucht werden (Beleg hochladen bzw. Beleg-PDF erstellen).
Alles läuft im Browser, kein Beleg verlässt das Gerät (außer in Ihr eigenes Google Drive).

| Ordner | Bibliothek | Version | Lizenz | Zweck |
|---|---|---|---|---|
| pdfjs/ | pdf.js (Mozilla) | 3.11.174 | Apache-2.0 | Text aus PDF lesen, Seiten für die Texterkennung zeichnen |
| pdf-lib/ | pdf-lib | 1.17.1 | MIT | Beleg-PDF mit Deckblatt und Inhaltsverzeichnis zusammenstellen |
| tesseract/ | tesseract.js, tesseract.js-core | 5.1.1 | Apache-2.0 | Texterkennung (OCR) für Scans und Fotos |
| tesseract/lang/ | deutsche Sprachdaten (4.0.0_best_int) | 1.0.0 | Apache-2.0 | |

Aktualisieren: Dateien aus den npm-Paketen gleichen Namens (Ordner `dist`/`build`) ersetzen.
