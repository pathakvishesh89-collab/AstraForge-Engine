'use strict';

/**
 * Context-isolated bridge between the editor renderer and the desktop host.
 * Only these capabilities are exposed — the renderer never sees Node or Electron.
 */

const { contextBridge, ipcRenderer } = require('electron');

const MENU_CHANNEL = 'menu:action';

contextBridge.exposeInMainWorld('astraDesktop', {
  isDesktop: true,
  platform: process.platform,
  versions: () => ipcRenderer.invoke('desktop:versions'),
  openScene: () => ipcRenderer.invoke('desktop:open-scene'),
  importModel: () => ipcRenderer.invoke('desktop:import-model'),
  saveScene: (payload) => ipcRenderer.invoke('desktop:save-scene', payload),
  showAbout: () => ipcRenderer.invoke('desktop:about'),
  onMenu: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, action) => callback(String(action));
    ipcRenderer.on(MENU_CHANNEL, handler);
    return () => ipcRenderer.removeListener(MENU_CHANNEL, handler);
  },
});
