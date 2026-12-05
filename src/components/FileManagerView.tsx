// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildCrystalCartesianAtoms, parseCifText } from '../engines/crystalCifEngine';
import type { WorkspaceToolId } from '../engines/homeLayoutEngine';
import {
  createWorkspaceFolder,
  DEFAULT_WORKSPACE_FOLDERS,
  deleteWorkspaceFile,
  deleteWorkspaceFolder,
  duplicateWorkspaceFile,
  fetchWorkspaceFileContent,
  formatFileSize,
  getDefaultFolderForTool,
  getWorkspaceFileDownloadUrl,
  hydrateVaultFromDisk,
  importBrowserFilesToVault,
  inferStudioToolForFile,
  LabVaultFile,
  listVaultFiles,
  listVaultFolders,
  saveFileToWorkspaceDisk,
  subscribeVault,
  subscribeVaultFolders,
  updateWorkspaceFileMeta,
} from '../engines/labFileVault';
import {
  createInitialChemDocument,
  exportChemDocToAcsSvg,
  sanitizeChemDocument,
  type ChemDocument,
} from '../engines/chemDrawEngine';
import {
  convertWorkspaceFileFormat,
  extractZipPreviewThumbnail,
  getAvailableConversionTargets,
  isHdf5FileName,
  isOpenZipContainerFileName,
} from '../engines/fileFormatConverter';
import { decodeHdf5File, flattenHdf5Tree, isHdf5Bytes } from '../engines/hdf5Codec';
import { inspectOpenContainerZip, isZipContainerBytes } from '../engines/openContainerZip';
import { useI18n } from '../i18n/I18nContext';
import type { TranslationKey } from '../i18n/i18nEngine';
import { formatWorkspaceFolderDisplay } from './SaveToWorkspaceModal';

type SmartViewFilter = 'all' | 'recent' | 'starred' | 'cloud' | 'local';
type TypeGroupFilter = 'all' | 'microscopy' | 'tables_graphs' | 'chem' | 'docs_slides' | 'creative' | 'spectra_code';
type SortField = 'updatedAt' | 'name' | 'sizeBytes';
type ViewMode = 'list' | 'grid';

interface FileManagerViewProps {
  onOpenFileInStudio: (file: LabVaultFile) => void;
  onOpenCloudSync: () => void;
}

const STUDIO_SHORT_KEY: Record<WorkspaceToolId, TranslationKey> = {
  workbench: 'mdi.tools.workbench.shortLabel',
  spreadsheet: 'mdi.tools.spreadsheet.shortLabel',
  graph_studio: 'mdi.tools.graph_studio.shortLabel',
  eln_lims: 'mdi.tools.eln_lims.shortLabel',
  word_docs: 'mdi.tools.word_docs.shortLabel',
  manuscripts: 'mdi.tools.manuscripts.shortLabel',
  slides_poster: 'mdi.tools.slides_poster.shortLabel',
  starmap: 'mdi.tools.starmap.shortLabel',
  code_studio: 'mdi.tools.code_studio.shortLabel',
  chem_sketch: 'mdi.tools.chem_sketch.shortLabel',
  image_editor: 'mdi.tools.image_editor.shortLabel',
  photo_studio: 'mdi.tools.photo_studio.shortLabel',
  cad_studio: 'mdi.tools.cad_studio.shortLabel',
  video_director: 'mdi.tools.video_director.shortLabel',
  console: 'mdi.tools.console.shortLabel',
};

function getKindColorTag(file: LabVaultFile): { label: string; cls: string } {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.h5') || lower.endsWith('.hdf5') || lower.endsWith('.nxs')) {
    return { label: 'HDF5', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800' };
  }
  if (lower.endsWith('.lfchem')) {
    return { label: 'CHEM·Z', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' };
  }
  if (lower.endsWith('.lfwb')) {
    return { label: 'WB·ZIP', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' };
  }
  if (lower.endsWith('.lfgraph')) {
    return { label: 'PLT·Z', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' };
  }
  if (lower.endsWith('.lfcad')) {
    return { label: 'CAD·Z', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' };
  }
  if (lower.endsWith('.lfpsd')) {
    return { label: 'PSD·Z', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800' };
  }
  if (lower.endsWith('.lfvid')) {
    return { label: 'VID·Z', cls: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800' };
  }
  if (lower.endsWith('.lfslides')) {
    return { label: 'SLD·Z', cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800' };
  }
  if (lower.endsWith('.lfchem.json') || file.kind === 'chem') {
    return { label: 'CHEM', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' };
  }
  if (lower.endsWith('.lfwb.json') || file.kind === 'workbook') {
    return { label: 'SHEET', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' };
  }
  if (lower.endsWith('.lfgraph.json') || file.kind === 'graph' || file.kind === 'tabular') {
    return { label: 'GRAPH', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' };
  }
  if (lower.endsWith('.lfpsd.json') || file.kind === 'microscopy') {
    return { label: 'IMG', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800' };
  }
  if (lower.endsWith('.lfcad.json') || file.kind === 'cad') {
    return { label: 'CAD', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' };
  }
  if (lower.endsWith('.lfvid.json') || file.kind === 'media') {
    return { label: 'VIDEO', cls: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800' };
  }
  if (file.kind === 'document') {
    return { label: 'DOC', cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800' };
  }
  if (file.kind === 'code') {
    return { label: 'CODE', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' };
  }
  return { label: (file.ext || 'DATA').toUpperCase().slice(0, 5), cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' };
}

function matchesTypeGroup(file: LabVaultFile, group: TypeGroupFilter): boolean {
  if (group === 'all') return true;
  const tool = file.studioToolId ?? inferStudioToolForFile(file.name, file.kind);
  switch (group) {
    case 'microscopy':
      return tool === 'image_editor' || file.kind === 'metadata';
    case 'tables_graphs':
      return tool === 'spreadsheet' || tool === 'graph_studio';
    case 'chem':
      return tool === 'chem_sketch' || file.kind === 'chem';
    case 'docs_slides':
      return tool === 'word_docs' || tool === 'eln_lims' || tool === 'manuscripts' || tool === 'slides_poster';
    case 'creative':
      return tool === 'photo_studio' || tool === 'cad_studio' || tool === 'video_director';
    case 'spectra_code':
      return tool === 'workbench' || tool === 'code_studio';
    default:
      return true;
  }
}

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd} ${hh}:${mi}`;
}

function renderChemSvgDataUri(textContent?: string): string | null {
  if (!textContent) return null;
  try {
    const parsed = JSON.parse(textContent) as Partial<ChemDocument>;
    if (!Array.isArray(parsed.atoms) || parsed.atoms.length === 0) return null;
    const sanitized = sanitizeChemDocument(parsed as ChemDocument);
    const svg = exportChemDocToAcsSvg(sanitized, sanitized.style);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  } catch {
    return null;
  }
}

export const FileManagerView: React.FC<FileManagerViewProps> = ({
  onOpenFileInStudio,
  onOpenCloudSync,
}) => {
  const { t } = useI18n();
  const [files, setFiles] = useState<LabVaultFile[]>(() => listVaultFiles());
  const [folders, setFolders] = useState<string[]>(() => listVaultFolders());
  const [smartFilter, setSmartFilter] = useState<SmartViewFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeGroupFilter>('all');
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortField, setSortField] = useState<SortField>('updatedAt');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [batchMoveTarget, setBatchMoveTarget] = useState<string>('/原始儀器數據');
  const [isDraggingFiles, setIsDraggingFiles] = useState<boolean>(false);

  // New folder inline state
  const [creatingFolder, setCreatingFolder] = useState<boolean>(false);
  const [newFolderDraft, setNewFolderDraft] = useState<string>('');
  const [newProjectMenuOpen, setNewProjectMenuOpen] = useState<boolean>(false);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Inspector state
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [tagDraft, setTagDraft] = useState<string>('');
  const [convertTargetExt, setConvertTargetExt] = useState<string>('');
  const [converting, setConverting] = useState<boolean>(false);

  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const newProjMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void hydrateVaultFromDisk();
    const unsubV = subscribeVault(setFiles);
    const unsubF = subscribeVaultFolders(setFolders);
    return () => {
      unsubV();
      unsubF();
    };
  }, []);

  useEffect(() => {
    if (!newProjectMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (newProjMenuRef.current && !newProjMenuRef.current.contains(e.target as Node)) {
        setNewProjectMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [newProjectMenuOpen]);

  const showNotice = (msg: string) => {
    setNoticeMsg(msg);
    window.setTimeout(() => {
      setNoticeMsg((cur) => (cur === msg ? null : cur));
    }, 3000);
  };

  const selectedFile = useMemo(
    () => files.find((f) => f.id === selectedId) ?? null,
    [files, selectedId]
  );

  // Auto-load full content from disk when inspecting a file
  useEffect(() => {
    if (!selectedFile) return;
    setRenameDraft(selectedFile.name);
    if (selectedFile.textContent === undefined && selectedFile.bytes === undefined && selectedFile.persistedOnDisk) {
      let active = true;
      setPreviewLoading(true);
      void fetchWorkspaceFileContent(selectedFile.id).finally(() => {
        if (active) setPreviewLoading(false);
      });
      return () => {
        active = false;
      };
    }
  }, [selectedFile?.id]);

  // Filtered & sorted list
  const visibleFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const nowMs = Date.now();
    const recentCutoffMs = nowMs - 7 * 24 * 3600 * 1000;

    return files
      .filter((f) => {
        if (activeFolder) {
          const fp = f.folderPath ?? '/';
          if (fp !== activeFolder && !fp.startsWith(`${activeFolder}/`)) return false;
        }
        if (smartFilter === 'starred' && !f.starred) return false;
        if (smartFilter === 'cloud' && !f.cloudMeta) return false;
        if (smartFilter === 'local' && Boolean(f.cloudMeta)) return false;
        if (smartFilter === 'recent') {
          const ts = Date.parse(f.updatedAt ?? f.addedAt);
          if (Number.isFinite(ts) && ts < recentCutoffMs) return false;
        }
        if (!matchesTypeGroup(f, typeFilter)) return false;
        if (q) {
          const inName = f.name.toLowerCase().includes(q);
          const inFolder = (f.folderPath ?? '').toLowerCase().includes(q);
          const inTags = (f.tags ?? []).some((tg) => tg.toLowerCase().includes(q));
          if (!inName && !inFolder && !inTags) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortField === 'name') return a.name.localeCompare(b.name);
        if (sortField === 'sizeBytes') return (b.sizeBytes || 0) - (a.sizeBytes || 0);
        return String(b.updatedAt ?? b.addedAt).localeCompare(String(a.updatedAt ?? a.addedAt));
      });
  }, [files, activeFolder, smartFilter, typeFilter, searchQuery, sortField]);

  // Auto-select first visible file if none selected
  useEffect(() => {
    if (!selectedId && visibleFiles.length > 0) {
      setSelectedId(visibleFiles[0].id);
    } else if (selectedId && !files.some((f) => f.id === selectedId)) {
      setSelectedId(visibleFiles[0]?.id ?? null);
    }
  }, [selectedId, visibleFiles, files]);

  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of files) {
      const fp = f.folderPath ?? '/';
      counts[fp] = (counts[fp] || 0) + 1;
    }
    return counts;
  }, [files]);

  const allFolders = useMemo(
    () => Array.from(new Set([...DEFAULT_WORKSPACE_FOLDERS, ...folders])).sort(),
    [folders]
  );

  const handleUploadFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    const saved = await importBrowserFilesToVault(fileList, 'local-upload', activeFolder ?? undefined);
    if (saved.length > 0) {
      setSelectedId(saved[0].id);
      showNotice(`${saved.length} file(s) persisted to disk`);
    }
  };

  const handleCreateFolder = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = newFolderDraft.trim().replace(/^\/+|\/+$/g, '');
    if (!clean) return;
    const nextPath = activeFolder && activeFolder !== '/' ? `${activeFolder}/${clean}` : `/${clean}`;
    try {
      await createWorkspaceFolder(nextPath);
      setCreatingFolder(false);
      setNewFolderDraft('');
      showNotice(`Created ${nextPath}`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteFolder = async (fp: string) => {
    if (DEFAULT_WORKSPACE_FOLDERS.includes(fp)) return;
    try {
      await deleteWorkspaceFolder(fp);
      if (activeFolder === fp) setActiveFolder(null);
      showNotice(`Deleted ${fp}`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCreateBlankProject = async (
    kind: 'chem' | 'word' | 'markdown' | 'latex' | 'slides' | 'workbook' | 'graph' | 'photo' | 'cad' | 'video' | 'code'
  ) => {
    setNewProjectMenuOpen(false);
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    let name = `Untitled_${stamp}.md`;
    let studioToolId: WorkspaceToolId = 'eln_lims';
    let textContent = '';
    let thumbnailUrl: string | undefined;

    switch (kind) {
      case 'chem': {
        const doc = createInitialChemDocument();
        name = `Structure_${stamp}.lfchem.json`;
        studioToolId = 'chem_sketch';
        textContent = JSON.stringify(doc, null, 2);
        thumbnailUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(exportChemDocToAcsSvg(doc))}`;
        break;
      }
      case 'word':
        name = `Report_${stamp}.lfword.html`;
        studioToolId = 'word_docs';
        textContent = `<h1>Lab Experiment Report (${stamp})</h1><p>Draft created in LabFlow File Manager.</p>`;
        break;
      case 'markdown':
        name = `ELN_Note_${stamp}.md`;
        studioToolId = 'eln_lims';
        textContent = `# Experiment Note (${stamp})\n\n## Objective\n- Record observations and link spectra.\n`;
        break;
      case 'latex':
        name = `Manuscript_${stamp}.tex`;
        studioToolId = 'manuscripts';
        textContent = `\\documentclass[11pt]{article}\n\\begin{document}\n\\section{Introduction}\nDraft manuscript created in LabFlow.\n\\end{document}\n`;
        break;
      case 'slides':
        name = `Deck_${stamp}.lfslides.json`;
        studioToolId = 'slides_poster';
        textContent = JSON.stringify(
          {
            title: `LabFlow Presentation (${stamp})`,
            theme: 'academic-light',
            slides: [
              {
                id: 'slide-1',
                title: 'Research Overview',
                items: [
                  {
                    id: 'obj-1',
                    kind: 'text',
                    x: 40,
                    y: 40,
                    width: 480,
                    height: 60,
                    content: 'LabFlow Research Presentation',
                    fontSize: 22,
                    color: '#0f172a',
                  },
                ],
              },
            ],
          },
          null,
          2
        );
        break;
      case 'workbook':
        name = `Workbook_${stamp}.lfwb.json`;
        studioToolId = 'spreadsheet';
        textContent = JSON.stringify(
          {
            schema: 'labflow.workbook.v1',
            title: `Workbook_${stamp}`,
            sheets: [
              {
                id: 'sheet-1',
                name: 'Sheet1',
                columns: [
                  { key: 'A', label: 'X', role: 'X', unit: 's' },
                  { key: 'B', label: 'Y', role: 'Y', unit: 'a.u.' },
                ],
                rows: [
                  ['0', '0'],
                  ['1', '1.2'],
                  ['2', '2.5'],
                ],
              },
            ],
          },
          null,
          2
        );
        break;
      case 'graph':
        name = `Figure_${stamp}.lfgraph.json`;
        studioToolId = 'graph_studio';
        textContent = JSON.stringify(
          {
            schema: 'labflow.graph.v1',
            title: `Figure ${stamp}`,
            xLabel: 'Potential (V vs. Ag/AgCl)',
            yLabel: 'Current Density (mA cm⁻²)',
            journalPreset: 'acs-single',
            series: [
              {
                id: 's-1',
                label: 'Trial 1',
                color: '#2563eb',
                axis: 'left',
                x: [0, 0.2, 0.4, 0.6, 0.8],
                y: [0.1, 0.42, 0.95, 1.38, 1.85],
              },
            ],
          },
          null,
          2
        );
        break;
      case 'photo':
        name = `Composite_${stamp}.lfpsd.json`;
        studioToolId = 'photo_studio';
        textContent = JSON.stringify({ schema: 'labflow.photo.v1', name: `Composite_${stamp}`, width: 800, height: 600, layers: [] }, null, 2);
        break;
      case 'cad':
        name = `Fixture_${stamp}.lfcad.json`;
        studioToolId = 'cad_studio';
        textContent = JSON.stringify({ schema: 'labflow.cad.v1', name: `Fixture_${stamp}`, nodes: [] }, null, 2);
        break;
      case 'video':
        name = `Timelapse_${stamp}.lfvid.json`;
        studioToolId = 'video_director';
        textContent = JSON.stringify({ schema: 'labflow.video.v1', name: `Timelapse_${stamp}`, tracks: [] }, null, 2);
        break;
      case 'code':
        name = `analysis_${stamp}.py`;
        studioToolId = 'code_studio';
        textContent = `import numpy as np\n\n# LabFlow scientific processing script (${stamp})\nx = np.linspace(0, 10, 50)\ny = np.exp(-0.2 * x) * np.sin(2 * x)\nprint("Peak:", float(np.max(y)))\n`;
        break;
    }

    const targetFolder = activeFolder || getDefaultFolderForTool(studioToolId);
    const saved = await saveFileToWorkspaceDisk({
      name,
      folderPath: targetFolder,
      studioToolId,
      textContent,
      thumbnailUrl,
    });
    setSelectedId(saved.id);
    onOpenFileInStudio(saved);
  };

  const handleRenameSelected = async () => {
    if (!selectedFile) return;
    const next = renameDraft.trim();
    if (!next || next === selectedFile.name) return;
    try {
      await updateWorkspaceFileMeta(selectedFile.id, { name: next });
      showNotice(`Renamed to ${next}`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleMoveSelected = async (nextFolder: string) => {
    if (!selectedFile || nextFolder === (selectedFile.folderPath ?? '/')) return;
    try {
      await updateWorkspaceFileMeta(selectedFile.id, { folderPath: nextFolder });
      showNotice(`Moved to ${nextFolder}`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddTag = async () => {
    if (!selectedFile || !tagDraft.trim()) return;
    const nextTags = Array.from(new Set([...(selectedFile.tags ?? []), tagDraft.trim()]));
    await updateWorkspaceFileMeta(selectedFile.id, { tags: nextTags });
    setTagDraft('');
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    if (!selectedFile) return;
    const nextTags = (selectedFile.tags ?? []).filter((tg) => tg !== tagToRemove);
    await updateWorkspaceFileMeta(selectedFile.id, { tags: nextTags });
  };

  const handleToggleStar = async (file: LabVaultFile) => {
    await updateWorkspaceFileMeta(file.id, { starred: !file.starred });
  };

  const handleDuplicate = async (file: LabVaultFile) => {
    const copy = await duplicateWorkspaceFile(file.id);
    if (copy) {
      setSelectedId(copy.id);
      showNotice(`Created ${copy.name}`);
    }
  };

  const handleDelete = async (file: LabVaultFile) => {
    await deleteWorkspaceFile(file.id);
    setCheckedIds((prev) => {
      const next = new Set(prev);
      next.delete(file.id);
      return next;
    });
    if (selectedId === file.id) setSelectedId(null);
    showNotice(`Deleted ${file.name}`);
  };

  const handleBatchMove = async () => {
    const ids = Array.from(checkedIds);
    for (const id of ids) {
      await updateWorkspaceFileMeta(id, { folderPath: batchMoveTarget });
    }
    setCheckedIds(new Set());
    showNotice(`Moved ${ids.length} file(s) to ${batchMoveTarget}`);
  };

  const handleBatchDelete = async () => {
    const ids = Array.from(checkedIds);
    for (const id of ids) {
      await deleteWorkspaceFile(id);
    }
    setCheckedIds(new Set());
    if (selectedId && ids.includes(selectedId)) setSelectedId(null);
    showNotice(`Deleted ${ids.length} file(s)`);
  };

  const handleDownloadFile = (file: LabVaultFile) => {
    if (file.persistedOnDisk) {
      const a = document.createElement('a');
      a.href = getWorkspaceFileDownloadUrl(file.id);
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }
    const blob = file.bytes
      ? new Blob([file.bytes as unknown as BlobPart])
      : new Blob([file.textContent ?? ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleBatchDownload = () => {
    for (const id of checkedIds) {
      const f = files.find((x) => x.id === id);
      if (f) handleDownloadFile(f);
    }
  };

  const conversionTargets = useMemo(
    () => (selectedFile ? getAvailableConversionTargets(selectedFile.name) : []),
    [selectedFile?.name]
  );

  useEffect(() => {
    if (conversionTargets.length === 0) {
      setConvertTargetExt('');
    } else if (!conversionTargets.some((c) => c.ext === convertTargetExt)) {
      setConvertTargetExt(conversionTargets[0].ext);
    }
  }, [conversionTargets, convertTargetExt]);

  const handleConvertSelected = async () => {
    if (!selectedFile || !convertTargetExt || converting) return;
    setConverting(true);
    try {
      let sourceFile = selectedFile;
      if (sourceFile.textContent === undefined && sourceFile.bytes === undefined) {
        const fetched = await fetchWorkspaceFileContent(sourceFile.id);
        if (fetched) sourceFile = fetched;
      }
      const rawContent =
        sourceFile.bytes && (isHdf5FileName(sourceFile.name) || isOpenZipContainerFileName(sourceFile.name))
          ? sourceFile.bytes
          : (sourceFile.textContent ?? sourceFile.bytes);
      if (rawContent === undefined) {
        throw new Error('Source file content is empty.');
      }
      const converted = convertWorkspaceFileFormat(sourceFile.name, rawContent, convertTargetExt, {
        thumbnailUrl: sourceFile.thumbnailUrl,
      });
      const saved = await saveFileToWorkspaceDisk({
        name: converted.fileName,
        folderPath: sourceFile.folderPath ?? '/',
        textContent: converted.textContent,
        bytes: converted.bytes,
        thumbnailUrl: converted.thumbnailUrl,
        metaSummary: converted.metaSummary,
        tags: sourceFile.tags,
      });
      showNotice(
        t('fileManager.convertSuccess', {
          name: saved.name,
          folder: formatWorkspaceFolderDisplay(saved.folderPath ?? '/', t),
        })
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setConverting(false);
    }
  };

  const hdf5Nodes = useMemo(() => {
    if (!selectedFile?.bytes) return null;
    if (!isHdf5FileName(selectedFile.name) && !isHdf5Bytes(selectedFile.bytes)) return null;
    try {
      const root = decodeHdf5File(selectedFile.bytes);
      return flattenHdf5Tree(root);
    } catch {
      return null;
    }
  }, [selectedFile]);

  const zipEntries = useMemo(() => {
    if (!selectedFile?.bytes) return null;
    if (!isOpenZipContainerFileName(selectedFile.name) && !isZipContainerBytes(selectedFile.bytes)) {
      return null;
    }
    try {
      return inspectOpenContainerZip(selectedFile.bytes);
    } catch {
      return null;
    }
  }, [selectedFile]);

  const selectedChemPreviewUrl = useMemo(() => {
    if (!selectedFile) return null;
    if (selectedFile.thumbnailUrl) return selectedFile.thumbnailUrl;
    if (selectedFile.bytes && isZipContainerBytes(selectedFile.bytes)) {
      const thumb = extractZipPreviewThumbnail(selectedFile.bytes);
      if (thumb) return thumb;
    }
    if (selectedFile.name.toLowerCase().endsWith('.lfchem.json')) {
      return renderChemSvgDataUri(selectedFile.textContent);
    }
    if (selectedFile.ext === 'svg' && selectedFile.textContent?.includes('<svg')) {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(selectedFile.textContent)}`;
    }
    if (
      ['png', 'jpg', 'jpeg', 'webp', 'bmp'].includes(selectedFile.ext) &&
      selectedFile.bytes &&
      selectedFile.bytes.byteLength > 0
    ) {
      const mime = selectedFile.ext === 'jpg' ? 'image/jpeg' : `image/${selectedFile.ext}`;
      let bin = '';
      for (let i = 0; i < selectedFile.bytes.length; i++) {
        bin += String.fromCharCode(selectedFile.bytes[i]);
      }
      return `data:${mime};base64,${btoa(bin)}`;
    }
    return null;
  }, [selectedFile]);

  const cifPreview = useMemo(() => {
    if (!selectedFile?.textContent) return null;
    if (selectedFile.ext !== 'cif' && !selectedFile.name.toLowerCase().endsWith('.cif')) return null;
    try {
      const crystal = parseCifText(selectedFile.textContent, selectedFile.name);
      const geom = buildCrystalCartesianAtoms(crystal, [1, 1, 1]);
      return { crystal, geom };
    } catch {
      return null;
    }
  }, [selectedFile]);

  const previewLines = useMemo(() => {
    if (!selectedFile?.textContent) return null;
    return selectedFile.textContent.split(/\r?\n/).slice(0, 40).join('\n');
  }, [selectedFile?.textContent]);

  const totalBytes = useMemo(
    () => files.reduce((acc, f) => acc + (f.sizeBytes || 0), 0),
    [files]
  );

  const breadcrumbSegments = useMemo(() => {
    if (!activeFolder || activeFolder === '/') return [];
    const parts = activeFolder.slice(1).split('/');
    return parts.map((part, idx) => ({
      label: idx === 0 && parts.length === 1 ? formatWorkspaceFolderDisplay(activeFolder, t).replace(/^\//, '') : part,
      path: `/${parts.slice(0, idx + 1).join('/')}`,
    }));
  }, [activeFolder, t]);

  return (
    <section
      data-testid="file-manager-view"
      className="flex h-[calc(100vh-84px)] min-h-[640px] flex-col border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Top Bar Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/90 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {t('fileManager.title')}
            </h1>
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {files.length} files · {formatFileSize(totalBytes)} · data/workspace/
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t('fileManager.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {noticeMsg && (
            <span
              data-testid="fm-notice-banner"
              className="font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
            >
              ✓ {noticeMsg}
            </span>
          )}
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleUploadFiles(e.target.files);
              e.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            data-testid="fm-upload-btn"
            onClick={() => uploadInputRef.current?.click()}
            className="bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap dark:bg-cyan-600 dark:hover:bg-cyan-500"
          >
            {t('fileManager.uploadBtn')}
          </button>
          <button
            type="button"
            data-testid="fm-new-folder-btn"
            onClick={() => setCreatingFolder((v) => !v)}
            className="border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {t('fileManager.newFolderBtn')}
          </button>

          <div className="relative" ref={newProjMenuRef}>
            <button
              type="button"
              data-testid="fm-new-project-btn"
              onClick={() => setNewProjectMenuOpen((o) => !o)}
              className="border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {t('fileManager.newProjectBtn')}
            </button>
            {newProjectMenuOpen && (
              <div
                data-testid="fm-new-project-menu"
                className="absolute right-0 z-50 mt-1 w-64 border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900"
              >
                {(
                  [
                    ['chem', 'fileManager.newProjects.chem'],
                    ['word', 'fileManager.newProjects.word'],
                    ['markdown', 'fileManager.newProjects.markdown'],
                    ['latex', 'fileManager.newProjects.latex'],
                    ['slides', 'fileManager.newProjects.slides'],
                    ['workbook', 'fileManager.newProjects.workbook'],
                    ['graph', 'fileManager.newProjects.graph'],
                    ['photo', 'fileManager.newProjects.photo'],
                    ['cad', 'fileManager.newProjects.cad'],
                    ['video', 'fileManager.newProjects.video'],
                    ['code', 'fileManager.newProjects.code'],
                  ] as const
                ).map(([kind, labelKey]) => (
                  <button
                    key={kind}
                    type="button"
                    data-testid={`fm-new-proj-${kind}`}
                    onClick={() => void handleCreateBlankProject(kind)}
                    className="block w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {t(labelKey)}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="fm-cloud-sync-btn"
            onClick={onOpenCloudSync}
            className="border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            ☁ {t('fileManager.cloudSyncBtn')}
          </button>
        </div>
      </div>

      {/* Main 3-Pane Body */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[236px_minmax(0,1fr)_316px]">
        {/* LEFT PANE: Smart Views + Type Filters + Physical Folder Tree */}
        <aside
          data-testid="fm-sidebar"
          className="flex flex-col gap-4 overflow-y-auto border-b border-slate-200 bg-slate-50/60 p-3 lg:border-r lg:border-b-0 dark:border-slate-800 dark:bg-slate-950/60"
        >
          {/* Smart Views */}
          <div>
            <div className="mb-1.5 px-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t('fileManager.smartSection')}
            </div>
            <div className="space-y-0.5">
              {(
                [
                  { id: 'all', label: t('fileManager.smartAll'), count: files.length },
                  { id: 'recent', label: t('fileManager.smartRecent'), count: files.length },
                  { id: 'starred', label: `★ ${t('fileManager.smartStarred')}`, count: files.filter((f) => f.starred).length },
                  { id: 'cloud', label: `☁ ${t('fileManager.smartCloud')}`, count: files.filter((f) => Boolean(f.cloudMeta)).length },
                  { id: 'local', label: t('fileManager.smartLocal'), count: files.filter((f) => !f.cloudMeta).length },
                ] as { id: SmartViewFilter; label: string; count: number }[]
              ).map((item) => {
                const active = smartFilter === item.id && activeFolder === null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`fm-smart-${item.id}`}
                    onClick={() => {
                      setSmartFilter(item.id);
                      setActiveFolder(null);
                    }}
                    className={`flex w-full items-center justify-between px-2 py-1.5 text-xs transition-colors ${
                      active
                        ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-cyan-950/50 dark:text-cyan-300'
                        : 'text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-400">{item.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Type Group Filter */}
          <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="mb-1.5 px-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t('fileManager.typesSection')}
            </div>
            <div className="space-y-0.5">
              {(
                [
                  { id: 'all', label: t('fileManager.typeAll') },
                  { id: 'microscopy', label: t('fileManager.typeMicroscopy') },
                  { id: 'tables_graphs', label: t('fileManager.typeTablesGraphs') },
                  { id: 'chem', label: t('fileManager.typeChem') },
                  { id: 'docs_slides', label: t('fileManager.typeDocsSlides') },
                  { id: 'creative', label: t('fileManager.typeCreative') },
                  { id: 'spectra_code', label: t('fileManager.typeSpectraCode') },
                ] as { id: TypeGroupFilter; label: string }[]
              ).map((tg) => (
                <button
                  key={tg.id}
                  type="button"
                  data-testid={`fm-type-${tg.id}`}
                  onClick={() => setTypeFilter(tg.id)}
                  className={`flex w-full items-center justify-between px-2 py-1 text-left text-xs transition-colors ${
                    typeFilter === tg.id
                      ? 'bg-slate-900 font-medium text-white dark:bg-slate-700'
                      : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate">{tg.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Physical Folder Tree */}
          <div className="border-t border-slate-200 pt-3 dark:border-slate-800" data-testid="fm-folder-tree">
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t('fileManager.foldersSection')}
              </span>
              <button
                type="button"
                onClick={() => setCreatingFolder((v) => !v)}
                className="text-[11px] font-medium text-blue-600 hover:underline dark:text-cyan-400"
              >
                +
              </button>
            </div>

            {creatingFolder && (
              <form onSubmit={handleCreateFolder} className="mb-2 space-y-1.5 border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                <input
                  type="text"
                  data-testid="fm-new-folder-input"
                  value={newFolderDraft}
                  onChange={(e) => setNewFolderDraft(e.target.value)}
                  placeholder={t('fileManager.newFolderPlaceholder')}
                  className="w-full border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  autoFocus
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingFolder(false);
                      setNewFolderDraft('');
                    }}
                    className="px-2 py-0.5 text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  >
                    {t('fileManager.cancelBtn')}
                  </button>
                  <button
                    type="submit"
                    data-testid="fm-new-folder-confirm"
                    className="bg-blue-600 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-blue-700"
                  >
                    {t('fileManager.createFolderConfirm')}
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-0.5">
              {allFolders.map((fp) => {
                const depth = fp.split('/').filter(Boolean).length - 1;
                const isDefault = DEFAULT_WORKSPACE_FOLDERS.includes(fp);
                const count = folderCounts[fp] || 0;
                const isActive = activeFolder === fp;
                return (
                  <div
                    key={fp}
                    className={`group flex items-center justify-between pr-1 text-xs transition-colors ${
                      isActive
                        ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-cyan-950/50 dark:text-cyan-300'
                        : 'text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                    style={{ paddingLeft: `${8 + depth * 12}px` }}
                  >
                    <button
                      type="button"
                      data-testid={`fm-folder-${fp}`}
                      onClick={() => {
                        setActiveFolder(fp);
                        setSmartFilter('all');
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left"
                    >
                      <span className="text-[11px] text-amber-600 dark:text-amber-400" aria-hidden="true">
                        ▸
                      </span>
                      <span className="truncate">
                        {depth === 0
                          ? formatWorkspaceFolderDisplay(fp, t).replace(/^\//, '')
                          : fp.split('/').pop()}
                      </span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">{count}</span>
                      {!isDefault && (
                        <button
                          type="button"
                          aria-label={`${t('fileManager.deleteFolderConfirm')} ${fp}`}
                          onClick={() => void handleDeleteFolder(fp)}
                          className="hidden px-1 text-slate-400 hover:text-rose-600 group-hover:inline"
                        >
                          &times;
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* CENTER PANE: Breadcrumbs, Controls, Batch Bar, File List / Card Grid */}
        <div
          data-testid="fm-main-pane"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFiles(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setIsDraggingFiles(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFiles(false);
            if (e.dataTransfer.files?.length) {
              void handleUploadFiles(e.dataTransfer.files);
            }
          }}
          className="relative flex min-w-0 flex-col overflow-hidden bg-white dark:bg-slate-900"
        >
          {/* Breadcrumbs + Search + Sort + View Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
            <nav aria-label="Breadcrumb" data-testid="fm-breadcrumbs" className="flex items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => setActiveFolder(null)}
                className={`hover:underline ${
                  activeFolder === null
                    ? 'font-semibold text-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {t('fileManager.rootBreadcrumb')}
              </button>
              {breadcrumbSegments.map((seg) => (
                <React.Fragment key={seg.path}>
                  <span className="text-slate-400">/</span>
                  <button
                    type="button"
                    onClick={() => setActiveFolder(seg.path)}
                    className="font-semibold text-slate-900 hover:underline dark:text-slate-100"
                  >
                    {seg.label}
                  </button>
                </React.Fragment>
              ))}
            </nav>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                data-testid="fm-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('fileManager.searchPlaceholder')}
                className="w-48 border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <select
                aria-label="Sort files"
                data-testid="fm-sort-select"
                value={sortField}
                onChange={(e) => setSortField(e.target.value as SortField)}
                className="border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="updatedAt">{t('fileManager.sortUpdated')}</option>
                <option value="name">{t('fileManager.sortName')}</option>
                <option value="sizeBytes">{t('fileManager.sortSize')}</option>
              </select>

              <div className="inline-flex border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                <button
                  type="button"
                  data-testid="fm-view-list"
                  aria-pressed={viewMode === 'list'}
                  onClick={() => setViewMode('list')}
                  className={`px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                    viewMode === 'list'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t('fileManager.viewList')}
                </button>
                <button
                  type="button"
                  data-testid="fm-view-grid"
                  aria-pressed={viewMode === 'grid'}
                  onClick={() => setViewMode('grid')}
                  className={`px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                    viewMode === 'grid'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t('fileManager.viewGrid')}
                </button>
              </div>
            </div>
          </div>

          {/* Batch Selection Bar */}
          {checkedIds.size > 0 && (
            <div
              data-testid="fm-batch-bar"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50/80 px-4 py-1.5 text-xs dark:border-cyan-900 dark:bg-cyan-950/40"
            >
              <span className="font-semibold text-blue-900 dark:text-cyan-200">
                {t('fileManager.selectedCount', { count: checkedIds.size })}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t('fileManager.batchMove')}
                  value={batchMoveTarget}
                  onChange={(e) => setBatchMoveTarget(e.target.value)}
                  className="border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {allFolders.map((fp) => (
                    <option key={fp} value={fp}>
                      {formatWorkspaceFolderDisplay(fp, t)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleBatchMove()}
                  className="border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {t('fileManager.batchMove')}
                </button>
                <button
                  type="button"
                  onClick={handleBatchDownload}
                  className="border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {t('fileManager.batchDownload')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleBatchDelete()}
                  className="border border-rose-300 bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                >
                  {t('fileManager.batchDelete')}
                </button>
                <button
                  type="button"
                  onClick={() => setCheckedIds(new Set())}
                  className="text-xs text-slate-500 hover:underline dark:text-slate-400"
                >
                  {t('fileManager.clearSelection')}
                </button>
              </div>
            </div>
          )}

          {/* File Listing Area */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {visibleFiles.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                <div className="mb-2 text-2xl text-slate-300 dark:text-slate-700">▤</div>
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  {t('fileManager.emptyTitle')}
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  {t('fileManager.emptyHint')}
                </p>
                <button
                  type="button"
                  onClick={() => uploadInputRef.current?.click()}
                  className="mt-4 bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  {t('fileManager.uploadBtn')}
                </button>
              </div>
            ) : viewMode === 'list' ? (
              <table className="w-full border-collapse text-left text-xs" data-testid="fm-list-table">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <tr>
                    <th className="w-8 px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label="Select all"
                        checked={checkedIds.size > 0 && checkedIds.size === visibleFiles.length}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setCheckedIds(new Set(visibleFiles.map((f) => f.id)));
                          } else {
                            setCheckedIds(new Set());
                          }
                        }}
                      />
                    </th>
                    <th className="px-2 py-2">{t('fileManager.colName')}</th>
                    <th className="px-2 py-2">{t('fileManager.colFolder')}</th>
                    <th className="px-2 py-2 text-center">{t('fileManager.colVersion')}</th>
                    <th className="px-2 py-2 text-right">{t('fileManager.colSize')}</th>
                    <th className="px-2 py-2">{t('fileManager.colUpdated')}</th>
                    <th className="px-2 py-2">{t('fileManager.colStudio')}</th>
                    <th className="px-3 py-2 text-right">{t('fileManager.colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {visibleFiles.map((file) => {
                    const isSelected = file.id === selectedId;
                    const tag = getKindColorTag(file);
                    const targetTool = file.studioToolId ?? inferStudioToolForFile(file.name, file.kind);
                    const studioLabel = t(STUDIO_SHORT_KEY[targetTool]);
                    return (
                      <tr
                        key={file.id}
                        data-testid={`fm-file-row-${file.name}`}
                        onClick={() => setSelectedId(file.id)}
                        onDoubleClick={() => onOpenFileInStudio(file)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50/80 dark:bg-cyan-950/35'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <td
                          className="px-3 py-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select ${file.name}`}
                            checked={checkedIds.has(file.id)}
                            onChange={(e) => {
                              setCheckedIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(file.id);
                                else next.delete(file.id);
                                return next;
                              });
                            }}
                          />
                        </td>
                        <td className="max-w-[230px] px-2 py-2">
                          <div className="flex items-center gap-2">
                            <span className={`shrink-0 border px-1 py-0.5 font-mono text-[10px] font-semibold ${tag.cls}`}>
                              {tag.label}
                            </span>
                            <span className="truncate font-medium text-slate-900 dark:text-slate-100" title={file.name}>
                              {file.name}
                            </span>
                            {file.starred && (
                              <span className="text-amber-500" aria-label="Starred">
                                ★
                              </span>
                            )}
                            {file.cloudMeta && (
                              <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                                ☁ {file.cloudMeta.provider === 'google_drive' ? 'GDrive' : 'OneDrive'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-slate-500 dark:text-slate-400">
                          <span className="block max-w-[130px] truncate" title={file.folderPath}>
                            {formatWorkspaceFolderDisplay(file.folderPath ?? '/', t)}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-center font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                          v{file.version ?? 1}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                          {formatFileSize(file.sizeBytes || 0)}
                        </td>
                        <td className="px-2 py-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatShortDate(file.updatedAt ?? file.addedAt)}
                        </td>
                        <td className="px-2 py-2 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {studioLabel}
                        </td>
                        <td
                          className="px-3 py-2 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenFileInStudio(file)}
                            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-blue-600 hover:text-white hover:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-cyan-600"
                          >
                            {t('fileManager.openBtn')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div
                data-testid="fm-card-grid"
                className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3"
              >
                {visibleFiles.map((file) => {
                  const isSelected = file.id === selectedId;
                  const tag = getKindColorTag(file);
                  const targetTool = file.studioToolId ?? inferStudioToolForFile(file.name, file.kind);
                  const studioLabel = t(STUDIO_SHORT_KEY[targetTool]);
                  const cardThumb =
                    file.thumbnailUrl ??
                    (file.name.toLowerCase().endsWith('.lfchem.json') ? renderChemSvgDataUri(file.textContent) : null);

                  return (
                    <article
                      key={file.id}
                      data-testid={`fm-card-${file.name}`}
                      onClick={() => setSelectedId(file.id)}
                      onDoubleClick={() => onOpenFileInStudio(file)}
                      className={`flex cursor-pointer flex-col border transition-colors ${
                        isSelected
                          ? 'border-blue-600 bg-blue-50/40 dark:border-cyan-400 dark:bg-cyan-950/30'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                      }`}
                    >
                      {/* Thumbnail Stage */}
                      <div className="relative flex h-28 items-center justify-center overflow-hidden border-b border-slate-100 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
                        {cardThumb ? (
                          <img
                            src={cardThumb}
                            alt={file.name}
                            referrerPolicy="no-referrer"
                            className="max-h-full max-w-full object-contain"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-center">
                            <span className={`border px-2 py-0.5 font-mono text-xs font-semibold ${tag.cls}`}>
                              {tag.label}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              .{file.ext || 'file'}
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          aria-label={t('fileManager.starToggle')}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleStar(file);
                          }}
                          className={`absolute top-1.5 right-1.5 px-1 text-sm ${
                            file.starred ? 'text-amber-500' : 'text-slate-300 hover:text-amber-400'
                          }`}
                        >
                          ★
                        </button>
                      </div>

                      {/* Card Metadata */}
                      <div className="flex flex-1 flex-col justify-between p-2.5">
                        <div>
                          <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100" title={file.name}>
                            {file.name}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            <span>v{file.version ?? 1}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatFileSize(file.sizeBytes || 0)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate font-sans">{studioLabel}</span>
                          </div>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 dark:border-slate-800">
                          <span className="truncate text-[10px] text-slate-400">
                            {formatWorkspaceFolderDisplay(file.folderPath ?? '/', t)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenFileInStudio(file);
                            }}
                            className="text-[11px] font-semibold text-blue-600 hover:underline dark:text-cyan-400"
                          >
                            {t('fileManager.openBtn')} →
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Drag-and-Drop Overlay */}
          {isDraggingFiles && (
            <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center border-2 border-dashed border-blue-500 bg-blue-50/90 dark:border-cyan-400 dark:bg-slate-900/90">
              <p className="text-sm font-semibold text-blue-700 dark:text-cyan-300">
                {t('fileManager.dropOverlay', {
                  folder: formatWorkspaceFolderDisplay(activeFolder ?? '/', t),
                })}
              </p>
            </div>
          )}
        </div>

        {/* RIGHT PANE: Live Preview & Inspector */}
        <aside
          data-testid="fm-inspector"
          className="flex flex-col overflow-y-auto border-t border-slate-200 bg-slate-50/60 p-3.5 lg:border-t-0 lg:border-l dark:border-slate-800 dark:bg-slate-950/60"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {t('fileManager.inspectorTitle')}
            </h2>
            {selectedFile && (
              <button
                type="button"
                data-testid="fm-star-btn"
                aria-label={t('fileManager.starToggle')}
                onClick={() => void handleToggleStar(selectedFile)}
                className={`text-sm ${
                  selectedFile.starred ? 'text-amber-500' : 'text-slate-400 hover:text-amber-500'
                }`}
              >
                {selectedFile.starred ? '★' : '☆'}
              </button>
            )}
          </div>

          {!selectedFile ? (
            <p className="mt-6 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {t('fileManager.inspectorEmpty')}
            </p>
          ) : (
            <div className="flex flex-1 flex-col gap-3">
              {/* Preview Surface */}
              <div
                data-testid="fm-preview-box"
                className="flex max-h-56 min-h-[120px] flex-col items-center justify-center overflow-auto border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900"
              >
                {previewLoading ? (
                  <span className="text-xs text-slate-400">{t('fileManager.previewLoading')}</span>
                ) : hdf5Nodes ? (
                  <div
                    data-testid="fm-hdf5-tree"
                    className="h-full max-h-52 w-full overflow-auto text-left font-mono text-[10px]"
                  >
                    <div className="mb-1 flex items-center justify-between border-b border-indigo-200 pb-1 text-[10px] font-semibold text-indigo-700 dark:border-indigo-800 dark:text-indigo-300">
                      <span>{t('fileManager.hdf5TreeTitle')}</span>
                      <span>HDF5 · 0x89</span>
                    </div>
                    <ul className="space-y-0.5">
                      {hdf5Nodes.map((node) => (
                        <li
                          key={node.path}
                          style={{ paddingLeft: `${node.depth * 10}px` }}
                          className="leading-snug text-slate-700 dark:text-slate-300"
                        >
                          {node.kind === 'group' ? (
                            <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                              ▸ {node.name}
                              {node.attributes?.sheetKind ? ` (${node.attributes.sheetKind})` : ''}
                            </span>
                          ) : (
                            <div className="flex flex-col">
                              <span className="text-slate-800 dark:text-slate-200">
                                ▪ {node.name}{' '}
                                <span className="text-[9px] text-emerald-700 dark:text-emerald-400">
                                  {node.dtype}[{(node.shape ?? []).join('×')}]
                                </span>
                              </span>
                              {node.preview && (
                                <span className="truncate pl-2 text-[9px] text-slate-500 dark:text-slate-400">
                                  {node.preview}
                                </span>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : zipEntries ? (
                  <div className="flex w-full flex-col gap-2">
                    {selectedChemPreviewUrl && (
                      <div className="flex justify-center border-b border-slate-100 pb-1.5 dark:border-slate-800">
                        <img
                          src={selectedChemPreviewUrl}
                          alt={selectedFile.name}
                          referrerPolicy="no-referrer"
                          data-testid="fm-preview-img"
                          className="max-h-28 max-w-full object-contain"
                        />
                      </div>
                    )}
                    <div
                      data-testid="fm-zip-contents"
                      className="max-h-28 w-full overflow-auto text-left font-mono text-[10px]"
                    >
                      <div className="mb-1 flex items-center justify-between text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <span>{t('fileManager.zipContentsTitle')}</span>
                        <span>{zipEntries.length} items</span>
                      </div>
                      <ul className="space-y-0.5">
                        {zipEntries.map((entry) => (
                          <li
                            key={entry.path}
                            className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300"
                          >
                            <span className="truncate">📄 {entry.path}</span>
                            <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                              {formatFileSize(entry.sizeBytes)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ) : cifPreview ? (
                  <div
                    data-testid="fm-cif-preview"
                    className="h-full max-h-52 w-full overflow-auto text-left text-[11px]"
                  >
                    <div className="mb-1.5 flex items-center justify-between border-b border-indigo-200 pb-1 font-semibold text-indigo-700 dark:border-indigo-800 dark:text-indigo-300">
                      <span>{t('fileManager.cifPreviewTitle')}</span>
                      <span className="font-mono text-[10px]">{cifPreview.crystal.spaceGroup}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px] tabular-nums text-slate-700 dark:text-slate-300">
                      <div>
                        <span className="text-slate-500">Formula: </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {cifPreview.crystal.formula}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Sites: </span>
                        <span>{cifPreview.geom.unitCellAtomsCount}</span>
                      </div>
                      <div>a = {cifPreview.crystal.a.toFixed(4)} Å</div>
                      <div>α = {cifPreview.crystal.alpha.toFixed(2)}°</div>
                      <div>b = {cifPreview.crystal.b.toFixed(4)} Å</div>
                      <div>β = {cifPreview.crystal.beta.toFixed(2)}°</div>
                      <div>c = {cifPreview.crystal.c.toFixed(4)} Å</div>
                      <div>γ = {cifPreview.crystal.gamma.toFixed(2)}°</div>
                      <div>V = {cifPreview.geom.unitCellVolumeA3.toFixed(2)} Å³</div>
                      <div>ρ = {cifPreview.geom.theoreticalDensityGcm3.toFixed(3)} g/cm³</div>
                    </div>
                  </div>
                ) : selectedChemPreviewUrl ? (
                  <img
                    src={selectedChemPreviewUrl}
                    alt={selectedFile.name}
                    referrerPolicy="no-referrer"
                    data-testid="fm-preview-img"
                    className="max-h-48 max-w-full object-contain"
                  />
                ) : previewLines !== null ? (
                  <pre
                    data-testid="fm-preview-text"
                    className="h-full max-h-48 w-full overflow-auto font-mono text-[10px] leading-relaxed whitespace-pre-wrap break-all text-slate-700 dark:text-slate-300"
                  >
                    {previewLines}
                  </pre>
                ) : (
                  <span className="px-3 text-center text-xs text-slate-500 dark:text-slate-400">
                    {t('fileManager.previewBinary', { size: formatFileSize(selectedFile.sizeBytes || 0) })}
                  </span>
                )}
              </div>

              {/* Primary CTA: Open in Studio */}
              <button
                type="button"
                data-testid="fm-open-in-studio-btn"
                onClick={() => onOpenFileInStudio(selectedFile)}
                className="w-full bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-cyan-600 dark:hover:bg-cyan-500"
              >
                {t('fileManager.openInStudioBtn')} (
                {t(STUDIO_SHORT_KEY[selectedFile.studioToolId ?? inferStudioToolForFile(selectedFile.name, selectedFile.kind)])})
              </button>

              {/* v16.1 One-Click Format Converter (HDF5 / Open ZIP / JSON / Native) */}
              {conversionTargets.length > 0 && (
                <div
                  data-testid="fm-format-converter"
                  className="border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    <span>🔄 {t('fileManager.convertTitle')}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      data-testid="fm-convert-target-select"
                      aria-label={t('fileManager.convertTitle')}
                      value={convertTargetExt}
                      onChange={(e) => setConvertTargetExt(e.target.value)}
                      className="min-w-0 flex-1 border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      {conversionTargets.map((opt) => (
                        <option key={opt.ext} value={opt.ext}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      data-testid="fm-convert-submit-btn"
                      disabled={converting || !convertTargetExt}
                      onClick={() => void handleConvertSelected()}
                      className="shrink-0 border border-indigo-600 bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:border-cyan-600 dark:bg-cyan-600 dark:hover:bg-cyan-500"
                    >
                      {converting ? t('fileManager.convertingBtn') : t('fileManager.convertBtn')}
                    </button>
                  </div>
                </div>
              )}

              {/* Secondary Quick Actions */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="fm-download-btn"
                  onClick={() => handleDownloadFile(selectedFile)}
                  className="border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {t('fileManager.downloadBtn')}
                </button>
                <button
                  type="button"
                  data-testid="fm-duplicate-btn"
                  onClick={() => void handleDuplicate(selectedFile)}
                  className="border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {t('fileManager.duplicateBtn')}
                </button>
                <button
                  type="button"
                  onClick={onOpenCloudSync}
                  className="border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  ☁ {t('fileManager.pushCloudBtn')}
                </button>
                <button
                  type="button"
                  data-testid="fm-delete-btn"
                  onClick={() => void handleDelete(selectedFile)}
                  className="border border-rose-300 bg-rose-50 px-2 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  {t('fileManager.deleteBtn')}
                </button>
              </div>

              {/* Editable Metadata */}
              <div className="space-y-2.5 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                {/* Inline Rename */}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {t('fileManager.fieldRename')}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      data-testid="fm-rename-input"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleRenameSelected();
                      }}
                      className="min-w-0 flex-1 border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      data-testid="fm-rename-save"
                      onClick={() => void handleRenameSelected()}
                      className="border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {t('fileManager.renameSaveBtn')}
                    </button>
                  </div>
                </div>

                {/* Move Folder */}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {t('fileManager.fieldFolder')}
                  </label>
                  <select
                    data-testid="fm-move-folder-select"
                    value={selectedFile.folderPath ?? '/'}
                    onChange={(e) => void handleMoveSelected(e.target.value)}
                    className="w-full border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {allFolders.map((fp) => (
                      <option key={fp} value={fp}>
                        {formatWorkspaceFolderDisplay(fp, t)} ({fp})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tags */}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {t('fileManager.fieldTags')}
                  </label>
                  <div className="mb-1.5 flex flex-wrap gap-1.5">
                    {(selectedFile.tags ?? []).map((tg) => (
                      <span
                        key={tg}
                        className="inline-flex items-center gap-1 border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        {tg}
                        <button
                          type="button"
                          onClick={() => void handleRemoveTag(tg)}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          &times;
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      data-testid="fm-tag-input"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleAddTag();
                        }
                      }}
                      placeholder={t('fileManager.tagPlaceholder')}
                      className="min-w-0 flex-1 border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddTag()}
                      className="border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {t('fileManager.addTagBtn')}
                    </button>
                  </div>
                </div>

                {/* Technical Readout */}
                <dl className="grid grid-cols-2 gap-x-2 gap-y-1.5 border-t border-slate-200 pt-2.5 text-[11px] dark:border-slate-800">
                  <dt className="text-slate-500 dark:text-slate-400">{t('fileManager.fieldVersion')}</dt>
                  <dd className="text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    v{selectedFile.version ?? 1} · {selectedFile.persistedOnDisk ? t('fileManager.diskPersistedLabel') : 'RAM'}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">{t('fileManager.fieldSize')}</dt>
                  <dd className="text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatFileSize(selectedFile.sizeBytes || 0)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">{t('fileManager.fieldUpdated')}</dt>
                  <dd className="text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatShortDate(selectedFile.updatedAt ?? selectedFile.addedAt)}
                  </dd>
                  {selectedFile.sha256 && (
                    <>
                      <dt className="text-slate-500 dark:text-slate-400">{t('fileManager.fieldSha')}</dt>
                      <dd
                        className="truncate text-right font-mono text-[10px] text-slate-600 dark:text-slate-400"
                        title={selectedFile.sha256}
                      >
                        {selectedFile.sha256.slice(0, 14)}…
                      </dd>
                    </>
                  )}
                </dl>
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
};
