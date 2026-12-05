#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';

function parseArgs(argv) {
  const opts = {
    role: 'experimenter',
    zfsPool: 'tank/labflow/raw_immutable',
    ollamaUrl: 'http://127.0.0.1:11434',
    port: 3000,
    dryRun: false,
    json: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg.startsWith('--role=')) {
      opts.role = arg.slice('--role='.length);
    } else if (arg === '--role' && argv[i + 1]) {
      opts.role = argv[++i];
    } else if (arg.startsWith('--zfs-pool=')) {
      opts.zfsPool = arg.slice('--zfs-pool='.length);
    } else if (arg === '--zfs-pool' && argv[i + 1]) {
      opts.zfsPool = argv[++i];
    } else if (arg.startsWith('--ollama-url=')) {
      opts.ollamaUrl = arg.slice('--ollama-url='.length);
    } else if (arg === '--ollama-url' && argv[i + 1]) {
      opts.ollamaUrl = argv[++i];
    } else if (arg.startsWith('--port=')) {
      opts.port = Number(arg.slice('--port='.length)) || 3000;
    } else if (arg === '--port' && argv[i + 1]) {
      opts.port = Number(argv[++i]) || 3000;
    }
  }

  if (!['experimenter', 'advisor', 'cloud-hub'].includes(opts.role)) {
    throw new Error(`Invalid --role "${opts.role}". Must be experimenter | advisor | cloud-hub.`);
  }
  return opts;
}

function checkBinary(cmd) {
  try {
    execSync(`${cmd} --version`, { stdio: 'ignore', timeout: 1500 });
    return true;
  } catch {
    return false;
  }
}

export function buildInstallManifest(opts) {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const vaultSecretHint = `lfv_${crypto.randomBytes(12).toString('hex')}`;
  const hasDocker = checkBinary('docker');
  const hasZfs = checkBinary('zfs');

  return {
    installer: 'labflow-installer/v8.0',
    ok: nodeMajor >= 20,
    dryRun: Boolean(opts.dryRun),
    platform: `${os.platform()}-${os.arch()}`,
    nodeVersion: process.version,
    role: opts.role,
    port: opts.port,
    zfsPool: opts.zfsPool,
    ollamaUrl: opts.ollamaUrl,
    prerequisites: {
      nodeSupported: nodeMajor >= 20,
      dockerAvailable: hasDocker,
      zfsCliAvailable: hasZfs,
      zfsMode: hasZfs ? 'native-zfs-dataset' : 'immutable-local-mirror-fallback',
    },
    directories: [
      path.resolve(process.cwd(), 'data', 'vault'),
      path.resolve(process.cwd(), 'data', 'drive_sync'),
    ],
    envTemplate: {
      PORT: String(opts.port),
      LABFLOW_ROLE: opts.role,
      LABFLOW_ZFS_POOL: opts.zfsPool,
      OLLAMA_URL: opts.ollamaUrl,
      LABFLOW_VAULT_SECRET: vaultSecretHint,
    },
    launchCommand: `npx tsx server.ts --port ${opts.port}`,
    dockerComposeCommand: 'docker compose up -d --build',
  };
}

const isMain = process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]));

if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const manifest = buildInstallManifest(opts);

    if (!opts.dryRun) {
      for (const dir of manifest.directories) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const envPath = path.resolve(process.cwd(), '.env.labflow');
      const envLines = Object.entries(manifest.envTemplate)
        .map(([k, v]) => `${k}=${v}`)
        .join('\n');
      fs.writeFileSync(envPath, `${envLines}\n`, 'utf-8');
    }

    if (opts.dryRun || opts.json) {
      console.log(JSON.stringify(manifest, null, 2));
    } else {
      console.log(`[LabFlow v8.0 Installer] Provisioned role=${manifest.role} port=${manifest.port}`);
      console.log(`  ZFS Pool : ${manifest.zfsPool} (${manifest.prerequisites.zfsMode})`);
      console.log(`  Ollama   : ${manifest.ollamaUrl}`);
      console.log(`  Launch   : ${manifest.launchCommand}`);
    }
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    process.exit(1);
  }
}
