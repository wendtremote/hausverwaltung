// Beleg-PDF je Haus und Jahr: Deckblatt, Inhaltsverzeichnis, danach alle Belege (PDF-Seiten oder Bilder).
import { ladeSkript } from './erkenner.js';
import { betrag, datum } from '../../core/format.js';

// Standardschriften in PDF kennen nur WinAnsi-Zeichen (Umlaute, ß und € gehen)
const ansi = s => String(s ?? '').replace(/[−]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF€„“”‚‘’–—…•]/g, '');

async function alsPng(blob) {
  const bild = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = bild.width; c.height = bild.height;
  c.getContext('2d').drawImage(bild, 0, 0);
  return new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer());
}

/**
 * eintraege: [{ beleg, blob }] in der gewünschten Reihenfolge.
 * Liefert Uint8Array der fertigen PDF.
 */
export async function belegPdf({ titel, unterzeile, eintraege, fortschritt }) {
  const PDFLib = await ladeSkript('lib/pdf-lib/pdf-lib.min.js', 'PDFLib');
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const pdf = await PDFDocument.create();
  pdf.setTitle(ansi(titel)); pdf.setCreator('Hausverwaltung & Vermögensspiegel');
  const schrift = await pdf.embedFont(StandardFonts.Helvetica);
  const fett = await pdf.embedFont(StandardFonts.HelveticaBold);
  const A4 = [595.28, 841.89];
  const grau = rgb(0.35, 0.35, 0.35);

  // 1. Quellen vorbereiten, um die Seitenzahlen fürs Inhaltsverzeichnis zu kennen
  const teile = [];
  for (const [i, e] of eintraege.entries()) {
    fortschritt?.(`Beleg ${i + 1} von ${eintraege.length} wird vorbereitet …`);
    const typ = e.blob?.type || e.beleg.mime || '';
    try {
      if (!e.blob) throw new Error(e.fehler || 'Datei nicht verfügbar');
      if (typ === 'application/pdf' || /\.pdf$/i.test(e.beleg.name)) {
        const quelle = await PDFDocument.load(await e.blob.arrayBuffer(), { ignoreEncryption: true });
        teile.push({ e, art: 'pdf', quelle, seiten: quelle.getPageCount() });
      } else if (/^image\//.test(typ)) {
        const bytes = /jpe?g/.test(typ) ? new Uint8Array(await e.blob.arrayBuffer()) : await alsPng(e.blob);
        teile.push({ e, art: 'bild', bild: /jpe?g/.test(typ) ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes), seiten: 1 });
      } else throw new Error('Dateityp kann nicht eingebunden werden');
    } catch (err) {
      teile.push({ e, art: 'fehlt', grund: err.message, seiten: 1 });
    }
  }

  // 2. Deckblatt
  const deck = pdf.addPage(A4);
  deck.drawText(ansi(titel), { x: 60, y: 640, size: 26, font: fett });
  if (unterzeile) deck.drawText(ansi(unterzeile), { x: 60, y: 605, size: 13, font: schrift, color: grau });
  deck.drawText(ansi(`${eintraege.length} Belege · erstellt am ${datum(new Date().toISOString().slice(0, 10))}`), { x: 60, y: 580, size: 11, font: schrift, color: grau });
  const summe = eintraege.reduce((s, e) => s + (Number(e.beleg.betrag) || 0), 0);
  if (summe) deck.drawText(ansi(`Summe der erkannten Beträge: ${betrag(summe)} €`), { x: 60, y: 560, size: 11, font: schrift, color: grau });

  // 3. Inhaltsverzeichnis (ggf. mehrere Seiten)
  const proSeite = 38;
  const tocSeiten = Math.max(1, Math.ceil(teile.length / proSeite));
  let seite = 1 + tocSeiten + 1; // erste Belegseite
  const zeilen = teile.map((t, i) => { const z = { nr: i + 1, t, seite }; seite += t.seiten; return z; });
  for (let s = 0; s < tocSeiten; s++) {
    const p = pdf.addPage(A4);
    let y = 780;
    p.drawText(s ? 'Inhaltsverzeichnis (Fortsetzung)' : 'Inhaltsverzeichnis', { x: 50, y, size: 16, font: fett }); y -= 28;
    const kopf = [['Nr.', 50], ['Datum', 80], ['Art', 140], ['Absender / Datei', 235], ['Betrag', 470], ['Seite', 525]];
    for (const [t, x] of kopf) p.drawText(t, { x, y, size: 9, font: fett });
    y -= 6; p.drawLine({ start: { x: 50, y }, end: { x: 550, y }, thickness: 0.6 }); y -= 13;
    for (const z of zeilen.slice(s * proSeite, (s + 1) * proSeite)) {
      const b = z.t.e.beleg;
      const kurz = (txt, n) => { const a = ansi(txt); return a.length > n ? a.slice(0, n - 1) + '…' : a; };
      p.drawText(String(z.nr), { x: 50, y, size: 9, font: schrift });
      p.drawText(b.datum ? datum(b.datum) : '', { x: 80, y, size: 9, font: schrift });
      p.drawText(kurz(b.art, 18), { x: 140, y, size: 9, font: schrift });
      p.drawText(kurz(b.absender ? `${b.absender} · ${b.name}` : b.name, 46), { x: 235, y, size: 9, font: schrift });
      if (b.betrag !== null && b.betrag !== undefined) { const t = ansi(betrag(b.betrag)); p.drawText(t, { x: 512 - schrift.widthOfTextAtSize(t, 9), y, size: 9, font: schrift }); }
      p.drawText(String(z.seite), { x: 525, y, size: 9, font: schrift });
      y -= 18;
    }
  }

  // 4. Belege
  for (const [i, t] of teile.entries()) {
    fortschritt?.(`Beleg ${i + 1} von ${teile.length} wird eingefügt …`);
    const stempel = p => { const { width, height } = p.getSize(); p.drawText(ansi(`Beleg ${i + 1}: ${t.e.beleg.name}`).slice(0, 110), { x: 20, y: height - 14, size: 7, font: schrift, color: grau, opacity: 0.8 }); void width; };
    if (t.art === 'pdf') {
      const kopien = await pdf.copyPages(t.quelle, t.quelle.getPageIndices());
      for (const k of kopien) { pdf.addPage(k); stempel(k); }
    } else if (t.art === 'bild') {
      const p = pdf.addPage(A4);
      const rand = 30, w = A4[0] - 2 * rand, hh = A4[1] - 2 * rand - 10;
      const f = Math.min(w / t.bild.width, hh / t.bild.height, 1.5);
      p.drawImage(t.bild, { x: rand + (w - t.bild.width * f) / 2, y: rand + (hh - t.bild.height * f) / 2, width: t.bild.width * f, height: t.bild.height * f });
      stempel(p);
    } else {
      const p = pdf.addPage(A4);
      stempel(p);
      p.drawText(ansi(t.e.beleg.name), { x: 60, y: 700, size: 14, font: fett });
      p.drawText(ansi('Diese Datei konnte nicht eingebunden werden: ' + t.grund), { x: 60, y: 675, size: 11, font: schrift, color: grau });
    }
  }
  return pdf.save();
}
