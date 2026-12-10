import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Modal } from './components.jsx';
import Icon, { LogoMark } from './icons.jsx';

// Help ▸ Send feedback…: the same form as getsnippy.app/feedback, sent by the
// main process to the same place. After sending, ";ty" expands into a thank-you
// (like the opening animation), and closing squeezes the box into the logo
// (like the closing animation).

const KINDS = [
  ['idea', 'Idea', 'bulb'],
  ['problem', 'Problem', 'bug'],
  ['praise', 'Praise', 'heart'],
  ['other', 'Other', 'chat']
];
const PLACEHOLDERS = {
  idea: 'What would make Snippy better for you?',
  problem: 'What happened, and what did you expect?',
  praise: 'What do you like about Snippy?',
  other: 'Tell me what you think…'
};
const RATING_WORDS = ['', 'Not good', 'Could be better', 'It’s okay', 'Really good', 'Love it!'];
const MAX = 2000;
const THANKS = 'Thanks! Your feedback reached me.';
const TRIGGER = ';ty';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function Star() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">
      <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" />
    </svg>
  );
}

// "What's it about?": a highlight slides to the picked option and its icon hops.
function KindPicker({ kind, onChange }) {
  const btns = useRef({});
  const [pill, setPill] = useState({ x: 0, w: 0, show: false, slide: false });

  useLayoutEffect(() => {
    const b = kind && btns.current[kind];
    if (!b) { setPill((p) => (p.show ? { ...p, show: false } : p)); return; }
    // Slide from the old option; appear in place if nothing was picked before.
    setPill((p) => ({ x: b.offsetLeft, w: b.offsetWidth, show: true, slide: p.show }));
    const ic = b.querySelector('.icon');
    if (ic && !reduced()) {
      ic.animate([
        { transform: 'none' },
        { transform: 'translateY(-4px) rotate(-12deg) scale(1.2)', offset: 0.35 },
        { transform: 'translateY(0) rotate(6deg) scale(.95)', offset: 0.7 },
        { transform: 'none' }
      ], { duration: 520, easing: 'cubic-bezier(.34,1.3,.64,1)' });
    }
  }, [kind]);

  function onKey(e) {
    const i = KINDS.findIndex(([k]) => k === kind);
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = KINDS[(Math.max(i, step > 0 ? -1 : 0) + step + KINDS.length) % KINDS.length][0];
    onChange(next);
    btns.current[next] && btns.current[next].focus();
  }

  return (
    <div className="fb-kinds" role="radiogroup" aria-labelledby="fb-kind" onKeyDown={onKey}>
      <span className={`fb-kind-pill k-${kind || 'none'} ${pill.show ? 'show' : ''} ${pill.slide ? 'slide' : ''}`}
            style={{ transform: `translateX(${pill.x}px)`, width: pill.w }} aria-hidden="true" />
      {KINDS.map(([k, label, icon]) => (
        <button type="button" key={k} ref={(el) => { btns.current[k] = el; }} role="radio" aria-checked={kind === k}
                className={`k-${k} ${kind === k ? 'on' : ''}`} onClick={() => onChange(kind === k ? '' : k)}>
          <Icon name={icon} size={15} stroke={2} />{label}
        </button>
      ))}
    </div>
  );
}

// 1–5 stars: hovering previews, picking makes them pop one after another and
// the picked one bursts.
function StarRating({ value, onChange }) {
  const [hover, setHover] = useState(0);
  const btns = useRef([]);
  const shown = hover || value;

  function pick(n) {
    const next = value === n ? 0 : n;
    onChange(next);
    if (reduced()) return;
    if (!next) {
      btns.current.slice(0, value).reverse().forEach((b, i) => b && b.firstChild.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(.72)' }, { transform: 'scale(1)' }],
        { duration: 260, delay: i * 30, easing: 'ease-out' }));
      return;
    }
    btns.current.slice(0, next).forEach((b, i) => b && b.firstChild.animate([
      { transform: 'scale(1) rotate(0)' },
      { transform: 'scale(1.32) rotate(-14deg)', offset: 0.4 },
      { transform: 'scale(.94) rotate(4deg)', offset: 0.75 },
      { transform: 'scale(1) rotate(0)' }
    ], { duration: 460, delay: i * 55, easing: 'cubic-bezier(.34,1.4,.64,1)' }));
    burst(btns.current[next - 1], (next - 1) * 55);
  }

  function burst(btn, delay) {
    if (!btn) return;
    const ring = document.createElement('span');
    ring.className = 'fb-star-ring';
    btn.appendChild(ring);
    ring.animate([
      { transform: 'translate(-50%, -50%) scale(.4)', opacity: 0.9 },
      { transform: 'translate(-50%, -50%) scale(1.5)', opacity: 0 }
    ], { duration: 520, delay: delay + 80, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'both' })
      .finished.then(() => ring.remove(), () => ring.remove());

    const colors = ['#f5b301', '#ffd54a', '#2dd4bf', '#f5b301', '#ffe58a', '#5eead4', '#f5b301', '#ffd54a', '#2dd4bf', '#ffe58a'];
    colors.forEach((c, i) => {
      const dot = document.createElement('span');
      dot.className = 'fb-spark';
      dot.style.background = c;
      dot.style.boxShadow = `0 0 6px ${c}`;
      btn.appendChild(dot);
      const a = (i / colors.length) * Math.PI * 2 + 0.3;
      const r = 28 + (i % 3) * 6;
      const at = (f) => `translate(calc(-50% + ${(Math.cos(a) * r * f).toFixed(1)}px), calc(-50% + ${(Math.sin(a) * r * f).toFixed(1)}px))`;
      dot.animate([
        { transform: `${at(0.3)} scale(.4) rotate(0deg)`, opacity: 0 },
        { transform: `${at(0.75)} scale(1.15) rotate(90deg)`, opacity: 1, offset: 0.35 },
        { transform: `${at(1)} scale(0) rotate(180deg)`, opacity: 0 }
      ], { duration: 680, delay: delay + 70, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'both' })
        .finished.then(() => dot.remove(), () => dot.remove());
    });
  }

  function onKey(e) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = Math.min(5, Math.max(1, (value || 0) + step));
    if (next !== value) pick(next);
    btns.current[next - 1] && btns.current[next - 1].focus();
  }

  return (
    <div className="fb-rating">
      <div className="fb-stars" role="radiogroup" aria-labelledby="fb-rating"
           onMouseLeave={() => setHover(0)} onKeyDown={onKey}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button type="button" key={n} ref={(el) => { btns.current[n - 1] = el; }} role="radio" aria-checked={value === n}
                  aria-label={`${n} ${n === 1 ? 'star' : 'stars'}: ${RATING_WORDS[n]}`}
                  className={`${n <= value ? 'on' : ''} ${n <= shown ? 'lit' : ''}`}
                  onMouseEnter={() => setHover(n)} onClick={() => pick(n)}>
            <span className="fb-star"><Star /></span>
          </button>
        ))}
      </div>
      {shown > 0 && (
        <span key={shown + (hover ? 'h' : 'v')} className={`fb-rating-word ${hover && hover !== value ? 'dim' : ''}`}>
          {RATING_WORDS[shown]}
        </span>
      )}
    </div>
  );
}

// After sending: the logo pops in with a tick, then ";ty" is typed and expands
// into the thank-you, the way ";sn" expands into "Snippy" when Snippy opens.
function ThankYou({ email, kind, rating, onClose }) {
  const still = reduced();
  const [typed, setTyped] = useState(still ? TRIGGER : '');
  const [expanded, setExpanded] = useState(still);

  useEffect(() => {
    if (still) return undefined;
    const timers = [];
    [...TRIGGER].forEach((_, i) => timers.push(setTimeout(() => setTyped(TRIGGER.slice(0, i + 1)), 560 + i * 90)));
    timers.push(setTimeout(() => setExpanded(true), 960));
    return () => timers.forEach(clearTimeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const k = KINDS.find(([id]) => id === kind);
  const mail = email.trim();
  return (
    <div className="fb-done">
      <div className="fb-done-logo">
        <span className="fb-done-ring" aria-hidden="true" />
        <LogoMark size={56} />
        <span className="fb-done-badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3.2"
               strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" pathLength="1" /></svg>
        </span>
      </div>

      <div className="fb-xp" role="status" aria-label={THANKS}>
        <span className="fb-xp-word" aria-hidden="true">
          <span className="fb-xp-ghost">{THANKS}</span>
          {!expanded && <span className="fb-xp-trigger">{typed}<span className="fb-xp-caret" /></span>}
          {expanded && (
            <span className="fb-xp-text">
              <span className="fb-xp-flash" />
              {[...THANKS].map((ch, i) => (
                <span key={i} className="fb-ch" style={{ animationDelay: `${i * 13}ms` }}>{ch === ' ' ? ' ' : ch}</span>
              ))}
            </span>
          )}
        </span>
      </div>

      <p className="fb-done-sub">
        {mail ? <>If it needs an answer, I’ll write to you at <b>{mail}</b>.</> : 'I read every message, so it won’t get lost.'}
      </p>

      {(k || rating > 0) && (
        <div className="fb-done-recap">
          {k && <span className={`fb-chip k-${k[0]}`}><Icon name={k[2]} size={13} stroke={2} />{k[1]}</span>}
          {rating > 0 && (
            <span className="fb-chip fb-chip-stars" aria-label={`${rating} of 5 stars`}>
              {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= rating ? 'on' : ''}>★</span>)}
            </span>
          )}
        </div>
      )}

      <div className="modal-actions fb-done-actions">
        <button type="button" className="btn primary" onClick={onClose} autoFocus>Close</button>
      </div>
    </div>
  );
}

// Squeeze the box into the logo tile (sideways a little before downwards),
// then the tile pops and vanishes: the same moves as closing Snippy itself.
function squeezeIntoLogo(modal) {
  const overlay = modal.parentElement;
  const { width: W, height: H } = modal.getBoundingClientRect();
  const TILE = 64;
  const keep = { fill: 'forwards' };
  const accent = getComputedStyle(modal).getPropertyValue('--accent').trim() || '#2dd4bf';
  const onAccent = getComputedStyle(modal).getPropertyValue('--on-accent').trim() || '#032824';

  // Keep the content at its size and centred while the box closes around it.
  Object.assign(modal.style, {
    position: 'relative', width: W + 'px', height: H + 'px', maxHeight: 'none',
    alignItems: 'center', justifyContent: 'center', animation: 'none'
  });
  [...modal.children].forEach((c) => { c.style.width = W + 'px'; c.style.flexShrink = '0'; });

  const mark = document.createElement('div');
  mark.className = 'fb-squeeze-mark';
  mark.style.color = onAccent;
  mark.innerHTML = '<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="2.5" '
    + 'stroke-linecap="round" stroke-linejoin="round"><path d="m6 17 5-5-5-5"/><path d="m13 17 5-5-5-5"/></svg>';
  modal.appendChild(mark);

  [...modal.children].filter((c) => c !== mark).forEach((c) => c.animate(
    [{ opacity: 1 }, { opacity: 0 }], { ...keep, delay: 60, duration: 200, easing: 'ease-in' }));
  modal.animate([{ width: W + 'px' }, { width: TILE + 'px' }], { ...keep, duration: 360, easing: 'cubic-bezier(.6,0,.3,1)' });
  modal.animate([{ height: H + 'px' }, { height: TILE + 'px' }], { ...keep, duration: 420, easing: 'cubic-bezier(.45,0,.25,1)' });
  modal.animate([
    { borderRadius: '12px', backgroundColor: getComputedStyle(modal).backgroundColor, borderColor: getComputedStyle(modal).borderColor },
    { borderRadius: '18px', backgroundColor: accent, borderColor: 'transparent' }
  ], { ...keep, duration: 420, easing: 'ease-in' });
  mark.animate([{ opacity: 0 }, { opacity: 1 }], { ...keep, delay: 200, duration: 200, easing: 'ease-out' });
  mark.firstChild.animate([{ transform: 'none' }, { transform: 'translateX(7px)' }], { ...keep, delay: 440, duration: 240, easing: 'ease-in' });
  if (overlay) {
    overlay.animate([{ backgroundColor: getComputedStyle(overlay).backgroundColor }, { backgroundColor: 'transparent' }],
      { ...keep, delay: 260, duration: 420, easing: 'ease-out' });
  }
  const vanish = modal.animate([
    { transform: 'scale(1)', opacity: 1 },
    { transform: 'scale(1.12)', opacity: 1, offset: 0.35 },
    { transform: 'scale(0)', opacity: 0 }
  ], { ...keep, delay: 430, duration: 250, easing: 'cubic-bezier(.45,0,.7,.25)' });
  return vanish.finished.then(() => true, () => true);
}

export default function Feedback({ onClose, platform }) {
  const [kind, setKind] = useState('');
  const [message, setMessage] = useState('');
  const [rating, setRating] = useState(0);
  const [email, setEmail] = useState('');
  const [state, setState] = useState('idle'); // idle | sending | sent
  const [error, setError] = useState('');
  const root = useRef(null);
  const prevHeight = useRef(0);
  const closing = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const system = platform === 'win32' ? 'Windows' : platform === 'darwin' ? 'Mac' : '';

  // One stable close handler (the dialog keeps the first one it gets for Esc).
  const close = useCallback(() => {
    if (closing.current) return;
    const modal = root.current && root.current.closest('.modal');
    if (stateRef.current !== 'sent' || !modal || reduced()) { onClose(); return; }
    closing.current = true;
    squeezeIntoLogo(modal).then(onClose);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The box glides from the form's height to the thank-you's.
  useLayoutEffect(() => {
    if (state !== 'sent' || !prevHeight.current || reduced()) return;
    const modal = root.current && root.current.closest('.modal');
    if (!modal) return;
    const h = modal.getBoundingClientRect().height;
    modal.animate([{ height: prevHeight.current + 'px' }, { height: h + 'px' }],
      { duration: 380, easing: 'cubic-bezier(.22,1,.36,1)' });
  }, [state]);

  async function send(e) {
    e.preventDefault();
    if (state === 'sending') return;
    if (!message.trim()) { setError('Write a message first.'); return; }
    setState('sending'); setError('');
    let r;
    try { r = await window.api.sendFeedback({ kind, message, rating: rating || null, email }); }
    catch (err) { r = { ok: false, error: (err && err.message) || 'Couldn’t send it.' }; }
    if (r && r.ok) {
      const modal = root.current && root.current.closest('.modal');
      prevHeight.current = modal ? modal.getBoundingClientRect().height : 0;
      setState('sent');
    } else {
      setState('idle');
      setError((r && r.error) || 'Couldn’t send it. Try again.');
    }
  }

  return (
    <Modal title={state === 'sent' ? 'Feedback sent' : 'Send feedback'} onClose={close} size="fb">
      <div ref={root}>
        {state === 'sent' ? (
          <ThankYou email={email} kind={kind} rating={rating} onClose={close} />
        ) : (
          <form className="fb-form" onSubmit={send} noValidate>
            <p className="dim small">Ideas, problems, or just a hello: it all goes straight to me.</p>
            <div className="field">
              <label id="fb-kind">What’s it about? <span className="opt">optional</span></label>
              <KindPicker kind={kind} onChange={setKind} />
              {kind === 'problem' && system && (
                <span className="dim small fb-hint">Snippy adds that you’re on {system}, so I can look into it.</span>
              )}
            </div>
            <div className="field">
              <label htmlFor="fb-message">Message</label>
              <textarea id="fb-message" className="fb-message" rows={3} maxLength={MAX} value={message} autoFocus
                        placeholder={PLACEHOLDERS[kind] || PLACEHOLDERS.other}
                        onChange={(e) => { setMessage(e.target.value); if (error) setError(''); }} />
              <span className="dim small fb-count">{message.length.toLocaleString()} / {MAX.toLocaleString()}</span>
            </div>
            <div className="field">
              <label id="fb-rating">How do you like Snippy? <span className="opt">optional</span></label>
              <StarRating value={rating} onChange={setRating} />
            </div>
            <div className="field">
              <label htmlFor="fb-email">Email <span className="opt">optional, only if you’d like an answer</span></label>
              <input id="fb-email" type="email" maxLength={254} value={email} spellCheck={false} placeholder="you@example.com"
                     onChange={(e) => { setEmail(e.target.value); if (error) setError(''); }} />
            </div>
            {error && <div className="fb-error" role="alert">{error}</div>}
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={close}>Cancel</button>
              <button type="submit" className="btn primary" disabled={state === 'sending'}>
                {state === 'sending' ? <><span className="fb-spinner" aria-hidden="true" />Sending…</> : 'Send feedback'}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
