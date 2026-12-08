// Close animation: a picture of the window squeezes into the Snippy logo and
// vanishes (squeeze.html + squeeze.js). The picture plays in a transparent,
// click-through window laid over the real one, so the real window can hide
// straight away.
const { BrowserWindow } = require('electron');
const path = require('node:path');

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let current = null; // the animation that's running, if any

// Hide `win` with the animation. Resolves when it's finished. If anything goes
// wrong the window still hides, just without the animation.
function squeezeAway(win, { light = false } = {}) {
  if (current) return current.done;
  const run = { cancelled: false, overlay: null };
  let stop;
  const stopped = new Promise((r) => { stop = r; });
  run.abort = () => { run.cancelled = true; stop(); };
  // Every wait below also ends if the animation is stopped (a call into a
  // closed overlay never answers) or takes far too long.
  const step = (p, ms = 1500) => Promise.race([p, stopped, delay(ms)]);
  current = run;
  run.done = (async () => {
    let hidden = false;
    const hide = () => {
      if (hidden || run.cancelled || !win || win.isDestroyed()) return;
      hidden = true; win.hide();
    };
    try {
      if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized() || win.isFullScreen()) return;
      const bounds = win.getContentBounds();
      const overlay = run.overlay = new BrowserWindow({
        ...bounds, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
        resizable: false, movable: false, minimizable: false, maximizable: false, focusable: false,
        skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
      });
      overlay.setIgnoreMouseEvents(true);
      overlay.setBounds(bounds); // again: on a second screen with other scaling the first one can be off
      const ready = await step(Promise.all([
        win.webContents.capturePage(),
        overlay.loadFile(path.join(__dirname, 'squeeze.html'))
      ]));
      const shot = Array.isArray(ready) ? ready[0] : null;
      if (run.cancelled) return;
      if (!shot || shot.isEmpty()) throw new Error('no picture of the window');
      const prepared = await step(overlay.webContents.executeJavaScript(
        `prepare(${JSON.stringify(shot.toJPEG(92).toString('base64'))}, ${!!light})`));
      if (run.cancelled) return;
      if (prepared !== true) throw new Error('overlay not ready');
      overlay.showInactive();
      await step(delay(40)); // let the overlay reach the screen before the window goes
      hide();
      await step(overlay.webContents.executeJavaScript('play()'));
    } catch (e) {
      if (!run.cancelled) console.warn('[close animation]', e && e.message);
    } finally {
      hide();
      if (run.overlay && !run.overlay.isDestroyed()) run.overlay.destroy();
      if (current === run) current = null;
    }
  })();
  return run.done;
}

// The window is being shown again: stop the animation and leave it open.
function abort() { if (current) current.abort(); }

module.exports = { squeezeAway, abort };
