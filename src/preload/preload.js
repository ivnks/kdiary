'use strict';
// Мост между интерфейсом и главным процессом. Наружу отдаются только эти функции:
// ни Node.js, ни ipcRenderer целиком в страницу не попадают.
const { contextBridge, ipcRenderer } = require('electron');

const on = channel => cb => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('kd', {
  init: () => ipcRenderer.invoke('app:init'),
  setSettings: patch => ipcRenderer.invoke('settings:set', patch),
  login: () => ipcRenderer.invoke('auth:login'),
  autoLogin: (username, password) => ipcRenderer.invoke('auth:auto', String(username), String(password)),
  saveLogin: (username, password) => ipcRenderer.invoke('login:save', String(username), String(password)),
  forgetLogin: () => ipcRenderer.invoke('login:forget'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  enterDemo: () => ipcRenderer.invoke('demo:enter'),
  exitDemo: () => ipcRenderer.invoke('demo:exit'),
  refresh: opts => ipcRenderer.invoke('data:refresh', opts || {}),
  settled: () => ipcRenderer.invoke('data:settled'),
  loadWeek: date => ipcRenderer.invoke('data:week', String(date)),
  refreshMail: () => ipcRenderer.invoke('mail:refresh'),
  setHomeworkDone: (id, done) => ipcRenderer.invoke('homework:set', String(id), !!done),
  openOfficial: where => ipcRenderer.invoke('eklase:open', String(where)),
  openExternal: url => ipcRenderer.invoke('external:open', String(url)),
  exportDiagnostics: () => ipcRenderer.invoke('diag:export'),
  testNotification: () => ipcRenderer.invoke('notify:test'),
  onNavigate: on('nav:go'),
  onData: on('data:update'),
  onStatus: on('sync:status'),
  onExpired: on('auth:expired'),
  onGradesProgress: on('grades:progress'),
});
