// SPDX-License-Identifier: GPL-3.0-or-later
import React from 'react';
import type { SheetKind } from '../../engines/workbookEngine';

export type SpssAnalysisKind =
  | 'descriptives'
  | 'ttest'
  | 'anova'
  | 'pearson'
  | 'spearman'
  | 'regression';

export interface SpssMiniChart {
  kind: 'bars' | 'scatter';
  bars?: Array<{ label: string; mean: number; sd: number; n: number }>;
  points?: Array<{ x: number; y: number }>;
  slope?: number;
  intercept?: number;
}

export interface SpssOutputBlock {
  id: string;
  kind: SpssAnalysisKind;
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  footnote: string;
  latex: string;
  chart?: SpssMiniChart;
}

export interface ConditionalHighlightRule {
  operator: 'gt' | 'lt';
  threshold: number;
}

export interface FormulaCatalogItem {
  name: string;
  signature: string;
  description: string;
  snippet: string;
}

export const FORMULA_CATALOG: FormulaCatalogItem[] = [
  { name: 'SUM', signature: 'SUM(A1:A10)', description: 'Sum of numeric cells', snippet: 'SUM(' },
  { name: 'AVERAGE', signature: 'AVERAGE(A1:A10)', description: 'Arithmetic mean', snippet: 'AVERAGE(' },
  { name: 'MEAN', signature: 'MEAN(A1:A10)', description: 'Arithmetic mean alias', snippet: 'MEAN(' },
  { name: 'MEDIAN', signature: 'MEDIAN(A1:A10)', description: 'Median value', snippet: 'MEDIAN(' },
  { name: 'STDEV', signature: 'STDEV(A1:A10)', description: 'Sample standard deviation', snippet: 'STDEV(' },
  { name: 'MIN', signature: 'MIN(A1:A10)', description: 'Minimum value', snippet: 'MIN(' },
  { name: 'MAX', signature: 'MAX(A1:A10)', description: 'Maximum value', snippet: 'MAX(' },
  { name: 'COUNT', signature: 'COUNT(A1:A10)', description: 'Count numeric cells', snippet: 'COUNT(' },
  { name: 'IF', signature: 'IF(A1>0, "OK", "Low")', description: 'Conditional branch', snippet: 'IF(' },
  { name: 'ROUND', signature: 'ROUND(val, 2)', description: 'Round to digits', snippet: 'ROUND(' },
  { name: 'SQRT', signature: 'SQRT(val)', description: 'Square root', snippet: 'SQRT(' },
  { name: 'ABS', signature: 'ABS(val)', description: 'Absolute value', snippet: 'ABS(' },
  { name: 'LOG10', signature: 'LOG10(val)', description: 'Base-10 logarithm', snippet: 'LOG10(' },
  { name: 'LN', signature: 'LN(val)', description: 'Natural logarithm', snippet: 'LN(' },
  { name: 'EXP', signature: 'EXP(val)', description: 'Exponential e^x', snippet: 'EXP(' },
  {
    name: 'ORIGIN',
    signature: "ORIGIN('Sheet', 'Col_B', 'MAX')",
    description: 'Cross-sheet Scientific Grid column metric',
    snippet: "ORIGIN('Lab_Spectra', 'Col_B', 'MAX')",
  },
  {
    name: 'SPSS',
    signature: "SPSS('Stats', 'Var', 'MEAN')",
    description: 'Cross-sheet Statistical Grid variable statistic',
    snippet: "SPSS('Material_Stats', 'C_int', 'MEAN')",
  },
];

export const SparklineSvg: React.FC<{ values: number[] }> = React.memo(({ values }) => {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length < 2) return <span className="font-mono text-[10px] text-slate-400">—</span>;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min || 1;
  const w = 68;
  const h = 18;
  const pts = finite
    .map((v, i) => {
      const x = (i / (finite.length - 1)) * w;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} className="inline-block overflow-visible">
      <polyline fill="none" stroke="#0891b2" strokeWidth="1.4" points={pts} />
    </svg>
  );
});

export const SpssMiniChartSvg: React.FC<{ chart: SpssMiniChart }> = React.memo(({ chart }) => {
  if (chart.kind === 'bars' && chart.bars && chart.bars.length > 0) {
    const w = 340;
    const h = 88;
    const padL = 34;
    const padR = 10;
    const padT = 10;
    const padB = 22;
    const maxVal = Math.max(
      ...chart.bars.map((b) => (Number.isFinite(b.mean + b.sd) ? b.mean + b.sd : b.mean)),
      1
    );
    const minVal = Math.min(
      0,
      ...chart.bars.map((b) => (Number.isFinite(b.mean - b.sd) ? b.mean - b.sd : b.mean))
    );
    const span = maxVal - minVal || 1;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const slotW = plotW / chart.bars.length;
    const barW = Math.min(42, slotW * 0.55);
    const yOf = (val: number) => padT + plotH - ((val - minVal) / span) * plotH;

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="mt-1.5 h-[88px] w-full rounded border border-slate-200 bg-slate-50/70">
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#94a3b8" strokeWidth="1" />
        <line x1={padL} y1={yOf(0)} x2={w - padR} y2={yOf(0)} stroke="#94a3b8" strokeWidth="1" />
        <text x={padL - 4} y={padT + 4} textAnchor="end" fontSize="8" fill="#64748b">
          {maxVal.toFixed(1)}
        </text>
        <text x={padL - 4} y={padT + plotH} textAnchor="end" fontSize="8" fill="#64748b">
          {minVal.toFixed(0)}
        </text>
        {chart.bars.map((b, idx) => {
          const cx = padL + slotW * idx + slotW / 2;
          const yTop = yOf(Math.max(0, b.mean));
          const yZero = yOf(0);
          const rectH = Math.max(1, Math.abs(yZero - yTop));
          const errTop = yOf(b.mean + (Number.isFinite(b.sd) ? b.sd : 0));
          const errBot = yOf(b.mean - (Number.isFinite(b.sd) ? b.sd : 0));
          return (
            <g key={b.label}>
              <rect
                x={cx - barW / 2}
                y={b.mean >= 0 ? yTop : yZero}
                width={barW}
                height={rectH}
                fill="#7c3aed"
                fillOpacity="0.22"
                stroke="#6d28d9"
                strokeWidth="1.2"
              />
              <line x1={cx} y1={errTop} x2={cx} y2={errBot} stroke="#1e293b" strokeWidth="1.2" />
              <line x1={cx - 4} y1={errTop} x2={cx + 4} y2={errTop} stroke="#1e293b" strokeWidth="1.2" />
              <line x1={cx - 4} y1={errBot} x2={cx + 4} y2={errBot} stroke="#1e293b" strokeWidth="1.2" />
              <text x={cx} y={h - 6} textAnchor="middle" fontSize="8.5" fill="#334155">
                {b.label.slice(0, 12)}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (chart.kind === 'scatter' && chart.points && chart.points.length >= 2) {
    const w = 340;
    const h = 88;
    const padL = 32;
    const padR = 12;
    const padT = 8;
    const padB = 16;
    const xs = chart.points.map((p) => p.x);
    const ys = chart.points.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const xOf = (v: number) => padL + ((v - minX) / spanX) * (w - padL - padR);
    const yOf = (v: number) => padT + (h - padT - padB) - ((v - minY) / spanY) * (h - padT - padB);
    const hasLine = Number.isFinite(chart.slope) && Number.isFinite(chart.intercept);
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="mt-1.5 h-[88px] w-full rounded border border-slate-200 bg-slate-50/70">
        <line x1={padL} y1={padT} x2={padL} y2={h - padB} stroke="#94a3b8" strokeWidth="1" />
        <line x1={padL} y1={h - padB} x2={w - padR} y2={h - padB} stroke="#94a3b8" strokeWidth="1" />
        {hasLine && (
          <line
            x1={xOf(minX)}
            y1={yOf((chart.intercept as number) + (chart.slope as number) * minX)}
            x2={xOf(maxX)}
            y2={yOf((chart.intercept as number) + (chart.slope as number) * maxX)}
            stroke="#dc2626"
            strokeWidth="1.5"
            strokeDasharray="3 2"
          />
        )}
        {chart.points.map((p, idx) => (
          <circle key={idx} cx={xOf(p.x)} cy={yOf(p.y)} r="2.6" fill="#0891b2" />
        ))}
      </svg>
    );
  }
  return null;
});

export const SheetModeBadge: React.FC<{ kind: SheetKind }> = React.memo(({ kind }) => {
  if (kind === 'origin') {
    return (
      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-cyan-600 font-mono text-[9px] font-bold text-white">
        O
      </span>
    );
  }
  if (kind === 'excel') {
    return (
      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-emerald-600 font-mono text-[9px] font-bold text-white">
        X
      </span>
    );
  }
  return (
    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-violet-600 font-mono text-[9px] font-bold text-white">
      Σ
    </span>
  );
});
