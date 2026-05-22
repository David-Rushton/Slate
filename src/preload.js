'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Expose a controlled API surface to the renderer process.
// Expanded in subsequent build sections.
contextBridge.exposeInMainWorld('electronAPI', {
  platform:     process.platform,
  openExternal: url => ipcRenderer.invoke('open-external', url),
  // Fired by main process when a hotkey is intercepted inside a webview
  onHotkey:     cb  => ipcRenderer.on('hotkey', (_e, data) => cb(data))
});
