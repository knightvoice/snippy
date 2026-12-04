import React, { useEffect, useRef, useState } from 'react';

export default function MenuBar({ menus }) {
  const [open, setOpen] = useState(null);
  const barRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (barRef.current && !barRef.current.contains(e.target)) setOpen(null); };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const names = Object.keys(menus);

  return (
    <div className="menubar" ref={barRef}>
      {names.map((name) => (
        <div key={name} className="menu-root">
          <button
            className={`menu-top ${open === name ? 'open' : ''}`}
            onClick={() => setOpen(open === name ? null : name)}
            onMouseEnter={() => { if (open) setOpen(name); }}
          >{name}</button>
          {open === name && (
            <div className="menu-drop">
              {menus[name].map((item, i) => {
                if (item.sep) return <div key={i} className="menu-sep" />;
                if (item.heading) return <div key={i} className="menu-heading">{item.heading}</div>;
                return (
                  <button
                    key={i}
                    className={`menu-item ${item.disabled ? 'disabled' : ''}`}
                    disabled={item.disabled}
                    onClick={() => { if (!item.disabled) { setOpen(null); item.onClick && item.onClick(); } }}
                  >
                    <span className="mi-check">{item.radio ? '●' : ''}</span>
                    <span className="mi-label">{item.label}</span>
                    {item.accel && <span className="mi-accel">{item.accel}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
