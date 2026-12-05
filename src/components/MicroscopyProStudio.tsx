// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v10.1 — Microscopy Pro Workstation (Real-Data-First SEM / TEM / HRTEM / SAED Studio)
 * Features:
 *  - Real-Data-First clean empty dropzone (no fake SEM auto-loaded on open; samples in secondary menu)
 *  - Pure-TS real 8/16-bit TIFF (Uncompressed / PackBits / Deflate) & Gatan DM3/DM4 2D pixel decoders
 *  - Aspect-ratio-preserving image loading (up to 1280px) with exact nm/px calibration conservation
 *  - Full-resolution Studio Smart Project TIFF round-trip (raw pixels + annotations + calibration)
 *  - Multi-file Session Filmstrip with Alt+← / Alt+→ switching & paired .txt metadata sidecars
 *  - Two-Point Manual Set Scale tool (Å / nm / µm / mm / 1/nm) with live recalibration
 *  - Real Pixel Particle Segmentation (Otsu + manual offset + polarity invert + 4-connected components)
 *  - Real Batch Standardization across loaded session files with per-file PNG & summary CSV export
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdaptiveScaleBarSpec,
  DEFAULT_MICROSCOPY_ENHANCEMENT,
  FftPeakInfo,
  MicroscopyAnnotation,
  MicroscopyAnnotationTool,
  MicroscopyCalibration,
  MicroscopyEnhancementParams,
  MicroscopyLutId,
  MicroscopySamplePresetId,
  ParticleDetectionResult,
  Point2D,
  ScaleBarCorner,
  applyMicroscopyEnhancement,
  compute2dFftPowerSpectrum,
  computeAdaptiveScaleBar,
  computeMeasureValue,
  computeMeasurementStats,
  computeParallelDistance,
  computeRescaledCalibration,
  computeThreePointAngle,
  decodeDm3Dm4Image,
  decodeRasterTiff,
  decodeStudioProjectTiff,
  detectParticlesFromGrayscale,
  encodeStudioProjectTiff,
  fitImageDimensions,
  parseMicroscopyMetadata,
  synthesizeSampleMicrograph,
} from '../engines/microscopyProEngine';
import {
  GraphDispatchPayload,
  buildHistogramFromParticleSizes,
} from '../engines/graphStudioEngine';
import { WorkbookImportPayload } from '../engines/pipelineRegistryEngine';
import { publishLabAsset } from '../engines/labAssetBus';
import {
  LabVaultFile,
  getVaultFile,
  importBrowserFilesToVault,
  registerVaultFiles,
  updateVaultFileMeta,
} from '../engines/labFileVault';
import { WorkspaceFilePickerModal, SampleDatasetOption } from './WorkspaceFilePickerModal';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';
import { useI18n } from '../i18n/I18nContext';

export interface MicroscopyProStudioProps {
  compactCanvasMode?: boolean;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
  onOpenInWorkbook?: (payload: WorkbookImportPayload) => void;
  onPlotInGraphStudio?: (payload: GraphDispatchPayload) => void;
}

interface MicroscopySessionItem {
  id: string;
  vaultFileId?: string;
  fileName: string;
  isSample: boolean;
  origWidth: number;
  origHeight: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  thumbnailUrl: string;
  pairedTxtName?: string;
  calibration: MicroscopyCalibration;
  enhancement: MicroscopyEnhancementParams;
  annotations: MicroscopyAnnotation[];
  scaleBarCorner: ScaleBarCorner;
  undoStack: MicroscopyAnnotation[][];
  redoStack: MicroscopyAnnotation[][];
}

interface BatchOutputItem {
  sessionId: string;
  fileName: string;
  dimensions: string;
  calibrationLabel: string;
  scaleBarLabel: string;
  dataUrl: string;
}

type SetScaleUnit = 'A' | 'nm' | 'um' | 'mm' | 'inv_nm';

const SAMPLE_W = 640;
const SAMPLE_H = 420;
const HISTORY_LIMIT = 40;
const MAX_WORK_EDGE = 1280;

const TOOL_COLORS: Record<Exclude<MicroscopyAnnotationTool, 'select' | 'calibrate'>, string> = {
  measure: '#38bdf8',
  parallel: '#34d399',
  angle: '#fb923c',
  circle: '#22d3ee',
  eds: '#facc15',
  inset: '#60a5fa',
  arrow: '#f43f5e',
  text: '#f8fafc',
};

function snapOrthogonal(anchor: Point2D, cursor: Point2D, shiftKey: boolean): Point2D {
  if (!shiftKey) return cursor;
  const dx = cursor.x - anchor.x;
  const dy = cursor.y - anchor.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return cursor;
  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: Math.round(anchor.x + Math.cos(snapped) * dist),
    y: Math.round(anchor.y + Math.sin(snapped) * dist),
  };
}

function drawTextWithHalo(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  fontSize = 11,
  align: CanvasTextAlign = 'left'
) {
  ctx.save();
  ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.88)';
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function hitTestAnnotation(ann: MicroscopyAnnotation, pt: Point2D): { hit: boolean; handleIdx: number } {
  for (let i = 0; i < ann.points.length; i++) {
    if (Math.hypot(pt.x - ann.points[i].x, pt.y - ann.points[i].y) <= 10) {
      return { hit: true, handleIdx: i };
    }
  }
  if (ann.kind === 'measure' || ann.kind === 'arrow') {
    if (ann.points.length < 2) return { hit: false, handleIdx: -1 };
    const [a, b] = ann.points;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1) return { hit: false, handleIdx: -1 };
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
    return { hit: Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy)) <= 8, handleIdx: -1 };
  }
  if (ann.kind === 'parallel' && ann.points.length >= 3) {
    const [a, b, c] = ann.points;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
    const d1 = Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
    const offX = c.x - (a.x + (((c.x - a.x) * dx + (c.y - a.y) * dy) / lenSq) * dx);
    const offY = c.y - (a.y + (((c.x - a.x) * dx + (c.y - a.y) * dy) / lenSq) * dy);
    const d2 = Math.hypot(pt.x - (a.x + offX + t * dx), pt.y - (a.y + offY + t * dy));
    return { hit: Math.min(d1, d2) <= 9, handleIdx: -1 };
  }
  if (ann.kind === 'circle' && ann.points.length >= 2) {
    const [center, rim] = ann.points;
    const r = Math.hypot(rim.x - center.x, rim.y - center.y);
    const d = Math.hypot(pt.x - center.x, pt.y - center.y);
    return { hit: Math.abs(d - r) <= 10 || d <= 12, handleIdx: -1 };
  }
  if (ann.kind === 'eds' || ann.kind === 'text') {
    const p = ann.points[0];
    return { hit: Math.hypot(pt.x - p.x, pt.y - p.y) <= 18, handleIdx: -1 };
  }
  if (ann.kind === 'inset' && ann.points.length >= 3) {
    const [tl, br, box] = ann.points;
    const minX = Math.min(tl.x, br.x);
    const maxX = Math.max(tl.x, br.x);
    const minY = Math.min(tl.y, br.y);
    const maxY = Math.max(tl.y, br.y);
    const inRoi = pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
    const zoom = ann.zoomFactor ?? 2.5;
    const boxW = Math.min(200, Math.max(76, (maxX - minX) * zoom));
    const boxH = Math.min(160, Math.max(60, (maxY - minY) * zoom));
    const inBox = pt.x >= box.x && pt.x <= box.x + boxW && pt.y >= box.y && pt.y <= box.y + boxH;
    return { hit: inRoi || inBox, handleIdx: inBox && !inRoi ? 2 : -1 };
  }
  return { hit: false, handleIdx: -1 };
}

function buildThumbnailFromRgba(rgba: Uint8ClampedArray, width: number, height: number): string {
  try {
    const src = document.createElement('canvas');
    src.width = width;
    src.height = height;
    const sctx = src.getContext('2d');
    if (!sctx) return '';
    sctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);

    const { workWidth, workHeight } = fitImageDimensions(width, height, 96);
    const dst = document.createElement('canvas');
    dst.width = workWidth;
    dst.height = workHeight;
    const dctx = dst.getContext('2d');
    if (!dctx) return '';
    dctx.drawImage(src, 0, 0, workWidth, workHeight);
    return dst.toDataURL('image/png');
  } catch {
    return '';
  }
}

function rescaleRgbaBuffer(
  rgba: Uint8ClampedArray,
  origWidth: number,
  origHeight: number,
  maxEdge = MAX_WORK_EDGE
): { width: number; height: number; rgba: Uint8ClampedArray } {
  const { workWidth, workHeight } = fitImageDimensions(origWidth, origHeight, maxEdge);
  if (workWidth === origWidth && workHeight === origHeight) {
    return { width: origWidth, height: origHeight, rgba };
  }
  const src = document.createElement('canvas');
  src.width = origWidth;
  src.height = origHeight;
  const sctx = src.getContext('2d');
  if (!sctx) return { width: origWidth, height: origHeight, rgba };
  sctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), origWidth, origHeight), 0, 0);

  const dst = document.createElement('canvas');
  dst.width = workWidth;
  dst.height = workHeight;
  const dctx = dst.getContext('2d');
  if (!dctx) return { width: origWidth, height: origHeight, rgba };
  dctx.imageSmoothingEnabled = true;
  dctx.drawImage(src, 0, 0, workWidth, workHeight);
  return { width: workWidth, height: workHeight, rgba: dctx.getImageData(0, 0, workWidth, workHeight).data };
}

function decodeStandardRasterBytes(
  bytes: Uint8Array,
  mimeHint: string
): Promise<{ origWidth: number; origHeight: number; width: number; height: number; rgba: Uint8ClampedArray }> {
  return new Promise((resolve, reject) => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: mimeHint });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const origWidth = img.naturalWidth || img.width;
        const origHeight = img.naturalHeight || img.height;
        const { workWidth, workHeight } = fitImageDimensions(origWidth, origHeight, MAX_WORK_EDGE);
        const off = document.createElement('canvas');
        off.width = workWidth;
        off.height = workHeight;
        const octx = off.getContext('2d');
        if (!octx) {
          URL.revokeObjectURL(url);
          reject(new Error('2D canvas context unavailable'));
          return;
        }
        octx.imageSmoothingEnabled = true;
        // Exact aspect ratio preserved: ZERO black letterbox bars!
        octx.drawImage(img, 0, 0, workWidth, workHeight);
        const data = octx.getImageData(0, 0, workWidth, workHeight).data;
        URL.revokeObjectURL(url);
        resolve({ origWidth, origHeight, width: workWidth, height: workHeight, rgba: data });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Browser image decoder could not read this raster file.'));
    };
    img.src = url;
  });
}

function renderStandardizedToDataUrl(
  session: MicroscopySessionItem,
  enhancement: MicroscopyEnhancementParams,
  showScaleBar: boolean
): { dataUrl: string; scaleBarLabel: string; outWidth: number; outHeight: number } {
  const crop = enhancement.cropBottomBar
    ? Math.min(session.calibration.cropBottomPx, Math.floor(session.height * 0.25))
    : 0;
  const effH = Math.max(64, session.height - crop);
  const subRgba =
    effH < session.height ? session.rgba.subarray(0, session.width * effH * 4) : session.rgba;
  const enh = applyMicroscopyEnhancement(subRgba, session.width, effH, enhancement);
  const sb = computeAdaptiveScaleBar(enh.rgba, session.width, effH, session.calibration, session.scaleBarCorner);

  const canvas = document.createElement('canvas');
  canvas.width = session.width;
  canvas.height = effH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: '', scaleBarLabel: sb.label, outWidth: session.width, outHeight: effH };
  ctx.putImageData(new ImageData(new Uint8ClampedArray(enh.rgba), session.width, effH), 0, 0);

  if (showScaleBar) {
    const pad = 12;
    const boxW = Math.max(sb.barPx + 24, 96);
    const boxH = 34;
    const bx = sb.corner.includes('right') ? session.width - boxW - pad : pad;
    const by = sb.corner.includes('bottom') ? effH - boxH - pad : pad;
    ctx.fillStyle = sb.backdropColor;
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.fillStyle = sb.barColor;
    ctx.fillRect(bx + (boxW - sb.barPx) / 2, by + boxH - 10, sb.barPx, 3.5);
    ctx.font = '700 11px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = sb.textColor;
    ctx.fillText(sb.label, bx + boxW / 2, by + 12);
  }
  return {
    dataUrl: canvas.toDataURL('image/png'),
    scaleBarLabel: sb.label,
    outWidth: session.width,
    outHeight: effH,
  };
}

export const MicroscopyProStudio: React.FC<MicroscopyProStudioProps> = ({
  compactCanvasMode = false,
  incomingVaultFile = null,
  onOpenInWorkbook,
  onPlotInGraphStudio,
}) => {
  const { t } = useI18n();

  // Multi-file session management — Real-Data-First: starts cleanly empty!
  const [sessions, setSessions] = useState<MicroscopySessionItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  // Annotation / interaction state
  const [activeTool, setActiveTool] = useState<MicroscopyAnnotationTool>('select');
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [draftAnn, setDraftAnn] = useState<MicroscopyAnnotation | null>(null);
  const [pendingAnglePoints, setPendingAnglePoints] = useState<Point2D[]>([]);
  const [textDraftInput, setTextDraftInput] = useState<string>('SEI Layer');
  const [showScaleBar, setShowScaleBar] = useState<boolean>(true);

  // Two-Point Manual Set Scale tool state
  const [calDraftLine, setCalDraftLine] = useState<{ p1: Point2D; p2: Point2D } | null>(null);
  const [calPopoverOpen, setCalPopoverOpen] = useState<boolean>(false);
  const [calKnownValue, setCalKnownValue] = useState<string>('100');
  const [calKnownUnit, setCalKnownUnit] = useState<SetScaleUnit>('nm');

  // Real Pixel Particle Detection state
  const [particleOverlayEnabled, setParticleOverlayEnabled] = useState<boolean>(false);
  const [particleThreshOffset, setParticleThreshOffset] = useState<number>(0);
  const [particleInvertPolarity, setParticleInvertPolarity] = useState<boolean>(false);
  const [particleMinAreaPx, setParticleMinAreaPx] = useState<number>(28);

  // UI panels & modals
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(!compactCanvasMode);
  const [inspectorTab, setInspectorTab] = useState<'enhance' | 'stats'>('enhance');
  const [fftModalOpen, setFftModalOpen] = useState<boolean>(false);
  const [selectedFftPeak, setSelectedFftPeak] = useState<FftPeakInfo | null>(null);
  const [batchOpen, setBatchOpen] = useState<boolean>(false);
  const [batchOutputs, setBatchOutputs] = useState<BatchOutputItem[]>([]);
  const [samplesMenuOpen, setSamplesMenuOpen] = useState<boolean>(false);
  const [vaultPickerOpen, setVaultPickerOpen] = useState<boolean>(false);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  // Notices & warnings
  const [notice, setNotice] = useState<string | null>(null);
  const [decodeWarning, setDecodeWarning] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ x: number; y: number; readout: string } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const samplesMenuRef = useRef<HTMLDivElement | null>(null);
  const lastIncomingVaultNonceRef = useRef<number>(0);
  const dragStateRef = useRef<{
    mode: 'create' | 'move' | 'handle' | 'calibrate';
    annId?: string;
    handleIdx?: number;
    startPt: Point2D;
    originPoints?: Point2D[];
  } | null>(null);
  const publishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Close samples dropdown on outside click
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

  // Sync inspector visibility when switching to Tile 2-Up compact mode
  useEffect(() => {
    if (compactCanvasMode) {
      setInspectorOpen(false);
    }
  }, [compactCanvasMode]);

  // Active session field mutators
  const updateActiveSession = useCallback(
    (updater: (session: MicroscopySessionItem) => MicroscopySessionItem) => {
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionId ? updater(s) : s))
      );
    },
    [activeSessionId]
  );

  const setCalibration = useCallback(
    (updater: MicroscopyCalibration | ((c: MicroscopyCalibration) => MicroscopyCalibration)) => {
      updateActiveSession((s) => ({
        ...s,
        calibration: typeof updater === 'function' ? updater(s.calibration) : updater,
      }));
    },
    [updateActiveSession]
  );

  const setEnhancement = useCallback(
    (updater: MicroscopyEnhancementParams | ((e: MicroscopyEnhancementParams) => MicroscopyEnhancementParams)) => {
      updateActiveSession((s) => ({
        ...s,
        enhancement: typeof updater === 'function' ? updater(s.enhancement) : updater,
      }));
    },
    [updateActiveSession]
  );

  const setScaleBarCorner = useCallback(
    (corner: ScaleBarCorner) => {
      updateActiveSession((s) => ({ ...s, scaleBarCorner: corner }));
    },
    [updateActiveSession]
  );

  const commitAnnotations = useCallback(
    (updater: (prev: MicroscopyAnnotation[]) => MicroscopyAnnotation[]) => {
      updateActiveSession((s) => {
        const next = updater(s.annotations);
        return {
          ...s,
          annotations: next,
          undoStack: [...s.undoStack.slice(-(HISTORY_LIMIT - 1)), s.annotations],
          redoStack: [],
        };
      });
    },
    [updateActiveSession]
  );

  const setAnnotationsDirect = useCallback(
    (updater: (prev: MicroscopyAnnotation[]) => MicroscopyAnnotation[]) => {
      updateActiveSession((s) => ({ ...s, annotations: updater(s.annotations) }));
    },
    [updateActiveSession]
  );

  const handleUndo = useCallback(() => {
    updateActiveSession((s) => {
      if (s.undoStack.length === 0) return s;
      const previous = s.undoStack[s.undoStack.length - 1];
      return {
        ...s,
        annotations: previous,
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack.slice(-(HISTORY_LIMIT - 1)), s.annotations],
      };
    });
  }, [updateActiveSession]);

  const handleRedo = useCallback(() => {
    updateActiveSession((s) => {
      if (s.redoStack.length === 0) return s;
      const next = s.redoStack[s.redoStack.length - 1];
      return {
        ...s,
        annotations: next,
        redoStack: s.redoStack.slice(0, -1),
        undoStack: [...s.undoStack.slice(-(HISTORY_LIMIT - 1)), s.annotations],
      };
    });
  }, [updateActiveSession]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedAnnId) return;
    commitAnnotations((prev) => prev.filter((a) => a.id !== selectedAnnId));
    setSelectedAnnId(null);
  }, [commitAnnotations, selectedAnnId]);

  // Load built-in test sample explicitly into session filmstrip
  const loadSampleSession = useCallback(
    (presetId: MicroscopySamplePresetId): MicroscopySessionItem => {
      const next = synthesizeSampleMicrograph(presetId, SAMPLE_W, SAMPLE_H);
      const thumb = buildThumbnailFromRgba(next.rgba, next.width, next.height);
      const item: MicroscopySessionItem = {
        id: `sample-${presetId}-${Date.now().toString(36)}`,
        fileName: next.calibration.sampleName ?? `${presetId}.tif`,
        isSample: true,
        origWidth: next.width,
        origHeight: next.height,
        width: next.width,
        height: next.height,
        rgba: next.rgba,
        thumbnailUrl: thumb,
        calibration: next.calibration,
        enhancement: { ...DEFAULT_MICROSCOPY_ENHANCEMENT },
        annotations: next.initialAnnotations,
        scaleBarCorner: 'bottom-right',
        undoStack: [],
        redoStack: [],
      };
      setSessions((prev) => [...prev, item]);
      setActiveSessionId(item.id);
      setSelectedAnnId(null);
      setPendingAnglePoints([]);
      setDraftAnn(null);
      setCalDraftLine(null);
      setCalPopoverOpen(false);
      setSelectedFftPeak(null);
      setDecodeWarning(null);
      setSamplesMenuOpen(false);
      setNotice(
        t('microscopyPro.sampleLoadedNotice', {
          instrument: next.calibration.instrument,
          mode:
            next.calibration.spaceMode === 'reciprocal'
              ? `${next.calibration.invNmPerPx} 1/nm/px`
              : `${next.calibration.nmPerPx} nm/px`,
        })
      );
      return item;
    },
    [t]
  );

  // Real-Data-First multi-format file loader (from LabVaultFile[])
  const loadVaultFilesIntoSessions = useCallback(
    async (vaultFiles: LabVaultFile[]) => {
      if (vaultFiles.length === 0) return;
      setDecodeWarning(null);

      // 1. Collect any standalone .txt metadata files in this batch
      const txtFiles = vaultFiles.filter((f) => f.ext === 'txt' || f.kind === 'metadata');
      const imgFiles = vaultFiles.filter((f) => f.kind === 'microscopy');

      // If ONLY a .txt metadata sidecar was dropped, apply calibration directly to active session
      if (imgFiles.length === 0 && txtFiles.length > 0 && activeSession) {
        const tf = txtFiles[0];
        const parsedCal = parseMicroscopyMetadata({
          fileName: tf.name,
          textContent: tf.textContent,
          binaryBytes: tf.bytes,
        });
        const rescaledCal = computeRescaledCalibration(
          activeSession.origWidth,
          activeSession.width,
          parsedCal
        );
        updateActiveSession((s) => ({
          ...s,
          pairedTxtName: tf.name,
          calibration: { ...rescaledCal, sampleName: s.fileName },
        }));
        setNotice(
          t('microscopyPro.metadataParsedNotice', {
            vendor: rescaledCal.vendor,
            cal:
              rescaledCal.spaceMode === 'reciprocal'
                ? `${rescaledCal.invNmPerPx} 1/nm/px`
                : `${rescaledCal.nmPerPx} nm/px`,
          })
        );
        return;
      }

      const newlyLoaded: MicroscopySessionItem[] = [];
      const warnings: string[] = [];

      for (const vf of imgFiles) {
        const bytes = vf.bytes;
        if (!bytes || bytes.byteLength === 0) {
          warnings.push(`${vf.name}: Empty file payload.`);
          continue;
        }

        // Resolve paired same-basename .txt sidecar from LabFileVault (or current batch)
        const pairedMeta =
          (vf.pairedMetadataFileId ? getVaultFile(vf.pairedMetadataFileId) : undefined) ??
          txtFiles.find(
            (tf) =>
              tf.name.replace(/\.[^.]+$/, '').toLowerCase() ===
              vf.name.replace(/\.[^.]+$/, '').toLowerCase()
          );

        const pairedCal = pairedMeta
          ? parseMicroscopyMetadata({
              fileName: pairedMeta.name,
              textContent: pairedMeta.textContent,
              binaryBytes: pairedMeta.bytes,
            })
          : null;

        // A. TIFF / Studio Smart Project TIFF
        if (vf.ext === 'tif' || vf.ext === 'tiff') {
          const smart = decodeStudioProjectTiff(bytes);
          if (smart.project && smart.rawRgba && smart.width > 0 && smart.height > 0) {
            const fitted = rescaleRgbaBuffer(smart.rawRgba, smart.width, smart.height, MAX_WORK_EDGE);
            const rescaledCal = computeRescaledCalibration(
              smart.width,
              fitted.width,
              smart.project.calibration
            );
            const thumb = buildThumbnailFromRgba(fitted.rgba, fitted.width, fitted.height);
            updateVaultFileMeta(vf.id, {
              thumbnailUrl: thumb,
              metaSummary: `Project TIFF · ${smart.width}×${smart.height}`,
            });
            newlyLoaded.push({
              id: `sess-${vf.id}-${Date.now().toString(36)}`,
              vaultFileId: vf.id,
              fileName: vf.name,
              isSample: false,
              origWidth: smart.width,
              origHeight: smart.height,
              width: fitted.width,
              height: fitted.height,
              rgba: fitted.rgba,
              thumbnailUrl: thumb,
              pairedTxtName: pairedMeta?.name,
              calibration: rescaledCal,
              enhancement: smart.project.enhancement,
              annotations: smart.project.annotations,
              scaleBarCorner: smart.project.scaleBarCorner,
              undoStack: [],
              redoStack: [],
            });
            setNotice(
              t('microscopyPro.projectRestoredNotice', {
                count: smart.project.annotations.length,
                name: vf.name,
              })
            );
            continue;
          }

          // Standard / Vendor TIFF real pixel decode
          const raster = await decodeRasterTiff(bytes);
          const embeddedCal = parseMicroscopyMetadata({ fileName: vf.name, binaryBytes: bytes });
          const baseCal = pairedCal ?? embeddedCal;

          if (!raster.ok) {
            warnings.push(`${vf.name}: ${raster.reason}`);
            continue;
          }

          const fitted = rescaleRgbaBuffer(raster.rgba, raster.width, raster.height, MAX_WORK_EDGE);
          const rescaledCal = computeRescaledCalibration(raster.width, fitted.width, {
            ...baseCal,
            sampleName: vf.name,
          });
          const thumb = buildThumbnailFromRgba(fitted.rgba, fitted.width, fitted.height);
          updateVaultFileMeta(vf.id, {
            thumbnailUrl: thumb,
            metaSummary: `${rescaledCal.vendor} · ${raster.width}×${raster.height}`,
          });
          newlyLoaded.push({
            id: `sess-${vf.id}-${Date.now().toString(36)}`,
            vaultFileId: vf.id,
            fileName: vf.name,
            isSample: false,
            origWidth: raster.width,
            origHeight: raster.height,
            width: fitted.width,
            height: fitted.height,
            rgba: fitted.rgba,
            thumbnailUrl: thumb,
            pairedTxtName: pairedMeta?.name,
            calibration: rescaledCal,
            enhancement: { ...DEFAULT_MICROSCOPY_ENHANCEMENT },
            annotations: [],
            scaleBarCorner: 'bottom-right',
            undoStack: [],
            redoStack: [],
          });
          continue;
        }

        // B. Gatan DM3 / DM4 Real Binary Decoder (NEVER fakes an image on failure!)
        if (vf.ext === 'dm3' || vf.ext === 'dm4') {
          const dmCal = pairedCal ?? parseMicroscopyMetadata({ fileName: vf.name, binaryBytes: bytes });
          const dmRaster = decodeDm3Dm4Image(bytes, vf.name);
          if (!dmRaster.ok) {
            warnings.push(
              `${vf.name} (${dmCal.vendor}, ${
                dmCal.spaceMode === 'reciprocal'
                  ? `${dmCal.invNmPerPx} 1/nm/px`
                  : `${dmCal.nmPerPx} nm/px`
              }): ${dmRaster.reason}`
            );
            continue;
          }
          const fitted = rescaleRgbaBuffer(dmRaster.rgba, dmRaster.width, dmRaster.height, MAX_WORK_EDGE);
          const rescaledCal = computeRescaledCalibration(dmRaster.width, fitted.width, {
            ...dmCal,
            sampleName: vf.name,
          });
          const thumb = buildThumbnailFromRgba(fitted.rgba, fitted.width, fitted.height);
          updateVaultFileMeta(vf.id, {
            thumbnailUrl: thumb,
            metaSummary: `Gatan ${vf.ext.toUpperCase()} · ${dmRaster.width}×${dmRaster.height}`,
          });
          newlyLoaded.push({
            id: `sess-${vf.id}-${Date.now().toString(36)}`,
            vaultFileId: vf.id,
            fileName: vf.name,
            isSample: false,
            origWidth: dmRaster.width,
            origHeight: dmRaster.height,
            width: fitted.width,
            height: fitted.height,
            rgba: fitted.rgba,
            thumbnailUrl: thumb,
            pairedTxtName: pairedMeta?.name,
            calibration: rescaledCal,
            enhancement: { ...DEFAULT_MICROSCOPY_ENHANCEMENT },
            annotations: [],
            scaleBarCorner: 'bottom-right',
            undoStack: [],
            redoStack: [],
          });
          continue;
        }

        // C. Standard Raster Formats (PNG / JPG / BMP / WebP) — Exact Aspect Ratio Preserved
        try {
          const mimeMap: Record<string, string> = {
            png: 'image/png',
            jpg: 'image/jpeg',
            jpeg: 'image/jpeg',
            bmp: 'image/bmp',
            webp: 'image/webp',
          };
          const decoded = await decodeStandardRasterBytes(bytes, mimeMap[vf.ext] ?? 'image/png');
          const baseCal: MicroscopyCalibration = pairedCal ?? {
            vendor: 'Manual',
            instrument: vf.name,
            spaceMode: 'real',
            nmPerPx: 1.0,
            invNmPerPx: 0.04,
            acceleratingKv: 15,
            magnification: 10000,
            cropBottomPx: 0,
            sampleName: vf.name,
          };
          const rescaledCal = computeRescaledCalibration(decoded.origWidth, decoded.width, {
            ...baseCal,
            sampleName: vf.name,
          });
          const thumb = buildThumbnailFromRgba(decoded.rgba, decoded.width, decoded.height);
          updateVaultFileMeta(vf.id, {
            thumbnailUrl: thumb,
            metaSummary: `${decoded.origWidth}×${decoded.origHeight}`,
          });
          newlyLoaded.push({
            id: `sess-${vf.id}-${Date.now().toString(36)}`,
            vaultFileId: vf.id,
            fileName: vf.name,
            isSample: false,
            origWidth: decoded.origWidth,
            origHeight: decoded.origHeight,
            width: decoded.width,
            height: decoded.height,
            rgba: decoded.rgba,
            thumbnailUrl: thumb,
            pairedTxtName: pairedMeta?.name,
            calibration: rescaledCal,
            enhancement: { ...DEFAULT_MICROSCOPY_ENHANCEMENT },
            annotations: [],
            scaleBarCorner: 'bottom-right',
            undoStack: [],
            redoStack: [],
          });
        } catch (err) {
          warnings.push(`${vf.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      if (newlyLoaded.length > 0) {
        setSessions((prev) => [...prev, ...newlyLoaded]);
        const latest = newlyLoaded[newlyLoaded.length - 1];
        setActiveSessionId(latest.id);
        setSelectedAnnId(null);
        setPendingAnglePoints([]);
        setDraftAnn(null);
        setCalDraftLine(null);
        setCalPopoverOpen(false);
        setSelectedFftPeak(null);
        setNotice(
          t('microscopyPro.realFilesLoadedNotice', {
            count: newlyLoaded.length,
            name: latest.fileName,
            cal:
              latest.calibration.spaceMode === 'reciprocal'
                ? `${latest.calibration.invNmPerPx} 1/nm/px`
                : `${latest.calibration.nmPerPx} nm/px`,
          })
        );
      }

      if (warnings.length > 0) {
        setDecodeWarning(warnings.join(' | '));
      }
    },
    [activeSession, t, updateActiveSession]
  );

  // Browser FileList upload handler (registers in global LabFileVault first so sidecars auto-pair!)
  const handleBrowserFilesUpload = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || files.length === 0) return;
      const registered = await importBrowserFilesToVault(files, 'local-upload');
      await loadVaultFilesIntoSessions(registered);
    },
    [loadVaultFilesIntoSessions]
  );

  // Consume real file clicked in Project Explorer
  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastIncomingVaultNonceRef.current) return;
    lastIncomingVaultNonceRef.current = incomingVaultFile.nonce;
    void loadVaultFilesIntoSessions([incomingVaultFile.file]);
  }, [incomingVaultFile, loadVaultFilesIntoSessions]);

  // Ctrl+V Clipboard Image Paste Support
  const handleContainerPaste = useCallback(
    async (e: React.ClipboardEvent<HTMLDivElement>) => {
      const items = Array.from(e.clipboardData?.items ?? []);
      const imgItem = items.find((it) => it.type.startsWith('image/'));
      if (!imgItem) return;
      const blob = imgItem.getAsFile();
      if (!blob) return;
      e.preventDefault();
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const ext = blob.type.includes('jpeg') ? 'jpg' : 'png';
      const name = `Clipboard_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${ext}`;
      const registered = registerVaultFiles([{ name, bytes, source: 'clipboard' }]);
      await loadVaultFilesIntoSessions(registered);
    },
    [loadVaultFilesIntoSessions]
  );

  // Derived active frame metrics
  const calibration = activeSession?.calibration ?? {
    vendor: 'Manual' as const,
    instrument: 'No file loaded',
    spaceMode: 'real' as const,
    nmPerPx: 1.0,
    invNmPerPx: 0.04,
    acceleratingKv: 15,
    magnification: 10000,
    cropBottomPx: 0,
  };
  const enhancement = activeSession?.enhancement ?? DEFAULT_MICROSCOPY_ENHANCEMENT;
  const annotations = activeSession?.annotations ?? [];
  const scaleBarCorner = activeSession?.scaleBarCorner ?? 'bottom-right';
  const undoStack = activeSession?.undoStack ?? [];
  const redoStack = activeSession?.redoStack ?? [];

  const effectiveHeight = useMemo(() => {
    if (!activeSession) return SAMPLE_H;
    const crop = enhancement.cropBottomBar
      ? Math.min(calibration.cropBottomPx, Math.floor(activeSession.height * 0.25))
      : 0;
    return Math.max(64, activeSession.height - crop);
  }, [activeSession, enhancement.cropBottomBar, calibration.cropBottomPx]);

  const enhancedFrame = useMemo(() => {
    if (!activeSession) return null;
    const subRgba =
      effectiveHeight < activeSession.height
        ? activeSession.rgba.subarray(0, activeSession.width * effectiveHeight * 4)
        : activeSession.rgba;
    return applyMicroscopyEnhancement(subRgba, activeSession.width, effectiveHeight, enhancement);
  }, [activeSession, effectiveHeight, enhancement]);

  const scaleBarSpec: AdaptiveScaleBarSpec | null = useMemo(() => {
    if (!activeSession || !enhancedFrame) return null;
    return computeAdaptiveScaleBar(
      enhancedFrame.rgba,
      activeSession.width,
      effectiveHeight,
      calibration,
      scaleBarCorner
    );
  }, [activeSession, enhancedFrame, effectiveHeight, calibration, scaleBarCorner]);

  // Real pixel particle segmentation (recomputed live when toggled or sliders change)
  const particleResult: ParticleDetectionResult | null = useMemo(() => {
    if (!particleOverlayEnabled || !activeSession || !enhancedFrame) return null;
    return detectParticlesFromGrayscale(
      enhancedFrame.grayscale,
      activeSession.width,
      effectiveHeight,
      calibration.nmPerPx,
      {
        thresholdOffset: particleThreshOffset,
        invertPolarity: particleInvertPolarity,
        minAreaPx: particleMinAreaPx,
      }
    );
  }, [
    particleOverlayEnabled,
    activeSession,
    enhancedFrame,
    effectiveHeight,
    calibration.nmPerPx,
    particleThreshOffset,
    particleInvertPolarity,
    particleMinAreaPx,
  ]);

  // Live 2D-FFT power spectrum
  const fftResult = useMemo(() => {
    if (!activeSession || !enhancedFrame) return null;
    if (!fftModalOpen && (!inspectorOpen || inspectorTab !== 'stats')) return null;
    return compute2dFftPowerSpectrum(
      enhancedFrame.grayscale,
      activeSession.width,
      effectiveHeight,
      calibration.nmPerPx,
      128
    );
  }, [
    activeSession,
    enhancedFrame,
    fftModalOpen,
    inspectorOpen,
    inspectorTab,
    effectiveHeight,
    calibration.nmPerPx,
  ]);

  const measurementStats = useMemo(
    () => computeMeasurementStats(annotations, calibration),
    [annotations, calibration]
  );

  // Render full annotated canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!activeSession || !enhancedFrame) {
      // Clean dark empty canvas when no real file is loaded (zero fake SEM pixels!)
      canvas.width = SAMPLE_W;
      canvas.height = compactCanvasMode ? 235 : 380;
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const w = activeSession.width;
    const h = effectiveHeight;
    canvas.width = w;
    canvas.height = h;

    // 1. Enhanced micrograph pixels
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    if (!octx) return;
    octx.putImageData(new ImageData(new Uint8ClampedArray(enhancedFrame.rgba), w, h), 0, 0);
    ctx.drawImage(off, 0, 0);

    // 2. Real Pixel Particle Segmentation Bounding Boxes Overlay
    if (particleResult && particleResult.particles.length > 0) {
      ctx.save();
      for (const p of particleResult.particles) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
        ctx.lineWidth = 1.25;
        ctx.fillRect(p.bbox.x, p.bbox.y, p.bbox.w, p.bbox.h);
        ctx.strokeRect(p.bbox.x, p.bbox.y, p.bbox.w, p.bbox.h);
        if (particleResult.particles.length <= 80) {
          drawTextWithHalo(ctx, `#${p.id}`, p.bbox.x + 2, Math.max(9, p.bbox.y - 6), '#67e8f9', 9.5, 'left');
        }
      }
      ctx.restore();
    }

    // 3. Annotations (committed + active draft)
    const allAnns = draftAnn ? [...annotations, draftAnn] : annotations;

    allAnns.forEach((ann) => {
      const isSelected = ann.id === selectedAnnId;
      ctx.save();
      ctx.strokeStyle = ann.color;
      ctx.fillStyle = ann.color;
      ctx.lineWidth = isSelected ? 2.4 : 1.8;

      if (ann.kind === 'measure' && ann.points.length >= 2) {
        const [p1, p2] = ann.points;
        ctx.save();
        ctx.strokeStyle = 'rgba(2,6,23,0.75)';
        ctx.lineWidth = isSelected ? 4.4 : 3.6;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x) + Math.PI / 2;
        for (const p of [p1, p2]) {
          ctx.beginPath();
          ctx.moveTo(p.x - Math.cos(ang) * 5, p.y - Math.sin(ang) * 5);
          ctx.lineTo(p.x + Math.cos(ang) * 5, p.y + Math.sin(ang) * 5);
          ctx.stroke();
        }
        const m = computeMeasureValue(ann, calibration);
        if (m) {
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2 - 11;
          const prefix = ann.label ? `${ann.label}: ` : '';
          drawTextWithHalo(ctx, `${prefix}${m.formatted}`, mx, my, ann.color, 11, 'center');
        }
      } else if (ann.kind === 'parallel' && ann.points.length >= 3) {
        const [p1, p2, p3] = ann.points;
        const res = computeParallelDistance(p1, p2, p3, calibration);
        const q1 = { x: p1.x + res.offsetVec.x, y: p1.y + res.offsetVec.y };
        const q2 = { x: p2.x + res.offsetVec.x, y: p2.y + res.offsetVec.y };
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.moveTo(q1.x, q1.y);
        ctx.lineTo(q2.x, q2.y);
        ctx.stroke();

        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(res.foot.x, res.foot.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.stroke();
        ctx.restore();

        const mx = (res.foot.x + p3.x) / 2;
        const my = (res.foot.y + p3.y) / 2 - 9;
        drawTextWithHalo(
          ctx,
          ann.label ? `${ann.label}: ${res.formatted}` : res.formatted,
          mx,
          my,
          ann.color,
          11,
          'center'
        );
      } else if (ann.kind === 'angle' && ann.points.length >= 3) {
        const [a, v, c] = ann.points;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(v.x, v.y);
        ctx.lineTo(c.x, c.y);
        ctx.stroke();

        const a1 = Math.atan2(a.y - v.y, a.x - v.x);
        const a2 = Math.atan2(c.y - v.y, c.x - v.x);
        let diff = a2 - a1;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        ctx.beginPath();
        ctx.arc(v.x, v.y, 20, a1, a1 + diff, diff < 0);
        ctx.stroke();

        const angRes = computeThreePointAngle(a, v, c);
        const midAng = a1 + diff / 2;
        drawTextWithHalo(
          ctx,
          angRes.formatted,
          v.x + Math.cos(midAng) * 34,
          v.y + Math.sin(midAng) * 34,
          ann.color,
          11,
          'center'
        );
      } else if (ann.kind === 'circle' && ann.points.length >= 2) {
        const [center, rim] = ann.points;
        const r = Math.max(4, Math.hypot(rim.x - center.x, rim.y - center.y));
        ctx.save();
        ctx.setLineDash(calibration.spaceMode === 'reciprocal' ? [5, 4] : []);
        ctx.beginPath();
        ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.moveTo(center.x - 4, center.y);
        ctx.lineTo(center.x + 4, center.y);
        ctx.moveTo(center.x, center.y - 4);
        ctx.lineTo(center.x, center.y + 4);
        ctx.stroke();

        const m = computeMeasureValue(ann, calibration);
        if (m) {
          const text = ann.label ? `${ann.label} · ${m.formatted}` : m.formatted;
          drawTextWithHalo(ctx, text, center.x, Math.max(14, center.y - r - 9), ann.color, 11, 'center');
        }
      } else if (ann.kind === 'eds' && ann.points.length >= 1) {
        const p = ann.points[0];
        ctx.beginPath();
        ctx.moveTo(p.x - 8, p.y);
        ctx.lineTo(p.x + 8, p.y);
        ctx.moveTo(p.x, p.y - 8);
        ctx.lineTo(p.x, p.y + 8);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
        ctx.stroke();
        drawTextWithHalo(
          ctx,
          ann.label || `Spot ${ann.spotIndex ?? 1}`,
          p.x + 11,
          p.y - 8,
          ann.color,
          11,
          'left'
        );
      } else if (ann.kind === 'inset' && ann.points.length >= 3) {
        const [tl, br, box] = ann.points;
        const rx = Math.max(0, Math.min(tl.x, br.x));
        const ry = Math.max(0, Math.min(tl.y, br.y));
        const rw = Math.max(12, Math.abs(br.x - tl.x));
        const rh = Math.max(12, Math.abs(br.y - tl.y));
        const zoom = ann.zoomFactor ?? 2.5;
        const boxW = Math.min(200, Math.max(76, Math.round(rw * zoom)));
        const boxH = Math.min(160, Math.max(60, Math.round(rh * zoom)));
        const bx = Math.max(8, Math.min(w - boxW - 8, box.x));
        const by = Math.max(8, Math.min(h - boxH - 8, box.y));

        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.78)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(rx + rw, ry);
        ctx.lineTo(bx, by);
        ctx.moveTo(rx + rw, ry + rh);
        ctx.lineTo(bx, by + boxH);
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.fillStyle = '#020617';
        ctx.fillRect(bx - 2, by - 2, boxW + 4, boxH + 4);
        ctx.drawImage(off, rx, ry, rw, rh, bx, by, boxW, boxH);
        ctx.strokeStyle = ann.color;
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, by, boxW, boxH);
        drawTextWithHalo(ctx, ann.label || `${zoom.toFixed(1)}× Inset`, bx + 6, by + 12, '#ffffff', 10, 'left');
        ctx.restore();
      } else if (ann.kind === 'arrow' && ann.points.length >= 2) {
        const [p1, p2] = ann.points;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        const head = 10;
        ctx.beginPath();
        ctx.moveTo(p2.x, p2.y);
        ctx.lineTo(p2.x - head * Math.cos(ang - 0.42), p2.y - head * Math.sin(ang - 0.42));
        ctx.lineTo(p2.x - head * Math.cos(ang + 0.42), p2.y - head * Math.sin(ang + 0.42));
        ctx.closePath();
        ctx.fill();
      } else if (ann.kind === 'text' && ann.points.length >= 1) {
        const p = ann.points[0];
        drawTextWithHalo(ctx, ann.label || 'Note', p.x, p.y, ann.color, ann.fontSize ?? 13, 'left');
      }

      if (isSelected) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 1.5;
        ann.points.forEach((pt) => {
          ctx.fillRect(pt.x - 3.5, pt.y - 3.5, 7, 7);
          ctx.strokeRect(pt.x - 3.5, pt.y - 3.5, 7, 7);
        });
      }
      ctx.restore();
    });

    // 4. Two-Point Set Scale Calibration Line Guide
    if (calDraftLine) {
      const { p1, p2 } = calDraftLine;
      const distPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const pt of [p1, p2]) {
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      drawTextWithHalo(
        ctx,
        `Cal: ${distPx.toFixed(1)} px`,
        (p1.x + p2.x) / 2,
        (p1.y + p2.y) / 2 - 12,
        '#fbbf24',
        11.5,
        'center'
      );
      ctx.restore();
    }

    // Pending 3-point angle dots
    if (pendingAnglePoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = TOOL_COLORS.angle;
      ctx.fillStyle = TOOL_COLORS.angle;
      ctx.lineWidth = 1.6;
      if (pendingAnglePoints.length === 2) {
        ctx.beginPath();
        ctx.moveTo(pendingAnglePoints[0].x, pendingAnglePoints[0].y);
        ctx.lineTo(pendingAnglePoints[1].x, pendingAnglePoints[1].y);
        ctx.stroke();
      }
      pendingAnglePoints.forEach((pt) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }

    // 5. Adaptive 1-2-5 Scale Bar (gracefully scaled for both small test frames and high-res micrographs)
    if (showScaleBar && scaleBarSpec) {
      const uiScale = Math.max(0.62, Math.min(1.0, Math.min(w, h) / 260));
      const pad = Math.round(12 * uiScale);
      const fontSize = Math.max(8, Math.round(11 * uiScale));
      const barThick = Math.max(2, Number((3.5 * uiScale).toFixed(1)));
      const boxW = Math.min(
        Math.max(48, w - pad * 2),
        Math.max(scaleBarSpec.barPx + Math.round(22 * uiScale), Math.round(84 * uiScale))
      );
      const boxH = Math.round(33 * uiScale);
      const bx = scaleBarSpec.corner.includes('right') ? w - boxW - pad : pad;
      const by = scaleBarSpec.corner.includes('bottom') ? h - boxH - pad : pad;

      ctx.save();
      ctx.fillStyle = scaleBarSpec.backdropColor;
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle =
        scaleBarSpec.contrastTheme === 'dark_on_light'
          ? 'rgba(15,23,42,0.22)'
          : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, boxW, boxH);

      const barDrawPx = Math.min(scaleBarSpec.barPx, boxW - 10);
      const barX = bx + (boxW - barDrawPx) / 2;
      const barY = by + boxH - Math.round(9 * uiScale);
      ctx.fillStyle = scaleBarSpec.barColor;
      ctx.fillRect(barX, barY, barDrawPx, barThick);

      ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = scaleBarSpec.textColor;
      ctx.fillText(scaleBarSpec.label, bx + boxW / 2, by + Math.round(11 * uiScale));
      ctx.restore();
    }

    // 6. Auto-publish to LabAssetBus when a real/sample frame is loaded
    if (publishTimerRef.current) clearTimeout(publishTimerRef.current);
    publishTimerRef.current = setTimeout(() => {
      try {
        const dataUrl = canvas.toDataURL('image/png');
        if (dataUrl.startsWith('data:image/')) {
          publishLabAsset({
            id: 'image-latest',
            kind: 'image_dataurl',
            title: `Microscopy · ${activeSession.fileName}`,
            sourceTool: 'Microscopy Pro',
            content: dataUrl,
          });
        }
      } catch {
        // ignore
      }
    }, 180);

    return () => {
      if (publishTimerRef.current) clearTimeout(publishTimerRef.current);
    };
  }, [
    activeSession,
    enhancedFrame,
    effectiveHeight,
    annotations,
    draftAnn,
    selectedAnnId,
    calDraftLine,
    pendingAnglePoints,
    particleResult,
    showScaleBar,
    scaleBarSpec,
    calibration,
    compactCanvasMode,
  ]);

  // Render 2D-FFT canvas
  useEffect(() => {
    const fc = fftCanvasRef.current;
    if (!fc || !fftResult) return;
    const fctx = fc.getContext('2d');
    if (!fctx) return;

    const n = fftResult.size;
    fc.width = n;
    fc.height = n;
    const img = fctx.createImageData(n, n);
    for (let i = 0; i < n * n; i++) {
      const v = fftResult.logPower8Bit[i];
      img.data[i * 4] = Math.min(255, Math.round(v * 0.42 + (v > 180 ? (v - 180) * 2.2 : 0)));
      img.data[i * 4 + 1] = Math.min(255, Math.round(v * 0.96));
      img.data[i * 4 + 2] = Math.min(255, Math.round(Math.pow(v / 255, 0.72) * 255));
      img.data[i * 4 + 3] = 255;
    }
    fctx.putImageData(img, 0, 0);

    const half = n / 2;
    fctx.strokeStyle = 'rgba(255,255,255,0.28)';
    fctx.lineWidth = 1;
    fctx.beginPath();
    fctx.moveTo(half - 6, half);
    fctx.lineTo(half + 6, half);
    fctx.moveTo(half, half - 6);
    fctx.lineTo(half, half + 6);
    fctx.stroke();

    const activePeak = selectedFftPeak ?? fftResult.dominantPeak;
    if (activePeak) {
      const conjU = n - activePeak.u;
      const conjV = n - activePeak.v;
      fctx.strokeStyle = '#facc15';
      fctx.lineWidth = 1.4;
      for (const [px, py] of [
        [activePeak.u, activePeak.v],
        [conjU, conjV],
      ]) {
        fctx.beginPath();
        fctx.arc(px, py, 5, 0, Math.PI * 2);
        fctx.stroke();
      }
    }
  }, [fftResult, selectedFftPeak]);

  // Pointer coordinates mapped to active session pixels
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const canvas = canvasRef.current;
    if (!canvas || !activeSession) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(
      0,
      Math.min(activeSession.width, ((e.clientX - rect.left) / Math.max(1, rect.width)) * activeSession.width)
    );
    const y = Math.max(
      0,
      Math.min(effectiveHeight, ((e.clientY - rect.top) / Math.max(1, rect.height)) * effectiveHeight)
    );
    return { x: Math.round(x), y: Math.round(y) };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeSession) return;
    const pt = getCanvasPoint(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (activeTool === 'calibrate') {
      setCalPopoverOpen(false);
      setCalDraftLine({ p1: pt, p2: { x: pt.x + 1, y: pt.y } });
      dragStateRef.current = { mode: 'calibrate', startPt: pt };
      return;
    }

    if (activeTool === 'select') {
      for (let i = annotations.length - 1; i >= 0; i--) {
        const ann = annotations[i];
        const hit = hitTestAnnotation(ann, pt);
        if (hit.hit) {
          setSelectedAnnId(ann.id);
          dragStateRef.current = {
            mode: hit.handleIdx >= 0 ? 'handle' : 'move',
            annId: ann.id,
            handleIdx: hit.handleIdx,
            startPt: pt,
            originPoints: ann.points.map((p) => ({ ...p })),
          };
          return;
        }
      }
      setSelectedAnnId(null);
      return;
    }

    if (activeTool === 'eds') {
      const nextSpot =
        annotations.filter((a) => a.kind === 'eds').reduce((m, a) => Math.max(m, a.spotIndex ?? 0), 0) + 1;
      const created: MicroscopyAnnotation = {
        id: `ann-eds-${Date.now().toString(36)}`,
        kind: 'eds',
        points: [pt],
        color: TOOL_COLORS.eds,
        spotIndex: nextSpot,
        label: `Spot ${nextSpot}`,
      };
      commitAnnotations((prev) => [...prev, created]);
      setSelectedAnnId(created.id);
      return;
    }

    if (activeTool === 'text') {
      const created: MicroscopyAnnotation = {
        id: `ann-txt-${Date.now().toString(36)}`,
        kind: 'text',
        points: [pt],
        color: TOOL_COLORS.text,
        fontSize: 13,
        label: textDraftInput.trim() || 'Region A',
      };
      commitAnnotations((prev) => [...prev, created]);
      setSelectedAnnId(created.id);
      return;
    }

    if (activeTool === 'angle') {
      const nextPts = [...pendingAnglePoints, pt];
      if (nextPts.length < 3) {
        setPendingAnglePoints(nextPts);
      } else {
        const created: MicroscopyAnnotation = {
          id: `ann-ang-${Date.now().toString(36)}`,
          kind: 'angle',
          points: nextPts,
          color: TOOL_COLORS.angle,
        };
        commitAnnotations((prev) => [...prev, created]);
        setSelectedAnnId(created.id);
        setPendingAnglePoints([]);
      }
      return;
    }

    const id = `ann-${activeTool}-${Date.now().toString(36)}`;
    const color = TOOL_COLORS[activeTool];
    let initPts: Point2D[] = [pt, { x: pt.x + 1, y: pt.y + 1 }];
    if (activeTool === 'parallel') {
      initPts = [pt, { x: pt.x + 1, y: pt.y }, { x: pt.x, y: pt.y + 24 }];
    } else if (activeTool === 'inset') {
      const bx = pt.x > activeSession.width * 0.5 ? 16 : Math.max(16, activeSession.width - 176);
      initPts = [pt, { x: pt.x + 48, y: pt.y + 48 }, { x: bx, y: 18 }];
    }

    setDraftAnn({
      id,
      kind: activeTool,
      points: initPts,
      color,
      zoomFactor: activeTool === 'inset' ? 2.5 : undefined,
      label: activeTool === 'inset' ? '2.5× ROI' : undefined,
    });
    dragStateRef.current = { mode: 'create', annId: id, startPt: pt };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeSession) return;
    const pt = getCanvasPoint(e);
    const physX =
      calibration.spaceMode === 'reciprocal'
        ? `${(pt.x * calibration.invNmPerPx).toFixed(2)} 1/nm`
        : `${(pt.x * calibration.nmPerPx).toFixed(1)} nm`;
    const physY =
      calibration.spaceMode === 'reciprocal'
        ? `${(pt.y * calibration.invNmPerPx).toFixed(2)} 1/nm`
        : `${(pt.y * calibration.nmPerPx).toFixed(1)} nm`;
    setHoverInfo({ x: pt.x, y: pt.y, readout: `${physX}, ${physY}` });

    const drag = dragStateRef.current;
    if (!drag) return;

    if (drag.mode === 'calibrate') {
      const snapped = snapOrthogonal(drag.startPt, pt, e.shiftKey);
      setCalDraftLine({ p1: drag.startPt, p2: snapped });
      return;
    }

    if (drag.mode === 'create' && draftAnn) {
      const snapped = snapOrthogonal(drag.startPt, pt, e.shiftKey);
      if (draftAnn.kind === 'parallel') {
        const dx = snapped.x - drag.startPt.x;
        const dy = snapped.y - drag.startPt.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = (-dy / len) * 28;
        const ny = (dx / len) * 28;
        setDraftAnn({
          ...draftAnn,
          points: [drag.startPt, snapped, { x: Math.round(drag.startPt.x + nx), y: Math.round(drag.startPt.y + ny) }],
        });
      } else if (draftAnn.kind === 'inset') {
        const bx = drag.startPt.x > activeSession.width * 0.5 ? 16 : Math.max(16, activeSession.width - 186);
        setDraftAnn({ ...draftAnn, points: [drag.startPt, pt, { x: bx, y: 18 }] });
      } else {
        setDraftAnn({ ...draftAnn, points: [drag.startPt, snapped] });
      }
      return;
    }

    if ((drag.mode === 'move' || drag.mode === 'handle') && drag.annId && drag.originPoints) {
      const dx = pt.x - drag.startPt.x;
      const dy = pt.y - drag.startPt.y;
      setAnnotationsDirect((prev) =>
        prev.map((a) => {
          if (a.id !== drag.annId) return a;
          if (drag.mode === 'handle' && drag.handleIdx !== undefined && drag.handleIdx >= 0) {
            return {
              ...a,
              points: drag.originPoints!.map((p, i) =>
                i === drag.handleIdx
                  ? {
                      x: Math.max(0, Math.min(activeSession.width, p.x + dx)),
                      y: Math.max(0, Math.min(effectiveHeight, p.y + dy)),
                    }
                  : p
              ),
            };
          }
          return {
            ...a,
            points: drag.originPoints!.map((p) => ({
              x: Math.max(0, Math.min(activeSession.width, p.x + dx)),
              y: Math.max(0, Math.min(effectiveHeight, p.y + dy)),
            })),
          };
        })
      );
    }
  };

  const handleCanvasPointerUp = () => {
    const drag = dragStateRef.current;
    dragStateRef.current = null;
    if (drag?.mode === 'calibrate' && calDraftLine) {
      const pxDist = Math.hypot(calDraftLine.p2.x - calDraftLine.p1.x, calDraftLine.p2.y - calDraftLine.p1.y);
      if (pxDist >= 5) {
        setCalPopoverOpen(true);
      } else {
        setCalDraftLine(null);
      }
      return;
    }
    if (drag?.mode === 'create' && draftAnn) {
      const p0 = draftAnn.points[0];
      const p1 = draftAnn.points[1];
      const dist = p0 && p1 ? Math.hypot(p1.x - p0.x, p1.y - p0.y) : 0;
      if (dist >= 6) {
        commitAnnotations((prev) => [...prev, draftAnn]);
        setSelectedAnnId(draftAnn.id);
      }
      setDraftAnn(null);
    }
  };

  // Apply two-point Set Scale calibration
  const handleApplySetScale = () => {
    if (!calDraftLine || !activeSession) return;
    const distPx = Math.hypot(calDraftLine.p2.x - calDraftLine.p1.x, calDraftLine.p2.y - calDraftLine.p1.y);
    const val = parseFloat(calKnownValue);
    if (!Number.isFinite(val) || val <= 0 || distPx < 1) return;

    if (calKnownUnit === 'inv_nm') {
      const nextInv = Number((val / distPx).toFixed(6));
      setCalibration((c) => ({ ...c, spaceMode: 'reciprocal', invNmPerPx: nextInv }));
      setNotice(
        t('microscopyPro.setScaleAppliedNotice', {
          cal: `${nextInv} 1/nm/px`,
          px: distPx.toFixed(1),
        })
      );
    } else {
      const unitToNm: Record<Exclude<SetScaleUnit, 'inv_nm'>, number> = {
        A: 0.1,
        nm: 1,
        um: 1000,
        mm: 1_000_000,
      };
      const nextNmPerPx = Number(((val * unitToNm[calKnownUnit]) / distPx).toFixed(6));
      setCalibration((c) => ({ ...c, spaceMode: 'real', nmPerPx: nextNmPerPx }));
      setNotice(
        t('microscopyPro.setScaleAppliedNotice', {
          cal: `${nextNmPerPx} nm/px`,
          px: distPx.toFixed(1),
        })
      );
    }
    setCalPopoverOpen(false);
    setCalDraftLine(null);
    setActiveTool('select');
  };

  // Keyboard shortcuts (Ctrl+Z / Ctrl+Y / Delete / Arrow nudge / Alt+←→ session switch)
  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') {
      return;
    }
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && sessions.length > 1) {
      e.preventDefault();
      const idx = sessions.findIndex((s) => s.id === activeSessionId);
      if (idx >= 0) {
        const nextIdx =
          e.key === 'ArrowRight'
            ? (idx + 1) % sessions.length
            : (idx - 1 + sessions.length) % sessions.length;
        setActiveSessionId(sessions[nextIdx].id);
        setSelectedAnnId(null);
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnId) {
      e.preventDefault();
      handleDeleteSelected();
      return;
    }
    if (selectedAnnId && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      const step = e.shiftKey ? 5 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      setAnnotationsDirect((prev) =>
        prev.map((a) =>
          a.id === selectedAnnId
            ? { ...a, points: a.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) }
            : a
        )
      );
    }
  };

  const handleFftClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const fc = fftCanvasRef.current;
    if (!fc || !fftResult || !activeSession) return;
    const rect = fc.getBoundingClientRect();
    const u = Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * fftResult.size);
    const v = Math.round(((e.clientY - rect.top) / Math.max(1, rect.height)) * fftResult.size);
    const half = fftResult.size / 2;
    const rPx = Math.hypot(u - half, v - half);
    if (rPx < 2) return;
    const cropSide = Math.min(activeSession.width, effectiveHeight);
    const effectiveNmPerSample = Math.max(1e-6, calibration.nmPerPx * (cropSide / fftResult.size));
    const freqInvNm = rPx / (fftResult.size * effectiveNmPerSample);
    const dNm = freqInvNm > 1e-9 ? 1 / freqInvNm : 0;
    setSelectedFftPeak({
      u,
      v,
      radiusPx: Number(rPx.toFixed(2)),
      reciprocalInvNm: Number(freqInvNm.toFixed(3)),
      dSpacingNm: Number(dNm.toFixed(4)),
      dSpacingAngstrom: Number((dNm * 10).toFixed(2)),
      angleDeg: Number((((Math.atan2(-(v - half), u - half) * 180) / Math.PI + 180) % 180).toFixed(1)),
      magnitude: fftResult.logPower8Bit[v * fftResult.size + u] ?? 0,
    });
  };

  // ============================================================================
  // Ecosystem Actions (Publish, Real Particle Detection, Workbook, Graph, Export)
  // ============================================================================

  const handlePublishMicroscopyAsset = () => {
    const canvas = canvasRef.current;
    if (!canvas || !activeSession) return;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const asset = publishLabAsset({
        id: 'image-latest',
        kind: 'image_dataurl',
        title: `Microscopy · ${activeSession.fileName}`,
        sourceTool: 'Microscopy Pro',
        content: dataUrl,
      });
      setNotice(t('assetBus.publishedNotice', { title: asset.title, version: asset.version }));
    } catch {
      // ignore
    }
  };

  const handleMeasureParticles = () => {
    if (!activeSession) return;
    setParticleOverlayEnabled(true);
    setInspectorOpen(true);
    setInspectorTab('stats');
  };

  const handleSendToWorkbook = () => {
    if (!onOpenInWorkbook || !activeSession) return;
    if (particleResult && particleResult.diametersNm.length > 0) {
      onOpenInWorkbook({
        id: `sem-particles-${Date.now()}`,
        sheetName: 'SEM_Particles',
        targetKind: 'spss',
        headers: ['ParticleID', 'Diameter_nm', 'Area_px', 'SizeClass'],
        units: ['', 'nm', 'px²', ''],
        rows: particleResult.particles.map((p) => [
          `P${String(p.id).padStart(2, '0')}`,
          p.equivDiameterNm,
          p.areaPx,
          p.equivDiameterNm < 50 ? 1 : p.equivDiameterNm <= 75 ? 2 : 3,
        ]),
        sourceBadge: `Microscopy Particle Sizing (${activeSession.fileName})`,
        nonce: Date.now(),
      });
      return;
    }
    const rows =
      measurementStats.rows.length > 0
        ? measurementStats.rows.map((r) => [r.index, r.kind, r.label, r.numericValue, r.unit])
        : [[1, 'calibration', activeSession.fileName, calibration.nmPerPx, 'nm/px']];
    onOpenInWorkbook({
      id: `microscopy-meas-${Date.now()}`,
      sheetName: calibration.spaceMode === 'reciprocal' ? 'SAED_dSpacing' : 'Microscopy_Measures',
      targetKind: 'spss',
      headers: ['Index', 'Tool', 'Label', 'Value', 'Unit'],
      units: ['', '', '', measurementStats.unit, ''],
      rows,
      sourceBadge: `Microscopy Pro (${activeSession.fileName})`,
      nonce: Date.now(),
    });
  };

  const handleSendToGraphStudio = () => {
    if (!onPlotInGraphStudio || !activeSession) return;
    const values =
      particleResult && particleResult.diametersNm.length > 0
        ? particleResult.diametersNm
        : measurementStats.values.length >= 2
          ? measurementStats.values
          : enhancedFrame
            ? detectParticlesFromGrayscale(
                enhancedFrame.grayscale,
                activeSession.width,
                effectiveHeight,
                calibration.nmPerPx,
                { thresholdOffset: particleThreshOffset, invertPolarity: particleInvertPolarity, minAreaPx: particleMinAreaPx }
              ).diametersNm
            : [];

    if (values.length === 0) {
      setNotice(t('microscopyPro.noParticlesFoundNotice'));
      return;
    }

    const hist = buildHistogramFromParticleSizes(
      values,
      Math.min(8, Math.max(4, Math.round(Math.sqrt(values.length))))
    );
    onPlotInGraphStudio({
      id: `sem-hist-${Date.now()}`,
      title:
        calibration.spaceMode === 'reciprocal'
          ? `SAED d-Spacing Distribution (Mean ${hist.meanNm} ± ${hist.sdNm} Å, N=${hist.count})`
          : `Particle Size Distribution · ${activeSession.fileName} (Mean ${hist.meanNm} ± ${hist.sdNm} nm, N=${hist.count})`,
      xLabel: calibration.spaceMode === 'reciprocal' ? 'd-Spacing (Å)' : 'Particle Diameter (nm)',
      yLabel: 'Count',
      mode: 'replace',
      sourceBadge: 'Microscopy Particle Histogram',
      chartType: 'bar',
      seriesList: [
        {
          id: 'sem-particle-hist',
          label: `N=${hist.count} (${hist.meanNm} ± ${hist.sdNm})`,
          x: hist.binCentersNm,
          y: hist.counts,
          color: '#0891b2',
          chartType: 'bar',
        },
      ],
      nonce: Date.now(),
    });
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas || !activeSession) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${activeSession.fileName.replace(/\.[^.]+$/, '')}_standardized.png`;
    a.click();
  };

  // Full working-resolution 2-frame 7-bit ASCII Studio Smart Project TIFF
  const handleExportProjectTiff = () => {
    if (!activeSession || !enhancedFrame) return;
    const w = activeSession.width;
    const h = effectiveHeight;
    const rawGray = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const rIdx = i * 4;
      rawGray[i] = Math.round(
        0.299 * activeSession.rgba[rIdx] +
          0.587 * activeSession.rgba[rIdx + 1] +
          0.114 * activeSession.rgba[rIdx + 2]
      );
    }

    const { tiffBytes } = encodeStudioProjectTiff({
      width: w,
      height: h,
      rawGray,
      enhancedGray: enhancedFrame.grayscale,
      calibration,
      enhancement,
      annotations,
      scaleBarCorner,
    });

    const copy = new Uint8Array(tiffBytes.length);
    copy.set(tiffBytes);
    const blob = new Blob([copy], { type: 'image/tiff' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSession.fileName.replace(/\.[^.]+$/, '')}_project_ascii.tif`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(t('microscopyPro.tiffReadyNotice', { bytes: tiffBytes.byteLength }));
  };

  const handleExportCsv = () => {
    const blob = new Blob([measurementStats.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'microscopy_measurements.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Real Batch Standardize across all loaded session items
  const handleRunBatchStandardize = () => {
    if (sessions.length === 0) {
      setNotice(t('microscopyPro.batchEmptyHint'));
      return;
    }
    const outputs: BatchOutputItem[] = sessions.map((sess) => {
      const rendered = renderStandardizedToDataUrl(sess, enhancement, showScaleBar);
      return {
        sessionId: sess.id,
        fileName: sess.fileName,
        dimensions: `${rendered.outWidth}×${rendered.outHeight}`,
        calibrationLabel:
          sess.calibration.spaceMode === 'reciprocal'
            ? `${sess.calibration.invNmPerPx} 1/nm/px`
            : `${sess.calibration.nmPerPx} nm/px`,
        scaleBarLabel: rendered.scaleBarLabel,
        dataUrl: rendered.dataUrl,
      };
    });
    setBatchOutputs(outputs);
    setNotice(t('microscopyPro.batchDoneNotice', { count: outputs.length }));
  };

  const handleExportBatchCsv = () => {
    if (batchOutputs.length === 0) return;
    const header = 'FileName,Dimensions,Calibration,ScaleBar,LUT,Gamma,CLAHE';
    const lines = batchOutputs.map(
      (b) =>
        `"${b.fileName}",${b.dimensions},"${b.calibrationLabel}","${b.scaleBarLabel}",${enhancement.lut},${enhancement.gamma.toFixed(2)},${enhancement.clahe}`
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'microscopy_batch_summary.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleRemoveSession = (id: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeSessionId === id) {
        setActiveSessionId(next[next.length - 1]?.id ?? null);
      }
      return next;
    });
  };

  const activeFftPeak = selectedFftPeak ?? fftResult?.dominantPeak ?? null;
  const selectedAnnotation = annotations.find((a) => a.id === selectedAnnId) ?? null;

  const toolButtons: { id: MicroscopyAnnotationTool; icon: string; labelKey: string }[] = [
    { id: 'select', icon: '↖', labelKey: 'microscopyPro.tools.select' },
    { id: 'calibrate', icon: '📐', labelKey: 'microscopyPro.tools.calibrate' },
    { id: 'measure', icon: '📏', labelKey: 'microscopyPro.tools.measure' },
    { id: 'parallel', icon: '∥', labelKey: 'microscopyPro.tools.parallel' },
    { id: 'angle', icon: '∠', labelKey: 'microscopyPro.tools.angle' },
    { id: 'circle', icon: '◯', labelKey: 'microscopyPro.tools.circle' },
    { id: 'eds', icon: '⊕', labelKey: 'microscopyPro.tools.eds' },
    { id: 'inset', icon: '🔍', labelKey: 'microscopyPro.tools.inset' },
    { id: 'arrow', icon: '↗', labelKey: 'microscopyPro.tools.arrow' },
    { id: 'text', icon: 'T', labelKey: 'microscopyPro.tools.text' },
  ];

  const vaultSampleOptions: SampleDatasetOption[] = [
    { id: 'jeol_sem', label: t('microscopyPro.presets.sem') },
    { id: 'hrtem_lattice', label: t('microscopyPro.presets.hrtem') },
    { id: 'saed_ring', label: t('microscopyPro.presets.saed') },
  ];

  const calDraftDistPx = calDraftLine
    ? Math.hypot(calDraftLine.p2.x - calDraftLine.p1.x, calDraftLine.p2.y - calDraftLine.p1.y)
    : 0;

  return (
    <div
      data-testid="microscopy-pro-studio"
      tabIndex={0}
      onKeyDown={handleContainerKeyDown}
      onPaste={handleContainerPaste}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        void handleBrowserFilesUpload(e.dataTransfer.files);
      }}
      className={`flex flex-col outline-none ${compactCanvasMode ? 'gap-1.5' : 'gap-2'}`}
    >
      {/* Top Real-Data-First Instrument Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-950">
        {/* Left: Real File Import, Vault Picker, Secondary Test Samples Dropdown, Space Mode, 2D-FFT, Undo/Redo, Batch */}
        <div className="flex flex-wrap items-center gap-1">
          <label className="cursor-pointer bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0">
            {t('microscopyPro.uploadFileBtn')}
            <input
              type="file"
              data-testid="microscopy-upload-input"
              multiple
              accept=".tif,.tiff,.png,.jpg,.jpeg,.bmp,.webp,.dm3,.dm4,.txt"
              onChange={(e) => {
                void handleBrowserFilesUpload(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>

          <button
            type="button"
            data-testid="microscopy-toolbar-vault-btn"
            onClick={() => setVaultPickerOpen(true)}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {t('fileVault.openVaultShortBtn')}
          </button>


          {/* Real Space <-> SAED Reciprocal Space Segmented Toggle */}
          <div className="inline-flex border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              data-testid="microscopy-space-real"
              disabled={!activeSession}
              onClick={() => setCalibration((c) => ({ ...c, spaceMode: 'real' }))}
              className={`px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 disabled:opacity-45 ${
                calibration.spaceMode === 'real' && activeSession
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t('microscopyPro.spaceReal')}
            </button>
            <button
              type="button"
              data-testid="microscopy-space-reciprocal"
              disabled={!activeSession}
              onClick={() => setCalibration((c) => ({ ...c, spaceMode: 'reciprocal' }))}
              className={`px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 disabled:opacity-45 ${
                calibration.spaceMode === 'reciprocal' && activeSession
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t('microscopyPro.spaceReciprocal')}
            </button>
          </div>

          <button
            type="button"
            data-testid="microscopy-fft-toggle"
            disabled={!activeSession}
            onClick={() => setFftModalOpen((v) => !v)}
            className={`border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 disabled:opacity-45 ${
              fftModalOpen
                ? 'border-cyan-600 bg-cyan-50 text-cyan-800 dark:border-cyan-400 dark:bg-cyan-950/60 dark:text-cyan-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {t('microscopyPro.fftBtn')}
          </button>

          <button
            type="button"
            data-testid="microscopy-undo-btn"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Undo (Ctrl+Z)"
            className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ↶
          </button>
          <button
            type="button"
            data-testid="microscopy-redo-btn"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="Redo (Ctrl+Y)"
            className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ↷
          </button>

          <button
            type="button"
            data-testid="microscopy-batch-toggle"
            onClick={() => setBatchOpen((v) => !v)}
            className={`border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
              batchOpen
                ? 'border-amber-600 bg-amber-50 text-amber-800 dark:border-amber-400 dark:bg-amber-950/50 dark:text-amber-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {t('microscopyPro.batchBtn')} ({sessions.length})
          </button>
        </div>

        {/* Right: Particle Sizing, LabAssetBus, Workbook, Graph Studio, PNG & Full-Res 7-bit ASCII Project TIFF */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="image-measure-particles-btn"
            onClick={handleMeasureParticles}
            className={`border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              particleOverlayEnabled
                ? 'border-cyan-700 bg-cyan-600 text-white'
                : 'border-cyan-600 bg-cyan-50 text-cyan-800 hover:bg-cyan-100 dark:border-cyan-500 dark:bg-cyan-950/50 dark:text-cyan-200'
            }`}
          >
            {t('microscopyPro.measureParticlesBtn')}
          </button>

          <button
            type="button"
            data-testid="microscopy-save-workspace-btn"
            disabled={!activeSession}
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            💾 {t('fileManager.saveBtn')}
          </button>

          <button
            type="button"
            data-testid="image-publish-asset-btn"
            disabled={!activeSession}
            onClick={handlePublishMicroscopyAsset}
            className="border border-indigo-500 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-45 whitespace-nowrap shrink-0 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200"
          >
            {t('assetBus.publishBtn')}
          </button>

          {onOpenInWorkbook && (
            <button
              type="button"
              data-testid="microscopy-toolbar-workbook-btn"
              disabled={!activeSession}
              onClick={handleSendToWorkbook}
              className="border border-emerald-600 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-45 whitespace-nowrap shrink-0 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200"
            >
              {t('microscopyPro.toWorkbookShort')}
            </button>
          )}

          {onPlotInGraphStudio && (
            <button
              type="button"
              data-testid="microscopy-toolbar-graph-btn"
              disabled={!activeSession}
              onClick={handleSendToGraphStudio}
              className="border border-sky-600 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-45 whitespace-nowrap shrink-0 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-200"
            >
              {t('microscopyPro.toGraphShort')}
            </button>
          )}

          <button
            type="button"
            data-testid="image-export-tiff-btn"
            disabled={!activeSession}
            onClick={handleExportProjectTiff}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('microscopyPro.exportTiffBtn')}
          </button>

          <button
            type="button"
            data-testid="microscopy-export-png-btn"
            disabled={!activeSession}
            onClick={handleExportPng}
            className="bg-slate-900 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap shrink-0 dark:bg-cyan-600 dark:hover:bg-cyan-500"
          >
            {t('subtools.image.exportPng')}
          </button>

          <button
            type="button"
            data-testid="microscopy-inspector-toggle"
            onClick={() => setInspectorOpen((v) => !v)}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {inspectorOpen ? t('microscopyPro.hideInspector') : t('microscopyPro.showInspector')}
          </button>
        </div>
      </div>

      {/* Diagnostic Warning Banner (shown when a binary file cannot be decoded — NEVER fakes pixels) */}
      {decodeWarning && (
        <div
          data-testid="microscopy-decode-warning"
          className="flex items-center justify-between border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <span>⚠ {decodeWarning}</span>
          <button type="button" onClick={() => setDecodeWarning(null)} className="ml-2 px-1">
            ×
          </button>
        </div>
      )}

      {/* Status Notice */}
      {notice && (
        <div
          data-testid="image-tiff-notice"
          className="flex items-center justify-between border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="ml-2 px-1">
            ×
          </button>
        </div>
      )}

      {/* Real Batch Standardization Collapsible Panel (operates directly on loaded session files) */}
      {batchOpen && (
        <div
          data-testid="microscopy-batch-panel"
          className="border border-amber-200 bg-amber-50/60 p-2.5 text-xs dark:border-amber-900 dark:bg-amber-950/30"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {t('microscopyPro.batchTitle')} ({sessions.length}) ·{' '}
              <span className="font-mono font-normal text-slate-600 dark:text-slate-400">
                LUT={enhancement.lut} · γ={enhancement.gamma.toFixed(1)}
                {scaleBarSpec ? ` · ${scaleBarSpec.label}` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="cursor-pointer border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {t('microscopyPro.batchAddFiles')}
                <input
                  type="file"
                  multiple
                  accept=".tif,.tiff,.png,.jpg,.jpeg,.bmp,.webp,.dm3,.dm4,.txt"
                  onChange={(e) => {
                    void handleBrowserFilesUpload(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                data-testid="microscopy-batch-run-btn"
                disabled={sessions.length === 0}
                onClick={handleRunBatchStandardize}
                className="bg-amber-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-45"
              >
                {t('microscopyPro.batchRunBtn')}
              </button>
              {batchOutputs.length > 0 && (
                <button
                  type="button"
                  data-testid="microscopy-batch-csv-btn"
                  onClick={handleExportBatchCsv}
                  className="border border-emerald-600 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50"
                >
                  CSV
                </button>
              )}
            </div>
          </div>

          {sessions.length === 0 ? (
            <div className="border border-dashed border-amber-300 bg-white/70 p-2.5 text-center text-[11px] text-slate-500 dark:border-amber-800 dark:bg-slate-900/50">
              {t('microscopyPro.batchEmptyHint')}
            </div>
          ) : (
            <div className="divide-y divide-amber-200/70 border border-amber-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {sessions.map((sess) => {
                const done = batchOutputs.find((b) => b.sessionId === sess.id);
                return (
                  <div
                    key={sess.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1 font-mono text-[11px]"
                  >
                    <span className="truncate text-slate-800 dark:text-slate-200">
                      {sess.fileName} ({sess.origWidth}×{sess.origHeight})
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      {done ? (
                        <>
                          <span className="text-emerald-700 dark:text-emerald-400">
                            ✓ {done.scaleBarLabel}
                          </span>
                          <a
                            href={done.dataUrl}
                            download={`${sess.fileName.replace(/\.[^.]+$/, '')}_std.png`}
                            className="text-blue-600 hover:underline dark:text-cyan-400"
                          >
                            PNG
                          </a>
                        </>
                      ) : (
                        <span className="text-slate-400">{t('microscopyPro.batchQueued')}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main 3-Zone Scientific Workstation: Left Toolbox | Center Interactive Canvas + Filmstrip | Right Inspector */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start min-w-0">
        {/* Left Vertical Annotation & Calibration Toolbox */}
        <div
          data-testid="microscopy-toolbox"
          className="flex flex-row lg:flex-col flex-wrap gap-1 border border-slate-200 bg-slate-50 p-1 lg:w-[92px] shrink-0 dark:border-slate-800 dark:bg-slate-950"
        >
          {toolButtons.map((tb) => {
            const active = activeTool === tb.id;
            return (
              <button
                key={tb.id}
                type="button"
                data-testid={`microscopy-tool-${tb.id}`}
                onClick={() => {
                  setActiveTool(tb.id);
                  setPendingAnglePoints([]);
                  setDraftAnn(null);
                  if (tb.id !== 'calibrate') {
                    setCalDraftLine(null);
                    setCalPopoverOpen(false);
                  }
                }}
                title={t(tb.labelKey)}
                className={`flex items-center gap-1 border px-1.5 py-1 text-left text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className="inline-block w-3.5 text-center font-mono text-xs">{tb.icon}</span>
                <span className="truncate">{t(tb.labelKey)}</span>
              </button>
            );
          })}
          <button
            type="button"
            data-testid="microscopy-tool-delete"
            disabled={!selectedAnnId}
            onClick={handleDeleteSelected}
            className="flex items-center gap-1 border border-rose-200 bg-rose-50 px-1.5 py-1 text-left text-[11px] font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-40 whitespace-nowrap dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
          >
            <span className="inline-block w-3.5 text-center">✕</span>
            <span className="truncate">{t('microscopyPro.tools.delete')}</span>
          </button>
        </div>

        {/* Center High-Resolution Canvas Stage + Session Filmstrip */}
        <div className="flex-1 min-w-0 space-y-1.5 border border-slate-200 bg-slate-100/70 p-2 dark:border-slate-800 dark:bg-slate-950">
          {/* Unboxed Clean Telemetry Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-1.5 min-w-0">
              {activeSession ? (
                <>
                  <span
                    data-testid="microscopy-data-origin-tag"
                    className={`font-mono text-[10px] font-bold uppercase ${
                      activeSession.isSample
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {activeSession.isSample ? `[${t('fileVault.sampleBadge')}]` : `[${t('fileVault.realFileBadge')}]`}
                  </span>
                  <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                    {activeSession.fileName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    data-testid="microscopy-calibration-readout"
                    className="font-mono tabular-nums text-cyan-700 dark:text-cyan-300"
                  >
                    {calibration.spaceMode === 'reciprocal'
                      ? `${calibration.invNmPerPx} 1/nm/px`
                      : `${calibration.nmPerPx} nm/px`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {activeSession.origWidth}×{activeSession.origHeight}
                  </span>
                  {activeSession.pairedTxtName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        + {activeSession.pairedTxtName}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span className="font-medium text-slate-500 dark:text-slate-400">
                  {t('microscopyPro.emptyHeaderStatus')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 font-mono text-[10.5px] tabular-nums text-slate-500">
              {hoverInfo && activeSession ? (
                <span data-testid="microscopy-hover-readout">
                  ({hoverInfo.x}, {hoverInfo.y}) px · {hoverInfo.readout}
                </span>
              ) : (
                <span>{t('microscopyPro.shiftSnapHint')}</span>
              )}
            </div>
          </div>

          {/* Inline Set Scale Calibration Popover */}
          {calPopoverOpen && calDraftLine && (
            <div
              data-testid="microscopy-set-scale-popover"
              className="flex flex-wrap items-center gap-2 border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-slate-100"
            >
              <span className="font-mono text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                {t('microscopyPro.setScalePrompt', { px: calDraftDistPx.toFixed(1) })}
              </span>
              <input
                type="number"
                data-testid="microscopy-set-scale-value"
                step="any"
                min="0.0001"
                value={calKnownValue}
                onChange={(e) => setCalKnownValue(e.target.value)}
                className="w-24 border border-amber-400 bg-white px-2 py-0.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <select
                data-testid="microscopy-set-scale-unit"
                value={calKnownUnit}
                onChange={(e) => setCalKnownUnit(e.target.value as SetScaleUnit)}
                className="border border-amber-400 bg-white px-1.5 py-0.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="A">Å</option>
                <option value="nm">nm</option>
                <option value="um">µm</option>
                <option value="mm">mm</option>
                <option value="inv_nm">1/nm</option>
              </select>
              <button
                type="button"
                data-testid="microscopy-set-scale-apply"
                onClick={handleApplySetScale}
                className="bg-amber-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                {t('microscopyPro.setScaleApplyBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalPopoverOpen(false);
                  setCalDraftLine(null);
                }}
                className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {t('fileVault.cancelBtn')}
              </button>
            </div>
          )}

          {/* Inline text label editor */}
          {activeSession && (activeTool === 'text' || selectedAnnotation?.kind === 'text') && (
            <div className="flex items-center gap-2 border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-900">
              <span className="text-slate-500">{t('microscopyPro.textLabelPrompt')}:</span>
              <input
                type="text"
                data-testid="microscopy-text-input"
                value={selectedAnnotation?.kind === 'text' ? selectedAnnotation.label ?? '' : textDraftInput}
                onChange={(e) => {
                  const val = e.target.value;
                  if (selectedAnnotation?.kind === 'text') {
                    setAnnotationsDirect((prev) =>
                      prev.map((a) => (a.id === selectedAnnotation.id ? { ...a, label: val } : a))
                    );
                  } else {
                    setTextDraftInput(val);
                  }
                }}
                className="flex-1 border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          )}

          {/* Interactive Micrograph Canvas Stage (Clean Empty Real-File Dropzone when no file loaded) */}
          <div
            className={`relative flex justify-center overflow-hidden border bg-slate-950 transition-colors ${
              !activeSession ? (compactCanvasMode ? 'min-h-[220px]' : 'min-h-[340px]') : ''
            } ${
              isDraggingOver
                ? 'border-cyan-400 ring-2 ring-cyan-400/40'
                : 'border-slate-300 dark:border-slate-800'
            }`}
          >
            <canvas
              ref={canvasRef}
              data-testid="image-editor-canvas"
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerLeave={() => setHoverInfo(null)}
              className={`block w-full select-none ${
                activeTool === 'select' ? 'cursor-default' : 'cursor-crosshair'
              } ${compactCanvasMode ? 'max-h-[240px] object-contain' : 'max-h-[430px] object-contain'}`}
            />

            {/* Clean Real-Data-First Empty Entry Overlay */}
            {!activeSession && (
              <div
                data-testid="microscopy-empty-dropzone"
                className={`absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-950/92 text-center text-slate-100 ${
                  compactCanvasMode ? 'p-2.5' : 'p-5'
                }`}
              >
                <div
                  className={`max-w-md border border-dashed border-slate-600 bg-slate-900/80 ${
                    compactCanvasMode ? 'space-y-1.5 px-3.5 py-2.5' : 'space-y-3 px-6 py-5'
                  }`}
                >
                  <div className={`${compactCanvasMode ? 'text-xs' : 'text-sm'} font-semibold tracking-tight text-white`}>
                    {t('microscopyPro.emptyDropTitle')}
                  </div>
                  <p className={`${compactCanvasMode ? 'text-[11px] leading-snug' : 'text-xs leading-relaxed'} text-slate-300`}>
                    {t('microscopyPro.emptyDropSubtitle')}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                    <label
                      className={`cursor-pointer bg-cyan-600 font-semibold text-white hover:bg-cyan-500 ${
                        compactCanvasMode ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs'
                      }`}
                    >
                      {t('microscopyPro.emptyBrowseBtn')}
                      <input
                        type="file"
                        data-testid="microscopy-empty-upload-input"
                        multiple
                        accept=".tif,.tiff,.png,.jpg,.jpeg,.bmp,.webp,.dm3,.dm4,.txt"
                        onChange={(e) => {
                          void handleBrowserFilesUpload(e.target.files);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="microscopy-open-vault-btn"
                      onClick={() => setVaultPickerOpen(true)}
                      className={`border border-slate-500 bg-slate-800 font-medium text-slate-100 hover:bg-slate-700 ${
                        compactCanvasMode ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
                      }`}
                    >
                      {t('fileVault.openVaultBtn')}
                    </button>
                  </div>
                  <div className={`font-mono text-slate-400 ${compactCanvasMode ? 'text-[10px]' : 'text-[10.5px]'}`}>
                    {t('microscopyPro.emptyPasteHint')}
                  </div>
                </div>
              </div>
            )}

            {/* Floating Live HRTEM 2D-FFT Power Spectrum Window */}
            {fftModalOpen && fftResult && activeSession && (
              <div
                data-testid="microscopy-fft-window"
                className="absolute right-2.5 top-2.5 z-20 w-52 border border-cyan-500/70 bg-slate-950/95 p-2 text-slate-100 shadow-lg"
              >
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-cyan-300">{t('microscopyPro.fftTitle')}</span>
                  <button
                    type="button"
                    onClick={() => setFftModalOpen(false)}
                    className="px-1 text-slate-400 hover:text-white"
                  >
                    ×
                  </button>
                </div>
                <canvas
                  ref={fftCanvasRef}
                  data-testid="microscopy-fft-canvas"
                  onClick={handleFftClick}
                  className="mx-auto block h-40 w-40 cursor-crosshair border border-slate-700"
                />
                <div
                  data-testid="microscopy-fft-readout"
                  className="mt-1.5 space-y-0.5 font-mono text-[10.5px] tabular-nums"
                >
                  {activeFftPeak ? (
                    <>
                      <div className="text-amber-300">
                        d_hkl = {activeFftPeak.dSpacingNm.toFixed(3)} nm ({activeFftPeak.dSpacingAngstrom.toFixed(2)} Å)
                      </div>
                      <div className="text-slate-400">
                        r = {activeFftPeak.reciprocalInvNm.toFixed(2)} 1/nm · θ = {activeFftPeak.angleDeg}°
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-400">{t('microscopyPro.fftClickHint')}</div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Multi-File Session Filmstrip (Alt+← / Alt+→ switching) */}
          {sessions.length > 0 && (
            <div
              data-testid="microscopy-filmstrip"
              className="flex items-center gap-1.5 overflow-x-auto border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="shrink-0 font-mono text-[10px] font-semibold uppercase text-slate-400">
                {t('microscopyPro.filmstripLabel')} ({sessions.length})
              </span>
              {sessions.map((sess) => {
                const isAct = sess.id === activeSessionId;
                return (
                  <div
                    key={sess.id}
                    data-testid={`microscopy-filmstrip-item-${sess.fileName}`}
                    onClick={() => {
                      setActiveSessionId(sess.id);
                      setSelectedAnnId(null);
                      setSelectedFftPeak(null);
                    }}
                    className={`flex max-w-[175px] shrink-0 cursor-pointer items-center gap-1.5 border px-1.5 py-1 text-[11px] transition-colors ${
                      isAct
                        ? 'border-blue-600 bg-blue-50 text-blue-950 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-100'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {sess.thumbnailUrl && (
                      <img
                        src={sess.thumbnailUrl}
                        alt={sess.fileName}
                        className="h-7 w-9 shrink-0 border border-slate-300 object-cover dark:border-slate-700"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium leading-tight">{sess.fileName}</div>
                      <div className="truncate font-mono text-[9.5px] text-slate-500">
                        {sess.pairedTxtName ? '+TXT · ' : ''}
                        {sess.calibration.spaceMode === 'reciprocal'
                          ? `${sess.calibration.invNmPerPx} 1/nm`
                          : `${sess.calibration.nmPerPx} nm/px`}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Close ${sess.fileName}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveSession(sess.id);
                      }}
                      className="px-0.5 text-slate-400 hover:text-rose-600"
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Collapsible Dual-Tab Inspector (Enhance | Measurement Stats & Real Particle Segmentation) */}
        {inspectorOpen && (
          <aside
            data-testid="microscopy-inspector"
            className="w-full lg:w-72 shrink-0 border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 p-1 text-[11px] dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                data-testid="microscopy-tab-enhance"
                onClick={() => setInspectorTab('enhance')}
                className={`py-1 text-center font-medium transition-colors ${
                  inspectorTab === 'enhance'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                {t('microscopyPro.tabs.enhance')}
              </button>
              <button
                type="button"
                data-testid="microscopy-tab-stats"
                onClick={() => setInspectorTab('stats')}
                className={`py-1 text-center font-medium transition-colors ${
                  inspectorTab === 'stats'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                {t('microscopyPro.tabs.stats')} ({measurementStats.rows.length})
              </button>
            </div>

            <div className="max-h-[465px] overflow-y-auto p-2.5 text-xs space-y-3">
              {inspectorTab === 'enhance' ? (
                <>
                  <div className="space-y-2">
                    <div>
                      <div className="mb-0.5 flex justify-between text-[11px] text-slate-700 dark:text-slate-300">
                        <span>{t('subtools.image.brightness')}</span>
                        <span className="font-mono tabular-nums">{enhancement.brightness}</span>
                      </div>
                      <input
                        type="range"
                        disabled={!activeSession}
                        min={-60}
                        max={60}
                        value={enhancement.brightness}
                        onChange={(e) => setEnhancement((p) => ({ ...p, brightness: Number(e.target.value) }))}
                        className="w-full accent-blue-600 dark:accent-cyan-400"
                      />
                    </div>
                    <div>
                      <div className="mb-0.5 flex justify-between text-[11px] text-slate-700 dark:text-slate-300">
                        <span>{t('subtools.image.contrast')}</span>
                        <span className="font-mono tabular-nums">{enhancement.contrast}%</span>
                      </div>
                      <input
                        type="range"
                        disabled={!activeSession}
                        min={40}
                        max={220}
                        value={enhancement.contrast}
                        onChange={(e) => setEnhancement((p) => ({ ...p, contrast: Number(e.target.value) }))}
                        className="w-full accent-blue-600 dark:accent-cyan-400"
                      />
                    </div>
                    <div>
                      <div className="mb-0.5 flex justify-between text-[11px] text-slate-700 dark:text-slate-300">
                        <span>{t('microscopyPro.gammaLabel')}</span>
                        <span className="font-mono tabular-nums">{enhancement.gamma.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        data-testid="microscopy-gamma-slider"
                        disabled={!activeSession}
                        min={0.2}
                        max={3.0}
                        step={0.05}
                        value={enhancement.gamma}
                        onChange={(e) => setEnhancement((p) => ({ ...p, gamma: Number(e.target.value) }))}
                        className="w-full accent-blue-600 dark:accent-cyan-400"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="microscopy-autostretch-btn"
                      disabled={!activeSession}
                      onClick={() => setEnhancement((p) => ({ ...p, autoStretch: !p.autoStretch }))}
                      className={`border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-45 ${
                        enhancement.autoStretch
                          ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {t('microscopyPro.autoStretchBtn')}
                    </button>
                    <button
                      type="button"
                      data-testid="microscopy-clahe-btn"
                      disabled={!activeSession}
                      onClick={() => setEnhancement((p) => ({ ...p, clahe: !p.clahe }))}
                      className={`border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-45 ${
                        enhancement.clahe
                          ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {t('microscopyPro.claheBtn')}
                    </button>
                    <button
                      type="button"
                      data-testid="microscopy-invert-btn"
                      disabled={!activeSession}
                      onClick={() => setEnhancement((p) => ({ ...p, invert: !p.invert }))}
                      className={`border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-45 ${
                        enhancement.invert
                          ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {t('subtools.image.invertLut')}
                    </button>
                    <button
                      type="button"
                      data-testid="microscopy-cropbar-btn"
                      disabled={!activeSession}
                      onClick={() => setEnhancement((p) => ({ ...p, cropBottomBar: !p.cropBottomBar }))}
                      className={`border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-45 ${
                        enhancement.cropBottomBar
                          ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {t('microscopyPro.cropBarBtn')}
                    </button>
                  </div>

                  {/* 5 Scientific LUTs */}
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {t('subtools.image.colormapLut')}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(['grayscale', 'cyan', 'thermal', 'viridis', 'gold'] as MicroscopyLutId[]).map((lut) => (
                        <button
                          key={lut}
                          type="button"
                          data-testid={`microscopy-lut-${lut}`}
                          disabled={!activeSession}
                          onClick={() => setEnhancement((p) => ({ ...p, lut }))}
                          className={`border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-45 ${
                            enhancement.lut === lut
                              ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {t(`microscopyPro.luts.${lut}`)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Scale Bar & Calibration */}
                  <div className="space-y-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {t('microscopyPro.scaleBarSection')} {scaleBarSpec ? `(${scaleBarSpec.label})` : ''}
                      </span>
                      <input
                        type="checkbox"
                        checked={showScaleBar}
                        onChange={(e) => setShowScaleBar(e.target.checked)}
                        aria-label={t('microscopyPro.scaleBarSection')}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          { id: 'bottom-right', key: 'microscopyPro.corners.br' },
                          { id: 'bottom-left', key: 'microscopyPro.corners.bl' },
                          { id: 'top-right', key: 'microscopyPro.corners.tr' },
                          { id: 'top-left', key: 'microscopyPro.corners.tl' },
                        ] as const
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          disabled={!activeSession}
                          onClick={() => setScaleBarCorner(c.id)}
                          className={`border px-1.5 py-0.5 text-[10.5px] disabled:opacity-45 ${
                            scaleBarCorner === c.id
                              ? 'border-slate-900 bg-slate-900 text-white dark:border-cyan-500 dark:bg-cyan-600'
                              : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {t(c.key)}
                        </button>
                      ))}
                    </div>
                    <label className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                      <span>{calibration.spaceMode === 'reciprocal' ? '1/nm per px' : 'nm per px'}</span>
                      <input
                        type="number"
                        disabled={!activeSession}
                        step={calibration.spaceMode === 'reciprocal' ? '0.001' : '0.01'}
                        min="0.0001"
                        value={calibration.spaceMode === 'reciprocal' ? calibration.invNmPerPx : calibration.nmPerPx}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v) || v <= 0) return;
                          setCalibration((c) =>
                            c.spaceMode === 'reciprocal' ? { ...c, invNmPerPx: v } : { ...c, nmPerPx: v }
                          );
                        }}
                        className="w-24 border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!activeSession}
                      onClick={() => setEnhancement({ ...DEFAULT_MICROSCOPY_ENHANCEMENT })}
                      className="w-full border border-slate-300 bg-slate-50 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {t('microscopyPro.resetEnhanceBtn')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* Summary Statistics */}
                  <div
                    data-testid="microscopy-stats-summary"
                    className="grid grid-cols-2 gap-1.5 border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] tabular-nums dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div>
                      <div className="text-[10px] text-slate-500">N / Mean</div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {measurementStats.n} · {measurementStats.mean} {measurementStats.unit}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">SD / Median</div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        ±{measurementStats.sd} / {measurementStats.median}
                      </div>
                    </div>
                    <div className="col-span-2 text-[10.5px] text-slate-500">
                      Min {measurementStats.min} – Max {measurementStats.max} {measurementStats.unit}
                    </div>
                  </div>

                  {/* Live Measurement Table */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        {t('microscopyPro.measurementListTitle')}
                      </span>
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="text-[10.5px] font-medium text-blue-600 hover:underline dark:text-cyan-400"
                      >
                        CSV
                      </button>
                    </div>
                    {measurementStats.rows.length === 0 ? (
                      <div className="border border-dashed border-slate-300 p-2 text-center text-[11px] text-slate-400 dark:border-slate-700">
                        {t('microscopyPro.noMeasurementsYet')}
                      </div>
                    ) : (
                      <div className="max-h-32 divide-y divide-slate-100 overflow-y-auto border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                        {measurementStats.rows.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setSelectedAnnId(r.id)}
                            className={`flex w-full items-center justify-between gap-2 px-2 py-1 text-left font-mono text-[10.5px] tabular-nums ${
                              selectedAnnId === r.id
                                ? 'bg-blue-50 text-blue-900 dark:bg-cyan-950/60 dark:text-cyan-200'
                                : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300'
                            }`}
                          >
                            <span className="truncate">{r.label}</span>
                            <span className="shrink-0 font-semibold">{r.formatted}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Real Pixel Otsu Particle Segmentation Controls & Summary */}
                  {particleResult && (
                    <div
                      data-testid="image-particle-summary"
                      className="space-y-2 border border-cyan-200 bg-cyan-50/60 p-2 text-xs dark:border-cyan-900 dark:bg-cyan-950/30"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {t('microscopyPro.realParticleTitle')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setParticleOverlayEnabled(false)}
                          className="text-[10px] text-slate-500 hover:text-slate-900"
                        >
                          {t('microscopyPro.hideInspector')}
                        </button>
                      </div>
                      <div className="font-mono text-[11px] text-cyan-800 tabular-nums dark:text-cyan-300">
                        N = {particleResult.count} · Mean = {particleResult.meanNm} ± {particleResult.sdNm} nm
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                        Otsu={particleResult.otsuThreshold} (Eff={particleResult.effectiveThreshold}) · Range:{' '}
                        {particleResult.minNm}–{particleResult.maxNm} nm
                      </div>

                      <div className="space-y-1.5 border-t border-cyan-200/70 pt-1.5 dark:border-cyan-900">
                        <div>
                          <div className="flex justify-between text-[10.5px] text-slate-600 dark:text-slate-300">
                            <span>{t('microscopyPro.otsuOffsetLabel')}</span>
                            <span className="font-mono tabular-nums">
                              {particleThreshOffset > 0 ? `+${particleThreshOffset}` : particleThreshOffset}
                            </span>
                          </div>
                          <input
                            type="range"
                            data-testid="microscopy-particle-offset-slider"
                            min={-60}
                            max={60}
                            value={particleThreshOffset}
                            onChange={(e) => setParticleThreshOffset(Number(e.target.value))}
                            className="w-full accent-cyan-600"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10.5px]">
                          <label className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={particleInvertPolarity}
                              onChange={(e) => setParticleInvertPolarity(e.target.checked)}
                            />
                            {t('microscopyPro.invertPolarityLabel')}
                          </label>
                          <label className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
                            <span>Min px²</span>
                            <input
                              type="number"
                              min={4}
                              max={2000}
                              value={particleMinAreaPx}
                              onChange={(e) =>
                                setParticleMinAreaPx(Math.max(4, Number(e.target.value) || 24))
                              }
                              className="w-12 border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-900"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Inline 2D-FFT Summary */}
                  {fftResult && calibration.spaceMode === 'real' && (
                    <div className="space-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        <span>{t('microscopyPro.fftTitle')}</span>
                        <button
                          type="button"
                          onClick={() => setFftModalOpen((v) => !v)}
                          className="text-[10.5px] font-medium text-cyan-700 hover:underline dark:text-cyan-400"
                        >
                          {fftModalOpen ? t('microscopyPro.hideInspector') : t('microscopyPro.openFftOverlay')}
                        </button>
                      </div>
                      <div className="font-mono text-[10.5px] tabular-nums text-slate-600 dark:text-slate-300">
                        {activeFftPeak
                          ? `Peak d_hkl = ${activeFftPeak.dSpacingNm.toFixed(3)} nm (${activeFftPeak.dSpacingAngstrom.toFixed(2)} Å)`
                          : '—'}
                      </div>
                    </div>
                  )}

                  {/* Ecosystem Dispatch Buttons */}
                  <div className="flex flex-col gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                    {onOpenInWorkbook && (
                      <button
                        type="button"
                        data-testid="image-send-workbook-btn"
                        disabled={!activeSession}
                        onClick={handleSendToWorkbook}
                        className="w-full border border-emerald-600 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-45 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200"
                      >
                        {t('microscopyPro.sendWorkbookBtn')}
                      </button>
                    )}
                    {onPlotInGraphStudio && (
                      <button
                        type="button"
                        data-testid="image-send-graph-btn"
                        disabled={!activeSession}
                        onClick={handleSendToGraphStudio}
                        className="w-full bg-cyan-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-cyan-700 disabled:opacity-45"
                      >
                        {t('microscopyPro.plotHistogramBtn')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Shared Workspace File Picker Modal */}
      <WorkspaceFilePickerModal
        open={vaultPickerOpen}
        title={t('microscopyPro.vaultPickerTitle')}
        acceptKinds={['microscopy', 'metadata']}
        acceptAttr=".tif,.tiff,.png,.jpg,.jpeg,.bmp,.webp,.dm3,.dm4,.txt"
        sampleOptions={vaultSampleOptions}
        onClose={() => setVaultPickerOpen(false)}
        onSelectFiles={(files) => void loadVaultFilesIntoSessions(files)}
        onSelectSample={(id) => loadSampleSession(id as MicroscopySamplePresetId)}
      />

      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`${(activeSession?.fileName.replace(/\.[^.]+$/, '') || 'micrograph').replace(/[^\w\u4e00-\u9fff-]+/g, '_')}_calibrated.tif`}
        extension=".tif"
        defaultFolderPath="/原始儀器數據"
        studioToolId="image_editor"
        mimeType="image/tiff"
        defaultTags={['Microscopy', 'Calibrated']}
        getPayload={() => {
          if (!activeSession || !enhancedFrame) {
            return { content: new Uint8Array(0) };
          }
          const w = activeSession.width;
          const h = effectiveHeight;
          const rawGray = new Uint8Array(w * h);
          for (let i = 0; i < w * h; i++) {
            const rIdx = i * 4;
            rawGray[i] = Math.round(
              0.299 * activeSession.rgba[rIdx] +
                0.587 * activeSession.rgba[rIdx + 1] +
                0.114 * activeSession.rgba[rIdx + 2]
            );
          }
          const { tiffBytes } = encodeStudioProjectTiff({
            width: w,
            height: h,
            rawGray,
            enhancedGray: enhancedFrame.grayscale,
            calibration,
            enhancement,
            annotations,
            scaleBarCorner,
          });
          return {
            content: tiffBytes,
            thumbnailUrl: activeSession.thumbnailUrl,
          };
        }}
        onSaved={(saved) => {
          setSaveToast(
            t('fileManager.savedSuccess', {
              name: saved.name,
              folder: saved.folderPath ?? '/原始儀器數據',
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
