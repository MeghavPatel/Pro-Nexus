import { app, BrowserWindow, ipcMain, Menu, screen } from 'electron';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { pathToFileURL } from 'url';
import { ProcessManager } from './processManager';

delete process.env.ELECTRON_RUN_AS_NODE;

let mainWindow: BrowserWindow | null = null;
let companionWindow: BrowserWindow | null = null;
let isExplicitQuitting = false;
const processMgr = new ProcessManager();
const SESSION_TOKEN = crypto.randomBytes(32).toString('hex');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DIST_INDEX_PATH = path.join(ROOT_DIR, 'frontend', 'dist', 'index.html');
const DIST_INDEX_URL = pathToFileURL(DIST_INDEX_PATH).href;
const hasDist = fs.existsSync(DIST_INDEX_PATH);
const isDev = process.env.NODE_ENV === 'development' || (!app.isPackaged && !hasDist);

function isTrustedUrl(url: string): boolean {
  const baseUrl = (url || '').split('#')[0];
  if (isDev) {
    return baseUrl.startsWith('http://localhost:5173/') || baseUrl === 'http://localhost:5173'
      || baseUrl.startsWith('http://127.0.0.1:5173/') || baseUrl === 'http://127.0.0.1:5173';
  }
  if (process.platform === 'win32') {
    return baseUrl.toLowerCase() === DIST_INDEX_URL.toLowerCase();
  }
  return baseUrl === DIST_INDEX_URL;
}

function isTrustedRendererFrame(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  if (!frame) return false;

  const fromMain =
    mainWindow !== null &&
    !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    frame === mainWindow.webContents.mainFrame;

  const fromCompanion =
    companionWindow !== null &&
    !companionWindow.isDestroyed() &&
    event.sender === companionWindow.webContents &&
    frame === companionWindow.webContents.mainFrame;

  if (!fromMain && !fromCompanion) return false;
  return isTrustedUrl(frame.url || '');
}

function installNavigationGuards(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedUrl(url)) {
      event.preventDefault();
    }
  });
}

const ALLOWED_COMPANION_ACTIONS = new Set(['voice_toggle', 'quick_prompt', 'open_main']);

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0B0C10',
    frame: true,
    titleBarStyle: 'default',
    autoHideMenuBar: true,
    title: 'NEXUS — Local-First Personal AI OS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    show: false,
  });

  mainWindow.setMenuBarVisibility(false);
  installNavigationGuards(mainWindow);

  if (isDev) {
    await mainWindow.loadURL('http://localhost:5173');
  } else {
    await mainWindow.loadFile(path.join(ROOT_DIR, 'frontend', 'dist', 'index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('close', (event) => {
    // If explicit exit requested, allow window to close and destroy
    if (isExplicitQuitting) {
      return;
    }

    // If companion is active and enabled, hide to companion instead of destroying window
    if (companionWindow && !companionWindow.isDestroyed()) {
      event.preventDefault();
      mainWindow?.hide();
      console.log('[Main] Main window hidden to Dynamic Island companion.');
    } else {
      // If companion is unavailable, full exit
      isExplicitQuitting = true;
      app.quit();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function createCompanionWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width } = primaryDisplay.workAreaSize;

  companionWindow = new BrowserWindow({
    width: 260,
    height: 60,
    x: Math.round((width - 260) / 2),
    y: 20,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    show: false,
  });

  installNavigationGuards(companionWindow);

  if (isDev) {
    await companionWindow.loadURL('http://localhost:5173/#companion');
  } else {
    await companionWindow.loadFile(
      path.join(ROOT_DIR, 'frontend', 'dist', 'index.html'),
      { hash: 'companion' }
    );
  }

  companionWindow.once('ready-to-show', () => {
    companionWindow?.show();
  });

  companionWindow.on('closed', () => {
    companionWindow = null;
  });
}

// IPC Handlers
ipcMain.handle('system:session-token', (event) => {
  if (!isTrustedRendererFrame(event)) {
    throw new Error('Unauthorized IPC token request');
  }
  return SESSION_TOKEN;
});

ipcMain.handle('system:health', async (event) => {
  if (!isTrustedRendererFrame(event)) {
    throw new Error('Unauthorized IPC request');
  }
  try {
    const res = await fetch('http://127.0.0.1:8765/api/system/health');
    return await res.json();
  } catch (err: any) {
    return { status: 'offline', error: err.message };
  }
});

ipcMain.handle('system:metrics', async (event) => {
  if (!isTrustedRendererFrame(event)) {
    throw new Error('Unauthorized IPC request');
  }
  try {
    const res = await fetch('http://127.0.0.1:8765/api/resources/metrics', {
      headers: { 'X-NEXUS-Token': SESSION_TOKEN }
    });
    return await res.json();
  } catch (err: any) {
    return { status: 'offline', error: err.message };
  }
});

ipcMain.on('app:exit', async (event) => {
  if (!isTrustedRendererFrame(event)) return;
  if (isExplicitQuitting) return;
  console.log('[Main] Explicit app exit requested by user.');
  isExplicitQuitting = true;
  await processMgr.stopAll();
  app.quit();
});

ipcMain.on('app:minimize', (event) => {
  if (!isTrustedRendererFrame(event)) return;
  mainWindow?.minimize();
});

ipcMain.on('companion:toggle', (event) => {
  if (!isTrustedRendererFrame(event)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
    mainWindow.focus();
  } else {
    createMainWindow();
  }
});

ipcMain.on('companion:resize', (event, expanded: unknown) => {
  if (!isTrustedRendererFrame(event)) return;
  if (typeof expanded !== 'boolean') return;
  if (!companionWindow || companionWindow.isDestroyed()) return;

  const { width } = screen.getPrimaryDisplay().workAreaSize;
  const targetWidth = expanded ? 340 : 260;
  const targetHeight = expanded ? 128 : 60;
  const x = Math.round((width - targetWidth) / 2);

  companionWindow.setResizable(true);
  companionWindow.setBounds({ x, y: 20, width: targetWidth, height: targetHeight });
  companionWindow.setResizable(false);
});

ipcMain.on('companion:action', (event, rawData: unknown) => {
  if (!isTrustedRendererFrame(event)) return;
  if (!rawData || typeof rawData !== 'object') return;

  const candidate = rawData as { action?: unknown; payload?: unknown };
  if (typeof candidate.action !== 'string' || !ALLOWED_COMPANION_ACTIONS.has(candidate.action)) {
    return;
  }

  const safePayload =
    candidate.payload === undefined ||
    typeof candidate.payload === 'string' ||
    typeof candidate.payload === 'boolean' ||
    typeof candidate.payload === 'number'
      ? candidate.payload
      : null;

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('companion:state-update', {
      action: candidate.action,
      payload: safePayload,
    });
  }
});

// App Lifecycle
app.whenReady().then(async () => {
  console.log('[Main] NEXUS Desktop Shell starting...');
  Menu.setApplicationMenu(null);
  // 1. Supervise backend process with in-memory session token
  await processMgr.startBackend(ROOT_DIR, SESSION_TOKEN);
  // 2. Create windows
  await createMainWindow();
  await createCompanionWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

// Clean exit handlers
app.on('before-quit', async () => {
  isExplicitQuitting = true;
  await processMgr.stopAll();
});

app.on('window-all-closed', async () => {
  await processMgr.stopAll();
  app.quit();
});

process.on('SIGINT', async () => {
  await processMgr.stopAll();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await processMgr.stopAll();
  process.exit(0);
});
