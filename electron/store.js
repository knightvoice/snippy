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
  counter: 0,              // persistent value for the {counter} macro
  launchAtLogin: false,    // start Snippy when you log in to Windows
  startHidden: false,      // when launched at login, start hidden in the tray
  autoUpdate: true         // check GitHub for a newer version on launch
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

  return { version: DB_VERSION, settings, stats: normalizeStats(d.stats), groups: groups.map(normalizeGroup) };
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
      return normalize({ settings: {}, groups: [] });
    }
    const d = defaultData();
    save(d);
    return d;
  }
}

function save(data) {
  const out = normalize(data);
  rotateBackup();  // snapshot the previous version before overwriting it
  fs.mkdirSync(path.dirname(dbPath()), { recursive: true });
  fs.writeFileSync(dbPath(), JSON.stringify(out, null, 2), 'utf8');
  return out;
}

module.exports = { load, save, normalize, newId, dbPath, DB_VERSION, DEFAULT_SETTINGS, emptyStats };
