// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildLinearDerivationChain,
  mapStarNodeToExplorerId,
  WorkspaceToolId,
} from '../engines/homeLayoutEngine';
import {
  parseRisToStarMapNodes,
  queryUnifiedSciData,
  SciDataDomain,
  UnifiedSciDataResponse,
} from '../engines/ecosystemGatewayEngine';
import {
  appendKnowledgeNode,
  buildWorkspaceFileNodes,
  computeSemanticEdges,
  deleteCustomKnowledgeNode,
  extractWikiLinks,
  KnowledgeEdge,
  KnowledgeNode,
  KnowledgeNodeKind,
  KnowledgeViewMode,
  loadCustomKnowledgeGraph,
  PersistedKnowledgeGraph,
  subscribeKnowledgeGraph,
  toggleManualKnowledgeLink,
  updateKnowledgeNodePosition,
  upsertKnowledgeNodeEdit,
} from '../engines/knowledgeGraphEngine';
import {
  LabVaultFile,
  listVaultFiles,
  saveFileToWorkspaceDisk,
  subscribeVault,
} from '../engines/labFileVault';
import { useI18n } from '../i18n/I18nContext';

interface StarMapDerivationPageProps {
  derivationPathIds: string[];
  onChangeDerivationPath: (nextIds: string[]) => void;
  onSyncClustersToWorkbench: () => void;
  onOpenToolInWorkspace: (tool: WorkspaceToolId, explorerNodeId?: string) => void;
  onOpenVaultFile?: (file: LabVaultFile) => void;
  onNoteCommitted?: () => void;
  externalSelectNode?: { id: string; nonce: number } | null;
}

const NODE_KIND_COLORS: Record<KnowledgeNodeKind, string> = {
  course_note: '#2563eb',
  concept: '#4f46e5',
  exam_focus: '#d97706',
  experiment_data: '#0891b2',
  literature: '#7c3aed',
  workspace_file: '#059669',
};

const SVG_W = 680;
const SVG_H = 400;

export const StarMapDerivationPage: React.FC<StarMapDerivationPageProps> = ({
  derivationPathIds,
  onChangeDerivationPath,
  onSyncClustersToWorkbench,
  onOpenToolInWorkspace,
  onOpenVaultFile,
  onNoteCommitted,
  externalSelectNode,
}) => {
  const { t } = useI18n();

  const [viewMode, setViewMode] = useState<KnowledgeViewMode>('all');
  const [persistedGraph, setPersistedGraph] = useState<PersistedKnowledgeGraph>(() =>
    loadCustomKnowledgeGraph()
  );
  const [vaultFiles, setVaultFiles] = useState<LabVaultFile[]>(() => listVaultFiles());
  const [selectedNodeId, setSelectedNodeId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string>('');
  const [linkMode, setLinkMode] = useState(false);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add-node inline form state
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newKind, setNewKind] = useState<KnowledgeNodeKind>('course_note');
  const [newGroup, setNewGroup] = useState('');
  const [newTags, setNewTags] = useState('');
  const [newContent, setNewContent] = useState('');

  // Inspector live edit drafts
  const [editTitle, setEditTitle] = useState('');
  const [editGroup, setEditGroup] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editContent, setEditContent] = useState('');

  // SciData & RIS Import Popover (preserved for scientific lookup & E2E Test #1)
  const [importOpen, setImportOpen] = useState(false);
  const [sciFormula, setSciFormula] = useState('');
  const [sciDomain, setSciDomain] = useState<SciDataDomain>('crystallography');
  const [sciCredMode, setSciCredMode] = useState<'org-cloud' | 'personal-byok'>('org-cloud');
  const [sciPersonalKey, setSciPersonalKey] = useState('');
  const [sciResult, setSciResult] = useState<UnifiedSciDataResponse | null>(null);
  const [risInput, setRisInput] = useState('');

  // SVG dragging ref
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragStateRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const [liveDragCoords, setLiveDragCoords] = useState<Record<string, { x: number; y: number }>>({});

  useEffect(() => {
    setPersistedGraph(loadCustomKnowledgeGraph());
    const unsubGraph = subscribeKnowledgeGraph(setPersistedGraph);
    setVaultFiles(listVaultFiles());
    const unsubVault = subscribeVault(setVaultFiles);
    return () => {
      unsubGraph();
      unsubVault();
    };
  }, []);

  useEffect(() => {
    if (!externalSelectNode) return;
    setViewMode('all');
    setSearchQuery('');
    setActiveTag('');
    setSelectedNodeId(externalSelectNode.id);
  }, [externalSelectNode]);

  const workspaceFileNodes = useMemo(() => buildWorkspaceFileNodes(vaultFiles), [vaultFiles]);

  // Merge real workspace disk files + user-created persisted nodes + saved coordinates (zero pre-filled demo notes)
  const allMergedNodes = useMemo<KnowledgeNode[]>(() => {
    const map = new Map<string, KnowledgeNode>();
    for (const n of workspaceFileNodes) {
      map.set(n.id, n);
    }
    for (const customNode of persistedGraph.nodes) {
      map.set(customNode.id, customNode);
    }
    return Array.from(map.values()).map((node, idx) => {
      const savedPos = persistedGraph.positions[node.id];
      const livePos = liveDragCoords[node.id];
      const fallbackX = 110 + ((idx * 118) % 470);
      const fallbackY = 82 + ((idx * 84) % 245);
      return {
        ...node,
        x: livePos?.x ?? savedPos?.x ?? node.x ?? fallbackX,
        y: livePos?.y ?? savedPos?.y ?? node.y ?? fallbackY,
      };
    });
  }, [
    workspaceFileNodes,
    persistedGraph.nodes,
    persistedGraph.positions,
    liveDragCoords,
  ]);

  // Filter nodes by viewMode, search query, and selected tag
  const modeNodes = useMemo(() => {
    if (viewMode === 'all') return allMergedNodes;
    return allMergedNodes.filter((n) => n.domain === viewMode);
  }, [allMergedNodes, viewMode]);

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of modeNodes) {
      for (const tg of n.tags) {
        counts.set(tg, (counts.get(tg) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([tag]) => tag);
  }, [modeNodes]);

  const visibleNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return modeNodes.filter((n) => {
      if (activeTag && !n.tags.some((tg) => tg.toLowerCase() === activeTag.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      const needle = q.replace(/^#+/, '');
      return (
        n.title.toLowerCase().includes(needle) ||
        n.group.toLowerCase().includes(needle) ||
        n.content.toLowerCase().includes(needle) ||
        n.tags.some((tg) => tg.toLowerCase().includes(needle))
      );
    });
  }, [modeNodes, searchQuery, activeTag]);

  const semanticEdges = useMemo<KnowledgeEdge[]>(
    () => computeSemanticEdges(visibleNodes, persistedGraph.manualLinks, 0.16),
    [visibleNodes, persistedGraph.manualLinks]
  );

  const selectedNode = useMemo(
    () =>
      visibleNodes.find((n) => n.id === selectedNodeId) ??
      allMergedNodes.find((n) => n.id === selectedNodeId) ??
      visibleNodes[0] ??
      null,
    [visibleNodes, allMergedNodes, selectedNodeId]
  );

  // Sync inspector draft inputs whenever selectedNode changes
  useEffect(() => {
    if (!selectedNode) return;
    setEditTitle(selectedNode.title);
    setEditGroup(selectedNode.group);
    setEditTags(selectedNode.tags.join(', '));
    setEditContent(selectedNode.content);
  }, [selectedNode?.id, selectedNode?.updatedAt]);

  // Keep selected node synced when switching viewMode
  useEffect(() => {
    if (visibleNodes.length > 0 && !visibleNodes.some((n) => n.id === selectedNodeId)) {
      setSelectedNodeId(visibleNodes[0].id);
    }
  }, [viewMode, visibleNodes, selectedNodeId]);

  const selectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return semanticEdges.filter(
      (e) => e.source === selectedNode.id || e.target === selectedNode.id
    );
  }, [semanticEdges, selectedNode]);

  // Build Linear Derivation Chain (preserving legacy ids + new KnowledgeNodes for E2E Test #1)
  const derivationSteps = useMemo(() => {
    const starNodes = allMergedNodes.map((n) => ({
      id: n.id,
      title: n.title,
      kind: n.kind,
      text: n.content,
    }));
    return buildLinearDerivationChain({ pathIds: derivationPathIds, starNodes });
  }, [derivationPathIds, allMergedNodes]);

  const findOpenCoords = () => {
    const candidates: Array<[number, number]> = [
      [150, 110],
      [340, 100],
      [530, 130],
      [210, 260],
      [420, 285],
      [555, 295],
      [120, 320],
      [330, 200],
      [490, 210],
      [250, 155],
    ];
    let bestX = 330;
    let bestY = 200;
    let bestMinD = -1;
    for (const [cx, cy] of candidates) {
      const minD = visibleNodes.reduce(
        (m, n) => Math.min(m, Math.hypot((n.x ?? 300) - cx, (n.y ?? 200) - cy)),
        Infinity
      );
      if (minD > bestMinD) {
        bestMinD = minD;
        bestX = cx;
        bestY = cy;
      }
    }
    return { x: bestX, y: bestY };
  };

  const handleNodePointerDown = (e: React.PointerEvent<SVGGElement>, node: KnowledgeNode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragStateRef.current = {
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: node.x ?? 300,
      origY: node.y ?? 200,
      moved: false,
    };

    const onMove = (ev: PointerEvent) => {
      const ds = dragStateRef.current;
      const svg = svgRef.current;
      if (!ds || !svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxClient = ev.clientX - ds.startClientX;
      const dyClient = ev.clientY - ds.startClientY;
      if (Math.hypot(dxClient, dyClient) > 4) {
        ds.moved = true;
      }
      if (!ds.moved) return;
      const scaleX = SVG_W / rect.width;
      const scaleY = SVG_H / rect.height;
      const nextX = Math.max(46, Math.min(SVG_W - 46, Math.round(ds.origX + dxClient * scaleX)));
      const nextY = Math.max(36, Math.min(SVG_H - 42, Math.round(ds.origY + dyClient * scaleY)));
      setLiveDragCoords((prev) => ({ ...prev, [ds.nodeId]: { x: nextX, y: nextY } }));
    };

    const onUp = () => {
      const ds = dragStateRef.current;
      dragStateRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (!ds) return;
      if (ds.moved) {
        setLiveDragCoords((prev) => {
          const finalPos = prev[ds.nodeId];
          if (finalPos) {
            updateKnowledgeNodePosition(ds.nodeId, finalPos.x, finalPos.y);
          }
          const copy = { ...prev };
          delete copy[ds.nodeId];
          return copy;
        });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleNodeClick = (node: KnowledgeNode) => {
    if (linkMode) {
      if (!linkSourceId) {
        setLinkSourceId(node.id);
        setSelectedNodeId(node.id);
        return;
      }
      if (linkSourceId === node.id) {
        setLinkSourceId(null);
        return;
      }
      const res = toggleManualKnowledgeLink(linkSourceId, node.id);
      setNotice(
        res.action === 'added'
          ? `Linked "${allMergedNodes.find((n) => n.id === linkSourceId)?.title ?? linkSourceId}" ↔ "${node.title}"`
          : `Unlinked "${node.title}"`
      );
      setLinkSourceId(null);
      setLinkMode(false);
      setSelectedNodeId(node.id);
      return;
    }

    setSelectedNodeId(node.id);
  };

  const handleCreateNode = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const { x, y } = findOpenCoords();
    const domain: KnowledgeNode['domain'] =
      viewMode === 'research'
        ? 'research'
        : newKind === 'experiment_data' || newKind === 'literature'
          ? viewMode === 'course'
            ? 'course'
            : 'research'
          : 'course';
    const parsedTags = newTags
      .split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^#+/, ''))
      .filter(Boolean);
    const created = appendKnowledgeNode({
      title,
      kind: newKind,
      domain,
      group: newGroup.trim() || (domain === 'course' ? '課程筆記' : '研究專案'),
      tags: parsedTags.length > 0 ? parsedTags : ['Note'],
      content: newContent.trim() || title,
      x,
      y,
      linkedToolId: newKind === 'experiment_data' ? 'spreadsheet' : 'eln_lims',
    });
    setSelectedNodeId(created.id);
    setNewTitle('');
    setNewGroup('');
    setNewTags('');
    setNewContent('');
    setAddFormOpen(false);
    setNotice(`Added "${created.title}"`);
    onNoteCommitted?.();
  };

  const handleSaveInspectorEdits = () => {
    if (!selectedNode) return;
    const parsedTags = editTags
      .split(/[,，]+/)
      .map((s) => s.trim().replace(/^#+/, ''))
      .filter(Boolean);
    upsertKnowledgeNodeEdit({
      ...selectedNode,
      title: editTitle.trim() || selectedNode.title,
      group: editGroup.trim() || selectedNode.group,
      tags: parsedTags,
      content: editContent,
    });
    setNotice(t('starMapV17.saveEdits'));
    onNoteCommitted?.();
  };

  const handleSaveNodeToDiskMd = async () => {
    if (!selectedNode) return;
    const cleanTitle = (editTitle.trim() || selectedNode.title).replace(/[\\/:*?"<>|]+/g, '_');
    const fileName = cleanTitle.toLowerCase().endsWith('.md') ? cleanTitle : `${cleanTitle}.md`;
    const parsedTags = editTags
      .split(/[,，]+/)
      .map((s) => s.trim().replace(/^#+/, ''))
      .filter(Boolean);
    const mdDoc = [
      `# ${editTitle.trim() || selectedNode.title}`,
      '',
      `- **Group**: ${editGroup.trim() || selectedNode.group}`,
      `- **Tags**: ${parsedTags.map((tg) => `#${tg}`).join(' ')}`,
      '',
      editContent,
      '',
    ].join('\n');
    const saved = await saveFileToWorkspaceDisk({
      name: fileName,
      folderPath: '/文書與發表',
      studioToolId: 'eln_lims',
      textContent: mdDoc,
      tags: parsedTags.length > 0 ? parsedTags : ['StarMap', 'Note'],
      metaSummary: `Star Map Note · ${editGroup.trim() || selectedNode.group}`,
    });
    setNotice(t('starMapV17.savedToDiskToast', { name: saved.name }));
    onNoteCommitted?.();
  };

  const handleOpenSelectedInStudio = () => {
    if (!selectedNode) return;
    if (selectedNode.vaultFileId && onOpenVaultFile) {
      const vf = vaultFiles.find((f) => f.id === selectedNode.vaultFileId);
      if (vf) {
        onOpenVaultFile(vf);
        return;
      }
    }
    const mappedExplorerId = mapStarNodeToExplorerId(selectedNode.id);
    onOpenToolInWorkspace(selectedNode.linkedToolId ?? 'eln_lims', mappedExplorerId);
  };

  const handleToggleInDerivation = (nodeId: string) => {
    if (derivationPathIds.includes(nodeId)) {
      onChangeDerivationPath(derivationPathIds.filter((id) => id !== nodeId));
    } else {
      onChangeDerivationPath([...derivationPathIds, nodeId]);
    }
  };

  // SciData & RIS Import handlers (preserved for scientific query & E2E Test #1)
  const handleRunSciDataImport = async () => {
    const cleanPersonal = sciPersonalKey.trim();
    const personalEnterprise = cleanPersonal
      ? { csd: cleanPersonal, reaxys: cleanPersonal, scifinder: cleanPersonal, mp: cleanPersonal }
      : undefined;
    try {
      const r = await fetch('/api/v1/ecosystem/scidata-query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formulaOrSmiles: sciFormula,
          domain: sciDomain,
          workspaceMode: sciCredMode,
          enterpriseKeys: personalEnterprise,
        }),
      });
      if (r.ok) {
        setSciResult(await r.json());
        return;
      }
    } catch {
      // fallback
    }
    setSciResult(
      queryUnifiedSciData({
        formulaOrSmiles: sciFormula,
        domain: sciDomain,
        enterpriseKeys: personalEnterprise,
      })
    );
  };

  const handleAddSciNodeToStarMap = () => {
    if (!sciResult) return;
    const { x, y } = findOpenCoords();
    const s = sciResult.suggestedStarNode;
    const created = appendKnowledgeNode({
      id: `${s.id}-${Date.now().toString(36)}`,
      title: s.title,
      kind: 'experiment_data',
      domain: viewMode === 'course' ? 'course' : 'research',
      group: 'SciData Gateway',
      tags: ['SciData', sciDomain, sciFormula.trim() || 'Compound'],
      content: `${s.text} (OPTIMADE: ${sciResult.optimadeFilter})`,
      x,
      y,
      linkedToolId: 'chem_sketch',
    });
    onChangeDerivationPath([...derivationPathIds, created.id]);
    setSelectedNodeId(created.id);
    setImportOpen(false);
    setNotice(`Added "${created.title}"`);
  };

  const handleImportRisToStarMap = async () => {
    if (!risInput.trim()) return;
    let parsed = parseRisToStarMapNodes(risInput);
    try {
      const r = await fetch('/api/v1/ecosystem/ris-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ risText: risInput }),
      });
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d.nodes) && d.nodes.length > 0) parsed = d.nodes;
      }
    } catch {
      // fallback to local parsed
    }
    if (parsed.length === 0) return;
    const { x, y } = findOpenCoords();
    const first = parsed[0];
    const created = appendKnowledgeNode({
      id: `${first.id}-${Date.now().toString(36)}`,
      title: first.bibtexKey,
      kind: 'literature',
      domain: viewMode === 'course' ? 'course' : 'research',
      group: 'Literature / RIS',
      tags: ['Literature', String(first.year)],
      content: `${first.title} — ${first.authors.join(', ')} (${first.year}) ${first.citeMacro}`,
      x,
      y,
      linkedToolId: 'manuscripts',
    });
    onChangeDerivationPath([...derivationPathIds, created.id]);
    setSelectedNodeId(created.id);
    setImportOpen(false);
    setNotice(`Imported "${created.title}"`);
  };

  const handleSyncToExplorer = () => {
    setNotice(t('derivation.syncedToast', { count: derivationSteps.length }));
    onSyncClustersToWorkbench();
  };

  const kindLabel = (kind: KnowledgeNodeKind): string => {
    const map: Record<KnowledgeNodeKind, string> = {
      course_note: t('starMapV17.kindCourseNote'),
      concept: t('starMapV17.kindConcept'),
      exam_focus: t('starMapV17.kindExamFocus'),
      experiment_data: t('starMapV17.kindExperiment'),
      literature: t('starMapV17.kindLiterature'),
      workspace_file: t('starMapV17.kindWorkspaceFile'),
    };
    return map[kind];
  };

  const wikiLinksInSelected = useMemo(
    () => extractWikiLinks(editContent),
    [editContent]
  );

  return (
    <div
      data-testid="star-map-derivation-page"
      className="mx-auto max-w-[1600px] space-y-3 py-2"
    >
      {/* Top Header + 4-Mode View Switcher + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t('derivation.title')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('derivation.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 4-Mode Universal Knowledge Switcher */}
          <div
            role="tablist"
            aria-label="Star Map View Mode"
            className="inline-flex border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950"
          >
            {(
              [
                { id: 'course', label: t('starMapV17.modeCourse') },
                { id: 'research', label: t('starMapV17.modeResearch') },
                { id: 'workspace', label: t('starMapV17.modeWorkspace') },
                { id: 'all', label: t('starMapV17.modeAll') },
              ] as { id: KnowledgeViewMode; label: string }[]
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                role="tab"
                aria-selected={viewMode === mode.id}
                data-testid={`starmap-mode-${mode.id}`}
                onClick={() => {
                  setViewMode(mode.id);
                  setActiveTag('');
                }}
                className={`px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  viewMode === mode.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="starmap-add-node-btn"
            onClick={() => setAddFormOpen((prev) => !prev)}
            className="bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-cyan-600 dark:hover:bg-cyan-500"
          >
            {t('starMapV17.addNodeBtn')}
          </button>

          <button
            type="button"
            data-testid="starmap-link-mode-btn"
            onClick={() => {
              setLinkMode((prev) => !prev);
              setLinkSourceId(null);
            }}
            className={`border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              linkMode
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950/50 dark:text-emerald-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {linkMode ? t('starMapV17.linkModeActive') : t('starMapV17.linkModeBtn')}
          </button>

          <button
            type="button"
            data-testid="starmap-scidata-import-btn"
            onClick={() => setImportOpen((prev) => !prev)}
            className={`border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              importOpen
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/40 dark:text-cyan-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {t('v7Gateway.importButton')}
          </button>

          <button
            type="button"
            data-testid="sync-clusters-to-explorer-btn"
            onClick={handleSyncToExplorer}
            className="bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            {t('derivation.syncToExplorerBtn')}
          </button>
        </div>
      </div>

      {/* Inline Add New Note / Concept Node Form */}
      {addFormOpen && (
        <form
          data-testid="starmap-new-node-form"
          onSubmit={handleCreateNode}
          className="grid grid-cols-1 gap-3 border border-slate-300 bg-white p-4 shadow-xs md:grid-cols-12 dark:border-slate-700 dark:bg-slate-900"
        >
          <label className="space-y-1 text-xs md:col-span-4">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {t('starMapV17.formTitle')}
            </span>
            <input
              type="text"
              required
              data-testid="starmap-new-node-title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t('starMapV17.formTitlePlaceholder')}
              className="w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="space-y-1 text-xs md:col-span-2">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {t('starMapV17.formKind')}
            </span>
            <select
              data-testid="starmap-new-node-kind"
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as KnowledgeNodeKind)}
              className="w-full border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="course_note">{t('starMapV17.kindCourseNote')}</option>
              <option value="concept">{t('starMapV17.kindConcept')}</option>
              <option value="exam_focus">{t('starMapV17.kindExamFocus')}</option>
              <option value="experiment_data">{t('starMapV17.kindExperiment')}</option>
              <option value="literature">{t('starMapV17.kindLiterature')}</option>
            </select>
          </label>
          <label className="space-y-1 text-xs md:col-span-3">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {t('starMapV17.formGroup')}
            </span>
            <input
              type="text"
              data-testid="starmap-new-node-group"
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value)}
              placeholder={t('starMapV17.formGroupPlaceholder')}
              className="w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="space-y-1 text-xs md:col-span-3">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {t('starMapV17.formTags')}
            </span>
            <input
              type="text"
              data-testid="starmap-new-node-tags"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder={t('starMapV17.formTagsPlaceholder')}
              className="w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="space-y-1 text-xs md:col-span-9">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {t('starMapV17.formContent')}
            </span>
            <textarea
              rows={2}
              data-testid="starmap-new-node-content"
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder={t('starMapV17.formContentPlaceholder')}
              className="w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <div className="flex items-end justify-end gap-2 md:col-span-3">
            <button
              type="button"
              onClick={() => setAddFormOpen(false)}
              className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t('starMapV17.cancel')}
            </button>
            <button
              type="submit"
              data-testid="starmap-new-node-submit"
              className="bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              {t('starMapV17.createConfirm')}
            </button>
          </div>
        </form>
      )}

      {/* SciData & RIS Import Popover */}
      {importOpen && (
        <div
          data-testid="starmap-scidata-popover"
          className="grid grid-cols-1 gap-4 border border-blue-200 bg-white p-4 shadow-sm lg:grid-cols-2 dark:border-cyan-900 dark:bg-slate-900"
        >
          <div className="space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {t('v7Gateway.popoverTitle')}
              </span>
              <div className="inline-flex border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setSciCredMode('org-cloud')}
                  className={`px-2 py-0.5 text-[10px] font-medium ${
                    sciCredMode === 'org-cloud'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-500'
                  }`}
                >
                  {t('v7Gateway.credModeOrg')}
                </button>
                <button
                  type="button"
                  onClick={() => setSciCredMode('personal-byok')}
                  className={`px-2 py-0.5 text-[10px] font-medium ${
                    sciCredMode === 'personal-byok'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-500'
                  }`}
                >
                  {t('v7Gateway.credModePersonal')}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                data-testid="starmap-scidata-formula"
                value={sciFormula}
                onChange={(e) => setSciFormula(e.target.value)}
                placeholder={t('v7Gateway.formulaLabel')}
                className="min-w-[140px] flex-1 border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <select
                value={sciDomain}
                onChange={(e) => setSciDomain(e.target.value as SciDataDomain)}
                className="border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="crystallography">{t('v7Gateway.domainCrystallography')}</option>
                <option value="chemistry">{t('v7Gateway.domainChemistry')}</option>
                <option value="toxicology">{t('v7Gateway.domainToxicology')}</option>
                <option value="spectra_bio">{t('v7Gateway.domainSpectraBio')}</option>
              </select>
              {sciCredMode === 'personal-byok' && (
                <input
                  type="password"
                  value={sciPersonalKey}
                  onChange={(e) => setSciPersonalKey(e.target.value)}
                  placeholder={t('v7Gateway.credPersonalKeyPlaceholder')}
                  className="w-36 border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              )}
              <button
                type="button"
                data-testid="starmap-scidata-run-btn"
                onClick={handleRunSciDataImport}
                className="bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap dark:bg-cyan-600"
              >
                {t('v7Gateway.queryBtn')}
              </button>
            </div>
            {sciResult && (
              <div className="space-y-1.5 border border-slate-200 bg-slate-50 p-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-950">
                <div className="font-mono text-cyan-700 dark:text-cyan-400">
                  {sciResult.optimadeFilter} · MW {sciResult.normalized.estimatedMw} g/mol
                </div>
                {sciResult.records[0] && (
                  <div className="text-slate-700 dark:text-slate-300">
                    <span className="font-semibold">{sciResult.records[0].title}</span> —{' '}
                    {sciResult.records[0].summary}
                  </div>
                )}
                <button
                  type="button"
                  data-testid="starmap-scidata-add-btn"
                  onClick={handleAddSciNodeToStarMap}
                  className="bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
                >
                  {t('v7Gateway.addStarBtn')}
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {t('v7Gateway.tabLit')}
              </span>
            </div>
            <textarea
              rows={3}
              value={risInput}
              onChange={(e) => setRisInput(e.target.value)}
              placeholder={t('v7Gateway.risPlaceholder')}
              className="w-full border border-slate-300 bg-white p-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="button"
              data-testid="starmap-ris-import-btn"
              onClick={handleImportRisToStarMap}
              className="border border-slate-300 bg-white px-3 py-1 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
            >
              {t('v7Gateway.parseRisBtn')}
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          data-testid="starmap-notice-banner"
          className="flex items-center justify-between border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:underline dark:text-emerald-300"
          >
            &times;
          </button>
        </div>
      )}

      {/* Main 2-Column Workspace: Left Interactive SVG Star Map (7/12) + Right Live Editor & Connections (5/12) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="space-y-3 border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          {/* Search + Tag Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              data-testid="starmap-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('starMapV17.searchPlaceholder')}
              className="min-w-[200px] flex-1 border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {t('starMapV17.statsSummary', {
                nodes: visibleNodes.length,
                edges: semanticEdges.length,
              })}
            </span>
          </div>

          {availableTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setActiveTag('')}
                className={`border px-2 py-0.5 transition-colors ${
                  activeTag === ''
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-cyan-500 dark:bg-cyan-600'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                }`}
              >
                {t('starMapV17.allTags')}
              </button>
              {availableTags.map((tg) => (
                <button
                  key={tg}
                  type="button"
                  onClick={() => setActiveTag((prev) => (prev === tg ? '' : tg))}
                  className={`border px-2 py-0.5 transition-colors ${
                    activeTag === tg
                      ? 'border-blue-600 bg-blue-50 font-semibold text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/60 dark:text-cyan-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  #{tg}
                </button>
              ))}
            </div>
          )}

          {/* Interactive Draggable Semantic SVG Star Map or Clean Empty State */}
          <div className="relative">
            <svg
              ref={svgRef}
              data-testid="page2-starmap-svg"
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="w-full select-none border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
            >
              {/* Subtle coordinate grid */}
              <defs>
                <pattern id="starmap-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path
                    d="M 40 0 L 0 0 0 40"
                    fill="none"
                    stroke="#cbd5e1"
                    strokeOpacity="0.25"
                    strokeWidth="0.6"
                  />
                </pattern>
              </defs>
              <rect width={SVG_W} height={SVG_H} fill="url(#starmap-grid)" />

              {/* Semantic & Manual Edges */}
              {semanticEdges.map((edge) => {
                const u = visibleNodes.find((n) => n.id === edge.source);
                const v = visibleNodes.find((n) => n.id === edge.target);
                if (!u || !v) return null;
                const touchesFocus =
                  selectedNode && (u.id === selectedNode.id || v.id === selectedNode.id);
                const strokeColor = edge.manual
                  ? '#059669'
                  : edge.wikiLink
                    ? '#2563eb'
                    : touchesFocus
                      ? '#0284c7'
                      : '#94a3b8';
                const strokeWidth = Math.max(1.2, Math.min(3.8, 1 + edge.weight * 3.2));
                return (
                  <g key={edge.id} data-testid="starmap-semantic-edge" data-weight={edge.weight}>
                    <line
                      x1={u.x}
                      y1={u.y}
                      x2={v.x}
                      y2={v.y}
                      stroke={strokeColor}
                      strokeOpacity={touchesFocus ? 0.92 : edge.wikiLink || edge.manual ? 0.7 : 0.42}
                      strokeWidth={strokeWidth}
                      strokeDasharray={edge.manual ? '5 3' : undefined}
                    />
                    {touchesFocus && (
                      <text
                        x={((u.x ?? 0) + (v.x ?? 0)) / 2}
                        y={((u.y ?? 0) + (v.y ?? 0)) / 2 - 4}
                        textAnchor="middle"
                        className="fill-slate-500 font-mono text-[9px] dark:fill-slate-400"
                      >
                        {Math.round(edge.weight * 100)}%
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Nodes */}
              {visibleNodes.map((node) => {
                const isSelected = selectedNode?.id === node.id;
                const isLinkSrc = linkSourceId === node.id;
                const deg = semanticEdges.filter(
                  (e) => e.source === node.id || e.target === node.id
                ).length;
                const radius = 12 + Math.min(8, deg * 1.8);
                const labelText =
                  node.title.length > 20 ? `${node.title.slice(0, 19)}…` : node.title;
                return (
                  <g
                    key={node.id}
                    data-testid={`starmap-node-${node.id}`}
                    onPointerDown={(e) => handleNodePointerDown(e, node)}
                    onClick={() => handleNodeClick(node)}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    {(isSelected || isLinkSrc) && (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r={radius + 6}
                        fill="none"
                        stroke={isLinkSrc ? '#059669' : '#0284c7'}
                        strokeWidth={2}
                        strokeDasharray={isLinkSrc ? '4 2' : undefined}
                      />
                    )}
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={radius}
                      fill={NODE_KIND_COLORS[node.kind]}
                      stroke={isSelected ? '#0f172a' : '#ffffff'}
                      strokeWidth={isSelected ? 2.5 : 1.5}
                    />
                    <text
                      x={node.x}
                      y={(node.y ?? 0) + 3.5}
                      textAnchor="middle"
                      className="pointer-events-none fill-white font-mono text-[9px] font-bold"
                    >
                      {deg}
                    </text>
                    <text
                      x={node.x}
                      y={(node.y ?? 0) + radius + 14}
                      textAnchor="middle"
                      className="pointer-events-none fill-slate-800 text-[11px] font-medium dark:fill-slate-200"
                    >
                      {labelText}
                    </text>
                  </g>
                );
              })}
            </svg>

            {visibleNodes.length === 0 && (
              <div
                data-testid="starmap-empty-state"
                className="absolute inset-0 flex flex-col items-center justify-center bg-slate-50/85 p-6 text-center dark:bg-slate-950/85"
              >
                <div className="max-w-md space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t('starMapV17.emptyTitle')}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {t('starMapV17.emptyDesc')}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAddFormOpen(true)}
                      className="bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500"
                    >
                      {t('starMapV17.addNodeBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportOpen(true)}
                      className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {t('v7Gateway.importButton')}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Compact Legend & Drag Hint */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>{t('starMapV17.dragHint')}</span>
            <div className="flex flex-wrap items-center gap-3">
              {(
                ['course_note', 'concept', 'exam_focus', 'experiment_data', 'workspace_file'] as KnowledgeNodeKind[]
              ).map((k) => (
                <span key={k} className="inline-flex items-center gap-1">
                  <span
                    className="inline-block h-2.5 w-2.5"
                    style={{ backgroundColor: NODE_KIND_COLORS[k] }}
                  />
                  {kindLabel(k)}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Right Panel: Selected Node Live Editor + Semantic Connections + Derivation Chain */}
        <section className="flex flex-col space-y-4 lg:col-span-5">
          {/* Live Node Inspector & Markdown Editor */}
          <div
            data-testid="starmap-node-inspector"
            className="space-y-3 border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            {selectedNode ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0"
                      style={{ backgroundColor: NODE_KIND_COLORS[selectedNode.kind] }}
                    />
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      {kindLabel(selectedNode.kind)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="starmap-open-studio-btn"
                      onClick={handleOpenSelectedInStudio}
                      className="border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {t('starMapV17.openInStudio')} →
                    </button>
                    {selectedNode.custom && (
                      <button
                        type="button"
                        onClick={() => {
                          deleteCustomKnowledgeNode(selectedNode.id);
                          setNotice(`Deleted "${selectedNode.title}"`);
                        }}
                        className="border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                      >
                        {t('starMapV17.deleteNode')}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="space-y-0.5 text-[11px]">
                    <span className="text-slate-500">{t('starMapV17.formTitle')}</span>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-0.5 text-[11px]">
                    <span className="text-slate-500">{t('starMapV17.formGroup')}</span>
                    <input
                      type="text"
                      value={editGroup}
                      onChange={(e) => setEditGroup(e.target.value)}
                      className="w-full border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </label>
                </div>

                <label className="block space-y-0.5 text-[11px]">
                  <span className="text-slate-500">{t('starMapV17.formTags')}</span>
                  <input
                    type="text"
                    value={editTags}
                    onChange={(e) => setEditTags(e.target.value)}
                    className="w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                <label className="block space-y-0.5 text-[11px]">
                  <span className="text-slate-500">{t('starMapV17.formContent')}</span>
                  <textarea
                    rows={4}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    className="w-full resize-y border border-slate-300 bg-slate-50/70 p-2 text-xs leading-relaxed text-slate-900 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                {wikiLinksInSelected.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-blue-700 dark:text-cyan-300">
                    <span className="text-slate-400">[[WikiLinks]]:</span>
                    {wikiLinksInSelected.map((wl) => (
                      <span
                        key={wl}
                        className="border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] dark:border-cyan-900 dark:bg-cyan-950/40"
                      >
                        [[{wl}]]
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="starmap-save-node-btn"
                    onClick={handleSaveInspectorEdits}
                    className="bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap dark:bg-cyan-600 dark:hover:bg-cyan-500"
                  >
                    {t('starMapV17.saveEdits')}
                  </button>
                  <button
                    type="button"
                    data-testid="starmap-save-md-btn"
                    onClick={handleSaveNodeToDiskMd}
                    className="border border-blue-600 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap dark:border-cyan-500 dark:bg-cyan-950/40 dark:text-cyan-200"
                  >
                    {t('starMapV17.saveToDiskMd')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleInDerivation(selectedNode.id)}
                    className="ml-auto border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {derivationPathIds.includes(selectedNode.id) ? '− Chain' : '+ Chain'}
                  </button>
                </div>

                {/* Semantic & Manual Connections List */}
                <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t('starMapV17.semanticLinksHeading', { count: selectedEdges.length })}
                  </div>
                  {selectedEdges.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Add [[WikiLinks]], shared tags, or click &ldquo;{t('starMapV17.linkModeBtn')}&rdquo; to connect nodes.
                    </p>
                  ) : (
                    <ul className="max-h-36 space-y-1 overflow-y-auto pr-1">
                      {selectedEdges.map((edge) => {
                        const peerId =
                          edge.source === selectedNode.id ? edge.target : edge.source;
                        const peer = visibleNodes.find((n) => n.id === peerId);
                        if (!peer) return null;
                        return (
                          <li
                            key={edge.id}
                            className="flex items-center justify-between gap-2 border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedNodeId(peer.id)}
                              className="min-w-0 flex-1 truncate text-left font-medium text-slate-800 hover:text-blue-700 dark:text-slate-200 dark:hover:text-cyan-300"
                            >
                              {peer.title}
                            </button>
                            <span className="shrink-0 font-mono text-[10px] tabular-nums text-cyan-700 dark:text-cyan-400">
                              {Math.round(edge.weight * 100)}%
                            </span>
                            {edge.manual && (
                              <button
                                type="button"
                                onClick={() => toggleManualKnowledgeLink(selectedNode.id, peer.id)}
                                className="shrink-0 text-[10px] text-rose-600 hover:underline dark:text-rose-400"
                              >
                                &times;
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500">{t('starmap.selectPrompt')}</p>
            )}
          </div>

          {/* Compact Linear Derivation Path (Preserves Test #1 & SciData pinning) */}
          <div className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {t('derivation.chainTitle')}
              </h2>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] tabular-nums text-slate-500">
                  {derivationSteps.length}
                </span>
                {derivationPathIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeDerivationPath([])}
                    className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    {t('derivation.clearPath')}
                  </button>
                )}
              </div>
            </div>

            {derivationSteps.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('derivation.clickToLinkHint')}
              </p>
            ) : (
              <div
                data-testid="linear-derivation-chain"
                className="flex flex-wrap items-center gap-1.5 text-xs"
              >
                {derivationSteps.map((step, idx) => (
                  <React.Fragment key={step.nodeId}>
                    <div className="inline-flex items-center gap-1.5 border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800">
                      <span className="font-mono text-[10px] font-bold text-blue-700 dark:text-cyan-300">
                        {t('derivation.stepPrefix', { num: step.stepNumber })}
                      </span>
                      <span className="max-w-[140px] truncate font-medium text-slate-800 dark:text-slate-100">
                        {step.title}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${step.title}`}
                        onClick={() =>
                          onChangeDerivationPath(
                            derivationPathIds.filter((id) => id !== step.nodeId)
                          )
                        }
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-100"
                      >
                        &times;
                      </button>
                    </div>
                    {idx < derivationSteps.length - 1 && (
                      <span className="font-mono text-slate-400">→</span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
