// macOS foreground-app detection — stub for now.
// Plan: use the `frontmost application` via NSWorkspace / CGWindowList (bundle
// id or localized name) so per-app scoping works on macOS too.
module.exports = {
  supported: false,
  getForegroundApp: () => null,
  listApps: () => [],
  getForegroundHandle: () => null,
  focusWindow: () => false
};
