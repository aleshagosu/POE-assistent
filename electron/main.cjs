const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let httpServer = null;

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

async function startEmbeddedBackend() {
  process.env.EXILEFORGE_ELECTRON = '1';
  process.env.EXILEFORGE_USER_DATA = app.getPath('userData');
  process.env.NODE_ENV = 'production';

  const appRoot = app.getAppPath();
  const serverBundlePath = path.join(appRoot, 'dist-electron', 'server.mjs');
  const distDir = path.join(appRoot, 'dist');

  const serverModule = await import(pathToFileURL(serverBundlePath).href);
  const { server, port } = await serverModule.startExileForgeServer({
    port: 0, // Bind to a free ephemeral loopback port
    host: '127.0.0.1',
    distDir,
    isProduction: true,
  });

  httpServer = server;
  return `http://127.0.0.1:${port}`;
}

function createWindow(targetUrl) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'ExileForge — PoB Ассистент для Path of Exile 1',
    backgroundColor: '#0B0D11',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open external HTTPS links in the system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore invalid external URLs
    }
    return { action: 'deny' };
  });

  mainWindow.loadURL(targetUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('exileforge:select-builds-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Выберите папку билдов Path of Building (Builds)',
    properties: ['openDirectory'],
  });
  if (result.canceled || !result.filePaths?.[0]) {
    return null;
  }
  return result.filePaths[0];
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  try {
    const targetUrl = process.env.ELECTRON_DEV_URL || (await startEmbeddedBackend());
    createWindow(targetUrl);
  } catch (err) {
    dialog.showErrorBox(
      'Ошибка запуска ExileForge',
      `Не удалось запустить встроенный сервер:\n${err instanceof Error ? err.message : String(err)}`
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (httpServer) {
    try {
      httpServer.close();
    } catch {
      // Ignore close error
    }
    httpServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
