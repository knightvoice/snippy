# Snippy

A cross-platform **text expander** — type a short abbreviation anywhere and it expands into a
longer snippet. Built with Electron + React. It's an original app; its mechanics are modeled on
a reverse-engineering study of TextExpander (see [`ARCHITECTURE-NOTES.md`](ARCHITECTURE-NOTES.md)).

## Features

- **Groups / folders** of snippets, each with an **enable/disable** toggle. Disabling a group
  frees its abbreviations. If the same trigger is enabled in two groups at once, the one that
  sits **higher in the list wins** (top group, and the uppermost snippet within it).
- **Export / import** your whole library as a portable `.snippy` file (File ▸ Export / Import)
  to back it up or share it; importing adds the groups alongside what you already have.
- **Menu bar** (File / Edit / View / Help):
  - *File* — New Snippet, New Group, Import…, Export…, Preferences…
  - *Edit* — Undo delete (restores the last deleted snippet or group), bulk-add 2 / 5 / 10 snippets
  - *View* — sort snippets by manual order, abbreviation, label, date created, or recently updated
  - *Help* — About Snippy
- **Preferences:** light/dark **appearance**, expansion method, an optional **sound on expand**
  (off by default), global **hotkeys** (enable / disable / toggle Snippy), **per-app targeting**
  (expand in *all* apps, *only* a chosen set, or *everywhere except* a set — with a picker that
  lists your running apps), and English **spell check** in the editor, **on by default**
  (right-click a flagged word for suggestions).
- **Auto-save** — snippets save automatically as you edit; no Save button.
- **Smooth expansion** — short snippets are typed; longer or multi-line snippets are inserted in
  one atomic step (via the clipboard) so they don't visibly retype. Spaces, tabs and newlines are
  sent as real key presses, so trailing spaces and multi-line text come out intact.
- **Test page** — "Test your snippet" (top right) opens an in-app scratch pad; type a trigger and
  it expands right there, with a green confirmation when it fires (works regardless of per-app scope).
- **Edit last expanded** (File menu) jumps straight to the snippet you most recently used.
- **Sound on expand** — a soft Web-Audio beep (optional, in Preferences ▸ Expansion).
- **Keyboard shortcuts:** `Ctrl+N` new snippet · `Ctrl+Shift+N` new group · `Ctrl+D` duplicate
  selected snippet · `Ctrl+C` copy selected snippet · `Delete` delete selected snippet · `Ctrl+Z`
  undo delete · `Ctrl+,` preferences. (Listed in Help ▸ Keyboard Shortcuts.)

## How it works

- **Global capture** — [`uiohook-napi`](https://www.npmjs.com/package/uiohook-napi) installs a
  system-wide keyboard hook and feeds every keystroke to the engine.
- **Match engine** (`electron/engine.js`) — keeps a short typing buffer, and when the buffer ends
  with a known abbreviation at a word boundary, it fires an expansion.
- **Injection** (`electron/injector/`) — on Windows, calls Win32 `SendInput` directly via the
  [`koffi`](https://koffi.dev) FFI (the same OS API the real app's `inputhelper.exe` uses):
  sends backspaces to erase the trigger, then types the expansion (or pastes it via the clipboard).
- **UI** (`renderer/`) — a React snippet manager; data persists to a JSON file in the app's
  userData folder. Runs resident in the system tray.

## Run it

```powershell
npm install
npm start
```

`npm start` generates the tray icon, builds the React renderer, and launches Electron.
The window opens and the app also lives in the system tray (click the tray icon to reopen).

### Try it
With "Expansion on", type one of the seeded triggers into **any** text field (Notepad, browser,
this app's own fields don't count much — try another window): `;sig`, `;addr`, `;date`, `@@`,
`;lorem`. The trigger is erased and replaced with the expansion.

## Settings

- **Expansion on/off** — master toggle (also in the tray menu).
- **Method** — *Type keystrokes* (default) or *Clipboard paste* (better for long/rich text).

## Macros

Inside an expansion:

| Macro | Result |
|---|---|
| `{date}` · `{time}` · `{datetime}` | current date / time / both |
| `{date +3d}`, `{date -1mo}`, `{time +2h}` | date/time math — units `s m h d w mo y` (`m` = minutes, `mo` = months) |
| `{clipboard}` | current clipboard contents |
| `{uuid}` | a random UUID |
| `{counter}` | an auto-incrementing number (persists across runs) |
| `{cursor}` | where the caret lands after expanding |
| `{field:Label}` · `{field:Label=default}` | a fill-in prompt (single line) |
| `{area:Label}` | a fill-in prompt (multi-line box) |

**Smart case** (Preferences ▸ Expansion, on by default): triggers match regardless of
case, and the output adapts to how you typed it — `;Sig` → *Capitalized*, `;SIG` → *UPPERCASE*.

**Fill-in forms** — if an expansion contains `{field:…}` placeholders, typing the trigger pops
up a small form; fill it in and the finished text is inserted into the app you were typing in.

**Quick-search popup** — set a global hotkey in Preferences ▸ Hotkeys to open a spotlight-style
search from anywhere: type to filter your whole library, ↑/↓ to choose, Enter to insert.

**Usage statistics** (View ▸ Usage statistics) — total expansions, characters saved, an estimate
of time saved, and your most-used snippets.

**Import** (File ▸ Import) accepts Snippy `.snippy`/JSON, a two-column `.csv` (abbreviation,
expansion — the format TextExpander and aText can export), and Espanso `.yml`/`.yaml` configs.

## Platform status

| Platform | UI / storage | Global capture | Expansion |
|---|---|---|---|
| Windows | ✅ | ✅ | ✅ `SendInput` (koffi) — tested |
| macOS | ✅ | ✅ | ✅ CoreGraphics `CGEvent` (koffi) — **implemented, not yet runtime-tested** |
| Linux | ✅ | ✅ | ⏳ stub |

### macOS notes
- Grant the app **Accessibility** and **Input Monitoring** in System Settings ▸ Privacy &
  Security (required for both capture and injection). On first run macOS will prompt.
- The injector (`electron/injector/mac.js`) posts synthetic key events via CoreGraphics
  (`CGEventCreateKeyboardEvent` / `CGEventKeyboardSetUnicodeString` / `CGEventPost`). It was
  written on Windows and still needs a verification pass on a real Mac.

## Packaging / installers

Build a Windows installer with [`electron-builder`](https://www.electron.build):

```powershell
npm run dist
```

This generates the icons, builds the renderer, and produces an NSIS installer at
`dist-installer\Snippy Setup <version>.exe` (an assisted installer — the user picks the
folder, gets Start-menu and desktop shortcuts, no admin needed). Native modules ship as
their N-API prebuilts (`npmRebuild: false`), so no compiler/Python toolchain is required.

### macOS (.dmg)

The macOS target is configured (`build.mac` → `dmg`, with `assets/icon.icns` and
`build/entitlements.mac.plist`). **It must be built on a Mac** — Apple's `hdiutil`/
`codesign` only run on macOS, so a `.dmg` cannot be produced on Windows or Linux. On a Mac:

```bash
npm install
npm run dist:mac      # → dist-installer/Snippy-<version>.dmg
```

Notes:
- The build is **unsigned** (`identity: null`). Without an Apple Developer certificate,
  Gatekeeper will warn on first launch — open it via right-click ▸ Open, or
  `System Settings ▸ Privacy & Security ▸ Open Anyway`. Add signing + notarization later
  for distribution.
- The hardened-runtime entitlements let the native modules (koffi FFI, uiohook-napi) load.
- On first run macOS will prompt for **Accessibility** and **Input Monitoring** — both are
  required for global capture and keystroke injection.
- ⚠️ The macOS keystroke injector (`electron/injector/mac.js`) is implemented but **not yet
  verified on a real Mac** — expect to test/tweak it there.

No Mac handy? A GitHub Actions `macos-latest` runner can build the `.dmg` in CI.

### Startup & backups
- **Launch at login** (Preferences ▸ Startup) registers Snippy as a login item; with
  **Start hidden in the tray** it opens straight to the tray on login.
- **Automatic backups** — before each save, the previous library is copied into a
  `backups` subfolder of the data folder (throttled; the newest 8 are kept), so a bad
  edit or crash can't wipe your snippets. Open the folder from Preferences ▸ My Snippets.

### Auto-update

The installed app checks GitHub Releases for a newer version (Preferences ▸ Updates has a
**Check for updates** button, and it also checks on launch) and, on Windows, downloads and
installs it via [`electron-updater`](https://www.electron.build/auto-update). macOS updates
require a signed app, so there it only notifies.

**Cutting a release** (this is all it takes to push an update to everyone):

```powershell
# bump "version" in package.json, commit, then:
git tag v0.1.2
git push origin v0.1.2
```

The tag triggers the CI workflow, which builds the installers and publishes them to a
GitHub Release — including the `latest.yml` metadata the updater reads. Installed apps pick
it up on their next check. A manual (untagged) workflow run just uploads artifacts for
testing and publishes nothing.

## Project layout

```
electron/
  main.js            app lifecycle, windows, tray, IPC
  preload.js         contextBridge API for the renderer
  engine.js          capture + typing buffer + abbreviation matching
  store.js           JSON persistence (snippets + settings)
  injector/          platform keystroke injection (win.js, mac.js, index.js)
renderer/            React snippet manager (Vite)
scripts/make-icon.js dependency-free PNG + ICO icon generator
```
