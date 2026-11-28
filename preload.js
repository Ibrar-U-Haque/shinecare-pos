const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  all: (sql, params = []) => ipcRenderer.invoke('db:all', sql, params),
  get: (sql, params = []) => ipcRenderer.invoke('db:get', sql, params),
  run: (sql, params = []) => ipcRenderer.invoke('db:run', sql, params),
  svc: (name, payload) => ipcRenderer.invoke('svc', name, payload),
  printers: () => ipcRenderer.invoke('print:list'),
  printHtml: (html, opts) => ipcRenderer.invoke('print:html', html, opts),
  backup: () => ipcRenderer.invoke('backup:create'),
  restore: () => ipcRenderer.invoke('backup:restore'),
  demoStart: () => ipcRenderer.invoke('demo:start'),
  demoSave: () => ipcRenderer.invoke('demo:save'),
  exportCsv: (name, csv) => ipcRenderer.invoke('export:csv', name, csv),
});
