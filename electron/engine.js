// Expansion engine: global keyboard capture (uiohook-napi) + typing buffer +
// abbreviation matching + expansion via the platform injector.
//
// A global low-level keyboard hook feeds a match engine; on a hit we erase the
// trigger and inject the expansion.
const { uIOhook } = require('uiohook-napi');
const { clipboard, nativeImage } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const injector = require('./injector');
const activeapp = require('./activeapp');
const filedrop = require('./filedrop');
const cliphistory = require('./cliphistory');
const clipsave = require('./clipsave');
const quietClip = () => cliphistory.quiet(1500); // Snippy's own clipboard use isn't history

// Text that comes from outside the snippet (the clipboard, what was typed into a
// fill-in field) must stay literal: a "{enter}" or "{key:ctrl+w}" in it is just
// text, not a key press or macro. Its braces are swapped for private-use
// characters while macros are processed and swapped back right before output.
const LB = '', RB = '';
const literal = (s) => String(s == null ? '' : s).replace(/\{/g, LB).replace(/\}/g, RB);
const unliteral = (s) => String(s == null ? '' : s).replace(//g, '{').replace(//g, '}');

// Expansions at/over this length (or containing a newline) are inserted
// atomically via the clipboard instead of typed key-by-key, so they appear in
// one smooth step rather than visibly retyping.
const SMOOTH_PASTE_THRESHOLD = 12;

// Wait this many ms after a match before injecting, so the keystroke that
// triggered the expansion is fully delivered to the focused app first. Without
// this short settle delay some apps erase one character too many or drop the
// first injected key — which is what made expansions feel jumpy.
const INJECT_DELAY_MS = 10;

const MAX_BUFFER = 100;

// --- libuiohook keycode -> character maps (US layout) ---
// uiohook-napi exposes event.keycode as libuiohook's normalized "virtual"
// scancode (the same values on Windows/macOS/Linux). rawcode is not provided.
const LETTERS = {
  16: 'q', 17: 'w', 18: 'e', 19: 'r', 20: 't', 21: 'y', 22: 'u', 23: 'i', 24: 'o', 25: 'p',
  30: 'a', 31: 's', 32: 'd', 33: 'f', 34: 'g', 35: 'h', 36: 'j', 37: 'k', 38: 'l',
  44: 'z', 45: 'x', 46: 'c', 47: 'v', 48: 'b', 49: 'n', 50: 'm'
};
const DIGITS = { 2: '1', 3: '2', 4: '3', 5: '4', 6: '5', 7: '6', 8: '7', 9: '8', 10: '9', 11: '0' };
const DIGITS_SHIFT = { 2: '!', 3: '@', 4: '#', 5: '$', 6: '%', 7: '^', 8: '&', 9: '*', 10: '(', 11: ')' };
const PUNCT = { // keycode: [unshifted, shifted]
  12: ['-', '_'], 13: ['=', '+'], 26: ['[', '{'], 27: [']', '}'], 39: [';', ':'],
  40: ["'", '"'], 41: ['`', '~'], 43: ['\\', '|'], 51: [',', '<'], 52: ['.', '>'], 53: ['/', '?']
};
// numpad digits (NumLock on)
const KP_DIGITS = { 71: '7', 72: '8', 73: '9', 75: '4', 76: '5', 77: '6', 79: '1', 80: '2', 81: '3', 82: '0' };

const KC_BACKSPACE = 14, KC_TAB = 15, KC_ENTER = 28, KC_SPACE = 57, KC_ESC = 1;
// Shift, Caps Lock and Num Lock on their own don't end a word: pressing Shift
// to type a capital or a symbol inside an abbreviation must keep what came before.
const NEUTRAL_KEYS = new Set([42, 3638, 58, 69]);

// Returns { type: 'char', value } | { type: 'back' } | { type: 'boundary' }
function classify(e, mods) {
  const k = e.keycode;
  if (NEUTRAL_KEYS.has(k)) return null;
  // Any Ctrl/Alt/Meta combo is a shortcut, not text -> boundary. When Windows
  // can tell us what is really held, trust it over the hook's flags (which can
  // stay stuck on after Alt+Tab and then swallow every letter).
  const ctrl = mods ? mods.ctrl && e.ctrlKey : e.ctrlKey;
  const alt = mods ? mods.alt && e.altKey : e.altKey;
  const meta = mods ? mods.meta && e.metaKey : e.metaKey;
  if (ctrl || alt || meta) return { type: 'boundary' };
  const shift = !!e.shiftKey;

  if (k === KC_BACKSPACE) return { type: 'back' };
  if (k === KC_SPACE || k === KC_ENTER || k === KC_TAB || k === KC_ESC) return { type: 'boundary' };

  if (LETTERS[k]) { const c = LETTERS[k]; return { type: 'char', value: shift ? c.toUpperCase() : c }; }
  if (DIGITS[k]) return { type: 'char', value: shift ? DIGITS_SHIFT[k] : DIGITS[k] };
  if (PUNCT[k]) return { type: 'char', value: PUNCT[k][shift ? 1 : 0] };
  if (KP_DIGITS[k]) return { type: 'char', value: KP_DIGITS[k] };

  // Arrows, function keys, nav keys, modifiers, etc. -> boundary
  return { type: 'boundary' };
}

// ------------------------------------------------------------------
// Macros, fill-in fields, and cursor placement
// ------------------------------------------------------------------

const FIELD_RE = /\{(field|area):([^}=]+)(?:=([^}]*))?\}/g;

// {choice:Label=Option A|Option B} (or just {choice:A|B|C}) -> a dropdown.
const CHOICE_RE = /\{choice:([^}]*)\}/gi;
// {toggle:Label}…{/toggle} (or {toggle:Label=on}…) -> a checkbox that keeps or
// drops the text between the tags.
const TOGGLE_RE = /\{toggle:([^}=]+)(?:=([^}]*))?\}([\s\S]*?)\{\/toggle\}/gi;

function parseChoice(body) {
  const s = String(body || '');
  const eq = s.indexOf('=');
  const labelled = eq > 0 && s.indexOf('|') > eq;
  const label = labelled ? s.slice(0, eq).trim() : '';
  const options = (labelled ? s.slice(eq + 1) : s).split('|').map((o) => o.trim()).filter(Boolean);
  return { key: 'choice:' + (label || options.join('|')), label: label || 'Choose one', options };
}
const isOn = (v) => /^(on|yes|true|1|checked)$/i.test(String(v || '').trim());

// Parse every fill-in placeholder: {field:…}, {area:…}, {choice:…}, {toggle:…}.
// Returns a de-duplicated list in the order they appear in the snippet.
function parseFields(raw) {
  const found = [];
  if (!raw) return found;
  let m;
  FIELD_RE.lastIndex = 0;
  while ((m = FIELD_RE.exec(raw))) {
    const key = (m[2] || '').trim();
    if (key) found.push({ at: m.index, key, label: key, def: m[3] != null ? m[3] : '', type: m[1].toLowerCase() === 'area' ? 'area' : 'text', multiline: m[1].toLowerCase() === 'area' });
  }
  CHOICE_RE.lastIndex = 0;
  while ((m = CHOICE_RE.exec(raw))) {
    const c = parseChoice(m[1]);
    if (c.options.length) found.push({ at: m.index, key: c.key, label: c.label, def: c.options[0], type: 'choice', options: c.options });
  }
  TOGGLE_RE.lastIndex = 0;
  while ((m = TOGGLE_RE.exec(raw))) {
    const label = (m[1] || '').trim();
    if (label) found.push({ at: m.index, key: 'toggle:' + label, label, def: isOn(m[2]), type: 'toggle' });
  }
  const seen = new Set();
  return found.sort((a, b) => a.at - b.at).filter((f) => {
    if (seen.has(f.key)) return false;
    seen.add(f.key);
    delete f.at;
    return true;
  });
}

// Replace every fill-in placeholder with the user's values (or its default).
function fillTemplate(template, values, rich) {
  if (!template) return '';
  const has = (k) => values && Object.prototype.hasOwnProperty.call(values, k);
  let out = template.replace(TOGGLE_RE, (m, label, def, inner) => {
    const key = 'toggle:' + label.trim();
    return (has(key) ? !!values[key] : isOn(def)) ? inner : '';
  });
  out = out.replace(CHOICE_RE, (m, body) => {
    const c = parseChoice(body);
    const v = has(c.key) && values[c.key] != null && values[c.key] !== '' ? literal(values[c.key]) : (c.options[0] || '');
    return rich ? textToHtml(v) : v;
  });
  return out.replace(FIELD_RE, (m, type, label, def) => {
    const key = (label || '').trim();
    const v = has(key) ? values[key] : undefined;
    const val = (v != null && v !== '') ? literal(v) : (def != null ? def : '');
    return rich ? textToHtml(val) : val;
  });
}

// ------------------------------------------------------------------
// Automation macros: key presses and pauses inside a plain-text snippet.
//   {tab} {enter} {esc} {up} {down} {left} {right} {home} {end}
//   {backspace} {delete}   — optionally repeated: {tab*3}
//   {key:ctrl+s}           — any key or shortcut (cmd+… on a Mac)
//   {wait:500}             — pause, in milliseconds (max 10 s)
// ------------------------------------------------------------------
const NAMED_KEYS = 'tab|enter|esc|escape|up|down|left|right|home|end|backspace|delete|pageup|pagedown';
const ACTION_RE = new RegExp(`\\{(${NAMED_KEYS})(?:\\*(\\d+))?\\}|\\{key:([^}*]+)(?:\\*(\\d+))?\\}|\\{wait:(\\d+)\\}`, 'gi');
const MAX_WAIT_MS = 10000;
const MAX_REPEAT = 50;

function hasActions(text) { ACTION_RE.lastIndex = 0; return ACTION_RE.test(text || ''); }

// Split rendered text into steps: { type:'text', text } | { type:'key', combo, times } | { type:'wait', ms }.
// A {key:…} the injector doesn't understand stays as literal text, so the mistake is visible.
function splitActions(text) {
  const steps = [];
  const pushText = (t) => { t = unliteral(t); if (!t) return; const last = steps[steps.length - 1]; if (last && last.type === 'text') last.text += t; else steps.push({ type: 'text', text: t }); };
  let i = 0, m;
  ACTION_RE.lastIndex = 0;
  while ((m = ACTION_RE.exec(text || ''))) {
    pushText(text.slice(i, m.index));
    i = m.index + m[0].length;
    if (m[5] != null) { steps.push({ type: 'wait', ms: Math.min(MAX_WAIT_MS, parseInt(m[5], 10) || 0) }); continue; }
    const combo = (m[1] || m[3] || '').trim();
    const times = Math.max(1, Math.min(MAX_REPEAT, parseInt(m[2] || m[4] || '1', 10) || 1));
    if (injector.isValidKey && injector.isValidKey(combo)) steps.push({ type: 'key', combo, times });
    else pushText(m[0]);
  }
  pushText((text || '').slice(i));
  return steps;
}
// Text with the automation macros removed (for stats and plain-text copies).
function stripActions(text) { return unliteral(String(text || '').replace(ACTION_RE, '')); }
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------
// Rich text helpers. A rich snippet stores HTML in snip.html (plus a plain-text
// copy in snip.expansion for search, typing fallback and the Test pad).
// ------------------------------------------------------------------
function escapeHtml(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function textToHtml(t) { return escapeHtml(t).replace(/\r?\n/g, '<br>'); }
function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+$/, '');
}
const isRich = (snip) => !!(snip && snip.format === 'rich' && snip.html);
const snippetSource = (snip) => (isRich(snip) ? snip.html : (snip && snip.expansion) || '');

// ------------------------------------------------------------------
// {snippet:ABBR} — insert another snippet's content (its own macros, fill-ins
// and nested snippets come along). Cycles and runaway depth resolve to ''.
// ------------------------------------------------------------------
const NESTED_RE = /\{snippet:([^}]+)\}/gi;
function resolveNested(raw, rich, lookup, depth = 0, seen = new Set()) {
  if (!raw || depth > 6 || !/\{snippet:/i.test(raw)) return raw || '';
  return raw.replace(NESTED_RE, (m, abbr) => {
    const key = abbr.trim().toLowerCase();
    const inner = lookup(key);
    if (!inner || seen.has(inner.id)) return '';
    const next = new Set(seen); next.add(inner.id);
    let body;
    if (rich) body = isRich(inner) ? inner.html : textToHtml(inner.expansion || '');
    else body = isRich(inner) ? htmlToText(inner.html) : (inner.expansion || '');
    return resolveNested(body, rich, lookup, depth + 1, next);
  });
}

function applyDateOffset(d, mod) {
  if (!mod) return;
  const re = /([+-]\d+)\s*(mo|min|[smhdwy])/gi;
  let mt;
  while ((mt = re.exec(mod))) {
    const n = parseInt(mt[1], 10);
    switch (mt[2].toLowerCase()) {
      case 'y': d.setFullYear(d.getFullYear() + n); break;
      case 'mo': d.setMonth(d.getMonth() + n); break;
      case 'w': d.setDate(d.getDate() + n * 7); break;
      case 'd': d.setDate(d.getDate() + n); break;
      case 'h': d.setHours(d.getHours() + n); break;
      case 'min': d.setMinutes(d.getMinutes() + n); break;
      case 'm': d.setMinutes(d.getMinutes() + n); break; // bare m = minutes
      case 's': d.setSeconds(d.getSeconds() + n); break;
    }
  }
}

// {random:yes|no|maybe} or {random:"yes" "no" "maybe"} -> one option, picked
// at random each time the snippet fires. Quotes let an option contain a |.
function randomOptions(body) {
  const quoted = body.match(/"[^"]*"|“[^”]*”/g);
  const opts = quoted ? quoted.map((q) => q.slice(1, -1)) : body.split('|');
  return opts.map((o) => o.trim()).filter((o) => o.length);
}
function pickRandom(body) {
  const opts = randomOptions(body);
  if (!opts.length) return '';
  return opts[crypto.randomInt(opts.length)];
}

// Substitute all value macros. ctx.counter() returns the next counter value.
function applyMacros(raw, ctx) {
  if (!raw) return '';
  let out = raw.replace(/\{random:([^}]*)\}/gi, (m, body) => pickRandom(body));
  out = out.replace(/\{(date|time|datetime)([^}]*)\}/gi, (m, kind, mod) => {
    const d = new Date();
    applyDateOffset(d, mod);
    const k = kind.toLowerCase();
    if (k === 'time') return d.toLocaleTimeString();
    if (k === 'datetime') return d.toLocaleString();
    return d.toLocaleDateString();
  });
  out = out.replace(/\{uuid\}/gi, () => {
    try { return crypto.randomUUID(); } catch { return ''; }
  });
  out = out.replace(/\{counter\}/gi, () => String(ctx && ctx.counter ? ctx.counter() : 0));
  try { out = out.replace(/\{clipboard\}/gi, () => { const t = literal(clipboard.readText()); return ctx && ctx.rich ? textToHtml(t) : t; }); } catch {}
  return out;
}

// Apply macros + resolve {cursor}. Returns { text, caretLeft }, where caretLeft
// is how many characters to move the caret back so it lands at the marker.
function renderTemplate(raw, ctx) {
  let out = applyMacros(raw, ctx);
  let caretLeft = 0;
  // {cursor} can't be placed reliably inside pasted rich text; drop it there.
  // Key macros only work in plain text, so rich snippets drop them too.
  if (ctx && ctx.rich) return { text: stripActions(out).replace(/\{cursor\}/gi, ''), caretLeft: 0 };
  // With key presses in play the caret moves around, so {cursor} is ignored.
  if (hasActions(out)) return { text: out.replace(/\{cursor\}/gi, ''), caretLeft: 0 };
  if (/\{cursor\}/i.test(out)) {
    const MARK = '\u0000';
    let placed = false;
    out = out.replace(/\{cursor\}/gi, () => {
      if (!placed) { placed = true; return MARK; }
      return '';
    });
    const mi = out.indexOf(MARK);
    if (mi >= 0) {
      caretLeft = Array.from(out.slice(mi + 1)).length;
      out = out.slice(0, mi) + out.slice(mi + 1);
    }
  }
  return { text: out, caretLeft };
}

// Smart case: adapt output case to how the trigger was actually typed.
function capitalizeFirst(text) {
  const i = text.search(/[A-Za-z]/);
  if (i < 0) return text;
  return text.slice(0, i) + text[i].toUpperCase() + text.slice(i + 1);
}
function adaptCase(text, typed, stored) {
  const typedLetters = (typed || '').replace(/[^A-Za-z]/g, '');
  const storedLetters = (stored || '').replace(/[^A-Za-z]/g, '');
  if (!typedLetters || typedLetters === storedLetters) return text;
  // ALL CAPS typed (2+ letters) and the stored trigger wasn't all-caps -> UPPERCASE
  if (typedLetters.length > 1 && typedLetters === typedLetters.toUpperCase()
      && storedLetters !== storedLetters.toUpperCase()) {
    return text.toUpperCase();
  }
  // First letter capitalized vs a lowercase stored first letter -> Capitalize output
  const tf = typedLetters[0], sf = storedLetters[0];
  if (tf === tf.toUpperCase() && tf !== tf.toLowerCase() && sf === sf.toLowerCase()) {
    return capitalizeFirst(text);
  }
  return text;
}

class Engine {
  constructor() {
    this.enabled = true;
    this.method = 'type';
    this.appScope = 'all';
    this.appList = [];
    this.smartCase = true;
    this.testMode = false; // bypass app-scope while the in-app test page is open
    this.paused = false;   // suspend matching while a popup (fill-in/search) is open
    this.groups = [];
    this.byAbbrev = new Map();  // lowercased abbr -> { snip, gid, abbr }
    this.buffer = '';
    this.suppress = 0;          // # of self-injected key events still to swallow
    this.suppressTimer = null;
    this.running = false;
    this.counters = {};         // per-snippet {counter} values, keyed by snippet id
    this._countersInit = false;
    this.lastExpansion = null;  // { abbreviation, label } for UI feedback
    this.onExpand = null;       // optional callback(info)
    this.onFillIn = null;       // optional callback(payload) -> opens fill-in UI
    this.onCounter = null;      // optional callback(countersMap) -> persist counters
  }

  // Seed the per-snippet counters from disk once; thereafter the in-memory map
  // is authoritative (persisted outward via onCounter) so it never rolls back.
  initCounters(map) {
    if (this._countersInit) return;
    this.counters = (map && typeof map === 'object') ? { ...map } : {};
    this._countersInit = true;
  }

  // Build the match table from ENABLED groups only. Keyed by lowercased
  // abbreviation so smart-case matching can be case-insensitive.
  setGroups(groups) {
    this.groups = groups || [];
    this.byAbbrev = new Map();
    // Groups form a tree (via parentId). We walk it in display order — each
    // group's own snippets, then its children (depth-first) — so "topmost in
    // the list wins" for a duplicate abbreviation. A disabled group skips its
    // whole subtree. A parentId that points nowhere is treated as top-level.
    const ids = new Set(this.groups.map((g) => g.id));
    const byParent = new Map();
    for (const g of this.groups) {
      const key = (g.parentId && ids.has(g.parentId)) ? g.parentId : '';
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(g);
    }
    const visit = (parentKey) => {
      for (const g of (byParent.get(parentKey) || [])) {
        if (g.enabled === false) continue; // skip this group and everything under it
        for (const s of (g.snippets || [])) {
          if (!s.abbreviation) continue;
          const key = s.abbreviation.toLowerCase();
          if (this.byAbbrev.has(key)) continue; // keep the first (topmost) match
          this.byAbbrev.set(key, { snip: s, gid: g.id, abbr: s.abbreviation });
        }
        visit(g.id);
      }
    };
    visit('');
    // Index by last character: a keystroke only has to check the triggers that
    // end in the character just typed, not the whole library.
    this.byLast = new Map();
    for (const [key, rec] of this.byAbbrev) {
      const last = key[key.length - 1];
      if (!this.byLast.has(last)) this.byLast.set(last, []);
      this.byLast.get(last).push([key, rec]);
    }
    // For {snippet:ABBR}: every snippet by abbreviation, enabled ones first, so a
    // disabled group can still hold reusable building blocks.
    this.allByAbbrev = new Map();
    for (const [k, rec] of this.byAbbrev) this.allByAbbrev.set(k, rec.snip);
    for (const g of this.groups) for (const s of (g.snippets || [])) {
      const k = (s.abbreviation || '').toLowerCase();
      if (k && !this.allByAbbrev.has(k)) this.allByAbbrev.set(k, s);
    }
    this.buffer = '';
    // Drop per-snippet counters whose snippet no longer exists, so deleting a
    // snippet resets its {counter} (a fresh snippet starts again at 1).
    if (this._countersInit) {
      const live = new Set();
      for (const g of this.groups) for (const s of (g.snippets || [])) live.add(s.id);
      for (const id of Object.keys(this.counters)) if (!live.has(id)) delete this.counters[id];
    }
  }

  setSettings(settings) {
    if (!settings) return;
    this.enabled = settings.enabled !== false;
    this.method = settings.method === 'paste' ? 'paste' : 'type';
    this.appScope = settings.appScope || 'all';
    this.appList = Array.isArray(settings.appList) ? settings.appList : [];
    this.smartCase = settings.smartCase !== false;
  }

  setTestMode(on) { this.testMode = !!on; }
  setPaused(on) { this.paused = !!on; this.buffer = ''; }

  // Advance (and return) the counter for one specific snippet. Each snippet
  // keeps its own count, so {counter} in snippet A is independent of snippet B,
  // and a deleted snippet's count is dropped — a new one starts again at 1.
  _nextCounter(snipId) {
    if (!snipId) return 0;
    const n = (this.counters[snipId] || 0) + 1;
    this.counters[snipId] = n;
    if (this.onCounter) { try { this.onCounter({ ...this.counters }); } catch {} }
    return n;
  }

  // Apply macros + cursor for a finished template (used by the fill-in flow).
  // snipId ties any {counter} to the snippet that fired.
  render(raw, snipId, rich) { return renderTemplate(raw, { rich, counter: () => this._nextCounter(snipId) }); }
  // Returns { text, caretLeft, html? , actions? }: `actions` is set (the raw
  // sequence for runSequence) when the result presses keys or pauses.
  composeFill(template, values, snipId, rich) {
    const out = this.render(fillTemplate(template, values, rich), snipId, rich);
    if (rich) { const html = unliteral(out.text); return { text: htmlToText(html), html, caretLeft: 0 }; }
    if (hasActions(out.text)) return { text: stripActions(out.text), caretLeft: 0, actions: out.text };
    return { text: unliteral(out.text), caretLeft: out.caretLeft };
  }
  parseFields(raw) { return parseFields(raw); }

  // Full source of a snippet with every {snippet:...} expanded.
  _lookup(key) { return (this.allByAbbrev && this.allByAbbrev.get(key)) || null; }
  source(snip) {
    const rich = isRich(snip);
    const seen = new Set(snip && snip.id ? [snip.id] : []);
    return { raw: resolveNested(snippetSource(snip), rich, (k) => this._lookup(k), 0, seen), rich };
  }

  // What a snippet will produce, without side effects: counters aren't advanced,
  // fill-ins show their default (or [Label]). Used by the editor's live preview.
  preview(snip) {
    const { raw, rich } = this.source(snip);
    // Empty text fields show as [Label]; choices show their first option and
    // checkboxes their default.
    const values = {};
    for (const f of parseFields(raw)) {
      if (f.type === 'text' || f.type === 'area') values[f.key] = f.def !== '' ? f.def : '[' + f.label + ']';
    }
    const filled = fillTemplate(raw, values, rich);
    const next = (this.counters[snip.id] || 0) + 1;
    const out = renderTemplate(filled, { rich, counter: () => next });
    if (rich) { const html = unliteral(out.text); return { rich: true, html, text: htmlToText(html) }; }
    const t = unliteral(out.text);
    const pos = t.length - out.caretLeft;
    return { rich: false, text: t, cursorAt: /\{cursor\}/i.test(filled) ? pos : -1 };
  }

  // Run an automation snippet: erase the trigger, then type text, press keys
  // and pause in order. Each step arms the suppression counter right before it
  // injects, so Snippy never reacts to its own key presses. Typing by the user
  // isn't matched while it runs.
  async runSequence(backspaces, text) {
    const steps = splitActions(text);
    let prev = null; // what was on the clipboard, saved the first time we borrow it
    this.busy = true;
    try {
      if (backspaces) {
        const n = injector.eventCount(backspaces, '');
        this.suppress += n;
        this._armSuppress();
        this.injected(n, injector.typeExpansion(backspaces, ''));
        await delay(25);
      }
      for (const st of steps) {
        if (st.type === 'wait') { await delay(st.ms); continue; }
        if (st.type === 'key') {
          const n = injector.keyEventCount(st.combo, st.times);
          this.suppress += n;
          this._armSuppress();
          this.injected(n, injector.pressKeys(st.combo, st.times));
          await delay(60); // let the app react (move focus, open a menu…)
          continue;
        }
        const t = st.text;
        if (!t) continue;
        if (this.method === 'paste' || t.length >= SMOOTH_PASTE_THRESHOLD || /\n/.test(t)) {
          if (!prev) prev = clipsave.snapshot();
          quietClip(), clipboard.writeText(t);
          await delay(30);
          const n = injector.pasteEventCount(0, 0);
          this.suppress += n;
          this._armSuppress();
          this.injected(n, injector.pasteExpansion(0, 0));
          await delay(90); // the paste has to land before the next key press
        } else {
          const n = injector.eventCount(0, t, 0);
          this.suppress += n;
          this._armSuppress();
          this.injected(n, injector.typeExpansion(0, t, 0));
          await delay(25);
        }
      }
    } finally {
      this.busy = false;
      this.buffer = '';
      if (prev) this._restoreClipboard(prev, 300);
    }
  }

  // Put back what was on the clipboard before Snippy borrowed it.
  _restoreClipboard(prev, ms) {
    setTimeout(() => { try { quietClip(), clipsave.restore(prev, this.clipboardOwner); } catch {} }, ms);
  }

  // Let main add to the suppression counter for keystrokes it injects itself
  // (fill-in / quick-search paste happen from the main process).
  suppressEvents(n) { this.suppress += n; this._armSuppress(); }
  // After injecting: Windows reports how many events it really sent. Events it
  // refused never reach the hook, so stop waiting for them; otherwise the
  // user's own next keystrokes would be swallowed in their place.
  injected(expected, sent) {
    if (typeof sent === 'number' && sent < expected) this.suppress = Math.max(0, this.suppress - (expected - sent));
  }
  _armSuppress() {
    clearTimeout(this.suppressTimer);
    this.suppressTimer = setTimeout(() => { this.suppress = 0; }, 1500);
  }

  // Is the current foreground app one we should expand in?
  _appAllowed() {
    // Inside Snippy's own windows (editor, preferences, popups) only the Test
    // page expands: typing an abbreviation into the snippet editor must stay
    // literal text. Everywhere else the normal app rules apply, even if the
    // Test page was left open when the window went to the tray.
    let own = false;
    try { own = !!(this.isOwnAppFocused && this.isOwnAppFocused()); } catch {}
    if (own) return this.testMode;
    if (this.appScope === 'all' || !this.appList || this.appList.length === 0) return true;
    if (!activeapp.supported) return true; // fail open if we can't detect
    const fg = activeapp.getForegroundApp();
    if (!fg || !fg.name) return true;
    const name = fg.name.toLowerCase();
    const inList = this.appList.some((a) => String(a).toLowerCase() === name);
    return this.appScope === 'except' ? !inList : inList; // 'only' -> inList
  }

  start() {
    if (this.running) return;
    uIOhook.on('keydown', (e) => this._onKey(e, true));
    uIOhook.on('keyup', (e) => this._onKey(e, false));
    // Clicking moves the text cursor somewhere else: start a fresh word.
    uIOhook.on('mousedown', () => { this.buffer = ''; });
    uIOhook.start();
    this.running = true;
    console.log(`[engine] hook started. injector supported=${injector.supported}, platform=${process.platform}, snippets=${this.byAbbrev.size}`);
  }

  stop() {
    if (!this.running) return;
    try { uIOhook.stop(); } catch {}
    this.running = false;
  }

  _onKey(e, isDown) {
    if (process.env.SNIPPY_DEBUG && isDown) {
      console.log(`[key] down keycode=${e.keycode} shift=${e.shiftKey} ctrl=${e.ctrlKey} alt=${e.altKey} meta=${e.metaKey}`);
    }
    // Swallow the key events we synthesized ourselves.
    if (this.suppress > 0) { this.suppress--; return; }
    if (!isDown) return;               // buffer logic runs on keydown only
    if (!this.enabled) return;
    if (this.paused || this.busy) { this.buffer = ''; return; } // a popup is open / a sequence is running

    const info = classify(e, (e.ctrlKey || e.altKey || e.metaKey) && activeapp.modifiersDown ? activeapp.modifiersDown() : null);
    if (!info) return;

    // Typing in a different window than last time: what was typed over there
    // isn't part of this word (e.g. after Alt+Tab or a click on the taskbar).
    if (info.type === 'char' && activeapp.getForegroundId) {
      const fg = activeapp.getForegroundId();
      if (fg != null && fg !== this.lastForeground) { this.buffer = ''; this.lastForeground = fg; }
    }

    if (info.type === 'boundary') { this.buffer = ''; return; }
    if (info.type === 'back') { this.buffer = this.buffer.slice(0, -1); return; }

    // printable char
    this.buffer += info.value;
    if (process.env.SNIPPY_DEBUG) console.log(`[buf] "${this.buffer}"`);
    if (this.buffer.length > MAX_BUFFER) this.buffer = this.buffer.slice(-MAX_BUFFER);
    this._tryMatch();
  }

  _tryMatch() {
    if (this.byAbbrev.size === 0) return;
    const lower = this.buffer.toLowerCase();
    const candidates = this.byLast && this.byLast.get(lower[lower.length - 1]);
    if (!candidates) return;
    // Find the longest abbreviation that is a suffix of the buffer AND is
    // anchored at a word boundary (start of buffer or a non-word char before).
    let best = null;
    for (const [key, rec] of candidates) {
      if (!lower.endsWith(key)) continue;
      const typed = this.buffer.slice(this.buffer.length - key.length); // original case
      // When smart-case is off, require an exact-case match.
      if (!this.smartCase && typed !== rec.abbr) continue;
      const before = this.buffer.length - key.length - 1;
      if (before >= 0) {
        const prev = this.buffer[before];
        const abbrStartsWord = /\w/.test(rec.abbr[0]);
        if (abbrStartsWord && /\w/.test(prev)) continue;
      }
      if (!best || key.length > best.key.length) best = { key, rec, typed };
    }
    if (!best) return;
    if (!this._appAllowed()) { this.buffer = ''; return; } // not an allowed app
    this._expand(best.typed, best.rec.snip, best.rec.gid);
  }

  _expand(typed, snip, gid) {
    const { raw, rich } = this.source(snip);
    const backspaces = typed.length;
    this.buffer = '';
    this.lastExpansion = { abbreviation: snip.abbreviation, label: snip.label || snip.abbreviation, id: snip.id, groupId: gid };

    // Fill-in forms: erase the trigger now (while the target app still has
    // focus), capture that window, and hand off to the UI to collect values.
    const fields = parseFields(raw);
    if (fields.length && this.onFillIn) {
      const n = injector.eventCount(backspaces, '');
      this.suppress += n;
      this._armSuppress();
      this.injected(n, injector.typeExpansion(backspaces, ''));
      let handle = null;
      try { handle = activeapp.getForegroundHandle ? activeapp.getForegroundHandle() : null; } catch {}
      console.log(`[engine] fill-in "${typed}" (${fields.length} field${fields.length === 1 ? '' : 's'})`);
      try { this.onFillIn({ template: raw, rich, fields, handle, method: this.method, snippet: { id: snip.id, label: snip.label, abbreviation: snip.abbreviation }, gid }); } catch {}
      return;
    }

    let { text, caretLeft } = this.render(raw, snip.id, rich);
    if (rich) {
      // Rich text always goes in through the clipboard as HTML (+ a plain copy).
      const html = unliteral(text);
      text = htmlToText(html);
      const prev = clipsave.snapshot();
      writeRichClipboard(html, text, this.clipboardOwner);
      setTimeout(() => {
        const n = injector.pasteEventCount(backspaces, 0);
        this.suppress += n;
        this._armSuppress();
        this.injected(n, injector.pasteExpansion(backspaces, 0));
        this._restoreClipboard(prev, 400);
      }, INJECT_DELAY_MS);
      console.log(`[engine] expanded "${typed}" -> rich (${html.length} bytes html)`);
      const info = { ...this.lastExpansion, chars: text.length, savedChars: Math.max(0, text.length - backspaces) };
      if (this.onExpand) { try { this.onExpand(info); } catch {} }
      return;
    }
    if (this.smartCase) text = adaptCase(text, typed, snip.abbreviation);

    // Automation snippet: type, press keys and pause step by step.
    if (hasActions(text)) {
      setTimeout(() => { this.runSequence(backspaces, text).catch((e) => console.error('[engine] sequence failed:', e && e.message)); }, INJECT_DELAY_MS);
      const visible = stripActions(text);
      console.log(`[engine] expanded "${typed}" -> sequence of ${splitActions(text).length} steps`);
      const info = { ...this.lastExpansion, chars: visible.length, savedChars: Math.max(0, visible.length - backspaces) };
      if (this.onExpand) { try { this.onExpand(info); } catch {} }
      return;
    }
    text = unliteral(text);

    const usePaste = this.method === 'paste'
      || text.length >= SMOOTH_PASTE_THRESHOLD
      || /\n/.test(text);

    // Inject after a short settle delay (see INJECT_DELAY_MS). The suppression
    // counter is armed inside the timeout, right before we synthesize input, so
    // the real triggering key's keyup (which arrives during the delay) is not
    // miscounted against our own injected events.
    if (usePaste && injector.pasteExpansion) {
      const prev = clipsave.snapshot();
      quietClip(), clipboard.writeText(text); // stage it now so the clipboard has time to settle
      setTimeout(() => {
        const n = injector.pasteEventCount(backspaces, caretLeft);
        this.suppress += n;
        this._armSuppress();
        this.injected(n, injector.pasteExpansion(backspaces, caretLeft));
        this._restoreClipboard(prev, 300);
      }, INJECT_DELAY_MS);
    } else {
      setTimeout(() => {
        const n = injector.eventCount(backspaces, text, caretLeft);
        this.suppress += n;
        this._armSuppress();
        this.injected(n, injector.typeExpansion(backspaces, text, caretLeft));
      }, INJECT_DELAY_MS);
    }

    console.log(`[engine] expanded "${typed}" -> ${JSON.stringify(text.slice(0, 40))} (${backspaces} backspaces, via=${usePaste ? 'paste' : 'type'})`);
    const info = { ...this.lastExpansion, chars: text.length, savedChars: Math.max(0, text.length - backspaces) };
    if (this.onExpand) { try { this.onExpand(info); } catch {} }
  }
}

// Clipboard HTML fragment. A meta charset keeps non-ASCII text intact in apps
// that read CF_HTML (Word, Outlook, browsers).
function wrapHtml(html) { return '<meta charset="utf-8">' + html; }

// Office apps (Word, Outlook, OneNote…) ignore images embedded as data: URLs in
// pasted HTML but do load local files, so for them each image is written to a
// temp file and referenced by path. Everything else gets the embedded images.
const OFFICE_EXE = /^(winword|outlook|onenote|powerpnt|excel|mspub)\.exe$/i;
function dataUrlToFileUrl(url) {
  const m = /^data:image\/([a-z+.-]+);base64,(.+)$/i.exec(url);
  if (!m) return null;
  const ext = m[1].toLowerCase().replace('jpeg', 'jpg');
  const buf = Buffer.from(m[2], 'base64');
  const dir = path.join(os.tmpdir(), 'snippy-images');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) + '.' + ext);
  if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
  return 'file:///' + file.replace(/\\/g, '/');
}

// Everything to put on the clipboard for one rich expansion.
function richClipboard(html, text) {
  let target = '';
  try { const fg = activeapp.getForegroundApp && activeapp.getForegroundApp(); target = (fg && fg.name) || ''; } catch {}
  let out = html;
  if (OFFICE_EXE.test(target)) {
    out = html.replace(/(<img\b[^>]*?\bsrc=")(data:image\/[^"]+)(")/gi, (m, a, u, b) => {
      try { const f = dataUrlToFileUrl(u); return f ? a + f + b : m; } catch { return m; }
    });
  }
  const payload = { html: wrapHtml(out), text };
  // A picture-only snippet also goes on the clipboard as a plain image, so it
  // pastes into apps that don't take HTML at all (chat apps, Paint, …).
  const pictureOnly = !String(text || '').replace(/\[image\]/g, '').trim();
  const imgs = [...html.matchAll(/<img\b[^>]*?\bsrc="(data:image\/[^"]+)"/gi)].map((m) => m[1]);
  if (imgs.length && pictureOnly) {
    // GIFs (and WebP) can't be a clipboard bitmap without losing the animation,
    // and Electron can't even decode them, so outside Office they're pasted as
    // files instead, the way Discord/Slack/Teams expect an uploaded GIF.
    const animated = imgs.some((u) => !/^data:image\/(png|jpe?g|bmp);/i.test(u));
    if (animated && !OFFICE_EXE.test(target) && filedrop.supported) {
      const files = [];
      for (const u of imgs) { try { const f = dataUrlToFileUrl(u); if (f) files.push(f.replace(/^file:\/\/\//, '').replace(/\//g, '\\')); } catch {} }
      if (files.length) payload.files = files;
    } else if (imgs.length === 1) {
      try { const img = nativeImage.createFromDataURL(imgs[0]); if (!img.isEmpty()) payload.image = img; } catch {}
    }
  }
  return payload;
}

// Stage a rich expansion on the clipboard: files for animated picture-only
// snippets, otherwise HTML + plain text (+ image).
function writeRichClipboard(html, text, hwnd) {
  const payload = richClipboard(html, text);
  quietClip();
  if (payload.files && filedrop.writeFiles(payload.files, hwnd)) return;
  delete payload.files;
  clipboard.write(payload);
}

// Backwards-compatible helper (macros only, no counter side effects).
function renderExpansion(raw) { return unliteral(renderTemplate(raw, { counter: () => 0 }).text); }

module.exports = new Engine();
module.exports.renderExpansion = renderExpansion;
module.exports.renderTemplate = renderTemplate;
module.exports.parseFields = parseFields;
module.exports.fillTemplate = fillTemplate;
module.exports.adaptCase = adaptCase;
module.exports.randomOptions = randomOptions;
module.exports.htmlToText = htmlToText;
module.exports.wrapHtml = wrapHtml;
module.exports.richClipboard = richClipboard;
module.exports.writeRichClipboard = writeRichClipboard;
module.exports.hasActions = hasActions;
module.exports.splitActions = splitActions;
module.exports.stripActions = stripActions;
