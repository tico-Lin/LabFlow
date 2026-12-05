// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  convertWorkspaceFileFormat,
  getStudioSaveFormats,
  replaceFileExtension,
  type FormatBadgeKind,
  type StudioSaveFormatSpec,
} from '../engines/fileFormatConverter';
import type { WorkspaceToolId } from '../engines/homeLayoutEngine';
import {
  createWorkspaceFolder,
  DEFAULT_WORKSPACE_FOLDERS,
  LabVaultFile,
  listVaultFiles,
  listVaultFolders,
  saveFileToWorkspaceDisk,
  subscribeVault,
  subscribeVaultFolders,
} from '../engines/labFileVault';
import { useI18n } from '../i18n/I18nContext';
import type { TranslationKey } from '../i18n/i18nEngine';

export interface SaveWorkspacePayload {
  textContent?: string;
  bytes?: Uint8Array;
  content?: string | Uint8Array;
  thumbnailUrl?: string;
  metaSummary?: string;
}

export interface SaveToWorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  defaultFileName: string;
  extension: string;
  defaultFolderPath: string;
  studioToolId: WorkspaceToolId;
  mimeType?: string;
  defaultTags?: string[];
  /** Optional custom format options override (defaults to studio-specific hybrid format matrix) */
  formatOptions?: StudioSaveFormatSpec[];
  buildPayload?: () => Promise<SaveWorkspacePayload> | SaveWorkspacePayload;
  getPayload?: () => Promise<SaveWorkspacePayload> | SaveWorkspacePayload;
  onSaved?: (savedFile: LabVaultFile) => void;
}

export function ensureFileExtension(rawName: string, extension: string): string {
  const trimmed = rawName.trim().replace(/[\\/]/g, '_');
  const normExt = extension.startsWith('.') ? extension : `.${extension}`;
  const base = trimmed || 'untitled';
  if (base.toLowerCase().endsWith(normExt.toLowerCase())) return base;
  return `${base}${normExt}`;
}

export function formatWorkspaceFolderDisplay(
  folderPath: string,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
): string {
  const defaultMap: Record<string, TranslationKey> = {
    '/原始儀器數據': 'fileManager.defaultFolders.raw',
    '/試算表與繪圖': 'fileManager.defaultFolders.tables',
    '/文書與發表': 'fileManager.defaultFolders.docs',
    '/專業設計與影音': 'fileManager.defaultFolders.creative',
    '/程式碼與管線': 'fileManager.defaultFolders.code',
  };
  if (folderPath === '/') return t('fileManager.rootBreadcrumb');
  const matchedKey = defaultMap[folderPath];
  if (matchedKey) return `/${t(matchedKey)}`;
  return folderPath;
}

function getFormatBadgeStyle(badge: FormatBadgeKind): string {
  switch (badge) {
    case 'hdf5':
      return 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200';
    case 'zip':
      return 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200';
    case 'json':
      return 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200';
    default:
      return 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';
  }
}

function getFormatBadgeKey(badge: FormatBadgeKind): TranslationKey {
  switch (badge) {
    case 'hdf5':
      return 'fileManager.formatBadgeHdf5';
    case 'zip':
      return 'fileManager.formatBadgeZip';
    case 'json':
      return 'fileManager.formatBadgeJson';
    default:
      return 'fileManager.formatBadgeNative';
  }
}

function getFormatHintKey(badge: FormatBadgeKind): TranslationKey {
  switch (badge) {
    case 'hdf5':
      return 'fileManager.formatHintHdf5';
    case 'zip':
      return 'fileManager.formatHintZip';
    case 'json':
      return 'fileManager.formatHintJson';
    default:
      return 'fileManager.formatHintNative';
  }
}

export const SaveToWorkspaceModal: React.FC<SaveToWorkspaceModalProps> = ({
  open,
  onClose,
  defaultFileName,
  extension,
  defaultFolderPath,
  studioToolId,
  defaultTags,
  formatOptions: customFormatOptions,
  buildPayload,
  getPayload,
  onSaved,
}) => {
  const { t } = useI18n();
  const availableFormats = useMemo(
    () => customFormatOptions ?? getStudioSaveFormats(studioToolId, extension),
    [customFormatOptions, studioToolId, extension]
  );
  const recommendedExt = availableFormats[0]?.ext ?? extension;

  const [folders, setFolders] = useState<string[]>(() => listVaultFolders());
  const [vaultFiles, setVaultFiles] = useState<LabVaultFile[]>(() => listVaultFiles());
  const [folderPath, setFolderPath] = useState<string>(defaultFolderPath);
  const [selectedFormatExt, setSelectedFormatExt] = useState<string>(recommendedExt);
  const [fileName, setFileName] = useState<string>(() =>
    replaceFileExtension(defaultFileName, recommendedExt)
  );
  const [tagsText, setTagsText] = useState<string>(() => (defaultTags ?? []).join(', '));
  const [creatingFolder, setCreatingFolder] = useState<boolean>(false);
  const [newFolderName, setNewFolderName] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsubF = subscribeVaultFolders(setFolders);
    const unsubV = subscribeVault(setVaultFiles);
    return () => {
      unsubF();
      unsubV();
    };
  }, []);

  const wasOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const initialExt = availableFormats[0]?.ext ?? extension;
      setFolders(listVaultFolders());
      setVaultFiles(listVaultFiles());
      setFolderPath(defaultFolderPath);
      setSelectedFormatExt(initialExt);
      setFileName(replaceFileExtension(defaultFileName, initialExt));
      setTagsText((defaultTags ?? []).join(', '));
      setErrorMsg(null);
      setCreatingFolder(false);
      setNewFolderName('');
    }
    wasOpenRef.current = open;
  }, [open, defaultFileName, extension, defaultFolderPath, defaultTags, availableFormats]);

  // If the user explicitly typed a known supported extension (e.g. `.lfchem.json`), honor it seamlessly
  const explicitTypedFormat = useMemo(() => {
    const lower = fileName.trim().toLowerCase();
    // Match longer compound extensions first (e.g. `.lfchem.json` before `.lfchem`)
    const sorted = [...availableFormats].sort((a, b) => b.ext.length - a.ext.length);
    return sorted.find((opt) => lower.endsWith(opt.ext.toLowerCase())) ?? null;
  }, [fileName, availableFormats]);

  const activeFormatSpec = useMemo<StudioSaveFormatSpec>(() => {
    if (explicitTypedFormat) return explicitTypedFormat;
    return (
      availableFormats.find((f) => f.ext.toLowerCase() === selectedFormatExt.toLowerCase()) ??
      availableFormats[0] ?? { ext: extension, badge: 'native' }
    );
  }, [explicitTypedFormat, availableFormats, selectedFormatExt, extension]);

  const resolvedFileName = useMemo(
    () => ensureFileExtension(fileName, activeFormatSpec.ext),
    [fileName, activeFormatSpec.ext]
  );

  const existingMatch = useMemo(
    () =>
      vaultFiles.find(
        (f) =>
          (f.folderPath ?? '/') === folderPath &&
          f.name.toLowerCase() === resolvedFileName.toLowerCase()
      ),
    [vaultFiles, folderPath, resolvedFileName]
  );

  if (!open) return null;

  const folderOptions = Array.from(new Set(['/', ...DEFAULT_WORKSPACE_FOLDERS, ...folders])).sort();

  const handleFormatChange = (nextExt: string) => {
    setSelectedFormatExt(nextExt);
    setFileName((prev) => replaceFileExtension(prev, nextExt));
  };

  const handleCreateFolderInline = async () => {
    const clean = newFolderName.trim().replace(/^\/+|\/+$/g, '');
    if (!clean) return;
    const targetPath = folderPath === '/' ? `/${clean}` : `${folderPath}/${clean}`;
    try {
      const updated = await createWorkspaceFolder(targetPath);
      setFolders(updated);
      setFolderPath(targetPath);
      setCreatingFolder(false);
      setNewFolderName('');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const resolver = buildPayload ?? getPayload;
      const payload = resolver ? await resolver() : {};
      let resolvedText =
        typeof payload.textContent === 'string'
          ? payload.textContent
          : typeof payload.content === 'string'
            ? payload.content
            : undefined;
      let resolvedBytes =
        payload.bytes instanceof Uint8Array
          ? payload.bytes
          : payload.content instanceof Uint8Array
            ? payload.content
            : undefined;
      let resolvedThumb = payload.thumbnailUrl;
      let resolvedSummary = payload.metaSummary;

      const baseExtNorm = (extension.startsWith('.') ? extension : `.${extension}`).toLowerCase();
      const targetExtNorm = activeFormatSpec.ext.toLowerCase();

      if (targetExtNorm !== baseExtNorm) {
        const rawInput = resolvedText !== undefined ? resolvedText : resolvedBytes;
        if (rawInput !== undefined) {
          const tempSourceName = replaceFileExtension(resolvedFileName, baseExtNorm);
          const converted = convertWorkspaceFileFormat(tempSourceName, rawInput, targetExtNorm, {
            thumbnailUrl: resolvedThumb,
          });
          resolvedText = converted.textContent;
          resolvedBytes = converted.bytes;
          resolvedThumb = converted.thumbnailUrl ?? resolvedThumb;
          resolvedSummary = converted.metaSummary ?? resolvedSummary;
        }
      }

      const tags = tagsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const saved = await saveFileToWorkspaceDisk({
        name: resolvedFileName,
        folderPath,
        studioToolId,
        textContent: resolvedText,
        bytes: resolvedBytes,
        thumbnailUrl: resolvedThumb,
        metaSummary: resolvedSummary,
        tags: tags.length > 0 ? tags : undefined,
      });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const fullDisplayPath = `${folderPath === '/' ? '' : folderPath}/${resolvedFileName}`;

  return (
    <div
      data-testid="save-to-workspace-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t('fileManager.saveModalTitle')}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleConfirmSave}
        className="w-full max-w-lg border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('fileManager.saveModalTitle')}
            </h2>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
              data/workspace{fullDisplayPath}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('fileManager.cancelBtn')}
            className="px-2 py-1 text-base leading-none text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            &times;
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3.5 px-5 py-4">
          {/* Save Format Picker (v16.1 Hybrid Storage: HDF5 / Open ZIP / JSON / Native) */}
          {availableFormats.length > 1 && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="save-ws-format-select"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  {t('fileManager.saveModalFormat')}
                </label>
                <span
                  data-testid="save-workspace-format-badge"
                  className={`border px-1.5 py-0.5 text-[10px] font-semibold ${getFormatBadgeStyle(activeFormatSpec.badge)}`}
                >
                  {t(getFormatBadgeKey(activeFormatSpec.badge))}
                </span>
              </div>
              <select
                id="save-ws-format-select"
                data-testid="save-workspace-format-select"
                value={activeFormatSpec.ext}
                onChange={(e) => handleFormatChange(e.target.value)}
                className="w-full border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {availableFormats.map((opt) => (
                  <option key={opt.ext} value={opt.ext}>
                    {opt.ext} — {t(getFormatBadgeKey(opt.badge))}
                    {opt.isRecommended ? ` (${t('fileManager.recommendedTag')})` : ''}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t(getFormatHintKey(activeFormatSpec.badge))}
              </p>
            </div>
          )}

          {/* Folder Selector */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="save-ws-folder-select"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                {t('fileManager.saveModalFolder')}
              </label>
              <button
                type="button"
                onClick={() => setCreatingFolder((v) => !v)}
                className="text-[11px] font-medium text-blue-600 hover:underline dark:text-cyan-400"
              >
                {t('fileManager.newFolderBtn')}
              </button>
            </div>
            <select
              id="save-ws-folder-select"
              data-testid="save-workspace-folder-select"
              value={folderPath}
              onChange={(e) => setFolderPath(e.target.value)}
              className="w-full border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {folderOptions.map((fp) => (
                <option key={fp} value={fp}>
                  {formatWorkspaceFolderDisplay(fp, t)} ({fp})
                </option>
              ))}
            </select>

            {creatingFolder && (
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder={t('fileManager.newFolderPlaceholder')}
                  className="min-w-0 flex-1 border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleCreateFolderInline}
                  className="border border-slate-300 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {t('fileManager.createFolderConfirm')}
                </button>
              </div>
            )}
          </div>

          {/* File Name */}
          <div>
            <label
              htmlFor="save-ws-filename-input"
              className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              {t('fileManager.saveModalFileName')}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="save-ws-filename-input"
                data-testid="save-workspace-filename-input"
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                required
                className="min-w-0 flex-1 border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <span className="shrink-0 border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {activeFormatSpec.ext}
              </span>
            </div>
          </div>

          {/* Optional Tags */}
          <div>
            <label
              htmlFor="save-ws-tags-input"
              className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              {t('fileManager.saveModalTags')}
            </label>
            <input
              id="save-ws-tags-input"
              data-testid="save-workspace-tags-input"
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder={t('fileManager.saveModalTagsPlaceholder')}
              className="w-full border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {/* Version / Path Notice */}
          <div
            className={`border px-3 py-2 text-xs ${
              existingMatch
                ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
            }`}
          >
            {existingMatch
              ? t('fileManager.saveModalVersionHint', {
                  nextVersion: (existingMatch.version ?? 1) + 1,
                })
              : t('fileManager.saveModalNewHint', { fullPath: fullDisplayPath })}
          </div>

          {errorMsg && (
            <div className="border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-950">
          <button
            type="button"
            data-testid="save-workspace-cancel-btn"
            onClick={onClose}
            disabled={saving}
            className="border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('fileManager.cancelBtn')}
          </button>
          <button
            type="submit"
            data-testid="save-workspace-confirm-btn"
            disabled={saving || !fileName.trim()}
            className="bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-cyan-600 dark:hover:bg-cyan-500"
          >
            {saving ? t('fileManager.saveModalSaving') : t('fileManager.saveModalConfirm')}
          </button>
        </div>
      </form>
    </div>
  );
};

export const WorkspaceSaveToast: React.FC<{
  message: string | null;
  onDismiss?: () => void;
}> = ({ message, onDismiss }) => {
  if (!message) return null;
  return (
    <div
      data-testid="workspace-save-toast"
      role="status"
      aria-live="polite"
      className="fixed right-5 bottom-5 z-[130] flex items-center gap-2 border border-emerald-600 bg-emerald-700 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:border-emerald-500 dark:bg-emerald-800"
    >
      <span>✓ {message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="ml-1 text-emerald-100 hover:text-white"
        >
          &times;
        </button>
      )}
    </div>
  );
};
