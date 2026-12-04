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
  eventCount: () => 0, pasteEventCount: () => 0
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

  impl = { supported: true, typeExpansion, pasteExpansion, eventCount, pasteEventCount };
} catch (err) {
  console.warn('[injector/mac] CoreGraphics unavailable; injection disabled:', err && err.message);
}

module.exports = impl;
