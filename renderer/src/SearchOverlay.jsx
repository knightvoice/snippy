import React, { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './icons.jsx';

// Frameless spotlight-style popup: search the whole library and insert a
// snippet into the app the user was in when they pressed the hotkey.
export default function SearchOverlay() {
  const [groups, setGroups] = useState([]);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    const off = window.api.onSearchShow((p) => {
      setGroups(p.groups || []);
      setQ('');
      setActive(0);
      setTimeout(() => { if (inputRef.current) inputRef.current.focus(); }, 30);
    });
    return off;
  }, []);

  const all = useMemo(() => {
    const out = [];
    for (const g of groups) for (const s of (g.snippets || [])) out.push({ ...s, groupName: g.name });
    return out;
  }, [groups]);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    const list = !query ? all : all.filter((s) =>
      (s.abbreviation || '').toLowerCase().includes(query) ||
      (s.label || '').toLowerCase().includes(query) ||
      (s.expansion || '').toLowerCase().includes(query));
    return list.slice(0, 50);
  }, [q, all]);

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => {
    const el = listRef.current && listRef.current.children[active];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function choose(s) { if (s) window.api.insertSnippet(s.id); }

  function onKeyDown(e) {
    if (e.key === 'Escape') { e.preventDefault(); window.api.closeSearch(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); return; }
    if (e.key === 'Enter') { e.preventDefault(); choose(results[active]); return; }
  }

  return (
    <div className="popup-root search theme-dark" onKeyDown={onKeyDown}>
      <div className="search-top">
        <Icon name="search" size={18} className="search-ic" />
        <input ref={inputRef} className="search-input" placeholder="Search by abbreviation, label or text"
               aria-label="Search snippets" value={q} onChange={(e) => setQ(e.target.value)} spellCheck={false} />
      </div>
      <ul className="search-list" ref={listRef} role="listbox" aria-label="Snippets">
        {results.length === 0 && <li className="search-empty">No matching snippets.</li>}
        {results.map((s, i) => (
          <li key={s.id} role="option" aria-selected={i === active} className={`search-row ${i === active ? 'active' : ''}`}
              onMouseEnter={() => setActive(i)} onClick={() => choose(s)}>
            <code className="abbr">{s.abbreviation || '—'}</code>
            <span className="s-main">
              <span className="s-label">{s.label || (s.expansion || '').slice(0, 50) || 'Untitled'}</span>
              <span className="s-preview">{(s.expansion || '').replace(/\s+/g, ' ').slice(0, 80)}</span>
            </span>
            <span className="s-group">{s.groupName}</span>
          </li>
        ))}
      </ul>
      <div className="search-foot">
        <span><span className="kbd">↑</span><span className="kbd">↓</span> move</span>
        <span><span className="kbd">Enter</span> insert</span>
        <span><span className="kbd">Esc</span> close</span>
      </div>
    </div>
  );
}
