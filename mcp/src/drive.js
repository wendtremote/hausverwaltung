// Liest den Datenstand der App aus Google Drive (Datei "hausverwaltung-daten.json" im Ordner "Hausverwaltung").
// Gleiche Datei wie in core/drive.js; der Zugang liest nur.
import { migriere } from '../../core/model.js';

const API = 'https://www.googleapis.com/drive/v3';
const ORDNER = 'Hausverwaltung';
const DATEI = 'hausverwaltung-daten.json';

export class DriveFehler extends Error {
  constructor(text, status) { super(text); this.status = status; }
}

async function anfrage(token, url) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new DriveFehler(`Google Drive meldet ${r.status}: ${text.slice(0, 200)}`, r.status);
  }
  return r;
}

async function suche(token, q) {
  const url = `${API}/files?q=${encodeURIComponent(q + ' and trashed=false')}&fields=files(id,name,modifiedTime,appProperties)&spaces=drive&orderBy=modifiedTime desc`;
  return (await (await anfrage(token, url)).json()).files || [];
}

/** Lädt die Daten der App. Liefert { daten, datei: {id, geaendert, revision} } */
export async function ladeDaten(token) {
  const ordner = await suche(token, `name='${ORDNER}' and mimeType='application/vnd.google-apps.folder'`);
  let dateien = [];
  for (const o of ordner) {
    dateien = await suche(token, `name='${DATEI}' and '${o.id}' in parents`);
    if (dateien.length) break;
  }
  if (!dateien.length) dateien = await suche(token, `name='${DATEI}'`);
  if (!dateien.length) {
    throw new DriveFehler(`Die Datei ${DATEI} wurde nicht gefunden. Ist die App mit diesem Google-Konto verbunden und hat sie schon einmal gesichert?`, 404);
  }
  const f = dateien[0];
  const roh = await (await anfrage(token, `${API}/files/${f.id}?alt=media`)).json();
  return {
    daten: migriere(roh),
    datei: { id: f.id, geaendert: f.modifiedTime, revision: Number(f.appProperties?.revision ?? roh.meta?.revision ?? 0) },
  };
}
