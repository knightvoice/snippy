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

// The physical key that was pressed, as Electron names it. Read from the key's
// position (e.code) rather than the character it typed, so Shift+1 is "1" not
// "!", Option+A on a Mac is "A" not "å", and other keyboard layouts work.
const CODE_NAMES = {
  Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
  Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`',
  NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec'
};
function keyName(e) {
  const c = e.code || '';
  let m;
  if ((m = /^Key([A-Z])$/.exec(c))) return m[1];
  if ((m = /^Digit([0-9])$/.exec(c))) return m[1];
  if ((m = /^Numpad([0-9])$/.exec(c))) return 'num' + m[1];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(c)) return c;
  if (CODE_NAMES[c]) return CODE_NAMES[c];
  const k = e.key || '';
  return k.length === 1 ? k.toUpperCase() : (CODE_NAMES[k] || k);
}

// Records a global-shortcut accelerator string (Electron format). `taken`:
// Snippy couldn't claim this shortcut (another app, or another Snippy hotkey,
// already uses it).
export function HotkeyInput({ value, onChange, taken }) {
  const [recording, setRecording] = useState(false);

  function onKeyDown(e) {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();
    const key = e.key;
    if (key === 'Escape') { setRecording(false); return; }
    const isMod = ['Control', 'Meta', 'Alt', 'Shift', 'AltGraph', 'OS'].includes(key);
    if (isMod) return; // wait for a real key
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('CommandOrControl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    const main = keyName(e);
    if (!main) return;
    const fKey = /^F\d+$/.test(main);
    // A shortcut needs Ctrl, Alt or Cmd. Shift alone isn't enough: Shift+A
    // would take every capital A away from every app. F-keys can use Shift.
    if (!(e.ctrlKey || e.metaKey || e.altKey) && !(fKey && e.shiftKey)) return;
    parts.push(main);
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
      {value && !recording && taken && (
        <span className="hotkey-taken" role="alert">
          <Icon name="alert" size={13} /> Already in use. Pick a different one.
        </span>
      )}
    </span>
  );
}
