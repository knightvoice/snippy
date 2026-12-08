import { useEffect, useRef, useState } from 'react';

// Opening splash. The logo tile rises in and its two chevrons glide into place,
// then a trigger is typed and expands into the name, the same way Snippy works
// everywhere else. It starts only once the window is on screen (Snippy can
// start hidden in the tray) and the app behind it has loaded and drawn, so the
// animation never competes with that first heavy render. A click or any key
// skips it.
const TRIGGER = ';sn';
const NAME = 'Snippy';
const FADE_MS = 420;       // splash fading into the app
const READY_WAIT_MS = 1200; // start anyway if the app takes longer than this

export default function IntroSplash({ ready, onLeave, onDone }) {
  const [started, setStarted] = useState(false);
  const [typed, setTyped] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const cb = useRef({ onLeave, onDone });
  cb.current = { onLeave, onDone };
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const api = useRef({ skip: () => {}, readyNow: () => {} });

  useEffect(() => {
    let timers = [];
    let raf = 0;
    let left = false;
    let begun = false;
    const at = (ms, fn) => { timers.push(setTimeout(fn, ms)); };
    const clear = () => { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); };
    const leave = () => {
      if (left) return;
      left = true;
      clear();
      setLeaving(true);
      if (cb.current.onLeave) cb.current.onLeave();
      at(FADE_MS, () => { if (cb.current.onDone) cb.current.onDone(); });
    };
    const run = () => {
      if (begun || left) return;
      begun = true;
      clear();
      setStarted(true);
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) { setExpanded(true); at(700, leave); return; }
      [...TRIGGER].forEach((_, i) => at(640 + i * 80, () => setTyped(TRIGGER.slice(0, i + 1))));
      at(960, () => setExpanded(true));
      at(1650, leave);
    };
    // Begin two frames after everything is ready, so the app's first paint is
    // already on screen and the animation gets every frame to itself.
    const startSoon = () => {
      if (begun || left) return;
      raf = requestAnimationFrame(() => { raf = requestAnimationFrame(run); });
    };
    const visible = () => document.visibilityState === 'visible';
    const tryStart = () => {
      if (!visible()) return;
      if (readyRef.current) startSoon();
      else at(READY_WAIT_MS, startSoon);
    };
    api.current = { skip: leave, readyNow: () => { if (visible()) startSoon(); } };

    const onVisible = () => { if (visible()) { document.removeEventListener('visibilitychange', onVisible); tryStart(); } };
    if (visible()) tryStart();
    else document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('keydown', leave, true);
    return () => {
      clear();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('keydown', leave, true);
    };
  }, []);

  // The app finished loading after the splash mounted.
  useEffect(() => { if (ready) api.current.readyNow(); }, [ready]);

  const cls = ['intro-splash', started && 'play', expanded && 'expanded', leaving && 'leaving'].filter(Boolean).join(' ');
  return (
    <div className={cls} aria-hidden="true" onPointerDown={() => api.current.skip()}>
      <div className="intro-mark">
        <span className="intro-tile">
          <span className="intro-chevs">
            <Chevron className="c1" d="m6 17 5-5-5-5" />
            <Chevron className="c2" d="m13 17 5-5-5-5" />
          </span>
        </span>
        <span className="intro-word">
          <span className="intro-ghost">{NAME}</span>
          <span className="intro-trigger">{typed}<span className="intro-caret" /></span>
          {expanded && (
            <span className="intro-name">
              {[...NAME].map((ch, i) => <span key={i} className="intro-ch" style={{ animationDelay: `${i * 28}ms` }}>{ch}</span>)}
              <span className="intro-caret" />
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

// One chevron in its own layer, so it can glide in on the graphics card.
function Chevron({ className, d }) {
  return (
    <span className={`intro-chev ${className}`}>
      <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor"
           strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        <path d={d} />
      </svg>
    </span>
  );
}
