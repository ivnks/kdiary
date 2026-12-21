'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kdSplash', {
  settings: () => ipcRenderer.invoke('splash:settings'),
  finished: () => ipcRenderer.invoke('splash:finished'),
  onStatus: cb => ipcRenderer.on('boot:status', (_e, t) => cb(String(t || ''))),
});
