// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v17.0 — Universal Knowledge & Course Star-Map Semantic Engine
 *
 * Pure TypeScript, domain-agnostic knowledge graph engine for students, educators,
 * and cross-disciplinary researchers. Computes authentic semantic similarity from:
 *  - Bidirectional [[WikiLinks]] + manual links (weight 0.45)
 *  - Shared tags Jaccard similarity (weight 0.25)
 *  - Bilingual (English + CJK) title & content TF cosine similarity (weight 0.20)
 *  - Course / group & temporal proximity (weight 0.10)
 *
 * Also projects live LabFileVault (`data/workspace/`) physical disk files into
 * Star Map nodes and persists custom nodes & manual links across sessions.
 */

import type { LabVaultFile } from './labFileVault';
import type { WorkspaceToolId } from './homeLayoutEngine';

export type KnowledgeNodeKind =
  | 'course_note'
  | 'concept'
  | 'exam_focus'
  | 'experiment_data'
  | 'literature'
  | 'workspace_file';

export type KnowledgeViewMode = 'course' | 'research' | 'workspace' | 'all';

export interface KnowledgeNode {
  id: string;
  title: string;
  kind: KnowledgeNodeKind;
  domain: 'course' | 'research' | 'workspace';
  group: string;
  tags: string[];
  content: string;
  createdAt: string;
  updatedAt: string;
  x?: number;
  y?: number;
  linkedToolId?: WorkspaceToolId;
  vaultFileId?: string;
  filePath?: string;
  custom?: boolean;
}

export interface KnowledgeManualLink {
  id: string;
  source: string;
  target: string;
  label?: string;
  createdAt: string;
}

export interface KnowledgeSimilarityBreakdown {
  score: number;
  linkScore: number;
  tagScore: number;
  textScore: number;
  contextScore: number;
  wikiLink: boolean;
  manual: boolean;
  sharedTags: string[];
  reasons: string[];
}

export interface KnowledgeEdge {
  id: string;
  source: string;
  target: string;
  weight: number;
  wikiLink: boolean;
  manual: boolean;
  sharedTags: string[];
  reasons: string[];
}

export interface PersistedKnowledgeGraph {
  version: 1;
  nodes: KnowledgeNode[];
  manualLinks: KnowledgeManualLink[];
  positions: Record<string, { x: number; y: number }>;
}

const STORAGE_KEY = 'labflow.v17.knowledgeGraph';

const EN_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'can', 'will', 'into', 'onto', 'over',
  'under', 'about', 'after', 'before', 'between', 'using', 'used', 'via',
  'its', 'our', 'your', 'their', 'they', 'them', 'then', 'than', 'when',
  'where', 'which', 'while', 'also', 'note', 'notes', 'file',
]);

/**
 * Extracts all [[WikiLink]] targets from markdown or plain text.
 * Supports aliases like [[Target Title|Display Label]] by returning "Target Title".
 */
export function extractWikiLinks(text: string): string[] {
  if (!text) return [];
  const results: string[] = [];
  const seen = new Set<string>();
  const regex = /\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]/g;
  let match: RegExpExecArray | null = regex.exec(text);
  while (match !== null) {
    const clean = match[1].trim();
    if (clean) {
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        results.push(clean);
      }
    }
    match = regex.exec(text);
  }
  return results;
}

/**
 * Tokenizes mixed English, Latin, and CJK (Chinese/Japanese) text into term tokens
 * suitable for TF cosine similarity. For CJK runs, emits 2-character overlapping
 * bigrams (plus single chars when run length === 1) so Chinese/Japanese phrases
 * match semantically without requiring an external morphological segmenter.
 */
export function tokenizeBilingualText(text: string): string[] {
  if (!text) return [];
  const stripped = text
    .replace(/\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]/g, ' $1 ')
    .replace(/[#*_`>~()[\]{}<>:;,.!?"'\\/=+|-]+/g, ' ')
    .toLowerCase();

  const tokens: string[] = [];

  // Latin / alphanumeric terms (length >= 2, excluding common English stopwords)
  const latinMatches = stripped.match(/[a-z0-9]+/g);
  if (latinMatches) {
    for (const w of latinMatches) {
      if (w.length >= 2 && !EN_STOPWORDS.has(w)) {
        tokens.push(w);
      }
    }
  }

  // CJK contiguous runs (Han + Hiragana + Katakana)
  const cjkRuns = stripped.match(/[\u4e00-\u9fff\u3040-\u30ff]+/g);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        tokens.push(run);
      } else {
        for (let i = 0; i < run.length - 1; i++) {
          tokens.push(run.slice(i, i + 2));
        }
      }
    }
  }

  return tokens;
}

function buildTermFreq(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const tok of tokens) {
    tf.set(tok, (tf.get(tok) ?? 0) + 1);
  }
  return tf;
}

function cosineSimilarity(tfA: Map<string, number>, tfB: Map<string, number>): number {
  if (tfA.size === 0 || tfB.size === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of tfA.entries()) {
    normA += v * v;
    const vb = tfB.get(k);
    if (vb !== undefined) {
      dot += v * vb;
    }
  }
  for (const v of tfB.values()) {
    normB += v * v;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, '').toLowerCase();
}

function nodeLinksToTarget(source: KnowledgeNode, target: KnowledgeNode): boolean {
  const links = extractWikiLinks(`${source.title} ${source.content}`);
  if (links.length === 0) return false;
  const targetIdLower = target.id.trim().toLowerCase();
  const targetTitleLower = target.title.trim().toLowerCase();
  return links.some((lnk) => {
    const low = lnk.toLowerCase();
    return (
      low === targetIdLower ||
      low === targetTitleLower ||
      (low.length >= 3 && targetTitleLower.includes(low)) ||
      (targetTitleLower.length >= 3 && low.includes(targetTitleLower))
    );
  });
}

function hasManualPair(
  idA: string,
  idB: string,
  manualLinks?: readonly KnowledgeManualLink[]
): boolean {
  if (!manualLinks || manualLinks.length === 0) return false;
  return manualLinks.some(
    (lnk) =>
      (lnk.source === idA && lnk.target === idB) ||
      (lnk.source === idB && lnk.target === idA)
  );
}

/**
 * Computes domain-agnostic semantic similarity in [0, 1] between two knowledge nodes:
 *  - 0.45: Bidirectional [[WikiLinks]] or manual edge
 *  - 0.25: Shared tags Jaccard similarity
 *  - 0.20: Bilingual title (2x weighted) + content TF cosine similarity
 *  - 0.10: Same course/group (0.06) + recent temporal proximity within 7 days (0.04)
 */
export function computeKnowledgeSimilarity(
  nodeA: KnowledgeNode,
  nodeB: KnowledgeNode,
  manualLinks?: readonly KnowledgeManualLink[]
): KnowledgeSimilarityBreakdown {
  if (nodeA.id === nodeB.id) {
    return {
      score: 1,
      linkScore: 0.45,
      tagScore: 0.25,
      textScore: 0.2,
      contextScore: 0.1,
      wikiLink: false,
      manual: false,
      sharedTags: [...nodeA.tags],
      reasons: ['self'],
    };
  }

  const reasons: string[] = [];

  // 1. Bidirectional [[WikiLinks]] + manual links (0.45)
  const wikiAB = nodeLinksToTarget(nodeA, nodeB);
  const wikiBA = nodeLinksToTarget(nodeB, nodeA);
  const wikiLink = wikiAB || wikiBA;
  const manual = hasManualPair(nodeA.id, nodeB.id, manualLinks);
  const linkScore = wikiLink || manual ? 0.45 : 0;
  if (manual) reasons.push('manual-link');
  if (wikiLink) reasons.push(wikiAB && wikiBA ? 'bidirectional-wikilink' : 'wikilink');

  // 2. Shared tags Jaccard similarity (0.25)
  const tagsA = new Set(nodeA.tags.map(normalizeTag).filter(Boolean));
  const tagsB = new Set(nodeB.tags.map(normalizeTag).filter(Boolean));
  const sharedTags: string[] = [];
  for (const t of tagsA) {
    if (tagsB.has(t)) sharedTags.push(t);
  }
  const unionCount = tagsA.size + tagsB.size - sharedTags.length;
  const tagJaccard = unionCount > 0 ? sharedTags.length / unionCount : 0;
  const tagScore = 0.25 * tagJaccard;
  if (sharedTags.length > 0) {
    reasons.push(`tags:${sharedTags.join(',')}`);
  }

  // 3. Title (2x boosted) + Content TF cosine similarity (0.20)
  const tokensA = [
    ...tokenizeBilingualText(nodeA.title),
    ...tokenizeBilingualText(nodeA.title),
    ...tokenizeBilingualText(nodeA.content),
  ];
  const tokensB = [
    ...tokenizeBilingualText(nodeB.title),
    ...tokenizeBilingualText(nodeB.title),
    ...tokenizeBilingualText(nodeB.content),
  ];
  const textCos = cosineSimilarity(buildTermFreq(tokensA), buildTermFreq(tokensB));
  const textScore = 0.2 * textCos;
  if (textCos >= 0.18) {
    reasons.push(`semantic:${Math.round(textCos * 100)}%`);
  }

  // 4. Course / group + temporal proximity (0.10)
  let contextScore = 0;
  const groupA = (nodeA.group || '').trim().toLowerCase();
  const groupB = (nodeB.group || '').trim().toLowerCase();
  if (groupA && groupB && groupA === groupB) {
    contextScore += 0.06;
    reasons.push(`group:${nodeA.group}`);
  }
  const tsA = Date.parse(nodeA.updatedAt || nodeA.createdAt);
  const tsB = Date.parse(nodeB.updatedAt || nodeB.createdAt);
  if (Number.isFinite(tsA) && Number.isFinite(tsB)) {
    const diffDays = Math.abs(tsA - tsB) / (1000 * 60 * 60 * 24);
    if (diffDays <= 7) {
      contextScore += 0.04 * (1 - diffDays / 7);
    }
  }

  const score = Math.min(1, Number((linkScore + tagScore + textScore + contextScore).toFixed(4)));
  return {
    score,
    linkScore,
    tagScore,
    textScore,
    contextScore,
    wikiLink,
    manual,
    sharedTags,
    reasons,
  };
}

/**
 * Generates semantic edges across all node pairs whose similarity meets `threshold`
 * (or that are explicitly linked via [[WikiLinks]] or manual edges).
 */
export function computeSemanticEdges(
  nodes: readonly KnowledgeNode[],
  manualLinks: readonly KnowledgeManualLink[] = [],
  threshold = 0.16
): KnowledgeEdge[] {
  const edges: KnowledgeEdge[] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const sim = computeKnowledgeSimilarity(a, b, manualLinks);
      if (sim.manual || sim.wikiLink || sim.score >= threshold) {
        edges.push({
          id: `ke-${a.id}__${b.id}`,
          source: a.id,
          target: b.id,
          weight: sim.score,
          wikiLink: sim.wikiLink,
          manual: sim.manual,
          sharedTags: sim.sharedTags,
          reasons: sim.reasons,
        });
      }
    }
  }
  return edges.sort((a, b) => b.weight - a.weight);
}

/**
 * Projects real files stored in LabFileVault (`data/workspace/`) into Star Map nodes
 * so users can visualize their entire physical workspace as an interconnected graph.
 */
export function buildWorkspaceFileNodes(vaultFiles: readonly LabVaultFile[]): KnowledgeNode[] {
  return vaultFiles.map((file, idx) => {
    const folderClean = (file.folderPath || '/').replace(/^\/+/, '') || 'Workspace';
    const baseTags = new Set<string>([
      ...(file.tags ?? []).map((t) => t.trim()).filter(Boolean),
      file.ext ? file.ext.toLowerCase() : 'file',
      file.kind,
    ]);
    const snippet = file.textContent
      ? file.textContent.slice(0, 600)
      : file.metaSummary || `${file.name} (${folderClean})`;
    const angle = (idx / Math.max(1, vaultFiles.length)) * Math.PI * 2;
    const radius = 155 + (idx % 3) * 32;
    return {
      id: `vf-node-${file.id}`,
      title: file.name,
      kind: 'workspace_file',
      domain: 'workspace',
      group: folderClean,
      tags: Array.from(baseTags),
      content: snippet,
      createdAt: file.createdAt ?? file.addedAt,
      updatedAt: file.updatedAt ?? file.addedAt,
      x: Math.round(320 + Math.cos(angle) * radius),
      y: Math.round(205 + Math.sin(angle) * (radius * 0.68)),
      linkedToolId: file.studioToolId,
      vaultFileId: file.id,
      filePath: `${file.folderPath ?? '/'}/${file.name}`.replace(/\/+/g, '/'),
    };
  });
}

/**
 * Default starter course & study notes so students immediately see a working
 * university/coursework Star Map with real [[WikiLinks]] and shared #tags.
 */
export function createDefaultCourseNodes(): KnowledgeNode[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'course-thermo-01',
      title: '熱力學第二定律與吉布斯自由能',
      kind: 'course_note',
      domain: 'course',
      group: '物理化學 CHM-201',
      tags: ['熱力學', '物理化學', '期中考'],
      content:
        '自發反應判據 ΔG = ΔH - TΔS < 0。透過 [[電化學能斯特方程式]] 可將 ΔG° 與標準電極電位 E° 連結：ΔG° = -nFE°。',
      createdAt: now,
      updatedAt: now,
      x: 165,
      y: 120,
      linkedToolId: 'eln_lims',
    },
    {
      id: 'course-nernst-02',
      title: '電化學能斯特方程式',
      kind: 'concept',
      domain: 'course',
      group: '物理化學 CHM-201',
      tags: ['電化學', '物理化學', '公式推導'],
      content:
        'E = E° - (RT/nF) ln Q。承接 [[熱力學第二定律與吉布斯自由能]]，常用於計算濃度電池與 [[循環伏安法基礎判讀]] 的氧化還原平衡電位。',
      createdAt: now,
      updatedAt: now,
      x: 340,
      y: 105,
      linkedToolId: 'spreadsheet',
    },
    {
      id: 'course-cv-03',
      title: '循環伏安法基礎判讀',
      kind: 'exam_focus',
      domain: 'course',
      group: '儀器分析 CHM-305',
      tags: ['電化學', '儀器分析', '期中考'],
      content:
        '可逆氧化還原對的峰位差 ΔEp ≈ 59/n mV (25°C)。搭配 Randles-Sevcik 方程式判斷擴散控制或表面吸附，並與 [[電化學能斯特方程式]] 及 [[紅外光譜官能基特徵吸收表]] 相互印證反應中間體。',
      createdAt: now,
      updatedAt: now,
      x: 505,
      y: 155,
      linkedToolId: 'graph_studio',
    },
    {
      id: 'course-spectro-04',
      title: '紅外光譜官能基特徵吸收表',
      kind: 'exam_focus',
      domain: 'course',
      group: '儀器分析 CHM-305',
      tags: ['光譜分析', '有機化學', '期中考'],
      content:
        'C=O 伸縮振動約 1700–1750 cm⁻¹，寬廣 O–H 約 3200–3550 cm⁻¹。可與 [[有機共振與芳香性判斷]] 共同分析共軛造成的紅移現象。',
      createdAt: now,
      updatedAt: now,
      x: 215,
      y: 280,
      linkedToolId: 'chem_sketch',
    },
    {
      id: 'course-resonance-05',
      title: '有機共振與芳香性判斷',
      kind: 'concept',
      domain: 'course',
      group: '有機化學 CHM-202',
      tags: ['有機化學', '分子結構', '公式推導'],
      content:
        '休克爾規則 (4n + 2) π 電子決定平面共軛環是否具芳香性；共軛效應會降低雙鍵鍵級，使 [[紅外光譜官能基特徵吸收表]] 中的 C=O 波數向低頻移動。',
      createdAt: now,
      updatedAt: now,
      x: 430,
      y: 295,
      linkedToolId: 'chem_sketch',
    },
  ];
}

/**
 * Default starter research project nodes (domain-general scientific workflow,
 * no hardcoded massMg coupling).
 */
export function createDefaultResearchNodes(): KnowledgeNode[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'res-exp-01',
      title: '實驗量測數據集',
      kind: 'experiment_data',
      domain: 'research',
      group: '研究專案範例',
      tags: ['實驗數據', '分析管線'],
      content:
        '原始儀器量測檔案與前處理參數紀錄。連結 [[科學數據表與非線性擬合]] 與 [[期刊論文草稿與三線表]]。',
      createdAt: now,
      updatedAt: now,
      x: 150,
      y: 135,
      linkedToolId: 'workbench',
    },
    {
      id: 'res-sheet-02',
      title: '科學數據表與非線性擬合',
      kind: 'experiment_data',
      domain: 'research',
      group: '研究專案範例',
      tags: ['數據表', '統計分析'],
      content:
        '彙整 [[實驗量測數據集]] 與多組對照條件指標，輸出統計三線表至 [[期刊論文草稿與三線表]]。',
      createdAt: now,
      updatedAt: now,
      x: 345,
      y: 120,
      linkedToolId: 'spreadsheet',
    },
    {
      id: 'res-lit-03',
      title: '期刊論文草稿與三線表',
      kind: 'literature',
      domain: 'research',
      group: '論文發表與文獻',
      tags: ['LaTeX', '論文', '統計分析'],
      content:
        '整合 [[科學數據表與非線性擬合]] 數值結果、[[領域文獻回顧筆記]] 引用與向量圖組，準備投稿排版。',
      createdAt: now,
      updatedAt: now,
      x: 520,
      y: 190,
      linkedToolId: 'manuscripts',
    },
    {
      id: 'res-lit-04',
      title: '領域文獻回顧筆記',
      kind: 'literature',
      domain: 'research',
      group: '論文發表與文獻',
      tags: ['文獻', '方法學', '筆記'],
      content:
        '整理相關期刊文獻重點與方法比較，補充至 [[期刊論文草稿與三線表]] 引言與討論章節。',
      createdAt: now,
      updatedAt: now,
      x: 270,
      y: 285,
      linkedToolId: 'eln_lims',
    },
  ];
}

// ---------------------------------------------------------------------------
// Persistent localStorage Store + Reactive Subscriptions
// ---------------------------------------------------------------------------

type GraphListener = (graph: PersistedKnowledgeGraph) => void;
const graphListeners = new Set<GraphListener>();

let memoryFallbackGraph: PersistedKnowledgeGraph = {
  version: 1,
  nodes: [],
  manualLinks: [],
  positions: {},
};

function notifyGraphListeners(next: PersistedKnowledgeGraph): void {
  for (const listener of graphListeners) {
    try {
      listener(next);
    } catch {
      // keep subscriber loop resilient
    }
  }
}

export function loadCustomKnowledgeGraph(): PersistedKnowledgeGraph {
  if (typeof window === 'undefined' || !window.localStorage) {
    return memoryFallbackGraph;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return memoryFallbackGraph;
    const parsed = JSON.parse(raw) as Partial<PersistedKnowledgeGraph>;
    const normalized: PersistedKnowledgeGraph = {
      version: 1,
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      manualLinks: Array.isArray(parsed.manualLinks) ? parsed.manualLinks : [],
      positions:
        parsed.positions && typeof parsed.positions === 'object' ? parsed.positions : {},
    };
    memoryFallbackGraph = normalized;
    return normalized;
  } catch {
    return memoryFallbackGraph;
  }
}

export function saveCustomKnowledgeGraph(graph: PersistedKnowledgeGraph): PersistedKnowledgeGraph {
  memoryFallbackGraph = {
    version: 1,
    nodes: [...graph.nodes],
    manualLinks: [...graph.manualLinks],
    positions: { ...graph.positions },
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryFallbackGraph));
    } catch {
      // ignore quota errors
    }
  }
  notifyGraphListeners(memoryFallbackGraph);
  return memoryFallbackGraph;
}

export function appendKnowledgeNode(
  input: Omit<KnowledgeNode, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): KnowledgeNode {
  const current = loadCustomKnowledgeGraph();
  const now = new Date().toISOString();
  const node: KnowledgeNode = {
    ...input,
    id: input.id ?? `kn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    tags: Array.from(new Set(input.tags.map((t) => t.trim().replace(/^#+/, '')).filter(Boolean))),
    createdAt: now,
    updatedAt: now,
    custom: true,
    x: input.x ?? Math.round(140 + ((current.nodes.length * 97) % 380)),
    y: input.y ?? Math.round(95 + ((current.nodes.length * 73) % 210)),
  };
  saveCustomKnowledgeGraph({
    ...current,
    nodes: [node, ...current.nodes],
  });
  return node;
}

export function upsertKnowledgeNodeEdit(node: KnowledgeNode): PersistedKnowledgeGraph {
  const current = loadCustomKnowledgeGraph();
  const updated: KnowledgeNode = {
    ...node,
    tags: Array.from(new Set(node.tags.map((t) => t.trim().replace(/^#+/, '')).filter(Boolean))),
    updatedAt: new Date().toISOString(),
  };
  const exists = current.nodes.some((n) => n.id === updated.id);
  const nextNodes = exists
    ? current.nodes.map((n) => (n.id === updated.id ? updated : n))
    : [updated, ...current.nodes];
  return saveCustomKnowledgeGraph({
    ...current,
    nodes: nextNodes,
  });
}

export function deleteCustomKnowledgeNode(nodeId: string): PersistedKnowledgeGraph {
  const current = loadCustomKnowledgeGraph();
  const nextPositions = { ...current.positions };
  delete nextPositions[nodeId];
  return saveCustomKnowledgeGraph({
    ...current,
    nodes: current.nodes.filter((n) => n.id !== nodeId),
    manualLinks: current.manualLinks.filter((l) => l.source !== nodeId && l.target !== nodeId),
    positions: nextPositions,
  });
}

export function toggleManualKnowledgeLink(sourceId: string, targetId: string): {
  graph: PersistedKnowledgeGraph;
  action: 'added' | 'removed';
} {
  const current = loadCustomKnowledgeGraph();
  if (sourceId === targetId) {
    return { graph: current, action: 'removed' };
  }
  const existingIdx = current.manualLinks.findIndex(
    (l) =>
      (l.source === sourceId && l.target === targetId) ||
      (l.source === targetId && l.target === sourceId)
  );
  if (existingIdx >= 0) {
    const next = saveCustomKnowledgeGraph({
      ...current,
      manualLinks: current.manualLinks.filter((_, i) => i !== existingIdx),
    });
    return { graph: next, action: 'removed' };
  }
  const link: KnowledgeManualLink = {
    id: `ml-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    source: sourceId,
    target: targetId,
    createdAt: new Date().toISOString(),
  };
  const next = saveCustomKnowledgeGraph({
    ...current,
    manualLinks: [...current.manualLinks, link],
  });
  return { graph: next, action: 'added' };
}

export function updateKnowledgeNodePosition(
  nodeId: string,
  x: number,
  y: number
): PersistedKnowledgeGraph {
  const current = loadCustomKnowledgeGraph();
  const clampedX = Math.max(40, Math.min(600, Math.round(x)));
  const clampedY = Math.max(36, Math.min(354, Math.round(y)));
  return saveCustomKnowledgeGraph({
    ...current,
    nodes: current.nodes.map((n) => (n.id === nodeId ? { ...n, x: clampedX, y: clampedY } : n)),
    positions: {
      ...current.positions,
      [nodeId]: { x: clampedX, y: clampedY },
    },
  });
}

export function subscribeKnowledgeGraph(listener: GraphListener): () => void {
  graphListeners.add(listener);
  return () => {
    graphListeners.delete(listener);
  };
}
