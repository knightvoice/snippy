# TextExpander — Reverse-Engineered Architecture Notes

Analysis of the installed build (Smile TextExpander `v26.1555`, `electron-windows`) at
`C:\Program Files\Smile\TextExpander\`, done with REA. These notes drive the design of
our own original text-expander app. No TextExpander code, branding, icons, or assets are
reused — only the *mechanics* (which are a standard, well-understood pattern).

---

## 1. High-level shape

TextExpander is split into two cooperating layers:

### A. Electron / React front-end  (`resources\core\*`)
Webpack-bundled React apps, one bundle per window:

| Bundle | Window / role |
|---|---|
| `MainWindowEntry.js` | Main snippet-manager window (groups, snippets, editor) |
| `PreferenceEntry.js` | Settings |
| `GroupSettingsEntry.js` | Per-group settings (expansion behaviour, scope) |
| `StandaloneEditorEntry.js` | Pop-out snippet editor |
| `QuickActionsEntry.js` | Quick-action palette |
| `InlineSearchEntry.js` | Inline search popup (search snippets by keystroke) |
| `expansionModalHost.js` + `fillInComponentsEntry.js` | Fill-in forms (snippets with user-filled fields) |
| `expansionWorker.js` (9 MB) | The expansion engine — abbreviation matching, date/math macros, fill-ins, cursor positioning |
| `ai.js` | AI-assisted snippet features |

The front-end is just UI + data. It does **not** touch the keyboard directly.

### B. Native daemon  (`resources\TextExpanderDaemon\`)
This is the OS-level layer that actually watches typing and injects text:

| File | Role |
|---|---|
| `inputhook.dll` (45 KB) | **Global low-level keyboard hook** (see §2) |
| `inputhelper.exe` | Synthesizes keystrokes — the "backspace + retype" expansion method |
| `clipboard_helper.exe` | Clipboard-paste expansion method (for long / rich text) |
| `watchdog.exe` | Restarts the daemon if it dies |
| `chrome_message_host.exe` + `com.textexpander.textexpander.json` | Native-messaging host so a Chrome/Edge extension can expand inside the browser |
| `TextExpander.exe` (CEF/libcef) | Daemon host process |
| `WinSparkle.dll` | Auto-update |

**Model:** native hook captures keystrokes → signals daemon → daemon runs the match engine →
if an abbreviation matches, daemon erases the typed trigger and injects the expansion.

---

## 2. The keyboard hook (confirmed via PE imports)

`inputhook.dll` imports from `USER32.dll` exactly:

- `SetWindowsHookExW`
- `CallNextHookEx`
- `UnhookWindowsHookEx`

…plus `CreateEventA` / `OpenEventA` / `SetEvent` / `ResetEvent` / `WaitForSingleObjectEx`
from `KERNEL32`, and SRW locks + condition variables.

**Interpretation:** it installs a global keyboard hook (`WH_KEYBOARD_LL`) and uses named
Win32 **events** to hand keystroke data to the daemon on a separate thread/process without
blocking the hook callback (a low-level hook must return fast or Windows silently drops it).
This is the canonical Windows approach — any text expander on Windows does essentially this.

## 3. Expansion methods (two, same as we'll build)

1. **Keystroke synthesis** (`inputhelper.exe` → `SendInput`): send N backspaces to delete the
   trigger, then send the expansion as keystrokes. Works everywhere; slower for long text;
   can be disrupted by autocorrect/IME in some apps.
2. **Clipboard paste** (`clipboard_helper.exe`): save current clipboard → set clipboard to the
   expansion → send `Ctrl+V` → restore clipboard. Fast and reliable for long/rich text;
   momentarily uses the clipboard.

## 4. Snippet / data model (inferred from window set)

- **Groups** of **snippets**; each snippet = `abbreviation` (trigger) → `expansion` (content).
- Expansion content supports **macros**: date/time math (`%Y`, offsets), cursor position,
  clipboard insertion, and **fill-in fields** (forms: single-line, multi-line, dropdowns,
  optional sections) rendered by `fillInComponents` / `expansionModalHost`.
- Per-group settings control expansion behaviour and where snippets are active.
- Plain-text and rich-text snippets.
- `minDbVersion: 88` in the manifest → snippets live in a versioned local database.

## 5. What we will replicate (and what we won't)

**Replicate (mechanics):** global keyboard hook, typing buffer + abbreviation matching,
both expansion methods, snippet/group data model, a manager UI, a tray/background service,
date & clipboard macros, fill-in forms.

**Will NOT reuse:** the TextExpander name, logo, icons, fonts, SVG/PNG assets, exact UI
layout, its cloud sync / account system, or any of its code. Ours is an independent app in
the same category.
