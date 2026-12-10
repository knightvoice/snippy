# Snippy

A cross-platform **text expander**: type a short abbreviation anywhere and it instantly expands
into longer text, formatted text, or even pictures and GIFs. Snippy runs quietly in your system
tray and works in any app.

**Website and downloads:** [getsnippy.app](https://getsnippy.app/)

**Highlights**

- **Rich text snippets** with bold, italic, links, lists, **pictures and GIFs**
- **Snippets inside snippets**: build a snippet out of other snippets with `{snippet:;sig}`
- **Live preview** of exactly what a snippet will type, macros filled in
- **Automation snippets** that press Tab, Enter and shortcuts, so one abbreviation can fill a whole form
- **Fill-in forms** with text boxes, dropdowns and checkboxes, plus date math, counters and other macros
- **Clipboard history** of your last 10 copies, one hotkey away
- **Trigger conflict warnings** before two abbreviations get in each other's way
- **Undo / redo** for everything, drag-and-drop groups, folders and snippets
- **Updates itself** on Windows and macOS

## Install

Download the latest installer from the **Releases** page and run it:

- **Windows**: `Snippy-Setup-<version>.exe`. You pick the folder; it adds Start-menu and desktop
  shortcuts, and no admin rights are needed.
- **macOS (Apple Silicon, M1 and newer)**: `Snippy-<version>-arm64.dmg`
- **macOS (Intel)**: `Snippy-<version>-x64.dmg`

Not sure which Mac you have? Apple menu  ▸ **About This Mac**: "Chip: Apple M…" means Apple
Silicon (`arm64`), "Processor: Intel" means Intel (`x64`).

Snippy keeps running in the system tray (the menu bar on a Mac) after you close the window. Click
its icon to reopen it, or right-click it for **Preferences…**, clipboard history and more.

### Setting up Snippy on a Mac

Snippy isn't signed with a paid Apple Developer ID yet, so macOS asks you to approve it once, and
you need to give it permission to read and type keys. The settings live in a different place
depending on your macOS version: check the Apple menu  in the top-left corner.

**1. Install.** Open the `.dmg`, drag **Snippy** onto the **Applications** folder, then eject the dmg.
Always run Snippy from Applications, not from inside the dmg.

**2. Open it the first time.** Double-click Snippy in Applications. macOS blocks it: click
**Done** / **OK** (not "Move to Trash"), then:

| Apple menu shows **System Settings…** (macOS 13 Ventura or newer) | Apple menu shows **System Preferences…** (macOS 11 Big Sur, 12 Monterey) |
|---|---|
| System Settings ▸ **Privacy & Security** (left sidebar, blue hand icon) | System Preferences ▸ **Security & Privacy** (house icon) |
| Scroll to the **very bottom**. Under **Security**: *"Snippy" was blocked…* ▸ **Open Anyway** | Click the 🔒 lock at the bottom-left and enter your password. On the **General** tab: *"Snippy" was blocked…* ▸ **Open Anyway** |

Enter your password and confirm **Open Anyway**. If the button isn't there, open Snippy once more
and look again: it only shows for about an hour after macOS blocks the app. Tip: press **⌘ Space**
and type *privacy* to jump straight to the right settings page.

If macOS says **"Snippy is damaged and can't be opened"** instead, it isn't really damaged. Open
**Terminal** (⌘ Space, type *Terminal*), run this, then open Snippy normally:

```
xattr -cr /Applications/Snippy.app
```

**3. Let Snippy read and type keys.** On the same settings page:

| macOS 13 Ventura or newer | macOS 11 Big Sur, 12 Monterey |
|---|---|
| Privacy & Security ▸ **Accessibility** ▸ turn on **Snippy** | Security & Privacy ▸ **Privacy** tab ▸ **Accessibility** ▸ tick **Snippy** |
| Privacy & Security ▸ **Input Monitoring** ▸ turn on **Snippy** | Security & Privacy ▸ **Privacy** tab ▸ **Input Monitoring** ▸ tick **Snippy** |

If Snippy isn't in a list, click **+**, choose Snippy in Applications and click **Open**.
Until both are on, Snippy shows a short message with a button that opens the right settings page.

**4. Wait a moment.** Snippy checks every couple of seconds and starts expanding by itself once
both permissions are on. If it still doesn't expand after that, quit it (Snippy's menu-bar icon
▸ **Quit**, or **⌘Q**) and open it again.

**5. Try it** in another app such as TextEdit or Notes. Snippets never expand inside Snippy's own
window, so you can type abbreviations while editing; use the **Test** button there instead.

#### Expansion doesn't work on a Mac?

1. **Snippy asks for permission, but it's already switched on?** After an update, macOS can keep
   the switch for the *previous* Snippy, so switching it off and on doesn't help. Up to 0.1.9
   every version looked like a different app to macOS; from 0.1.10 on, every version is signed
   with the same certificate, so this should only happen once more, on the update to 0.1.10.
   Quit Snippy, select it
   in **Accessibility** and **Input Monitoring**, click **−** to remove it, then open Snippy and
   switch it on again in both lists. If it isn't in a list, add it with **+** (choose Snippy in
   Applications). From version 0.1.10 on, Snippy removes the old entries by itself after an
   update, so you only need to switch it on again. In Terminal,
   `tccutil reset Accessibility com.knightvoice.snippy` and
   `tccutil reset ListenEvent com.knightvoice.snippy` remove the old entries too.
2. **Restart Snippy** (⌘Q, then open it again). This fixes it most of the time, especially right
   after granting permissions.
3. Check the **Expansion** switch (top right) and the snippet's group switch are on.
4. Close any open password box, and in Terminal untick **Secure Keyboard Entry**: macOS blocks
   typing helpers while either is active.

### Updates

Snippy checks for a new version on launch (or *File ▸ Check for updates*), downloads it in the
background, and asks whether to restart now or install it the next time you quit.
On a Mac, Snippy has to be in the Applications folder to update itself. The update to 0.1.10
asks you to switch Snippy on in Accessibility and Input Monitoring once more; after that, updates
keep the permissions (see *Expansion doesn't work on a Mac?* above).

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
| `{random:yes\|no\|maybe}` | one of the options, picked at random each time (or put each option in quotes: `{random:"yes" "no" "of course"}`) |
| `{uuid}` | a random ID |
| `{counter}` | a per-snippet number that counts up by 1 each time you use that snippet (resets if you delete it) |
| `{cursor}` | where the caret lands after expanding (plain-text snippets) |
| `{field:Label}` · `{field:Label=default}` | a fill-in prompt (single line) |
| `{area:Label}` | a fill-in prompt (multi-line box) |
| `{choice:Title=Mr\|Mrs\|Ms}` | a dropdown in the fill-in form (first option is the default; `{choice:Yes\|No}` without a label works too) |
| `{toggle:Label}…{/toggle}` | a checkbox in the fill-in form: the text between the tags is only included when it's ticked (`{toggle:Label=on}` ticks it by default) |
| `{snippet:ABBR}` | another snippet, inserted in place |

**Smart case** (Preferences ▸ Expansion, on by default): triggers match regardless of case, and the
output adapts to how you typed it: `;Sig` → *Capitalized*, `;SIG` → *UPPERCASE*. (Plain-text
snippets only.)

**Fill-in forms**: if an expansion contains `{field:…}`, `{area:…}`, `{choice:…}` or `{toggle:…}`,
typing the trigger pops up a small form; fill it in and the finished text is inserted into the app you
were typing in. Works for rich snippets too.

### Automation: press keys from a snippet

Plain-text snippets can also press keys, in order, between the bits of text they type:

| Macro | Result |
|---|---|
| `{tab}` · `{enter}` | press Tab (next box in a form) / Enter (submit, send) |
| `{up}` `{down}` `{left}` `{right}` | arrow keys |
| `{esc}` `{home}` `{end}` `{backspace}` `{delete}` `{pageup}` `{pagedown}` | other single keys |
| `{tab*3}` | add `*number` to press a key several times |
| `{key:ctrl+s}` | any key or shortcut: `ctrl`, `shift`, `alt`, `win` (`cmd` on a Mac) + a letter, number, F1–F12 or key name |
| `{wait:500}` | pause in milliseconds (up to 10 seconds), e.g. while a page loads |

For example, `;addr` with `Alex Morgan{tab}12 High Street{tab}London{tab}SW1A 1AA{enter}` fills a
checkout form's name, street, city and postcode boxes and submits it. Combine it with a fill-in
form to type in what you entered. The live preview shows each key press as a small badge, so you can
see exactly what will happen. In a snippet that presses keys, `{cursor}` is ignored.

### Clipboard history

Press **Ctrl+Alt+V** in any app to see the last 10 things you copied, text and pictures. Press
**1–9, 0** or **Enter** to paste one straight into the app you're in, **Delete** to remove one, or
**+** to turn copied text into a new snippet. Change the hotkey in *Preferences ▸ Hotkeys*, or switch
history off in *Preferences ▸ General*.

The history is kept in memory only: it's never saved to disk and is forgotten when Snippy quits.
Copies from password managers that mark them private (KeePass, 1Password, Bitwarden and others) are
skipped, and so is Snippy's own clipboard use while expanding snippets.

**Quick-search popup**: set a global hotkey in *Preferences ▸ Hotkeys* to search your library from
anywhere: type to filter, ↑/↓ to choose, Enter to insert.

## Preferences

- **General**: light or dark theme, launch at login (optionally hidden in the tray), clipboard
  history on/off, English spell-check in the editor (right-click a flagged word for suggestions).
  On Windows, **Run as administrator** lets Snippy expand in apps that themselves run as
  administrator (Windows blocks ordinary apps from typing into those). Windows then asks for
  permission each time Snippy starts, and dragging files or pictures from other apps into the
  editor doesn't work while it's on. Needs a Windows account with administrator rights.
- **Expansion**: type keystrokes (default) or clipboard paste, smart case, optional sound on expand.
- **Hotkeys**: global shortcuts for clipboard history, quick search, and turning expansion on, off or toggling it.
- **Apps**: expand in all apps, only a chosen set, or everywhere except a set.
- **Updates**: current version, check for updates, check automatically on launch.
- **Data**: open the folder where your snippets and backups are stored.
- **Your Snippy**: your version, plus an overview of your library (snippets, groups, subfolders,
  rich and picture snippets, fill-in forms, conflicts) and your usage.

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
- **Export / Import** anytime from the **File** menu. Import several files at once (Snippy, CSV,
  Espanso): each CSV or Espanso file becomes a group named after the file, folded shut until you
  open it.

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
