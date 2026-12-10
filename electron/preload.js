const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getData: () => ipcRenderer.invoke('get-data'),
  saveData: (data) => ipcRenderer.invoke('save-data', data),
  newId: (prefix) => ipcRenderer.invoke('new-id', prefix),
  exportLibrary: () => ipcRenderer.invoke('export-library'),
  importLibrary: () => ipcRenderer.invoke('import-library'),
  listApps: () => ipcRenderer.invoke('list-apps'),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  revealData: () => ipcRenderer.invoke('reveal-data'),
  setTestMode: (on) => ipcRenderer.invoke('set-test-mode', on),
  setRunAsAdmin: (on) => ipcRenderer.invoke('set-run-as-admin', on),
  appReady: () => ipcRenderer.send('app-ready'), // first data drawn: the opening animation can finish
  openCoffee: () => ipcRenderer.send('open-coffee'), // opens the Buy Me a Coffee page in the browser
  sendFeedback: (f) => ipcRenderer.invoke('send-feedback', f), // Help ▸ Send feedback…
  previewSnippet: (snip) => ipcRenderer.invoke('preview-snippet', snip),
  readClipboardImage: () => ipcRenderer.invoke('read-clipboard-image'),
  fetchImage: (url) => ipcRenderer.invoke('fetch-image', url),
  // updates
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  getUpdateState: () => ipcRenderer.invoke('get-update-state'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateStatus: (cb) => {
    const h = (_e, s) => cb(s);
    ipcRenderer.on('update-status', h);
    return () => ipcRenderer.removeListener('update-status', h);
  },
  // fill-in forms
  submitFillIn: (values) => ipcRenderer.invoke('submit-fillin', values),
  cancelFillIn: () => ipcRenderer.invoke('cancel-fillin'),
  onFillInShow: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('fillin-show', h);
    return () => ipcRenderer.removeListener('fillin-show', h);
  },
  // quick-search popup
  insertSnippet: (id) => ipcRenderer.invoke('insert-snippet', id),
  closeSearch: () => ipcRenderer.invoke('close-search'),
  onSearchShow: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('search-show', h);
    return () => ipcRenderer.removeListener('search-show', h);
  },
  // clipboard history popup
  pasteClip: (id) => ipcRenderer.invoke('paste-clip', id),
  removeClip: (id) => ipcRenderer.invoke('remove-clip', id),
  clearClips: () => ipcRenderer.invoke('clear-clips'),
  closeClips: () => ipcRenderer.invoke('close-clips'),
  clipToSnippet: (id) => ipcRenderer.invoke('clip-to-snippet', id),
  openClips: () => ipcRenderer.invoke('open-clips'),
  onClipsShow: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('clips-show', h);
    return () => ipcRenderer.removeListener('clips-show', h);
  },
  onNewSnippetFromText: (cb) => {
    const h = (_e, t) => cb(t);
    ipcRenderer.on('new-snippet-from-text', h);
    return () => ipcRenderer.removeListener('new-snippet-from-text', h);
  },
  onStatsChanged: (cb) => {
    const h = (_e, s) => cb(s);
    ipcRenderer.on('stats-changed', h);
    return () => ipcRenderer.removeListener('stats-changed', h);
  },
  onOpenPreferences: (cb) => {
    const h = () => cb();
    ipcRenderer.on('open-preferences', h);
    return () => ipcRenderer.removeListener('open-preferences', h);
  },
  onDataChanged: (cb) => {
    const h = (_e, d) => cb(d);
    ipcRenderer.on('data-changed', h);
    return () => ipcRenderer.removeListener('data-changed', h);
  },
  onExpanded: (cb) => {
    const h = (_e, info) => cb(info);
    ipcRenderer.on('expanded', h);
    return () => ipcRenderer.removeListener('expanded', h);
  }
});
