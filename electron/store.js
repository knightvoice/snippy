// Snippet library + settings persistence (v2: groups -> snippets).
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const DB_VERSION = 2;

function dbPath() {
  return path.join(app.getPath('userData'), 'snippy-data.json');
}

function newId(prefix) {
  return (prefix || 's') + '-' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
}

// --- automatic rotating backups ---------------------------------------------
const MAX_BACKUPS = 8;
const BACKUP_MIN_INTERVAL_MS = 10 * 60 * 1000; // at most one backup per 10 min
let lastBackupAt = 0;

function backupDir() { return path.join(app.getPath('userData'), 'backups'); }

// Copy the current data file into backups/ before it gets overwritten, keeping
// the newest MAX_BACKUPS. Throttled so frequent autosaves don't churn; the
// first save after launch always backs up (capturing the pre-session state), so
// a bad edit or crash can never wipe the library beyond recovery.
function rotateBackup() {
  try {
    const src = dbPath();
    if (!fs.existsSync(src)) return;
    const now = Date.now();
    if (now - lastBackupAt < BACKUP_MIN_INTERVAL_MS) return;
    const dir = backupDir();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(src, path.join(dir, `snippy-data-${stamp}.json`));
    lastBackupAt = now;
    const files = fs.readdirSync(dir).filter((f) => /^snippy-data-.*\.json$/.test(f)).sort();
    while (files.length > MAX_BACKUPS) { try { fs.unlinkSync(path.join(dir, files.shift())); } catch {} }
  } catch (err) {
    console.error('[store] backup failed:', err && err.message);
  }
}

const DEFAULT_SETTINGS = {
  enabled: true,
  method: 'type',          // 'type' | 'paste'
  theme: 'dark',           // 'dark' | 'light'
  playSound: false,        // beep after expansion
  spellcheck: true,        // English spell check in the editor (on by default)
  sortBy: 'manual',        // 'manual' | 'abbrev' | 'label' | 'created' | 'updated'
  hotkeyEnable: '',        // e.g. 'CommandOrControl+Shift+E'
  hotkeyDisable: '',
  hotkeyToggle: '',
  appScope: 'all',         // 'all' | 'only' | 'except'
  appList: [],             // executable names, e.g. ['chrome.exe']
  smartCase: true,         // case-insensitive trigger + case-adaptive output
  hotkeySearch: '',        // global hotkey to open the quick-search popup
  clipHistory: true,       // remember the last 10 copies (in memory only)
  hotkeyClipboard: 'CommandOrControl+Alt+V', // opens the clipboard history popup
  launchAtLogin: false,    // start Snippy when you log in to Windows
  startHidden: false,      // when launched at login, start hidden in the tray
  autoUpdate: true,        // check GitHub for a newer version on launch
  runAsAdmin: false,       // Windows: start with administrator rights (to expand in admin apps)
  sidebarWidth: 340        // width of the snippet list pane (px), user-resizable
};

function emptyStats() {
  return { expansions: 0, charsSaved: 0, byId: {} };
}

function normalizeStats(s) {
  const d = s && typeof s === 'object' ? s : {};
  return {
    expansions: Number(d.expansions) || 0,
    charsSaved: Number(d.charsSaved) || 0,
    byId: (d.byId && typeof d.byId === 'object') ? d.byId : {}
  };
}

function defaultData() {
  const now = Date.now();
  return {
    version: DB_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    stats: emptyStats(),
    counters: {},
    groups: [
      {
        id: 'g-default',
        name: 'My Snippets',
        enabled: true,
        snippets: [
          { id: newId(), abbreviation: ';sig', expansion: 'Best regards,\nAlex', label: 'Signature', createdAt: now, updatedAt: now },
          { id: newId(), abbreviation: ';addr', expansion: '123 Example Street, Springfield', label: 'Address', createdAt: now, updatedAt: now },
          { id: newId(), abbreviation: ';date', expansion: '{date}', label: "Today's date (macro)", createdAt: now, updatedAt: now },
          { id: newId(), abbreviation: '@@', expansion: 'alex@example.com', label: 'Email', createdAt: now, updatedAt: now },
          { id: newId(), abbreviation: ';lorem', expansion: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.', label: 'Lorem', createdAt: now, updatedAt: now },
          { id: newId(), abbreviation: ';tmrw', expansion: '{date +1d}', label: "Tomorrow's date (macro)", createdAt: now, updatedAt: now },
          { id: newId(), abbreviation: ';hi', expansion: 'Hi {field:Name},\n\n{cursor}\n\nThanks,\nAlex', label: 'Greeting (fill-in + cursor)', createdAt: now, updatedAt: now }
        ]
      }
    ]
  };
}

function normalizeSnippet(s) {
  const now = Date.now();
  return {
    id: s.id || newId(),
    abbreviation: String(s.abbreviation || '').trim(),
    expansion: String(s.expansion == null ? '' : s.expansion),
    label: String(s.label || ''),
    // 'plain' (default) or 'rich'. Rich snippets keep HTML in `html`; `expansion`
    // then holds a plain-text copy used for search and as a fallback.
    format: s.format === 'rich' ? 'rich' : 'plain',
    html: s.format === 'rich' ? String(s.html || '') : '',
    createdAt: s.createdAt || now,
    updatedAt: s.updatedAt || now
  };
}

function normalizeGroup(g) {
  return {
    id: g.id || newId('g'),
    name: String(g.name || 'Untitled group'),
    enabled: g.enabled !== false,
    parentId: g.parentId || null, // null = top-level; otherwise nested in that group
    collapsed: !!g.collapsed,     // folded shut in the sidebar (imports start this way)
    snippets: Array.isArray(g.snippets) ? g.snippets.map(normalizeSnippet) : []
  };
}

function normalize(data) {
  const d = data && typeof data === 'object' ? data : {};
  const settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
  let groups = Array.isArray(d.groups) ? d.groups : null;

  // migrate v1 (flat snippets) -> v2 (single default group)
  if (!groups && Array.isArray(d.snippets)) {
    groups = [{ id: 'g-default', name: 'My Snippets', enabled: true, snippets: d.snippets }];
  }
  if (!groups) groups = defaultData().groups;
  const groupsN = groups.map(normalizeGroup);

  // A folder can't end up inside itself (A in B, B in A, or A in A — e.g. from
  // a hand-edited or broken import). Such a loop would hide its snippets, so
  // the folder that closes the loop is moved back to the top level.
  const byId = new Map(groupsN.map((g) => [g.id, g]));
  for (const g of groupsN) {
    const chain = new Set([g.id]);
    for (let p = g.parentId; p && byId.has(p); p = byId.get(p).parentId) {
      if (chain.has(p)) { g.parentId = null; break; }
      chain.add(p);
    }
  }

  // Per-snippet {counter} values. Keep only counters whose snippet still exists,
  // so deleting a snippet drops its count (a fresh snippet starts again at 1).
  const liveIds = new Set();
  for (const g of groupsN) for (const s of g.snippets) liveIds.add(s.id);
  const countersIn = (d.counters && typeof d.counters === 'object') ? d.counters : {};
  const counters = {};
  for (const [id, n] of Object.entries(countersIn)) {
    if (liveIds.has(id) && Number.isFinite(Number(n))) counters[id] = Number(n);
  }

  return { version: DB_VERSION, settings, stats: normalizeStats(d.stats), groups: groupsN, counters };
}

function load() {
  let existed = false;
  try {
    let txt = fs.readFileSync(dbPath(), 'utf8');
    existed = true;
    if (txt.charCodeAt(0) === 0xFEFF) txt = txt.slice(1); // tolerate a UTF-8 BOM
    return normalize(JSON.parse(txt));
  } catch (err) {
    // Only seed defaults when the file is genuinely absent. If it exists but
    // failed to parse, DON'T clobber it — keep a .corrupt backup and start
    // empty so the user can recover rather than silently losing their library.
    if (existed) {
      try { fs.copyFileSync(dbPath(), dbPath() + '.corrupt'); } catch {}
      console.error('[store] data file unreadable; kept a .corrupt backup:', err && err.message);
      const restored = loadNewestBackup();
      if (restored) return restored;
      return normalize({ settings: {}, groups: [] });
    }
    const d = defaultData();
    save(d);
    return d;
  }
}

// The data file couldn't be read: fall back to the newest automatic backup that
// can, so the library comes back by itself instead of opening empty.
function loadNewestBackup() {
  let files = [];
  try { files = fs.readdirSync(backupDir()).filter((f) => /^snippy-data-.*\.json$/.test(f)).sort().reverse(); } catch { return null; }
  for (const f of files) {
    try {
      let txt = fs.readFileSync(path.join(backupDir(), f), 'utf8');
      if (txt.charCodeAt(0) === 0xFEFF) txt = txt.slice(1);
      const d = normalize(JSON.parse(txt));
      console.error('[store] restored the library from backup', f);
      return d;
    } catch {}
  }
  return null;
}

// Write a file so it's never left half-written: write a temporary copy next to
// it, then swap it in with one rename. If the swap is refused (antivirus or
// sync tools can briefly lock the file on Windows), write it directly.
function writeFileSafe(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  try { fs.renameSync(tmp, file); }
  catch {
    try { fs.writeFileSync(file, text, 'utf8'); }
    finally { try { fs.unlinkSync(tmp); } catch {} } // no stray .tmp left behind, even if this fails too
  }
}

// Keep a plain, shareable copy of the whole library next to the data file, as
// "My Snippets.snippy". It's rewritten on every save, so the folder the user
// opens from Preferences always holds an up-to-date file they can share or copy
// to another computer and import. Same format the Export command produces.
const SHARED_LIBRARY_NAME = 'My Snippets.snippy';
function writeSharedLibrary(out) {
  try {
    const payload = {
      app: 'snippy', format: 'snippy-library', version: DB_VERSION,
      exportedAt: new Date().toISOString(), groups: out.groups
    };
    writeFileSafe(path.join(app.getPath('userData'), SHARED_LIBRARY_NAME), JSON.stringify(payload, null, 2));
  } catch (err) {
    console.error('[store] shared library write failed:', err && err.message);
  }
}

// The groups the shareable copy was last written from. Saves that only change
// usage numbers (one after every expansion) pass the same groups again, so the
// second large file is only rewritten when the library itself changed.
// The editor saves after every pause in typing, so the shareable copy waits
// until the edits stop for 2 s and is then written once (flush() writes it
// straight away, e.g. when Snippy quits).
const SHARED_DELAY_MS = 2000;
let sharedFrom = null;
let sharedPending = null;
let sharedTimer = null;
function flush() {
  clearTimeout(sharedTimer);
  sharedTimer = null;
  const out = sharedPending;
  sharedPending = null;
  if (out) writeSharedLibrary(out);
}
function save(data) {
  const out = normalize(data);
  rotateBackup();  // snapshot the previous version before overwriting it
  fs.mkdirSync(path.dirname(dbPath()), { recursive: true });
  writeFileSafe(dbPath(), JSON.stringify(out, null, 2));
  if (!data || data.groups !== sharedFrom) {
    sharedPending = out; // keep the shareable "My Snippets.snippy" in sync
    sharedFrom = data ? data.groups : null;
    clearTimeout(sharedTimer);
    sharedTimer = setTimeout(flush, SHARED_DELAY_MS);
  }
  return out;
}

module.exports = { load, save, flush, normalize, newId, dbPath, DB_VERSION, DEFAULT_SETTINGS, emptyStats };
