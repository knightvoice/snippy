// Key names Snippy understands in {key:...}, {tab}, {enter} and friends.
// Shared by the Windows and Mac injectors: a combo like "ctrl+shift+s" is
// split into modifiers + one main key, each looked up in the platform table.

const MODIFIERS = {
  ctrl: 'ctrl', control: 'ctrl',
  shift: 'shift',
  alt: 'alt', option: 'alt', opt: 'alt',
  win: 'meta', windows: 'meta', cmd: 'meta', command: 'meta', meta: 'meta', super: 'meta'
};

const ALIASES = {
  return: 'enter', esc: 'escape', del: 'delete', bksp: 'backspace', back: 'backspace',
  pgup: 'pageup', pgdn: 'pagedown', ins: 'insert', spacebar: 'space',
  arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right'
};

// "ctrl+shift+S" -> { mods: ['ctrl','shift'], key: 's' } or null if unknown.
function parseCombo(combo, keyTable) {
  const parts = String(combo || '').toLowerCase().split('+').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const mods = [];
  let key = null;
  for (const p of parts) {
    if (MODIFIERS[p] && !mods.includes(MODIFIERS[p])) { mods.push(MODIFIERS[p]); continue; }
    if (key) return null; // two main keys
    key = ALIASES[p] || p;
  }
  if (!key) { // a modifier on its own, e.g. {key:win}
    if (mods.length !== 1) return null;
    key = mods.pop();
    return keyTable[key] != null ? { mods: [], key } : null;
  }
  return keyTable[key] != null ? { mods, key } : null;
}

module.exports = { parseCombo };
