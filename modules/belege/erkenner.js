// Texterkennung für Belege. Die Methode ist austauschbar: ERKENNER[id].erkenne(datei) → Text.
// 'browser' = kostenlos, alles im Browser (pdf.js für PDF mit Text, Tesseract für Scans/Fotos).
// 'ki' ist als Platzhalter vorgesehen: später kann hier z. B. ein KI-Dienst eingehängt werden,
// ohne dass sich an der Belegablage etwas ändert (gleiche Schnittstelle, gleiche Auswertung).

const basis = () => new URL('./', document.baseURI).href;
const geladen = new Map();

/** Klassisches Skript einmalig nachladen (liegt im Ordner lib/) */
export function ladeSkript(pfad, globalName) {
  if (globalName && window[globalName]) return Promise.resolve(window[globalName]);
  if (!geladen.has(pfad)) {
    geladen.set(pfad, new Promise((ok, fehler) => {
      const s = document.createElement('script');
      s.src = new URL(pfad, basis()).href;
      s.onload = () => ok(globalName ? window[globalName] : true);
      s.onerror = () => { geladen.delete(pfad); fehler(new Error('Konnte ' + pfad + ' nicht laden')); };
      document.head.appendChild(s);
    }));
  }
  return geladen.get(pfad);
}

export async function pdfjs() {
  const lib = await ladeSkript('lib/pdfjs/pdf.min.js', 'pdfjsLib');
  lib.GlobalWorkerOptions.workerSrc = new URL('lib/pdfjs/pdf.worker.min.js', basis()).href;
  return lib;
}

let tessWorker = null;
async function tesseract(fortschritt) {
  const T = await ladeSkript('lib/tesseract/tesseract.min.js', 'Tesseract');
  if (!tessWorker) {
    tessWorker = T.createWorker('deu', 1, {
      workerPath: new URL('lib/tesseract/worker.min.js', basis()).href,
      corePath: new URL('lib/tesseract/core', basis()).href,
      langPath: new URL('lib/tesseract/lang', basis()).href,
      gzip: true,
      logger: m => { if (m.status === 'recognizing text') fortschritt?.(`Texterkennung ${Math.round(m.progress * 100)} %`); else if (m.status) fortschritt?.(m.status.includes('load') ? 'Texterkennung wird vorbereitet …' : ''); },
    }).catch(e => { tessWorker = null; throw e; });
  }
  return tessWorker;
}

const istBild = typ => /^image\/(png|jpe?g|webp|bmp|gif)$/i.test(typ);
const istPdf = (typ, name) => typ === 'application/pdf' || /\.pdf$/i.test(name || '');

async function texterkennungBild(quelle, fortschritt) {
  const w = await tesseract(fortschritt);
  const r = await w.recognize(quelle);
  return r.data.text || '';
}

/** Text einer PDF lesen; Seiten ohne Text (Scans) werden gezeichnet und per Texterkennung gelesen */
async function pdfText(blob, { fortschritt, maxSeiten = 6, ocr = true } = {}) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const teile = [];
  const n = Math.min(doc.numPages, maxSeiten);
  for (let i = 1; i <= n; i++) {
    fortschritt?.(`Seite ${i} von ${n} wird gelesen …`);
    const seite = await doc.getPage(i);
    const inhalt = await seite.getTextContent();
    let text = '';
    let letztY = null;
    for (const t of inhalt.items) {
      const y = t.transform?.[5];
      if (letztY !== null && Math.abs(y - letztY) > 2) text += '\n'; else if (text && !text.endsWith(' ')) text += ' ';
      text += t.str; letztY = y;
    }
    if (text.replace(/\s/g, '').length < 25 && ocr) {
      const vp = seite.getViewport({ scale: 2 });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await seite.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      text = await texterkennungBild(c, fortschritt);
    }
    teile.push(text);
  }
  return { text: teile.join('\n\n'), seiten: doc.numPages };
}

export const ERKENNER = {
  browser: {
    titel: 'Im Browser (kostenlos)',
    beschreibung: 'PDF-Text wird direkt gelesen, Scans und Fotos per Texterkennung (Tesseract). Nichts verlässt das Gerät.',
    async erkenne(blob, { name = '', fortschritt } = {}) {
      const typ = blob.type || '';
      if (istPdf(typ, name)) return (await pdfText(blob, { fortschritt })).text;
      if (istBild(typ) || /\.(png|jpe?g|webp)$/i.test(name)) { fortschritt?.('Texterkennung wird vorbereitet …'); return texterkennungBild(blob, fortschritt); }
      if (/^text\//.test(typ)) return blob.text();
      return '';
    },
  },
  aus: {
    titel: 'Aus (nur Dateiname auswerten)',
    beschreibung: 'Keine Texterkennung; Vorschläge nur aus dem Dateinamen.',
    async erkenne() { return ''; },
  },
  ki: {
    titel: 'KI-Erkennung (später)',
    beschreibung: 'Vorbereitet, noch nicht eingerichtet. Bis dahin wird die Browser-Erkennung verwendet.',
    verfuegbar: false,
    async erkenne(blob, opt) { return ERKENNER.browser.erkenne(blob, opt); },
  },
};

export function erkenner(id) { return ERKENNER[id] && ERKENNER[id].verfuegbar !== false ? ERKENNER[id] : ERKENNER.browser; }
