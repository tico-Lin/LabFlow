// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useState } from 'react';
import {
  buildWorkspaceFileNodes,
  computeSemanticEdges,
  KnowledgeNode,
  loadCustomKnowledgeGraph,
  PersistedKnowledgeGraph,
  subscribeKnowledgeGraph,
} from '../engines/knowledgeGraphEngine';
import { LabVaultFile, listVaultFiles, subscribeVault } from '../engines/labFileVault';
import { useI18n } from '../i18n/I18nContext';

export const StarMapView: React.FC = () => {
  const { t } = useI18n();
  const [persistedGraph, setPersistedGraph] = useState<PersistedKnowledgeGraph>(() =>
    loadCustomKnowledgeGraph()
  );
  const [vaultFiles, setVaultFiles] = useState<LabVaultFile[]>(() => listVaultFiles());
  const [selectedNodeId, setSelectedNodeId] = useState<string>('');
  const [ragQuery, setRagQuery] = useState('');
  const [ragResults, setRagResults] = useState<Array<{ id: string; title: string; text: string; score: number }>>([]);

  useEffect(() => {
    setPersistedGraph(loadCustomKnowledgeGraph());
    const unsubG = subscribeKnowledgeGraph(setPersistedGraph);
    setVaultFiles(listVaultFiles());
    const unsubV = subscribeVault(setVaultFiles);
    return () => {
      unsubG();
      unsubV();
    };
  }, []);

  const nodes = useMemo<KnowledgeNode[]>(() => {
    const map = new Map<string, KnowledgeNode>();
    for (const n of buildWorkspaceFileNodes(vaultFiles)) map.set(n.id, n);
    for (const n of persistedGraph.nodes) map.set(n.id, n);
    return Array.from(map.values()).map((n, idx) => ({
      ...n,
      x: persistedGraph.positions[n.id]?.x ?? n.x ?? 120 + ((idx * 130) % 520),
      y: persistedGraph.positions[n.id]?.y ?? n.y ?? 90 + ((idx * 95) % 280),
    }));
  }, [vaultFiles, persistedGraph]);

  const edges = useMemo(
    () => computeSemanticEdges(nodes, persistedGraph.manualLinks, 0.16),
    [nodes, persistedGraph.manualLinks]
  );

  const runLocalSearch = (q: string) => {
    const needle = q.trim().toLowerCase();
    if (!needle) {
      setRagResults([]);
      return;
    }
    const matched = nodes
      .map((n) => {
        const hay = `${n.title} ${n.group} ${n.tags.join(' ')} ${n.content}`.toLowerCase();
        const score = hay.includes(needle) ? (n.title.toLowerCase().includes(needle) ? 1.0 : 0.65) : 0;
        return { id: n.id, title: n.title, text: n.content, score };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score);
    setRagResults(matched);
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? nodes[0] ?? null;
  const connectedIds = useMemo(() => {
    if (!selectedNode) return [];
    return edges
      .filter((e) => e.source === selectedNode.id || e.target === selectedNode.id)
      .map((e) => (e.source === selectedNode.id ? e.target : e.source));
  }, [edges, selectedNode]);

  const kindColor = (kind: string) => {
    if (kind === 'course_note' || kind === 'concept') return '#2563eb';
    if (kind === 'experiment_data') return '#0891b2';
    if (kind === 'exam_focus') return '#d97706';
    if (kind === 'workspace_file') return '#059669';
    return '#475569';
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t('starmap.title')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('starmap.subtitle')}
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <span>{t('starmap.legendNote')}</span>
            <span>{t('starmap.legendSample')}</span>
            <span>{t('starmap.legendSpectrum')}</span>
            <span>{t('starmap.legendZotero')}</span>
          </div>
        </div>

        <div className="relative mt-3">
          <svg
            viewBox="0 0 760 460"
            className="w-full border border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
          >
            {edges.map((e) => {
              const u = nodes.find((n) => n.id === e.source);
              const v = nodes.find((n) => n.id === e.target);
              if (!u || !v) return null;
              const isHighlighted =
                selectedNode && (u.id === selectedNode.id || v.id === selectedNode.id);
              return (
                <line
                  key={e.id}
                  x1={u.x}
                  y1={u.y}
                  x2={v.x}
                  y2={v.y}
                  stroke={isHighlighted ? '#2563eb' : '#94a3b8'}
                  strokeOpacity={isHighlighted ? 0.9 : 0.45}
                  strokeWidth={isHighlighted ? 2 : 1.2}
                />
              );
            })}
            {nodes.map((n) => {
              const selected = selectedNode?.id === n.id;
              const radius = 14;
              return (
                <g
                  key={n.id}
                  onClick={() => setSelectedNodeId(n.id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={n.x}
                    cy={n.y}
                    r={radius}
                    fill={kindColor(n.kind)}
                    stroke={selected ? '#0f172a' : '#ffffff'}
                    strokeWidth={selected ? 2.5 : 1.5}
                  />
                  <text
                    x={n.x}
                    y={(n.y ?? 0) + radius + 14}
                    textAnchor="middle"
                    className="fill-slate-800 text-[11px] font-medium dark:fill-slate-200"
                  >
                    {n.title}
                  </text>
                </g>
              );
            })}
          </svg>
          {nodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-50/85 p-6 text-center dark:bg-slate-950/85">
              <div className="max-w-sm space-y-1.5">
                <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {t('starMapV17.emptyTitle')}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('starMapV17.emptyDesc')}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      <aside className="space-y-4 lg:col-span-4">
        <div className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('starmap.inspectorTitle')}
          </h3>
          {selectedNode ? (
            <div className="mt-3 space-y-2 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100">{selectedNode.title}</div>
              <div className="font-mono text-slate-500">{selectedNode.group}</div>
              <p className="text-slate-700 dark:text-slate-300">{selectedNode.content}</p>
              <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
                <div className="font-medium text-slate-600 dark:text-slate-400">
                  {t('starmap.incomingBacklinks', { count: connectedIds.length })}
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {connectedIds.map((bid) => {
                    const bNode = nodes.find((x) => x.id === bid);
                    return (
                      <button
                        key={bid}
                        type="button"
                        onClick={() => setSelectedNodeId(bid)}
                        className="border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        {bNode?.title ?? bid}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">{t('starmap.selectPrompt')}</p>
          )}
        </div>

        <div className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('starmap.ragTitle')}
          </h3>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              aria-label={t('starmap.ragAria')}
              value={ragQuery}
              onChange={(e) => setRagQuery(e.target.value)}
              placeholder={t('starMapV17.searchPlaceholder')}
              className="flex-1 border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={() => runLocalSearch(ragQuery)}
              className="bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              {t('starmap.search')}
            </button>
          </div>
          <div className="mt-3 space-y-2">
            {ragResults.map((r, i) => (
              <div key={r.id} className="border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                <div className="flex justify-between font-medium">
                  <span>{i + 1}. {r.title}</span>
                  <span className="font-mono text-cyan-700 dark:text-cyan-400">{Math.round(r.score * 100)}%</span>
                </div>
                <p className="mt-1 text-slate-500 dark:text-slate-400">{r.text}</p>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
};
