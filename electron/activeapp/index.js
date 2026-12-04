// Platform-selecting foreground-app facade.
let impl;
try {
  impl = process.platform === 'win32' ? require('./win') : require('./mac');
} catch (err) {
  console.error('[activeapp] load failed:', err);
  impl = { supported: false, getForegroundApp: () => null, listApps: () => [], getForegroundHandle: () => null, focusWindow: () => false };
}
module.exports = impl;
