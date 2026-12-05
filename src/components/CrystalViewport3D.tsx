// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v18.0 — Pure Canvas 2D Software-Rendered 3D Inorganic Crystal Viewport
 *
 * Zero WebGL dependency (immune to headless GPU crashes & context loss).
 * Supports:
 *  - 360° drag orbit rotation & scroll-wheel zoom
 *  - Unit cell wireframe & color-coded crystallographic a / b / c axes
 *  - Ball-and-stick, Space-filling, and Shaded Coordination Polyhedra (MO6 / MO4) rendering
 *  - Supercell selector (1×1×1, 2×1×1, 2×2×1, 2×2×2)
 *  - Visual mixed-occupancy dopant ring indicator on substituted atomic sites
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildCrystalCartesianAtoms,
  CrystalGeometryResult,
  CrystalStructure,
  fracToCart,
  getElementData,
} from '../engines/crystalCifEngine';
import { useI18n } from '../i18n/I18nContext';

export type CrystalRenderStyle = 'ball-stick' | 'space-filling' | 'polyhedra';

export interface CrystalViewport3DProps {
  crystal: CrystalStructure;
  supercell: [number, number, number];
  onChangeSupercell: (next: [number, number, number]) => void;
  renderStyle: CrystalRenderStyle;
  onChangeRenderStyle: (style: CrystalRenderStyle) => void;
  isDark?: boolean;
  onGeometryComputed?: (geom: CrystalGeometryResult) => void;
}

const SUPERCELL_OPTIONS: Array<{ label: string; value: [number, number, number] }> = [
  { label: '1×1×1', value: [1, 1, 1] },
  { label: '2×1×1', value: [2, 1, 1] },
  { label: '2×2×1', value: [2, 2, 1] },
  { label: '2×2×2', value: [2, 2, 2] },
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return `rgba(99, 102, 241, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return hex;
  const r = Math.min(255, Math.max(0, Math.round(((num >> 16) & 255) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((num >> 8) & 255) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((num & 255) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

export const CrystalViewport3D: React.FC<CrystalViewport3DProps> = ({
  crystal,
  supercell,
  onChangeSupercell,
  renderStyle,
  onChangeRenderStyle,
  isDark = false,
  onGeometryComputed,
}) => {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [yaw, setYaw] = useState<number>(0.62);
  const [pitch, setPitch] = useState<number>(0.36);
  const [zoom, setZoom] = useState<number>(1.0);
  const [showCellBox, setShowCellBox] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const geometry = useMemo(
    () => buildCrystalCartesianAtoms(crystal, supercell),
    [crystal, supercell]
  );

  useEffect(() => {
    onGeometryComputed?.(geometry);
  }, [geometry, onGeometryComputed]);

  // Collect unique elements present for the compact legend
  const legendElements = useMemo(() => {
    const map = new Map<string, { color: string; isDopant: boolean }>();
    for (const a of geometry.atoms) {
      if (!map.has(a.element)) {
        map.set(a.element, { color: a.color, isDopant: false });
      }
      if (a.dopants) {
        for (const d of a.dopants) {
          if (!map.has(d.element)) {
            map.set(d.element, { color: getElementData(d.element).color, isDopant: true });
          }
        }
      }
    }
    return Array.from(map.entries()).map(([el, info]) => ({ element: el, ...info }));
  }, [geometry.atoms]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const render = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(240, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Clean architectural scientific backdrop
      ctx.fillStyle = isDark ? '#0b1120' : '#f8fafc';
      ctx.fillRect(0, 0, width, height);

      // Subtle calibration grid dots
      ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(100, 116, 139, 0.14)';
      const step = 28;
      for (let gx = step / 2; gx < width; gx += step) {
        for (let gy = step / 2; gy < height; gy += step) {
          ctx.fillRect(gx, gy, 1.2, 1.2);
        }
      }

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const cx0 = geometry.center[0];
      const cy0 = geometry.center[1];
      const cz0 = geometry.center[2];
      const scale = ((Math.min(width, height) * 0.40) / Math.max(2.2, geometry.boundingRadiusA)) * zoom;
      const midX = width * 0.5;
      const midY = height * 0.52;
      const cameraDist = geometry.boundingRadiusA * 5.2;

      const project = (px: number, py: number, pz: number): { sx: number; sy: number; rz: number; pScale: number } => {
        const dx = px - cx0;
        const dy = py - cy0;
        const dz = pz - cz0;
        // Rotate around Y (yaw)
        const x1 = dx * cosY + dz * sinY;
        const z1 = -dx * sinY + dz * cosY;
        // Rotate around X (pitch)
        const y2 = dy * cosP - z1 * sinP;
        const z2 = dy * sinP + z1 * cosP;
        const pScale = cameraDist / Math.max(1.5, cameraDist - z2);
        return {
          sx: midX + x1 * scale * pScale,
          sy: midY - y2 * scale * pScale,
          rz: z2,
          pScale,
        };
      };

      // 1. Unit cell wireframe (0..na, 0..nb, 0..nc)
      const [na, nb, nc] = supercell;
      if (showCellBox) {
        const cornersFrac: Array<[number, number, number]> = [
          [0, 0, 0], [na, 0, 0], [0, nb, 0], [0, 0, nc],
          [na, nb, 0], [na, 0, nc], [0, nb, nc], [na, nb, nc],
        ];
        const corners = cornersFrac.map(([fx, fy, fz]) => {
          const [x, y, z] = fracToCart(fx, fy, fz, geometry.lattice);
          return project(x, y, z);
        });
        const edges: Array<[number, number, string | null]> = [
          [0, 1, '#ef4444'], // a axis
          [0, 2, '#10b981'], // b axis
          [0, 3, '#3b82f6'], // c axis
          [1, 4, null], [1, 5, null], [2, 4, null], [2, 6, null],
          [3, 5, null], [3, 6, null], [4, 7, null], [5, 7, null], [6, 7, null],
        ];
        for (const [u, v, axisColor] of edges) {
          ctx.beginPath();
          ctx.moveTo(corners[u].sx, corners[u].sy);
          ctx.lineTo(corners[v].sx, corners[v].sy);
          if (axisColor) {
            ctx.strokeStyle = axisColor;
            ctx.lineWidth = 2.0;
            ctx.setLineDash([]);
          } else {
            ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.38)' : 'rgba(71, 85, 105, 0.35)';
            ctx.lineWidth = 1.0;
            ctx.setLineDash([4, 3]);
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Axis labels a, b, c
        ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        const axisMeta: Array<[number, string, string]> = [
          [1, 'a', '#ef4444'],
          [2, 'b', '#10b981'],
          [3, 'c', '#3b82f6'],
        ];
        for (const [idx, label, col] of axisMeta) {
          ctx.fillStyle = col;
          ctx.fillText(label, corners[idx].sx + 5, corners[idx].sy - 4);
        }
      }

      // Project all atoms once
      const projectedAtoms = geometry.atoms.map((atom, index) => ({
        atom,
        index,
        ...project(atom.x, atom.y, atom.z),
      }));

      // Painter's algorithm draw queue (back-to-front by rz)
      type DrawItem =
        | { kind: 'bond'; z: number; aIdx: number; bIdx: number }
        | { kind: 'face'; z: number; tri: [number, number, number]; color: string; shade: number }
        | { kind: 'atom'; z: number; idx: number };

      const queue: DrawItem[] = [];

      if (renderStyle === 'ball-stick' || renderStyle === 'polyhedra') {
        for (const b of geometry.bonds) {
          const pa = projectedAtoms[b.aIndex];
          const pb = projectedAtoms[b.bIndex];
          queue.push({ kind: 'bond', z: (pa.rz + pb.rz) * 0.5 - 0.05, aIdx: b.aIndex, bIdx: b.bIndex });
        }
      }

      if (renderStyle === 'polyhedra') {
        const lightDir: [number, number, number] = [0.42, 0.58, 0.70];
        for (const poly of geometry.polyhedra) {
          for (const tri of poly.faces) {
            const p0 = projectedAtoms[tri[0]];
            const p1 = projectedAtoms[tri[1]];
            const p2 = projectedAtoms[tri[2]];
            const a0 = geometry.atoms[tri[0]];
            const a1 = geometry.atoms[tri[1]];
            const a2 = geometry.atoms[tri[2]];
            const ux = a1.x - a0.x, uy = a1.y - a0.y, uz = a1.z - a0.z;
            const vx = a2.x - a0.x, vy = a2.y - a0.y, vz = a2.z - a0.z;
            const nx = uy * vz - uz * vy;
            const ny = uz * vx - ux * vz;
            const nz = ux * vy - uy * vx;
            const nLen = Math.max(1e-5, Math.hypot(nx, ny, nz));
            const ndl = Math.abs((nx * lightDir[0] + ny * lightDir[1] + nz * lightDir[2]) / nLen);
            queue.push({
              kind: 'face',
              z: (p0.rz + p1.rz + p2.rz) / 3,
              tri,
              color: poly.color,
              shade: 0.68 + 0.36 * ndl,
            });
          }
        }
      }

      for (let i = 0; i < projectedAtoms.length; i++) {
        queue.push({ kind: 'atom', z: projectedAtoms[i].rz, idx: i });
      }

      queue.sort((a, b) => a.z - b.z);

      for (const item of queue) {
        if (item.kind === 'bond') {
          const pa = projectedAtoms[item.aIdx];
          const pb = projectedAtoms[item.bIdx];
          const mx = (pa.sx + pb.sx) * 0.5;
          const my = (pa.sy + pb.sy) * 0.5;
          const lw = Math.max(1.5, Math.min(4.5, 0.14 * scale * ((pa.pScale + pb.pScale) * 0.5)));
          ctx.lineCap = 'round';
          ctx.lineWidth = lw;

          ctx.beginPath();
          ctx.moveTo(pa.sx, pa.sy);
          ctx.lineTo(mx, my);
          ctx.strokeStyle = hexToRgba(pa.atom.color, renderStyle === 'polyhedra' ? 0.55 : 0.85);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(mx, my);
          ctx.lineTo(pb.sx, pb.sy);
          ctx.strokeStyle = hexToRgba(pb.atom.color, renderStyle === 'polyhedra' ? 0.55 : 0.85);
          ctx.stroke();
        } else if (item.kind === 'face') {
          const p0 = projectedAtoms[item.tri[0]];
          const p1 = projectedAtoms[item.tri[1]];
          const p2 = projectedAtoms[item.tri[2]];
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(item.color, 0.28 + 0.14 * (item.shade - 0.68));
          ctx.fill();
          ctx.strokeStyle = hexToRgba(item.color, 0.65);
          ctx.lineWidth = 0.9;
          ctx.stroke();
        } else {
          const pa = projectedAtoms[item.idx];
          const radiusScale =
            renderStyle === 'space-filling' ? 0.86 : renderStyle === 'polyhedra' ? 0.26 : 0.34;
          const r = Math.max(4, Math.min(44, pa.atom.radius * radiusScale * scale * pa.pScale));

          const grad = ctx.createRadialGradient(
            pa.sx - r * 0.32,
            pa.sy - r * 0.32,
            r * 0.08,
            pa.sx,
            pa.sy,
            r
          );
          grad.addColorStop(0, shadeHex(pa.atom.color, 1.48));
          grad.addColorStop(0.55, pa.atom.color);
          grad.addColorStop(1, shadeHex(pa.atom.color, 0.52));

          ctx.beginPath();
          ctx.arc(pa.sx, pa.sy, r, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
          ctx.strokeStyle = isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(15, 23, 42, 0.45)';
          ctx.lineWidth = 0.9;
          ctx.stroke();

          // Render partial dopant pie-ring indicator on substituted sites
          if (pa.atom.dopants && pa.atom.dopants.length > 0) {
            let startAng = -Math.PI / 2;
            for (const dop of pa.atom.dopants) {
              const sweep = Math.max(0.35, Math.min(Math.PI * 1.9, dop.fraction * Math.PI * 2));
              ctx.beginPath();
              ctx.arc(pa.sx, pa.sy, r + 2.2, startAng, startAng + sweep);
              ctx.strokeStyle = getElementData(dop.element).color;
              ctx.lineWidth = 2.4;
              ctx.stroke();
              startAng += sweep;
            }
          }

          if (showLabels && r >= 8 && projectedAtoms.length <= 120) {
            ctx.font = `700 ${Math.min(11, Math.max(8, Math.round(r * 0.85)))}px ui-sans-serif, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = pa.atom.element === 'H' ? '#0f172a' : '#ffffff';
            ctx.fillText(pa.atom.element, pa.sx, pa.sy + 0.5);
          }
        }
      }
    };

    render();
    const ro = new ResizeObserver(() => render());
    ro.observe(container);
    return () => ro.disconnect();
  }, [geometry, supercell, renderStyle, yaw, pitch, zoom, showCellBox, showLabels, isDark]);

  return (
    <div
      data-testid="crystal-viewport-3d"
      className="relative flex h-full w-full flex-col overflow-hidden border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950"
    >
      {/* Top Compact Viewport Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1">
          {(['ball-stick', 'space-filling', 'polyhedra'] as CrystalRenderStyle[]).map((style) => (
            <button
              key={style}
              type="button"
              data-testid={`crystal-style-${style}`}
              onClick={() => onChangeRenderStyle(style)}
              className={`whitespace-nowrap shrink-0 border px-2 py-0.5 font-medium transition-colors ${
                renderStyle === style
                  ? 'border-blue-600 bg-blue-600 text-white dark:border-cyan-500 dark:bg-cyan-600'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {style === 'ball-stick'
                ? t('subtools.chem.v18.styleBallStick')
                : style === 'space-filling'
                  ? t('subtools.chem.v18.styleSpaceFilling')
                  : t('subtools.chem.v18.stylePolyhedra')}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="whitespace-nowrap text-[10px] font-medium text-slate-500 dark:text-slate-400">
            {t('subtools.chem.v18.supercellLabel')}
          </span>
          <select
            data-testid="crystal-supercell-select"
            value={supercell.join('x')}
            onChange={(e) => {
              const parts = e.target.value.split('x').map((n) => Number(n));
              if (parts.length === 3) {
                onChangeSupercell([parts[0], parts[1], parts[2]]);
              }
            }}
            className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            {SUPERCELL_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value.join('x')}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowCellBox((v) => !v)}
            className={`whitespace-nowrap shrink-0 border px-1.5 py-0.5 text-[10px] ${
              showCellBox
                ? 'border-slate-500 bg-slate-200 text-slate-900 dark:border-slate-500 dark:bg-slate-700 dark:text-white'
                : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
            }`}
          >
            {t('subtools.chem.v18.unitCellBoxToggle')}
          </button>

          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`whitespace-nowrap shrink-0 border px-1.5 py-0.5 text-[10px] ${
              showLabels
                ? 'border-slate-500 bg-slate-200 text-slate-900 dark:border-slate-500 dark:bg-slate-700 dark:text-white'
                : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
            }`}
          >
            {t('subtools.chem.v18.atomLabelsToggle')}
          </button>

          <button
            type="button"
            data-testid="crystal-reset-camera-btn"
            onClick={() => {
              setYaw(0.62);
              setPitch(0.36);
              setZoom(1.0);
            }}
            className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('subtools.chem.v18.resetViewBtn')}
          </button>
        </div>
      </div>

      {/* Interactive 3D Canvas */}
      <div
        ref={containerRef}
        className="relative flex-1 min-h-[250px] cursor-grab active:cursor-grabbing select-none"
        onMouseDown={(e) => {
          dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
        }}
        onMouseMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.lastX;
          const dy = e.clientY - dragRef.current.lastY;
          dragRef.current.lastX = e.clientX;
          dragRef.current.lastY = e.clientY;
          setYaw((v) => v + dx * 0.01);
          setPitch((v) => Math.max(-1.45, Math.min(1.45, v + dy * 0.01)));
        }}
        onMouseUp={() => {
          dragRef.current.active = false;
        }}
        onMouseLeave={() => {
          dragRef.current.active = false;
        }}
        onWheel={(e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.09 : 0.92;
          setZoom((z) => Math.max(0.45, Math.min(2.6, Number((z * factor).toFixed(3)))));
        }}
      >
        <canvas ref={canvasRef} data-testid="crystal-viewport-canvas" className="block h-full w-full" />

        {/* Bottom-Left Element Color Legend */}
        <div className="pointer-events-none absolute bottom-2 left-2 flex flex-wrap items-center gap-2 border border-slate-200/90 bg-white/90 px-2 py-1 text-[10px] shadow-sm dark:border-slate-700 dark:bg-slate-900/90">
          {legendElements.map((item) => (
            <span key={item.element} className="inline-flex items-center gap-1 font-mono font-semibold text-slate-800 dark:text-slate-200">
              <span
                className="inline-block h-2.5 w-2.5 border border-slate-900/30"
                style={{ backgroundColor: item.color }}
              />
              {item.element}
              {item.isDopant ? '*' : ''}
            </span>
          ))}
        </div>

        {/* Bottom-Right Interactive Hint + Polyhedra Count */}
        <div className="pointer-events-none absolute right-2 bottom-2 border border-slate-200/90 bg-white/90 px-2 py-1 font-mono text-[10px] tabular-nums text-slate-600 shadow-sm dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300">
          {geometry.atoms.length} {t('subtools.chem.v18.atomsShort')} · {geometry.polyhedra.length}{' '}
          {t('subtools.chem.v18.polyhedraShort')} · V={geometry.unitCellVolumeA3.toFixed(2)} Å³ · ρ=
          {geometry.theoreticalDensityGcm3.toFixed(3)} g/cm³
        </div>
      </div>
    </div>
  );
};
