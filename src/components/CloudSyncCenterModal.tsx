// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v14.0 — Bidirectional Cloud Sync Center Modal
 * Real OAuth 2.0 (PKCE S256) × Google Drive API v3 × Microsoft OneDrive Graph API v1.0
 * + Explicit Offline Local Sandbox Mirror for 3-way diff & conflict verification.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CloudAccountStatus,
  CloudProviderId,
  CloudRemoteItem,
  CloudSyncTargetId,
  formatQuotaBytes,
  GoogleDriveScopeMode,
  LocalSyncFileInput,
  SyncAuditLogEntry,
  SyncConflictPolicy,
  SyncDirection,
  SyncPlanItem,
  SyncPlanResult,
  SyncProfile,
} from '../engines/cloudSyncEngine';
import {
  formatFileSize,
  getFileExtension,
  LabVaultFile,
  listVaultFiles,
  registerVaultFiles,
  subscribeVault,
  updateVaultFileMeta,
} from '../engines/labFileVault';
import { useI18n } from '../i18n/I18nContext';

export interface CloudSyncNavbarSummary {
  connectedCount: number;
  pendingConflictsCount: number;
  lastSyncedAt?: string;
  googleConnected: boolean;
  oneDriveConnected: boolean;
  autoPollProfiles: Array<{
    id: string;
    provider: CloudSyncTargetId;
    remoteFolderId: string;
    direction: SyncDirection;
    conflictPolicy: SyncConflictPolicy;
    autoIntervalMin: 0 | 1 | 5 | 15;
  }>;
}

interface CloudSyncStatusResponse {
  accounts: Record<CloudProviderId, CloudAccountStatus>;
  profiles: SyncProfile[];
  auditLogs: SyncAuditLogEntry[];
  sandboxAvailable: boolean;
  sandboxDirLabel: string;
}

interface PulledCloudFile {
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

interface CloudSyncCenterModalProps {
  open: boolean;
  onClose: () => void;
  onSummaryChange?: (summary: CloudSyncNavbarSummary) => void;
  onOpenGateways?: () => void;
}

type ModalTab = 'accounts' | 'browser' | 'profiles' | 'conflicts';

const TEXT_EXTENSIONS = new Set([
  'csv',
  'tsv',
  'txt',
  'json',
  'mpt',
  'xy',
  'dat',
  'vms',
  'obj',
  'dxf',
  'srt',
  'vtt',
  'svg',
  'md',
]);

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getVaultFileBytes(vf: LabVaultFile): Uint8Array {
  if (vf.bytes && vf.bytes.byteLength > 0) return vf.bytes;
  if (vf.textContent != null) return new TextEncoder().encode(vf.textContent);
  return new Uint8Array(0);
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = new Uint8Array(bytes.byteLength);
    buf.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic 64-hex hash if crypto.subtle is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part = ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).repeat(4);
  return part.slice(0, 64);
}

export async function buildLocalSyncPayloads(
  vaultFiles: LabVaultFile[],
  includeBase64: boolean
): Promise<Array<LocalSyncFileInput & { base64?: string }>> {
  const results: Array<LocalSyncFileInput & { base64?: string }> = [];
  for (const vf of vaultFiles) {
    const bytes = getVaultFileBytes(vf);
    const sha256 = await computeSha256Hex(bytes);
    const mtimeMs = Date.parse(vf.addedAt) || Date.now();
    results.push({
      relativePath: vf.name,
      name: vf.name,
      sha256,
      sizeBytes: bytes.byteLength,
      mtimeMs,
      vaultFileId: vf.id,
      base64: includeBase64 ? uint8ToBase64(bytes) : undefined,
    });
  }
  return results;
}

export function registerPulledFilesToVault(files: PulledCloudFile[]): LabVaultFile[] {
  if (files.length === 0) return [];
  const nowIso = new Date().toISOString();
  return registerVaultFiles(
    files.map((f) => {
      const bytes = base64ToUint8(f.base64);
      const ext = getFileExtension(f.name);
      const isText = TEXT_EXTENSIONS.has(ext) || f.mimeType.startsWith('text/');
      const textContent = isText ? new TextDecoder('utf-8').decode(bytes) : undefined;
      return {
        name: f.name,
        sizeBytes: bytes.byteLength,
        source: 'drive-sync' as const,
        bytes,
        textContent,
        metaSummary: `Cloud: ${f.provider}`,
        cloudMeta: {
          provider: f.provider,
          remoteId: f.remoteId,
          folderId: f.folderId,
          syncedAt: nowIso,
          sha256: f.sha256,
        },
      };
    })
  );
}

export const CloudSyncCenterModal: React.FC<CloudSyncCenterModalProps> = ({
  open,
  onClose,
  onSummaryChange,
  onOpenGateways,
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<ModalTab>('accounts');
  const [statusData, setStatusData] = useState<CloudSyncStatusResponse | null>(null);
  const [vaultFiles, setVaultFiles] = useState<LabVaultFile[]>(() => listVaultFiles());
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Tab 1: OAuth Setup Wizard state
  const [wizardOpen, setWizardOpen] = useState<boolean>(false);
  const [wizardProvider, setWizardProvider] = useState<CloudProviderId>('google_drive');
  const [clientIdInput, setClientIdInput] = useState<string>('');
  const [clientSecretInput, setClientSecretInput] = useState<string>('');
  const [googleScopeMode, setGoogleScopeMode] = useState<GoogleDriveScopeMode>('drive.file');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState<boolean>(false);

  // Tab 2: Cloud File Browser state
  const [browserTarget, setBrowserTarget] = useState<CloudSyncTargetId>('google_drive');
  const [folderStack, setFolderStack] = useState<Array<{ id: string; name: string }>>([
    { id: 'root', name: 'Root' },
  ]);
  const [browserItems, setBrowserItems] = useState<CloudRemoteItem[]>([]);
  const [browserLoading, setBrowserLoading] = useState<boolean>(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState<string>('');
  const [selectedRemoteIds, setSelectedRemoteIds] = useState<Set<string>>(new Set());
  const [selectedVaultIdToPush, setSelectedVaultIdToPush] = useState<string>('');

  // Tab 3: Sync Profiles & Dry-Run Diff state
  const [profileName, setProfileName] = useState<string>('');
  const [profileProvider, setProfileProvider] = useState<CloudSyncTargetId>('local_mirror');
  const [profileFolderId, setProfileFolderId] = useState<string>('root');
  const [profileDirection, setProfileDirection] = useState<SyncDirection>('bidirectional');
  const [profileConflictPolicy, setProfileConflictPolicy] =
    useState<SyncConflictPolicy>('keep_both');
  const [profileAutoInterval, setProfileAutoInterval] = useState<0 | 1 | 5 | 15>(0);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [diffPlan, setDiffPlan] = useState<SyncPlanResult | null>(null);
  const [diffMeta, setDiffMeta] = useState<{
    profileId?: string;
    provider: CloudSyncTargetId;
    remoteFolderId: string;
    direction: SyncDirection;
  } | null>(null);
  const [syncBusy, setSyncBusy] = useState<boolean>(false);

  // Tab 4: Pending Conflicts
  const [pendingConflicts, setPendingConflicts] = useState<SyncPlanItem[]>([]);

  useEffect(() => {
    setVaultFiles(listVaultFiles());
    return subscribeVault((files) => setVaultFiles(files));
  }, []);

  useEffect(() => {
    if (vaultFiles.length > 0 && !selectedVaultIdToPush) {
      setSelectedVaultIdToPush(vaultFiles[0].id);
    }
  }, [vaultFiles, selectedVaultIdToPush]);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
  }, []);

  const pushNavbarSummary = useCallback(
    (data: CloudSyncStatusResponse, conflictsCount: number) => {
      if (!onSummaryChange) return;
      const gConn = Boolean(data.accounts.google_drive?.connected);
      const oConn = Boolean(data.accounts.onedrive?.connected);
      const latestSynced = data.profiles
        .map((p) => p.lastSyncedAt)
        .filter((x): x is string => Boolean(x))
        .sort()
        .pop();
      onSummaryChange({
        connectedCount: Number(gConn) + Number(oConn),
        pendingConflictsCount: conflictsCount,
        lastSyncedAt: latestSynced,
        googleConnected: gConn,
        oneDriveConnected: oConn,
        autoPollProfiles: data.profiles
          .filter((p) => p.autoIntervalMin > 0)
          .map((p) => ({
            id: p.id,
            provider: p.provider,
            remoteFolderId: p.remoteFolderId,
            direction: p.direction,
            conflictPolicy: p.conflictPolicy,
            autoIntervalMin: p.autoIntervalMin,
          })),
      });
    },
    [onSummaryChange]
  );

  const fetchStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/v1/cloud-sync/status');
      if (!resp.ok) return;
      const data = (await resp.json()) as CloudSyncStatusResponse;
      setStatusData(data);
      if (data.accounts.google_drive?.scopeMode) {
        setGoogleScopeMode(data.accounts.google_drive.scopeMode);
      }
      if (data.profiles.length > 0 && !selectedProfileId) {
        setSelectedProfileId(data.profiles[0].id);
      }
      pushNavbarSummary(data, pendingConflicts.length);
    } catch {
      // ignore transient offline errors
    }
  }, [pendingConflicts.length, pushNavbarSummary, selectedProfileId]);

  useEffect(() => {
    if (open) {
      void fetchStatus();
    }
  }, [open, fetchStatus]);

  useEffect(() => {
    if (statusData) {
      pushNavbarSummary(statusData, pendingConflicts.length);
    }
  }, [statusData, pendingConflicts.length, pushNavbarSummary]);

  // Listen for OAuth Popup callback postMessage
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const payload = ev.data as {
        type?: string;
        ok?: boolean;
        provider?: CloudProviderId;
        email?: string;
        error?: string;
      };
      if (!payload || payload.type !== 'LABFLOW_CLOUD_OAUTH_RESULT') return;
      const providerLabel =
        payload.provider === 'onedrive' ? t('cloudSync.oneDriveName') : t('cloudSync.googleDriveName');
      if (payload.ok) {
        showToast('ok', t('cloudSync.toastOAuthConnected', { provider: providerLabel }));
        void fetchStatus();
      } else {
        showToast('err', t('cloudSync.toastOAuthFailed', { error: payload.error || 'Unknown error' }));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [fetchStatus, showToast, t]);

  const currentFolderId = folderStack[folderStack.length - 1]?.id ?? 'root';

  const loadBrowserFolder = useCallback(
    async (target: CloudSyncTargetId, folderId: string, q?: string) => {
      setBrowserLoading(true);
      setBrowserError(null);
      setSelectedRemoteIds(new Set());
      try {
        const params = new URLSearchParams({ folderId });
        if (q && q.trim()) params.set('q', q.trim());
        const resp = await fetch(`/api/v1/cloud-sync/browse/${target}?${params.toString()}`);
        const data = (await resp.json()) as { items?: CloudRemoteItem[]; error?: string };
        if (!resp.ok) {
          setBrowserItems([]);
          setBrowserError(data.error || t('cloudSync.notConnectedBrowserHint'));
        } else {
          setBrowserItems(data.items ?? []);
        }
      } catch (err) {
        setBrowserItems([]);
        setBrowserError(err instanceof Error ? err.message : 'Failed to browse cloud folder');
      } finally {
        setBrowserLoading(false);
      }
    },
    [t]
  );

  useEffect(() => {
    if (open && activeTab === 'browser') {
      void loadBrowserFolder(browserTarget, currentFolderId, searchQuery);
    }
  }, [open, activeTab, browserTarget, currentFolderId, loadBrowserFolder, searchQuery]);

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore clipboard denial in headless contexts
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1200);
    }
  };

  const handleSaveOAuthConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientIdInput.trim()) return;
    setSavingConfig(true);
    try {
      const resp = await fetch('/api/v1/cloud-sync/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: wizardProvider,
          clientId: clientIdInput.trim(),
          clientSecret: clientSecretInput.trim() || undefined,
          scopeMode: wizardProvider === 'google_drive' ? googleScopeMode : undefined,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; status?: CloudSyncStatusResponse; error?: string };
      if (!resp.ok || !data.ok) {
        showToast('err', data.error || 'Failed to save OAuth configuration');
      } else {
        if (data.status) setStatusData(data.status);
        setClientSecretInput('');
        const label =
          wizardProvider === 'onedrive' ? t('cloudSync.oneDriveName') : t('cloudSync.googleDriveName');
        showToast('ok', t('cloudSync.toastConfigSaved', { provider: label }));
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save OAuth configuration');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleStartOAuth = async (provider: CloudProviderId) => {
    try {
      const resp = await fetch(`/api/v1/cloud-sync/oauth/${provider}/start`);
      const data = (await resp.json()) as { authUrl?: string; error?: string };
      if (!resp.ok || !data.authUrl) {
        setWizardProvider(provider);
        setWizardOpen(true);
        showToast('err', data.error || t('cloudSync.honestUnconfiguredHint'));
        return;
      }
      // Open real OAuth provider authorization URL directly in popup
      const popup = window.open(
        data.authUrl,
        `labflow_oauth_${provider}`,
        'width=560,height=700,noopener=no'
      );
      if (!popup) {
        showToast('err', 'Popup blocked by browser. Please allow popups for OAuth sign-in.');
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to start OAuth');
    }
  };

  const handleDisconnect = async (provider: CloudProviderId) => {
    try {
      const resp = await fetch(`/api/v1/cloud-sync/oauth/${provider}/disconnect`, { method: 'POST' });
      const data = (await resp.json()) as { status?: CloudSyncStatusResponse };
      if (data.status) setStatusData(data.status);
      const label = provider === 'onedrive' ? t('cloudSync.oneDriveName') : t('cloudSync.googleDriveName');
      showToast('ok', t('cloudSync.toastDisconnected', { provider: label }));
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Disconnect failed');
    }
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      const resp = await fetch(`/api/v1/cloud-sync/mkdir/${browserTarget}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parentId: currentFolderId, name: newFolderName.trim() }),
      });
      const data = (await resp.json()) as { ok?: boolean; folder?: CloudRemoteItem; error?: string };
      if (!resp.ok || !data.ok) {
        showToast('err', data.error || 'Failed to create folder');
        return;
      }
      setNewFolderName('');
      showToast('ok', t('cloudSync.toastFolderCreated', { name: data.folder?.name || newFolderName }));
      void loadBrowserFolder(browserTarget, currentFolderId, searchQuery);
      void fetchStatus();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to create folder');
    }
  };

  const handlePullSelected = async () => {
    const ids = Array.from(selectedRemoteIds);
    if (ids.length === 0) return;
    setBrowserLoading(true);
    try {
      const pulled: PulledCloudFile[] = [];
      for (const remoteId of ids) {
        const resp = await fetch('/api/v1/cloud-sync/pull', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: browserTarget, remoteId, folderId: currentFolderId }),
        });
        const data = (await resp.json()) as { ok?: boolean; file?: PulledCloudFile; error?: string };
        if (resp.ok && data.file) {
          pulled.push(data.file);
        }
      }
      registerPulledFilesToVault(pulled);
      setSelectedRemoteIds(new Set());
      showToast('ok', t('cloudSync.toastPulledCount', { count: pulled.length }));
      void fetchStatus();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to pull files');
    } finally {
      setBrowserLoading(false);
    }
  };

  const handlePushVaultFile = async () => {
    const vf = vaultFiles.find((f) => f.id === selectedVaultIdToPush);
    if (!vf) return;
    setBrowserLoading(true);
    try {
      const bytes = getVaultFileBytes(vf);
      const resp = await fetch('/api/v1/cloud-sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: browserTarget,
          folderId: currentFolderId,
          fileName: vf.name,
          base64: uint8ToBase64(bytes),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        uploaded?: { remoteId: string; sha256: string; modifiedAt: string };
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.uploaded) {
        showToast('err', data.error || 'Upload failed');
      } else {
        updateVaultFileMeta(vf.id, {
          cloudMeta: {
            provider: browserTarget,
            remoteId: data.uploaded.remoteId,
            folderId: currentFolderId,
            syncedAt: new Date().toISOString(),
            sha256: data.uploaded.sha256,
          },
        });
        showToast('ok', t('cloudSync.toastPushedFile', { name: vf.name }));
        void loadBrowserFolder(browserTarget, currentFolderId, searchQuery);
        void fetchStatus();
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBrowserLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName =
      profileName.trim() ||
      (profileProvider === 'google_drive'
        ? 'Google Drive Lab Sync'
        : profileProvider === 'onedrive'
          ? 'OneDrive Lab Sync'
          : 'Sandbox Mirror Diff Task');
    try {
      const resp = await fetch('/api/v1/cloud-sync/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          provider: profileProvider,
          remoteFolderId: profileFolderId.trim() || 'root',
          remoteFolderPath: profileFolderId.trim() ? `/${profileFolderId.trim()}` : '/',
          direction: profileDirection,
          autoIntervalMin: profileAutoInterval,
          conflictPolicy: profileConflictPolicy,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; profile?: SyncProfile; error?: string };
      if (!resp.ok || !data.ok || !data.profile) {
        showToast('err', data.error || 'Failed to save sync profile');
        return;
      }
      setSelectedProfileId(data.profile.id);
      setProfileName('');
      showToast('ok', t('cloudSync.toastProfileSaved', { name: data.profile.name }));
      void fetchStatus();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save sync profile');
    }
  };

  const handleDeleteProfile = async (id: string) => {
    await fetch(`/api/v1/cloud-sync/profiles/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (selectedProfileId === id) setSelectedProfileId('');
    void fetchStatus();
  };

  const activeProfile = useMemo(
    () => statusData?.profiles.find((p) => p.id === selectedProfileId),
    [statusData, selectedProfileId]
  );

  const handlePrepareSandboxDemo = async () => {
    setSyncBusy(true);
    try {
      // 0. Reset explicit Local Sandbox Mirror + local_mirror manifest for clean deterministic 3-way diff
      await fetch('/api/v1/cloud-sync/sandbox/reset', { method: 'POST' });

      // 1. Create a real remote-only file in Local Sandbox Mirror
      const remoteOnlyCsv = '2theta_deg,intensity_cps\n18.4,1420\n28.9,3890\n36.2,5120\n44.1,2640\n';
      await fetch('/api/v1/cloud-sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'local_mirror',
          folderId: 'root',
          fileName: 'sandbox_remote_xrd.csv',
          base64: uint8ToBase64(new TextEncoder().encode(remoteOnlyCsv)),
        }),
      });

      // 2. Create a diverged file with different content on remote vs local to trigger true 3-way conflict
      const remoteDivergedCsv = 'Ewe_V,I_mA\n0.00,1.25\n0.50,4.82\n1.00,9.14\n# cloud-revision-B\n';
      await fetch('/api/v1/cloud-sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'local_mirror',
          folderId: 'root',
          fileName: 'shared_cv_run.csv',
          base64: uint8ToBase64(new TextEncoder().encode(remoteDivergedCsv)),
        }),
      });

      // 3. Register local-only + diverged local files into LabFileVault
      const localOnlyTxt = 'Sample: EXP-001\nInstrument: Reference SEM\nNote: Local draft pending cloud upload.\n';
      const localDivergedCsv = 'Ewe_V,I_mA\n0.00,1.25\n0.50,5.10\n1.00,9.88\n# local-revision-A\n';
      registerVaultFiles([
        {
          name: 'local_sem_notes.txt',
          source: 'local-upload',
          textContent: localOnlyTxt,
          bytes: new TextEncoder().encode(localOnlyTxt),
        },
        {
          name: 'shared_cv_run.csv',
          source: 'local-upload',
          textContent: localDivergedCsv,
          bytes: new TextEncoder().encode(localDivergedCsv),
        },
      ]);

      // Ensure local_mirror target is selected for immediate Dry-Run scan
      setProfileProvider('local_mirror');
      setSelectedProfileId('');
      showToast('ok', t('cloudSync.toastSandboxSeeded'));
      await fetchStatus();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to prepare sandbox pair');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleScanDiff = async () => {
    setSyncBusy(true);
    try {
      const targetProvider = activeProfile?.provider ?? profileProvider;
      const targetFolder = activeProfile?.remoteFolderId ?? (profileFolderId.trim() || 'root');
      const targetDir = activeProfile?.direction ?? profileDirection;
      const currentVault = listVaultFiles();
      const localFiles = await buildLocalSyncPayloads(currentVault, false);

      const resp = await fetch('/api/v1/cloud-sync/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: activeProfile?.id,
          provider: targetProvider,
          remoteFolderId: targetFolder,
          direction: targetDir,
          localFiles,
        }),
      });
      const data = (await resp.json()) as {
        profileId?: string;
        provider: CloudSyncTargetId;
        remoteFolderId: string;
        direction: SyncDirection;
        plan?: SyncPlanResult;
        error?: string;
      };
      if (!resp.ok || !data.plan) {
        showToast('err', data.error || 'Dry-run diff failed');
        return;
      }
      setDiffPlan(data.plan);
      setDiffMeta({
        profileId: activeProfile?.id,
        provider: data.provider,
        remoteFolderId: data.remoteFolderId,
        direction: data.direction,
      });
      const conflicts = data.plan.items.filter((i) => i.action === 'conflict');
      setPendingConflicts(conflicts);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Dry-run diff failed');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleExecuteSync = async (overrideResolutions?: Record<string, SyncConflictPolicy>, deferConflicts = false) => {
    setSyncBusy(true);
    try {
      const targetProvider = diffMeta?.provider ?? activeProfile?.provider ?? profileProvider;
      const targetFolder = diffMeta?.remoteFolderId ?? activeProfile?.remoteFolderId ?? (profileFolderId.trim() || 'root');
      const targetDir = diffMeta?.direction ?? activeProfile?.direction ?? profileDirection;
      const currentVault = listVaultFiles();
      const localFiles = await buildLocalSyncPayloads(currentVault, true);

      const resp = await fetch('/api/v1/cloud-sync/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: diffMeta?.profileId ?? activeProfile?.id,
          provider: targetProvider,
          remoteFolderId: targetFolder,
          direction: targetDir,
          conflictPolicy: deferConflicts ? undefined : activeProfile?.conflictPolicy ?? profileConflictPolicy,
          conflictResolutions: overrideResolutions,
          localFiles,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        result?: {
          pushedCount: number;
          pulledCount: number;
          conflictCount: number;
          pulledFiles: PulledCloudFile[];
          pushedFiles: Array<{
            relativePath: string;
            remoteId: string;
            sha256: string;
            syncedAt: string;
          }>;
          remainingConflicts: SyncPlanItem[];
        };
        status?: CloudSyncStatusResponse;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.result) {
        showToast('err', data.error || 'Sync execution failed');
        return;
      }

      if (data.result.pulledFiles.length > 0) {
        registerPulledFilesToVault(data.result.pulledFiles);
      }
      for (const pushed of data.result.pushedFiles) {
        const match = listVaultFiles().find(
          (vf) => vf.name.toLowerCase() === pushed.relativePath.toLowerCase()
        );
        if (match) {
          updateVaultFileMeta(match.id, {
            cloudMeta: {
              provider: targetProvider,
              remoteId: pushed.remoteId,
              folderId: targetFolder,
              syncedAt: pushed.syncedAt,
              sha256: pushed.sha256,
            },
          });
        }
      }

      setPendingConflicts(data.result.remainingConflicts);
      if (data.status) setStatusData(data.status);
      showToast(
        'ok',
        t('cloudSync.toastSyncComplete', {
          pushed: data.result.pushedCount,
          pulled: data.result.pulledCount,
          conflicts: data.result.conflictCount,
        })
      );
      await handleScanDiff();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Sync execution failed');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleResolveSingleConflict = async (relativePath: string, policy: SyncConflictPolicy) => {
    await handleExecuteSync({ [relativePath]: policy }, true);
    showToast('ok', t('cloudSync.toastConflictResolved', { file: relativePath, policy }));
  };

  const handleExportAuditJson = () => {
    const logs = statusData?.auditLogs ?? [];
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `labflow-cloud-sync-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  const googleAccount = statusData?.accounts.google_drive;
  const oneDriveAccount = statusData?.accounts.onedrive;
  const originFallback = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const googleRedirectUri =
    googleAccount?.redirectUri || `${originFallback}/api/v1/cloud-sync/oauth/google_drive/callback`;
  const oneDriveRedirectUri =
    oneDriveAccount?.redirectUri || `${originFallback}/api/v1/cloud-sync/oauth/onedrive/callback`;

  const renderStatusPill = (acc?: CloudAccountStatus) => {
    if (acc?.connected) {
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <span className="h-2 w-2 shrink-0 bg-emerald-500" />
          {t('cloudSync.statusConnected')}
        </span>
      );
    }
    if (acc?.hasOAuthConfig) {
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
          <span className="h-2 w-2 shrink-0 bg-amber-500" />
          {t('cloudSync.statusConfiguredWaiting')}
        </span>
      );
    }
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
        <span className="h-2 w-2 shrink-0 bg-slate-400" />
        {t('cloudSync.statusDisconnected')}
      </span>
    );
  };

  const renderAccountCard = (provider: CloudProviderId, acc?: CloudAccountStatus) => {
    const isGoogle = provider === 'google_drive';
    const used = acc?.quotaUsedBytes ?? 0;
    const total = acc?.quotaTotalBytes ?? 0;
    const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;

    return (
      <div
        key={provider}
        data-testid={isGoogle ? 'cloud-sync-google-card' : 'cloud-sync-onedrive-card'}
        className="flex flex-col justify-between border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isGoogle ? t('cloudSync.googleDriveName') : t('cloudSync.oneDriveName')}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {isGoogle ? t('cloudSync.googleDriveDesc') : t('cloudSync.oneDriveDesc')}
              </p>
            </div>
            {renderStatusPill(acc)}
          </div>

          {acc?.connected ? (
            <div className="space-y-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
              <div className="font-mono text-slate-800 dark:text-slate-200">
                {acc.displayName ? `${acc.displayName} · ` : ''}
                {acc.email}
              </div>
              {total > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                    <span>{t('cloudSync.quotaLabel')}</span>
                    <span className="font-mono">
                      {formatQuotaBytes(used)} / {formatQuotaBytes(total)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800">
                    <div className="h-full bg-blue-600" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}
              {acc.tokenExpiresAt && (
                <div className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                  {t('cloudSync.tokenExpiryLabel')} {new Date(acc.tokenExpiresAt).toLocaleTimeString()}
                </div>
              )}
            </div>
          ) : (
            <div className="border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
              {acc?.hasOAuthConfig ? (
                <div className="space-y-1">
                  <div className="font-mono text-[10px] text-slate-700 dark:text-slate-300">
                    Client ID: {acc.clientIdPreview} ({acc.configSource.toUpperCase()})
                  </div>
                  <p>{t('cloudSync.honestUnauthorizedHint')}</p>
                </div>
              ) : (
                <p>{t('cloudSync.honestUnconfiguredHint')}</p>
              )}
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          {!acc?.connected ? (
            <button
              type="button"
              data-testid={`cloud-sync-connect-${provider}`}
              onClick={() => void handleStartOAuth(provider)}
              className={`px-3 py-1.5 text-xs font-semibold text-white transition-colors ${
                isGoogle
                  ? 'bg-blue-600 hover:bg-blue-700'
                  : 'bg-sky-700 hover:bg-sky-800'
              }`}
            >
              {isGoogle ? t('cloudSync.connectGoogleBtn') : t('cloudSync.connectOneDriveBtn')}
            </button>
          ) : (
            <button
              type="button"
              data-testid={`cloud-sync-disconnect-${provider}`}
              onClick={() => void handleDisconnect(provider)}
              className="border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {t('cloudSync.disconnectBtn')}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setWizardProvider(provider);
              setWizardOpen(true);
            }}
            className="border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('cloudSync.configBtn')}
          </button>
        </div>
      </div>
    );
  };

  const renderDiffActionBadge = (action: SyncPlanItem['action']) => {
    switch (action) {
      case 'push_create':
        return (
          <span className="border border-blue-300 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
            ↑ {t('cloudSync.diffActionPushCreate')}
          </span>
        );
      case 'push_update':
        return (
          <span className="border border-indigo-300 bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
            ↑ {t('cloudSync.diffActionPushUpdate')}
          </span>
        );
      case 'pull_create':
        return (
          <span className="border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
            ↓ {t('cloudSync.diffActionPullCreate')}
          </span>
        );
      case 'pull_update':
        return (
          <span className="border border-teal-300 bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-800 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300">
            ↓ {t('cloudSync.diffActionPullUpdate')}
          </span>
        );
      case 'conflict':
        return (
          <span className="border border-amber-400 bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            ⚠ {t('cloudSync.diffActionConflict')}
          </span>
        );
      default:
        return (
          <span className="border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            = {t('cloudSync.diffActionUnchanged')}
          </span>
        );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('cloudSync.modalTitle')}
      data-testid="cloud-sync-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[86vh] w-full max-w-5xl flex-col border border-slate-300 bg-slate-50 shadow-2xl dark:border-slate-700 dark:bg-slate-950">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t('cloudSync.modalTitle')}
            </h2>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {t('cloudSync.modalSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenGateways && (
              <button
                type="button"
                data-testid="cloud-sync-open-gateways-btn"
                onClick={() => {
                  onClose();
                  onOpenGateways();
                }}
                className="border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-200"
              >
                {t('v19.settingsOpenGatewaysBtn')}
              </button>
            )}
            <button
              type="button"
              data-testid="cloud-sync-close-btn"
              onClick={onClose}
              className="border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t('cloudSync.closeBtn')}
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div
          role="tablist"
          aria-label={t('cloudSync.modalTitle')}
          className="flex items-center gap-1 border-b border-slate-200 bg-slate-100 px-5 pt-2 dark:border-slate-800 dark:bg-slate-900/70"
        >
          {(
            [
              { id: 'accounts', label: t('cloudSync.tabAccounts') },
              { id: 'browser', label: t('cloudSync.tabBrowser') },
              { id: 'profiles', label: t('cloudSync.tabProfiles') },
              {
                id: 'conflicts',
                label: t('cloudSync.tabConflicts'),
                badge: pendingConflicts.length,
              },
            ] as Array<{ id: ModalTab; label: string; badge?: number }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              data-testid={`cloud-sync-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 border-x border-t px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'border-slate-200 bg-slate-50 text-blue-700 dark:border-slate-700 dark:bg-slate-950 dark:text-cyan-300'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge != null && tab.badge > 0 && (
                <span className="bg-amber-600 px-1.5 py-0.2 font-mono text-[10px] font-bold text-white">
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Inline Toast Banner */}
        {toast && (
          <div
            data-testid="cloud-sync-toast"
            className={`flex items-center justify-between border-b px-5 py-2 text-xs font-medium ${
              toast.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="ml-4 font-mono text-[10px] underline"
            >
              ×
            </button>
          </div>
        )}

        {/* Scrollable Tab Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {/* ==================== TAB 1: ACCOUNTS & OAUTH SETUP ==================== */}
          {activeTab === 'accounts' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {renderAccountCard('google_drive', googleAccount)}
                {renderAccountCard('onedrive', oneDriveAccount)}
              </div>

              {/* Expandable OAuth Developer Credential Setup Wizard */}
              <div className="border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  aria-expanded={wizardOpen}
                  data-testid="cloud-sync-wizard-toggle"
                  onClick={() => setWizardOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-bold text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800/60"
                >
                  <span>
                    {wizardOpen ? '▾ ' : '▸ '}
                    {wizardOpen ? t('cloudSync.wizardToggleHide') : t('cloudSync.wizardToggleOpen')}
                  </span>
                  <span className="font-mono text-[10px] font-normal text-slate-500">
                    OAuth 2.0 PKCE (S256) · AES-256-GCM
                  </span>
                </button>

                {wizardOpen && (
                  <div
                    data-testid="cloud-sync-wizard-panel"
                    className="space-y-4 border-t border-slate-200 p-4 dark:border-slate-800"
                  >
                    {/* Copyable Exact Redirect URIs */}
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        {t('cloudSync.redirectUriLabel')}
                      </div>
                      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                        {[
                          { key: 'google_drive', label: 'Google Drive', uri: googleRedirectUri },
                          { key: 'onedrive', label: 'OneDrive', uri: oneDriveRedirectUri },
                        ].map((row) => (
                          <div
                            key={row.key}
                            className="flex items-center gap-2 border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <span className="shrink-0 text-[10px] font-bold text-slate-600 dark:text-slate-400">
                              {row.label}
                            </span>
                            <code
                              data-testid={`cloud-sync-redirect-uri-${row.key}`}
                              className="min-w-0 flex-1 truncate font-mono text-[11px] text-blue-800 dark:text-cyan-300"
                            >
                              {row.uri}
                            </code>
                            <button
                              type="button"
                              onClick={() => void handleCopyText(row.key, row.uri)}
                              className="shrink-0 border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              {copiedKey === row.key ? t('cloudSync.copiedBtn') : t('cloudSync.copyBtn')}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Encrypted Credential Save Form */}
                    <form onSubmit={handleSaveOAuthConfig} className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div>
                        <label
                          htmlFor="cloud-oauth-provider"
                          className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('cloudSync.providerLabel')}
                        </label>
                        <select
                          id="cloud-oauth-provider"
                          data-testid="cloud-sync-config-provider"
                          value={wizardProvider}
                          onChange={(e) => setWizardProvider(e.target.value as CloudProviderId)}
                          className="w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="google_drive">Google Drive (API v3)</option>
                          <option value="onedrive">Microsoft OneDrive (Graph v1.0)</option>
                        </select>
                      </div>

                      {wizardProvider === 'google_drive' && (
                        <div>
                          <label
                            htmlFor="cloud-google-scope"
                            className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                          >
                            {t('cloudSync.googleScopeLabel')}
                          </label>
                          <select
                            id="cloud-google-scope"
                            data-testid="cloud-sync-google-scope"
                            value={googleScopeMode}
                            onChange={(e) => setGoogleScopeMode(e.target.value as GoogleDriveScopeMode)}
                            className="w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="drive.file">{t('cloudSync.googleScopeFile')}</option>
                            <option value="drive">{t('cloudSync.googleScopeFull')}</option>
                          </select>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="cloud-oauth-client-id"
                          className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('cloudSync.clientIdLabel')}
                        </label>
                        <input
                          id="cloud-oauth-client-id"
                          data-testid="cloud-sync-client-id-input"
                          type="text"
                          required
                          value={clientIdInput}
                          onChange={(e) => setClientIdInput(e.target.value)}
                          placeholder={
                            wizardProvider === 'google_drive'
                              ? 'xxxx.apps.googleusercontent.com'
                              : '00000000-0000-0000-0000-000000000000'
                          }
                          className="w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="cloud-oauth-client-secret"
                          className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('cloudSync.clientSecretLabel')}
                        </label>
                        <input
                          id="cloud-oauth-client-secret"
                          data-testid="cloud-sync-client-secret-input"
                          type="password"
                          value={clientSecretInput}
                          onChange={(e) => setClientSecretInput(e.target.value)}
                          placeholder={t('cloudSync.clientSecretPlaceholder')}
                          className="w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>

                      <div className="md:col-span-2 flex items-center justify-between gap-3 pt-1">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          <strong className="text-slate-700 dark:text-slate-300">
                            {t('cloudSync.setupStepsTitle')}:{' '}
                          </strong>
                          {wizardProvider === 'google_drive'
                            ? t('cloudSync.googleSteps')
                            : t('cloudSync.oneDriveSteps')}
                        </div>
                        <button
                          type="submit"
                          disabled={savingConfig}
                          data-testid="cloud-sync-save-config-btn"
                          className="shrink-0 bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                        >
                          {t('cloudSync.saveConfigBtn')}
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>

              {/* Explicit Offline Sandbox Notice Card */}
              <div className="border border-amber-200 bg-amber-50/60 p-3 text-xs dark:border-amber-900/60 dark:bg-amber-950/20">
                <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-300">
                  <span>{t('cloudSync.sandboxName')}</span>
                  <span className="border border-amber-400 bg-amber-100 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase dark:border-amber-700 dark:bg-amber-950">
                    {t('cloudSync.sandboxBadge')}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-200/80">
                  {t('cloudSync.sandboxNotice')}
                </p>
              </div>
            </div>
          )}

          {/* ==================== TAB 2: CLOUD FILE BROWSER ==================== */}
          {activeTab === 'browser' && (
            <div className="space-y-3">
              {/* Target + Search + New Folder Bar */}
              <div className="flex flex-wrap items-center gap-2 border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                <select
                  aria-label={t('cloudSync.providerLabel')}
                  data-testid="cloud-sync-browser-target"
                  value={browserTarget}
                  onChange={(e) => {
                    setBrowserTarget(e.target.value as CloudSyncTargetId);
                    setFolderStack([{ id: 'root', name: t('cloudSync.breadcrumbRoot') }]);
                  }}
                  className="border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="google_drive">{t('cloudSync.googleDriveName')}</option>
                  <option value="onedrive">{t('cloudSync.oneDriveName')}</option>
                  <option value="local_mirror">
                    {t('cloudSync.sandboxName')} [{t('cloudSync.sandboxBadge')}]
                  </option>
                </select>

                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('cloudSync.searchPlaceholder')}
                  className="min-w-[160px] flex-1 border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => void loadBrowserFolder(browserTarget, currentFolderId, searchQuery)}
                  className="border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                >
                  {t('cloudSync.refreshBtn')}
                </button>

                <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2 dark:border-slate-700">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder={t('cloudSync.newFolderPlaceholder')}
                    className="w-36 border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateFolder()}
                    className="bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600"
                  >
                    {t('cloudSync.createFolderBtn')}
                  </button>
                </div>
              </div>

              {/* Breadcrumbs + Pull / Push Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  {folderStack.map((crumb, idx) => (
                    <React.Fragment key={`${crumb.id}-${idx}`}>
                      {idx > 0 && <span>/</span>}
                      <button
                        type="button"
                        onClick={() => setFolderStack((prev) => prev.slice(0, idx + 1))}
                        className="hover:text-blue-700 hover:underline dark:hover:text-cyan-300"
                      >
                        {idx === 0 ? t('cloudSync.breadcrumbRoot') : crumb.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={selectedRemoteIds.size === 0 || browserLoading}
                    data-testid="cloud-sync-pull-selected-btn"
                    onClick={() => void handlePullSelected()}
                    className="bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                  >
                    {t('cloudSync.pullSelectedBtn', { count: selectedRemoteIds.size })}
                  </button>

                  <div className="flex items-center gap-1.5 border-l border-slate-300 pl-2 dark:border-slate-700">
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">
                      {t('cloudSync.pushVaultFileLabel')}
                    </span>
                    <select
                      value={selectedVaultIdToPush}
                      onChange={(e) => setSelectedVaultIdToPush(e.target.value)}
                      className="max-w-[180px] border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      {vaultFiles.length === 0 ? (
                        <option value="">{t('cloudSync.noVaultFilesOption')}</option>
                      ) : (
                        vaultFiles.map((vf) => (
                          <option key={vf.id} value={vf.id}>
                            {vf.name}
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedVaultIdToPush || browserLoading}
                      data-testid="cloud-sync-push-vault-btn"
                      onClick={() => void handlePushVaultFile()}
                      className="bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                    >
                      {t('cloudSync.pushVaultBtn')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Remote Files Table */}
              <div className="border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                {browserError ? (
                  <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400">
                    <p className="font-medium text-amber-800 dark:text-amber-300">{browserError}</p>
                    <p className="mt-1">{t('cloudSync.notConnectedBrowserHint')}</p>
                  </div>
                ) : browserItems.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {browserLoading ? '…' : t('cloudSync.emptyFolderHint')}
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                      <tr>
                        <th className="w-8 px-3 py-2" />
                        <th className="px-3 py-2">{t('cloudSync.colName')}</th>
                        <th className="px-3 py-2">{t('cloudSync.colType')}</th>
                        <th className="px-3 py-2">{t('cloudSync.colSize')}</th>
                        <th className="px-3 py-2">{t('cloudSync.colModified')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {browserItems.map((item) => {
                        const checked = selectedRemoteIds.has(item.id);
                        return (
                          <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-3 py-1.5">
                              {!item.isFolder && (
                                <input
                                  type="checkbox"
                                  aria-label={item.name}
                                  checked={checked}
                                  onChange={() => {
                                    setSelectedRemoteIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(item.id)) next.delete(item.id);
                                      else next.add(item.id);
                                      return next;
                                    });
                                  }}
                                />
                              )}
                            </td>
                            <td className="px-3 py-1.5 font-mono">
                              {item.isFolder ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFolderStack((prev) => [...prev, { id: item.id, name: item.name }])
                                  }
                                  className="font-semibold text-blue-700 hover:underline dark:text-cyan-300"
                                >
                                  📁 {item.name}
                                </button>
                              ) : (
                                <span className="text-slate-800 dark:text-slate-200">{item.name}</span>
                              )}
                            </td>
                            <td className="px-3 py-1.5 text-[11px] text-slate-500">
                              {item.isFolder ? t('cloudSync.typeFolder') : t('cloudSync.typeFile')}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                              {item.isFolder ? '—' : formatFileSize(item.sizeBytes)}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                              {new Date(item.modifiedAt).toLocaleString()}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 3: SYNC PROFILES & 3-WAY DRY-RUN DIFF ==================== */}
          {activeTab === 'profiles' && (
            <div className="space-y-4">
              {/* Create Sync Profile Form */}
              <form
                onSubmit={handleSaveProfile}
                className="grid grid-cols-1 gap-2.5 border border-slate-200 bg-white p-3.5 md:grid-cols-6 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="md:col-span-2">
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    {t('cloudSync.profileSectionTitle')}
                  </label>
                  <input
                    type="text"
                    data-testid="cloud-sync-profile-name-input"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    placeholder={t('cloudSync.newProfileNamePlaceholder')}
                    className="w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    {t('cloudSync.providerLabel')}
                  </label>
                  <select
                    data-testid="cloud-sync-profile-provider"
                    value={profileProvider}
                    onChange={(e) => setProfileProvider(e.target.value as CloudSyncTargetId)}
                    className="w-full border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="google_drive">Google Drive</option>
                    <option value="onedrive">Microsoft OneDrive</option>
                    <option value="local_mirror">
                      {t('cloudSync.sandboxName')} [{t('cloudSync.sandboxBadge')}]
                    </option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    {t('cloudSync.directionLabel')}
                  </label>
                  <select
                    data-testid="cloud-sync-profile-direction"
                    value={profileDirection}
                    onChange={(e) => setProfileDirection(e.target.value as SyncDirection)}
                    className="w-full border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="bidirectional">{t('cloudSync.dirBidirectional')}</option>
                    <option value="push_only">{t('cloudSync.dirPushOnly')}</option>
                    <option value="pull_only">{t('cloudSync.dirPullOnly')}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    {t('cloudSync.conflictPolicyLabel')}
                  </label>
                  <select
                    value={profileConflictPolicy}
                    onChange={(e) => setProfileConflictPolicy(e.target.value as SyncConflictPolicy)}
                    className="w-full border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="keep_both">{t('cloudSync.policyKeepBoth')}</option>
                    <option value="keep_local">{t('cloudSync.policyKeepLocal')}</option>
                    <option value="keep_remote">{t('cloudSync.policyKeepRemote')}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    {t('cloudSync.autoIntervalLabel')}
                  </label>
                  <select
                    value={profileAutoInterval}
                    onChange={(e) =>
                      setProfileAutoInterval(Number(e.target.value) as 0 | 1 | 5 | 15)
                    }
                    className="w-full border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value={0}>{t('cloudSync.intervalManual')}</option>
                    <option value={1}>{t('cloudSync.intervalMin', { min: 1 })}</option>
                    <option value={5}>{t('cloudSync.intervalMin', { min: 5 })}</option>
                    <option value={15}>{t('cloudSync.intervalMin', { min: 15 })}</option>
                  </select>
                </div>

                <div className="md:col-span-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={profileFolderId}
                      onChange={(e) => setProfileFolderId(e.target.value)}
                      placeholder={t('cloudSync.remoteFolderIdPlaceholder')}
                      className="w-48 border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <button
                      type="submit"
                      data-testid="cloud-sync-add-profile-btn"
                      className="border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {t('cloudSync.addProfileBtn')}
                    </button>
                    {profileProvider === 'local_mirror' && (
                      <button
                        type="button"
                        disabled={syncBusy}
                        data-testid="cloud-sync-seed-sandbox-btn"
                        onClick={() => void handlePrepareSandboxDemo()}
                        className="border border-amber-400 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
                      >
                        {t('cloudSync.seedSandboxDemoBtn')}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={syncBusy}
                      data-testid="cloud-sync-scan-diff-btn"
                      onClick={() => void handleScanDiff()}
                      className="bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {t('cloudSync.scanDiffBtn')}
                    </button>
                    <button
                      type="button"
                      disabled={syncBusy}
                      data-testid="cloud-sync-execute-btn"
                      onClick={() => void handleExecuteSync(undefined, true)}
                      className="bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {syncBusy ? t('cloudSync.syncingBtn') : t('cloudSync.executeSyncBtn')}
                    </button>
                  </div>
                </div>
              </form>

              {/* Saved Profiles Strip */}
              {(statusData?.profiles.length ?? 0) > 0 && (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {statusData?.profiles.map((prof) => {
                    const isActive = prof.id === selectedProfileId;
                    return (
                      <div
                        key={prof.id}
                        className={`flex items-center justify-between gap-2 border px-3 py-2 text-xs ${
                          isActive
                            ? 'border-blue-500 bg-blue-50/50 dark:border-cyan-500 dark:bg-cyan-950/30'
                            : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProfileId(prof.id);
                            setProfileProvider(prof.provider);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                            <span className="truncate">{prof.name}</span>
                            <span className="shrink-0 bg-slate-200 px-1.5 py-0.2 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {prof.provider}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                            {prof.direction} · {prof.conflictPolicy} · {t('cloudSync.lastSyncedLabel')}:{' '}
                            {prof.lastSyncedAt
                              ? new Date(prof.lastSyncedAt).toLocaleTimeString()
                              : t('cloudSync.neverSynced')}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteProfile(prof.id)}
                          className="shrink-0 text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                        >
                          {t('cloudSync.deleteProfileBtn')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 3-Way Dry-Run Diff Preview Table */}
              <div
                data-testid="cloud-sync-diff-table"
                className="border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {t('cloudSync.diffSummaryTitle')}
                  </div>
                  {diffPlan && (
                    <div className="flex items-center gap-3 font-mono text-[11px]">
                      <span className="text-blue-700 dark:text-blue-400">
                        ↑ {t('cloudSync.diffPushCount')}:{' '}
                        <strong>{diffPlan.summary.pushCreate + diffPlan.summary.pushUpdate}</strong>
                      </span>
                      <span className="text-emerald-700 dark:text-emerald-400">
                        ↓ {t('cloudSync.diffPullCount')}:{' '}
                        <strong>{diffPlan.summary.pullCreate + diffPlan.summary.pullUpdate}</strong>
                      </span>
                      <span className="text-amber-700 dark:text-amber-400">
                        ⚠ {t('cloudSync.diffConflictCount')}:{' '}
                        <strong>{diffPlan.summary.conflict}</strong>
                      </span>
                      <span className="text-slate-500">
                        = {t('cloudSync.diffUnchangedCount')}: <strong>{diffPlan.summary.unchanged}</strong>
                      </span>
                    </div>
                  )}
                </div>

                {!diffPlan || diffPlan.items.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {t('cloudSync.diffEmptyHint')}
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                      <tr>
                        <th className="px-3 py-2">{t('cloudSync.colName')}</th>
                        <th className="px-3 py-2">{t('cloudSync.colAction')}</th>
                        <th className="px-3 py-2">{t('cloudSync.localVersionLabel')}</th>
                        <th className="px-3 py-2">{t('cloudSync.remoteVersionLabel')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {diffPlan.items.map((item) => (
                        <tr
                          key={item.relativePath}
                          data-testid={`cloud-sync-diff-row-${item.action}`}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <td className="px-3 py-2">
                            <div className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                              {item.relativePath}
                            </div>
                            <div className="text-[10px] text-slate-500">{item.reason}</div>
                          </td>
                          <td className="px-3 py-2">{renderDiffActionBadge(item.action)}</td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                            {item.localFile
                              ? `${formatFileSize(item.localFile.sizeBytes)} · #${item.localFile.sha256.slice(0, 8)}`
                              : '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                            {item.remoteFile
                              ? `${formatFileSize(item.remoteFile.sizeBytes)} · #${(
                                  item.remoteFile.checksum ||
                                  item.remoteFile.etag ||
                                  'remote'
                                ).slice(0, 8)}`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 4: CONFLICTS & AUDIT LOGS ==================== */}
          {activeTab === 'conflicts' && (
            <div className="space-y-4">
              {/* Pending Conflicts Resolver */}
              <div
                data-testid="cloud-sync-conflicts-list"
                className="border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100">
                  {t('cloudSync.conflictsTitle')} ({pendingConflicts.length})
                </div>

                {pendingConflicts.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-500">
                    {t('cloudSync.noConflictsHint')}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {pendingConflicts.map((c) => (
                      <div
                        key={c.relativePath}
                        data-testid="cloud-sync-conflict-item"
                        className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 font-mono text-xs font-bold text-amber-900 dark:text-amber-300">
                            <span>⚠ {c.relativePath}</span>
                          </div>
                          <div className="grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-2">
                            <div className="border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950">
                              <div className="font-sans text-[10px] font-bold uppercase text-slate-500">
                                {t('cloudSync.localVersionLabel')}
                              </div>
                              <div>
                                {c.localFile ? formatFileSize(c.localFile.sizeBytes) : '—'} · #
                                {c.localFile?.sha256.slice(0, 10) || '—'}
                              </div>
                            </div>
                            <div className="border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950">
                              <div className="font-sans text-[10px] font-bold uppercase text-slate-500">
                                {t('cloudSync.remoteVersionLabel')}
                              </div>
                              <div>
                                {c.remoteFile ? formatFileSize(c.remoteFile.sizeBytes) : '—'} · #
                                {(c.remoteFile?.checksum || 'remote').slice(0, 10)}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={syncBusy}
                            data-testid="cloud-sync-resolve-keep-both"
                            onClick={() => void handleResolveSingleConflict(c.relativePath, 'keep_both')}
                            className="bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            {t('cloudSync.resolveKeepBothBtn')}
                          </button>
                          <button
                            type="button"
                            disabled={syncBusy}
                            data-testid="cloud-sync-resolve-keep-local"
                            onClick={() => void handleResolveSingleConflict(c.relativePath, 'keep_local')}
                            className="border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            {t('cloudSync.resolveKeepLocalBtn')}
                          </button>
                          <button
                            type="button"
                            disabled={syncBusy}
                            data-testid="cloud-sync-resolve-keep-remote"
                            onClick={() => void handleResolveSingleConflict(c.relativePath, 'keep_remote')}
                            className="border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            {t('cloudSync.resolveKeepRemoteBtn')}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Audit Logs Table */}
              <div
                data-testid="cloud-sync-audit-table"
                className="border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {t('cloudSync.auditLogsTitle')} ({statusData?.auditLogs.length ?? 0})
                  </span>
                  <button
                    type="button"
                    data-testid="cloud-sync-export-logs-btn"
                    onClick={handleExportAuditJson}
                    className="border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {t('cloudSync.exportLogsBtn')}
                  </button>
                </div>

                {(statusData?.auditLogs.length ?? 0) === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-500">
                    {t('cloudSync.noAuditLogsHint')}
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                      <tr>
                        <th className="px-3 py-2">{t('cloudSync.colTime')}</th>
                        <th className="px-3 py-2">{t('cloudSync.colTarget')}</th>
                        <th className="px-3 py-2">{t('cloudSync.colLogAction')}</th>
                        <th className="px-3 py-2">{t('cloudSync.colSummary')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {statusData?.auditLogs.slice(0, 25).map((log) => (
                        <tr key={log.id}>
                          <td className="whitespace-nowrap px-3 py-1.5 font-mono text-[10px] text-slate-500">
                            {new Date(log.timestamp).toLocaleTimeString()}
                          </td>
                          <td className="whitespace-nowrap px-3 py-1.5 font-mono text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                            {log.provider}
                          </td>
                          <td className="whitespace-nowrap px-3 py-1.5">
                            <span
                              className={`px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                log.status === 'ok'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  : log.status === 'partial'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                              }`}
                            >
                              {log.action}
                            </span>
                          </td>
                          <td className="px-3 py-1.5 text-[11px] text-slate-700 dark:text-slate-300">
                            {log.summary}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
