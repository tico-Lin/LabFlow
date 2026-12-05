// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v1.0.0 — Cross-Platform Release & Web Portable Packager
 *
 * Usage:
 *   node scripts/build-release.mjs --server-only   # Build dist/ + dist-server/server.cjs (for Electron / prod)
 *   node scripts/build-release.mjs                 # Build dist/ + dist-server/server.cjs + release/LabFlow-<ver>-web-portable.zip
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { build as esbuild } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
const VERSION = String(pkgJson.version || '1.0.0');
const SERVER_ONLY = process.argv.includes('--server-only');

// ---------------------------------------------------------------------------
// 1. Standard PKZIP (Deflate + IEEE 802.3 CRC-32 + Unix permissions) writer
// ---------------------------------------------------------------------------
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeDosTimeDate(date) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    (Math.floor(date.getSeconds() / 2) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function buildZipBuffer(entries) {
  const now = new Date();
  const { dosTime, dosDate } = encodeDosTimeDate(now);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.zipPath.replace(/\\/g, '/'), 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const payload = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(raw);
    const unixMode = entry.executable ? 0o100755 : 0o100644;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(checksum, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBytes.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBytes, payload);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(0x031e, 4); // Unix + PKZIP 3.0
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(checksum, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBytes.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE((unixMode << 16) >>> 0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBytes);
    offset += lfh.length + nameBytes.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function collectDirectoryEntries(baseDir, zipRootPrefix) {
  const results = [];
  const walk = (dir) => {
    const dirents = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const d of dirents) {
      const fullPath = path.join(dir, d.name);
      if (d.isDirectory()) {
        walk(fullPath);
      } else if (d.isFile()) {
        const rel = path.relative(baseDir, fullPath).replace(/\\/g, '/');
        const st = fs.statSync(fullPath);
        const executable =
          (st.mode & 0o111) !== 0 || rel.endsWith('.sh') || rel.endsWith('.command');
        results.push({
          zipPath: zipRootPrefix ? `${zipRootPrefix}/${rel}` : rel,
          data: fs.readFileSync(fullPath),
          executable,
        });
      }
    }
  };
  walk(baseDir);
  return results;
}

function runViteBuild() {
  console.log('[LabFlow Release] Step 1/3: Building frontend bundle (npm run build)...');
  const isWin = process.platform === 'win32';
  const res = spawnSync(isWin ? 'npm.cmd' : 'npm', ['run', 'build'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: isWin,
  });
  if (res.error || res.status !== 0) {
    const errDetail = res.error?.message ? ` (${res.error.message})` : '';
    throw new Error(`Frontend build failed with exit code ${res.status ?? 'unknown'}${errDetail}`);
  }
}

async function bundleServerCjs() {
  console.log('[LabFlow Release] Step 2/3: Bundling standalone Node backend (dist-server/server.cjs)...');
  const outDir = path.join(ROOT_DIR, 'dist-server');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'server.cjs');

  await esbuild({
    entryPoints: [path.join(ROOT_DIR, 'server.ts')],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    sourcemap: false,
    minify: false,
    external: ['vite', 'esbuild', 'fsevents'],
    logLevel: 'info',
  });

  const sizeKb = (fs.statSync(outFile).size / 1024).toFixed(1);
  console.log(`[LabFlow Release] Built dist-server/server.cjs (${sizeKb} KB)`);
}

function buildPortableLauncherScript() {
  return `// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');

const rootDir = __dirname;
const serverScript = path.join(rootDir, 'dist-server', 'server.cjs');
const dataDir = process.env.LABFLOW_DATA_DIR || path.join(rootDir, 'LabFlow-Data');
const distDir = path.join(rootDir, 'dist');

function openBrowser(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;

  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', parsed.href], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [parsed.href], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [parsed.href], { detached: true, stdio: 'ignore' }).unref();
  }
}

console.log('Starting LabFlow v${VERSION} (Web Portable)...');
console.log('Data directory:', dataDir);

const child = spawn(process.execPath, [serverScript], {
  cwd: rootDir,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    HOST: process.env.HOST || '127.0.0.1',
    PORT: process.env.PORT || '0',
    LABFLOW_AUTO_PORT: process.env.PORT ? '0' : '1',
    LABFLOW_DATA_DIR: dataDir,
    LABFLOW_DIST_DIR: distDir,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let opened = false;
let stdoutBuf = '';
child.stdout.on('data', (chunk) => {
  const text = chunk.toString('utf8');
  process.stdout.write(text);
  stdoutBuf += text;
  if (!opened) {
    const match = stdoutBuf.match(/LABFLOW_READY_URL=(http:\\/\\/[^\\s]+)/);
    if (match && match[1]) {
      opened = true;
      console.log('Opening LabFlow in your default browser:', match[1]);
      openBrowser(match[1]);
    }
  }
});

child.stderr.on('data', (chunk) => process.stderr.write(chunk));

const forwardSignal = (sig) => {
  try {
    child.kill(sig);
  } catch {
    // ignore
  }
};
process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));
child.on('exit', (code) => process.exit(code ?? 0));
`;
}

function buildWebPortableBundle() {
  console.log('[LabFlow Release] Step 3/3: Assembling Web Portable bundle and ZIP archive...');
  const releaseDir = path.join(ROOT_DIR, 'release');
  const portableDir = path.join(releaseDir, 'web-portable');
  fs.rmSync(portableDir, { recursive: true, force: true });
  fs.mkdirSync(portableDir, { recursive: true });

  // Copy dist/ (excluding any AI Studio dev attachments) and dist-server/server.cjs
  fs.cpSync(path.join(ROOT_DIR, 'dist'), path.join(portableDir, 'dist'), { recursive: true });
  fs.rmSync(path.join(portableDir, 'dist', 'assets', 'aistudio'), { recursive: true, force: true });
  fs.mkdirSync(path.join(portableDir, 'dist-server'), { recursive: true });
  fs.copyFileSync(
    path.join(ROOT_DIR, 'dist-server', 'server.cjs'),
    path.join(portableDir, 'dist-server', 'server.cjs')
  );

  // Copy .env.example and LICENSE if present
  for (const extra of ['.env.example', 'LICENSE']) {
    const src = path.join(ROOT_DIR, extra);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(portableDir, extra));
    }
  }

  // Write portable Node launcher helper
  fs.writeFileSync(path.join(portableDir, 'launch-portable.cjs'), buildPortableLauncherScript(), 'utf8');

  // Windows launcher (.bat, CRLF)
  const winBat = [
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    'where node >nul 2>nul',
    'if errorlevel 1 (',
    '  echo [LabFlow] Node.js 20+ is required for Web Portable mode.',
    '  echo Please install Node.js from https://nodejs.org or use LabFlow Desktop Portable.',
    '  pause',
    '  exit /b 1',
    ')',
    'set "LABFLOW_DATA_DIR=%~dp0LabFlow-Data"',
    'set "NODE_ENV=production"',
    'node "%~dp0launch-portable.cjs"',
    'endlocal',
    '',
  ].join('\r\n');
  fs.writeFileSync(path.join(portableDir, 'Start-LabFlow.bat'), winBat, 'utf8');

  // macOS double-click launcher (.command, LF + executable)
  const macCmd = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
    'cd "$SCRIPT_DIR"',
    'if ! command -v node >/dev/null 2>&1; then',
    '  echo "[LabFlow] Node.js 20+ is required for Web Portable mode (https://nodejs.org)."',
    '  exit 1',
    'fi',
    'export LABFLOW_DATA_DIR="$SCRIPT_DIR/LabFlow-Data"',
    'export NODE_ENV=production',
    'exec node "$SCRIPT_DIR/launch-portable.cjs"',
    '',
  ].join('\n');
  const macCmdPath = path.join(portableDir, 'Start-LabFlow.command');
  fs.writeFileSync(macCmdPath, macCmd, 'utf8');
  fs.chmodSync(macCmdPath, 0o755);

  // Linux launcher (.sh, LF + executable)
  const linuxSh = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
    'cd "$SCRIPT_DIR"',
    'if ! command -v node >/dev/null 2>&1; then',
    '  echo "[LabFlow] Node.js 20+ is required for Web Portable mode (https://nodejs.org)."',
    '  exit 1',
    'fi',
    'export LABFLOW_DATA_DIR="$SCRIPT_DIR/LabFlow-Data"',
    'export NODE_ENV=production',
    'exec node "$SCRIPT_DIR/launch-portable.cjs"',
    '',
  ].join('\n');
  const linuxShPath = path.join(portableDir, 'start-labflow.sh');
  fs.writeFileSync(linuxShPath, linuxSh, 'utf8');
  fs.chmodSync(linuxShPath, 0o755);

  // Quick-start portable README
  const portableReadme = [
    `LabFlow v${VERSION} — Web Portable Edition`,
    '===========================================',
    '',
    'Requirements: Node.js 20+ (no npm install required).',
    'All workspace files and encrypted vaults are stored locally inside ./LabFlow-Data/.',
    '',
    'How to launch:',
    '  - Windows : Double-click Start-LabFlow.bat',
    '  - macOS   : Double-click Start-LabFlow.command (or run: ./Start-LabFlow.command)',
    '  - Linux   : Run ./start-labflow.sh',
    '',
    'To keep a fixed port instead of auto-selecting an available port:',
    '  PORT=3000 node launch-portable.cjs',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(portableDir, 'README-PORTABLE.txt'), portableReadme, 'utf8');

  // Pack standard PKZIP archive
  const zipName = `LabFlow-${VERSION}-web-portable.zip`;
  const zipPath = path.join(releaseDir, zipName);
  const entries = collectDirectoryEntries(portableDir, `LabFlow-${VERSION}-web-portable`);
  const zipBuf = buildZipBuffer(entries);
  fs.writeFileSync(zipPath, zipBuf);

  const zipMb = (zipBuf.length / (1024 * 1024)).toFixed(2);
  console.log(`[LabFlow Release] Created ${path.relative(ROOT_DIR, zipPath)} (${zipMb} MB, ${entries.length} files)`);
}

async function main() {
  runViteBuild();
  await bundleServerCjs();
  if (!SERVER_ONLY) {
    buildWebPortableBundle();
  }
}

main().catch((err) => {
  console.error('[LabFlow Release] Build failed:', err);
  process.exit(1);
});
