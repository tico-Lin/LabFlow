// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useState } from 'react';
import { BloodlineState, DriveVfsFile } from '../engines/corePlatformEngine';
import {
  ExplorerGraphNode,
  WorkspaceToolId,
} from '../engines/homeLayoutEngine';
import {
  importBrowserFilesToVault,
  LabVaultFile,
  listVaultFiles,
  subscribeVault,
} from '../engines/labFileVault';
import { useI18n } from '../i18n/I18nContext';

interface DynamicExplorerSidebarProps {
  openToolIds: WorkspaceToolId[];
  activeToolId: WorkspaceToolId;
  focusedNodeId: string;
  onFocusNodeAndOpen: (node: ExplorerGraphNode) => void;
  onTileNodeWithActive: (node: ExplorerGraphNode) => void;
  onSendNodeToTool: (targetTool: WorkspaceToolId, node: ExplorerGraphNode) => void;
  onSpawnNewTool?: (targetTool: WorkspaceToolId, preset?: 'demo' | 'blank') => void;
  derivationPathIds: string[];
  bloodlineState?: BloodlineState | null;
  onUpdateBloodline?: (updates: { massMg?: number; c1sReferenceEv?: number }) => Promise<void>;
  driveFiles: DriveVfsFile[];
  onMountDriveFile: (file: DriveVfsFile) => void;
  onOpenDriveHub: () => void;
  onOpenCloudSync?: () => void;
  onOpenVaultFile?: (file: LabVaultFile) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  forceExpandDemoNonce?: number;
}

export const DynamicExplorerSidebar: React.FC<DynamicExplorerSidebarProps> = ({
  onSpawnNewTool,
  driveFiles,
  onMountDriveFile,
  onOpenDriveHub,
  onOpenCloudSync,
  onOpenVaultFile,
  collapsed = false,
  onToggleCollapse,
}) => {
  const { t } = useI18n();
  const [filterQuery, setFilterQuery] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [vaultFiles, setVaultFiles] = useState<LabVaultFile[]>(() => listVaultFiles());

  useEffect(() => {
    setVaultFiles(listVaultFiles());
    return subscribeVault(setVaultFiles);
  }, []);

  const handleExplorerImportRealFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added = await importBrowserFilesToVault(fileList);
    if (added.length > 0 && onOpenVaultFile) {
      // Open first non-metadata file directly in its matched workstation
      const primary = added.find((f) => f.kind !== 'metadata') ?? added[0];
      onOpenVaultFile(primary);
    }
  };

  const normalizedFilter = filterQuery.trim().toLowerCase();

  const groupedVaultFolders = useMemo(() => {
    const filtered = vaultFiles.filter(
      (vf) =>
        !normalizedFilter ||
        vf.name.toLowerCase().includes(normalizedFilter) ||
        (vf.folderPath ?? '/').toLowerCase().includes(normalizedFilter)
    );
    const map = new Map<string, LabVaultFile[]>();
    for (const vf of filtered) {
      const folder = vf.folderPath && vf.folderPath.trim() ? vf.folderPath : '/';
      const list = map.get(folder) ?? [];
      list.push(vf);
      map.set(folder, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [vaultFiles, normalizedFilter]);

  const filteredDriveFiles = useMemo(
    () =>
      driveFiles.filter(
        (df) => !normalizedFilter || df.name.toLowerCase().includes(normalizedFilter)
      ),
    [driveFiles, normalizedFilter]
  );

  const toggleFolder = (id: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (collapsed) {
    return (
      <aside
        data-testid="explorer-collapsed-rail"
        aria-label={t('explorer.ariaLabel')}
        className="flex h-full min-h-[560px] w-9 flex-col items-center border border-slate-200 bg-white py-2 dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          data-testid="explorer-expand-btn"
          title={`${t('v19.expandSidebarBtn')} (Ctrl+B)`}
          aria-label={t('v19.expandSidebarBtn')}
          onClick={onToggleCollapse}
          className="flex h-7 w-7 items-center justify-center border border-slate-300 bg-slate-50 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          ▶
        </button>
        <div
          style={{ writingMode: 'vertical-rl' }}
          className="mt-4 select-none text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500"
        >
          {t('explorer.projectExplorer')}
        </div>
        {vaultFiles.length > 0 && (
          <span className="mt-auto font-mono text-[10px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {vaultFiles.length}
          </span>
        )}
      </aside>
    );
  }

  return (
    <aside
      data-testid="dynamic-explorer-sidebar"
      aria-label={t('explorer.ariaLabel')}
      className="flex h-full max-h-[calc(100vh-88px)] flex-col border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Top Header + Collapse Trigger + Filter + Real-File Import */}
      <div className="space-y-2 border-b border-slate-200 p-2.5 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('explorer.projectExplorer')}
            </span>
            <span className="font-mono text-[10px] tabular-nums text-slate-400">
              ({vaultFiles.length})
            </span>
          </div>
          {onToggleCollapse && (
            <button
              type="button"
              data-testid="explorer-collapse-btn"
              title={`${t('v19.collapseSidebarBtn')} (Ctrl+B)`}
              onClick={onToggleCollapse}
              className="shrink-0 whitespace-nowrap border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              ◀ {t('v19.collapseSidebarBtn')}
            </button>
          )}
        </div>

        {/* Search / Filter Box */}
        <input
          type="text"
          data-testid="explorer-filter-input"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          placeholder={t('explorer.filterPlaceholder')}
          className="w-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />

        {/* Real-File Import Trigger + Cloud Sync Shortcut */}
        <div className="flex items-center gap-1.5">
          <label
            data-testid="explorer-import-real-files-btn"
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            <span className="truncate">{t('explorer.importRealFilesBtn')}</span>
            <input
              type="file"
              multiple
              accept=".tif,.tiff,.dm3,.dm4,.png,.jpg,.jpeg,.bmp,.webp,.csv,.tsv,.txt,.mpt,.mpr,.xy,.dat,.vms,.cif"
              data-testid="explorer-real-file-input"
              onChange={(e) => {
                handleExplorerImportRealFiles(e.target.files);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
          </label>
          {onOpenCloudSync && (
            <button
              type="button"
              data-testid="explorer-open-cloud-sync-btn"
              title={t('cloudSync.explorerPushTooltip')}
              onClick={onOpenCloudSync}
              className="shrink-0 border border-blue-300 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-200 dark:hover:bg-cyan-900/50"
            >
              ☁ {t('cloudSync.explorerCloudBtn')}
            </button>
          )}
        </div>
      </div>

      {/* Middle 100% Scrollable Primary Real Disk Files Tree (grouped by folder) + Default-Collapsed Optional Demo Projects Accordion */}
      <div
        data-testid="explorer-tree-container"
        className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800"
      >
        {/* Primary View: Real Workspace Disk Files (data/workspace/) grouped by folderPath */}
        <div data-testid="explorer-vault-files" className="bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between bg-emerald-50/60 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:bg-emerald-950/25 dark:text-emerald-300">
            <span>{t('v19.workspaceFilesHeading')}</span>
            <span className="font-mono tabular-nums">{vaultFiles.length}</span>
          </div>
          {groupedVaultFolders.length === 0 ? (
            <div className="px-3 py-3 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {t('v19.workspaceFilesEmpty')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {groupedVaultFolders.map(([folderPath, files]) => {
                const folderKey = `vault-folder:${folderPath}`;
                const isCollapsed = Boolean(collapsedFolders[folderKey]);
                return (
                  <div key={folderKey}>
                    <button
                      type="button"
                      onClick={() => toggleFolder(folderKey)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-1 text-left text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/70"
                    >
                      <span className="min-w-0 flex-1 truncate font-mono">
                        {isCollapsed ? '▸ ' : '▾ '}
                        {folderPath}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                        {files.length}
                      </span>
                    </button>
                    {!isCollapsed && (
                      <div className="pb-1">
                        {files.map((vf) => (
                          <button
                            key={vf.id}
                            type="button"
                            data-testid={`explorer-vault-item-${vf.id}`}
                            onClick={() => onOpenVaultFile?.(vf)}
                            className="flex w-full items-center gap-1.5 px-3 py-1 text-left text-xs text-slate-800 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-emerald-900/25"
                          >
                            <span className="h-1.5 w-1.5 shrink-0 bg-emerald-500" />
                            <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                              {vf.name}
                            </span>
                            {vf.cloudMeta && (
                              <span
                                data-testid="explorer-vault-cloud-badge"
                                className={`shrink-0 px-1 font-mono text-[9px] font-bold ${
                                  vf.cloudMeta.provider === 'google_drive'
                                    ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                                    : vf.cloudMeta.provider === 'onedrive'
                                      ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                }`}
                              >
                                {vf.cloudMeta.provider === 'google_drive'
                                  ? t('cloudSync.badgeGoogleDrive')
                                  : vf.cloudMeta.provider === 'onedrive'
                                    ? t('cloudSync.badgeOneDrive')
                                    : t('cloudSync.badgeSandbox')}
                              </span>
                            )}
                            {vf.pairedMetadataFileId && (
                              <span className="shrink-0 bg-cyan-100 px-1 font-mono text-[9px] font-semibold text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300">
                                +TXT
                              </span>
                            )}
                            <span className="shrink-0 font-mono text-[9px] uppercase text-emerald-700 dark:text-emerald-400">
                              {vf.kind === 'microscopy'
                                ? 'IMG'
                                : vf.kind === 'tabular'
                                  ? 'DATA'
                                  : vf.kind === 'spectroscopy'
                                    ? 'SPEC'
                                    : vf.kind === 'chem'
                                      ? 'CHEM'
                                      : 'FILE'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Mounted Cloud Drive Files (only rendered when user mounts cloud files) */}
        {filteredDriveFiles.length > 0 && (
          <div data-testid="explorer-drive-files" className="bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between bg-sky-50/70 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-800 dark:bg-sky-950/30 dark:text-sky-300">
              <span>{t('explorer.mountDriveQuick')}</span>
              <span className="font-mono tabular-nums">{filteredDriveFiles.length}</span>
            </div>
            <div className="pb-1">
              {filteredDriveFiles.map((df) => (
                <button
                  key={df.id}
                  type="button"
                  onClick={() => onMountDriveFile(df)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  <span className="truncate">{df.name}</span>
                  <span className="shrink-0 font-mono text-[10px] uppercase text-cyan-600 dark:text-cyan-400">
                    {df.domainHint}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Fixed Bottom Quick Asset / Drive Creation Row */}
      <div
        data-testid="explorer-quick-actions"
        className="space-y-2 border-t border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex items-center justify-between gap-1 text-[11px]">
          <button
            type="button"
            data-testid="explorer-new-note-btn"
            onClick={() => onSpawnNewTool?.('eln_lims', 'blank')}
            className="text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            {t('explorer.newBlankNote')}
          </button>
          <button
            type="button"
            data-testid="explorer-new-sheet-btn"
            onClick={() => onSpawnNewTool?.('spreadsheet', 'blank')}
            className="text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            {t('explorer.newBlankSheet')}
          </button>
          <button
            type="button"
            onClick={onOpenDriveHub}
            className="font-medium text-blue-700 hover:underline dark:text-cyan-300"
          >
            {t('explorer.mountDriveQuick')}
          </button>
        </div>
      </div>
    </aside>
  );
};
