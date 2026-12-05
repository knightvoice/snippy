import React, { useEffect, useRef, useState } from 'react';
import Icon from './icons.jsx';

export default function MenuBar({ menus }) {
  const [open, setOpen] = useState(null);
  const barRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (barRef.current && !barRef.current.contains(e.target)) setOpen(null); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(null); } };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey, true); };
  }, [open]);

  const names = Object.keys(menus);

  return (
    <nav className="menubar" ref={barRef} aria-label="Main menu">
      {names.map((name) => (
        <div key={name} className="menu-root">
          <button
            type="button"
            className={`menu-top ${open === name ? 'open' : ''}`}
            aria-haspopup="menu" aria-expanded={open === name}
            onClick={() => setOpen(open === name ? null : name)}
            onMouseEnter={() => { if (open) setOpen(name); }}
          >{name}</button>
          {open === name && (
            <div className="menu-drop" role="menu">
              {menus[name].map((item, i) => {
                if (item.sep) return <div key={i} className="menu-sep" role="separator" />;
                if (item.heading) return <div key={i} className="menu-heading">{item.heading}</div>;
                return (
                  <button
                    key={i}
                    type="button"
                    role={item.radio !== undefined ? 'menuitemradio' : 'menuitem'}
                    aria-checked={item.radio !== undefined ? !!item.radio : undefined}
                    className={`menu-item ${item.disabled ? 'disabled' : ''}`}
                    disabled={item.disabled}
                    onClick={() => { if (!item.disabled) { setOpen(null); item.onClick && item.onClick(); } }}
                  >
                    <span className="mi-check">{item.radio ? <Icon name="check" size={14} stroke={2.25} /> : null}</span>
                    <span className="mi-label">{item.label}</span>
                    {item.accel && <span className="mi-accel">{item.accel}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}
