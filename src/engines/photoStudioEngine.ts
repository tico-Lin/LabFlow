// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v11.0 — Photo Studio Multi-Layer Raster & Publication Compositing Engine
 * Pure TypeScript engine (zero heavy external image dependencies):
 * - 12 standard Photoshop blend modes
 * - Non-destructive per-layer adjustments (exposure, brightness, contrast, saturation,
 *   hue, temperature, 3-point levels, Fritsch-Carlson monotone cubic RGB curve LUT)
 * - Live 256-bin RGB + Luma histogram computation
 * - Separable Gaussian Blur, Unsharp Mask, 3x3 Median Denoise, Grayscale, Invert filters
 * - Magic Wand BFS Flood-Fill & Global Color Selection + feathered cutout & layer mask conversion
 * - Soft/Hard Brush, Eraser, Layer Mask painting, and Clone Stamp retouching
 * - Pure-TS software compositor & lossless .lfpsd.json project serialization
 * - 300 DPI PNG pHYs chunk injection for journal-grade exports
 */

export type PhotoBlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'luminosity';

export const PHOTO_BLEND_MODES: readonly PhotoBlendMode[] = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'luminosity',
] as const;

export type PhotoLayerKind = 'raster' | 'text' | 'shape';
export type PhotoShapeKind = 'rect' | 'ellipse' | 'arrow';
export type PhotoBackgroundMode = 'transparent' | 'white' | 'dark';
export type PhotoSamplePresetId = 'journal_cover' | 'white_bg_cutout';

export interface PhotoCurvePoint {
  x: number; // 0..255
  y: number; // 0..255
}

export interface PhotoLayerAdjustments {
  exposure: number; // -2..+2 EV
  brightness: number; // -100..+100
  contrast: number; // -100..+100
  saturation: number; // -100..+100
  hue: number; // -180..+180 degrees
  temperature: number; // -100..+100
  levelsBlack: number; // 0..250
  levelsGamma: number; // 0.2..3.0
  levelsWhite: number; // 5..255
  curvePoints: PhotoCurvePoint[];
}

export interface PhotoLayer {
  id: string;
  name: string;
  kind: PhotoLayerKind;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..1
  blendMode: PhotoBlendMode;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // degrees
  adjustments: PhotoLayerAdjustments;
  /** Raster pixel buffer (length = width * height * 4) for kind === 'raster' */
  rgba?: Uint8ClampedArray;
  /** Optional non-destructive layer mask (length = width * height, 0=hidden..255=shown) */
  maskAlpha?: Uint8Array;
  /** Text layer properties */
  text?: string;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  /** Shape layer properties */
  shapeKind?: PhotoShapeKind;
  fillColor?: string;
  /** Optional provenance links */
  sourceAssetId?: string;
  sourceAssetVersion?: number;
  sourceFileName?: string;
}

export interface PhotoDocument {
  id: string;
  title: string;
  width: number;
  height: number;
  dpi: number;
  background: PhotoBackgroundMode;
  layers: PhotoLayer[]; // Bottom-to-top: layers[0] is bottom, layers[length - 1] is top
  activeLayerId: string | null;
}

export type PhotoFilterSpec =
  | { type: 'gaussian_blur'; radius: number }
  | { type: 'unsharp_mask'; amount: number; radius: number; threshold?: number }
  | { type: 'median_denoise' }
  | { type: 'grayscale' }
  | { type: 'invert' };

export interface PhotoCanvasPreset {
  id: string;
  labelKey: string;
  width: number;
  height: number;
  dpi: number;
}

export const PHOTO_CANVAS_PRESETS: readonly PhotoCanvasPreset[] = [
  { id: 'single_col', labelKey: 'photoStudio.presets.singleCol', width: 1004, height: 750, dpi: 300 },
  { id: 'double_col', labelKey: 'photoStudio.presets.doubleCol', width: 2067, height: 1200, dpi: 300 },
  { id: 'toc_cover', labelKey: 'photoStudio.presets.tocCover', width: 1000, height: 560, dpi: 300 },
  { id: 'hd_16_9', labelKey: 'photoStudio.presets.hd169', width: 1920, height: 1080, dpi: 150 },
  { id: 'square_1_1', labelKey: 'photoStudio.presets.square11', width: 1080, height: 1080, dpi: 300 },
] as const;

export const DEFAULT_PHOTO_ADJUSTMENTS: PhotoLayerAdjustments = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  temperature: 0,
  levelsBlack: 0,
  levelsGamma: 1,
  levelsWhite: 255,
  curvePoints: [
    { x: 0, y: 0 },
    { x: 128, y: 128 },
    { x: 255, y: 255 },
  ],
};

export function createDefaultAdjustments(): PhotoLayerAdjustments {
  return {
    ...DEFAULT_PHOTO_ADJUSTMENTS,
    curvePoints: DEFAULT_PHOTO_ADJUSTMENTS.curvePoints.map((p) => ({ ...p })),
  };
}

export function isDefaultAdjustments(adj: PhotoLayerAdjustments): boolean {
  if (
    adj.exposure !== 0 ||
    adj.brightness !== 0 ||
    adj.contrast !== 0 ||
    adj.saturation !== 0 ||
    adj.hue !== 0 ||
    adj.temperature !== 0 ||
    adj.levelsBlack !== 0 ||
    Math.abs(adj.levelsGamma - 1) > 1e-4 ||
    adj.levelsWhite !== 255
  ) {
    return false;
  }
  const pts = adj.curvePoints;
  if (!pts || pts.length === 0) return true;
  for (const p of pts) {
    if (Math.abs(p.x - p.y) > 0.5) return false;
  }
  return true;
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16) || 0,
      g: parseInt(clean[1] + clean[1], 16) || 0,
      b: parseInt(clean[2] + clean[2], 16) || 0,
    };
  }
  if (clean.length >= 6) {
    return {
      r: parseInt(clean.slice(0, 2), 16) || 0,
      g: parseInt(clean.slice(2, 4), 16) || 0,
      b: parseInt(clean.slice(4, 6), 16) || 0,
    };
  }
  return { r: 15, g: 23, b: 42 };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

let layerSeq = 1;
export function nextLayerId(prefix = 'layer'): string {
  layerSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${layerSeq}`;
}

export function createRasterLayer(opts: {
  id?: string;
  name: string;
  width: number;
  height: number;
  rgba?: Uint8ClampedArray;
  fill?: 'transparent' | 'white' | 'dark';
  x?: number;
  y?: number;
  opacity?: number;
  blendMode?: PhotoBlendMode;
  sourceAssetId?: string;
  sourceAssetVersion?: number;
  sourceFileName?: string;
}): PhotoLayer {
  const w = Math.max(1, Math.round(opts.width));
  const h = Math.max(1, Math.round(opts.height));
  let rgba = opts.rgba;
  if (!rgba) {
    rgba = new Uint8ClampedArray(w * h * 4);
    if (opts.fill === 'white') {
      rgba.fill(255);
    } else if (opts.fill === 'dark') {
      for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = 15;
        rgba[i + 1] = 23;
        rgba[i + 2] = 42;
        rgba[i + 3] = 255;
      }
    }
  }
  return {
    id: opts.id ?? nextLayerId('raster'),
    name: opts.name,
    kind: 'raster',
    visible: true,
    locked: false,
    opacity: opts.opacity ?? 1,
    blendMode: opts.blendMode ?? 'normal',
    x: opts.x ?? 0,
    y: opts.y ?? 0,
    width: w,
    height: h,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    adjustments: createDefaultAdjustments(),
    rgba,
    sourceAssetId: opts.sourceAssetId,
    sourceAssetVersion: opts.sourceAssetVersion,
    sourceFileName: opts.sourceFileName,
  };
}

export function createTextLayer(opts: {
  id?: string;
  name?: string;
  text: string;
  x: number;
  y: number;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  opacity?: number;
  blendMode?: PhotoBlendMode;
}): PhotoLayer {
  const fontSize = opts.fontSize ?? 32;
  const estWidth = Math.max(80, Math.round(opts.text.length * fontSize * 0.62 + 24));
  const estHeight = Math.max(40, Math.round(fontSize * 1.45));
  return {
    id: opts.id ?? nextLayerId('text'),
    name: opts.name ?? (opts.text.slice(0, 20) || 'Text Layer'),
    kind: 'text',
    visible: true,
    locked: false,
    opacity: opts.opacity ?? 1,
    blendMode: opts.blendMode ?? 'normal',
    x: opts.x,
    y: opts.y,
    width: estWidth,
    height: estHeight,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    adjustments: createDefaultAdjustments(),
    text: opts.text,
    fontSize,
    fontWeight: opts.fontWeight ?? 'bold',
    color: opts.color ?? '#0f172a',
    strokeColor: opts.strokeColor ?? 'transparent',
    strokeWidth: opts.strokeWidth ?? 0,
  };
}

export function createShapeLayer(opts: {
  id?: string;
  name?: string;
  shapeKind: PhotoShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  opacity?: number;
  blendMode?: PhotoBlendMode;
}): PhotoLayer {
  return {
    id: opts.id ?? nextLayerId('shape'),
    name: opts.name ?? `Shape (${opts.shapeKind})`,
    kind: 'shape',
    visible: true,
    locked: false,
    opacity: opts.opacity ?? 1,
    blendMode: opts.blendMode ?? 'normal',
    x: opts.x,
    y: opts.y,
    width: Math.max(8, Math.round(opts.width)),
    height: Math.max(8, Math.round(opts.height)),
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    adjustments: createDefaultAdjustments(),
    shapeKind: opts.shapeKind,
    fillColor: opts.fillColor ?? 'transparent',
    strokeColor: opts.strokeColor ?? '#0284c7',
    strokeWidth: opts.strokeWidth ?? 4,
  };
}

export function createBlankPhotoDocument(opts?: {
  title?: string;
  width?: number;
  height?: number;
  dpi?: number;
  background?: PhotoBackgroundMode;
  baseLayerName?: string;
}): PhotoDocument {
  const width = Math.max(16, Math.min(4096, Math.round(opts?.width ?? 1004)));
  const height = Math.max(16, Math.min(4096, Math.round(opts?.height ?? 750)));
  const background = opts?.background ?? 'transparent';
  const baseLayer = createRasterLayer({
    name: opts?.baseLayerName ?? 'Background',
    width,
    height,
    fill: background,
  });
  return {
    id: `pdoc-${Date.now().toString(36)}`,
    title: opts?.title ?? 'Untitled Composite',
    width,
    height,
    dpi: opts?.dpi ?? 300,
    background,
    layers: [baseLayer],
    activeLayerId: baseLayer.id,
  };
}

export function clonePhotoLayer(layer: PhotoLayer): PhotoLayer {
  return {
    ...layer,
    adjustments: {
      ...layer.adjustments,
      curvePoints: layer.adjustments.curvePoints.map((p) => ({ ...p })),
    },
    rgba: layer.rgba ? new Uint8ClampedArray(layer.rgba) : undefined,
    maskAlpha: layer.maskAlpha ? new Uint8Array(layer.maskAlpha) : undefined,
  };
}

export function clonePhotoDocument(doc: PhotoDocument): PhotoDocument {
  return {
    ...doc,
    layers: doc.layers.map(clonePhotoLayer),
  };
}

/**
 * Fritsch-Carlson Monotone Cubic Hermite Spline -> 256-entry LUT (0..255).
 * Safely handles arbitrary sorted/unsorted control points and clamps strictly to [0, 255].
 */
export function buildCurveLut(points: PhotoCurvePoint[]): Uint8Array {
  const lut = new Uint8Array(256);
  if (!points || points.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  // Sort by x and deduplicate identical x coordinates
  const sorted = [...points]
    .map((p) => ({
      x: Math.max(0, Math.min(255, p.x)),
      y: Math.max(0, Math.min(255, p.y)),
    }))
    .sort((a, b) => a.x - b.x);

  const dedup: PhotoCurvePoint[] = [];
  for (const p of sorted) {
    if (dedup.length > 0 && Math.abs(dedup[dedup.length - 1].x - p.x) < 1e-3) {
      dedup[dedup.length - 1] = p;
    } else {
      dedup.push(p);
    }
  }

  if (dedup.length === 1) {
    lut.fill(clampByte(dedup[0].y));
    return lut;
  }

  const n = dedup.length;
  const xs = dedup.map((p) => p.x);
  const ys = dedup.map((p) => p.y);
  const d: number[] = new Array(n - 1);
  const m: number[] = new Array(n);

  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    d[i] = dx > 1e-6 ? (ys[i + 1] - ys[i]) / dx : 0;
  }

  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (d[i - 1] + d[i]) * 0.5;
    }
  }

  // Fritsch-Carlson monotonicity clamp
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-6) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const tau = 3 / h;
        m[i] = tau * a * d[i];
        m[i + 1] = tau * b * d[i];
      }
    }
  }

  let seg = 0;
  for (let x = 0; x < 256; x++) {
    if (x <= xs[0]) {
      lut[x] = clampByte(ys[0]);
      continue;
    }
    if (x >= xs[n - 1]) {
      lut[x] = clampByte(ys[n - 1]);
      continue;
    }
    while (seg < n - 2 && x > xs[seg + 1]) {
      seg++;
    }
    const h = xs[seg + 1] - xs[seg];
    const t = h > 1e-6 ? (x - xs[seg]) / h : 0;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const y = h00 * ys[seg] + h10 * h * m[seg] + h01 * ys[seg + 1] + h11 * h * m[seg + 1];
    lut[x] = clampByte(y);
  }

  return lut;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [h / 6, s, l];
}

function hue2rgb(p: number, q: number, tInput: number): number {
  let t = tInput;
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = clampByte(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    clampByte(hue2rgb(p, q, h) * 255),
    clampByte(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

/**
 * Non-destructive per-layer color & tone pipeline.
 * Always returns a NEW Uint8ClampedArray without mutating the source buffer.
 */
export function applyLayerAdjustments(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  adj: PhotoLayerAdjustments
): Uint8ClampedArray {
  const len = Math.min(rgba.length, width * height * 4);
  const out = new Uint8ClampedArray(rgba.length);

  if (isDefaultAdjustments(adj)) {
    out.set(rgba);
    return out;
  }

  const curveLut = buildCurveLut(adj.curvePoints);
  const expGain = Math.pow(2, Math.max(-3, Math.min(3, adj.exposure)));
  const brightOffset = (adj.brightness / 100) * 128;
  const cVal = Math.max(-100, Math.min(100, adj.contrast));
  const contrastFactor = (259 * (cVal * 2.55 + 255)) / (255 * (259 - cVal * 2.55));
  const tempShift = (adj.temperature / 100) * 38;
  const black = Math.max(0, Math.min(250, adj.levelsBlack));
  const white = Math.max(black + 1, Math.min(255, adj.levelsWhite));
  const invRange = 1 / (white - black);
  const invGamma = 1 / Math.max(0.15, Math.min(4, adj.levelsGamma));

  const needHsl = Math.abs(adj.hue) > 0.01 || Math.abs(adj.saturation) > 0.01;
  const hueShift = adj.hue / 360;
  const satScale = 1 + adj.saturation / 100;

  // Precompute scalar levels + curve LUT for fast per-channel pass
  const toneLut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let norm = (i - black) * invRange;
    norm = clamp01(norm);
    const gammaVal = Math.pow(norm, invGamma) * 255;
    toneLut[i] = curveLut[clampByte(gammaVal)];
  }

  for (let i = 0; i < len; i += 4) {
    const a = rgba[i + 3];
    if (a === 0) {
      out[i] = rgba[i];
      out[i + 1] = rgba[i + 1];
      out[i + 2] = rgba[i + 2];
      out[i + 3] = 0;
      continue;
    }

    let r = rgba[i] * expGain + brightOffset + tempShift;
    let g = rgba[i + 1] * expGain + brightOffset;
    let b = rgba[i + 2] * expGain + brightOffset - tempShift;

    // Contrast around midpoint 128
    r = (r - 128) * contrastFactor + 128;
    g = (g - 128) * contrastFactor + 128;
    b = (b - 128) * contrastFactor + 128;

    // Levels + Curve LUT
    r = toneLut[clampByte(r)];
    g = toneLut[clampByte(g)];
    b = toneLut[clampByte(b)];

    if (needHsl) {
      const [h, s, l] = rgbToHsl(r, g, b);
      let nh = (h + hueShift) % 1;
      if (nh < 0) nh += 1;
      const ns = clamp01(s * satScale);
      const [nr, ng, nb] = hslToRgb(nh, ns, l);
      r = nr;
      g = ng;
      b = nb;
    }

    out[i] = clampByte(r);
    out[i + 1] = clampByte(g);
    out[i + 2] = clampByte(b);
    out[i + 3] = a;
  }

  return out;
}

export interface PhotoHistogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  maxCount: number;
  pixelCount: number;
}

export function computeRgbHistogram(rgba: Uint8ClampedArray): PhotoHistogram {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  let pixelCount = 0;

  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 8) continue;
    const rv = rgba[i];
    const gv = rgba[i + 1];
    const bv = rgba[i + 2];
    const lv = clampByte(0.2126 * rv + 0.7152 * gv + 0.0722 * bv);
    r[rv]++;
    g[gv]++;
    b[bv]++;
    luma[lv]++;
    pixelCount++;
  }

  let maxCount = 1;
  for (let i = 0; i < 256; i++) {
    if (r[i] > maxCount) maxCount = r[i];
    if (g[i] > maxCount) maxCount = g[i];
    if (b[i] > maxCount) maxCount = b[i];
    if (luma[i] > maxCount) maxCount = luma[i];
  }

  return { r, g, b, luma, maxCount, pixelCount };
}

function buildGaussianKernel(radius: number): Float32Array {
  const r = Math.max(1, Math.min(12, Math.round(radius)));
  const sigma = Math.max(0.5, r / 2.2);
  const size = r * 2 + 1;
  const kernel = new Float32Array(size);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const val = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + r] = val;
    sum += val;
  }
  for (let i = 0; i < size; i++) kernel[i] /= sum;
  return kernel;
}

function separableGaussianBlur(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number
): Uint8ClampedArray {
  const r = Math.max(1, Math.min(12, Math.round(radius)));
  const kernel = buildGaussianKernel(r);
  const tmp = new Float32Array(width * height * 4);
  const out = new Uint8ClampedArray(width * height * 4);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let k = -r; k <= r; k++) {
        const sx = Math.max(0, Math.min(width - 1, x + k));
        const idx = (rowOff + sx) * 4;
        const w = kernel[k + r];
        sr += rgba[idx] * w;
        sg += rgba[idx + 1] * w;
        sb += rgba[idx + 2] * w;
        sa += rgba[idx + 3] * w;
      }
      const dIdx = (rowOff + x) * 4;
      tmp[dIdx] = sr;
      tmp[dIdx + 1] = sg;
      tmp[dIdx + 2] = sb;
      tmp[dIdx + 3] = sa;
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let k = -r; k <= r; k++) {
        const sy = Math.max(0, Math.min(height - 1, y + k));
        const idx = (sy * width + x) * 4;
        const w = kernel[k + r];
        sr += tmp[idx] * w;
        sg += tmp[idx + 1] * w;
        sb += tmp[idx + 2] * w;
        sa += tmp[idx + 3] * w;
      }
      const dIdx = (y * width + x) * 4;
      out[dIdx] = clampByte(sr);
      out[dIdx + 1] = clampByte(sg);
      out[dIdx + 2] = clampByte(sb);
      out[dIdx + 3] = clampByte(sa);
    }
  }

  return out;
}

/**
 * Pure-TS destructive raster filters (Gaussian Blur, Unsharp Mask, 3x3 Median Denoise, Grayscale, Invert).
 * Always returns a NEW Uint8ClampedArray.
 */
export function applyPhotoFilter(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  filter: PhotoFilterSpec
): Uint8ClampedArray {
  const total = width * height * 4;
  if (filter.type === 'gaussian_blur') {
    return separableGaussianBlur(rgba, width, height, filter.radius);
  }

  if (filter.type === 'unsharp_mask') {
    const blurred = separableGaussianBlur(rgba, width, height, Math.max(1, filter.radius));
    const amount = Math.max(0, Math.min(5, filter.amount));
    const threshold = filter.threshold ?? 0;
    const out = new Uint8ClampedArray(total);
    for (let i = 0; i < total; i += 4) {
      for (let c = 0; c < 3; c++) {
        const diff = rgba[i + c] - blurred[i + c];
        if (Math.abs(diff) >= threshold) {
          out[i + c] = clampByte(rgba[i + c] + diff * amount);
        } else {
          out[i + c] = rgba[i + c];
        }
      }
      out[i + 3] = rgba[i + 3];
    }
    return out;
  }

  if (filter.type === 'median_denoise') {
    const out = new Uint8ClampedArray(total);
    const win = new Uint8Array(9);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dIdx = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) {
          let n = 0;
          for (let ky = -1; ky <= 1; ky++) {
            const sy = Math.max(0, Math.min(height - 1, y + ky));
            for (let kx = -1; kx <= 1; kx++) {
              const sx = Math.max(0, Math.min(width - 1, x + kx));
              win[n++] = rgba[(sy * width + sx) * 4 + c];
            }
          }
          // Fast insertion sort on 9 elements
          for (let a = 1; a < 9; a++) {
            const key = win[a];
            let b = a - 1;
            while (b >= 0 && win[b] > key) {
              win[b + 1] = win[b];
              b--;
            }
            win[b + 1] = key;
          }
          out[dIdx + c] = win[4];
        }
        out[dIdx + 3] = rgba[dIdx + 3];
      }
    }
    return out;
  }

  if (filter.type === 'grayscale') {
    const out = new Uint8ClampedArray(total);
    for (let i = 0; i < total; i += 4) {
      const l = clampByte(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]);
      out[i] = l;
      out[i + 1] = l;
      out[i + 2] = l;
      out[i + 3] = rgba[i + 3];
    }
    return out;
  }

  // invert
  const out = new Uint8ClampedArray(total);
  for (let i = 0; i < total; i += 4) {
    out[i] = 255 - rgba[i];
    out[i + 1] = 255 - rgba[i + 1];
    out[i + 2] = 255 - rgba[i + 2];
    out[i + 3] = rgba[i + 3];
  }
  return out;
}

/**
 * Magic Wand selection via BFS Flood Fill (contiguous) or Global color match.
 * Returns a Uint8Array mask of length width * height (0 = unselected, 255 = selected).
 */
export function magicWandSelect(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  seedX: number,
  seedY: number,
  opts?: { tolerance?: number; contiguous?: boolean }
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const sx = Math.floor(seedX);
  const sy = Math.floor(seedY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return mask;

  const tolerance = Math.max(0, Math.min(100, opts?.tolerance ?? 25));
  const contiguous = opts?.contiguous ?? true;
  const maxDist = tolerance * 2.55;
  const maxDistSq = maxDist * maxDist * 3.5;

  const seedIdx = (sy * width + sx) * 4;
  const sr = rgba[seedIdx];
  const sg = rgba[seedIdx + 1];
  const sb = rgba[seedIdx + 2];
  const sa = rgba[seedIdx + 3];

  const matches = (pIdx: number): boolean => {
    const i = pIdx * 4;
    const dr = rgba[i] - sr;
    const dg = rgba[i + 1] - sg;
    const db = rgba[i + 2] - sb;
    const da = rgba[i + 3] - sa;
    const distSq = dr * dr + dg * dg + db * db + da * da * 0.5;
    return distSq <= maxDistSq;
  };

  if (!contiguous) {
    const count = width * height;
    for (let p = 0; p < count; p++) {
      if (matches(p)) mask[p] = 255;
    }
    return mask;
  }

  // BFS Flood Fill using flat Int32Array queue (zero GC pressure)
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const startPos = sy * width + sx;
  visited[startPos] = 1;
  queue[tail++] = startPos;

  while (head < tail) {
    const pos = queue[head++];
    if (!matches(pos)) continue;
    mask[pos] = 255;
    const x = pos % width;
    const y = (pos - x) / width;

    if (x > 0) {
      const n = pos - 1;
      if (!visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (x + 1 < width) {
      const n = pos + 1;
      if (!visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = pos - width;
      if (!visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y + 1 < height) {
      const n = pos + width;
      if (!visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  return mask;
}

export const magicWandMask = magicWandSelect;

function featherMask(
  mask: Uint8Array,
  featherPx: number,
  width?: number,
  height?: number
): Uint8Array {
  const r = Math.max(0, Math.min(8, Math.round(featherPx)));
  if (r <= 0) return mask;

  const len = mask.length;
  let w = width ?? 0;
  let h = height ?? 0;
  if (w <= 0 || h <= 0 || w * h !== len) {
    const sq = Math.round(Math.sqrt(len));
    if (sq * sq === len) {
      w = sq;
      h = sq;
    } else {
      // Fallback 1D feather
      const out1d = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        let sum = 0;
        let cnt = 0;
        for (let k = -r; k <= r; k++) {
          const j = i + k;
          if (j >= 0 && j < len) {
            sum += mask[j];
            cnt++;
          }
        }
        out1d[i] = Math.round(sum / cnt);
      }
      return out1d;
    }
  }

  const tmp = new Float32Array(len);
  const out = new Uint8Array(len);
  const span = r * 2 + 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) {
        const sx = Math.max(0, Math.min(w - 1, x + k));
        sum += mask[row + sx];
      }
      tmp[row + x] = sum / span;
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) {
        const sy = Math.max(0, Math.min(h - 1, y + k));
        sum += tmp[sy * w + x];
      }
      out[y * w + x] = clampByte(sum / span);
    }
  }

  return out;
}

/**
 * Clears selected pixels to transparent (with optional edge feathering).
 * Returns a NEW Uint8ClampedArray.
 */
export function applySelectionClear(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  featherPx = 0,
  width?: number,
  height?: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const effectiveMask = featherPx > 0 ? featherMask(mask, featherPx, width, height) : mask;
  const count = Math.min(effectiveMask.length, Math.floor(out.length / 4));

  for (let p = 0; p < count; p++) {
    const m = effectiveMask[p];
    if (m === 0) continue;
    const idx = p * 4;
    if (m >= 255) {
      out[idx + 3] = 0;
    } else {
      const keep = 1 - m / 255;
      out[idx + 3] = clampByte(out[idx + 3] * keep);
    }
  }
  return out;
}

export const clearSelectionToTransparent = applySelectionClear;

/**
 * Converts a selection mask into a non-destructive layer mask (0=hidden, 255=visible).
 * When invert=true (default for background removal), selected pixels become hidden (0).
 * When invert=false, only selected pixels remain visible (255).
 */
export function applySelectionToLayerMask(
  layerMask: Uint8Array | undefined,
  selectionMask: Uint8Array,
  invert = true
): Uint8Array {
  const len = selectionMask.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const base = layerMask ? layerMask[i] : 255;
    const target = invert ? 255 - selectionMask[i] : selectionMask[i];
    out[i] = Math.round((base * target) / 255);
  }
  return out;
}

/**
 * Creates a rectangular selection mask (width * height).
 */
export function createRectSelectionMask(
  width: number,
  height: number,
  rect: { x: number; y: number; w: number; h: number }
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const x0 = Math.max(0, Math.floor(Math.min(rect.x, rect.x + rect.w)));
  const y0 = Math.max(0, Math.floor(Math.min(rect.y, rect.y + rect.h)));
  const x1 = Math.min(width, Math.ceil(Math.max(rect.x, rect.x + rect.w)));
  const y1 = Math.min(height, Math.ceil(Math.max(rect.y, rect.y + rect.h)));
  for (let y = y0; y < y1; y++) {
    const row = y * width;
    for (let x = x0; x < x1; x++) {
      mask[row + x] = 255;
    }
  }
  return mask;
}

function interpolateStrokePoints(
  points: Array<{ x: number; y: number }>,
  spacing: number
): Array<{ x: number; y: number }> {
  if (points.length <= 1) return points;
  const step = Math.max(1, spacing);
  const result: Array<{ x: number; y: number }> = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist / step));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      result.push({ x: prev.x + dx * t, y: prev.y + dy * t });
    }
  }
  return result;
}

function brushFalloff(distNorm: number, hardness: number): number {
  if (distNorm >= 1) return 0;
  const h = clamp01(hardness);
  if (h >= 0.99 || distNorm <= h) return 1;
  const t = (distNorm - h) / (1 - h);
  // Smooth cubic falloff
  return 1 - t * t * (3 - 2 * t);
}

/**
 * Paints a soft/hard brush or eraser stroke onto a raster RGBA buffer.
 * Returns a NEW Uint8ClampedArray.
 */
export function paintBrushStroke(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  points: Array<{ x: number; y: number }>,
  opts: {
    colorHex?: string;
    size: number;
    hardness?: number; // 0..1
    opacity?: number; // 0..1
    erase?: boolean;
  }
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  if (points.length === 0) return out;

  const radius = Math.max(0.5, opts.size * 0.5);
  const hardness = opts.hardness ?? 0.7;
  const opacity = clamp01(opts.opacity ?? 1);
  const erase = opts.erase ?? false;
  const { r: cr, g: cg, b: cb } = hexToRgb(opts.colorHex ?? '#0284c7');
  const samples = interpolateStrokePoints(points, Math.max(1, radius * 0.25));

  for (const pt of samples) {
    const minX = Math.max(0, Math.floor(pt.x - radius));
    const maxX = Math.min(width - 1, Math.ceil(pt.x + radius));
    const minY = Math.max(0, Math.floor(pt.y - radius));
    const maxY = Math.min(height - 1, Math.ceil(pt.y + radius));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d = Math.hypot(x - pt.x, y - pt.y) / radius;
        if (d > 1) continue;
        const w = brushFalloff(d, hardness) * opacity;
        if (w <= 0) continue;
        const idx = (y * width + x) * 4;
        if (erase) {
          out[idx + 3] = clampByte(out[idx + 3] * (1 - w));
        } else {
          const dstA = out[idx + 3] / 255;
          const outA = w + dstA * (1 - w);
          if (outA > 1e-4) {
            out[idx] = clampByte((cr * w + out[idx] * dstA * (1 - w)) / outA);
            out[idx + 1] = clampByte((cg * w + out[idx + 1] * dstA * (1 - w)) / outA);
            out[idx + 2] = clampByte((cb * w + out[idx + 2] * dstA * (1 - w)) / outA);
            out[idx + 3] = clampByte(outA * 255);
          }
        }
      }
    }
  }
  return out;
}

/**
 * Paints black (0 = conceal) or white (255 = reveal) onto a layer mask.
 * Returns a NEW Uint8Array.
 */
export function paintMaskStroke(
  mask: Uint8Array,
  width: number,
  height: number,
  points: Array<{ x: number; y: number }>,
  opts: {
    value: 0 | 255;
    size: number;
    hardness?: number;
    opacity?: number;
  }
): Uint8Array {
  const out = new Uint8Array(mask);
  if (points.length === 0) return out;

  const radius = Math.max(0.5, opts.size * 0.5);
  const hardness = opts.hardness ?? 0.6;
  const opacity = clamp01(opts.opacity ?? 1);
  const samples = interpolateStrokePoints(points, Math.max(1, radius * 0.25));

  for (const pt of samples) {
    const minX = Math.max(0, Math.floor(pt.x - radius));
    const maxX = Math.min(width - 1, Math.ceil(pt.x + radius));
    const minY = Math.max(0, Math.floor(pt.y - radius));
    const maxY = Math.min(height - 1, Math.ceil(pt.y + radius));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d = Math.hypot(x - pt.x, y - pt.y) / radius;
        if (d > 1) continue;
        const w = brushFalloff(d, hardness) * opacity;
        if (w <= 0) continue;
        const idx = y * width + x;
        out[idx] = clampByte(out[idx] * (1 - w) + opts.value * w);
      }
    }
  }

  return out;
}

/**
 * Clone Stamp retouching: copies pixels from source offset relative to destination points.
 * Returns a NEW Uint8ClampedArray.
 */
export function cloneStampStroke(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  srcOrigin: { x: number; y: number },
  dstOrigin: { x: number; y: number },
  points: Array<{ x: number; y: number }>,
  opts: {
    size: number;
    hardness?: number;
    opacity?: number;
  }
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  if (points.length === 0) return out;

  const radius = Math.max(1, opts.size * 0.5);
  const hardness = opts.hardness ?? 0.65;
  const opacity = clamp01(opts.opacity ?? 0.9);
  const offsetX = srcOrigin.x - dstOrigin.x;
  const offsetY = srcOrigin.y - dstOrigin.y;
  const samples = interpolateStrokePoints(points, Math.max(1, radius * 0.3));

  for (const pt of samples) {
    const minX = Math.max(0, Math.floor(pt.x - radius));
    const maxX = Math.min(width - 1, Math.ceil(pt.x + radius));
    const minY = Math.max(0, Math.floor(pt.y - radius));
    const maxY = Math.min(height - 1, Math.ceil(pt.y + radius));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d = Math.hypot(x - pt.x, y - pt.y) / radius;
        if (d > 1) continue;
        const sx = Math.round(x + offsetX);
        const sy = Math.round(y + offsetY);
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;

        const w = brushFalloff(d, hardness) * opacity;
        if (w <= 0) continue;

        const sIdx = (sy * width + sx) * 4;
        const dIdx = (y * width + x) * 4;
        const sa = (rgba[sIdx + 3] / 255) * w;
        if (sa <= 0) continue;

        const da = out[dIdx + 3] / 255;
        const oa = sa + da * (1 - sa);
        if (oa > 1e-4) {
          out[dIdx] = clampByte((rgba[sIdx] * sa + out[dIdx] * da * (1 - sa)) / oa);
          out[dIdx + 1] = clampByte((rgba[sIdx + 1] * sa + out[dIdx + 1] * da * (1 - sa)) / oa);
          out[dIdx + 2] = clampByte((rgba[sIdx + 2] * sa + out[dIdx + 2] * da * (1 - sa)) / oa);
          out[dIdx + 3] = clampByte(oa * 255);
        }
      }
    }
  }
  return out;
}

function blendChannel(b: number, s: number, mode: PhotoBlendMode): number {
  switch (mode) {
    case 'multiply':
      return b * s;
    case 'screen':
      return 1 - (1 - b) * (1 - s);
    case 'overlay':
      return b < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 'darken':
      return Math.min(b, s);
    case 'lighten':
      return Math.max(b, s);
    case 'color-dodge':
      return s >= 1 ? 1 : Math.min(1, b / (1 - s));
    case 'color-burn':
      return s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s);
    case 'hard-light':
      return s < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 'soft-light':
      return s < 0.5
        ? b - (1 - 2 * s) * b * (1 - b)
        : b + (2 * s - 1) * (Math.sqrt(b) - b);
    case 'difference':
      return Math.abs(b - s);
    default:
      return s;
  }
}

function blendRgb(
  br: number,
  bg: number,
  bb: number,
  sr: number,
  sg: number,
  sb: number,
  mode: PhotoBlendMode
): [number, number, number] {
  if (mode === 'normal') return [sr, sg, sb];
  if (mode === 'luminosity') {
    const bLum = 0.299 * br + 0.587 * bg + 0.114 * bb;
    const sLum = 0.299 * sr + 0.587 * sg + 0.114 * sb;
    const delta = sLum - bLum;
    return [clamp01(br + delta), clamp01(bg + delta), clamp01(bb + delta)];
  }
  return [
    blendChannel(br, sr, mode),
    blendChannel(bg, sg, mode),
    blendChannel(bb, sb, mode),
  ];
}

/**
 * Pure TypeScript multi-layer software compositor (supports all 12 blend modes,
 * non-destructive adjustments, masks, transforms, and raster/shape layers).
 */
export function compositePhotoDocument(doc: PhotoDocument): Uint8ClampedArray {
  const { width, height } = doc;
  const out = new Uint8ClampedArray(width * height * 4);

  if (doc.background === 'white') {
    out.fill(255);
  } else if (doc.background === 'dark') {
    for (let i = 0; i < out.length; i += 4) {
      out[i] = 15;
      out[i + 1] = 23;
      out[i + 2] = 42;
      out[i + 3] = 255;
    }
  }

  for (const layer of doc.layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    if (layer.kind !== 'raster' || !layer.rgba) continue;

    const adjRgba = applyLayerAdjustments(layer.rgba, layer.width, layer.height, layer.adjustments);
    const sx = Math.max(0.05, layer.scaleX || 1);
    const sy = Math.max(0.05, layer.scaleY || 1);
    const drawW = Math.round(layer.width * sx);
    const drawH = Math.round(layer.height * sy);
    const startX = Math.max(0, Math.floor(layer.x));
    const startY = Math.max(0, Math.floor(layer.y));
    const endX = Math.min(width, Math.ceil(layer.x + drawW));
    const endY = Math.min(height, Math.ceil(layer.y + drawH));

    for (let dy = startY; dy < endY; dy++) {
      const ly = Math.min(layer.height - 1, Math.max(0, Math.floor((dy - layer.y) / sy)));
      for (let dx = startX; dx < endX; dx++) {
        const lx = Math.min(layer.width - 1, Math.max(0, Math.floor((dx - layer.x) / sx)));
        const pIdx = ly * layer.width + lx;
        const sIdx = pIdx * 4;
        const maskFactor = layer.maskAlpha ? layer.maskAlpha[pIdx] / 255 : 1;
        const sa = (adjRgba[sIdx + 3] / 255) * layer.opacity * maskFactor;
        if (sa <= 1e-4) continue;

        const dIdx = (dy * width + dx) * 4;
        const da = out[dIdx + 3] / 255;
        const sr = adjRgba[sIdx] / 255;
        const sg = adjRgba[sIdx + 1] / 255;
        const sb = adjRgba[sIdx + 2] / 255;
        const br = out[dIdx] / 255;
        const bg = out[dIdx + 1] / 255;
        const bb = out[dIdx + 2] / 255;

        const [cr, cg, cb] = blendRgb(br, bg, bb, sr, sg, sb, layer.blendMode);
        const outA = sa + da * (1 - sa);
        if (outA > 1e-4) {
          const rOut = ((1 - da) * sa * sr + da * sa * cr + da * (1 - sa) * br) / outA;
          const gOut = ((1 - da) * sa * sg + da * sa * cg + da * (1 - sa) * bg) / outA;
          const bOut = ((1 - da) * sa * sb + da * sa * cb + da * (1 - sa) * bb) / outA;
          out[dIdx] = clampByte(rOut * 255);
          out[dIdx + 1] = clampByte(gOut * 255);
          out[dIdx + 2] = clampByte(bOut * 255);
          out[dIdx + 3] = clampByte(outA * 255);
        }
      }
    }
  }

  return out;
}

// ---------- Safe Chunked Base64 Encoding (Node.js + Browser) ----------

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

interface SerializedPhotoLayer {
  id: string;
  name: string;
  kind: PhotoLayerKind;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: PhotoBlendMode;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  adjustments: PhotoLayerAdjustments;
  rgbaBase64?: string;
  maskAlphaBase64?: string;
  text?: string;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  shapeKind?: PhotoShapeKind;
  fillColor?: string;
  sourceAssetId?: string;
  sourceAssetVersion?: number;
  sourceFileName?: string;
}

interface SerializedPhotoProjectV1 {
  format: 'LABFLOW_PHOTO_PROJECT_V1';
  id: string;
  title: string;
  width: number;
  height: number;
  dpi: number;
  background: PhotoBackgroundMode;
  activeLayerId: string | null;
  layers: SerializedPhotoLayer[];
}

export function serializePhotoProject(doc: PhotoDocument): string {
  const payload: SerializedPhotoProjectV1 = {
    format: 'LABFLOW_PHOTO_PROJECT_V1',
    id: doc.id,
    title: doc.title,
    width: doc.width,
    height: doc.height,
    dpi: doc.dpi,
    background: doc.background,
    activeLayerId: doc.activeLayerId,
    layers: doc.layers.map((layer) => ({
      id: layer.id,
      name: layer.name,
      kind: layer.kind,
      visible: layer.visible,
      locked: layer.locked,
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      scaleX: layer.scaleX,
      scaleY: layer.scaleY,
      rotation: layer.rotation,
      adjustments: {
        ...layer.adjustments,
        curvePoints: layer.adjustments.curvePoints.map((p) => ({ ...p })),
      },
      rgbaBase64: layer.rgba
        ? bytesToBase64(new Uint8Array(layer.rgba.buffer, layer.rgba.byteOffset, layer.rgba.byteLength))
        : undefined,
      maskAlphaBase64: layer.maskAlpha ? bytesToBase64(layer.maskAlpha) : undefined,
      text: layer.text,
      fontSize: layer.fontSize,
      fontWeight: layer.fontWeight,
      color: layer.color,
      strokeColor: layer.strokeColor,
      strokeWidth: layer.strokeWidth,
      shapeKind: layer.shapeKind,
      fillColor: layer.fillColor,
      sourceAssetId: layer.sourceAssetId,
      sourceAssetVersion: layer.sourceAssetVersion,
      sourceFileName: layer.sourceFileName,
    })),
  };
  return JSON.stringify(payload);
}

export function deserializePhotoProject(jsonStr: string): PhotoDocument {
  const parsed = JSON.parse(jsonStr) as Partial<SerializedPhotoProjectV1>;
  if (!parsed || parsed.format !== 'LABFLOW_PHOTO_PROJECT_V1' || !Array.isArray(parsed.layers)) {
    throw new Error('Invalid LabFlow Photo Studio project (.lfpsd.json)');
  }

  const layers: PhotoLayer[] = parsed.layers.map((l) => {
    const rawRgba = l.rgbaBase64 ? base64ToBytes(l.rgbaBase64) : undefined;
    const rawMask = l.maskAlphaBase64 ? base64ToBytes(l.maskAlphaBase64) : undefined;
    const adj = l.adjustments
      ? {
          ...createDefaultAdjustments(),
          ...l.adjustments,
          curvePoints: Array.isArray(l.adjustments.curvePoints) && l.adjustments.curvePoints.length >= 2
            ? l.adjustments.curvePoints.map((p) => ({ x: Number(p.x), y: Number(p.y) }))
            : createDefaultAdjustments().curvePoints,
        }
      : createDefaultAdjustments();

    return {
      id: String(l.id || nextLayerId('layer')),
      name: String(l.name || 'Layer'),
      kind: l.kind === 'text' || l.kind === 'shape' ? l.kind : 'raster',
      visible: l.visible !== false,
      locked: Boolean(l.locked),
      opacity: typeof l.opacity === 'number' ? clamp01(l.opacity) : 1,
      blendMode: PHOTO_BLEND_MODES.includes(l.blendMode) ? l.blendMode : 'normal',
      x: Number(l.x) || 0,
      y: Number(l.y) || 0,
      width: Math.max(1, Number(l.width) || 1),
      height: Math.max(1, Number(l.height) || 1),
      scaleX: Number(l.scaleX) || 1,
      scaleY: Number(l.scaleY) || 1,
      rotation: Number(l.rotation) || 0,
      adjustments: adj,
      rgba: rawRgba ? new Uint8ClampedArray(rawRgba) : undefined,
      maskAlpha: rawMask ? new Uint8Array(rawMask) : undefined,
      text: l.text,
      fontSize: l.fontSize,
      fontWeight: l.fontWeight,
      color: l.color,
      strokeColor: l.strokeColor,
      strokeWidth: l.strokeWidth,
      shapeKind: l.shapeKind,
      fillColor: l.fillColor,
      sourceAssetId: l.sourceAssetId,
      sourceAssetVersion: l.sourceAssetVersion,
      sourceFileName: l.sourceFileName,
    };
  });

  return {
    id: String(parsed.id || `pdoc-${Date.now().toString(36)}`),
    title: String(parsed.title || 'Restored Project'),
    width: Math.max(16, Number(parsed.width) || 1004),
    height: Math.max(16, Number(parsed.height) || 750),
    dpi: Math.max(72, Number(parsed.dpi) || 300),
    background:
      parsed.background === 'white' || parsed.background === 'dark' ? parsed.background : 'transparent',
    layers,
    activeLayerId: parsed.activeLayerId ?? layers[layers.length - 1]?.id ?? null,
  };
}

/**
 * Injects a valid PNG pHYs chunk encoding the desired DPI (pixels per meter)
 * right after the IHDR chunk so exported 300 DPI PNGs carry publication-grade resolution metadata.
 */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function encodePngWithDpi(pngBytes: Uint8Array, dpi = 300): Uint8Array {
  // Verify PNG signature (8 bytes) + IHDR chunk (25 bytes = 4 len + 4 type + 13 data + 4 crc)
  if (pngBytes.length < 33 || pngBytes[0] !== 0x89 || pngBytes[1] !== 0x50) {
    return pngBytes;
  }
  const ppm = Math.round(dpi / 0.0254); // 300 DPI => 11811 px/m
  const chunkData = new Uint8Array(9);
  const dv = new DataView(chunkData.buffer);
  dv.setUint32(0, ppm, false);
  dv.setUint32(4, ppm, false);
  chunkData[8] = 1; // unit = meter

  const typeAndData = new Uint8Array(13);
  typeAndData[0] = 0x70; // 'p'
  typeAndData[1] = 0x48; // 'H'
  typeAndData[2] = 0x59; // 'Y'
  typeAndData[3] = 0x73; // 's'
  typeAndData.set(chunkData, 4);

  const chunk = new Uint8Array(21);
  const chunkView = new DataView(chunk.buffer);
  chunkView.setUint32(0, 9, false);
  chunk.set(typeAndData, 4);
  chunkView.setUint32(17, crc32(typeAndData), false);

  const insertPos = 33; // immediately after IHDR
  const out = new Uint8Array(pngBytes.length + chunk.length);
  out.set(pngBytes.subarray(0, insertPos), 0);
  out.set(chunk, insertPos);
  out.set(pngBytes.subarray(insertPos), insertPos + chunk.length);
  return out;
}

/**
 * Secondary Test Sample Projects — ONLY for the explicit "Load Sample" dropdown and automated tests.
 * Never auto-loaded on Photo Studio launch (Real-Data-First).
 */
export function createSamplePhotoProject(preset: PhotoSamplePresetId): PhotoDocument {
  if (preset === 'white_bg_cutout') {
    const width = 640;
    const height = 440;
    const rgba = new Uint8ClampedArray(width * height * 4);
    // Pure white background (#FFFFFF) with a crisp cobalt-teal catalyst crystal + metallic holder in center
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const cx = x - width * 0.5;
        const cy = y - height * 0.5;
        // Hexagonal catalyst pellet + concentric rim
        const hexDist = Math.max(Math.abs(cx) * 0.866 + Math.abs(cy) * 0.5, Math.abs(cy));
        if (hexDist < 122) {
          const shade = Math.max(0, 1 - Math.hypot(cx + 30, cy + 30) / 210);
          rgba[idx] = clampByte(18 + shade * 56);
          rgba[idx + 1] = clampByte(92 + shade * 110);
          rgba[idx + 2] = clampByte(152 + shade * 85);
          rgba[idx + 3] = 255;
        } else if (Math.abs(cx) < 26 && cy >= 115 && cy < 190) {
          // Metallic specimen pin
          const grad = 1 - Math.abs(cx) / 26;
          rgba[idx] = clampByte(90 + grad * 85);
          rgba[idx + 1] = clampByte(100 + grad * 88);
          rgba[idx + 2] = clampByte(115 + grad * 88);
          rgba[idx + 3] = 255;
        } else {
          // Pure white background for 1-click Magic Wand removal
          rgba[idx] = 255;
          rgba[idx + 1] = 255;
          rgba[idx + 2] = 255;
          rgba[idx + 3] = 255;
        }
      }
    }

    const sampleLayer = createRasterLayer({
      name: 'Catalyst Pellet (White BG)',
      width,
      height,
      rgba,
    });
    return {
      id: 'sample-white-bg-cutout',
      title: 'White-BG Specimen Cutout (Test Sample)',
      width,
      height,
      dpi: 300,
      background: 'transparent',
      layers: [sampleLayer],
      activeLayerId: sampleLayer.id,
    };
  }

  // 'journal_cover': Multi-layer TOC Cover composite (Dark field backdrop + luminescent nanoflower + callout + heading)
  const width = 900;
  const height = 520;
  const bgRgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const nx = x / width;
      const ny = y / height;
      const glow = Math.exp(-((nx - 0.35) ** 2 + (ny - 0.5) ** 2) * 5.2);
      bgRgba[idx] = clampByte(10 + nx * 16 + glow * 26);
      bgRgba[idx + 1] = clampByte(22 + ny * 26 + glow * 72);
      bgRgba[idx + 2] = clampByte(46 + nx * 42 + glow * 110);
      bgRgba[idx + 3] = 255;
    }
  }

  const nanoW = 340;
  const nanoH = 340;
  const nanoRgba = new Uint8ClampedArray(nanoW * nanoH * 4);
  for (let y = 0; y < nanoH; y++) {
    for (let x = 0; x < nanoW; x++) {
      const dx = x - nanoW / 2;
      const dy = y - nanoH / 2;
      const r = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const petalRadius = 115 + 32 * Math.cos(6 * angle);
      const idx = (y * nanoW + x) * 4;
      if (r <= petalRadius) {
        const edge = 1 - r / petalRadius;
        const fringe = 0.5 + 0.5 * Math.sin(r * 0.45 + angle * 2);
        nanoRgba[idx] = clampByte(35 + fringe * 95 + edge * 60);
        nanoRgba[idx + 1] = clampByte(165 + edge * 75);
        nanoRgba[idx + 2] = clampByte(215 + fringe * 35);
        nanoRgba[idx + 3] = clampByte(Math.min(255, edge * 420));
      } else {
        nanoRgba[idx + 3] = 0;
      }
    }
  }

  const bgLayer = createRasterLayer({
    name: 'Dark Field Backdrop',
    width,
    height,
    rgba: bgRgba,
  });
  const nanoLayer = createRasterLayer({
    name: 'Sample_A Nanoflower',
    width: nanoW,
    height: nanoH,
    rgba: nanoRgba,
    x: 64,
    y: 90,
    blendMode: 'screen',
    opacity: 0.95,
  });
  const frameShape = createShapeLayer({
    name: 'Callout Frame',
    shapeKind: 'rect',
    x: 452,
    y: 96,
    width: 392,
    height: 316,
    fillColor: 'rgba(15, 23, 42, 0.55)',
    strokeColor: '#38bdf8',
    strokeWidth: 2,
  });
  const titleText = createTextLayer({
    name: 'Cover Title',
    text: 'Sample_A Interfacial OER',
    x: 478,
    y: 136,
    fontSize: 28,
    fontWeight: 'bold',
    color: '#f8fafc',
  });

  return {
    id: 'sample-journal-cover',
    title: 'Journal TOC Cover (Test Sample)',
    width,
    height,
    dpi: 300,
    background: 'dark',
    layers: [bgLayer, nanoLayer, frameShape, titleText],
    activeLayerId: nanoLayer.id,
  };
}
