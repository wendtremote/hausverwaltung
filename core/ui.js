// Kleine Oberflächen-Helfer: Elemente bauen, Meldungen, Dialoge, Rechtsklick-Menü.

/** h('div.klasse#id', {attr}, ...kinder) */
export function h(tag, attrs, ...kinder) {
  const [name, ...rest] = tag.split(/(?=[.#])/);
  const el = document.createElement(name || 'div');
  for (const r of rest) {
    if (r[0] === '.') el.classList.add(r.slice(1));
    else if (r[0] === '#') el.id = r.slice(1);
  }
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    kinder.unshift(attrs); attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  haengeAn(el, kinder);
  return el;
}

function haengeAn(el, kinder) {
  for (const k of kinder.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function leere(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function optionen(liste, gewaehlt, { leer } = {}) {
  const out = [];
  if (leer !== undefined) out.push(h('option', { value: '' }, leer));
  for (const o of liste) {
    if (o.gruppe) {
      const og = h('optgroup', { label: o.gruppe });
      for (const x of o.optionen) og.appendChild(h('option', { value: x.wert, selected: String(x.wert) === String(gewaehlt) }, x.text));
      out.push(og);
    } else out.push(h('option', { value: o.wert, selected: String(o.wert) === String(gewaehlt) }, o.text));
  }
  return out;
}

let toastBox;
export function meldung(text, { art = 'info', dauer = 3500, aktion } = {}) {
  if (!toastBox) { toastBox = h('div.toasts', { 'aria-live': 'polite' }); document.body.appendChild(toastBox); }
  const t = h('div.toast.' + art, h('span', text), aktion && h('button.link', { onclick: () => { aktion.fn(); t.remove(); } }, aktion.text));
  toastBox.appendChild(t);
  while (toastBox.children.length > 3) toastBox.firstChild.remove(); // höchstens drei Meldungen gleichzeitig
  setTimeout(() => t.remove(), dauer);
}

/**
 * Modaler Dialog. knoepfe: [{text, wert, art}] – liefert Promise mit wert des Knopfes (oder null bei Esc).
 */
export function dialog({ titel, inhalt, knoepfe = [{ text: 'OK', wert: true, art: 'primaer' }], breit = false }) {
  return new Promise(ok => {
    const d = h('dialog.dialog' + (breit ? '.breit' : ''));
    const fertig = wert => { d.close(); d.remove(); ok(wert); };
    d.append(
      h('h2', titel),
      h('div.dialog-inhalt', inhalt),
      h('div.dialog-knoepfe', knoepfe.map(k => h('button.' + (k.art || 'normal'), {
        type: 'button', onclick: () => {
          if (k.pruefe && !k.pruefe()) return;
          fertig(typeof k.wert === 'function' ? k.wert() : k.wert);
        },
      }, k.text))),
    );
    d.addEventListener('cancel', e => { e.preventDefault(); fertig(null); });
    document.body.appendChild(d);
    d.showModal();
    const erstes = d.querySelector('input,select,textarea') || d.querySelector('.dialog-knoepfe .primaer');
    erstes?.focus();
  });
}

export async function bestaetige(text, { titel = 'Bitte bestätigen', ja = 'Ja', nein = 'Abbrechen', gefahr = false } = {}) {
  return !!(await dialog({
    titel, inhalt: h('p', text),
    knoepfe: [{ text: nein, wert: false }, { text: ja, wert: true, art: gefahr ? 'gefahr' : 'primaer' }],
  }));
}

let menue;
/** Rechtsklick-Menü an Mausposition. eintraege: [{text, fn, deaktiviert}] oder '-' */
export function kontextmenue(ev, eintraege) {
  ev.preventDefault();
  schliesseMenue();
  menue = h('div.kontextmenue', { role: 'menu' }, eintraege.map(e => e === '-' ? h('hr') :
    h('button', { type: 'button', disabled: e.deaktiviert, onclick: () => { schliesseMenue(); e.fn(); } }, e.text)));
  document.body.appendChild(menue);
  const r = menue.getBoundingClientRect();
  menue.style.left = Math.min(ev.clientX, innerWidth - r.width - 8) + 'px';
  menue.style.top = Math.min(ev.clientY, innerHeight - r.height - 8) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', ausserhalb, { capture: true }), 0);
}
function ausserhalb(e) { if (menue && !menue.contains(e.target)) schliesseMenue(); }
export function schliesseMenue() {
  menue?.remove(); menue = null;
  document.removeEventListener('pointerdown', ausserhalb, { capture: true });
}
document.addEventListener?.('keydown', e => { if (e.key === 'Escape') schliesseMenue(); });

/** Kleines schwebendes Fenster an einem Element (z. B. Zellen-Editor). */
let pop;
export function popover(anker, inhalt, { onClose } = {}) {
  schliessePopover();
  pop = h('div.popover', inhalt);
  pop._onClose = onClose;
  document.body.appendChild(pop);
  const a = anker.getBoundingClientRect();
  const r = pop.getBoundingClientRect();
  let left = a.left + scrollX;
  if (left + r.width > scrollX + innerWidth - 8) left = scrollX + innerWidth - r.width - 8;
  let top = a.bottom + scrollY + 4;
  if (a.bottom + r.height > innerHeight - 8 && a.top > r.height) top = a.top + scrollY - r.height - 4;
  pop.style.left = Math.max(8, left) + 'px';
  pop.style.top = top + 'px';
  setTimeout(() => document.addEventListener('pointerdown', popAussen, { capture: true }), 0);
  return pop;
}
function popAussen(e) {
  if (!pop || pop.contains(e.target) || e.target.closest?.('dialog,.kontextmenue')) return;
  schliessePopover();
}
export function schliessePopover() {
  if (!pop) return;
  const cb = pop._onClose;
  pop.remove(); pop = null;
  document.removeEventListener('pointerdown', popAussen, { capture: true });
  cb?.();
}

/** Datei an den Nutzer geben */
export function herunterladen(name, inhalt, typ = 'application/json') {
  const blob = inhalt instanceof Blob ? inhalt : new Blob([inhalt], { type: typ });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export function ampel(cent) {
  return h('span.ampel.' + (cent >= 0 ? 'gruen' : 'rot'), { title: cent >= 0 ? 'im Plus' : 'im Minus' });
}

/** Wie el.append, ignoriert aber null/undefined/false und flacht Listen ab */
export function anhaengen(el, ...kinder) { haengeAn(el, kinder); return el; }

// ---------- Mehrfachauswahl (Häkchen mit Shift-Bereich, Alles markieren / aufheben) ----------
const letzterHaken = new WeakMap();
/**
 * Häkchen für eine Zeile. set: Set der gewählten Schlüssel, alle: Schlüssel aller Zeilen in Anzeige-Reihenfolge,
 * i: Index dieser Zeile. Shift-Klick markiert (oder entfernt) alle Zeilen zwischen dem letzten Klick und diesem.
 */
export function auswahlHaken(set, alle, i, neuZeichnen, attrs = {}) {
  const el = h('input', { type: 'checkbox', checked: set.has(alle[i]), ...attrs });
  el.addEventListener('click', e => {
    const letzter = letzterHaken.get(set);
    if (e.shiftKey && letzter !== undefined && letzter < alle.length) {
      const [a, z] = [Math.min(letzter, i), Math.max(letzter, i)];
      for (let j = a; j <= z; j++) el.checked ? set.add(alle[j]) : set.delete(alle[j]);
    } else el.checked ? set.add(alle[i]) : set.delete(alle[i]);
    letzterHaken.set(set, i);
    neuZeichnen();
  });
  return el;
}
/** Knöpfe „Alles markieren“ und „Alles aufheben“ */
export function alleKnoepfe(set, alle, neuZeichnen, { klein = true } = {}) {
  const art = klein ? 'button.klein' : 'button';
  return [
    h(art, { type: 'button', title: 'Alle angezeigten Zeilen markieren (Shift-Klick markiert von–bis)', onclick: () => { for (const k of alle) set.add(k); neuZeichnen(); } }, '☑ Alles markieren'),
    h(art, { type: 'button', onclick: () => { for (const k of alle) set.delete(k); letzterHaken.delete(set); neuZeichnen(); } }, '☐ Alles aufheben'),
  ];
}
