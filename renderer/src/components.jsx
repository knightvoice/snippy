import React, { useState } from 'react';

export function Toggle({ on, label, onChange, small, stop }) {
  const handle = (e) => { if (stop) e.stopPropagation(); onChange && onChange(e); };
  return (
    <span className={`switch ${on ? 'on' : 'off'} ${small ? 'small' : ''}`} onClick={handle}>
      <span className="switch-track"><span className="switch-thumb" /></span>
      {label && <span className="switch-label">{label}</span>}
    </span>
  );
}

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="iconbtn" onClick={onClose} title="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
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

  return (
    <span className="hotkey">
      <button
        className={`hotkey-btn ${recording ? 'recording' : ''}`}
        onClick={() => setRecording(true)}
        onKeyDown={onKeyDown}
        onBlur={() => setRecording(false)}
      >{recording ? 'Press keys…' : (value || 'Not set')}</button>
      {value && !recording && (
        <button className="hotkey-clear" title="Clear" onClick={() => onChange('')}>✕</button>
      )}
    </span>
  );
}
