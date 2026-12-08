// Windows: Preferences ▸ Run as administrator.
// Windows doesn't let an ordinary app type into an app that runs as
// administrator, so Snippy can only expand there if it has those rights too.
// This tells whether Snippy has them (or could get them) and restarts it with
// or without them.
const { app } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');

// Passed to the copy started with admin rights, so it never tries to elevate
// itself again (no restart loop, whatever happens).
const ELEVATED_FLAG = '--elevated';

let api = null;
if (process.platform === 'win32') {
  try {
    const koffi = require('koffi');
    const kernel32 = koffi.load('kernel32.dll');
    const advapi32 = koffi.load('advapi32.dll');
    const shell32 = koffi.load('shell32.dll');
    api = {
      GetCurrentProcess: kernel32.func('void * __stdcall GetCurrentProcess()'),
      CloseHandle: kernel32.func('bool __stdcall CloseHandle(void *h)'),
      OpenProcessToken: advapi32.func('bool __stdcall OpenProcessToken(void *process, uint32 access, _Out_ void **token)'),
      GetTokenInformation: advapi32.func('bool __stdcall GetTokenInformation(void *token, int cls, _Out_ uint32 *info, uint32 len, _Out_ uint32 *retLen)'),
      ShellExecuteW: shell32.func('intptr_t __stdcall ShellExecuteW(void *hwnd, const char16_t *op, const char16_t *file, const char16_t *params, const char16_t *dir, int show)')
    };
  } catch (e) {
    console.warn('[admin] Windows helpers unavailable:', e.message);
  }
}

const TOKEN_QUERY = 0x0008;
const TokenElevationType = 18; // 1 = default, 2 = full (elevated), 3 = limited (admin account, not elevated)
const TokenElevation = 20;     // 1 = elevated

function tokenInfo(cls) {
  const tok = [null];
  if (!api.OpenProcessToken(api.GetCurrentProcess(), TOKEN_QUERY, tok)) return null;
  try {
    const out = [0], len = [0];
    return api.GetTokenInformation(tok[0], cls, out, 4, len) ? out[0] : null;
  } finally {
    api.CloseHandle(tok[0]);
  }
}

// { supported, elevated, adminAccount }. It can't change while Snippy runs.
// adminAccount: this Windows account may run things as administrator by
// confirming a prompt. On a standard account Windows would ask for another
// account's password and run Snippy as that account, with its own (empty)
// snippet library, so the setting isn't offered there.
let cached = null;
function status() {
  if (cached) return cached;
  let s = { supported: false, elevated: false, adminAccount: false };
  if (api) {
    try {
      const elevated = tokenInfo(TokenElevation) === 1;
      const type = tokenInfo(TokenElevationType);
      s = { supported: true, elevated, adminAccount: elevated || type === 2 || type === 3 };
    } catch (e) {
      console.warn('[admin] status failed:', e.message);
    }
  }
  return (cached = s);
}

function startedElevated() { return process.argv.includes(ELEVATED_FLAG); }

// When running from source the app folder has to be passed to electron.exe.
function launchArgs(extra) { return (app.isPackaged ? [] : [app.getAppPath()]).concat(extra); }
const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);

// Start a new Snippy with administrator rights. Windows asks the user first;
// this returns once they've answered: true if it started, false if they said
// no (or it failed).
function startElevated(extraArgs = []) {
  if (!api) return false;
  const params = launchArgs([...extraArgs, ELEVATED_FLAG]).map(quote).join(' ');
  try {
    return Number(api.ShellExecuteW(null, 'runas', process.execPath, params, null, 1)) > 32;
  } catch (e) {
    console.warn('[admin] could not start as administrator:', e.message);
    return false;
  }
}

// Start a new Snippy without administrator rights. Anything an elevated app
// starts is elevated too, so ask Explorer (which runs without them) to start it.
function startNormal() {
  try {
    const child = app.isPackaged
      ? spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), [process.execPath], { detached: true, stdio: 'ignore' })
      : spawn(process.execPath, launchArgs([]), { detached: true, stdio: 'ignore' }); // dev: stays elevated
    child.on('error', (e) => console.warn('[admin] could not restart normally:', e.message));
    child.unref();
    return true;
  } catch (e) {
    console.warn('[admin] could not restart normally:', e.message);
    return false;
  }
}

module.exports = { status, startedElevated, startElevated, startNormal };
