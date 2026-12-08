// Windows keystroke injector using Win32 SendInput via koffi FFI.
// SendInput is the standard Win32 way to synthesize keyboard input.
const koffi = require('koffi');

const user32 = koffi.load('user32.dll');

// --- Win32 struct definitions (x64 layout) ---
const MOUSEINPUT = koffi.struct('MOUSEINPUT', {
  dx: 'int32', dy: 'int32', mouseData: 'uint32',
  dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr'
});
const KEYBDINPUT = koffi.struct('KEYBDINPUT', {
  wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32',
  time: 'uint32', dwExtraInfo: 'uintptr'
});
const HARDWAREINPUT = koffi.struct('HARDWAREINPUT', {
  uMsg: 'uint32', wParamL: 'uint16', wParamH: 'uint16'
});
const INPUT_UNION = koffi.union('INPUT_UNION', {
  mi: MOUSEINPUT, ki: KEYBDINPUT, hi: HARDWAREINPUT
});
const INPUT = koffi.struct('INPUT', { type: 'uint32', u: INPUT_UNION });

const SendInput = user32.func('uint32 SendInput(uint32 cInputs, INPUT *pInputs, int cbSize)');

const INPUT_KEYBOARD = 1;
const KEYEVENTF_KEYUP = 0x0002;
const KEYEVENTF_UNICODE = 0x0004;
const VK_BACK = 0x08;
const VK_TAB = 0x09;
const VK_RETURN = 0x0D;
const VK_SPACE = 0x20;
const VK_CONTROL = 0x11;
const VK_V = 0x56;
const VK_LEFT = 0x25;

function keyEvent(wVk, wScan, flags) {
  return { type: INPUT_KEYBOARD, u: { ki: { wVk, wScan, dwFlags: flags, time: 0, dwExtraInfo: 0 } } };
}

function vkDownUp(ev, vk) {
  ev.push(keyEvent(vk, 0, 0));
  ev.push(keyEvent(vk, 0, KEYEVENTF_KEYUP));
}

// Build the full INPUT sequence. Whitespace/structural characters are sent as
// real virtual-key presses (Space/Enter/Tab) rather than Unicode code units —
// some apps silently drop a Unicode space/newline, which made trailing spaces
// and multi-line snippets come out wrong. Everything else goes as Unicode.
function buildEvents(backspaces, text, caretLeft) {
  const ev = [];
  for (let i = 0; i < backspaces; i++) vkDownUp(ev, VK_BACK);
  for (const ch of text) {
    if (ch === '\r') continue;        // normalize CRLF -> LF (handled by \n)
    if (ch === '\n') { vkDownUp(ev, VK_RETURN); continue; }
    if (ch === '\t') { vkDownUp(ev, VK_TAB); continue; }
    if (ch === ' ') { vkDownUp(ev, VK_SPACE); continue; }
    for (let i = 0; i < ch.length; i++) { // each UTF-16 code unit of the code point
      const unit = ch.charCodeAt(i);
      ev.push(keyEvent(0, unit, KEYEVENTF_UNICODE));
      ev.push(keyEvent(0, unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
    }
  }
  // {cursor} support: move the caret back N characters after inserting.
  for (let i = 0; i < (caretLeft || 0); i++) vkDownUp(ev, VK_LEFT);
  return ev;
}

// Number of events buildEvents will emit (kept in lockstep so the engine
// swallows exactly its own synthesized input).
function eventCount(backspaces, text, caretLeft) {
  return buildEvents(backspaces, text, caretLeft).length;
}

// Send `backspaces` backspaces then type `text` (then optional caret-left).
function typeExpansion(backspaces, text, caretLeft) {
  const ev = buildEvents(backspaces, text, caretLeft);
  if (ev.length === 0) return 0;
  return SendInput(ev.length, ev, koffi.sizeof(INPUT));
}

// Paste method: caller puts text on the clipboard first, then we send Ctrl+V
// after `backspaces` backspaces (then optional caret-left).
function pasteExpansion(backspaces, caretLeft) {
  const ev = [];
  for (let i = 0; i < backspaces; i++) {
    ev.push(keyEvent(VK_BACK, 0, 0));
    ev.push(keyEvent(VK_BACK, 0, KEYEVENTF_KEYUP));
  }
  ev.push(keyEvent(VK_CONTROL, 0, 0));
  ev.push(keyEvent(VK_V, 0, 0));
  ev.push(keyEvent(VK_V, 0, KEYEVENTF_KEYUP));
  ev.push(keyEvent(VK_CONTROL, 0, KEYEVENTF_KEYUP));
  for (let i = 0; i < (caretLeft || 0); i++) vkDownUp(ev, VK_LEFT);
  return SendInput(ev.length, ev, koffi.sizeof(INPUT)); // events actually sent
}

function pasteEventCount(backspaces, caretLeft) {
  return backspaces * 2 + 4 + (caretLeft || 0) * 2; // ctrl down, v, ctrl up, + left arrows
}

// --- key presses for {tab}, {enter}, {key:ctrl+s} … ---
const { parseCombo } = require('./keys');
const KEYS = {
  ctrl: 0x11, shift: 0x10, alt: 0x12, meta: 0x5B,
  enter: 0x0D, tab: 0x09, escape: 0x1B, space: 0x20, backspace: 0x08, delete: 0x2E, insert: 0x2D,
  up: 0x26, down: 0x28, left: 0x25, right: 0x27, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22
};
for (let i = 1; i <= 12; i++) KEYS['f' + i] = 0x6F + i;                       // F1..F12
for (let c = 65; c <= 90; c++) KEYS[String.fromCharCode(c + 32)] = c;          // a..z
for (let d = 0; d <= 9; d++) KEYS[String(d)] = 0x30 + d;                       // 0..9
// Keys that need the "extended" flag so apps don't read them as numpad keys.
const EXTENDED = new Set([0x26, 0x28, 0x25, 0x27, 0x24, 0x23, 0x21, 0x22, 0x2E, 0x2D, 0x5B]);
const KEYEVENTF_EXTENDEDKEY = 0x0001;

function comboEvents(combo) {
  const c = parseCombo(combo, KEYS);
  if (!c) return null;
  const ev = [];
  const flag = (vk) => (EXTENDED.has(vk) ? KEYEVENTF_EXTENDEDKEY : 0);
  for (const m of c.mods) ev.push(keyEvent(KEYS[m], 0, flag(KEYS[m])));
  const vk = KEYS[c.key];
  ev.push(keyEvent(vk, 0, flag(vk)));
  ev.push(keyEvent(vk, 0, flag(vk) | KEYEVENTF_KEYUP));
  for (const m of [...c.mods].reverse()) ev.push(keyEvent(KEYS[m], 0, flag(KEYS[m]) | KEYEVENTF_KEYUP));
  return ev;
}
function isValidKey(combo) { return !!parseCombo(combo, KEYS); }
// Number of events pressKeys will emit (0 if the combo isn't understood).
function keyEventCount(combo, times = 1) { const ev = comboEvents(combo); return ev ? ev.length * times : 0; }
// Press a combo like "tab", "enter" or "ctrl+shift+s", `times` times in a row.
function pressKeys(combo, times = 1) {
  const one = comboEvents(combo);
  if (!one) return 0;
  const ev = [];
  for (let i = 0; i < times; i++) ev.push(...one);
  return SendInput(ev.length, ev, koffi.sizeof(INPUT));
}

module.exports = {
  supported: true,
  typeExpansion,
  pasteExpansion,
  eventCount,
  pasteEventCount,
  pressKeys,
  keyEventCount,
  isValidKey
};
