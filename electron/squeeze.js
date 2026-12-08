// Close animation (see squeeze.html). main.js calls prepare() with a picture of
// the window, shows this window over it, hides the real one, then calls play().
const TILE = 64; // the logo tile's size, same as the opening animation (intro.html)

window.prepare = async (jpegBase64, light) => {
  document.documentElement.classList.toggle('light', !!light);
  const img = document.getElementById('shot');
  img.src = 'data:image/jpeg;base64,' + jpegBase64;
  try { await img.decode(); } catch {}
  return true;
};

// Squeeze the picture into the logo tile (sideways a little before downwards),
// then the tile pops and vanishes. Resolves when it's done.
window.play = () => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve(true);
  const box = document.getElementById('box');
  const shot = document.getElementById('shot');
  const mark = document.getElementById('mark');
  const svg = mark.querySelector('svg');
  const W = window.innerWidth, H = window.innerHeight;
  const keep = { fill: 'forwards' };

  box.animate([{ width: W + 'px' }, { width: TILE + 'px' }], { ...keep, duration: 360, easing: 'cubic-bezier(.6,0,.3,1)' });
  box.animate([{ height: H + 'px' }, { height: TILE + 'px' }], { ...keep, duration: 420, easing: 'cubic-bezier(.45,0,.25,1)' });
  box.animate([{ borderRadius: '0px' }, { borderRadius: '18px' }], { ...keep, duration: 420, easing: 'ease-in' });
  shot.animate([{ opacity: 1 }, { opacity: 0 }], { ...keep, delay: 170, duration: 230, easing: 'ease-in' });
  mark.animate([{ opacity: 0 }, { opacity: 1 }], { ...keep, delay: 200, duration: 200, easing: 'ease-out' });

  // The logo gulps it down, its arrows dart forward, and it's gone.
  svg.animate([{ transform: 'none' }, { transform: 'translateX(7px)' }], { ...keep, delay: 440, duration: 240, easing: 'ease-in' });
  const vanish = box.animate([
    { transform: 'scale(1)', opacity: 1 },
    { transform: 'scale(1.12)', opacity: 1, offset: 0.35 },
    { transform: 'scale(0)', opacity: 0 }
  ], { ...keep, delay: 430, duration: 250, easing: 'cubic-bezier(.45,0,.7,.25)' });
  return vanish.finished.then(() => true, () => true);
};
