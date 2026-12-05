// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { type ChemDocument, generate3dConformer } from '../../engines/chemDrawEngine';
import { useI18n } from '../../i18n/I18nContext';

export type Mol3DStyle = 'ball-stick' | 'stick' | 'spacefill';

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `rgb(${r},${g},${b})`;
}

function tintHex(hex: string, mixWhite: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#FFFFFF';
  const r = Math.min(
    255,
    Math.round(parseInt(clean.slice(0, 2), 16) * (1 - mixWhite) + 255 * mixWhite)
  );
  const g = Math.min(
    255,
    Math.round(parseInt(clean.slice(2, 4), 16) * (1 - mixWhite) + 255 * mixWhite)
  );
  const b = Math.min(
    255,
    Math.round(parseInt(clean.slice(4, 6), 16) * (1 - mixWhite) + 255 * mixWhite)
  );
  return `rgb(${r},${g},${b})`;
}

export interface ChemMol3DViewportProps {
  doc: ChemDocument;
}

export const ChemMol3DViewport: React.FC<ChemMol3DViewportProps> = React.memo(({ doc }) => {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [renderStyle, setRenderStyle] = useState<Mol3DStyle>('ball-stick');
  const [showHydrogens, setShowHydrogens] = useState(true);
  const [rot, setRot] = useState<{ rx: number; ry: number; zoom: number }>({
    rx: 0.35,
    ry: -0.45,
    zoom: 1.0,
  });
  const [resizeTick, setResizeTick] = useState(0);
  const dragRef = useRef<{ x: number; y: number; rx: number; ry: number } | null>(null);

  const conformer = useMemo(() => generate3dConformer(doc), [doc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setResizeTick((n) => n + 1);
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || 340;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Deep obsidian scientific stage
    const bgGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      20,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    bgGrad.addColorStop(0, '#131C31');
    bgGrad.addColorStop(1, '#070B14');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    if (conformer.atoms.length === 0) {
      ctx.fillStyle = '#64748B';
      ctx.font = '12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Draw a structure to inspect 3D', width / 2, height / 2);
      ctx.restore();
      return;
    }

    const cosY = Math.cos(rot.ry);
    const sinY = Math.sin(rot.ry);
    const cosX = Math.cos(rot.rx);
    const sinX = Math.sin(rot.rx);

    let maxExtent = 1.6;
    for (const a of conformer.atoms) {
      if (!showHydrogens && a.isImplicitH) continue;
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.z)) continue;
      maxExtent = Math.max(maxExtent, Math.hypot(a.x, a.y, a.z) + 0.8);
    }
    const safeZoom = Number.isFinite(rot.zoom) ? Math.max(0.35, Math.min(3.5, rot.zoom)) : 1.0;
    const baseScale = (Math.min(width, height) * 0.42 * safeZoom) / Math.max(1.2, maxExtent);
    const fov = 18;

    const projected = conformer.atoms.map((a) => {
      const ax = Number.isFinite(a.x) ? a.x : 0;
      const ay = Number.isFinite(a.y) ? a.y : 0;
      const az = Number.isFinite(a.z) ? a.z : 0;
      const x1 = ax * cosY + az * sinY;
      const z1 = -ax * sinY + az * cosY;
      const y2 = ay * cosX - z1 * sinX;
      const z2 = ay * sinX + z1 * cosX;
      const persp = fov / Math.max(2.5, fov - z2);
      return {
        atom: a,
        sx: width / 2 + x1 * baseScale * persp,
        sy: height / 2 - y2 * baseScale * persp,
        z: z2,
        persp,
      };
    });

    type DrawItem =
      | { kind: 'atom'; z: number; idx: number }
      | { kind: 'bond'; z: number; bIdx: number };

    const items: DrawItem[] = [];
    projected.forEach((p, idx) => {
      if (!showHydrogens && p.atom.isImplicitH) return;
      if (!Number.isFinite(p.sx) || !Number.isFinite(p.sy)) return;
      items.push({ kind: 'atom', z: p.z, idx });
    });

    if (renderStyle !== 'spacefill') {
      conformer.bonds.forEach((b, bIdx) => {
        const p1 = projected[b.fromIndex];
        const p2 = projected[b.toIndex];
        if (!p1 || !p2) return;
        if (!showHydrogens && (p1.atom.isImplicitH || p2.atom.isImplicitH)) return;
        items.push({ kind: 'bond', z: (p1.z + p2.z) / 2 - 0.05, bIdx });
      });
    }

    // Painter's algorithm: back to front
    items.sort((a, b) => a.z - b.z);

    const drawCylinder = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      c1: string,
      c2: string,
      lw: number,
      dashed?: boolean
    ) => {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      ctx.lineCap = 'round';
      ctx.setLineDash(dashed ? [4, 4] : []);

      ctx.strokeStyle = shadeHex(c1, 0.85);
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(mx, my);
      ctx.stroke();

      ctx.strokeStyle = shadeHex(c2, 0.85);
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = Math.max(1, lw * 0.28);
      ctx.beginPath();
      ctx.moveTo(x1, y1 - lw * 0.16);
      ctx.lineTo(x2, y2 - lw * 0.16);
      ctx.stroke();
    };

    for (const item of items) {
      if (item.kind === 'bond') {
        const b = conformer.bonds[item.bIdx];
        const p1 = projected[b.fromIndex];
        const p2 = projected[b.toIndex];
        const dx = p2.sx - p1.sx;
        const dy = p2.sy - p1.sy;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const avgPersp = (p1.persp + p2.persp) / 2;
        const lw = (renderStyle === 'stick' ? 6.2 : 4.2) * avgPersp * Math.min(1.4, rot.zoom);
        const offsets =
          b.order === 3 ? [-lw * 0.9, 0, lw * 0.9] : b.order === 2 ? [-lw * 0.55, lw * 0.55] : [0];
        for (const off of offsets) {
          drawCylinder(
            p1.sx + nx * off,
            p1.sy + ny * off,
            p2.sx + nx * off,
            p2.sy + ny * off,
            p1.atom.cpkColor,
            p2.atom.cpkColor,
            b.order > 1 ? lw * 0.72 : lw,
            b.dative
          );
        }
      } else {
        const p = projected[item.idx];
        const radiusMul =
          renderStyle === 'spacefill' ? 0.62 : renderStyle === 'stick' ? 0.11 : 0.28;
        const r = Math.max(
          renderStyle === 'stick' ? 2.5 : 4.5,
          p.atom.radius * baseScale * radiusMul * p.persp
        );
        const depthFade = Math.max(0.58, Math.min(1.12, 0.88 + p.z * 0.08));

        const grad = ctx.createRadialGradient(
          p.sx - r * 0.34,
          p.sy - r * 0.34,
          r * 0.08,
          p.sx,
          p.sy,
          r
        );
        grad.addColorStop(0, tintHex(p.atom.cpkColor, 0.72));
        grad.addColorStop(0.45, shadeHex(p.atom.cpkColor, depthFade));
        grad.addColorStop(1, shadeHex(p.atom.cpkColor, 0.32 * depthFade));

        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        if (renderStyle !== 'stick' && !p.atom.isImplicitH && r >= 9) {
          ctx.fillStyle = p.atom.element === 'S' || p.atom.element === 'H' ? '#0F172A' : '#F8FAFC';
          ctx.font = `600 ${Math.min(11, Math.round(r * 0.72))}px ui-sans-serif, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(p.atom.element, p.sx, p.sy + 0.5);
        }
      }
    }

    ctx.restore();
  }, [conformer, rot, renderStyle, showHydrogens, resizeTick]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic/unsupported pointer capture
    }
    dragRef.current = { x: e.clientX, y: e.clientY, rx: rot.rx, ry: rot.ry };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    const nextRy = drag.ry + dx * 0.012;
    const nextRx = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, drag.rx + dy * 0.012));
    setRot((prev) => ({
      ...prev,
      ry: nextRy,
      rx: nextRx,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic/unsupported pointer release
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.92 : 1.08;
      setRot((prev) => ({
        ...prev,
        zoom: Math.max(0.35, Math.min(3.5, prev.zoom * factor)),
      }));
    };
    canvas.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', onNativeWheel);
    };
  }, []);

  return (
    <div
      data-testid="molview-3d-pane"
      className="flex w-[37%] min-w-[250px] max-w-[390px] flex-col border-l border-slate-200 bg-[#070B14] dark:border-slate-800"
    >
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800 bg-slate-900/90 px-2 py-1 text-[11px] text-slate-300">
        <span className="font-semibold text-slate-100 whitespace-nowrap">
          {t('subtools.chem.mol3dTitle')}
        </span>
        <div className="flex items-center gap-1">
          {(['ball-stick', 'stick', 'spacefill'] as const).map((m) => (
            <button
              key={m}
              type="button"
              data-testid={`mol3d-style-${m}`}
              onClick={() => setRenderStyle(m)}
              className={`border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                renderStyle === m
                  ? 'border-cyan-500 bg-cyan-950/70 text-cyan-200'
                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {m === 'ball-stick'
                ? t('subtools.chem.mol3dBallStick')
                : m === 'stick'
                ? t('subtools.chem.mol3dStick')
                : t('subtools.chem.mol3dSpacefill')}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowHydrogens((v) => !v)}
            className={`border px-1.5 py-0.5 text-[10px] font-mono ${
              showHydrogens
                ? 'border-slate-600 bg-slate-800 text-slate-100'
                : 'border-slate-800 bg-slate-950 text-slate-500'
            }`}
            title="Toggle Implicit Hydrogens"
          >
            {t('subtools.chem.mol3dHydrogens')}
          </button>
          <button
            type="button"
            onClick={() => setRot({ rx: 0.35, ry: -0.45, zoom: 1.0 })}
            className="border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
          >
            {t('subtools.chem.mol3dReset')}
          </button>
        </div>
      </div>

      <div className="relative flex-1 min-h-[300px]">
        <canvas
          ref={canvasRef}
          data-testid="molview-3d-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => setRot({ rx: 0.35, ry: -0.45, zoom: 1.0 })}
          className="h-full w-full cursor-grab active:cursor-grabbing"
        />
        <div className="pointer-events-none absolute bottom-1.5 left-2 right-2 flex items-center justify-between text-[10px] font-mono text-slate-400">
          <span>{t('subtools.chem.mol3dHint')}</span>
          <span className="tabular-nums">{conformer.atoms.length} atoms</span>
        </div>
      </div>
    </div>
  );
});

ChemMol3DViewport.displayName = 'ChemMol3DViewport';
