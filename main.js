'use strict';

const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');

function createWindow () {
  const isMac = process.platform === 'darwin';

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 600,
    minHeight: 400,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    titleBarOverlay: isMac ? false : {
      color: '#141414',
      symbolColor: '#cccccc',
      height: 40
    },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'src', 'preload.js'),
      webviewTag: true
    }
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));

  // F12 opens DevTools for the main renderer window
  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') {
      win.webContents.toggleDevTools();
    }
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ── IPC handlers ────────────────────────────────────────────────────────────

// Open a URL in the system default browser.
// Only http/https URLs are forwarded to prevent arbitrary protocol execution.
ipcMain.handle('open-external', (_event, url) => {
  if (/^https?:\/\//i.test(url)) return shell.openExternal(url);
});

// ── Security ────────────────────────────────────────────────────────────────

app.on('web-contents-created', (_event, contents) => {
  // Ensure webviews never receive node integration, regardless of what the
  // renderer requests when attaching them.
  contents.on('will-attach-webview', (_e, webPreferences) => {
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
  });

  // Forward alt+arrow hotkeys from webviews to the main renderer so that
  // resize and focus-move work even when a webview has keyboard focus.
  if (contents.getType() === 'webview') {
    contents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.alt &&
          ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(input.key)) {
        event.preventDefault();
        const mainWin = BrowserWindow.getAllWindows().find(w => !w.isDestroyed());
        if (mainWin) mainWin.webContents.send('hotkey', { key: input.key, shift: input.shift });
      }
      if (input.type === 'keyDown' && input.control && input.key === 'l') {
        event.preventDefault();
        const mainWin = BrowserWindow.getAllWindows().find(w => !w.isDestroyed());
        if (mainWin) mainWin.webContents.send('focus-search-bar');
      }
    });

    // In Electron v12+ window.open / ctrl+click / shift+click go through
    // setWindowOpenHandler rather than the legacy 'new-window' DOM event.
    // Return { action: 'deny' } to prevent a pop-out BrowserWindow, then
    // tell the renderer to open the URL in a new pane or the system browser.
    //   disposition 'new-window'  → shift+click → system browser
    //   all other dispositions   → ctrl+click, target=_blank → new pane
    contents.setWindowOpenHandler(({ url, disposition }) => {
      const mainWin = BrowserWindow.getAllWindows().find(w => !w.isDestroyed());
      if (mainWin) mainWin.webContents.send('webview-new-window', { url, disposition });
      return { action: 'deny' };
    });
  }

  // Prevent the main renderer window from navigating away from the local app
  // shell.  Webview web-contents have type 'webview' and are intentionally
  // excluded from this restriction.
  if (contents.getType() === 'window') {
    contents.on('will-navigate', (event, url) => {
      if (!url.startsWith('file://')) event.preventDefault();
    });
  }
});
