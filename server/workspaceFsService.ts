// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v16.0 — Sandboxed Physical Disk Workspace Service (`data/workspace/`)
 * Provides zero-loss disk persistence, versioned saves, folder management,
 * metadata indexing (`.labflow_index.json`), and strict path-traversal confinement.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, Request, Response } from 'express';
import type { WorkspaceToolId } from '../src/engines/homeLayoutEngine';
import {
  classifyFileKind,
  DEFAULT_WORKSPACE_FOLDERS,
  getFileExtension,
  inferStudioToolForFile,
  isBinaryExtension,
  type LabVaultCloudMeta,
  type LabVaultFileKind,
} from '../src/engines/labFileVault';

export interface WorkspaceFsItem {
  id: string;
  name: string;
  folderPath: string;
  ext: string;
  kind: LabVaultFileKind;
  studioToolId: WorkspaceToolId;
  sizeBytes: number;
  sha256: string;
  version: number;
  tags: string[];
  starred: boolean;
  createdAt: string;
  updatedAt: string;
  thumbnailUrl?: string;
  metaSummary?: string;
  cloudMeta?: LabVaultCloudMeta;
}

export interface WorkspaceFsIndex {
  schemaVersion: 1;
  updatedAt: string;
  folders: string[];
  files: WorkspaceFsItem[];
}

export interface WorkspaceFsTreeResponse {
  rootLabel: string;
  folders: string[];
  files: WorkspaceFsItem[];
  stats: {
    totalFiles: number;
    totalBytes: number;
  };
}

export interface SaveWorkspaceFileRequest {
  name: string;
  folderPath?: string;
  textContent?: string;
  base64Content?: string;
  kind?: LabVaultFileKind;
  studioToolId?: WorkspaceToolId;
  tags?: string[];
  starred?: boolean;
  thumbnailUrl?: string;
  metaSummary?: string;
  cloudMeta?: LabVaultCloudMeta;
}

export interface PatchWorkspaceItemRequest {
  name?: string;
  folderPath?: string;
  tags?: string[];
  starred?: boolean;
  thumbnailUrl?: string;
  metaSummary?: string;
  cloudMeta?: LabVaultCloudMeta;
}

export class WorkspacePathError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'WorkspacePathError';
    this.status = status;
  }
}

const INDEX_FILENAME = '.labflow_index.json';
const MAX_FILENAME_LEN = 180;
const MAX_TAGS = 24;

function isTraversalSegment(seg: string): boolean {
  return (
    seg === '' ||
    seg === '.' ||
    seg === '..' ||
    seg.includes('..') ||
    seg.includes('\0') ||
    seg.includes(':') ||
    /[\x00-\x1f\x7f]/.test(seg)
  );
}

/**
 * Validates and normalizes a workspace folder path (e.g. '/文書與發表' or '/').
 * Rejects any path traversal (`..`), null bytes, Windows drive prefixes, or control characters.
 */
export function normalizeWorkspaceFolderPath(raw?: string): string {
  if (raw === undefined || raw === null) return '/';
  if (typeof raw !== 'string') {
    throw new WorkspacePathError('Folder path must be a string.');
  }
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '/') return '/';
  if (trimmed.includes('\0') || trimmed.includes('\\') || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new WorkspacePathError('Invalid characters in folder path.');
  }
  if (/^[a-zA-Z]:/.test(trimmed)) {
    throw new WorkspacePathError('Absolute drive paths are not allowed.');
  }
  const parts = trimmed.split('/').filter((p) => p.length > 0);
  if (parts.length > 10) {
    throw new WorkspacePathError('Folder nesting depth exceeds limit (10).');
  }
  for (const part of parts) {
    if (isTraversalSegment(part) || part === INDEX_FILENAME || part.startsWith('.labflow_')) {
      throw new WorkspacePathError(`Unsafe folder segment rejected: "${part}"`);
    }
    if (part.length > 100) {
      throw new WorkspacePathError('Folder segment name is too long.');
    }
  }
  return `/${parts.join('/')}`;
}

/**
 * Validates a single filename (no directory separators, no `..`, no control chars).
 */
export function sanitizeWorkspaceFileName(raw: string): string {
  if (typeof raw !== 'string') {
    throw new WorkspacePathError('File name must be a string.');
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new WorkspacePathError('File name cannot be empty.');
  }
  if (trimmed.length > MAX_FILENAME_LEN) {
    throw new WorkspacePathError(`File name exceeds ${MAX_FILENAME_LEN} characters.`);
  }
  if (
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('..') ||
    trimmed === INDEX_FILENAME ||
    trimmed.startsWith('.labflow_') ||
    /[\x00-\x1f\x7f<>:"|?*]/.test(trimmed)
  ) {
    throw new WorkspacePathError(`Unsafe file name rejected: "${trimmed}"`);
  }
  return trimmed;
}

/**
 * Resolves a physical disk path strictly confined inside `rootDir`.
 */
export function resolveSafeWorkspaceDiskPath(rootDir: string, folderPath: string, fileName?: string): string {
  const safeRoot = path.resolve(rootDir);
  const normFolder = normalizeWorkspaceFolderPath(folderPath);
  const relSegments = normFolder === '/' ? [] : normFolder.slice(1).split('/');
  if (fileName !== undefined) {
    relSegments.push(sanitizeWorkspaceFileName(fileName));
  }
  const resolved = path.resolve(safeRoot, ...relSegments);
  if (resolved !== safeRoot && !resolved.startsWith(safeRoot + path.sep)) {
    throw new WorkspacePathError('Resolved path escapes workspace sandbox.', 403);
  }
  return resolved;
}

function normalizeTags(raw?: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    if (typeof t !== 'string') continue;
    const clean = t.trim().slice(0, 40);
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

function guessMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.h5') || lower.endsWith('.hdf5') || lower.endsWith('.nxs')) return 'application/x-hdf5';
  if (
    lower.endsWith('.lfwb') ||
    lower.endsWith('.lfgraph') ||
    lower.endsWith('.lfchem') ||
    lower.endsWith('.lfpsd') ||
    lower.endsWith('.lfcad') ||
    lower.endsWith('.lfvid') ||
    lower.endsWith('.lfslides') ||
    lower.endsWith('.zip')
  ) {
    return 'application/zip';
  }
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.md')) return 'text/markdown; charset=utf-8';
  if (lower.endsWith('.tex')) return 'application/x-tex; charset=utf-8';
  if (lower.endsWith('.csv')) return 'text/csv; charset=utf-8';
  if (lower.endsWith('.tsv')) return 'text/tab-separated-values; charset=utf-8';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mol') || lower.endsWith('.sdf')) return 'chemical/x-mdl-molfile; charset=utf-8';
  if (lower.endsWith('.cdxml')) return 'application/xml; charset=utf-8';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.tif') || lower.endsWith('.tiff')) return 'image/tiff';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.py')) return 'text/x-python; charset=utf-8';
  if (lower.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (lower.endsWith('.txt') || lower.endsWith('.srt') || lower.endsWith('.mpt') || lower.endsWith('.xy') || lower.endsWith('.dat') || lower.endsWith('.obj')) {
    return 'text/plain; charset=utf-8';
  }
  return 'application/octet-stream';
}

function buildSafeContentDisposition(fileName: string): string {
  const clean = fileName.replace(/[\r\n"]/g, '_');
  const asciiFallback = clean.replace(/[^\x20-\x7e]/g, '_') || 'download.bin';
  const encoded = encodeURIComponent(clean);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function createWorkspaceFsService(options?: { rootDir?: string }) {
  const defaultDataDir = path.resolve(
    process.env.LABFLOW_DATA_DIR?.trim() || path.resolve(process.cwd(), 'data')
  );
  const rootDir = path.resolve(options?.rootDir ?? path.join(defaultDataDir, 'workspace'));
  const indexPath = path.join(rootDir, INDEX_FILENAME);

  const ensureSandboxInitialized = (): WorkspaceFsIndex => {
    fs.mkdirSync(rootDir, { recursive: true });
    for (const defFolder of DEFAULT_WORKSPACE_FOLDERS) {
      const fp = resolveSafeWorkspaceDiskPath(rootDir, defFolder);
      fs.mkdirSync(fp, { recursive: true });
    }
    if (fs.existsSync(indexPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as WorkspaceFsIndex;
        if (parsed && Array.isArray(parsed.folders) && Array.isArray(parsed.files)) {
          const folderSet = new Set<string>([...DEFAULT_WORKSPACE_FOLDERS, ...parsed.folders]);
          // Prune stale index entries whose physical file no longer exists on disk
          const liveFiles = parsed.files.filter((item) => {
            try {
              const diskPath = resolveSafeWorkspaceDiskPath(rootDir, item.folderPath, item.name);
              return fs.existsSync(diskPath);
            } catch {
              return false;
            }
          });
          return {
            schemaVersion: 1,
            updatedAt: parsed.updatedAt || new Date().toISOString(),
            folders: Array.from(folderSet).sort(),
            files: liveFiles,
          };
        }
      } catch {
        // corrupt index fallback
      }
    }
    const fresh: WorkspaceFsIndex = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      folders: [...DEFAULT_WORKSPACE_FOLDERS].sort(),
      files: [],
    };
    writeIndexAtomic(fresh);
    return fresh;
  };

  const writeIndexAtomic = (idx: WorkspaceFsIndex): void => {
    fs.mkdirSync(rootDir, { recursive: true });
    const payload: WorkspaceFsIndex = {
      ...idx,
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      folders: Array.from(new Set([...DEFAULT_WORKSPACE_FOLDERS, ...idx.folders])).sort(),
    };
    const tmpPath = `${indexPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, indexPath);
  };

  let state: WorkspaceFsIndex = ensureSandboxInitialized();

  const getTree = (): WorkspaceFsTreeResponse => {
    const totalBytes = state.files.reduce((acc, f) => acc + (f.sizeBytes || 0), 0);
    const sortedFiles = [...state.files].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return {
      rootLabel: 'data/workspace',
      folders: [...state.folders],
      files: sortedFiles,
      stats: {
        totalFiles: sortedFiles.length,
        totalBytes,
      },
    };
  };

  const createFolder = (rawFolderPath: string): { folderPath: string; folders: string[] } => {
    const norm = normalizeWorkspaceFolderPath(rawFolderPath);
    if (norm === '/') {
      throw new WorkspacePathError('Cannot recreate root folder.');
    }
    const diskDir = resolveSafeWorkspaceDiskPath(rootDir, norm);
    fs.mkdirSync(diskDir, { recursive: true });

    // Also register parent folders in index so tree rendering is consistent
    const parts = norm.slice(1).split('/');
    let acc = '';
    for (const part of parts) {
      acc += `/${part}`;
      if (!state.folders.includes(acc)) {
        state.folders.push(acc);
      }
    }
    writeIndexAtomic(state);
    return { folderPath: norm, folders: [...state.folders] };
  };

  const deleteFolder = (rawFolderPath: string): { deletedFolder: string; folders: string[] } => {
    const norm = normalizeWorkspaceFolderPath(rawFolderPath);
    if (norm === '/') {
      throw new WorkspacePathError('Cannot delete workspace root folder.');
    }
    if (DEFAULT_WORKSPACE_FOLDERS.includes(norm)) {
      throw new WorkspacePathError('Default laboratory root folders cannot be deleted.');
    }
    const diskDir = resolveSafeWorkspaceDiskPath(rootDir, norm);
    if (fs.existsSync(diskDir)) {
      fs.rmSync(diskDir, { recursive: true, force: true });
    }
    const prefix = `${norm}/`;
    state.folders = state.folders.filter((f) => f !== norm && !f.startsWith(prefix));
    state.files = state.files.filter((f) => f.folderPath !== norm && !f.folderPath.startsWith(prefix));
    writeIndexAtomic(state);
    return { deletedFolder: norm, folders: [...state.folders] };
  };

  const saveFile = (req: SaveWorkspaceFileRequest): { item: WorkspaceFsItem; folders: string[] } => {
    const safeName = sanitizeWorkspaceFileName(req.name);
    const normFolder = normalizeWorkspaceFolderPath(req.folderPath ?? '/');
    const diskDir = resolveSafeWorkspaceDiskPath(rootDir, normFolder);
    fs.mkdirSync(diskDir, { recursive: true });
    if (normFolder !== '/' && !state.folders.includes(normFolder)) {
      const parts = normFolder.slice(1).split('/');
      let acc = '';
      for (const part of parts) {
        acc += `/${part}`;
        if (!state.folders.includes(acc)) state.folders.push(acc);
      }
    }

    let buf: Buffer;
    let decodedTextForClassify: string | undefined;
    if (typeof req.textContent === 'string') {
      buf = Buffer.from(req.textContent, 'utf8');
      decodedTextForClassify = req.textContent;
    } else if (typeof req.base64Content === 'string') {
      buf = Buffer.from(req.base64Content, 'base64');
    } else {
      buf = Buffer.alloc(0);
    }

    const diskFilePath = resolveSafeWorkspaceDiskPath(rootDir, normFolder, safeName);
    const tmpFilePath = `${diskFilePath}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFilePath, buf);
    fs.renameSync(tmpFilePath, diskFilePath);

    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const now = new Date().toISOString();
    const ext = getFileExtension(safeName);
    const kind = req.kind ?? classifyFileKind(safeName, decodedTextForClassify);
    const studioToolId = req.studioToolId ?? inferStudioToolForFile(safeName, kind);

    const existingIdx = state.files.findIndex(
      (f) => f.folderPath === normFolder && f.name.toLowerCase() === safeName.toLowerCase()
    );

    let item: WorkspaceFsItem;
    if (existingIdx >= 0) {
      const prev = state.files[existingIdx];
      item = {
        ...prev,
        name: safeName,
        folderPath: normFolder,
        ext,
        kind,
        studioToolId,
        sizeBytes: buf.byteLength,
        sha256,
        version: (prev.version || 1) + 1,
        tags: req.tags !== undefined ? normalizeTags(req.tags) : prev.tags,
        starred: typeof req.starred === 'boolean' ? req.starred : prev.starred,
        updatedAt: now,
        thumbnailUrl: req.thumbnailUrl ?? prev.thumbnailUrl,
        metaSummary: req.metaSummary ?? prev.metaSummary,
        cloudMeta: req.cloudMeta ?? prev.cloudMeta,
      };
      state.files[existingIdx] = item;
    } else {
      item = {
        id: `wsf-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
        name: safeName,
        folderPath: normFolder,
        ext,
        kind,
        studioToolId,
        sizeBytes: buf.byteLength,
        sha256,
        version: 1,
        tags: normalizeTags(req.tags),
        starred: Boolean(req.starred),
        createdAt: now,
        updatedAt: now,
        thumbnailUrl: req.thumbnailUrl,
        metaSummary: req.metaSummary,
        cloudMeta: req.cloudMeta,
      };
      state.files.unshift(item);
    }

    writeIndexAtomic(state);
    return { item, folders: [...state.folders] };
  };

  const readFileById = (
    id: string
  ): {
    item: WorkspaceFsItem;
    buffer: Buffer;
    encoding: 'utf8' | 'base64';
    textContent?: string;
    base64Content?: string;
  } => {
    const item = state.files.find((f) => f.id === id);
    if (!item) {
      throw new WorkspacePathError(`Workspace file "${id}" not found.`, 404);
    }
    const diskPath = resolveSafeWorkspaceDiskPath(rootDir, item.folderPath, item.name);
    if (!fs.existsSync(diskPath)) {
      throw new WorkspacePathError(`Physical file missing on disk for "${item.name}".`, 404);
    }
    const buffer = fs.readFileSync(diskPath);
    if (isBinaryExtension(item.ext)) {
      return {
        item,
        buffer,
        encoding: 'base64',
        base64Content: buffer.toString('base64'),
      };
    }
    return {
      item,
      buffer,
      encoding: 'utf8',
      textContent: buffer.toString('utf8'),
    };
  };

  const patchItem = (id: string, patch: PatchWorkspaceItemRequest): { item: WorkspaceFsItem; folders: string[] } => {
    const idx = state.files.findIndex((f) => f.id === id);
    if (idx < 0) {
      throw new WorkspacePathError(`Workspace file "${id}" not found.`, 404);
    }
    const current = state.files[idx];
    const nextName = patch.name !== undefined ? sanitizeWorkspaceFileName(patch.name) : current.name;
    const nextFolder =
      patch.folderPath !== undefined ? normalizeWorkspaceFolderPath(patch.folderPath) : current.folderPath;

    const oldDiskPath = resolveSafeWorkspaceDiskPath(rootDir, current.folderPath, current.name);
    const newDiskDir = resolveSafeWorkspaceDiskPath(rootDir, nextFolder);
    const newDiskPath = resolveSafeWorkspaceDiskPath(rootDir, nextFolder, nextName);

    if (oldDiskPath !== newDiskPath) {
      const collision = state.files.find(
        (f) => f.id !== id && f.folderPath === nextFolder && f.name.toLowerCase() === nextName.toLowerCase()
      );
      if (collision) {
        throw new WorkspacePathError(`A file named "${nextName}" already exists in "${nextFolder}".`, 409);
      }
      fs.mkdirSync(newDiskDir, { recursive: true });
      if (fs.existsSync(oldDiskPath)) {
        fs.renameSync(oldDiskPath, newDiskPath);
      }
      if (nextFolder !== '/' && !state.folders.includes(nextFolder)) {
        const parts = nextFolder.slice(1).split('/');
        let acc = '';
        for (const p of parts) {
          acc += `/${p}`;
          if (!state.folders.includes(acc)) state.folders.push(acc);
        }
      }
    }

    const nextExt = getFileExtension(nextName);
    const nextKind = nextName !== current.name ? classifyFileKind(nextName) : current.kind;
    const nextStudio = nextName !== current.name ? inferStudioToolForFile(nextName, nextKind) : current.studioToolId;

    const updated: WorkspaceFsItem = {
      ...current,
      name: nextName,
      folderPath: nextFolder,
      ext: nextExt,
      kind: nextKind,
      studioToolId: nextStudio,
      tags: patch.tags !== undefined ? normalizeTags(patch.tags) : current.tags,
      starred: typeof patch.starred === 'boolean' ? patch.starred : current.starred,
      thumbnailUrl: patch.thumbnailUrl !== undefined ? patch.thumbnailUrl : current.thumbnailUrl,
      metaSummary: patch.metaSummary !== undefined ? patch.metaSummary : current.metaSummary,
      cloudMeta: patch.cloudMeta !== undefined ? patch.cloudMeta : current.cloudMeta,
      updatedAt: new Date().toISOString(),
    };

    state.files[idx] = updated;
    writeIndexAtomic(state);
    return { item: updated, folders: [...state.folders] };
  };

  const duplicateItem = (id: string): { item: WorkspaceFsItem } => {
    const src = state.files.find((f) => f.id === id);
    if (!src) {
      throw new WorkspacePathError(`Workspace file "${id}" not found.`, 404);
    }
    const srcPath = resolveSafeWorkspaceDiskPath(rootDir, src.folderPath, src.name);
    if (!fs.existsSync(srcPath)) {
      throw new WorkspacePathError(`Physical file missing on disk for "${src.name}".`, 404);
    }

    // Preserve compound extensions like .lfchem.json, .lfwb.json, .lfword.html
    const compoundMatch = src.name.match(/^(.+?)(\.lf[a-z]+\.[a-z0-9]+)$/i);
    const dotIdx = src.name.lastIndexOf('.');
    const stem = compoundMatch ? compoundMatch[1] : dotIdx > 0 ? src.name.slice(0, dotIdx) : src.name;
    const suffix = compoundMatch ? compoundMatch[2] : dotIdx > 0 ? src.name.slice(dotIdx) : '';

    let counter = 1;
    let candidate = `${stem}_copy${suffix}`;
    while (
      state.files.some(
        (f) => f.folderPath === src.folderPath && f.name.toLowerCase() === candidate.toLowerCase()
      )
    ) {
      counter += 1;
      candidate = `${stem}_copy${counter}${suffix}`;
    }

    const dstPath = resolveSafeWorkspaceDiskPath(rootDir, src.folderPath, candidate);
    fs.copyFileSync(srcPath, dstPath);

    const now = new Date().toISOString();
    const copy: WorkspaceFsItem = {
      ...src,
      id: `wsf-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
      name: candidate,
      version: 1,
      createdAt: now,
      updatedAt: now,
      cloudMeta: undefined,
    };
    state.files.unshift(copy);
    writeIndexAtomic(state);
    return { item: copy };
  };

  const deleteItem = (id: string): { ok: true; id: string } => {
    const idx = state.files.findIndex((f) => f.id === id);
    if (idx < 0) {
      throw new WorkspacePathError(`Workspace file "${id}" not found.`, 404);
    }
    const item = state.files[idx];
    const diskPath = resolveSafeWorkspaceDiskPath(rootDir, item.folderPath, item.name);
    if (fs.existsSync(diskPath)) {
      fs.unlinkSync(diskPath);
    }
    state.files.splice(idx, 1);
    writeIndexAtomic(state);
    return { ok: true, id };
  };

  return {
    rootDir,
    getTree,
    createFolder,
    deleteFolder,
    saveFile,
    readFileById,
    patchItem,
    duplicateItem,
    deleteItem,
  };
}

export type WorkspaceFsService = ReturnType<typeof createWorkspaceFsService>;

function handleError(res: Response, err: unknown, reqPath: string): void {
  const status = err instanceof WorkspacePathError ? err.status : 400;
  const detail = err instanceof Error ? err.message : String(err);
  res.status(status).json({
    type: 'https://labflow.science/errors/workspace-fs',
    title: 'Workspace Filesystem Error',
    status,
    detail,
    instance: reqPath,
  });
}

export function registerWorkspaceFsRoutes(app: Express, service: WorkspaceFsService): void {
  app.get('/api/v1/workspace-fs/tree', (_req: Request, res: Response) => {
    try {
      res.json(service.getTree());
    } catch (err) {
      handleError(res, err, '/api/v1/workspace-fs/tree');
    }
  });

  app.post('/api/v1/workspace-fs/folder', (req: Request, res: Response) => {
    try {
      const folderPath = req.body?.folderPath;
      const result = service.createFolder(folderPath);
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err, req.path);
    }
  });

  app.delete('/api/v1/workspace-fs/folder', (req: Request, res: Response) => {
    try {
      const folderPath = (req.body?.folderPath ?? req.query?.folderPath ?? req.query?.path) as string;
      const result = service.deleteFolder(folderPath);
      res.json(result);
    } catch (err) {
      handleError(res, err, req.path);
    }
  });

  app.post('/api/v1/workspace-fs/file', (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const result = service.saveFile({
        name: body.name,
        folderPath: body.folderPath,
        textContent: body.textContent,
        base64Content: body.base64Content,
        kind: body.kind,
        studioToolId: body.studioToolId,
        tags: body.tags,
        starred: body.starred,
        thumbnailUrl: body.thumbnailUrl,
        metaSummary: body.metaSummary,
        cloudMeta: body.cloudMeta,
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err, req.path);
    }
  });

  app.get('/api/v1/workspace-fs/file/:id', (req: Request, res: Response) => {
    try {
      const result = service.readFileById(req.params.id);
      res.json({
        item: result.item,
        encoding: result.encoding,
        textContent: result.textContent,
        base64Content: result.base64Content,
      });
    } catch (err) {
      handleError(res, err, req.path);
    }
  });

  app.get('/api/v1/workspace-fs/file/:id/download', (req: Request, res: Response) => {
    try {
      const result = service.readFileById(req.params.id);
      res.setHeader('Content-Type', guessMimeType(result.item.name));
      res.setHeader('Content-Disposition', buildSafeContentDisposition(result.item.name));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(result.buffer);
    } catch (err) {
      handleError(res, err, req.path);
    }
  });

  app.patch('/api/v1/workspace-fs/item/:id', (req: Request, res: Response) => {
    try {
      const result = service.patchItem(req.params.id, req.body ?? {});
      res.json(result);
    } catch (err) {
      handleError(res, err, req.path);
    }
  });

  app.post('/api/v1/workspace-fs/item/:id/duplicate', (req: Request, res: Response) => {
    try {
      const result = service.duplicateItem(req.params.id);
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err, req.path);
    }
  });

  app.delete('/api/v1/workspace-fs/item/:id', (req: Request, res: Response) => {
    try {
      const result = service.deleteItem(req.params.id);
      res.json(result);
    } catch (err) {
      handleError(res, err, req.path);
    }
  });
}
