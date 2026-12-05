// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BloodlineState,
  DriveVfsFile,
  SystemRole,
} from './engines/corePlatformEngine';
import {
  AgentSuggestionItem,
  DEFAULT_EXPLORER_NODES,
  ExplorerGraphNode,
  HomeCardKind,
  HomeCommentItem,
  HomeInteractionMetrics,
  PeerPiRequestItem,
  SelfTaskItem,
  WorkspaceToolId,
} from './engines/homeLayoutEngine';
import { HomeCardDimensions, HomePortalView } from './components/HomePortalView';
import { StarMapDerivationPage } from './components/StarMapDerivationPage';
import { DynamicExplorerSidebar } from './components/DynamicExplorerSidebar';
import type { LabVaultFile } from './engines/labFileVault';
import {
  MdiLayoutMode,
  MdiSubWindow,
  MdiSubWindowHost,
  WORKSPACE_TOOL_META,
} from './components/MdiSubWindowHost';
import { AdvisorCloudConsoleView } from './components/AdvisorCloudConsoleView';
import { AntigraityDrawer } from './components/AntigraityDrawer';
import { EcosystemHubDrawer } from './components/EcosystemHubDrawer';
import {
  buildLocalSyncPayloads,
  CloudSyncCenterModal,
  CloudSyncNavbarSummary,
  registerPulledFilesToVault,
} from './components/CloudSyncCenterModal';
import {
  fetchWorkspaceFileContent,
  hydrateVaultFromDisk,
  inferStudioToolForFile,
  listVaultFiles,
  subscribeVault,
} from './engines/labFileVault';
import { OfflineIndicator, PWAInstallButton } from './hooks/usePwaSupport';
import { LanguageSwitcher, useI18n } from './i18n/I18nContext';
import { SettingsPreferencesModal } from './components/SettingsPreferencesModal';
import { FileManagerView } from './components/FileManagerView';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import type { CommandPaletteItem } from './engines/commandPaletteEngine';
import { APP_STORE_MANIFESTS } from './engines/appRegistryEngine';
import { loadCustomKnowledgeGraph } from './engines/knowledgeGraphEngine';
import { loadPreferences } from './engines/preferencesEngine';

type ExperimenterPage = 'home' | 'derivation' | 'workbench' | 'files';

const STORAGE_ROLE_KEY = 'labflow.v5.systemRole';
const STORAGE_DARK_KEY = 'labflow.v5.darkMode';
const STORAGE_BLOODLINE_KEY = 'labflow.v5.bloodlineCache';
const STORAGE_HOME_METRICS_KEY = 'labflow.v6.homeMetrics';
const STORAGE_HOME_SIZES_KEY = 'labflow.v6.cardSizes';
const STORAGE_EXPLORER_W_KEY = 'labflow.v6.explorerWidth';
const STORAGE_EXPLORER_COLLAPSED_KEY = 'labflow.v19.explorerCollapsed';

const DEFAULT_METRICS: HomeInteractionMetrics = {
  experimentsCreated: 1,
  filesOpened: 2,
  notesCommitted: 0,
  agentRuns: 0,
};

const INITIAL_SELF_TASKS: SelfTaskItem[] = [];

const INITIAL_PEER_REQUESTS: PeerPiRequestItem[] = [];

const INITIAL_AGENT_SUGGESTIONS: AgentSuggestionItem[] = [];

const INITIAL_COMMENTS: HomeCommentItem[] = [];

function createWindowObj(
  toolId: WorkspaceToolId,
  offsetIdx: number,
  zIndex: number,
  opts?: { instanceId?: string; instanceNumber?: number; initialPreset?: 'demo' | 'blank' }
): MdiSubWindow {
  const num = opts?.instanceNumber ?? 1;
  const instanceId = opts?.instanceId ?? (num === 1 ? toolId : `${toolId}-${num}`);
  return {
    id: instanceId,
    toolId,
    instanceNumber: num,
    initialPreset: opts?.initialPreset,
    title:
      num > 1 ? `${WORKSPACE_TOOL_META[toolId].title} #${num}` : WORKSPACE_TOOL_META[toolId].title,
    x: 20 + (offsetIdx % 5) * 32,
    y: 18 + (offsetIdx % 5) * 28,
    width: 760,
    height: 600,
    zIndex,
  };
}

export default function App() {
  const { t, locale } = useI18n();
  const [role, setRole] = useState<SystemRole>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_ROLE_KEY);
      if (saved === 'experimenter' || saved === 'advisor' || saved === 'cloud-hub') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'experimenter';
  });

  const [experimenterPage, setExperimenterPage] = useState<ExperimenterPage>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return 'workbench';
      if (params.get('page') === 'derivation') return 'derivation';
      if (params.get('page') === 'files') return 'files';
    } catch {
      // ignore
    }
    return 'home';
  });

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_DARK_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [antigraityOpen, setAntigraityOpen] = useState(false);
  const [ecosystemOpen, setEcosystemOpen] = useState(false);
  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false);

  const [bloodlineState, setBloodlineState] = useState<BloodlineState | null>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_BLOODLINE_KEY);
      return cached ? (JSON.parse(cached) as BloodlineState) : null;
    } catch {
      return null;
    }
  });

  const [driveFiles, setDriveFiles] = useState<DriveVfsFile[]>([]);
  const [driveMountEvent, setDriveMountEvent] = useState<{
    domainHint: DriveVfsFile['domainHint'];
    fileName: string;
    base64?: string;
    nonce: number;
  } | null>(null);
  const [vaultDispatch, setVaultDispatch] = useState<{
    target: WorkspaceToolId;
    file: LabVaultFile;
    nonce: number;
  } | null>(null);
  const [vaultFileCount, setVaultFileCount] = useState<number>(() => listVaultFiles().length);
  const [cloudSyncOpen, setCloudSyncOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [roleMenuOpen, setRoleMenuOpen] = useState<boolean>(false);
  const [demoExpandedNonce, setDemoExpandedNonce] = useState<number>(0);
  const [starMapSelectNode, setStarMapSelectNode] = useState<{ id: string; nonce: number } | null>(
    null
  );
  const [explorerCollapsed, setExplorerCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_EXPLORER_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const roleDropdownRef = useRef<HTMLDivElement | null>(null);
  const [cloudSyncSummary, setCloudSyncSummary] = useState<CloudSyncNavbarSummary>({
    connectedCount: 0,
    pendingConflictsCount: 0,
    googleConnected: false,
    oneDriveConnected: false,
    autoPollProfiles: [],
  });

  // Page 2 -> Page 3 Synchronized Star-Map Derivation Path (clean empty start)
  const [derivationPathIds, setDerivationPathIds] = useState<string[]>([]);

  // Home Progressive Disclosure State
  const [metrics, setMetrics] = useState<HomeInteractionMetrics>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_HOME_METRICS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as HomeInteractionMetrics;
        if (parsed.experimentsCreated > 0 || parsed.filesOpened > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_METRICS;
  });
  const [selfTasks, setSelfTasks] = useState<SelfTaskItem[]>(INITIAL_SELF_TASKS);
  const [peerRequests, setPeerRequests] = useState<PeerPiRequestItem[]>(INITIAL_PEER_REQUESTS);
  const [agentSuggestions, setAgentSuggestions] = useState<AgentSuggestionItem[]>(
    INITIAL_AGENT_SUGGESTIONS
  );
  const [comments, setComments] = useState<HomeCommentItem[]>(INITIAL_COMMENTS);
  const [cardSizes, setCardSizes] = useState<Partial<Record<HomeCardKind, HomeCardDimensions>>>(
    () => {
      try {
        const saved = localStorage.getItem(STORAGE_HOME_SIZES_KEY);
        return saved ? JSON.parse(saved) : {};
      } catch {
        return {};
      }
    }
  );

  // Origin Split Workspace State (Left Dual-Mode Explorer + Right MDI Windows)
  const [explorerWidth, setExplorerWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_EXPLORER_W_KEY));
      return Number.isFinite(saved) && saved >= 240 && saved <= 440 ? saved : 296;
    } catch {
      return 296;
    }
  });
  const [layoutMode, setLayoutMode] = useState<MdiLayoutMode>(() => {
    try {
      return loadPreferences().general.defaultLayout;
    } catch {
      return 'tabbed';
    }
  });
  const [windows, setWindows] = useState<MdiSubWindow[]>(() => [
    createWindowObj('workbench', 0, 2, { instanceId: 'workbench', instanceNumber: 1 }),
    createWindowObj('spreadsheet', 1, 1, {
      instanceId: 'spreadsheet',
      instanceNumber: 1,
      initialPreset: 'demo',
    }),
  ]);
  const [activeWindowId, setActiveWindowId] = useState<string>('workbench');
  const [focusedExplorerNodeId, setFocusedExplorerNodeId] = useState<string>('');
  const zCounterRef = useRef<number>(10);
  const instanceSeqRef = useRef<Record<string, number>>({ workbench: 1, spreadsheet: 1 });
  const splitDragRef = useRef<{ startX: number; origW: number } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(STORAGE_DARK_KEY, String(isDark));
    } catch {
      // ignore
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HOME_METRICS_KEY, JSON.stringify(metrics));
    } catch {
      // ignore
    }
  }, [metrics]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_EXPLORER_COLLAPSED_KEY, String(explorerCollapsed));
    } catch {
      // ignore
    }
  }, [explorerCollapsed]);

  // Global keyboard shortcuts: Ctrl/Cmd+K (Command Palette) & Ctrl/Cmd+B (Toggle Workbench Sidebar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        const target = e.target as HTMLElement | null;
        const isEditable =
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable);
        if (!isEditable && role === 'experimenter' && experimenterPage === 'workbench') {
          e.preventDefault();
          setExplorerCollapsed((c) => !c);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [role, experimenterPage]);

  // Close compact Role Dropdown on outside click or Escape
  useEffect(() => {
    if (!roleMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (roleDropdownRef.current && !roleDropdownRef.current.contains(e.target as Node)) {
        setRoleMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRoleMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [roleMenuOpen]);

  // Initial lightweight cloud sync status hydration for top navbar pill
  useEffect(() => {
    let active = true;
    fetch('/api/v1/cloud-sync/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.accounts) return;
        const gConn = Boolean(data.accounts.google_drive?.connected);
        const oConn = Boolean(data.accounts.onedrive?.connected);
        const autoProfiles = Array.isArray(data.profiles)
          ? data.profiles.filter((p: { autoIntervalMin?: number }) => (p.autoIntervalMin ?? 0) > 0)
          : [];
        setCloudSyncSummary((prev) => ({
          ...prev,
          connectedCount: Number(gConn) + Number(oConn),
          googleConnected: gConn,
          oneDriveConnected: oConn,
          autoPollProfiles: autoProfiles,
        }));
      })
      .catch(() => {
        // ignore offline startup
      });
    return () => {
      active = false;
    };
  }, []);

  // Optional background auto-sync polling when user enables 1 / 5 / 15 min interval on a profile
  useEffect(() => {
    const activeAuto = cloudSyncSummary.autoPollProfiles.filter((p) => p.autoIntervalMin > 0);
    if (activeAuto.length === 0) return;
    const minIntervalMin = Math.min(...activeAuto.map((p) => p.autoIntervalMin));
    const timer = window.setInterval(async () => {
      for (const prof of activeAuto) {
        try {
          const localFiles = await buildLocalSyncPayloads(listVaultFiles(), true);
          const resp = await fetch('/api/v1/cloud-sync/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              profileId: prof.id,
              provider: prof.provider,
              remoteFolderId: prof.remoteFolderId,
              direction: prof.direction,
              conflictPolicy: prof.conflictPolicy,
              localFiles,
            }),
          });
          if (resp.ok) {
            const payload = await resp.json();
            if (payload?.result?.pulledFiles?.length) {
              registerPulledFilesToVault(payload.result.pulledFiles);
            }
          }
        } catch {
          // silent background poll retry on next tick
        }
      }
    }, minIntervalMin * 60_000);
    return () => window.clearInterval(timer);
  }, [cloudSyncSummary.autoPollProfiles]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HOME_SIZES_KEY, JSON.stringify(cardSizes));
    } catch {
      // ignore
    }
  }, [cardSizes]);

  const fetchBloodline = async () => {
    try {
      const r = await fetch('/api/v1/bloodline');
      if (r.ok) {
        const data = (await r.json()) as BloodlineState;
        setBloodlineState(data);
        try {
          localStorage.setItem(STORAGE_BLOODLINE_KEY, JSON.stringify(data));
        } catch {
          // ignore
        }
      }
    } catch {
      // keep cached offline state
    }
  };

  const fetchDriveFiles = async () => {
    try {
      const r = await fetch('/api/v1/drive/files');
      if (r.ok) {
        const data = await r.json();
        if (Array.isArray(data.files)) setDriveFiles(data.files);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchBloodline();
    fetchDriveFiles();
    void hydrateVaultFromDisk().then(({ files }) => setVaultFileCount(files.length));
    return subscribeVault((files) => setVaultFileCount(files.length));
  }, []);

  const handleUpdateBloodline = async (updates: {
    massMg?: number;
    c1sReferenceEv?: number;
  }) => {
    const r = await fetch('/api/v1/bloodline/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (r.ok) {
      const data = await r.json();
      if (data.state) {
        setBloodlineState(data.state);
        try {
          localStorage.setItem(STORAGE_BLOODLINE_KEY, JSON.stringify(data.state));
        } catch {
          // ignore
        }
      }
    }
  };

  const activeWindowToolId: WorkspaceToolId =
    windows.find((w) => w.id === activeWindowId)?.toolId ?? 'workbench';

  const focusWindowById = (instanceId: string) => {
    zCounterRef.current += 1;
    const nextZ = zCounterRef.current;
    setWindows((prev) =>
      prev.map((w) => (w.id === instanceId ? { ...w, zIndex: nextZ } : w))
    );
    setActiveWindowId(instanceId);
    const found = windows.find((w) => w.id === instanceId);
    if (found) {
      const matched = DEFAULT_EXPLORER_NODES.find((n) => n.targetTool === found.toolId);
      if (matched) setFocusedExplorerNodeId(matched.id);
    }
    setExperimenterPage('workbench');
    setMobileExplorerOpen(false);
  };

  /** Always spawns a brand-new independent MDI window for the requested tool */
  const spawnNewToolWindow = (
    toolId: WorkspaceToolId,
    preset?: 'demo' | 'blank',
    nodeIdOverride?: string
  ) => {
    const safeToolId: WorkspaceToolId = toolId === 'console' ? 'workbench' : toolId;
    zCounterRef.current += 1;
    const nextZ = zCounterRef.current;

    const existingSameTool = windows.filter((w) => w.toolId === safeToolId);
    const hasPrimaryId = windows.some((w) => w.id === safeToolId);
    const nextSeq = Math.max(
      (instanceSeqRef.current[safeToolId] ?? 0) + 1,
      existingSameTool.length + 1
    );
    instanceSeqRef.current[safeToolId] = nextSeq;

    const instanceNumber = !hasPrimaryId && existingSameTool.length === 0 ? 1 : nextSeq;
    const instanceId = instanceNumber === 1 ? safeToolId : `${safeToolId}-${instanceNumber}`;

    const newWin = createWindowObj(safeToolId, windows.length, nextZ, {
      instanceId,
      instanceNumber,
      initialPreset: preset ?? (safeToolId === 'spreadsheet' ? 'blank' : undefined),
    });

    setWindows((prev) => [...prev, newWin]);
    setActiveWindowId(instanceId);

    if (nodeIdOverride) {
      setFocusedExplorerNodeId(nodeIdOverride);
    } else {
      const matched = DEFAULT_EXPLORER_NODES.find((n) => n.targetTool === safeToolId);
      if (matched) setFocusedExplorerNodeId(matched.id);
    }

    setMetrics((m) => ({ ...m, filesOpened: m.filesOpened + 1 }));
    setExperimenterPage('workbench');
    setMobileExplorerOpen(false);
  };

  const openOrFocusTool = (toolId: WorkspaceToolId, nodeIdOverride?: string) => {
    const safeToolId: WorkspaceToolId = toolId === 'console' ? 'workbench' : toolId;
    const existing = windows
      .filter((w) => w.toolId === safeToolId)
      .sort((a, b) => b.zIndex - a.zIndex)[0];

    if (existing) {
      zCounterRef.current += 1;
      const nextZ = zCounterRef.current;
      setWindows((prev) =>
        prev.map((w) => (w.id === existing.id ? { ...w, zIndex: nextZ } : w))
      );
      setActiveWindowId(existing.id);
      if (nodeIdOverride) {
        setFocusedExplorerNodeId(nodeIdOverride);
      } else {
        const matched = DEFAULT_EXPLORER_NODES.find((n) => n.targetTool === safeToolId);
        if (matched) setFocusedExplorerNodeId(matched.id);
      }
      setMetrics((m) => ({ ...m, filesOpened: m.filesOpened + 1 }));
      setExperimenterPage('workbench');
      setMobileExplorerOpen(false);
      return;
    }

    spawnNewToolWindow(
      safeToolId,
      safeToolId === 'spreadsheet' ? 'demo' : undefined,
      nodeIdOverride
    );
  };

  const handleCloseWindow = (instanceId: string) => {
    setWindows((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((w) => w.id !== instanceId);
      if (activeWindowId === instanceId) {
        const top = next[next.length - 1];
        setActiveWindowId(top.id);
        const matched = DEFAULT_EXPLORER_NODES.find((n) => n.targetTool === top.toolId);
        if (matched) setFocusedExplorerNodeId(matched.id);
      }
      return next;
    });
  };

  const handleUpdateWindowGeom = (
    instanceId: string,
    geom: Partial<Pick<MdiSubWindow, 'x' | 'y' | 'width' | 'height'>>
  ) => {
    setWindows((prev) => prev.map((w) => (w.id === instanceId ? { ...w, ...geom } : w)));
  };

  const triggerNodeMountIfInstrument = (node: ExplorerGraphNode) => {
    if (node.fileHint && node.targetTool === 'workbench') {
      const hintDomain: DriveVfsFile['domainHint'] =
        node.subDomain === 'xrd' || node.subDomain === 'xas' || node.subDomain === 'xps'
          ? node.subDomain
          : 'electrochem';
      setDriveMountEvent({
        domainHint: hintDomain,
        fileName: node.fileHint.split('/').pop() || node.label,
        nonce: Date.now(),
      });
    }
  };

  const handleFocusNodeAndOpen = (node: ExplorerGraphNode) => {
    setFocusedExplorerNodeId(node.id);
    openOrFocusTool(node.targetTool, node.id);
    triggerNodeMountIfInstrument(node);
  };

  const handleTileNodeWithActive = (node: ExplorerGraphNode) => {
    setFocusedExplorerNodeId(node.id);
    const targetTool: WorkspaceToolId =
      node.targetTool === activeWindowToolId
        ? activeWindowToolId === 'workbench'
          ? 'image_editor'
          : 'workbench'
        : node.targetTool;
    openOrFocusTool(targetTool, node.id);
    triggerNodeMountIfInstrument(node);
    setLayoutMode('tile-split');
  };

  const handleSendNodeToTool = (targetTool: WorkspaceToolId, node: ExplorerGraphNode) => {
    setFocusedExplorerNodeId(node.id);
    openOrFocusTool(targetTool, node.id);
  };

  const handleMountDriveFile = (file: DriveVfsFile) => {
    setDriveMountEvent({
      domainHint: file.domainHint,
      fileName: file.name,
      nonce: Date.now(),
    });
    openOrFocusTool('workbench', 'ctx-eclab-gcd');
  };

  const handleOpenVaultFile = (file: LabVaultFile) => {
    const target: WorkspaceToolId = file.studioToolId ?? inferStudioToolForFile(file.name, file.kind);
    const dispatchReady = (readyFile: LabVaultFile) => {
      setVaultDispatch({ target, file: readyFile, nonce: Date.now() });
      openOrFocusTool(target);
    };
    if (file.persistedOnDisk && file.textContent === undefined && file.bytes === undefined) {
      void fetchWorkspaceFileContent(file.id).then((loaded) => {
        dispatchReady(loaded ?? file);
      });
    } else {
      dispatchReady(file);
    }
  };

  const handleRoleChange = (nextRole: SystemRole) => {
    setRole(nextRole);
    setRoleMenuOpen(false);
    try {
      localStorage.setItem(STORAGE_ROLE_KEY, nextRole);
    } catch {
      // ignore
    }
  };

  // Global Command Palette index (14 studios + live disk files + Star Map nodes + quick actions)
  const commandPaletteItems = useMemo<CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = [];

    // 1. All 14 Studios
    const studioKeywords: Partial<Record<WorkspaceToolId, string[]>> = {
      workbench: ['xrd', 'xps', 'eis', 'cv', 'gcd', 'spectra', 'curve', '光譜', '電化學', '繪圖'],
      spreadsheet: ['csv', 'xlsx', 'table', 'formula', 'anova', 't-test', '數據表', '試算表', '統計'],
      chem_sketch: ['smiles', 'cif', 'crystal', 'xrd', 'doping', 'molecule', '3d', '分子', '晶體', '摻雜'],
      eln_lims: ['markdown', 'note', 'eln', 'protocol', '筆記', '實驗日誌'],
      graph_studio: ['plot', 'figure', 'chart', '出版', '圖表'],
      image_editor: ['sem', 'tem', 'tif', 'scale bar', '顯微', '量測'],
      photo_studio: ['layer', 'retouch', 'png', 'psd', '修圖', '圖層'],
      cad_studio: ['dxf', 'stl', 'obj', '3d', 'cad', '製圖'],
      video_director: ['mp4', 'timeline', 'clip', '剪輯', '影片'],
      code_studio: ['python', 'numpy', 'script', '腳本', '程式'],
      manuscripts: ['latex', 'tex', 'bib', 'pdf', 'paper', '論文', '排版'],
      word_docs: ['docx', 'document', 'report', '文書', '報告'],
      slides_poster: ['pptx', 'slides', 'presentation', 'poster', '簡報', '投影片', '海報'],
      starmap: ['graph', 'wiki', 'knowledge', '星圖', '知識'],
    };

    const studioBadges: Partial<Record<WorkspaceToolId, string>> = {
      workbench: 'LAB',
      spreadsheet: 'GRID',
      graph_studio: 'PLOT',
      chem_sketch: 'CHEM',
      eln_lims: 'MD',
      word_docs: 'DOC',
      manuscripts: 'TEX',
      slides_poster: 'SLIDE',
      image_editor: 'SEM',
      photo_studio: 'IMG',
      cad_studio: 'CAD',
      video_director: 'VIDEO',
      code_studio: 'PY',
      starmap: 'MAP',
    };

    for (const app of APP_STORE_MANIFESTS) {
      const toolId = app.id as WorkspaceToolId;
      const localizedTitle = t(`mdi.tools.${toolId}.title` as never);
      const localizedDesc = t(app.descKey as never);
      items.push({
        id: `studio:${toolId}`,
        category: 'studio',
        title: localizedTitle,
        subtitle: localizedDesc,
        icon: app.icon,
        badge: studioBadges[toolId] ?? 'APP',
        keywords: [toolId, app.category, ...(studioKeywords[toolId] ?? [])],
        payload: `studio:${toolId}`,
      });
    }

    // 2. Real Disk Workspace Files (LabFileVault)
    const diskFiles = listVaultFiles();
    for (const vf of diskFiles) {
      const ext = vf.name.includes('.') ? vf.name.split('.').pop()?.toUpperCase() : 'FILE';
      items.push({
        id: `file:${vf.id}`,
        category: 'file',
        title: vf.name,
        subtitle: `${vf.folderPath || 'data/workspace'} · ${vf.kind}`,
        badge: ext || 'FILE',
        keywords: [vf.folderPath || '', vf.kind, ...(vf.tags ?? []), vf.metaSummary ?? ''],
        payload: `file:${vf.id}`,
      });
    }

    // 3. Knowledge Star Map Nodes (user-created custom notes only)
    const allStarNodes = loadCustomKnowledgeGraph().nodes;
    for (const node of allStarNodes) {
      items.push({
        id: `starmap:${node.id}`,
        category: 'starmap',
        title: node.title,
        subtitle: `${node.group} · ${node.tags.slice(0, 3).map((tg: string) => `#${tg}`).join(' ')}`,
        badge: node.domain === 'course' ? 'COURSE' : 'LAB',
        keywords: [node.group, node.kind, ...node.tags],
        payload: `starmap:${node.id}`,
      });
    }

    // 4. System Quick Actions
    const quickActions: Array<{
      id: string;
      title: string;
      badge: string;
      keywords: string[];
      actionId: string;
    }> = [
      {
        id: 'action:cloud-sync',
        title: t('commandPalette.actionCloudSync'),
        badge: 'CLOUD',
        keywords: ['cloud', 'sync', 'google drive', 'onedrive', '雲端', '同步'],
        actionId: 'cloud-sync',
      },
      {
        id: 'action:settings',
        title: t('commandPalette.actionSettings'),
        badge: 'PREFS',
        keywords: ['settings', 'preferences', 'api', 'key', 'status', '設定', '系統狀態', '金鑰'],
        actionId: 'settings',
      },
      {
        id: 'action:ai-copilot',
        title: t('commandPalette.actionAiCopilot'),
        badge: 'AI',
        keywords: ['ai', 'copilot', 'assistant', '助手', '筆記'],
        actionId: 'ai-copilot',
      },
      {
        id: 'action:toggle-sidebar',
        title: t('commandPalette.actionToggleSidebar'),
        badge: 'Ctrl+B',
        keywords: ['sidebar', 'explorer', 'collapse', 'expand', '側欄', '收合'],
        actionId: 'toggle-sidebar',
      },
      {
        id: 'action:toggle-theme',
        title: t('commandPalette.actionToggleTheme'),
        badge: 'THEME',
        keywords: ['dark', 'light', 'theme', '深色', '淺色', '主題'],
        actionId: 'toggle-theme',
      },
      {
        id: 'action:open-files',
        title: t('commandPalette.actionOpenFiles'),
        badge: 'FILES',
        keywords: ['files', 'vault', 'disk', '檔案管理', '磁碟'],
        actionId: 'open-files',
      },
      {
        id: 'action:open-home',
        title: t('commandPalette.actionOpenHome'),
        badge: 'HOME',
        keywords: ['home', 'portal', '起始', '門戶'],
        actionId: 'open-home',
      },
      {
        id: 'action:open-starmap',
        title: t('commandPalette.actionOpenStarMap'),
        badge: 'GRAPH',
        keywords: ['starmap', 'knowledge', 'graph', '星圖', '知識'],
        actionId: 'open-starmap',
      },
      {
        id: 'action:new-blank-note',
        title: t('commandPalette.actionNewBlankNote'),
        badge: 'ELN',
        keywords: ['new', 'note', 'markdown', '新增筆記', '空白'],
        actionId: 'new-blank-note',
      },
      {
        id: 'action:open-gateways',
        title: t('commandPalette.actionOpenGateways'),
        badge: 'API',
        keywords: ['gateways', 'drive', 'pubchem', 'cod', '資料庫', '閘道'],
        actionId: 'open-gateways',
      },
    ];

    for (const act of quickActions) {
      items.push({
        id: act.id,
        category: 'action',
        title: act.title,
        badge: act.badge,
        keywords: act.keywords,
        payload: `action:${act.actionId}`,
      });
    }

    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, locale, vaultFileCount, commandPaletteOpen]);

  const handleSelectCommandItem = (item: CommandPaletteItem) => {
    const raw = item.payload ?? item.id;
    const sepIdx = raw.indexOf(':');
    if (sepIdx === -1) return;
    const kind = raw.slice(0, sepIdx);
    const val = raw.slice(sepIdx + 1);
    if (role !== 'experimenter') {
      handleRoleChange('experimenter');
    }
    if (kind === 'studio' && val) {
      openOrFocusTool(val as WorkspaceToolId);
      return;
    }
    if (kind === 'file' && val) {
      const targetFile = listVaultFiles().find((f) => f.id === val);
      if (targetFile) handleOpenVaultFile(targetFile);
      return;
    }
    if (kind === 'starmap' && val) {
      setExperimenterPage('derivation');
      setStarMapSelectNode({ id: val, nonce: Date.now() });
      return;
    }
    if (kind === 'action') {
      switch (val) {
        case 'cloud-sync':
          setCloudSyncOpen(true);
          break;
        case 'settings':
          setSettingsOpen(true);
          break;
        case 'ai-copilot':
          setAntigraityOpen(true);
          break;
        case 'toggle-sidebar':
          setExperimenterPage('workbench');
          setExplorerCollapsed((c) => !c);
          break;
        case 'toggle-theme':
          setIsDark((d) => !d);
          break;
        case 'open-files':
          setExperimenterPage('files');
          break;
        case 'open-home':
          setExperimenterPage('home');
          break;
        case 'open-starmap':
          setExperimenterPage('derivation');
          break;
        case 'new-blank-note':
          spawnNewToolWindow('eln_lims', 'blank');
          break;
        case 'open-gateways':
          setEcosystemOpen(true);
          break;
        default:
          break;
      }
    }
  };

  const handleDriveDatasetLoaded = (payload: {
    domainHint: DriveVfsFile['domainHint'];
    fileName: string;
    base64?: string;
  }) => {
    setEcosystemOpen(false);
    setDriveMountEvent({ ...payload, nonce: Date.now() });
    openOrFocusTool('workbench');
  };

  const localizedSelfTasks = useMemo(
    () =>
      selfTasks.map((item) => {
        if (item.id === 'task-1') {
          return { ...item, title: t('seed.tasks.task1Title'), dueLabel: t('seed.tasks.task1Due') };
        }
        if (item.id === 'task-2') {
          return { ...item, title: t('seed.tasks.task2Title'), dueLabel: t('seed.tasks.task2Due') };
        }
        if (item.id === 'task-3') {
          return { ...item, title: t('seed.tasks.task3Title'), dueLabel: t('seed.tasks.task3Due') };
        }
        return item;
      }),
    [selfTasks, t]
  );

  const localizedPeerRequests = useMemo(
    () =>
      peerRequests.map((item) => {
        if (item.id === 'req-pi-1') {
          return {
            ...item,
            fromName: t('seed.requests.req1From'),
            summary: t('seed.requests.req1Summary'),
            timestamp: t('seed.requests.req1Time'),
          };
        }
        if (item.id === 'req-stu-1') {
          return {
            ...item,
            fromName: t('seed.requests.req2From'),
            summary: t('seed.requests.req2Summary'),
            timestamp: t('seed.requests.req2Time'),
          };
        }
        if (item.id === 'req-col-1') {
          return {
            ...item,
            fromName: t('seed.requests.req3From'),
            summary: t('seed.requests.req3Summary'),
            timestamp: t('seed.requests.req3Time'),
          };
        }
        return item;
      }),
    [peerRequests, t]
  );

  const localizedAgentSuggestions = useMemo(
    () =>
      agentSuggestions.map((item) => {
        if (item.id === 'ag-1') {
          return {
            ...item,
            title: t('seed.agents.ag1Title'),
            scheduleLabel: t('seed.agents.ag1Schedule'),
          };
        }
        if (item.id === 'ag-2') {
          return {
            ...item,
            title: t('seed.agents.ag2Title'),
            scheduleLabel: t('seed.agents.ag2Schedule'),
          };
        }
        return item;
      }),
    [agentSuggestions, t]
  );

  const localizedComments = useMemo(
    () =>
      comments.map((item) => {
        if (item.id === 'cmt-1') {
          return {
            ...item,
            author: t('seed.comments.c1Author'),
            roleLabel: t('seed.comments.c1Role'),
            body: t('seed.comments.c1Body'),
          };
        }
        if (item.id === 'cmt-2') {
          return {
            ...item,
            author: t('seed.comments.c2Author'),
            roleLabel: t('seed.comments.c2Role'),
            body: t('seed.comments.c2Body'),
          };
        }
        return item;
      }),
    [comments, t]
  );

  const handleCreateFirstExperiment = (title?: string) => {
    setMetrics((m) => ({
      ...m,
      experimentsCreated: m.experimentsCreated + 1,
      notesCommitted: m.notesCommitted + 1,
    }));
    if (title) {
      setSelfTasks((prev) => [
        {
          id: `task-${Date.now().toString(36)}`,
          title,
          targetTool: 'eln_lims',
          done: false,
          dueLabel: t('home.dueNewExperiment'),
        },
        ...prev,
      ]);
    }
    openOrFocusTool('eln_lims', 'ctx-eln-sample');
  };

  const startSplitResize = (e: React.PointerEvent) => {
    e.preventDefault();
    splitDragRef.current = { startX: e.clientX, origW: explorerWidth };
    const onMove = (ev: PointerEvent) => {
      const d = splitDragRef.current;
      if (!d) return;
      const next = Math.round(Math.max(240, Math.min(440, d.origW + (ev.clientX - d.startX))));
      setExplorerWidth(next);
    };
    const onUp = () => {
      splitDragRef.current = null;
      try {
        localStorage.setItem(STORAGE_EXPLORER_W_KEY, String(explorerWidth));
      } catch {
        // ignore
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-100/80 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <OfflineIndicator />

      {/* Top Navigation Shell */}
      <header className="border-b border-slate-200/80 bg-white/95 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
          {/* Left: Brand + quiet inline version */}
          <div className="flex items-baseline gap-1.5 shrink-0">
            <a
              href="#home"
              onClick={(e) => {
                e.preventDefault();
                if (role === 'experimenter') setExperimenterPage('home');
              }}
              className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100"
            >
              {t('nav.brand')}
            </a>
            <span className="font-mono text-[11px] font-medium text-slate-400 whitespace-nowrap dark:text-slate-500">
              {t('v19.brandVersion')}
            </span>
          </div>

          {/* Center: Role-Specific Navigation (Experimenter gets strictly 4 Primary Pages) */}
          {role === 'experimenter' ? (
            <div
              role="tablist"
              aria-label={t('nav.entryModeGroup')}
              data-testid="experimenter-page-tabs"
              className="inline-flex border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950"
            >
              {(
                [
                  { id: 'home', label: t('nav.pageHome') },
                  { id: 'derivation', label: t('nav.pageDerivation') },
                  { id: 'workbench', label: t('nav.pageWorkbench') },
                  { id: 'files', label: t('nav.pageFiles') },
                ] as { id: ExperimenterPage; label: string }[]
              ).map((pg) => (
                <button
                  key={pg.id}
                  type="button"
                  role="tab"
                  aria-selected={experimenterPage === pg.id}
                  data-testid={`nav-page-${pg.id}`}
                  onClick={() => setExperimenterPage(pg.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    experimenterPage === pg.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{pg.label}</span>
                  {pg.id === 'files' && (
                    <span
                      data-testid="nav-files-count"
                      className="font-mono text-[10px] font-semibold tabular-nums text-blue-700 dark:text-cyan-300"
                    >
                      ({vaultFileCount})
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {role === 'advisor' ? t('nav.advisorShellLabel') : t('nav.cloudHubShellLabel')}
            </div>
          )}

          {/* Right: Slim Consolidated Action Strip */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {role === 'experimenter' && experimenterPage === 'workbench' && (
              <button
                type="button"
                data-testid="mobile-explorer-toggle"
                onClick={() => setMobileExplorerOpen((o) => !o)}
                className="lg:hidden border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {mobileExplorerOpen ? t('nav.hideExplorer') : t('nav.explorer')}
              </button>
            )}

            {role === 'experimenter' && (
              <>
                <button
                  type="button"
                  data-testid="navbar-command-palette-btn"
                  aria-label={t('commandPalette.navTriggerAria')}
                  onClick={() => setCommandPaletteOpen(true)}
                  className="inline-flex items-center gap-1.5 border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <kbd className="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    ⌘K
                  </kbd>
                  <span>{t('commandPalette.navTriggerLabel')}</span>
                </button>
                <button
                  type="button"
                  data-testid="navbar-cloud-sync-pill"
                  aria-label={t('cloudSync.navPillAria')}
                  onClick={() => setCloudSyncOpen(true)}
                  className="inline-flex items-center gap-1.5 border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <span
                    className={`h-2 w-2 shrink-0 ${
                      cloudSyncSummary.connectedCount > 0 ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  <span>{t('cloudSync.navPillLabel')}</span>
                  {cloudSyncSummary.connectedCount > 0 && (
                    <span className="font-mono text-[10px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {cloudSyncSummary.connectedCount}/2
                    </span>
                  )}
                  {cloudSyncSummary.pendingConflictsCount > 0 && (
                    <span
                      data-testid="navbar-cloud-sync-conflict-badge"
                      className="bg-amber-600 px-1 font-mono text-[10px] font-bold tabular-nums text-white"
                    >
                      {cloudSyncSummary.pendingConflictsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  data-testid="navbar-ai-copilot-btn"
                  onClick={() => setAntigraityOpen(true)}
                  className="bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  {t('nav.runAntigraity')}
                </button>
              </>
            )}

            <PWAInstallButton />
            <LanguageSwitcher />
            <button
              type="button"
              data-testid="navbar-settings-btn"
              aria-label={t('settings.navBtnAria')}
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1 border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <span aria-hidden="true">⚙</span>
              <span>{t('settings.navBtn')}</span>
            </button>

            {/* Compact Single-Button Role Dropdown */}
            <div
              ref={roleDropdownRef}
              data-testid="tri-role-switcher"
              className="relative shrink-0"
            >
              <button
                type="button"
                data-testid="role-dropdown-trigger"
                aria-label={t('v19.roleDropdownAria')}
                aria-haspopup="menu"
                aria-expanded={roleMenuOpen}
                onClick={() => setRoleMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1 border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-medium text-slate-800 hover:bg-slate-200/70 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <span>
                  {role === 'experimenter'
                    ? t('nav.roleExperimenter')
                    : role === 'advisor'
                      ? t('nav.roleAdvisor')
                      : t('nav.roleCloudHub')}
                </span>
                <span aria-hidden="true" className="text-[10px] text-slate-500">
                  ▾
                </span>
              </button>
              {roleMenuOpen && (
                <div
                  role="menu"
                  data-testid="role-dropdown-menu"
                  className="absolute right-0 top-full z-50 mt-1 min-w-[148px] border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                >
                  {(
                    [
                      { id: 'experimenter', label: t('nav.roleExperimenter') },
                      { id: 'advisor', label: t('nav.roleAdvisor') },
                      { id: 'cloud-hub', label: t('nav.roleCloudHub') },
                    ] as { id: SystemRole; label: string }[]
                  ).map((rItem) => (
                    <button
                      key={rItem.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={role === rItem.id}
                      data-testid={`role-switch-${rItem.id}`}
                      onClick={() => handleRoleChange(rItem.id)}
                      className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs whitespace-nowrap transition-colors ${
                        role === rItem.id
                          ? 'bg-blue-50 font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-cyan-300'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{rItem.label}</span>
                      {role === rItem.id && <span aria-hidden="true">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content: Strictly Three Dedicated Top-Level Role Shells */}
      <main className="mx-auto max-w-[1600px] px-4 py-2.5 pb-20 sm:px-6 md:pb-4">
        {role === 'advisor' ? (
          <AdvisorCloudConsoleView
            role="advisor"
            bloodlineState={bloodlineState}
            onRefreshBloodline={fetchBloodline}
            onSwitchRole={handleRoleChange}
          />
        ) : role === 'cloud-hub' ? (
          <AdvisorCloudConsoleView
            role="cloud-hub"
            bloodlineState={bloodlineState}
            onRefreshBloodline={fetchBloodline}
            onSwitchRole={handleRoleChange}
          />
        ) : experimenterPage === 'home' ? (
          <HomePortalView
            metrics={metrics}
            selfTasks={localizedSelfTasks}
            onAddSelfTask={(title, targetTool) =>
              setSelfTasks((prev) => [
                {
                  id: `task-${Date.now().toString(36)}`,
                  title,
                  targetTool,
                  done: false,
                  dueLabel: t('home.dueSelfAssigned'),
                },
                ...prev,
              ])
            }
            onToggleSelfTask={(id) =>
              setSelfTasks((prev) =>
                prev.map((tItem) => (tItem.id === id ? { ...tItem, done: !tItem.done } : tItem))
              )
            }
            peerRequests={localizedPeerRequests}
            onToggleResolveRequest={(id) =>
              setPeerRequests((prev) =>
                prev.map((r) => (r.id === id ? { ...r, resolved: !r.resolved } : r))
              )
            }
            onReplyRequest={(id, replyText) =>
              setPeerRequests((prev) =>
                prev.map((r) => (r.id === id ? { ...r, replyText } : r))
              )
            }
            agentSuggestions={localizedAgentSuggestions}
            onUpdateAgentStatus={(id, status) => {
              setAgentSuggestions((prev) =>
                prev.map((a) => (a.id === id ? { ...a, status } : a))
              );
              if (status === 'completed') {
                setMetrics((m) => ({ ...m, agentRuns: m.agentRuns + 1 }));
              }
            }}
            comments={localizedComments}
            onAddComment={(body) =>
              setComments((prev) => [
                ...prev,
                {
                  id: `cmt-${Date.now().toString(36)}`,
                  author: t('home.authorResearcher'),
                  roleLabel: t('home.roleBenchLead'),
                  body,
                  timestamp: new Date().toLocaleTimeString(locale, {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                },
              ])
            }
            cardSizes={cardSizes}
            onResizeCard={(id, dims) =>
              setCardSizes((prev) => ({ ...prev, [id]: dims }))
            }
            bloodlineState={bloodlineState}
            onCreateFirstExperiment={handleCreateFirstExperiment}
            onOpenToolInWorkspace={(tool, nodeId) => openOrFocusTool(tool, nodeId)}
            onOpenDerivationPage={() => setExperimenterPage('derivation')}
            onOpenVaultFile={handleOpenVaultFile}
            onOpenFileManager={() => setExperimenterPage('files')}
            onOpenCloudSync={() => setCloudSyncOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : experimenterPage === 'derivation' ? (
          <StarMapDerivationPage
            derivationPathIds={derivationPathIds}
            onChangeDerivationPath={setDerivationPathIds}
            onSyncClustersToWorkbench={() => {
              setDemoExpandedNonce((n) => n + 1);
              setExplorerCollapsed(false);
              setExperimenterPage('workbench');
            }}
            onOpenToolInWorkspace={(tool, nodeId) => openOrFocusTool(tool, nodeId)}
            onOpenVaultFile={handleOpenVaultFile}
            externalSelectNode={starMapSelectNode}
            onNoteCommitted={() =>
              setMetrics((m) => ({ ...m, notesCommitted: m.notesCommitted + 1 }))
            }
          />
        ) : experimenterPage === 'files' ? (
          <FileManagerView
            onOpenFileInStudio={handleOpenVaultFile}
            onOpenCloudSync={() => setCloudSyncOpen(true)}
          />
        ) : (
          <div
            data-testid="origin-split-workspace"
            className="flex flex-col gap-3 lg:flex-row lg:items-stretch"
          >
            {/* Mobile / Tablet Slide-over Explorer */}
            {mobileExplorerOpen && (
              <div className="lg:hidden">
                <DynamicExplorerSidebar
                  openToolIds={windows.map((w) => w.toolId)}
                  activeToolId={activeWindowToolId}
                  focusedNodeId={focusedExplorerNodeId}
                  onFocusNodeAndOpen={handleFocusNodeAndOpen}
                  onTileNodeWithActive={handleTileNodeWithActive}
                  onSendNodeToTool={handleSendNodeToTool}
                  onSpawnNewTool={(tid, preset) => spawnNewToolWindow(tid, preset)}
                  derivationPathIds={derivationPathIds}
                  bloodlineState={bloodlineState}
                  onUpdateBloodline={handleUpdateBloodline}
                  driveFiles={driveFiles}
                  onMountDriveFile={handleMountDriveFile}
                  onOpenDriveHub={() => setEcosystemOpen(true)}
                  onOpenCloudSync={() => setCloudSyncOpen(true)}
                  onOpenVaultFile={handleOpenVaultFile}
                  forceExpandDemoNonce={demoExpandedNonce}
                />
              </div>
            )}

            {/* Desktop Left Resizable & Collapsible Explorer */}
            <div
              className={`hidden lg:block shrink-0 ${explorerCollapsed ? 'w-9' : ''}`}
              style={explorerCollapsed ? undefined : { width: `${explorerWidth}px` }}
            >
              <DynamicExplorerSidebar
                openToolIds={windows.map((w) => w.toolId)}
                activeToolId={activeWindowToolId}
                focusedNodeId={focusedExplorerNodeId}
                onFocusNodeAndOpen={handleFocusNodeAndOpen}
                onTileNodeWithActive={handleTileNodeWithActive}
                onSendNodeToTool={handleSendNodeToTool}
                onSpawnNewTool={(tid, preset) => spawnNewToolWindow(tid, preset)}
                derivationPathIds={derivationPathIds}
                bloodlineState={bloodlineState}
                onUpdateBloodline={handleUpdateBloodline}
                driveFiles={driveFiles}
                onMountDriveFile={handleMountDriveFile}
                onOpenDriveHub={() => setEcosystemOpen(true)}
                onOpenCloudSync={() => setCloudSyncOpen(true)}
                onOpenVaultFile={handleOpenVaultFile}
                collapsed={explorerCollapsed}
                onToggleCollapse={() => setExplorerCollapsed((c) => !c)}
                forceExpandDemoNonce={demoExpandedNonce}
              />
            </div>

            {/* Stepless Vertical Split Divider (hidden when collapsed) */}
            {!explorerCollapsed && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t('explorer.resizeAria')}
                onPointerDown={startSplitResize}
                className="hidden lg:flex w-1.5 cursor-col-resize items-center justify-center bg-slate-200/70 hover:bg-blue-400 dark:bg-slate-800 dark:hover:bg-cyan-500"
              />
            )}

            {/* Right Origin MDI Sub-Window Stage */}
            <MdiSubWindowHost
              windows={windows}
              activeWindowId={activeWindowId}
              layoutMode={layoutMode}
              onChangeLayoutMode={setLayoutMode}
              onFocusWindow={focusWindowById}
              onSpawnNewWindow={(tid, preset) => spawnNewToolWindow(tid, preset)}
              onOpenOrFocusTool={(tid) => openOrFocusTool(tid)}
              onCloseWindow={handleCloseWindow}
              onUpdateWindowGeom={handleUpdateWindowGeom}
              isDark={isDark}
              onToggleTheme={() => setIsDark((d) => !d)}
              role={role}
              onRoleChange={handleRoleChange}
              bloodlineState={bloodlineState}
              onRefreshBloodline={fetchBloodline}
              onUpdateBloodline={handleUpdateBloodline}
              externalDriveMount={driveMountEvent}
              vaultDispatch={vaultDispatch}
            />
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (Experimenter Shell Only) */}
      {role === 'experimenter' && (
        <nav
          aria-label={t('nav.mobileNav')}
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-xs md:hidden dark:border-slate-800 dark:bg-slate-900/95"
        >
          <button
            type="button"
            onClick={() => setExperimenterPage('home')}
            className={`py-2.5 text-center text-[11px] font-medium ${
              experimenterPage === 'home'
                ? 'border-t-2 border-blue-600 text-blue-700 dark:border-cyan-400 dark:text-cyan-300'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t('nav.mobileHome')}
          </button>
          <button
            type="button"
            onClick={() => setExperimenterPage('derivation')}
            className={`py-2.5 text-center text-[11px] font-medium ${
              experimenterPage === 'derivation'
                ? 'border-t-2 border-blue-600 text-blue-700 dark:border-cyan-400 dark:text-cyan-300'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t('nav.mobileStars')}
          </button>
          {(
            [
              { id: 'workbench', label: t('nav.mobileLab') },
              { id: 'spreadsheet', label: t('nav.mobileSheet') },
              { id: 'eln_lims', label: t('nav.mobileEln') },
            ] as { id: WorkspaceToolId; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => openOrFocusTool(tab.id)}
              className={`py-2.5 text-center text-[11px] font-medium ${
                experimenterPage === 'workbench' && activeWindowToolId === tab.id
                  ? 'border-t-2 border-blue-600 text-blue-700 dark:border-cyan-400 dark:text-cyan-300'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      )}

      {role === 'experimenter' && (
        <>
          <AntigraityDrawer
            open={antigraityOpen}
            onClose={() => setAntigraityOpen(false)}
            activeContext={{
              pageLabel:
                experimenterPage === 'home'
                  ? t('nav.pageHome')
                  : experimenterPage === 'derivation'
                    ? t('nav.pageDerivation')
                    : experimenterPage === 'files'
                      ? t('nav.pageFiles')
                      : t('nav.pageWorkbench'),
              studioLabel:
                experimenterPage === 'workbench'
                  ? t(`mdi.tools.${activeWindowToolId}.title` as any)
                  : undefined,
              fileName: vaultDispatch?.file.name,
            }}
            onOpenSettings={() => {
              setAntigraityOpen(false);
              setSettingsOpen(true);
            }}
            onOpenStarMap={() => {
              setAntigraityOpen(false);
              setExperimenterPage('derivation');
            }}
          />
          <EcosystemHubDrawer
            open={ecosystemOpen}
            onClose={() => setEcosystemOpen(false)}
            bloodlineState={bloodlineState}
            onRefreshBloodline={fetchBloodline}
            onDriveDatasetLoaded={handleDriveDatasetLoaded}
          />
          <CloudSyncCenterModal
            open={cloudSyncOpen}
            onClose={() => setCloudSyncOpen(false)}
            onSummaryChange={setCloudSyncSummary}
            onOpenGateways={() => setEcosystemOpen(true)}
          />
          <CommandPaletteModal
            open={commandPaletteOpen}
            onClose={() => setCommandPaletteOpen(false)}
            items={commandPaletteItems}
            onSelectItem={handleSelectCommandItem}
          />
        </>
      )}

      <SettingsPreferencesModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        isDark={isDark}
        onSetDark={setIsDark}
        onApplyDefaultLayout={(mode) => setLayoutMode(mode)}
        onOpenGateways={() => setEcosystemOpen(true)}
        onOpenCloudSync={() => setCloudSyncOpen(true)}
      />
    </div>
  );
}
