# Snippy

A cross-platform **text expander**: type a short abbreviation anywhere and it instantly expands
into longer text, formatted text, or even pictures and GIFs. Snippy runs quietly in your system
tray and works in any app.

**Highlights**

- **Rich text snippets** with bold, italic, links, lists, **pictures and GIFs**
- **Snippets inside snippets**: build a snippet out of other snippets with `{snippet:;sig}`
- **Live preview** of exactly what a snippet will type, macros filled in
- **Fill-in forms**, date math, clipboard, counters and other macros
- **Trigger conflict warnings** before two abbreviations get in each other's way
- **Undo / redo** for everything, drag-and-drop groups, folders and snippets
- **Updates itself** on Windows and macOS

## Install

Download the latest installer from the **Releases** page and run it:

- **Windows**: `Snippy-Setup-<version>.exe`. You pick the folder; it adds Start-menu and desktop
  shortcuts, and no admin rights are needed.
- **macOS (Apple Silicon, M1 and newer)**: `Snippy-<version>-arm64.dmg`
- **macOS (Intel)**: `Snippy-<version>-x64.dmg`

On a Mac, drag Snippy into **Applications**. Snippy isn't signed with an Apple Developer ID yet, so
the first time you open it go to *System Settings ▸ Privacy & Security* and click **Open Anyway**.
Then allow Snippy under **Accessibility** and **Input Monitoring**, which it needs to type for you.

Snippy keeps running in the system tray after you close the window. Click the tray icon to reopen it.

### Updates

Snippy checks for a new version on launch (or *File ▸ Check for updates*), downloads it in the
background, and asks whether to restart now or install it the next time you quit.
On a Mac, Snippy has to be in the Applications folder to update itself, and macOS may ask you to
allow Accessibility and Input Monitoring again after an update.

## How to use it

1. Make sure **Expansion** is **on** (the switch at the top right, or the tray menu).
2. Add a snippet: click **New** (`Ctrl+N`), give it an **abbreviation** (e.g. `;sig`) and the
   **expansion** it should turn into. Changes save automatically.
3. Type the abbreviation in any app. Snippy erases it and inserts the expansion.

Snippets never fire inside Snippy itself, so you can type your own abbreviations freely while
editing. Use the **Test** button in the top bar to try them out.

### Plain text or rich text

Each snippet has a **Plain / Rich** switch above the editor.

- **Plain** inserts exactly the text you typed. Best for code, chat and forms.
- **Rich** gives you a formatting toolbar: **bold**, *italic*, underline, links, bulleted and
  numbered lists, and **pictures and GIFs**.

Adding pictures to a rich snippet:

- Click the picture button in the toolbar, **paste** a screenshot or copied image with `Ctrl+V`, or
  **drag** an image file onto the editor. PNG, JPEG, WebP and animated GIF up to 8 MB each.
- Copy text and pictures from a web page and paste them in: web images are downloaded and stored
  inside the snippet, so they keep working offline.
- Paste or drop a picture into a *plain* snippet and Snippy switches it to rich text for you
  (`Ctrl+Z` switches it back).

Where rich snippets go:

- Formatted text and pictures paste into apps that understand formatting: Gmail and other web mail,
  Word, Outlook, Google Docs, Notion and so on. Word and Outlook get the pictures in a form they
  can display.
- In apps that only take plain text, the text part is inserted.
- A snippet that is **only a GIF** pastes as a GIF file on Windows, so chat apps like **Discord**,
  Slack and Teams upload it with its animation. Picture-only PNG/JPEG snippets paste as an image.

### Snippets inside snippets

Put `{snippet:ABBREVIATION}` anywhere in an expansion and Snippy inserts that snippet there when it
fires. For example, a reply snippet can end with `{snippet:;sig}` so every reply carries your
current signature, and changing the signature updates them all.

- Pick one from the list instead of typing it: **All macros ▸ Your snippets**, or the
  `{snippet:…}` button in the editor's macro bar.
- Snippets can be nested several levels deep, and loops (a snippet that includes itself) are
  stopped automatically.
- Snippets in a group that's switched **off** can still be used as building blocks, so you can keep
  a "Parts" group that never fires on its own.

### Live preview

Under the editor, **Preview** shows exactly what the snippet will type: macros filled in, nested
snippets expanded, formatting and pictures shown, and a marker where the cursor will land. Hide or
show it with the eye button.

### Organizing snippets

- Put snippets into **groups** and **folders** (a group inside a group). **Drag a group** by its
  header to reorder it or drop it into another group.
- **Drag a snippet** onto another group to move it there, or pick a new one from the **Group**
  menu in the editor.
- Each group has an **on/off** switch on the right. Turning a group off frees its abbreviations.
- If the same abbreviation is enabled in two groups, the one **higher in the list wins**.
- **Conflict warnings**: Snippy flags abbreviations that clash, either the same trigger twice or a
  short one that fires while you're still typing a longer one (`;s` firing inside `;sig`). The
  editor explains the clash and the list marks the snippet with a ⚠.
- Search the whole library with `Ctrl+F`, and move through the list with ↑ / ↓.
- Drag the divider between the list and the editor to **resize** the snippet list.

### Macros

Click any macro in the editor's **Insert** bar, or open **All macros** to see every one and click
to insert it. Snippy fills them in when the snippet fires:

| Macro | Result |
|---|---|
| `{date}` · `{time}` · `{datetime}` | current date / time / both |
| `{date +3d}`, `{date -1mo}`, `{time +2h}` | date/time math: units `s m h d w mo y` (`m` = minutes, `mo` = months) |
| `{clipboard}` | current clipboard contents |
| `{uuid}` | a random ID |
| `{counter}` | a per-snippet number that counts up by 1 each time you use that snippet (resets if you delete it) |
| `{cursor}` | where the caret lands after expanding (plain-text snippets) |
| `{field:Label}` · `{field:Label=default}` | a fill-in prompt (single line) |
| `{area:Label}` | a fill-in prompt (multi-line box) |
| `{snippet:ABBR}` | another snippet, inserted in place |

**Smart case** (Preferences ▸ Expansion, on by default): triggers match regardless of case, and the
output adapts to how you typed it: `;Sig` → *Capitalized*, `;SIG` → *UPPERCASE*. (Plain-text
snippets only.)

**Fill-in forms**: if an expansion contains `{field:…}` or `{area:…}`, typing the trigger pops up a
small form; fill it in and the finished text is inserted into the app you were typing in. Works for
rich snippets too.

**Quick-search popup**: set a global hotkey in *Preferences ▸ Hotkeys* to search your library from
anywhere: type to filter, ↑/↓ to choose, Enter to insert.

## Preferences

- **General**: light or dark theme, launch at login (optionally hidden in the tray), English
  spell-check in the editor (right-click a flagged word for suggestions).
- **Expansion**: type keystrokes (default) or clipboard paste, smart case, optional sound on expand.
- **Hotkeys**: global shortcuts for quick search and to turn expansion on, off or toggle it.
- **Apps**: expand in all apps, only a chosen set, or everywhere except a set.
- **Updates**: current version, check for updates, check automatically on launch.
- **Data**: open the folder where your snippets and backups are stored.

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| New snippet | `Ctrl+N` |
| New group / folder | `Ctrl+Shift+N` |
| Duplicate selected snippet | `Ctrl+D` |
| Copy selected snippet | `Ctrl+C` |
| Delete selected snippet | `Delete` |
| Undo | `Ctrl+Z` |
| Redo | `Ctrl+Y` or `Ctrl+Shift+Z` |
| Search snippets | `Ctrl+F` |
| Preferences | `Ctrl+,` |

Also listed in *Help ▸ Keyboard Shortcuts*.

## Sharing & backup

- Your library is saved as **`My Snippets.snippy`** in the snippets folder (Preferences ▸ Data),
  rewritten automatically every time you add or edit a snippet. Share that file, or copy it to
  another computer and import it with *File ▸ Import*. Rich snippets keep their pictures.
- **Automatic backups** of the previous versions are kept in the `backups` subfolder.
- **Export / Import** anytime from the **File** menu.

## Privacy

Snippy works entirely on your computer. It only goes online to check GitHub for updates and to
download pictures you paste from a web page into a snippet. Links inside snippets never open in the
Snippy window.

## Run from source

```powershell
npm install
npm start
```

`npm start` builds the interface and launches the app. `npm run dist` builds the Windows installer;
`npm run dist:mac` builds the Mac versions (on a Mac).
