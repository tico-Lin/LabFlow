// SPDX-License-Identifier: GPL-3.0-or-later

export type ProgressiveStage = 'day0-seed' | 'active-briefing' | 'mature-cockpit';

export type WorkspaceToolId =
  | 'workbench'
  | 'graph_studio'
  | 'spreadsheet'
  | 'eln_lims'
  | 'word_docs'
  | 'starmap'
  | 'manuscripts'
  | 'slides_poster'
  | 'code_studio'
  | 'chem_sketch'
  | 'image_editor'
  | 'photo_studio'
  | 'cad_studio'
  | 'video_director'
  | 'console';

export interface HomeInteractionMetrics {
  experimentsCreated: number;
  filesOpened: number;
  notesCommitted: number;
  agentRuns: number;
}

export interface SelfTaskItem {
  id: string;
  title: string;
  sampleCode?: string;
  targetTool: WorkspaceToolId;
  done: boolean;
  dueLabel: string;
}

export interface PeerPiRequestItem {
  id: string;
  fromName: string;
  fromRole: 'PI' | 'Colleague' | 'Student';
  summary: string;
  targetTool: WorkspaceToolId;
  targetFile?: string;
  resolved: boolean;
  replyText?: string;
  timestamp: string;
}

export interface AgentSuggestionItem {
  id: string;
  title: string;
  rationale: string;
  scheduleLabel: string;
  priority: 'Immediate' | 'Scheduled';
  targetTool: WorkspaceToolId;
  status: 'suggested' | 'scheduled' | 'completed' | 'dismissed';
}

export interface HomeCommentItem {
  id: string;
  author: string;
  roleLabel: string;
  body: string;
  timestamp: string;
  contextRef?: string;
}

export type HomeCardKind =
  | 'self_tasks'
  | 'peer_requests'
  | 'agent_queue'
  | 'instrument_pulse'
  | 'recent_notes'
  | 'team_dialogue';

export interface HomeCardDescriptor {
  id: HomeCardKind;
  title: string;
  subtitle: string;
  defaultWidthPx: number;
  minWidthPx: number;
  maxWidthPx: number;
  defaultMinHeightPx: number;
  priorityWeight: number;
  revealedAtStage: ProgressiveStage;
}

export function computeUsageScore(metrics: HomeInteractionMetrics): number {
  return (
    metrics.experimentsCreated * 3 +
    metrics.filesOpened * 2 +
    metrics.notesCommitted * 2 +
    metrics.agentRuns * 2
  );
}

export function computeProgressiveStage(
  metrics: HomeInteractionMetrics,
  override?: ProgressiveStage | 'auto'
): ProgressiveStage {
  if (override && override !== 'auto') return override;
  const score = computeUsageScore(metrics);
  if (score <= 0) return 'day0-seed';
  if (score < 10) return 'active-briefing';
  return 'mature-cockpit';
}

export function getProgressiveHomeCards(params: {
  metrics: HomeInteractionMetrics;
  selfTasks: SelfTaskItem[];
  peerRequests: PeerPiRequestItem[];
  agentSuggestions: AgentSuggestionItem[];
  comments: HomeCommentItem[];
  stageOverride?: ProgressiveStage | 'auto';
}): {
  stage: ProgressiveStage;
  usageScore: number;
  cards: HomeCardDescriptor[];
} {
  const stage = computeProgressiveStage(params.metrics, params.stageOverride);
  const usageScore = computeUsageScore(params.metrics);

  if (stage === 'day0-seed') {
    return { stage, usageScore, cards: [] };
  }

  const pendingTasks = params.selfTasks.filter((t) => !t.done).length;
  const openRequests = params.peerRequests.filter((r) => !r.resolved).length;
  const activeAgent = params.agentSuggestions.filter((a) => a.status !== 'dismissed').length;

  const briefingCards: HomeCardDescriptor[] = [];

  // Always reveal core 3 briefing cards if stage >= active-briefing (ordered by live urgency)
  briefingCards.push({
    id: 'self_tasks',
    title: 'My Assigned Matters',
    subtitle: `${pendingTasks} active · Self-queued calibration & bench follow-ups`,
    defaultWidthPx: 390,
    minWidthPx: 270,
    maxWidthPx: 760,
    defaultMinHeightPx: 220,
    priorityWeight: pendingTasks > 0 ? 90 : 40,
    revealedAtStage: 'active-briefing',
  });

  briefingCards.push({
    id: 'peer_requests',
    title: 'PI, Colleague & Student Requests',
    subtitle: `${openRequests} open · Reviews, beamline requests & sign-off pings`,
    defaultWidthPx: 440,
    minWidthPx: 280,
    maxWidthPx: 820,
    defaultMinHeightPx: 220,
    priorityWeight: openRequests > 0 ? 95 : 45,
    revealedAtStage: 'active-briefing',
  });

  briefingCards.push({
    id: 'agent_queue',
    title: 'Agent Recommendations & Schedule',
    subtitle: `${activeAgent} queued · Antigraity pre-checks & idle background runs`,
    defaultWidthPx: 360,
    minWidthPx: 270,
    maxWidthPx: 760,
    defaultMinHeightPx: 220,
    priorityWeight: activeAgent > 0 ? 85 : 35,
    revealedAtStage: 'active-briefing',
  });

  if (stage === 'mature-cockpit') {
    briefingCards.push({
      id: 'instrument_pulse',
      title: 'Pinned Instrument Dashboards',
      subtitle: 'Frequent live plots · Electrochem CV/PEIS, Synchrotron XAS & XPS Mn 2p',
      defaultWidthPx: 460,
      minWidthPx: 300,
      maxWidthPx: 860,
      defaultMinHeightPx: 210,
      priorityWeight: 70 + Math.min(20, params.metrics.filesOpened),
      revealedAtStage: 'mature-cockpit',
    });

    briefingCards.push({
      id: 'recent_notes',
      title: 'Active ELN Notes & Drafts',
      subtitle: 'SHA-256 revision logs · Recent observations & [[WikiLinks]]',
      defaultWidthPx: 370,
      minWidthPx: 270,
      maxWidthPx: 760,
      defaultMinHeightPx: 200,
      priorityWeight: 65 + Math.min(20, params.metrics.notesCommitted * 2),
      revealedAtStage: 'mature-cockpit',
    });

    briefingCards.push({
      id: 'team_dialogue',
      title: 'Lab Comments & Dialogue',
      subtitle: `${params.comments.length} messages · Inline thread across samples & spectra`,
      defaultWidthPx: 410,
      minWidthPx: 280,
      maxWidthPx: 820,
      defaultMinHeightPx: 210,
      priorityWeight: 60,
      revealedAtStage: 'mature-cockpit',
    });
  }

  briefingCards.sort((a, b) => b.priorityWeight - a.priorityWeight);
  return { stage, usageScore, cards: briefingCards };
}

// ============================================================================
// Origin-Style Dynamic Explorer & 2D/3D Star-Map Mind-Map Context Engine
// ============================================================================

export interface ExplorerGraphNode {
  id: string;
  label: string;
  category: 'instrument' | 'notebook' | 'office' | 'code' | 'chem' | 'image' | 'sample' | 'console';
  targetTool: WorkspaceToolId;
  subDomain?: string;
  fileHint?: string;
  isOpen?: boolean;
}

export interface ExplorerGraphEdge {
  source: string;
  target: string;
  relation: string;
}

export interface PositionedMindMapNode extends ExplorerGraphNode {
  x: number;
  y: number;
  zDepth: number;
  scale: number;
  hopDistance: number; // 0 = focused center, 1 = direct link, 2 = indirect
  relationToFocus?: string;
}

export const DEFAULT_EXPLORER_NODES: ExplorerGraphNode[] = [
  {
    id: 'ctx-eclab-peis',
    label: 'Electrochem_PEIS.mpr',
    category: 'instrument',
    targetTool: 'workbench',
    subDomain: 'electrochem',
    fileHint: 'workspace/spectra/Electrochem_PEIS.mpr',
  },
  {
    id: 'ctx-eclab-gcd',
    label: 'Electrochem_GCD.mpr',
    category: 'instrument',
    targetTool: 'workbench',
    subDomain: 'electrochem',
    fileHint: 'workspace/spectra/Electrochem_GCD.mpr',
  },
  {
    id: 'ctx-xrd-lab6',
    label: 'Reference_XRD_Pattern.dat',
    category: 'instrument',
    targetTool: 'workbench',
    subDomain: 'xrd',
    fileHint: 'workspace/xrd/Reference_XRD_Pattern.dat',
  },
  {
    id: 'ctx-xas-mno',
    label: 'Reference_XAS_Spectrum.dat',
    category: 'instrument',
    targetTool: 'workbench',
    subDomain: 'xas',
    fileHint: 'workspace/xas/Reference_XAS_Spectrum.dat',
  },
  {
    id: 'ctx-xps-mn2p',
    label: 'Reference_XPS_Survey.vms',
    category: 'instrument',
    targetTool: 'workbench',
    subDomain: 'xps',
    fileHint: 'workspace/xps/Reference_XPS_Survey.vms',
  },
  {
    id: 'ctx-sheet-dag',
    label: 'Data Workbook & Curve Fit',
    category: 'office',
    targetTool: 'spreadsheet',
  },
  {
    id: 'ctx-eln-sample',
    label: 'Lab Notebook Entry #01',
    category: 'notebook',
    targetTool: 'eln_lims',
  },
  {
    id: 'ctx-latex-manuscript',
    label: 'Research_Manuscript.tex',
    category: 'office',
    targetTool: 'manuscripts',
  },
  {
    id: 'ctx-code-py',
    label: 'NumPy / Fit Script Lab',
    category: 'code',
    targetTool: 'code_studio',
  },
  {
    id: 'ctx-chem-des',
    label: 'Molecular Structure Sketch',
    category: 'chem',
    targetTool: 'chem_sketch',
  },
  {
    id: 'ctx-img-sem',
    label: 'Microscopy Image Editor',
    category: 'image',
    targetTool: 'image_editor',
    fileHint: 'workspace/sem/SEM_Reference_01.tif',
  },
  {
    id: 'ctx-starmap-full',
    label: 'Knowledge Star Map',
    category: 'sample',
    targetTool: 'starmap',
  },
];

export const DEFAULT_EXPLORER_EDGES: ExplorerGraphEdge[] = [
  { source: 'ctx-eclab-peis', target: 'ctx-eclab-gcd', relation: 'Shared Dataset' },
  { source: 'ctx-eclab-peis', target: 'ctx-eln-sample', relation: 'Impedance Reference' },
  { source: 'ctx-eclab-gcd', target: 'ctx-sheet-dag', relation: 'Bloodline massMg -> C_int' },
  { source: 'ctx-eclab-gcd', target: 'ctx-latex-manuscript', relation: 'Table 1 Metrics' },
  { source: 'ctx-eclab-gcd', target: 'ctx-code-py', relation: 'Integral & Gradient Script' },
  { source: 'ctx-xps-mn2p', target: 'ctx-sheet-dag', relation: 'C 1s Shift Column' },
  { source: 'ctx-xps-mn2p', target: 'ctx-xas-mno', relation: 'Core-Level Cross-Check' },
  { source: 'ctx-xas-mno', target: 'ctx-eln-sample', relation: 'Experiment Log' },
  { source: 'ctx-xrd-lab6', target: 'ctx-img-sem', relation: 'Phase & Morphology' },
  { source: 'ctx-eln-sample', target: 'ctx-chem-des', relation: 'Molecular Structure Link' },
  { source: 'ctx-eln-sample', target: 'ctx-starmap-full', relation: '[[WikiLinks]] Hub' },
  { source: 'ctx-latex-manuscript', target: 'ctx-starmap-full', relation: 'Bibliography Graph' },
  { source: 'ctx-chem-des', target: 'ctx-img-sem', relation: 'Structure & Surface' },
];

export function computeDynamicExplorerContext(params: {
  focusedNodeId: string;
  openToolIds: WorkspaceToolId[];
  nodes?: ExplorerGraphNode[];
  edges?: ExplorerGraphEdge[];
  width?: number;
  height?: number;
  azimuthDeg?: number;
  tiltDeg?: number;
}): {
  focusedNode: ExplorerGraphNode;
  directLinks: { node: ExplorerGraphNode; relation: string }[];
  secondaryNodes: ExplorerGraphNode[];
  mindMapNodes: PositionedMindMapNode[];
  mindMapEdges: { source: string; target: string; relation: string; active: boolean }[];
} {
  const nodes = (params.nodes ?? DEFAULT_EXPLORER_NODES).map((n) => ({
    ...n,
    isOpen: params.openToolIds.includes(n.targetTool),
  }));
  const edges = params.edges ?? DEFAULT_EXPLORER_EDGES;
  const width = params.width ?? 280;
  const height = params.height ?? 210;
  const azimuthRad = ((params.azimuthDeg ?? 18) * Math.PI) / 180;
  const tiltRad = ((params.tiltDeg ?? 24) * Math.PI) / 180;

  const focusedNode =
    nodes.find((n) => n.id === params.focusedNodeId) ??
    nodes.find((n) => params.openToolIds.includes(n.targetTool)) ??
    nodes[0];

  const directMap = new Map<string, string>();
  for (const e of edges) {
    if (e.source === focusedNode.id) directMap.set(e.target, e.relation);
    else if (e.target === focusedNode.id) directMap.set(e.source, e.relation);
  }

  const directLinks = nodes
    .filter((n) => directMap.has(n.id))
    .map((n) => ({ node: n, relation: directMap.get(n.id)! }));

  const secondaryNodes = nodes.filter(
    (n) => n.id !== focusedNode.id && !directMap.has(n.id)
  );

  // Project radial 3D sphere/orbit centered at focusedNode -> 2D SVG coordinates
  const cx = width / 2;
  const cy = height / 2;
  const rx = width * 0.34;
  const ry = height * 0.34;

  const positioned: PositionedMindMapNode[] = [];
  positioned.push({
    ...focusedNode,
    x: Number(cx.toFixed(1)),
    y: Number(cy.toFixed(1)),
    zDepth: 1.0,
    scale: 1.15,
    hopDistance: 0,
    relationToFocus: 'Focused',
  });

  const ring1Count = Math.max(1, directLinks.length);
  directLinks.forEach((link, idx) => {
    const theta = (2 * Math.PI * idx) / ring1Count + azimuthRad;
    const phi = ((idx % 2 === 0 ? 1 : -1) * 0.38) + tiltRad * 0.4;
    const x3 = Math.cos(theta) * Math.cos(phi);
    const y3 = Math.sin(theta) * Math.cos(phi);
    const z3 = Math.sin(phi);
    const persp = 1 / (1 - z3 * 0.28);
    positioned.push({
      ...link.node,
      x: Number((cx + x3 * rx * persp).toFixed(1)),
      y: Number((cy + y3 * ry * persp).toFixed(1)),
      zDepth: Number(((z3 + 1) / 2).toFixed(3)),
      scale: Number((0.88 + (z3 + 1) * 0.1).toFixed(3)),
      hopDistance: 1,
      relationToFocus: link.relation,
    });
  });

  // Also include up to 4 open-window peripheral nodes on outer orbit
  const outerCandidates = secondaryNodes.filter((n) => n.isOpen).slice(0, 4);
  const outerCount = Math.max(1, outerCandidates.length);
  outerCandidates.forEach((n, idx) => {
    const theta = (2 * Math.PI * idx) / outerCount + azimuthRad + 0.55;
    const x3 = Math.cos(theta) * 1.24;
    const y3 = Math.sin(theta) * 1.24;
    positioned.push({
      ...n,
      x: Number(Math.max(24, Math.min(width - 24, cx + x3 * rx)).toFixed(1)),
      y: Number(Math.max(20, Math.min(height - 20, cy + y3 * ry)).toFixed(1)),
      zDepth: 0.25,
      scale: 0.78,
      hopDistance: 2,
    });
  });

  const includedIds = new Set(positioned.map((p) => p.id));
  const mindMapEdges = edges
    .filter((e) => includedIds.has(e.source) && includedIds.has(e.target))
    .map((e) => ({
      ...e,
      active: e.source === focusedNode.id || e.target === focusedNode.id,
    }));

  return {
    focusedNode,
    directLinks,
    secondaryNodes,
    mindMapNodes: positioned,
    mindMapEdges,
  };
}

// ============================================================================
// v6.2 Dual-Mode Data Explorer (Star-Topology Cluster Tree <-> Origin Classic)
// ============================================================================

export type ExplorerTreeMode = 'star-cluster' | 'origin-classic';

export interface TreeClusterFolder {
  id: string;
  title: string;
  titleKey: 'clusterSampleA' | 'clusterMofElectrolyte' | 'clusterSynchrotronXps' | 'clusterActivePath';
  sampleTag: string;
  similarityPct: number;
  highlightInPath: boolean;
  nodes: ExplorerGraphNode[];
}

export interface OriginClassicFolder {
  id:
    | '01_spectra'
    | '02_workbooks'
    | '03_microscopy'
    | '04_chemdraw'
    | '05_code'
    | '06_latex_eln';
  folderName: string;
  subtitle: string;
  nodes: ExplorerGraphNode[];
  driveFiles: { id: string; name: string; domainHint: string }[];
}

export interface DerivationStepSummary {
  stepNumber: number;
  nodeId: string;
  title: string;
  kind: 'note' | 'sample' | 'spectrum' | 'zotero' | 'conclusion';
  explorerNodeId?: string;
}

const STAR_NODE_TO_EXPLORER_MAP: Record<string, string> = {
  'spec-peis-0519': 'ctx-eclab-peis',
  'spec-gcd-mn': 'ctx-eclab-gcd',
  'spec-xrd-lab6': 'ctx-xrd-lab6',
  'spec-xas-mno': 'ctx-xas-mno',
  'spec-xps-mn2p': 'ctx-xps-mn2p',
  'sample-a': 'ctx-eclab-gcd',
  'sample-mof-host': 'ctx-chem-des',
  'note-eln-01': 'ctx-eln-sample',
  'manuscript-research': 'ctx-latex-manuscript',
  'sem-jeol-11': 'ctx-img-sem',
  'sheet-origin-dag': 'ctx-sheet-dag',
  'script-numpy-fit': 'ctx-code-py',
};

export function mapStarNodeToExplorerId(starNodeId: string): string | undefined {
  if (STAR_NODE_TO_EXPLORER_MAP[starNodeId]) return STAR_NODE_TO_EXPLORER_MAP[starNodeId];
  const lower = starNodeId.toLowerCase();
  if (lower.includes('peis') || lower.includes('eis')) return 'ctx-eclab-peis';
  if (lower.includes('gcd') || lower.includes('sample-a') || lower.includes('sample_a') || lower.includes('dunn')) return 'ctx-eclab-gcd';
  if (lower.includes('xrd') || lower.includes('lab6')) return 'ctx-xrd-lab6';
  if (lower.includes('xas') || lower.includes('beamline') || lower.includes('mno')) return 'ctx-xas-mno';
  if (lower.includes('xps') || lower.includes('c1s')) return 'ctx-xps-mn2p';
  if (lower.includes('chem') || lower.includes('mof') || lower.includes('coord')) return 'ctx-chem-des';
  if (lower.includes('sem') || lower.includes('tif')) return 'ctx-img-sem';
  if (lower.includes('latex') || lower.includes('tex') || lower.includes('conclusion')) return 'ctx-latex-manuscript';
  if (lower.includes('sheet') || lower.includes('dag')) return 'ctx-sheet-dag';
  if (lower.includes('code') || lower.includes('py')) return 'ctx-code-py';
  if (lower.includes('note') || lower.includes('eln')) return 'ctx-eln-sample';
  return undefined;
}

export function buildLinearDerivationChain(params: {
  pathIds: string[];
  starNodes: { id: string; title: string; kind: string }[];
}): DerivationStepSummary[] {
  const nodeMap = new Map(params.starNodes.map((n) => [n.id, n]));
  const steps: DerivationStepSummary[] = [];
  params.pathIds.forEach((id, idx) => {
    const found = nodeMap.get(id);
    if (!found) return;
    const rawKind = found.kind;
    const kind: DerivationStepSummary['kind'] =
      rawKind === 'conclusion' ||
      rawKind === 'sample' ||
      rawKind === 'spectrum' ||
      rawKind === 'zotero'
        ? rawKind
        : 'note';
    steps.push({
      stepNumber: idx + 1,
      nodeId: found.id,
      title: found.title,
      kind,
      explorerNodeId: mapStarNodeToExplorerId(found.id),
    });
  });
  return steps;
}

export function buildStarClusterTree(params: {
  nodes?: ExplorerGraphNode[];
  edges?: ExplorerGraphEdge[];
  derivationPathIds?: string[];
  focusedNodeId?: string;
  bloodlineSample?: string;
}): TreeClusterFolder[] {
  const nodes = params.nodes ?? DEFAULT_EXPLORER_NODES;
  const edges = params.edges ?? DEFAULT_EXPLORER_EDGES;
  const pathSet = new Set(
    (params.derivationPathIds ?? []).map((id) => mapStarNodeToExplorerId(id) ?? id)
  );

  // Build adjacency map for edge-weighted community affinity
  const neighbors = new Map<string, Set<string>>();
  for (const n of nodes) neighbors.set(n.id, new Set());
  for (const e of edges) {
    neighbors.get(e.source)?.add(e.target);
    neighbors.get(e.target)?.add(e.source);
  }

  const seeds: {
    id: string;
    title: string;
    titleKey: TreeClusterFolder['titleKey'];
    sampleTag: string;
    anchors: Set<string>;
    baseSimilarity: number;
  }[] = [
    {
      id: 'cluster-sample-a',
      title: 'Electrochemistry & Data Analysis',
      titleKey: 'clusterSampleA',
      sampleTag: params.bloodlineSample || 'EXP-01',
      anchors: new Set([
        'ctx-eclab-peis',
        'ctx-eclab-gcd',
        'ctx-sheet-dag',
        'ctx-code-py',
        'ctx-latex-manuscript',
      ]),
      baseSimilarity: 92,
    },
    {
      id: 'cluster-mof-electrolyte',
      title: 'Notes, Structures & Microscopy',
      titleKey: 'clusterMofElectrolyte',
      sampleTag: 'Workspace',
      anchors: new Set([
        'ctx-eln-sample',
        'ctx-chem-des',
        'ctx-img-sem',
        'ctx-starmap-full',
      ]),
      baseSimilarity: 88,
    },
    {
      id: 'cluster-synchrotron-xps',
      title: 'Diffraction & Spectroscopy Calibration',
      titleKey: 'clusterSynchrotronXps',
      sampleTag: 'Spectroscopy',
      anchors: new Set(['ctx-xrd-lab6', 'ctx-xas-mno', 'ctx-xps-mn2p']),
      baseSimilarity: 85,
    },
  ];

  // Assign each node to the highest-affinity seed based on anchors + 1-hop graph edges + path affinity
  const assigned = new Map<string, ExplorerGraphNode[]>(seeds.map((s) => [s.id, []]));

  for (const node of nodes) {
    let bestSeedId = seeds[0].id;
    let bestScore = -1;
    const nodeNbrs = neighbors.get(node.id) ?? new Set<string>();

    for (const seed of seeds) {
      let score = seed.anchors.has(node.id) ? 10 : 0;
      for (const nbr of nodeNbrs) {
        if (seed.anchors.has(nbr)) score += 2.5;
        if (pathSet.has(nbr) && seed.anchors.has(nbr)) score += 1.5;
      }
      if (params.focusedNodeId === node.id && seed.anchors.has(node.id)) {
        score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSeedId = seed.id;
      }
    }
    assigned.get(bestSeedId)!.push(node);
  }

  const folders: TreeClusterFolder[] = seeds.map((seed) => {
    const clusterNodes = assigned.get(seed.id) ?? [];
    const pathMatches = clusterNodes.filter((n) => pathSet.has(n.id)).length;
    const internalEdges = edges.filter(
      (e) =>
        clusterNodes.some((n) => n.id === e.source) &&
        clusterNodes.some((n) => n.id === e.target)
    ).length;
    const densityBonus = Math.min(5, Math.round(internalEdges * 0.8));
    const pathBonus = pathMatches > 0 ? Math.min(7, pathMatches * 3) : 0;
    const similarityPct = Math.min(99, seed.baseSimilarity + densityBonus + pathBonus);

    return {
      id: seed.id,
      title: seed.title,
      titleKey: seed.titleKey,
      sampleTag: seed.sampleTag,
      similarityPct,
      highlightInPath: pathMatches > 0,
      nodes: clusterNodes,
    };
  });

  // If user selected a derivation path spanning >= 2 mapped Explorer nodes, also surface an Active Derivation Cluster
  if (pathSet.size >= 2) {
    const pathNodes = nodes.filter((n) => pathSet.has(n.id));
    if (pathNodes.length >= 2) {
      folders.unshift({
        id: 'cluster-active-path',
        title: 'Active Star-Map Derivation Chain',
        titleKey: 'clusterActivePath',
        sampleTag: `${pathNodes.length} Linked`,
        similarityPct: 99,
        highlightInPath: true,
        nodes: pathNodes,
      });
    }
  }

  return folders.sort((a, b) => {
    if (a.id === 'cluster-active-path') return -1;
    if (b.id === 'cluster-active-path') return 1;
    if (a.highlightInPath !== b.highlightInPath) return a.highlightInPath ? -1 : 1;
    return b.similarityPct - a.similarityPct;
  });
}

export function buildOriginClassicTree(params: {
  nodes?: ExplorerGraphNode[];
  driveFiles?: { id: string; name: string; domainHint: string }[];
}): OriginClassicFolder[] {
  const nodes = params.nodes ?? DEFAULT_EXPLORER_NODES;
  const driveFiles = params.driveFiles ?? [];

  const specs = nodes.filter((n) => n.category === 'instrument');
  const workbooks = nodes.filter((n) => n.targetTool === 'spreadsheet');
  const microscopy = nodes.filter((n) => n.category === 'image' || n.targetTool === 'image_editor');
  const chemdraw = nodes.filter((n) => n.category === 'chem' || n.targetTool === 'chem_sketch');
  const code = nodes.filter((n) => n.category === 'code' || n.targetTool === 'code_studio');
  const latexEln = nodes.filter(
    (n) =>
      n.targetTool === 'eln_lims' ||
      n.targetTool === 'manuscripts' ||
      n.targetTool === 'starmap'
  );

  return [
    {
      id: '01_spectra',
      folderName: '01_Spectra_&_Electrochem',
      subtitle: '.mpr · .mar3450 · .dat · .vms',
      nodes: specs,
      driveFiles: driveFiles.filter((f) =>
        ['electrochem', 'xrd', 'xas', 'xps', 'nmr', 'thermal'].includes(f.domainHint)
      ),
    },
    {
      id: '02_workbooks',
      folderName: '02_Workbooks_&_Office',
      subtitle: 'Grist DAG · Origin .fdf',
      nodes: workbooks,
      driveFiles: [],
    },
    {
      id: '03_microscopy',
      folderName: '03_Microscopy_&_Images',
      subtitle: 'JEOL .tif · Hitachi .bmp · SAED',
      nodes: microscopy,
      driveFiles: driveFiles.filter((f) => f.domainHint === 'sem_spm'),
    },
    {
      id: '04_chemdraw',
      folderName: '04_ChemDraw_&_Stoichiometry',
      subtitle: '2D Mol · Hydrothermal Calc',
      nodes: chemdraw,
      driveFiles: [],
    },
    {
      id: '05_code',
      folderName: '05_Code_Studio_&_Scripts',
      subtitle: 'Python · NumPy · Batch Scripts',
      nodes: code,
      driveFiles: [],
    },
    {
      id: '06_latex_eln',
      folderName: '06_LaTeX_&_ELN_Manuscripts',
      subtitle: 'ELN Notes · Linux .tex · .labx',
      nodes: latexEln,
      driveFiles: driveFiles.filter((f) => f.domainHint === 'labx'),
    },
  ];
}

