// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v10.1 — Unified Workspace File Picker Modal
 * Shared across Microscopy Pro, Graph Studio, Analysis Pipelines, and Project Explorer.
 * Lets users pick already-imported real files from LabFileVault, drag-and-drop / browse
 * new local files (multi-select), or explicitly load labeled test sample datasets.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatFileSize,
  importBrowserFilesToVault,
  LabVaultFile,
  LabVaultFileKind,
  listVaultFiles,
  subscribeVault,
} from '../engines/labFileVault';
import { useI18n } from '../i18n/I18nContext';

export interface SampleDatasetOption {
  id: string;
  label: string;
  description?: string;
  testId?: string;
}

interface WorkspaceFilePickerModalProps {
  open: boolean;
  title?: string;
  acceptKinds?: LabVaultFileKind[];
  acceptAttr?: string;
  multiple?: boolean;
  sampleOptions?: SampleDatasetOption[];
  onClose: () => void;
  onSelectFiles: (files: LabVaultFile[]) => void;
  onSelectSample?: (sampleId: string) => void;
}

export const WorkspaceFilePickerModal: React.FC<WorkspaceFilePickerModalProps> = ({
  open,
  title,
  acceptKinds,
  acceptAttr = '.tif,.tiff,.dm3,.dm4,.png,.jpg,.jpeg,.bmp,.webp,.svg,.csv,.tsv,.txt,.mpt,.mpr,.xy,.dat,.vms,.stl,.obj,.dxf,.lfcad.json,.mp4,.webm,.mov,.mp3,.wav,.ogg,.srt,.vtt,.lfvid.json',
  multiple = true,
  sampleOptions = [],
  onClose,
  onSelectFiles,
  onSelectSample,
}) => {
  const { t } = useI18n();
  const [vaultFiles, setVaultFiles] = useState<LabVaultFile[]>(() => listVaultFiles());
  const [kindFilter, setKindFilter] = useState<'all' | LabVaultFileKind>(
    acceptKinds && acceptKinds.length === 1 ? acceptKinds[0] : 'all'
  );
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setVaultFiles(listVaultFiles());
    return subscribeVault((files) => setVaultFiles(files));
  }, [open]);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vaultFiles.filter((f) => {
      if (acceptKinds && acceptKinds.length > 0 && kindFilter === 'all') {
        if (!acceptKinds.includes(f.kind)) return false;
      } else if (kindFilter !== 'all' && f.kind !== kindFilter) {
        return false;
      }
      if (q && !f.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [vaultFiles, acceptKinds, kindFilter, query]);

  if (!open) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(multiple ? prev : []);
      if (prev.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = () => {
    const chosen = vaultFiles.filter((f) => selectedIds.has(f.id));
    if (chosen.length === 0) return;
    onSelectFiles(chosen);
    setSelectedIds(new Set());
    onClose();
  };

  const handleUploadNew = async (files: FileList | File[]) => {
    const added = await importBrowserFilesToVault(files, 'local-upload');
    if (added.length > 0) {
      const relevant = acceptKinds
        ? added.filter((f) => acceptKinds.includes(f.kind) || f.kind === 'metadata')
        : added;
      onSelectFiles(relevant.length > 0 ? relevant : added);
      onClose();
    }
  };

  return (
    <div
      data-testid="workspace-file-picker-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-2xl flex-col border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {title ?? t('fileVault.pickerTitle')}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('fileVault.pickerSubtitle', { count: vaultFiles.length })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            &times;
          </button>
        </div>

        {/* Drag-and-Drop & Local Browse Strip */}
        <div className="border-b border-slate-200 p-3 dark:border-slate-800">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                void handleUploadNew(e.dataTransfer.files);
              }
            }}
            className={`flex flex-wrap items-center justify-between gap-2 border border-dashed px-3 py-2.5 text-xs transition-colors ${
              isDragging
                ? 'border-blue-600 bg-blue-50/70 dark:border-cyan-400 dark:bg-cyan-950/40'
                : 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/60'
            }`}
          >
            <span className="text-slate-600 dark:text-slate-300">
              {t('fileVault.dropLocalHint')}
            </span>
            <label className="cursor-pointer bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700">
              {t('fileVault.addLocalFilesBtn')}
              <input
                ref={fileInputRef}
                type="file"
                data-testid="vault-picker-local-input"
                multiple={multiple}
                accept={acceptAttr}
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void handleUploadNew(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {/* Search & Kind Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            {(['all', 'microscopy', 'tabular', 'spectroscopy', 'cad', 'media', 'metadata'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`border px-2 py-0.5 font-medium ${
                  kindFilter === k
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-cyan-500 dark:bg-cyan-600'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {t(`fileVault.kinds.${k}`)}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('fileVault.searchPlaceholder')}
            className="w-48 border border-slate-300 bg-white px-2 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        {/* Workspace Vault File List */}
        <div className="flex-1 overflow-y-auto p-3">
          {filteredFiles.length === 0 ? (
            <div className="border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              {t('fileVault.emptyVaultHint')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {filteredFiles.map((file) => {
                const isSelected = selectedIds.has(file.id);
                return (
                  <div
                    key={file.id}
                    data-testid={`vault-file-row-${file.name}`}
                    onClick={() => toggleSelect(file.id)}
                    onDoubleClick={() => {
                      onSelectFiles([file]);
                      onClose();
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs transition-colors ${
                      isSelected
                        ? 'bg-blue-50 text-blue-950 dark:bg-cyan-950/50 dark:text-cyan-100'
                        : 'bg-white text-slate-800 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(file.id)}
                        onClick={(e) => e.stopPropagation()}
                      />
                      {file.thumbnailUrl ? (
                        <img
                          src={file.thumbnailUrl}
                          alt={file.name}
                          className="h-8 w-8 shrink-0 border border-slate-200 object-cover dark:border-slate-700"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center border border-slate-200 bg-slate-100 font-mono text-[10px] font-bold uppercase text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {file.ext || 'DAT'}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-medium">{file.name}</div>
                        <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500">
                          <span>{formatFileSize(file.sizeBytes)}</span>
                          <span>·</span>
                          <span className="uppercase">{file.kind}</span>
                          {file.pairedMetadataFileId && (
                            <>
                              <span>·</span>
                              <span className="text-emerald-700 dark:text-emerald-400">
                                {t('fileVault.pairedMetaBadge')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectFiles([file]);
                        onClose();
                      }}
                      className="shrink-0 border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {t('fileVault.openDirectBtn')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

        </div>

        {/* Footer Confirm Bar */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-slate-950">
          <span className="font-mono text-[11px] text-slate-500">
            {t('fileVault.selectedCount', { count: selectedIds.size })}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="border border-slate-300 bg-white px-3 py-1 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t('fileVault.cancelBtn')}
            </button>
            <button
              type="button"
              data-testid="vault-picker-confirm-btn"
              disabled={selectedIds.size === 0}
              onClick={handleConfirm}
              className="bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-cyan-600 dark:hover:bg-cyan-500"
            >
              {t('fileVault.confirmOpenBtn')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
