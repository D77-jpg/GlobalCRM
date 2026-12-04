'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('globalcrmUpdater', {
  onState(callback) {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('updater:state', handler);
    return () => ipcRenderer.removeListener('updater:state', handler);
  },
  sendAction(action, payload) {
    ipcRenderer.send('updater:action', { action, payload });
  },
});
