// ODS-Datei lesen – ohne fremde Bibliotheken (ZIP entpacken + XML auswerten).
// Läuft im Browser und in Node (für Tests).

/** Liest eine Datei aus einem ZIP-Archiv (ODS ist ein ZIP). */
export async function zipDatei(buffer, name) {
  const b = new Uint8Array(buffer);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // Ende des zentralen Verzeichnisses suchen
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Keine gültige ODS-Datei (ZIP-Verzeichnis fehlt).');
  const anzahl = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < anzahl; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const methode = dv.getUint16(p + 10, true);
    const groesse = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const kommLen = dv.getUint16(p + 32, true);
    const lokal = dv.getUint32(p + 42, true);
    const dname = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    if (dname === name) {
      const lnLen = dv.getUint16(lokal + 26, true);
      const leLen = dv.getUint16(lokal + 28, true);
      const start = lokal + 30 + lnLen + leLen;
      const daten = b.subarray(start, start + groesse);
      if (methode === 0) return dec.decode(daten);
      if (methode !== 8) throw new Error('Unbekannte Kompression in ODS-Datei');
      const ds = new DecompressionStream('deflate-raw');
      const strom = new Blob([daten]).stream().pipeThrough(ds);
      return await new Response(strom).text();
    }
    p += 46 + nameLen + extraLen + kommLen;
  }
  return null;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function entity(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1));
    return ENT[e] ?? m;
  });
}
function attrs(s) {
  const o = {};
  for (const m of s.matchAll(/([\w:.-]+)="([^"]*)"/g)) o[m[1]] = entity(m[2]);
  return o;
}

/** Namen aller Tabellenblätter */
export function blattNamen(xml) {
  return [...xml.matchAll(/<table:table\s[^>]*table:name="([^"]*)"/g)].map(m => entity(m[1]));
}

/** Änderungsdatum aus meta.xml (dc:date), falls vorhanden */
export function metaDatum(metaXml) {
  const m = metaXml?.match(/<dc:date>([^<]+)<\/dc:date>/);
  return m ? m[1].slice(0, 10) : null;
}

/**
 * Ein Blatt als Raster: rows[r][c] = {wert, text, formel, kommentar, typ}
 * Wiederholte leere Zeilen/Spalten werden begrenzt.
 */
export function leseBlatt(xml, blatt, { maxSpalten = 40 } = {}) {
  const kopf = new RegExp(`<table:table\\s[^>]*table:name="${blatt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`);
  const m = kopf.exec(xml);
  if (!m) throw new Error('Blatt nicht gefunden: ' + blatt);
  const start = m.index + m[0].length;
  const ende = xml.indexOf('</table:table>', start);
  const teil = xml.slice(start, ende);
  const zeilen = [];
  let zeile = null, zeileWdh = 1, zelle = null, zelleWdh = 1, inAnn = 0, absatz = null;
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let t;
  const zelleFertig = () => {
    const a = zelle.a;
    const typ = a['office:value-type'] || '';
    const roh = a['office:value'];
    const z = {
      typ,
      wert: roh !== undefined && (typ === 'float' || typ === 'currency' || typ === 'percentage') ? Number(roh) : null,
      text: zelle.p.join('\n'),
      formel: a['table:formula'] || null,
      kommentar: zelle.ann.length ? zelle.ann.join('\n').trim() : null,
    };
    const leer = z.wert === null && !z.text && !z.kommentar;
    const n = leer ? Math.min(zelleWdh, Math.max(0, maxSpalten - zeile.length)) : zelleWdh;
    for (let i = 0; i < n; i++) zeile.push(z);
    zelle = null;
  };
  while ((t = re.exec(teil))) {
    if (t[5] !== undefined) { if (absatz !== null) absatz.push(entity(t[5])); continue; }
    const [, schluss, name, attrText, selbst] = t;
    if (!schluss) {
      const a = attrs(attrText || '');
      if (name === 'table:table-row') {
        zeile = []; zeileWdh = +(a['table:number-rows-repeated'] || 1);
        if (selbst) { zeilen.push([]); zeile = null; }
      } else if (name === 'table:table-cell' || name === 'table:covered-table-cell') {
        zelle = { a, p: [], ann: [] }; zelleWdh = +(a['table:number-columns-repeated'] || 1);
        if (selbst) zelleFertig();
      } else if (name === 'office:annotation') { if (!selbst) inAnn++; }
      else if (name === 'text:p') { if (selbst) { zelle && (inAnn ? zelle.ann : zelle.p).push(''); } else absatz = []; }
      else if (name === 'text:s' && absatz) absatz.push(' '.repeat(+(a['text:c'] || 1)));
      else if ((name === 'text:tab') && absatz) absatz.push('\t');
      else if (name === 'text:line-break' && absatz) absatz.push('\n');
    } else {
      if (name === 'text:p' && absatz) {
        if (zelle) (inAnn ? zelle.ann : zelle.p).push(absatz.join(''));
        absatz = null;
      } else if (name === 'office:annotation') inAnn--;
      else if ((name === 'table:table-cell' || name === 'table:covered-table-cell') && zelle) zelleFertig();
      else if (name === 'table:table-row' && zeile) {
        // abschließende leere Zellen abschneiden
        while (zeile.length && zeile.at(-1).wert === null && !zeile.at(-1).text && !zeile.at(-1).kommentar) zeile.pop();
        const n = zeile.length ? zeileWdh : Math.min(zeileWdh, 2);
        for (let i = 0; i < n; i++) zeilen.push(zeile);
        zeile = null;
      }
    }
  }
  return zeilen;
}
