'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Expose a controlled API surface to the renderer process.
// Expanded in subsequent build sections.
contextBridge.exposeInMainWorld('electronAPI', {
  platform:           process.platform,
  openExternal:       url => ipcRenderer.invoke('open-external', url),
  // Fired by main process when a hotkey is intercepted inside a webview
  onHotkey:           cb  => ipcRenderer.on('hotkey',            (_e, data) => cb(data)),
  // Fired by main process when a webview's setWindowOpenHandler triggers
  onWebviewNewWindow: cb  => ipcRenderer.on('webview-new-window', (_e, data) => cb(data)),
  // Fired by main process when Ctrl+L is pressed inside a webview
  onFocusSearchBar:   cb  => ipcRenderer.on('focus-search-bar',  ()         => cb()),
});
