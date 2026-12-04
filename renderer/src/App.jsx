import React, { useEffect, useRef, useState, useCallback } from 'react';
import MenuBar from './MenuBar.jsx';
import { Modal, HotkeyInput, Toggle } from './components.jsx';

const localId = (p = 's') => p + '-' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);

// A short, soft "deep" beep via Web Audio (no asset needed).
let _actx = null;
function playBeep() {
  try {
    _actx = _actx || new (window.AudioContext || window.webkitAudioContext)();
    if (_actx.state === 'suspended') _actx.resume();
    const t = _actx.currentTime;
    const osc = _actx.createOscillator();
    const gain = _actx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(500, t);
    osc.frequency.exponentialRampToValueAtTime(380, t + 0.16); // slight downward "deep" tone
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.09, t + 0.02);     // soft attack
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);   // gentle decay
    osc.connect(gain); gain.connect(_actx.destination);
    osc.start(t); osc.stop(t + 0.24);
  } catch {}
}

function sortSnippets(list, sortBy) {
  const a = [...list];
  switch (sortBy) {
    case 'abbrev': a.sort((x, y) => x.abbreviation.localeCompare(y.abbreviation)); break;
    case 'label': a.sort((x, y) => (x.label || x.abbreviation).localeCompare(y.label || y.abbreviation)); break;
    case 'created': a.sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)); break;
    case 'updated': a.sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0)); break;
    default: break; // manual = stored order
  }
  return a;
}

export default function App() {
  const [data, setData] = useState({ settings: {}, groups: [], stats: {} });
  const [platform, setPlatform] = useState('');
  const [version, setVersion] = useState('');
  const [injectionSupported, setInjectionSupported] = useState(true);
  const [sel, setSel] = useState({ groupId: null, snippetId: null });
  const [draft, setDraft] = useState(null);
  const [filter, setFilter] = useState('');
  const [toast, setToast] = useState(null);
  const [showPrefs, setShowPrefs] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showTest, setShowTest] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showMacros, setShowMacros] = useState(false);
  const [intro, setIntro] = useState(true);          // opening splash
  const [introLeaving, setIntroLeaving] = useState(false);
  const [confirmGid, setConfirmGid] = useState(null); // group pending delete confirmation
  const [testHit, setTestHit] = useState(null);
  const [lastExpanded, setLastExpanded] = useState(null); // { id, groupId }
  const [saveState, setSaveState] = useState('idle'); // 'idle' | 'saving' | 'saved'
  const [draggingId, setDraggingId] = useState(null); // group being drag-reordered
  const [sidebarW, setSidebarW] = useState(340);      // resizable snippet-list width
  const [resizing, setResizing] = useState(false);
  const sidebarWRef = useRef(340);
  sidebarWRef.current = sidebarW;
  const showTestRef = useRef(false);
  showTestRef.current = showTest;
  const undoStack = useRef([]);
  const [undoCount, setUndoCount] = useState(0);
  const toastTimer = useRef(null);
  const saveTimer = useRef(null);
  const savedTimer = useRef(null);
  const expansionRef = useRef(null);
  const caretRef = useRef(null); // last caret {start,end} in the expansion box
  const dataRef = useRef(data);
  dataRef.current = data;
  const selRef = useRef(sel);
  selRef.current = sel;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const showPrefsRef = useRef(false);
  showPrefsRef.current = showPrefs;
  // unified-undo bookkeeping
  const lastEditAt = useRef(null);
  const lastEditKey = useRef(null);
  const lastPushLen = useRef(0);
  const skipAutosave = useRef(false);

  const settings = data.settings || {};
  const theme = settings.theme === 'light' ? 'light' : 'dark';

  useEffect(() => {
    let offData, offExp, offUpd;
    window.api.getData().then(apply);
    offData = window.api.onDataChanged(apply);
    offExp = window.api.onExpanded((info) => {
      if (!info) return;
      if (info.playSound) playBeep();
      if (info.id) setLastExpanded({ id: info.id, groupId: info.groupId });
      if (showTestRef.current) setTestHit({ abbreviation: info.abbreviation, at: Date.now() });
      else showToast(`Expanded “${info.abbreviation}”`);
    });
    // Update progress is shown in Preferences when it's open; otherwise (e.g. the
    // File ▸ Check for updates item) surface it as a toast. A downloaded update
    // is announced by a native dialog from the main process.
    offUpd = window.api.onUpdateStatus((s) => {
      if (!s || showPrefsRef.current) return;
      if (s.status === 'checking') showToast('Checking for updates…');
      else if (s.status === 'none') showToast('You’re on the latest version 🎉');
      else if (s.status === 'error') showToast('Update check failed');
      else if (s.status === 'dev') showToast('Updates only work in the installed app');
    });
    return () => { offData && offData(); offExp && offExp(); offUpd && offUpd(); };
  }, []);

  // keep the resizable sidebar width in sync with the saved setting
  useEffect(() => {
    const w = data.settings && data.settings.sidebarWidth;
    if (w && !resizing) setSidebarW(w);
  }, [data.settings && data.settings.sidebarWidth]); // eslint-disable-line react-hooks/exhaustive-deps

  function apply(d) {
    if (!d) return;
    setData({ settings: d.settings || {}, groups: d.groups || [], stats: d.stats || {} });
    setPlatform(d.platform || '');
    setInjectionSupported(!!d.injectionSupported);
    if (d.version) setVersion(d.version);
  }

  function showToast(msg) {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2000);
  }

  // Persist: update local state and push to main.
  const commit = useCallback((next) => {
    setData(next);
    window.api.saveData(next);
  }, []);

  // --- unified undo ---------------------------------------------------------
  // One history for everything: a snapshot captures the whole document, the
  // selection, and the in-progress editor draft, taken *before* a change.
  function pushUndo() {
    undoStack.current.push({ data: dataRef.current, sel: selRef.current, draft: draftRef.current });
    if (undoStack.current.length > 250) undoStack.current.shift();
    setUndoCount(undoStack.current.length);
  }
  // A discrete action (delete, duplicate, insert macro, import…): always one step.
  function recordDiscrete() { pushUndo(); lastEditAt.current = null; lastEditKey.current = null; }
  // A text edit: coalesce a burst of typing into one step (new step after a
  // pause, a field switch, or a large jump) so Ctrl+Z undoes in sensible chunks.
  function recordEdit(field, newValue) {
    const key = (selectedSnippet ? selectedSnippet.snippet.id : '') + ':' + field;
    const now = Date.now();
    const big = typeof newValue === 'string' && Math.abs(newValue.length - lastPushLen.current) >= 30;
    if (lastEditAt.current == null || now - lastEditAt.current > 600 || lastEditKey.current !== key || big) {
      pushUndo();
      lastPushLen.current = (liveDraft && typeof liveDraft[field] === 'string') ? liveDraft[field].length : 0;
    }
    lastEditAt.current = now;
    lastEditKey.current = key;
  }

  const groups = data.groups || [];
  const selectedGroup = groups.find((g) => g.id === sel.groupId) || groups[0] || null;
  const selectedSnippet = (() => {
    for (const g of groups) {
      const s = (g.snippets || []).find((x) => x.id === sel.snippetId);
      if (s) return { group: g, snippet: s };
    }
    return null;
  })();

  const liveDraft = draft && selectedSnippet && draft.id === selectedSnippet.snippet.id
    ? draft : (selectedSnippet ? selectedSnippet.snippet : null);

  function selectSnippet(groupId, s) {
    setSel({ groupId, snippetId: s.id });
    setDraft({ ...s });
    caretRef.current = null;
  }

  // Insert a macro token into the expansion box at the caret (or replacing the
  // current selection), then put the cursor right after what was inserted.
  function insertMacro(token) {
    if (!liveDraft) return;
    recordDiscrete();
    const cur = liveDraft.expansion || '';
    const c = caretRef.current || { start: cur.length, end: cur.length };
    const start = Math.min(c.start, cur.length);
    const end = Math.min(Math.max(c.end, start), cur.length);
    const next = cur.slice(0, start) + token + cur.slice(end);
    setDraft({ ...liveDraft, expansion: next });
    const pos = start + token.length;
    caretRef.current = { start: pos, end: pos };
    requestAnimationFrame(() => {
      const el = expansionRef.current;
      if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch {} }
    });
  }

  // --- group ops ---
  function addGroup(parentId) {
    const pid = typeof parentId === 'string' ? parentId : null; // menu/footer pass an event
    recordDiscrete();
    const g = { id: localId('g'), name: pid ? 'New Subfolder' : 'New Group', enabled: true, parentId: pid, snippets: [] };
    commit({ ...data, groups: [...groups, g] });
    setSel({ groupId: g.id, snippetId: null });
    showToast(pid ? 'Subfolder added' : 'Group added');
  }
  function renameGroup(gid, name) {
    recordDiscrete();
    commit({ ...data, groups: groups.map((g) => (g.id === gid ? { ...g, name } : g)) });
  }
  function toggleGroup(gid) {
    recordDiscrete();
    commit({ ...data, groups: groups.map((g) => (g.id === gid ? { ...g, enabled: !g.enabled } : g)) });
  }
  // Reorder / re-parent a group by drag & drop. `pos` is relative to `targetId`:
  //   'before' | 'after' — become a sibling just above / below the target
  //   'inside'           — become a child (subfolder) of the target group
  //   'root'             — move out to the top level (end of the list)
  // Sibling order is simply the array order (the renderer and the engine both
  // group by parentId and keep array order within a parent), so we only move the
  // dragged group's own element — its whole subtree follows, since the children
  // still point at it by id. Topmost in the list still wins a duplicate trigger.
  function moveGroupTo(dragId, targetId, pos) {
    if (!dragId || dragId === targetId) return;
    const desc = groupDescendants(dragId);       // can't drop a group into itself or its own subtree
    if (targetId && desc.has(targetId)) return;
    const arr = [...groups];
    const di = arr.findIndex((g) => g.id === dragId);
    if (di < 0) return;
    const [moved] = arr.splice(di, 1);
    let parentId = null;
    if (pos === 'inside') parentId = targetId;
    else if (pos === 'before' || pos === 'after') {
      const t = groups.find((g) => g.id === targetId);
      parentId = t ? (t.parentId || null) : null;
    }
    let idx = arr.length;
    if (targetId && pos !== 'root') {
      const ti = arr.findIndex((g) => g.id === targetId);
      if (ti >= 0) idx = pos === 'before' ? ti : ti + 1; // 'inside' drops it right after the target
    }
    recordDiscrete();
    arr.splice(idx, 0, { ...moved, parentId });
    commit({ ...data, groups: arr });
  }

  // Drag the divider to resize the snippet-list pane; the width is saved so it
  // sticks between launches. Clamped so neither pane can collapse.
  function startResize(e) {
    e.preventDefault();
    setResizing(true);
    const onMove = (ev) => {
      const w = Math.min(640, Math.max(240, ev.clientX));
      sidebarWRef.current = w;
      setSidebarW(w);
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setSetting({ sidebarWidth: Math.round(sidebarWRef.current) });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // All groups nested under gid (any depth), including gid itself.
  function groupDescendants(gid) {
    const ids = new Set([gid]);
    let added = true;
    while (added) {
      added = false;
      for (const g of groups) {
        if (g.parentId && ids.has(g.parentId) && !ids.has(g.id)) { ids.add(g.id); added = true; }
      }
    }
    return ids;
  }

  function doDeleteGroup(gid) {
    if (groups.findIndex((g) => g.id === gid) < 0) return;
    recordDiscrete();
    const ids = groupDescendants(gid);
    commit({ ...data, groups: groups.filter((g) => !ids.has(g.id)) });
    if (ids.has(sel.groupId)) setSel({ groupId: null, snippetId: null });
    showToast('Group deleted — Ctrl+Z to restore');
  }

  // Groups ask for confirmation first (snippets delete immediately).
  function deleteGroup(gid) { setConfirmGid(gid); }

  // Render the group tree for a given parent, depth-first.
  function renderGroups(parentId, depth) {
    const ids = new Set(groups.map((g) => g.id));
    const kids = groups.filter((g) => {
      const pid = (g.parentId && ids.has(g.parentId)) ? g.parentId : null;
      return pid === (parentId || null);
    });
    return kids.map((g) => (
      <GroupBlock
        key={g.id} group={g} depth={depth} sortBy={settings.sortBy} filter={filter}
        selectedId={sel.snippetId}
        draggingId={draggingId} setDraggingId={setDraggingId} onMoveGroupTo={moveGroupTo}
        onAddSubfolder={() => addGroup(g.id)}
        onSelect={(s) => selectSnippet(g.id, s)}
        onRename={(name) => renameGroup(g.id, name)}
        onToggle={() => toggleGroup(g.id)}
        onDelete={() => deleteGroup(g.id)}
        onAdd={() => addSnippets(g.id, 1)}
        onPickGroup={() => setSel({ groupId: g.id, snippetId: sel.snippetId })}
      >
        {renderGroups(g.id, depth + 1)}
      </GroupBlock>
    ));
  }

  // --- snippet ops ---
  function addSnippets(gid, count = 1) {
    const targetId = gid || (selectedGroup && selectedGroup.id) || (groups[0] && groups[0].id);
    if (!targetId) { addGroup(); return; }
    recordDiscrete();
    const now = Date.now();
    const fresh = Array.from({ length: count }, () => ({
      id: localId(), abbreviation: '', expansion: '', label: '', createdAt: now, updatedAt: now
    }));
    const next = { ...data, groups: groups.map((g) => (g.id === targetId ? { ...g, snippets: [...fresh, ...g.snippets] } : g)) };
    commit(next);
    setSel({ groupId: targetId, snippetId: fresh[0].id });
    setDraft({ ...fresh[0] });
    showToast(count > 1 ? `${count} snippets added` : 'Snippet added');
  }

  // Persist the current draft into its group (used by auto-save).
  function writeDraft(d) {
    if (!d || !selectedSnippet) return;
    const gid = selectedSnippet.group.id;
    const updated = { ...d, updatedAt: Date.now() };
    commit({ ...data, groups: groups.map((g) => (g.id === gid
      ? { ...g, snippets: g.snippets.map((s) => (s.id === updated.id ? updated : s)) } : g)) });
    setSaveState('saved');
    clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaveState('idle'), 1200);
  }

  function deleteSnippet() {
    if (!selectedSnippet) return;
    const gid = selectedSnippet.group.id;
    recordDiscrete();
    commit({ ...data, groups: groups.map((x) => (x.id === gid
      ? { ...x, snippets: x.snippets.filter((s) => s.id !== selectedSnippet.snippet.id) } : x)) });
    setSel({ groupId: gid, snippetId: null });
    setDraft(null);
    showToast('Deleted — Ctrl+Z to restore');
  }

  function undo() {
    const snap = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!snap) { showToast('Nothing to undo'); return; }
    skipAutosave.current = true;          // the restore itself isn't a new edit
    lastEditAt.current = null; lastEditKey.current = null;
    setData(snap.data);
    window.api.saveData(snap.data);
    setSel(snap.sel || { groupId: null, snippetId: null });
    setDraft(snap.draft || null);
    showToast('Undone');
    // drop the caret at the end of the restored expansion
    requestAnimationFrame(() => {
      const el = expansionRef.current;
      if (el) { const n = el.value.length; try { el.focus(); el.setSelectionRange(n, n); } catch {} }
    });
  }

  // --- settings ---
  function setSetting(patch) { commit({ ...data, settings: { ...settings, ...patch } }); }

  function duplicateSnippet() {
    if (!selectedSnippet) return;
    recordDiscrete();
    const gid = selectedSnippet.group.id;
    const src = selectedSnippet.snippet;
    const now = Date.now();
    const copy = { ...src, id: localId(), label: src.label ? src.label + ' copy' : '', createdAt: now, updatedAt: now };
    const g = groups.find((x) => x.id === gid);
    const idx = g.snippets.findIndex((s) => s.id === src.id);
    const list = [...g.snippets]; list.splice(idx + 1, 0, copy);
    commit({ ...data, groups: groups.map((x) => (x.id === gid ? { ...x, snippets: list } : x)) });
    setSel({ groupId: gid, snippetId: copy.id });
    setDraft({ ...copy });
    showToast('Snippet duplicated');
  }

  function openLastExpanded() {
    if (!lastExpanded) return;
    const g = groups.find((x) => x.id === lastExpanded.groupId) || groups.find((x) => x.snippets.some((s) => s.id === lastExpanded.id));
    const s = g && g.snippets.find((x) => x.id === lastExpanded.id);
    if (!g || !s) { showToast('That snippet no longer exists'); return; }
    setSel({ groupId: g.id, snippetId: s.id });
    setDraft({ ...s });
    showToast(`Editing “${s.abbreviation}”`);
  }

  // --- import / export ---
  async function doExport() {
    const r = await window.api.exportLibrary();
    if (r.canceled) return;
    showToast(`Exported ${r.count} snippets`);
  }
  async function doImport() {
    recordDiscrete(); // snapshot the pre-import library so Ctrl+Z can revert it
    const r = await window.api.importLibrary();
    if (r.canceled || r.error) {
      undoStack.current.pop(); setUndoCount(undoStack.current.length); // nothing changed
      if (r.error) showToast(r.error);
      return;
    }
    showToast(`Imported ${r.count} snippets in ${r.groups} group(s)`);
  }

  // --- menu definition ---
  const menus = {
    File: [
      { label: 'New Snippet', accel: 'Ctrl+N', onClick: () => addSnippets(null, 1) },
      { label: 'New Group / Folder', accel: 'Ctrl+Shift+N', onClick: addGroup },
      { sep: true },
      { label: 'Edit last expanded snippet', disabled: !lastExpanded, onClick: openLastExpanded },
      { sep: true },
      { label: 'Import… (Snippy · CSV · Espanso)', onClick: doImport },
      { label: 'Export…', onClick: doExport },
      { sep: true },
      { label: 'Check for updates…', onClick: () => { window.api.checkForUpdates(); showToast('Checking for updates…'); } },
      { sep: true },
      { label: 'Preferences…', accel: 'Ctrl+,', onClick: () => setShowPrefs(true) }
    ],
    Edit: [
      { label: 'Undo', accel: 'Ctrl+Z', disabled: undoCount === 0, onClick: undo },
      { label: 'Duplicate snippet', accel: 'Ctrl+D', disabled: !selectedSnippet, onClick: duplicateSnippet },
      { sep: true },
      { label: 'Add 2 snippets', onClick: () => addSnippets(null, 2) },
      { label: 'Add 5 snippets', onClick: () => addSnippets(null, 5) },
      { label: 'Add 10 snippets', onClick: () => addSnippets(null, 10) },
      { sep: true },
      { label: 'Delete selected snippet', disabled: !selectedSnippet, onClick: deleteSnippet }
    ],
    View: [
      { heading: 'Sort snippets by' },
      { label: 'Manual (stored order)', radio: settings.sortBy === 'manual', onClick: () => setSetting({ sortBy: 'manual' }) },
      { label: 'Abbreviation (A→Z)', radio: settings.sortBy === 'abbrev', onClick: () => setSetting({ sortBy: 'abbrev' }) },
      { label: 'Label (A→Z)', radio: settings.sortBy === 'label', onClick: () => setSetting({ sortBy: 'label' }) },
      { label: 'Date created', radio: settings.sortBy === 'created', onClick: () => setSetting({ sortBy: 'created' }) },
      { label: 'Recently updated', radio: settings.sortBy === 'updated', onClick: () => setSetting({ sortBy: 'updated' }) },
      { sep: true },
      { label: 'Usage statistics…', onClick: () => setShowStats(true) }
    ],
    Help: [
      { label: 'Keyboard Shortcuts', onClick: () => setShowShortcuts(true) },
      { label: 'Macros & placeholders', onClick: () => setShowMacros(true) },
      { sep: true },
      { label: 'About Snippy', onClick: () => setShowAbout(true) }
    ]
  };

  // auto-save: debounce writes whenever the draft diverges from what's stored
  useEffect(() => {
    if (skipAutosave.current) { skipAutosave.current = false; return; } // restore, not an edit
    if (!draft || !selectedSnippet) return;
    const s = selectedSnippet.snippet;
    if (draft.abbreviation === s.abbreviation && draft.expansion === s.expansion && draft.label === s.label) return;
    setSaveState('saving');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => writeDraft(draft), 450);
    return () => clearTimeout(saveTimer.current);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  // opening splash: logo fades in centered, then the overlay fades away.
  useEffect(() => {
    if (!intro) return;
    const t1 = setTimeout(() => setIntroLeaving(true), 1150);
    const t2 = setTimeout(() => setIntro(false), 1650);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  // keep engine test-mode in sync with the test page
  useEffect(() => {
    window.api.setTestMode(showTest);
    if (!showTest) setTestHit(null);
  }, [showTest]);

  // keyboard shortcuts
  useEffect(() => {
    const inField = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      // app-level shortcuts (work even while editing a field)
      if (mod && k === 'n' && !e.shiftKey) { e.preventDefault(); addSnippets(null, 1); return; }
      if (mod && k === 'n' && e.shiftKey) { e.preventDefault(); addGroup(); return; }
      if (mod && k === 'd') { e.preventDefault(); duplicateSnippet(); return; }
      if (mod && k === ',') { e.preventDefault(); setShowPrefs(true); return; }
      // Unified undo — works everywhere, including inside the text fields
      // (controlled inputs break the browser's own Ctrl+Z, so we handle it).
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
      // the rest must not interfere with normal text editing
      if (inField(e.target)) return;
      if (mod && k === 'c') {
        if (selectedSnippet) { e.preventDefault(); window.api.copyText(selectedSnippet.snippet.expansion); showToast('Snippet copied to clipboard'); }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (e.key === 'Backspace') return; // only Delete removes a snippet
        if (selectedSnippet) { e.preventDefault(); deleteSnippet(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const totalSnippets = groups.reduce((n, g) => n + (g.snippets ? g.snippets.length : 0), 0);

  return (
    <div className={`app theme-${theme}${resizing ? ' resizing' : ''}`}>
      {intro && (
        <div className={`intro-splash${introLeaving ? ' leaving' : ''}`}>
          <div className="intro-mark">
            <span className="intro-logo">»</span>
            <span className="intro-name">Snippy</span>
          </div>
        </div>
      )}
      <MenuBar menus={menus} />

      <header className="topbar">
        <div className="brand">
          <span className="logo">»</span>
          <span className="brand-name">Snippy</span>
        </div>
        <div className="top-actions">
          <button className="btn sm" onClick={() => setShowTest(true)}>Test your snippet</button>
          <Toggle on={!!settings.enabled} label={settings.enabled ? 'Expansion on' : 'Expansion off'}
                  onChange={() => setSetting({ enabled: !settings.enabled })} />
        </div>
      </header>

      {!injectionSupported && (
        <div className="banner warn">
          Keystroke injection isn’t available on this platform ({platform}); capture and the manager still work.
        </div>
      )}

      <div className="body">
        <aside className="sidebar" style={{ width: sidebarW }}>
          <div className="sidebar-head">
            <input className="search" placeholder="Search…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <button className="btn primary sm" title="New snippet" onClick={() => addSnippets(null, 1)}>+ Snippet</button>
          </div>
          <div
            className={`grouplist${draggingId ? ' dragging-active' : ''}`}
            onDragOver={(e) => { if (draggingId) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } }}
            onDrop={(e) => { if (!draggingId) return; e.preventDefault(); const id = e.dataTransfer.getData('text/plain') || draggingId; moveGroupTo(id, null, 'root'); setDraggingId(null); }}
          >
            {groups.length === 0 && <div className="empty">No groups yet. File ▸ New Group.</div>}
            {renderGroups(null, 0)}
            {draggingId && <div className="drop-root-hint">Drop here to move to the top level</div>}
          </div>
          <div className="sidebar-foot">
            <button className="linkbtn" onClick={addGroup}>+ New group</button>
            <span>{groups.length} group{groups.length === 1 ? '' : 's'} · {totalSnippets} snippet{totalSnippets === 1 ? '' : 's'}</span>
          </div>
        </aside>

        <div className={`resizer${resizing ? ' active' : ''}`} onMouseDown={startResize} title="Drag to resize the list" />

        <main className="editor">
          {!liveDraft && (
            <div className="placeholder">
              <p className="big">Pick a snippet, or create one.</p>
              <p className="dim">Type an abbreviation anywhere and it expands. Disable a group to free its abbreviations for another group.</p>
            </div>
          )}
          {liveDraft && (
            <div className="form">
              <div className="editor-crumbs">{selectedSnippet.group.name}{selectedSnippet.group.enabled === false ? ' · (group disabled)' : ''}</div>
              <div className="field">
                <label>Abbreviation</label>
                <input className="mono" value={liveDraft.abbreviation} placeholder=";sig"
                       spellCheck={false}
                       onChange={(e) => { recordEdit('abbreviation', e.target.value); setDraft({ ...liveDraft, abbreviation: e.target.value }); }} />
              </div>
              <div className="field">
                <label>Label <span className="dim">(optional)</span></label>
                <input value={liveDraft.label} placeholder="Signature" spellCheck={!!settings.spellcheck}
                       onChange={(e) => { recordEdit('label', e.target.value); setDraft({ ...liveDraft, label: e.target.value }); }} />
              </div>
              <div className="field grow">
                <label>Expansion</label>
                <textarea ref={expansionRef} value={liveDraft.expansion} placeholder="The text that replaces the abbreviation…"
                          spellCheck={!!settings.spellcheck}
                          onChange={(e) => { recordEdit('expansion', e.target.value); caretRef.current = { start: e.target.selectionStart, end: e.target.selectionEnd }; setDraft({ ...liveDraft, expansion: e.target.value }); }}
                          onSelect={(e) => { caretRef.current = { start: e.target.selectionStart, end: e.target.selectionEnd }; }} />
                <div className="macro-chips">
                  <span className="macro-chips-label">Insert macro:</span>
                  {['{date}', '{date +3d}', '{time}', '{datetime}', '{clipboard}', '{uuid}', '{counter}', '{cursor}', '{field:Name}', '{area:Notes}'].map((tok) => (
                    <button type="button" key={tok} className="macro-chip" title={`Insert ${tok} at the cursor`}
                            onMouseDown={(e) => e.preventDefault()} onClick={() => insertMacro(tok)}>{tok}</button>
                  ))}
                </div>
              </div>
              <div className="form-actions">
                <button className="btn danger" onClick={deleteSnippet}>Delete <span className="kbd">Del</span></button>
                <div className="spacer" />
                <span className="save-state">
                  {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved ✓' : 'Changes save automatically'}
                </span>
              </div>
            </div>
          )}
        </main>
      </div>

      {toast && <div className="toast">{toast}</div>}

      {showPrefs && (
        <Preferences settings={settings} platform={platform} version={version} onChange={setSetting} onClose={() => setShowPrefs(false)} />
      )}
      {showAbout && <About onClose={() => setShowAbout(false)} version={version} />}
      {showShortcuts && <Shortcuts onClose={() => setShowShortcuts(false)} />}
      {showTest && <TestPage hit={testHit} enabled={!!settings.enabled} onClose={() => setShowTest(false)} />}
      {showStats && <Stats stats={data.stats || {}} groups={groups} onClose={() => setShowStats(false)} />}
      {showMacros && <Macros onClose={() => setShowMacros(false)} />}
      {confirmGid && (() => {
        const g = groups.find((x) => x.id === confirmGid);
        const subCount = groups.filter((x) => x.parentId === confirmGid).length;
        return (
          <Modal title="Delete group?" onClose={() => setConfirmGid(null)}>
            <p>Are you sure you want to delete <strong>{g ? g.name : 'this group'}</strong>
               {subCount ? ` and its ${subCount} subfolder${subCount === 1 ? '' : 's'}` : ''}?</p>
            <p className="dim small">Its snippets{subCount ? ' and everything nested inside' : ''} will be removed too. You can undo with Ctrl+Z.</p>
            <div className="form-actions">
              <button className="btn" onClick={() => setConfirmGid(null)}>Cancel</button>
              <div className="spacer" />
              <button className="btn danger" onClick={() => { const id = confirmGid; setConfirmGid(null); doDeleteGroup(id); }}>Delete group</button>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}

function GroupBlock({ group, depth = 0, children, sortBy, filter, selectedId, draggingId, setDraggingId, onMoveGroupTo, onAddSubfolder, onSelect, onRename, onToggle, onDelete, onAdd, onPickGroup }) {
  const [collapsed, setCollapsed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(group.name);
  const [dropPos, setDropPos] = useState(null); // 'before' | 'after' | 'inside' while dragging over
  const headRef = useRef(null);
  useEffect(() => setName(group.name), [group.name]);

  const q = filter.toLowerCase();
  let snippets = sortSnippets(group.snippets || [], sortBy);
  if (q) snippets = snippets.filter((s) =>
    (s.abbreviation || '').toLowerCase().includes(q) ||
    (s.label || '').toLowerCase().includes(q) ||
    (s.expansion || '').toLowerCase().includes(q));

  const hasChildren = React.Children.count(children) > 0;

  // --- drag & drop reordering -------------------------------------------------
  function dropZone(e) {
    const el = headRef.current; if (!el) return 'inside';
    const r = el.getBoundingClientRect();
    const y = e.clientY;
    if (y < r.top + r.height * 0.30) return 'before';
    if (y <= r.bottom && y > r.bottom - r.height * 0.30) return 'after';
    return 'inside'; // middle of the header, or anywhere over the body → nest inside
  }
  function onDragStart(e) {
    e.stopPropagation();
    e.dataTransfer.setData('text/plain', group.id);
    e.dataTransfer.effectAllowed = 'move';
    setDraggingId && setDraggingId(group.id);
  }
  function onDragEnd() { setDraggingId && setDraggingId(null); setDropPos(null); }
  function onDragOver(e) {
    if (!draggingId || draggingId === group.id) return; // nothing dragging, or it's me
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    const p = dropZone(e);
    setDropPos((cur) => (cur === p ? cur : p));
  }
  function onDragLeave(e) {
    if (e.currentTarget.contains(e.relatedTarget)) return; // moving onto a child, not really leaving
    setDropPos(null);
  }
  function onDrop(e) {
    if (!draggingId) return;
    e.preventDefault(); e.stopPropagation();
    const id = e.dataTransfer.getData('text/plain') || draggingId;
    const p = dropZone(e);
    setDropPos(null);
    setDraggingId && setDraggingId(null);
    onMoveGroupTo && onMoveGroupTo(id, group.id, p);
  }

  const cls = `group ${group.enabled === false ? 'disabled' : ''} ${depth ? 'nested' : ''} ` +
    `${draggingId === group.id ? 'dragging' : ''} ${dropPos ? 'drop-' + dropPos : ''}`;

  return (
    <div className={cls} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="group-head" ref={headRef} onClick={onPickGroup}
           draggable={!editing} onDragStart={onDragStart} onDragEnd={onDragEnd}
           title="Drag to reorder or drop into another group">
        <button className="caret" onClick={(e) => { e.stopPropagation(); setCollapsed(!collapsed); }}>{collapsed ? '▸' : '▾'}</button>
        {editing ? (
          <input className="group-name-input" autoFocus value={name}
                 onChange={(e) => setName(e.target.value)}
                 onBlur={() => { setEditing(false); if (name.trim()) onRename(name.trim()); else setName(group.name); }}
                 onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setName(group.name); setEditing(false); } }}
                 onClick={(e) => e.stopPropagation()} />
        ) : (
          <span className="group-name" onDoubleClick={(e) => { e.stopPropagation(); setEditing(true); }} title="Double-click to rename">
            {depth > 0 && <span className="group-folder-ic" aria-hidden="true">📁 </span>}{group.name}
          </span>
        )}
        <span className="group-count">{(group.snippets || []).length}</span>
        <span className="group-tools">
          <button className="iconbtn" title="Add subfolder" onClick={(e) => { e.stopPropagation(); onAddSubfolder(); }}>📁</button>
          <button className="iconbtn" title="Add snippet" onClick={(e) => { e.stopPropagation(); onAdd(); }}>＋</button>
          <button className="iconbtn danger" title="Delete group" onClick={(e) => { e.stopPropagation(); onDelete(); }}>🗑</button>
        </span>
        <Toggle small on={group.enabled !== false} onChange={() => { onToggle(); }} stop />
      </div>
      {!collapsed && (
        <>
          <ul className="list">
            {snippets.length === 0 && <li className="empty small">No snippets</li>}
            {snippets.map((s) => (
              <li key={s.id} className={`row ${s.id === selectedId ? 'active' : ''}`} onClick={() => onSelect(s)}>
                <code className="abbr">{s.abbreviation || '—'}</code>
                <span className="label">{s.label || (s.expansion || '').slice(0, 40) || 'untitled'}</span>
              </li>
            ))}
          </ul>
          {hasChildren && <div className="subgroups">{children}</div>}
        </>
      )}
    </div>
  );
}

function updateMessage(u) {
  switch (u && u.status) {
    case 'checking': return 'Checking GitHub for a newer version…';
    case 'none': return 'You’re on the latest version. 🎉';
    case 'downloading': return `Downloading update${u.version ? ' v' + u.version : ''}… ${u.percent != null ? u.percent + '%' : ''}`;
    case 'downloaded': return `Update v${u.version} downloaded — restart to install it.`;
    case 'dev': return 'Updates only work in the installed app (not while running from source).';
    case 'error': return 'Update check failed: ' + (u.message || 'unknown error');
    default: return 'Snippy checks GitHub Releases and can update itself.';
  }
}

function Preferences({ settings, platform, version, onChange, onClose }) {
  const [apps, setApps] = useState([]);
  const [appsSupported, setAppsSupported] = useState(true);
  const [loadingApps, setLoadingApps] = useState(false);
  const [pick, setPick] = useState('');
  const [upd, setUpd] = useState({ status: 'idle' });
  const appList = settings.appList || [];
  const scope = settings.appScope || 'all';

  useEffect(() => {
    let off;
    (async () => { try { setUpd(await window.api.getUpdateState()); } catch {} })();
    off = window.api.onUpdateStatus((s) => setUpd(s));
    return () => { off && off(); };
  }, []);
  const checkUpdates = () => { setUpd({ status: 'checking' }); window.api.checkForUpdates(); };
  const updBusy = upd.status === 'checking' || upd.status === 'downloading';

  async function scan() {
    setLoadingApps(true);
    try { const r = await window.api.listApps(); setApps(r.apps || []); setAppsSupported(r.supported !== false); }
    finally { setLoadingApps(false); }
  }
  useEffect(() => { scan(); }, []);

  const addApp = (name) => { const n = (name || '').trim(); if (n && !appList.some((a) => a.toLowerCase() === n.toLowerCase())) onChange({ appList: [...appList, n] }); setPick(''); };
  const removeApp = (name) => onChange({ appList: appList.filter((a) => a !== name) });
  const available = apps.filter((a) => !appList.some((x) => x.toLowerCase() === a.toLowerCase()));

  return (
    <Modal title="Preferences" onClose={onClose} wide>
      <section className="pref-sec">
        <h3>Appearance</h3>
        <div className="seg">
          <button className={settings.theme !== 'light' ? 'on' : ''} onClick={() => onChange({ theme: 'dark' })}>Dark</button>
          <button className={settings.theme === 'light' ? 'on' : ''} onClick={() => onChange({ theme: 'light' })}>Light</button>
        </div>
      </section>

      <section className="pref-sec">
        <h3>Expansion</h3>
        <label className="pref-row">
          <span>Method</span>
          <select value={settings.method} onChange={(e) => onChange({ method: e.target.value })}>
            <option value="type">Type keystrokes</option>
            <option value="paste">Clipboard paste</option>
          </select>
        </label>
        <label className="pref-row">
          <span>Play a sound after expanding <small className="dim">(off by default)</small></span>
          <Toggle small on={!!settings.playSound} onChange={() => onChange({ playSound: !settings.playSound })} />
        </label>
        <label className="pref-row">
          <span>Smart case <small className="dim">(type <code>;Sig</code>→Capitalized, <code>;SIG</code>→UPPERCASE)</small></span>
          <Toggle small on={settings.smartCase !== false} onChange={() => onChange({ smartCase: settings.smartCase === false })} />
        </label>
      </section>

      <section className="pref-sec">
        <h3>Hotkeys</h3>
        <p className="dim small">Global shortcuts — work anywhere, even when Snippy is in the background.</p>
        <label className="pref-row"><span>Enable Snippy</span>
          <HotkeyInput value={settings.hotkeyEnable} onChange={(v) => onChange({ hotkeyEnable: v })} /></label>
        <label className="pref-row"><span>Disable Snippy</span>
          <HotkeyInput value={settings.hotkeyDisable} onChange={(v) => onChange({ hotkeyDisable: v })} /></label>
        <label className="pref-row"><span>Toggle on/off</span>
          <HotkeyInput value={settings.hotkeyToggle} onChange={(v) => onChange({ hotkeyToggle: v })} /></label>
        <label className="pref-row"><span>Quick search popup <small className="dim">(search &amp; insert anywhere)</small></span>
          <HotkeyInput value={settings.hotkeySearch} onChange={(v) => onChange({ hotkeySearch: v })} /></label>
      </section>

      <section className="pref-sec">
        <h3>Apps</h3>
        <p className="dim small">Choose where Snippy expands. “Only these” limits expansion to the listed apps; “Except these” disables it in them.</p>
        <div className="seg">
          <button className={scope === 'all' ? 'on' : ''} onClick={() => onChange({ appScope: 'all' })}>All apps</button>
          <button className={scope === 'only' ? 'on' : ''} onClick={() => onChange({ appScope: 'only' })}>Only these</button>
          <button className={scope === 'except' ? 'on' : ''} onClick={() => onChange({ appScope: 'except' })}>Except these</button>
        </div>
        {scope !== 'all' && (
          <div className="apps">
            <div className="apps-add">
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">{loadingApps ? 'Scanning running apps…' : (available.length ? 'Pick a running app…' : 'No other apps detected')}</option>
                {available.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
              <button className="btn sm" disabled={!pick} onClick={() => addApp(pick)}>Add</button>
              <button className="btn sm" onClick={scan} title="Rescan running apps">↻</button>
            </div>
            <div className="apps-manual">
              <input placeholder="…or type an .exe name" value={pick}
                     onChange={(e) => setPick(e.target.value)}
                     onKeyDown={(e) => { if (e.key === 'Enter') addApp(pick); }} />
            </div>
            {!appsSupported && <p className="dim small">App detection isn’t available on this platform yet — type the executable name manually.</p>}
            <div className="chips">
              {appList.length === 0 && <span className="dim small">No apps added yet.</span>}
              {appList.map((a) => (
                <span className="chip" key={a}>{a}<button onClick={() => removeApp(a)} title="Remove">✕</button></span>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="pref-sec">
        <h3>Spelling</h3>
        <label className="pref-row">
          <span>Check spelling in the editor <small className="dim">(English)</small></span>
          <Toggle small on={!!settings.spellcheck} onChange={() => onChange({ spellcheck: !settings.spellcheck })} />
        </label>
        <p className="dim small">Uses the built-in English dictionary (right-click a red-underlined word for suggestions).</p>
      </section>

      <section className="pref-sec">
        <h3>Startup</h3>
        <label className="pref-row">
          <span>Launch Snippy at login</span>
          <Toggle small on={!!settings.launchAtLogin} onChange={() => onChange({ launchAtLogin: !settings.launchAtLogin })} />
        </label>
        <label className="pref-row">
          <span>Start hidden in the tray <small className="dim">(when launched at login)</small></span>
          <Toggle small on={!!settings.startHidden} onChange={() => onChange({ startHidden: !settings.startHidden })} />
        </label>
      </section>

      <section className="pref-sec">
        <h3>Updates</h3>
        <div className="pref-row">
          <span>Current version <small className="dim">v{version || '—'}</small></span>
          <button className="btn sm" onClick={checkUpdates} disabled={updBusy}>
            {upd.status === 'checking' ? 'Checking…' : 'Check for updates'}
          </button>
        </div>
        <p className="dim small">{updateMessage(upd)}</p>
        {upd.status === 'downloaded' && (
          <button className="btn primary" onClick={() => window.api.installUpdate()}>Restart &amp; install v{upd.version}</button>
        )}
        <label className="pref-row">
          <span>Check for updates automatically on launch</span>
          <Toggle small on={settings.autoUpdate !== false} onChange={() => onChange({ autoUpdate: settings.autoUpdate === false })} />
        </label>
      </section>

      <section className="pref-sec">
        <h3>My Snippets</h3>
        <button className="btn folder-btn" onClick={() => window.api.revealData()}>
          <span className="folder-ic" aria-hidden="true">📁</span> Open snippets folder
        </button>
        <p className="dim small">Opens the folder where your snippets are stored. A shareable copy of everything is written automatically to <code>My Snippets.snippy</code> each time you add or edit a snippet — share that file, or copy it to another computer and import it (File ▸ Import). Automatic backups are kept in the <code>backups</code> subfolder.</p>
      </section>
    </Modal>
  );
}

function About({ onClose, version }) {
  return (
    <Modal title="About Snippy" onClose={onClose}>
      <div className="about">
        <div className="about-logo">»</div>
        <h2>Snippy</h2>
        <p className="dim">Version {version || '0.1.3'}</p>
        <p>
          Snippy is a <b>text expander</b>. You give short abbreviations (like <code>;sig</code>)
          their own longer text, and whenever you type that abbreviation in any app, Snippy
          instantly replaces it with the full text. Organize snippets into groups, enable or
          disable a group at any time, and carry your whole library between computers by
          exporting and importing a <code>.snippy</code> file.
        </p>
        <p className="dim small">Runs quietly in your system tray. Built with Electron + React.</p>
        <div className="about-footer">
          <div>Made by <b>KnightVoice</b></div>
          <div className="dim small">All rights reserved © 2026</div>
          <div className="dim small">Contact: knightvoicehs@gmail.com</div>
        </div>
      </div>
    </Modal>
  );
}

function Shortcuts({ onClose }) {
  const rows = [
    ['New snippet', 'Ctrl + N'],
    ['New group / folder', 'Ctrl + Shift + N'],
    ['Duplicate selected snippet', 'Ctrl + D'],
    ['Copy selected snippet', 'Ctrl + C'],
    ['Delete selected snippet', 'Delete'],
    ['Undo (text edits & deletes)', 'Ctrl + Z'],
    ['Open Preferences', 'Ctrl + ,']
  ];
  return (
    <Modal title="Keyboard Shortcuts" onClose={onClose}>
      <table className="shortcuts">
        <tbody>
          {rows.map(([label, keys]) => (
            <tr key={label}><td>{label}</td><td className="sc-keys"><span className="kbd">{keys}</span></td></tr>
          ))}
        </tbody>
      </table>
      <p className="dim small">Copy and Delete apply to the snippet selected in the list (not while you’re editing a text box). Global enable/disable/toggle and the <b>quick-search popup</b> hotkeys are set in Preferences ▸ Hotkeys and work in any app.</p>
    </Modal>
  );
}

function fmtDuration(mins) {
  if (mins < 1) return '< 1 min';
  const h = Math.floor(mins / 60), m = Math.round(mins % 60);
  if (h >= 1) return `${h}h ${m}m`;
  return `${m} min`;
}

function Stats({ stats, groups, onClose }) {
  const expansions = stats.expansions || 0;
  const charsSaved = stats.charsSaved || 0;
  // Rough estimate: an average typist does ~200 characters per minute.
  const minutesSaved = charsSaved / 200;
  const byId = stats.byId || {};

  const lookup = (id) => {
    for (const g of groups) { const s = (g.snippets || []).find((x) => x.id === id); if (s) return s; }
    return null;
  };
  const top = Object.entries(byId)
    .map(([id, n]) => ({ id, n, snip: lookup(id) }))
    .filter((x) => x.snip)
    .sort((a, b) => b.n - a.n)
    .slice(0, 8);

  return (
    <Modal title="Usage statistics" onClose={onClose} wide>
      <div className="stats-cards">
        <div className="stat-card"><div className="stat-num">{expansions.toLocaleString()}</div><div className="stat-lbl">Expansions</div></div>
        <div className="stat-card"><div className="stat-num">{charsSaved.toLocaleString()}</div><div className="stat-lbl">Characters saved</div></div>
        <div className="stat-card"><div className="stat-num">{fmtDuration(minutesSaved)}</div><div className="stat-lbl">Time saved (est.)</div></div>
      </div>
      <p className="dim small">Time saved assumes an average typing speed of ~200 characters per minute, counting the characters an expansion produced beyond the abbreviation you typed.</p>
      <h3 className="stats-h">Most used snippets</h3>
      {top.length === 0 ? (
        <p className="dim small">No expansions recorded yet — start typing your abbreviations and come back.</p>
      ) : (
        <table className="stats-table">
          <tbody>
            {top.map((x) => (
              <tr key={x.id}>
                <td><code className="abbr">{x.snip.abbreviation || '—'}</code></td>
                <td className="st-label">{x.snip.label || (x.snip.expansion || '').slice(0, 40) || 'untitled'}</td>
                <td className="st-count">{x.n}×</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

function Macros({ onClose }) {
  const sections = [
    {
      title: 'Date & time',
      rows: [
        ['{date}', 'Today’s date, e.g. 12/4/2026.'],
        ['{time}', 'The current time, e.g. 3:42:10 PM.'],
        ['{datetime}', 'Date and time together.'],
        ['{date +3d}', 'Date math — shift the date/time by an amount. Here, 3 days from now.'],
        ['{date -1mo}', 'One month ago. Units: s=seconds, m=minutes, h=hours, d=days, w=weeks, mo=months, y=years.'],
        ['{time +2h}', 'Two hours from now. Works on {date}, {time} and {datetime}.']
      ]
    },
    {
      title: 'Dynamic values',
      rows: [
        ['{clipboard}', 'Pastes whatever is currently on your clipboard into the expansion.'],
        ['{uuid}', 'A brand-new random ID (UUID) each time, e.g. for tickets or filenames.'],
        ['{counter}', 'A number that goes up by 1 each time you use this snippet. Every snippet keeps its own count (remembered between restarts); delete a snippet and a new one starts again at 1.']
      ]
    },
    {
      title: 'Cursor & fill-in',
      rows: [
        ['{cursor}', 'Where your typing cursor lands after the snippet is inserted — handy for jumping into the middle of a template.'],
        ['{field:Name}', 'Pops up a fill-in form: a single-line box labelled “Name”. The value you enter replaces the placeholder.'],
        ['{field:Name=Alex}', 'Same, but pre-filled with a default (“Alex”) you can keep or overwrite.'],
        ['{area:Notes}', 'A fill-in prompt with a larger, multi-line box — for longer answers.']
      ]
    }
  ];
  return (
    <Modal title="Macros & placeholders" onClose={onClose} wide>
      <p className="dim small">
        Type any of these inside a snippet’s <b>Expansion</b> and Snippy fills them in when the
        snippet fires. You can mix several in one snippet. Reuse the same <code>{'{field:Label}'}</code>
        {' '}twice and it only asks once.
      </p>
      {sections.map((sec) => (
        <div className="macro-sec" key={sec.title}>
          <h3 className="stats-h">{sec.title}</h3>
          <table className="macro-table">
            <tbody>
              {sec.rows.map(([code, desc]) => (
                <tr key={code}>
                  <td><code className="abbr">{code}</code></td>
                  <td className="mac-desc">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="dim small">
        <b>Smart case</b> (Preferences ▸ Expansion) also adapts a snippet to how you type its
        trigger: <code>;sig</code> stays as written, <code>;Sig</code> Capitalizes it, and
        {' '}<code>;SIG</code> makes it ALL CAPS.
      </p>
    </Modal>
  );
}

function TestPage({ hit, enabled, onClose }) {
  const recent = hit && (Date.now() - hit.at < 8000);
  return (
    <Modal title="Test your snippets" onClose={onClose} wide>
      <p className="dim small">
        This is a safe scratch pad. Type one of your abbreviations below and watch it expand —
        exactly like it will in any other app.
      </p>
      {!enabled && <div className="banner warn" style={{ borderRadius: 8, margin: '0 0 10px' }}>Expansion is currently off — turn it on (top right) to test.</div>}
      <textarea className="test-area" autoFocus spellCheck={false}
                placeholder="Try typing  ;sig  or  @@  here …" />
      {recent
        ? <div className="test-ok">✓ Nice! “{hit.abbreviation}” expanded perfectly — your snippets are working beautifully. 🎉</div>
        : <div className="test-hint">Waiting for an expansion… type one of your triggers above.</div>}
    </Modal>
  );
}
