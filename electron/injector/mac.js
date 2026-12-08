// macOS keystroke injector using CoreGraphics (Quartz Event Services) via koffi.
// This is the macOS analog of win.js — it erases the trigger and types the
// expansion by posting synthetic keyboard events.
//
// Requires the app to have Accessibility + Input Monitoring permissions
// (System Settings ▸ Privacy & Security). uiohook capture needs the same.
//
// Untested on macOS as of writing (developed on Windows); the API usage is
// the standard CGEvent pattern. Verify on a Mac and adjust if needed.
const koffi = require('koffi');

let impl = {
  supported: false,
  typeExpansion() {}, pasteExpansion() {},
  eventCount: () => 0, pasteEventCount: () => 0,
    pressKeys: () => 0, keyEventCount: () => 0, isValidKey: () => false
};

try {
  const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');

  // CGEventSourceStateID stateID -> CGEventSourceRef (opaque pointer)
  const CGEventSourceCreate = cg.func('void *CGEventSourceCreate(int32 stateID)');
  // source, CGKeyCode (uint16), bool keyDown -> CGEventRef
  const CGEventCreateKeyboardEvent = cg.func('void *CGEventCreateKeyboardEvent(void *source, uint16 virtualKey, bool keyDown)');
  const CGEventKeyboardSetUnicodeString = cg.func('void CGEventKeyboardSetUnicodeString(void *event, uint64 stringLength, uint16 *unicodeString)');
  const CGEventSetFlags = cg.func('void CGEventSetFlags(void *event, uint64 flags)');
  const CGEventPost = cg.func('void CGEventPost(int32 tap, void *event)');
  const CFRelease = cf.func('void CFRelease(void *cf)');

  const kCGHIDEventTap = 0;
  const kCGEventSourceStateHIDSystemState = 1;
  const kCGEventFlagMaskCommand = 0x100000;
  const VK_DELETE = 0x33; // Backspace/Delete
  const VK_RETURN = 0x24;
  const VK_TAB = 0x30;
  const VK_SPACE = 0x31;
  const VK_V = 0x09;
  const VK_LEFT = 0x7B;

  function makeSource() {
    try { return CGEventSourceCreate(kCGEventSourceStateHIDSystemState); } catch { return null; }
  }

  function postChar(src, ch) {
    const units = [];
    for (let i = 0; i < ch.length; i++) units.push(ch.charCodeAt(i)); // UTF-16 code units
    const down = CGEventCreateKeyboardEvent(src, 0, true);
    CGEventKeyboardSetUnicodeString(down, units.length, units);
    CGEventPost(kCGHIDEventTap, down);
    CFRelease(down);
    const up = CGEventCreateKeyboardEvent(src, 0, false);
    CGEventKeyboardSetUnicodeString(up, units.length, units);
    CGEventPost(kCGHIDEventTap, up);
    CFRelease(up);
  }

  function postKey(src, vk, flags) {
    const down = CGEventCreateKeyboardEvent(src, vk, true);
    if (flags) CGEventSetFlags(down, flags);
    CGEventPost(kCGHIDEventTap, down);
    CFRelease(down);
    const up = CGEventCreateKeyboardEvent(src, vk, false);
    if (flags) CGEventSetFlags(up, flags);
    CGEventPost(kCGHIDEventTap, up);
    CFRelease(up);
  }

  function typeExpansion(backspaces, text, caretLeft) {
    const src = makeSource();
    for (let i = 0; i < backspaces; i++) postKey(src, VK_DELETE, 0);
    for (const ch of text) {
      if (ch === '\r') continue;
      else if (ch === '\n') postKey(src, VK_RETURN, 0);
      else if (ch === '\t') postKey(src, VK_TAB, 0);
      else if (ch === ' ') postKey(src, VK_SPACE, 0);
      else postChar(src, ch);
    }
    for (let i = 0; i < (caretLeft || 0); i++) postKey(src, VK_LEFT, 0);
    if (src) CFRelease(src);
  }

  function pasteExpansion(backspaces, caretLeft) {
    const src = makeSource();
    for (let i = 0; i < backspaces; i++) postKey(src, VK_DELETE, 0);
    postKey(src, VK_V, kCGEventFlagMaskCommand); // Cmd+V
    for (let i = 0; i < (caretLeft || 0); i++) postKey(src, VK_LEFT, 0);
    if (src) CFRelease(src);
  }

  // uiohook (via a CGEventTap) also observes the events we post, so the engine
  // must swallow them. We post one keydown + one keyup per unit.
  function eventCount(backspaces, text, caretLeft) {
    const units = Array.from(text).filter((c) => c !== '\r').length;
    return (backspaces + units + (caretLeft || 0)) * 2;
  }
  function pasteEventCount(backspaces, caretLeft) {
    return backspaces * 2 + 2 + (caretLeft || 0) * 2; // Cmd+V + caret-left arrows
  }

  // --- key presses for {tab}, {enter}, {key:cmd+s} … (ANSI virtual keycodes) ---
  const { parseCombo } = require('./keys');
  const FLAGS = { shift: 0x20000, ctrl: 0x40000, alt: 0x80000, meta: 0x100000 };
  const KEYS = {
    shift: 0x38, ctrl: 0x3B, alt: 0x3A, meta: 0x37,
    enter: 0x24, tab: 0x30, space: 0x31, backspace: 0x33, escape: 0x35, delete: 0x75, insert: 0x72,
    left: 0x7B, right: 0x7C, down: 0x7D, up: 0x7E, home: 0x73, end: 0x77, pageup: 0x74, pagedown: 0x79,
    f1: 0x7A, f2: 0x78, f3: 0x63, f4: 0x76, f5: 0x60, f6: 0x61, f7: 0x62, f8: 0x64, f9: 0x65, f10: 0x6D, f11: 0x67, f12: 0x6F,
    a: 0x00, s: 0x01, d: 0x02, f: 0x03, h: 0x04, g: 0x05, z: 0x06, x: 0x07, c: 0x08, v: 0x09, b: 0x0B, q: 0x0C,
    w: 0x0D, e: 0x0E, r: 0x0F, y: 0x10, t: 0x11, o: 0x1F, u: 0x20, i: 0x22, p: 0x23, l: 0x25, j: 0x26, k: 0x28,
    n: 0x2D, m: 0x2E,
    1: 0x12, 2: 0x13, 3: 0x14, 4: 0x15, 5: 0x17, 6: 0x16, 7: 0x1A, 8: 0x1C, 9: 0x19, 0: 0x1D
  };
  function isValidKey(combo) { return !!parseCombo(combo, KEYS); }
  // Modifiers travel as flags on one keydown/keyup pair, so 2 events per press.
  function keyEventCount(combo, times = 1) { return parseCombo(combo, KEYS) ? 2 * times : 0; }
  function pressKeys(combo, times = 1) {
    const c = parseCombo(combo, KEYS);
    if (!c) return 0;
    const flags = c.mods.reduce((f, m) => f | FLAGS[m], 0);
    const src = makeSource();
    for (let i = 0; i < times; i++) postKey(src, KEYS[c.key], flags);
    if (src) CFRelease(src);
    return 2 * times; // events posted, same count as keyEventCount
  }

  impl = { supported: true, typeExpansion, pasteExpansion, eventCount, pasteEventCount, pressKeys, keyEventCount, isValidKey };
} catch (err) {
  console.warn('[injector/mac] CoreGraphics unavailable; injection disabled:', err && err.message);
}

module.exports = impl;
