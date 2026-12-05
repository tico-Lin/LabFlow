// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v10.1 — Real-Data-First Publication-Grade Graph Studio
 * Starts with a clean empty canvas when opened directly (no fake sin curves).
 * Supports real CSV/TSV/TXT/XY/DAT/MPT file import, Workspace File Vault picker,
 * Real-File Column Mapper for multi-curve overlay (+ Dual-Y), collapsible Plot Inspector,
 * secondary Test Sample loader, vector SVG / 600 DPI PNG export, and zero-truncation Tile 2-Up layout.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addOrOverlaySeries,
  applyJournalPresetToDocument,
  applyPaletteToDocument,
  buildGraphStudioSvg,
  computeAxisBounds,
  createDefaultGraphDocument,
  createEmptyGraphDocument,
  GRAPH_PALETTES,
  GraphAnnotation,
  GraphChartType,
  GraphDispatchPayload,
  GraphDocument,
  GraphLineStyle,
  GraphMarkerShape,
  GraphPaletteId,
  GraphSeriesLayer,
  JOURNAL_PRESETS,
  JournalPresetId,
  ParsedDelimitedTable,
  parseDelimitedNumericTable,
} from '../engines/graphStudioEngine';
import { publishLabAsset } from '../engines/labAssetBus';
import {
  LabVaultFile,
  importBrowserFilesToVault,
} from '../engines/labFileVault';
import { WorkspaceFilePickerModal } from './WorkspaceFilePickerModal';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';
import { useI18n } from '../i18n/I18nContext';

interface GraphStudioWindowProps {
  windowInstanceId?: string;
  incomingPlot?: GraphDispatchPayload | null;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
  compactCanvasMode?: boolean;
}

type InspectorTab = 'series' | 'axes' | 'annotate';

export const GraphStudioWindow: React.FC<GraphStudioWindowProps> = ({
  windowInstanceId = 'graph_studio',
  incomingPlot = null,
  incomingVaultFile = null,
  compactCanvasMode = false,
}) => {
  const { t } = useI18n();
  // Real-Data-First: empty canvas unless incomingPlot arrives
  const [doc, setDoc] = useState<GraphDocument>(() =>
    createEmptyGraphDocument({ id: windowInstanceId })
  );
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(!compactCanvasMode);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('series');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [probeCoord, setProbeCoord] = useState<{ x: string; y: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Real-File Column Mapper & Vault Picker & Samples Dropdown
  const [mapperOpen, setMapperOpen] = useState<boolean>(false);
  const [parsedTable, setParsedTable] = useState<ParsedDelimitedTable | null>(null);
  const [mapperXCol, setMapperXCol] = useState<number>(0);
  const [mapperYCols, setMapperYCols] = useState<number[]>([1]);
  const [mapperYAxis, setMapperYAxis] = useState<'left' | 'right'>('left');
  const [mapperError, setMapperError] = useState<string | null>(null);
  const [vaultPickerOpen, setVaultPickerOpen] = useState<boolean>(false);
  const [samplesMenuOpen, setSamplesMenuOpen] = useState<boolean>(false);
  const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  // Annotation draft state
  const [annKind, setAnnKind] = useState<GraphAnnotation['kind']>('hline');
  const [annText, setAnnText] = useState<string>('Target Ref');
  const [annX, setAnnX] = useState<string>('10');
  const [annY, setAnnY] = useState<string>('200');
  const [annColor, setAnnColor] = useState<string>('#dc2626');

  const lastNonceRef = useRef<number>(0);
  const lastVaultNonceRef = useRef<number>(0);
  const svgWrapRef = useRef<HTMLDivElement | null>(null);
  const samplesMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (compactCanvasMode) setInspectorOpen(false);
  }, [compactCanvasMode]);

  useEffect(() => {
    if (!samplesMenuOpen) return;
    const onDocDown = (ev: MouseEvent) => {
      if (samplesMenuRef.current && !samplesMenuRef.current.contains(ev.target as Node)) {
        setSamplesMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [samplesMenuOpen]);

  // Consume dispatched plot payloads from Pipelines, Workbook, Code Studio, or Microscopy
  useEffect(() => {
    if (!incomingPlot || incomingPlot.nonce === lastNonceRef.current) return;
    lastNonceRef.current = incomingPlot.nonce;
    setDoc((prev) => {
      const next = addOrOverlaySeries(prev, incomingPlot);
      if (next.series.length > 0) {
        setSelectedSeriesId(next.series[next.series.length - 1].id);
      }
      return next;
    });
    setNotice(
      incomingPlot.mode === 'overlay'
        ? t('graphStudio.noticeOverlaid', { source: incomingPlot.sourceBadge })
        : t('graphStudio.noticeLoaded', { source: incomingPlot.sourceBadge })
    );
  }, [incomingPlot, t]);

  // Parse a real Vault tabular/spectral file and either open Column Mapper or immediately plot
  const ingestRealVaultFile = useCallback(
    (vf: LabVaultFile, mode: 'open-mapper' | 'quick-plot') => {
      const text =
        vf.textContent ??
        (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
      const parsed = parseDelimitedNumericTable(text, vf.name);
      if (parsed.columns.length < 2 || parsed.rowCount < 2) {
        setMapperError(t('graphStudio.parseNoNumericError', { file: vf.name }));
        setMapperOpen(true);
        return;
      }
      setMapperError(null);
      setParsedTable(parsed);
      setMapperXCol(0);
      setMapperYCols([1]);
      setMapperYAxis(doc.series.length > 0 ? 'left' : 'left');

      if (mode === 'open-mapper') {
        setMapperOpen(true);
        return;
      }

      // Quick-plot first X vs Y immediately (e.g., when opened from Project Explorer or Empty Stage)
      const xCol = parsed.columns[0];
      const yCol = parsed.columns[1];
      const pairs = xCol.values
        .map((xv, i) => ({ x: xv, y: yCol.values[i] }))
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
      if (pairs.length < 2) {
        setMapperError(t('graphStudio.parseNoNumericError', { file: vf.name }));
        setMapperOpen(true);
        return;
      }

      const payload: GraphDispatchPayload = {
        id: `real-${vf.id}-${Date.now().toString(36)}`,
        title: doc.series.length === 0 ? vf.name.replace(/\.[^.]+$/, '') : doc.title,
        xLabel: xCol.name,
        yLabel: yCol.name,
        mode: doc.series.length === 0 ? 'replace' : 'overlay',
        sourceBadge: `${t('fileVault.realFileBadge')} · ${vf.name}`,
        chartType: pairs.length <= 28 ? 'line-symbol' : 'line',
        seriesList: [
          {
            id: `real-s-${vf.id}-${Date.now().toString(36)}`,
            label: `${vf.name.replace(/\.[^.]+$/, '')} · ${yCol.name}`,
            x: pairs.map((p) => p.x),
            y: pairs.map((p) => p.y),
            markerShape: pairs.length <= 28 ? 'circle' : 'none',
          },
        ],
        nonce: Date.now(),
      };
      setDoc((prev) => {
        const next = addOrOverlaySeries(prev, payload);
        if (next.series.length > 0) {
          setSelectedSeriesId(next.series[next.series.length - 1].id);
        }
        return next;
      });
      setNotice(
        t('graphStudio.realFilePlottedNotice', {
          file: vf.name,
          rows: pairs.length,
        })
      );
    },
    [doc.series.length, doc.title, t]
  );

  // Consume real tabular file OR saved .lfgraph.json project clicked in File Manager / Explorer
  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastVaultNonceRef.current) return;
    lastVaultNonceRef.current = incomingVaultFile.nonce;
    const vf = incomingVaultFile.file;
    const lower = vf.name.toLowerCase();
    if (
      lower.endsWith('.lfgraph.json') ||
      lower.endsWith('.lfgraph') ||
      lower.endsWith('.h5') ||
      lower.endsWith('.hdf5') ||
      lower.endsWith('.nxs')
    ) {
      try {
        const text =
          vf.textContent ?? (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
        const parsed = JSON.parse(text) as GraphDocument;
        if (parsed && Array.isArray(parsed.series) && parsed.xAxis && parsed.yAxisLeft) {
          setDoc(parsed);
          if (parsed.series.length > 0) {
            setSelectedSeriesId(parsed.series[0].id);
          }
          setNotice(t('fileManager.reopenedNotice', { name: vf.name }));
          return;
        }
      } catch {
        // fallback to tabular ingestion
      }
    }
    ingestRealVaultFile(vf, 'quick-plot');
  }, [incomingVaultFile, ingestRealVaultFile, t]);

  const handleUploadRealFile = async (files: FileList | null, openMapperAfter: boolean) => {
    if (!files || files.length === 0) return;
    const added = await importBrowserFilesToVault(files, 'local-upload');
    if (added.length === 0) return;
    if (openMapperAfter) {
      ingestRealVaultFile(added[0], 'open-mapper');
    } else {
      for (const vf of added) {
        ingestRealVaultFile(vf, 'quick-plot');
      }
    }
  };

  const handleApplyColumnMapping = () => {
    if (!parsedTable || mapperYCols.length === 0) return;
    const xCol = parsedTable.columns[mapperXCol];
    if (!xCol) return;

    const colors = GRAPH_PALETTES[doc.palette].colors;
    const markers: GraphMarkerShape[] = ['circle', 'square', 'triangle', 'diamond'];
    const baseIdx = doc.series.length;

    const newLayers: GraphSeriesLayer[] = [];
    mapperYCols.forEach((colIdx, k) => {
      const yCol = parsedTable.columns[colIdx];
      if (!yCol) return;
      const pts = xCol.values
        .map((xv, i) => ({ x: xv, y: yCol.values[i] }))
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
      if (pts.length < 2) return;
      const idx = baseIdx + k;
      newLayers.push({
        id: `real-col-${Date.now().toString(36)}-${idx}`,
        label: `${parsedTable.fileName.replace(/\.[^.]+$/, '')} · ${yCol.name}`,
        sourceTag: parsedTable.fileName,
        x: pts.map((p) => p.x),
        y: pts.map((p) => p.y),
        yAxis: mapperYAxis,
        chartType: pts.length <= 28 ? 'line-symbol' : 'line',
        color: colors[idx % colors.length],
        lineWidth: 2,
        lineStyle: mapperYAxis === 'right' ? 'dashed' : 'solid',
        markerShape: pts.length <= 28 ? markers[idx % markers.length] : 'none',
        markerSize: 4,
        opacity: 1,
        visible: true,
      });
    });

    if (newLayers.length === 0) return;

    setDoc((prev) => {
      const wasEmpty = prev.series.length === 0;
      const firstY = parsedTable.columns[mapperYCols[0]];
      return {
        ...prev,
        title:
          wasEmpty && (!prev.title || prev.title === 'Untitled Figure')
            ? parsedTable.fileName.replace(/\.[^.]+$/, '')
            : prev.title,
        xAxis: wasEmpty ? { ...prev.xAxis, label: xCol.name } : prev.xAxis,
        yAxisLeft:
          wasEmpty && mapperYAxis === 'left' && firstY
            ? { ...prev.yAxisLeft, label: firstY.name }
            : prev.yAxisLeft,
        yAxisRight:
          mapperYAxis === 'right' && firstY
            ? { ...prev.yAxisRight, label: firstY.name }
            : prev.yAxisRight,
        series: [...prev.series, ...newLayers],
        lastSourceBadge: `${t('fileVault.realFileBadge')} · ${parsedTable.fileName}`,
      };
    });
    setSelectedSeriesId(newLayers[newLayers.length - 1].id);
    setMapperOpen(false);
    setNotice(
      t('graphStudio.realOverlayAddedNotice', {
        count: newLayers.length,
        file: parsedTable.fileName,
      })
    );
  };

  const handleLoadSampleFigure = () => {
    const sample = createDefaultGraphDocument({ id: windowInstanceId });
    setDoc({
      ...sample,
      lastSourceBadge: `${t('fileVault.sampleBadge')} · Rate Capability`,
    });
    setSelectedSeriesId(sample.series[0]?.id ?? '');
    setSamplesMenuOpen(false);
    setNotice(t('graphStudio.sampleLoadedNotice'));
  };

  const activeSeries: GraphSeriesLayer | undefined =
    doc.series.find((s) => s.id === selectedSeriesId) ?? doc.series[0];

  const presetSpec = JOURNAL_PRESETS[doc.journalPreset];

  const svgMarkup = useMemo(
    () => buildGraphStudioSvg(doc, presetSpec.svgWidth, presetSpec.svgHeight),
    [doc, presetSpec.svgWidth, presetSpec.svgHeight]
  );

  // Auto-publish latest vector SVG to global LabAssetBus (when series exist or title changed)
  useEffect(() => {
    const timer = setTimeout(() => {
      publishLabAsset({
        id: 'graph-latest',
        kind: 'graph_svg',
        title: doc.title || 'Graph Studio Plot',
        sourceTool: 'Graph Studio',
        content: svgMarkup,
      });
    }, 120);
    return () => clearTimeout(timer);
  }, [svgMarkup, doc.title]);

  const handlePublishGraphAsset = () => {
    const asset = publishLabAsset({
      id: 'graph-latest',
      kind: 'graph_svg',
      title: doc.title || 'Graph Studio Plot',
      sourceTool: 'Graph Studio',
      content: svgMarkup,
    });
    setNotice(t('assetBus.publishedNotice', { title: asset.title, version: asset.version }));
  };

  const probeBounds = useMemo(() => {
    const vis = doc.series.filter((s) => s.visible && s.x.length > 0);
    const left = vis.filter((s) => s.yAxis === 'left');
    const allX = vis.flatMap((s) => s.x);
    const allY = (left.length > 0 ? left : vis).flatMap((s) => s.y);
    return {
      x: computeAxisBounds(allX, doc.xAxis),
      y: computeAxisBounds(allY, doc.yAxisLeft),
      hasRight: vis.some((s) => s.yAxis === 'right'),
    };
  }, [doc]);

  const handleCanvasPointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (doc.series.length === 0) return;
    const el = svgWrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const svgX = ((e.clientX - rect.left) / rect.width) * presetSpec.svgWidth;
    const svgY = ((e.clientY - rect.top) / rect.height) * presetSpec.svgHeight;
    const padL = 68;
    const padR = probeBounds.hasRight ? 68 : 28;
    const padT = 38;
    const padB = 56;
    const plotW = Math.max(120, presetSpec.svgWidth - padL - padR);
    const plotH = Math.max(100, presetSpec.svgHeight - padT - padB);

    if (svgX < padL || svgX > padL + plotW || svgY < padT || svgY > padT + plotH) {
      setProbeCoord(null);
      return;
    }

    const uxRaw = (svgX - padL) / plotW;
    const ux = doc.xAxis.reversed ? 1 - uxRaw : uxRaw;
    const uy = 1 - (svgY - padT) / plotH;

    const xVal =
      probeBounds.x.scale === 'log10'
        ? Math.pow(
            10,
            Math.log10(probeBounds.x.min) +
              ux * (Math.log10(probeBounds.x.max) - Math.log10(probeBounds.x.min))
          )
        : probeBounds.x.min + ux * (probeBounds.x.max - probeBounds.x.min);

    const yVal =
      probeBounds.y.scale === 'log10'
        ? Math.pow(
            10,
            Math.log10(probeBounds.y.min) +
              uy * (Math.log10(probeBounds.y.max) - Math.log10(probeBounds.y.min))
          )
        : probeBounds.y.min + uy * (probeBounds.y.max - probeBounds.y.min);

    setProbeCoord({
      x: Number.isFinite(xVal) ? xVal.toFixed(3) : '—',
      y: Number.isFinite(yVal) ? yVal.toFixed(3) : '—',
    });
  };

  const updateSeries = (id: string, patch: Partial<GraphSeriesLayer>) => {
    setDoc((prev) => ({
      ...prev,
      series: prev.series.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const handleGlobalChartType = (nextType: GraphChartType) => {
    setDoc((prev) => ({
      ...prev,
      series: prev.series.map((s) => ({
        ...s,
        chartType: nextType,
        markerShape:
          nextType === 'scatter' || nextType === 'line-symbol'
            ? s.markerShape === 'none'
              ? 'circle'
              : s.markerShape
            : nextType === 'line'
              ? 'none'
              : s.markerShape,
      })),
    }));
  };

  const handleRemoveSeries = (id: string) => {
    setDoc((prev) => {
      const next = prev.series.filter((s) => s.id !== id);
      if (selectedSeriesId === id) setSelectedSeriesId(next[0]?.id ?? '');
      return { ...prev, series: next };
    });
  };

  const handleAddAnnotation = () => {
    const xNum = Number(annX);
    const yNum = Number(annY);
    const entry: GraphAnnotation = {
      id: `ann-${Date.now().toString(36)}`,
      kind: annKind,
      text: annText.trim() || (annKind === 'hline' ? `y = ${annY}` : annKind === 'vline' ? `x = ${annX}` : 'Note'),
      x: Number.isFinite(xNum) ? xNum : 0,
      y: Number.isFinite(yNum) ? yNum : 0,
      x2: Number.isFinite(xNum) ? xNum * 1.15 : 1,
      y2: Number.isFinite(yNum) ? yNum * 0.92 : 1,
      color: annColor,
    };
    setDoc((prev) => ({ ...prev, annotations: [...prev.annotations, entry] }));
  };

  const handleExportSvg = () => {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'labflow_figure'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportHighDpiPng = () => {
    const scale = 3;
    const canvas = document.createElement('canvas');
    canvas.width = presetSpec.svgWidth * scale;
    canvas.height = presetSpec.svgHeight * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `${doc.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'labflow_figure'}_600dpi.png`;
      a.click();
    };
    img.src = url;
  };

  const activeGlobalChartType = doc.series[0]?.chartType ?? 'line-symbol';
  const hasRightAxis = doc.series.some((s) => s.visible && s.yAxis === 'right');

  return (
    <div data-testid="graph-studio-window" className="flex flex-col gap-2 min-w-0">
      {/* Adaptive Wrapping Toolbar (Zero Truncation in Tile 2-Up) */}
      <div
        data-testid="graph-studio-toolbar"
        className="flex flex-wrap items-center justify-between gap-1.5 border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <select
            aria-label={t('graphStudio.chartTypeAria')}
            data-testid="graph-chart-type-select"
            value={activeGlobalChartType}
            onChange={(e) => handleGlobalChartType(e.target.value as GraphChartType)}
            className="h-6 border border-slate-300 bg-white px-1.5 text-[11px] font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="line">{t('graphStudio.types.line')}</option>
            <option value="scatter">{t('graphStudio.types.scatter')}</option>
            <option value="line-symbol">{t('graphStudio.types.lineSymbol')}</option>
            <option value="bar">{t('graphStudio.types.bar')}</option>
            <option value="area">{t('graphStudio.types.area')}</option>
            <option value="stack">{t('graphStudio.types.stack')}</option>
          </select>

          <select
            aria-label={t('graphStudio.journalPresetAria')}
            data-testid="graph-journal-preset-select"
            value={doc.journalPreset}
            onChange={(e) =>
              setDoc((prev) => applyJournalPresetToDocument(prev, e.target.value as JournalPresetId))
            }
            className="h-6 border border-slate-300 bg-white px-1.5 text-[11px] font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {(Object.keys(JOURNAL_PRESETS) as JournalPresetId[]).map((pid) => (
              <option key={pid} value={pid}>
                {JOURNAL_PRESETS[pid].label}
              </option>
            ))}
          </select>

          <select
            aria-label={t('graphStudio.paletteAria')}
            data-testid="graph-palette-select"
            value={doc.palette}
            onChange={(e) =>
              setDoc((prev) => applyPaletteToDocument(prev, e.target.value as GraphPaletteId))
            }
            className="h-6 border border-slate-300 bg-white px-1.5 text-[11px] font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {(Object.keys(GRAPH_PALETTES) as GraphPaletteId[]).map((pid) => (
              <option key={pid} value={pid}>
                {GRAPH_PALETTES[pid].name}
              </option>
            ))}
          </select>

          {/* Real-Data Overlay Button (replaces fake sin curve generator) */}
          <button
            type="button"
            data-testid="graph-add-layer-btn"
            onClick={() => setMapperOpen((v) => !v)}
            className="h-6 border border-blue-600 bg-blue-50 px-2 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200"
          >
            {t('graphStudio.overlayRealDataBtn')}
          </button>

        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="graph-inspector-toggle"
            aria-pressed={inspectorOpen}
            onClick={() => setInspectorOpen((o) => !o)}
            className={`h-6 border px-2 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              inspectorOpen
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/60 dark:text-cyan-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {t('graphStudio.inspectorBtn')}
          </button>

          <button
            type="button"
            data-testid="graph-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="h-6 border border-emerald-600 bg-emerald-600 px-2 text-[11px] font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
          >
            💾 {t('fileManager.saveBtn')}
          </button>

          <button
            type="button"
            data-testid="graph-publish-asset-btn"
            onClick={handlePublishGraphAsset}
            className="h-6 border border-indigo-500 bg-indigo-50 px-2 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap shrink-0 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200"
          >
            {t('assetBus.publishBtn')}
          </button>

          <button
            type="button"
            data-testid="graph-export-svg-btn"
            onClick={handleExportSvg}
            className="h-6 border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('graphStudio.exportSvg')}
          </button>

          <button
            type="button"
            data-testid="graph-export-png-btn"
            onClick={handleExportHighDpiPng}
            className="h-6 bg-slate-900 px-2 text-[11px] font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-cyan-600 dark:hover:bg-cyan-500"
          >
            {t('graphStudio.exportPng')}
          </button>
        </div>
      </div>

      {/* Real-File Column Mapper Panel */}
      {mapperOpen && (
        <div
          data-testid="graph-column-mapper"
          className="space-y-2 border border-blue-200 bg-blue-50/50 p-2.5 text-xs dark:border-cyan-900 dark:bg-cyan-950/30"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {t('graphStudio.mapperTitle')}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="cursor-pointer bg-blue-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700">
                {t('graphStudio.mapperUploadBtn')}
                <input
                  type="file"
                  data-testid="graph-mapper-file-input"
                  accept=".csv,.tsv,.txt,.mpt,.xy,.dat"
                  onChange={(e) => {
                    void handleUploadRealFile(e.target.files, true);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                data-testid="graph-mapper-vault-btn"
                onClick={() => setVaultPickerOpen(true)}
                className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {t('fileVault.openVaultShortBtn')}
              </button>
              <button
                type="button"
                onClick={() => setMapperOpen(false)}
                className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                ×
              </button>
            </div>
          </div>

          {mapperError && (
            <div className="border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
              ⚠ {mapperError}
            </div>
          )}

          {parsedTable ? (
            <div className="space-y-2 border-t border-blue-200/80 pt-2 dark:border-cyan-900">
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {parsedTable.fileName}
                </span>
                <span>{parsedTable.rowCount} rows</span>
                <span>{parsedTable.columns.length} numeric cols</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-[11px]">
                  <span className="font-medium text-slate-600 dark:text-slate-300">X:</span>
                  <select
                    data-testid="graph-mapper-x-select"
                    value={mapperXCol}
                    onChange={(e) => setMapperXCol(Number(e.target.value))}
                    className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                  >
                    {parsedTable.columns.map((c, idx) => (
                      <option key={c.index} value={idx}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-1.5 text-[11px]">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    {t('graphStudio.yAxisAssign')}:
                  </span>
                  <select
                    data-testid="graph-mapper-yaxis-select"
                    value={mapperYAxis}
                    onChange={(e) => setMapperYAxis(e.target.value as 'left' | 'right')}
                    className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="left">{t('graphStudio.leftY')}</option>
                    <option value="right">{t('graphStudio.rightY')}</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Y:</span>
                {parsedTable.columns.map((c, idx) => {
                  const checked = mapperYCols.includes(idx);
                  return (
                    <label
                      key={c.index}
                      className={`inline-flex cursor-pointer items-center gap-1 border px-2 py-0.5 text-[11px] ${
                        checked
                          ? 'border-blue-600 bg-blue-100 text-blue-900 dark:border-cyan-400 dark:bg-cyan-950 dark:text-cyan-200'
                          : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        data-testid={`graph-mapper-y-col-${idx}`}
                        checked={checked}
                        onChange={() =>
                          setMapperYCols((prev) =>
                            prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
                          )
                        }
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
                <button
                  type="button"
                  data-testid="graph-apply-columns-btn"
                  disabled={mapperYCols.length === 0}
                  onClick={handleApplyColumnMapping}
                  className="ml-auto bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-cyan-600 dark:hover:bg-cyan-500"
                >
                  {t('graphStudio.mapperApplyBtn')}
                </button>
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('graphStudio.mapperHint')}
            </div>
          )}
        </div>
      )}

      {/* Optional compact dismissible notice */}
      {notice && (
        <div className="flex items-center justify-between border border-cyan-200 bg-cyan-50/70 px-2.5 py-1 text-[11px] text-cyan-900 dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-200">
          <span className="truncate">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="ml-2 shrink-0 text-cyan-700 hover:text-cyan-950 dark:text-cyan-300"
          >
            &times;
          </button>
        </div>
      )}

      {/* Asymmetric Split Stage: Publication Canvas (flex-1) + Collapsible Plot Inspector (w-72) */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start min-w-0">
        {/* Left/Center Publication Canvas Mat */}
        <div className="flex-1 min-w-0 border border-slate-200 bg-slate-100/70 p-2.5 dark:border-slate-800 dark:bg-slate-950">
          {/* Clean Unboxed Metadata Header (Zero Truncation in Tile 2-Up) */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <input
                type="text"
                aria-label={t('graphStudio.figureTitleAria')}
                value={doc.title}
                onChange={(e) => setDoc((prev) => ({ ...prev, title: e.target.value }))}
                className="min-w-[120px] flex-1 max-w-xs truncate border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-slate-900 hover:border-slate-300 focus:border-blue-500 focus:bg-white focus:outline-none dark:text-slate-100 dark:focus:bg-slate-900"
              />
              {doc.lastSourceBadge && (
                <span
                  data-testid="graph-studio-source-badge"
                  title={doc.lastSourceBadge}
                  className="max-w-[180px] truncate font-mono text-[11px] text-blue-700 dark:text-cyan-300"
                >
                  · {doc.lastSourceBadge}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
              <span>
                {presetSpec.widthCm} &times; {presetSpec.heightCm} cm
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {doc.series.filter((s) => s.visible).length} {t('graphStudio.layersUnit')}
              </span>
              {hasRightAxis && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Dual-Y</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                {t('graphStudio.ticksLabel')}: {doc.xAxis.tickDirection.toUpperCase()}
              </span>
            </div>
          </div>

          {/* Crisp Framed SVG Stage or Clean Real-Data-First Empty Stage */}
          <div className="relative mx-auto flex justify-center bg-white p-2 border border-slate-200 dark:border-slate-800">
            {doc.series.length === 0 ? (
              <div
                data-testid="graph-empty-stage"
                className="flex min-h-[300px] w-full flex-col items-center justify-center border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center"
              >
                <div className="max-w-md space-y-3">
                  <div className="text-sm font-semibold text-slate-800">
                    {t('graphStudio.emptyTitle')}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500">
                    {t('graphStudio.emptySubtitle')}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <label className="cursor-pointer bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700">
                      {t('graphStudio.emptyImportBtn')}
                      <input
                        type="file"
                        data-testid="graph-empty-file-input"
                        multiple
                        accept=".csv,.tsv,.txt,.mpt,.xy,.dat"
                        onChange={(e) => {
                          void handleUploadRealFile(e.target.files, false);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="graph-open-vault-btn"
                      onClick={() => setVaultPickerOpen(true)}
                      className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {t('fileVault.openVaultBtn')}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div
                  ref={svgWrapRef}
                  data-testid="graph-studio-canvas"
                  onMouseMove={handleCanvasPointerMove}
                  onMouseLeave={() => setProbeCoord(null)}
                  className="w-full cursor-crosshair select-none [&>svg]:h-auto [&>svg]:w-full [&>svg]:block"
                  style={{ maxWidth: `${presetSpec.svgWidth}px` }}
                  dangerouslySetInnerHTML={{ __html: svgMarkup }}
                />
                {probeCoord && (
                  <div className="pointer-events-none absolute bottom-3 left-3 border border-slate-300 bg-white/95 px-2 py-0.5 font-mono text-[10.5px] text-slate-800 tabular-nums">
                    X = {probeCoord.x} · Y = {probeCoord.y}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Collapsible Right Plot Inspector */}
        {inspectorOpen && (
          <aside
            data-testid="graph-studio-inspector"
            className="w-full lg:w-72 shrink-0 border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 p-1 text-[11px] dark:border-slate-800 dark:bg-slate-950">
              {(
                [
                  { id: 'series', label: t('graphStudio.tabs.series') },
                  { id: 'axes', label: t('graphStudio.tabs.axes') },
                  { id: 'annotate', label: t('graphStudio.tabs.annotate') },
                ] as { id: InspectorTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`graph-inspector-tab-${tab.id}`}
                  onClick={() => setInspectorTab(tab.id)}
                  className={`py-1 text-center font-medium transition-colors ${
                    inspectorTab === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="max-h-[520px] overflow-y-auto p-3 text-xs space-y-3">
              {inspectorTab === 'series' && (
                <>
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {t('graphStudio.seriesList')}
                    </div>
                    {doc.series.length === 0 ? (
                      <div className="border border-dashed border-slate-200 p-2 text-center text-[11px] text-slate-400 dark:border-slate-800">
                        {t('graphStudio.noSeriesYet')}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                        {doc.series.map((s) => (
                          <div
                            key={s.id}
                            onClick={() => setSelectedSeriesId(s.id)}
                            className={`flex cursor-pointer items-center justify-between gap-1.5 px-2 py-1.5 text-[11px] ${
                              activeSeries?.id === s.id
                                ? 'bg-blue-50/80 text-slate-900 dark:bg-cyan-950/50 dark:text-white'
                                : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <input
                                type="checkbox"
                                aria-label={`Toggle ${s.label}`}
                                checked={s.visible}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  updateSeries(s.id, { visible: e.target.checked });
                                }}
                              />
                              <span
                                className="inline-block h-2.5 w-2.5 shrink-0"
                                style={{ backgroundColor: s.color }}
                              />
                              <span className="truncate font-medium">{s.label}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0 font-mono text-[10px] text-slate-400">
                              <span>{s.yAxis === 'right' ? 'R' : 'L'}</span>
                              <button
                                type="button"
                                aria-label={`Remove ${s.label}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveSeries(s.id);
                                }}
                                className="px-1 text-slate-400 hover:text-rose-600"
                              >
                                &times;
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {activeSeries && (
                    <div className="space-y-2.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-500">{t('graphStudio.seriesLabel')}</span>
                        <input
                          type="text"
                          value={activeSeries.label}
                          onChange={(e) => updateSeries(activeSeries.id, { label: e.target.value })}
                          className="w-full border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                      </label>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-500">{t('graphStudio.yAxisAssign')}</span>
                          <select
                            data-testid="graph-series-yaxis-select"
                            value={activeSeries.yAxis}
                            onChange={(e) =>
                              updateSeries(activeSeries.id, { yAxis: e.target.value as 'left' | 'right' })
                            }
                            className="w-full border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="left">{t('graphStudio.leftY')}</option>
                            <option value="right">{t('graphStudio.rightY')}</option>
                          </select>
                        </label>

                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-500">{t('graphStudio.seriesType')}</span>
                          <select
                            value={activeSeries.chartType}
                            onChange={(e) =>
                              updateSeries(activeSeries.id, { chartType: e.target.value as GraphChartType })
                            }
                            className="w-full border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="line">{t('graphStudio.types.line')}</option>
                            <option value="scatter">{t('graphStudio.types.scatter')}</option>
                            <option value="line-symbol">{t('graphStudio.types.lineSymbol')}</option>
                            <option value="bar">{t('graphStudio.types.bar')}</option>
                            <option value="area">{t('graphStudio.types.area')}</option>
                            <option value="stack">{t('graphStudio.types.stack')}</option>
                          </select>
                        </label>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[11px] text-slate-500">{t('graphStudio.color')}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {GRAPH_PALETTES[doc.palette].colors.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`Color ${hex}`}
                              onClick={() => updateSeries(activeSeries.id, { color: hex })}
                              className={`h-5 w-5 border ${
                                activeSeries.color === hex
                                  ? 'border-slate-900 ring-1 ring-slate-900 dark:border-white'
                                  : 'border-slate-300'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                          <input
                            type="color"
                            aria-label="Custom color"
                            value={activeSeries.color}
                            onChange={(e) => updateSeries(activeSeries.id, { color: e.target.value })}
                            className="h-5 w-6 cursor-pointer border border-slate-300 bg-white p-0"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-500">{t('graphStudio.lineStyle')}</span>
                          <select
                            value={activeSeries.lineStyle}
                            onChange={(e) =>
                              updateSeries(activeSeries.id, { lineStyle: e.target.value as GraphLineStyle })
                            }
                            className="w-full border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="solid">{t('graphStudio.solid')}</option>
                            <option value="dashed">{t('graphStudio.dashed')}</option>
                            <option value="dotted">{t('graphStudio.dotted')}</option>
                          </select>
                        </label>

                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-500">{t('graphStudio.markerShape')}</span>
                          <select
                            value={activeSeries.markerShape}
                            onChange={(e) =>
                              updateSeries(activeSeries.id, { markerShape: e.target.value as GraphMarkerShape })
                            }
                            className="w-full border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="none">{t('graphStudio.markers.none')}</option>
                            <option value="circle">{t('graphStudio.markers.circle')}</option>
                            <option value="square">{t('graphStudio.markers.square')}</option>
                            <option value="triangle">{t('graphStudio.markers.triangle')}</option>
                            <option value="diamond">{t('graphStudio.markers.diamond')}</option>
                          </select>
                        </label>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-slate-500">
                          <span>{t('graphStudio.lineWidth')}</span>
                          <span className="font-mono tabular-nums">{activeSeries.lineWidth.toFixed(1)} pt</span>
                        </div>
                        <input
                          type="range"
                          min={0.5}
                          max={4}
                          step={0.5}
                          value={activeSeries.lineWidth}
                          onChange={(e) => updateSeries(activeSeries.id, { lineWidth: Number(e.target.value) })}
                          className="w-full accent-blue-600"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-slate-500">
                          <span>{t('graphStudio.opacity')}</span>
                          <span className="font-mono tabular-nums">{Math.round(activeSeries.opacity * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0.15}
                          max={1}
                          step={0.05}
                          value={activeSeries.opacity}
                          onChange={(e) => updateSeries(activeSeries.id, { opacity: Number(e.target.value) })}
                          className="w-full accent-blue-600"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

              {inspectorTab === 'axes' && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {t('graphStudio.xAxisHeader')}
                    </div>
                    <input
                      type="text"
                      value={doc.xAxis.label}
                      onChange={(e) => setDoc((p) => ({ ...p, xAxis: { ...p.xAxis, label: e.target.value } }))}
                      className="w-full border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        placeholder="Min (auto)"
                        value={doc.xAxis.min ?? ''}
                        onChange={(e) =>
                          setDoc((p) => ({
                            ...p,
                            xAxis: { ...p.xAxis, min: e.target.value === '' ? null : Number(e.target.value) },
                          }))
                        }
                        className="border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        type="number"
                        placeholder="Max (auto)"
                        value={doc.xAxis.max ?? ''}
                        onChange={(e) =>
                          setDoc((p) => ({
                            ...p,
                            xAxis: { ...p.xAxis, max: e.target.value === '' ? null : Number(e.target.value) },
                          }))
                        }
                        className="border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <select
                        data-testid="graph-xaxis-scale-select"
                        value={doc.xAxis.scale}
                        onChange={(e) =>
                          setDoc((p) => ({
                            ...p,
                            xAxis: { ...p.xAxis, scale: e.target.value as 'linear' | 'log10' },
                          }))
                        }
                        className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="linear">Linear</option>
                        <option value="log10">Log10</option>
                      </select>
                      <label className="inline-flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          data-testid="graph-reverse-x-checkbox"
                          checked={doc.xAxis.reversed}
                          onChange={(e) =>
                            setDoc((p) => ({ ...p, xAxis: { ...p.xAxis, reversed: e.target.checked } }))
                          }
                        />
                        {t('graphStudio.reverseX')}
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {t('graphStudio.yLeftHeader')}
                    </div>
                    <input
                      type="text"
                      value={doc.yAxisLeft.label}
                      onChange={(e) =>
                        setDoc((p) => ({ ...p, yAxisLeft: { ...p.yAxisLeft, label: e.target.value } }))
                      }
                      className="w-full border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        placeholder="Min (auto)"
                        value={doc.yAxisLeft.min ?? ''}
                        onChange={(e) =>
                          setDoc((p) => ({
                            ...p,
                            yAxisLeft: {
                              ...p.yAxisLeft,
                              min: e.target.value === '' ? null : Number(e.target.value),
                            },
                          }))
                        }
                        className="border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        type="number"
                        placeholder="Max (auto)"
                        value={doc.yAxisLeft.max ?? ''}
                        onChange={(e) =>
                          setDoc((p) => ({
                            ...p,
                            yAxisLeft: {
                              ...p.yAxisLeft,
                              max: e.target.value === '' ? null : Number(e.target.value),
                            },
                          }))
                        }
                        className="border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <select
                        data-testid="graph-yleft-scale-select"
                        value={doc.yAxisLeft.scale}
                        onChange={(e) =>
                          setDoc((p) => ({
                            ...p,
                            yAxisLeft: { ...p.yAxisLeft, scale: e.target.value as 'linear' | 'log10' },
                          }))
                        }
                        className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="linear">Linear</option>
                        <option value="log10">Log10</option>
                      </select>
                      <label className="inline-flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={doc.yAxisLeft.showGrid}
                          onChange={(e) =>
                            setDoc((p) => ({
                              ...p,
                              xAxis: { ...p.xAxis, showGrid: e.target.checked },
                              yAxisLeft: { ...p.yAxisLeft, showGrid: e.target.checked },
                            }))
                          }
                        />
                        {t('graphStudio.showGrid')}
                      </label>
                    </div>
                  </div>

                  {hasRightAxis && (
                    <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        {t('graphStudio.yRightHeader')}
                      </div>
                      <input
                        type="text"
                        value={doc.yAxisRight.label}
                        onChange={(e) =>
                          setDoc((p) => ({ ...p, yAxisRight: { ...p.yAxisRight, label: e.target.value } }))
                        }
                        className="w-full border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  )}

                  <div className="space-y-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-slate-600 dark:text-slate-300">
                        {t('graphStudio.tickDirection')}
                      </span>
                      <div className="inline-flex border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                        {(['in', 'out'] as const).map((dir) => (
                          <button
                            key={dir}
                            type="button"
                            data-testid={`graph-tick-${dir}-btn`}
                            onClick={() =>
                              setDoc((p) => ({
                                ...p,
                                xAxis: { ...p.xAxis, tickDirection: dir },
                                yAxisLeft: { ...p.yAxisLeft, tickDirection: dir },
                                yAxisRight: { ...p.yAxisRight, tickDirection: dir },
                              }))
                            }
                            className={`px-2 py-0.5 text-[10.5px] font-medium ${
                              doc.xAxis.tickDirection === dir
                                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {dir === 'in' ? t('graphStudio.tickIn') : t('graphStudio.tickOut')}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-500">
                        <span>{t('graphStudio.axisFontSize')}</span>
                        <span className="font-mono tabular-nums">{doc.xAxis.fontSize} pt</span>
                      </div>
                      <input
                        type="range"
                        min={9}
                        max={16}
                        step={1}
                        value={doc.xAxis.fontSize}
                        onChange={(e) => {
                          const fs = Number(e.target.value);
                          setDoc((p) => ({
                            ...p,
                            xAxis: { ...p.xAxis, fontSize: fs },
                            yAxisLeft: { ...p.yAxisLeft, fontSize: fs },
                            yAxisRight: { ...p.yAxisRight, fontSize: fs },
                          }));
                        }}
                        className="w-full accent-blue-600"
                      />
                    </div>
                  </div>
                </div>
              )}

              {inspectorTab === 'annotate' && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {t('graphStudio.addAnnotationHeader')}
                    </div>
                    <select
                      data-testid="graph-ann-kind-select"
                      value={annKind}
                      onChange={(e) => setAnnKind(e.target.value as GraphAnnotation['kind'])}
                      className="w-full border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="hline">{t('graphStudio.annHline')}</option>
                      <option value="vline">{t('graphStudio.annVline')}</option>
                      <option value="text">{t('graphStudio.annText')}</option>
                      <option value="arrow">{t('graphStudio.annArrow')}</option>
                    </select>

                    <input
                      type="text"
                      data-testid="graph-ann-text-input"
                      placeholder="Label (e.g. E = 0 V)"
                      value={annText}
                      onChange={(e) => setAnnText(e.target.value)}
                      className="w-full border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />

                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="number"
                        aria-label="Annotation X"
                        value={annX}
                        onChange={(e) => setAnnX(e.target.value)}
                        placeholder="X"
                        className="border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        type="number"
                        aria-label="Annotation Y"
                        value={annY}
                        onChange={(e) => setAnnY(e.target.value)}
                        placeholder="Y"
                        className="border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        type="color"
                        aria-label="Annotation Color"
                        value={annColor}
                        onChange={(e) => setAnnColor(e.target.value)}
                        className="h-7 w-full border border-slate-300 bg-white p-0.5"
                      />
                    </div>

                    <button
                      type="button"
                      data-testid="graph-add-annotation-btn"
                      onClick={handleAddAnnotation}
                      className="w-full bg-slate-900 py-1 text-[11px] font-medium text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500"
                    >
                      {t('graphStudio.addAnnotationBtn')}
                    </button>
                  </div>

                  {doc.annotations.length > 0 && (
                    <div className="space-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
                      {doc.annotations.map((ann) => (
                        <div
                          key={ann.id}
                          className="flex items-center justify-between border border-slate-200 px-2 py-1 text-[11px] dark:border-slate-800"
                        >
                          <span className="truncate font-mono">
                            [{ann.kind}] {ann.text}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setDoc((p) => ({
                                ...p,
                                annotations: p.annotations.filter((a) => a.id !== ann.id),
                              }))
                            }
                            className="ml-2 text-slate-400 hover:text-rose-600"
                          >
                            &times;
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={doc.showLegend}
                        onChange={(e) => setDoc((p) => ({ ...p, showLegend: e.target.checked }))}
                      />
                      {t('graphStudio.showLegend')}
                    </label>
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Shared Workspace File Picker Modal */}
      <WorkspaceFilePickerModal
        open={vaultPickerOpen}
        title={t('graphStudio.vaultPickerTitle')}
        acceptKinds={['tabular', 'spectroscopy']}
        acceptAttr=".csv,.tsv,.txt,.mpt,.xy,.dat"
        sampleOptions={[{ id: 'dual_y_sample', label: t('graphStudio.sampleDualYLabel') }]}
        onClose={() => setVaultPickerOpen(false)}
        onSelectFiles={(files) => {
          if (files.length === 1 && mapperOpen) {
            ingestRealVaultFile(files[0], 'open-mapper');
          } else {
            files.forEach((f) => ingestRealVaultFile(f, 'quick-plot'));
          }
        }}
        onSelectSample={() => handleLoadSampleFigure()}
      />
      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`${(doc.title || 'graph_figure').replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.lfgraph.json`}
        extension=".lfgraph.json"
        defaultFolderPath="/試算表與繪圖"
        studioToolId="graph_studio"
        mimeType="application/json"
        defaultTags={['GraphStudio', doc.journalPreset]}
        getPayload={() => {
          const svg = doc.series.length > 0 ? buildGraphStudioSvg(doc) : '';
          return {
            content: JSON.stringify(doc, null, 2),
            thumbnailUrl: svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined,
          };
        }}
        onSaved={(saved) => {
          setSaveToast(
            t('fileManager.savedSuccess', {
              name: saved.name,
              folder: saved.folderPath ?? '/試算表與繪圖',
              version: saved.version ?? 1,
            })
          );
          window.setTimeout(() => setSaveToast(null), 4000);
        }}
        onClose={() => setSaveModalOpen(false)}
      />
      <WorkspaceSaveToast message={saveToast} onDismiss={() => setSaveToast(null)} />
    </div>
  );
};
