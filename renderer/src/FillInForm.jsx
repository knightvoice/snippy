import React, { useEffect, useRef, useState } from 'react';
import Icon from './icons.jsx';

// Frameless popup: collects {field:...} values, then main composes + injects
// the finished snippet into the app the user was typing in.
export default function FillInForm() {
  const [fields, setFields] = useState([]);
  const [label, setLabel] = useState('');
  const [values, setValues] = useState({});
  const firstRef = useRef(null);

  useEffect(() => {
    const off = window.api.onFillInShow((p) => {
      const f = p.fields || [];
      setFields(f);
      setLabel(p.label || '');
      const init = {};
      f.forEach((x) => { init[x.key] = x.type === 'toggle' ? !!x.def : (x.def || ''); });
      setValues(init);
      setTimeout(() => { const el = firstRef.current; if (el) { el.focus(); if (el.select && el.tagName !== 'SELECT') el.select(); } }, 30);
    });
    return off;
  }, []);

  function submit() { window.api.submitFillIn(values); }
  function cancel() { window.api.cancelFillIn(); }

  function onKeyDown(e) {
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    // Enter submits, except inside a multi-line textarea (Ctrl+Enter there).
    if (e.key === 'Enter') {
      const isArea = e.target.tagName === 'TEXTAREA';
      if (!isArea || e.ctrlKey || e.metaKey) { e.preventDefault(); submit(); }
    }
  }

  const set = (key, v) => setValues((prev) => ({ ...prev, [key]: v }));

  return (
    <div className="popup-root fillin theme-dark" onKeyDown={onKeyDown}>
      <div className="popup-head">
        <span className="popup-title">Fill in{label ? `: ${label}` : ''}</span>
        <button className="iconbtn" onClick={cancel} aria-label="Cancel" title="Cancel (Esc)"><Icon name="x" /></button>
      </div>
      <div className="popup-body">
        {fields.length === 0 && <p className="dim small">No fields.</p>}
        {fields.map((f, i) => f.type === 'toggle' ? (
          <label className="field field-check" key={f.key}>
            <input type="checkbox" id={'fi-' + i} ref={i === 0 ? firstRef : null} checked={!!values[f.key]}
                   onChange={(e) => set(f.key, e.target.checked)} />
            <span>{f.label}</span>
          </label>
        ) : (
          <div className="field" key={f.key}>
            <label htmlFor={'fi-' + i}>{f.label}</label>
            {f.type === 'choice' ? (
              <select id={'fi-' + i} ref={i === 0 ? firstRef : null} value={values[f.key] || ''}
                      onChange={(e) => set(f.key, e.target.value)}>
                {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : f.multiline ? (
              <textarea id={'fi-' + i} ref={i === 0 ? firstRef : null} rows={3} value={values[f.key] || ''}
                        onChange={(e) => set(f.key, e.target.value)} />
            ) : (
              <input id={'fi-' + i} ref={i === 0 ? firstRef : null} value={values[f.key] || ''}
                     onChange={(e) => set(f.key, e.target.value)} />
            )}
          </div>
        ))}
      </div>
      <div className="popup-foot">
        <span className="dim small"><span className="kbd">Enter</span> insert · <span className="kbd">Esc</span> cancel</span>
        <div className="spacer" />
        <button className="btn sm" onClick={cancel}>Cancel</button>
        <button className="btn primary sm" onClick={submit}>Insert</button>
      </div>
    </div>
  );
}
