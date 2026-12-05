// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v12.1 — CAD Studio (Parametric CSG Modeling, CNC/3D-Print Mold Maker & 3D Technical Schematic Workstation)
 * Pure TypeScript + Canvas 2D software 3D renderer (zero Three.js / WebGL dependencies).
 * Inspired by open-source CAD/CAM/Illustration workflows (FreeCAD, OpenSCAD, Tinkercad, PrusaSlicer, GRBL, Grease Pencil):
 * - Real BSP-Tree CSG Booleans (Solid / Cut / Intersect) with translucent red ghost tool previews
 * - Direct 3D Click-to-Select, Interactive RGB XYZ Drag Gizmo with Grid Snap, and Interactive ViewCube
 * - One-Click Two-Part Core & Cavity Mold Generator with Alignment Dowels, Sprue, Exploded View & 3-Axis CNC G-Code (.nc)
 * - 3D Hand-Drawn Scientific Schematic Mode: Freehand 3D Sketch Pen (P), 3D Flow Arrows (A), 3D Callout Leaders (T),
 *   Technical Toon/Cel Shading & Publication-Grade Isometric Vector SVG export to LabAssetBus
 * - Enhanced 2D Sketch (Rect / Circle / Slot / Polygon / Freehand -> Extrude 3D or Revolve 360° Lathe)
 * - OpenSCAD-style Parametric Mini-Script Drawer
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildOrthographicDrawingSvg,
  CadAnnotation3D,
  CadDocument,
  CadFeature,
  CadFeatureKind,
  CadLabFixturePreset,
  CadPoint2D,
  CadSamplePresetId,
  CadSketchShape,
  CadTriangleMesh,
  CadVec3,
  clipMeshBySectionPlane,
  cloneCadDocument,
  computeBoundingBox,
  computeMeshMetrics,
  createBlankCadDocument,
  createLabFixtureDocument,
  createSampleCadProject,
  deserializeCadProject,
  exportBinaryStl,
  exportDxf2d,
  exportObj,
  nextCadId,
  parseDxf2d,
  parseObj,
  parseStl,
  serializeCadProject,
} from '../engines/cadStudioEngine';
import {
  analyzeFabricationDfm,
  buildIsometricIllustrationSvg,
  CncCamParams,
  computeExplodeOffset,
  evaluateDocumentRenderSolids,
  generateCncGcode,
  generateTwoPartMoldFromMesh,
  MoldSplitOptions,
  parseMiniCadScript,
} from '../engines/cadProKernel';
import { publishLabAsset } from '../engines/labAssetBus';
import {
  importBrowserFilesToVault,
  LabVaultFile,
  registerVaultFiles,
} from '../engines/labFileVault';
import { useI18n } from '../i18n/I18nContext';
import { CadInspectorPanel, CadInspectorTab } from './CadInspectorPanel';
import { WorkspaceFilePickerModal } from './WorkspaceFilePickerModal';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';

type ViewMode = '3d' | 'sketch' | 'drawing';
type ShadingMode = 'solid_edges' | 'toon' | 'solid' | 'wireframe' | 'xray';
type Tool3D = 'select' | 'measure' | 'freehand' | 'arrow' | 'callout';
type Workplane = 'view' | 'xy' | 'xz' | 'yz';
type SketchTool = 'rect' | 'circle' | 'slot' | 'polygon' | 'freehand';

interface CameraState {
  yaw: number;
  pitch: number;
  distance: number;
  panX: number;
  panY: number;
}

const DEFAULT_ISO_CAMERA: CameraState = {
  yaw: 0.68,
  pitch: 0.46,
  distance: 140,
  panX: 0,
  panY: 0,
};

const DRAW_SWATCHES = ['#dc2626', '#0284c7', '#16a34a', '#d97706', '#7c3aed', '#0f172a'] as const;

interface CadStudioWindowProps {
  compactCanvasMode?: boolean;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '8');
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return [100, 116, 139];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function pointInTri3D(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number
): boolean {
  const v0x = cx - ax;
  const v0y = cy - ay;
  const v0z = cz - az;
  const v1x = bx - ax;
  const v1y = by - ay;
  const v1z = bz - az;
  const v2x = px - ax;
  const v2y = py - ay;
  const v2z = pz - az;

  const dot00 = v0x * v0x + v0y * v0y + v0z * v0z;
  const dot01 = v0x * v1x + v0y * v1y + v0z * v1z;
  const dot02 = v0x * v2x + v0y * v2y + v0z * v2z;
  const dot11 = v1x * v1x + v1y * v1y + v1z * v1z;
  const dot12 = v1x * v2x + v1y * v2y + v1z * v2z;

  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-10) return false;
  const invD = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * invD;
  const v = (dot00 * dot12 - dot01 * dot02) * invD;
  return u >= -0.02 && v >= -0.02 && u + v <= 1.02;
}

/**
 * Extracts true geometric sharp edges (dihedral angle > 19 deg) while suppressing
 * both shared flat-face diagonals AND BSP CSG coplanar T-junction interior splits.
 * Returns a Uint8Array bitmask per triangle: bit0=(0-1), bit1=(1-2), bit2=(2-0).
 */
function computeSharpEdgeMask(mesh: CadTriangleMesh): Uint8Array {
  const v = mesh.vertices;
  const idx = mesh.indices;
  const norms = mesh.normals;
  const triCount = Math.floor(idx.length / 3);
  const mask = new Uint8Array(triCount);
  mask.fill(7);
  if (triCount === 0) return mask;

  const qVert = (vi: number): string =>
    `${Math.round(v[vi * 3] * 100)},${Math.round(v[vi * 3 + 1] * 100)},${Math.round(v[vi * 3 + 2] * 100)}`;

  const edgeMap = new Map<string, { tri: number; bit: number; nx: number; ny: number; nz: number }>();
  const planeBuckets = new Map<string, number[]>();

  for (let t = 0; t < triCount; t++) {
    const a = idx[t * 3];
    const b = idx[t * 3 + 1];
    const c = idx[t * 3 + 2];
    const nx = norms[t * 3];
    const ny = norms[t * 3 + 1];
    const nz = norms[t * 3 + 2];

    const d = nx * v[a * 3] + ny * v[a * 3 + 1] + nz * v[a * 3 + 2];
    const pk = `${Math.round(nx * 20)},${Math.round(ny * 20)},${Math.round(nz * 20)},${Math.round(d * 8)}`;
    let bucket = planeBuckets.get(pk);
    if (!bucket) {
      bucket = [];
      planeBuckets.set(pk, bucket);
    }
    bucket.push(t);

    const k0 = qVert(a);
    const k1 = qVert(b);
    const k2 = qVert(c);
    const pairs: [string, string, number][] = [
      [k0, k1, 1],
      [k1, k2, 2],
      [k2, k0, 4],
    ];
    for (const [ka, kb, bit] of pairs) {
      const ek = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const prev = edgeMap.get(ek);
      if (!prev) {
        edgeMap.set(ek, { tri: t, bit, nx, ny, nz });
      } else {
        const dot = prev.nx * nx + prev.ny * ny + prev.nz * nz;
        if (dot > 0.945) {
          mask[prev.tri] &= ~prev.bit;
          mask[t] &= ~bit;
        }
      }
    }
  }

  // Eliminate BSP T-junction interior edges on flat coplanar regions via in-plane outward probe
  for (const bucket of planeBuckets.values()) {
    if (bucket.length <= 1 || bucket.length > 420) continue;
    for (const t of bucket) {
      if (mask[t] === 0) continue;
      const nx = norms[t * 3];
      const ny = norms[t * 3 + 1];
      const nz = norms[t * 3 + 2];
      const i0 = idx[t * 3] * 3;
      const i1 = idx[t * 3 + 1] * 3;
      const i2 = idx[t * 3 + 2] * 3;
      const edges: [number, number, number, number][] = [
        [i0, i1, i2, 1],
        [i1, i2, i0, 2],
        [i2, i0, i1, 4],
      ];
      for (const [pIdx, qIdx, rIdx, bit] of edges) {
        if ((mask[t] & bit) === 0) continue;
        const ex = v[qIdx] - v[pIdx];
        const ey = v[qIdx + 1] - v[pIdx + 1];
        const ez = v[qIdx + 2] - v[pIdx + 2];
        const eLen = Math.hypot(ex, ey, ez);
        if (eLen < 1e-4) {
          mask[t] &= ~bit;
          continue;
        }
        let ox = ey * nz - ez * ny;
        let oy = ez * nx - ex * nz;
        let oz = ex * ny - ey * nx;
        const oLen = Math.hypot(ox, oy, oz) || 1;
        ox /= oLen;
        oy /= oLen;
        oz /= oLen;
        // Point outward away from 3rd vertex rIdx
        const rx = v[rIdx] - v[pIdx];
        const ry = v[rIdx + 1] - v[pIdx + 1];
        const rz = v[rIdx + 2] - v[pIdx + 2];
        if (ox * rx + oy * ry + oz * rz > 0) {
          ox = -ox;
          oy = -oy;
          oz = -oz;
        }
        const eps = Math.min(0.14, eLen * 0.18);
        const mx = (v[pIdx] + v[qIdx]) * 0.5 + ox * eps;
        const my = (v[pIdx + 1] + v[qIdx + 1]) * 0.5 + oy * eps;
        const mz = (v[pIdx + 2] + v[qIdx + 2]) * 0.5 + oz * eps;

        for (const t2 of bucket) {
          if (t2 === t) continue;
          const j0 = idx[t2 * 3] * 3;
          const j1 = idx[t2 * 3 + 1] * 3;
          const j2 = idx[t2 * 3 + 2] * 3;
          if (
            pointInTri3D(
              mx,
              my,
              mz,
              v[j0],
              v[j0 + 1],
              v[j0 + 2],
              v[j1],
              v[j1 + 1],
              v[j1 + 2],
              v[j2],
              v[j2 + 1],
              v[j2 + 2]
            )
          ) {
            mask[t] &= ~bit;
            break;
          }
        }
      }
    }
  }
  return mask;
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function sanitizeFileSlug(title: string): string {
  return (
    title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'labflow_cad_part'
  );
}

function shapeToPolygon(shape: CadSketchShape): CadPoint2D[] {
  if (shape.kind === 'rect') {
    return [
      { x: shape.x, y: shape.y },
      { x: shape.x + shape.width, y: shape.y },
      { x: shape.x + shape.width, y: shape.y + shape.height },
      { x: shape.x, y: shape.y + shape.height },
    ];
  }
  if (shape.kind === 'circle') {
    const segs = 28;
    const pts: CadPoint2D[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push({
        x: shape.cx + Math.cos(a) * shape.radius,
        y: shape.cy + Math.sin(a) * shape.radius,
      });
    }
    return pts;
  }
  return shape.points;
}

function createSlotPolygon(cx: number, cy: number, length = 30, width = 12): CadPoint2D[] {
  const r = width / 2;
  const halfStraight = Math.max(1, (length - width) / 2);
  const pts: CadPoint2D[] = [];
  const arcSteps = 10;
  for (let i = 0; i <= arcSteps; i++) {
    const a = -Math.PI / 2 + (i / arcSteps) * Math.PI;
    pts.push({ x: cx + halfStraight + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  for (let i = 0; i <= arcSteps; i++) {
    const a = Math.PI / 2 + (i / arcSteps) * Math.PI;
    pts.push({ x: cx - halfStraight + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

function distPointToSeg2D(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function pointInTri2D(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): boolean {
  const d1 = (px - x1) * (y0 - y1) - (x0 - x1) * (py - y1);
  const d2 = (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
  const d3 = (px - x0) * (y2 - y0) - (x2 - x0) * (py - y0);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

export const CadStudioWindow: React.FC<CadStudioWindowProps> = ({
  compactCanvasMode = false,
  incomingVaultFile = null,
}) => {
  const { t } = useI18n();
  const [doc, setDoc] = useState<CadDocument | null>(null);
  const [past, setPast] = useState<CadDocument[]>([]);
  const [future, setFuture] = useState<CadDocument[]>([]);

  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [shadingMode, setShadingMode] = useState<ShadingMode>('solid_edges');
  const [camera, setCamera] = useState<CameraState>(DEFAULT_ISO_CAMERA);
  const [inspectorTab, setInspectorTab] = useState<CadInspectorTab>('params');
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() => !compactCanvasMode);
  const [featureTreeOpen, setFeatureTreeOpen] = useState<boolean>(() => !compactCanvasMode);

  // Interactive 3D tool state
  const [activeTool, setActiveTool] = useState<Tool3D>('select');
  const [gridSnapMm, setGridSnapMm] = useState<number>(1);
  const [workplane, setWorkplane] = useState<Workplane>('view');
  const [drawColor, setDrawColor] = useState<string>('#dc2626');
  const [drawDashed, setDrawDashed] = useState<boolean>(false);
  const [calloutText, setCalloutText] = useState<string>('Li⁺ 傳輸路徑');
  const [draftAnn, setDraftAnn] = useState<CadAnnotation3D | null>(null);

  // Section, Explode, Mold, DFM & CNC CAM states
  const [sectionEnabled, setSectionEnabled] = useState(false);
  const [sectionAxis, setSectionAxis] = useState<'x' | 'y' | 'z'>('y');
  const [sectionRatio, setSectionRatio] = useState(0.58);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [moldOptions, setMoldOptions] = useState<Required<MoldSplitOptions>>({
    wallMm: 7,
    clearanceMm: 0.25,
    dowelDiameterMm: 4,
    includeSprue: true,
    sprueDiameterMm: 5,
  });
  const [layerHeightMm, setLayerHeightMm] = useState(0.2);
  const [infillPct, setInfillPct] = useState(25);
  const [cncParams, setCncParams] = useState<Required<CncCamParams>>({
    toolDiameterMm: 3,
    stepDownMm: 2.5,
    feedRateMmMin: 600,
    plungeRateMmMin: 180,
    spindleRpm: 12000,
    safeZMm: 25,
  });
  const [showCncToolpath, setShowCncToolpath] = useState(false);

  // OpenSCAD Quick Script Drawer
  const [scriptDrawerOpen, setScriptDrawerOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [scriptText, setScriptText] = useState(
    'chamfer_box(46, 46, 14, 2.5)\ncut cylinder(20, 12) at(0, 0, 4)\ncut bolt(3, 16) circle(4, 19)'
  );

  // Distance ruler
  const [measurePts, setMeasurePts] = useState<CadVec3[]>([]);

  // 2D Sketch state
  const [sketchTool, setSketchTool] = useState<SketchTool>('rect');
  const [draftPoly, setDraftPoly] = useState<CadPoint2D[]>([]);
  const [freehand2dActive, setFreehand2dActive] = useState(false);
  const [sketchCursorMm, setSketchCursorMm] = useState<CadPoint2D | null>(null);

  // Popovers & Toast
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [vaultModalOpen, setVaultModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportHostRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 680, h: 460 });
  const samplesMenuRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const lastVaultNonceRef = useRef<number>(0);

  // Shared projection & picking refs updated on each 3D frame
  const projectedVerticesRef = useRef<{ sx: number; sy: number; wx: number; wy: number; wz: number }[]>([]);
  const pickableTrisRef = useRef<
    { featureId: string; x0: number; y0: number; x1: number; y1: number; x2: number; y2: number; depth: number }[]
  >([]);
  const gizmoHandlesRef = useRef<
    { axis: 'x' | 'y' | 'z'; ox: number; oy: number; ex: number; ey: number; pxPerMm: number }[]
  >([]);
  const modelCenterRef = useRef<CadVec3>({ x: 0, y: 0, z: 0 });
  const dragRef = useRef<
    | { mode: 'orbit' | 'pan'; startX: number; startY: number; origCam: CameraState; moved: boolean }
    | {
        mode: 'gizmo';
        axis: 'x' | 'y' | 'z';
        featureId: string;
        startX: number;
        startY: number;
        dirX: number;
        dirY: number;
        pxPerMm: number;
        origPos: CadVec3;
        snapshotDoc: CadDocument;
      }
    | { mode: 'draw3d'; kind: 'freehand' | 'arrow' | 'callout'; startWorld: CadVec3 }
    | null
  >(null);

  // Auto-collapse sidebars in Tile 2-Up compact mode to guarantee < 880px fit
  useEffect(() => {
    if (compactCanvasMode) {
      setInspectorOpen(false);
      setFeatureTreeOpen(false);
    } else {
      setInspectorOpen(true);
      setFeatureTreeOpen(true);
    }
  }, [compactCanvasMode]);

  useEffect(() => {
    if (!statusMessage) return;
    const id = window.setTimeout(() => setStatusMessage(null), 3400);
    return () => window.clearTimeout(id);
  }, [statusMessage]);

  useEffect(() => {
    if (!samplesOpen && !exportOpen) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (samplesOpen && samplesMenuRef.current && !samplesMenuRef.current.contains(target)) {
        setSamplesOpen(false);
      }
      if (exportOpen && exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [samplesOpen, exportOpen]);

  useEffect(() => {
    const el = viewportHostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(260, Math.floor(entry.contentRect.width));
        const h = Math.max(240, Math.floor(entry.contentRect.height));
        setViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc, viewMode, inspectorOpen, featureTreeOpen, compactCanvasMode]);

  const commitDoc = useCallback((updater: (prev: CadDocument) => CadDocument) => {
    setDoc((prev) => {
      if (!prev) return prev;
      const snapshot = cloneCadDocument(prev);
      const next = updater(cloneCadDocument(prev));
      setPast((p) => [...p.slice(-29), snapshot]);
      setFuture([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0 || !doc) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      setFuture((f) => [cloneCadDocument(doc), ...f.slice(0, 29)]);
      setDoc(previous);
      return prevPast.slice(0, -1);
    });
  }, [doc]);

  const handleRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0 || !doc) return prevFuture;
      const next = prevFuture[0];
      setPast((p) => [...p.slice(-29), cloneCadDocument(doc)]);
      setDoc(next);
      return prevFuture.slice(1);
    });
  }, [doc]);

  // Real CSG Boolean Evaluation (memoized strictly on doc.features)
  const evaluated = useMemo(() => {
    if (!doc) return null;
    return evaluateDocumentRenderSolids(doc);
  }, [doc?.features]);

  const combinedMesh = evaluated?.combinedSolidMesh ?? null;

  const metrics = useMemo(() => {
    if (!doc || !combinedMesh) return null;
    return computeMeshMetrics(combinedMesh, doc.materialId);
  }, [doc?.materialId, combinedMesh]);

  const dfmReport = useMemo(() => {
    if (!doc || !combinedMesh || combinedMesh.indices.length === 0) return null;
    return analyzeFabricationDfm(combinedMesh, doc.materialId, { layerHeightMm, infillPct });
  }, [doc?.materialId, combinedMesh, layerHeightMm, infillPct]);

  const cncResult = useMemo(() => {
    if (!doc || !combinedMesh || combinedMesh.indices.length === 0) return null;
    return generateCncGcode(combinedMesh, doc.title, cncParams);
  }, [doc?.title, combinedMesh, cncParams]);

  const drawingSvg = useMemo(() => {
    if (!doc || !metrics) return '';
    return buildOrthographicDrawingSvg(doc, metrics);
  }, [doc, metrics]);

  const activeFeature = useMemo(() => {
    if (!doc) return null;
    return doc.features.find((f) => f.id === doc.activeFeatureId) ?? doc.features[0] ?? null;
  }, [doc]);

  const sharpEdgeMasks = useMemo(() => {
    const map = new Map<string, Uint8Array>();
    if (!evaluated) return map;
    for (const s of evaluated.solids) {
      map.set(s.feature.id, computeSharpEdgeMask(s.mesh));
    }
    for (const g of evaluated.ghostCuts) {
      map.set(`ghost:${g.feature.id}`, computeSharpEdgeMask(g.mesh));
    }
    return map;
  }, [evaluated]);

  const fitCameraToDoc = useCallback((targetDoc: CadDocument, explodeHint = 0) => {
    const evalRes = evaluateDocumentRenderSolids(targetDoc);
    const bbox = computeBoundingBox(evalRes.combinedSolidMesh);
    let minX = bbox.minX;
    let maxX = bbox.maxX;
    let minY = bbox.minY;
    let maxY = bbox.maxY;
    let minZ = bbox.minZ;
    let maxZ = bbox.maxZ;
    for (const ann of targetDoc.annotations3d ?? []) {
      for (const p of ann.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
    }
    const maxSpan = Math.max(26, maxX - minX, maxY - minY, (maxZ - minZ) * (1 + explodeHint * 0.9));
    setCamera({
      yaw: 0.68,
      pitch: 0.46,
      distance: Math.max(76, maxSpan * (2.55 + explodeHint * 0.75)),
      panX: 0,
      panY: 0,
    });
  }, []);

  const loadNewDocument = useCallback(
    (nextDoc: CadDocument, initialView: ViewMode = '3d', initialShading?: ShadingMode) => {
      setDoc(nextDoc);
      setPast([]);
      setFuture([]);
      setViewMode(initialView);
      setMeasurePts([]);
      setActiveTool('select');
      setSectionEnabled(false);
      setExplodeFactor(0);
      setShowCncToolpath(false);
      setErrorMessage(null);
      if (initialShading) setShadingMode(initialShading);
      fitCameraToDoc(nextDoc);
    },
    [fitCameraToDoc]
  );

  // Keyboard shortcuts (V/M/P/A/T, F Fit, Delete, Ctrl+D Duplicate, Ctrl+Z / Ctrl+Y)
  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (key === 'y' || (e.shiftKey && key === 'z'))) {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && key === 'd' && activeFeature) {
        e.preventDefault();
        duplicateFeature(activeFeature);
      } else if (!e.ctrlKey && !e.metaKey && viewMode === '3d') {
        if (key === 'v') setActiveTool('select');
        else if (key === 'm') {
          setActiveTool('measure');
          setMeasurePts([]);
        } else if (key === 'p') setActiveTool('freehand');
        else if (key === 'a') setActiveTool('arrow');
        else if (key === 't') setActiveTool('callout');
        else if (key === 'f') fitCameraToDoc(doc);
        else if ((key === 'delete' || key === 'backspace') && activeFeature && doc.features.length > 1) {
          deleteFeature(activeFeature.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, activeFeature, viewMode, handleUndo, handleRedo, fitCameraToDoc]);

  const loadVaultCadFile = useCallback(
    (file: LabVaultFile) => {
      try {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.lfcad.json') || lower.endsWith('.lfcad') || lower.endsWith('.json')) {
          const text =
            file.textContent ??
            (file.bytes ? new TextDecoder('utf-8').decode(file.bytes) : '');
          const restored = deserializeCadProject(text);
          loadNewDocument(restored, '3d');
          setStatusMessage(t('cadStudio.toastLoadedFile', { name: file.name }));
          return;
        }
        if (lower.endsWith('.stl')) {
          const bytes =
            file.bytes ??
            (file.textContent ? new TextEncoder().encode(file.textContent) : new Uint8Array(0));
          const parsed = parseStl(bytes, file.name);
          const feat: CadFeature = {
            id: nextCadId('stl'),
            name: parsed.name,
            kind: 'imported_mesh',
            booleanOp: 'solid',
            visible: true,
            color: '#0284c7',
            position: { x: 0, y: 0, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            params: {},
            rawMesh: parsed.mesh,
            sourceFileName: file.name,
          };
          loadNewDocument(
            {
              id: nextCadId('caddoc'),
              title: parsed.name,
              unit: 'mm',
              materialId: 'pla',
              features: [feat],
              activeFeatureId: feat.id,
              sketch2d: { shapes: [], extrudeHeight: 8 },
              annotations3d: [],
            },
            '3d'
          );
          setStatusMessage(t('cadStudio.toastLoadedFile', { name: file.name }));
          return;
        }
        if (lower.endsWith('.obj')) {
          const text =
            file.textContent ??
            (file.bytes ? new TextDecoder('utf-8').decode(file.bytes) : '');
          const parsed = parseObj(text, file.name);
          const feat: CadFeature = {
            id: nextCadId('obj'),
            name: parsed.name,
            kind: 'imported_mesh',
            booleanOp: 'solid',
            visible: true,
            color: '#0d9488',
            position: { x: 0, y: 0, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            params: {},
            rawMesh: parsed.mesh,
            sourceFileName: file.name,
          };
          loadNewDocument(
            {
              id: nextCadId('caddoc'),
              title: parsed.name,
              unit: 'mm',
              materialId: 'pla',
              features: [feat],
              activeFeatureId: feat.id,
              sketch2d: { shapes: [], extrudeHeight: 8 },
              annotations3d: [],
            },
            '3d'
          );
          setStatusMessage(t('cadStudio.toastLoadedFile', { name: file.name }));
          return;
        }
        if (lower.endsWith('.dxf')) {
          const text =
            file.textContent ??
            (file.bytes ? new TextDecoder('utf-8').decode(file.bytes) : '');
          const shapes = parseDxf2d(text);
          const nextDoc = createBlankCadDocument(file.name.replace(/\.dxf$/i, ''));
          nextDoc.features = [];
          nextDoc.activeFeatureId = null;
          nextDoc.sketch2d = {
            shapes:
              shapes.length > 0
                ? shapes
                : [{ id: nextCadId('sk'), kind: 'rect', x: -15, y: -10, width: 30, height: 20 }],
            extrudeHeight: 10,
          };
          loadNewDocument(nextDoc, 'sketch');
          setStatusMessage(t('cadStudio.toastLoadedFile', { name: file.name }));
          return;
        }
        setErrorMessage(t('cadStudio.unsupportedFormat', { name: file.name }));
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : String(err));
      }
    },
    [loadNewDocument, t]
  );

  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastVaultNonceRef.current) return;
    lastVaultNonceRef.current = incomingVaultFile.nonce;
    loadVaultCadFile(incomingVaultFile.file);
  }, [incomingVaultFile, loadVaultCadFile]);

  const handleLocalFileUpload = async (fileList: FileList | File[]) => {
    const added = await importBrowserFilesToVault(fileList, 'local-upload');
    if (added.length > 0) {
      loadVaultCadFile(added[0]);
    }
  };

  // Screen-to-World Unprojection onto selected 3D Workplane (for P / A / T 3D hand drawing)
  const unprojectScreenToWorkplane = useCallback(
    (sx: number, sy: number): CadVec3 => {
      const width = viewportSize.w;
      const height = viewportSize.h;
      const fov = Math.min(width, height) * 1.18;
      const camDist = Math.max(25, camera.distance);
      const halfW = width * 0.5 + camera.panX;
      const halfH = height * 0.5 + camera.panY;
      const mc = modelCenterRef.current;

      const cosY = Math.cos(camera.yaw);
      const sinY = Math.sin(camera.yaw);
      const cosP = Math.cos(camera.pitch);
      const sinP = Math.sin(camera.pitch);

      // Camera-space basis vectors in world coordinates
      const rightW: CadVec3 = { x: cosY, y: -sinY, z: 0 };
      const upW: CadVec3 = { x: -sinY * sinP, y: -cosY * sinP, z: cosP };
      const fwdW: CadVec3 = { x: sinY * cosP, y: cosY * cosP, z: sinP }; // from model center toward camera

      const camPos: CadVec3 = {
        x: mc.x + fwdW.x * camDist,
        y: mc.y + fwdW.y * camDist,
        z: mc.z + fwdW.z * camDist,
      };
      const ndx = (sx - halfW) / fov;
      const ndy = (halfH - sy) / fov;
      const rayDir: CadVec3 = {
        x: rightW.x * ndx + upW.x * ndy - fwdW.x,
        y: rightW.y * ndx + upW.y * ndy - fwdW.y,
        z: rightW.z * ndx + upW.z * ndy - fwdW.z,
      };

      // Choose plane normal passing through model center
      let planeN: CadVec3;
      let planePt: CadVec3 = mc;
      if (workplane === 'xy') {
        planeN = { x: 0, y: 0, z: 1 };
        planePt = { x: mc.x, y: mc.y, z: metrics ? metrics.bbox.maxZ : mc.z };
      } else if (workplane === 'xz') {
        planeN = { x: 0, y: 1, z: 0 };
      } else if (workplane === 'yz') {
        planeN = { x: 1, y: 0, z: 0 };
      } else {
        planeN = fwdW;
      }

      const denom = rayDir.x * planeN.x + rayDir.y * planeN.y + rayDir.z * planeN.z;
      if (Math.abs(denom) < 1e-5) {
        return {
          x: mc.x + rightW.x * ndx * camDist + upW.x * ndy * camDist,
          y: mc.y + rightW.y * ndx * camDist + upW.y * ndy * camDist,
          z: mc.z + rightW.z * ndx * camDist + upW.z * ndy * camDist,
        };
      }
      const tHit =
        ((planePt.x - camPos.x) * planeN.x +
          (planePt.y - camPos.y) * planeN.y +
          (planePt.z - camPos.z) * planeN.z) /
        denom;
      return {
        x: camPos.x + rayDir.x * tHit,
        y: camPos.y + rayDir.y * tHit,
        z: camPos.z + rayDir.z * tHit,
      };
    },
    [viewportSize, camera, workplane, metrics]
  );

  // ============================================================================
  // PURE CANVAS 2D SOFTWARE 3D RENDERER (CSG, Toon Shading, Gizmo, Toolpath, 3D Annotations)
  // ============================================================================
  useEffect(() => {
    if (!doc || viewMode !== '3d' || !canvasRef.current || !metrics || !evaluated) return;
    const canvas = canvasRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = viewportSize.w;
    const height = viewportSize.h;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Crisp engineering / technical illustration backdrop
    if (shadingMode === 'toon') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#f8fafc');
      grad.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    const bbox = metrics.bbox;
    const cxModel = (bbox.minX + bbox.maxX) * 0.5;
    const cyModel = (bbox.minY + bbox.maxY) * 0.5;
    const czModel = (bbox.minZ + bbox.maxZ) * 0.5;
    modelCenterRef.current = { x: cxModel, y: cyModel, z: czModel };

    const cosY = Math.cos(camera.yaw);
    const sinY = Math.sin(camera.yaw);
    const cosP = Math.cos(camera.pitch);
    const sinP = Math.sin(camera.pitch);

    const fov = Math.min(width, height) * 1.18;
    const camDist = Math.max(25, camera.distance);
    const halfW = width * 0.5 + camera.panX;
    const halfH = height * 0.5 + camera.panY;

    const projectWorld = (wx: number, wy: number, wz: number): [number, number, number] => {
      const dx = wx - cxModel;
      const dy = wy - cyModel;
      const dz = wz - czModel;
      const rx = dx * cosY - dy * sinY;
      const ry = dx * sinY + dy * cosY;
      const camX = rx;
      const camY = dz * cosP - ry * sinP;
      const camZ = ry * cosP + dz * sinP;
      const denom = Math.max(8, camDist - camZ);
      const s = fov / denom;
      return [halfW + camX * s, halfH - camY * s, camZ];
    };

    const projectDir = (nx: number, ny: number, nz: number): [number, number, number] => {
      const rx = nx * cosY - ny * sinY;
      const ry = nx * sinY + ny * cosY;
      return [rx, nz * cosP - ry * sinP, ry * cosP + nz * sinP];
    };

    // 1. Millimeter Ground Grid on z = bbox.minZ (subtle in toon mode)
    const gridZ = Number.isFinite(bbox.minZ) ? bbox.minZ : 0;
    const gridExtent = Math.max(50, Math.ceil((Math.max(bbox.lengthMm, bbox.widthMm) * 0.85) / 10) * 10);
    const gridStep = gridExtent > 100 ? 20 : 10;
    ctx.lineWidth = 0.8;
    for (let g = -gridExtent; g <= gridExtent; g += gridStep) {
      const isAxis = g === 0;
      ctx.strokeStyle =
        shadingMode === 'toon'
          ? isAxis
            ? 'rgba(148,163,184,0.35)'
            : 'rgba(203,213,225,0.28)'
          : isAxis
            ? 'rgba(100,116,139,0.5)'
            : 'rgba(148,163,184,0.34)';
      const [ax1, ay1] = projectWorld(cxModel + g, cyModel - gridExtent, gridZ);
      const [ax2, ay2] = projectWorld(cxModel + g, cyModel + gridExtent, gridZ);
      ctx.beginPath();
      ctx.moveTo(ax1, ay1);
      ctx.lineTo(ax2, ay2);
      ctx.stroke();

      const [bx1, by1] = projectWorld(cxModel - gridExtent, cyModel + g, gridZ);
      const [bx2, by2] = projectWorld(cxModel + gridExtent, cyModel + g, gridZ);
      ctx.beginPath();
      ctx.moveTo(bx1, by1);
      ctx.lineTo(bx2, by2);
      ctx.stroke();
    }

    // 2. Render Evaluated CSG Solids (with Explode View, Live Section Plane & Sharp CAD Edges)
    interface RenderTri {
      featureId: string;
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      depth: number;
      fill: string;
      edgeStroke: string;
      edgeMask: number;
      lineWidth: number;
      isGhost?: boolean;
    }

    const tris: RenderTri[] = [];
    const pickVerts: { sx: number; sy: number; wx: number; wy: number; wz: number }[] = [];
    const keyL = [0.42, 0.62, 0.66];
    const fillL = [-0.58, -0.25, 0.77];

    evaluated.solids.forEach(({ feature, mesh }, fIdx) => {
      const exp = computeExplodeOffset(mesh, { x: cxModel, y: cyModel, z: czModel }, explodeFactor, fIdx);
      const renderMesh = sectionEnabled ? clipMeshBySectionPlane(mesh, sectionAxis, sectionRatio) : mesh;
      const edgeMasks = sectionEnabled ? computeSharpEdgeMask(renderMesh) : sharpEdgeMasks.get(feature.id);
      const [baseR, baseG, baseB] = hexToRgb(feature.color || '#0ea5e9');
      const isSelected = feature.id === activeFeature?.id;
      const v = renderMesh.vertices;
      const idx = renderMesh.indices;
      const norms = renderMesh.normals;
      const triCount = Math.floor(idx.length / 3);
      const pickStride = Math.max(1, Math.floor(triCount / 220));

      for (let t = 0; t < triCount; t++) {
        const i0 = idx[t * 3] * 3;
        const i1 = idx[t * 3 + 1] * 3;
        const i2 = idx[t * 3 + 2] * 3;

        const wx0 = v[i0] + exp.x;
        const wy0 = v[i0 + 1] + exp.y;
        const wz0 = v[i0 + 2] + exp.z;
        const [x0, y0, z0] = projectWorld(wx0, wy0, wz0);
        const [x1, y1, z1] = projectWorld(v[i1] + exp.x, v[i1 + 1] + exp.y, v[i1 + 2] + exp.z);
        const [x2, y2, z2] = projectWorld(v[i2] + exp.x, v[i2 + 1] + exp.y, v[i2 + 2] + exp.z);

        if (t % pickStride === 0) {
          pickVerts.push({ sx: x0, sy: y0, wx: wx0, wy: wy0, wz: wz0 });
        }

        const cross2d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
        // Right-handed world (X,Y,Z) -> screen (X right, Z up/Y-down, Y toward viewer) has det=-1,
        // so outward CCW front faces have cross2d > 0 and backfaces have cross2d < 0.
        const isBackface = cross2d < 0;
        if (isBackface && !sectionEnabled && shadingMode !== 'xray' && shadingMode !== 'wireframe') {
          continue;
        }

        const [cnx, cny, cnz] = projectDir(norms[t * 3], norms[t * 3 + 1], norms[t * 3 + 2]);
        const flip = isBackface ? -1 : 1;
        const nx = cnx * flip;
        const ny = cny * flip;
        const nz = cnz * flip;

        const rawKey = nx * keyL[0] + ny * keyL[1] + nz * keyL[2];
        const keyDot = Math.max(0, rawKey);
        const fillDot = Math.max(0, nx * fillL[0] + ny * fillL[1] + nz * fillL[2]);
        const rimBounce = Math.abs(rawKey) * 0.14;
        const shade =
          shadingMode === 'toon'
            ? keyDot > 0.56
              ? 1.12
              : keyDot > 0.2
                ? 0.9
                : 0.72
            : Math.min(1.22, 0.38 + keyDot * 0.56 + fillDot * 0.22 + rimBounce);

        let r: number;
        let g: number;
        let b: number;
        if (isBackface && sectionEnabled) {
          r = Math.min(255, Math.round(217 * shade));
          g = Math.min(255, Math.round(119 * shade));
          b = Math.min(255, Math.round(6 * shade));
        } else {
          r = Math.min(255, Math.round(baseR * shade));
          g = Math.min(255, Math.round(baseG * shade));
          b = Math.min(255, Math.round(baseB * shade));
        }

        const alpha = shadingMode === 'xray' ? 0.34 : 1;
        const triEdgeMask =
          shadingMode === 'wireframe' || shadingMode === 'xray'
            ? 7
            : shadingMode === 'solid'
              ? 0
              : edgeMasks
                ? edgeMasks[t]
                : 7;
        const edgeStroke =
          shadingMode === 'wireframe'
            ? isSelected
              ? '#0284c7'
              : '#334155'
            : shadingMode === 'toon'
              ? isSelected
                ? 'rgba(2, 132, 199, 0.88)'
                : 'rgba(15, 23, 42, 0.78)'
              : shadingMode === 'solid_edges'
                ? isSelected
                  ? 'rgba(2, 132, 199, 0.82)'
                  : 'rgba(15, 23, 42, 0.52)'
                : shadingMode === 'xray'
                  ? 'rgba(15, 23, 42, 0.28)'
                  : 'transparent';

        tris.push({
          featureId: feature.id,
          x0,
          y0,
          x1,
          y1,
          x2,
          y2,
          depth: (z0 + z1 + z2) / 3,
          fill: `rgba(${r},${g},${b},${alpha})`,
          edgeStroke,
          edgeMask: triEdgeMask,
          lineWidth: shadingMode === 'wireframe' ? 0.9 : shadingMode === 'toon' ? 1.15 : 0.9,
        });
      }
    });

    // 2b. Render Translucent Red Ghost Preview for CSG 'cut' / 'intersect' tools (sharp outlines only!)
    for (const { feature, mesh } of evaluated.ghostCuts) {
      const isSelected = feature.id === activeFeature?.id;
      const gMasks = sharpEdgeMasks.get(`ghost:${feature.id}`);
      const v = mesh.vertices;
      const idx = mesh.indices;
      const triCount = Math.floor(idx.length / 3);
      for (let t = 0; t < triCount; t++) {
        const i0 = idx[t * 3] * 3;
        const i1 = idx[t * 3 + 1] * 3;
        const i2 = idx[t * 3 + 2] * 3;
        const [x0, y0, z0] = projectWorld(v[i0], v[i0 + 1], v[i0 + 2]);
        const [x1, y1, z1] = projectWorld(v[i1], v[i1 + 1], v[i1 + 2]);
        const [x2, y2, z2] = projectWorld(v[i2], v[i2 + 1], v[i2 + 2]);
        tris.push({
          featureId: feature.id,
          x0,
          y0,
          x1,
          y1,
          x2,
          y2,
          depth: (z0 + z1 + z2) / 3 + 0.05,
          fill: isSelected ? 'rgba(239, 68, 68, 0.22)' : 'rgba(239, 68, 68, 0.08)',
          edgeStroke: isSelected ? 'rgba(220, 38, 38, 0.78)' : 'rgba(220, 38, 38, 0.34)',
          edgeMask: gMasks ? gMasks[t] : 7,
          lineWidth: isSelected ? 1.0 : 0.65,
          isGhost: true,
        });
      }
    }

    projectedVerticesRef.current = pickVerts;
    tris.sort((a, b) => a.depth - b.depth);
    pickableTrisRef.current = tris.map((tr) => ({
      featureId: tr.featureId,
      x0: tr.x0,
      y0: tr.y0,
      x1: tr.x1,
      y1: tr.y1,
      x2: tr.x2,
      y2: tr.y2,
      depth: tr.depth,
    }));

    for (const tri of tris) {
      if (shadingMode !== 'wireframe' || tri.isGhost) {
        ctx.beginPath();
        ctx.moveTo(tri.x0, tri.y0);
        ctx.lineTo(tri.x1, tri.y1);
        ctx.lineTo(tri.x2, tri.y2);
        ctx.closePath();
        ctx.fillStyle = tri.fill;
        ctx.fill();
        if (!tri.isGhost && shadingMode !== 'xray') {
          // Seam-close coplanar triangles using exact face fill color (zero dark diagonals!)
          ctx.strokeStyle = tri.fill;
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }
      }
      if (tri.edgeMask !== 0 && tri.edgeStroke !== 'transparent') {
        ctx.strokeStyle = tri.edgeStroke;
        ctx.lineWidth = tri.lineWidth;
        ctx.beginPath();
        if (tri.edgeMask & 1) {
          ctx.moveTo(tri.x0, tri.y0);
          ctx.lineTo(tri.x1, tri.y1);
        }
        if (tri.edgeMask & 2) {
          ctx.moveTo(tri.x1, tri.y1);
          ctx.lineTo(tri.x2, tri.y2);
        }
        if (tri.edgeMask & 4) {
          ctx.moveTo(tri.x2, tri.y2);
          ctx.lineTo(tri.x0, tri.y0);
        }
        ctx.stroke();
      }
    }

    // 3. Optional 3-Axis CNC Contour Toolpath Overlay (Bright Emerald Cutting Passes + Amber Rapid Retract)
    if (showCncToolpath && cncResult && cncResult.toolpathLoops.length > 0) {
      ctx.save();
      ctx.lineWidth = 1.65;
      for (const loop of cncResult.toolpathLoops) {
        if (loop.length < 2) continue;
        ctx.strokeStyle = '#10b981';
        ctx.beginPath();
        loop.forEach((pt, idxPt) => {
          const [sx, sy] = projectWorld(pt.x, pt.y, pt.z);
          if (idxPt === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
        // Rapid plunge/retract indicator at start of each pass
        const first = loop[0];
        const [rx0, ry0] = projectWorld(first.x, first.y, bbox.maxZ + 6);
        const [rx1, ry1] = projectWorld(first.x, first.y, first.z);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(rx0, ry0);
        ctx.lineTo(rx1, ry1);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    // 4. Interactive On-Canvas RGB XYZ Translate Gizmo on Active Feature (when tool === 'select')
    gizmoHandlesRef.current = [];
    if (activeTool === 'select' && activeFeature && activeFeature.visible) {
      const solidEntry =
        evaluated.solids.find((s) => s.feature.id === activeFeature.id) ??
        evaluated.ghostCuts.find((g) => g.feature.id === activeFeature.id);
      if (solidEntry) {
        const fbb = computeBoundingBox(solidEntry.mesh);
        const fIdx = evaluated.solids.findIndex((s) => s.feature.id === activeFeature.id);
        const exp =
          fIdx >= 0
            ? computeExplodeOffset(solidEntry.mesh, { x: cxModel, y: cyModel, z: czModel }, explodeFactor, fIdx)
            : { x: 0, y: 0, z: 0 };
        const gxW = (fbb.minX + fbb.maxX) * 0.5 + exp.x;
        const gyW = (fbb.minY + fbb.maxY) * 0.5 + exp.y;
        const gzW = (fbb.minZ + fbb.maxZ) * 0.5 + exp.z;
        const [ox, oy] = projectWorld(gxW, gyW, gzW);
        const gizmoWorldLen = Math.max(12, Math.min(28, camDist * 0.16));

        const gizmoAxes: { axis: 'x' | 'y' | 'z'; vec: CadVec3; color: string }[] = [
          { axis: 'x', vec: { x: gizmoWorldLen, y: 0, z: 0 }, color: '#ef4444' },
          { axis: 'y', vec: { x: 0, y: gizmoWorldLen, z: 0 }, color: '#16a34a' },
          { axis: 'z', vec: { x: 0, y: 0, z: gizmoWorldLen }, color: '#2563eb' },
        ];

        ctx.save();
        for (const ga of gizmoAxes) {
          const [ex, ey] = projectWorld(gxW + ga.vec.x, gyW + ga.vec.y, gzW + ga.vec.z);
          const screenLen = Math.hypot(ex - ox, ey - oy);
          if (screenLen < 4) continue;
          const pxPerMm = screenLen / gizmoWorldLen;
          gizmoHandlesRef.current.push({ axis: ga.axis, ox, oy, ex, ey, pxPerMm });

          const angle = Math.atan2(ey - oy, ex - ox);
          ctx.strokeStyle = ga.color;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          ctx.lineTo(ex, ey);
          ctx.stroke();

          // Arrowhead cone
          const hLen = 9;
          ctx.fillStyle = ga.color;
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - hLen * Math.cos(angle - 0.42), ey - hLen * Math.sin(angle - 0.42));
          ctx.lineTo(ex - hLen * Math.cos(angle + 0.42), ey - hLen * Math.sin(angle + 0.42));
          ctx.closePath();
          ctx.fill();

          ctx.font = '700 10px ui-monospace, monospace';
          ctx.fillText(ga.axis.toUpperCase(), ex + Math.cos(angle) * 6 - 3, ey + Math.sin(angle) * 6 + 3);
        }
        // Center anchor dot
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(ox, oy, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. Render 3D Hand-Drawn Scientific Schematic Annotations (Freehand, Flow Arrows, Callouts)
    const allAnnotations = [...(doc.annotations3d ?? []), ...(draftAnn ? [draftAnn] : [])];
    for (const ann of allAnnotations) {
      if (ann.points.length < 2) continue;
      const pts = ann.points.map((p) => projectWorld(p.x, p.y, p.z));
      ctx.save();
      ctx.strokeStyle = ann.color;
      ctx.fillStyle = ann.color;
      ctx.lineWidth = ann.strokeWidth ?? 2.3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (ann.dashed) ctx.setLineDash([6, 4]);

      if (ann.kind === 'freehand') {
        ctx.beginPath();
        pts.forEach((p, i) => {
          if (i === 0) ctx.moveTo(p[0], p[1]);
          else ctx.lineTo(p[0], p[1]);
        });
        ctx.stroke();
      } else if (ann.kind === 'arrow') {
        const a = pts[0];
        const b = pts[pts.length - 1];
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
        ctx.setLineDash([]);
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const headLen = 11;
        ctx.beginPath();
        ctx.moveTo(b[0], b[1]);
        ctx.lineTo(b[0] - headLen * Math.cos(angle - 0.42), b[1] - headLen * Math.sin(angle - 0.42));
        ctx.lineTo(b[0] - headLen * Math.cos(angle + 0.42), b[1] - headLen * Math.sin(angle + 0.42));
        ctx.closePath();
        ctx.fill();
        if (ann.text) {
          const mx = (a[0] + b[0]) * 0.5;
          const my = (a[1] + b[1]) * 0.5 - 9;
          ctx.font = '700 11.5px Inter, system-ui, sans-serif';
          const tw = ctx.measureText(ann.text).width + 10;
          ctx.fillStyle = 'rgba(255,255,255,0.9)';
          ctx.fillRect(mx - tw / 2, my - 11, tw, 16);
          ctx.fillStyle = ann.color;
          ctx.textAlign = 'center';
          ctx.fillText(ann.text, mx, my + 1);
          ctx.textAlign = 'start';
        }
      } else if (ann.kind === 'callout') {
        const anchor = pts[0];
        const tip = pts[pts.length - 1];
        const label = ann.text || 'Label';
        ctx.font = '700 11.5px Inter, system-ui, sans-serif';
        const boxW = Math.max(66, ctx.measureText(label).width + 16);
        const boxH = 22;
        const boxX = Math.max(10, Math.min(width - boxW - 10, tip[0] - boxW / 2));
        const boxY = Math.max(48, Math.min(height - boxH - 44, tip[1] - boxH / 2));
        const attachX = anchor[0] < boxX ? boxX : anchor[0] > boxX + boxW ? boxX + boxW : boxX + boxW / 2;
        const attachY = boxY + boxH / 2;

        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(anchor[0], anchor[1], 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(anchor[0], anchor[1]);
        ctx.lineTo(attachX, attachY);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = 1.5;
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.strokeRect(boxX, boxY, boxW, boxH);
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.fillText(label, boxX + boxW / 2, boxY + 15);
        ctx.textAlign = 'start';
      }
      ctx.restore();
    }

    // 6. Optional 2-Point Distance Measurement Overlay
    if (measurePts.length > 0) {
      const p0 = projectWorld(measurePts[0].x, measurePts[0].y, measurePts[0].z);
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.arc(p0[0], p0[1], 4.5, 0, Math.PI * 2);
      ctx.fill();
      if (measurePts.length >= 2) {
        const p1 = projectWorld(measurePts[1].x, measurePts[1].y, measurePts[1].z);
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(p1[0], p1[1], 4.5, 0, Math.PI * 2);
        ctx.fill();

        const distMm = Math.hypot(
          measurePts[1].x - measurePts[0].x,
          measurePts[1].y - measurePts[0].y,
          measurePts[1].z - measurePts[0].z
        );
        const mx = (p0[0] + p1[0]) * 0.5;
        const my = (p0[1] + p1[1]) * 0.5 - 12;
        const label = `${distMm.toFixed(2)} mm`;
        ctx.font = '700 11px ui-monospace, monospace';
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(mx - tw / 2, my - 11, tw, 18);
        ctx.fillStyle = '#38bdf8';
        ctx.textAlign = 'center';
        ctx.fillText(label, mx, my + 2);
        ctx.textAlign = 'start';
      }
    }

    // 7. Bottom-Left Orientation Axis Triad (cleanly tucked at bottom-left, clear of bottom draw strip)
    const gx = 28;
    const gy = height - 30;
    const gLen = 22;
    const axes: { vec: [number, number, number]; color: string; label: string }[] = [
      { vec: [1, 0, 0], color: '#dc2626', label: 'X' },
      { vec: [0, 1, 0], color: '#16a34a', label: 'Y' },
      { vec: [0, 0, 1], color: '#2563eb', label: 'Z' },
    ];
    ctx.font = '700 10px ui-monospace, monospace';
    for (const ax of axes) {
      const [px, py] = projectDir(ax.vec[0], ax.vec[1], ax.vec[2]);
      const ex = gx + px * gLen;
      const ey = gy - py * gLen;
      ctx.strokeStyle = ax.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.fillStyle = ax.color;
      ctx.fillText(ax.label, ex + (px >= 0 ? 3 : -9), ey + (py >= 0 ? -2 : 9));
    }
  }, [
    doc,
    viewMode,
    viewportSize,
    evaluated,
    metrics,
    camera,
    shadingMode,
    sectionEnabled,
    sectionAxis,
    sectionRatio,
    explodeFactor,
    showCncToolpath,
    cncResult,
    activeFeature,
    activeTool,
    measurePts,
    draftAnn,
  ]);

  // ============================================================================
  // 3D VIEWPORT POINTER HANDLERS (Gizmo Drag, Direct Select, 3D Draw P/A/T, Measure, Orbit/Pan)
  // ============================================================================
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!doc) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // Right-drag or Shift+Left-drag always orbits/pans smoothly regardless of tool
    if (e.button === 2 || e.shiftKey) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        mode: e.shiftKey ? 'pan' : 'orbit',
        startX: e.clientX,
        startY: e.clientY,
        origCam: { ...camera },
        moved: false,
      };
      return;
    }

    // Distance Ruler (M)
    if (activeTool === 'measure') {
      let best: { sx: number; sy: number; wx: number; wy: number; wz: number } | null = null;
      let bestD = 32;
      for (const v of projectedVerticesRef.current) {
        const d = Math.hypot(v.sx - px, v.sy - py);
        if (d < bestD) {
          bestD = d;
          best = v;
        }
      }
      if (best) {
        setMeasurePts((prev) =>
          prev.length >= 2
            ? [{ x: best!.wx, y: best!.wy, z: best!.wz }]
            : [...prev, { x: best!.wx, y: best!.wy, z: best!.wz }]
        );
      }
      return;
    }

    // 3D Hand-Drawn Technical Schematic Tools (P / A / T)
    if (activeTool === 'freehand' || activeTool === 'arrow' || activeTool === 'callout') {
      e.currentTarget.setPointerCapture(e.pointerId);
      // For callout, snap anchor to nearest 3D mesh vertex if close!
      let startWorld = unprojectScreenToWorkplane(px, py);
      if (activeTool === 'callout') {
        let bestD = 26;
        for (const v of projectedVerticesRef.current) {
          const d = Math.hypot(v.sx - px, v.sy - py);
          if (d < bestD) {
            bestD = d;
            startWorld = { x: v.wx, y: v.wy, z: v.wz };
          }
        }
      }
      dragRef.current = { mode: 'draw3d', kind: activeTool, startWorld };
      setDraftAnn({
        id: nextCadId('ann'),
        kind: activeTool,
        color: drawColor,
        strokeWidth: activeTool === 'freehand' ? 2.4 : 2.2,
        dashed: drawDashed,
        points: [startWorld, startWorld],
        text: activeTool === 'callout' || activeTool === 'arrow' ? calloutText.trim() || undefined : undefined,
      });
      return;
    }

    // Select & XYZ Gizmo Mode (V): Check if user grabbed an X/Y/Z gizmo arrow first!
    if (activeTool === 'select' && activeFeature) {
      for (const h of gizmoHandlesRef.current) {
        if (distPointToSeg2D(px, py, h.ox, h.oy, h.ex, h.ey) <= 11) {
          const len = Math.hypot(h.ex - h.ox, h.ey - h.oy) || 1;
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            mode: 'gizmo',
            axis: h.axis,
            featureId: activeFeature.id,
            startX: e.clientX,
            startY: e.clientY,
            dirX: (h.ex - h.ox) / len,
            dirY: (h.ey - h.oy) / len,
            pxPerMm: Math.max(0.25, h.pxPerMm),
            origPos: { ...activeFeature.position },
            snapshotDoc: cloneCadDocument(doc),
          };
          return;
        }
      }
    }

    // Otherwise start Orbit drag (if user clicks without dragging, PointerUp will pick the clicked 3D part!)
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'orbit',
      startX: e.clientX,
      startY: e.clientY,
      origCam: { ...camera },
      moved: false,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;

    if (drag.mode === 'draw3d') {
      const rect = e.currentTarget.getBoundingClientRect();
      const pt = unprojectScreenToWorkplane(e.clientX - rect.left, e.clientY - rect.top);
      setDraftAnn((prev) => {
        if (!prev) return prev;
        if (drag.kind === 'freehand') {
          const last = prev.points[prev.points.length - 1];
          if (Math.hypot(pt.x - last.x, pt.y - last.y, pt.z - last.z) < 0.8) return prev;
          return { ...prev, points: [...prev.points, pt] };
        }
        return { ...prev, points: [drag.startWorld, pt] };
      });
      return;
    }

    if (drag.mode === 'gizmo') {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const projPx = dx * drag.dirX + dy * drag.dirY;
      const rawDeltaMm = projPx / drag.pxPerMm;
      const snappedDelta =
        gridSnapMm > 0 ? Math.round(rawDeltaMm / gridSnapMm) * gridSnapMm : Number(rawDeltaMm.toFixed(1));
      const nextVal = Number((drag.origPos[drag.axis] + snappedDelta).toFixed(2));
      setDoc((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          features: prev.features.map((f) =>
            f.id === drag.featureId ? { ...f, position: { ...f.position, [drag.axis]: nextVal } } : f
          ),
        };
      });
      return;
    }

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    if (drag.mode === 'orbit') {
      setCamera({
        ...drag.origCam,
        yaw: drag.origCam.yaw - dx * 0.01,
        pitch: Math.max(-1.48, Math.min(1.48, drag.origCam.pitch + dy * 0.01)),
      });
    } else {
      setCamera({
        ...drag.origCam,
        panX: drag.origCam.panX + dx,
        panY: drag.origCam.panY + dy,
      });
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;

    if (drag.mode === 'draw3d') {
      if (draftAnn && draftAnn.points.length >= 2) {
        const a = draftAnn.points[0];
        const b = draftAnn.points[draftAnn.points.length - 1];
        if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 1.2) {
          const finalized = draftAnn;
          commitDoc((d) => ({
            ...d,
            annotations3d: [...(d.annotations3d ?? []), finalized],
          }));
        }
      }
      setDraftAnn(null);
      return;
    }

    if (drag.mode === 'gizmo') {
      setPast((p) => [...p.slice(-29), drag.snapshotDoc]);
      setFuture([]);
      return;
    }

    // Direct 3D Click-to-Select Part (when clicking without dragging in Select mode)
    if (drag.mode === 'orbit' && !drag.moved && activeTool === 'select') {
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const hitList = pickableTrisRef.current;
      // Scan front-to-back (highest depth first)
      for (let i = hitList.length - 1; i >= 0; i--) {
        const tr = hitList[i];
        if (pointInTri2D(px, py, tr.x0, tr.y0, tr.x1, tr.y1, tr.x2, tr.y2)) {
          setDoc((d) => (d ? { ...d, activeFeatureId: tr.featureId } : d));
          return;
        }
      }
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.1 : 0.91;
    setCamera((prev) => ({
      ...prev,
      distance: Math.max(25, Math.min(600, prev.distance * factor)),
    }));
  };

  const setStandardView = (preset: 'iso' | 'front' | 'top' | 'right' | 'left' | 'back') => {
    setCamera((prev) => {
      if (preset === 'iso') return { ...prev, yaw: 0.68, pitch: 0.46, panX: 0, panY: 0 };
      if (preset === 'front') return { ...prev, yaw: 0, pitch: 0.001, panX: 0, panY: 0 };
      if (preset === 'back') return { ...prev, yaw: Math.PI, pitch: 0.001, panX: 0, panY: 0 };
      if (preset === 'top') return { ...prev, yaw: 0, pitch: 1.54, panX: 0, panY: 0 };
      if (preset === 'left') return { ...prev, yaw: Math.PI / 2, pitch: 0.001, panX: 0, panY: 0 };
      return { ...prev, yaw: -Math.PI / 2, pitch: 0.001, panX: 0, panY: 0 };
    });
  };

  // ============================================================================
  // FEATURE TREE, MOLD SPLIT, SCAD SCRIPT & 2D SKETCH ACTIONS
  // ============================================================================
  const addPrimitiveFeature = (kind: CadFeatureKind) => {
    if (!doc) return;
    const count = doc.features.length + 1;
    const defaults: Record<
      string,
      { name: string; color: string; booleanOp: 'solid' | 'cut'; params: CadFeature['params']; z: number }
    > = {
      box: {
        name: `Box ${count}`,
        color: '#0ea5e9',
        booleanOp: 'solid',
        params: { width: 24, depth: 18, height: 12 },
        z: 0,
      },
      chamfer_box: {
        name: `Mold Block ${count}`,
        color: '#64748b',
        booleanOp: 'solid',
        params: { width: 42, depth: 42, height: 14, chamfer: 2.2 },
        z: 0,
      },
      cylinder: {
        name: `Cylinder ${count}`,
        color: '#14b8a6',
        booleanOp: 'solid',
        params: { diameter: 20, height: 22, segments: 28 },
        z: 0,
      },
      tube: {
        name: `Tube ${count}`,
        color: '#6366f1',
        booleanOp: 'solid',
        params: { outerDiameter: 26, innerDiameter: 16, height: 18, segments: 32 },
        z: 0,
      },
      cone: {
        name: `Cone ${count}`,
        color: '#f59e0b',
        booleanOp: 'solid',
        params: { bottomDiameter: 24, topDiameter: 10, height: 22, segments: 28 },
        z: 0,
      },
      hex_prism: {
        name: `Hex Nut ${count}`,
        color: '#64748b',
        booleanOp: 'solid',
        params: { diameter: 20, height: 10 },
        z: 0,
      },
      bolt_hole: {
        name: `M3 Bolt Hole ${count}`,
        color: '#ef4444',
        booleanOp: 'cut',
        params: { diameter: 3.4, headDiameter: 6.2, headDepth: 3.2, height: 18 },
        z: -1,
      },
    };
    const cfg = defaults[kind] ?? defaults.box;
    const feat: CadFeature = {
      id: nextCadId(kind),
      name: cfg.name,
      kind,
      booleanOp: cfg.booleanOp,
      visible: true,
      color: cfg.color,
      position: { x: 0, y: 0, z: cfg.z },
      rotation: { x: 0, y: 0, z: 0 },
      params: cfg.params,
    };
    commitDoc((d) => ({
      ...d,
      features: [...d.features, feat],
      activeFeatureId: feat.id,
    }));
  };

  const updateActiveFeature = (updater: (f: CadFeature) => CadFeature) => {
    if (!doc || !activeFeature) return;
    commitDoc((d) => ({
      ...d,
      features: d.features.map((f) => (f.id === activeFeature.id ? updater(f) : f)),
    }));
  };

  const updateActiveParam = (key: keyof CadFeature['params'], value: number) => {
    if (!Number.isFinite(value)) return;
    updateActiveFeature((f) => ({
      ...f,
      params: { ...f.params, [key]: value },
    }));
  };

  const toggleFeatureBoolean = (id: string) => {
    commitDoc((d) => ({
      ...d,
      features: d.features.map((f) => {
        if (f.id !== id) return f;
        const nextOp = (f.booleanOp ?? 'solid') === 'cut' ? 'solid' : 'cut';
        return { ...f, booleanOp: nextOp };
      }),
    }));
  };

  const toggleFeatureVisibility = (id: string) => {
    commitDoc((d) => ({
      ...d,
      features: d.features.map((f) => (f.id === id ? { ...f, visible: !f.visible } : f)),
    }));
  };

  const duplicateFeature = (feat: CadFeature) => {
    const copy: CadFeature = {
      ...feat,
      id: nextCadId(feat.kind),
      name: `${feat.name} Copy`,
      position: { ...feat.position, x: feat.position.x + 12 },
      rotation: { ...feat.rotation },
      params: { ...feat.params },
    };
    commitDoc((d) => ({
      ...d,
      features: [...d.features, copy],
      activeFeatureId: copy.id,
    }));
  };

  const deleteFeature = (id: string) => {
    commitDoc((d) => {
      const remaining = d.features.filter((f) => f.id !== id);
      return {
        ...d,
        features: remaining,
        activeFeatureId: d.activeFeatureId === id ? remaining[0]?.id ?? null : d.activeFeatureId,
      };
    });
  };

  const handleGenerateTwoPartMold = () => {
    if (!doc || !combinedMesh || combinedMesh.indices.length === 0) return;
    const { bottomMoldFeature, topMoldFeature } = generateTwoPartMoldFromMesh(
      combinedMesh,
      doc.title,
      moldOptions
    );
    const nextDoc: CadDocument = {
      ...doc,
      title: doc.title.includes('Mold') ? doc.title : `${doc.title} (2-Part Mold)`,
      features: [bottomMoldFeature, topMoldFeature],
      activeFeatureId: topMoldFeature.id,
    };
    commitDoc(() => nextDoc);
    setExplodeFactor(0.45);
    setViewMode('3d');
    fitCameraToDoc(nextDoc, 0.45);
    setStatusMessage(t('cadStudio.toastMoldGenerated'));
  };

  const handleRunMiniScript = () => {
    if (!doc) return;
    const compiled = parseMiniCadScript(scriptText);
    if (compiled.length === 0) return;
    commitDoc((d) => ({
      ...d,
      features: [...d.features, ...compiled],
      activeFeatureId: compiled[compiled.length - 1].id,
    }));
    setStatusMessage(t('cadStudio.toastScriptApplied', { count: compiled.length }));
  };

  // Enhanced 2D Sketch Handlers (Rect / Circle / Slot / Polygon / Freehand + Extrude & Revolve 360°)
  const svgClientToMm = (svg: SVGSVGElement, clientX: number, clientY: number): CadPoint2D => {
    const rect = svg.getBoundingClientRect();
    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    const step = Math.max(1, gridSnapMm);
    return {
      x: Math.round((-60 + nx * 120) / step) * step,
      y: Math.round((45 - ny * 90) / step) * step,
    };
  };

  const handleSketchPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!doc) return;
    const pt = svgClientToMm(e.currentTarget, e.clientX, e.clientY);

    if (sketchTool === 'freehand') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setFreehand2dActive(true);
      setDraftPoly([pt]);
      return;
    }

    if (sketchTool === 'rect') {
      const shape: CadSketchShape = {
        id: nextCadId('sk-r'),
        kind: 'rect',
        x: pt.x - 12,
        y: pt.y - 8,
        width: 24,
        height: 16,
      };
      commitDoc((d) => ({ ...d, sketch2d: { ...d.sketch2d, shapes: [...d.sketch2d.shapes, shape] } }));
    } else if (sketchTool === 'circle') {
      const shape: CadSketchShape = {
        id: nextCadId('sk-c'),
        kind: 'circle',
        cx: pt.x,
        cy: pt.y,
        radius: 12,
      };
      commitDoc((d) => ({ ...d, sketch2d: { ...d.sketch2d, shapes: [...d.sketch2d.shapes, shape] } }));
    } else if (sketchTool === 'slot') {
      const shape: CadSketchShape = {
        id: nextCadId('sk-s'),
        kind: 'polygon',
        points: createSlotPolygon(pt.x, pt.y, 32, 12),
      };
      commitDoc((d) => ({ ...d, sketch2d: { ...d.sketch2d, shapes: [...d.sketch2d.shapes, shape] } }));
    } else {
      setDraftPoly((prev) => [...prev, pt]);
    }
  };

  const handleSketchPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = svgClientToMm(e.currentTarget, e.clientX, e.clientY);
    setSketchCursorMm(pt);
    if (freehand2dActive && sketchTool === 'freehand') {
      setDraftPoly((prev) => {
        const last = prev[prev.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 2.2) {
          return [...prev, pt];
        }
        return prev;
      });
    }
  };

  const handleSketchPointerUp = () => {
    if (freehand2dActive && sketchTool === 'freehand') {
      setFreehand2dActive(false);
      if (draftPoly.length >= 3) {
        const shape: CadSketchShape = {
          id: nextCadId('sk-fh'),
          kind: 'polygon',
          points: draftPoly,
        };
        commitDoc((d) => ({ ...d, sketch2d: { ...d.sketch2d, shapes: [...d.sketch2d.shapes, shape] } }));
      }
      setDraftPoly([]);
    }
  };

  const finishDraftPolygon = () => {
    if (!doc || draftPoly.length < 3) return;
    const shape: CadSketchShape = { id: nextCadId('sk-p'), kind: 'polygon', points: draftPoly };
    commitDoc((d) => ({ ...d, sketch2d: { ...d.sketch2d, shapes: [...d.sketch2d.shapes, shape] } }));
    setDraftPoly([]);
  };

  const handleExtrudeSketch = () => {
    if (!doc || doc.sketch2d.shapes.length === 0) return;
    const h = Math.max(1, doc.sketch2d.extrudeHeight || 8);
    const newFeatures: CadFeature[] = doc.sketch2d.shapes.map((shape, idx) => ({
      id: nextCadId('extrude'),
      name: `Extrude ${idx + 1}`,
      kind: 'extrude_sketch',
      booleanOp: 'solid',
      visible: true,
      color: '#0284c7',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      params: { height: h, polygon: shapeToPolygon(shape) },
    }));
    commitDoc((d) => ({
      ...d,
      features: [...d.features, ...newFeatures],
      activeFeatureId: newFeatures[newFeatures.length - 1].id,
    }));
    setViewMode('3d');
    setStatusMessage(t('cadStudio.toastExtruded', { count: newFeatures.length }));
  };

  const handleRevolveSketch = () => {
    if (!doc || doc.sketch2d.shapes.length === 0) return;
    const newFeatures: CadFeature[] = doc.sketch2d.shapes.map((shape, idx) => {
      const poly = shapeToPolygon(shape);
      // Convert 2D shape points into positive-radius lathe profile around Z axis
      const profile = poly.map((p) => ({ x: Math.max(1, Math.abs(p.x) + 4), y: p.y }));
      return {
        id: nextCadId('revolve'),
        name: `Revolve 360° #${idx + 1}`,
        kind: 'revolve_sketch',
        booleanOp: 'solid',
        visible: true,
        color: '#0d9488',
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        params: { revolveProfile: profile, revolveAngleDeg: 360, segments: 28 },
      };
    });
    commitDoc((d) => ({
      ...d,
      features: [...d.features, ...newFeatures],
      activeFeatureId: newFeatures[newFeatures.length - 1].id,
    }));
    setViewMode('3d');
    setStatusMessage(t('cadStudio.toastRevolved', { count: newFeatures.length }));
  };

  // ============================================================================
  // EXPORTS & GLOBAL INTEGRATIONS
  // ============================================================================
  const handleExportStl = () => {
    if (!doc || !combinedMesh) return;
    const bytes = exportBinaryStl(combinedMesh, `LabFlow CAD Studio - ${doc.title}`);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    downloadBlob(new Blob([copy], { type: 'application/octet-stream' }), `${sanitizeFileSlug(doc.title)}.stl`);
    setExportOpen(false);
    setStatusMessage(t('cadStudio.toastExported', { format: 'Binary STL' }));
  };

  const handleExportObj = () => {
    if (!doc || !combinedMesh) return;
    const objText = exportObj(combinedMesh, doc.title);
    downloadBlob(new Blob([objText], { type: 'text/plain;charset=utf-8' }), `${sanitizeFileSlug(doc.title)}.obj`);
    setExportOpen(false);
    setStatusMessage(t('cadStudio.toastExported', { format: 'Wavefront OBJ' }));
  };

  const handleExportDxf = () => {
    if (!doc) return;
    const dxfText = exportDxf2d(doc, viewMode === 'sketch' ? 'sketch' : 'top');
    downloadBlob(new Blob([dxfText], { type: 'application/dxf;charset=utf-8' }), `${sanitizeFileSlug(doc.title)}.dxf`);
    setExportOpen(false);
    setStatusMessage(t('cadStudio.toastExported', { format: 'AutoCAD 2D DXF' }));
  };

  const handleExportDrawingSvg = () => {
    if (!doc || !drawingSvg) return;
    downloadBlob(
      new Blob([drawingSvg], { type: 'image/svg+xml;charset=utf-8' }),
      `${sanitizeFileSlug(doc.title)}_3view.svg`
    );
    setExportOpen(false);
    setStatusMessage(t('cadStudio.toastExported', { format: '3-View SVG' }));
  };

  const handleExportIllustrationSvg = () => {
    if (!doc) return;
    const svg = buildIsometricIllustrationSvg(doc, camera, {
      toonStyle: shadingMode === 'toon',
      explodeFactor,
    });
    downloadBlob(
      new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
      `${sanitizeFileSlug(doc.title)}_3d_schematic.svg`
    );
    setExportOpen(false);
    setStatusMessage(t('cadStudio.toastExported', { format: '3D Schematic SVG' }));
  };

  const handleExportGcode = () => {
    if (!doc || !cncResult) return;
    downloadBlob(
      new Blob([cncResult.gcode], { type: 'text/plain;charset=utf-8' }),
      `${sanitizeFileSlug(doc.title)}_cnc.nc`
    );
    setExportOpen(false);
    setStatusMessage(t('cadStudio.toastExported', { format: 'CNC G-Code (.nc)' }));
  };

  const handleExportProject = () => {
    if (!doc) return;
    const json = serializeCadProject(doc);
    downloadBlob(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      `${sanitizeFileSlug(doc.title)}.lfcad.json`
    );
    setExportOpen(false);
    setStatusMessage(t('cadStudio.toastExported', { format: '.lfcad.json' }));
  };

  const handleSaveToVault = () => {
    if (!doc || !combinedMesh) return;
    const bytes = exportBinaryStl(combinedMesh, `LabFlow CAD Studio - ${doc.title}`);
    const fileName = `${sanitizeFileSlug(doc.title)}.stl`;
    registerVaultFiles([
      {
        name: fileName,
        source: 'local-upload',
        bytes,
        metaSummary: `${metrics?.triangleCount ?? 0} tris · ${metrics?.massGrams.toFixed(1) ?? 0} g`,
      },
    ]);
    setStatusMessage(t('cadStudio.toastSavedVault', { name: fileName }));
  };

  const handlePublishDrawing = () => {
    if (!doc || !drawingSvg) return;
    publishLabAsset({
      id: 'cad-drawing-latest',
      kind: 'graph_svg',
      title: `${doc.title} — 3-View Drawing`,
      sourceTool: 'CAD Studio',
      content: drawingSvg,
    });
    setStatusMessage(t('cadStudio.toastPublishedAsset'));
  };

  const handlePublishIllustration = () => {
    if (!doc) return;
    const svg = buildIsometricIllustrationSvg(doc, camera, {
      toonStyle: shadingMode === 'toon' || (doc.annotations3d?.length ?? 0) > 0,
      explodeFactor,
    });
    publishLabAsset({
      id: 'cad-illustration-latest',
      kind: 'graph_svg',
      title: `${doc.title} — 3D Technical Illustration`,
      sourceTool: 'CAD Studio',
      content: svg,
    });
    setStatusMessage(t('cadStudio.toastPublishedIllus'));
  };

  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      data-testid="cad-open-file-input"
      accept=".stl,.obj,.dxf,.json,.lfcad.json"
      className="hidden"
      onChange={(e) => {
        if (e.target.files?.length) void handleLocalFileUpload(e.target.files);
        e.target.value = '';
      }}
    />
  );

  // ============================================================================
  // CLEAN REAL-DATA-FIRST LAUNCH STAGE (doc === null)
  // ============================================================================
  if (!doc) {
    const fixtureCards: { id: CadLabFixturePreset; icon: string; nameKey: string; descKey: string }[] = [
      { id: 'coin_cell_die', icon: '◎', nameKey: 'cadStudio.fixtures.coin_cell_die.name', descKey: 'cadStudio.fixtures.coin_cell_die.desc' },
      { id: 'ec_cell_body', icon: '⏣', nameKey: 'cadStudio.fixtures.ec_cell_body.name', descKey: 'cadStudio.fixtures.ec_cell_body.desc' },
      { id: 'vial_rack', icon: '⊞', nameKey: 'cadStudio.fixtures.vial_rack.name', descKey: 'cadStudio.fixtures.vial_rack.desc' },
      { id: 'flange_adapter', icon: '⌭', nameKey: 'cadStudio.fixtures.flange_adapter.name', descKey: 'cadStudio.fixtures.flange_adapter.desc' },
    ];

    return (
      <div
        data-testid="cad-studio-window"
        className="flex min-h-[560px] flex-col bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
      >
        {hiddenFileInput}

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              {t('cadStudio.title')}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              {t('cadStudio.subtitleBadge')}
            </span>
          </div>

        </div>

        <div
          data-testid="cad-empty-stage"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) void handleLocalFileUpload(e.dataTransfer.files);
          }}
          className="flex flex-1 flex-col justify-center gap-4 p-5"
        >
          {errorMessage && (
            <div className="border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
              {errorMessage}
            </div>
          )}

          <div className="mx-auto w-full max-w-4xl">
            <div className="mb-4 border-l-2 border-blue-600 pl-3">
              <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                {t('cadStudio.launchHeading')}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {t('cadStudio.launchSubheading')}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-blue-700 dark:text-cyan-400">
                    01 · REAL ENGINEERING I/O
                  </div>
                  <h3 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {t('cadStudio.cardLocalTitle')}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {t('cadStudio.cardLocalDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="cad-open-local-btn"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 w-full bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500"
                >
                  {t('cadStudio.openLocalBtn')}
                </button>
              </div>

              <div className="flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    02 · LABFILEVAULT
                  </div>
                  <h3 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {t('cadStudio.cardVaultTitle')}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {t('cadStudio.cardVaultDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="cad-open-vault-btn"
                  onClick={() => setVaultModalOpen(true)}
                  className="mt-3 w-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {t('cadStudio.openVaultBtn')}
                </button>
              </div>

              <div className="flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                    03 · CSG MODELING, MOLD &amp; 3D SCHEMATIC
                  </div>
                  <h3 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {t('cadStudio.cardBlankTitle')}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {t('cadStudio.cardBlankDesc')}
                  </p>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="cad-new-blank-btn"
                    onClick={() => loadNewDocument(createBlankCadDocument(), '3d', 'solid_edges')}
                    className="border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {t('cadStudio.new3dPartBtn')}
                  </button>
                  <button
                    type="button"
                    data-testid="cad-new-sketch-btn"
                    onClick={() => loadNewDocument(createBlankCadDocument('2D Sketch Part'), 'sketch')}
                    className="border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {t('cadStudio.new2dSketchBtn')}
                  </button>
                  <button
                    type="button"
                    data-testid="cad-preset-mold"
                    onClick={() => loadNewDocument(createSampleCadProject('cnc_mold_block'), '3d', 'solid_edges')}
                    className="border border-blue-300 bg-blue-50/70 px-2 py-1 text-[11px] font-semibold text-blue-900 hover:bg-blue-100 dark:border-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-200"
                  >
                    ⌸ {t('cadStudio.presetMoldBtn')}
                  </button>
                  <button
                    type="button"
                    data-testid="cad-preset-schematic"
                    onClick={() => loadNewDocument(createSampleCadProject('schematic_battery_cell'), '3d', 'toon')}
                    className="border border-amber-300 bg-amber-50/70 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    ✎ {t('cadStudio.presetSchematicBtn')}
                  </button>
                </div>
              </div>

              <div className="flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    04 · LAB HARDWARE GENERATOR
                  </div>
                  <h3 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {t('cadStudio.cardFixturesTitle')}
                  </h3>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {fixtureCards.map((fc) => (
                      <button
                        key={fc.id}
                        type="button"
                        data-testid={`cad-fixture-${fc.id}`}
                        onClick={() => loadNewDocument(createLabFixtureDocument(fc.id), '3d', 'solid_edges')}
                        className="flex flex-col border border-slate-300 bg-white px-2.5 py-1.5 text-left hover:border-blue-500 hover:bg-blue-50/50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-cyan-400"
                      >
                        <span className="truncate text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                          {fc.icon} {t(fc.nameKey as Parameters<typeof t>[0])}
                        </span>
                        <span className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                          {t(fc.descKey as Parameters<typeof t>[0])}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <WorkspaceFilePickerModal
          open={vaultModalOpen}
          title={t('cadStudio.vaultPickerTitle')}
          acceptKinds={['cad']}
          acceptAttr=".stl,.obj,.dxf,.json,.lfcad.json"
          multiple={false}
          sampleOptions={[
            { id: 'cnc_mold_block', label: t('cadStudio.sampleMoldBlock'), testId: 'vault-sample-cad-mold' },
            { id: 'schematic_battery_cell', label: t('cadStudio.sampleSchematicCell'), testId: 'vault-sample-cad-schematic' },
            { id: 'cr2032_fixture', label: t('cadStudio.sampleCr2032'), testId: 'vault-sample-cad-cr2032' },
            { id: 'ec_cell_assembly', label: t('cadStudio.sampleEcCell'), testId: 'vault-sample-cad-ec' },
          ]}
          onClose={() => setVaultModalOpen(false)}
          onSelectFiles={(files) => {
            if (files[0]) loadVaultCadFile(files[0]);
          }}
          onSelectSample={(id) => {
            loadNewDocument(
              createSampleCadProject(id as CadSamplePresetId),
              '3d',
              id === 'schematic_battery_cell' ? 'toon' : 'solid_edges'
            );
          }}
        />
      </div>
    );
  }

  // ============================================================================
  // ACTIVE PARAMETRIC CAD / CAM / 3D SCHEMATIC WORKSTATION
  // ============================================================================
  const drawingDataUrl = drawingSvg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawingSvg)}`
    : '';

  const isDrawTool = activeTool === 'freehand' || activeTool === 'arrow' || activeTool === 'callout';

  const activeHintText =
    activeTool === 'measure'
      ? t('cadStudio.measureHint')
      : activeTool === 'freehand'
        ? t('cadStudio.drawHintFreehand', { plane: workplane.toUpperCase() })
        : activeTool === 'arrow'
          ? t('cadStudio.drawHintArrow', { plane: workplane.toUpperCase() })
          : activeTool === 'callout'
            ? t('cadStudio.drawHintCallout')
            : t('cadStudio.gizmoHint');

  return (
    <div
      data-testid="cad-studio-window"
      className="flex flex-col bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
      style={{ height: compactCanvasMode ? '640px' : '660px' }}
    >
      {hiddenFileInput}

      {/* Top Precision CAD Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('cadStudio.openBtn')}
          </button>
          <button
            type="button"
            onClick={() => setVaultModalOpen(true)}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('cadStudio.vaultBtn')}
          </button>

          {/* 3-Mode Viewport Switch */}
          <div className="inline-flex border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900">
            {(
              [
                { id: '3d', label: t('cadStudio.view3d') },
                { id: 'sketch', label: t('cadStudio.viewSketch') },
                { id: 'drawing', label: t('cadStudio.viewDrawing') },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`cad-view-${m.id}`}
                onClick={() => setViewMode(m.id)}
                className={`px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  viewMode === m.id
                    ? 'bg-slate-900 text-white dark:bg-cyan-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {viewMode === '3d' && (
            <>
              <select
                aria-label={t('cadStudio.shadingAria')}
                data-testid="cad-shading-select"
                value={shadingMode}
                onChange={(e) => setShadingMode(e.target.value as ShadingMode)}
                className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="solid_edges">{t('cadStudio.shadingSolidEdges')}</option>
                <option value="toon">{t('cadStudio.shadingToon')}</option>
                <option value="solid">{t('cadStudio.shadingSolid')}</option>
                <option value="wireframe">{t('cadStudio.shadingWireframe')}</option>
                <option value="xray">{t('cadStudio.shadingXray')}</option>
              </select>

              <button
                type="button"
                data-testid="cad-measure-toggle"
                onClick={() => {
                  setActiveTool((cur) => (cur === 'measure' ? 'select' : 'measure'));
                  setMeasurePts([]);
                }}
                className={`border px-2 py-0.5 text-[11px] font-medium ${
                  activeTool === 'measure'
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {t('cadStudio.measureBtn')}
              </button>

              <select
                aria-label={t('cadStudio.snapLabel')}
                value={gridSnapMm}
                onChange={(e) => setGridSnapMm(parseFloat(e.target.value))}
                className="hidden border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-slate-700 sm:inline-block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value={0.5}>{t('cadStudio.snapLabel')} 0.5mm</option>
                <option value={1}>{t('cadStudio.snapLabel')} 1mm</option>
                <option value={5}>{t('cadStudio.snapLabel')} 5mm</option>
              </select>
            </>
          )}
        </div>

        {/* Right Toolbar Actions */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="cad-undo-btn"
            disabled={past.length === 0}
            onClick={handleUndo}
            title="Undo (Ctrl+Z)"
            className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ↶
          </button>
          <button
            type="button"
            data-testid="cad-redo-btn"
            disabled={future.length === 0}
            onClick={handleRedo}
            title="Redo (Ctrl+Y)"
            className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ↷
          </button>

          <button
            type="button"
            data-testid="cad-publish-illus-btn"
            onClick={handlePublishIllustration}
            className="border border-amber-600 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-500 dark:bg-amber-950/60 dark:text-amber-200"
          >
            {t('cadStudio.publishIllusBtn')}
          </button>

          <button
            type="button"
            data-testid="cad-publish-asset-btn"
            onClick={handlePublishDrawing}
            className="hidden border border-blue-600 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 xl:inline-block dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200"
          >
            {t('cadStudio.publishDrawingBtn')}
          </button>

          <button
            type="button"
            data-testid="cad-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            💾 {t('fileManager.saveBtn')}
          </button>

          <button
            type="button"
            data-testid="cad-save-vault-btn"
            onClick={handleSaveToVault}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('cadStudio.saveVaultBtn')}
          </button>

          {/* Export Dropdown */}
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              data-testid="cad-export-dropdown"
              onClick={() => setExportOpen((o) => !o)}
              className="bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500"
            >
              {t('cadStudio.exportBtn')} ▾
            </button>
            {exportOpen && (
              <div
                data-testid="cad-export-menu"
                className="absolute right-0 z-40 mt-1 w-60 border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900"
              >
                <button
                  type="button"
                  data-testid="cad-export-stl-btn"
                  onClick={handleExportStl}
                  className="block w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {t('cadStudio.exportStl')}
                </button>
                <button
                  type="button"
                  data-testid="cad-export-nc-btn"
                  onClick={handleExportGcode}
                  className="block w-full px-3 py-1.5 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                >
                  {t('cadStudio.exportGcode')}
                </button>
                <button
                  type="button"
                  data-testid="cad-export-obj-btn"
                  onClick={handleExportObj}
                  className="block w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {t('cadStudio.exportObj')}
                </button>
                <button
                  type="button"
                  data-testid="cad-export-dxf-btn"
                  onClick={handleExportDxf}
                  className="block w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {t('cadStudio.exportDxf')}
                </button>
                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                <button
                  type="button"
                  data-testid="cad-export-illus-svg-btn"
                  onClick={handleExportIllustrationSvg}
                  className="block w-full px-3 py-1.5 text-left text-xs font-semibold text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
                >
                  {t('cadStudio.exportIllusSvg')}
                </button>
                <button
                  type="button"
                  data-testid="cad-export-svg-btn"
                  onClick={handleExportDrawingSvg}
                  className="block w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {t('cadStudio.exportSvg')}
                </button>
                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                <button
                  type="button"
                  data-testid="cad-export-lfcad-btn"
                  onClick={handleExportProject}
                  className="block w-full px-3 py-1.5 text-left text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:text-cyan-300 dark:hover:bg-cyan-950/40"
                >
                  {t('cadStudio.exportProject')}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="cad-tree-toggle"
            onClick={() => setFeatureTreeOpen((v) => !v)}
            className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10.5px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            {featureTreeOpen ? '◧' : '◫'}
          </button>
          <button
            type="button"
            data-testid="cad-inspector-toggle"
            onClick={() => setInspectorOpen((v) => !v)}
            className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10.5px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            {inspectorOpen ? '◨' : '◫'}
          </button>
        </div>
      </div>

      {/* Main 3-Pane CAD Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Feature Tree + Primitives + OpenSCAD Script Drawer */}
        {featureTreeOpen && (
          <aside
            data-testid="cad-feature-tree"
            className="flex w-52 shrink-0 flex-col border-r border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/70"
          >
            <div className="border-b border-slate-200 p-2 dark:border-slate-800">
              <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {t('cadStudio.addPrimitiveTitle')}
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { kind: 'box', label: t('cadStudio.primBox'), tone: 'default' },
                    { kind: 'chamfer_box', label: t('cadStudio.primChamferBox'), tone: 'default' },
                    { kind: 'cylinder', label: t('cadStudio.primCylinder'), tone: 'default' },
                    { kind: 'tube', label: t('cadStudio.primTube'), tone: 'default' },
                    { kind: 'cone', label: t('cadStudio.primCone'), tone: 'default' },
                    { kind: 'hex_prism', label: t('cadStudio.primHex'), tone: 'default' },
                    { kind: 'bolt_hole', label: t('cadStudio.primBoltHole'), tone: 'cut' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.kind}
                    type="button"
                    data-testid={`cad-add-${p.kind}`}
                    onClick={() => addPrimitiveFeature(p.kind)}
                    className={`border px-1.5 py-1 text-[10px] font-medium ${
                      p.tone === 'cut'
                        ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-blue-500 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    + {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="cad-add-sketch"
                  onClick={() => setViewMode('sketch')}
                  className="border border-indigo-300 bg-indigo-50 px-1.5 py-1 text-[10px] font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200"
                >
                  + {t('cadStudio.primSketch')}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between border-b border-slate-200 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800">
              <span>{t('cadStudio.featureTreeTitle')}</span>
              <span className="font-mono">{doc.features.length}</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {doc.features.map((feat) => {
                const isActive = feat.id === activeFeature?.id;
                const op = feat.booleanOp ?? 'solid';
                return (
                  <div
                    key={feat.id}
                    data-testid={`cad-feature-row-${feat.id}`}
                    onClick={() => setDoc((d) => (d ? { ...d, activeFeatureId: feat.id } : d))}
                    className={`cursor-pointer px-2 py-1.5 text-xs ${
                      isActive
                        ? 'bg-blue-50 text-blue-950 dark:bg-cyan-950/60 dark:text-cyan-100'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 border border-slate-400"
                          style={{ backgroundColor: op === 'cut' ? '#ef4444' : feat.color }}
                        />
                        <span className="truncate font-medium">{feat.name}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          title={t('cadStudio.toggleVis')}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFeatureVisibility(feat.id);
                          }}
                          className="px-0.5 text-[10px] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        >
                          {feat.visible ? '◉' : '○'}
                        </button>
                        <button
                          type="button"
                          title={t('cadStudio.duplicateFeature')}
                          onClick={(e) => {
                            e.stopPropagation();
                            duplicateFeature(feat);
                          }}
                          className="px-0.5 text-[10px] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        >
                          ⧉
                        </button>
                        {doc.features.length > 1 && (
                          <button
                            type="button"
                            title={t('cadStudio.deleteFeature')}
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteFeature(feat.id);
                            }}
                            className="px-0.5 text-[10px] text-rose-500 hover:text-rose-700"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span className="truncate font-mono text-[9.5px] uppercase text-slate-500">
                        {feat.kind === 'lab_fixture' ? feat.params.fixturePreset : feat.kind}
                      </span>
                      <button
                        type="button"
                        data-testid={`cad-bool-toggle-${feat.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFeatureBoolean(feat.id);
                        }}
                        className={`px-1.5 py-0.2 font-mono text-[9px] font-bold uppercase ${
                          op === 'cut'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                            : op === 'intersect'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {op === 'cut'
                          ? t('cadStudio.boolBadgeCut')
                          : op === 'intersect'
                            ? t('cadStudio.boolBadgeIntersect')
                            : t('cadStudio.boolBadgeSolid')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer: Collapsible OpenSCAD-style Parametric Script Drawer */}
            <div className="border-t border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                data-testid="cad-script-toggle"
                onClick={() => setScriptDrawerOpen((o) => !o)}
                className="flex w-full items-center justify-between border border-slate-300 bg-slate-50 px-2 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <span>&gt;_ {t('cadStudio.scriptBtn')}</span>
                <span>{scriptDrawerOpen ? '▾' : '▸'}</span>
              </button>
              {scriptDrawerOpen && (
                <div className="mt-1.5 flex flex-col gap-1.5">
                  <textarea
                    data-testid="cad-script-input"
                    rows={4}
                    value={scriptText}
                    onChange={(e) => setScriptText(e.target.value)}
                    placeholder={t('cadStudio.scriptPlaceholder')}
                    className="w-full resize-none border border-slate-300 bg-slate-950 p-1.5 font-mono text-[10px] leading-relaxed text-emerald-300 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    data-testid="cad-script-run-btn"
                    onClick={handleRunMiniScript}
                    className="w-full bg-slate-900 py-1 text-[10.5px] font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600"
                  >
                    {t('cadStudio.scriptRunBtn')}
                  </button>
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Center 3-Mode Viewport */}
        <div
          ref={viewportHostRef}
          className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-slate-100 dark:bg-slate-950"
        >
          {statusMessage && (
            <div
              data-testid="cad-status-toast"
              className={`pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 whitespace-nowrap border border-emerald-400 bg-emerald-50/95 px-3 py-1 text-[11px] font-semibold text-emerald-900 shadow-md backdrop-blur-[2px] dark:border-emerald-700 dark:bg-emerald-950/95 dark:text-emerald-200 ${
                isDrawTool ? 'bottom-20' : 'bottom-9'
              }`}
            >
              {statusMessage}
            </div>
          )}

          {viewMode === '3d' && (
            <div className="relative h-full w-full">
              <canvas
                ref={canvasRef}
                data-testid="cad-3d-canvas"
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                onWheel={handleCanvasWheel}
                onContextMenu={(e) => e.preventDefault()}
                className={`block h-full w-full ${
                  activeTool === 'select'
                    ? 'cursor-grab active:cursor-grabbing'
                    : 'cursor-crosshair'
                }`}
              />

              {/* Left Floating Vertical 3D Tool Rail (V / M / P / A / T) — cleanly anchored top-left */}
              <div
                data-testid="cad-3d-tool-rail"
                className="absolute top-2 left-2 z-20 flex flex-col gap-1 border border-slate-300 bg-white/95 p-1 shadow-sm backdrop-blur-[2px] dark:border-slate-700 dark:bg-slate-900/95"
              >
                {(
                  [
                    { id: 'select', glyph: '✥', keyLabel: 'V', title: t('cadStudio.toolSelect') },
                    { id: 'measure', glyph: '📏', keyLabel: 'M', title: t('cadStudio.toolMeasure') },
                    { id: 'freehand', glyph: '✎', keyLabel: 'P', title: t('cadStudio.toolFreehand') },
                    { id: 'arrow', glyph: '➜', keyLabel: 'A', title: t('cadStudio.toolArrow') },
                    { id: 'callout', glyph: 'T', keyLabel: 'T', title: t('cadStudio.toolCallout') },
                  ] as const
                ).map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    data-testid={`cad-tool-${tool.id}`}
                    title={tool.title}
                    aria-label={tool.title}
                    onClick={() => {
                      setActiveTool(tool.id);
                      if (tool.id === 'measure') setMeasurePts([]);
                    }}
                    className={`relative flex h-8 w-8 items-center justify-center border text-xs font-bold transition-colors ${
                      activeTool === tool.id
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <span>{tool.glyph}</span>
                    <span className="absolute right-0.5 bottom-0 font-mono text-[7.5px] opacity-75">
                      {tool.keyLabel}
                    </span>
                  </button>
                ))}
              </div>

              {/* Floating 3D Hand-Drawing Strip (Bottom-Center, zero HUD/ViewCube collision!) */}
              {isDrawTool && (
                <div
                  data-testid="cad-3d-draw-strip"
                  className="absolute bottom-8 left-1/2 z-20 flex max-w-[92%] -translate-x-1/2 items-center gap-1.5 border border-slate-300 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-md backdrop-blur-[2px] dark:border-slate-700 dark:bg-slate-900/95"
                >
                  <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-500">
                    {t('cadStudio.workplaneLabel')}
                  </span>
                  <select
                    data-testid="cad-workplane-select"
                    value={workplane}
                    onChange={(e) => setWorkplane(e.target.value as Workplane)}
                    className="border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10.5px] dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="view">View</option>
                    <option value="xy">XY (Top)</option>
                    <option value="xz">XZ (Front)</option>
                    <option value="yz">YZ (Side)</option>
                  </select>

                  <div className="flex shrink-0 items-center gap-1">
                    {DRAW_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Color ${hex}`}
                        onClick={() => setDrawColor(hex)}
                        className={`h-4 w-4 border ${
                          drawColor === hex ? 'scale-110 border-slate-900 ring-1 ring-slate-900' : 'border-slate-300'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>

                  {activeTool !== 'callout' && (
                    <label className="flex shrink-0 items-center gap-1 text-[10.5px] text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={drawDashed}
                        onChange={(e) => setDrawDashed(e.target.checked)}
                      />
                      <span>{t('cadStudio.dashedStroke')}</span>
                    </label>
                  )}

                  {(activeTool === 'callout' || activeTool === 'arrow') && (
                    <input
                      type="text"
                      data-testid="cad-callout-text-input"
                      value={calloutText}
                      onChange={(e) => setCalloutText(e.target.value)}
                      placeholder={t('cadStudio.calloutTextPlaceholder')}
                      className="w-36 border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                  )}
                </div>
              )}

              {/* Compact Top-Left Part HUD (shifted right of tool rail — zero overlap!) */}
              <div className="pointer-events-none absolute top-2 left-[52px] max-w-[270px] flex flex-col gap-0.5 border border-slate-200/80 bg-white/90 px-2.5 py-1 font-mono text-[10px] text-slate-700 shadow-xs backdrop-blur-[2px] dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200">
                <div className="truncate font-sans text-[11.5px] font-bold text-slate-900 dark:text-white">
                  {doc.title}
                </div>
                {metrics && (
                  <div className="truncate">
                    {metrics.bbox.lengthMm.toFixed(1)} × {metrics.bbox.widthMm.toFixed(1)} ×{' '}
                    {metrics.bbox.heightMm.toFixed(1)} mm · {metrics.massGrams.toFixed(2)} g
                  </div>
                )}
                {(sectionEnabled || explodeFactor > 0 || showCncToolpath) && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold text-amber-700 dark:text-amber-400">
                    {sectionEnabled && (
                      <span>
                        SECTION {sectionAxis.toUpperCase()} @ {Math.round(sectionRatio * 100)}%
                      </span>
                    )}
                    {explodeFactor > 0 && (
                      <span className="text-blue-700 dark:text-cyan-400">
                        EXPLODE {Math.round(explodeFactor * 100)}%
                      </span>
                    )}
                    {showCncToolpath && <span className="text-emerald-700 dark:text-emerald-400">CNC CAM</span>}
                  </div>
                )}
              </div>

              {/* Interactive Top-Right ViewCube */}
              <div
                data-testid="cad-viewcube"
                className="absolute top-2 right-2 z-20 grid grid-cols-3 gap-0.5 border border-slate-300 bg-white/92 p-1 font-mono text-[9.5px] font-bold shadow-xs backdrop-blur-[2px] dark:border-slate-700 dark:bg-slate-900/92"
              >
                <button
                  type="button"
                  onClick={() => setStandardView('iso')}
                  className="bg-blue-600 px-1.5 py-0.5 text-white hover:bg-blue-700"
                  title="Isometric"
                >
                  ISO
                </button>
                <button
                  type="button"
                  onClick={() => setStandardView('top')}
                  className="bg-slate-100 px-1.5 py-0.5 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  title="Top"
                >
                  T
                </button>
                <button
                  type="button"
                  onClick={() => fitCameraToDoc(doc)}
                  className="bg-slate-100 px-1.5 py-0.5 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  title="Fit View (F)"
                >
                  FIT
                </button>
                <button
                  type="button"
                  onClick={() => setStandardView('left')}
                  className="bg-slate-100 px-1.5 py-0.5 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  title="Left"
                >
                  L
                </button>
                <button
                  type="button"
                  onClick={() => setStandardView('front')}
                  className="bg-slate-100 px-1.5 py-0.5 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  title="Front"
                >
                  F
                </button>
                <button
                  type="button"
                  onClick={() => setStandardView('right')}
                  className="bg-slate-100 px-1.5 py-0.5 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  title="Right"
                >
                  R
                </button>
              </div>

              <div className="pointer-events-none absolute right-2 bottom-2 bg-white/85 px-2 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-900/85 dark:text-slate-300">
                {activeHintText}
              </div>
            </div>
          )}

          {/* Enhanced 2D Sketch View (Rect / Circle / Slot / Polygon / Freehand -> Extrude or Revolve 360°) */}
          {viewMode === 'sketch' && (
            <div data-testid="cad-sketch-view" className="flex h-full flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'rect', label: t('cadStudio.sketchRect') },
                      { id: 'circle', label: t('cadStudio.sketchCircle') },
                      { id: 'slot', label: t('cadStudio.sketchSlot') },
                      { id: 'polygon', label: t('cadStudio.sketchPoly') },
                      { id: 'freehand', label: t('cadStudio.sketchFreehand') },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setSketchTool(st.id);
                        setDraftPoly([]);
                      }}
                      className={`border px-2 py-0.5 text-[11px] font-medium ${
                        sketchTool === st.id
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                  {sketchTool === 'polygon' && draftPoly.length >= 3 && (
                    <button
                      type="button"
                      onClick={finishDraftPolygon}
                      className="border border-emerald-600 bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                    >
                      {t('cadStudio.closePolyBtn')} ({draftPoly.length})
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="flex items-center gap-1 text-[11px]">
                    <span className="text-slate-500">{t('cadStudio.extrudeHeightLabel')}</span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      step={1}
                      value={doc.sketch2d.extrudeHeight}
                      onChange={(e) => {
                        const val = Math.max(1, parseFloat(e.target.value) || 8);
                        commitDoc((d) => ({ ...d, sketch2d: { ...d.sketch2d, extrudeHeight: val } }));
                      }}
                      className="w-14 border border-slate-300 bg-white px-1.5 py-0.5 text-right font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                  <button
                    type="button"
                    data-testid="cad-sketch-extrude-btn"
                    disabled={doc.sketch2d.shapes.length === 0}
                    onClick={handleExtrudeSketch}
                    className="bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    {t('cadStudio.extrude3dBtn')}
                  </button>
                  <button
                    type="button"
                    data-testid="cad-sketch-revolve-btn"
                    disabled={doc.sketch2d.shapes.length === 0}
                    onClick={handleRevolveSketch}
                    className="bg-teal-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-teal-700 disabled:opacity-40"
                  >
                    {t('cadStudio.revolve3dBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      commitDoc((d) => ({ ...d, sketch2d: { ...d.sketch2d, shapes: [] } }))
                    }
                    className="border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {t('cadStudio.clearSketchBtn')}
                  </button>
                </div>
              </div>

              <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-white p-3 dark:bg-slate-950">
                {sketchCursorMm && (
                  <div className="pointer-events-none absolute top-3 right-4 bg-slate-900/85 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
                    X {sketchCursorMm.x.toFixed(0)} mm · Y {sketchCursorMm.y.toFixed(0)} mm
                  </div>
                )}
                <svg
                  data-testid="cad-sketch-canvas"
                  viewBox="-60 -45 120 90"
                  onPointerDown={handleSketchPointerDown}
                  onPointerMove={handleSketchPointerMove}
                  onPointerUp={handleSketchPointerUp}
                  className="h-full max-h-[480px] w-full max-w-[660px] cursor-crosshair border border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
                >
                  {Array.from({ length: 13 }, (_, i) => -60 + i * 10).map((gx) => (
                    <line
                      key={`vx-${gx}`}
                      x1={gx}
                      y1={-45}
                      x2={gx}
                      y2={45}
                      stroke={gx === 0 ? '#475569' : '#cbd5e1'}
                      strokeWidth={gx === 0 ? 0.55 : 0.25}
                    />
                  ))}
                  {Array.from({ length: 10 }, (_, i) => -40 + i * 10).map((gy) => (
                    <line
                      key={`hy-${gy}`}
                      x1={-60}
                      y1={gy}
                      x2={60}
                      y2={gy}
                      stroke={gy === 0 ? '#475569' : '#cbd5e1'}
                      strokeWidth={gy === 0 ? 0.55 : 0.25}
                    />
                  ))}
                  {[-40, -20, 20, 40].map((tick) => (
                    <text key={`tx-${tick}`} x={tick} y={3.4} fontSize={2.5} fill="#64748b" textAnchor="middle">
                      {tick}
                    </text>
                  ))}
                  {[-30, -10, 10, 30].map((tick) => (
                    <text key={`ty-${tick}`} x={1.6} y={-tick + 0.9} fontSize={2.5} fill="#64748b">
                      {tick}
                    </text>
                  ))}
                  <text x={44} y={-1.8} fontSize={2.8} fontWeight="bold" fill="#dc2626">
                    +X (mm)
                  </text>
                  <text x={1.8} y={-41} fontSize={2.8} fontWeight="bold" fill="#16a34a">
                    +Y / Z
                  </text>

                  {doc.sketch2d.shapes.map((s) => {
                    if (s.kind === 'rect') {
                      return (
                        <rect
                          key={s.id}
                          x={s.x}
                          y={-(s.y + s.height)}
                          width={s.width}
                          height={s.height}
                          fill="rgba(14, 165, 233, 0.22)"
                          stroke="#0284c7"
                          strokeWidth={0.7}
                        />
                      );
                    }
                    if (s.kind === 'circle') {
                      return (
                        <circle
                          key={s.id}
                          cx={s.cx}
                          cy={-s.cy}
                          r={s.radius}
                          fill="rgba(20, 184, 166, 0.22)"
                          stroke="#0d9488"
                          strokeWidth={0.7}
                        />
                      );
                    }
                    const pts = s.points.map((p) => `${p.x},${-p.y}`).join(' ');
                    return (
                      <polygon
                        key={s.id}
                        points={pts}
                        fill="rgba(99, 102, 241, 0.22)"
                        stroke="#4f46e5"
                        strokeWidth={0.7}
                      />
                    );
                  })}

                  {draftPoly.length > 0 && (
                    <polyline
                      points={draftPoly.map((p) => `${p.x},${-p.y}`).join(' ')}
                      fill="none"
                      stroke="#ea580c"
                      strokeWidth={0.75}
                      strokeDasharray="1.5 1"
                    />
                  )}
                </svg>
              </div>
            </div>
          )}

          {/* 3-View Orthographic Drawing Sheet */}
          {viewMode === 'drawing' && (
            <div
              data-testid="cad-drawing-view"
              className="flex h-full flex-col overflow-hidden bg-slate-200/70 p-3 dark:bg-slate-950"
            >
              <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  {t('cadStudio.drawingSheetLabel')}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="cad-drawing-publish-btn"
                    onClick={handlePublishDrawing}
                    className="whitespace-nowrap bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                  >
                    {t('cadStudio.publishDrawingBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportDrawingSvg}
                    className="whitespace-nowrap border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {t('cadStudio.exportSvg')}
                  </button>
                </div>
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-white p-2 shadow-sm dark:bg-slate-900">
                {drawingDataUrl && (
                  <img
                    data-testid="cad-drawing-img"
                    src={drawingDataUrl}
                    alt={`${doc.title} 3-View Orthographic Drawing`}
                    className="max-h-full max-w-full object-contain"
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right 3-Tab Inspector */}
        {inspectorOpen && (
          <CadInspectorPanel
            doc={doc}
            activeFeature={activeFeature}
            metrics={metrics}
            dfmReport={dfmReport}
            cncResult={cncResult}
            inspectorTab={inspectorTab}
            onTabChange={setInspectorTab}
            onUpdateFeature={updateActiveFeature}
            onUpdateParam={updateActiveParam}
            onUpdateDocument={commitDoc}
            moldOptions={moldOptions}
            onChangeMoldOptions={setMoldOptions}
            onGenerateTwoPartMold={handleGenerateTwoPartMold}
            explodeFactor={explodeFactor}
            onChangeExplodeFactor={setExplodeFactor}
            layerHeightMm={layerHeightMm}
            infillPct={infillPct}
            onChangeLayerHeight={setLayerHeightMm}
            onChangeInfillPct={setInfillPct}
            cncParams={cncParams}
            onChangeCncParams={setCncParams}
            showCncToolpath={showCncToolpath}
            onToggleCncToolpath={() => setShowCncToolpath((v) => !v)}
            onExportGcode={handleExportGcode}
            sectionEnabled={sectionEnabled}
            sectionAxis={sectionAxis}
            sectionRatio={sectionRatio}
            onToggleSection={() => setSectionEnabled((v) => !v)}
            onChangeSectionAxis={setSectionAxis}
            onChangeSectionRatio={setSectionRatio}
            onDeleteAnnotation={(id) =>
              commitDoc((d) => ({
                ...d,
                annotations3d: (d.annotations3d ?? []).filter((a) => a.id !== id),
              }))
            }
            onUpdateAnnotationText={(id, text) =>
              commitDoc((d) => ({
                ...d,
                annotations3d: (d.annotations3d ?? []).map((a) => (a.id === id ? { ...a, text } : a)),
              }))
            }
            onClearAnnotations={() => commitDoc((d) => ({ ...d, annotations3d: [] }))}
          />
        )}
      </div>

      <WorkspaceFilePickerModal
        open={vaultModalOpen}
        title={t('cadStudio.vaultPickerTitle')}
        acceptKinds={['cad']}
        acceptAttr=".stl,.obj,.dxf,.json,.lfcad.json"
        multiple={false}
        sampleOptions={[
          { id: 'cnc_mold_block', label: t('cadStudio.sampleMoldBlock'), testId: 'vault-sample-cad-mold' },
          { id: 'schematic_battery_cell', label: t('cadStudio.sampleSchematicCell'), testId: 'vault-sample-cad-schematic' },
          { id: 'cr2032_fixture', label: t('cadStudio.sampleCr2032'), testId: 'vault-sample-cad-cr2032' },
          { id: 'ec_cell_assembly', label: t('cadStudio.sampleEcCell'), testId: 'vault-sample-cad-ec' },
        ]}
        onClose={() => setVaultModalOpen(false)}
        onSelectFiles={(files) => {
          if (files[0]) loadVaultCadFile(files[0]);
        }}
        onSelectSample={(id) => {
          loadNewDocument(
            createSampleCadProject(id as CadSamplePresetId),
            '3d',
            id === 'schematic_battery_cell' ? 'toon' : 'solid_edges'
          );
        }}
      />

      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`${sanitizeFileSlug(doc?.title || 'cad_assembly')}.lfcad.json`}
        extension=".lfcad.json"
        defaultFolderPath="/專業設計與影音"
        studioToolId="cad_studio"
        mimeType="application/json"
        defaultTags={['CAD', 'Parametric3D']}
        getPayload={() => ({
          content: doc ? serializeCadProject(doc) : '{}',
          thumbnailUrl: drawingSvg
            ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawingSvg)}`
            : undefined,
        })}
        onSaved={(saved) => {
          setSaveToast(
            t('fileManager.savedSuccess', {
              name: saved.name,
              folder: saved.folderPath ?? '/專業設計與影音',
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
