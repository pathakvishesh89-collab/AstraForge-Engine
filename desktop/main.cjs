'use strict';

/**
 * AstraForge Engine — desktop host.
 *
 * Owns the native window, application menu, file dialogs and window-state
 * persistence. The renderer is the same editor bundle the browser build uses;
 * it talks to this process through the context-isolated preload bridge.
 */

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');

const APP_NAME = 'AstraForge Engine';
const DEV_URL = process.env.ASTRA_DEV_URL || '';
const isDev = Boolean(DEV_URL);
// Headless verification mode used by CI: boot the packaged bundle, prove the
// editor mounted and obtained a WebGL2 context, print the result, exit.
const SMOKE_TEST = process.env.ASTRA_SMOKE_TEST === '1';

app.setName(APP_NAME);

// Prefer the discrete GPU and allow WebGL on blocklisted/virtual adapters so the
// editor still boots on laptops, VMs and CI images.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

let mainWindow = null;
let lastScenePath = null;

// --------------------------------------------------------------- window state

const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState() {
  try {
    const raw = fsSync.readFileSync(stateFile(), 'utf8');
    const state = JSON.parse(raw);
    if (state && Number.isFinite(state.width) && Number.isFinite(state.height)) return state;
  } catch {
    /* first launch */
  }
  return { width: 1680, height: 980, maximized: false };
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const bounds = win.getNormalBounds();
    fsSync.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fsSync.writeFileSync(
      stateFile(),
      JSON.stringify({ ...bounds, maximized: win.isMaximized() }, null, 2),
      'utf8',
    );
  } catch {
    /* non-fatal */
  }
}

// ---------------------------------------------------------------- application

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

function sendMenu(action) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('menu:action', action);
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [];

  if (isMac) {
    template.push({
      label: APP_NAME,
      submenu: [
        { label: `About ${APP_NAME}`, click: () => sendMenu('about') },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }

  template.push({
    label: '&File',
    submenu: [
      { label: 'New Scene', accelerator: 'CmdOrCtrl+N', click: () => sendMenu('new-scene') },
      { label: 'Open Scene…', accelerator: 'CmdOrCtrl+O', click: () => sendMenu('open-scene') },
      { label: 'Import Model… (glTF / GLB)', accelerator: 'CmdOrCtrl+I', click: () => sendMenu('import-model') },
      { type: 'separator' },
      { label: 'Save Scene', accelerator: 'CmdOrCtrl+S', click: () => sendMenu('save-scene') },
      { label: 'Save Scene As…', accelerator: 'CmdOrCtrl+Shift+S', click: () => sendMenu('save-scene-as') },
      { label: 'Export Scene…', accelerator: 'CmdOrCtrl+E', click: () => sendMenu('export-scene') },
      { type: 'separator' },
      { label: 'Load Foundry Demo', click: () => sendMenu('load-demo') },
      { type: 'separator' },
      isMac ? { role: 'close' } : { role: 'quit', label: 'Exit' },
    ],
  });

  template.push({
    label: '&Edit',
    submenu: [
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => sendMenu('undo') },
      { label: 'Redo', accelerator: 'CmdOrCtrl+Y', click: () => sendMenu('redo') },
      { type: 'separator' },
      { label: 'Duplicate', accelerator: 'CmdOrCtrl+D', click: () => sendMenu('duplicate') },
      { label: 'Delete', accelerator: 'Delete', click: () => sendMenu('delete') },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
      { type: 'separator' },
      { label: 'Reload Interface', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.webContents.reload() },
      { role: 'toggleDevTools' },
    ],
  });

  template.push({
    label: '&View',
    submenu: [
      { label: 'Play / Pause', accelerator: 'F5', click: () => sendMenu('play-toggle') },
      { label: 'Stop', accelerator: 'Shift+F5', click: () => sendMenu('stop') },
      { type: 'separator' },
      { label: 'Focus Selection', accelerator: 'F', click: () => sendMenu('focus') },
      { label: 'Scene Environment', click: () => sendMenu('environment') },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  });

  template.push({
    label: '&Help',
    submenu: [
      { label: 'Keyboard Shortcuts', accelerator: 'F1', click: () => sendMenu('shortcuts') },
      { label: 'Scripting API', click: () => sendMenu('scripting-docs') },
      { type: 'separator' },
      {
        label: 'Documentation',
        click: () => shell.openExternal('https://github.com/pathakvishesh89-collab/AstraForge-Engine#readme'),
      },
      {
        label: 'Report an Issue',
        click: () => shell.openExternal('https://github.com/pathakvishesh89-collab/AstraForge-Engine/issues'),
      },
      { type: 'separator' },
      { label: `About ${APP_NAME}`, click: () => sendMenu('about') },
    ],
  });

  return Menu.buildFromTemplate(template);
}

function createWindow() {
  const state = loadWindowState();
  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: Number.isFinite(state.x) ? state.x : undefined,
    y: Number.isFinite(state.y) ? state.y : undefined,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    backgroundColor: '#06090d',
    title: APP_NAME,
    icon: path.join(__dirname, 'resources', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  if (state.maximized && !SMOKE_TEST) mainWindow.maximize();

  mainWindow.once('ready-to-show', () => {
    if (SMOKE_TEST) return;
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('close', () => saveWindowState(mainWindow));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Never let the renderer spawn arbitrary windows; open links externally.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL() && /^https?:\/\//i.test(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  const indexFile = path.join(__dirname, '..', 'dist', 'index.html');
  if (isDev) {
    mainWindow.loadURL(DEV_URL);
  } else {
    mainWindow.loadFile(indexFile).catch((err) => {
      dialog.showErrorBox(
        'AstraForge failed to start',
        `Could not load ${indexFile}.\n\n${err?.message ?? err}\n\nRun "npm run build" before launching the desktop app.`,
      );
      app.quit();
    });
  }

  if (SMOKE_TEST) attachSmokeTest(mainWindow);

  return mainWindow;
}

function attachSmokeTest(win) {
  const finish = (code, payload) => {
    console.log(`[smoke] ${JSON.stringify(payload)}`);
    setTimeout(() => app.exit(code), 100);
  };
  const timer = setTimeout(() => finish(1, { ok: false, error: 'renderer did not settle in time' }), 60000);

  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) console.log('[renderer]', message);
  });

  win.webContents.once('did-finish-load', async () => {
    try {
      const result = await win.webContents.executeJavaScript(
        `(async () => {
          const deadline = Date.now() + 45000;
          const appEl = document.getElementById('app');
          while (Date.now() < deadline && (!appEl || appEl.childElementCount === 0)) {
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
          const canvas = document.querySelector('#app canvas');
          let webgl2 = false;
          if (canvas) {
            const gl = canvas.getContext('webgl2');
            webgl2 = Boolean(gl) && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
          }
          return {
            appMounted: Boolean(appEl) && appEl.childElementCount > 0,
            canvas: Boolean(canvas),
            webgl2,
            title: document.title,
            bodyText: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 260),
          };
        })()`,
        true,
      );
      clearTimeout(timer);
      const ok = Boolean(result.appMounted && result.canvas && result.webgl2);
      finish(ok ? 0 : 1, { ok, ...result });
    } catch (err) {
      clearTimeout(timer);
      finish(1, { ok: false, error: String(err) });
    }
  });
}

// ---------------------------------------------------------------------- IPC

ipcMain.handle('desktop:open-scene', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open AstraForge Scene',
    properties: ['openFile'],
    filters: [
      { name: 'AstraForge Scene', extensions: ['json', 'astra'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  try {
    const text = await fs.readFile(filePath, 'utf8');
    lastScenePath = filePath;
    return { name: path.basename(filePath), path: filePath, text };
  } catch (err) {
    return { name: path.basename(filePath), path: filePath, text: '', error: String(err) };
  }
});

ipcMain.handle('desktop:import-model', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import 3D Model',
    properties: ['openFile'],
    filters: [
      { name: '3D Models', extensions: ['glb', 'gltf'] },
      { name: 'glTF Binary', extensions: ['glb'] },
      { name: 'glTF JSON', extensions: ['gltf'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  try {
    const buffer = await fs.readFile(filePath);
    return {
      name: path.basename(filePath),
      path: filePath,
      base64: buffer.toString('base64'),
    };
  } catch (err) {
    return { name: path.basename(filePath), path: filePath, base64: '', error: String(err) };
  }
});

ipcMain.handle('desktop:save-scene', async (_event, payload) => {
  const data = payload && typeof payload === 'object' ? payload : {};
  const text = typeof data.text === 'string' ? data.text : '';
  if (!text) return { saved: false, error: 'Nothing to save' };
  let target = data.forceDialog ? null : lastScenePath;
  if (!target) {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save AstraForge Scene',
      defaultPath: data.suggestedName || 'scene.astra.json',
      filters: [{ name: 'AstraForge Scene', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return { saved: false, canceled: true };
    target = result.filePath;
  }
  try {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, text, 'utf8');
    lastScenePath = target;
    return { saved: true, path: target, name: path.basename(target) };
  } catch (err) {
    return { saved: false, error: String(err) };
  }
});

ipcMain.handle('desktop:versions', () => ({
  app: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  platform: process.platform,
  arch: process.arch,
}));

ipcMain.handle('desktop:about', async () => {
  await dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: `About ${APP_NAME}`,
    message: APP_NAME,
    detail: [
      `Version ${app.getVersion()}`,
      `Electron ${process.versions.electron} · Chromium ${process.versions.chrome}`,
      `Node ${process.versions.node} · ${process.platform} ${process.arch}`,
      '',
      'Realtime 3D engine and editor built from scratch in TypeScript + WebGL2.',
      'Copyright © 2026 AstraForge. All rights reserved.',
    ].join('\n'),
    buttons: ['Close'],
  });
  return true;
});

// ------------------------------------------------------------------- lifecycle

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('dev.astraforge.engine');
  Menu.setApplicationMenu(buildMenu());
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  saveWindowState(mainWindow);
});

process.on('uncaughtException', (err) => {
  try {
    dialog.showErrorBox('AstraForge crashed', String(err && err.stack ? err.stack : err));
  } catch {
    /* ignore */
  }
});
