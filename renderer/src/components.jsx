import React, { useEffect, useRef, useState } from 'react';
import Icon from './icons.jsx';

// Accessible on/off switch (a real button, so it works from the keyboard).
export function Toggle({ on, label, onChange, small, stop, ariaLabel, disabled }) {
  const handle = (e) => { if (stop) e.stopPropagation(); onChange && onChange(e); };
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label ? undefined : ariaLabel} disabled={!!disabled}
            className={`switch ${on ? 'on' : 'off'} ${small ? 'small' : ''}`} onClick={handle}>
      <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
      {label && <span className="switch-label">{label}</span>}
    </button>
  );
}

// Dialog: focus moves in on open, Escape closes, focus returns to the opener.
export function Modal({ title, onClose, children, wide, size, bodyClass = '' }) {
  const ref = useRef(null);
  const titleId = useRef('dlg-' + Math.random().toString(36).slice(2, 8)).current;
  useEffect(() => {
    const opener = document.activeElement;
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) {
      const auto = el.querySelector('[autofocus], textarea, input');
      (auto || el).focus();
    }
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose && onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener && opener.focus) try { opener.focus(); } catch {}
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId}
           className={`modal ${wide ? 'wide' : ''} ${size || ''}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Close" title="Close (Esc)"><Icon name="x" /></button>
        </div>
        <div className={`modal-body ${bodyClass}`}>{children}</div>
      </div>
    </div>
  );
}

// Records a global-shortcut accelerator string (Electron format).
export function HotkeyInput({ value, onChange }) {
  const [recording, setRecording] = useState(false);

  function onKeyDown(e) {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();
    const key = e.key;
    if (key === 'Escape') { setRecording(false); return; }
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('CommandOrControl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    const isMod = ['Control', 'Meta', 'Alt', 'Shift'].includes(key);
    if (isMod) return; // wait for a real key
    let main = key.length === 1 ? key.toUpperCase() : key;
    const map = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' };
    if (map[main]) main = map[main];
    parts.push(main);
    if (parts.length < 2) return; // require at least one modifier
    onChange(parts.join('+'));
    setRecording(false);
  }

  const pretty = (v) => (v || '').replace('CommandOrControl', 'Ctrl').split('+').join(' + ');

  return (
    <span className="hotkey">
      <button
        type="button"
        className={`hotkey-btn ${recording ? 'recording' : ''} ${value ? '' : 'empty'}`}
        onClick={() => setRecording(true)}
        onKeyDown={onKeyDown}
        onBlur={() => setRecording(false)}
      >{recording ? 'Press a key combination…' : (value ? pretty(value) : 'Click to set')}</button>
      {value && !recording && (
        <button type="button" className="iconbtn" aria-label="Clear shortcut" title="Clear" onClick={() => onChange('')}><Icon name="x" size={14} /></button>
      )}
    </span>
  );
}
