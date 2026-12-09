import React, { useEffect, useRef, useState, useCallback } from 'react';
import MenuBar from './MenuBar.jsx';
import { Modal, HotkeyInput, Toggle } from './components.jsx';
import Icon, { LogoMark } from './icons.jsx';
import RichEditor from './RichEditor.jsx';
import { textToHtml, htmlToText, cleanHtml, findConflicts, conflictsFor, imageFilesFrom, readFileAsDataUrl } from './richtext.js';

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
  const [admin, setAdmin] = useState(null); // Windows: { supported, elevated, adminAccount, declined }
  const [hotkeyFailed, setHotkeyFailed] = useState([]); // hotkey settings another app (or another Snippy hotkey) already uses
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
  const [loaded, setLoaded] = useState(false);       // first data has arrived
  const [confirmGid, setConfirmGid] = useState(null); // group pending delete confirmation
  const [testHit, setTestHit] = useState(null);
  const [lastExpanded, setLastExpanded] = useState(null); // { id, groupId }
  const [saveState, setSaveState] = useState('idle'); // 'idle' | 'saving' | 'saved'
  const [draggingId, setDraggingId] = useState(null); // group being drag-reordered
  const [draggingSnip, setDraggingSnip] = useState(null); // { id, gid } snippet being dragged to another group
  const [preview, setPreview] = useState(null);       // live preview of the open snippet
  const [macroFocus, setMacroFocus] = useState(null); // section to scroll to in All macros
  const redoStack = useRef([]);
  const [redoCount, setRedoCount] = useState(0);
  const richRef = useRef(null);
  const skipNextRecord = useRef(false);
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
  const searchRef = useRef(null);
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
  const pendingDraft = useRef(null); // edits waiting for the auto-save timer

  const newFromTextRef = useRef(null);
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
      else if (s.status === 'none') showToast('You’re on the latest version');
      else if (s.status === 'error') showToast('Update check failed');
      else if (s.status === 'dev') showToast('Updates only work in the installed app');
    });
    // Clipboard history ▸ "Make a snippet from this"
    const offClip = window.api.onNewSnippetFromText && window.api.onNewSnippetFromText((t) => newFromTextRef.current && newFromTextRef.current(t));
    // Tray menu ▸ Preferences…
    const offPrefs = window.api.onOpenPreferences && window.api.onOpenPreferences(() => setShowPrefs(true));
    // Usage numbers after an expansion: only the stats change, the library stays as it is here.
    const offStats = window.api.onStatsChanged && window.api.onStatsChanged((stats) => setData((d) => ({ ...d, stats: stats || {} })));
    return () => { offData && offData(); offExp && offExp(); offUpd && offUpd(); offClip && offClip(); offPrefs && offPrefs(); offStats && offStats(); };
  }, []);

  // Once the first data has been drawn, tell the main process: the opening
  // animation (electron/introanim.js) then grows the logo into this window.
  useEffect(() => {
    if (!loaded || !window.api.appReady) return;
    let sent = false;
    const send = () => { if (!sent) { sent = true; window.api.appReady(); } };
    const raf = requestAnimationFrame(() => requestAnimationFrame(send));
    const timer = setTimeout(send, 300); // the window is still hidden, so frames may not come
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, [loaded]);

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
    if (d.admin) setAdmin(d.admin);
    if (Array.isArray(d.hotkeyFailed)) setHotkeyFailed(d.hotkeyFailed);
    setLoaded(true);
  }

  // Short notices go away after 2 s; longer ones (import results, errors) stay
  // up long enough to read, up to 9 s.
  function showToast(msg) {
    setToast(msg);
    clearTimeout(toastTimer.current);
    const ms = Math.min(9000, Math.max(2000, String(msg || '').length * 55));
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }

  // Persist: update local state and push to main.
  const commit = useCallback((next) => {
    dataRef.current = next; // so a save that runs before the next render builds on this
    setData(next);
    Promise.resolve(window.api.saveData(next)).then((r) => {
      if (!r) return;
      if (Array.isArray(r.hotkeyFailed)) {
        setHotkeyFailed((cur) => (cur.join() === r.hotkeyFailed.join() ? cur : r.hotkeyFailed));
      }
      if (r.ok === false) showToast(`Couldn’t save your changes to disk: ${r.error || 'unknown error'}`);
    }).catch((e) => showToast(`Couldn’t save your changes: ${(e && e.message) || 'unknown error'}`));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // --- unified undo ---------------------------------------------------------
  // One history for everything: a snapshot captures the whole document, the
  // selection, and the in-progress editor draft, taken *before* a change.
  const snapshot = () => ({ data: dataRef.current, sel: selRef.current, draft: draftRef.current });
  function pushUndo(keepRedo) {
    undoStack.current.push(snapshot());
    if (undoStack.current.length > 250) undoStack.current.shift();
    setUndoCount(undoStack.current.length);
    if (!keepRedo && redoStack.current.length) { redoStack.current = []; setRedoCount(0); } // a new change ends the redo trail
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
    if (liveDraft.format === 'rich') {
      skipNextRecord.current = true; // the editor's change event is part of this one step
      if (richRef.current) richRef.current.insertText(token);
      return;
    }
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
  // Open / fold a group in the sidebar. Remembered, but not an undo step.
  function setGroupCollapsed(gid, collapsed) {
    commit({ ...data, groups: groups.map((g) => (g.id === gid ? { ...g, collapsed } : g)) });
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
  // While searching, a group is shown only if it or something nested in it matches.
  function snippetMatches(s, q) {
    return (s.abbreviation || '').toLowerCase().includes(q) ||
      (s.label || '').toLowerCase().includes(q) ||
      (s.expansion || '').toLowerCase().includes(q);
  }
  function subtreeMatches(gid, q) {
    for (const id of groupDescendants(gid)) {
      const g = groups.find((x) => x.id === id);
      if (g && (g.snippets || []).some((s) => snippetMatches(s, q))) return true;
    }
    return false;
  }

  function renderGroups(parentId, depth) {
    const ids = new Set(groups.map((g) => g.id));
    const q = filter.trim().toLowerCase();
    const kids = groups.filter((g) => {
      const pid = (g.parentId && ids.has(g.parentId)) ? g.parentId : null;
      return pid === (parentId || null) && (!q || subtreeMatches(g.id, q));
    });
    return kids.map((g) => (
      <GroupBlock
        key={g.id} group={g} depth={depth} sortBy={settings.sortBy} filter={filter.trim()}
        isCurrent={!!selectedGroup && selectedGroup.id === g.id && !selectedSnippet}
        selectedId={sel.snippetId}
        draggingId={draggingId} setDraggingId={setDraggingId} onMoveGroupTo={moveGroupTo}
        draggingSnip={draggingSnip} setDraggingSnip={setDraggingSnip} onMoveSnippet={moveSnippet} conflicts={conflicts}
        onAddSubfolder={() => addGroup(g.id)}
        onSelect={(s) => selectSnippet(g.id, s)}
        onRename={(name) => renameGroup(g.id, name)}
        onToggle={() => toggleGroup(g.id)}
        onCollapse={(v) => setGroupCollapsed(g.id, v)}
        onDelete={() => deleteGroup(g.id)}
        onAdd={() => addSnippets(g.id, 1)}
        onPickGroup={() => setSel({ groupId: g.id, snippetId: sel.snippetId })}
      >
        {renderGroups(g.id, depth + 1)}
      </GroupBlock>
    ));
  }

  // --- snippet ops ---
  // New snippet pre-filled with copied text (from the clipboard history popup).
  newFromTextRef.current = (text) => {
    const targetId = (selectedGroup && selectedGroup.id) || (groups[0] && groups[0].id);
    if (!targetId) { showToast('Add a group first, then try again'); return; }
    recordDiscrete();
    const now = Date.now();
    const snip = { id: localId(), abbreviation: '', expansion: String(text || ''), label: '', createdAt: now, updatedAt: now };
    commit({ ...data, groups: groups.map((g) => (g.id === targetId ? { ...g, collapsed: false, snippets: [snip, ...g.snippets] } : g)) });
    setSel({ groupId: targetId, snippetId: snip.id });
    setDraft({ ...snip });
    showToast('Snippet created from your copy. Give it an abbreviation');
  };

  function addSnippets(gid, count = 1) {
    const targetId = gid || (selectedGroup && selectedGroup.id) || (groups[0] && groups[0].id);
    if (!targetId) { addGroup(); return; }
    recordDiscrete();
    const now = Date.now();
    const fresh = Array.from({ length: count }, () => ({
      id: localId(), abbreviation: '', expansion: '', label: '', createdAt: now, updatedAt: now
    }));
    const next = { ...data, groups: groups.map((g) => (g.id === targetId ? { ...g, collapsed: false, snippets: [...fresh, ...g.snippets] } : g)) };
    commit(next);
    setSel({ groupId: targetId, snippetId: fresh[0].id });
    setDraft({ ...fresh[0] });
    showToast(count > 1 ? `${count} snippets added` : 'Snippet added');
  }

  // Persist a draft into whichever group holds that snippet now (used by
  // auto-save). Works on the latest library, not the one from when the timer
  // was set, so a change made in the meantime (a group toggled, a snippet
  // added) is kept. A snippet deleted in the meantime is left deleted.
  function writeDraft(d) {
    if (!d) return;
    const cur = dataRef.current;
    const curGroups = cur.groups || [];
    const g = curGroups.find((x) => (x.snippets || []).some((s) => s.id === d.id));
    if (!g) return;
    const updated = { ...d, updatedAt: Date.now() };
    commit({ ...cur, groups: curGroups.map((x) => (x.id === g.id
      ? { ...x, snippets: x.snippets.map((s) => (s.id === updated.id ? updated : s)) } : x)) });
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

  // Move a snippet into another group (drag & drop, or the editor's Group menu).
  function moveSnippet(snipId, toGid) {
    const from = groups.find((g) => (g.snippets || []).some((s) => s.id === snipId));
    const to = groups.find((g) => g.id === toGid);
    if (!from || !to || from.id === to.id) return;
    // The moved snippet's unsaved edits are folded into the move itself. Edits
    // to a different open snippet keep their own pending save.
    if (draft && draft.id === snipId) { clearTimeout(saveTimer.current); pendingDraft.current = null; }
    recordDiscrete();
    let snip = from.snippets.find((s) => s.id === snipId);
    if (draft && draft.id === snipId) snip = { ...snip, ...draft, updatedAt: Date.now() };
    commit({ ...data, groups: groups.map((g) => {
      if (g.id === from.id) return { ...g, snippets: g.snippets.filter((s) => s.id !== snipId) };
      if (g.id === to.id) return { ...g, snippets: [...g.snippets, snip] };
      return g;
    }) });
    if (sel.snippetId === snipId) { setSel({ groupId: to.id, snippetId: snipId }); setDraft({ ...snip }); }
    showToast(`Moved to “${to.name}”`);
  }

  function undo() {
    const snap = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!snap) { showToast('Nothing to undo'); return; }
    redoStack.current.push(snapshot());
    setRedoCount(redoStack.current.length);
    restoreSnapshot(snap, 'Undone');
  }
  function redo() {
    const snap = redoStack.current.pop();
    setRedoCount(redoStack.current.length);
    if (!snap) { showToast('Nothing to redo'); return; }
    pushUndo(true);
    restoreSnapshot(snap, 'Redone');
  }
  function restoreSnapshot(snap, msg) {
    clearTimeout(saveTimer.current);
    pendingDraft.current = null;          // the restored state replaces unsaved edits
    lastEditAt.current = null; lastEditKey.current = null;
    // The snapshot's editor text may include edits that weren't auto-saved yet
    // when it was taken: store them too, so what Undo shows is what's saved.
    commit(withDraft(snap.data, snap.draft));
    setSel(snap.sel || { groupId: null, snippetId: null });
    setDraft(snap.draft || null);
    showToast(msg);
    // drop the caret at the end of the restored expansion
    requestAnimationFrame(() => {
      const el = expansionRef.current;
      if (el) { const n = el.value.length; try { el.focus(); el.setSelectionRange(n, n); } catch {} }
    });
  }

  // The library `d` with a draft's editor fields written into its snippet (only
  // if they differ, and only if that snippet still exists).
  function withDraft(d, dr) {
    if (!d || !dr) return d;
    const gs = d.groups || [];
    const g = gs.find((x) => (x.snippets || []).some((s) => s.id === dr.id));
    if (!g) return d;
    const s = g.snippets.find((x) => x.id === dr.id);
    if (dr.abbreviation === s.abbreviation && dr.expansion === s.expansion && dr.label === s.label
        && (dr.format || 'plain') === (s.format || 'plain') && (dr.html || '') === (s.html || '')) return d;
    const merged = { ...s, abbreviation: dr.abbreviation, expansion: dr.expansion, label: dr.label,
      format: dr.format, html: dr.html, updatedAt: Date.now() };
    return { ...d, groups: gs.map((x) => (x.id === g.id
      ? { ...x, snippets: x.snippets.map((y) => (y.id === s.id ? merged : y)) } : x)) };
  }

  // --- settings ---
  function setSetting(patch) { commit({ ...data, settings: { ...settings, ...patch } }); }

  function duplicateSnippet() {
    if (!selectedSnippet) return;
    recordDiscrete();
    const gid = selectedSnippet.group.id;
    const src = liveDraft || selectedSnippet.snippet; // include edits not auto-saved yet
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
    let r;
    try { r = await window.api.exportLibrary(); }
    catch (e) { showToast(`Export failed: ${(e && e.message) || 'unknown error'}`); return; }
    if (!r || r.canceled) return;
    if (r.error) { showToast(r.error); return; }
    showToast(`Exported ${r.count} snippets`);
  }
  async function doImport() {
    recordDiscrete(); // snapshot the pre-import library so Ctrl+Z can revert it
    let r;
    try { r = await window.api.importLibrary(); }
    catch (e) { r = { error: `Import failed: ${(e && e.message) || 'unknown error'}` }; }
    if (!r || r.canceled || r.error) {
      undoStack.current.pop(); setUndoCount(undoStack.current.length); // nothing changed
      if (r.error) showToast(r.error);
      return;
    }
    const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
    let msg = `Imported ${n(r.count, 'snippet', 'snippets')} into ${n(r.groups, 'group', 'groups')}`;
    if (r.files > 1) msg += ` from ${r.files} files`;
    if (r.errors && r.errors.length === 1) msg += `. Skipped ${r.errors[0].file}: ${r.errors[0].error}`;
    else if (r.errors && r.errors.length) msg += `. Skipped ${r.errors.length} files that couldn't be read: ${r.errors.map((e) => e.file).join(', ')}`;
    // Snippets that press keys ({enter}, {key:…}) can do a lot in other apps, so
    // point them out when they come from someone else's file.
    if (r.pressKeys) msg += `. ${r.pressKeys === 1 ? '1 of them presses' : r.pressKeys + ' of them press'} keys like {enter} or {key:…}: check ${r.pressKeys === 1 ? 'it' : 'them'} before use`;
    showToast(msg);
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
      { label: 'Redo', accel: 'Ctrl+Y', disabled: redoCount === 0, onClick: redo },
      { label: 'Duplicate snippet', accel: 'Ctrl+D', disabled: !selectedSnippet, onClick: duplicateSnippet },
      { label: 'Clipboard history…', accel: prettyAccel(settings.hotkeyClipboard), disabled: settings.clipHistory === false, onClick: () => window.api.openClips() },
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
    if (!draft || !selectedSnippet) { pendingDraft.current = null; return; }
    const s = selectedSnippet.snippet;
    if (draft.abbreviation === s.abbreviation && draft.expansion === s.expansion && draft.label === s.label
        && (draft.format || 'plain') === (s.format || 'plain') && (draft.html || '') === (s.html || '')) { pendingDraft.current = null; return; }
    setSaveState('saving');
    pendingDraft.current = draft;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const d = pendingDraft.current; pendingDraft.current = null;
      if (d) writeDraft(d);
    }, 450);
    return () => {
      clearTimeout(saveTimer.current);
      // Another snippet was opened (or this one closed) before the timer fired:
      // save the last edits now instead of dropping them.
      const d = pendingDraft.current;
      if (d && (!draftRef.current || draftRef.current.id !== d.id)) { pendingDraft.current = null; writeDraft(d); }
    };
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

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
      if (mod && k === 'f') { e.preventDefault(); if (searchRef.current) { searchRef.current.focus(); searchRef.current.select(); } return; }
      // Unified undo — works everywhere, including inside the text fields
      // (controlled inputs break the browser's own Ctrl+Z, so we handle it).
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
      if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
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
  const query = filter.trim();
  const hasResults = !query || groups.some((g) => (g.snippets || []).some((s) => snippetMatches(s, query.toLowerCase())));

  // "Parent / Child" path of the selected snippet's group, for the editor header.
  const crumbs = (() => {
    if (!selectedSnippet) return [];
    const out = []; const seen = new Set();
    let g = selectedSnippet.group;
    while (g && !seen.has(g.id)) { seen.add(g.id); out.unshift(g.name); g = groups.find((x) => x.id === g.parentId); }
    return out;
  })();
  const snippetTitle = liveDraft ? (liveDraft.label || liveDraft.abbreviation || 'Untitled snippet') : '';

  // Trigger clashes across the whole library (duplicates + triggers that fire
  // before a longer one can be finished).
  const conflicts = React.useMemo(() => findConflicts(groups), [groups]);
  const draftConflicts = liveDraft ? conflictsFor(liveDraft, groups) : [];
  const groupOff = (g) => { const seen = new Set(); while (g && !seen.has(g.id)) { if (g.enabled === false) return true; seen.add(g.id); g = groups.find((x) => x.id === g.parentId); } return false; };

  // Every group as an indented option list (for "move to group").
  const groupOptions = (() => {
    const out = []; const ids = new Set(groups.map((g) => g.id));
    const walk = (pid, depth) => groups.filter((g) => ((g.parentId && ids.has(g.parentId)) ? g.parentId : null) === pid)
      .forEach((g) => { out.push({ id: g.id, label: '\u00a0\u00a0\u00a0'.repeat(depth) + g.name }); walk(g.id, depth + 1); });
    walk(null, 0);
    return out;
  })();

  function setFormat(fmt) {
    if (!liveDraft || (liveDraft.format || 'plain') === fmt) return;
    recordDiscrete();
    if (fmt === 'rich') {
      setDraft({ ...liveDraft, format: 'rich', html: textToHtml(liveDraft.expansion || '') });
    } else {
      const hadImg = /<img/i.test(liveDraft.html || '');
      setDraft({ ...liveDraft, format: 'plain', html: '', expansion: htmlToText(liveDraft.html || '').replace(/\[image\]/g, '').trim() });
      showToast(hadImg ? 'Switched to plain text — formatting and images removed (Ctrl+Z to undo)' : 'Switched to plain text');
    }
  }

  // A picture pasted into a plain-text snippet: switch it to rich text and put
  // the picture where the cursor was, keeping the existing text around it.
  async function pasteImagesIntoPlain(files) {
    let urls = [];
    if (files.length) {
      for (const f of files) {
        if (f.size > 8 * 1024 * 1024) { showToast('That image is over 8 MB. Use a smaller one.'); return; }
        urls.push(await readFileAsDataUrl(f));
      }
    } else {
      const u = window.api.readClipboardImage ? await window.api.readClipboardImage() : null;
      if (u) urls = [u];
    }
    if (!urls.length) { showToast('There’s nothing on the clipboard to paste.'); return; }
    recordDiscrete();
    const cur = liveDraft.expansion || '';
    const c = caretRef.current || { start: cur.length, end: cur.length };
    const html = textToHtml(cur.slice(0, c.start)) + urls.map((u) => `<img src="${u}" alt="image">`).join('') + textToHtml(cur.slice(c.end));
    setDraft({ ...liveDraft, format: 'rich', html, expansion: htmlToText(html) });
    showToast('Switched to Rich text so the picture fits in');
  }

  function onRichChange(html) {
    if (skipNextRecord.current) skipNextRecord.current = false; else recordEdit('html', html);
    setDraft({ ...liveDraft, html, expansion: htmlToText(html) });
  }

  const showPreview = settings.showPreview !== false;
  const previewHtml = React.useMemo(() => (preview && preview.rich ? cleanHtml(preview.html) : ''), [preview]);
  const previewKey = liveDraft ? [liveDraft.id, liveDraft.format, liveDraft.expansion, liveDraft.html].join('\u0001') : '';
  useEffect(() => {
    if (!liveDraft || !showPreview || !window.api.previewSnippet) { setPreview(null); return; }
    const d = liveDraft;
    const t = setTimeout(async () => {
      try { setPreview(await window.api.previewSnippet({ id: d.id, abbreviation: d.abbreviation, format: d.format, expansion: d.expansion, html: d.html })); }
      catch { setPreview(null); }
    }, 160);
    return () => clearTimeout(t);
  }, [previewKey, showPreview, groups]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every snippet with a trigger, for the Macros dialog (only built while it's open).
  const allSnippets = [];
  if (showMacros) for (const g of groups) for (const s of (g.snippets || [])) if (s.abbreviation) allSnippets.push({ ...s, groupName: g.name });

  // Up / Down arrows walk through the snippet rows (and open each one).
  function onListKeyDown(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (!e.target.classList || !e.target.classList.contains('row')) return;
    const rows = Array.from(e.currentTarget.querySelectorAll('.row'));
    const next = rows[rows.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) { e.preventDefault(); next.focus(); next.click(); }
  }

  function copySelected() {
    if (!selectedSnippet) return;
    window.api.copyText((liveDraft && liveDraft.expansion) || selectedSnippet.snippet.expansion);
    showToast('Copied to clipboard');
  }

  return (
    <div className={`app theme-${theme}${resizing ? ' resizing' : ''}`}
         onClickCapture={(e) => { if (e.target.closest && e.target.closest('a[href]')) e.preventDefault(); }}
         onAuxClickCapture={(e) => { if (e.target.closest && e.target.closest('a[href]')) e.preventDefault(); }}>
      <header className="appbar">
        <div className="appbar-side">
          <div className="brand">
            <LogoMark size={22} />
            <span className="brand-name">Snippy</span>
          </div>
          <MenuBar menus={menus} />
        </div>
        <button className="coffee-btn" onClick={() => window.api.openCoffee()}
                title="Support Snippy on Buy Me a Coffee" aria-label="Buy me a coffee">
          <Icon name="coffee" size={15} stroke={2} />
          <span className="coffee-label">Buy me a coffee</span>
        </button>
        <div className="appbar-side end">
          <button className="btn ghost sm" onClick={() => setShowStats(true)} title="Usage statistics">
            <Icon name="chart" size={14} /> Usage statistics
          </button>
          <button className="btn ghost sm" onClick={() => setShowTest(true)}>
            <Icon name="play" size={13} /> Test snippets
          </button>
          <div className={`status-pill ${settings.enabled ? 'on' : 'off'}`}>
            <Toggle on={!!settings.enabled} label={settings.enabled ? 'Expansion on' : 'Expansion paused'}
                    onChange={() => setSetting({ enabled: !settings.enabled })} />
          </div>
        </div>
      </header>

      {!injectionSupported && (
        <div className="banner warn" role="status">
          <Icon name="alert" size={15} />
          Keystroke injection isn’t available on this platform ({platform}). You can still manage snippets.
        </div>
      )}

      <div className="body">
        <aside className="sidebar" style={{ width: sidebarW }} aria-label="Snippet library">
          <div className="sidebar-head">
            <div className="search-wrap">
              <Icon name="search" size={15} className="search-ic" />
              <input ref={searchRef} className="search" placeholder="Search  (Ctrl+F)" aria-label="Search snippets"
                     value={filter} spellCheck={false} onChange={(e) => setFilter(e.target.value)}
                     onKeyDown={(e) => { if (e.key === 'Escape' && filter) { e.stopPropagation(); setFilter(''); } }} />
              {filter && (
                <button className="iconbtn search-clear" aria-label="Clear search" title="Clear search"
                        onClick={() => { setFilter(''); searchRef.current && searchRef.current.focus(); }}>
                  <Icon name="x" size={14} />
                </button>
              )}
            </div>
            <button className="btn primary sm" title="New snippet (Ctrl+N)" onClick={() => addSnippets(null, 1)}>
              <Icon name="plus" size={14} stroke={2.25} /> New
            </button>
          </div>

          <div className="sidebar-section">
            <span>Groups</span>
            <button className="iconbtn" aria-label="New group" title="New group (Ctrl+Shift+N)" onClick={() => addGroup()}>
              <Icon name="folderPlus" size={15} />
            </button>
          </div>

          <div
            className={`grouplist${draggingId ? ' dragging-active' : ''}`}
            onKeyDown={onListKeyDown}
            onDragOver={(e) => { if (draggingId) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } }}
            onDrop={(e) => { if (!draggingId) return; e.preventDefault(); const id = e.dataTransfer.getData('text/plain') || draggingId; moveGroupTo(id, null, 'root'); setDraggingId(null); }}
          >
            {groups.length === 0 && (
              <div className="empty">
                <p>No groups yet.</p>
                <button className="btn sm" onClick={() => addGroup()}><Icon name="folderPlus" size={14} /> Create a group</button>
              </div>
            )}
            {query && !hasResults && <div className="empty">No snippets match “{query}”.</div>}
            {renderGroups(null, 0)}
            {draggingId && <div className="drop-root-hint">Drop here to move to the top level</div>}
          </div>

          <div className="sidebar-foot">
            {groups.length} group{groups.length === 1 ? '' : 's'} · {totalSnippets} snippet{totalSnippets === 1 ? '' : 's'}
          </div>
        </aside>

        <div className={`resizer${resizing ? ' active' : ''}`} onMouseDown={startResize}
             role="separator" aria-orientation="vertical" aria-label="Resize snippet list" title="Drag to resize" />

        <main className="editor">
          {!liveDraft && (
            <div className="placeholder">
              <div className="placeholder-ic"><Icon name="file" size={26} /></div>
              <h2>{totalSnippets ? 'Select a snippet to edit' : 'Create your first snippet'}</h2>
              <p className="dim">Give a short abbreviation some longer text. Type the abbreviation in any app and Snippy replaces it.</p>
              <div className="placeholder-actions">
                <button className="btn primary" onClick={() => addSnippets(null, 1)}><Icon name="plus" size={14} stroke={2.25} /> New snippet</button>
                <button className="btn" onClick={() => setShowTest(true)}><Icon name="play" size={13} /> Test snippets</button>
              </div>
              {selectedGroup && <p className="dim small">New snippets are added to <b>{selectedGroup.name}</b>.</p>}
              <div className="placeholder-keys">
                <span><span className="kbd">Ctrl N</span> New snippet</span>
                <span><span className="kbd">Ctrl F</span> Search</span>
                <span><span className="kbd">Ctrl ,</span> Preferences</span>
              </div>
            </div>
          )}
          {liveDraft && (
            <div className="form">
              <div className="editor-head">
                <div className="editor-title">
                  <div className="crumbs">
                    <Icon name="folder" size={13} />
                    <span>{crumbs.join('  /  ')}</span>
                    {selectedSnippet.group.enabled === false && <span className="tag">Group off</span>}
                  </div>
                  <h1 title={snippetTitle}>{snippetTitle}</h1>
                </div>
                <span className={`save-state ${saveState}`} aria-live="polite">
                  {saveState === 'saving' ? 'Saving…' : saveState === 'saved'
                    ? <><Icon name="check" size={13} stroke={2.25} /> Saved</> : 'Saved automatically'}
                </span>
                <div className="editor-tools">
                  <button className="btn ghost sm" onClick={copySelected} title="Copy expansion (Ctrl+C)"><Icon name="copy" size={14} /> Copy</button>
                  <button className="btn ghost sm" onClick={duplicateSnippet} title="Duplicate (Ctrl+D)"><Icon name="duplicate" size={14} /> Duplicate</button>
                  <button className="btn ghost sm danger" onClick={deleteSnippet} title="Delete (Del)"><Icon name="trash" size={14} /> Delete</button>
                </div>
              </div>

              <div className="field-row">
                <div className="field abbr-field">
                  <label htmlFor="f-abbr">Abbreviation</label>
                  <input id="f-abbr" className={`mono${draftConflicts.length ? ' warn' : ''}`} value={liveDraft.abbreviation} placeholder=";sig"
                         spellCheck={false} aria-invalid={draftConflicts.length ? 'true' : undefined} aria-describedby={draftConflicts.length ? 'abbr-conflict' : undefined}
                         onChange={(e) => { recordEdit('abbreviation', e.target.value); setDraft({ ...liveDraft, abbreviation: e.target.value }); }} />
                </div>
                <div className="field">
                  <label htmlFor="f-label">Label <span className="opt">optional</span></label>
                  <input id="f-label" value={liveDraft.label} placeholder="e.g. Email signature" spellCheck={!!settings.spellcheck}
                         onChange={(e) => { recordEdit('label', e.target.value); setDraft({ ...liveDraft, label: e.target.value }); }} />
                </div>
                <div className="field group-field">
                  <label htmlFor="f-group">Group</label>
                  <select id="f-group" value={selectedSnippet.group.id} onChange={(e) => moveSnippet(liveDraft.id, e.target.value)}>
                    {groupOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </div>
              </div>

              {draftConflicts.length > 0 && (
                <div className="conflict" id="abbr-conflict" role="alert">
                  <Icon name="alert" size={15} />
                  <div className="conflict-list">
                    {draftConflicts.slice(0, 4).map((c) => (
                      <div key={c.other.id + c.kind}>
                        {c.kind === 'same' && <>Same trigger as </>}
                        {c.kind === 'blockedBy' && <><code>{c.other.abbreviation}</code> fires before you can finish typing this one — </>}
                        {c.kind === 'blocks' && <>This fires before you can finish typing <code>{c.other.abbreviation}</code> — </>}
                        <button type="button" className="linkbtn" onClick={() => selectSnippet(c.group.id, c.other)}>
                          {c.other.label || c.other.abbreviation}
                        </button>
                        <span className="dim"> in {c.group.name}{groupOff(c.group) ? ' (group off)' : ''}</span>
                        {c.kind === 'same' && <span className="dim">. The one higher in the list wins.</span>}
                      </div>
                    ))}
                    {draftConflicts.length > 4 && <div className="dim">and {draftConflicts.length - 4} more</div>}
                  </div>
                </div>
              )}

              <div className="field grow">
                <div className="field-head">
                  <label htmlFor="f-exp">Expansion</label>
                  <div className="seg sm" role="radiogroup" aria-label="Text format">
                    <button type="button" role="radio" aria-checked={liveDraft.format !== 'rich'} className={liveDraft.format !== 'rich' ? 'on' : ''} onClick={() => setFormat('plain')}>Plain text</button>
                    <button type="button" role="radio" aria-checked={liveDraft.format === 'rich'} className={liveDraft.format === 'rich' ? 'on' : ''} onClick={() => setFormat('rich')}>Rich text</button>
                  </div>
                </div>
                <div className={`editor-box${liveDraft.format === 'rich' ? ' rich' : ''}`}>
                  <div className="macro-bar" role="toolbar" aria-label="Insert macro">
                    <span className="macro-bar-label">Insert</span>
                    {['{date}', '{time}', '{clipboard}', '{cursor}', '{field:Name}', '{area:Notes}', '{choice:Title=Mr|Ms}', '{random:yes|no|maybe}', '{tab}', '{enter}'].map((tok) => (
                      <button type="button" key={tok} className="macro-chip" title={`Insert ${tok} at the cursor`}
                              onMouseDown={(e) => e.preventDefault()} onClick={() => insertMacro(tok)}>{tok}</button>
                    ))}
                    <button type="button" className="macro-chip" title="Insert another snippet"
                            onMouseDown={(e) => e.preventDefault()} onClick={() => { setMacroFocus('reuse'); setShowMacros(true); }}>{'{snippet:…}'}</button>
                    <span className="spacer" />
                    <button type="button" className="linkbtn" onClick={() => { setMacroFocus(null); setShowMacros(true); }}>All macros</button>
                  </div>
                  {liveDraft.format === 'rich' ? (
                    <RichEditor key={liveDraft.id} ref={richRef} value={liveDraft.html || ''} onChange={onRichChange}
                                spellCheck={!!settings.spellcheck} onError={showToast}
                                placeholder="Formatted text, links, images and GIFs…" />
                  ) : (
                  <textarea id="f-exp" ref={expansionRef} value={liveDraft.expansion} placeholder="The text that replaces the abbreviation…"
                            spellCheck={!!settings.spellcheck}
                            onChange={(e) => { recordEdit('expansion', e.target.value); caretRef.current = { start: e.target.selectionStart, end: e.target.selectionEnd }; setDraft({ ...liveDraft, expansion: e.target.value }); }}
                            onSelect={(e) => { caretRef.current = { start: e.target.selectionStart, end: e.target.selectionEnd }; }}
                            onPaste={(e) => {
                              const files = imageFilesFrom(e.clipboardData);
                              const hasText = !!e.clipboardData.getData('text/plain');
                              if (!files.length && hasText) return; // ordinary text paste
                              e.preventDefault();
                              caretRef.current = { start: e.target.selectionStart, end: e.target.selectionEnd };
                              pasteImagesIntoPlain(files);
                            }}
                            onDrop={(e) => {
                              const files = imageFilesFrom(e.dataTransfer);
                              if (!files.length) return;
                              e.preventDefault();
                              pasteImagesIntoPlain(files);
                            }} />
                  )}
                </div>
                <div className="editor-foot">
                  <span>{(liveDraft.expansion || '').length.toLocaleString()} character{(liveDraft.expansion || '').length === 1 ? '' : 's'}</span>
                  {liveDraft.format === 'rich' && <span>Rich text is pasted with formatting. GIFs stay animated only in apps that support them.</span>}
                  <span className="spacer" />
                  <button type="button" className="linkbtn" onClick={() => setSetting({ showPreview: !showPreview })}>
                    {showPreview ? 'Hide preview' : 'Show preview'}
                  </button>
                </div>
              </div>

              {showPreview && (
                <section className="preview" aria-label="Preview">
                  <div className="preview-head">
                    <Icon name="eye" size={14} /> Preview
                    <span className="dim">· what you’ll get when it expands{/\{(field|area):/i.test(liveDraft.format === 'rich' ? liveDraft.html || '' : liveDraft.expansion || '') ? ' (fill-ins show their default)' : ''}</span>
                  </div>
                  <div className="preview-body">
                    {!preview ? <span className="dim">…</span>
                      : preview.error ? <span className="dim">Preview unavailable.</span>
                      : preview.rich ? <div className="preview-rich" dangerouslySetInnerHTML={{ __html: previewHtml }} />
                      : !preview.text ? <span className="dim">Nothing yet — type the expansion above.</span>
                      : preview.cursorAt >= 0
                        ? <div className="preview-text">{preview.text.slice(0, preview.cursorAt)}<span className="pv-caret" title="{cursor} lands here" />{preview.text.slice(preview.cursorAt)}</div>
                        : <div className="preview-text">{withKeyBadges(preview.text)}</div>}
                  </div>
                </section>
              )}
            </div>
          )}
        </main>
      </div>

      <div className="toast-region" role="status" aria-live="polite">
        {toast && <div className="toast">{toast}</div>}
      </div>

      {showPrefs && (
        <Preferences settings={settings} platform={platform} admin={admin} version={version} groups={groups} stats={data.stats || {}} hotkeyFailed={hotkeyFailed}
                     conflictCount={conflicts.size} onOpenStats={() => { setShowPrefs(false); setShowStats(true); }}
                     onChange={setSetting} onClose={() => setShowPrefs(false)} />
      )}
      {showAbout && <About onClose={() => setShowAbout(false)} version={version} />}
      {showShortcuts && <Shortcuts onClose={() => setShowShortcuts(false)} />}
      {showTest && <TestPage hit={testHit} enabled={!!settings.enabled} onClose={() => setShowTest(false)} />}
      {showStats && <Stats stats={data.stats || {}} groups={groups} onClose={() => setShowStats(false)} />}
      {showMacros && (
        <Macros onClose={() => setShowMacros(false)} focus={macroFocus}
                snippets={allSnippets.filter((x) => !liveDraft || x.id !== liveDraft.id)}
                target={liveDraft ? snippetTitle : null}
                onInsert={liveDraft ? (tok) => { insertMacro(tok); setShowMacros(false); } : null} />
      )}
      {confirmGid && (() => {
        const g = groups.find((x) => x.id === confirmGid);
        const subCount = groupDescendants(confirmGid).size - 1;
        return (
          <Modal title="Delete group?" size="sm" onClose={() => setConfirmGid(null)}>
            <p>Delete <strong>{g ? g.name : 'this group'}</strong>
               {subCount ? ` and its ${subCount} subfolder${subCount === 1 ? '' : 's'}` : ''}?</p>
            <p className="dim small">Its snippets{subCount ? ' and everything nested inside' : ''} are removed too. You can undo with Ctrl+Z.</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setConfirmGid(null)}>Cancel</button>
              <button className="btn danger-solid" onClick={() => { const id = confirmGid; setConfirmGid(null); doDeleteGroup(id); }}>Delete group</button>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}

function GroupBlock({ group, depth = 0, children, sortBy, filter, isCurrent, selectedId, draggingId, setDraggingId, onMoveGroupTo, draggingSnip, setDraggingSnip, onMoveSnippet, conflicts, onAddSubfolder, onSelect, onRename, onToggle, onCollapse, onDelete, onAdd, onPickGroup }) {
  const collapsed = !!group.collapsed;
  const setCollapsed = (v) => onCollapse && onCollapse(v);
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
  const open = !collapsed || !!q; // searching always shows the hits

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
    if (draggingSnip) { // a snippet is being dragged: the whole group is one drop target
      e.stopPropagation();
      if (draggingSnip.gid === group.id) { setDropPos(null); return; } // already here
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      setDropPos('inside');
      return;
    }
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
    if (draggingSnip) {
      e.preventDefault(); e.stopPropagation();
      setDropPos(null);
      const s = draggingSnip; setDraggingSnip(null);
      if (s.gid !== group.id) onMoveSnippet(s.id, group.id);
      return;
    }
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
      <div className={`group-head${isCurrent ? ' current' : ''}`} ref={headRef} onClick={onPickGroup}
           draggable={!editing} onDragStart={onDragStart} onDragEnd={onDragEnd}
           title="Drag to reorder, or drop onto another group to nest it">
        <button className="caret" aria-expanded={open} aria-label={open ? `Collapse ${group.name}` : `Expand ${group.name}`}
                onClick={(e) => { e.stopPropagation(); setCollapsed(!collapsed); }}>
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={15} stroke={2.4} />
        </button>
        <Icon name="folder" size={16} stroke={2.1} className="group-ic" />
        {editing ? (
          <input className="group-name-input" autoFocus value={name} aria-label="Group name"
                 onChange={(e) => setName(e.target.value)}
                 onBlur={() => { setEditing(false); if (name.trim()) onRename(name.trim()); else setName(group.name); }}
                 onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { e.stopPropagation(); setName(group.name); setEditing(false); } }}
                 onClick={(e) => e.stopPropagation()} />
        ) : (
          <span className="group-name" onDoubleClick={(e) => { e.stopPropagation(); setEditing(true); }} title="Double-click to rename">
            {group.name}
          </span>
        )}
        <span className="group-count" aria-label={`${(group.snippets || []).length} snippets`}>{(group.snippets || []).length}</span>
        <span className="group-tools">
          <button className="iconbtn" aria-label={`Add snippet to ${group.name}`} title="Add snippet" onClick={(e) => { e.stopPropagation(); onAdd(); }}><Icon name="plus" size={16} stroke={2.4} /></button>
          <button className="iconbtn" aria-label={`Add subfolder to ${group.name}`} title="Add subfolder" onClick={(e) => { e.stopPropagation(); onAddSubfolder(); }}><Icon name="folderPlus" size={16} stroke={2.2} /></button>
          <button className="iconbtn danger" aria-label={`Delete ${group.name}`} title="Delete group" onClick={(e) => { e.stopPropagation(); onDelete(); }}><Icon name="trash" size={16} stroke={2.2} /></button>
        </span>
        <Toggle small on={group.enabled !== false} ariaLabel={`${group.name} enabled`} onChange={() => { onToggle(); }} stop />
      </div>
      {open && (
        <>
          <ul className="list">
            {!q && snippets.length === 0 && !hasChildren && (
              <li className="empty small">No snippets yet · <button className="linkbtn" onClick={onAdd}>Add one</button></li>
            )}
            {snippets.map((s) => (
              <li key={s.id}>
                <button type="button" className={`row ${s.id === selectedId ? 'active' : ''}${draggingSnip && draggingSnip.id === s.id ? ' dragging' : ''}`}
                        aria-current={s.id === selectedId ? 'true' : undefined} onClick={() => onSelect(s)}
                        draggable title="Drag onto another group to move it"
                        onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', 'snippet:' + s.id); e.dataTransfer.effectAllowed = 'move'; setDraggingSnip({ id: s.id, gid: group.id }); }}
                        onDragEnd={() => setDraggingSnip(null)}>
                  <code className="abbr">{s.abbreviation || '—'}</code>
                  <span className="label">{s.label || (s.expansion || '').slice(0, 40) || 'Untitled'}</span>
                  {s.format === 'rich' && <span className="row-badge" title="Rich text">Aa</span>}
                  {conflicts && conflicts.has(s.id) && conflicts.get(s.id).some((c) => c.kind !== 'blocks') && (
                    <span className="row-warn" title="Trigger conflict — open to see details" aria-label="Trigger conflict"><Icon name="alert" size={14} stroke={2.1} /></span>
                  )}
                </button>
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
    case 'none': return 'You’re on the latest version.';
    case 'downloading': return `Downloading update${u.version ? ' v' + u.version : ''}… ${u.percent != null ? u.percent + '%' : ''}`;
    case 'downloaded': return `Update v${u.version} downloaded — restart to install it.`;
    case 'dev': return 'Updates only work in the installed app (not while running from source).';
    case 'error': return 'Update check failed: ' + (u.message || 'unknown error');
    default: return 'Snippy checks GitHub Releases and can update itself.';
  }
}

function PrefRow({ title, hint, children, as = 'div' }) {
  const Tag = as;
  return (
    <Tag className="pref-row">
      <span className="pref-text">
        <span className="pref-title">{title}</span>
        {hint && <span className="pref-hint">{hint}</span>}
      </span>
      <span className="pref-control">{children}</span>
    </Tag>
  );
}

const PREF_TABS = ['General', 'Expansion', 'Hotkeys', 'Apps', 'Updates', 'Data', 'Your Snippy'];
// Tab icon + its tint (a CSS colour variable defined in styles.css).
const PREF_ICON = {
  General: ['settings', 'slate'], Expansion: ['zap', 'amber'], Hotkeys: ['keyboard', 'violet'],
  Apps: ['grid', 'sky'], Updates: ['refresh', 'green'], Data: ['database', 'rose'], 'Your Snippy': ['sparkles', 'teal']
};

function Preferences({ settings, platform, admin, version, groups = [], stats = {}, hotkeyFailed = [], conflictCount = 0, onOpenStats, onChange, onClose }) {
  const [tab, setTab] = useState('General');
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

  // Windows: Run as administrator. Saving the setting is immediate; Snippy then
  // offers to restart. If Windows' permission prompt is refused it switches off.
  const [adminBusy, setAdminBusy] = useState(false);
  const showAdmin = platform === 'win32' && !!(admin && admin.supported);
  async function toggleAdmin() {
    if (adminBusy) return;
    const on = !settings.runAsAdmin;
    onChange({ runAsAdmin: on });
    setAdminBusy(true);
    try {
      const r = await window.api.setRunAsAdmin(on);
      if (r && r.declined) onChange({ runAsAdmin: false });
    } catch {} finally { setAdminBusy(false); }
  }
  let adminState = '';
  if (admin) {
    if (!admin.adminAccount) adminState = ' This needs a Windows account with administrator rights.';
    else if (admin.elevated && settings.runAsAdmin) adminState = ' Snippy is running as administrator now.';
    else if (admin.elevated) adminState = ' Snippy keeps administrator rights until it restarts.';
    else if (settings.runAsAdmin && admin.declined) adminState = ' Windows didn’t give permission when Snippy started, so it’s running normally.';
    else if (settings.runAsAdmin) adminState = ' Takes effect the next time Snippy starts.';
  }

  async function scan() {
    setLoadingApps(true);
    try { const r = await window.api.listApps(); setApps(r.apps || []); setAppsSupported(r.supported !== false); }
    finally { setLoadingApps(false); }
  }
  useEffect(() => { scan(); }, []);

  const addApp = (name) => { const n = (name || '').trim(); if (n && !appList.some((a) => a.toLowerCase() === n.toLowerCase())) onChange({ appList: [...appList, n] }); setPick(''); };
  const removeApp = (name) => onChange({ appList: appList.filter((a) => a !== name) });
  const available = apps.filter((a) => !appList.some((x) => x.toLowerCase() === a.toLowerCase()));

  function onTabKey(e) {
    const i = PREF_TABS.indexOf(tab);
    let n = null;
    if (e.key === 'ArrowDown') n = PREF_TABS[(i + 1) % PREF_TABS.length];
    if (e.key === 'ArrowUp') n = PREF_TABS[(i - 1 + PREF_TABS.length) % PREF_TABS.length];
    if (!n) return;
    e.preventDefault(); setTab(n);
    const el = e.currentTarget.querySelector(`[data-tab="${n}"]`); if (el) el.focus();
  }

  return (
    <Modal title="Preferences" onClose={onClose} size="prefs" bodyClass="prefs-body">
      <div className="prefs-nav" role="tablist" aria-orientation="vertical" onKeyDown={onTabKey}>
        {PREF_TABS.map((t) => (
          <button key={t} type="button" role="tab" data-tab={t} aria-selected={tab === t} tabIndex={tab === t ? 0 : -1}
                  className={`prefs-tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
            <span className={`prefs-ic tint-${PREF_ICON[t][1]}`} aria-hidden="true"><Icon name={PREF_ICON[t][0]} size={14} stroke={2} /></span>{t}
          </button>
        ))}
      </div>

      <div className="prefs-panel" role="tabpanel" aria-label={tab}>
        {tab === 'Your Snippy' && (
          <YourSnippy version={version} groups={groups} stats={stats} conflictCount={conflictCount} upd={upd}
                      onUpdates={() => setTab('Updates')} onOpenStats={onOpenStats} />
        )}

        {tab === 'General' && (
          <>
            <section className="pref-sec">
              <h3>Appearance</h3>
              <PrefRow title="Theme">
                <div className="seg" role="radiogroup" aria-label="Theme">
                  <button role="radio" aria-checked={settings.theme !== 'light'} className={settings.theme !== 'light' ? 'on' : ''} onClick={() => onChange({ theme: 'dark' })}>Dark</button>
                  <button role="radio" aria-checked={settings.theme === 'light'} className={settings.theme === 'light' ? 'on' : ''} onClick={() => onChange({ theme: 'light' })}>Light</button>
                </div>
              </PrefRow>
            </section>
            <section className="pref-sec">
              <h3>Startup</h3>
              <PrefRow as="label" title="Launch Snippy at login">
                <Toggle small on={!!settings.launchAtLogin} onChange={() => onChange({ launchAtLogin: !settings.launchAtLogin })} />
              </PrefRow>
              <PrefRow as="label" title="Start hidden in the tray" hint="Applies when Snippy launches at login.">
                <Toggle small on={!!settings.startHidden} onChange={() => onChange({ startHidden: !settings.startHidden })} />
              </PrefRow>
              {showAdmin && (
                <PrefRow as="label" title="Run as administrator"
                         hint={'Lets Snippy expand in apps that run as administrator. Windows asks for permission each time Snippy starts, '
                           + 'and you can’t drag files or pictures from other apps into Snippy’s editor while it’s on.' + adminState}>
                  <Toggle small on={!!settings.runAsAdmin} onChange={toggleAdmin}
                          disabled={adminBusy || (!admin.adminAccount && !settings.runAsAdmin)} />
                </PrefRow>
              )}
            </section>
            <section className="pref-sec">
              <h3>Clipboard history</h3>
              <PrefRow as="label" title="Remember my last 10 copies"
                       hint={<>Text and pictures, kept in memory only and forgotten when Snippy quits. Copies from password managers are skipped. Open it with {settings.hotkeyClipboard ? <span className="kbd">{prettyAccel(settings.hotkeyClipboard)}</span> : 'a hotkey (Preferences ▸ Hotkeys)'}.</>}>
                <Toggle small on={settings.clipHistory !== false} onChange={() => onChange({ clipHistory: settings.clipHistory === false })} />
              </PrefRow>
            </section>
            <section className="pref-sec">
              <h3>Editor</h3>
              <PrefRow as="label" title="Check spelling" hint="English dictionary. Right-click an underlined word for suggestions.">
                <Toggle small on={!!settings.spellcheck} onChange={() => onChange({ spellcheck: !settings.spellcheck })} />
              </PrefRow>
            </section>
          </>
        )}

        {tab === 'Expansion' && (
          <section className="pref-sec">
            <h3>Expansion</h3>
            <PrefRow title="Insert method" hint="Clipboard paste is faster for long snippets.">
              <select value={settings.method} aria-label="Insert method" onChange={(e) => onChange({ method: e.target.value })}>
                <option value="type">Type keystrokes</option>
                <option value="paste">Clipboard paste</option>
              </select>
            </PrefRow>
            <PrefRow as="label" title="Smart case" hint={<>Type <code>;Sig</code> for Capitalized, <code>;SIG</code> for UPPERCASE.</>}>
              <Toggle small on={settings.smartCase !== false} onChange={() => onChange({ smartCase: settings.smartCase === false })} />
            </PrefRow>
            <PrefRow as="label" title="Play a sound after expanding">
              <Toggle small on={!!settings.playSound} onChange={() => onChange({ playSound: !settings.playSound })} />
            </PrefRow>
          </section>
        )}

        {tab === 'Hotkeys' && (
          <section className="pref-sec">
            <h3>Global hotkeys</h3>
            <p className="pref-intro">These work in any app, even while Snippy is in the background.</p>
            <PrefRow title="Clipboard history" hint="Your last 10 copies: pick one to paste it.">
              <HotkeyInput value={settings.hotkeyClipboard} taken={hotkeyFailed.includes('hotkeyClipboard')} onChange={(v) => onChange({ hotkeyClipboard: v })} />
            </PrefRow>
            <PrefRow title="Quick search" hint="Search your library and insert a snippet anywhere.">
              <HotkeyInput value={settings.hotkeySearch} taken={hotkeyFailed.includes('hotkeySearch')} onChange={(v) => onChange({ hotkeySearch: v })} />
            </PrefRow>
            <PrefRow title="Toggle expansion on / off">
              <HotkeyInput value={settings.hotkeyToggle} taken={hotkeyFailed.includes('hotkeyToggle')} onChange={(v) => onChange({ hotkeyToggle: v })} />
            </PrefRow>
            <PrefRow title="Turn expansion on">
              <HotkeyInput value={settings.hotkeyEnable} taken={hotkeyFailed.includes('hotkeyEnable')} onChange={(v) => onChange({ hotkeyEnable: v })} />
            </PrefRow>
            <PrefRow title="Turn expansion off">
              <HotkeyInput value={settings.hotkeyDisable} taken={hotkeyFailed.includes('hotkeyDisable')} onChange={(v) => onChange({ hotkeyDisable: v })} />
            </PrefRow>
          </section>
        )}

        {tab === 'Apps' && (
          <section className="pref-sec">
            <h3>Where Snippy expands</h3>
            <p className="pref-intro">“Only these” limits expansion to the listed apps. “All except” turns it off in them.</p>
            <div className="seg" role="radiogroup" aria-label="App scope">
              <button role="radio" aria-checked={scope === 'all'} className={scope === 'all' ? 'on' : ''} onClick={() => onChange({ appScope: 'all' })}>All apps</button>
              <button role="radio" aria-checked={scope === 'only'} className={scope === 'only' ? 'on' : ''} onClick={() => onChange({ appScope: 'only' })}>Only these</button>
              <button role="radio" aria-checked={scope === 'except'} className={scope === 'except' ? 'on' : ''} onClick={() => onChange({ appScope: 'except' })}>All except</button>
            </div>
            {scope !== 'all' && (
              <div className="apps">
                <div className="apps-add">
                  <select value={pick} aria-label="Running apps" onChange={(e) => setPick(e.target.value)}>
                    <option value="">{loadingApps ? 'Scanning running apps…' : (available.length ? 'Pick a running app…' : 'No other apps detected')}</option>
                    {available.map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                  <button className="btn sm" onClick={scan} aria-label="Rescan running apps" title="Rescan running apps"><Icon name="refresh" size={14} /></button>
                </div>
                <div className="apps-add">
                  <input placeholder="…or type an .exe name" value={pick} aria-label="App executable name"
                         onChange={(e) => setPick(e.target.value)}
                         onKeyDown={(e) => { if (e.key === 'Enter') addApp(pick); }} />
                  <button className="btn primary sm" disabled={!pick} onClick={() => addApp(pick)}>Add</button>
                </div>
                {!appsSupported && <p className="pref-intro">App detection isn’t available on this platform yet. Type the executable name instead.</p>}
                <div className="chips">
                  {appList.length === 0 && <span className="dim small">No apps added yet.</span>}
                  {appList.map((a) => (
                    <span className="chip" key={a}>{a}<button onClick={() => removeApp(a)} aria-label={`Remove ${a}`} title="Remove"><Icon name="x" size={12} /></button></span>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {tab === 'Updates' && (
          <section className="pref-sec">
            <h3>Updates</h3>
            <PrefRow title={`Snippy v${version || '—'}`} hint={updateMessage(upd)}>
              <button className="btn sm" onClick={checkUpdates} disabled={updBusy}>
                <Icon name="refresh" size={14} /> {upd.status === 'checking' ? 'Checking…' : 'Check now'}
              </button>
            </PrefRow>
            {upd.status === 'downloaded' && (
              <div className="pref-callout">
                <span>Version {upd.version} is ready to install.</span>
                <button className="btn primary sm" onClick={() => window.api.installUpdate()}>Restart &amp; install</button>
              </div>
            )}
            <PrefRow as="label" title="Check for updates on launch">
              <Toggle small on={settings.autoUpdate !== false} onChange={() => onChange({ autoUpdate: settings.autoUpdate === false })} />
            </PrefRow>
          </section>
        )}

        {tab === 'Data' && (
          <section className="pref-sec">
            <h3>Your snippets</h3>
            <PrefRow title="Snippets folder" hint="Where your library and automatic backups are stored.">
              <button className="btn sm" onClick={() => window.api.revealData()}><Icon name="folderOpen" size={14} /> Open folder</button>
            </PrefRow>
            <p className="pref-intro">
              Every change also writes a shareable copy to <code>My Snippets.snippy</code>. Copy that file to another
              computer and use File ▸ Import. Older versions are kept in the <code>backups</code> subfolder.
            </p>
          </section>
        )}
      </div>
    </Modal>
  );
}

// Overview of the user's library for Preferences ▸ Your Snippy.
function libraryInfo(groups) {
  const all = [];
  for (const g of groups) for (const s of (g.snippets || [])) all.push({ s, g });
  const top = groups.filter((g) => !g.parentId);
  const has = (re) => all.filter(({ s }) => re.test(s.format === 'rich' ? (s.html || '') : (s.expansion || ''))).length;
  const created = all.map(({ s }) => s.createdAt).filter(Boolean);
  return {
    snippets: all.length,
    groups: top.length,
    subfolders: groups.length - top.length,
    groupsOff: groups.filter((g) => g.enabled === false).length,
    rich: all.filter(({ s }) => s.format === 'rich').length,
    pictures: all.filter(({ s }) => s.format === 'rich' && /<img/i.test(s.html || '')).length,
    forms: has(/\{(field|area):/i),
    nested: has(/\{snippet:/i),
    empty: all.filter(({ s }) => !s.abbreviation).length,
    since: created.length ? Math.min(...created) : null
  };
}

function YourSnippy({ version, groups, stats, conflictCount, upd, onUpdates, onOpenStats }) {
  const info = libraryInfo(groups);
  const expansions = stats.expansions || 0;
  const charsSaved = stats.charsSaved || 0;
  const Tile = ({ n, label }) => (
    <div className="stat-card"><div className="stat-num">{Number(n).toLocaleString()}</div><div className="stat-lbl">{label}</div></div>
  );
  const Row = ({ label, value, warn }) => (
    <tr><td>{label}</td><td className={`lib-val${warn ? ' warn' : ''}`}>{value}</td></tr>
  );
  return (
    <>
      <section className="pref-sec">
        <div className="ys-head">
          <LogoMark size={40} />
          <div>
            <h3 className="ys-title">Snippy v{version || '—'}</h3>
            <p className="dim small">{updateMessage(upd)}</p>
          </div>
          <button className="btn sm" onClick={onUpdates}><Icon name="refresh" size={14} /> Updates</button>
        </div>
      </section>

      <section className="pref-sec">
        <h3 className="ys-h"><Icon name="library" size={14} stroke={2} /> Your library</h3>
        <div className="stats-cards">
          <Tile n={info.snippets} label={info.snippets === 1 ? 'Snippet' : 'Snippets'} />
          <Tile n={info.groups} label={info.groups === 1 ? 'Group' : 'Groups'} />
          <Tile n={info.subfolders} label={info.subfolders === 1 ? 'Subfolder' : 'Subfolders'} />
        </div>
        <table className="lib-table">
          <tbody>
            <Row label="Rich text snippets" value={info.rich} />
            <Row label="Snippets with pictures or GIFs" value={info.pictures} />
            <Row label="Snippets with fill-in forms" value={info.forms} />
            <Row label="Snippets that use other snippets" value={info.nested} />
            <Row label="Groups switched off" value={info.groupsOff} />
            <Row label="Snippets with trigger conflicts" value={conflictCount} warn={conflictCount > 0} />
            {info.empty > 0 && <Row label="Snippets without an abbreviation" value={info.empty} warn />}
            {info.since && <Row label="First snippet created" value={new Date(info.since).toLocaleDateString()} />}
          </tbody>
        </table>
      </section>

      <section className="pref-sec">
        <h3 className="ys-h"><Icon name="chart" size={14} stroke={2} /> Usage</h3>
        <table className="lib-table">
          <tbody>
            <Row label="Expansions" value={expansions.toLocaleString()} />
            <Row label="Characters saved" value={charsSaved.toLocaleString()} />
            <Row label="Time saved (est.)" value={fmtDuration(charsSaved / 200)} />
          </tbody>
        </table>
        {onOpenStats && (
          <button className="btn sm ys-more" onClick={onOpenStats}><Icon name="chart" size={14} /> Open usage statistics</button>
        )}
      </section>
    </>
  );
}

function About({ onClose, version }) {
  return (
    <Modal title="About Snippy" onClose={onClose} size="sm">
      <div className="about">
        <LogoMark size={52} />
        <h2>Snippy</h2>
        <p className="dim small">Version {version || '0.1.11'}</p>
        <p>
          Snippy is a text expander. Give short abbreviations (like <code>;sig</code>) their own
          longer text, and whenever you type one in any app, Snippy replaces it with the full text.
          Organize snippets into groups, switch groups on and off, and move your library between
          computers with a <code>.snippy</code> file.
        </p>
        <p className="dim small">Runs in your system tray. Built with Electron and React.</p>
        <div className="about-footer">
          <div>Made by <b>KnightVoice</b></div>
          <div className="dim small">All rights reserved © 2026</div>
          <div className="dim small">Contact: knightvoicehs@gmail.com</div>
        </div>
      </div>
    </Modal>
  );
}


function prettyAccel(a) {
  return a ? String(a).replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl') : '';
}

function Shortcuts({ onClose }) {
  const rows = [
    ['New snippet', 'Ctrl + N'],
    ['New group / folder', 'Ctrl + Shift + N'],
    ['Duplicate selected snippet', 'Ctrl + D'],
    ['Copy selected snippet', 'Ctrl + C'],
    ['Delete selected snippet', 'Delete'],
    ['Undo (text edits & deletes)', 'Ctrl + Z'],
    ['Redo', 'Ctrl + Y'],
    ['Search snippets', 'Ctrl + F'],
    ['Move between snippets', '↑ / ↓'],
    ['Open Preferences', 'Ctrl + ,'],
    ['Clipboard history (anywhere)', 'Ctrl + Alt + V (change in Preferences ▸ Hotkeys)']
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
      <p className="dim small" style={{ marginTop: 14 }}>Copy and Delete apply to the snippet selected in the list (not while you’re editing a text box). Global enable/disable/toggle and the <b>quick-search popup</b> hotkeys are set in Preferences ▸ Hotkeys and work in any app.</p>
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

// Live preview: show key macros as small badges ("⇥ Tab", "⏎ Enter") so you
// can see exactly what an automation snippet will press.
const KEY_BADGE = { tab: '⇥ Tab', enter: '⏎ Enter', esc: 'Esc', escape: 'Esc', up: '↑', down: '↓', left: '←', right: '→',
  home: 'Home', end: 'End', backspace: '⌫ Backspace', delete: 'Del', pageup: 'PgUp', pagedown: 'PgDn' };
const ACTION_SPLIT = /(\{(?:tab|enter|esc|escape|up|down|left|right|home|end|backspace|delete|pageup|pagedown)(?:\*\d+)?\}|\{key:[^}]+\}|\{wait:\d+\})/gi;
function withKeyBadges(text) {
  const parts = String(text || '').split(ACTION_SPLIT);
  if (parts.length === 1) return text;
  return parts.map((p, i) => {
    if (i % 2 === 0) return p;
    const m = /^\{(?:key:)?([^}*]+?)(?:\*(\d+))?\}$/i.exec(p);
    let label;
    if (/^\{wait:/i.test(p)) label = '⏱ ' + (parseInt(p.slice(6), 10) / 1000).toLocaleString() + ' s';
    else if (m) label = (KEY_BADGE[m[1].toLowerCase()] || m[1].split('+').map((k) => k.charAt(0).toUpperCase() + k.slice(1)).join(' + ')) + (m[2] ? ' ×' + m[2] : '');
    else label = p;
    return <span key={i} className="pv-key" title={p}>{label}</span>;
  });
}

function Macros({ onClose, onInsert, target, snippets = [], focus }) {
  const reuseRef = useRef(null);
  useEffect(() => { if (focus === 'reuse' && reuseRef.current) reuseRef.current.scrollIntoView({ block: 'start' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
        ['{random:yes|no|maybe}', 'Picks one of the options at random each time the snippet fires. Separate options with |, or put each in quotes: {random:"yes" "no" "of course"}.'],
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
        ['{area:Notes}', 'A fill-in prompt with a larger, multi-line box — for longer answers.'],
        ['{choice:Title=Mr|Mrs|Ms}', 'A dropdown in the fill-in form, labelled “Title”, with the options separated by |. The first option is picked by default. Leave out the label for a quick one: {choice:Yes|No}.'],
        ['{toggle:Add phone}Call me on 555 0100{/toggle}', 'A checkbox in the fill-in form. Tick it and the text between the tags is included; leave it unticked and it’s left out. Add =on to tick it by default: {toggle:Add phone=on}.']
      ]
    },
    {
      title: 'Keys & automation',
      note: 'Plain-text snippets only. Snippy types the text and presses the keys in order, so one snippet can fill out a whole form.',
      rows: [
        ['{tab}', 'Presses Tab: jumps to the next box in a form.'],
        ['{enter}', 'Presses Enter: submits a form or sends a message.'],
        ['{tab*3}', 'Add *number to press a key several times in a row. Works on every key below.'],
        ['{up} {down} {left} {right}', 'Arrow keys, e.g. to pick from a dropdown on a web page.'],
        ['{esc} {home} {end} {backspace} {delete}', 'Other single keys: Esc, Home, End, Backspace, Delete (also {pageup}, {pagedown}).'],
        ['{key:ctrl+s}', 'Any key or shortcut: ctrl, shift, alt, win (cmd on a Mac) plus a letter, number, F1–F12 or key name, joined with +.'],
        ['{wait:500}', 'Pauses for that many milliseconds (1000 = 1 second, up to 10 seconds), e.g. while a page loads.']
      ]
    },
    {
      title: 'Reuse',
      rows: [
        ['{snippet:;sig}', 'Inserts another snippet by its abbreviation — e.g. your signature at the end of every email template. Its macros and fill-ins work too, and it can come from a group that’s switched off. Swap ;sig for the abbreviation of the snippet you want.']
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
      {onInsert
        ? <div className="macro-callout"><Icon name="plus" size={14} stroke={2.4} /><span>Click any macro to insert it at the cursor in <b>{target}</b>.</span></div>
        : <div className="macro-callout muted">Open a snippet first to insert macros from this list.</div>}
      {sections.map((sec) => (
        <div className="macro-sec" key={sec.title} ref={sec.title === 'Reuse' ? reuseRef : undefined}>
          <h3 className="stats-h">{sec.title}</h3>
          {sec.note && <p className="dim small macro-note">{sec.note}</p>}
          <table className="macro-table">
            <tbody>
              {sec.rows.map(([code, desc]) => (
                <tr key={code} className={onInsert ? 'insertable' : ''} onClick={onInsert ? () => onInsert(code.split(' ')[0]) : undefined}>
                  <td>
                    {onInsert
                      ? <button type="button" className="macro-chip" title={`Insert ${code} at the cursor`}
                                onClick={(e) => { e.stopPropagation(); onInsert(code.split(' ')[0]); }}>{code}</button>
                      : <code className="abbr">{code}</code>}
                  </td>
                  <td className="mac-desc">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="dim small">
        <code>{'{cursor}'}</code> and the key macros work in plain-text snippets only (in a snippet that presses keys, <code>{'{cursor}'}</code> is ignored). <b>Smart case</b> (Preferences ▸ Expansion) also adapts a snippet to how you type its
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
      {!enabled && <div className="banner warn inline"><Icon name="alert" size={15} /> Expansion is paused. Turn it on in the top-right corner to test.</div>}
      <textarea className="test-area" autoFocus spellCheck={false}
                placeholder="Type one of your abbreviations here…" />
      {recent
        ? <div className="test-ok"><Icon name="checkCircle" size={16} /> “{hit.abbreviation}” expanded. Your snippets are working.</div>
        : <div className="test-hint">Waiting for an expansion… type one of your triggers above.</div>}
    </Modal>
  );
}
