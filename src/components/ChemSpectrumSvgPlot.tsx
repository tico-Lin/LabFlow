// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useMemo, useState } from 'react';
import type { SpectrumDataBlock, SpectrumPeakRow } from '../engines/chemSpectraAndIupacEngine';

interface ChemSpectrumSvgPlotProps {
  spectrum: SpectrumDataBlock;
  isDarkStyle?: boolean;
}

const PLOT_W = 540;
const PLOT_H = 190;
const PAD_L = 44;
const PAD_R = 16;
const PAD_T = 18;
const PAD_B = 34;

export const ChemSpectrumSvgPlot: React.FC<ChemSpectrumSvgPlotProps> = ({
  spectrum,
  isDarkStyle = false,
}) => {
  const [hoveredPeakIdx, setHoveredPeakIdx] = useState<number | null>(null);

  const innerW = PLOT_W - PAD_L - PAD_R;
  const innerH = PLOT_H - PAD_T - PAD_B;

  const { xMin, xMax, reversedX, kind } = spectrum;
  const xSpan = Math.max(1e-6, xMax - xMin);

  const mapX = (xv: number): number => {
    const frac = (xv - xMin) / xSpan;
    return reversedX ? PAD_L + (1 - frac) * innerW : PAD_L + frac * innerW;
  };

  const mapY = (yv: number): number => {
    const clamped = Math.max(0, Math.min(108, yv));
    return PAD_T + innerH - (clamped / 108) * innerH;
  };

  const curvePath = useMemo(() => {
    const xs = spectrum.curveX;
    const ys = spectrum.curveY;
    if (!xs || xs.length === 0) return '';
    const pts: string[] = [];
    for (let i = 0; i < xs.length; i++) {
      const px = mapX(xs[i]);
      const py = mapY(ys[i]);
      pts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`);
    }
    return pts.join(' ');
  }, [spectrum]);

  const xTicks = useMemo(() => {
    const count = 6;
    const arr: number[] = [];
    for (let i = 0; i <= count; i++) {
      const v = xMin + (xSpan * i) / count;
      arr.push(Number(v.toFixed(kind === 'h_nmr' ? 1 : 0)));
    }
    return arr;
  }, [xMin, xSpan, kind]);

  const strokeColor =
    kind === 'h_nmr'
      ? '#1d4ed8'
      : kind === 'c_nmr'
      ? '#0f766e'
      : kind === 'ms'
      ? '#7c3aed'
      : kind === 'ir'
      ? '#b45309'
      : '#be123c';

  const axisColor = isDarkStyle ? '#475569' : '#94a3b8';
  const gridColor = isDarkStyle ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.25)';
  const textColor = isDarkStyle ? '#cbd5e1' : '#334155';

  const topPeaks = useMemo(() => {
    return [...spectrum.peaks]
      .sort((a, b) => b.intensity - a.intensity)
      .slice(0, 7);
  }, [spectrum.peaks]);

  const hoveredPeak: SpectrumPeakRow | null =
    hoveredPeakIdx !== null ? spectrum.peaks[hoveredPeakIdx] ?? null : null;

  const unitLabel =
    kind === 'h_nmr' || kind === 'c_nmr' ? 'ppm' : kind === 'ms' ? 'm/z' : 'cm⁻¹';

  return (
    <div className="relative border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
      <svg
        data-testid="chem-spectrum-svg"
        viewBox={`0 0 ${PLOT_W} ${PLOT_H}`}
        className="h-[190px] w-full select-none"
      >
        {/* Grid lines */}
        {[0, 25, 50, 75, 100].map((yv) => {
          const py = mapY(yv);
          return (
            <g key={yv}>
              <line
                x1={PAD_L}
                y1={py}
                x2={PLOT_W - PAD_R}
                y2={py}
                stroke={gridColor}
                strokeWidth={0.8}
                strokeDasharray={yv === 0 ? undefined : '2 3'}
              />
              <text
                x={PAD_L - 6}
                y={py + 3}
                textAnchor="end"
                fontSize={9}
                fontFamily="ui-monospace, SFMono-Regular, monospace"
                fill={textColor}
              >
                {yv}
              </text>
            </g>
          );
        })}

        {xTicks.map((xv, i) => {
          const px = mapX(xv);
          return (
            <g key={`${xv}-${i}`}>
              <line
                x1={px}
                y1={PAD_T}
                x2={px}
                y2={PLOT_H - PAD_B}
                stroke={gridColor}
                strokeWidth={0.7}
                strokeDasharray="2 3"
              />
              <line
                x1={px}
                y1={PLOT_H - PAD_B}
                x2={px}
                y2={PLOT_H - PAD_B + 4}
                stroke={axisColor}
                strokeWidth={1}
              />
              <text
                x={px}
                y={PLOT_H - PAD_B + 14}
                textAnchor="middle"
                fontSize={9}
                fontFamily="ui-monospace, SFMono-Regular, monospace"
                fill={textColor}
              >
                {xv}
              </text>
            </g>
          );
        })}

        {/* Plot frame */}
        <rect
          x={PAD_L}
          y={PAD_T}
          width={innerW}
          height={innerH}
          fill="none"
          stroke={axisColor}
          strokeWidth={1}
        />

        {/* Spectrum rendering: Stick spectrum for MS, smooth Lorentzian curve for NMR/IR/Raman */}
        {kind === 'ms' ? (
          <g>
            {spectrum.peaks.map((pk, idx) => {
              const px = mapX(pk.position);
              const py = mapY(pk.intensity);
              const baseY = mapY(0);
              const isHov = hoveredPeakIdx === idx;
              return (
                <g
                  key={`${pk.position}-${idx}`}
                  onMouseEnter={() => setHoveredPeakIdx(idx)}
                  onMouseLeave={() => setHoveredPeakIdx(null)}
                  className="cursor-pointer"
                >
                  <line x1={px} y1={baseY} x2={px} y2={py} stroke="transparent" strokeWidth={8} />
                  <line
                    x1={px}
                    y1={baseY}
                    x2={px}
                    y2={py}
                    stroke={isHov ? '#2563eb' : strokeColor}
                    strokeWidth={isHov ? 2.4 : 1.7}
                  />
                </g>
              );
            })}
          </g>
        ) : (
          <g>
            <path d={curvePath} fill="none" stroke={strokeColor} strokeWidth={1.5} />
            {/* Interactive invisible peak markers */}
            {spectrum.peaks.map((pk, idx) => {
              const px = mapX(pk.position);
              const targetY =
                kind === 'ir' ? mapY(Math.max(4, 100 - pk.intensity * 0.85)) : mapY(pk.intensity);
              const isHov = hoveredPeakIdx === idx;
              return (
                <circle
                  key={`${pk.position}-${idx}`}
                  cx={px}
                  cy={targetY}
                  r={isHov ? 4.2 : 3}
                  fill={isHov ? '#2563eb' : strokeColor}
                  fillOpacity={isHov ? 0.95 : 0.35}
                  onMouseEnter={() => setHoveredPeakIdx(idx)}
                  onMouseLeave={() => setHoveredPeakIdx(null)}
                  className="cursor-pointer"
                />
              );
            })}
          </g>
        )}

        {/* Top Peak Value Callouts (with horizontal de-collision stagger) */}
        {(() => {
          const placed: Array<{ x: number; y: number }> = [];
          const sorted = [...topPeaks].sort((a, b) => mapX(a.position) - mapX(b.position));
          return sorted.map((pk, idx) => {
            const px = mapX(pk.position);
            let py =
              kind === 'ir'
                ? Math.min(PLOT_H - PAD_B - 6, mapY(Math.max(8, 100 - pk.intensity * 0.85)) + 10)
                : Math.max(PAD_T + 10, mapY(pk.intensity) - 4);
            for (const prev of placed) {
              if (Math.abs(px - prev.x) < 28 && Math.abs(py - prev.y) < 11) {
                py =
                  kind === 'ir'
                    ? Math.max(PAD_T + 10, prev.y - 11)
                    : Math.min(PLOT_H - PAD_B - 8, prev.y + 11);
              }
            }
            placed.push({ x: px, y: py });
            return (
              <text
                key={`lbl-${pk.position}-${idx}`}
                x={px}
                y={py}
                textAnchor="middle"
                fontSize={8.5}
                fontFamily="ui-monospace, SFMono-Regular, monospace"
                fill={textColor}
                className="pointer-events-none"
              >
                {kind === 'h_nmr'
                  ? pk.position.toFixed(2)
                  : kind === 'ms'
                  ? pk.position.toFixed(1)
                  : Math.round(pk.position)}
              </text>
            );
          });
        })()}

        {/* Axis Titles */}
        <text
          x={PAD_L + innerW / 2}
          y={PLOT_H - 5}
          textAnchor="middle"
          fontSize={9.5}
          fontWeight={600}
          fill={textColor}
        >
          {spectrum.xLabel}
        </text>
        <text
          x={12}
          y={PAD_T + innerH / 2}
          textAnchor="middle"
          fontSize={9.5}
          fontWeight={600}
          fill={textColor}
          transform={`rotate(-90 12 ${PAD_T + innerH / 2})`}
        >
          {spectrum.yLabel}
        </text>
      </svg>

      {hoveredPeak && (
        <div className="pointer-events-none absolute right-2 top-2 border border-slate-300 bg-white/95 px-2 py-1 font-mono text-[10px] text-slate-800 shadow-xs dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100">
          <strong>
            {hoveredPeak.rangeText || `${hoveredPeak.position} ${unitLabel}`}
          </strong>{' '}
          ({hoveredPeak.multiplicityOrStrength}) — {hoveredPeak.assignment}
        </div>
      )}
    </div>
  );
};
