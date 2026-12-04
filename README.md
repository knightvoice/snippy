# Snippy

A cross-platform **text expander** — type a short abbreviation anywhere and it instantly expands
into longer text. Snippy runs quietly in your system tray and works in any app.

## Install

Download the latest installer from the **Releases** page and run it:

- **Windows** — `Snippy-Setup-<version>.exe` (you pick the folder; it adds Start-menu and desktop
  shortcuts, no admin needed).
- **macOS** — `Snippy-<version>.dmg` (drag Snippy to Applications). On first launch, grant
  **Accessibility** and **Input Monitoring** in *System Settings ▸ Privacy & Security*.

Snippy keeps running in the system tray after you close the window — click the tray icon to reopen it.

## How to use it

1. Make sure **Expansion** is **on** (top-right toggle, or the tray menu).
2. Add a snippet: click **+ Snippet**, give it an **abbreviation** (e.g. `;sig`) and the
   **expansion** text it should turn into. Changes save automatically.
3. Type the abbreviation in any app — Snippy erases it and inserts the expansion.

### Organizing snippets

- Put snippets into **groups** and **folders** (a group inside a group). **Drag a group** by its
  header to reorder it or drop it into another group.
- Each group has an **on/off** switch on the right. Turning a group off frees its abbreviations.
- If the same abbreviation is enabled in two groups, the one **higher in the list wins**.
- Drag the divider between the list and the editor to **resize** the snippet list.

### Macros

Type any of these inside a snippet's expansion and Snippy fills them in when it fires:

| Macro | Result |
|---|---|
| `{date}` · `{time}` · `{datetime}` | current date / time / both |
| `{date +3d}`, `{date -1mo}`, `{time +2h}` | date/time math — units `s m h d w mo y` (`m` = minutes, `mo` = months) |
| `{clipboard}` | current clipboard contents |
| `{uuid}` | a random ID |
| `{counter}` | a per-snippet number that counts up by 1 each time you use that snippet (resets if you delete it) |
| `{cursor}` | where the caret lands after expanding |
| `{field:Label}` · `{field:Label=default}` | a fill-in prompt (single line) |
| `{area:Label}` | a fill-in prompt (multi-line box) |

**Smart case** (Preferences ▸ Expansion, on by default): triggers match regardless of case, and the
output adapts to how you typed it — `;Sig` → *Capitalized*, `;SIG` → *UPPERCASE*.

**Fill-in forms** — if an expansion contains `{field:…}` placeholders, typing the trigger pops up a
small form; fill it in and the finished text is inserted into the app you were typing in.

**Quick-search popup** — set a global hotkey in *Preferences ▸ Hotkeys* to open a search from
anywhere: type to filter your whole library, ↑/↓ to choose, Enter to insert.

## Preferences

- **Appearance** — light or dark theme.
- **Expansion** — type keystrokes (default) or clipboard paste; optional sound on expand; smart case.
- **Hotkeys** — global shortcuts to enable / disable / toggle Snippy and open the quick-search popup.
- **Apps** — expand in all apps, only a chosen set, or everywhere except a set.
- **Spelling** — English spell-check in the editor (right-click a flagged word for suggestions).
- **Startup** — launch Snippy at login, optionally hidden in the tray.
- **Updates** — check for a newer version (also checks automatically on launch).
- **My Snippets** — open the folder where your snippets are stored, to back them up or share them.

## Keyboard shortcuts

`Ctrl+N` new snippet · `Ctrl+Shift+N` new group / folder · `Ctrl+D` duplicate selected snippet ·
`Ctrl+C` copy selected snippet · `Delete` delete selected snippet · `Ctrl+Z` undo · `Ctrl+,`
preferences. (Also listed in *Help ▸ Keyboard Shortcuts*.)

## Sharing & backup

- Your library is saved as **`My Snippets.snippy`** in the snippets folder (Preferences ▸ My
  Snippets), rewritten automatically every time you add or edit a snippet. Share that file, or copy
  it to another computer and import it with *File ▸ Import*.
- **Automatic backups** of the previous versions are kept in the `backups` subfolder.
- **Export / Import** anytime from the **File** menu.

## Run from source

```powershell
npm install
npm start
```

`npm start` builds the renderer and launches the app.
