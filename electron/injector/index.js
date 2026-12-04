// Platform-selecting injector facade.
let impl;
try {
  if (process.platform === 'win32') impl = require('./win');
  else if (process.platform === 'darwin') impl = require('./mac');
  else impl = require('./mac'); // Linux: not implemented yet (same stub shape)
} catch (err) {
  console.error('[injector] failed to load platform injector:', err);
  impl = {
    supported: false,
    typeExpansion() {}, pasteExpansion() {},
    eventCount: () => 0, pasteEventCount: () => 0
  };
}
module.exports = impl;
