// macOS permissions Snippy needs before it can read and type keys:
// Accessibility and Input Monitoring (System Settings ▸ Privacy & Security).
//
// Why this matters: starting the keyboard hook without these permissions can
// hang the whole app on its very first launch (the hook's startup waits for a
// signal that never arrives). So we only start the hook once both are granted.
const { systemPreferences, shell } = require('electron');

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
function allGranted() { const s = status(); return s.accessibility && s.inputMonitoring; }

// Ask macOS to show its own permission prompts (each only appears once).
function prompt() {
  accessibility(true);
  requestInputMonitoring();
}

function openSettings(which) {
  const pane = which === 'input' ? 'Privacy_ListenEvent' : 'Privacy_Accessibility';
  shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + pane).catch(() => {});
}

module.exports = { status, allGranted, prompt, openSettings };
