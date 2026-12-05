// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { unpackVaultFileForStudio } from '../engines/fileFormatConverter';
import {
  BloodlineState,
  DriveVfsFile,
  SystemRole,
} from '../engines/corePlatformEngine';
import { WorkspaceToolId } from '../engines/homeLayoutEngine';
import {
  applyDomainPack,
  DomainPackId,
  getEnabledAppsGrouped,
  loadEnabledApps,
  toggleAppEnabled,
} from '../engines/appRegistryEngine';
import { ChartSeries } from './ScientificCanvas';
import type { GraphDispatchPayload } from '../engines/graphStudioEngine';
import {
  CanvasSlidePage,
  convertMarkdownToSlides,
} from '../engines/authoringStudioEngine';
import {
  loadCustomPipelines,
  PipelineDefinition,
  WorkbookImportPayload,
} from '../engines/pipelineRegistryEngine';
import type { LabVaultFile } from '../engines/labFileVault';
import { useI18n } from '../i18n/I18nContext';
import type { TranslationKey } from '../i18n/i18nEngine';
import { AppStoreModal } from './AppStoreModal';

// Static studio imports guarantee a single shared React runtime instance across
// all MDI sub-windows (preventing Vite ?v= dep-hash split when HMR is disabled).
// Unopened studios are never mounted in the React tree until launched.
import { WorkbenchView } from './WorkbenchView';
import { SpreadsheetView } from './SpreadsheetView';
import { GraphStudioWindow } from './GraphStudioWindow';
import { ElnLimsView } from './ElnLimsView';
import { WordDocsWindow } from './WordDocsWindow';
import { ManuscriptsView } from './ManuscriptsView';
import { SlidesPosterWindow } from './SlidesPosterWindow';
import { StarMapView } from './StarMapView';
import { AdvisorCloudConsoleView } from './AdvisorCloudConsoleView';
import {
  ChemDrawWindow,
  CodeStudioWindow,
  ImageEditorWindow,
} from './SubWindowTools';
import { PhotoStudioWindow } from './PhotoStudioWindow';
import { CadStudioWindow } from './CadStudioWindow';
import { VideoDirectorWindow } from './VideoDirectorWindow';

export interface ExternalWorkbenchPlotPayload {
  id: string;
  title: string;
  xLabel: string;
  yLabel: string;
  mode: 'replace' | 'overlay';
  series: ChartSeries;
  nonce: number;
}

export type MdiLayoutMode = 'tabbed' | 'tile-split' | 'cascade';

export interface MdiSubWindow {
  /** Unique window instance ID (e.g. 'spreadsheet', 'spreadsheet-2', 'chem_sketch') */
  id: string;
  /** Underlying tool type */
  toolId: WorkspaceToolId;
  /** 1-based instance counter for disambiguated tab/window titles (#2, #3...) */
  instanceNumber: number;
  /** Optional initial workbook preset for spreadsheet windows */
  initialPreset?: 'demo' | 'blank';
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
}

export const WORKSPACE_TOOL_META: Record<WorkspaceToolId, { title: string; shortLabel: string }> = {
  workbench: { title: 'Analysis Pipelines (Domain & Batch)', shortLabel: 'Pipelines' },
  spreadsheet: { title: 'Workbook Studio (Scientific / Formula / Statistical)', shortLabel: 'Workbook' },
  graph_studio: { title: 'Graph Studio (Publication Plots)', shortLabel: 'Graph' },
  eln_lims: { title: 'Markdown Notes & ELN', shortLabel: 'Notes' },
  word_docs: { title: 'Document Studio (A4 WYSIWYG)', shortLabel: 'Docs' },
  manuscripts: { title: 'LaTeX Studio', shortLabel: 'LaTeX' },
  slides_poster: { title: 'Slides, Poster & Figure Composer', shortLabel: 'Slides' },
  starmap: { title: 'Knowledge Star Map', shortLabel: 'Stars' },
  code_studio: { title: 'Python / NumPy Code Studio', shortLabel: 'Code' },
  chem_sketch: { title: 'Molecular Sketcher (2D/3D)', shortLabel: 'Molecular' },
  image_editor: { title: 'Microscopy & Image Editor', shortLabel: 'Image' },
  photo_studio: { title: 'Photo Studio (Multi-Layer)', shortLabel: 'Photo' },
  cad_studio: { title: 'CAD Studio (2D/3D Parametric)', shortLabel: 'CAD' },
  video_director: { title: 'Video Director (Multi-Track NLE)', shortLabel: 'Video' },
  console: { title: 'PI & Cloud Hub Console', shortLabel: 'Console' },
};

const TOOL_I18N_KEYS: Record<
  WorkspaceToolId,
  { titleKey: TranslationKey; shortKey: TranslationKey }
> = {
  workbench: { titleKey: 'mdi.tools.workbench.title', shortKey: 'mdi.tools.workbench.shortLabel' },
  spreadsheet: { titleKey: 'mdi.tools.spreadsheet.title', shortKey: 'mdi.tools.spreadsheet.shortLabel' },
  graph_studio: { titleKey: 'mdi.tools.graph_studio.title', shortKey: 'mdi.tools.graph_studio.shortLabel' },
  eln_lims: { titleKey: 'mdi.tools.eln_lims.title', shortKey: 'mdi.tools.eln_lims.shortLabel' },
  word_docs: { titleKey: 'mdi.tools.word_docs.title', shortKey: 'mdi.tools.word_docs.shortLabel' },
  manuscripts: { titleKey: 'mdi.tools.manuscripts.title', shortKey: 'mdi.tools.manuscripts.shortLabel' },
  slides_poster: {
    titleKey: 'mdi.tools.slides_poster.title',
    shortKey: 'mdi.tools.slides_poster.shortLabel',
  },
  starmap: { titleKey: 'mdi.tools.starmap.title', shortKey: 'mdi.tools.starmap.shortLabel' },
  code_studio: { titleKey: 'mdi.tools.code_studio.title', shortKey: 'mdi.tools.code_studio.shortLabel' },
  chem_sketch: { titleKey: 'mdi.tools.chem_sketch.title', shortKey: 'mdi.tools.chem_sketch.shortLabel' },
  image_editor: { titleKey: 'mdi.tools.image_editor.title', shortKey: 'mdi.tools.image_editor.shortLabel' },
  photo_studio: { titleKey: 'mdi.tools.photo_studio.title', shortKey: 'mdi.tools.photo_studio.shortLabel' },
  cad_studio: { titleKey: 'mdi.tools.cad_studio.title', shortKey: 'mdi.tools.cad_studio.shortLabel' },
  video_director: {
    titleKey: 'mdi.tools.video_director.title',
    shortKey: 'mdi.tools.video_director.shortLabel',
  },
  console: { titleKey: 'mdi.tools.console.title', shortKey: 'mdi.tools.console.shortLabel' },
};

interface MdiSubWindowHostProps {
  windows: MdiSubWindow[];
  activeWindowId: string;
  layoutMode: MdiLayoutMode;
  onChangeLayoutMode: (mode: MdiLayoutMode) => void;
  onFocusWindow: (instanceId: string) => void;
  onSpawnNewWindow: (toolId: WorkspaceToolId, preset?: 'demo' | 'blank') => void;
  onOpenOrFocusTool: (toolId: WorkspaceToolId) => void;
  onCloseWindow: (instanceId: string) => void;
  onUpdateWindowGeom: (
    instanceId: string,
    geom: Partial<Pick<MdiSubWindow, 'x' | 'y' | 'width' | 'height'>>
  ) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  role: SystemRole;
  onRoleChange: (nextRole: SystemRole) => void;
  bloodlineState: BloodlineState | null;
  onRefreshBloodline: () => void;
  onUpdateBloodline: (updates: { massMg?: number; c1sReferenceEv?: number }) => Promise<void>;
  externalDriveMount: {
    domainHint: DriveVfsFile['domainHint'];
    fileName: string;
    base64?: string;
    nonce: number;
  } | null;
  vaultDispatch?: {
    target: WorkspaceToolId;
    file: LabVaultFile;
    nonce: number;
  } | null;
}

export const MdiSubWindowHost: React.FC<MdiSubWindowHostProps> = ({
  windows,
  activeWindowId,
  layoutMode,
  onChangeLayoutMode,
  onFocusWindow,
  onSpawnNewWindow,
  onOpenOrFocusTool,
  onCloseWindow,
  onUpdateWindowGeom,
  isDark,
  onToggleTheme,
  role,
  onRoleChange,
  bloodlineState,
  onRefreshBloodline,
  onUpdateBloodline,
  externalDriveMount,
  vaultDispatch = null,
}) => {
  const { t } = useI18n();
  const [toolMenuOpen, setToolMenuOpen] = useState(false);
  const [appStoreOpen, setAppStoreOpen] = useState(false);
  const [enabledApps, setEnabledApps] = useState<WorkspaceToolId[]>(() => loadEnabledApps());
  const [externalWorkbenchPlot, setExternalWorkbenchPlot] =
    useState<ExternalWorkbenchPlotPayload | null>(null);
  const [graphDispatch, setGraphDispatch] = useState<GraphDispatchPayload | null>(null);
  const [workbookImport, setWorkbookImport] = useState<WorkbookImportPayload | null>(null);
  const [wordDraft, setWordDraft] = useState<{
    title: string;
    html: string;
    nonce: number;
  } | null>(null);
  const [latexDraft, setLatexDraft] = useState<{
    title: string;
    markdown: string;
    nonce: number;
  } | null>(null);
  const [slidesDraft, setSlidesDraft] = useState<{
    title: string;
    slides: CanvasSlidePage[];
    nonce: number;
  } | null>(null);
  const [customPipelines, setCustomPipelines] = useState<PipelineDefinition[]>(() =>
    loadCustomPipelines()
  );
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  // Transparently unpack HDF5 (.h5) and Open ZIP Containers (.lf*) for target studio
  const resolvedVaultDispatch = useMemo(() => {
    if (!vaultDispatch) return null;
    return {
      ...vaultDispatch,
      file: unpackVaultFileForStudio(vaultDispatch.file, vaultDispatch.target),
    };
  }, [vaultDispatch]);

  useEffect(() => {
    if (!toolMenuOpen) return;
    const onDocDown = (ev: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(ev.target as Node)) {
        setToolMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [toolMenuOpen]);

  const handleDispatchWorkbenchPlot = (payload: ExternalWorkbenchPlotPayload) => {
    setExternalWorkbenchPlot(payload);
    onOpenOrFocusTool('workbench');
  };

  const handleDispatchToGraphStudio = (payload: GraphDispatchPayload) => {
    setGraphDispatch(payload);
    if (payload.mode === 'new-window') {
      onSpawnNewWindow('graph_studio');
    } else {
      onOpenOrFocusTool('graph_studio');
    }
  };

  const handleDispatchToWorkbook = (payload: WorkbookImportPayload) => {
    setWorkbookImport(payload);
    onOpenOrFocusTool('spreadsheet');
  };

  const handlePipelineRegistered = (pipeline: PipelineDefinition) => {
    setCustomPipelines((prev) => [
      pipeline,
      ...prev.filter((p) => p.id !== pipeline.id),
    ]);
  };

  const handleDeleteCustomPipeline = (id: string) => {
    setCustomPipelines((prev) => prev.filter((p) => p.id !== id));
  };

  const handleApplyPack = (packId: DomainPackId) => {
    setEnabledApps(applyDomainPack(packId));
  };

  const handleToggleApp = (appId: WorkspaceToolId) => {
    setEnabledApps((prev) => toggleAppEnabled(prev, appId));
  };

  const handleNavigateWikiLink = (target: string) => {
    const key = target.trim().toLowerCase();
    if (/graph|plot|cv|dunn|eis|xrd/.test(key)) {
      onOpenOrFocusTool('graph_studio');
    } else if (/chem|mol|mof|electrolyte|coord/.test(key)) {
      onOpenOrFocusTool('chem_sketch');
    } else if (/sem|jeol|tem|micro|image/.test(key)) {
      onOpenOrFocusTool('image_editor');
    } else if (/manuscript|latex|thesis|paper|overleaf/.test(key)) {
      onOpenOrFocusTool('manuscripts');
    } else if (/word|report|sop|doc/.test(key)) {
      onOpenOrFocusTool('word_docs');
    } else if (/slide|poster|deck/.test(key)) {
      onOpenOrFocusTool('slides_poster');
    } else if (/sheet|table|excel|origin|spss|workbook/.test(key)) {
      onOpenOrFocusTool('spreadsheet');
    } else if (/pipe|batch|workbench|xas/.test(key)) {
      onOpenOrFocusTool('workbench');
    } else {
      onOpenOrFocusTool('starmap');
    }
  };

  const dragMoveRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const dragSizeRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const startMove = (e: React.PointerEvent, win: MdiSubWindow) => {
    if ((e.target as Element).closest('button')) return;
    e.preventDefault();
    onFocusWindow(win.id);
    dragMoveRef.current = {
      id: win.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: win.x,
      origY: win.y,
    };
    const onMove = (ev: PointerEvent) => {
      const d = dragMoveRef.current;
      if (!d) return;
      onUpdateWindowGeom(d.id, {
        x: Math.max(0, d.origX + (ev.clientX - d.startX)),
        y: Math.max(0, d.origY + (ev.clientY - d.startY)),
      });
    };
    const onUp = () => {
      dragMoveRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startResize = (e: React.PointerEvent, win: MdiSubWindow) => {
    e.preventDefault();
    onFocusWindow(win.id);
    dragSizeRef.current = {
      id: win.id,
      startX: e.clientX,
      startY: e.clientY,
      origW: win.width,
      origH: win.height,
    };
    const onMove = (ev: PointerEvent) => {
      const d = dragSizeRef.current;
      if (!d) return;
      onUpdateWindowGeom(d.id, {
        width: Math.max(360, d.origW + (ev.clientX - d.startX)),
        height: Math.max(300, d.origH + (ev.clientY - d.startY)),
      });
    };
    const onUp = () => {
      dragSizeRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const formatWinTitle = (win: MdiSubWindow) => {
    const base = t(TOOL_I18N_KEYS[win.toolId].titleKey);
    return win.instanceNumber > 1 ? `${base} #${win.instanceNumber}` : base;
  };

  const formatWinShort = (win: MdiSubWindow) => {
    const base = t(TOOL_I18N_KEYS[win.toolId].shortKey);
    return win.instanceNumber > 1 ? `${base} #${win.instanceNumber}` : base;
  };

  const targetGraphWindowId =
    windows.find((w) => w.id === activeWindowId && w.toolId === 'graph_studio')?.id ??
    windows.filter((w) => w.toolId === 'graph_studio').sort((a, b) => b.zIndex - a.zIndex)[0]?.id;

  const targetSpreadsheetWindowId =
    windows.find((w) => w.id === activeWindowId && w.toolId === 'spreadsheet')?.id ??
    windows.filter((w) => w.toolId === 'spreadsheet').sort((a, b) => b.zIndex - a.zIndex)[0]?.id;

  const targetWordWindowId =
    windows.find((w) => w.id === activeWindowId && w.toolId === 'word_docs')?.id ??
    windows.filter((w) => w.toolId === 'word_docs').sort((a, b) => b.zIndex - a.zIndex)[0]?.id;

  const targetSlidesWindowId =
    windows.find((w) => w.id === activeWindowId && w.toolId === 'slides_poster')?.id ??
    windows.filter((w) => w.toolId === 'slides_poster').sort((a, b) => b.zIndex - a.zIndex)[0]?.id;

  const renderWindowContent = (win: MdiSubWindow) => {
    const content = (() => {
      switch (win.toolId) {
        case 'workbench':
          return (
            <WorkbenchView
              isDark={isDark}
              onToggleTheme={onToggleTheme}
              systemRole={role}
              bloodlineState={bloodlineState}
              onUpdateBloodline={onUpdateBloodline}
              externalDriveMount={externalDriveMount}
              compactCanvasMode={layoutMode === 'tile-split'}
              externalCustomPlot={externalWorkbenchPlot}
              onClearExternalPlot={() => setExternalWorkbenchPlot(null)}
              customPipelines={customPipelines}
              onDeleteCustomPipeline={handleDeleteCustomPipeline}
              onOpenInWorkbook={handleDispatchToWorkbook}
              onSendToGraphStudio={handleDispatchToGraphStudio}
              incomingVaultFile={
                resolvedVaultDispatch?.target === 'workbench'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'spreadsheet':
          return (
            <SpreadsheetView
              windowInstanceId={win.id}
              initialPreset={win.initialPreset ?? 'demo'}
              bloodlineState={bloodlineState}
              onPlotInWorkbench={handleDispatchWorkbenchPlot}
              onPlotInGraphStudio={handleDispatchToGraphStudio}
              externalTableImport={win.id === targetSpreadsheetWindowId ? workbookImport : null}
              incomingVaultFile={
                win.id === targetSpreadsheetWindowId && resolvedVaultDispatch?.target === 'spreadsheet'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'graph_studio':
          return (
            <GraphStudioWindow
              windowInstanceId={win.id}
              incomingPlot={win.id === targetGraphWindowId ? graphDispatch : null}
              incomingVaultFile={
                win.id === targetGraphWindowId && resolvedVaultDispatch?.target === 'graph_studio'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
              compactCanvasMode={layoutMode === 'tile-split'}
            />
          );
        case 'eln_lims':
          return (
            <ElnLimsView
              windowInstanceId={win.id}
              incomingVaultFile={
                resolvedVaultDispatch?.target === 'eln_lims'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
              onSendToWord={(title, html) => {
                setWordDraft({ title, html, nonce: Date.now() });
                onOpenOrFocusTool('word_docs');
              }}
              onSendToLatex={(title, markdown) => {
                setLatexDraft({ title, markdown, nonce: Date.now() });
                onOpenOrFocusTool('manuscripts');
              }}
              onSendToSlides={(title, markdown) => {
                const slides = convertMarkdownToSlides(markdown, title);
                setSlidesDraft({ title, slides, nonce: Date.now() });
                onOpenOrFocusTool('slides_poster');
              }}
              onNavigateWikiLink={handleNavigateWikiLink}
            />
          );
        case 'word_docs':
          return (
            <WordDocsWindow
              windowInstanceId={win.id}
              bloodlineState={bloodlineState}
              initialTitle={wordDraft?.title}
              initialContentHtml={wordDraft?.html}
              incomingDraft={win.id === targetWordWindowId ? wordDraft : null}
              incomingVaultFile={
                win.id === targetWordWindowId && resolvedVaultDispatch?.target === 'word_docs'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
              compactCanvasMode={layoutMode === 'tile-split'}
            />
          );
        case 'manuscripts':
          return (
            <ManuscriptsView
              bloodlineState={bloodlineState}
              incomingNoteDraft={latexDraft}
              incomingVaultFile={
                resolvedVaultDispatch?.target === 'manuscripts'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'slides_poster':
          return (
            <SlidesPosterWindow
              windowInstanceId={win.id}
              incomingSlidesDraft={win.id === targetSlidesWindowId ? slidesDraft : null}
              incomingVaultFile={
                win.id === targetSlidesWindowId && resolvedVaultDispatch?.target === 'slides_poster'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'starmap':
          return <StarMapView />;
        case 'code_studio':
          return (
            <CodeStudioWindow
              bloodlineState={bloodlineState}
              onPushOverlayToWorkbench={handleDispatchWorkbenchPlot}
              onPlotInGraphStudio={handleDispatchToGraphStudio}
              onPipelineRegistered={handlePipelineRegistered}
              incomingVaultFile={
                resolvedVaultDispatch?.target === 'code_studio'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'chem_sketch':
          return (
            <ChemDrawWindow
              onSendToGraphStudio={handleDispatchToGraphStudio}
              onSendToWorkbook={handleDispatchToWorkbook}
              incomingVaultFile={
                resolvedVaultDispatch?.target === 'chem_sketch'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'image_editor':
          return (
            <ImageEditorWindow
              compactCanvasMode={layoutMode === 'tile-split'}
              onOpenInWorkbook={handleDispatchToWorkbook}
              onPlotInGraphStudio={handleDispatchToGraphStudio}
              incomingVaultFile={
                resolvedVaultDispatch?.target === 'image_editor'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'photo_studio':
          return (
            <PhotoStudioWindow
              compactCanvasMode={layoutMode === 'tile-split'}
              incomingVaultFile={
                resolvedVaultDispatch?.target === 'photo_studio'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'cad_studio':
          return (
            <CadStudioWindow
              compactCanvasMode={layoutMode === 'tile-split'}
              incomingVaultFile={
                resolvedVaultDispatch?.target === 'cad_studio'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'video_director':
          return (
            <VideoDirectorWindow
              compactCanvasMode={layoutMode === 'tile-split'}
              incomingVaultFile={
                resolvedVaultDispatch?.target === 'video_director'
                  ? { file: resolvedVaultDispatch.file, nonce: resolvedVaultDispatch.nonce }
                  : null
              }
            />
          );
        case 'console':
          return (
            <AdvisorCloudConsoleView
              role={role === 'experimenter' ? 'advisor' : role}
              bloodlineState={bloodlineState}
              onRefreshBloodline={onRefreshBloodline}
              onSwitchRole={onRoleChange}
            />
          );
      }
    })();

    return content;
  };

  const groupedEnabledApps = getEnabledAppsGrouped(enabledApps);

  const activeWindow = windows.find((w) => w.id === activeWindowId) ?? windows[0];
  const secondWindow =
    windows
      .filter((w) => w.id !== activeWindow.id)
      .sort((a, b) => b.zIndex - a.zIndex)[0] ?? activeWindow;
  const splitIds = new Set(
    windows.length >= 2 ? [activeWindow.id, secondWindow.id] : [activeWindow.id]
  );

  const stageTestId =
    layoutMode === 'cascade'
      ? 'mdi-cascade-stage'
      : layoutMode === 'tile-split'
        ? 'mdi-tile-stage'
        : 'mdi-tabbed-stage';

  const stageClassName =
    layoutMode === 'cascade'
      ? 'relative min-h-[760px] w-full overflow-auto border border-slate-200 bg-slate-100/70 p-4 dark:border-slate-800 dark:bg-slate-950'
      : layoutMode === 'tile-split'
        ? `grid grid-cols-1 items-start gap-2.5 ${splitIds.size > 1 ? 'lg:grid-cols-2' : ''}`
        : 'min-w-0';

  return (
    <div data-testid="mdi-subwindow-host" className="flex min-w-0 flex-1 flex-col gap-2">
      {/* Compact <= 36px MDI Toolbar: Open Tabs + "+ Open Tool" (Filtered by App Store) + Layout Mode */}
      <div
        data-testid="mdi-toolbar"
        className="relative flex min-h-[30px] flex-wrap items-center justify-between gap-2 border border-slate-200 bg-white px-2.5 py-0.5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center gap-1">
          {windows.map((win) => {
            const isActive = win.id === activeWindowId;
            const toolTitle = formatWinTitle(win);
            const toolShort = formatWinShort(win);
            return (
              <div
                key={win.id}
                className={`inline-flex items-center border text-[11px] transition-colors ${
                  isActive
                    ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/60 dark:text-cyan-200'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <button
                  type="button"
                  data-testid={`mdi-tab-${win.id}`}
                  onClick={() => onFocusWindow(win.id)}
                  className="px-2 py-0.5 font-medium whitespace-nowrap"
                >
                  {toolShort}
                </button>
                {windows.length > 1 && (
                  <button
                    type="button"
                    aria-label={t('mdi.closeWindowAria', { title: toolTitle })}
                    onClick={() => onCloseWindow(win.id)}
                    className="pr-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-100"
                  >
                    &times;
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {/* "+ Open Tool ▾" Dropdown — Dynamically filtered & grouped by App Store enabledApps */}
          <div className="relative" ref={menuContainerRef}>
            <button
              type="button"
              data-testid="mdi-open-tool-dropdown"
              aria-expanded={toolMenuOpen}
              onClick={() => setToolMenuOpen((o) => !o)}
              className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {t('mdi.openTool')}
            </button>
            {toolMenuOpen && (
              <div
                data-testid="mdi-open-tool-menu"
                className="absolute right-0 z-50 mt-1 max-h-[75vh] w-80 overflow-y-auto border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900"
              >
                {groupedEnabledApps.map((group) => (
                  <div key={group.category} className="pb-1">
                    <div className="bg-slate-50 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                      {t(`appStore.categories.${group.category}` as TranslationKey)}
                    </div>
                    {group.apps.map((app) => {
                      const tid = app.id as WorkspaceToolId;
                      const openCount = windows.filter((w) => w.toolId === tid).length;
                      return (
                        <button
                          key={tid}
                          type="button"
                          data-testid={`mdi-add-${tid}`}
                          onClick={() => {
                            onSpawnNewWindow(tid, tid === 'spreadsheet' ? 'blank' : undefined);
                            setToolMenuOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span className="text-xs">{app.icon}</span>
                            <span className="truncate">{t(TOOL_I18N_KEYS[tid].titleKey)}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] font-medium text-emerald-700 dark:text-cyan-400">
                            {openCount > 0 ? `(${openCount}) ` : ''}
                            {t('mdi.newWindowBadge')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}

                <div className="mt-1 border-t border-slate-200 pt-1 dark:border-slate-700">
                  <button
                    type="button"
                    data-testid="mdi-open-appstore-btn"
                    onClick={() => {
                      setToolMenuOpen(false);
                      setAppStoreOpen(true);
                    }}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:text-cyan-300 dark:hover:bg-cyan-950/40"
                  >
                    <span>🧩 {t('appStore.manageButton')}</span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {enabledApps.length}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div
            role="group"
            aria-label={t('mdi.layoutAria')}
            className="hidden md:inline-flex border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950"
          >
            {(
              [
                { id: 'tabbed', label: t('mdi.tabbed') },
                { id: 'tile-split', label: t('mdi.tileSplit') },
                { id: 'cascade', label: t('mdi.cascade') },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                data-testid={`mdi-layout-${mode.id}`}
                onClick={() => onChangeLayoutMode(mode.id)}
                className={`px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  layoutMode === mode.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Persistent MDI Viewport Body — unified DOM structure preserves child state across layout switches */}
      <div data-testid={stageTestId} className={stageClassName}>
        {windows.map((win) => {
          const isFocused = win.id === activeWindow.id;
          const toolTitle = formatWinTitle(win);
          const isCascade = layoutMode === 'cascade';
          const isTileSplit = layoutMode === 'tile-split';
          const isVisibleInSplit = splitIds.has(win.id);

          const sectionClassName = isCascade
            ? `absolute flex flex-col overflow-hidden border bg-white shadow-lg dark:bg-slate-900 ${
                isFocused
                  ? 'border-blue-500 ring-1 ring-blue-500/30 dark:border-cyan-400 dark:ring-cyan-400/20'
                  : 'border-slate-300 dark:border-slate-700'
              }`
            : isTileSplit
              ? isVisibleInSplit
                ? `min-w-0 border bg-white dark:bg-slate-900 ${
                    isFocused
                      ? 'border-blue-500 dark:border-cyan-400'
                      : 'border-slate-200 dark:border-slate-800'
                  }`
                : 'hidden'
              : isFocused
                ? 'min-w-0 border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                : 'hidden';

          const headerClassName = isCascade
            ? `flex cursor-move items-center justify-between border-b px-3 py-1 text-xs ${
                isFocused
                  ? 'border-blue-200 bg-blue-50/90 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                  : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
              }`
            : isTileSplit
              ? 'flex items-center justify-between border-b border-slate-200 bg-slate-50 px-2.5 py-1 text-xs dark:border-slate-800 dark:bg-slate-950'
              : 'hidden';

          const bodyClassName = isCascade
            ? '@container flex-1 overflow-auto p-3'
            : isTileSplit
              ? '@container p-2 overflow-x-hidden'
              : '@container p-3.5';

          return (
            <section
              key={win.id}
              data-testid={`mdi-window-${win.id}`}
              onMouseDown={isCascade ? () => onFocusWindow(win.id) : undefined}
              onClick={isTileSplit ? () => onFocusWindow(win.id) : undefined}
              style={
                isCascade
                  ? {
                      left: `${win.x}px`,
                      top: `${win.y}px`,
                      width: `${win.width}px`,
                      height: `${win.height}px`,
                      zIndex: win.zIndex,
                    }
                  : undefined
              }
              className={sectionClassName}
            >
              <header
                onPointerDown={isCascade ? (e) => startMove(e, win) : undefined}
                className={headerClassName}
              >
                <span
                  className={
                    isTileSplit
                      ? 'font-semibold text-slate-900 dark:text-slate-100 truncate'
                      : 'font-semibold truncate'
                  }
                >
                  {toolTitle}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {isCascade && (
                    <button
                      type="button"
                      onClick={() => {
                        onFocusWindow(win.id);
                        onChangeLayoutMode('tabbed');
                      }}
                      className="text-[11px] hover:underline"
                    >
                      {t('mdi.maximize')}
                    </button>
                  )}
                  {windows.length > 1 && (
                    <button
                      type="button"
                      aria-label={t('mdi.closeWindowAria', { title: toolTitle })}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseWindow(win.id);
                      }}
                      className={
                        isTileSplit
                          ? 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                          : 'text-sm leading-none hover:text-rose-600'
                      }
                    >
                      &times;
                    </button>
                  )}
                </div>
              </header>
              <div className={bodyClassName}>{renderWindowContent(win)}</div>
              <button
                type="button"
                aria-label={t('mdi.resizeWindowAria', { title: toolTitle })}
                onPointerDown={isCascade ? (e) => startResize(e, win) : undefined}
                className={
                  isCascade
                    ? 'absolute right-1 bottom-1 cursor-nwse-resize bg-white/80 px-1 font-mono text-[11px] text-slate-400 hover:text-slate-700 dark:bg-slate-900/80 dark:hover:text-slate-200'
                    : 'hidden'
                }
              >
                &#8690;
              </button>
            </section>
          );
        })}
      </div>

      {/* Micro-Kernel App Store Modal */}
      <AppStoreModal
        open={appStoreOpen}
        enabledApps={enabledApps}
        onClose={() => setAppStoreOpen(false)}
        onApplyPack={handleApplyPack}
        onToggleApp={handleToggleApp}
        onLaunchApp={(toolId) =>
          onSpawnNewWindow(toolId, toolId === 'spreadsheet' ? 'blank' : undefined)
        }
      />
    </div>
  );
};
