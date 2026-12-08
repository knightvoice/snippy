// macOS permissions Snippy needs before it can read and type keys
// (System Settings ▸ Privacy & Security).
//
// Both are needed: Accessibility to type the expansion, and Input Monitoring
// before the keyboard hook sees any keys (on a real Mac, expansion only came
// back once Snippy was in the Input Monitoring list too). Starting the hook
// without them can hang the whole app on its very first launch (the hook's
// startup waits for a signal that never arrives), so it only starts once both
// are allowed.
//
// macOS ties these permissions to the exact build. Snippy's Mac builds aren't
// signed with a paid certificate, so after an update the old entry stays
// switched on in System Settings but no longer applies to the new Snippy, and
// switching it off and on doesn't help. resetStale() clears those entries so
// macOS asks again and the new one works.
const { systemPreferences, shell } = require('electron');
const { execFile } = require('node:child_process');

const BUNDLE_ID = 'com.knightvoice.snippy'; // package.json ▸ build.appId

let iohid = null;
if (process.platform === 'darwin') {
  try {
    const koffi = require('koffi');
    const iokit = koffi.load('/System/Library/Frameworks/IOKit.framework/IOKit');
    iohid = {
      // kIOHIDRequestTypeListenEvent = 1. Returns 0 granted, 1 denied, 2 not decided yet.
      check: iokit.func('uint32 IOHIDCheckAccess(uint32 requestType)'),
      request: iokit.func('bool IOHIDRequestAccess(uint32 requestType)')
    };
  } catch (e) {
    console.warn('[macperms] Input Monitoring check unavailable:', e && e.message);
  }
}

function accessibility(prompt = false) {
  try { return systemPreferences.isTrustedAccessibilityClient(!!prompt); } catch { return true; }
}
function inputMonitoring() {
  if (!iohid) return true; // can't tell (older macOS): don't block on it
  try { return iohid.check(1) === 0; } catch { return true; }
}
function requestInputMonitoring() {
  if (!iohid) return;
  try { iohid.request(1); } catch {}
}

function status() { return { accessibility: accessibility(false), inputMonitoring: inputMonitoring() }; }
// Whether the keyboard hook may start.
function hookAllowed() { const s = status(); return s.accessibility && s.inputMonitoring; }

// Remove Snippy's entries from the Accessibility and Input Monitoring lists
// (they belong to an older build). Never fails; resolves when done.
function resetStale() {
  const reset = (service) => new Promise((resolve) => {
    execFile('/usr/bin/tccutil', ['reset', service, BUNDLE_ID], { timeout: 5000 }, (err, stdout, stderr) => {
      if (err) console.warn(`[macperms] couldn't clear the old ${service} entry:`, (stderr || err.message || '').trim());
      else console.log(`[macperms] cleared the old ${service} entry`);
      resolve();
    });
  });
  return reset('Accessibility').then(() => reset('ListenEvent'));
}

// Ask macOS to show its own permission prompts (each only appears once).
function prompt() {
  accessibility(true);
  requestInputMonitoring();
}

function openSettings(which) {
  const pane = which === 'input' ? 'Privacy_ListenEvent' : 'Privacy_Accessibility';
  shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + pane).catch(() => {});
}

module.exports = { status, hookAllowed, resetStale, prompt, openSettings };
