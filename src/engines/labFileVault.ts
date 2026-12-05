// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v16.0 — Global Disk-Persisted Workspace File Vault (LabFileVault)
 * Unified disk-backed + event-subscribed repository for all real instrument files
 * and studio project files across all 14 LabFlow workstations.
 * Automatically classifies file kinds, maps each file to its owning studio tool,
 * pairs same-basename microscopy images with .txt metadata sidecars, and syncs
 * with the backend sandboxed physical disk directory (`data/workspace/`).
 */

import type { WorkspaceToolId } from './homeLayoutEngine';

export type LabVaultFileKind =
  | 'microscopy'
  | 'tabular'
  | 'spectroscopy'
  | 'cad'
  | 'media'
  | 'document'
  | 'chem'
  | 'code'
  | 'workbook'
  | 'graph'
  | 'metadata'
  | 'other';

export interface LabVaultCloudMeta {
  provider: 'google_drive' | 'onedrive' | 'local_mirror';
  remoteId: string;
  folderId?: string;
  syncedAt: string;
  sha256?: string;
}

export interface LabVaultFile {
  id: string;
  name: string;
  ext: string;
  kind: LabVaultFileKind;
  sizeBytes: number;
  source: 'local-upload' | 'project-tree' | 'drive-sync' | 'clipboard' | 'workspace-disk';
  addedAt: string;
  /** Physical workspace folder path (e.g. '/原始儀器數據', '/文書與發表', '/') */
  folderPath?: string;
  /** Target workstation tool ID that owns / opens this file */
  studioToolId?: WorkspaceToolId;
  /** SHA-256 hex digest computed on disk save */
  sha256?: string;
  /** Monotonic file version (v1, v2, ...) incremented on same-folder/name overwrite */
  version?: number;
  /** User-defined tags */
  tags?: string[];
  /** Starred / favorite flag */
  starred?: boolean;
  /** ISO timestamps */
  createdAt?: string;
  updatedAt?: string;
  /** True when backed by a real file inside data/workspace/ */
  persistedOnDisk?: boolean;
  /** Raw binary payload (TIFF / DM3 / DM4 / PNG / JPG / BMP / MPR / MAR3450, etc.) */
  bytes?: Uint8Array;
  /** Decoded text payload (CSV / TSV / TXT / MPT / XY / DAT / VMS / JSON / MD / TEX / PY / HTML) */
  textContent?: string;
  /** Optional lightweight preview DataURL for image or vector files */
  thumbnailUrl?: string;
  /** Auto-paired same-basename .txt metadata sidecar file ID */
  pairedMetadataFileId?: string;
  /** Short human-readable instrument / summary label */
  metaSummary?: string;
  /** v14.0 Cloud Sync provenance metadata */
  cloudMeta?: LabVaultCloudMeta;
}

export interface LabVaultRegisterInput {
  id?: string;
  name: string;
  folderPath?: string;
  studioToolId?: WorkspaceToolId;
  sizeBytes?: number;
  source?: LabVaultFile['source'];
  bytes?: Uint8Array;
  textContent?: string;
  thumbnailUrl?: string;
  metaSummary?: string;
  cloudMeta?: LabVaultCloudMeta;
  tags?: string[];
  starred?: boolean;
  version?: number;
  sha256?: string;
  createdAt?: string;
  updatedAt?: string;
  persistedOnDisk?: boolean;
}

export interface SaveWorkspaceDiskInput {
  name: string;
  folderPath?: string;
  studioToolId?: WorkspaceToolId;
  kind?: LabVaultFileKind;
  textContent?: string;
  bytes?: Uint8Array;
  base64Content?: string;
  thumbnailUrl?: string;
  metaSummary?: string;
  tags?: string[];
  starred?: boolean;
  cloudMeta?: LabVaultCloudMeta;
}

export interface WorkspaceMetaPatch {
  name?: string;
  folderPath?: string;
  tags?: string[];
  starred?: boolean;
  metaSummary?: string;
  thumbnailUrl?: string;
  cloudMeta?: LabVaultCloudMeta;
}

export const DEFAULT_WORKSPACE_FOLDERS: readonly string[] = [
  '/原始儀器數據',
  '/試算表與繪圖',
  '/文書與發表',
  '/專業設計與影音',
  '/程式碼與管線',
];

const MICROSCOPY_EXTS = new Set(['tif', 'tiff', 'dm3', 'dm4', 'png', 'jpg', 'jpeg', 'bmp', 'webp', 'svg']);
const TABULAR_EXTS = new Set(['csv', 'tsv', 'xlsx', 'xls']);
const SPECTROSCOPY_EXTS = new Set(['mpr', 'mpt', 'xy', 'xrdml', 'dat', 'xdi', 'vms', 'fid', 'mar3450']);
const CAD_EXTS = new Set(['stl', 'obj', 'dxf', 'scad', 'gcode', 'nc']);
const MEDIA_EXTS = new Set(['mp4', 'webm', 'mov', 'mp3', 'wav', 'ogg', 'srt', 'vtt']);
const CHEM_EXTS = new Set(['mol', 'sdf', 'cdxml', 'smi', 'smiles', 'cif', 'xyz']);
const DOC_EXTS = new Set(['md', 'tex', 'html', 'htm', 'rtf', 'docx', 'pdf', 'ris']);
const CODE_EXTS = new Set(['py', 'js', 'ts', 'tsx', 'jsx', 'ipynb', 'sh', 'json']);

type VaultListener = (files: LabVaultFile[]) => void;
type FolderListener = (folders: string[]) => void;

export function getFileExtension(fileName: string): string {
  const clean = fileName.trim();
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
}

export function getFileBasename(fileName: string): string {
  const clean = fileName.trim();
  const dot = clean.lastIndexOf('.');
  return (dot >= 0 ? clean.slice(0, dot) : clean).toLowerCase();
}

export function classifyFileKind(fileName: string, textContent?: string): LabVaultFileKind {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.lfwb.json') || lower.endsWith('.lfwb')) return 'workbook';
  if (lower.endsWith('.h5') || lower.endsWith('.hdf5') || lower.endsWith('.nxs')) return 'workbook';
  if (lower.endsWith('.lfgraph.json') || lower.endsWith('.lfgraph')) return 'graph';
  if (lower.endsWith('.lfpipe.json')) return 'spectroscopy';
  if (lower.endsWith('.lfchem.json') || lower.endsWith('.lfchem')) return 'chem';
  if (lower.endsWith('.lfword.html')) return 'document';
  if (lower.endsWith('.lfslides.json') || lower.endsWith('.lfslides')) return 'document';
  if (lower.endsWith('.lfpsd.json') || lower.endsWith('.lfpsd')) return 'microscopy';
  if (lower.endsWith('.lfcad.json') || lower.endsWith('.lfcad')) return 'cad';
  if (lower.endsWith('.lfvid.json') || lower.endsWith('.lfvid')) return 'media';

  const ext = getFileExtension(fileName);
  if (CHEM_EXTS.has(ext)) return 'chem';
  if (MEDIA_EXTS.has(ext)) return 'media';
  if (CAD_EXTS.has(ext)) return 'cad';
  if (MICROSCOPY_EXTS.has(ext)) return 'microscopy';
  if (TABULAR_EXTS.has(ext)) return 'tabular';
  if (SPECTROSCOPY_EXTS.has(ext)) return 'spectroscopy';
  if (DOC_EXTS.has(ext)) return 'document';
  if (CODE_EXTS.has(ext)) return 'code';
  if (ext === 'txt') {
    if (
      textContent &&
      /\$CM_ACCEL_VOLT|\$CM_MAG|\$\$SM_MICRON_BAR|\[SemImageFile\]|PixelSize=|InstructName=|AP_PIXEL_SIZE|PixelWidth=|PixelSizeX=/i.test(
        textContent
      )
    ) {
      return 'metadata';
    }
    if (textContent) {
      const lines = textContent.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 20);
      const numericRows = lines.filter((l) => /^[\s+-]*\d+(\.\d+)?([eE][+-]?\d+)?[\t,;\s]+[\s+-]*\d/.test(l));
      if (numericRows.length >= 3) return 'tabular';
    }
    return 'metadata';
  }
  return 'other';
}

export function inferStudioToolForFile(fileName: string, kindHint?: LabVaultFileKind): WorkspaceToolId {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.lfwb.json') || lower.endsWith('.lfwb')) return 'spreadsheet';
  if (lower.endsWith('.h5') || lower.endsWith('.hdf5') || lower.endsWith('.nxs')) return 'spreadsheet';
  if (lower.endsWith('.lfgraph.json') || lower.endsWith('.lfgraph')) return 'graph_studio';
  if (lower.endsWith('.lfpipe.json')) return 'workbench';
  if (lower.endsWith('.lfword.html')) return 'word_docs';
  if (lower.endsWith('.lfslides.json') || lower.endsWith('.lfslides')) return 'slides_poster';
  if (lower.endsWith('.lfchem.json') || lower.endsWith('.lfchem')) return 'chem_sketch';
  if (lower.endsWith('.lfpsd.json') || lower.endsWith('.lfpsd')) return 'photo_studio';
  if (lower.endsWith('.lfcad.json') || lower.endsWith('.lfcad')) return 'cad_studio';
  if (lower.endsWith('.lfvid.json') || lower.endsWith('.lfvid')) return 'video_director';

  const ext = getFileExtension(fileName);
  if (ext === 'md') return 'eln_lims';
  if (ext === 'tex') return 'manuscripts';
  if (ext === 'html' || ext === 'htm' || ext === 'docx' || ext === 'rtf') return 'word_docs';
  if (ext === 'ris') return 'starmap';
  if (CHEM_EXTS.has(ext)) return 'chem_sketch';
  if (CAD_EXTS.has(ext)) return 'cad_studio';
  if (MEDIA_EXTS.has(ext)) return 'video_director';
  if (ext === 'py' || ext === 'js' || ext === 'ts' || ext === 'tsx' || ext === 'jsx' || ext === 'ipynb' || ext === 'sh') {
    return 'code_studio';
  }
  if (ext === 'xlsx' || ext === 'xls') return 'spreadsheet';
  if (ext === 'csv' || ext === 'tsv') return 'graph_studio';
  if (MICROSCOPY_EXTS.has(ext)) return 'image_editor';
  if (SPECTROSCOPY_EXTS.has(ext)) return 'workbench';

  const kind = kindHint ?? classifyFileKind(fileName);
  switch (kind) {
    case 'workbook':
      return 'spreadsheet';
    case 'graph':
    case 'tabular':
      return 'graph_studio';
    case 'chem':
      return 'chem_sketch';
    case 'document':
      return 'eln_lims';
    case 'cad':
      return 'cad_studio';
    case 'media':
      return 'video_director';
    case 'code':
      return 'code_studio';
    case 'microscopy':
    case 'metadata':
      return 'image_editor';
    case 'spectroscopy':
    default:
      return 'workbench';
  }
}

export function getDefaultFolderForTool(toolId: WorkspaceToolId): string {
  switch (toolId) {
    case 'workbench':
    case 'image_editor':
      return '/原始儀器數據';
    case 'spreadsheet':
    case 'graph_studio':
      return '/試算表與繪圖';
    case 'eln_lims':
    case 'word_docs':
    case 'manuscripts':
    case 'slides_poster':
    case 'starmap':
      return '/文書與發表';
    case 'chem_sketch':
    case 'photo_studio':
    case 'cad_studio':
    case 'video_director':
      return '/專業設計與影音';
    case 'code_studio':
      return '/程式碼與管線';
    default:
      return '/原始儀器數據';
  }
}

export function isBinaryExtension(ext: string): boolean {
  const lower = ext.toLowerCase();
  return (
    (MICROSCOPY_EXTS.has(lower) && lower !== 'svg') ||
    lower === 'h5' ||
    lower === 'hdf5' ||
    lower === 'nxs' ||
    lower === 'lfwb' ||
    lower === 'lfgraph' ||
    lower === 'lfchem' ||
    lower === 'lfpsd' ||
    lower === 'lfcad' ||
    lower === 'lfvid' ||
    lower === 'lfslides' ||
    lower === 'zip' ||
    lower === 'stl' ||
    lower === 'mpr' ||
    lower === 'mar3450' ||
    lower === 'mp4' ||
    lower === 'webm' ||
    lower === 'mov' ||
    lower === 'mp3' ||
    lower === 'ogg' ||
    lower === 'wav' ||
    lower === 'fid' ||
    lower === 'pdf' ||
    lower === 'docx' ||
    lower === 'xlsx' ||
    lower === 'xls'
  );
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunk));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

let vaultStore: LabVaultFile[] = [];
let folderStore: string[] = [...DEFAULT_WORKSPACE_FOLDERS];
const vaultListeners = new Set<VaultListener>();
const folderListeners = new Set<FolderListener>();

function emitVaultChange(): void {
  const snapshot = [...vaultStore];
  for (const listener of vaultListeners) {
    try {
      listener(snapshot);
    } catch {
      // keep subscriber loop resilient
    }
  }
}

function emitFolderChange(): void {
  const snapshot = [...folderStore];
  for (const listener of folderListeners) {
    try {
      listener(snapshot);
    } catch {
      // keep subscriber loop resilient
    }
  }
}

/**
 * Re-runs same-basename pairing between microscopy images and .txt metadata sidecar files.
 */
export function pairVaultMetadataFiles(): void {
  const metaByBase = new Map<string, LabVaultFile>();
  for (const f of vaultStore) {
    if (f.ext === 'txt' || f.kind === 'metadata') {
      metaByBase.set(getFileBasename(f.name), f);
    }
  }
  vaultStore = vaultStore.map((f) => {
    if (f.kind !== 'microscopy') return f;
    const paired = metaByBase.get(getFileBasename(f.name));
    if (!paired) return f;
    if (f.pairedMetadataFileId === paired.id) return f;
    return {
      ...f,
      pairedMetadataFileId: paired.id,
      metaSummary: f.metaSummary || `Paired: ${paired.name}`,
    };
  });
}

function mergeDiskItemIntoStore(
  diskItem: Partial<LabVaultFile> & { id: string; name: string },
  localPayload?: { bytes?: Uint8Array; textContent?: string; thumbnailUrl?: string }
): LabVaultFile {
  const existingIdx = vaultStore.findIndex((f) => f.id === diskItem.id);
  const existing = existingIdx >= 0 ? vaultStore[existingIdx] : undefined;
  const ext = diskItem.ext || getFileExtension(diskItem.name);
  const kind = diskItem.kind || classifyFileKind(diskItem.name, localPayload?.textContent ?? existing?.textContent);
  const studioToolId = diskItem.studioToolId || inferStudioToolForFile(diskItem.name, kind);
  const merged: LabVaultFile = {
    id: diskItem.id,
    name: diskItem.name,
    ext,
    kind,
    sizeBytes: diskItem.sizeBytes ?? existing?.sizeBytes ?? 0,
    source: diskItem.source ?? existing?.source ?? 'workspace-disk',
    addedAt: diskItem.updatedAt ?? diskItem.createdAt ?? existing?.addedAt ?? new Date().toISOString(),
    folderPath: diskItem.folderPath ?? existing?.folderPath ?? getDefaultFolderForTool(studioToolId),
    studioToolId,
    sha256: diskItem.sha256 ?? existing?.sha256,
    version: diskItem.version ?? existing?.version ?? 1,
    tags: Array.isArray(diskItem.tags) ? diskItem.tags : (existing?.tags ?? []),
    starred: typeof diskItem.starred === 'boolean' ? diskItem.starred : (existing?.starred ?? false),
    createdAt: diskItem.createdAt ?? existing?.createdAt ?? new Date().toISOString(),
    updatedAt: diskItem.updatedAt ?? new Date().toISOString(),
    persistedOnDisk: true,
    bytes: localPayload?.bytes ?? existing?.bytes,
    textContent: localPayload?.textContent ?? existing?.textContent,
    thumbnailUrl: localPayload?.thumbnailUrl ?? diskItem.thumbnailUrl ?? existing?.thumbnailUrl,
    pairedMetadataFileId: existing?.pairedMetadataFileId,
    metaSummary: diskItem.metaSummary ?? existing?.metaSummary,
    cloudMeta: diskItem.cloudMeta ?? existing?.cloudMeta,
  };

  if (existingIdx >= 0) {
    vaultStore = vaultStore.map((f, i) => (i === existingIdx ? merged : f));
  } else {
    // Remove any non-disk duplicate with same folderPath + name
    const dupIdx = vaultStore.findIndex(
      (f) =>
        !f.persistedOnDisk &&
        f.name.toLowerCase() === merged.name.toLowerCase() &&
        (f.folderPath ?? '/') === (merged.folderPath ?? '/')
    );
    if (dupIdx >= 0) {
      vaultStore = vaultStore.map((f, i) => (i === dupIdx ? merged : f));
    } else {
      vaultStore = [merged, ...vaultStore];
    }
  }
  pairVaultMetadataFiles();
  emitVaultChange();
  return vaultStore.find((f) => f.id === merged.id) ?? merged;
}

export function registerVaultFiles(inputs: LabVaultRegisterInput[]): LabVaultFile[] {
  const created: LabVaultFile[] = [];
  const now = new Date().toISOString();

  for (let i = 0; i < inputs.length; i++) {
    const inp = inputs[i];
    const ext = getFileExtension(inp.name);
    const kind = classifyFileKind(inp.name, inp.textContent);
    const studioToolId = inp.studioToolId ?? inferStudioToolForFile(inp.name, kind);
    const folderPath = inp.folderPath ?? getDefaultFolderForTool(studioToolId);
    const sizeBytes =
      inp.sizeBytes ??
      inp.bytes?.byteLength ??
      (inp.textContent ? new TextEncoder().encode(inp.textContent).byteLength : 0);

    // Replace existing entry with same exact filename (case-insensitive) in same folder
    const existingIdx = vaultStore.findIndex(
      (f) =>
        f.name.toLowerCase() === inp.name.trim().toLowerCase() &&
        (!inp.folderPath || (f.folderPath ?? folderPath) === folderPath)
    );

    const record: LabVaultFile = {
      id:
        inp.id ??
        (existingIdx >= 0
          ? vaultStore[existingIdx].id
          : `vf-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`),
      name: inp.name.trim(),
      ext,
      kind,
      sizeBytes,
      source: inp.source ?? 'local-upload',
      addedAt: now,
      folderPath,
      studioToolId,
      sha256: inp.sha256,
      version: inp.version ?? (existingIdx >= 0 ? (vaultStore[existingIdx].version ?? 1) : 1),
      tags: inp.tags ?? (existingIdx >= 0 ? vaultStore[existingIdx].tags : []),
      starred: inp.starred ?? (existingIdx >= 0 ? vaultStore[existingIdx].starred : false),
      createdAt: inp.createdAt ?? (existingIdx >= 0 ? vaultStore[existingIdx].createdAt : now),
      updatedAt: inp.updatedAt ?? now,
      persistedOnDisk: inp.persistedOnDisk ?? (existingIdx >= 0 ? vaultStore[existingIdx].persistedOnDisk : false),
      bytes: inp.bytes,
      textContent: inp.textContent,
      thumbnailUrl: inp.thumbnailUrl,
      metaSummary: inp.metaSummary,
      cloudMeta: inp.cloudMeta,
    };

    if (existingIdx >= 0) {
      vaultStore[existingIdx] = {
        ...vaultStore[existingIdx],
        ...record,
        thumbnailUrl: record.thumbnailUrl ?? vaultStore[existingIdx].thumbnailUrl,
        cloudMeta: record.cloudMeta ?? vaultStore[existingIdx].cloudMeta,
      };
      created.push(vaultStore[existingIdx]);
    } else {
      vaultStore = [record, ...vaultStore];
      created.push(record);
    }
  }

  pairVaultMetadataFiles();
  emitVaultChange();

  return created.map((c) => vaultStore.find((v) => v.id === c.id) ?? c);
}

export function listVaultFiles(kind?: LabVaultFileKind | LabVaultFileKind[]): LabVaultFile[] {
  if (!kind) return [...vaultStore];
  if (Array.isArray(kind)) {
    const set = new Set(kind);
    return vaultStore.filter((f) => set.has(f.kind));
  }
  return vaultStore.filter((f) => f.kind === kind);
}

export function listVaultFolders(): string[] {
  return [...folderStore];
}

export function getVaultFile(id: string): LabVaultFile | undefined {
  return vaultStore.find((f) => f.id === id);
}

export function updateVaultFileMeta(
  id: string,
  patch: Partial<
    Pick<
      LabVaultFile,
      'name' | 'folderPath' | 'thumbnailUrl' | 'metaSummary' | 'pairedMetadataFileId' | 'cloudMeta' | 'tags' | 'starred'
    >
  >
): void {
  const idx = vaultStore.findIndex((f) => f.id === id);
  if (idx < 0) return;
  vaultStore = vaultStore.map((f, i) => (i === idx ? { ...f, ...patch } : f));
  emitVaultChange();
}

export function removeVaultFile(id: string): void {
  vaultStore = vaultStore.filter((f) => f.id !== id);
  pairVaultMetadataFiles();
  emitVaultChange();
}

export function clearVault(): void {
  vaultStore = [];
  emitVaultChange();
}

export function subscribeVault(listener: VaultListener): () => void {
  vaultListeners.add(listener);
  return () => {
    vaultListeners.delete(listener);
  };
}

export function subscribeVaultFolders(listener: FolderListener): () => void {
  folderListeners.add(listener);
  return () => {
    folderListeners.delete(listener);
  };
}

/**
 * Hydrates LabFileVault from backend physical disk workspace (`data/workspace/`).
 * Safe no-op in non-browser or offline environments.
 */
export async function hydrateVaultFromDisk(): Promise<{ folders: string[]; files: LabVaultFile[] }> {
  if (typeof fetch !== 'function') {
    return { folders: listVaultFolders(), files: listVaultFiles() };
  }
  try {
    const resp = await fetch('/api/v1/workspace-fs/tree');
    if (!resp.ok) return { folders: listVaultFolders(), files: listVaultFiles() };
    const data = await resp.json();
    if (Array.isArray(data.folders)) {
      const mergedFolders = Array.from(new Set([...DEFAULT_WORKSPACE_FOLDERS, ...data.folders])).sort();
      folderStore = mergedFolders;
      emitFolderChange();
    }
    if (Array.isArray(data.files)) {
      const prevById = new Map(vaultStore.map((f) => [f.id, f]));
      const diskIds = new Set<string>();
      const hydrated: LabVaultFile[] = [];

      for (const raw of data.files) {
        if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string') continue;
        diskIds.add(raw.id);
        const prev = prevById.get(raw.id);
        const ext = raw.ext || getFileExtension(raw.name);
        const kind: LabVaultFileKind = raw.kind || classifyFileKind(raw.name);
        const studioToolId: WorkspaceToolId = raw.studioToolId || inferStudioToolForFile(raw.name, kind);
        hydrated.push({
          id: raw.id,
          name: raw.name,
          ext,
          kind,
          sizeBytes: Number(raw.sizeBytes ?? 0),
          source: 'workspace-disk',
          addedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
          folderPath: raw.folderPath || getDefaultFolderForTool(studioToolId),
          studioToolId,
          sha256: raw.sha256,
          version: Number(raw.version ?? 1),
          tags: Array.isArray(raw.tags) ? raw.tags : [],
          starred: Boolean(raw.starred),
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
          persistedOnDisk: true,
          bytes: prev?.bytes,
          textContent: prev?.textContent,
          thumbnailUrl: raw.thumbnailUrl ?? prev?.thumbnailUrl,
          metaSummary: raw.metaSummary ?? prev?.metaSummary,
          cloudMeta: raw.cloudMeta ?? prev?.cloudMeta,
        });
      }

      // Preserve any purely in-memory transient files not yet on disk
      const transient = vaultStore.filter((f) => !f.persistedOnDisk && !diskIds.has(f.id));
      vaultStore = [...hydrated, ...transient].sort((a, b) =>
        String(b.updatedAt ?? b.addedAt).localeCompare(String(a.updatedAt ?? a.addedAt))
      );
      pairVaultMetadataFiles();
      emitVaultChange();
    }
  } catch {
    // offline fallback: retain existing in-memory vault
  }
  return { folders: listVaultFolders(), files: listVaultFiles() };
}

/**
 * Persists a file directly to backend `data/workspace/` via POST /api/v1/workspace-fs/file
 * and syncs memory + subscribers.
 */
export async function saveFileToWorkspaceDisk(input: SaveWorkspaceDiskInput): Promise<LabVaultFile> {
  const kind = input.kind ?? classifyFileKind(input.name, input.textContent);
  const studioToolId = input.studioToolId ?? inferStudioToolForFile(input.name, kind);
  const folderPath = input.folderPath ?? getDefaultFolderForTool(studioToolId);
  const base64Content =
    input.base64Content ?? (input.bytes && input.textContent === undefined ? uint8ArrayToBase64(input.bytes) : undefined);

  const resp = await fetch('/api/v1/workspace-fs/file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: input.name,
      folderPath,
      kind,
      studioToolId,
      textContent: input.textContent,
      base64Content,
      thumbnailUrl: input.thumbnailUrl,
      metaSummary: input.metaSummary,
      tags: input.tags,
      starred: input.starred,
      cloudMeta: input.cloudMeta,
    }),
  });
  if (!resp.ok) {
    const errPayload = await resp.json().catch(() => ({}));
    throw new Error(errPayload?.detail || `Failed to save file (${resp.status})`);
  }
  const data = await resp.json();
  if (Array.isArray(data.folders)) {
    folderStore = Array.from(new Set([...DEFAULT_WORKSPACE_FOLDERS, ...data.folders])).sort();
    emitFolderChange();
  }
  return mergeDiskItemIntoStore(data.item, {
    bytes: input.bytes,
    textContent: input.textContent,
    thumbnailUrl: input.thumbnailUrl,
  });
}

/**
 * Fetches full content (text or binary bytes) for a disk-persisted file and caches it in LabFileVault.
 */
export async function fetchWorkspaceFileContent(id: string): Promise<LabVaultFile | null> {
  const existing = getVaultFile(id);
  if (existing && (existing.textContent !== undefined || existing.bytes !== undefined)) {
    return existing;
  }
  try {
    const resp = await fetch(`/api/v1/workspace-fs/file/${encodeURIComponent(id)}`);
    if (!resp.ok) return existing ?? null;
    const data = await resp.json();
    if (!data?.item) return existing ?? null;

    let bytes: Uint8Array | undefined;
    let textContent: string | undefined;
    if (typeof data.textContent === 'string') {
      textContent = data.textContent;
      bytes = new TextEncoder().encode(data.textContent);
    } else if (typeof data.base64Content === 'string') {
      bytes = base64ToUint8Array(data.base64Content);
      if (!isBinaryExtension(data.item.ext || getFileExtension(data.item.name))) {
        textContent = new TextDecoder('utf-8').decode(bytes);
      }
    }
    return mergeDiskItemIntoStore(data.item, { bytes, textContent });
  } catch {
    return existing ?? null;
  }
}

export async function createWorkspaceFolder(folderPath: string): Promise<string[]> {
  const resp = await fetch('/api/v1/workspace-fs/folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderPath }),
  });
  if (!resp.ok) {
    const errPayload = await resp.json().catch(() => ({}));
    throw new Error(errPayload?.detail || `Failed to create folder (${resp.status})`);
  }
  const data = await resp.json();
  if (Array.isArray(data.folders)) {
    folderStore = Array.from(new Set([...DEFAULT_WORKSPACE_FOLDERS, ...data.folders])).sort();
    emitFolderChange();
  }
  return listVaultFolders();
}

export async function deleteWorkspaceFolder(folderPath: string): Promise<string[]> {
  const resp = await fetch(`/api/v1/workspace-fs/folder?folderPath=${encodeURIComponent(folderPath)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderPath }),
  });
  if (!resp.ok) {
    const errPayload = await resp.json().catch(() => ({}));
    throw new Error(errPayload?.detail || `Failed to delete folder (${resp.status})`);
  }
  await hydrateVaultFromDisk();
  return listVaultFolders();
}

export async function updateWorkspaceFileMeta(id: string, patch: WorkspaceMetaPatch): Promise<LabVaultFile | null> {
  const existing = getVaultFile(id);
  if (!existing?.persistedOnDisk) {
    updateVaultFileMeta(id, patch);
    return getVaultFile(id) ?? null;
  }
  const resp = await fetch(`/api/v1/workspace-fs/item/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!resp.ok) {
    const errPayload = await resp.json().catch(() => ({}));
    throw new Error(errPayload?.detail || `Failed to update item (${resp.status})`);
  }
  const data = await resp.json();
  if (Array.isArray(data.folders)) {
    folderStore = Array.from(new Set([...DEFAULT_WORKSPACE_FOLDERS, ...data.folders])).sort();
    emitFolderChange();
  }
  return mergeDiskItemIntoStore(data.item);
}

export async function duplicateWorkspaceFile(id: string): Promise<LabVaultFile | null> {
  const resp = await fetch(`/api/v1/workspace-fs/item/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
  });
  if (!resp.ok) {
    const errPayload = await resp.json().catch(() => ({}));
    throw new Error(errPayload?.detail || `Failed to duplicate item (${resp.status})`);
  }
  const data = await resp.json();
  return mergeDiskItemIntoStore(data.item);
}

export async function deleteWorkspaceFile(id: string): Promise<void> {
  const existing = getVaultFile(id);
  if (existing?.persistedOnDisk) {
    const resp = await fetch(`/api/v1/workspace-fs/item/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!resp.ok && resp.status !== 404) {
      const errPayload = await resp.json().catch(() => ({}));
      throw new Error(errPayload?.detail || `Failed to delete item (${resp.status})`);
    }
  }
  removeVaultFile(id);
}

export function getWorkspaceFileDownloadUrl(id: string): string {
  return `/api/v1/workspace-fs/file/${encodeURIComponent(id)}/download`;
}

/**
 * Reads browser File objects into LabVaultRegisterInput entries, registers them in LabFileVault,
 * and persists them to the backend disk workspace (`data/workspace/`).
 */
export async function importBrowserFilesToVault(
  fileList: File[] | FileList,
  source: LabVaultFile['source'] = 'local-upload',
  folderPathOverride?: string
): Promise<LabVaultFile[]> {
  const files = Array.from(fileList);
  const inputs: LabVaultRegisterInput[] = [];

  for (const file of files) {
    const ext = getFileExtension(file.name);
    const isBinary = isBinaryExtension(ext);
    let bytes: Uint8Array | undefined;
    let textContent: string | undefined;

    if (isBinary) {
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      const rawBuf = new Uint8Array(await file.arrayBuffer());
      bytes = rawBuf;
      // Handle UTF-16LE / UTF-16BE BOM (e.g. Hitachi TM4000 .txt) cleanly
      if (rawBuf.length >= 2 && rawBuf[0] === 0xff && rawBuf[1] === 0xfe) {
        textContent = new TextDecoder('utf-16le').decode(rawBuf);
      } else if (rawBuf.length >= 2 && rawBuf[0] === 0xfe && rawBuf[1] === 0xff) {
        textContent = new TextDecoder('utf-16be').decode(rawBuf);
      } else {
        textContent = new TextDecoder('utf-8').decode(rawBuf);
      }
    }

    const kind = classifyFileKind(file.name, textContent);
    const studioToolId = inferStudioToolForFile(file.name, kind);
    const folderPath = folderPathOverride || getDefaultFolderForTool(studioToolId);

    inputs.push({
      name: file.name,
      folderPath,
      studioToolId,
      sizeBytes: file.size,
      source,
      bytes,
      textContent,
    });
  }

  const registered = registerVaultFiles(inputs);

  // Persist uploaded files to backend physical disk when running in browser
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    const persistedResults: LabVaultFile[] = [];
    for (let i = 0; i < registered.length; i++) {
      const reg = registered[i];
      try {
        const saved = await saveFileToWorkspaceDisk({
          name: reg.name,
          folderPath: reg.folderPath,
          studioToolId: reg.studioToolId,
          kind: reg.kind,
          textContent: reg.textContent,
          bytes: reg.textContent === undefined ? reg.bytes : undefined,
          thumbnailUrl: reg.thumbnailUrl,
          metaSummary: reg.metaSummary,
        });
        persistedResults.push(saved);
      } catch {
        persistedResults.push(reg);
      }
    }
    return persistedResults;
  }

  return registered;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
