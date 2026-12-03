'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const bridge = Object.freeze({
  isDesktop: true,
  version: '2.0.0',
  platformOs: process.platform,

  mountSocialView(platform, bounds) {
    return ipcRenderer.invoke('social:mount', { platform, bounds });
  },
  updateSocialBounds(bounds) {
    return ipcRenderer.invoke('social:bounds', { bounds });
  },
  hideSocialView() {
    return ipcRenderer.invoke('social:hide');
  },
  reloadSocialView(platform) {
    return ipcRenderer.invoke('social:reload', { platform });
  },
  openSocialExternal(platform) {
    return ipcRenderer.invoke('social:open-external', { platform });
  },
  setAutoTranslate(enabled) {
    return ipcRenderer.invoke('social:set-translate', { enabled: Boolean(enabled) });
  },
  setTranslatorSettings(settings) {
    return ipcRenderer.invoke('social:set-translator-settings', settings || {});
  },
  scanTranslations(platform) {
    return ipcRenderer.invoke('social:scan-translations', { platform });
  },
  injectDraftText(platform, text) {
    return ipcRenderer.invoke('social:inject-text', { platform, text: String(text ?? '') });
  },
  sendTranslateResult(reqId, translated, error) {
    ipcRenderer.send('social:translate-res', {
      reqId: String(reqId),
      translated: typeof translated === 'string' ? translated : null,
      error: error ? String(error) : undefined,
    });
  },
  onActiveChatChanged(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('social:chat-changed', handler);
    return () => ipcRenderer.removeListener('social:chat-changed', handler);
  },
  onTranslateRequest(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('social:translate-req', handler);
    return () => ipcRenderer.removeListener('social:translate-req', handler);
  },
  onViewStatusChanged(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('social:view-status', handler);
    return () => ipcRenderer.removeListener('social:view-status', handler);
  },
});

contextBridge.exposeInMainWorld('globalCrmDesktop', bridge);
