// Helpers shared by the rich-text editor and the snippet editor.

export function escapeHtml(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
export function textToHtml(t) { return escapeHtml(t || '').replace(/\r?\n/g, '<br>'); }

// Same conversion the engine uses for the plain-text copy of a rich snippet.
export function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<img[^>]*>/gi, '[image]')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+$/, '');
}

// Keep pasted HTML to a safe, portable subset: formatting, links, lists, images.
// Scripts, frames, event handlers and unknown tags are dropped (their text kept).
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'A', 'BR', 'P', 'DIV', 'SPAN', 'UL', 'OL', 'LI',
  'IMG', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'CODE', 'PRE', 'SUB', 'SUP', 'HR', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TITLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT']);
const STYLE_KEEP = /^(color|background-color|font-weight|font-style|text-decoration|text-decoration-line|text-align|font-size)$/i;
const okUrl = (u) => /^(https?:|mailto:|tel:)/i.test(String(u || '').trim());
const okImg = (u) => /^(data:image\/(png|jpe?g|gif|webp|bmp);|https:)/i.test(String(u || '').trim());

export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstChild;
  const walk = (node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 8) { child.remove(); continue; } // comments
      if (child.nodeType !== 1) continue;
      const tag = child.tagName;
      if (DROP.has(tag)) { child.remove(); continue; }
      walk(child);
      if (!ALLOWED.has(tag)) { child.replaceWith(...Array.from(child.childNodes)); continue; }
      for (const a of Array.from(child.attributes)) {
        const n = a.name.toLowerCase();
        if (tag === 'A' && n === 'href' && okUrl(a.value)) continue;
        if (tag === 'IMG' && n === 'src' && okImg(a.value)) continue;
        if (tag === 'IMG' && (n === 'alt' || n === 'width' || n === 'height')) continue;
        if ((tag === 'TD' || tag === 'TH') && (n === 'colspan' || n === 'rowspan')) continue;
        if (n === 'style') {
          const kept = a.value.split(';').map((d) => d.trim()).filter((d) => {
            const [p, v = ''] = d.split(':');
            return p && STYLE_KEEP.test(p.trim()) && !/url\(|expression/i.test(v);
          });
          if (kept.length) { child.setAttribute('style', kept.join('; ')); continue; }
        }
        child.removeAttribute(a.name);
      }
      if (tag === 'IMG' && !child.getAttribute('src')) child.remove();
      if (tag === 'A') { child.setAttribute('target', '_blank'); child.setAttribute('rel', 'noopener'); }
    }
  };
  walk(root);
  return root.innerHTML;
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

// Trigger conflicts for the expansion engine. The engine fires as soon as the
// typed text ends with an abbreviation at a word boundary, so besides exact
// duplicates, a shorter trigger can fire part-way through typing a longer one.
function firesWhileTyping(longer, shorter) {
  const L = longer.toLowerCase(), S = shorter.toLowerCase();
  for (let n = S.length; n < L.length; n++) {
    const typed = L.slice(0, n);
    if (!typed.endsWith(S)) continue;
    const before = typed.length - S.length - 1;
    if (before < 0 || !/\w/.test(S[0]) || !/\w/.test(typed[before])) return true;
  }
  return false;
}

// Map snippetId -> [{ other, group, kind }] where kind is
//   'same'      — identical trigger (the one higher in the list wins)
//   'blockedBy' — `other` fires before this trigger can be finished
//   'blocks'    — this trigger fires before `other` can be finished
export function findConflicts(groups) {
  const all = [];
  for (const g of groups) for (const s of (g.snippets || [])) if (s.abbreviation) all.push({ s, g });
  const out = new Map();
  const add = (id, item) => { if (!out.has(id)) out.set(id, []); out.get(id).push(item); };
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      const A = a.s.abbreviation, B = b.s.abbreviation;
      if (A.toLowerCase() === B.toLowerCase()) {
        add(a.s.id, { other: b.s, group: b.g, kind: 'same' });
        add(b.s.id, { other: a.s, group: a.g, kind: 'same' });
      } else if (firesWhileTyping(A, B)) {
        add(a.s.id, { other: b.s, group: b.g, kind: 'blockedBy' });
        add(b.s.id, { other: a.s, group: a.g, kind: 'blocks' });
      } else if (firesWhileTyping(B, A)) {
        add(b.s.id, { other: a.s, group: a.g, kind: 'blockedBy' });
        add(a.s.id, { other: b.s, group: b.g, kind: 'blocks' });
      }
    }
  }
  return out;
}

// Conflicts for one snippet only (cheap enough to run on every keystroke).
export function conflictsFor(target, groups) {
  const out = [];
  const A = (target && target.abbreviation) || '';
  if (!A) return out;
  for (const g of groups) for (const s of (g.snippets || [])) {
    if (s.id === target.id || !s.abbreviation) continue;
    const B = s.abbreviation;
    if (A.toLowerCase() === B.toLowerCase()) out.push({ other: s, group: g, kind: 'same' });
    else if (firesWhileTyping(A, B)) out.push({ other: s, group: g, kind: 'blockedBy' });
    else if (firesWhileTyping(B, A)) out.push({ other: s, group: g, kind: 'blocks' });
  }
  return out;
}

// Image files on a paste/drop (screenshots, copied images, files from Explorer).
export function imageFilesFrom(dt) {
  const out = [];
  for (const it of Array.from((dt && dt.items) || [])) {
    if (it.kind === 'file' && /^image\//.test(it.type)) { const f = it.getAsFile(); if (f) out.push(f); }
  }
  if (!out.length) for (const f of Array.from((dt && dt.files) || [])) if (/^image\//.test(f.type)) out.push(f);
  return out;
}

// Replace web images (https://…) with embedded copies so the snippet keeps
// working offline and in apps that won't load remote pictures. GIFs stay
// animated. Returns the new HTML and how many images couldn't be downloaded.
export async function embedWebImages(html) {
  if (!/<img/i.test(html) || !window.api || !window.api.fetchImage) return { html, failed: 0 };
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstChild;
  let failed = 0;
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const src = img.getAttribute('src') || '';
    if (!/^https:/i.test(src)) continue;
    const data = await window.api.fetchImage(src);
    if (data) img.setAttribute('src', data);
    else { failed++; img.setAttribute('data-failed', '1'); }
  }
  return { html: root.innerHTML, failed };
}
