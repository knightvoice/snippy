// Snippy borrows the clipboard to paste long or rich snippets. This saves
// everything that was on it first (text, formatted text, a picture, copied
// files on Windows) and puts all of it back afterwards, so a copied screenshot
// or file isn't replaced by plain text.
const { clipboard } = require('electron');
const filedrop = require('./filedrop');

function snapshot() {
  const s = {};
  let formats = [];
  try { formats = clipboard.availableFormats(); } catch {}
  try { s.files = filedrop.readFiles(); } catch {}
  try { s.text = clipboard.readText(); } catch {}
  try { if (formats.some((f) => /html/i.test(f))) s.html = clipboard.readHTML(); } catch {}
  try { if (formats.some((f) => /rtf/i.test(f))) s.rtf = clipboard.readRTF(); } catch {}
  try {
    if (formats.some((f) => /^image\//i.test(f))) {
      const img = clipboard.readImage();
      if (!img.isEmpty()) s.image = img;
    }
  } catch {}
  return s;
}

function restore(s, hwnd) {
  if (!s) return;
  if (s.files && s.files.length && filedrop.writeFiles(s.files, hwnd)) return;
  const out = {};
  for (const k of ['text', 'html', 'rtf', 'image']) if (s[k]) out[k] = s[k];
  if (Object.keys(out).length) clipboard.write(out);
  else clipboard.clear(); // it was empty before
}

module.exports = { snapshot, restore };
