// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v9.0 — Pure Publication-Grade Graph Studio Engine
 * Decoupled scientific plotting data model, journal presets (ACS / Nature / IEEE),
 * colorblind-safe palettes (Nature / Science / Viridis / Okabe-Ito),
 * linear/log10 + reversed axis math, error bars, dual-Y layers, annotations,
 * particle histogram binning, and standalone publication vector SVG generator.
 */

export type GraphChartType = 'line' | 'scatter' | 'line-symbol' | 'bar' | 'area' | 'stack';
export type GraphMarkerShape = 'none' | 'circle' | 'square' | 'triangle' | 'diamond';
export type GraphLineStyle = 'solid' | 'dashed' | 'dotted';
export type GraphPaletteId = 'nature' | 'science' | 'viridis' | 'okabe-ito';
export type JournalPresetId =
  | 'free'
  | 'acs-single'
  | 'acs-double'
  | 'nature-single'
  | 'nature-double'
  | 'ieee-single';

export interface GraphSeriesLayer {
  id: string;
  label: string;
  sourceTag?: string;
  x: number[];
  y: number[];
  yErr?: number[];
  yAxis: 'left' | 'right';
  chartType: GraphChartType;
  color: string;
  lineWidth: number;
  lineStyle: GraphLineStyle;
  markerShape: GraphMarkerShape;
  markerSize: number;
  opacity: number;
  visible: boolean;
}

export interface GraphAxisConfig {
  label: string;
  min: number | null;
  max: number | null;
  scale: 'linear' | 'log10';
  reversed: boolean;
  tickDirection: 'in' | 'out';
  fontSize: number;
  showGrid: boolean;
}

export interface GraphAnnotation {
  id: string;
  kind: 'text' | 'arrow' | 'hline' | 'vline';
  text: string;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  color: string;
}

export interface GraphDocument {
  id: string;
  title: string;
  palette: GraphPaletteId;
  journalPreset: JournalPresetId;
  showLegend: boolean;
  enJournalLock: boolean;
  xAxis: GraphAxisConfig;
  yAxisLeft: GraphAxisConfig;
  yAxisRight: GraphAxisConfig;
  series: GraphSeriesLayer[];
  annotations: GraphAnnotation[];
  lastSourceBadge?: string;
}

export interface GraphDispatchPayload {
  id: string;
  title: string;
  xLabel: string;
  yLabel: string;
  mode: 'replace' | 'overlay' | 'new-window';
  sourceBadge: string;
  chartType?: GraphChartType;
  yAxis?: 'left' | 'right';
  reversedX?: boolean;
  seriesList: Array<{
    id: string;
    label: string;
    x: number[];
    y: number[];
    yErr?: number[];
    color?: string;
    lineWidth?: number;
    dashed?: boolean;
    chartType?: GraphChartType;
    yAxis?: 'left' | 'right';
    markerShape?: GraphMarkerShape;
  }>;
  nonce: number;
}

export const GRAPH_PALETTES: Record<GraphPaletteId, { name: string; colors: string[] }> = {
  nature: {
    name: 'Nature (NPG)',
    colors: ['#E64B35', '#4DBBD5', '#00A087', '#3C5488', '#F39B7F', '#8491B4', '#91D1C2', '#DC0000'],
  },
  science: {
    name: 'Science (AAAS)',
    colors: ['#3B4992', '#EE0000', '#008B45', '#631879', '#008280', '#BB0021', '#5F559B', '#A20056'],
  },
  viridis: {
    name: 'Viridis (Perceptual)',
    colors: ['#440154', '#3B528B', '#21918C', '#5EC962', '#FDE725', '#31688E', '#35B779', '#90D743'],
  },
  'okabe-ito': {
    name: 'Okabe-Ito (CVD-Safe)',
    colors: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#000000', '#F0E442'],
  },
};

export interface JournalPresetSpec {
  id: JournalPresetId;
  label: string;
  widthCm: number;
  heightCm: number;
  aspectRatio: number;
  svgWidth: number;
  svgHeight: number;
  baseFontSize: number;
  defaultTickDirection: 'in' | 'out';
}

export const JOURNAL_PRESETS: Record<JournalPresetId, JournalPresetSpec> = {
  free: {
    id: 'free',
    label: 'Free Canvas (16:10)',
    widthCm: 16.0,
    heightCm: 10.0,
    aspectRatio: 1.6,
    svgWidth: 800,
    svgHeight: 500,
    baseFontSize: 12,
    defaultTickDirection: 'in',
  },
  'acs-single': {
    id: 'acs-single',
    label: 'ACS Single Col (8.5 cm)',
    widthCm: 8.5,
    heightCm: 6.4,
    aspectRatio: 8.5 / 6.4,
    svgWidth: 680,
    svgHeight: 512,
    baseFontSize: 13,
    defaultTickDirection: 'in',
  },
  'acs-double': {
    id: 'acs-double',
    label: 'ACS Double Col (17.8 cm)',
    widthCm: 17.8,
    heightCm: 8.9,
    aspectRatio: 2.0,
    svgWidth: 880,
    svgHeight: 440,
    baseFontSize: 12,
    defaultTickDirection: 'in',
  },
  'nature-single': {
    id: 'nature-single',
    label: 'Nature Single Col (8.9 cm)',
    widthCm: 8.9,
    heightCm: 6.7,
    aspectRatio: 8.9 / 6.7,
    svgWidth: 680,
    svgHeight: 512,
    baseFontSize: 12,
    defaultTickDirection: 'out',
  },
  'nature-double': {
    id: 'nature-double',
    label: 'Nature Double Col (18.3 cm)',
    widthCm: 18.3,
    heightCm: 9.2,
    aspectRatio: 18.3 / 9.2,
    svgWidth: 880,
    svgHeight: 442,
    baseFontSize: 11,
    defaultTickDirection: 'out',
  },
  'ieee-single': {
    id: 'ieee-single',
    label: 'IEEE Single Col (8.89 cm)',
    widthCm: 8.89,
    heightCm: 6.2,
    aspectRatio: 8.89 / 6.2,
    svgWidth: 700,
    svgHeight: 488,
    baseFontSize: 12,
    defaultTickDirection: 'in',
  },
};

export function createDefaultGraphDocument(seed?: Partial<GraphDocument>): GraphDocument {
  const palette: GraphPaletteId = seed?.palette ?? 'okabe-ito';
  const colors = GRAPH_PALETTES[palette].colors;

  const defaultSeries: GraphSeriesLayer[] = seed?.series ?? [
    {
      id: 'series-1',
      label: 'Response A (Mean ± SD)',
      sourceTag: 'Workbook',
      x: [1, 2, 5, 10, 15, 20],
      y: [242.5, 228.4, 206.1, 184.2, 166.8, 152.4],
      yErr: [4.2, 3.8, 4.5, 3.6, 4.1, 3.9],
      yAxis: 'left',
      chartType: 'line-symbol',
      color: colors[0],
      lineWidth: 2,
      lineStyle: 'solid',
      markerShape: 'circle',
      markerSize: 4.5,
      opacity: 1,
      visible: true,
    },
    {
      id: 'series-2',
      label: 'Coulombic Efficiency (%)',
      sourceTag: 'Pipeline',
      x: [1, 2, 5, 10, 15, 20],
      y: [96.4, 97.8, 98.6, 99.1, 99.3, 99.5],
      yAxis: 'right',
      chartType: 'line-symbol',
      color: colors[1],
      lineWidth: 1.8,
      lineStyle: 'dashed',
      markerShape: 'square',
      markerSize: 4,
      opacity: 0.95,
      visible: true,
    },
  ];

  return {
    id: seed?.id ?? `graph-${Date.now().toString(36)}`,
    title: seed?.title ?? 'Rate Capability & Efficiency (Dual-Y)',
    palette,
    journalPreset: seed?.journalPreset ?? 'acs-single',
    showLegend: seed?.showLegend ?? true,
    enJournalLock: seed?.enJournalLock ?? true,
    xAxis: {
      label: 'Current Density (A g⁻¹)',
      min: null,
      max: null,
      scale: 'linear',
      reversed: false,
      tickDirection: 'in',
      fontSize: 12,
      showGrid: true,
      ...(seed?.xAxis ?? {}),
    },
    yAxisLeft: {
      label: 'Specific Capacitance (F g⁻¹)',
      min: null,
      max: null,
      scale: 'linear',
      reversed: false,
      tickDirection: 'in',
      fontSize: 12,
      showGrid: true,
      ...(seed?.yAxisLeft ?? {}),
    },
    yAxisRight: {
      label: 'Efficiency (%)',
      min: 90,
      max: 102,
      scale: 'linear',
      reversed: false,
      tickDirection: 'in',
      fontSize: 12,
      showGrid: false,
      ...(seed?.yAxisRight ?? {}),
    },
    series: defaultSeries,
    annotations: seed?.annotations ?? [],
    lastSourceBadge: seed?.lastSourceBadge,
  };
}

export function applyPaletteToDocument(doc: GraphDocument, palette: GraphPaletteId): GraphDocument {
  const colors = GRAPH_PALETTES[palette].colors;
  return {
    ...doc,
    palette,
    series: doc.series.map((s, idx) => ({
      ...s,
      color: colors[idx % colors.length],
    })),
  };
}

export function applyJournalPresetToDocument(
  doc: GraphDocument,
  presetId: JournalPresetId
): GraphDocument {
  const spec = JOURNAL_PRESETS[presetId];
  return {
    ...doc,
    journalPreset: presetId,
    xAxis: {
      ...doc.xAxis,
      fontSize: spec.baseFontSize,
      tickDirection: spec.defaultTickDirection,
    },
    yAxisLeft: {
      ...doc.yAxisLeft,
      fontSize: spec.baseFontSize,
      tickDirection: spec.defaultTickDirection,
    },
    yAxisRight: {
      ...doc.yAxisRight,
      fontSize: spec.baseFontSize,
      tickDirection: spec.defaultTickDirection,
    },
  };
}

export function addOrOverlaySeries(
  doc: GraphDocument,
  payload: GraphDispatchPayload
): GraphDocument {
  const colors = GRAPH_PALETTES[doc.palette].colors;
  const baseSeries = payload.mode === 'overlay' ? [...doc.series] : [];

  const incoming: GraphSeriesLayer[] = payload.seriesList.map((s, idx) => {
    const colorIdx = (baseSeries.length + idx) % colors.length;
    return {
      id: `${s.id}-${payload.nonce}-${idx}`,
      label: s.label,
      sourceTag: payload.sourceBadge,
      x: s.x,
      y: s.y,
      yErr: s.yErr,
      yAxis: s.yAxis ?? payload.yAxis ?? 'left',
      chartType: s.chartType ?? payload.chartType ?? 'line-symbol',
      color: s.color ?? colors[colorIdx],
      lineWidth: s.lineWidth ?? 2,
      lineStyle: s.dashed ? 'dashed' : 'solid',
      markerShape: s.markerShape ?? (s.x.length <= 28 ? 'circle' : 'none'),
      markerSize: 4,
      opacity: 1,
      visible: true,
    };
  });

  const nextSeries =
    payload.mode === 'overlay' ? [...baseSeries, ...incoming] : incoming;

  const hasRight = nextSeries.some((s) => s.visible && s.yAxis === 'right');

  return {
    ...doc,
    title: payload.mode === 'overlay' ? `${doc.title} + ${payload.title}` : payload.title,
    xAxis: {
      ...doc.xAxis,
      label: payload.mode === 'overlay' ? doc.xAxis.label : payload.xLabel,
      reversed: payload.reversedX ?? (payload.mode === 'overlay' ? doc.xAxis.reversed : false),
      min: payload.mode === 'overlay' ? doc.xAxis.min : null,
      max: payload.mode === 'overlay' ? doc.xAxis.max : null,
    },
    yAxisLeft: {
      ...doc.yAxisLeft,
      label:
        payload.mode === 'overlay' && payload.yAxis !== 'left'
          ? doc.yAxisLeft.label
          : payload.yLabel,
      min: payload.mode === 'overlay' ? doc.yAxisLeft.min : null,
      max: payload.mode === 'overlay' ? doc.yAxisLeft.max : null,
    },
    yAxisRight: hasRight
      ? {
          ...doc.yAxisRight,
          label:
            payload.yAxis === 'right' ? payload.yLabel : doc.yAxisRight.label,
        }
      : { ...doc.yAxisRight, min: null, max: null },
    series: nextSeries,
    lastSourceBadge: payload.sourceBadge,
  };
}

export interface ComputedAxisBounds {
  min: number;
  max: number;
  ticks: number[];
  scale: 'linear' | 'log10';
}

export function computeAxisBounds(
  values: number[],
  config: GraphAxisConfig
): ComputedAxisBounds {
  const finite = values.filter((v) => Number.isFinite(v) && (config.scale === 'linear' || v > 0));
  let rawMin = finite.length > 0 ? Math.min(...finite) : config.scale === 'log10' ? 0.1 : 0;
  let rawMax = finite.length > 0 ? Math.max(...finite) : config.scale === 'log10' ? 10 : 1;

  if (config.scale === 'log10') {
    const minVal =
      config.min !== null && Number.isFinite(config.min) && config.min > 0
        ? config.min
        : Math.max(1e-9, rawMin);
    const maxVal =
      config.max !== null && Number.isFinite(config.max) && config.max > minVal
        ? config.max
        : Math.max(minVal * 10, rawMax);
    const expMin = Math.floor(Math.log10(minVal));
    const expMax = Math.ceil(Math.log10(maxVal));
    const safeMaxExp = expMax <= expMin ? expMin + 1 : expMax;
    const ticks: number[] = [];
    for (let e = expMin; e <= safeMaxExp; e++) {
      ticks.push(Math.pow(10, e));
    }
    return {
      min: Math.pow(10, expMin),
      max: Math.pow(10, safeMaxExp),
      ticks,
      scale: 'log10',
    };
  }

  if (rawMin === rawMax) {
    rawMin -= 1;
    rawMax += 1;
  } else {
    const pad = (rawMax - rawMin) * 0.06;
    rawMin -= pad;
    rawMax += pad;
  }

  const min = config.min !== null && Number.isFinite(config.min) ? config.min : rawMin;
  const max =
    config.max !== null && Number.isFinite(config.max) && config.max > min ? config.max : rawMax;

  const tickCount = 5;
  const ticks = Array.from({ length: tickCount }, (_, i) => min + ((max - min) * i) / (tickCount - 1));
  return { min, max, ticks, scale: 'linear' };
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTickValue(val: number, scale: 'linear' | 'log10'): string {
  if (!Number.isFinite(val)) return '0';
  if (scale === 'log10') {
    const exp = Math.round(Math.log10(Math.max(1e-12, val)));
    if (Math.abs(val - Math.pow(10, exp)) / Math.max(1e-12, val) < 1e-3) {
      return `10^${exp}`;
    }
  }
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs >= 1e4 || abs < 1e-2) return val.toExponential(1);
  if (abs >= 100) return val.toFixed(0);
  if (abs >= 10) return val.toFixed(1);
  return val.toFixed(2);
}

export function mapCoord(
  val: number,
  bounds: ComputedAxisBounds,
  pxStart: number,
  pxEnd: number,
  reversed = false
): number {
  let t: number;
  if (bounds.scale === 'log10') {
    const v = Math.max(bounds.min, val);
    const lMin = Math.log10(bounds.min);
    const lMax = Math.log10(bounds.max);
    t = (Math.log10(v) - lMin) / Math.max(1e-9, lMax - lMin);
  } else {
    t = (val - bounds.min) / Math.max(1e-9, bounds.max - bounds.min);
  }
  const clamped = Math.max(-0.5, Math.min(1.5, t));
  const u = reversed ? 1 - clamped : clamped;
  return pxStart + u * (pxEnd - pxStart);
}

function renderMarkerSvg(
  shape: GraphMarkerShape,
  cx: number,
  cy: number,
  size: number,
  color: string,
  opacity: number
): string {
  if (shape === 'none') return '';
  const x = cx.toFixed(2);
  const y = cy.toFixed(2);
  const s = size.toFixed(2);
  if (shape === 'circle') {
    return `<circle cx="${x}" cy="${y}" r="${s}" fill="${color}" stroke="#ffffff" stroke-width="0.9" opacity="${opacity}" />`;
  }
  if (shape === 'square') {
    return `<rect x="${(cx - size).toFixed(2)}" y="${(cy - size).toFixed(2)}" width="${(size * 2).toFixed(2)}" height="${(size * 2).toFixed(2)}" fill="${color}" stroke="#ffffff" stroke-width="0.9" opacity="${opacity}" />`;
  }
  if (shape === 'triangle') {
    const pts = `${cx.toFixed(2)},${(cy - size * 1.25).toFixed(2)} ${(cx - size * 1.1).toFixed(2)},${(cy + size).toFixed(2)} ${(cx + size * 1.1).toFixed(2)},${(cy + size).toFixed(2)}`;
    return `<polygon points="${pts}" fill="${color}" stroke="#ffffff" stroke-width="0.9" opacity="${opacity}" />`;
  }
  // diamond
  const pts = `${cx.toFixed(2)},${(cy - size * 1.2).toFixed(2)} ${(cx + size * 1.2).toFixed(2)},${cy.toFixed(2)} ${cx.toFixed(2)},${(cy + size * 1.2).toFixed(2)} ${(cx - size * 1.2).toFixed(2)},${cy.toFixed(2)}`;
  return `<polygon points="${pts}" fill="${color}" stroke="#ffffff" stroke-width="0.9" opacity="${opacity}" />`;
}

/**
 * Generates a standalone publication-grade vector SVG string from a GraphDocument.
 * Supports: Dual-Y axes, Log10 scale, Reversed X-axis, In/Out ticks, Error Bars (±yErr),
 * Line / Scatter / Line+Symbol / Bar / Area / Stack, Reference lines, Arrows, and Text annotations.
 */
export function buildGraphStudioSvg(
  doc: GraphDocument,
  widthOverride?: number,
  heightOverride?: number
): string {
  const preset = JOURNAL_PRESETS[doc.journalPreset];
  const width = widthOverride ?? preset.svgWidth;
  const height = heightOverride ?? preset.svgHeight;

  const visibleSeries = doc.series.filter((s) => s.visible && s.x.length > 0 && s.y.length > 0);
  const leftSeries = visibleSeries.filter((s) => s.yAxis === 'left');
  const rightSeries = visibleSeries.filter((s) => s.yAxis === 'right');
  const hasRightAxis = rightSeries.length > 0;
  const isStacked = visibleSeries.length > 1 && visibleSeries.every((s) => s.chartType === 'stack');

  const padL = 68;
  const padR = hasRightAxis ? 68 : 28;
  const padT = 38;
  const padB = 56;
  const plotW = Math.max(120, width - padL - padR);
  const plotH = Math.max(100, height - padT - padB);

  const allX = visibleSeries.flatMap((s) => s.x);
  const xBounds = computeAxisBounds(allX, doc.xAxis);

  const leftYVals = leftSeries.flatMap((s) =>
    s.y.flatMap((v, idx) => {
      const err = s.yErr?.[idx] ?? 0;
      return err > 0 ? [v - err, v + err] : [v];
    })
  );
  const rightYVals = rightSeries.flatMap((s) =>
    s.y.flatMap((v, idx) => {
      const err = s.yErr?.[idx] ?? 0;
      return err > 0 ? [v - err, v + err] : [v];
    })
  );
  const yLeftBounds = computeAxisBounds(
    leftYVals.length > 0 ? leftYVals : rightYVals,
    doc.yAxisLeft
  );
  const yRightBounds = computeAxisBounds(rightYVals, doc.yAxisRight);

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-journal-preset="${doc.journalPreset}" data-tick-dir="${doc.xAxis.tickDirection}">`
  );
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" />`);

  // Arrowhead marker definition
  parts.push(
    `<defs><marker id="lf-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#0f172a" /></marker></defs>`
  );

  // Title
  parts.push(
    `<text x="${(padL + plotW / 2).toFixed(1)}" y="22" text-anchor="middle" font-family="Plus Jakarta Sans, IBM Plex Sans, Arial, sans-serif" font-size="${doc.xAxis.fontSize + 2}" font-weight="600" fill="#0f172a">${escapeXml(doc.title)}</text>`
  );

  // Plot frame box (scientific closed frame)
  parts.push(
    `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#0f172a" stroke-width="1.2" />`
  );

  // Grid lines
  if (doc.xAxis.showGrid) {
    for (const xt of xBounds.ticks) {
      const px = mapCoord(xt, xBounds, padL, padL + plotW, doc.xAxis.reversed);
      if (px > padL + 1 && px < padL + plotW - 1) {
        parts.push(
          `<line x1="${px.toFixed(2)}" y1="${padT}" x2="${px.toFixed(2)}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-width="0.75" />`
        );
      }
    }
  }
  if (doc.yAxisLeft.showGrid && !isStacked) {
    for (const yt of yLeftBounds.ticks) {
      const py = mapCoord(yt, yLeftBounds, padT + plotH, padT, doc.yAxisLeft.reversed);
      if (py > padT + 1 && py < padT + plotH - 1) {
        parts.push(
          `<line x1="${padL}" y1="${py.toFixed(2)}" x2="${padL + plotW}" y2="${py.toFixed(2)}" stroke="#e2e8f0" stroke-width="0.75" />`
        );
      }
    }
  }

  // X ticks (In vs Out)
  const tickLen = 5;
  for (const xt of xBounds.ticks) {
    const px = mapCoord(xt, xBounds, padL, padL + plotW, doc.xAxis.reversed);
    const yTickEnd = doc.xAxis.tickDirection === 'in' ? padT + plotH - tickLen : padT + plotH + tickLen;
    parts.push(
      `<line x1="${px.toFixed(2)}" y1="${padT + plotH}" x2="${px.toFixed(2)}" y2="${yTickEnd}" stroke="#0f172a" stroke-width="1.1" />`
    );
    // Top mirror tick when tickDirection === 'in'
    if (doc.xAxis.tickDirection === 'in') {
      parts.push(
        `<line x1="${px.toFixed(2)}" y1="${padT}" x2="${px.toFixed(2)}" y2="${padT + tickLen}" stroke="#0f172a" stroke-width="1.1" />`
      );
    }
    parts.push(
      `<text x="${px.toFixed(2)}" y="${padT + plotH + 17}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="${Math.max(9, doc.xAxis.fontSize - 1)}" fill="#334155">${escapeXml(formatTickValue(xt, xBounds.scale))}</text>`
    );
  }

  // Left Y ticks
  if (!isStacked) {
    for (const yt of yLeftBounds.ticks) {
      const py = mapCoord(yt, yLeftBounds, padT + plotH, padT, doc.yAxisLeft.reversed);
      const xTickEnd = doc.yAxisLeft.tickDirection === 'in' ? padL + tickLen : padL - tickLen;
      parts.push(
        `<line x1="${padL}" y1="${py.toFixed(2)}" x2="${xTickEnd}" y2="${py.toFixed(2)}" stroke="#0f172a" stroke-width="1.1" />`
      );
      parts.push(
        `<text x="${padL - 8}" y="${(py + 3.5).toFixed(2)}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="${Math.max(9, doc.yAxisLeft.fontSize - 1)}" fill="#334155">${escapeXml(formatTickValue(yt, yLeftBounds.scale))}</text>`
      );
    }
  }

  // Right Y ticks (Dual-Y)
  if (hasRightAxis && !isStacked) {
    const rightColor = rightSeries[0]?.color ?? '#D55E00';
    for (const yt of yRightBounds.ticks) {
      const py = mapCoord(yt, yRightBounds, padT + plotH, padT, doc.yAxisRight.reversed);
      const xTickEnd =
        doc.yAxisRight.tickDirection === 'in' ? padL + plotW - tickLen : padL + plotW + tickLen;
      parts.push(
        `<line x1="${padL + plotW}" y1="${py.toFixed(2)}" x2="${xTickEnd}" y2="${py.toFixed(2)}" stroke="${rightColor}" stroke-width="1.1" />`
      );
      parts.push(
        `<text x="${padL + plotW + 8}" y="${(py + 3.5).toFixed(2)}" text-anchor="start" font-family="JetBrains Mono, monospace" font-size="${Math.max(9, doc.yAxisRight.fontSize - 1)}" fill="${rightColor}">${escapeXml(formatTickValue(yt, yRightBounds.scale))}</text>`
      );
    }
    parts.push(
      `<text x="${width - 14}" y="${(padT + plotH / 2).toFixed(1)}" text-anchor="middle" transform="rotate(90 ${width - 14} ${(padT + plotH / 2).toFixed(1)})" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="${doc.yAxisRight.fontSize}" font-weight="600" fill="${rightColor}">${escapeXml(doc.yAxisRight.label)}</text>`
    );
  }

  // Axis Titles
  parts.push(
    `<text x="${(padL + plotW / 2).toFixed(1)}" y="${height - 12}" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="${doc.xAxis.fontSize}" font-weight="600" fill="#0f172a">${escapeXml(doc.xAxis.label)}${doc.xAxis.reversed ? ' (Reversed)' : ''}</text>`
  );
  parts.push(
    `<text x="16" y="${(padT + plotH / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 16 ${(padT + plotH / 2).toFixed(1)})" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="${doc.yAxisLeft.fontSize}" font-weight="600" fill="#0f172a">${escapeXml(doc.yAxisLeft.label)}</text>`
  );

  // Clip plot area for curves
  parts.push(
    `<clipPath id="lf-plot-clip"><rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" /></clipPath><g clip-path="url(#lf-plot-clip)">`
  );

  // Series rendering
  const barSeriesList = visibleSeries.filter((s) => s.chartType === 'bar');
  visibleSeries.forEach((s, sIdx) => {
    const n = Math.min(s.x.length, s.y.length);
    const useRight = s.yAxis === 'right' && hasRightAxis;
    const subTop = isStacked ? padT + (sIdx * plotH) / visibleSeries.length + 6 : padT;
    const subBottom = isStacked ? padT + ((sIdx + 1) * plotH) / visibleSeries.length - 6 : padT + plotH;
    const yB = isStacked
      ? computeAxisBounds(s.y, doc.yAxisLeft)
      : useRight
        ? yRightBounds
        : yLeftBounds;
    const yReversed = useRight ? doc.yAxisRight.reversed : doc.yAxisLeft.reversed;

    if (isStacked && sIdx > 0) {
      parts.push(
        `<line x1="${padL}" y1="${(subTop - 6).toFixed(2)}" x2="${padL + plotW}" y2="${(subTop - 6).toFixed(2)}" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="4 3" />`
      );
    }

    const dashAttr =
      s.lineStyle === 'dashed'
        ? ' stroke-dasharray="6 4"'
        : s.lineStyle === 'dotted'
          ? ' stroke-dasharray="2 3"'
          : '';

    if (s.chartType === 'bar') {
      const barGroupIdx = Math.max(0, barSeriesList.indexOf(s));
      const barGroupCount = Math.max(1, barSeriesList.length);
      const stepPx = plotW / Math.max(1, n + 1);
      const barW = Math.max(4, Math.min(28, (stepPx * 0.72) / barGroupCount));
      const baseZeroY = Math.min(
        subBottom,
        Math.max(subTop, mapCoord(0, yB, subBottom, subTop, yReversed))
      );

      for (let i = 0; i < n; i++) {
        const cx = mapCoord(s.x[i], xBounds, padL, padL + plotW, doc.xAxis.reversed);
        const cy = mapCoord(s.y[i], yB, subBottom, subTop, yReversed);
        const bx = cx - (barW * barGroupCount) / 2 + barGroupIdx * barW;
        const rectY = Math.min(cy, baseZeroY);
        const rectH = Math.max(1, Math.abs(baseZeroY - cy));
        parts.push(
          `<rect x="${bx.toFixed(2)}" y="${rectY.toFixed(2)}" width="${barW.toFixed(2)}" height="${rectH.toFixed(2)}" fill="${s.color}" opacity="${Math.min(0.9, s.opacity)}" stroke="#0f172a" stroke-width="0.6" />`
        );
      }
    } else {
      const pts: { px: number; py: number; errTop?: number; errBot?: number }[] = [];
      for (let i = 0; i < n; i++) {
        if (!Number.isFinite(s.x[i]) || !Number.isFinite(s.y[i])) continue;
        const px = mapCoord(s.x[i], xBounds, padL, padL + plotW, doc.xAxis.reversed);
        const py = mapCoord(s.y[i], yB, subBottom, subTop, yReversed);
        const err = s.yErr?.[i];
        const errTop =
          err && Number.isFinite(err) && err > 0
            ? mapCoord(s.y[i] + err, yB, subBottom, subTop, yReversed)
            : undefined;
        const errBot =
          err && Number.isFinite(err) && err > 0
            ? mapCoord(s.y[i] - err, yB, subBottom, subTop, yReversed)
            : undefined;
        pts.push({ px, py, errTop, errBot });
      }

      if (pts.length >= 2 && (s.chartType === 'area' || s.chartType === 'line' || s.chartType === 'line-symbol' || s.chartType === 'stack')) {
        const dPath = pts
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.px.toFixed(2)} ${p.py.toFixed(2)}`)
          .join(' ');
        if (s.chartType === 'area') {
          const areaPath = `${dPath} L ${pts[pts.length - 1].px.toFixed(2)} ${subBottom.toFixed(2)} L ${pts[0].px.toFixed(2)} ${subBottom.toFixed(2)} Z`;
          parts.push(`<path d="${areaPath}" fill="${s.color}" opacity="${(s.opacity * 0.22).toFixed(2)}" />`);
        }
        parts.push(
          `<path d="${dPath}" fill="none" stroke="${s.color}" stroke-width="${s.lineWidth}" opacity="${s.opacity}"${dashAttr} />`
        );
      }

      // Error bars (±yErr)
      for (const p of pts) {
        if (p.errTop !== undefined && p.errBot !== undefined) {
          parts.push(
            `<line x1="${p.px.toFixed(2)}" y1="${p.errTop.toFixed(2)}" x2="${p.px.toFixed(2)}" y2="${p.errBot.toFixed(2)}" stroke="${s.color}" stroke-width="1.1" opacity="${s.opacity}" />`
          );
          parts.push(
            `<line x1="${(p.px - 3.5).toFixed(2)}" y1="${p.errTop.toFixed(2)}" x2="${(p.px + 3.5).toFixed(2)}" y2="${p.errTop.toFixed(2)}" stroke="${s.color}" stroke-width="1.1" />`
          );
          parts.push(
            `<line x1="${(p.px - 3.5).toFixed(2)}" y1="${p.errBot.toFixed(2)}" x2="${(p.px + 3.5).toFixed(2)}" y2="${p.errBot.toFixed(2)}" stroke="${s.color}" stroke-width="1.1" />`
          );
        }
      }

      // Symbols / Scatter markers
      const effShape: GraphMarkerShape =
        s.chartType === 'scatter'
          ? s.markerShape === 'none'
            ? 'circle'
            : s.markerShape
          : s.chartType === 'line-symbol'
            ? s.markerShape === 'none'
              ? 'circle'
              : s.markerShape
            : s.markerShape;

      if (effShape !== 'none') {
        const stride = pts.length > 60 ? Math.ceil(pts.length / 40) : 1;
        for (let i = 0; i < pts.length; i += stride) {
          parts.push(
            renderMarkerSvg(effShape, pts[i].px, pts[i].py, s.markerSize, s.color, s.opacity)
          );
        }
      }
    }
  });

  // Annotations (hline, vline, arrow, text)
  for (const ann of doc.annotations) {
    const ax = mapCoord(ann.x, xBounds, padL, padL + plotW, doc.xAxis.reversed);
    const ay = mapCoord(ann.y, yLeftBounds, padT + plotH, padT, doc.yAxisLeft.reversed);
    if (ann.kind === 'hline') {
      parts.push(
        `<line x1="${padL}" y1="${ay.toFixed(2)}" x2="${padL + plotW}" y2="${ay.toFixed(2)}" stroke="${ann.color}" stroke-width="1.2" stroke-dasharray="5 3" />`
      );
      if (ann.text) {
        parts.push(
          `<text x="${padL + 8}" y="${(ay - 5).toFixed(2)}" font-family="JetBrains Mono, monospace" font-size="10" fill="${ann.color}">${escapeXml(ann.text)}</text>`
        );
      }
    } else if (ann.kind === 'vline') {
      parts.push(
        `<line x1="${ax.toFixed(2)}" y1="${padT}" x2="${ax.toFixed(2)}" y2="${padT + plotH}" stroke="${ann.color}" stroke-width="1.2" stroke-dasharray="5 3" />`
      );
      if (ann.text) {
        parts.push(
          `<text x="${(ax + 5).toFixed(2)}" y="${padT + 14}" font-family="JetBrains Mono, monospace" font-size="10" fill="${ann.color}">${escapeXml(ann.text)}</text>`
        );
      }
    } else if (ann.kind === 'arrow') {
      const ax2 = mapCoord(ann.x2 ?? ann.x, xBounds, padL, padL + plotW, doc.xAxis.reversed);
      const ay2 = mapCoord(ann.y2 ?? ann.y, yLeftBounds, padT + plotH, padT, doc.yAxisLeft.reversed);
      parts.push(
        `<line x1="${ax.toFixed(2)}" y1="${ay.toFixed(2)}" x2="${ax2.toFixed(2)}" y2="${ay2.toFixed(2)}" stroke="${ann.color}" stroke-width="1.4" marker-end="url(#lf-arrow)" />`
      );
      if (ann.text) {
        parts.push(
          `<text x="${ax.toFixed(2)}" y="${(ay - 6).toFixed(2)}" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="10.5" font-weight="600" fill="${ann.color}">${escapeXml(ann.text)}</text>`
        );
      }
    } else {
      parts.push(
        `<text x="${ax.toFixed(2)}" y="${ay.toFixed(2)}" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="11" font-weight="600" fill="${ann.color}">${escapeXml(ann.text)}</text>`
      );
    }
  }

  parts.push(`</g>`);

  // Clean journal legend box inside top-right of plot frame
  if (doc.showLegend && visibleSeries.length > 0) {
    const legW = Math.min(230, Math.max(130, ...visibleSeries.map((s) => s.label.length * 6.4 + 34)));
    const legH = visibleSeries.length * 17 + 12;
    const legX = padL + plotW - legW - 10;
    const legY = padT + 8;
    parts.push(
      `<rect x="${legX.toFixed(1)}" y="${legY.toFixed(1)}" width="${legW.toFixed(1)}" height="${legH.toFixed(1)}" fill="#ffffff" fill-opacity="0.92" stroke="#cbd5e1" stroke-width="0.9" />`
    );
    visibleSeries.forEach((s, idx) => {
      const ly = legY + 14 + idx * 17;
      const dashAttr =
        s.lineStyle === 'dashed'
          ? ' stroke-dasharray="4 2"'
          : s.lineStyle === 'dotted'
            ? ' stroke-dasharray="1.5 2"'
            : '';
      parts.push(
        `<line x1="${(legX + 8).toFixed(1)}" y1="${ly.toFixed(1)}" x2="${(legX + 24).toFixed(1)}" y2="${ly.toFixed(1)}" stroke="${s.color}" stroke-width="2"${dashAttr} />`
      );
      if (s.markerShape !== 'none') {
        parts.push(renderMarkerSvg(s.markerShape, legX + 16, ly, 3, s.color, 1));
      }
      const axisSuffix = s.yAxis === 'right' ? ' [R]' : '';
      parts.push(
        `<text x="${(legX + 30).toFixed(1)}" y="${(ly + 3.5).toFixed(1)}" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="10.5" fill="#0f172a">${escapeXml(s.label + axisSuffix)}</text>`
      );
    });
  }

  parts.push(`</svg>`);
  return parts.join('');
}

export interface ParticleHistogramResult {
  binCentersNm: number[];
  counts: number[];
  meanNm: number;
  sdNm: number;
  minNm: number;
  maxNm: number;
  count: number;
}

/** Computes histogram bins + summary statistics for SEM nanoparticle diameters (nm). */
export function buildHistogramFromParticleSizes(
  diametersNm: number[],
  binCount = 8
): ParticleHistogramResult {
  const clean = diametersNm.filter((v) => Number.isFinite(v) && v > 0);
  if (clean.length === 0) {
    return { binCentersNm: [], counts: [], meanNm: 0, sdNm: 0, minNm: 0, maxNm: 0, count: 0 };
  }
  const n = clean.length;
  const mean = clean.reduce((a, b) => a + b, 0) / n;
  const sd =
    n > 1
      ? Math.sqrt(clean.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1))
      : 0;
  const minVal = Math.min(...clean);
  const maxVal = Math.max(...clean);
  const safeBins = Math.max(3, Math.min(20, binCount));
  const span = Math.max(1e-3, maxVal - minVal);
  const step = span / safeBins;

  const counts = new Array<number>(safeBins).fill(0);
  for (const v of clean) {
    const idx = Math.min(safeBins - 1, Math.floor((v - minVal) / step));
    counts[idx] += 1;
  }
  const binCentersNm = Array.from({ length: safeBins }, (_, i) =>
    Number((minVal + (i + 0.5) * step).toFixed(1))
  );

  return {
    binCentersNm,
    counts,
    meanNm: Number(mean.toFixed(2)),
    sdNm: Number(sd.toFixed(2)),
    minNm: Number(minVal.toFixed(2)),
    maxNm: Number(maxVal.toFixed(2)),
    count: n,
  };
}

/**
 * LabFlow v10.1 — Clean Real-Data-First empty GraphDocument (0 synthetic curves).
 */
export function createEmptyGraphDocument(seed?: Partial<GraphDocument>): GraphDocument {
  const palette: GraphPaletteId = seed?.palette ?? 'okabe-ito';
  return {
    id: seed?.id ?? `graph-${Date.now().toString(36)}`,
    title: seed?.title ?? 'Untitled Publication Figure',
    palette,
    journalPreset: seed?.journalPreset ?? 'acs-single',
    showLegend: seed?.showLegend ?? true,
    enJournalLock: seed?.enJournalLock ?? true,
    xAxis: {
      label: 'X Axis',
      min: null,
      max: null,
      scale: 'linear',
      reversed: false,
      tickDirection: 'in',
      fontSize: 12,
      showGrid: true,
      ...(seed?.xAxis ?? {}),
    },
    yAxisLeft: {
      label: 'Y Axis',
      min: null,
      max: null,
      scale: 'linear',
      reversed: false,
      tickDirection: 'in',
      fontSize: 12,
      showGrid: true,
      ...(seed?.yAxisLeft ?? {}),
    },
    yAxisRight: {
      label: 'Right Y Axis',
      min: null,
      max: null,
      scale: 'linear',
      reversed: false,
      tickDirection: 'in',
      fontSize: 12,
      showGrid: false,
      ...(seed?.yAxisRight ?? {}),
    },
    series: seed?.series ?? [],
    annotations: seed?.annotations ?? [],
    lastSourceBadge: seed?.lastSourceBadge,
  };
}

export interface ParsedDelimitedColumn {
  index: number;
  name: string;
  unit?: string;
  values: number[];
}

export interface ParsedDelimitedTable {
  fileName: string;
  delimiter: ',' | '\t' | ';' | 'whitespace';
  headerRowIndex: number;
  rowCount: number;
  columns: ParsedDelimitedColumn[];
  skippedHeaderLines: number;
}

function splitDelimitedLine(line: string, delimiter: ',' | '\t' | ';' | 'whitespace'): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  if (delimiter === 'whitespace') {
    return trimmed.split(/\s+/);
  }
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function isNumericToken(tok: string): boolean {
  if (!tok) return false;
  const clean = tok.trim();
  if (!clean) return false;
  const n = Number(clean);
  return Number.isFinite(n);
}

/**
 * Pure TypeScript delimited numeric table parser for real instrument exports
 * (.csv, .tsv, .txt, BioLogic .mpt, XRD .xy, XAS .dat).
 * Auto-detects delimiter, skips comment/instrument metadata preambles, and extracts numeric columns.
 */
export function parseDelimitedNumericTable(
  text: string,
  fileName = 'data.csv'
): ParsedDelimitedTable {
  const rawLines = text.replace(/^\uFEFF/, '').split(/\r?\n/);

  // Detect BioLogic EC-Lab "Nb header lines : N" hint if present
  let skipAtLeast = 0;
  for (let i = 0; i < Math.min(25, rawLines.length); i++) {
    const m = rawLines[i].match(/Nb header lines\s*:\s*(\d+)/i);
    if (m) {
      skipAtLeast = Math.max(0, parseInt(m[1], 10) - 1);
      break;
    }
  }

  // Detect delimiter from candidate numeric data lines
  const candidates: Array<',' | '\t' | ';' | 'whitespace'> = ['\t', ',', ';', 'whitespace'];
  let bestDelim: ',' | '\t' | ';' | 'whitespace' = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let score = 0;
    for (let i = skipAtLeast; i < Math.min(rawLines.length, skipAtLeast + 80); i++) {
      const l = rawLines[i].trim();
      if (!l || l.startsWith('#') || l.startsWith('//') || l.startsWith('%')) continue;
      const parts = splitDelimitedLine(l, delim);
      if (parts.length < 2) continue;
      const numCount = parts.filter(isNumericToken).length;
      if (numCount >= 2 && numCount >= parts.length * 0.65) {
        score += numCount;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  // Find the first contiguous numeric data row
  let dataStartIdx = -1;
  let colCount = 0;
  for (let i = skipAtLeast; i < rawLines.length; i++) {
    const l = rawLines[i].trim();
    if (!l || l.startsWith('#') || l.startsWith('//') || l.startsWith('%')) continue;
    const parts = splitDelimitedLine(l, bestDelim);
    if (parts.length >= 2 && parts.filter(isNumericToken).length >= Math.max(2, Math.floor(parts.length * 0.7))) {
      dataStartIdx = i;
      colCount = parts.length;
      break;
    }
  }

  if (dataStartIdx < 0 || colCount < 2) {
    return {
      fileName,
      delimiter: bestDelim,
      headerRowIndex: -1,
      rowCount: 0,
      columns: [],
      skippedHeaderLines: rawLines.length,
    };
  }

  // Look immediately above dataStartIdx for a non-comment header row with matching column count
  let headerRowIndex = -1;
  let rawHeaders: string[] = [];
  for (let h = dataStartIdx - 1; h >= Math.max(0, dataStartIdx - 4); h--) {
    const line = rawLines[h].trim();
    if (!line) continue;
    const stripped = line.replace(/^[#%/\s]+/, '');
    if (!stripped) continue;
    const parts = splitDelimitedLine(stripped, bestDelim);
    if (parts.length >= 2 && parts.filter(isNumericToken).length < parts.length * 0.5) {
      headerRowIndex = h;
      rawHeaders = parts;
      break;
    }
  }

  const colArrays: number[][] = Array.from({ length: colCount }, () => []);
  for (let i = dataStartIdx; i < rawLines.length; i++) {
    const l = rawLines[i].trim();
    if (!l || l.startsWith('#') || l.startsWith('//')) continue;
    const parts = splitDelimitedLine(l, bestDelim);
    if (parts.length < 2) continue;
    const nums = parts.slice(0, colCount).map((p) => Number(p));
    if (!Number.isFinite(nums[0]) || nums.filter(Number.isFinite).length < 2) continue;
    for (let c = 0; c < colCount; c++) {
      colArrays[c].push(Number.isFinite(nums[c]) ? nums[c] : NaN);
    }
  }

  const rowCount = colArrays[0]?.length ?? 0;
  const columns: ParsedDelimitedColumn[] = [];
  for (let c = 0; c < colCount; c++) {
    const rawName = (rawHeaders[c] ?? '').trim() || `Col_${c + 1}`;
    const unitMatch = rawName.match(/\(([^)]+)\)|\[([^\]]+)\]/);
    const unit = unitMatch ? (unitMatch[1] ?? unitMatch[2])?.trim() : undefined;
    const finiteCount = colArrays[c].filter(Number.isFinite).length;
    if (finiteCount >= 2) {
      columns.push({
        index: c,
        name: rawName,
        unit,
        values: colArrays[c],
      });
    }
  }

  return {
    fileName,
    delimiter: bestDelim,
    headerRowIndex,
    rowCount,
    columns,
    skippedHeaderLines: dataStartIdx,
  };
}

