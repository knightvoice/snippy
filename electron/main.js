const { app, BrowserWindow, Tray, Menu, MenuItem, ipcMain, nativeImage, shell, dialog, globalShortcut, clipboard, net, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const engine = require('./engine');
const injector = require('./injector');
const activeapp = require('./activeapp');
const { autoUpdater } = require('electron-updater');
// macOS installs its own updates (see macupdate.js): Squirrel.Mac only accepts
// builds signed with a paid Apple Developer ID.
const IS_MAC = process.platform === 'darwin';
const macUpdate = IS_MAC ? require('./macupdate') : null;
const macperms = IS_MAC ? require('./macperms') : null;
const closeanim = require('./closeanim');
const introanim = require('./introanim');
const winadmin = require('./winadmin');
let macDownloading = false;
let adminDeclined = false; // "Run as administrator" is on, but Windows' prompt was refused at startup

// Allow the renderer's expansion "beep" to play without a user gesture.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
let fillWindow = null;        // fill-in form popup
let searchWindow = null;      // quick-search popup
let pendingFill = null;       // { handle, template, method, snippet, gid }
let searchTarget = null;      // foreground window handle captured when search opened
let tray = null;
let data = null;
let quitting = false;
let statsSaveTimer = null;
let lastPromptedVersion = null; // so the "update ready" dialog shows once per version

const INDEX_HTML = path.join(__dirname, '..', 'renderer', 'dist', 'index.html');
const ICON_PATH = path.join(__dirname, '..', 'assets', 'icon.png');

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// Only Snippy's own pages may use the IPC calls below: the app window and its
// popups, at their top level (not something loaded inside them). Those pages
// only ever show Snippy's own files, so this is a second guard.
function fromSnippy(e) {
  const wc = e && e.sender;
  if (!wc || wc.isDestroyed()) return false;
  const own = [mainWindow, fillWindow, searchWindow, clipsWindow]
    .some((w) => w && !w.isDestroyed() && w.webContents === wc);
  const frame = e.senderFrame;
  return own && !!frame && !frame.parent && /^file:/i.test(frame.url || '');
}
function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (!fromSnippy(e)) { console.warn(`[ipc] refused "${channel}" from a page that isn't Snippy's`); return null; }
    return fn(e, ...args);
  });
}

function publicData() {
  return {
    settings: data.settings,
    groups: data.groups,
    stats: data.stats || store.emptyStats(),
    platform: process.platform,
    injectionSupported: injector.supported,
    version: app.getVersion(),
    admin: { ...winadmin.status(), declined: adminDeclined },
    hotkeyFailed
  };
}

// Close this Snippy and start a new one with (or without) administrator
// rights. Returns false if that didn't happen (Windows' prompt was refused);
// this Snippy then keeps running as it is.
function restartSnippy(asAdmin, { hidden = false } = {}) {
  flushStatsSave();
  app.releaseSingleInstanceLock(); // so the new Snippy doesn't hand itself back to this one
  const ok = asAdmin ? winadmin.startElevated(hidden ? ['--hidden'] : []) : winadmin.startNormal();
  if (!ok) { app.requestSingleInstanceLock(); return false; }
  quitting = true;
  app.quit();
  return true;
}

// --- auto-update (electron-updater reading GitHub Releases) ---
let updateState = { status: 'idle' }; // idle|checking|none|downloading|downloaded|error|dev
let downloadingVersion = null;          // shown with the download progress
function sendUpdate(state) {
  updateState = state;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update-status', state);
}
function setupUpdater() {
  autoUpdater.autoDownload = !IS_MAC;          // fetch the update as soon as one is found
  autoUpdater.autoInstallOnAppQuit = !IS_MAC;  // ...and install it when the app next quits
  autoUpdater.on('checking-for-update', () => sendUpdate({ status: 'checking' }));
  autoUpdater.on('update-available', (info) => {
    const version = info && info.version;
    downloadingVersion = version || null;
    if (!IS_MAC) { sendUpdate({ status: 'downloading', version, percent: 0 }); return; }
    if (macUpdate.hasUpdate()) { sendUpdate({ status: 'downloaded', version }); promptInstall(version); return; }
    if (macDownloading) return;
    const can = macUpdate.canSelfUpdate();
    if (!can.ok) { sendUpdate({ status: 'error', message: `Version ${version} is available. ${can.reason}` }); return; }
    macDownloading = true;
    sendUpdate({ status: 'downloading', version, percent: 0 });
    macUpdate.download(info, (percent) => sendUpdate({ status: 'downloading', version, percent }))
      .then(() => { sendUpdate({ status: 'downloaded', version }); promptInstall(version); })
      .catch((err) => sendUpdate({ status: 'error', message: (err && err.message) || String(err) }))
      .finally(() => { macDownloading = false; });
  });
  autoUpdater.on('update-not-available', () => sendUpdate({ status: 'none' }));
  autoUpdater.on('download-progress', (p) => sendUpdate({ status: 'downloading', version: downloadingVersion, percent: Math.round((p && p.percent) || 0) }));
  autoUpdater.on('update-downloaded', (info) => {
    const v = info && info.version;
    sendUpdate({ status: 'downloaded', version: v });
    promptInstall(v); // pop a "new version available — now or later?" window
  });
  autoUpdater.on('error', (err) => sendUpdate({ status: 'error', message: (err && err.message) || String(err) }));
}

// A new version has finished downloading: ask the user whether to install it now
// (restart into it) or later (it installs automatically next time Snippy quits).
async function promptInstall(version) {
  if (version && version === lastPromptedVersion) return; // only ask once per version
  lastPromptedVersion = version || lastPromptedVersion;
  try {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
    const r = await dialog.showMessageBox(mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined, {
      type: 'info',
      buttons: ['Update now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      title: 'Update available',
      message: `A new version of Snippy${version ? ' (v' + version + ')' : ''} is available.`,
      detail: 'Do you want to update now? Snippy will restart to install it. If you choose Later, it installs automatically the next time you quit Snippy.'
        + (IS_MAC ? '\n\nAfter updating, macOS may ask you to allow Snippy in Accessibility and Input Monitoring again.' : '')
    });
    if (r.response === 0) installUpdateNow();
  } catch (e) { console.error('[update] prompt failed:', e && e.message); }
}

// Restart into the downloaded update.
function installUpdateNow() {
  flushStatsSave();           // don't lose stats recorded this session
  quitting = true;
  if (IS_MAC) { if (macUpdate.install(true)) app.quit(); return; }
  autoUpdater.quitAndInstall();
}
function checkForUpdates() {
  // The updater only works in the packaged app (it reads the bundled feed URL).
  if (!app.isPackaged) { sendUpdate({ status: 'dev' }); return; }
  try { autoUpdater.checkForUpdates(); }
  catch (e) { sendUpdate({ status: 'error', message: e.message }); }
}

// --- usage stats ---
function bumpStats(id, savedChars) {
  if (!data.stats) data.stats = store.emptyStats();
  data.stats.expansions += 1;
  data.stats.charsSaved += Math.max(0, savedChars | 0);
  if (id) data.stats.byId[id] = (data.stats.byId[id] || 0) + 1;
  scheduleStatsSave();
}
function scheduleStatsSave() {
  clearTimeout(statsSaveTimer);
  statsSaveTimer = setTimeout(() => { try { store.save(data); } catch {} notifyStats(); }, 1200);
}
// Only the numbers changed: send just those. Sending the whole library here
// could overwrite an edit the window saved a moment earlier.
function notifyStats() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('stats-changed', data.stats || store.emptyStats());
}
// Write any pending stats to disk right now. Called before the app quits or
// installs an update so expansion counts recorded this session are never lost.
function flushStatsSave() {
  clearTimeout(statsSaveTimer);
  statsSaveTimer = null;
  try { if (data) store.save(data); } catch (e) { console.error('[stats] flush failed:', e && e.message); }
  try { store.flush(); } catch (e) { console.error('[store] flush failed:', e && e.message); }
}

function findSnippet(id) {
  for (const g of data.groups) {
    const s = (g.snippets || []).find((x) => x.id === id);
    if (s) return { snip: s, gid: g.id };
  }
  return null;
}

// Put text on the clipboard, re-activate the window the user was typing in,
// then paste. Used by both fill-in forms and the quick-search popup.
async function injectToTarget(handle, text, caretLeft, html, actions) {
  if (!injector.supported) return;
  await returnFocus(handle);
  // Automation snippet (key presses / pauses): run it step by step instead.
  if (!html && actions) { await engine.runSequence(0, actions); return; }
  const prev = clipsave.snapshot();
  // Stage the clipboard after focusing, so rich output can adapt to the target app.
  cliphistory.quiet(1500); // Snippy's own clipboard use isn't history
  if (html) engine.writeRichClipboard(html, text, engine.clipboardOwner);
  else clipboard.writeText(text);
  await delay(30);
  const n = injector.pasteEventCount(0, caretLeft);
  engine.suppressEvents(n);
  engine.injected(n, injector.pasteExpansion(0, caretLeft));
  setTimeout(() => { try { cliphistory.quiet(1500); clipsave.restore(prev, engine.clipboardOwner); } catch {} }, 300);
}

// Hand focus back to the window the user was typing in before a popup took it.
// Windows: re-activate the captured window. macOS has no window handle to go
// back to, so Snippy hides itself, which makes macOS re-activate the app that
// was in front before it.
async function returnFocus(handle) {
  if (handle && activeapp.focusWindow) { try { activeapp.focusWindow(handle); } catch {} }
  else if (IS_MAC) { try { app.hide(); } catch {} }
  await delay(IS_MAC ? 250 : 140); // let the OS settle focus on the target window
}

// --- clipboard history ---
const cliphistory = require('./cliphistory');
const clipsave = require('./clipsave');
let clipsWindow = null;
let clipsTarget = null;
let clipsArmed = false;

function applyClipHistory() {
  if (data.settings.clipHistory === false) { cliphistory.stop(); cliphistory.clear(); return; }
  cliphistory.start((list) => {
    if (clipsWindow && !clipsWindow.isDestroyed() && clipsWindow.isVisible()) clipsWindow.webContents.send('clips-show', { items: list, enabled: true });
  });
}

function openClips() {
  if (clipsWindow && !clipsWindow.isDestroyed() && clipsWindow.isVisible()) { clipsWindow.focus(); return; } // see openSearch
  let handle = null;
  try { handle = activeapp.getForegroundHandle ? activeapp.getForegroundHandle() : null; } catch {}
  clipsTarget = handle;
  if (!clipsWindow || clipsWindow.isDestroyed()) {
    clipsWindow = createPopup('clips', 520, 460);
    clipsWindow.on('blur', () => { if (clipsArmed && clipsWindow.isVisible()) { clipsArmed = false; hidePopup(clipsWindow); } });
  }
  clipsArmed = false;
  showPopup(clipsWindow, () => {
    clipsWindow.webContents.send('clips-show', { items: cliphistory.list(), enabled: data.settings.clipHistory !== false, hotkey: data.settings.hotkeyClipboard || '' });
    clipsArmed = true;
  });
}

// Paste a history item into the app the user was in. It stays on the
// clipboard afterwards (and moves to the top of the history), like Win+V.
handle('paste-clip', async (_e, id) => {
  const t = clipsTarget; clipsTarget = null;
  clipsArmed = false;
  hidePopup(clipsWindow);
  const it = cliphistory.get(id);
  if (!it || !injector.supported) return false;
  await returnFocus(t);
  cliphistory.writeItem(it);
  await delay(30);
  const n = injector.pasteEventCount(0, 0);
  engine.suppressEvents(n);
  engine.injected(n, injector.pasteExpansion(0, 0));
  return true;
});
handle('remove-clip', (_e, id) => { cliphistory.remove(id); return cliphistory.list(); });
handle('clear-clips', () => { cliphistory.clear(); return []; });
handle('close-clips', () => { clipsTarget = null; clipsArmed = false; hidePopup(clipsWindow); return true; });
handle('open-clips', () => { openClips(); return true; });
// Turn a copied text into a new snippet in the main window.
handle('clip-to-snippet', (_e, id) => {
  const it = cliphistory.get(id);
  clipsTarget = null; clipsArmed = false;
  hidePopup(clipsWindow);
  if (!it || it.type !== 'text') return false;
  createWindow();
  const send = () => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('new-snippet-from-text', it.text);
  if (mainWindow && mainWindow.webContents.isLoading()) mainWindow.webContents.once('did-finish-load', () => setTimeout(send, 300));
  else setTimeout(send, 150);
  return true;
});

function notifyRenderer() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('data-changed', publicData());
  }
}

const { csvToSnippets, espansoToSnippets } = require('./importers');

// Snippy's windows only ever show Snippy. Clicking a link (in the rich-text
// editor or the preview), dropping a file or URL onto a window, or anything
// that tries window.open() is blocked, so the app can't get stuck on a web page.
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e) => e.preventDefault());
  contents.on('will-redirect', (e) => e.preventDefault());
});

// --- apply settings-derived side effects (engine, hotkeys, spellcheck, tray) ---
// The editor auto-saves while you type, so this runs often. Hotkeys, the login
// item (a registry write on Windows), spellcheck and the tray menu are only
// redone when one of their own settings changed.
let appliedSettings = {};
function applyAll() {
  engine.setGroups(data.groups);
  engine.setSettings(data.settings);
  const s = data.settings;
  const changed = (...keys) => keys.some((k) => appliedSettings[k] !== s[k]);
  if (changed('hotkeyEnable', 'hotkeyDisable', 'hotkeyToggle', 'hotkeySearch', 'hotkeyClipboard', 'clipHistory')) registerHotkeys();
  if (changed('clipHistory')) applyClipHistory();
  if (changed('spellcheck')) applySpellcheck();
  if (changed('launchAtLogin', 'startHidden')) applyLoginItem();
  if (changed('enabled', 'clipHistory')) refreshTray();
  if (changed('enabled')) console.log(`[data] groups=${data.groups.length} abbrevs=${engine.byAbbrev.size} enabled=${s.enabled}`);
  appliedSettings = { ...s };
}

// Register/unregister Snippy as a login item. When "start hidden" is on, the
// login launch passes --hidden so the window stays in the tray.
function applyLoginItem() {
  try {
    app.setLoginItemSettings({
      openAtLogin: !!data.settings.launchAtLogin,
      args: data.settings.startHidden ? ['--hidden'] : []
    });
  } catch (e) { console.warn('[login] setLoginItemSettings failed:', e.message); }
}

function applySpellcheck() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const ses = mainWindow.webContents.session;
  try {
    ses.setSpellCheckerEnabled(!!data.settings.spellcheck);
    if (data.settings.spellcheck) ses.setSpellCheckerLanguages(['en-US']);
  } catch {}
}

// Settings whose hotkey couldn't be registered: another app (or another
// Snippy hotkey) already uses that combination, or it isn't a valid one.
// Preferences ▸ Hotkeys shows a warning next to them.
let hotkeyFailed = [];
function registerHotkeys() {
  globalShortcut.unregisterAll();
  const s = data.settings;
  const failed = [];
  const bind = (key, fn) => {
    const accel = s[key];
    if (!accel) return;
    let ok = false;
    try { ok = globalShortcut.register(accel, fn); } catch (e) { console.warn('[hotkey] bad accelerator', accel, e.message); }
    if (!ok) { failed.push(key); console.warn(`[hotkey] ${accel} is already in use or not valid`); }
  };
  bind('hotkeyEnable', () => setEnabled(true));
  bind('hotkeyDisable', () => setEnabled(false));
  bind('hotkeyToggle', () => setEnabled(!data.settings.enabled));
  bind('hotkeySearch', () => openSearch());
  if (s.clipHistory !== false) bind('hotkeyClipboard', () => openClips());
  hotkeyFailed = failed;
}

function setEnabled(on) {
  data.settings.enabled = !!on;
  engine.setSettings(data.settings);
  store.save(data);
  refreshTray();
  notifyRenderer();
}

// --- window ---
// The main window's first showing plays the opening animation (introanim.js):
// the logo appears on its own and grows into the window. `mainReady` resolves
// once the app in the window has loaded and been drawn, so the logo grows into
// the finished app.
let introPending = false;
let mainReady = Promise.resolve();
let mainReadyResolve = () => {};
ipcMain.on('app-ready', (e) => {
  if (mainWindow && !mainWindow.isDestroyed() && e.sender === mainWindow.webContents) mainReadyResolve();
});

// Links the window can open in the browser (Buy Me a Coffee in the app bar).
// The addresses are fixed here, so the page can only ever open these.
const LINKS = {
  coffee: 'https://buymeacoffee.com/knightvoice'
};
const linkOpenedAt = {};
function openLink(e, name) {
  if (!mainWindow || mainWindow.isDestroyed() || e.sender !== mainWindow.webContents) return;
  if (!Object.prototype.hasOwnProperty.call(LINKS, name)) return;
  const now = Date.now();
  if (now - (linkOpenedAt[name] || 0) < 1500) return; // a double-click opens one tab, not two
  linkOpenedAt[name] = now;
  shell.openExternal(LINKS[name]).catch((err) => console.warn('[link] could not open', name + ':', err.message));
}
ipcMain.on('open-coffee', (e) => openLink(e, 'coffee'));

// Help ▸ Send feedback… sends to the same Supabase table as the form on
// getsnippy.app/feedback. The publishable key is public by design (it's in the
// website's code too): the database only lets it add feedback, never read it.
const FEEDBACK_URL = 'https://ltodcnnfmsmpbltczscz.supabase.co/rest/v1/feedback';
const FEEDBACK_KEY = 'sb_publishable_z-ZnIjEl4zm3Fm2ozM-CMQ_h7aL3ngB';
const FEEDBACK_KINDS = ['idea', 'problem', 'praise', 'other'];
let feedbackSentAt = 0;
let feedbackBusy = false; // one send at a time
handle('send-feedback', async (_e, input) => {
  const f = input && typeof input === 'object' ? input : {};
  const message = String(f.message || '').trim().slice(0, 2000);
  if (!message) return { ok: false, error: 'Write a message first.' };
  const email = String(f.email || '').trim();
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return { ok: false, error: 'That email address doesn’t look right.' };
  if (feedbackBusy) return { ok: false, error: 'Still sending your last message.' };
  if (Date.now() - feedbackSentAt < 20000) return { ok: false, error: 'You just sent feedback. Wait a few seconds before sending more.' };
  const kind = FEEDBACK_KINDS.includes(f.kind) ? f.kind : 'other';
  const rating = Number.isInteger(f.rating) && f.rating >= 1 && f.rating <= 5 ? f.rating : null;
  const system = kind !== 'problem' ? null
    : process.platform === 'win32' ? 'windows'
    : process.platform === 'darwin' ? (process.arch === 'arm64' ? 'mac-arm' : 'mac-intel') : null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  feedbackBusy = true;
  try {
    // Electron's fetch uses the computer's own network settings (proxy, certificates).
    const res = await net.fetch(FEEDBACK_URL, {
      method: 'POST',
      headers: { apikey: FEEDBACK_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ kind, rating, message, email: email || null, system }),
      signal: ctrl.signal,
      credentials: 'omit'
    });
    if (!res.ok) throw new Error('the server answered ' + res.status);
    feedbackSentAt = Date.now();
    return { ok: true };
  } catch (err) {
    const why = err && err.name === 'AbortError' ? 'it took too long' : (err && err.message) || 'unknown error';
    console.warn('[feedback] not sent:', why);
    return { ok: false, error: 'Couldn’t send it (' + why + '). Check your internet connection and try again.' };
  } finally { clearTimeout(timer); feedbackBusy = false; }
});

function showMainWindow() {
  closeanim.abort(); // reopened while the close animation runs
  if (introPending) {
    introanim.play(mainWindow, { light: data.settings.theme === 'light', ready: mainReady });
    return;
  }
  mainWindow.show(); mainWindow.focus();
}

function createWindow(opts) {
  const wantShow = !opts || opts.show !== false;
  if (mainWindow) {
    if (wantShow) showMainWindow();
    return;
  }
  mainWindow = new BrowserWindow({
    width: 1000, height: 680, minWidth: 780, minHeight: 500, show: false,
    title: 'Snippy', icon: ICON_PATH, backgroundColor: '#101216',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true
    }
  });
  mainWindow.setMenuBarVisibility(false);
  introPending = true;
  mainWindow.once('show', () => { introPending = false; }); // however it got shown
  mainReady = new Promise((r) => { mainReadyResolve = r; });
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'dist', 'index.html'));

  mainWindow.webContents.on('did-finish-load', applySpellcheck);

  if (process.env.SNIPPY_DEBUG) {
    mainWindow.webContents.on('console-message', (_e, level, message, line, src) => {
      console.log(`[renderer:${level}] ${message} (${src}:${line})`);
    });
  }
  mainWindow.webContents.on('render-process-gone', (_e, d) => console.error('[renderer gone]', d));

  // spellcheck suggestions on right-click
  mainWindow.webContents.on('context-menu', (_e, params) => {
    if (!data.settings.spellcheck || !params.misspelledWord) return;
    const menu = new Menu();
    for (const s of params.dictionarySuggestions) {
      menu.append(new MenuItem({ label: s, click: () => mainWindow.webContents.replaceMisspelling(s) }));
    }
    if (params.dictionarySuggestions.length) menu.append(new MenuItem({ type: 'separator' }));
    menu.append(new MenuItem({
      label: 'Add to dictionary',
      click: () => mainWindow.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord)
    }));
    menu.popup();
  });

  mainWindow.on('close', (e) => { if (!quitting) { e.preventDefault(); closeanim.squeezeAway(mainWindow, { light: data.settings.theme === 'light' }); } });
  try { engine.clipboardOwner = mainWindow.getNativeWindowHandle(); } catch {}
  mainWindow.on('closed', () => { mainWindow = null; engine.clipboardOwner = null; });
  if (wantShow) showMainWindow();
}

// Quit from the tray: play the close animation first if the window is open.
async function quitSnippy() {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
    try { await closeanim.squeezeAway(mainWindow, { light: data.settings.theme === 'light' }); } catch {}
  }
  quitting = true;
  app.quit();
}

// --- frameless popup windows (fill-in form + quick search) ---
function createPopup(hash, width, height) {
  const win = new BrowserWindow({
    width, height, show: false, frame: false, resizable: false, movable: true,
    alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#101216',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true
    }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(INDEX_HTML, { hash });
  // Closed by the OS (Alt+F4, Cmd+W) rather than Esc / Cancel: treat it as a
  // cancel, so expansion is un-paused and nothing pending is left behind.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    if (win === fillWindow) pendingFill = null;
    if (win === searchWindow) { searchTarget = null; searchArmed = false; }
    if (win === clipsWindow) { clipsTarget = null; clipsArmed = false; }
    hidePopup(win);
  });
  return win;
}

function showPopup(win, send) {
  engine.setPaused(true);           // don't let typing in the popup trigger expansions
  win.center();
  win.show();
  win.focus();
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
  else send();
}

function hidePopup(win) {
  if (win && !win.isDestroyed()) win.hide();
  engine.setPaused(false);
}

function openFillIn(payload) {
  pendingFill = { handle: payload.handle, template: payload.template, rich: !!payload.rich, method: payload.method, snippet: payload.snippet, gid: payload.gid };
  if (!fillWindow || fillWindow.isDestroyed()) fillWindow = createPopup('fillin', 480, 440);
  showPopup(fillWindow, () => fillWindow.webContents.send('fillin-show', {
    fields: payload.fields,
    label: payload.snippet.label || payload.snippet.abbreviation
  }));
}

let searchArmed = false;
function openSearch() {
  // Hotkey pressed again while it's open: keep the app the user was in as the
  // target (re-capturing now would point at this popup itself).
  if (searchWindow && !searchWindow.isDestroyed() && searchWindow.isVisible()) { searchWindow.focus(); return; }
  let handle = null;
  try { handle = activeapp.getForegroundHandle ? activeapp.getForegroundHandle() : null; } catch {}
  searchTarget = handle;
  if (!searchWindow || searchWindow.isDestroyed()) {
    searchWindow = createPopup('search', 560, 440);
    // click-away to dismiss (only once it's actually been shown)
    searchWindow.on('blur', () => { if (searchArmed && searchWindow.isVisible()) { searchArmed = false; hidePopup(searchWindow); } });
  }
  searchArmed = false;
  showPopup(searchWindow, () => {
    // Only what the list shows: rich snippets' HTML (pictures, GIFs) stays here.
    const groups = data.groups.map((g) => ({ name: g.name, snippets: (g.snippets || []).map((x) => ({
      id: x.id, abbreviation: x.abbreviation, label: x.label, expansion: x.expansion })) }));
    searchWindow.webContents.send('search-show', { groups });
    searchArmed = true;
  });
}

// --- tray ---
function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Snippy', enabled: false },
    { type: 'separator' },
    { label: 'Open Snippet Manager', click: createWindow },
    { label: 'Preferences…', click: openPreferences },
    { label: 'Expansion enabled', type: 'checkbox', checked: data.settings.enabled, click: (i) => setEnabled(i.checked) },
    { label: 'Clipboard history', enabled: data.settings.clipHistory !== false, click: () => openClips() },
    { type: 'separator' },
    { label: 'Quit Snippy', click: () => quitSnippy() }
  ]);
}
// Show the main window with the Preferences dialog open.
function openPreferences() {
  createWindow();
  const send = () => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('open-preferences');
  if (mainWindow && mainWindow.webContents.isLoading()) mainWindow.webContents.once('did-finish-load', () => setTimeout(send, 300));
  else send();
}
function refreshTray() { if (tray) tray.setContextMenu(buildTrayMenu()); }
function createTray() {
  let img = nativeImage.createFromPath(ICON_PATH);
  if (img.isEmpty()) img = nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip('Snippy'); // just the name, nothing after it
  tray.on('click', createWindow);
  refreshTray();
}

function startEngine() {
  try { engine.start(); } catch (err) { console.error('[engine] start failed:', err); }
}

// macOS: the keyboard hook may only start once Accessibility and Input
// Monitoring are allowed. Starting it earlier can freeze Snippy on its first
// launch, so until then we explain what to allow and check again every 2 s.
//
// The first time a new version runs (after an update), entries that are
// switched on but not working belong to the previous build (see macperms.js).
// Clear them first, so the entries macOS adds now are for this build.
const lastRunFile = () => path.join(app.getPath('userData'), 'last-run-version');
let permTimer = null;
async function startEngineWhenAllowed() {
  let lastRun = '';
  try { lastRun = fs.readFileSync(lastRunFile(), 'utf8').trim(); } catch {}
  try { fs.writeFileSync(lastRunFile(), app.getVersion()); } catch {}
  if (macperms.hookAllowed()) { startEngine(); return; }
  if (lastRun !== app.getVersion()) await macperms.resetStale();
  console.log('[engine] waiting for macOS permissions:', JSON.stringify(macperms.status()));
  macperms.prompt();
  permTimer = setInterval(() => {
    if (!macperms.hookAllowed()) return;
    clearInterval(permTimer); permTimer = null;
    console.log('[engine] macOS permissions granted, starting');
    startEngine();
  }, 2000);
  setTimeout(showPermissionHelp, 1500);
}

function showPermissionHelp() {
  if (!permTimer) return; // allowed in the meantime
  const s = macperms.status();
  const missing = [!s.accessibility && 'Accessibility', !s.inputMonitoring && 'Input Monitoring'].filter(Boolean);
  if (!missing.length) return;
  const both = missing.length > 1;
  const parent = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() ? mainWindow : undefined;
  const opts = {
    type: 'info',
    title: 'Allow Snippy to use the keyboard',
    message: 'Snippy needs permission before it can expand snippets',
    detail: `Open System Settings ▸ Privacy & Security ▸ ${missing.join(' and ')}, and switch Snippy on`
      + (both ? ' in both lists' : '') + '. If Snippy isn’t in a list, click + and add it from Applications. '
      + 'Snippy starts working by itself as soon as you allow it.\n\n'
      + 'Already switched on? macOS is still holding on to an older Snippy. Select Snippy in the list, '
      + 'click − to remove it, then click + and add Snippy from Applications again. If it still doesn’t '
      + 'expand, quit Snippy and open it again.',
    buttons: [!s.accessibility ? 'Open Accessibility' : 'Open Input Monitoring', 'Later'],
    defaultId: 0,
    cancelId: 1
  };
  const box = parent ? dialog.showMessageBox(parent, opts) : dialog.showMessageBox(opts);
  box.then(({ response }) => {
    if (response !== 0) return;
    macperms.openSettings(!s.accessibility ? 'accessibility' : 'input');
    // After the first one is allowed, point at the second one too.
    if (both) {
      const wait = setInterval(() => {
        if (!permTimer) { clearInterval(wait); return; }
        if (macperms.status().accessibility) { clearInterval(wait); showPermissionHelp(); }
      }, 2000);
    }
  }).catch(() => {});
}

// --- single instance ---
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', createWindow);
  app.whenReady().then(() => {
    // Snippy's pages never need the camera, microphone, location, notifications
    // or any other browser permission: refuse them all.
    try { session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); } catch {}
    data = store.load();
    // Preferences ▸ Run as administrator: restart with admin rights before
    // anything else starts. If Windows' prompt is refused, carry on normally.
    if (!IS_MAC && data.settings.runAsAdmin && !winadmin.startedElevated()) {
      const s = winadmin.status();
      if (s.adminAccount && !s.elevated) {
        if (restartSnippy(true, { hidden: process.argv.includes('--hidden') })) return;
        adminDeclined = true;
        console.log('[admin] Windows did not allow running as administrator; starting normally');
      }
    }
    engine.onExpand = (info) => {
      bumpStats(info.id, info.savedChars);
      // Sound is played in the renderer (Web Audio) so it's an actual soft beep.
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('expanded', { ...info, playSound: !!data.settings.playSound });
      }
    };
    engine.isOwnAppFocused = () => !!BrowserWindow.getFocusedWindow();
    engine.onFillIn = (payload) => { try { openFillIn(payload); } catch (e) { console.error('[fillin]', e); } };
    engine.onCounter = (counters) => { data.counters = counters; scheduleStatsSave(); };
    engine.initCounters(data.counters || {});
    if (!IS_MAC) startEngine();
    createTray();
    createWindow({ show: !process.argv.includes('--hidden') });
    if (IS_MAC) startEngineWhenAllowed().catch((e) => console.error('[engine] permission check failed:', e));
    applyAll();
    setupUpdater();
    if (data.settings.autoUpdate) setTimeout(() => checkForUpdates(), 4000);
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}

app.on('window-all-closed', () => {});
app.on('before-quit', () => {
  quitting = true; introanim.abort(); flushStatsSave(); engine.stop(); globalShortcut.unregisterAll();
  // A Mac update the user chose to install "Later" goes in now (no relaunch).
  if (IS_MAC && macUpdate.hasUpdate()) { try { macUpdate.install(false); } catch (e) { console.error('[update] install failed:', e && e.message); } }
});

// --- IPC ---
handle('get-data', () => publicData());

// The window saves after every edit. The reply is kept small (the window
// already has the library), and a failed write is reported instead of lost.
handle('save-data', (_e, incoming) => {
  if (!incoming || typeof incoming !== 'object') return { ok: false, error: 'nothing to save', hotkeyFailed };
  // The engine's in-memory per-snippet counters are authoritative; don't let a
  // stale renderer snapshot (which never carries counters) roll them back.
  const counters = engine._countersInit ? engine.counters : data.counters;
  data = store.normalize({ settings: incoming.settings, groups: incoming.groups, stats: data.stats, counters });
  applyAll(); // setGroups prunes counters for any snippet the renderer removed
  try { store.save(data); }
  catch (e) {
    console.error('[store] save failed:', e && e.message);
    return { ok: false, error: (e && e.message) || 'unknown error', hotkeyFailed };
  }
  return { ok: true, hotkeyFailed };
});

handle('new-id', (_e, prefix) => store.newId(prefix));

handle('list-apps', () => {
  try { return { supported: activeapp.supported, apps: activeapp.listApps() }; }
  catch { return { supported: false, apps: [] }; }
});

handle('copy-text', (_e, text) => {
  try { require('electron').clipboard.writeText(String(text || '')); return true; } catch { return false; }
});

// Live preview for the editor: what this (unsaved) draft would produce.
handle('preview-snippet', (_e, snip) => {
  try { return engine.preview(snip || {}); } catch (e) { return { error: e.message }; }
});

// Image on the OS clipboard (screenshots, images copied from Paint/Explorer…)
// as a PNG data URL, for pasting into the rich-text editor.
handle('read-clipboard-image', () => {
  try { const img = clipboard.readImage(); return img.isEmpty() ? null : img.toDataURL(); } catch { return null; }
});

// Download a web image (e.g. a GIF copied from a website) so the snippet keeps
// its own copy instead of depending on that site. Images only, 8 MB max.
const MAX_FETCH_IMAGE = 8 * 1024 * 1024;
handle('fetch-image', async (_e, url) => {
  try {
    if (!/^https:\/\//i.test(String(url))) return null;
    const res = await net.fetch(url);
    if (!res.ok || !res.body) return null;
    if (res.url && !/^https:\/\//i.test(res.url)) return null; // redirected off https
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(png|jpe?g|gif|webp|bmp)$/.test(type)) return null;
    if (Number(res.headers.get('content-length')) > MAX_FETCH_IMAGE) return null;
    // Read it in pieces and stop as soon as it's too big, rather than
    // downloading a huge file into memory first.
    const reader = res.body.getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_FETCH_IMAGE) { reader.cancel().catch(() => {}); return null; }
      parts.push(Buffer.from(value));
    }
    return `data:${type};base64,${Buffer.concat(parts).toString('base64')}`;
  } catch { return null; }
});

handle('set-test-mode', (_e, on) => { engine.setTestMode(!!on); return true; });

// Preferences ▸ Run as administrator was switched. The window has already saved
// the setting; offer to restart now so it takes effect. Returns
// { restarted } or { declined: true } when Windows' prompt was refused, in
// which case the setting is switched back off.
handle('set-run-as-admin', async (_e, on) => {
  on = !!on;
  const s = winadmin.status();
  const setOff = () => { data.settings = { ...data.settings, runAsAdmin: false }; store.save(data); };
  if (on && !s.adminAccount) { setOff(); return { restarted: false, declined: true }; }
  if (on === s.elevated) return { restarted: false }; // already running the way it should
  const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question',
    buttons: ['Restart now', 'Later'],
    defaultId: 0,
    cancelId: 1,
    title: 'Snippy',
    message: on ? 'Restart Snippy as administrator?' : 'Restart Snippy without administrator rights?',
    detail: on
      ? 'Windows will ask for permission. From now on it asks each time Snippy starts.'
      : 'Snippy will restart as a normal app.'
  });
  if (response !== 0) return { restarted: false };
  if (restartSnippy(on)) return { restarted: true };
  if (on) { setOff(); return { restarted: false, declined: true }; }
  return { restarted: false };
});

// --- updates ---
handle('check-for-updates', () => { checkForUpdates(); return updateState; });
handle('get-update-state', () => updateState);
handle('install-update', () => {
  try { installUpdateNow(); }
  catch (e) { console.error('[update] install failed:', e && e.message); }
  return true;
});

// Open the OS file manager at the folder holding the snippet data file, so the
// user can back it up, share it, or drop another library in. We open the folder
// directly with shell.openPath rather than showItemInFolder("...select the
// file..."): the latter fails on some shells (e.g. ExplorerPatcher) with a
// "location is not available" dialog, while openPath is reliable.
handle('reveal-data', async () => {
  try {
    const dir = path.dirname(store.dbPath());
    fs.mkdirSync(dir, { recursive: true }); // ensure it exists before opening
    const err = await shell.openPath(dir);  // '' on success, else an error message
    if (err) { console.error('[main] reveal-data openPath:', err); return false; }
    return true;
  } catch (err) {
    console.error('[main] reveal-data failed:', err && err.message);
    return false;
  }
});

// --- fill-in forms ---
handle('submit-fillin', async (_e, values) => {
  const p = pendingFill; pendingFill = null;
  hidePopup(fillWindow);
  if (!p) return false;
  const { text, caretLeft, html, actions } = engine.composeFill(p.template, values || {}, p.snippet && p.snippet.id, p.rich);
  await injectToTarget(p.handle, text, caretLeft, html, actions);
  const abbrevLen = (p.snippet.abbreviation || '').length;
  bumpStats(p.snippet.id, Math.max(0, text.length - abbrevLen));
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('expanded', {
      abbreviation: p.snippet.abbreviation, label: p.snippet.label, id: p.snippet.id,
      groupId: p.gid, playSound: !!data.settings.playSound
    });
  }
  return true;
});
handle('cancel-fillin', () => { pendingFill = null; hidePopup(fillWindow); return true; });

// --- quick-search popup ---
handle('insert-snippet', async (_e, snippetId) => {
  const t = searchTarget; searchTarget = null;
  searchArmed = false;
  hidePopup(searchWindow);
  const found = findSnippet(snippetId);
  if (!found) return false;
  const src = engine.source(found.snip);
  // A snippet with fill-in fields opens its form, just like typing its abbreviation.
  const fields = engine.parseFields(src.raw);
  if (fields.length) {
    const s = found.snip;
    openFillIn({ handle: t, template: src.raw, rich: src.rich, fields, method: engine.method,
      snippet: { id: s.id, label: s.label, abbreviation: s.abbreviation }, gid: found.gid });
    return true;
  }
  const { text, caretLeft, html, actions } = engine.composeFill(src.raw, {}, found.snip.id, src.rich);
  await injectToTarget(t, text, caretLeft, html, actions);
  bumpStats(snippetId, Math.max(0, text.length - (found.snip.abbreviation || '').length));
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('expanded', {
      abbreviation: found.snip.abbreviation, label: found.snip.label, id: snippetId,
      groupId: found.gid, playSound: !!data.settings.playSound
    });
  }
  return true;
});
handle('close-search', () => { searchTarget = null; searchArmed = false; hidePopup(searchWindow); return true; });

handle('export-library', async () => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export snippets',
    defaultPath: 'my-snippets.snippy',
    filters: [{ name: 'Snippy Library', extensions: ['snippy', 'json'] }]
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  const payload = {
    app: 'snippy', format: 'snippy-library', version: store.DB_VERSION,
    exportedAt: new Date().toISOString(), groups: data.groups
  };
  try { fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf8'); }
  catch (e) { return { canceled: false, error: `Couldn’t write ${path.basename(res.filePath)}: ${e.message}` }; }
  return { canceled: false, path: res.filePath, count: data.groups.reduce((n, g) => n + g.snippets.length, 0) };
});

handle('import-library', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Import snippets (select one or more files)',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'All supported', extensions: ['snippy', 'json', 'csv', 'yml', 'yaml'] },
      { name: 'Snippy / JSON', extensions: ['snippy', 'json'] },
      { name: 'CSV (abbreviation, expansion)', extensions: ['csv'] },
      { name: 'Espanso config', extensions: ['yml', 'yaml'] }
    ]
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true };

  const fresh = [];
  const errors = [];
  for (const filePath of res.filePaths) {
    const file = path.basename(filePath);
    const r = readImportFile(filePath);
    if (r.error) { errors.push({ file, error: r.error }); continue; }
    fresh.push(...r.groups);
  }
  if (!fresh.length) {
    const error = errors.length === 1 ? errors[0].error : `Nothing could be imported from those ${errors.length} files.`;
    return { canceled: false, error, errors };
  }
  data.groups = data.groups.concat(fresh);
  data = store.normalize(data);
  store.save(data);
  applyAll();
  notifyRenderer();
  const count = fresh.reduce((n, g) => n + g.snippets.length, 0);
  // Plain-text snippets with {enter}, {key:…} and the like press keys in other
  // apps. The window points them out, since the file came from somewhere else.
  const pressKeys = fresh.reduce((n, g) => n + g.snippets.filter((x) => !(x.format === 'rich' && x.html) && engine.hasActions(String(x.expansion || ''))).length, 0);
  const files = res.filePaths.length - errors.length;
  return { canceled: false, files, groups: fresh.length, count, errors, pressKeys };
});

// One import file -> { groups } ready to append, or { error }.
// CSV, Espanso and plain snippet lists become one group named after the file
// ("Email replies.csv" -> "Email replies"); a Snippy library keeps its own
// groups and folders. Every group gets fresh ids, and imports start collapsed
// so a big file doesn't flood the sidebar.
function readImportFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath, path.extname(filePath)).trim() || 'Imported';
  let raw;
  try { raw = fs.readFileSync(filePath, 'utf8').replace(/^﻿/, ''); } // Excel adds a BOM to CSV
  catch { return { error: `Could not read ${path.basename(filePath)}.` }; }

  let incoming;
  if (ext === '.csv') {
    const snippets = csvToSnippets(raw);
    if (!snippets.length) return { error: `No snippets found in ${path.basename(filePath)}. Expecting an abbreviation column and an expansion column.` };
    incoming = [{ name: fileName, snippets }];
  } else if (ext === '.yml' || ext === '.yaml') {
    const snippets = espansoToSnippets(raw);
    if (!snippets.length) return { error: `No matches found in ${path.basename(filePath)}.` };
    incoming = [{ name: fileName, snippets }];
  } else {
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch { return { error: `${path.basename(filePath)} is not a valid Snippy or JSON file.` }; }
    // Accept: {groups:[...]}, array of groups, {snippets:[...]}, or array of snippets
    if (Array.isArray(parsed)) {
      incoming = parsed.length && parsed[0] && Array.isArray(parsed[0].snippets)
        ? parsed : [{ name: fileName, snippets: parsed }];
    } else if (parsed && Array.isArray(parsed.groups)) {
      incoming = parsed.groups;
    } else if (parsed && Array.isArray(parsed.snippets)) {
      incoming = [{ name: fileName, snippets: parsed.snippets }];
    } else {
      return { error: `${path.basename(filePath)} doesn't look like a Snippy library.` };
    }
  }

  // Fresh ids so imports never collide with existing data. Folders inside a
  // library keep pointing at their (renamed) parent.
  const idMap = new Map();
  for (const g of incoming) if (g.id) idMap.set(g.id, store.newId('g'));
  const groups = incoming.map((g) => {
    const parentId = g.parentId && idMap.has(g.parentId) ? idMap.get(g.parentId) : null;
    return {
      id: g.id && idMap.has(g.id) ? idMap.get(g.id) : store.newId('g'),
      name: String(g.name || fileName),
      enabled: g.enabled !== false,
      parentId,
      collapsed: !parentId, // top level folded shut; open it to see the snippets
      snippets: (g.snippets || []).map((s) => ({ ...s, id: store.newId() }))
    };
  });
  return { groups };
}
