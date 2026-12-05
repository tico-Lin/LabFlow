// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v11.0 — Photo Studio (Multi-Layer Raster & Publication Compositing Workstation)
 * Real-Data-First architecture:
 * - Clean launch stage (zero fake images auto-loaded)
 * - Open Local Images (.png/.jpg/.webp/.bmp/.svg/.tif/.tiff/.lfpsd.json), LabFileVault,
 *   LabAssetBus vector/raster layers, Blank Publication Canvas, Drag-and-Drop, Ctrl+V paste
 * - 10 Photoshop-style tools + Foreground Color Picker + 30-step Undo/Redo + Zoom
 * - Center checkerboard Canvas2D compositor supporting all 12 blend modes, non-destructive
 *   adjustments, layer masks, transform handles, Magic Wand selection & feathered cutout
 * - Right 3-tab Inspector (Layers | Adjust & Curve + Live RGB Histogram | FX & Canvas)
 * - Auto-collapses inspector in Tile 2-Up compactCanvasMode (<880px fit)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyLayerAdjustments,
  applyPhotoFilter,
  applySelectionClear,
  applySelectionToLayerMask,
  buildCurveLut,
  clonePhotoDocument,
  cloneStampStroke,
  computeRgbHistogram,
  createBlankPhotoDocument,
  createDefaultAdjustments,
  createRasterLayer,
  createRectSelectionMask,
  createSamplePhotoProject,
  createShapeLayer,
  createTextLayer,
  deserializePhotoProject,
  encodePngWithDpi,
  isDefaultAdjustments,
  magicWandSelect,
  paintBrushStroke,
  paintMaskStroke,
  PHOTO_BLEND_MODES,
  PHOTO_CANVAS_PRESETS,
  PhotoBackgroundMode,
  PhotoBlendMode,
  PhotoCurvePoint,
  PhotoDocument,
  PhotoLayer,
  PhotoLayerAdjustments,
  PhotoSamplePresetId,
  PhotoShapeKind,
  rgbToHex,
  serializePhotoProject,
} from '../engines/photoStudioEngine';
import { decodeRasterTiff } from '../engines/microscopyProEngine';
import {
  assetToRenderableDataUrl,
  getLabAssets,
  LabSharedAsset,
  publishLabAsset,
  subscribeLabAssets,
} from '../engines/labAssetBus';
import {
  getFileExtension,
  importBrowserFilesToVault,
  LabVaultFile,
  registerVaultFiles,
} from '../engines/labFileVault';
import { WorkspaceFilePickerModal } from './WorkspaceFilePickerModal';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';
import { useI18n } from '../i18n/I18nContext';

type PhotoToolId =
  | 'move'
  | 'marquee'
  | 'wand'
  | 'crop'
  | 'brush'
  | 'eraser'
  | 'clone'
  | 'eyedropper'
  | 'text'
  | 'shape';

type InspectorTabId = 'layers' | 'adjust' | 'fx';

interface PhotoStudioWindowProps {
  compactCanvasMode?: boolean;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

const MAX_UNDO_STEPS = 30;

function mapBlendModeToCanvasOp(mode: PhotoBlendMode): GlobalCompositeOperation {
  if (mode === 'normal') return 'source-over';
  return mode as GlobalCompositeOperation;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function decodeImageUrlToRgba(
  url: string,
  maxDim = 2400
): Promise<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let w = img.naturalWidth || img.width || 640;
      let h = img.naturalHeight || img.height || 480;
      // Scale SVG with tiny intrinsic size up for sharp compositing
      if (w < 300 && h < 300 && url.startsWith('data:image/svg+xml')) {
        const scale = Math.min(2.5, 640 / Math.max(w, h));
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }
      if (w > maxDim || h > maxDim) {
        const scale = maxDim / Math.max(w, h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
      }
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas 2D unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      resolve({ width: w, height: h, rgba: new Uint8ClampedArray(imgData.data) });
    };
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = url;
  });
}

async function decodeBytesToRgba(
  fileName: string,
  bytes: Uint8Array
): Promise<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  const ext = getFileExtension(fileName);
  if (ext === 'tif' || ext === 'tiff') {
    const decoded = await decodeRasterTiff(bytes);
    if (!decoded.ok) {
      throw new Error(decoded.reason || `Unsupported TIFF encoding in ${fileName}`);
    }
    return {
      width: decoded.width,
      height: decoded.height,
      rgba: decoded.rgba,
    };
  }
  const mime =
    ext === 'svg'
      ? 'image/svg+xml'
      : ext === 'jpg' || ext === 'jpeg'
        ? 'image/jpeg'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'bmp'
            ? 'image/bmp'
            : 'image/png';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    return await decodeImageUrlToRgba(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function buildLayerThumbnailUrl(layer: PhotoLayer): string | null {
  if (layer.kind !== 'raster' || !layer.rgba || typeof document === 'undefined') return null;
  const tw = 36;
  const th = 28;
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = layer.width;
  srcCanvas.height = layer.height;
  const sctx = srcCanvas.getContext('2d');
  if (!sctx) return null;
  const imgData = sctx.createImageData(layer.width, layer.height);
  imgData.data.set(layer.rgba);
  sctx.putImageData(imgData, 0, 0);

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = tw;
  dstCanvas.height = th;
  const dctx = dstCanvas.getContext('2d');
  if (!dctx) return null;
  dctx.drawImage(srcCanvas, 0, 0, tw, th);
  return dstCanvas.toDataURL('image/png');
}

function renderDocumentToCanvas(
  doc: PhotoDocument,
  targetCanvas: HTMLCanvasElement,
  adjustedCache: Map<
    string,
    {
      rgbaRef: Uint8ClampedArray;
      adjKey: string;
      maskRef?: Uint8Array;
      canvas: HTMLCanvasElement;
    }
  >
): void {
  if (targetCanvas.width !== doc.width || targetCanvas.height !== doc.height) {
    targetCanvas.width = doc.width;
    targetCanvas.height = doc.height;
  }
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, doc.width, doc.height);

  if (doc.background === 'white') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, doc.width, doc.height);
  } else if (doc.background === 'dark') {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, doc.width, doc.height);
  }

  for (const layer of doc.layers) {
    if (!layer.visible || layer.opacity <= 0) continue;

    ctx.save();
    ctx.globalAlpha = layer.opacity;
    ctx.globalCompositeOperation = mapBlendModeToCanvasOp(layer.blendMode);

    if (layer.kind === 'raster' && layer.rgba) {
      const adjKey = isDefaultAdjustments(layer.adjustments)
        ? 'default'
        : JSON.stringify(layer.adjustments);
      let cached = adjustedCache.get(layer.id);
      if (
        !cached ||
        cached.rgbaRef !== layer.rgba ||
        cached.adjKey !== adjKey ||
        cached.maskRef !== layer.maskAlpha ||
        cached.canvas.width !== layer.width ||
        cached.canvas.height !== layer.height
      ) {
        const processed = applyLayerAdjustments(
          layer.rgba,
          layer.width,
          layer.height,
          layer.adjustments
        );
        if (layer.maskAlpha && layer.maskAlpha.length === layer.width * layer.height) {
          for (let p = 0; p < layer.maskAlpha.length; p++) {
            const idx = p * 4 + 3;
            processed[idx] = Math.round((processed[idx] * layer.maskAlpha[p]) / 255);
          }
        }
        const off = document.createElement('canvas');
        off.width = layer.width;
        off.height = layer.height;
        const octx = off.getContext('2d');
        if (octx) {
          const imgData = octx.createImageData(layer.width, layer.height);
          imgData.data.set(processed);
          octx.putImageData(imgData, 0, 0);
        }
        cached = {
          rgbaRef: layer.rgba,
          adjKey,
          maskRef: layer.maskAlpha,
          canvas: off,
        };
        adjustedCache.set(layer.id, cached);
      }

      const drawW = Math.max(1, layer.width * (layer.scaleX || 1));
      const drawH = Math.max(1, layer.height * (layer.scaleY || 1));
      ctx.drawImage(cached.canvas, layer.x, layer.y, drawW, drawH);
    } else if (layer.kind === 'text') {
      const fs = Math.round((layer.fontSize ?? 32) * (layer.scaleY || 1));
      ctx.font = `${layer.fontWeight === 'bold' ? '700' : '400'} ${fs}px Inter, system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      if (layer.strokeWidth && layer.strokeWidth > 0 && layer.strokeColor && layer.strokeColor !== 'transparent') {
        ctx.lineWidth = layer.strokeWidth;
        ctx.strokeStyle = layer.strokeColor;
        ctx.strokeText(layer.text ?? '', layer.x, layer.y);
      }
      ctx.fillStyle = layer.color ?? '#0f172a';
      ctx.fillText(layer.text ?? '', layer.x, layer.y);
    } else if (layer.kind === 'shape') {
      const sw = layer.width * (layer.scaleX || 1);
      const sh = layer.height * (layer.scaleY || 1);
      const lw = layer.strokeWidth ?? 3;
      ctx.lineWidth = lw;
      ctx.strokeStyle = layer.strokeColor ?? '#0284c7';
      ctx.fillStyle = layer.fillColor ?? 'transparent';

      if (layer.shapeKind === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(
          layer.x + sw / 2,
          layer.y + sh / 2,
          Math.abs(sw / 2),
          Math.abs(sh / 2),
          0,
          0,
          Math.PI * 2
        );
        if (layer.fillColor && layer.fillColor !== 'transparent') ctx.fill();
        if (lw > 0) ctx.stroke();
      } else if (layer.shapeKind === 'arrow') {
        const x1 = layer.x;
        const y1 = layer.y + sh / 2;
        const x2 = layer.x + sw;
        const y2 = layer.y + sh / 2;
        const headLen = Math.min(24, Math.max(10, sw * 0.22));
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2 - headLen * 0.6, y2);
        ctx.stroke();

        ctx.fillStyle = layer.strokeColor ?? '#0284c7';
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - headLen, y2 - headLen * 0.55);
        ctx.lineTo(x2 - headLen, y2 + headLen * 0.55);
        ctx.closePath();
        ctx.fill();
      } else {
        if (layer.fillColor && layer.fillColor !== 'transparent') {
          ctx.fillRect(layer.x, layer.y, sw, sh);
        }
        if (lw > 0) {
          ctx.strokeRect(layer.x, layer.y, sw, sh);
        }
      }
    }

    ctx.restore();
  }
}

export const PhotoStudioWindow: React.FC<PhotoStudioWindowProps> = ({
  compactCanvasMode = false,
  incomingVaultFile = null,
}) => {
  const { t } = useI18n();

  // Document & Undo/Redo stacks
  const [doc, setDoc] = useState<PhotoDocument | null>(null);
  const [undoStack, setUndoStack] = useState<PhotoDocument[]>([]);
  const [redoStack, setRedoStack] = useState<PhotoDocument[]>([]);

  // Tool & interaction state
  const [activeTool, setActiveTool] = useState<PhotoToolId>('move');
  const [fgColor, setFgColor] = useState<string>('#0284c7');
  const [editingMask, setEditingMask] = useState<boolean>(false);
  const [maskPaintValue, setMaskPaintValue] = useState<0 | 255>(0);
  const [brushSize, setBrushSize] = useState<number>(22);
  const [brushHardness, setBrushHardness] = useState<number>(0.75);
  const [brushOpacity, setBrushOpacity] = useState<number>(1);
  const [wandTolerance, setWandTolerance] = useState<number>(28);
  const [wandFeather, setWandFeather] = useState<number>(1);
  const [wandContiguous, setWandContiguous] = useState<boolean>(true);
  const [textDraft, setTextDraft] = useState<string>('Fig. 1a');
  const [textSize, setTextSize] = useState<number>(28);
  const [textBold, setTextBold] = useState<boolean>(true);
  const [shapeKind, setShapeKind] = useState<PhotoShapeKind>('arrow');
  const [shapeStrokeWidth, setShapeStrokeWidth] = useState<number>(3);
  const [shapeFill, setShapeFill] = useState<boolean>(false);
  const [cropAspect, setCropAspect] = useState<'free' | '1:1' | '4:3' | '16:9'>('free');

  // Selection & clone source state (coordinates in document pixels)
  const [selectionMask, setSelectionMask] = useState<{
    layerId: string;
    width: number;
    height: number;
    mask: Uint8Array;
    pixelCount: number;
  } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null
  );
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);

  // FX parameter controls
  const [blurRadius, setBlurRadius] = useState<number>(3);
  const [sharpenAmount, setSharpenAmount] = useState<number>(1.2);
  const [sharpenRadius, setSharpenRadius] = useState<number>(2);

  // View & UI chrome state
  const [zoom, setZoom] = useState<number>(1);
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('layers');
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() => !compactCanvasMode);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [renamingLayerId, setRenamingLayerId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  // Modals & Popovers
  const [vaultPickerOpen, setVaultPickerOpen] = useState<boolean>(false);
  const [sampleMenuOpen, setSampleMenuOpen] = useState<boolean>(false);
  const [assetMenuOpen, setAssetMenuOpen] = useState<boolean>(false);
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [newCanvasOpen, setNewCanvasOpen] = useState<boolean>(false);
  const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [newWidth, setNewWidth] = useState<number>(1004);
  const [newHeight, setNewHeight] = useState<number>(750);
  const [newDpi, setNewDpi] = useState<number>(300);
  const [newBg, setNewBg] = useState<PhotoBackgroundMode>('transparent');

  // Shared LabAssetBus subscription
  const [sharedAssets, setSharedAssets] = useState<LabSharedAsset[]>(() => getLabAssets());

  // Refs for canvas rendering & pointer interactions
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const adjustedCacheRef = useRef(
    new Map<
      string,
      {
        rgbaRef: Uint8ClampedArray;
        adjKey: string;
        maskRef?: Uint8Array;
        canvas: HTMLCanvasElement;
      }
    >()
  );
  const pointerStateRef = useRef<{
    active: boolean;
    mode:
      | 'none'
      | 'move'
      | 'resize-br'
      | 'marquee'
      | 'crop'
      | 'brush'
      | 'clone'
      | 'shape';
    startDocX: number;
    startDocY: number;
    origLayerX: number;
    origLayerY: number;
    origScaleX: number;
    origScaleY: number;
    strokePoints: Array<{ x: number; y: number }>;
    snapshotBeforeStroke: PhotoDocument | null;
    workingDoc: PhotoDocument | null;
  }>({
    active: false,
    mode: 'none',
    startDocX: 0,
    startDocY: 0,
    origLayerX: 0,
    origLayerY: 0,
    origScaleX: 1,
    origScaleY: 1,
    strokePoints: [],
    snapshotBeforeStroke: null,
    workingDoc: null,
  });

  // Curve drag state
  const [draggingCurveIdx, setDraggingCurveIdx] = useState<number | null>(null);
  const curveSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    return subscribeLabAssets((assets) => setSharedAssets(assets));
  }, []);

  useEffect(() => {
    setInspectorOpen(!compactCanvasMode);
  }, [compactCanvasMode]);

  // Auto-refit zoom smoothly when switching between Tabbed and Tile 2-Up layouts
  useEffect(() => {
    if (!doc) return;
    const timer = window.setTimeout(() => {
      const stage = stageRef.current;
      if (!stage) return;
      const availW = Math.max(240, stage.clientWidth - 28);
      const availH = Math.max(220, stage.clientHeight - 28);
      const ratio = Math.min(1, availW / doc.width, availH / doc.height);
      const nextZoom = Math.max(0.25, Math.min(2, Math.floor(ratio * 20) / 20));
      setZoom(nextZoom);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [compactCanvasMode, doc?.id]);

  const showToast = useCallback((msg: string) => {
    setStatusNotice(msg);
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = window.setTimeout(() => setStatusNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  // History helper
  const commitDoc = useCallback(
    (nextDoc: PhotoDocument, pushHistory = true) => {
      setDoc((prev) => {
        if (prev && pushHistory) {
          const snap = clonePhotoDocument(prev);
          setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), snap]);
          setRedoStack([]);
        }
        return nextDoc;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0 || !doc) return u;
      const previous = u[u.length - 1];
      setRedoStack((r) => [...r.slice(-(MAX_UNDO_STEPS - 1)), clonePhotoDocument(doc)]);
      setDoc(previous);
      setSelectionMask(null);
      return u.slice(0, -1);
    });
  }, [doc]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0 || !doc) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), clonePhotoDocument(doc)]);
      setDoc(next);
      setSelectionMask(null);
      return r.slice(0, -1);
    });
  }, [doc]);

  const activeLayer = useMemo(() => {
    if (!doc) return null;
    return (
      doc.layers.find((l) => l.id === doc.activeLayerId) ??
      doc.layers[doc.layers.length - 1] ??
      null
    );
  }, [doc]);

  // Compute fit zoom when opening a new document
  const computeFitZoom = useCallback(
    (docW: number, docH: number) => {
      const stage = stageRef.current;
      const availW = stage ? Math.max(280, stage.clientWidth - 40) : compactCanvasMode ? 480 : 720;
      const availH = stage ? Math.max(240, stage.clientHeight - 40) : 520;
      const ratio = Math.min(1, availW / docW, availH / docH);
      return Math.max(0.25, Math.min(2, Math.round(ratio * 20) / 20));
    },
    [compactCanvasMode]
  );

  const openOrStackRaster = useCallback(
    (
      name: string,
      width: number,
      height: number,
      rgba: Uint8ClampedArray,
      meta?: { sourceAssetId?: string; sourceAssetVersion?: number; sourceFileName?: string }
    ) => {
      setDoc((prev) => {
        if (!prev) {
          const base = createRasterLayer({
            name,
            width,
            height,
            rgba,
            ...meta,
          });
          const created: PhotoDocument = {
            id: `pdoc-${Date.now().toString(36)}`,
            title: name.replace(/\.[^.]+$/, '') || 'Untitled Image',
            width,
            height,
            dpi: 300,
            background: 'transparent',
            layers: [base],
            activeLayerId: base.id,
          };
          setUndoStack([]);
          setRedoStack([]);
          setZoom(computeFitZoom(width, height));
          return created;
        }
        // Stack as new centered layer on existing document
        const snap = clonePhotoDocument(prev);
        setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), snap]);
        setRedoStack([]);
        const fitScale =
          width > prev.width || height > prev.height
            ? Math.min(prev.width / width, prev.height / height) * 0.85
            : 1;
        const drawW = width * fitScale;
        const drawH = height * fitScale;
        const layer = createRasterLayer({
          name,
          width,
          height,
          rgba,
          x: Math.round((prev.width - drawW) / 2),
          y: Math.round((prev.height - drawH) / 2),
          ...meta,
        });
        layer.scaleX = fitScale;
        layer.scaleY = fitScale;
        return {
          ...prev,
          layers: [...prev.layers, layer],
          activeLayerId: layer.id,
        };
      });
    },
    [computeFitZoom]
  );

  // Import local files (PNG/JPG/WEBP/BMP/SVG/TIFF + .lfpsd.json)
  const handleImportLocalFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const projectFiles = files.filter(
        (f) =>
          f.name.toLowerCase().endsWith('.lfpsd.json') ||
          f.name.toLowerCase().endsWith('.lfpsd') ||
          f.name.toLowerCase().endsWith('.json')
      );
      const imageFiles = files.filter((f) => !projectFiles.includes(f));

      if (projectFiles.length > 0) {
        try {
          const text = await projectFiles[0].text();
          const loaded = deserializePhotoProject(text);
          setDoc(loaded);
          setUndoStack([]);
          setRedoStack([]);
          setSelectionMask(null);
          setZoom(computeFitZoom(loaded.width, loaded.height));
          showToast(t('photoStudio.toastProjectLoaded', { name: loaded.title }));
          return;
        } catch {
          showToast(t('photoStudio.toastInvalidFile'));
        }
      }

      if (imageFiles.length > 0) {
        const vaultRecords = await importBrowserFilesToVault(imageFiles, 'local-upload');
        let loadedCount = 0;
        for (const rec of vaultRecords) {
          if (!rec.bytes) continue;
          try {
            const decoded = await decodeBytesToRgba(rec.name, rec.bytes);
            openOrStackRaster(rec.name, decoded.width, decoded.height, decoded.rgba, {
              sourceFileName: rec.name,
            });
            loadedCount++;
          } catch {
            // Skip unreadable image
          }
        }
        if (loadedCount > 0) {
          showToast(t('photoStudio.toastImportedLayers', { count: loadedCount }));
        } else {
          showToast(t('photoStudio.toastInvalidFile'));
        }
      }
    },
    [computeFitZoom, openOrStackRaster, showToast, t]
  );

  // Import from LabFileVault modal or incoming dispatch
  const handleLoadVaultFiles = useCallback(
    async (files: LabVaultFile[]) => {
      let count = 0;
      for (const f of files) {
        try {
          if (f.bytes) {
            const decoded = await decodeBytesToRgba(f.name, f.bytes);
            openOrStackRaster(f.name, decoded.width, decoded.height, decoded.rgba, {
              sourceFileName: f.name,
            });
            count++;
          } else if (f.thumbnailUrl) {
            const decoded = await decodeImageUrlToRgba(f.thumbnailUrl);
            openOrStackRaster(f.name, decoded.width, decoded.height, decoded.rgba, {
              sourceFileName: f.name,
            });
            count++;
          }
        } catch {
          // ignore non-image vault entry
        }
      }
      if (count > 0) {
        showToast(t('photoStudio.toastImportedLayers', { count }));
      }
    },
    [openOrStackRaster, showToast, t]
  );

  // Consume incoming vault file dispatch from Project Explorer
  const lastHandledNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastHandledNonceRef.current) return;
    lastHandledNonceRef.current = incomingVaultFile.nonce;
    void handleLoadVaultFiles([incomingVaultFile.file]);
  }, [incomingVaultFile, handleLoadVaultFiles]);

  // Import from Global LabAssetBus (Graph SVG, ChemDraw SVG, Microscopy raster)
  const handleImportSharedAsset = useCallback(
    async (asset: LabSharedAsset) => {
      setAssetMenuOpen(false);
      const dataUrl = assetToRenderableDataUrl(asset);
      if (!dataUrl) {
        showToast(t('photoStudio.toastAssetNotVisual'));
        return;
      }
      try {
        const decoded = await decodeImageUrlToRgba(dataUrl);
        openOrStackRaster(
          `${asset.title} (${asset.sourceTool})`,
          decoded.width,
          decoded.height,
          decoded.rgba,
          {
            sourceAssetId: asset.id,
            sourceAssetVersion: asset.version,
          }
        );
        showToast(t('photoStudio.toastAssetImported', { title: asset.title }));
      } catch {
        showToast(t('photoStudio.toastInvalidFile'));
      }
    },
    [openOrStackRaster, showToast, t]
  );

  // Create Blank Canvas
  const handleCreateBlankCanvas = useCallback(() => {
    const fresh = createBlankPhotoDocument({
      title: t('photoStudio.defaultDocTitle'),
      width: newWidth,
      height: newHeight,
      dpi: newDpi,
      background: newBg,
      baseLayerName: t('photoStudio.backgroundLayer'),
    });
    setDoc(fresh);
    setUndoStack([]);
    setRedoStack([]);
    setSelectionMask(null);
    setNewCanvasOpen(false);
    setZoom(computeFitZoom(fresh.width, fresh.height));
  }, [computeFitZoom, newBg, newDpi, newHeight, newWidth, t]);

  // Load Secondary Sample Project
  const handleLoadSample = useCallback(
    (preset: PhotoSamplePresetId) => {
      setSampleMenuOpen(false);
      const sample = createSamplePhotoProject(preset);
      setDoc(sample);
      setUndoStack([]);
      setRedoStack([]);
      setSelectionMask(null);
      setMarqueeRect(null);
      setCropRect(null);
      setZoom(computeFitZoom(sample.width, sample.height));
      showToast(t('photoStudio.toastSampleLoaded', { name: sample.title }));
    },
    [computeFitZoom, showToast, t]
  );

  // Clipboard Ctrl+V paste + keyboard shortcuts (Ctrl+Z / Ctrl+Y / Tool keys)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const f = items[i].getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void handleImportLocalFiles(imageFiles);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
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
      if (!doc || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const map: Record<string, PhotoToolId> = {
        v: 'move',
        m: 'marquee',
        w: 'wand',
        c: 'crop',
        b: 'brush',
        e: 'eraser',
        s: 'clone',
        i: 'eyedropper',
        t: 'text',
        u: 'shape',
      };
      if (map[key]) {
        setActiveTool(map[key]);
      } else if (key === 'escape') {
        setSelectionMask(null);
        setMarqueeRect(null);
        setCropRect(null);
      }
    };

    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [doc, handleImportLocalFiles, handleRedo, handleUndo]);

  // Render composite canvas + overlay pass whenever doc / selection / active tool changes
  useEffect(() => {
    const mainCanvas = canvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    if (!doc || !mainCanvas || !overlayCanvas) return;

    renderDocumentToCanvas(doc, mainCanvas, adjustedCacheRef.current);

    if (overlayCanvas.width !== doc.width || overlayCanvas.height !== doc.height) {
      overlayCanvas.width = doc.width;
      overlayCanvas.height = doc.height;
    }
    const octx = overlayCanvas.getContext('2d');
    if (!octx) return;
    octx.clearRect(0, 0, doc.width, doc.height);

    // Draw Magic Wand selection highlight
    if (selectionMask) {
      const layer = doc.layers.find((l) => l.id === selectionMask.layerId);
      if (layer) {
        const selCanvas = document.createElement('canvas');
        selCanvas.width = selectionMask.width;
        selCanvas.height = selectionMask.height;
        const sctx = selCanvas.getContext('2d');
        if (sctx) {
          const imgData = sctx.createImageData(selectionMask.width, selectionMask.height);
          const data = imgData.data;
          const m = selectionMask.mask;
          for (let y = 0; y < selectionMask.height; y++) {
            for (let x = 0; x < selectionMask.width; x++) {
              const p = y * selectionMask.width + x;
              if (m[p] === 0) continue;
              const isEdge =
                x === 0 ||
                y === 0 ||
                x === selectionMask.width - 1 ||
                y === selectionMask.height - 1 ||
                m[p - 1] === 0 ||
                m[p + 1] === 0 ||
                m[p - selectionMask.width] === 0 ||
                m[p + selectionMask.width] === 0;
              const idx = p * 4;
              if (isEdge) {
                data[idx] = 6;
                data[idx + 1] = 182;
                data[idx + 2] = 212;
                data[idx + 3] = 240;
              } else {
                data[idx] = 56;
                data[idx + 1] = 189;
                data[idx + 2] = 248;
                data[idx + 3] = 52;
              }
            }
          }
          sctx.putImageData(imgData, 0, 0);
          octx.drawImage(
            selCanvas,
            layer.x,
            layer.y,
            layer.width * (layer.scaleX || 1),
            layer.height * (layer.scaleY || 1)
          );
        }
      }
    }

    // Draw Marquee rectangle
    if (marqueeRect && Math.abs(marqueeRect.w) > 2 && Math.abs(marqueeRect.h) > 2) {
      octx.save();
      octx.strokeStyle = '#06b6d4';
      octx.lineWidth = Math.max(1.5, 1.5 / zoom);
      octx.setLineDash([6 / zoom, 4 / zoom]);
      octx.strokeRect(marqueeRect.x, marqueeRect.y, marqueeRect.w, marqueeRect.h);
      octx.fillStyle = 'rgba(6, 182, 212, 0.12)';
      octx.fillRect(marqueeRect.x, marqueeRect.y, marqueeRect.w, marqueeRect.h);
      octx.restore();
    }

    // Draw Crop rectangle
    if (cropRect && Math.abs(cropRect.w) > 4 && Math.abs(cropRect.h) > 4) {
      const rx = Math.min(cropRect.x, cropRect.x + cropRect.w);
      const ry = Math.min(cropRect.y, cropRect.y + cropRect.h);
      const rw = Math.abs(cropRect.w);
      const rh = Math.abs(cropRect.h);
      octx.save();
      octx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      octx.fillRect(0, 0, doc.width, ry);
      octx.fillRect(0, ry + rh, doc.width, doc.height - (ry + rh));
      octx.fillRect(0, ry, rx, rh);
      octx.fillRect(rx + rw, ry, doc.width - (rx + rw), rh);
      octx.strokeStyle = '#f8fafc';
      octx.lineWidth = Math.max(2, 2 / zoom);
      octx.strokeRect(rx, ry, rw, rh);
      octx.restore();
    }

    // Draw active layer transform bounding box & 4 handles when Move tool is active
    if (activeTool === 'move' && activeLayer && activeLayer.visible) {
      const lw = activeLayer.width * (activeLayer.scaleX || 1);
      const lh = activeLayer.height * (activeLayer.scaleY || 1);
      octx.save();
      octx.strokeStyle = '#0284c7';
      octx.lineWidth = Math.max(1.5, 1.5 / zoom);
      octx.setLineDash([5 / zoom, 3 / zoom]);
      octx.strokeRect(activeLayer.x, activeLayer.y, lw, lh);
      octx.setLineDash([]);
      const hs = Math.max(6, 8 / zoom);
      const corners = [
        [activeLayer.x, activeLayer.y],
        [activeLayer.x + lw, activeLayer.y],
        [activeLayer.x, activeLayer.y + lh],
        [activeLayer.x + lw, activeLayer.y + lh],
      ];
      octx.fillStyle = '#ffffff';
      for (const [cx, cy] of corners) {
        octx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
        octx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
      }
      octx.restore();
    }

    // Draw Clone Stamp source crosshair
    if (activeTool === 'clone' && cloneSource) {
      octx.save();
      octx.strokeStyle = '#f97316';
      octx.lineWidth = Math.max(1.5, 1.5 / zoom);
      const r = Math.max(8, 10 / zoom);
      octx.beginPath();
      octx.moveTo(cloneSource.x - r, cloneSource.y);
      octx.lineTo(cloneSource.x + r, cloneSource.y);
      octx.moveTo(cloneSource.x, cloneSource.y - r);
      octx.lineTo(cloneSource.x, cloneSource.y + r);
      octx.stroke();
      octx.restore();
    }
  }, [doc, activeLayer, activeTool, selectionMask, marqueeRect, cropRect, cloneSource, zoom]);

  // Helper: convert mouse event to document coordinates
  const getDocCoords = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>): { x: number; y: number } => {
      const canvas = overlayCanvasRef.current;
      if (!canvas || !doc) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * doc.width;
      const y = ((e.clientY - rect.top) / rect.height) * doc.height;
      return { x, y };
    },
    [doc]
  );

  // Layer update helper
  const updateActiveLayer = useCallback(
    (updater: (layer: PhotoLayer) => PhotoLayer, pushHistory = true) => {
      if (!doc || !activeLayer) return;
      const next: PhotoDocument = {
        ...doc,
        layers: doc.layers.map((l) => (l.id === activeLayer.id ? updater(l) : l)),
      };
      commitDoc(next, pushHistory);
    },
    [activeLayer, commitDoc, doc]
  );

  const updateActiveAdjustments = useCallback(
    (patch: Partial<PhotoLayerAdjustments>) => {
      if (!doc || !activeLayer) return;
      setDoc((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          layers: prev.layers.map((l) =>
            l.id === activeLayer.id
              ? { ...l, adjustments: { ...l.adjustments, ...patch } }
              : l
          ),
        };
      });
    },
    [activeLayer, doc]
  );

  // Canvas pointer handlers
  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!doc) return;
    const pt = getDocCoords(e);
    setCursorCoords({ x: Math.round(pt.x), y: Math.round(pt.y) });

    if (activeTool === 'eyedropper') {
      const mainCanvas = canvasRef.current;
      const ctx = mainCanvas?.getContext('2d');
      if (ctx) {
        const px = Math.max(0, Math.min(doc.width - 1, Math.floor(pt.x)));
        const py = Math.max(0, Math.min(doc.height - 1, Math.floor(pt.y)));
        const data = ctx.getImageData(px, py, 1, 1).data;
        const hex = rgbToHex(data[0], data[1], data[2]);
        setFgColor(hex);
        showToast(`${t('photoStudio.sampledColor')}: ${hex.toUpperCase()}`);
      }
      return;
    }

    if (activeTool === 'text') {
      const layer = createTextLayer({
        text: textDraft.trim() || 'Label',
        x: Math.round(pt.x),
        y: Math.round(pt.y),
        fontSize: textSize,
        fontWeight: textBold ? 'bold' : 'normal',
        color: fgColor,
      });
      commitDoc({
        ...doc,
        layers: [...doc.layers, layer],
        activeLayerId: layer.id,
      });
      setActiveTool('move');
      return;
    }

    if (activeTool === 'wand') {
      if (!activeLayer || activeLayer.kind !== 'raster' || !activeLayer.rgba) {
        showToast(t('photoStudio.toastSelectRasterLayer'));
        return;
      }
      const lx = Math.floor((pt.x - activeLayer.x) / (activeLayer.scaleX || 1));
      const ly = Math.floor((pt.y - activeLayer.y) / (activeLayer.scaleY || 1));
      if (lx < 0 || ly < 0 || lx >= activeLayer.width || ly >= activeLayer.height) {
        setSelectionMask(null);
        return;
      }
      const mask = magicWandSelect(activeLayer.rgba, activeLayer.width, activeLayer.height, lx, ly, {
        tolerance: wandTolerance,
        contiguous: wandContiguous,
      });
      let pixelCount = 0;
      for (let i = 0; i < mask.length; i++) {
        if (mask[i] > 0) pixelCount++;
      }
      setSelectionMask({
        layerId: activeLayer.id,
        width: activeLayer.width,
        height: activeLayer.height,
        mask,
        pixelCount,
      });
      setMarqueeRect(null);
      return;
    }

    if (activeTool === 'clone' && e.altKey) {
      setCloneSource({ x: Math.round(pt.x), y: Math.round(pt.y) });
      showToast(t('photoStudio.toastCloneSourceSet', { x: Math.round(pt.x), y: Math.round(pt.y) }));
      return;
    }

    if (activeTool === 'marquee') {
      setSelectionMask(null);
      setMarqueeRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      pointerStateRef.current = {
        ...pointerStateRef.current,
        active: true,
        mode: 'marquee',
        startDocX: pt.x,
        startDocY: pt.y,
      };
      return;
    }

    if (activeTool === 'crop') {
      setCropRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      pointerStateRef.current = {
        ...pointerStateRef.current,
        active: true,
        mode: 'crop',
        startDocX: pt.x,
        startDocY: pt.y,
      };
      return;
    }

    if (activeTool === 'shape') {
      const shape = createShapeLayer({
        shapeKind,
        x: Math.round(pt.x),
        y: Math.round(pt.y),
        width: 12,
        height: 12,
        fillColor: shapeFill ? fgColor : 'transparent',
        strokeColor: fgColor,
        strokeWidth: shapeStrokeWidth,
      });
      const snap = clonePhotoDocument(doc);
      const nextDoc: PhotoDocument = {
        ...doc,
        layers: [...doc.layers, shape],
        activeLayerId: shape.id,
      };
      setDoc(nextDoc);
      pointerStateRef.current = {
        ...pointerStateRef.current,
        active: true,
        mode: 'shape',
        startDocX: pt.x,
        startDocY: pt.y,
        snapshotBeforeStroke: snap,
        workingDoc: nextDoc,
      };
      return;
    }

    if (!activeLayer || activeLayer.locked) return;

    if (activeTool === 'move') {
      const lw = activeLayer.width * (activeLayer.scaleX || 1);
      const lh = activeLayer.height * (activeLayer.scaleY || 1);
      const handleRadius = Math.max(12, 16 / zoom);
      const nearBR =
        Math.hypot(pt.x - (activeLayer.x + lw), pt.y - (activeLayer.y + lh)) <= handleRadius;
      pointerStateRef.current = {
        ...pointerStateRef.current,
        active: true,
        mode: nearBR ? 'resize-br' : 'move',
        startDocX: pt.x,
        startDocY: pt.y,
        origLayerX: activeLayer.x,
        origLayerY: activeLayer.y,
        origScaleX: activeLayer.scaleX || 1,
        origScaleY: activeLayer.scaleY || 1,
        snapshotBeforeStroke: clonePhotoDocument(doc),
        workingDoc: doc,
      };
      return;
    }

    if (activeTool === 'brush' || activeTool === 'eraser' || activeTool === 'clone') {
      if (activeLayer.kind !== 'raster' || !activeLayer.rgba) {
        showToast(t('photoStudio.toastSelectRasterLayer'));
        return;
      }
      if (activeTool === 'clone' && !cloneSource) {
        showToast(t('photoStudio.toastCloneSourcePrompt'));
        return;
      }
      const lx = (pt.x - activeLayer.x) / (activeLayer.scaleX || 1);
      const ly = (pt.y - activeLayer.y) / (activeLayer.scaleY || 1);
      const snap = clonePhotoDocument(doc);
      pointerStateRef.current = {
        ...pointerStateRef.current,
        active: true,
        mode: activeTool === 'clone' ? 'clone' : 'brush',
        startDocX: lx,
        startDocY: ly,
        strokePoints: [{ x: lx, y: ly }],
        snapshotBeforeStroke: snap,
        workingDoc: doc,
      };
      // Apply initial dab immediately
      applyIncrementalStroke(doc, activeLayer.id, [{ x: lx, y: ly }], { x: lx, y: ly });
    }
  };

  const applyIncrementalStroke = (
    baseDoc: PhotoDocument,
    layerId: string,
    pts: Array<{ x: number; y: number }>,
    dstOrigin: { x: number; y: number }
  ) => {
    setDoc((curr) => {
      if (!curr) return curr;
      return {
        ...curr,
        layers: curr.layers.map((l) => {
          if (l.id !== layerId || l.kind !== 'raster' || !l.rgba) return l;
          if (activeTool === 'clone' && cloneSource) {
            const srcX = (cloneSource.x - l.x) / (l.scaleX || 1);
            const srcY = (cloneSource.y - l.y) / (l.scaleY || 1);
            const updated = cloneStampStroke(
              l.rgba,
              l.width,
              l.height,
              { x: srcX, y: srcY },
              dstOrigin,
              pts,
              { size: brushSize, hardness: brushHardness, opacity: brushOpacity }
            );
            return { ...l, rgba: updated };
          }
          if (editingMask && activeTool === 'brush') {
            const baseMask = l.maskAlpha ?? new Uint8Array(l.width * l.height).fill(255);
            const updatedMask = paintMaskStroke(baseMask, l.width, l.height, pts, {
              value: maskPaintValue,
              size: brushSize,
              hardness: brushHardness,
              opacity: brushOpacity,
            });
            return { ...l, maskAlpha: updatedMask };
          }
          const updated = paintBrushStroke(l.rgba, l.width, l.height, pts, {
            colorHex: fgColor,
            size: brushSize,
            hardness: brushHardness,
            opacity: brushOpacity,
            erase: activeTool === 'eraser',
          });
          return { ...l, rgba: updated };
        }),
      };
    });
    void baseDoc;
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!doc) return;
    const pt = getDocCoords(e);
    setCursorCoords({ x: Math.round(pt.x), y: Math.round(pt.y) });

    const st = pointerStateRef.current;
    if (!st.active) return;

    if (st.mode === 'marquee') {
      setMarqueeRect({
        x: Math.min(st.startDocX, pt.x),
        y: Math.min(st.startDocY, pt.y),
        w: Math.abs(pt.x - st.startDocX),
        h: Math.abs(pt.y - st.startDocY),
      });
      return;
    }

    if (st.mode === 'crop') {
      let w = pt.x - st.startDocX;
      let h = pt.y - st.startDocY;
      if (cropAspect !== 'free') {
        const ratio = cropAspect === '1:1' ? 1 : cropAspect === '4:3' ? 4 / 3 : 16 / 9;
        h = Math.sign(h || 1) * (Math.abs(w) / ratio);
      }
      setCropRect({ x: st.startDocX, y: st.startDocY, w, h });
      return;
    }

    if (st.mode === 'move' && activeLayer) {
      const dx = pt.x - st.startDocX;
      const dy = pt.y - st.startDocY;
      setDoc((prev) =>
        prev
          ? {
              ...prev,
              layers: prev.layers.map((l) =>
                l.id === activeLayer.id
                  ? { ...l, x: Math.round(st.origLayerX + dx), y: Math.round(st.origLayerY + dy) }
                  : l
              ),
            }
          : prev
      );
      return;
    }

    if (st.mode === 'resize-br' && activeLayer) {
      const origW = activeLayer.width * st.origScaleX;
      const origH = activeLayer.height * st.origScaleY;
      const newW = Math.max(16, origW + (pt.x - st.startDocX));
      const newH = Math.max(16, origH + (pt.y - st.startDocY));
      const nextScaleX = newW / activeLayer.width;
      const nextScaleY = e.shiftKey ? nextScaleX : newH / activeLayer.height;
      setDoc((prev) =>
        prev
          ? {
              ...prev,
              layers: prev.layers.map((l) =>
                l.id === activeLayer.id
                  ? {
                      ...l,
                      scaleX: Math.max(0.05, Number(nextScaleX.toFixed(3))),
                      scaleY: Math.max(0.05, Number(nextScaleY.toFixed(3))),
                    }
                  : l
              ),
            }
          : prev
      );
      return;
    }

    if (st.mode === 'shape' && activeLayer) {
      const nx = Math.min(st.startDocX, pt.x);
      const ny = Math.min(st.startDocY, pt.y);
      const nw = Math.max(8, Math.abs(pt.x - st.startDocX));
      const nh = Math.max(8, Math.abs(pt.y - st.startDocY));
      setDoc((prev) =>
        prev
          ? {
              ...prev,
              layers: prev.layers.map((l) =>
                l.id === activeLayer.id
                  ? { ...l, x: Math.round(nx), y: Math.round(ny), width: Math.round(nw), height: Math.round(nh) }
                  : l
              ),
            }
          : prev
      );
      return;
    }

    if ((st.mode === 'brush' || st.mode === 'clone') && activeLayer) {
      const lx = (pt.x - activeLayer.x) / (activeLayer.scaleX || 1);
      const ly = (pt.y - activeLayer.y) / (activeLayer.scaleY || 1);
      const last = st.strokePoints[st.strokePoints.length - 1];
      st.strokePoints.push({ x: lx, y: ly });
      applyIncrementalStroke(doc, activeLayer.id, [last, { x: lx, y: ly }], {
        x: st.startDocX,
        y: st.startDocY,
      });
    }
  };

  const handleCanvasMouseUp = () => {
    const st = pointerStateRef.current;
    if (!st.active) return;
    if (st.snapshotBeforeStroke && st.mode !== 'marquee' && st.mode !== 'crop') {
      const snap = st.snapshotBeforeStroke;
      setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), snap]);
      setRedoStack([]);
    }
    pointerStateRef.current = {
      ...st,
      active: false,
      mode: 'none',
      strokePoints: [],
      snapshotBeforeStroke: null,
      workingDoc: null,
    };
  };

  // Selection operations (Magic Wand & Marquee)
  const handleClearSelection = useCallback(() => {
    if (!doc || !activeLayer || activeLayer.kind !== 'raster' || !activeLayer.rgba) return;
    if (selectionMask && selectionMask.layerId === activeLayer.id) {
      const nextRgba = applySelectionClear(
        activeLayer.rgba,
        selectionMask.mask,
        wandFeather,
        activeLayer.width,
        activeLayer.height
      );
      updateActiveLayer((l) => ({ ...l, rgba: nextRgba }));
      setSelectionMask(null);
      showToast(t('photoStudio.toastBgRemoved'));
      return;
    }
    if (marqueeRect && marqueeRect.w > 2 && marqueeRect.h > 2) {
      const localRect = {
        x: (marqueeRect.x - activeLayer.x) / (activeLayer.scaleX || 1),
        y: (marqueeRect.y - activeLayer.y) / (activeLayer.scaleY || 1),
        w: marqueeRect.w / (activeLayer.scaleX || 1),
        h: marqueeRect.h / (activeLayer.scaleY || 1),
      };
      const mask = createRectSelectionMask(activeLayer.width, activeLayer.height, localRect);
      const nextRgba = applySelectionClear(activeLayer.rgba, mask, 0, activeLayer.width, activeLayer.height);
      updateActiveLayer((l) => ({ ...l, rgba: nextRgba }));
      setMarqueeRect(null);
      showToast(t('photoStudio.toastSelectionCleared'));
    }
  }, [activeLayer, doc, marqueeRect, selectionMask, showToast, t, updateActiveLayer, wandFeather]);

  const handleSelectionToMask = useCallback(() => {
    if (!doc || !activeLayer || activeLayer.kind !== 'raster' || !selectionMask) return;
    if (selectionMask.layerId !== activeLayer.id) return;
    const nextMask = applySelectionToLayerMask(activeLayer.maskAlpha, selectionMask.mask, true);
    updateActiveLayer((l) => ({ ...l, maskAlpha: nextMask }));
    setSelectionMask(null);
    setEditingMask(true);
    showToast(t('photoStudio.toastMaskCreated'));
  }, [activeLayer, doc, selectionMask, showToast, t, updateActiveLayer]);

  const handleApplyCrop = useCallback(
    (rectToCrop: { x: number; y: number; w: number; h: number } | null) => {
      if (!doc || !rectToCrop) return;
      const rx = Math.max(0, Math.floor(Math.min(rectToCrop.x, rectToCrop.x + rectToCrop.w)));
      const ry = Math.max(0, Math.floor(Math.min(rectToCrop.y, rectToCrop.y + rectToCrop.h)));
      const rw = Math.min(doc.width - rx, Math.round(Math.abs(rectToCrop.w)));
      const rh = Math.min(doc.height - ry, Math.round(Math.abs(rectToCrop.h)));
      if (rw < 16 || rh < 16) return;

      const nextDoc: PhotoDocument = {
        ...doc,
        width: rw,
        height: rh,
        layers: doc.layers.map((l) => ({
          ...l,
          x: l.x - rx,
          y: l.y - ry,
        })),
      };
      commitDoc(nextDoc);
      setCropRect(null);
      setMarqueeRect(null);
      setZoom(computeFitZoom(rw, rh));
      showToast(t('photoStudio.toastCropped', { w: rw, h: rh }));
    },
    [commitDoc, computeFitZoom, doc, showToast, t]
  );

  // Layer stack operations
  const handleAddBlankLayer = () => {
    if (!doc) return;
    const layer = createRasterLayer({
      name: `${t('photoStudio.layerDefaultName')} ${doc.layers.length + 1}`,
      width: doc.width,
      height: doc.height,
      fill: 'transparent',
    });
    commitDoc({
      ...doc,
      layers: [...doc.layers, layer],
      activeLayerId: layer.id,
    });
  };

  const handleAddMaskToActive = () => {
    if (!doc || !activeLayer || activeLayer.kind !== 'raster') return;
    if (activeLayer.maskAlpha) {
      setEditingMask((v) => !v);
      return;
    }
    const mask = new Uint8Array(activeLayer.width * activeLayer.height).fill(255);
    updateActiveLayer((l) => ({ ...l, maskAlpha: mask }));
    setEditingMask(true);
    showToast(t('photoStudio.toastMaskCreated'));
  };

  const handleDuplicateLayer = () => {
    if (!doc || !activeLayer) return;
    const idx = doc.layers.findIndex((l) => l.id === activeLayer.id);
    if (idx < 0) return;
    const copy: PhotoLayer = {
      ...activeLayer,
      id: `layer-${Date.now().toString(36)}`,
      name: `${activeLayer.name} Copy`,
      x: activeLayer.x + 12,
      y: activeLayer.y + 12,
      rgba: activeLayer.rgba ? new Uint8ClampedArray(activeLayer.rgba) : undefined,
      maskAlpha: activeLayer.maskAlpha ? new Uint8Array(activeLayer.maskAlpha) : undefined,
      adjustments: {
        ...activeLayer.adjustments,
        curvePoints: activeLayer.adjustments.curvePoints.map((p) => ({ ...p })),
      },
    };
    const nextLayers = [...doc.layers];
    nextLayers.splice(idx + 1, 0, copy);
    commitDoc({ ...doc, layers: nextLayers, activeLayerId: copy.id });
  };

  const handleMoveLayer = (dir: 1 | -1) => {
    if (!doc || !activeLayer) return;
    const idx = doc.layers.findIndex((l) => l.id === activeLayer.id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= doc.layers.length) return;
    const next = [...doc.layers];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    commitDoc({ ...doc, layers: next });
  };

  const handleDeleteLayer = () => {
    if (!doc || !activeLayer || doc.layers.length <= 1) return;
    const nextLayers = doc.layers.filter((l) => l.id !== activeLayer.id);
    commitDoc({
      ...doc,
      layers: nextLayers,
      activeLayerId: nextLayers[nextLayers.length - 1]?.id ?? null,
    });
    setSelectionMask(null);
  };

  const handleMergeDown = () => {
    if (!doc || !activeLayer) return;
    const idx = doc.layers.findIndex((l) => l.id === activeLayer.id);
    if (idx <= 0) return;
    const subDoc: PhotoDocument = {
      ...doc,
      background: 'transparent',
      layers: [doc.layers[idx - 1], doc.layers[idx]],
    };
    const temp = document.createElement('canvas');
    renderDocumentToCanvas(subDoc, temp, new Map());
    const ctx = temp.getContext('2d');
    if (!ctx) return;
    const mergedRgba = new Uint8ClampedArray(ctx.getImageData(0, 0, doc.width, doc.height).data);
    const mergedLayer = createRasterLayer({
      name: doc.layers[idx - 1].name,
      width: doc.width,
      height: doc.height,
      rgba: mergedRgba,
    });
    const nextLayers = [...doc.layers];
    nextLayers.splice(idx - 1, 2, mergedLayer);
    commitDoc({ ...doc, layers: nextLayers, activeLayerId: mergedLayer.id });
    showToast(t('photoStudio.toastMergedDown'));
  };

  const handleFlattenImage = () => {
    if (!doc || !canvasRef.current) return;
    const temp = document.createElement('canvas');
    renderDocumentToCanvas(doc, temp, adjustedCacheRef.current);
    const ctx = temp.getContext('2d');
    if (!ctx) return;
    const flatRgba = new Uint8ClampedArray(ctx.getImageData(0, 0, doc.width, doc.height).data);
    const flatLayer = createRasterLayer({
      name: t('photoStudio.flattenedLayerName'),
      width: doc.width,
      height: doc.height,
      rgba: flatRgba,
    });
    commitDoc({ ...doc, layers: [flatLayer], activeLayerId: flatLayer.id });
    showToast(t('photoStudio.toastFlattened'));
  };

  // FX filter application
  const handleApplyFilter = (spec: Parameters<typeof applyPhotoFilter>[3], label: string) => {
    if (!doc || !activeLayer || activeLayer.kind !== 'raster' || !activeLayer.rgba) {
      showToast(t('photoStudio.toastSelectRasterLayer'));
      return;
    }
    const filtered = applyPhotoFilter(activeLayer.rgba, activeLayer.width, activeLayer.height, spec);
    updateActiveLayer((l) => ({ ...l, rgba: filtered }));
    showToast(t('photoStudio.toastFilterApplied', { filter: label }));
  };

  // Publish to Global LabAssetBus & Save to LabFileVault & Export
  const renderExportCanvas = useCallback(
    (forceWhiteBg = false): HTMLCanvasElement | null => {
      if (!doc) return null;
      const outCanvas = document.createElement('canvas');
      const exportDoc: PhotoDocument = forceWhiteBg
        ? { ...doc, background: doc.background === 'transparent' ? 'white' : doc.background }
        : doc;
      renderDocumentToCanvas(exportDoc, outCanvas, adjustedCacheRef.current);
      return outCanvas;
    },
    [doc]
  );

  const handlePublishToAssetBus = () => {
    if (!doc) return;
    const outCanvas = renderExportCanvas(false);
    if (!outCanvas) return;
    const dataUrl = outCanvas.toDataURL('image/png');
    const asset = publishLabAsset({
      id: 'photo-latest',
      kind: 'image_dataurl',
      title: doc.title || 'Photo Studio Composite',
      sourceTool: 'Photo Studio',
      content: dataUrl,
    });
    showToast(t('photoStudio.toastPublishedBus', { version: asset.version }));
  };

  const handleSaveToVault = () => {
    if (!doc) return;
    const outCanvas = renderExportCanvas(false);
    if (!outCanvas) return;
    outCanvas.toBlob(async (blob) => {
      if (!blob) return;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const safeName = `${(doc.title || 'photo_composite').replace(/[^a-zA-Z0-9_-]+/g, '_')}.png`;
      const thumbUrl = outCanvas.toDataURL('image/png');
      registerVaultFiles([
        {
          name: safeName,
          sizeBytes: bytes.byteLength,
          source: 'local-upload',
          bytes,
          thumbnailUrl: thumbUrl,
          metaSummary: `Photo Studio ${doc.width}×${doc.height} (${doc.layers.length} layers)`,
        },
      ]);
      showToast(t('photoStudio.toastSavedVault', { name: safeName }));
    }, 'image/png');
  };

  const handleExportFormat = (format: 'png' | 'jpg' | 'png300' | 'lfpsd') => {
    setExportMenuOpen(false);
    if (!doc) return;
    const baseName = (doc.title || 'photo_studio_project').replace(/[^a-zA-Z0-9_-]+/g, '_');

    if (format === 'lfpsd') {
      const json = serializePhotoProject(doc);
      downloadBlob(new Blob([json], { type: 'application/json' }), `${baseName}.lfpsd.json`);
      showToast(t('photoStudio.toastExported', { file: `${baseName}.lfpsd.json` }));
      return;
    }

    const outCanvas = renderExportCanvas(format === 'jpg');
    if (!outCanvas) return;

    if (format === 'jpg') {
      outCanvas.toBlob(
        (blob) => {
          if (blob) downloadBlob(blob, `${baseName}.jpg`);
        },
        'image/jpeg',
        0.92
      );
      showToast(t('photoStudio.toastExported', { file: `${baseName}.jpg` }));
      return;
    }

    outCanvas.toBlob(async (blob) => {
      if (!blob) return;
      if (format === 'png300') {
        const raw = new Uint8Array(await blob.arrayBuffer());
        const withDpi = encodePngWithDpi(raw, 300);
        const copy = new Uint8Array(withDpi.byteLength);
        copy.set(withDpi);
        downloadBlob(new Blob([copy], { type: 'image/png' }), `${baseName}_300dpi.png`);
        showToast(t('photoStudio.toastExported', { file: `${baseName}_300dpi.png` }));
      } else {
        downloadBlob(blob, `${baseName}.png`);
        showToast(t('photoStudio.toastExported', { file: `${baseName}.png` }));
      }
    }, 'image/png');
  };

  // Live RGB + Luma Histogram (only computed when Adjust tab is visible and active raster layer exists)
  const histogram = useMemo(() => {
    if (inspectorTab !== 'adjust' || !activeLayer || activeLayer.kind !== 'raster' || !activeLayer.rgba) {
      return null;
    }
    const adjusted = applyLayerAdjustments(
      activeLayer.rgba,
      activeLayer.width,
      activeLayer.height,
      activeLayer.adjustments
    );
    return computeRgbHistogram(adjusted);
  }, [activeLayer, inspectorTab]);

  // Interactive Curve LUT path
  const curvePoints = activeLayer?.adjustments.curvePoints ?? createDefaultAdjustments().curvePoints;
  const curveLut = useMemo(() => buildCurveLut(curvePoints), [curvePoints]);
  const curveSvgPath = useMemo(() => {
    const pts: string[] = [];
    for (let x = 0; x < 256; x += 4) {
      const sx = (x / 255) * 200;
      const sy = 120 - (curveLut[x] / 255) * 120;
      pts.push(`${x === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
    const lastY = 120 - (curveLut[255] / 255) * 120;
    pts.push(`L200.0,${lastY.toFixed(1)}`);
    return pts.join(' ');
  }, [curveLut]);

  const handleCurveSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingCurveIdx === null || !curveSvgRef.current || !activeLayer) return;
    const rect = curveSvgRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(255, Math.round(((e.clientX - rect.left) / rect.width) * 255)));
    const ny = Math.max(
      0,
      Math.min(255, Math.round((1 - (e.clientY - rect.top) / rect.height) * 255))
    );
    const nextPts: PhotoCurvePoint[] = curvePoints.map((p, idx) => {
      if (idx !== draggingCurveIdx) return p;
      // Keep endpoint x pinned at 0 / 255
      if (idx === 0) return { x: 0, y: ny };
      if (idx === curvePoints.length - 1) return { x: 255, y: ny };
      return { x: Math.max(4, Math.min(251, nx)), y: ny };
    });
    updateActiveAdjustments({ curvePoints: nextPts });
  };

  const handleCurveSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (draggingCurveIdx !== null || !curveSvgRef.current || !activeLayer) return;
    if (curvePoints.length >= 7) return;
    const rect = curveSvgRef.current.getBoundingClientRect();
    const nx = Math.max(8, Math.min(247, Math.round(((e.clientX - rect.left) / rect.width) * 255)));
    const ny = Math.max(
      0,
      Math.min(255, Math.round((1 - (e.clientY - rect.top) / rect.height) * 255))
    );
    // Avoid adding point right on top of existing one
    if (curvePoints.some((p) => Math.abs(p.x - nx) < 14)) return;
    const nextPts = [...curvePoints, { x: nx, y: ny }].sort((a, b) => a.x - b.x);
    updateActiveAdjustments({ curvePoints: nextPts });
  };

  // Visual assets available from LabAssetBus
  const visualBusAssets = useMemo(
    () => sharedAssets.filter((a) => a.kind === 'graph_svg' || a.kind === 'chem_svg' || a.kind === 'image_dataurl'),
    [sharedAssets]
  );

  // Layer thumbnails cache (top-to-bottom list for Photoshop stack feel)
  const layersTopDown = useMemo(() => {
    if (!doc) return [];
    return [...doc.layers].reverse();
  }, [doc]);

  const toolItems: Array<{ id: PhotoToolId; shortcut: string; labelKey: string; icon: React.ReactNode }> = [
    {
      id: 'move',
      shortcut: 'V',
      labelKey: 'photoStudio.tools.move',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M4 2.5L13.5 9.5L9.2 10.2L7 14.8L4 2.5Z" />
        </svg>
      ),
    },
    {
      id: 'marquee',
      shortcut: 'M',
      labelKey: 'photoStudio.tools.marquee',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2">
          <rect x="3" y="3" width="12" height="12" />
        </svg>
      ),
    },
    {
      id: 'wand',
      shortcut: 'W',
      labelKey: 'photoStudio.tools.wand',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3 15L11 7M11 3V5M11 9V11M7 7H9M13 7H15" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'crop',
      shortcut: 'C',
      labelKey: 'photoStudio.tools.crop',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M5 2V13H16M2 5H13V16" strokeLinecap="square" />
        </svg>
      ),
    },
    {
      id: 'brush',
      shortcut: 'B',
      labelKey: 'photoStudio.tools.brush',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M13.5 3.5L14.5 4.5L7.5 11.5L5.5 12.5L6.5 10.5L13.5 3.5Z" />
          <path d="M5.5 12.5C4.2 12.8 3.2 13.8 3 15C4.5 15 5.8 14.3 6.2 13" />
        </svg>
      ),
    },
    {
      id: 'eraser',
      shortcut: 'E',
      labelKey: 'photoStudio.tools.eraser',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M9.5 4L14.5 9L9 14.5H5.5L3 12L9.5 4Z" />
          <path d="M9 14.5H15.5" />
        </svg>
      ),
    },
    {
      id: 'clone',
      shortcut: 'S',
      labelKey: 'photoStudio.tools.clone',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="9" cy="5.5" r="2.5" />
          <path d="M4.5 13.5H13.5V15H4.5V13.5ZM6.5 13.5L7.5 9.5H10.5L11.5 13.5" />
        </svg>
      ),
    },
    {
      id: 'eyedropper',
      shortcut: 'I',
      labelKey: 'photoStudio.tools.eyedropper',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M12.5 3.5L14.5 5.5L11.5 8.5L9.5 6.5L12.5 3.5Z" />
          <path d="M9.5 6.5L4 12V14H6L11.5 8.5" />
        </svg>
      ),
    },
    {
      id: 'text',
      shortcut: 'T',
      labelKey: 'photoStudio.tools.text',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M4 4H14M9 4V14.5M6.5 14.5H11.5" strokeLinecap="square" />
        </svg>
      ),
    },
    {
      id: 'shape',
      shortcut: 'U',
      labelKey: 'photoStudio.tools.shape',
      icon: (
        <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3 13L13 5M13 5H8.5M13 5V9.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
  ];

  // Build SVG polyline helper for histogram channel
  const buildHistPath = (bins: Uint32Array, maxCount: number): string => {
    const pts: string[] = ['M0,72'];
    const denom = Math.max(1, maxCount);
    for (let i = 0; i < 256; i += 2) {
      const val = Math.max(bins[i], bins[i + 1] ?? 0);
      const x = (i / 255) * 220;
      const y = 72 - (Math.log1p(val) / Math.log1p(denom)) * 68;
      pts.push(`L${x.toFixed(1)},${y.toFixed(1)}`);
    }
    pts.push('L220,72 Z');
    return pts.join(' ');
  };

  return (
    <div
      data-testid="photo-studio-window"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        if (e.dataTransfer.files?.length) {
          void handleImportLocalFiles(e.dataTransfer.files);
        }
      }}
      className={`flex h-full min-h-[540px] max-h-[calc(100vh-140px)] flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 ${
        isDraggingFile ? 'ring-2 ring-inset ring-cyan-500' : ''
      }`}
    >
      {/* Hidden multi-file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        data-testid="photo-open-file-input"
        accept=".png,.jpg,.jpeg,.webp,.bmp,.svg,.tif,.tiff,.json,.lfpsd.json"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void handleImportLocalFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Compact Workstation Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
        {/* Left: Real-Data Entries */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="photo-open-local-btn"
            onClick={() => fileInputRef.current?.click()}
            className="whitespace-nowrap shrink-0 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500"
          >
            {doc ? t('photoStudio.addImageLayerBtn') : t('photoStudio.openImageBtn')}
          </button>

          <button
            type="button"
            data-testid="photo-open-vault-btn"
            onClick={() => setVaultPickerOpen(true)}
            className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {t('photoStudio.vaultBtn')}
          </button>

          {/* Import from Global LabAssetBus */}
          <div className="relative">
            <button
              type="button"
              data-testid="photo-import-asset-btn"
              onClick={() => {
                setAssetMenuOpen((v) => !v);
                setSampleMenuOpen(false);
                setExportMenuOpen(false);
              }}
              className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {t('photoStudio.importAssetBtn')}
            </button>
            {assetMenuOpen && (
              <div
                data-testid="photo-asset-menu"
                className="absolute left-0 top-full z-40 mt-1 w-64 border border-slate-300 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900"
              >
                <div className="border-b border-slate-200 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800">
                  {t('photoStudio.assetBusMenuTitle')}
                </div>
                {visualBusAssets.length === 0 ? (
                  <div className="px-2.5 py-2 text-[11px] text-slate-500">
                    {t('photoStudio.assetBusEmpty')}
                  </div>
                ) : (
                  visualBusAssets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      data-testid={`photo-import-asset-${asset.id}`}
                      onClick={() => void handleImportSharedAsset(asset)}
                      className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                        {asset.title}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        v{asset.version}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="photo-new-canvas-btn"
            onClick={() => {
              setNewCanvasOpen((v) => !v);
              setAssetMenuOpen(false);
              setSampleMenuOpen(false);
            }}
            className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {t('photoStudio.newCanvasBtn')}
          </button>

        </div>

        {/* Right: Undo/Redo, Zoom, Publish, Export, Inspector Toggle */}
        <div className="flex flex-wrap items-center gap-1">
          {doc && (
            <>
              <button
                type="button"
                data-testid="photo-undo-btn"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                title="Ctrl+Z"
                className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {t('photoStudio.undoBtn')}
              </button>
              <button
                type="button"
                data-testid="photo-redo-btn"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                title="Ctrl+Y"
                className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {t('photoStudio.redoBtn')}
              </button>

              <div className="flex items-center border border-slate-300 bg-white font-mono text-[11px] tabular-nums dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))))}
                  className="px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  -
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(computeFitZoom(doc.width, doc.height))}
                  className="border-x border-slate-200 px-1.5 py-0.5 text-[10px] hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-700"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                  className="px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                data-testid="photo-publish-asset-btn"
                onClick={handlePublishToAssetBus}
                className="whitespace-nowrap shrink-0 border border-cyan-600 bg-cyan-50 px-2 py-1 text-[11px] font-semibold text-cyan-800 hover:bg-cyan-100 dark:border-cyan-500 dark:bg-cyan-950/50 dark:text-cyan-200 dark:hover:bg-cyan-900/60"
              >
                {t('photoStudio.publishAssetBtn')}
              </button>

              <button
                type="button"
                data-testid="photo-save-workspace-btn"
                onClick={() => setSaveModalOpen(true)}
                className="whitespace-nowrap shrink-0 border border-emerald-600 bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                💾 {t('fileManager.saveBtn')}
              </button>

              <button
                type="button"
                data-testid="photo-save-vault-btn"
                onClick={handleSaveToVault}
                className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {t('photoStudio.saveVaultBtn')}
              </button>

              <div className="relative">
                <button
                  type="button"
                  data-testid="photo-export-dropdown"
                  onClick={() => {
                    setExportMenuOpen((v) => !v);
                    setAssetMenuOpen(false);
                    setSampleMenuOpen(false);
                  }}
                  className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {t('photoStudio.exportDropdown')}
                </button>
                {exportMenuOpen && (
                  <div className="absolute right-0 top-full z-40 mt-1 w-48 border border-slate-300 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <button
                      type="button"
                      data-testid="photo-export-png-btn"
                      onClick={() => handleExportFormat('png')}
                      className="block w-full px-3 py-1.5 text-left text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {t('photoStudio.exportPng')}
                    </button>
                    <button
                      type="button"
                      data-testid="photo-export-jpg-btn"
                      onClick={() => handleExportFormat('jpg')}
                      className="block w-full px-3 py-1.5 text-left text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {t('photoStudio.exportJpg')}
                    </button>
                    <button
                      type="button"
                      data-testid="photo-export-300dpi-btn"
                      onClick={() => handleExportFormat('png300')}
                      className="block w-full px-3 py-1.5 text-left text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {t('photoStudio.exportPng300')}
                    </button>
                    <button
                      type="button"
                      data-testid="photo-export-lfpsd-btn"
                      onClick={() => handleExportFormat('lfpsd')}
                      className="block w-full border-t border-slate-100 px-3 py-1.5 text-left text-[11px] font-medium text-cyan-700 hover:bg-slate-100 dark:border-slate-800 dark:text-cyan-300 dark:hover:bg-slate-800"
                    >
                      {t('photoStudio.exportLfpsd')}
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                data-testid="photo-inspector-toggle"
                onClick={() => setInspectorOpen((v) => !v)}
                className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {inspectorOpen ? t('photoStudio.hideInspector') : t('photoStudio.showInspector')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline New Canvas Drawer when triggered from toolbar */}
      {newCanvasOpen && (
        <div
          data-testid="photo-new-canvas-drawer"
          className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-100 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-900"
        >
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {t('photoStudio.newCanvasTitle')}:
          </span>
          {PHOTO_CANVAS_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setNewWidth(p.width);
                setNewHeight(p.height);
                setNewDpi(p.dpi);
              }}
              className={`border px-1.5 py-0.5 font-mono text-[10px] ${
                newWidth === p.width && newHeight === p.height
                  ? 'border-cyan-600 bg-cyan-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {t(p.labelKey)}
            </button>
          ))}
          <label className="flex items-center gap-1 font-mono">
            W
            <input
              type="number"
              min={64}
              max={4096}
              value={newWidth}
              onChange={(e) => setNewWidth(Number(e.target.value) || 800)}
              className="w-16 border border-slate-300 bg-white px-1 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="flex items-center gap-1 font-mono">
            H
            <input
              type="number"
              min={64}
              max={4096}
              value={newHeight}
              onChange={(e) => setNewHeight(Number(e.target.value) || 600)}
              className="w-16 border border-slate-300 bg-white px-1 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <select
            value={newBg}
            onChange={(e) => setNewBg(e.target.value as PhotoBackgroundMode)}
            className="border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="transparent">{t('photoStudio.bgTransparent')}</option>
            <option value="white">{t('photoStudio.bgWhite')}</option>
            <option value="dark">{t('photoStudio.bgDark')}</option>
          </select>
          <button
            type="button"
            data-testid="photo-create-canvas-btn"
            onClick={handleCreateBlankCanvas}
            className="bg-slate-900 px-2.5 py-0.5 font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600"
          >
            {t('photoStudio.createBtn')}
          </button>
          <button
            type="button"
            onClick={() => setNewCanvasOpen(false)}
            className="border border-slate-300 bg-white px-2 py-0.5 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            ×
          </button>
        </div>
      )}

      {/* Contextual Tool Options Bar (visible when document is open) */}
      {doc && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-2.5 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
              {t(`photoStudio.tools.${activeTool}`)}
            </span>

            {activeTool === 'move' && activeLayer && (
              <>
                <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                  X:{Math.round(activeLayer.x)} Y:{Math.round(activeLayer.y)} ·{' '}
                  {Math.round((activeLayer.scaleX || 1) * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveLayer((l) => ({ ...l, x: 0, y: 0, scaleX: 1, scaleY: 1 }))
                  }
                  className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800"
                >
                  {t('photoStudio.resetTransform')}
                </button>
              </>
            )}

            {activeTool === 'wand' && (
              <>
                <label className="flex items-center gap-1 font-mono text-[10px]">
                  {t('photoStudio.wandTolerance')}
                  <input
                    type="range"
                    data-testid="photo-wand-tolerance"
                    min={0}
                    max={100}
                    value={wandTolerance}
                    onChange={(e) => setWandTolerance(Number(e.target.value))}
                    className="w-16 accent-cyan-600"
                  />
                  <span className="w-6 tabular-nums">{wandTolerance}</span>
                </label>
                <label className="flex items-center gap-1 font-mono text-[10px]">
                  {t('photoStudio.wandFeather')}
                  <input
                    type="number"
                    min={0}
                    max={6}
                    value={wandFeather}
                    onChange={(e) => setWandFeather(Math.max(0, Math.min(6, Number(e.target.value))))}
                    className="w-10 border border-slate-300 bg-white px-1 py-0 text-[10px] dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px]">
                  <input
                    type="checkbox"
                    checked={wandContiguous}
                    onChange={(e) => setWandContiguous(e.target.checked)}
                  />
                  {t('photoStudio.wandContiguous')}
                </label>
                <button
                  type="button"
                  data-testid="photo-wand-cutout-btn"
                  disabled={!selectionMask}
                  onClick={handleClearSelection}
                  className="bg-rose-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
                >
                  {t('photoStudio.removeBgBtn')}
                </button>
                <button
                  type="button"
                  data-testid="photo-wand-to-mask-btn"
                  disabled={!selectionMask}
                  onClick={handleSelectionToMask}
                  className="border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800"
                >
                  {t('photoStudio.toLayerMaskBtn')}
                </button>
                {selectionMask && (
                  <button
                    type="button"
                    data-testid="photo-deselect-btn"
                    onClick={() => setSelectionMask(null)}
                    className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-800"
                  >
                    {t('photoStudio.deselectBtn')}
                  </button>
                )}
              </>
            )}

            {activeTool === 'marquee' && (
              <>
                <button
                  type="button"
                  data-testid="photo-marquee-clear-btn"
                  disabled={!marqueeRect || marqueeRect.w < 2}
                  onClick={handleClearSelection}
                  className="border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800"
                >
                  {t('photoStudio.clearSelectionBtn')}
                </button>
                <button
                  type="button"
                  data-testid="photo-marquee-crop-btn"
                  disabled={!marqueeRect || marqueeRect.w < 16}
                  onClick={() => handleApplyCrop(marqueeRect)}
                  className="border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800"
                >
                  {t('photoStudio.cropToSelectionBtn')}
                </button>
                {marqueeRect && (
                  <button
                    type="button"
                    onClick={() => setMarqueeRect(null)}
                    className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-800"
                  >
                    {t('photoStudio.deselectBtn')}
                  </button>
                )}
              </>
            )}

            {activeTool === 'crop' && (
              <>
                {(['free', '1:1', '4:3', '16:9'] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setCropAspect(ratio)}
                    className={`border px-1.5 py-0.5 font-mono text-[10px] ${
                      cropAspect === ratio
                        ? 'border-cyan-600 bg-cyan-600 text-white'
                        : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-800'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="photo-crop-apply-btn"
                  disabled={!cropRect || Math.abs(cropRect.w) < 16}
                  onClick={() => handleApplyCrop(cropRect)}
                  className="bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white disabled:opacity-40 dark:bg-cyan-600"
                >
                  {t('photoStudio.applyCropBtn')}
                </button>
              </>
            )}

            {(activeTool === 'brush' || activeTool === 'eraser' || activeTool === 'clone') && (
              <>
                <label className="flex items-center gap-1 font-mono text-[10px]">
                  {t('photoStudio.brushSize')}
                  <input
                    type="range"
                    min={2}
                    max={100}
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.target.value))}
                    className="w-16 accent-cyan-600"
                  />
                  <span className="w-7 tabular-nums">{brushSize}px</span>
                </label>
                <label className="flex items-center gap-1 font-mono text-[10px]">
                  {t('photoStudio.brushHardness')}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(brushHardness * 100)}
                    onChange={(e) => setBrushHardness(Number(e.target.value) / 100)}
                    className="w-14 accent-cyan-600"
                  />
                </label>
                <label className="flex items-center gap-1 font-mono text-[10px]">
                  {t('photoStudio.opacity')}
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round(brushOpacity * 100)}
                    onChange={(e) => setBrushOpacity(Number(e.target.value) / 100)}
                    className="w-14 accent-cyan-600"
                  />
                </label>
                {activeTool === 'brush' && editingMask && (
                  <div className="flex items-center gap-1 border border-amber-500/60 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                    <span>{t('photoStudio.editingMaskBadge')}</span>
                    <button
                      type="button"
                      onClick={() => setMaskPaintValue((v) => (v === 0 ? 255 : 0))}
                      className="border border-amber-500 bg-white px-1 text-[10px] text-slate-900"
                    >
                      {maskPaintValue === 0 ? t('photoStudio.maskHideBlack') : t('photoStudio.maskRevealWhite')}
                    </button>
                  </div>
                )}
                {activeTool === 'clone' && (
                  <span className="font-mono text-[10px] text-slate-500">
                    {cloneSource
                      ? `Src (${cloneSource.x}, ${cloneSource.y})`
                      : t('photoStudio.cloneAltHint')}
                  </span>
                )}
              </>
            )}

            {activeTool === 'text' && (
              <>
                <input
                  type="text"
                  data-testid="photo-text-input"
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  placeholder={t('photoStudio.textPlaceholder')}
                  className="w-36 border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="number"
                  min={10}
                  max={140}
                  value={textSize}
                  onChange={(e) => setTextSize(Number(e.target.value) || 28)}
                  className="w-12 border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => setTextBold((b) => !b)}
                  className={`border px-1.5 py-0.5 text-[10px] font-bold ${
                    textBold
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-cyan-500 dark:bg-cyan-600'
                      : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-800'
                  }`}
                >
                  B
                </button>
                <span className="text-[10px] text-slate-500">{t('photoStudio.textClickHint')}</span>
              </>
            )}

            {activeTool === 'shape' && (
              <>
                {(['rect', 'ellipse', 'arrow'] as const).map((sk) => (
                  <button
                    key={sk}
                    type="button"
                    onClick={() => setShapeKind(sk)}
                    className={`border px-1.5 py-0.5 text-[10px] ${
                      shapeKind === sk
                        ? 'border-cyan-600 bg-cyan-600 text-white'
                        : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-800'
                    }`}
                  >
                    {t(`photoStudio.shapes.${sk}`)}
                  </button>
                ))}
                <label className="flex items-center gap-1 font-mono text-[10px]">
                  px
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={shapeStrokeWidth}
                    onChange={(e) => setShapeStrokeWidth(Number(e.target.value) || 3)}
                    className="w-10 border border-slate-300 bg-white px-1 py-0 text-[10px] dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px]">
                  <input
                    type="checkbox"
                    checked={shapeFill}
                    onChange={(e) => setShapeFill(e.target.checked)}
                  />
                  {t('photoStudio.shapeFill')}
                </label>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500 tabular-nums">
            {statusNotice && (
              <span
                data-testid="photo-status-toast"
                className="font-sans font-medium text-cyan-700 dark:text-cyan-300"
              >
                {statusNotice}
              </span>
            )}
            <span>
              {doc.width}×{doc.height} · {doc.dpi} DPI
            </span>
            {cursorCoords && (
              <span>
                X:{cursorCoords.x} Y:{cursorCoords.y}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area: Clean Launch Stage OR 3-Pane Photoshop Workstation */}
      {!doc ? (
        <div
          data-testid="photo-empty-stage"
          className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-5"
        >
          <div className="w-full max-w-3xl space-y-4">
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-cyan-700 dark:text-cyan-400">
                LABFLOW PHOTO STUDIO · REAL-DATA-FIRST COMPOSITING
              </div>
              <h2 className="mt-1 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {t('photoStudio.launchTitle')}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {t('photoStudio.launchSubtitle')}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* 1. Open Local Image */}
              <div className="flex flex-col justify-between border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {t('photoStudio.cardLocalTitle')}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    {t('photoStudio.cardLocalDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 w-full bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500"
                >
                  {t('photoStudio.openImageBtn')}
                </button>
              </div>

              {/* 2. Open from LabFileVault */}
              <div className="flex flex-col justify-between border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {t('photoStudio.cardVaultTitle')}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    {t('photoStudio.cardVaultDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setVaultPickerOpen(true)}
                  className="mt-3 w-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  {t('photoStudio.vaultBtn')}
                </button>
              </div>

              {/* 3. Import Layer from Global Asset Bus */}
              <div className="flex flex-col justify-between border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {t('photoStudio.cardBusTitle')}
                    </span>
                    <span className="font-mono text-[10px] text-cyan-700 dark:text-cyan-400">
                      {visualBusAssets.length}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    {t('photoStudio.cardBusDesc')}
                  </p>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1">
                  {visualBusAssets.slice(0, 3).map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => void handleImportSharedAsset(asset)}
                      className="max-w-full truncate border border-cyan-600/40 bg-cyan-50/70 px-2 py-1 text-[11px] font-medium text-cyan-900 hover:bg-cyan-100 dark:border-cyan-500/40 dark:bg-cyan-950/40 dark:text-cyan-200"
                    >
                      + {asset.title}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Create Blank Publication Canvas */}
              <div className="flex flex-col justify-between border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {t('photoStudio.cardBlankTitle')}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {PHOTO_CANVAS_PRESETS.slice(0, 3).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setNewWidth(p.width);
                          setNewHeight(p.height);
                          setNewDpi(p.dpi);
                        }}
                        className={`border px-1.5 py-0.5 font-mono text-[10px] ${
                          newWidth === p.width && newHeight === p.height
                            ? 'border-cyan-600 bg-cyan-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {t(p.labelKey)}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 font-mono text-[11px]">
                    <input
                      type="number"
                      min={64}
                      max={4096}
                      value={newWidth}
                      onChange={(e) => setNewWidth(Number(e.target.value) || 1004)}
                      className="w-16 border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                    <span>×</span>
                    <input
                      type="number"
                      min={64}
                      max={4096}
                      value={newHeight}
                      onChange={(e) => setNewHeight(Number(e.target.value) || 750)}
                      className="w-16 border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                    <select
                      value={newBg}
                      onChange={(e) => setNewBg(e.target.value as PhotoBackgroundMode)}
                      className="flex-1 border border-slate-300 bg-white px-1 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="transparent">{t('photoStudio.bgTransparent')}</option>
                      <option value="white">{t('photoStudio.bgWhite')}</option>
                      <option value="dark">{t('photoStudio.bgDark')}</option>
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="photo-stage-create-canvas-btn"
                  onClick={handleCreateBlankCanvas}
                  className="mt-3 w-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  {t('photoStudio.createBlankCanvasBtn')}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between border border-dashed border-slate-300 bg-slate-100/60 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
              <span>{t('photoStudio.dropPasteHint')}</span>
              <span className="font-mono text-[10px]">.png · .jpg · .tif · .svg · .lfpsd.json</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Photoshop-Style Vertical Tool Rail */}
          <div
            data-testid="photo-tool-rail"
            className="flex w-11 shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-slate-100 py-1.5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-col items-center gap-1">
              {toolItems.map((tool) => {
                const selected = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    data-testid={`photo-tool-${tool.id}`}
                    title={`${t(tool.labelKey)} (${tool.shortcut})`}
                    onClick={() => setActiveTool(tool.id)}
                    className={`relative flex h-7 w-7 items-center justify-center border transition-colors ${
                      selected
                        ? 'border-cyan-600 bg-slate-900 text-white dark:border-cyan-400 dark:bg-cyan-600'
                        : 'border-transparent text-slate-600 hover:border-slate-300 hover:bg-white dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tool.icon}
                    <span className="absolute bottom-0 right-0.5 font-mono text-[7px] opacity-70">
                      {tool.shortcut}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Foreground Color Swatch */}
            <div className="flex flex-col items-center gap-1 border-t border-slate-200 pt-2 dark:border-slate-800">
              <label
                title={t('photoStudio.fgColorLabel')}
                className="relative block h-6 w-6 cursor-pointer border border-slate-400 shadow-inner"
                style={{ backgroundColor: fgColor }}
              >
                <input
                  type="color"
                  data-testid="photo-fg-color"
                  value={fgColor}
                  onChange={(e) => setFgColor(e.target.value)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {/* Center Checkerboard Canvas Stage */}
          <div
            ref={stageRef}
            className="relative flex min-w-0 flex-1 items-center justify-center overflow-auto bg-slate-200/80 p-4 dark:bg-slate-950"
          >
            <div
              className="relative shrink-0 shadow-lg ring-1 ring-slate-400/60 dark:ring-slate-700"
              style={{
                width: Math.round(doc.width * zoom),
                height: Math.round(doc.height * zoom),
                backgroundImage:
                  'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)',
                backgroundSize: '16px 16px',
                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                backgroundColor: '#f1f5f9',
              }}
            >
              <canvas
                ref={canvasRef}
                data-testid="photo-canvas"
                className="block h-full w-full"
              />
              <canvas
                ref={overlayCanvasRef}
                data-testid="photo-overlay-canvas"
                onMouseDown={handleCanvasMouseDown}
                onMouseMove={handleCanvasMouseMove}
                onMouseUp={handleCanvasMouseUp}
                onMouseLeave={handleCanvasMouseUp}
                className={`absolute inset-0 h-full w-full ${
                  activeTool === 'move'
                    ? 'cursor-move'
                    : activeTool === 'wand' || activeTool === 'eyedropper'
                      ? 'cursor-crosshair'
                      : 'cursor-crosshair'
                }`}
              />
            </div>
          </div>

          {/* Right 3-Tab Inspector (Layers | Adjust & Curve | FX) */}
          {inspectorOpen && (
            <aside
              data-testid="photo-inspector"
              className="flex w-72 shrink-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            >
              {/* Inspector Tabs */}
              <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold dark:border-slate-800 dark:bg-slate-950">
                {(['layers', 'adjust', 'fx'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    data-testid={`photo-tab-${tab}`}
                    onClick={() => setInspectorTab(tab)}
                    className={`border-b-2 py-2 transition-colors ${
                      inspectorTab === tab
                        ? 'border-cyan-600 bg-white text-slate-900 dark:border-cyan-400 dark:bg-slate-900 dark:text-white'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {t(`photoStudio.tabs.${tab}`)}
                  </button>
                ))}
              </div>

              {/* TAB 1: LAYERS */}
              {inspectorTab === 'layers' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  {/* Blend Mode & Opacity */}
                  {activeLayer && (
                    <div className="space-y-2 border-b border-slate-200 p-2.5 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <select
                          data-testid="photo-blend-select"
                          value={activeLayer.blendMode}
                          onChange={(e) =>
                            updateActiveLayer((l) => ({
                              ...l,
                              blendMode: e.target.value as PhotoBlendMode,
                            }))
                          }
                          className="min-w-0 flex-1 border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium dark:border-slate-700 dark:bg-slate-950"
                        >
                          {PHOTO_BLEND_MODES.map((mode) => (
                            <option key={mode} value={mode}>
                              {t(`photoStudio.blendModes.${mode}`)}
                            </option>
                          ))}
                        </select>
                        <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                          {Math.round(activeLayer.opacity * 100)}%
                        </span>
                      </div>
                      <label className="flex items-center gap-2 text-[10px] text-slate-600 dark:text-slate-400">
                        <span className="w-14 shrink-0">{t('photoStudio.opacity')}</span>
                        <input
                          type="range"
                          data-testid="photo-opacity-slider"
                          min={0}
                          max={100}
                          value={Math.round(activeLayer.opacity * 100)}
                          onChange={(e) =>
                            updateActiveLayer(
                              (l) => ({ ...l, opacity: Number(e.target.value) / 100 }),
                              false
                            )
                          }
                          className="flex-1 accent-cyan-600"
                        />
                      </label>
                    </div>
                  )}

                  {/* Layer Stack List (Top-to-Bottom) */}
                  <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                    {layersTopDown.map((layer) => {
                      const isSelected = layer.id === activeLayer?.id;
                      const thumbUrl = buildLayerThumbnailUrl(layer);
                      return (
                        <div
                          key={layer.id}
                          data-testid={`photo-layer-row-${layer.id}`}
                          onClick={() => {
                            setDoc((prev) => (prev ? { ...prev, activeLayerId: layer.id } : prev));
                            if (!layer.maskAlpha) setEditingMask(false);
                          }}
                          className={`flex cursor-pointer items-center gap-2 px-2.5 py-2 text-[11px] transition-colors ${
                            isSelected
                              ? 'bg-cyan-50/80 text-slate-950 dark:bg-cyan-950/50 dark:text-white'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          {/* Visibility toggle */}
                          <button
                            type="button"
                            title={t('photoStudio.toggleVisibility')}
                            onClick={(e) => {
                              e.stopPropagation();
                              commitDoc({
                                ...doc,
                                layers: doc.layers.map((l) =>
                                  l.id === layer.id ? { ...l, visible: !l.visible } : l
                                ),
                              });
                            }}
                            className={`h-5 w-5 shrink-0 border text-[10px] ${
                              layer.visible
                                ? 'border-slate-300 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                                : 'border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-950'
                            }`}
                          >
                            {layer.visible ? '●' : '○'}
                          </button>

                          {/* Thumbnail */}
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={layer.name}
                              className="h-7 w-9 shrink-0 border border-slate-300 bg-slate-100 object-contain dark:border-slate-700"
                            />
                          ) : (
                            <div className="flex h-7 w-9 shrink-0 items-center justify-center border border-slate-300 bg-slate-100 font-mono text-[10px] font-bold uppercase text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {layer.kind === 'text' ? 'T' : '◆'}
                            </div>
                          )}

                          {/* Optional Layer Mask Indicator */}
                          {layer.maskAlpha && (
                            <button
                              type="button"
                              title={t('photoStudio.toggleMaskEdit')}
                              onClick={(e) => {
                                e.stopPropagation();
                                setDoc((prev) => (prev ? { ...prev, activeLayerId: layer.id } : prev));
                                setEditingMask((v) => !v);
                              }}
                              className={`h-6 w-5 shrink-0 border font-mono text-[9px] font-bold ${
                                isSelected && editingMask
                                  ? 'border-amber-500 bg-amber-100 text-amber-900'
                                  : 'border-slate-400 bg-slate-900 text-white'
                              }`}
                            >
                              M
                            </button>
                          )}

                          {/* Name / Double-Click Rename */}
                          <div className="min-w-0 flex-1">
                            {renamingLayerId === layer.id ? (
                              <input
                                type="text"
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onBlur={() => {
                                  if (renameDraft.trim()) {
                                    commitDoc({
                                      ...doc,
                                      layers: doc.layers.map((l) =>
                                        l.id === layer.id ? { ...l, name: renameDraft.trim() } : l
                                      ),
                                    });
                                  }
                                  setRenamingLayerId(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                                  if (e.key === 'Escape') setRenamingLayerId(null);
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className="w-full border border-cyan-500 bg-white px-1 py-0 text-[11px] dark:bg-slate-950"
                              />
                            ) : (
                              <div
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setRenamingLayerId(layer.id);
                                  setRenameDraft(layer.name);
                                }}
                                className="truncate font-medium"
                              >
                                {layer.name}
                              </div>
                            )}
                            <div className="font-mono text-[9px] text-slate-400">
                              {layer.blendMode} · {Math.round(layer.opacity * 100)}%
                            </div>
                          </div>

                          {/* Lock toggle */}
                          <button
                            type="button"
                            title={t('photoStudio.toggleLock')}
                            onClick={(e) => {
                              e.stopPropagation();
                              commitDoc({
                                ...doc,
                                layers: doc.layers.map((l) =>
                                  l.id === layer.id ? { ...l, locked: !l.locked } : l
                                ),
                              });
                            }}
                            className={`px-1 font-mono text-[10px] ${
                              layer.locked ? 'font-bold text-amber-600' : 'text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            {layer.locked ? 'L' : '·'}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Layer Stack Bottom Action Bar */}
                  <div className="grid grid-cols-4 gap-1 border-t border-slate-200 bg-slate-50 p-2 text-[10px] dark:border-slate-800 dark:bg-slate-950">
                    <button
                      type="button"
                      data-testid="photo-add-layer-btn"
                      onClick={handleAddBlankLayer}
                      className="border border-slate-300 bg-white px-1 py-1 font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.layerAdd')}
                    </button>
                    <button
                      type="button"
                      data-testid="photo-add-mask-btn"
                      onClick={handleAddMaskToActive}
                      className="border border-slate-300 bg-white px-1 py-1 font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.layerMask')}
                    </button>
                    <button
                      type="button"
                      onClick={handleDuplicateLayer}
                      className="border border-slate-300 bg-white px-1 py-1 font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.layerDup')}
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteLayer}
                      disabled={doc.layers.length <= 1}
                      className="border border-slate-300 bg-white px-1 py-1 font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800 dark:text-rose-400"
                    >
                      {t('photoStudio.layerDel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveLayer(1)}
                      className="border border-slate-300 bg-white px-1 py-1 font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.layerUp')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveLayer(-1)}
                      className="border border-slate-300 bg-white px-1 py-1 font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.layerDown')}
                    </button>
                    <button
                      type="button"
                      onClick={handleMergeDown}
                      className="border border-slate-300 bg-white px-1 py-1 font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.layerMerge')}
                    </button>
                    <button
                      type="button"
                      onClick={handleFlattenImage}
                      className="border border-slate-300 bg-white px-1 py-1 font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.layerFlatten')}
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: ADJUST & CURVE + LIVE RGB HISTOGRAM */}
              {inspectorTab === 'adjust' && activeLayer && (
                <div className="flex-1 space-y-3 overflow-y-auto p-2.5 text-[11px]">
                  {/* Live RGB + Luma Histogram */}
                  <div className="border border-slate-200 bg-slate-950 p-1.5 dark:border-slate-700">
                    <div className="mb-1 flex items-center justify-between font-mono text-[9px] text-slate-400">
                      <span>{t('photoStudio.histogramTitle')}</span>
                      <span>{histogram ? `${histogram.pixelCount.toLocaleString()} px` : '--'}</span>
                    </div>
                    <svg
                      data-testid="photo-histogram-svg"
                      viewBox="0 0 220 72"
                      className="h-16 w-full"
                    >
                      {histogram && (
                        <>
                          <path d={buildHistPath(histogram.luma, histogram.maxCount)} fill="rgba(226,232,240,0.28)" />
                          <path
                            d={buildHistPath(histogram.r, histogram.maxCount)}
                            fill="rgba(239,68,68,0.65)"
                            style={{ mixBlendMode: 'screen' }}
                          />
                          <path
                            d={buildHistPath(histogram.g, histogram.maxCount)}
                            fill="rgba(34,197,94,0.62)"
                            style={{ mixBlendMode: 'screen' }}
                          />
                          <path
                            d={buildHistPath(histogram.b, histogram.maxCount)}
                            fill="rgba(56,189,248,0.68)"
                            style={{ mixBlendMode: 'screen' }}
                          />
                        </>
                      )}
                    </svg>
                  </div>

                  {/* Interactive RGB Tone Curve */}
                  <div className="border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
                    <div className="mb-1 flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {t('photoStudio.curveTitle')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveAdjustments({
                            curvePoints: createDefaultAdjustments().curvePoints,
                          })
                        }
                        className="text-[10px] text-cyan-700 hover:underline dark:text-cyan-400"
                      >
                        {t('photoStudio.resetCurve')}
                      </button>
                    </div>
                    <svg
                      ref={curveSvgRef}
                      data-testid="photo-curve-svg"
                      viewBox="0 0 200 120"
                      onClick={handleCurveSvgClick}
                      onPointerMove={handleCurveSvgPointerMove}
                      onPointerUp={() => setDraggingCurveIdx(null)}
                      onPointerLeave={() => setDraggingCurveIdx(null)}
                      className="h-28 w-full cursor-crosshair border border-slate-300 bg-slate-900 dark:border-slate-700"
                    >
                      {/* 4x4 grid */}
                      {[50, 100, 150].map((gx) => (
                        <line key={gx} x1={gx} y1={0} x2={gx} y2={120} stroke="#334155" strokeWidth="0.6" />
                      ))}
                      {[30, 60, 90].map((gy) => (
                        <line key={gy} x1={0} y1={gy} x2={200} y2={gy} stroke="#334155" strokeWidth="0.6" />
                      ))}
                      {/* Diagonal reference */}
                      <line x1={0} y1={120} x2={200} y2={0} stroke="#475569" strokeDasharray="3 3" strokeWidth="0.8" />
                      {/* Active LUT curve */}
                      <path d={curveSvgPath} fill="none" stroke="#38bdf8" strokeWidth="1.8" />
                      {/* Draggable control points */}
                      {curvePoints.map((pt, idx) => {
                        const cx = (pt.x / 255) * 200;
                        const cy = 120 - (pt.y / 255) * 120;
                        return (
                          <circle
                            key={`${idx}-${pt.x}`}
                            cx={cx}
                            cy={cy}
                            r={4.5}
                            fill="#f8fafc"
                            stroke="#0284c7"
                            strokeWidth="1.5"
                            className="cursor-grab"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setDraggingCurveIdx(idx);
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              if (idx === 0 || idx === curvePoints.length - 1) return;
                              updateActiveAdjustments({
                                curvePoints: curvePoints.filter((_, i) => i !== idx),
                              });
                            }}
                          />
                        );
                      })}
                    </svg>
                  </div>

                  {/* Tone & Color Sliders */}
                  <div className="space-y-2">
                    {[
                      { key: 'exposure' as const, min: -2, max: 2, step: 0.05, testId: 'photo-adj-exposure' },
                      { key: 'brightness' as const, min: -100, max: 100, step: 1 },
                      { key: 'contrast' as const, min: -100, max: 100, step: 1, testId: 'photo-adj-contrast' },
                      { key: 'saturation' as const, min: -100, max: 100, step: 1 },
                      { key: 'hue' as const, min: -180, max: 180, step: 1 },
                      { key: 'temperature' as const, min: -100, max: 100, step: 1 },
                      { key: 'levelsBlack' as const, min: 0, max: 200, step: 1 },
                      { key: 'levelsGamma' as const, min: 0.3, max: 2.5, step: 0.05 },
                      { key: 'levelsWhite' as const, min: 55, max: 255, step: 1 },
                    ].map((s) => {
                      const val = activeLayer.adjustments[s.key];
                      return (
                        <div key={s.key} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-slate-600 dark:text-slate-300">
                              {t(`photoStudio.adj.${s.key}`)}
                            </span>
                            <span className="font-mono tabular-nums text-slate-500">
                              {s.step < 1 ? Number(val).toFixed(2) : Math.round(val)}
                            </span>
                          </div>
                          <input
                            type="range"
                            data-testid={s.testId}
                            min={s.min}
                            max={s.max}
                            step={s.step}
                            value={val}
                            onChange={(e) =>
                              updateActiveAdjustments({ [s.key]: Number(e.target.value) })
                            }
                            className="w-full accent-cyan-600"
                          />
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    data-testid="photo-adj-reset-btn"
                    onClick={() => updateActiveLayer((l) => ({ ...l, adjustments: createDefaultAdjustments() }))}
                    className="w-full border border-slate-300 bg-white py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {t('photoStudio.resetAdjustments')}
                  </button>
                </div>
              )}

              {/* TAB 3: PIXEL FILTERS & CANVAS INFO */}
              {inspectorTab === 'fx' && (
                <div className="flex-1 space-y-3 overflow-y-auto p-2.5 text-[11px]">
                  <div className="space-y-2 border border-slate-200 p-2 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                      {t('photoStudio.fxBlurTitle')}
                    </div>
                    <label className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span>r={blurRadius}px</span>
                      <input
                        type="range"
                        min={1}
                        max={12}
                        value={blurRadius}
                        onChange={(e) => setBlurRadius(Number(e.target.value))}
                        className="flex-1 accent-cyan-600"
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="photo-fx-blur-btn"
                      onClick={() =>
                        handleApplyFilter(
                          { type: 'gaussian_blur', radius: blurRadius },
                          t('photoStudio.fxBlurTitle')
                        )
                      }
                      className="w-full border border-slate-300 bg-white py-1 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.applyBtn')}
                    </button>
                  </div>

                  <div className="space-y-2 border border-slate-200 p-2 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                      {t('photoStudio.fxSharpenTitle')}
                    </div>
                    <label className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span>{sharpenAmount.toFixed(1)}×</span>
                      <input
                        type="range"
                        min={0.3}
                        max={3}
                        step={0.1}
                        value={sharpenAmount}
                        onChange={(e) => setSharpenAmount(Number(e.target.value))}
                        className="flex-1 accent-cyan-600"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span>r={sharpenRadius}px</span>
                      <input
                        type="range"
                        min={1}
                        max={6}
                        value={sharpenRadius}
                        onChange={(e) => setSharpenRadius(Number(e.target.value))}
                        className="flex-1 accent-cyan-600"
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="photo-fx-sharpen-btn"
                      onClick={() =>
                        handleApplyFilter(
                          { type: 'unsharp_mask', amount: sharpenAmount, radius: sharpenRadius },
                          t('photoStudio.fxSharpenTitle')
                        )
                      }
                      className="w-full border border-slate-300 bg-white py-1 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.applyBtn')}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5">
                    <button
                      type="button"
                      data-testid="photo-fx-denoise-btn"
                      onClick={() =>
                        handleApplyFilter({ type: 'median_denoise' }, t('photoStudio.fxDenoiseBtn'))
                      }
                      className="border border-slate-300 bg-white py-1.5 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {t('photoStudio.fxDenoiseBtn')}
                    </button>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        data-testid="photo-fx-grayscale-btn"
                        onClick={() =>
                          handleApplyFilter({ type: 'grayscale' }, t('photoStudio.fxGrayscaleBtn'))
                        }
                        className="border border-slate-300 bg-white py-1.5 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                      >
                        {t('photoStudio.fxGrayscaleBtn')}
                      </button>
                      <button
                        type="button"
                        data-testid="photo-fx-invert-btn"
                        onClick={() =>
                          handleApplyFilter({ type: 'invert' }, t('photoStudio.fxInvertBtn'))
                        }
                        className="border border-slate-300 bg-white py-1.5 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                      >
                        {t('photoStudio.fxInvertBtn')}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1 border-t border-slate-200 pt-2.5 font-mono text-[10px] text-slate-500 dark:border-slate-800">
                    <div className="flex justify-between">
                      <span>{t('photoStudio.canvasDimLabel')}</span>
                      <span>
                        {doc.width} × {doc.height} px
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>DPI</span>
                      <span>{doc.dpi}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>{t('photoStudio.layerCountLabel')}</span>
                      <span>{doc.layers.length}</span>
                    </div>
                    {selectionMask && (
                      <div className="flex justify-between text-cyan-700 dark:text-cyan-400">
                        <span>{t('photoStudio.selectedPxLabel')}</span>
                        <span>{selectionMask.pixelCount.toLocaleString()} px</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      {/* Workspace File Picker Modal (Real LabFileVault integration) */}
      <WorkspaceFilePickerModal
        open={vaultPickerOpen}
        title={t('photoStudio.vaultPickerTitle')}
        acceptKinds={['microscopy']}
        acceptAttr=".png,.jpg,.jpeg,.webp,.bmp,.svg,.tif,.tiff"
        multiple
        sampleOptions={[
          {
            id: 'journal_cover',
            label: t('photoStudio.sampleJournalCover'),
            testId: 'photo-vault-sample-journal',
          },
          {
            id: 'white_bg_cutout',
            label: t('photoStudio.sampleWhiteBgCutout'),
            testId: 'photo-vault-sample-whitebg',
          },
        ]}
        onClose={() => setVaultPickerOpen(false)}
        onSelectFiles={(files) => void handleLoadVaultFiles(files)}
        onSelectSample={(id) => handleLoadSample(id as PhotoSamplePresetId)}
      />

      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`${(doc?.title || 'photo_studio_project').replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.lfpsd.json`}
        extension=".lfpsd.json"
        defaultFolderPath="/專業設計與影音"
        studioToolId="photo_studio"
        mimeType="application/json"
        defaultTags={['PhotoStudio', 'Layered']}
        getPayload={() => {
          const outCanvas = doc ? renderExportCanvas(false) : null;
          return {
            content: doc ? serializePhotoProject(doc) : '{}',
            thumbnailUrl: outCanvas ? outCanvas.toDataURL('image/png') : undefined,
          };
        }}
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

export default PhotoStudioWindow;
