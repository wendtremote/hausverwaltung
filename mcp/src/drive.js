// Liest den Datenstand der App aus Google Drive (Datei "hausverwaltung-daten.json" im Ordner "Hausverwaltung").
// Gleiche Datei und gleiches Vorgehen wie in core/drive.js (Revision in appProperties, Sicherung im Ordner "Versionen").
import { migriere } from '../../core/model.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const VERSIONEN = 'Versionen';
const ORDNER = 'Hausverwaltung';
const DATEI = 'hausverwaltung-daten.json';

export class DriveFehler extends Error {
  constructor(text, status) { super(text); this.status = status; }
}

async function anfrage(token, url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { Authorization: `Bearer ${token}`, ...(opt.headers || {}) } });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new DriveFehler(`Google Drive meldet ${r.status}: ${text.slice(0, 200)}`, r.status);
  }
  return r;
}

async function suche(token, q) {
  const url = `${API}/files?q=${encodeURIComponent(q + ' and trashed=false')}&fields=files(id,name,modifiedTime,appProperties,parents)&spaces=drive&orderBy=modifiedTime desc`;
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
    datei: { id: f.id, geaendert: f.modifiedTime, revision: Number(f.appProperties?.revision ?? roh.meta?.revision ?? 0), ordnerId: f.parents?.[0] ?? null },
  };
}

/** Aktueller Stand der Datei in Drive (für die Sperre gegen gleichzeitige Änderungen) */
export async function holeMeta(token, id) {
  const m = await (await anfrage(token, `${API}/files/${id}?fields=id,modifiedTime,appProperties,parents`)).json();
  return { id, geaendert: m.modifiedTime, revision: Number(m.appProperties?.revision ?? 0), ordnerId: m.parents?.[0] ?? null };
}

/** Lädt die Datei so, wie sie gespeichert ist (ohne Migration), z. B. für die Sicherung */
export async function ladeRoh(token, id) {
  return (await anfrage(token, `${API}/files/${id}?alt=media`)).json();
}

function multipart(meta, daten) {
  const grenze = 'hv' + crypto.randomUUID().replace(/-/g, '');
  const body = `--${grenze}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`
    + `--${grenze}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(daten)}\r\n--${grenze}--`;
  return { body, headers: { 'Content-Type': `multipart/related; boundary=${grenze}` } };
}

async function ordnerFinden(token, name, parent) {
  const t = await suche(token, `name='${name}' and mimeType='application/vnd.google-apps.folder' and '${parent}' in parents`);
  if (t[0]) return t[0].id;
  const r = await anfrage(token, `${API}/files?fields=id`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }),
  });
  return (await r.json()).id;
}

/** Zeitstempel für Dateinamen in deutscher Zeit, wie die App: 2026-12-02_10-35-00 */
function stempel(jetzt) {
  const t = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(jetzt).map(x => [x.type, x.value]));
  return `${t.year}-${t.month}-${t.day}_${t.hour}-${t.minute}-${t.second}`;
}

/** Sicherung im Ordner "Versionen" neben der Datendatei anlegen (gleiches Format wie in der App) */
export async function legeVersionAn(token, ordnerId, daten, { grund, jetzt = new Date() }) {
  if (!ordnerId) throw new DriveFehler('Der Ordner der Datendatei ist unbekannt, deshalb kann keine Sicherung angelegt werden. Es wurde nichts geändert.', 500);
  const o = await ordnerFinden(token, VERSIONEN, ordnerId);
  const name = `daten_${stempel(jetzt)}.json`;
  const mp = multipart({ name, parents: [o], mimeType: 'application/json', appProperties: { grund: grund.slice(0, 100), revision: String(daten.meta?.revision ?? '') } }, daten);
  const r = await anfrage(token, `${UPLOAD}/files?uploadType=multipart&fields=id,name`, { method: 'POST', ...mp });
  return r.json();
}

/** Datendatei überschreiben und neue Revision vermerken (wie GoogleDriveBackend.speichere) */
export async function speichereDaten(token, id, daten, { revision }) {
  const appProperties = { revision: String(revision), geraet: String(daten.meta?.geraet || '').slice(0, 100) };
  const mp = multipart({ appProperties }, daten);
  const r = await anfrage(token, `${UPLOAD}/files/${id}?uploadType=multipart&fields=id,modifiedTime`, { method: 'PATCH', ...mp });
  const m = await r.json();
  return { revision, geaendert: m.modifiedTime };
}
