// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow Desktop Shell (Electron Main Process)
 *
 * - Supports both Installer mode (OS userData/data) and Portable mode (LabFlow-Data beside executable).
 * - Starts the bundled dist-server/server.cjs on 127.0.0.1 with an ephemeral free port (PORT=0).
 * - Polls /api/v1/health before displaying the main 1440x900 window with strict context isolation.
 * - Routes external http(s) URLs (OAuth consent screens, literature DOIs, external docs) to the OS default browser.
 */

'use strict';

const { app, BrowserWindow, dialog, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

let mainWindow = null;
let serverProcess = null;
let appOrigin = '';
let isQuitting = false;

function isPortableMode() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_DIR) || process.argv.includes('--portable');
}

function resolveDataDir() {
  if (process.env.LABFLOW_DATA_DIR && process.env.LABFLOW_DATA_DIR.trim()) {
    return path.resolve(process.env.LABFLOW_DATA_DIR.trim());
  }
  if (isPortableMode()) {
    const portableRoot = process.env.PORTABLE_EXECUTABLE_DIR
      ? path.resolve(process.env.PORTABLE_EXECUTABLE_DIR)
      : path.dirname(app.getPath('exe'));
    return path.join(portableRoot, 'LabFlow-Data');
  }
  return path.join(app.getPath('userData'), 'data');
}

function resolveBundledPaths() {
  const unpackedBase = path.join(process.resourcesPath || '', 'app.asar.unpacked');
  const devBase = path.resolve(__dirname, '..');

  const serverCandidates = [
    path.join(unpackedBase, 'dist-server', 'server.cjs'),
    path.join(devBase, 'dist-server', 'server.cjs'),
  ];
  const distCandidates = [
    path.join(unpackedBase, 'dist'),
    path.join(devBase, 'dist'),
  ];

  const serverScript = serverCandidates.find((p) => fs.existsSync(p)) || serverCandidates[1];
  const distDir = distCandidates.find((p) => fs.existsSync(path.join(p, 'index.html'))) || distCandidates[1];

  return { serverScript, distDir };
}

function isSafeExternalHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isInternalAppUrl(rawUrl) {
  if (!appOrigin) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin === appOrigin;
  } catch {
    return false;
  }
}

function openExternalSafe(rawUrl) {
  if (!isSafeExternalHttpUrl(rawUrl)) return;
  const parsed = new URL(rawUrl);
  shell.openExternal(parsed.href).catch(() => undefined);
}

function probeHealth(baseUrl) {
  return new Promise((resolve) => {
    const req = http.get(`${baseUrl}/api/v1/health`, { timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForHealth(baseUrl, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await probeHealth(baseUrl)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function stopBackendProcess() {
  if (!serverProcess || serverProcess.killed) return;
  const proc = serverProcess;
  serverProcess = null;
  try {
    proc.kill('SIGTERM');
  } catch {
    // ignore
  }
  const timer = setTimeout(() => {
    try {
      if (!proc.killed) proc.kill('SIGKILL');
    } catch {
      // ignore
    }
  }, 2500);
  if (typeof timer.unref === 'function') timer.unref();
}

function startBackendServer() {
  return new Promise((resolve, reject) => {
    const { serverScript, distDir } = resolveBundledPaths();
    if (!fs.existsSync(serverScript)) {
      reject(new Error(`Bundled backend not found at ${serverScript}. Run "npm run build:server" first.`));
      return;
    }

    const dataDir = resolveDataDir();
    fs.mkdirSync(dataDir, { recursive: true });

    const child = spawn(process.execPath, [serverScript], {
      cwd: path.dirname(distDir),
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: '0',
        LABFLOW_AUTO_PORT: '1',
        LABFLOW_DATA_DIR: dataDir,
        LABFLOW_DIST_DIR: distDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    serverProcess = child;
    let resolved = false;
    let stdoutBuf = '';
    let stderrBuf = '';

    const startupTimer = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        reject(new Error(`LabFlow backend startup timed out.\n${stderrBuf}`));
      }
    }, 20000);

    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      if (!resolved) {
        const match = stdoutBuf.match(/LABFLOW_READY_URL=(http:\/\/127\.0\.0\.1:\d+)/);
        if (match && match[1]) {
          resolved = true;
          clearTimeout(startupTimer);
          resolve(match[1]);
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (!resolved) {
        resolved = true;
        clearTimeout(startupTimer);
        reject(err);
      }
    });

    child.on('exit', (code) => {
      if (!resolved) {
        resolved = true;
        clearTimeout(startupTimer);
        reject(new Error(`LabFlow backend exited prematurely (code ${code}).\n${stderrBuf}`));
      }
    });
  });
}

function createMainWindow(url) {
  appOrigin = new URL(url).origin;
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'LabFlow — 科研工作站 / Scientific Research Workstation',
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });

  // Intercept window.open / target="_blank" (e.g., OAuth consent, external DOIs)
  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (isInternalAppUrl(targetUrl)) {
      return { action: 'allow' };
    }
    openExternalSafe(targetUrl);
    return { action: 'deny' };
  });

  // Intercept top-level navigations away from the local LabFlow origin
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isInternalAppUrl(targetUrl)) {
      event.preventDefault();
      openExternalSafe(targetUrl);
    }
  });

  win.loadURL(url);
  win.on('closed', () => {
    mainWindow = null;
  });
  mainWindow = win;
}

const singleLock = app.requestSingleInstanceLock();
if (!singleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const readyUrl = await startBackendServer();
      const healthy = await waitForHealth(readyUrl, 15000);
      if (!healthy) {
        throw new Error(`LabFlow backend did not pass /api/v1/health at ${readyUrl}`);
      }
      createMainWindow(readyUrl);
    } catch (err) {
      dialog.showErrorBox(
        'LabFlow Startup Error',
        err instanceof Error ? err.message : String(err)
      );
      stopBackendProcess();
      app.quit();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    stopBackendProcess();
  });

  app.on('window-all-closed', () => {
    stopBackendProcess();
    if (process.platform !== 'darwin' || isQuitting) {
      app.quit();
    }
  });

  process.on('exit', () => {
    stopBackendProcess();
  });
}
