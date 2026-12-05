import React, { useEffect, useRef, useState } from 'react';
import Icon from './icons.jsx';

// Frameless popup: the last 10 things you copied. Pick one and Snippy pastes
// it into the app you were in. History lives in memory only.
function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} h ago`;
}
function prettyKey(accel) {
  return String(accel || '').replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl').replace(/\+/g, ' + ');
}

export default function ClipboardHistory() {
  const [items, setItems] = useState([]);
  const [enabled, setEnabled] = useState(true);
  const [hotkey, setHotkey] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef(null);
  const rootRef = useRef(null);

  useEffect(() => {
    const off = window.api.onClipsShow((p) => {
      setItems(p.items || []);
      if (p.enabled != null) setEnabled(p.enabled);
      if (p.hotkey != null) setHotkey(p.hotkey);
      setActive(0);
      setTimeout(() => { if (rootRef.current) rootRef.current.focus(); }, 30);
    });
    return off;
  }, []);
  useEffect(() => { if (active >= items.length) setActive(Math.max(0, items.length - 1)); }, [items, active]);
  useEffect(() => {
    const el = listRef.current && listRef.current.children[active];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const paste = (it) => { if (it) window.api.pasteClip(it.id); };
  const remove = async (it) => { if (it) setItems(await window.api.removeClip(it.id)); };
  const clearAll = async () => setItems(await window.api.clearClips());

  function onKeyDown(e) {
    if (e.key === 'Escape') { e.preventDefault(); window.api.closeClips(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, items.length - 1)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); return; }
    if (e.key === 'Enter') { e.preventDefault(); paste(items[active]); return; }
    if (e.key === 'Delete') { e.preventDefault(); remove(items[active]); return; }
    // 1–9 and 0 paste that item straight away
    if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const i = e.key === '0' ? 9 : Number(e.key) - 1;
      if (items[i]) { e.preventDefault(); paste(items[i]); }
    }
  }

  return (
    <div className="popup-root clips theme-dark" ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown}>
      <div className="popup-head">
        <span className="popup-title"><Icon name="clipboard" size={15} stroke={2} /> Clipboard history</span>
        {items.length > 0 && <button className="btn ghost sm" onClick={clearAll} title="Forget everything in the list">Clear all</button>}
        <button className="iconbtn" onClick={() => window.api.closeClips()} aria-label="Close" title="Close (Esc)"><Icon name="x" /></button>
      </div>
      <ul className="clip-list" ref={listRef} role="listbox" aria-label="Copied items">
        {!enabled && <li className="search-empty">Clipboard history is switched off. Turn it on in Preferences ▸ General.</li>}
        {enabled && items.length === 0 && (
          <li className="search-empty">Nothing here yet. Copy some text or a picture and it shows up here. Your last 10 copies are kept until Snippy quits.</li>
        )}
        {items.map((it, i) => (
          <li key={it.id} role="option" aria-selected={i === active} className={`clip-row ${i === active ? 'active' : ''}`}
              onMouseEnter={() => setActive(i)} onClick={() => paste(it)}>
            <span className="clip-num">{i < 9 ? i + 1 : i === 9 ? 0 : ''}</span>
            {it.type === 'image' ? (
              <span className="clip-main">
                <img className="clip-thumb" src={it.thumb} alt="Copied picture" />
                <span className="clip-meta">Picture{it.size ? ` · ${it.size.width}×${it.size.height}` : ''} · {ago(it.at)}</span>
              </span>
            ) : (
              <span className="clip-main">
                <span className="clip-text">{it.text.length > 400 ? it.text.slice(0, 400) + '…' : it.text}</span>
                <span className="clip-meta">{it.text.length.toLocaleString()} characters · {ago(it.at)}</span>
              </span>
            )}
            <span className="clip-actions">
              {it.type === 'text' && (
                <button className="iconbtn" title="Make a snippet from this" aria-label="Make a snippet from this"
                        onClick={(e) => { e.stopPropagation(); window.api.clipToSnippet(it.id); }}><Icon name="plus" size={15} /></button>
              )}
              <button className="iconbtn" title="Remove from history (Delete)" aria-label="Remove from history"
                      onClick={(e) => { e.stopPropagation(); remove(it); }}><Icon name="trash" size={15} /></button>
            </span>
          </li>
        ))}
      </ul>
      <div className="search-foot">
        <span><span className="kbd">1</span>–<span className="kbd">0</span> or <span className="kbd">Enter</span> paste</span>
        <span><span className="kbd">Del</span> remove</span>
        <span><span className="kbd">Esc</span> close</span>
        {hotkey && <span className="clip-hk" title="Opens this list from any app">{prettyKey(hotkey).replace(/ /g, '')}</span>}
      </div>
    </div>
  );
}
