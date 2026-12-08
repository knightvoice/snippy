// macOS self-update without an Apple Developer certificate.
//
// electron-updater normally hands Mac updates to Squirrel.Mac, which refuses
// any update that isn't signed with a paid Developer ID. So on macOS Snippy
// does the install itself: electron-updater still finds the new version
// (latest-mac.yml), then this module downloads the right zip for the Mac's
// chip, checks its sha512 against the release metadata, unpacks it, and,
// once Snippy has quit, swaps the new Snippy.app in with a small shell script.
const { app, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');

const REPO = 'knightvoice/snippy';
let ready = null; // { version, newApp } once an update is unpacked and waiting

// /Applications/Snippy.app (exe lives at Snippy.app/Contents/MacOS/Snippy)
function appBundlePath() {
  return path.resolve(app.getPath('exe'), '..', '..', '..');
}

// Whether this copy can replace itself, and if not, what to tell the user.
function canSelfUpdate() {
  const bundle = appBundlePath();
  if (!bundle.endsWith('.app')) return { ok: false, reason: 'Automatic updates only work for the installed app.' };
  if (bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) {
    return { ok: false, reason: 'Move Snippy into your Applications folder to get automatic updates.' };
  }
  try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); }
  catch { return { ok: false, reason: 'Snippy can’t write to the folder it’s installed in. Download the new version from GitHub instead.' }; }
  return { ok: true };
}

// The zip built for this Mac's chip (arm64 = Apple Silicon, otherwise Intel).
function pickZip(files) {
  const zips = (files || []).filter((f) => /\.zip$/i.test(f.url || ''));
  const arm = process.arch === 'arm64';
  return zips.find((f) => (arm ? /arm64/i.test(f.url) : !/arm64/i.test(f.url))) || null;
}

function run(cmd, args) {
  return new Promise((resolve, reject) => execFile(cmd, args, (err) => (err ? reject(err) : resolve())));
}

// Download + verify + unpack. onProgress(percent) is called while downloading.
async function download(info, onProgress) {
  const file = pickZip(info && info.files);
  if (!file) throw new Error('This release has no Mac update for your computer yet.');
  // Never install something that can't be checked against the release's checksum.
  if (!file.sha512) throw new Error('This update has no checksum to verify it with. Download it from GitHub instead.');
  if (/^http:/i.test(file.url)) throw new Error('Refusing an update offered over an insecure connection.');
  const url = /^https:/i.test(file.url)
    ? file.url
    : `https://github.com/${REPO}/releases/download/v${info.version}/${encodeURIComponent(file.url)}`;

  const dir = path.join(app.getPath('userData'), 'pending-update');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const zipPath = path.join(dir, 'update.zip');

  const res = await net.fetch(url);
  if (!res.ok || !res.body) throw new Error(`Update download failed (HTTP ${res.status}).`);
  const total = Number(res.headers.get('content-length')) || file.size || 0;
  const hash = crypto.createHash('sha512');
  const out = fs.createWriteStream(zipPath);
  const reader = res.body.getReader();
  let got = 0, lastPct = -1;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      hash.update(chunk);
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      const pct = total ? Math.min(100, Math.round((got * 100) / total)) : 0;
      if (pct !== lastPct) { lastPct = pct; try { onProgress && onProgress(pct); } catch {} }
    }
  } finally {
    await new Promise((resolve) => out.end(resolve));
  }
  if (hash.digest('base64') !== file.sha512) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw new Error('The downloaded update didn’t match the release. It will be tried again next time.');
  }

  // ditto keeps the app bundle's symlinks, permissions and code signature intact.
  const unpack = path.join(dir, 'app');
  await run('/usr/bin/ditto', ['-x', '-k', zipPath, unpack]);
  fs.rmSync(zipPath, { force: true });
  const name = fs.readdirSync(unpack).find((n) => n.endsWith('.app'));
  if (!name) throw new Error('The update package had no app in it.');
  ready = { version: info.version, newApp: path.join(unpack, name) };
  return ready;
}

// Start the swap. It runs detached and waits for Snippy to exit, so call
// app.quit() right after. relaunch: open the new version when done.
function install(relaunch) {
  if (!ready) return false;
  const dir = path.dirname(path.dirname(ready.newApp)); // .../pending-update
  const script = path.join(dir, 'install.sh');
  fs.writeFileSync(script, [
    '#!/bin/bash',
    'PID="$1"; NEW="$2"; APP="$3"; RELAUNCH="$4"; DIR="$5"',
    '# wait (up to ~30 s) for Snippy to finish quitting',
    'for i in $(seq 1 150); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done',
    '# still there (stuck while quitting): stop it, or the new version would hand',
    '# itself over to it and close again',
    'if kill -0 "$PID" 2>/dev/null; then kill -9 "$PID" 2>/dev/null; sleep 1; fi',
    'rm -rf "$APP.old"',
    'if mv "$APP" "$APP.old" && mv "$NEW" "$APP"; then',
    '  rm -rf "$APP.old"',
    '  xattr -dr com.apple.quarantine "$APP" 2>/dev/null',
    'else',
    '  [ -d "$APP" ] || mv "$APP.old" "$APP"   # put the old version back',
    'fi',
    '[ "$RELAUNCH" = "1" ] && open "$APP"',
    'rm -rf "$DIR"',
    ''
  ].join('\n'), { mode: 0o755 });
  const child = spawn('/bin/bash', [script, String(process.pid), ready.newApp, appBundlePath(), relaunch ? '1' : '0', dir],
    { detached: true, stdio: 'ignore' });
  child.unref();
  ready = null;
  return true;
}

module.exports = { canSelfUpdate, download, install, hasUpdate: () => !!ready };
