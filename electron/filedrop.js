// Put files on the Windows clipboard (CF_HDROP), the same way Explorer's
// "Copy" does. Chat apps such as Discord, Slack and Teams upload pasted files
// as-is, which is the only way an animated GIF survives a paste: a clipboard
// bitmap is always a single still frame. Windows only; elsewhere a no-op.
let api = null;
if (process.platform === 'win32') {
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    api = {
      OpenClipboard: user32.func('bool __stdcall OpenClipboard(intptr_t hWnd)'),
      EmptyClipboard: user32.func('bool __stdcall EmptyClipboard()'),
      SetClipboardData: user32.func('void * __stdcall SetClipboardData(uint32 uFormat, void *hMem)'),
      CloseClipboard: user32.func('bool __stdcall CloseClipboard()'),
      GlobalAlloc: kernel32.func('void * __stdcall GlobalAlloc(uint32 uFlags, size_t dwBytes)'),
      GlobalLock: kernel32.func('void * __stdcall GlobalLock(void *hMem)'),
      GlobalUnlock: kernel32.func('bool __stdcall GlobalUnlock(void *hMem)'),
      GlobalFree: kernel32.func('void * __stdcall GlobalFree(void *hMem)'),
      RtlMoveMemory: kernel32.func('void __stdcall RtlMoveMemory(void *dst, const uint8 *src, size_t len)'),
      GetClipboardData: user32.func('void * __stdcall GetClipboardData(uint32 uFormat)'),
      IsClipboardFormatAvailable: user32.func('bool __stdcall IsClipboardFormatAvailable(uint32 format)'),
      DragQueryFileW: koffi.load('shell32.dll').func('uint32 __stdcall DragQueryFileW(void *hDrop, uint32 iFile, _Out_ uint16 *lpszFile, uint32 cch)')
    };
  } catch (e) {
    console.warn('[filedrop] unavailable:', e.message);
    api = null;
  }
}

const CF_HDROP = 15;
const GMEM_MOVEABLE = 0x0002;
const GMEM_ZEROINIT = 0x0040;

// DROPFILES header (20 bytes) followed by NUL-terminated UTF-16 paths and a final NUL.
function dropFilesBuffer(paths) {
  const list = Buffer.from(paths.map((p) => p + '\0').join('') + '\0', 'utf16le');
  const head = Buffer.alloc(20);
  head.writeUInt32LE(20, 0); // pFiles: offset of the path list
  head.writeUInt32LE(1, 16); // fWide: paths are UTF-16
  return Buffer.concat([head, list]);
}

// Replaces the clipboard contents with the given files. hwnd: an optional
// native window handle (Buffer from getNativeWindowHandle) to own the clipboard.
function writeFiles(paths, hwnd) {
  if (!api || !paths || !paths.length) return false;
  const data = dropFilesBuffer(paths);
  let owner = 0;
  if (hwnd && hwnd.length >= 8) owner = hwnd.readBigUInt64LE(0);
  else if (hwnd && hwnd.length >= 4) owner = hwnd.readUInt32LE(0);
  let opened = false;
  for (let i = 0; i < 5 && !opened; i++) opened = api.OpenClipboard(owner); // another app may hold it briefly
  if (!opened) return false;
  try {
    api.EmptyClipboard();
    const h = api.GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, data.length);
    if (!h) return false;
    const p = api.GlobalLock(h);
    if (!p) { api.GlobalFree(h); return false; }
    api.RtlMoveMemory(p, data, data.length);
    api.GlobalUnlock(h);
    if (!api.SetClipboardData(CF_HDROP, h)) { api.GlobalFree(h); return false; }
    return true; // the clipboard owns the memory now
  } finally {
    api.CloseClipboard();
  }
}

// The files currently on the clipboard (copied in Explorer), or null.
function readFiles() {
  if (!api || !api.IsClipboardFormatAvailable(CF_HDROP)) return null;
  let opened = false;
  for (let i = 0; i < 5 && !opened; i++) opened = api.OpenClipboard(0);
  if (!opened) return null;
  try {
    const h = api.GetClipboardData(CF_HDROP);
    if (!h) return null;
    const n = api.DragQueryFileW(h, 0xFFFFFFFF, null, 0);
    const paths = [];
    for (let i = 0; i < n; i++) {
      const len = api.DragQueryFileW(h, i, null, 0);
      if (!len) continue;
      const buf = new Uint16Array(len + 1);
      api.DragQueryFileW(h, i, buf, len + 1);
      paths.push(String.fromCharCode(...buf.subarray(0, len)));
    }
    return paths.length ? paths : null;
  } finally {
    api.CloseClipboard();
  }
}

module.exports = { supported: !!api, writeFiles, readFiles };
