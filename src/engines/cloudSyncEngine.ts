// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v14.0 — Pure TypeScript 3-Way Bidirectional Cloud Sync Engine
 * Zero external dependencies. Deterministic 3-way diff (Base vs Local vs Remote),
 * conflict resolution policies, safe conflict copy naming, and filename/path sanitization.
 */

export type CloudProviderId = 'google_drive' | 'onedrive';
export type CloudSyncTargetId = CloudProviderId | 'local_mirror';

export type SyncDirection = 'bidirectional' | 'push_only' | 'pull_only';
export type SyncConflictPolicy = 'keep_both' | 'keep_local' | 'keep_remote';
export type GoogleDriveScopeMode = 'drive.file' | 'drive';

export type SyncDiffAction =
  | 'unchanged'
  | 'push_create'
  | 'push_update'
  | 'pull_create'
  | 'pull_update'
  | 'conflict';

export interface CloudAccountStatus {
  provider: CloudProviderId;
  connected: boolean;
  hasOAuthConfig: boolean;
  configSource: 'vault' | 'env' | 'none';
  clientIdPreview?: string;
  scopeMode?: GoogleDriveScopeMode;
  email?: string;
  displayName?: string;
  quotaUsedBytes?: number;
  quotaTotalBytes?: number;
  tokenExpiresAt?: string;
  redirectUri: string;
  statusMessage: string;
}

export interface CloudRemoteItem {
  id: string;
  name: string;
  relativePath: string;
  isFolder: boolean;
  sizeBytes: number;
  mimeType?: string;
  modifiedAt: string;
  mtimeMs: number;
  etag?: string;
  checksum?: string;
  parentId?: string;
  webUrl?: string;
}

export interface SyncProfile {
  id: string;
  name: string;
  provider: CloudSyncTargetId;
  remoteFolderId: string;
  remoteFolderPath: string;
  direction: SyncDirection;
  autoIntervalMin: 0 | 1 | 5 | 15;
  conflictPolicy: SyncConflictPolicy;
  lastSyncedAt?: string;
  createdAt: string;
}

export interface SyncManifestEntry {
  relativePath: string;
  remoteId: string;
  localSha256: string;
  remoteChecksum: string;
  localMtimeMs: number;
  remoteMtimeMs: number;
  etag?: string;
  sizeBytes: number;
  updatedAt?: string;
}

export interface LocalSyncFileInput {
  relativePath: string;
  name: string;
  sha256: string;
  sizeBytes: number;
  mtimeMs: number;
  vaultFileId?: string;
  mimeType?: string;
}

export interface SyncPlanItem {
  relativePath: string;
  action: SyncDiffAction;
  reason: string;
  localFile?: LocalSyncFileInput;
  remoteFile?: CloudRemoteItem;
  baseEntry?: SyncManifestEntry;
  resolvedPolicy?: SyncConflictPolicy;
  conflictCopyName?: string;
  sourceLocalPath?: string;
}

export interface SyncPlanSummary {
  unchanged: number;
  pushCreate: number;
  pushUpdate: number;
  pullCreate: number;
  pullUpdate: number;
  conflict: number;
  total: number;
}

export interface SyncPlanResult {
  items: SyncPlanItem[];
  summary: SyncPlanSummary;
}

export interface SyncAuditLogEntry {
  id: string;
  timestamp: string;
  profileId?: string;
  provider: CloudSyncTargetId;
  action:
    | 'oauth_connect'
    | 'oauth_disconnect'
    | 'config_save'
    | 'pull'
    | 'push'
    | 'sync_execute'
    | 'conflict_resolve'
    | 'mkdir';
  status: 'ok' | 'partial' | 'error';
  summary: string;
  details?: {
    pushed?: number;
    pulled?: number;
    conflicts?: number;
    fileName?: string;
    error?: string;
  };
}

const WINDOWS_RESERVED_NAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
]);

/**
 * Sanitizes a single cloud filename for cross-platform safety (Windows, macOS, OneDrive, Google Drive).
 * Blocks path traversal sequences, control characters, illegal path delimiters, and reserved OS names.
 */
export function sanitizeCloudFileName(name: string): string {
  const raw = String(name ?? '').trim();
  // Strip any directory prefix / traversal segments first
  const leaf = raw
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .pop();

  let cleaned = (leaf ?? '')
    // Replace control characters (0x00-0x1f, 0x7f) and Windows/OneDrive forbidden characters
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    // Collapse consecutive dots that could confuse parsers
    .replace(/\.{2,}/g, '.')
    // Trim leading/trailing whitespace and trailing dots
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 180);

  if (!cleaned) {
    cleaned = 'untitled_file';
  }

  const dotIdx = cleaned.indexOf('.');
  const stem = (dotIdx >= 0 ? cleaned.slice(0, dotIdx) : cleaned).toLowerCase();
  if (WINDOWS_RESERVED_NAMES.has(stem)) {
    cleaned = `_${cleaned}`;
  }

  return cleaned;
}

/**
 * Validates that a relative path is safe (no traversal, no absolute path, no drive prefix, no illegal chars).
 */
export function isSafeRelativePath(p: string): boolean {
  if (typeof p !== 'string') return false;
  const trimmed = p.trim();
  if (!trimmed || trimmed.length > 255) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(trimmed)) return false;
  if (/[\x00-\x1f\x7f<>:"\\|?*]/.test(trimmed)) return false;

  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') return false;
    if (seg.endsWith('.') || seg.endsWith(' ')) return false;
    const dotIdx = seg.indexOf('.');
    const stem = (dotIdx >= 0 ? seg.slice(0, dotIdx) : seg).toLowerCase();
    if (WINDOWS_RESERVED_NAMES.has(stem)) return false;
  }

  return true;
}

/**
 * Builds a collision-safe conflict copy filename for `keep_both` conflict resolution.
 * Example: `MnO_50kX.tif` -> `MnO_50kX (local-conflict-20261126-1415).tif`
 */
export function buildConflictCopyName(
  fileName: string,
  side: 'local' | 'remote',
  timestampIso?: string
): string {
  const safeName = sanitizeCloudFileName(fileName);
  const dt = timestampIso ? new Date(timestampIso) : new Date();
  const validDate = Number.isNaN(dt.getTime()) ? new Date() : dt;

  const yyyy = String(validDate.getUTCFullYear());
  const mm = String(validDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(validDate.getUTCDate()).padStart(2, '0');
  const hh = String(validDate.getUTCHours()).padStart(2, '0');
  const min = String(validDate.getUTCMinutes()).padStart(2, '0');
  const stamp = `${yyyy}${mm}${dd}-${hh}${min}`;

  const dotIdx = safeName.lastIndexOf('.');
  if (dotIdx > 0 && dotIdx < safeName.length - 1) {
    const base = safeName.slice(0, dotIdx);
    const ext = safeName.slice(dotIdx);
    return `${base} (${side}-conflict-${stamp})${ext}`;
  }
  return `${safeName} (${side}-conflict-${stamp})`;
}

function normalizeKey(relativePath: string): string {
  return relativePath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
}

function hashesMatch(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function hasRemoteChangedSinceBase(remote: CloudRemoteItem, base: SyncManifestEntry): boolean {
  if (remote.checksum && base.remoteChecksum) {
    return !hashesMatch(remote.checksum, base.remoteChecksum);
  }
  if (remote.etag && base.etag) {
    return remote.etag !== base.etag;
  }
  return Math.abs(remote.mtimeMs - base.remoteMtimeMs) > 1500 || remote.sizeBytes !== base.sizeBytes;
}

function hasLocalChangedSinceBase(local: LocalSyncFileInput, base: SyncManifestEntry): boolean {
  if (local.sha256 && base.localSha256) {
    return !hashesMatch(local.sha256, base.localSha256);
  }
  return Math.abs(local.mtimeMs - base.localMtimeMs) > 1500 || local.sizeBytes !== base.sizeBytes;
}

/**
 * Strict 3-Way Diff Engine (Base Manifest vs Local Workspace vs Remote Cloud Folder).
 * Guarantees deterministic action classification and NEVER silently overwrites when both
 * sides modified the same file with differing content hashes.
 */
export function computeSyncPlan(
  baseEntries: SyncManifestEntry[],
  localFiles: LocalSyncFileInput[],
  remoteFiles: CloudRemoteItem[],
  direction: SyncDirection = 'bidirectional'
): SyncPlanResult {
  const baseMap = new Map<string, SyncManifestEntry>();
  for (const b of baseEntries) {
    const key = normalizeKey(b.relativePath);
    if (key) baseMap.set(key, b);
  }

  const localMap = new Map<string, LocalSyncFileInput>();
  for (const l of localFiles) {
    const key = normalizeKey(l.relativePath || l.name);
    if (key && isSafeRelativePath(key)) localMap.set(key, { ...l, relativePath: key });
  }

  const remoteMap = new Map<string, CloudRemoteItem>();
  for (const r of remoteFiles) {
    if (r.isFolder) continue;
    const key = normalizeKey(r.relativePath || r.name);
    if (key && isSafeRelativePath(key)) remoteMap.set(key, { ...r, relativePath: key });
  }

  const allPaths = Array.from(
    new Set([...localMap.keys(), ...remoteMap.keys()])
  ).sort((a, b) => a.localeCompare(b));

  const items: SyncPlanItem[] = [];

  for (const relPath of allPaths) {
    const base = baseMap.get(relPath);
    const local = localMap.get(relPath);
    const remote = remoteMap.get(relPath);

    // Case 1: Local only (not on remote)
    if (local && !remote) {
      if (direction === 'pull_only') {
        items.push({
          relativePath: relPath,
          action: 'unchanged',
          reason: 'Local-only file skipped in pull_only mode',
          localFile: local,
          baseEntry: base,
        });
      } else {
        items.push({
          relativePath: relPath,
          action: 'push_create',
          reason: base ? 'Local file exists while remote copy is missing; re-uploading' : 'New local workspace file to upload',
          localFile: local,
          baseEntry: base,
        });
      }
      continue;
    }

    // Case 2: Remote only (not on local)
    if (remote && !local) {
      if (direction === 'push_only') {
        items.push({
          relativePath: relPath,
          action: 'unchanged',
          reason: 'Remote-only file skipped in push_only mode',
          remoteFile: remote,
          baseEntry: base,
        });
      } else {
        items.push({
          relativePath: relPath,
          action: 'pull_create',
          reason: base ? 'Remote file exists while local copy is missing; downloading' : 'New cloud file to download into LabFileVault',
          remoteFile: remote,
          baseEntry: base,
        });
      }
      continue;
    }

    // Case 3: Both Local and Remote exist
    if (local && remote) {
      // Identical content checksum -> always unchanged
      if (hashesMatch(local.sha256, remote.checksum)) {
        items.push({
          relativePath: relPath,
          action: 'unchanged',
          reason: 'Local and remote checksums match identically',
          localFile: local,
          remoteFile: remote,
          baseEntry: base,
        });
        continue;
      }

      if (!base) {
        // Both sides created same filename independently without prior manifest
        if (direction === 'push_only') {
          items.push({
            relativePath: relPath,
            action: 'push_update',
            reason: 'Unlinked duplicate resolved as upload in push_only mode',
            localFile: local,
            remoteFile: remote,
          });
        } else if (direction === 'pull_only') {
          items.push({
            relativePath: relPath,
            action: 'pull_update',
            reason: 'Unlinked duplicate resolved as download in pull_only mode',
            localFile: local,
            remoteFile: remote,
          });
        } else {
          items.push({
            relativePath: relPath,
            action: 'conflict',
            reason: 'Both local and remote created this file independently with different contents',
            localFile: local,
            remoteFile: remote,
          });
        }
        continue;
      }

      const localChanged = hasLocalChangedSinceBase(local, base);
      const remoteChanged = hasRemoteChangedSinceBase(remote, base);

      if (!localChanged && !remoteChanged) {
        items.push({
          relativePath: relPath,
          action: 'unchanged',
          reason: 'Neither local nor remote changed since last sync',
          localFile: local,
          remoteFile: remote,
          baseEntry: base,
        });
      } else if (localChanged && !remoteChanged) {
        if (direction === 'pull_only') {
          items.push({
            relativePath: relPath,
            action: 'unchanged',
            reason: 'Local modification skipped in pull_only mode',
            localFile: local,
            remoteFile: remote,
            baseEntry: base,
          });
        } else {
          items.push({
            relativePath: relPath,
            action: 'push_update',
            reason: 'Local file modified since last sync',
            localFile: local,
            remoteFile: remote,
            baseEntry: base,
          });
        }
      } else if (!localChanged && remoteChanged) {
        if (direction === 'push_only') {
          items.push({
            relativePath: relPath,
            action: 'unchanged',
            reason: 'Remote modification skipped in push_only mode',
            localFile: local,
            remoteFile: remote,
            baseEntry: base,
          });
        } else {
          items.push({
            relativePath: relPath,
            action: 'pull_update',
            reason: 'Remote file modified since last sync',
            localFile: local,
            remoteFile: remote,
            baseEntry: base,
          });
        }
      } else {
        // Both modified since base with differing hashes -> explicit conflict (never silent overwrite)
        items.push({
          relativePath: relPath,
          action: 'conflict',
          reason: 'Both local and remote versions were modified since last sync with different hashes',
          localFile: local,
          remoteFile: remote,
          baseEntry: base,
        });
      }
    }
  }

  const summary: SyncPlanSummary = {
    unchanged: 0,
    pushCreate: 0,
    pushUpdate: 0,
    pullCreate: 0,
    pullUpdate: 0,
    conflict: 0,
    total: items.length,
  };

  for (const item of items) {
    switch (item.action) {
      case 'unchanged':
        summary.unchanged++;
        break;
      case 'push_create':
        summary.pushCreate++;
        break;
      case 'push_update':
        summary.pushUpdate++;
        break;
      case 'pull_create':
        summary.pullCreate++;
        break;
      case 'pull_update':
        summary.pullUpdate++;
        break;
      case 'conflict':
        summary.conflict++;
        break;
    }
  }

  return { items, summary };
}

/**
 * Resolves a single `'conflict'` SyncPlanItem according to the selected policy:
 * - `keep_local`: overwrites remote with local (`push_update`)
 * - `keep_remote`: overwrites local with remote (`pull_update`)
 * - `keep_both`: preserves local as a conflict copy (`push_create` with safe conflict copy name)
 *                AND pulls remote as the canonical file (`pull_update`).
 */
export function resolveConflictPlanItem(
  item: SyncPlanItem,
  policy: SyncConflictPolicy,
  timestampIso?: string
): SyncPlanItem[] {
  if (item.action !== 'conflict') {
    return [item];
  }

  if (policy === 'keep_local') {
    return [
      {
        ...item,
        action: 'push_update',
        resolvedPolicy: 'keep_local',
        reason: 'Conflict resolved: keep local version and update cloud',
      },
    ];
  }

  if (policy === 'keep_remote') {
    return [
      {
        ...item,
        action: 'pull_update',
        resolvedPolicy: 'keep_remote',
        reason: 'Conflict resolved: keep remote cloud version and update local workspace',
      },
    ];
  }

  // keep_both: preserve both copies with zero silent data loss
  const conflictCopyName = buildConflictCopyName(item.relativePath, 'local', timestampIso);
  return [
    {
      ...item,
      relativePath: conflictCopyName,
      action: 'push_create',
      resolvedPolicy: 'keep_both',
      conflictCopyName,
      sourceLocalPath: item.localFile?.relativePath ?? item.relativePath,
      reason: `Conflict resolved (keep both): uploading local copy as ${conflictCopyName}`,
      localFile: item.localFile
        ? {
            ...item.localFile,
            name: conflictCopyName,
            relativePath: conflictCopyName,
          }
        : undefined,
      remoteFile: undefined,
    },
    {
      ...item,
      action: 'pull_update',
      resolvedPolicy: 'keep_both',
      conflictCopyName,
      reason: 'Conflict resolved (keep both): pulling remote canonical version',
    },
  ];
}

export function formatQuotaBytes(bytes?: number): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
