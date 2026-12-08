// Opening animation: before the app window is shown for the first time, the
// Snippy logo appears on its own where the window will be, ";sn" expands into
// "Snippy" under it, and then the logo grows into the window (intro.html +
// intro.js). It plays in a transparent, click-through window; the real window
// is shown once the logo has become it.
const { BrowserWindow } = require('electron');
const path = require('node:path');

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let current = null; // the animation that's running, if any

// Show `win` (still hidden) with the animation. `ready` resolves when the app
// in it has loaded and been drawn. Resolves when the window is on screen. If
// anything goes wrong the window still shows, just without the animation.
function play(win, { light = false, ready = Promise.resolve() } = {}) {
  if (current) return current.done;
  const run = { cancelled: false, overlay: null };
  let stop;
  const stopped = new Promise((r) => { stop = r; });
  run.abort = () => { run.cancelled = true; stop(); };
  // Every wait below also ends if the animation is stopped (a call into a
  // closed overlay never answers) or takes far too long.
  const step = (p, ms = 1500) => Promise.race([p, stopped, delay(ms)]);
  current = run;

  let revealing = false;
  const reveal = () => {
    if (revealing || run.cancelled || !win || win.isDestroyed()) return;
    revealing = true;
    win.show(); win.focus();
  };
  // Something else showed the window (an update prompt, say): get out of the way.
  const onShow = () => { if (!revealing) run.abort(); };

  run.done = (async () => {
    try {
      if (!win || win.isDestroyed() || win.isVisible()) return;
      win.on('show', onShow);
      const bounds = win.getContentBounds();
      const overlay = run.overlay = new BrowserWindow({
        ...bounds, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
        resizable: false, movable: false, minimizable: false, maximizable: false, focusable: false,
        skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
      });
      overlay.setIgnoreMouseEvents(true);
      overlay.setBounds(bounds); // again: on a second screen with other scaling the first one can be off
      await step(overlay.loadFile(path.join(__dirname, 'intro.html')));
      if (run.cancelled) return;
      const set = await step(overlay.webContents.executeJavaScript(`setup(${!!light})`));
      if (run.cancelled || set !== true) return; // less motion wanted, or it didn't load: just show the window
      overlay.showInactive();

      // The logo and the expanding name, while the app loads behind the scenes.
      await step(Promise.all([
        overlay.webContents.executeJavaScript('playIntro()'),
        step(ready, 6000)
      ]), 8000);
      if (run.cancelled) return;

      // Grow into a picture of the app, then swap in the real window.
      let b64 = '';
      try {
        const shot = await step(win.webContents.capturePage());
        if (shot && !shot.isEmpty()) b64 = shot.toJPEG(92).toString('base64');
      } catch {}
      if (run.cancelled) return;
      await step(overlay.webContents.executeJavaScript(`grow(${JSON.stringify(b64)})`), 3000);
      reveal();
      await step(delay(250)); // the window's own appear effect runs under the overlay
    } catch (e) {
      if (!run.cancelled) console.warn('[open animation]', e && e.message);
    } finally {
      reveal();
      if (win && !win.isDestroyed()) win.removeListener('show', onShow);
      if (run.overlay && !run.overlay.isDestroyed()) run.overlay.destroy();
      if (current === run) current = null;
    }
  })();
  return run.done;
}

// Snippy is quitting: stop the animation and leave the window hidden.
function abort() { if (current) current.abort(); }

module.exports = { play, abort };
