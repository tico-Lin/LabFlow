// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v14.0 — Real OAuth 2.0 (PKCE S256) + Google Drive API v3 & Microsoft OneDrive Graph API v1.0 Service
 * Uses pure Node 22 native fetch + crypto (zero heavy cloud SDKs).
 * Secrets & tokens are stored strictly server-side inside AES-256-GCM encrypted cloud_vault.enc.json.
 * Sync manifests, profiles, and audit logs persist atomically in data/vault/cloud_sync_manifest.json.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import {
  computeSyncPlan,
  isSafeRelativePath,
  resolveConflictPlanItem,
  sanitizeCloudFileName,
  type CloudAccountStatus,
  type CloudProviderId,
  type CloudRemoteItem,
  type CloudSyncTargetId,
  type GoogleDriveScopeMode,
  type LocalSyncFileInput,
  type SyncAuditLogEntry,
  type SyncConflictPolicy,
  type SyncDirection,
  type SyncManifestEntry,
  type SyncPlanItem,
  type SyncPlanResult,
  type SyncProfile,
} from '../src/engines/cloudSyncEngine.ts';

export interface CloudSyncVaultBridge {
  getSecret: (key: string) => string | undefined;
  setSecret: (key: string, value: string) => void;
  deleteSecret: (key: string) => void;
  persistVault: () => void;
}

export interface CloudSyncServiceOptions {
  vault: CloudSyncVaultBridge;
  manifestPath?: string;
  sandboxDir?: string;
}

interface StoredOAuthConfig {
  clientId: string;
  clientSecret?: string;
  scopeMode?: GoogleDriveScopeMode;
}

interface StoredOAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  email?: string;
  displayName?: string;
  quotaUsedBytes?: number;
  quotaTotalBytes?: number;
  scope?: string;
}

interface PendingOAuthState {
  provider: CloudProviderId;
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
}

interface PersistedSyncLedger {
  version: number;
  profiles: SyncProfile[];
  manifests: Record<string, SyncManifestEntry[]>;
  auditLogs: SyncAuditLogEntry[];
}

export interface PulledCloudFilePayload {
  provider: CloudSyncTargetId;
  remoteId: string;
  folderId: string;
  name: string;
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  base64: string;
  modifiedAt: string;
  etag?: string;
}

export interface ExecuteSyncResult {
  profileId: string;
  provider: CloudSyncTargetId;
  syncedAt: string;
  pushedCount: number;
  pulledCount: number;
  conflictCount: number;
  pulledFiles: PulledCloudFilePayload[];
  pushedFiles: Array<{
    relativePath: string;
    remoteId: string;
    sha256: string;
    sizeBytes: number;
    syncedAt: string;
  }>;
  remainingConflicts: SyncPlanItem[];
  auditEntry: SyncAuditLogEntry;
}

const GOOGLE_SIMPLE_UPLOAD_LIMIT = 5 * 1024 * 1024; // 5 MB
const GOOGLE_RESUMABLE_CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB (multiple of 256 KiB)
const ONEDRIVE_SIMPLE_UPLOAD_LIMIT = 4 * 1024 * 1024; // 4 MB
const ONEDRIVE_CHUNK_SIZE = 3_276_800; // 3.2 MiB (exact multiple of 320 KiB)
const TOKEN_REFRESH_BUFFER_MS = 120_000;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

function isCloudProviderId(val: string): val is CloudProviderId {
  return val === 'google_drive' || val === 'onedrive';
}

function isCloudSyncTargetId(val: string): val is CloudSyncTargetId {
  return val === 'google_drive' || val === 'onedrive' || val === 'local_mirror';
}

function maskClientId(clientId?: string): string | undefined {
  if (!clientId) return undefined;
  const trimmed = clientId.trim();
  if (trimmed.length <= 12) return `${trimmed.slice(0, 4)}…`;
  return `${trimmed.slice(0, 8)}…${trimmed.slice(-6)}`;
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function guessMimeType(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  const map: Record<string, string> = {
    '.csv': 'text/csv',
    '.tsv': 'text/tab-separated-values',
    '.txt': 'text/plain',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.tif': 'image/tiff',
    '.tiff': 'image/tiff',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.stl': 'model/stl',
    '.obj': 'text/plain',
    '.dxf': 'application/dxf',
    '.srt': 'application/x-subrip',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
  };
  return map[ext] || 'application/octet-stream';
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function assertHttpsUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Refusing non-HTTPS cloud upload URL');
  }
  return parsed;
}

function toFetchBody(buf: Buffer | Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(buf.byteLength);
  out.set(buf);
  return out;
}

export function createCloudSyncService(options: CloudSyncServiceOptions) {
  const { vault } = options;
  const defaultDataDir = path.resolve(
    process.env.LABFLOW_DATA_DIR?.trim() || path.resolve(process.cwd(), 'data')
  );
  const manifestPath =
    options.manifestPath ?? path.join(defaultDataDir, 'vault', 'cloud_sync_manifest.json');
  const sandboxBaseDir = path.resolve(
    options.sandboxDir ?? path.join(defaultDataDir, 'cloud_sandbox_mirror')
  );

  const pendingStates = new Map<string, PendingOAuthState>();

  function loadLedger(): PersistedSyncLedger {
    try {
      if (fs.existsSync(manifestPath)) {
        const raw = fs.readFileSync(manifestPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedSyncLedger>;
        return {
          version: 1,
          profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
          manifests: parsed.manifests && typeof parsed.manifests === 'object' ? parsed.manifests : {},
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        };
      }
    } catch {
      // Fallback to empty ledger on corrupt JSON
    }
    return {
      version: 1,
      profiles: [],
      manifests: {},
      auditLogs: [],
    };
  }

  let ledger: PersistedSyncLedger = loadLedger();

  function saveLedger(): void {
    const dir = path.dirname(manifestPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${manifestPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(ledger, null, 2), 'utf8');
    fs.renameSync(tmpPath, manifestPath);
  }

  function appendAuditLog(entry: Omit<SyncAuditLogEntry, 'id' | 'timestamp'>): SyncAuditLogEntry {
    const full: SyncAuditLogEntry = {
      id: `sync-log-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    ledger.auditLogs = [full, ...ledger.auditLogs].slice(0, 150);
    saveLedger();
    return full;
  }

  function configKey(provider: CloudProviderId): string {
    return `cloud_sync:${provider}:config`;
  }

  function tokenKey(provider: CloudProviderId): string {
    return `cloud_sync:${provider}:tokens`;
  }

  function getOAuthConfig(provider: CloudProviderId): {
    config: StoredOAuthConfig | null;
    source: 'vault' | 'env' | 'none';
  } {
    const rawVault = vault.getSecret(configKey(provider));
    if (rawVault) {
      try {
        const parsed = JSON.parse(rawVault) as StoredOAuthConfig;
        if (parsed.clientId && parsed.clientId.trim().length > 0) {
          return {
            config: {
              clientId: parsed.clientId.trim(),
              clientSecret: parsed.clientSecret?.trim() || undefined,
              scopeMode: parsed.scopeMode === 'drive' ? 'drive' : 'drive.file',
            },
            source: 'vault',
          };
        }
      } catch {
        // ignore invalid vault json
      }
    }

    if (provider === 'google_drive') {
      const cid = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
      const csec = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
      if (cid) {
        return {
          config: { clientId: cid, clientSecret: csec || undefined, scopeMode: 'drive.file' },
          source: 'env',
        };
      }
    } else {
      const cid = process.env.ONEDRIVE_CLIENT_ID?.trim();
      const csec = process.env.ONEDRIVE_CLIENT_SECRET?.trim();
      if (cid) {
        return {
          config: { clientId: cid, clientSecret: csec || undefined },
          source: 'env',
        };
      }
    }

    return { config: null, source: 'none' };
  }

  function getStoredTokens(provider: CloudProviderId): StoredOAuthTokens | null {
    const raw = vault.getSecret(tokenKey(provider));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as StoredOAuthTokens;
      if (parsed.accessToken) return parsed;
    } catch {
      // ignore invalid json
    }
    return null;
  }

  function saveStoredTokens(provider: CloudProviderId, tokens: StoredOAuthTokens): void {
    vault.setSecret(tokenKey(provider), JSON.stringify(tokens));
    vault.persistVault();
  }

  function saveOAuthConfig(
    provider: CloudProviderId,
    input: { clientId?: string; clientSecret?: string; scopeMode?: GoogleDriveScopeMode }
  ): CloudAccountStatus {
    const existing = getOAuthConfig(provider).config;
    const nextClientId = (input.clientId ?? existing?.clientId ?? '').trim();
    const nextClientSecret =
      input.clientSecret !== undefined && input.clientSecret.trim().length > 0
        ? input.clientSecret.trim()
        : existing?.clientSecret;
    const nextScopeMode: GoogleDriveScopeMode =
      input.scopeMode === 'drive'
        ? 'drive'
        : input.scopeMode === 'drive.file'
          ? 'drive.file'
          : existing?.scopeMode ?? 'drive.file';

    if (!nextClientId) {
      throw new Error(`Client ID is required for ${provider}`);
    }

    vault.setSecret(
      configKey(provider),
      JSON.stringify({
        clientId: nextClientId,
        clientSecret: nextClientSecret,
        scopeMode: provider === 'google_drive' ? nextScopeMode : undefined,
      } satisfies StoredOAuthConfig)
    );
    vault.persistVault();

    appendAuditLog({
      provider,
      action: 'config_save',
      status: 'ok',
      summary: `Saved encrypted OAuth configuration for ${provider}`,
    });

    return buildAccountStatus(provider);
  }

  function buildRedirectUri(provider: CloudProviderId, requestOrigin?: string): string {
    const base = (
      process.env.CLOUD_SYNC_REDIRECT_BASE_URL ||
      process.env.APP_URL ||
      requestOrigin ||
      'http://localhost:3000'
    ).replace(/\/+$/, '');
    return `${base}/api/v1/cloud-sync/oauth/${provider}/callback`;
  }

  function buildAccountStatus(provider: CloudProviderId, requestOrigin?: string): CloudAccountStatus {
    const { config, source } = getOAuthConfig(provider);
    const tokens = getStoredTokens(provider);
    const redirectUri = buildRedirectUri(provider, requestOrigin);

    const hasOAuthConfig = Boolean(config?.clientId);
    const connected = Boolean(hasOAuthConfig && tokens?.accessToken);

    let statusMessage: string;
    if (!hasOAuthConfig) {
      statusMessage = 'OAuth Client ID not configured yet. Configure credentials to connect.';
    } else if (!connected) {
      statusMessage = 'OAuth credentials configured. Authorize via OAuth popup to connect.';
    } else {
      statusMessage = `Connected as ${tokens?.email || tokens?.displayName || 'Authorized User'}`;
    }

    return {
      provider,
      connected,
      hasOAuthConfig,
      configSource: source,
      clientIdPreview: maskClientId(config?.clientId),
      scopeMode: provider === 'google_drive' ? config?.scopeMode ?? 'drive.file' : undefined,
      email: connected ? tokens?.email : undefined,
      displayName: connected ? tokens?.displayName : undefined,
      quotaUsedBytes: connected ? tokens?.quotaUsedBytes : undefined,
      quotaTotalBytes: connected ? tokens?.quotaTotalBytes : undefined,
      tokenExpiresAt: connected && tokens?.expiresAt ? new Date(tokens.expiresAt).toISOString() : undefined,
      redirectUri,
      statusMessage,
    };
  }

  function getStatus(requestOrigin?: string) {
    const accounts: Record<CloudProviderId, CloudAccountStatus> = {
      google_drive: buildAccountStatus('google_drive', requestOrigin),
      onedrive: buildAccountStatus('onedrive', requestOrigin),
    };
    return {
      accounts,
      profiles: ledger.profiles,
      auditLogs: ledger.auditLogs.slice(0, 60),
      sandboxAvailable: true,
      sandboxDirLabel: 'data/cloud_sandbox_mirror',
    };
  }

  function cleanupExpiredStates(): void {
    const now = Date.now();
    for (const [k, v] of pendingStates.entries()) {
      if (now - v.createdAt > OAUTH_STATE_TTL_MS) {
        pendingStates.delete(k);
      }
    }
  }

  function startOAuth(provider: CloudProviderId, requestOrigin?: string): {
    authUrl: string;
    redirectUri: string;
    state: string;
  } {
    cleanupExpiredStates();
    const { config } = getOAuthConfig(provider);
    if (!config?.clientId) {
      throw new Error(
        provider === 'google_drive'
          ? 'Google Drive OAuth Client ID is not configured. Save credentials in OAuth Setup first.'
          : 'OneDrive OAuth Client ID is not configured. Save credentials in OAuth Setup first.'
      );
    }

    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const state = crypto.randomBytes(24).toString('base64url');
    const redirectUri = buildRedirectUri(provider, requestOrigin);

    pendingStates.set(state, {
      provider,
      codeVerifier,
      redirectUri,
      createdAt: Date.now(),
    });

    if (provider === 'google_drive') {
      const driveScope =
        config.scopeMode === 'drive'
          ? 'https://www.googleapis.com/auth/drive'
          : 'https://www.googleapis.com/auth/drive.file';
      const scope = `${driveScope} https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile`;
      const params = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope,
        access_type: 'offline',
        prompt: 'consent',
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
      return {
        authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
        redirectUri,
        state,
      };
    }

    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'offline_access User.Read Files.ReadWrite',
      response_mode: 'query',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    return {
      authUrl: `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`,
      redirectUri,
      state,
    };
  }

  async function refreshAccessTokenIfNeeded(provider: CloudProviderId): Promise<StoredOAuthTokens> {
    const tokens = getStoredTokens(provider);
    if (!tokens?.accessToken) {
      throw new Error(`${provider} is not connected. Complete OAuth sign-in first.`);
    }

    if (tokens.expiresAt - Date.now() > TOKEN_REFRESH_BUFFER_MS) {
      return tokens;
    }

    if (!tokens.refreshToken) {
      return tokens;
    }

    const { config } = getOAuthConfig(provider);
    if (!config?.clientId) {
      throw new Error(`Missing OAuth client config for ${provider} token refresh`);
    }

    const tokenEndpoint =
      provider === 'google_drive'
        ? 'https://oauth2.googleapis.com/token'
        : 'https://login.microsoftonline.com/common/oauth2/v2.0/token';

    const form = new URLSearchParams({
      client_id: config.clientId,
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
    });
    if (config.clientSecret) {
      form.set('client_secret', config.clientSecret);
    }
    if (provider === 'onedrive') {
      form.set('scope', 'offline_access User.Read Files.ReadWrite');
    }

    const resp = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      throw new Error(`Token refresh failed (${resp.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await resp.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    const updated: StoredOAuthTokens = {
      ...tokens,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || tokens.refreshToken,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      scope: data.scope || tokens.scope,
    };
    saveStoredTokens(provider, updated);
    return updated;
  }

  async function fetchProviderAccountInfo(
    provider: CloudProviderId,
    accessToken: string
  ): Promise<Pick<StoredOAuthTokens, 'email' | 'displayName' | 'quotaUsedBytes' | 'quotaTotalBytes'>> {
    if (provider === 'google_drive') {
      const resp = await fetch(
        'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota(usage,limit)',
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!resp.ok) return {};
      const data = (await resp.json()) as {
        user?: { displayName?: string; emailAddress?: string };
        storageQuota?: { usage?: string; limit?: string };
      };
      return {
        email: data.user?.emailAddress,
        displayName: data.user?.displayName,
        quotaUsedBytes: data.storageQuota?.usage ? Number(data.storageQuota.usage) : undefined,
        quotaTotalBytes: data.storageQuota?.limit ? Number(data.storageQuota.limit) : undefined,
      };
    }

    // OneDrive via Microsoft Graph v1.0
    const [meResp, driveResp] = await Promise.all([
      fetch('https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName', {
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
      fetch('https://graph.microsoft.com/v1.0/me/drive?$select=owner,quota', {
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    ]);

    const meData = meResp.ok
      ? ((await meResp.json()) as { displayName?: string; mail?: string; userPrincipalName?: string })
      : {};
    const driveData = driveResp.ok
      ? ((await driveResp.json()) as {
          owner?: { user?: { displayName?: string; email?: string } };
          quota?: { used?: number; total?: number };
        })
      : {};

    return {
      email: meData.mail || meData.userPrincipalName || driveData.owner?.user?.email,
      displayName: meData.displayName || driveData.owner?.user?.displayName,
      quotaUsedBytes: driveData.quota?.used,
      quotaTotalBytes: driveData.quota?.total,
    };
  }

  async function handleOAuthCallback(
    provider: CloudProviderId,
    code: string,
    state: string
  ): Promise<{ ok: true; email?: string } | { ok: false; error: string }> {
    cleanupExpiredStates();
    const pending = pendingStates.get(state);
    if (!pending || pending.provider !== provider) {
      return { ok: false, error: 'Invalid or expired OAuth state parameter. Please retry sign-in.' };
    }
    pendingStates.delete(state);

    const { config } = getOAuthConfig(provider);
    if (!config?.clientId) {
      return { ok: false, error: 'OAuth client configuration missing on server.' };
    }

    const tokenEndpoint =
      provider === 'google_drive'
        ? 'https://oauth2.googleapis.com/token'
        : 'https://login.microsoftonline.com/common/oauth2/v2.0/token';

    const form = new URLSearchParams({
      client_id: config.clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: pending.redirectUri,
      code_verifier: pending.codeVerifier,
    });
    if (config.clientSecret) {
      form.set('client_secret', config.clientSecret);
    }
    if (provider === 'onedrive') {
      form.set('scope', 'offline_access User.Read Files.ReadWrite');
    }

    const resp = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      appendAuditLog({
        provider,
        action: 'oauth_connect',
        status: 'error',
        summary: `OAuth token exchange failed (${resp.status})`,
        details: { error: errText.slice(0, 200) },
      });
      return { ok: false, error: `Token exchange failed (${resp.status})` };
    }

    const tokenJson = (await resp.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    const profileInfo = await fetchProviderAccountInfo(provider, tokenJson.access_token);
    const stored: StoredOAuthTokens = {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token,
      expiresAt: Date.now() + (Number(tokenJson.expires_in) || 3600) * 1000,
      scope: tokenJson.scope,
      ...profileInfo,
    };
    saveStoredTokens(provider, stored);

    appendAuditLog({
      provider,
      action: 'oauth_connect',
      status: 'ok',
      summary: `Authorized ${provider} account (${stored.email || stored.displayName || 'user'})`,
    });

    return { ok: true, email: stored.email };
  }

  function disconnectProvider(provider: CloudProviderId): CloudAccountStatus {
    vault.deleteSecret(tokenKey(provider));
    vault.persistVault();
    appendAuditLog({
      provider,
      action: 'oauth_disconnect',
      status: 'ok',
      summary: `Disconnected ${provider} account and purged encrypted OAuth tokens`,
    });
    return buildAccountStatus(provider);
  }

  // ==================== Explicit Local Mirror Sandbox Helpers ====================

  function resolveSandboxFolder(folderId?: string): string {
    fs.mkdirSync(sandboxBaseDir, { recursive: true });
    if (!folderId || folderId === 'root' || folderId === '/') {
      return sandboxBaseDir;
    }
    const cleanRel = folderId
      .replace(/\\/g, '/')
      .split('/')
      .filter((s) => s.length > 0 && s !== '.' && s !== '..')
      .map((s) => sanitizeCloudFileName(s))
      .join('/');

    const resolved = path.resolve(sandboxBaseDir, cleanRel);
    if (resolved !== sandboxBaseDir && !resolved.startsWith(sandboxBaseDir + path.sep)) {
      throw new Error('Blocked unsafe sandbox folder path');
    }
    fs.mkdirSync(resolved, { recursive: true });
    return resolved;
  }

  function resolveSandboxFile(folderId: string | undefined, fileName: string): {
    fullPath: string;
    relativeId: string;
    safeName: string;
  } {
    const dir = resolveSandboxFolder(folderId);
    const safeName = sanitizeCloudFileName(fileName);
    const fullPath = path.resolve(dir, safeName);
    if (!fullPath.startsWith(sandboxBaseDir + path.sep)) {
      throw new Error('Blocked unsafe sandbox file path');
    }
    const relativeId = path.relative(sandboxBaseDir, fullPath).replace(/\\/g, '/');
    return { fullPath, relativeId, safeName };
  }

  function browseSandbox(folderId?: string, query?: string): CloudRemoteItem[] {
    const dir = resolveSandboxFolder(folderId);
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const qLower = query?.trim().toLowerCase() ?? '';
    const items: CloudRemoteItem[] = [];

    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      if (qLower && !ent.name.toLowerCase().includes(qLower)) continue;
      const fullPath = path.join(dir, ent.name);
      const stat = fs.statSync(fullPath);
      const relId = path.relative(sandboxBaseDir, fullPath).replace(/\\/g, '/');
      if (ent.isDirectory()) {
        items.push({
          id: relId,
          name: ent.name,
          relativePath: ent.name,
          isFolder: true,
          sizeBytes: 0,
          modifiedAt: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs,
          parentId: folderId || 'root',
        });
      } else if (ent.isFile()) {
        const buf = fs.readFileSync(fullPath);
        const hash = sha256Hex(buf);
        items.push({
          id: relId,
          name: ent.name,
          relativePath: ent.name,
          isFolder: false,
          sizeBytes: stat.size,
          mimeType: guessMimeType(ent.name),
          modifiedAt: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs,
          etag: `"${hash.slice(0, 16)}"`,
          checksum: hash,
          parentId: folderId || 'root',
        });
      }
    }

    return items.sort((a, b) => Number(b.isFolder) - Number(a.isFolder) || a.name.localeCompare(b.name));
  }

  // ==================== Google Drive v3 Operations ====================

  async function browseGoogleDrive(folderId?: string, query?: string): Promise<CloudRemoteItem[]> {
    const tokens = await refreshAccessTokenIfNeeded('google_drive');
    const parent = folderId && folderId !== 'root' ? folderId : 'root';
    const filters = ['trashed = false'];
    if (query && query.trim().length > 0) {
      filters.push(`name contains '${escapeDriveQueryValue(query.trim())}'`);
    } else {
      filters.push(`'${escapeDriveQueryValue(parent)}' in parents`);
    }

    const params = new URLSearchParams({
      q: filters.join(' and '),
      fields: 'files(id,name,mimeType,size,modifiedTime,md5Checksum,parents,webViewLink)',
      pageSize: '100',
      orderBy: 'folder,name',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });

    const resp = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      throw new Error(`Google Drive browse failed (${resp.status}): ${errText.slice(0, 180)}`);
    }

    const data = (await resp.json()) as {
      files?: Array<{
        id: string;
        name: string;
        mimeType?: string;
        size?: string;
        modifiedTime?: string;
        md5Checksum?: string;
        parents?: string[];
        webViewLink?: string;
      }>;
    };

    return (data.files ?? []).map((f) => {
      const modifiedAt = f.modifiedTime || new Date().toISOString();
      return {
        id: f.id,
        name: f.name,
        relativePath: f.name,
        isFolder: f.mimeType === 'application/vnd.google-apps.folder',
        sizeBytes: f.size ? Number(f.size) : 0,
        mimeType: f.mimeType,
        modifiedAt,
        mtimeMs: Date.parse(modifiedAt) || Date.now(),
        checksum: f.md5Checksum,
        etag: f.md5Checksum,
        parentId: f.parents?.[0] ?? parent,
        webUrl: f.webViewLink,
      };
    });
  }

  async function mkdirGoogleDrive(parentId: string | undefined, name: string): Promise<CloudRemoteItem> {
    const tokens = await refreshAccessTokenIfNeeded('google_drive');
    const safeName = sanitizeCloudFileName(name);
    const parent = parentId && parentId !== 'root' ? parentId : 'root';
    const resp = await fetch('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parent],
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      throw new Error(`Google Drive mkdir failed (${resp.status}): ${errText.slice(0, 180)}`);
    }
    const created = (await resp.json()) as { id: string; name: string };
    const now = new Date().toISOString();
    return {
      id: created.id,
      name: created.name,
      relativePath: created.name,
      isFolder: true,
      sizeBytes: 0,
      mimeType: 'application/vnd.google-apps.folder',
      modifiedAt: now,
      mtimeMs: Date.now(),
      parentId: parent,
    };
  }

  async function downloadGoogleDrive(fileId: string): Promise<{ buffer: Buffer; name: string; mimeType: string; modifiedAt: string }> {
    const tokens = await refreshAccessTokenIfNeeded('google_drive');
    const metaResp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,modifiedTime&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${tokens.accessToken}` } }
    );
    if (!metaResp.ok) {
      throw new Error(`Google Drive file metadata fetch failed (${metaResp.status})`);
    }
    const meta = (await metaResp.json()) as { name: string; mimeType?: string; modifiedTime?: string };

    const mediaResp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${tokens.accessToken}` } }
    );
    if (!mediaResp.ok) {
      throw new Error(`Google Drive file download failed (${mediaResp.status})`);
    }
    const buffer = Buffer.from(await mediaResp.arrayBuffer());
    return {
      buffer,
      name: meta.name,
      mimeType: meta.mimeType || guessMimeType(meta.name),
      modifiedAt: meta.modifiedTime || new Date().toISOString(),
    };
  }

  async function uploadGoogleDrive(
    folderId: string | undefined,
    fileName: string,
    buffer: Buffer,
    mimeType: string,
    existingFileId?: string
  ): Promise<{ id: string; name: string; modifiedAt: string; md5Checksum?: string }> {
    const tokens = await refreshAccessTokenIfNeeded('google_drive');
    const safeName = sanitizeCloudFileName(fileName);
    const parent = folderId && folderId !== 'root' ? folderId : 'root';

    // Small file (< 5 MB): Multipart upload
    if (buffer.byteLength < GOOGLE_SIMPLE_UPLOAD_LIMIT) {
      const boundary = `labflow_${crypto.randomBytes(8).toString('hex')}`;
      const metadata = existingFileId
        ? { name: safeName }
        : { name: safeName, parents: [parent] };

      const preamble = Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
          `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        'utf8'
      );
      const closing = Buffer.from(`\r\n--${boundary}--`, 'utf8');
      const body = Buffer.concat([preamble, buffer, closing]);

      const url = existingFileId
        ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=multipart&supportsAllDrives=true&fields=id,name,modifiedTime,md5Checksum`
        : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,modifiedTime,md5Checksum';

      const resp = await fetch(url, {
        method: existingFileId ? 'PATCH' : 'POST',
        headers: {
          Authorization: `Bearer ${tokens.accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: toFetchBody(body),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => resp.statusText);
        throw new Error(`Google Drive multipart upload failed (${resp.status}): ${errText.slice(0, 180)}`);
      }
      const uploaded = (await resp.json()) as {
        id: string;
        name: string;
        modifiedTime?: string;
        md5Checksum?: string;
      };
      return {
        id: uploaded.id,
        name: uploaded.name,
        modifiedAt: uploaded.modifiedTime || new Date().toISOString(),
        md5Checksum: uploaded.md5Checksum,
      };
    }

    // Large file (>= 5 MB): Resumable Upload Session chunked upload
    const initUrl = existingFileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=resumable&supportsAllDrives=true&fields=id,name,modifiedTime,md5Checksum`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,modifiedTime,md5Checksum';

    const initResp = await fetch(initUrl, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${tokens.accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(buffer.byteLength),
      },
      body: JSON.stringify(existingFileId ? { name: safeName } : { name: safeName, parents: [parent] }),
    });
    if (!initResp.ok) {
      throw new Error(`Google Drive resumable session init failed (${initResp.status})`);
    }

    const sessionLocation = initResp.headers.get('location');
    if (!sessionLocation) {
      throw new Error('Google Drive resumable session missing Location header');
    }
    const safeSessionUrl = assertHttpsUrl(sessionLocation);

    let offset = 0;
    let finalJson: { id: string; name: string; modifiedTime?: string; md5Checksum?: string } | null = null;

    while (offset < buffer.byteLength) {
      const end = Math.min(offset + GOOGLE_RESUMABLE_CHUNK_SIZE, buffer.byteLength);
      const chunk = buffer.subarray(offset, end);
      const chunkResp = await fetch(safeSessionUrl.toString(), {
        method: 'PUT',
        headers: {
          'Content-Length': String(chunk.byteLength),
          'Content-Range': `bytes ${offset}-${end - 1}/${buffer.byteLength}`,
          'Content-Type': mimeType,
        },
        body: toFetchBody(chunk),
      });

      if (chunkResp.status === 308) {
        offset = end;
        continue;
      }
      if (!chunkResp.ok) {
        throw new Error(`Google Drive chunk upload failed (${chunkResp.status})`);
      }
      finalJson = (await chunkResp.json()) as {
        id: string;
        name: string;
        modifiedTime?: string;
        md5Checksum?: string;
      };
      break;
    }

    if (!finalJson) {
      throw new Error('Google Drive resumable upload did not complete');
    }
    return {
      id: finalJson.id,
      name: finalJson.name,
      modifiedAt: finalJson.modifiedTime || new Date().toISOString(),
      md5Checksum: finalJson.md5Checksum,
    };
  }

  // ==================== OneDrive Microsoft Graph API v1.0 Operations ====================

  async function browseOneDrive(folderId?: string, query?: string): Promise<CloudRemoteItem[]> {
    const tokens = await refreshAccessTokenIfNeeded('onedrive');
    let url: string;
    if (query && query.trim().length > 0) {
      const escaped = query.trim().replace(/'/g, "''");
      url = `https://graph.microsoft.com/v1.0/me/drive/root/search(q='${encodeURIComponent(escaped)}')?$top=100`;
    } else if (!folderId || folderId === 'root') {
      url = 'https://graph.microsoft.com/v1.0/me/drive/root/children?$top=100';
    } else {
      url = `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(folderId)}/children?$top=100`;
    }

    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      throw new Error(`OneDrive browse failed (${resp.status}): ${errText.slice(0, 180)}`);
    }

    const data = (await resp.json()) as {
      value?: Array<{
        id: string;
        name: string;
        size?: number;
        eTag?: string;
        lastModifiedDateTime?: string;
        webUrl?: string;
        folder?: Record<string, unknown>;
        file?: { mimeType?: string; hashes?: { sha256Hash?: string; quickXorHash?: string } };
        parentReference?: { id?: string };
      }>;
    };

    return (data.value ?? []).map((item) => {
      const modifiedAt = item.lastModifiedDateTime || new Date().toISOString();
      return {
        id: item.id,
        name: item.name,
        relativePath: item.name,
        isFolder: Boolean(item.folder),
        sizeBytes: item.size ?? 0,
        mimeType: item.file?.mimeType,
        modifiedAt,
        mtimeMs: Date.parse(modifiedAt) || Date.now(),
        etag: item.eTag,
        checksum: item.file?.hashes?.sha256Hash || item.file?.hashes?.quickXorHash,
        parentId: item.parentReference?.id ?? folderId ?? 'root',
        webUrl: item.webUrl,
      };
    });
  }

  async function mkdirOneDrive(parentId: string | undefined, name: string): Promise<CloudRemoteItem> {
    const tokens = await refreshAccessTokenIfNeeded('onedrive');
    const safeName = sanitizeCloudFileName(name);
    const url =
      !parentId || parentId === 'root'
        ? 'https://graph.microsoft.com/v1.0/me/drive/root/children'
        : `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(parentId)}/children`;

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: safeName,
        folder: {},
        '@microsoft.graph.conflictBehavior': 'rename',
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      throw new Error(`OneDrive mkdir failed (${resp.status}): ${errText.slice(0, 180)}`);
    }
    const created = (await resp.json()) as { id: string; name: string; lastModifiedDateTime?: string };
    const modifiedAt = created.lastModifiedDateTime || new Date().toISOString();
    return {
      id: created.id,
      name: created.name,
      relativePath: created.name,
      isFolder: true,
      sizeBytes: 0,
      modifiedAt,
      mtimeMs: Date.parse(modifiedAt) || Date.now(),
      parentId: parentId || 'root',
    };
  }

  async function downloadOneDrive(fileId: string): Promise<{ buffer: Buffer; name: string; mimeType: string; modifiedAt: string; etag?: string }> {
    const tokens = await refreshAccessTokenIfNeeded('onedrive');
    const metaResp = await fetch(
      `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(fileId)}?$select=id,name,eTag,lastModifiedDateTime,file`,
      { headers: { Authorization: `Bearer ${tokens.accessToken}` } }
    );
    if (!metaResp.ok) {
      throw new Error(`OneDrive metadata fetch failed (${metaResp.status})`);
    }
    const meta = (await metaResp.json()) as {
      name: string;
      eTag?: string;
      lastModifiedDateTime?: string;
      file?: { mimeType?: string };
    };

    const contentResp = await fetch(
      `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(fileId)}/content`,
      { headers: { Authorization: `Bearer ${tokens.accessToken}` } }
    );
    if (!contentResp.ok) {
      throw new Error(`OneDrive download failed (${contentResp.status})`);
    }
    const buffer = Buffer.from(await contentResp.arrayBuffer());
    return {
      buffer,
      name: meta.name,
      mimeType: meta.file?.mimeType || guessMimeType(meta.name),
      modifiedAt: meta.lastModifiedDateTime || new Date().toISOString(),
      etag: meta.eTag,
    };
  }

  async function uploadOneDrive(
    folderId: string | undefined,
    fileName: string,
    buffer: Buffer,
    mimeType: string
  ): Promise<{ id: string; name: string; modifiedAt: string; etag?: string; checksum?: string }> {
    const tokens = await refreshAccessTokenIfNeeded('onedrive');
    const safeName = sanitizeCloudFileName(fileName);
    const encodedName = encodeURIComponent(safeName);

    // Small file (< 4 MB): Simple PUT /content
    if (buffer.byteLength < ONEDRIVE_SIMPLE_UPLOAD_LIMIT) {
      const url =
        !folderId || folderId === 'root'
          ? `https://graph.microsoft.com/v1.0/me/drive/root:/${encodedName}:/content`
          : `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(folderId)}:/${encodedName}:/content`;

      const resp = await fetch(url, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${tokens.accessToken}`,
          'Content-Type': mimeType,
        },
        body: toFetchBody(buffer),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => resp.statusText);
        throw new Error(`OneDrive simple upload failed (${resp.status}): ${errText.slice(0, 180)}`);
      }
      const item = (await resp.json()) as {
        id: string;
        name: string;
        eTag?: string;
        lastModifiedDateTime?: string;
        file?: { hashes?: { sha256Hash?: string } };
      };
      return {
        id: item.id,
        name: item.name,
        modifiedAt: item.lastModifiedDateTime || new Date().toISOString(),
        etag: item.eTag,
        checksum: item.file?.hashes?.sha256Hash,
      };
    }

    // Large file (>= 4 MB): createUploadSession chunked upload
    const sessionEndpoint =
      !folderId || folderId === 'root'
        ? `https://graph.microsoft.com/v1.0/me/drive/root:/${encodedName}:/createUploadSession`
        : `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(folderId)}:/${encodedName}:/createUploadSession`;

    const initResp = await fetch(sessionEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokens.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        item: {
          '@microsoft.graph.conflictBehavior': 'replace',
          name: safeName,
        },
      }),
    });
    if (!initResp.ok) {
      throw new Error(`OneDrive createUploadSession failed (${initResp.status})`);
    }
    const sessionData = (await initResp.json()) as { uploadUrl?: string };
    if (!sessionData.uploadUrl) {
      throw new Error('OneDrive createUploadSession returned empty uploadUrl');
    }
    const safeUploadUrl = assertHttpsUrl(sessionData.uploadUrl);

    let offset = 0;
    let completedItem: {
      id: string;
      name: string;
      eTag?: string;
      lastModifiedDateTime?: string;
      file?: { hashes?: { sha256Hash?: string } };
    } | null = null;

    while (offset < buffer.byteLength) {
      const end = Math.min(offset + ONEDRIVE_CHUNK_SIZE, buffer.byteLength);
      const chunk = buffer.subarray(offset, end);
      const chunkResp = await fetch(safeUploadUrl.toString(), {
        method: 'PUT',
        headers: {
          'Content-Length': String(chunk.byteLength),
          'Content-Range': `bytes ${offset}-${end - 1}/${buffer.byteLength}`,
        },
        body: toFetchBody(chunk),
      });

      if (chunkResp.status === 202) {
        offset = end;
        continue;
      }
      if (!chunkResp.ok) {
        throw new Error(`OneDrive chunk upload failed (${chunkResp.status})`);
      }
      completedItem = (await chunkResp.json()) as {
        id: string;
        name: string;
        eTag?: string;
        lastModifiedDateTime?: string;
        file?: { hashes?: { sha256Hash?: string } };
      };
      break;
    }

    if (!completedItem) {
      throw new Error('OneDrive chunked upload did not complete');
    }
    return {
      id: completedItem.id,
      name: completedItem.name,
      modifiedAt: completedItem.lastModifiedDateTime || new Date().toISOString(),
      etag: completedItem.eTag,
      checksum: completedItem.file?.hashes?.sha256Hash,
    };
  }

  // ==================== Unified Provider Dispatch ====================

  async function browse(provider: CloudSyncTargetId, folderId?: string, query?: string): Promise<CloudRemoteItem[]> {
    if (provider === 'local_mirror') {
      return browseSandbox(folderId, query);
    }
    if (provider === 'google_drive') {
      return browseGoogleDrive(folderId, query);
    }
    return browseOneDrive(folderId, query);
  }

  async function mkdir(provider: CloudSyncTargetId, parentId: string | undefined, name: string): Promise<CloudRemoteItem> {
    const safeName = sanitizeCloudFileName(name);
    let created: CloudRemoteItem;
    if (provider === 'local_mirror') {
      const parentDir = resolveSandboxFolder(parentId);
      const fullPath = path.resolve(parentDir, safeName);
      if (!fullPath.startsWith(sandboxBaseDir + path.sep)) {
        throw new Error('Blocked unsafe sandbox folder creation');
      }
      fs.mkdirSync(fullPath, { recursive: true });
      const relId = path.relative(sandboxBaseDir, fullPath).replace(/\\/g, '/');
      const now = new Date().toISOString();
      created = {
        id: relId,
        name: safeName,
        relativePath: safeName,
        isFolder: true,
        sizeBytes: 0,
        modifiedAt: now,
        mtimeMs: Date.now(),
        parentId: parentId || 'root',
      };
    } else if (provider === 'google_drive') {
      created = await mkdirGoogleDrive(parentId, safeName);
    } else {
      created = await mkdirOneDrive(parentId, safeName);
    }

    appendAuditLog({
      provider,
      action: 'mkdir',
      status: 'ok',
      summary: `Created remote folder "${created.name}"`,
      details: { fileName: created.name },
    });
    return created;
  }

  async function pullFile(
    provider: CloudSyncTargetId,
    remoteId: string,
    folderId = 'root'
  ): Promise<PulledCloudFilePayload> {
    if (provider === 'local_mirror') {
      const cleanRel = remoteId
        .replace(/\\/g, '/')
        .split('/')
        .filter((s) => s.length > 0 && s !== '.' && s !== '..')
        .map((s) => sanitizeCloudFileName(s))
        .join('/');
      const fullPath = path.resolve(sandboxBaseDir, cleanRel);
      if (!fullPath.startsWith(sandboxBaseDir + path.sep) || !fs.existsSync(fullPath)) {
        throw new Error(`Sandbox file not found: ${remoteId}`);
      }
      const buf = fs.readFileSync(fullPath);
      const stat = fs.statSync(fullPath);
      const hash = sha256Hex(buf);
      const fileName = path.basename(fullPath);
      const payload: PulledCloudFilePayload = {
        provider,
        remoteId: cleanRel,
        folderId,
        name: fileName,
        relativePath: fileName,
        mimeType: guessMimeType(fileName),
        sizeBytes: buf.byteLength,
        sha256: hash,
        base64: buf.toString('base64'),
        modifiedAt: stat.mtime.toISOString(),
        etag: `"${hash.slice(0, 16)}"`,
      };
      appendAuditLog({
        provider,
        action: 'pull',
        status: 'ok',
        summary: `Pulled "${fileName}" (${buf.byteLength} B) from Local Sandbox Mirror`,
        details: { pulled: 1, fileName },
      });
      return payload;
    }

    if (provider === 'google_drive') {
      const dl = await downloadGoogleDrive(remoteId);
      const hash = sha256Hex(dl.buffer);
      const payload: PulledCloudFilePayload = {
        provider,
        remoteId,
        folderId,
        name: dl.name,
        relativePath: dl.name,
        mimeType: dl.mimeType,
        sizeBytes: dl.buffer.byteLength,
        sha256: hash,
        base64: dl.buffer.toString('base64'),
        modifiedAt: dl.modifiedAt,
      };
      appendAuditLog({
        provider,
        action: 'pull',
        status: 'ok',
        summary: `Pulled "${dl.name}" (${dl.buffer.byteLength} B) from Google Drive`,
        details: { pulled: 1, fileName: dl.name },
      });
      return payload;
    }

    const dl = await downloadOneDrive(remoteId);
    const hash = sha256Hex(dl.buffer);
    const payload: PulledCloudFilePayload = {
      provider,
      remoteId,
      folderId,
      name: dl.name,
      relativePath: dl.name,
      mimeType: dl.mimeType,
      sizeBytes: dl.buffer.byteLength,
      sha256: hash,
      base64: dl.buffer.toString('base64'),
      modifiedAt: dl.modifiedAt,
      etag: dl.etag,
    };
    appendAuditLog({
      provider,
      action: 'pull',
      status: 'ok',
      summary: `Pulled "${dl.name}" (${dl.buffer.byteLength} B) from OneDrive`,
      details: { pulled: 1, fileName: dl.name },
    });
    return payload;
  }

  async function pushFile(params: {
    provider: CloudSyncTargetId;
    folderId?: string;
    fileName: string;
    base64: string;
    mimeType?: string;
    existingRemoteId?: string;
  }): Promise<{
    provider: CloudSyncTargetId;
    remoteId: string;
    name: string;
    sizeBytes: number;
    sha256: string;
    modifiedAt: string;
    etag?: string;
  }> {
    const safeName = sanitizeCloudFileName(params.fileName);
    const buffer = Buffer.from(params.base64 || '', 'base64');
    const hash = sha256Hex(buffer);
    const mimeType = params.mimeType || guessMimeType(safeName);

    if (params.provider === 'local_mirror') {
      const target = resolveSandboxFile(params.folderId, safeName);
      fs.writeFileSync(target.fullPath, buffer);
      const stat = fs.statSync(target.fullPath);
      appendAuditLog({
        provider: 'local_mirror',
        action: 'push',
        status: 'ok',
        summary: `Pushed "${safeName}" (${buffer.byteLength} B) to Local Sandbox Mirror`,
        details: { pushed: 1, fileName: safeName },
      });
      return {
        provider: 'local_mirror',
        remoteId: target.relativeId,
        name: target.safeName,
        sizeBytes: buffer.byteLength,
        sha256: hash,
        modifiedAt: stat.mtime.toISOString(),
        etag: `"${hash.slice(0, 16)}"`,
      };
    }

    if (params.provider === 'google_drive') {
      const res = await uploadGoogleDrive(
        params.folderId,
        safeName,
        buffer,
        mimeType,
        params.existingRemoteId
      );
      appendAuditLog({
        provider: 'google_drive',
        action: 'push',
        status: 'ok',
        summary: `Pushed "${res.name}" (${buffer.byteLength} B) to Google Drive`,
        details: { pushed: 1, fileName: res.name },
      });
      return {
        provider: 'google_drive',
        remoteId: res.id,
        name: res.name,
        sizeBytes: buffer.byteLength,
        sha256: hash,
        modifiedAt: res.modifiedAt,
        etag: res.md5Checksum,
      };
    }

    const res = await uploadOneDrive(params.folderId, safeName, buffer, mimeType);
    appendAuditLog({
      provider: 'onedrive',
      action: 'push',
      status: 'ok',
      summary: `Pushed "${res.name}" (${buffer.byteLength} B) to OneDrive`,
      details: { pushed: 1, fileName: res.name },
    });
    return {
      provider: 'onedrive',
      remoteId: res.id,
      name: res.name,
      sizeBytes: buffer.byteLength,
      sha256: hash,
      modifiedAt: res.modifiedAt,
      etag: res.etag,
    };
  }

  // ==================== Profiles, Dry-Run Plan & Bidirectional Execute ====================

  function upsertProfile(input: {
    id?: string;
    name: string;
    provider: CloudSyncTargetId;
    remoteFolderId?: string;
    remoteFolderPath?: string;
    direction?: SyncDirection;
    autoIntervalMin?: 0 | 1 | 5 | 15;
    conflictPolicy?: SyncConflictPolicy;
  }): SyncProfile {
    const cleanName = input.name.trim().slice(0, 80) || `${input.provider} Sync`;
    const now = new Date().toISOString();
    const validInterval: 0 | 1 | 5 | 15 =
      input.autoIntervalMin === 1 || input.autoIntervalMin === 5 || input.autoIntervalMin === 15
        ? input.autoIntervalMin
        : 0;
    const validDir: SyncDirection =
      input.direction === 'push_only' || input.direction === 'pull_only' ? input.direction : 'bidirectional';
    const validPolicy: SyncConflictPolicy =
      input.conflictPolicy === 'keep_local' || input.conflictPolicy === 'keep_remote'
        ? input.conflictPolicy
        : 'keep_both';

    if (input.id) {
      const idx = ledger.profiles.findIndex((p) => p.id === input.id);
      if (idx >= 0) {
        const updated: SyncProfile = {
          ...ledger.profiles[idx],
          name: cleanName,
          provider: input.provider,
          remoteFolderId: input.remoteFolderId || 'root',
          remoteFolderPath: input.remoteFolderPath || '/',
          direction: validDir,
          autoIntervalMin: validInterval,
          conflictPolicy: validPolicy,
        };
        ledger.profiles[idx] = updated;
        saveLedger();
        return updated;
      }
    }

    const created: SyncProfile = {
      id: `prof-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      name: cleanName,
      provider: input.provider,
      remoteFolderId: input.remoteFolderId || 'root',
      remoteFolderPath: input.remoteFolderPath || '/',
      direction: validDir,
      autoIntervalMin: validInterval,
      conflictPolicy: validPolicy,
      createdAt: now,
    };
    ledger.profiles = [created, ...ledger.profiles];
    saveLedger();
    return created;
  }

  function deleteProfile(profileId: string): boolean {
    const before = ledger.profiles.length;
    ledger.profiles = ledger.profiles.filter((p) => p.id !== profileId);
    delete ledger.manifests[profileId];
    if (ledger.profiles.length !== before) {
      saveLedger();
      return true;
    }
    return false;
  }

  async function planSync(params: {
    profileId?: string;
    provider?: CloudSyncTargetId;
    remoteFolderId?: string;
    direction?: SyncDirection;
    localFiles: LocalSyncFileInput[];
    remoteFilesOverride?: CloudRemoteItem[];
  }): Promise<{
    profileId: string;
    provider: CloudSyncTargetId;
    remoteFolderId: string;
    direction: SyncDirection;
    plan: SyncPlanResult;
    manifestCount: number;
  }> {
    const profile = params.profileId
      ? ledger.profiles.find((p) => p.id === params.profileId)
      : undefined;

    const provider: CloudSyncTargetId = profile?.provider ?? params.provider ?? 'local_mirror';
    const remoteFolderId = profile?.remoteFolderId ?? params.remoteFolderId ?? 'root';
    const direction: SyncDirection = profile?.direction ?? params.direction ?? 'bidirectional';
    const profileKey = profile?.id ?? `${provider}:${remoteFolderId}`;

    const baseEntries = ledger.manifests[profileKey] ?? [];
    const remoteFiles =
      params.remoteFilesOverride ?? (await browse(provider, remoteFolderId));

    const safeLocals = (params.localFiles ?? []).filter((f) =>
      isSafeRelativePath(f.relativePath || f.name)
    );

    const plan = computeSyncPlan(baseEntries, safeLocals, remoteFiles, direction);
    return {
      profileId: profileKey,
      provider,
      remoteFolderId,
      direction,
      plan,
      manifestCount: baseEntries.length,
    };
  }

  async function executeSync(params: {
    profileId?: string;
    provider?: CloudSyncTargetId;
    remoteFolderId?: string;
    direction?: SyncDirection;
    conflictPolicy?: SyncConflictPolicy;
    conflictResolutions?: Record<string, SyncConflictPolicy>;
    localFiles: Array<LocalSyncFileInput & { base64?: string }>;
  }): Promise<ExecuteSyncResult> {
    const profile = params.profileId
      ? ledger.profiles.find((p) => p.id === params.profileId)
      : undefined;

    const provider: CloudSyncTargetId = profile?.provider ?? params.provider ?? 'local_mirror';
    const remoteFolderId = profile?.remoteFolderId ?? params.remoteFolderId ?? 'root';
    const direction: SyncDirection = profile?.direction ?? params.direction ?? 'bidirectional';
    const profileKey = profile?.id ?? `${provider}:${remoteFolderId}`;

    const localByPath = new Map<string, LocalSyncFileInput & { base64?: string }>();
    for (const lf of params.localFiles ?? []) {
      const rel = (lf.relativePath || lf.name).trim();
      if (isSafeRelativePath(rel)) {
        localByPath.set(rel, { ...lf, relativePath: rel });
      }
    }

    const baseEntries = [...(ledger.manifests[profileKey] ?? [])];
    const manifestMap = new Map<string, SyncManifestEntry>(
      baseEntries.map((e) => [e.relativePath, e])
    );

    const remoteFiles = await browse(provider, remoteFolderId);
    const initialPlan = computeSyncPlan(
      baseEntries,
      Array.from(localByPath.values()),
      remoteFiles,
      direction
    );

    const expandedActions: SyncPlanItem[] = [];
    const remainingConflicts: SyncPlanItem[] = [];

    for (const item of initialPlan.items) {
      if (item.action === 'conflict') {
        const chosenPolicy =
          params.conflictResolutions?.[item.relativePath] ?? params.conflictPolicy;
        if (!chosenPolicy) {
          remainingConflicts.push(item);
        } else {
          const resolved = resolveConflictPlanItem(item, chosenPolicy);
          expandedActions.push(...resolved);
        }
      } else {
        expandedActions.push(item);
      }
    }

    const pulledFiles: PulledCloudFilePayload[] = [];
    const pushedFiles: ExecuteSyncResult['pushedFiles'] = [];
    const nowIso = new Date().toISOString();

    for (const act of expandedActions) {
      if (act.action === 'push_create' || act.action === 'push_update') {
        const sourceKey =
          act.sourceLocalPath ||
          (act.resolvedPolicy === 'keep_both' && act.baseEntry
            ? act.baseEntry.relativePath
            : act.localFile?.relativePath || act.relativePath);
        const localPayload = localByPath.get(sourceKey) ?? localByPath.get(act.relativePath);
        if (!localPayload || typeof localPayload.base64 !== 'string') continue;

        const uploaded = await pushFile({
          provider,
          folderId: remoteFolderId,
          fileName: act.relativePath,
          base64: localPayload.base64,
          mimeType: localPayload.mimeType,
          existingRemoteId: act.action === 'push_update' ? act.remoteFile?.id : undefined,
        });

        pushedFiles.push({
          relativePath: act.relativePath,
          remoteId: uploaded.remoteId,
          sha256: uploaded.sha256,
          sizeBytes: uploaded.sizeBytes,
          syncedAt: nowIso,
        });

        manifestMap.set(act.relativePath, {
          relativePath: act.relativePath,
          remoteId: uploaded.remoteId,
          localSha256: uploaded.sha256,
          remoteChecksum: uploaded.sha256,
          localMtimeMs: localPayload.mtimeMs || Date.now(),
          remoteMtimeMs: Date.parse(uploaded.modifiedAt) || Date.now(),
          etag: uploaded.etag,
          sizeBytes: uploaded.sizeBytes,
          updatedAt: nowIso,
        });
      } else if (act.action === 'pull_create' || act.action === 'pull_update') {
        if (!act.remoteFile) continue;
        const pulled = await pullFile(provider, act.remoteFile.id, remoteFolderId);
        pulledFiles.push(pulled);

        manifestMap.set(act.relativePath, {
          relativePath: act.relativePath,
          remoteId: pulled.remoteId,
          localSha256: pulled.sha256,
          remoteChecksum: act.remoteFile.checksum || pulled.sha256,
          localMtimeMs: Date.now(),
          remoteMtimeMs: act.remoteFile.mtimeMs,
          etag: pulled.etag || act.remoteFile.etag,
          sizeBytes: pulled.sizeBytes,
          updatedAt: nowIso,
        });
      } else if (act.action === 'unchanged' && act.localFile && act.remoteFile && !manifestMap.has(act.relativePath)) {
        manifestMap.set(act.relativePath, {
          relativePath: act.relativePath,
          remoteId: act.remoteFile.id,
          localSha256: act.localFile.sha256,
          remoteChecksum: act.remoteFile.checksum || act.localFile.sha256,
          localMtimeMs: act.localFile.mtimeMs,
          remoteMtimeMs: act.remoteFile.mtimeMs,
          etag: act.remoteFile.etag,
          sizeBytes: act.localFile.sizeBytes,
          updatedAt: nowIso,
        });
      }
    }

    ledger.manifests[profileKey] = Array.from(manifestMap.values());
    if (profile) {
      profile.lastSyncedAt = nowIso;
    }
    saveLedger();

    const auditEntry = appendAuditLog({
      profileId: profile?.id,
      provider,
      action: Object.keys(params.conflictResolutions ?? {}).length > 0 ? 'conflict_resolve' : 'sync_execute',
      status: remainingConflicts.length > 0 ? 'partial' : 'ok',
      summary: `Synced ${provider}: ↑${pushedFiles.length} pushed, ↓${pulledFiles.length} pulled, ⚠${remainingConflicts.length} conflicts`,
      details: {
        pushed: pushedFiles.length,
        pulled: pulledFiles.length,
        conflicts: remainingConflicts.length,
      },
    });

    return {
      profileId: profileKey,
      provider,
      syncedAt: nowIso,
      pushedCount: pushedFiles.length,
      pulledCount: pulledFiles.length,
      conflictCount: remainingConflicts.length,
      pulledFiles,
      pushedFiles,
      remainingConflicts,
      auditEntry,
    };
  }

  function resetSandboxDemo(): void {
    fs.mkdirSync(sandboxBaseDir, { recursive: true });
    for (const ent of fs.readdirSync(sandboxBaseDir, { withFileTypes: true })) {
      const fullPath = path.resolve(sandboxBaseDir, ent.name);
      if (fullPath.startsWith(sandboxBaseDir + path.sep)) {
        fs.rmSync(fullPath, { recursive: true, force: true });
      }
    }
    delete ledger.manifests['local_mirror:root'];
    for (const p of ledger.profiles) {
      if (p.provider === 'local_mirror') {
        delete ledger.manifests[p.id];
      }
    }
    saveLedger();
  }

  return {
    getStatus,
    saveOAuthConfig,
    startOAuth,
    handleOAuthCallback,
    disconnectProvider,
    browse,
    mkdir,
    pullFile,
    pushFile,
    upsertProfile,
    deleteProfile,
    planSync,
    executeSync,
    resetSandboxDemo,
  };
}

export type CloudSyncService = ReturnType<typeof createCloudSyncService>;

function deriveRequestOrigin(req: Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function buildOAuthCallbackHtml(payload: {
  ok: boolean;
  provider: string;
  email?: string;
  error?: string;
}): string {
  const safeJson = JSON.stringify({
    type: 'LABFLOW_CLOUD_OAUTH_RESULT',
    ...payload,
  }).replace(/</g, '\\u003c');

  const safeTitle = payload.ok ? 'Cloud Authorization Complete' : 'Cloud Authorization Failed';
  const safeMsg = payload.ok
    ? `Connected successfully. This window will close automatically.`
    : `Authorization failed. You may close this window and retry.`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #0f172a; color: #f8fafc; }
    .card { max-width: 420px; padding: 24px 28px; border: 1px solid #334155; background: #1e293b; text-align: center; }
    h1 { font-size: 16px; margin: 0 0 8px; }
    p { font-size: 13px; color: #cbd5e1; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeTitle}</h1>
    <p>${safeMsg}</p>
  </div>
  <script>
    (function () {
      var data = ${safeJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, '*');
        }
      } catch (e) {}
      setTimeout(function () { window.close(); }, 350);
    })();
  </script>
</body>
</html>`;
}

export function registerCloudSyncRoutes(app: Express, service: CloudSyncService): void {
  // 1. Status, Accounts, Profiles & Audit Logs
  app.get('/api/v1/cloud-sync/status', (req: Request, res: Response) => {
    try {
      res.json(service.getStatus(deriveRequestOrigin(req)));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load cloud sync status' });
    }
  });

  // 2. Save OAuth Client Config into AES-256-GCM Vault
  app.post('/api/v1/cloud-sync/config', (req: Request, res: Response) => {
    try {
      const { provider, clientId, clientSecret, scopeMode } = req.body ?? {};
      if (!isCloudProviderId(String(provider))) {
        return res.status(400).json({ error: 'Invalid provider. Expected google_drive or onedrive.' });
      }
      const account = service.saveOAuthConfig(provider, { clientId, clientSecret, scopeMode });
      res.json({ ok: true, account, status: service.getStatus(deriveRequestOrigin(req)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save OAuth configuration' });
    }
  });

  // 3. Start OAuth 2.0 + PKCE Authorization URL
  app.get('/api/v1/cloud-sync/oauth/:provider/start', (req: Request, res: Response) => {
    try {
      const provider = String(req.params.provider);
      if (!isCloudProviderId(provider)) {
        return res.status(400).json({ error: 'Invalid provider' });
      }
      const started = service.startOAuth(provider, deriveRequestOrigin(req));
      res.json(started);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start OAuth flow' });
    }
  });

  // 4. OAuth Callback (handle both with and without trailing slash)
  const oauthCallbackHandler = async (req: Request, res: Response) => {
    const provider = String(req.params.provider);
    if (!isCloudProviderId(provider)) {
      return res.status(400).send(buildOAuthCallbackHtml({ ok: false, provider, error: 'Invalid provider' }));
    }
    const errParam = typeof req.query.error === 'string' ? req.query.error : '';
    const errDesc = typeof req.query.error_description === 'string' ? req.query.error_description : '';
    if (errParam) {
      return res
        .status(200)
        .type('html')
        .send(buildOAuthCallbackHtml({ ok: false, provider, error: errDesc || errParam }));
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code || !state) {
      return res
        .status(400)
        .type('html')
        .send(buildOAuthCallbackHtml({ ok: false, provider, error: 'Missing code or state parameter' }));
    }

    try {
      const result = await service.handleOAuthCallback(provider, code, state);
      if (result.ok) {
        return res.status(200).type('html').send(
          buildOAuthCallbackHtml({ ok: true, provider, email: result.email })
        );
      }
      return res.status(200).type('html').send(
        buildOAuthCallbackHtml({ ok: false, provider, error: result.error })
      );
    } catch (err) {
      return res.status(500).type('html').send(
        buildOAuthCallbackHtml({
          ok: false,
          provider,
          error: err instanceof Error ? err.message : 'OAuth callback error',
        })
      );
    }
  };
  app.get('/api/v1/cloud-sync/oauth/:provider/callback', oauthCallbackHandler);
  app.get('/api/v1/cloud-sync/oauth/:provider/callback/', oauthCallbackHandler);

  // 5. Disconnect OAuth account
  app.post('/api/v1/cloud-sync/oauth/:provider/disconnect', (req: Request, res: Response) => {
    try {
      const provider = String(req.params.provider);
      if (!isCloudProviderId(provider)) {
        return res.status(400).json({ error: 'Invalid provider' });
      }
      const account = service.disconnectProvider(provider);
      res.json({ ok: true, account, status: service.getStatus(deriveRequestOrigin(req)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Disconnect failed' });
    }
  });

  // 6. Browse remote folder
  app.get('/api/v1/cloud-sync/browse/:provider', async (req: Request, res: Response) => {
    try {
      const provider = String(req.params.provider);
      if (!isCloudSyncTargetId(provider)) {
        return res.status(400).json({ error: 'Invalid cloud target provider' });
      }
      const folderId = typeof req.query.folderId === 'string' ? req.query.folderId : 'root';
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const items = await service.browse(provider, folderId, q);
      res.json({ provider, folderId, items });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cloud browse failed' });
    }
  });

  // 7. Create remote folder
  app.post('/api/v1/cloud-sync/mkdir/:provider', async (req: Request, res: Response) => {
    try {
      const provider = String(req.params.provider);
      if (!isCloudSyncTargetId(provider)) {
        return res.status(400).json({ error: 'Invalid cloud target provider' });
      }
      const { parentId, name } = req.body ?? {};
      if (!name || typeof name !== 'string') {
        return res.status(400).json({ error: 'Folder name is required' });
      }
      const folder = await service.mkdir(provider, parentId, name);
      res.json({ ok: true, folder });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Folder creation failed' });
    }
  });

  // 8. Pull remote file (returns base64 + sha256 for LabFileVault registration)
  app.post('/api/v1/cloud-sync/pull', async (req: Request, res: Response) => {
    try {
      const { provider, remoteId, folderId } = req.body ?? {};
      if (!isCloudSyncTargetId(String(provider)) || !remoteId) {
        return res.status(400).json({ error: 'Valid provider and remoteId are required' });
      }
      const file = await service.pullFile(provider, String(remoteId), folderId ? String(folderId) : 'root');
      res.json({ ok: true, file });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cloud pull failed' });
    }
  });

  // 9. Push local LabFileVault file to remote folder
  app.post('/api/v1/cloud-sync/push', async (req: Request, res: Response) => {
    try {
      const { provider, folderId, fileName, base64, mimeType, existingRemoteId } = req.body ?? {};
      if (!isCloudSyncTargetId(String(provider)) || !fileName || typeof base64 !== 'string') {
        return res.status(400).json({ error: 'Valid provider, fileName, and base64 payload are required' });
      }
      const uploaded = await service.pushFile({
        provider,
        folderId: folderId ? String(folderId) : 'root',
        fileName: String(fileName),
        base64,
        mimeType: mimeType ? String(mimeType) : undefined,
        existingRemoteId: existingRemoteId ? String(existingRemoteId) : undefined,
      });
      res.json({ ok: true, uploaded });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cloud push failed' });
    }
  });

  // 10. Create / Update Sync Profile
  app.post('/api/v1/cloud-sync/profiles', (req: Request, res: Response) => {
    try {
      const { id, name, provider, remoteFolderId, remoteFolderPath, direction, autoIntervalMin, conflictPolicy } =
        req.body ?? {};
      if (!isCloudSyncTargetId(String(provider))) {
        return res.status(400).json({ error: 'Invalid provider' });
      }
      const profile = service.upsertProfile({
        id: id ? String(id) : undefined,
        name: String(name || `${provider} Sync`),
        provider,
        remoteFolderId: remoteFolderId ? String(remoteFolderId) : 'root',
        remoteFolderPath: remoteFolderPath ? String(remoteFolderPath) : '/',
        direction,
        autoIntervalMin,
        conflictPolicy,
      });
      res.json({ ok: true, profile, profiles: service.getStatus(deriveRequestOrigin(req)).profiles });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save sync profile' });
    }
  });

  // 11. Delete Sync Profile
  app.delete('/api/v1/cloud-sync/profiles/:id', (req: Request, res: Response) => {
    const deleted = service.deleteProfile(String(req.params.id));
    res.json({ ok: deleted, profiles: service.getStatus(deriveRequestOrigin(req)).profiles });
  });

  // 12. Dry-Run 3-Way Diff Plan
  app.post('/api/v1/cloud-sync/plan', async (req: Request, res: Response) => {
    try {
      const { profileId, provider, remoteFolderId, direction, localFiles } = req.body ?? {};
      if (provider && !isCloudSyncTargetId(String(provider))) {
        return res.status(400).json({ error: 'Invalid provider' });
      }
      const result = await service.planSync({
        profileId: profileId ? String(profileId) : undefined,
        provider,
        remoteFolderId: remoteFolderId ? String(remoteFolderId) : undefined,
        direction,
        localFiles: Array.isArray(localFiles) ? localFiles : [],
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Sync plan calculation failed' });
    }
  });

  // 13. Execute Bidirectional Sync
  app.post('/api/v1/cloud-sync/execute', async (req: Request, res: Response) => {
    try {
      const {
        profileId,
        provider,
        remoteFolderId,
        direction,
        conflictPolicy,
        conflictResolutions,
        localFiles,
      } = req.body ?? {};
      if (provider && !isCloudSyncTargetId(String(provider))) {
        return res.status(400).json({ error: 'Invalid provider' });
      }
      const result = await service.executeSync({
        profileId: profileId ? String(profileId) : undefined,
        provider,
        remoteFolderId: remoteFolderId ? String(remoteFolderId) : undefined,
        direction,
        conflictPolicy,
        conflictResolutions:
          conflictResolutions && typeof conflictResolutions === 'object' ? conflictResolutions : undefined,
        localFiles: Array.isArray(localFiles) ? localFiles : [],
      });
      res.json({ ok: true, result, status: service.getStatus(deriveRequestOrigin(req)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Bidirectional sync failed' });
    }
  });

  // 14. Reset Explicit Local Sandbox Mirror for deterministic offline diff/conflict demos
  app.post('/api/v1/cloud-sync/sandbox/reset', (_req: Request, res: Response) => {
    try {
      service.resetSandboxDemo();
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Sandbox reset failed' });
    }
  });
}
