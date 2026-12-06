// Windows foreground-app detection + visible-window app listing, via koffi.
// Used to restrict expansion to chosen apps, and to populate the app picker.
const koffi = require('koffi');

let impl = {
  supported: false,
  getForegroundApp: () => null,
  listApps: () => [],
  getForegroundHandle: () => null,
  focusWindow: () => false
};

try {
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');

  const GetForegroundWindow = user32.func('void* GetForegroundWindow()');
  const GetWindowThreadProcessId = user32.func('uint32 GetWindowThreadProcessId(void* hWnd, _Out_ uint32* pid)');
  const GetWindowTextW = user32.func('int GetWindowTextW(void* hWnd, _Out_ uint16* buf, int max)');
  const GetWindowTextLengthW = user32.func('int GetWindowTextLengthW(void* hWnd)');
  const IsWindowVisible = user32.func('bool IsWindowVisible(void* hWnd)');
  const EnumWindows = user32.func('bool EnumWindows(void* cb, intptr lparam)');
  const SetForegroundWindow = user32.func('bool SetForegroundWindow(void* hWnd)');
  const BringWindowToTop = user32.func('bool BringWindowToTop(void* hWnd)');
  const ShowWindow = user32.func('bool ShowWindow(void* hWnd, int nCmdShow)');
  const IsIconic = user32.func('bool IsIconic(void* hWnd)');
  const GetAsyncKeyState = user32.func('int16 GetAsyncKeyState(int vKey)');
  const SW_RESTORE = 9;

  const OpenProcess = kernel32.func('void* OpenProcess(uint32 access, bool inherit, uint32 pid)');
  const CloseHandle = kernel32.func('bool CloseHandle(void* h)');
  const QueryFullProcessImageNameW = kernel32.func('bool QueryFullProcessImageNameW(void* h, uint32 flags, _Out_ uint16* buf, _Inout_ uint32* size)');

  const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

  const EnumWindowsProc = koffi.proto('bool EnumWindowsProc(void* hwnd, intptr lparam)');

  function decodeW(u16arr, len) {
    let s = '';
    for (let i = 0; i < len; i++) { const c = u16arr[i]; if (!c) break; s += String.fromCharCode(c); }
    return s;
  }

  function exeForPid(pid) {
    if (!pid) return '';
    const h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (!h) return '';
    try {
      const buf = new Uint16Array(520);
      const size = new Uint32Array([520]);
      const ok = QueryFullProcessImageNameW(h, 0, buf, size);
      if (!ok) return '';
      const full = decodeW(buf, size[0]);
      return full.split(/[\\/]/).pop() || '';
    } finally { CloseHandle(h); }
  }

  function getForegroundApp() {
    const hwnd = GetForegroundWindow();
    if (!hwnd) return null;
    const pidBox = new Uint32Array(1);
    GetWindowThreadProcessId(hwnd, pidBox);
    const pid = pidBox[0];
    const tlen = Math.min(GetWindowTextLengthW(hwnd) + 1, 1024);
    let title = '';
    if (tlen > 1) { const tb = new Uint16Array(tlen); const n = GetWindowTextW(hwnd, tb, tlen); title = decodeW(tb, n); }
    const name = exeForPid(pid);
    return { name, title, pid };
  }

  function listApps() {
    const found = new Map(); // lowercased exe -> display exe
    const cb = koffi.register((hwnd, _lp) => {
      try {
        if (!IsWindowVisible(hwnd)) return true;
        if (GetWindowTextLengthW(hwnd) <= 0) return true; // skip tool/hidden windows
        const pidBox = new Uint32Array(1);
        GetWindowThreadProcessId(hwnd, pidBox);
        const exe = exeForPid(pidBox[0]);
        if (exe) found.set(exe.toLowerCase(), exe);
      } catch {}
      return true;
    }, koffi.pointer(EnumWindowsProc));
    try { EnumWindows(cb, 0); } finally { koffi.unregister(cb); }
    return [...found.values()].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  }

  // Grab the raw foreground window handle so we can restore focus to it later
  // (used by fill-in forms and the quick-search popup, which steal focus while
  // open and must hand it back to the app the user was typing in).
  function getForegroundHandle() {
    try { return GetForegroundWindow() || null; } catch { return null; }
  }

  // Re-activate a previously captured window. This is permitted because our own
  // popup is the foreground window at call time (a foreground process may set
  // the foreground window to any window).
  function focusWindow(hwnd) {
    if (!hwnd) return false;
    try {
      if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
      BringWindowToTop(hwnd);
      return !!SetForegroundWindow(hwnd);
    } catch { return false; }
  }

  // A number that changes whenever a different window comes to the front, so
  // the engine can forget what was typed in the previous window.
  function getForegroundId() {
    try { const h = GetForegroundWindow(); return h ? Number(koffi.address(h)) : 0; } catch { return null; }
  }

  // Which modifier keys are physically held right now (asked from Windows,
  // not from the hook's own bookkeeping, which can miss a key-up after Alt+Tab).
  const down = (vk) => (GetAsyncKeyState(vk) & 0x8000) !== 0;
  function modifiersDown() {
    try { return { ctrl: down(0x11), alt: down(0x12), meta: down(0x5B) || down(0x5C) }; } catch { return null; }
  }

  impl = { supported: true, getForegroundApp, listApps, getForegroundHandle, focusWindow, getForegroundId, modifiersDown };
} catch (err) {
  console.warn('[activeapp/win] unavailable:', err && err.message);
}

module.exports = impl;
