// Wo die Beleg-Dateien liegen: in Google Drive (wenn verbunden) oder lokal im Browser (IndexedDB).
// Beide Speicher haben dieselbe Schnittstelle: speichere, hole, lege ab, loesche.

const DB = 'hv-belege', TABELLE = 'dateien';
let dbVersprechen = null;

function db() {
  if (!dbVersprechen) {
    dbVersprechen = new Promise((ok, fehler) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(TABELLE);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { dbVersprechen = null; fehler(r.error); };
    });
  }
  return dbVersprechen;
}

async function tx(modus, fn) {
  const d = await db();
  return new Promise((ok, fehler) => {
    const t = d.transaction(TABELLE, modus);
    const ergebnis = fn(t.objectStore(TABELLE));
    t.oncomplete = () => ok(ergebnis?.result ?? ergebnis);
    t.onerror = () => fehler(t.error);
  });
}

export const lokalerSpeicher = {
  art: 'lokal',
  titel: 'nur in diesem Browser',
  async speichere(blob, { name }) {
    const id = 'lok_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    await tx('readwrite', s => s.put({ blob, name, typ: blob.type }, id));
    return { dateiId: id, speicher: 'lokal', link: null };
  },
  async hole(beleg) {
    const r = await tx('readonly', s => s.get(beleg.dateiId));
    if (!r) throw new Error('Datei nicht mehr im Browser gespeichert');
    return r.blob;
  },
  async legeAb(beleg) { return { dateiId: beleg.dateiId, link: null }; },
  async loesche(beleg) { await tx('readwrite', s => s.delete(beleg.dateiId)); },
};

export function driveSpeicher(backend) {
  return {
    art: 'drive',
    titel: 'Google Drive',
    async speichere(blob, { name, pfad = ['Belege', 'Eingang'] }) {
      const ordnerId = await backend.ordnerPfad(pfad);
      const f = await backend.ladeHoch(blob, { name, ordnerId, mime: blob.type });
      return { dateiId: f.id, speicher: 'drive', link: f.webViewLink || null };
    },
    async hole(beleg) { return backend.ladeDatei(beleg.dateiId); },
    async legeAb(beleg, { name, pfad }) {
      const ordnerId = await backend.ordnerPfad(pfad);
      const f = await backend.verschiebe(beleg.dateiId, { name, ordnerId });
      return { dateiId: f.id || beleg.dateiId, link: f.webViewLink || beleg.link };
    },
    async loesche() { /* Dateien in Drive werden nicht gelöscht, nur aus der Liste genommen */ },
  };
}

/** Speicher für neue Belege */
export function aktuellerSpeicher(app) {
  return app.backend?.angemeldet ? driveSpeicher(app.backend) : lokalerSpeicher;
}

/** Speicher, in dem ein vorhandener Beleg liegt */
export function speicherVon(app, beleg) {
  if (beleg.speicher === 'lokal') return lokalerSpeicher;
  if (!app.backend?.angemeldet) throw new Error('Dieser Beleg liegt in Google Drive. Bitte zuerst mit Google Drive verbinden.');
  return driveSpeicher(app.backend);
}
