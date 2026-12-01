// Google-Drive-Backend: Anmeldung über Google Identity Services, Zugriff über die Drive-REST-API.
// Berechtigung "drive.file": die App sieht nur Dateien, die sie selbst angelegt hat.

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
// Optional (Belegablage): voller Drive-Zugriff, damit auch von Hand in den Belege-Ordner kopierte Dateien erkannt werden
const SCOPE_VOLL = 'https://www.googleapis.com/auth/drive';
const VOLL_KEY = 'hv.google.voll';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const ORDNER = 'Hausverwaltung';
const VERSIONEN = 'Versionen';
const DATEI = 'hausverwaltung-daten.json';
const TOKEN_KEY = 'hv.google.token';

function ladeSkript(src) {
  return new Promise((ok, fehler) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = ok; s.onerror = () => fehler(new Error('Google-Anmeldung konnte nicht geladen werden (Internet?)'));
    document.head.appendChild(s);
  });
}

export class GoogleDriveBackend {
  constructor(clientId) {
    this.clientId = clientId;
    this.token = null;
    this.ablauf = 0;
    this.ids = {};
    try {
      const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
      if (t && t.ablauf > Date.now() + 60000) { this.token = t.token; this.ablauf = t.ablauf; }
    } catch { /* egal */ }
  }

  get angemeldet() { return !!this.token && this.ablauf > Date.now() + 30000; }

  /** Voller Drive-Zugriff (nur für die Belegablage nötig) */
  get vollzugriff() { try { return localStorage.getItem(VOLL_KEY) === '1'; } catch { return false; } }
  set vollzugriff(an) { try { an ? localStorage.setItem(VOLL_KEY, '1') : localStorage.removeItem(VOLL_KEY); } catch { /* egal */ } }

  /** Muss bei erstmaliger Anmeldung aus einem Klick heraus aufgerufen werden (Popup). */
  async anmelden({ stumm = false } = {}) {
    if (!this.clientId) throw new Error('Keine Google-Client-ID eingetragen (Einstellungen → Google Drive).');
    await ladeSkript('https://accounts.google.com/gsi/client');
    return new Promise((ok, fehler) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: this.vollzugriff ? SCOPE + ' ' + SCOPE_VOLL : SCOPE,
        prompt: stumm ? '' : undefined,
        callback: antwort => {
          if (antwort.error) return fehler(new Error('Google-Anmeldung fehlgeschlagen: ' + antwort.error));
          this.token = antwort.access_token;
          this.ablauf = Date.now() + (antwort.expires_in || 3600) * 1000;
          try { localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: this.token, ablauf: this.ablauf })); } catch { /* egal */ }
          ok();
        },
        error_callback: e => fehler(new Error(e?.type === 'popup_closed' ? 'Anmeldefenster wurde geschlossen.' : 'Anmeldung nicht möglich: ' + (e?.message || e?.type))),
      });
      client.requestAccessToken();
    });
  }

  abmelden() {
    if (this.token && globalThis.google?.accounts?.oauth2) google.accounts.oauth2.revoke(this.token, () => {});
    this.token = null; this.ablauf = 0; this.ids = {};
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* egal */ }
  }

  async anfrage(url, opt = {}) {
    if (!this.angemeldet) throw Object.assign(new Error('Google-Anmeldung abgelaufen. Bitte neu verbinden.'), { code: 'auth' });
    const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + this.token, ...(opt.headers || {}) } });
    if (r.status === 401) { this.token = null; throw Object.assign(new Error('Google-Anmeldung abgelaufen. Bitte neu verbinden.'), { code: 'auth' }); }
    if (!r.ok) throw new Error(`Google Drive meldet Fehler ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r;
  }

  async suche(q, felder = 'files(id,name,modifiedTime,appProperties,createdTime)', extra = '') {
    const url = `${API}/files?q=${encodeURIComponent(q + ' and trashed=false')}&fields=${encodeURIComponent(felder)}&spaces=drive&pageSize=200${extra}`;
    return (await (await this.anfrage(url)).json()).files;
  }

  async ordner(name, parent) {
    const key = (parent || 'root') + '/' + name;
    if (this.ids[key]) return this.ids[key];
    const q = `name='${name}' and mimeType='application/vnd.google-apps.folder'` + (parent ? ` and '${parent}' in parents` : '');
    const treffer = await this.suche(q);
    let id = treffer[0]?.id;
    if (!id) {
      const r = await this.anfrage(`${API}/files?fields=id`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: parent ? [parent] : undefined }),
      });
      id = (await r.json()).id;
    }
    return (this.ids[key] = id);
  }

  async dateiId() {
    if (this.ids.datei) return this.ids.datei;
    const o = await this.ordner(ORDNER);
    const t = await this.suche(`name='${DATEI}' and '${o}' in parents`);
    return (this.ids.datei = t[0]?.id || null);
  }

  async holeMeta() {
    const id = await this.dateiId();
    if (!id) return null;
    const r = await this.anfrage(`${API}/files/${id}?fields=id,modifiedTime,appProperties`);
    const m = await r.json();
    return { id, revision: Number(m.appProperties?.revision ?? 0), geaendert: m.modifiedTime, geraet: m.appProperties?.geraet };
  }

  async lade() {
    const id = await this.dateiId();
    const r = await this.anfrage(`${API}/files/${id}?alt=media`);
    return { daten: await r.json() };
  }

  multipart(meta, daten) {
    const grenze = 'hv' + Math.random().toString(36).slice(2);
    const body = `--${grenze}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
      `--${grenze}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(daten)}\r\n--${grenze}--`;
    return { body, headers: { 'Content-Type': `multipart/related; boundary=${grenze}` } };
  }

  async speichere(daten, { revision }) {
    const id = await this.dateiId();
    const appProperties = { revision: String(revision), geraet: (daten.meta?.geraet || '').slice(0, 100) };
    let r;
    if (id) {
      const mp = this.multipart({ appProperties }, daten);
      r = await this.anfrage(`${UPLOAD}/files/${id}?uploadType=multipart&fields=id,modifiedTime`, { method: 'PATCH', ...mp });
    } else {
      const o = await this.ordner(ORDNER);
      const mp = this.multipart({ name: DATEI, parents: [o], mimeType: 'application/json', appProperties }, daten);
      r = await this.anfrage(`${UPLOAD}/files?uploadType=multipart&fields=id,modifiedTime`, { method: 'POST', ...mp });
    }
    const m = await r.json();
    this.ids.datei = m.id;
    return { revision, geaendert: m.modifiedTime };
  }

  async legeVersionAn(daten, { grund }) {
    const o = await this.ordner(VERSIONEN, await this.ordner(ORDNER));
    const z = new Date();
    const p = n => String(n).padStart(2, '0');
    const name = `daten_${z.getFullYear()}-${p(z.getMonth() + 1)}-${p(z.getDate())}_${p(z.getHours())}-${p(z.getMinutes())}-${p(z.getSeconds())}.json`;
    const mp = this.multipart({ name, parents: [o], mimeType: 'application/json', appProperties: { grund, revision: String(daten.meta?.revision ?? '') } }, daten);
    await this.anfrage(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', ...mp });
  }

  async listeVersionen() {
    const o = await this.ordner(VERSIONEN, await this.ordner(ORDNER));
    const t = await this.suche(`'${o}' in parents`, 'files(id,name,createdTime,appProperties)', '&orderBy=createdTime%20desc');
    return t.map(f => ({ id: f.id, name: f.appProperties?.grund || f.name, zeit: f.createdTime, revision: f.appProperties?.revision, datei: f.name }));
  }

  async ladeVersion(id) {
    return (await this.anfrage(`${API}/files/${id}?alt=media`)).json();
  }

  async loescheVersion(id) {
    await this.anfrage(`${API}/files/${id}`, { method: 'DELETE' });
  }

  // ---------- Dateien für die Belegablage ----------
  /** Ordnerpfad unterhalb von "Hausverwaltung" anlegen/finden, z. B. ['Belege', '2026', 'Haus 1'] */
  async ordnerPfad(teile) {
    let id = await this.ordner(ORDNER);
    for (const t of teile) id = await this.ordner(t.replace(/'/g, ''), id);
    return id;
  }

  async ladeHoch(blob, { name, ordnerId, mime }) {
    const grenze = 'hv' + Math.random().toString(36).slice(2);
    const meta = { name, parents: [ordnerId], mimeType: mime || blob.type || 'application/octet-stream' };
    const body = new Blob([`--${grenze}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${grenze}\r\nContent-Type: ${meta.mimeType}\r\n\r\n`, blob, `\r\n--${grenze}--`]);
    const r = await this.anfrage(`${UPLOAD}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`, { method: 'POST', body, headers: { 'Content-Type': `multipart/related; boundary=${grenze}` } });
    return r.json();
  }

  /** Umbenennen und/oder in einen anderen Ordner verschieben */
  async verschiebe(id, { name, ordnerId }) {
    let url = `${API}/files/${id}?fields=id,name,parents,webViewLink`;
    if (ordnerId) {
      const alt = await (await this.anfrage(`${API}/files/${id}?fields=parents`)).json();
      url += `&addParents=${ordnerId}&removeParents=${(alt.parents || []).join(',')}`;
    }
    const r = await this.anfrage(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(name ? { name } : {}) });
    return r.json();
  }

  async ladeDatei(id) { return (await this.anfrage(`${API}/files/${id}?alt=media`)).blob(); }

  /** Alle Dateien unterhalb eines Ordners (rekursiv) mit Pfad */
  async dateienUnter(ordnerId, pfad = []) {
    const out = [];
    const eintraege = await this.suche(`'${ordnerId}' in parents`, 'files(id,name,mimeType,size,modifiedTime,webViewLink)');
    for (const e of eintraege) {
      if (e.mimeType === 'application/vnd.google-apps.folder') out.push(...await this.dateienUnter(e.id, [...pfad, e.name]));
      else out.push({ ...e, pfad });
    }
    return out;
  }
}
