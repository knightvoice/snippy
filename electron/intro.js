// Opening animation (see intro.html). main.js calls setup(), shows this window,
// calls playIntro(), and once the app behind it has loaded and been drawn,
// calls grow() with a picture of the app window. The real window is shown when
// grow() is done.
const TRIGGER = ';sn';
const NAME = 'Snippy';
const $ = (id) => document.getElementById(id);
const keep = { fill: 'forwards' };
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let blink = null;

// Returns true when it's ready to play, or 'reduced' when the system asks for
// less motion (main.js then just shows the window).
window.setup = (light) => {
  document.documentElement.classList.toggle('light', !!light);
  const name = $('name');
  for (const ch of NAME) {
    const s = document.createElement('span');
    s.className = 'ch';
    s.textContent = ch;
    name.appendChild(s);
  }
  const caret = document.createElement('span');
  caret.className = 'caret';
  name.appendChild(caret);
  return reduced() ? 'reduced' : true;
};

// The logo pops in and its chevrons glide into place; under it ";sn" is typed
// and expands into the name. Resolves when it's time to grow into the window.
// Only transform / opacity / filter move, so it stays smooth while the app is
// still loading.
window.playIntro = () => new Promise((resolve) => {
  // The first time the logo and text field are drawn, the graphics card
  // stalls for a few frames while it gets ready. Draw them once at 1% opacity
  // (too faint to see) so that happens before the real animation starts.
  const faint = [{ opacity: .01 }, { opacity: .01 }];
  const parts = ['box', 'pill', 'ring'].map($).concat([...document.querySelectorAll('.chev, .ch, .caret')]);
  const warm = parts.map((el) => el.animate(faint, { duration: 140 }));
  warm[0].finished.then(() => begin(resolve), () => begin(resolve));
});

function begin(resolve) {
  const at = (ms, fn) => setTimeout(fn, ms);
  const box = $('box'), pill = $('pill'), typed = $('typed');
  const [c1, c2] = document.querySelectorAll('.chev');
  const chevs = document.querySelector('.chevs');
  const triggerCaret = $('trigger').querySelector('.caret');
  const nameCaret = $('name').querySelector('.caret');

  box.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }],
    { ...keep, duration: 720, easing: 'cubic-bezier(.34,1.36,.64,1)' });
  const glide = [{ opacity: 0, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'none' }];
  c1.animate(glide, { ...keep, delay: 220, duration: 500, easing: 'cubic-bezier(.22,1,.36,1)' });
  c2.animate(glide, { ...keep, delay: 320, duration: 500, easing: 'cubic-bezier(.22,1,.36,1)' });
  pill.animate([{ opacity: 0, transform: 'translateY(6px) scale(.96)' }, { opacity: 1, transform: 'none' }],
    { ...keep, delay: 380, duration: 360, easing: 'cubic-bezier(.22,1,.36,1)' });
  triggerCaret.animate([{ opacity: 0 }, { opacity: 1 }], { ...keep, delay: 560, duration: 160, easing: 'ease-out' });

  [...TRIGGER].forEach((_, i) => at(640 + i * 80, () => { typed.textContent = TRIGGER.slice(0, i + 1); }));

  // Expand: the trigger gives way to the name, letter by letter.
  at(960, () => {
    triggerCaret.style.visibility = 'hidden';
    $('trigger').animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-3px)' }],
      { ...keep, duration: 160, easing: 'ease-in' });
    document.querySelectorAll('.ch').forEach((s, i) => s.animate(
      [{ opacity: 0, transform: 'translateY(8px)', filter: 'blur(3px)' }, { opacity: 1, transform: 'none', filter: 'none' }],
      { ...keep, delay: i * 28, duration: 500, easing: 'cubic-bezier(.22,1,.36,1)' }));
    $('flash').animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 0 }], { duration: 1000, easing: 'ease-out' });
    $('ring').animate([{ opacity: .55, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.45)' }],
      { ...keep, duration: 900, easing: 'cubic-bezier(.22,1,.36,1)' });
    chevs.animate([{ transform: 'none' }, { transform: 'translateX(3px)', offset: .45 }, { transform: 'none' }],
      { duration: 420, easing: 'cubic-bezier(.45,0,.55,1)' });
    nameCaret.animate([{ opacity: 0 }, { opacity: 1 }], { ...keep, delay: 200, duration: 120, easing: 'ease-out' });
    blink = nameCaret.animate([{ opacity: 1 }, { opacity: 1, offset: .5 }, { opacity: 0, offset: .5 }, { opacity: 0 }],
      { delay: 700, duration: 1050, iterations: Infinity });
  });

  at(1600, () => resolve(true));
}

// The text field goes, and the logo grows into the window while the picture of
// the app fades in over it. Without a picture it grows into a plain window
// background instead. Resolves when it fills the window.
window.grow = async (jpegBase64) => {
  const shot = $('shot');
  const fill = jpegBase64 ? shot : $('plain');
  if (jpegBase64) {
    shot.src = 'data:image/jpeg;base64,' + jpegBase64;
    try { await shot.decode(); } catch {}
  }
  if (reduced()) return true;
  const box = $('box');
  const W = window.innerWidth, H = window.innerHeight;
  if (blink) blink.cancel();

  $('pill').animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(4px) scale(.97)' }],
    { ...keep, duration: 180, easing: 'ease-in' });
  $('mark').animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.2)' }],
    { ...keep, delay: 40, duration: 180, easing: 'ease-in' });
  // Out sideways a touch ahead of downwards: the close animation, played backwards.
  box.animate([{ width: '64px' }, { width: W + 'px' }], { ...keep, delay: 40, duration: 420, easing: 'cubic-bezier(.6,0,.25,1)' });
  const tall = box.animate([{ height: '64px' }, { height: H + 'px' }], { ...keep, delay: 40, duration: 480, easing: 'cubic-bezier(.55,0,.2,1)' });
  box.animate([{ borderRadius: '18px' }, { borderRadius: '0px' }], { ...keep, delay: 40, duration: 480, easing: 'ease-out' });
  fill.animate([{ opacity: 0 }, { opacity: 1 }], { ...keep, delay: 140, duration: 260, easing: 'ease-out' });
  await tall.finished.catch(() => {});
  return true;
};
