// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v10.0 — Microscopy Pro Engine (SEM / TEM / HRTEM / SAED Standardizer & Dual-Space Analysis)
 * Pure TypeScript scientific engine:
 *  - Multi-vendor instrument metadata parser (JEOL, Hitachi TM4000, Gatan DM3/DM4, FEI/Thermo,
 *    ZEISS, TESCAN, ImageJ/OME-TIFF, Studio Smart Project TIFF SEM_STUDIO_SMART_V1)
 *  - Dual-space (Real Space nm/µm/Å <-> SAED Reciprocal Space 1/nm & d_hkl = 1/r) geometry & stats
 *  - Non-destructive pixel pipeline (Brightness, Contrast, Gamma, Auto-Stretch 1%-99%, CLAHE, Invert, 5 LUTs)
 *  - Adaptive luminance-aware 1-2-5 Scale Bar
 *  - Real 2D-FFT log power spectrum & dominant d_hkl peak extraction
 *  - Bidirectional 7-bit ASCII Studio Smart Project multi-page TIFF serialization
 */

import { fftRadix2 } from './mathUtils';
import {
  encodeMultiPageGrayscaleTiff,
  parseHitachiTm4000Metadata,
  parseJeolSemMetadata,
  parseTiffIfdSummary,
  sanitizeTiffAscii7Bit,
} from './nmrAcousticMicroscopyThermalEngine';

// ============================================================================
// 1. Core Data Structures
// ============================================================================

export type MicroscopySpaceMode = 'real' | 'reciprocal';

export type MicroscopyVendor =
  | 'JEOL'
  | 'Hitachi'
  | 'Gatan'
  | 'FEI/Thermo'
  | 'ZEISS'
  | 'TESCAN'
  | 'ImageJ/OME'
  | 'StudioSmart'
  | 'Manual';

export type MicroscopyLutId = 'grayscale' | 'cyan' | 'thermal' | 'viridis' | 'gold';

export type ScaleBarCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export type MicroscopySamplePresetId = 'jeol_sem' | 'hrtem_lattice' | 'saed_ring';

export interface MicroscopyCalibration {
  vendor: MicroscopyVendor;
  instrument: string;
  spaceMode: MicroscopySpaceMode;
  nmPerPx: number;
  invNmPerPx: number;
  acceleratingKv: number;
  magnification: number;
  cropBottomPx: number;
  sampleName?: string;
}

export interface Point2D {
  x: number;
  y: number;
}

export type MicroscopyAnnotationTool =
  | 'select'
  | 'calibrate'
  | 'measure'
  | 'parallel'
  | 'angle'
  | 'circle'
  | 'eds'
  | 'inset'
  | 'arrow'
  | 'text';

export type MicroscopyAnnotationKind = Exclude<MicroscopyAnnotationTool, 'select' | 'calibrate'>;

export interface MicroscopyAnnotation {
  id: string;
  kind: MicroscopyAnnotationKind;
  /** Primary control points in image pixel coordinates:
   * - measure / arrow: [p1, p2]
   * - parallel: [lineStart, lineEnd, offsetPoint]
   * - angle: [rayA, vertex, rayC]
   * - circle: [center, rimPoint]
   * - eds / text: [anchor]
   * - inset: [roiTopLeft, roiBottomRight, insetBoxTopLeft]
   */
  points: Point2D[];
  label?: string;
  color: string;
  fontSize?: number;
  zoomFactor?: number;
  spotIndex?: number;
}

export interface MicroscopyEnhancementParams {
  brightness: number; // -100 .. +100
  contrast: number; // 20 .. 250 (%)
  gamma: number; // 0.2 .. 3.0
  autoStretch: boolean; // 1% - 99% percentile stretch
  clahe: boolean; // tiled local adaptive histogram equalization
  invert: boolean;
  lut: MicroscopyLutId;
  cropBottomBar: boolean;
}

export const DEFAULT_MICROSCOPY_ENHANCEMENT: MicroscopyEnhancementParams = {
  brightness: 0,
  contrast: 105,
  gamma: 1.0,
  autoStretch: false,
  clahe: false,
  invert: false,
  lut: 'grayscale',
  cropBottomBar: false,
};

export interface MicroscopyMetadataInput {
  fileName?: string;
  textContent?: string;
  binaryBytes?: Uint8Array;
  imageWidth?: number;
  imageHeight?: number;
}

// ============================================================================
// 2. Multi-Vendor Metadata Parser (ParserFactory)
// ============================================================================

function decodeTextWithBom(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes);
  }
  // Heuristic for UTF-16LE without BOM (Hitachi .txt files often lack BOM)
  let zeroEven = 0;
  let zeroOdd = 0;
  const checkLen = Math.min(bytes.length, 64);
  for (let i = 0; i < checkLen; i++) {
    if (bytes[i] === 0) {
      if (i % 2 === 0) zeroEven++;
      else zeroOdd++;
    }
  }
  if (zeroOdd > checkLen * 0.25 && zeroEven < checkLen * 0.05) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

interface TiffCustomTagMap {
  tags: Map<number, string>;
  width: number;
  height: number;
}

function readTiffAsciiTags(bytes: Uint8Array): TiffCustomTagMap | null {
  if (bytes.length < 16) return null;
  const isLe = bytes[0] === 0x49 && bytes[1] === 0x49;
  const isBe = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!isLe && !isBe) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint16(2, isLe);
  if (magic !== 42) return null;

  let offset = view.getUint32(4, isLe);
  const tags = new Map<number, string>();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let width = 0;
  let height = 0;

  // Read first IFD (and optionally chain if needed, capped at 8 IFDs)
  let guard = 0;
  while (offset > 0 && offset + 2 <= bytes.byteLength && guard < 8) {
    guard++;
    const nTags = view.getUint16(offset, isLe);
    for (let i = 0; i < nTags; i++) {
      const e = offset + 2 + i * 12;
      if (e + 12 > bytes.byteLength) break;
      const tag = view.getUint16(e, isLe);
      const type = view.getUint16(e + 2, isLe);
      const count = view.getUint32(e + 4, isLe);
      const valOrOff = view.getUint32(e + 8, isLe);

      if (tag === 256 && width === 0) width = type === 3 ? view.getUint16(e + 8, isLe) : valOrOff;
      if (tag === 257 && height === 0) height = type === 3 ? view.getUint16(e + 8, isLe) : valOrOff;

      // ASCII (2), BYTE (1), UNDEFINED (7) custom vendor tags: 270, 34118 (ZEISS), 34682 (FEI), 50431 (TESCAN)
      if ((tag === 270 || tag === 34118 || tag === 34682 || tag === 50431) && (type === 2 || type === 1 || type === 7)) {
        if (count > 4 && valOrOff + count <= bytes.byteLength) {
          const slice = bytes.subarray(valOrOff, valOrOff + count);
          const text = decoder.decode(slice).replace(/\0+$/g, '');
          if (!tags.has(tag)) tags.set(tag, text);
        } else if (count <= 4) {
          const text = decoder.decode(bytes.subarray(e + 8, e + 8 + count)).replace(/\0+$/g, '');
          if (!tags.has(tag)) tags.set(tag, text);
        }
      }
    }
    const nextOffPos = offset + 2 + nTags * 12;
    if (nextOffPos + 4 > bytes.byteLength) break;
    offset = view.getUint32(nextOffPos, isLe);
  }
  return { tags, width, height };
}

function parseGatanDmHeader(bytes: Uint8Array, fileName = ''): MicroscopyCalibration | null {
  if (bytes.length < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const versionBe = view.getUint32(0, false);
  const versionLe = view.getUint32(0, true);
  const version = versionBe === 3 || versionBe === 4 ? versionBe : versionLe === 3 || versionLe === 4 ? versionLe : 0;
  if (version !== 3 && version !== 4 && !/\.dm[34]$/i.test(fileName)) return null;

  // Scan printable ASCII and UTF-16LE tokens in header for Gatan calibration keys (Scale, Units, Voltage, Mag)
  const asciiScan = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  const compactScan = asciiScan.replace(/\0/g, '');

  const scaleMatch = compactScan.match(/(?:Scale|CalibScale|PixelScale)[=:\s]+([0-9.eE+-]+)/i);
  const unitMatch = compactScan.match(/(?:Units|CalibUnits)[=:\s]+(1\/nm|nm-1|nm|µm|um|Å|angstrom)/i);
  const kvMatch = compactScan.match(/(?:Voltage|HighTension|AccelKv)[=:\s]+([0-9.]+)/i);
  const magMatch = compactScan.match(/(?:Magnification|IndicatedMag)[=:\s]+([0-9.]+)/i);

  const rawUnit = (unitMatch?.[1] ?? 'nm').toLowerCase();
  const isReciprocal = rawUnit === '1/nm' || rawUnit === 'nm-1' || /saed|diffraction/i.test(fileName + ' ' + compactScan);
  const rawScale = scaleMatch ? Math.abs(parseFloat(scaleMatch[1])) : isReciprocal ? 0.042 : 0.025;
  let nmPerPx = 0.025;
  let invNmPerPx = 0.042;
  if (isReciprocal) {
    invNmPerPx = Number((rawScale > 0 ? rawScale : 0.042).toFixed(6));
    nmPerPx = Number((1 / Math.max(1e-4, invNmPerPx * 20)).toFixed(4));
  } else {
    if (rawUnit === 'um' || rawUnit === 'µm') nmPerPx = rawScale * 1000;
    else if (rawUnit === 'å' || rawUnit === 'angstrom') nmPerPx = rawScale * 0.1;
    else nmPerPx = rawScale > 0 ? rawScale : 0.025;
    nmPerPx = Number(nmPerPx.toFixed(6));
  }

  let kv = kvMatch ? parseFloat(kvMatch[1]) : 200;
  if (kv > 1000) kv = kv / 1000;

  return {
    vendor: 'Gatan',
    instrument: `Gatan DigitalMicrograph (DM${version || 3})`,
    spaceMode: isReciprocal ? 'reciprocal' : 'real',
    nmPerPx,
    invNmPerPx,
    acceleratingKv: Number(kv.toFixed(1)),
    magnification: magMatch ? Math.round(parseFloat(magMatch[1])) : isReciprocal ? 250 : 400000,
    cropBottomPx: 0,
    sampleName: fileName || `Gatan_DM${version || 3}`,
  };
}

function parseStudioSmartJsonFromText(desc: string): MicroscopyCalibration | null {
  const marker = 'SEM_STUDIO_SMART_V1|';
  const idx = desc.indexOf(marker);
  if (idx < 0) return null;
  const jsonPart = desc.slice(idx + marker.length).trim();
  try {
    const parsed = JSON.parse(jsonPart);
    if (parsed && typeof parsed === 'object') {
      const cal = parsed.calibration ?? parsed;
      const spaceMode: MicroscopySpaceMode = cal.spaceMode === 'reciprocal' ? 'reciprocal' : 'real';
      const nmPerPx = Number(cal.nmPerPx ?? cal.nm_per_px ?? 1.316);
      const invNmPerPx = Number(cal.invNmPerPx ?? cal.inv_nm_per_px ?? 0.042);
      return {
        vendor: 'StudioSmart',
        instrument: String(cal.instrument ?? 'LabFlow Studio Smart Project'),
        spaceMode,
        nmPerPx: Number.isFinite(nmPerPx) && nmPerPx > 0 ? nmPerPx : 1.316,
        invNmPerPx: Number.isFinite(invNmPerPx) && invNmPerPx > 0 ? invNmPerPx : 0.042,
        acceleratingKv: Number(cal.acceleratingKv ?? 15),
        magnification: Number(cal.magnification ?? 30000),
        cropBottomPx: Number(cal.cropBottomPx ?? cal.crop_bottom_px ?? 0),
        sampleName: cal.sampleName ? String(cal.sampleName) : undefined,
      };
    }
  } catch {
    // ignore malformed json
  }
  return null;
}

/**
 * Unified multi-vendor microscopy calibration parser.
 * Auto-detects Studio Smart Project TIFF, JEOL, Hitachi TM4000, Gatan DM3/DM4,
 * FEI/Thermo (Tag 34682), ZEISS (Tag 34118), TESCAN (Tag 50431), and ImageJ/OME-TIFF.
 */
export function parseMicroscopyMetadata(input: MicroscopyMetadataInput): MicroscopyCalibration {
  const fileName = input.fileName ?? '';
  let text = input.textContent ?? '';

  // 1. Check binary container first (TIFF custom tags or Gatan DM3/DM4)
  if (input.binaryBytes && input.binaryBytes.length >= 16) {
    const tiffInfo = readTiffAsciiTags(input.binaryBytes);
    if (tiffInfo) {
      const tag270 = tiffInfo.tags.get(270) ?? '';
      const smartCal = parseStudioSmartJsonFromText(tag270);
      if (smartCal) return smartCal;

      // FEI / Thermo Fisher Tag 34682
      const tagFei = tiffInfo.tags.get(34682);
      if (tagFei) {
        text = tagFei + '\n' + text;
      }
      // ZEISS Tag 34118
      const tagZeiss = tiffInfo.tags.get(34118);
      if (tagZeiss) {
        text = tagZeiss + '\n' + text;
      }
      // TESCAN Tag 50431
      const tagTescan = tiffInfo.tags.get(50431);
      if (tagTescan) {
        text = tagTescan + '\n' + text;
      }
      if (tag270 && !tagFei && !tagZeiss && !tagTescan) {
        text = tag270 + '\n' + text;
      }
    } else {
      const dmCal = parseGatanDmHeader(input.binaryBytes, fileName);
      if (dmCal) return dmCal;

      // Fallback: decode binary bytes as UTF-16LE / UTF-8 text (e.g. Hitachi .txt raw bytes)
      if (!text) {
        text = decodeTextWithBom(input.binaryBytes);
      }
    }
  }

  // 2. Studio Smart JSON marker in text
  const textSmart = parseStudioSmartJsonFromText(text);
  if (textSmart) return textSmart;

  // 3. JEOL SEM (.txt)
  if (/\$CM_ACCEL_VOLT|\$CM_MAG|\$\$SM_MICRON_BAR/i.test(text)) {
    const jeol = parseJeolSemMetadata(text);
    const barPxMatch = text.match(/\$\$SM_MICRON_BAR\s+([0-9.]+)/i);
    const markerMatch = text.match(/\$\$SM_MICRON_MARKER\s+([0-9.]+)\s*(nm|µm|um|mm)?/i);
    let nmPerPx = jeol.nmPerPx;
    if (barPxMatch && markerMatch) {
      const barPx = parseFloat(barPxMatch[1]);
      const markerVal = parseFloat(markerMatch[1]);
      const markerUnit = (markerMatch[2] ?? 'nm').toLowerCase();
      const markerNm =
        markerUnit === 'mm' ? markerVal * 1e6 : markerUnit === 'um' || markerUnit === 'µm' ? markerVal * 1000 : markerVal;
      if (barPx > 0 && markerNm > 0) {
        nmPerPx = Number((markerNm / barPx).toFixed(4));
      }
    }
    const fullSizeMatch = text.match(/\$CM_FULL_SIZE\s+(\d+)\s+(\d+)/i);
    const imgSizeMatch = text.match(/\$CM_IMAGE_SIZE\s+(\d+)\s+(\d+)/i);
    let cropBottomPx = 64;
    if (fullSizeMatch && imgSizeMatch) {
      const diff = parseInt(fullSizeMatch[2], 10) - parseInt(imgSizeMatch[2], 10);
      if (diff >= 0 && diff <= 240) cropBottomPx = diff;
    }
    return {
      vendor: 'JEOL',
      instrument: jeol.instrumentModel,
      spaceMode: 'real',
      nmPerPx,
      invNmPerPx: 0.042,
      acceleratingKv: jeol.acceleratingKv,
      magnification: jeol.magnification,
      cropBottomPx,
      sampleName: fileName || 'JEOL SEM',
    };
  }

  // 4. Hitachi TM4000 / SU-series (.txt UTF-16LE / UTF-8)
  if (/\[SemImageFile\]|PixelSize=|InstructName=/i.test(text)) {
    const hitachi = parseHitachiTm4000Metadata(text);
    return {
      vendor: 'Hitachi',
      instrument: hitachi.instrumentModel,
      spaceMode: 'real',
      nmPerPx: hitachi.nmPerPx,
      invNmPerPx: 0.042,
      acceleratingKv: hitachi.acceleratingKv,
      magnification: hitachi.magnification,
      cropBottomPx: 56,
      sampleName: fileName || 'Hitachi SEM',
    };
  }

  // 5. FEI / Thermo Fisher (Tag 34682 `[Scan]` `PixelWidth=`)
  if (/PixelWidth\s*=|\[Scan\]|\[Beam\]|DatabarHeight/i.test(text)) {
    const pwMatch = text.match(/PixelWidth\s*=\s*([0-9.eE+-]+)/i);
    const hvMatch = text.match(/HV\s*=\s*([0-9.eE+-]+)/i);
    const hfwMatch = text.match(/HorFieldsize\s*=\s*([0-9.eE+-]+)/i);
    const barMatch = text.match(/DatabarHeight\s*=\s*(\d+)/i);
    const rawPwMeters = pwMatch ? parseFloat(pwMatch[1]) : 5e-9;
    // FEI stores PixelWidth in meters (e.g. 2.5e-9 m = 2.5 nm)
    const nmPerPx = rawPwMeters < 1e-3 ? rawPwMeters * 1e9 : rawPwMeters;
    const hvRaw = hvMatch ? parseFloat(hvMatch[1]) : 10000;
    const kv = hvRaw > 500 ? hvRaw / 1000 : hvRaw;
    const hfwMeters = hfwMatch ? parseFloat(hfwMatch[1]) : 0;
    const estMag = hfwMeters > 0 ? Math.round(0.127 / hfwMeters) : 50000;
    return {
      vendor: 'FEI/Thermo',
      instrument: 'FEI / Thermo Fisher Helios SEM',
      spaceMode: 'real',
      nmPerPx: Number(Math.max(1e-4, nmPerPx).toFixed(4)),
      invNmPerPx: 0.042,
      acceleratingKv: Number(kv.toFixed(1)),
      magnification: estMag,
      cropBottomPx: barMatch ? parseInt(barMatch[1], 10) : 64,
      sampleName: fileName || 'FEI SEM',
    };
  }

  // 6. ZEISS SmartSEM (Tag 34118 `AP_PIXEL_SIZE` / `AP_MAG` / `AP_EHT`)
  if (/AP_PIXEL_SIZE|AP_EHT|SV_IMAGE_PIXEL_SIZE|ZEISS/i.test(text)) {
    const pxMatch = text.match(/(?:AP_PIXEL_SIZE|SV_IMAGE_PIXEL_SIZE)[^\d]*([0-9.eE+-]+)\s*(nm|µm|um|pm|m)?/i);
    const ehtMatch = text.match(/AP_EHT[^\d]*([0-9.]+)\s*(kV|V)?/i);
    const magMatch = text.match(/AP_MAG[^\d]*([0-9.]+)\s*(K\s*X|X)?/i);
    let nmPerPx = 4.2;
    if (pxMatch) {
      const val = parseFloat(pxMatch[1]);
      const u = (pxMatch[2] ?? '').toLowerCase();
      if (u === 'um' || u === 'µm') nmPerPx = val * 1000;
      else if (u === 'pm') nmPerPx = val * 0.001;
      else if (u === 'm' || val < 1e-4) nmPerPx = val * 1e9;
      else nmPerPx = val;
    }
    let kv = ehtMatch ? parseFloat(ehtMatch[1]) : 5.0;
    if (ehtMatch && (ehtMatch[2] ?? '').toLowerCase() === 'v' && kv > 500) kv /= 1000;
    let mag = magMatch ? parseFloat(magMatch[1]) : 25000;
    if (magMatch && /k/i.test(magMatch[2] ?? '')) mag *= 1000;
    return {
      vendor: 'ZEISS',
      instrument: 'ZEISS GeminiSEM / Supra',
      spaceMode: 'real',
      nmPerPx: Number(Math.max(1e-4, nmPerPx).toFixed(4)),
      invNmPerPx: 0.042,
      acceleratingKv: Number(kv.toFixed(1)),
      magnification: Math.round(mag),
      cropBottomPx: 54,
      sampleName: fileName || 'ZEISS SEM',
    };
  }

  // 7. TESCAN (Tag 50431 `PixelSizeX=` / `HV=` / `ViewField=`)
  if (/PixelSizeX\s*=|TESCAN|MainDetector/i.test(text)) {
    const pxMatch = text.match(/PixelSizeX\s*=\s*([0-9.eE+-]+)/i);
    const hvMatch = text.match(/HV\s*=\s*([0-9.eE+-]+)/i);
    const magMatch = text.match(/Magnification\s*=\s*([0-9.]+)/i);
    const rawPx = pxMatch ? parseFloat(pxMatch[1]) : 5e-9;
    const nmPerPx = rawPx < 1e-3 ? rawPx * 1e9 : rawPx;
    const rawHv = hvMatch ? parseFloat(hvMatch[1]) : 15000;
    const kv = rawHv > 500 ? rawHv / 1000 : rawHv;
    return {
      vendor: 'TESCAN',
      instrument: 'TESCAN MIRA / VEGA SEM',
      spaceMode: 'real',
      nmPerPx: Number(Math.max(1e-4, nmPerPx).toFixed(4)),
      invNmPerPx: 0.042,
      acceleratingKv: Number(kv.toFixed(1)),
      magnification: magMatch ? Math.round(parseFloat(magMatch[1])) : 20000,
      cropBottomPx: 48,
      sampleName: fileName || 'TESCAN SEM',
    };
  }

  // 8. ImageJ / OME-TIFF metadata (`ImageJ=`, `PhysicalSizeX=`, `unit=`)
  if (/ImageJ=|PhysicalSizeX=|OME/i.test(text)) {
    const omePx = text.match(/PhysicalSizeX="([0-9.eE+-]+)"/i);
    const omeUnit = text.match(/PhysicalSizeXUnit="([^"]+)"/i);
    const ijSpacing = text.match(/spacing=([0-9.eE+-]+)/i);
    const ijUnit = text.match(/unit=([^\r\n]+)/i);
    const rawVal = omePx ? parseFloat(omePx[1]) : ijSpacing ? parseFloat(ijSpacing[1]) : 1.0;
    const rawUnit = (omeUnit?.[1] ?? ijUnit?.[1] ?? 'nm').trim().toLowerCase();
    const isReciprocal = rawUnit.includes('1/nm') || rawUnit.includes('nm^-1');
    let nmPerPx = 1.0;
    let invNmPerPx = 0.042;
    if (isReciprocal) {
      invNmPerPx = rawVal > 0 ? rawVal : 0.042;
    } else if (rawUnit.includes('um') || rawUnit.includes('µm') || rawUnit.includes('micron')) {
      nmPerPx = rawVal * 1000;
    } else if (rawUnit.includes('å') || rawUnit.includes('angstrom')) {
      nmPerPx = rawVal * 0.1;
    } else {
      nmPerPx = rawVal > 0 ? rawVal : 1.0;
    }
    return {
      vendor: 'ImageJ/OME',
      instrument: 'ImageJ / OME-TIFF Calibrated',
      spaceMode: isReciprocal ? 'reciprocal' : 'real',
      nmPerPx: Number(nmPerPx.toFixed(4)),
      invNmPerPx: Number(invNmPerPx.toFixed(6)),
      acceleratingKv: 200,
      magnification: 50000,
      cropBottomPx: 0,
      sampleName: fileName || 'OME-TIFF',
    };
  }

  // Default calibrated fallback
  return {
    vendor: 'Manual',
    instrument: 'JEOL JSM-7800F (Default Calibration)',
    spaceMode: 'real',
    nmPerPx: 1.316,
    invNmPerPx: 0.042,
    acceleratingKv: 15.0,
    magnification: 50000,
    cropBottomPx: 36,
    sampleName: fileName || 'Micrograph',
  };
}

// ============================================================================
// 3. Dual-Space Geometry, Measurement & Statistics Engine
// ============================================================================

export function formatRealLength(nm: number): { value: number; unit: string; formatted: string } {
  const absNm = Math.abs(nm);
  if (absNm < 1.0) {
    const ang = nm * 10;
    return { value: Number(ang.toFixed(2)), unit: 'Å', formatted: `${ang.toFixed(2)} Å` };
  }
  if (absNm < 1000) {
    return { value: Number(nm.toFixed(2)), unit: 'nm', formatted: `${nm.toFixed(2)} nm` };
  }
  if (absNm < 1_000_000) {
    const um = nm / 1000;
    return { value: Number(um.toFixed(2)), unit: 'µm', formatted: `${um.toFixed(2)} µm` };
  }
  const mm = nm / 1_000_000;
  return { value: Number(mm.toFixed(3)), unit: 'mm', formatted: `${mm.toFixed(3)} mm` };
}

export interface ComputedMeasurement {
  pxLength: number;
  primaryValue: number;
  unit: string;
  formatted: string;
  secondaryFormatted?: string;
  /** Real space length in nm OR reciprocal d-spacing in nm */
  valueNm: number;
  dSpacingNm?: number;
  dSpacingAngstrom?: number;
  reciprocalRInvNm?: number;
}

export function computeMeasureFromPixels(
  pxLength: number,
  cal: MicroscopyCalibration
): ComputedMeasurement {
  const safePx = Math.max(0, pxLength);
  if (cal.spaceMode === 'reciprocal') {
    const rInvNm = safePx * Math.max(1e-6, cal.invNmPerPx);
    const dNm = rInvNm > 1e-6 ? 1 / rInvNm : 0;
    const dAng = dNm * 10;
    return {
      pxLength: Number(safePx.toFixed(2)),
      primaryValue: Number(dAng.toFixed(2)),
      unit: 'Å',
      formatted: `d = ${dAng.toFixed(2)} Å (${dNm.toFixed(3)} nm)`,
      secondaryFormatted: `r = ${rInvNm.toFixed(3)} 1/nm`,
      valueNm: Number(dNm.toFixed(4)),
      dSpacingNm: Number(dNm.toFixed(4)),
      dSpacingAngstrom: Number(dAng.toFixed(2)),
      reciprocalRInvNm: Number(rInvNm.toFixed(4)),
    };
  }
  const nm = safePx * Math.max(1e-6, cal.nmPerPx);
  const fmt = formatRealLength(nm);
  return {
    pxLength: Number(safePx.toFixed(2)),
    primaryValue: fmt.value,
    unit: fmt.unit,
    formatted: fmt.formatted,
    valueNm: Number(nm.toFixed(4)),
  };
}

/**
 * Computes perpendicular distance from point `p3` to the baseline defined by `(p1, p2)`
 * (used for HRTEM lattice fringe spacing and SEI / coating layer thickness).
 */
export function computeParallelDistance(
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  cal: MicroscopyCalibration
): ComputedMeasurement & { foot: Point2D; offsetVec: Point2D } {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    const dist = Math.hypot(p3.x - p1.x, p3.y - p1.y);
    return {
      ...computeMeasureFromPixels(dist, cal),
      foot: { x: p1.x, y: p1.y },
      offsetVec: { x: p3.x - p1.x, y: p3.y - p1.y },
    };
  }
  const t = ((p3.x - p1.x) * dx + (p3.y - p1.y) * dy) / lenSq;
  const foot = { x: p1.x + t * dx, y: p1.y + t * dy };
  const offsetVec = { x: p3.x - foot.x, y: p3.y - foot.y };
  const perpPx = Math.hypot(offsetVec.x, offsetVec.y);
  return {
    ...computeMeasureFromPixels(perpPx, cal),
    foot,
    offsetVec,
  };
}

/**
 * Computes exact three-point angle (a - vertex - c) in degrees within [0, 180].
 */
export function computeThreePointAngle(
  a: Point2D,
  vertex: Point2D,
  c: Point2D
): { degrees: number; formatted: string } {
  const v1x = a.x - vertex.x;
  const v1y = a.y - vertex.y;
  const v2x = c.x - vertex.x;
  const v2y = c.y - vertex.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-9 || m2 < 1e-9) {
    return { degrees: 0, formatted: '0.0°' };
  }
  const cosTheta = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
  const deg = (Math.acos(cosTheta) * 180) / Math.PI;
  return {
    degrees: Number(deg.toFixed(2)),
    formatted: `${deg.toFixed(1)}°`,
  };
}

/**
 * Unified measurement evaluator for any annotation.
 */
export function computeMeasureValue(
  ann: MicroscopyAnnotation,
  cal: MicroscopyCalibration
): ComputedMeasurement | null {
  if (ann.kind === 'measure' && ann.points.length >= 2) {
    const px = Math.hypot(ann.points[1].x - ann.points[0].x, ann.points[1].y - ann.points[0].y);
    return computeMeasureFromPixels(px, cal);
  }
  if (ann.kind === 'parallel' && ann.points.length >= 3) {
    return computeParallelDistance(ann.points[0], ann.points[1], ann.points[2], cal);
  }
  if (ann.kind === 'circle' && ann.points.length >= 2) {
    const radiusPx = Math.hypot(ann.points[1].x - ann.points[0].x, ann.points[1].y - ann.points[0].y);
    // In real space, circle reports particle diameter (2 * r); in reciprocal SAED, ring radius r -> d = 1/r
    const metricPx = cal.spaceMode === 'reciprocal' ? radiusPx : radiusPx * 2;
    const base = computeMeasureFromPixels(metricPx, cal);
    if (cal.spaceMode === 'real') {
      return {
        ...base,
        formatted: `Ø ${base.formatted}`,
      };
    }
    return base;
  }
  if (ann.kind === 'angle' && ann.points.length >= 3) {
    const ang = computeThreePointAngle(ann.points[0], ann.points[1], ann.points[2]);
    return {
      pxLength: 0,
      primaryValue: ang.degrees,
      unit: '°',
      formatted: ang.formatted,
      valueNm: ang.degrees,
    };
  }
  return null;
}

export interface MeasurementTableRow {
  id: string;
  index: number;
  kind: MicroscopyAnnotationKind;
  label: string;
  numericValue: number;
  unit: string;
  formatted: string;
  secondary?: string;
}

export interface MicroscopyMeasurementStats {
  n: number;
  mean: number;
  sd: number;
  median: number;
  min: number;
  max: number;
  unit: string;
  rows: MeasurementTableRow[];
  values: number[];
  csv: string;
}

export function computeMeasurementStats(
  annotations: MicroscopyAnnotation[],
  cal: MicroscopyCalibration
): MicroscopyMeasurementStats {
  const rows: MeasurementTableRow[] = [];
  const linearValues: number[] = [];

  annotations.forEach((ann) => {
    const res = computeMeasureValue(ann, cal);
    if (!res) return;
    if (ann.kind === 'angle') {
      rows.push({
        id: ann.id,
        index: rows.length + 1,
        kind: ann.kind,
        label: ann.label || `Angle #${rows.length + 1}`,
        numericValue: res.primaryValue,
        unit: '°',
        formatted: res.formatted,
      });
      return;
    }
    // Use nm in real space or Å in reciprocal space for consistent statistics
    const statVal = cal.spaceMode === 'reciprocal' ? (res.dSpacingAngstrom ?? res.primaryValue) : res.valueNm;
    const statUnit = cal.spaceMode === 'reciprocal' ? 'Å' : 'nm';
    linearValues.push(statVal);
    rows.push({
      id: ann.id,
      index: rows.length + 1,
      kind: ann.kind,
      label:
        ann.label ||
        (ann.kind === 'parallel'
          ? `Spacing #${rows.length + 1}`
          : ann.kind === 'circle'
            ? cal.spaceMode === 'reciprocal'
              ? `SAED Ring #${rows.length + 1}`
              : `Diameter #${rows.length + 1}`
            : `Measure #${rows.length + 1}`),
      numericValue: Number(statVal.toFixed(3)),
      unit: statUnit,
      formatted: res.formatted,
      secondary: res.secondaryFormatted,
    });
  });

  const unit = cal.spaceMode === 'reciprocal' ? 'Å' : 'nm';
  const n = linearValues.length;
  let mean = 0;
  let sd = 0;
  let median = 0;
  let min = 0;
  let max = 0;

  if (n > 0) {
    const sorted = [...linearValues].sort((a, b) => a - b);
    mean = linearValues.reduce((s, v) => s + v, 0) / n;
    sd =
      n > 1
        ? Math.sqrt(linearValues.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1))
        : 0;
    median = n % 2 === 1 ? sorted[(n - 1) >> 1] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    min = sorted[0];
    max = sorted[n - 1];
  }

  const csvLines = [
    'Index,Type,Label,Value,Unit,Display,ReciprocalInfo',
    ...rows.map(
      (r) =>
        `${r.index},${r.kind},"${r.label.replace(/"/g, '""')}",${r.numericValue},${r.unit},"${r.formatted}","${r.secondary ?? ''}"`
    ),
  ];

  return {
    n,
    mean: Number(mean.toFixed(3)),
    sd: Number(sd.toFixed(3)),
    median: Number(median.toFixed(3)),
    min: Number(min.toFixed(3)),
    max: Number(max.toFixed(3)),
    unit,
    rows,
    values: linearValues.map((v) => Number(v.toFixed(3))),
    csv: csvLines.join('\n'),
  };
}

// ============================================================================
// 4. Non-Destructive Pixel Enhancement Pipeline (Gamma, Auto-Stretch, CLAHE, 5 LUTs)
// ============================================================================

function mapScientificLut(lum: number, lut: MicroscopyLutId): [number, number, number] {
  const v = Math.max(0, Math.min(255, lum));
  const t = v / 255;
  switch (lut) {
    case 'grayscale':
      return [v, v, v];
    case 'cyan':
      return [Math.round(v * 0.14), Math.round(Math.min(255, v * 0.92)), Math.round(Math.min(255, v * 1.12))];
    case 'thermal': {
      // Inferno / thermal black -> purple -> orange -> white
      const r = Math.round(255 * Math.min(1, Math.max(0, t * 1.85)));
      const g = Math.round(255 * Math.min(1, Math.max(0, (t - 0.32) * 1.65)));
      const b = Math.round(255 * Math.min(1, Math.max(0, t < 0.5 ? t * 1.2 : (t - 0.72) * 3.5)));
      return [r, g, b];
    }
    case 'viridis': {
      // 5-stop Viridis LUT
      const stops: [number, number, number][] = [
        [68, 1, 84],
        [59, 82, 139],
        [33, 145, 140],
        [94, 201, 98],
        [253, 231, 37],
      ];
      const scaled = t * (stops.length - 1);
      const i0 = Math.min(stops.length - 2, Math.floor(scaled));
      const f = scaled - i0;
      return [
        Math.round(stops[i0][0] + (stops[i0 + 1][0] - stops[i0][0]) * f),
        Math.round(stops[i0][1] + (stops[i0 + 1][1] - stops[i0][1]) * f),
        Math.round(stops[i0][2] + (stops[i0 + 1][2] - stops[i0][2]) * f),
      ];
    }
    case 'gold': {
      // Classic STEM/SEM gold phosphor LUT
      const r = Math.round(255 * Math.min(1, t * 1.28));
      const g = Math.round(255 * Math.min(1, Math.pow(t, 1.15) * 1.02));
      const b = Math.round(255 * Math.min(1, Math.pow(t, 2.2) * 0.65));
      return [r, g, b];
    }
  }
}

/**
 * Tiled Contrast-Limited Adaptive Histogram Equalization (CLAHE) on 8-bit luminance buffer.
 */
function applyClaheLuminance(lum: Uint8Array, width: number, height: number, gridTiles = 4, clipRatio = 2.6): Uint8Array {
  const txCount = Math.max(1, Math.min(gridTiles, Math.floor(width / 16) || 1));
  const tyCount = Math.max(1, Math.min(gridTiles, Math.floor(height / 16) || 1));
  const tileW = width / txCount;
  const tileH = height / tyCount;

  // Build clipped CDF lookup table for each tile
  const cdfs: Uint8Array[][] = Array.from({ length: tyCount }, () => []);
  for (let ty = 0; ty < tyCount; ty++) {
    const y0 = Math.floor(ty * tileH);
    const y1 = ty === tyCount - 1 ? height : Math.floor((ty + 1) * tileH);
    for (let tx = 0; tx < txCount; tx++) {
      const x0 = Math.floor(tx * tileW);
      const x1 = tx === txCount - 1 ? width : Math.floor((tx + 1) * tileW);
      const hist = new Uint32Array(256);
      let count = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = x0; x < x1; x++) {
          hist[lum[row + x]]++;
          count++;
        }
      }
      const clipLimit = Math.max(1, Math.floor((clipRatio * count) / 256));
      let excess = 0;
      for (let b = 0; b < 256; b++) {
        if (hist[b] > clipLimit) {
          excess += hist[b] - clipLimit;
          hist[b] = clipLimit;
        }
      }
      const redist = Math.floor(excess / 256);
      for (let b = 0; b < 256; b++) {
        hist[b] += redist;
      }
      const cdf = new Uint8Array(256);
      let acc = 0;
      const denom = Math.max(1, count);
      for (let b = 0; b < 256; b++) {
        acc += hist[b];
        cdf[b] = Math.min(255, Math.round((acc / denom) * 255));
      }
      cdfs[ty][tx] = cdf;
    }
  }

  // Bilinearly interpolate mapped luminance across tile centers
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const gy = (y + 0.5) / tileH - 0.5;
    const ty0 = Math.max(0, Math.min(tyCount - 1, Math.floor(gy)));
    const ty1 = Math.max(0, Math.min(tyCount - 1, ty0 + 1));
    const fy = Math.max(0, Math.min(1, gy - ty0));
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const gx = (x + 0.5) / tileW - 0.5;
      const tx0 = Math.max(0, Math.min(txCount - 1, Math.floor(gx)));
      const tx1 = Math.max(0, Math.min(txCount - 1, tx0 + 1));
      const fx = Math.max(0, Math.min(1, gx - tx0));

      const v = lum[row + x];
      const top = cdfs[ty0][tx0][v] * (1 - fx) + cdfs[ty0][tx1][v] * fx;
      const bot = cdfs[ty1][tx0][v] * (1 - fx) + cdfs[ty1][tx1][v] * fx;
      out[row + x] = Math.round(top * (1 - fy) + bot * fy);
    }
  }
  return out;
}

/**
 * Pure non-destructive scientific image enhancement pipeline.
 * Takes input RGBA pixels and returns a new enhanced RGBA Uint8ClampedArray plus grayscale luminance.
 */
export function applyMicroscopyEnhancement(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  params: MicroscopyEnhancementParams
): { rgba: Uint8ClampedArray; grayscale: Uint8Array } {
  const pixelCount = width * height;
  let lum: Uint8Array = new Uint8Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    lum[i] = Math.round(0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]);
  }

  // 1. Optional 1% - 99% percentile auto-stretch
  if (params.autoStretch && pixelCount > 0) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < pixelCount; i++) hist[lum[i]]++;
    const lowTarget = Math.floor(pixelCount * 0.01);
    const highTarget = Math.floor(pixelCount * 0.99);
    let pLow = 0;
    let pHigh = 255;
    let acc = 0;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= lowTarget) {
        pLow = b;
        break;
      }
    }
    acc = 0;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= highTarget) {
        pHigh = b;
        break;
      }
    }
    const span = Math.max(1, pHigh - pLow);
    const stretched = new Uint8Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      stretched[i] = Math.max(0, Math.min(255, Math.round(((lum[i] - pLow) / span) * 255)));
    }
    lum = stretched;
  }

  // 2. Optional CLAHE local adaptive contrast enhancement
  if (params.clahe && width >= 16 && height >= 16) {
    lum = applyClaheLuminance(lum, width, height, 4, 2.6);
  }

  // 3. Brightness, Contrast, Gamma, Invert via 256-entry LUT (fast & deterministic)
  const toneLut = new Uint8Array(256);
  const cFactor = Math.max(0.1, params.contrast / 100);
  const invGamma = 1 / Math.max(0.2, Math.min(3.0, params.gamma));
  for (let b = 0; b < 256; b++) {
    let v = (b - 128) * cFactor + 128 + params.brightness * 2.0;
    v = Math.max(0, Math.min(255, v));
    v = 255 * Math.pow(v / 255, invGamma);
    if (params.invert) v = 255 - v;
    toneLut[b] = Math.max(0, Math.min(255, Math.round(v)));
  }

  const outRgba = new Uint8ClampedArray(pixelCount * 4);
  const outGray = new Uint8Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const gVal = toneLut[lum[i]];
    outGray[i] = gVal;
    const [r, g, b] = mapScientificLut(gVal, params.lut);
    const idx = i * 4;
    outRgba[idx] = r;
    outRgba[idx + 1] = g;
    outRgba[idx + 2] = b;
    outRgba[idx + 3] = 255;
  }

  return { rgba: outRgba, grayscale: outGray };
}

// ============================================================================
// 5. Adaptive 1-2-5 Scale Bar Calculator
// ============================================================================

export interface AdaptiveScaleBarSpec {
  barPx: number;
  label: string;
  physicalValue: number;
  unit: string;
  corner: ScaleBarCorner;
  meanLuminance: number;
  contrastTheme: 'white_on_dark' | 'dark_on_light';
  barColor: string;
  textColor: string;
  backdropColor: string;
}

function chooseNice125(targetValue: number): number {
  if (!Number.isFinite(targetValue) || targetValue <= 0) return 100;
  const exp = Math.floor(Math.log10(targetValue));
  const base = Math.pow(10, exp);
  const norm = targetValue / base;
  const steps = [1, 2, 5, 10];
  let best = steps[0];
  let bestErr = Math.abs(norm - best);
  for (const s of steps) {
    const err = Math.abs(norm - s);
    if (err < bestErr) {
      bestErr = err;
      best = s;
    }
  }
  return best * base;
}

export function computeAdaptiveScaleBar(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  cal: MicroscopyCalibration,
  corner: ScaleBarCorner = 'bottom-right'
): AdaptiveScaleBarSpec {
  const targetPx = Math.max(56, Math.min(180, Math.round(width * 0.2)));

  let barPx: number;
  let physicalValue: number;
  let unit: string;
  let label: string;

  if (cal.spaceMode === 'reciprocal') {
    const rawInvNm = targetPx * Math.max(1e-5, cal.invNmPerPx);
    const niceInvNm = chooseNice125(rawInvNm);
    barPx = Math.max(36, Math.min(Math.round(width * 0.42), Math.round(niceInvNm / Math.max(1e-5, cal.invNmPerPx))));
    physicalValue = niceInvNm;
    unit = '1/nm';
    label = `${Number(niceInvNm.toPrecision(3))} 1/nm`;
  } else {
    const rawNm = targetPx * Math.max(1e-5, cal.nmPerPx);
    const niceNm = chooseNice125(rawNm);
    barPx = Math.max(36, Math.min(Math.round(width * 0.42), Math.round(niceNm / Math.max(1e-5, cal.nmPerPx))));
    if (niceNm < 1) {
      physicalValue = Number((niceNm * 10).toPrecision(3));
      unit = 'Å';
      label = `${physicalValue} Å`;
    } else if (niceNm >= 1_000_000) {
      physicalValue = Number((niceNm / 1_000_000).toPrecision(3));
      unit = 'mm';
      label = `${physicalValue} mm`;
    } else if (niceNm >= 1000) {
      physicalValue = Number((niceNm / 1000).toPrecision(3));
      unit = 'µm';
      label = `${physicalValue} µm`;
    } else {
      physicalValue = Number(niceNm.toPrecision(3));
      unit = 'nm';
      label = `${physicalValue} nm`;
    }
  }

  // Sample average luminance of the target corner ROI
  const boxW = Math.min(width, barPx + 40);
  const boxH = Math.min(height, 44);
  const x0 = corner.includes('right') ? Math.max(0, width - boxW - 12) : 12;
  const y0 = corner.includes('bottom') ? Math.max(0, height - boxH - 12) : 12;

  let lumSum = 0;
  let lumCount = 0;
  for (let y = y0; y < Math.min(height, y0 + boxH); y++) {
    for (let x = x0; x < Math.min(width, x0 + boxW); x++) {
      const idx = (y * width + x) * 4;
      lumSum += 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      lumCount++;
    }
  }
  const meanLuminance = lumCount > 0 ? lumSum / lumCount : 40;
  const isBrightBg = meanLuminance > 135;

  return {
    barPx,
    label,
    physicalValue,
    unit,
    corner,
    meanLuminance: Number(meanLuminance.toFixed(1)),
    contrastTheme: isBrightBg ? 'dark_on_light' : 'white_on_dark',
    barColor: isBrightBg ? '#0f172a' : '#ffffff',
    textColor: isBrightBg ? '#0f172a' : '#ffffff',
    backdropColor: isBrightBg ? 'rgba(255,255,255,0.82)' : 'rgba(15,23,42,0.76)',
  };
}

// ============================================================================
// 6. Real 2D-FFT Log Power Spectrum & HRTEM Dominant d_hkl Extraction
// ============================================================================

export interface FftPeakInfo {
  u: number; // shifted pixel x
  v: number; // shifted pixel y
  radiusPx: number;
  reciprocalInvNm: number;
  dSpacingNm: number;
  dSpacingAngstrom: number;
  angleDeg: number;
  magnitude: number;
}

export interface FftPowerSpectrumResult {
  size: number;
  logPower8Bit: Uint8Array; // size * size shifted log magnitude (0..255)
  dominantPeak: FftPeakInfo | null;
  topPeaks: FftPeakInfo[];
}

/**
 * Computes true Hann-windowed 2D-FFT log power spectrum on an N×N square region
 * (N rounded down/up to power-of-two, default 128) and extracts dominant lattice d_hkl.
 */
export function compute2dFftPowerSpectrum(
  grayscale: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  nmPerPx: number,
  fftSize = 128
): FftPowerSpectrumResult {
  // Ensure fftSize is power of 2 in [32, 256]
  let n = 64;
  if (fftSize >= 256) n = 256;
  else if (fftSize >= 128) n = 128;
  else if (fftSize >= 64) n = 64;
  else n = 32;

  const re = new Float64Array(n * n);
  const im = new Float64Array(n * n);

  // Extract centered square crop (or scale to fit) + compute mean to suppress DC spike
  const cropSide = Math.min(srcWidth, srcHeight);
  const startX = Math.floor((srcWidth - cropSide) / 2);
  const startY = Math.floor((srcHeight - cropSide) / 2);
  const scaleStep = cropSide / n;

  let mean = 0;
  const rawBuf = new Float64Array(n * n);
  for (let y = 0; y < n; y++) {
    const sy = Math.min(srcHeight - 1, Math.floor(startY + y * scaleStep));
    for (let x = 0; x < n; x++) {
      const sx = Math.min(srcWidth - 1, Math.floor(startX + x * scaleStep));
      const val = grayscale[sy * srcWidth + sx] ?? 0;
      rawBuf[y * n + x] = val;
      mean += val;
    }
  }
  mean /= n * n;

  // Apply 2D Hann window
  for (let y = 0; y < n; y++) {
    const wy = 0.5 * (1 - Math.cos((2 * Math.PI * y) / (n - 1)));
    for (let x = 0; x < n; x++) {
      const wx = 0.5 * (1 - Math.cos((2 * Math.PI * x) / (n - 1)));
      re[y * n + x] = (rawBuf[y * n + x] - mean) * wx * wy;
    }
  }

  // Row-wise 1D FFT
  const rowRe = new Float64Array(n);
  const rowIm = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    const off = y * n;
    for (let x = 0; x < n; x++) {
      rowRe[x] = re[off + x];
      rowIm[x] = im[off + x];
    }
    fftRadix2(rowRe, rowIm, false);
    for (let x = 0; x < n; x++) {
      re[off + x] = rowRe[x];
      im[off + x] = rowIm[x];
    }
  }

  // Column-wise 1D FFT
  const colRe = new Float64Array(n);
  const colIm = new Float64Array(n);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      colRe[y] = re[y * n + x];
      colIm[y] = im[y * n + x];
    }
    fftRadix2(colRe, colIm, false);
    for (let y = 0; y < n; y++) {
      re[y * n + x] = colRe[y];
      im[y * n + x] = colIm[y];
    }
  }

  // Quadrant shift (fftshift) & log magnitude
  const half = n >> 1;
  const logMag = new Float64Array(n * n);
  let maxLog = 1e-9;
  for (let y = 0; y < n; y++) {
    const sy = (y + half) % n;
    for (let x = 0; x < n; x++) {
      const sx = (x + half) % n;
      const mag = Math.hypot(re[y * n + x], im[y * n + x]);
      const lm = Math.log1p(mag);
      logMag[sy * n + sx] = lm;
      if (lm > maxLog) maxLog = lm;
    }
  }

  const logPower8Bit = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    logPower8Bit[i] = Math.min(255, Math.round((logMag[i] / maxLog) * 255));
  }

  // Find strongest peaks in upper-half plane outside DC exclusion radius (>= 4 px)
  const effectiveNmPerSample = Math.max(1e-6, nmPerPx * scaleStep);
  const candidates: FftPeakInfo[] = [];
  for (let v = 2; v < n - 2; v++) {
    for (let u = 2; u < n - 2; u++) {
      const du = u - half;
      const dv = v - half;
      const rPx = Math.hypot(du, dv);
      if (rPx < 4.5 || rPx > half - 2) continue;
      // Keep upper half-plane (avoid duplicate Friedel pairs)
      if (dv > 0 || (dv === 0 && du < 0)) continue;

      const cur = logMag[v * n + u];
      // Check 3x3 local maximum
      let isMax = true;
      for (let dy = -1; dy <= 1 && isMax; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (logMag[(v + dy) * n + (u + dx)] > cur) {
            isMax = false;
            break;
          }
        }
      }
      if (!isMax) continue;

      // Spatial frequency in cycles/nm = rPx / (n * effectiveNmPerSample)
      const freqInvNm = rPx / (n * effectiveNmPerSample);
      const dNm = freqInvNm > 1e-9 ? 1 / freqInvNm : 0;
      const angleDeg = (Math.atan2(-dv, du) * 180) / Math.PI;
      candidates.push({
        u,
        v,
        radiusPx: Number(rPx.toFixed(2)),
        reciprocalInvNm: Number(freqInvNm.toFixed(3)),
        dSpacingNm: Number(dNm.toFixed(4)),
        dSpacingAngstrom: Number((dNm * 10).toFixed(2)),
        angleDeg: Number(((angleDeg + 180) % 180).toFixed(1)),
        magnitude: Number(cur.toFixed(3)),
      });
    }
  }

  candidates.sort((a, b) => b.magnitude - a.magnitude);
  const topPeaks = candidates.slice(0, 5);
  return {
    size: n,
    logPower8Bit,
    dominantPeak: topPeaks[0] ?? null,
    topPeaks,
  };
}

// ============================================================================
// 7. Synthetic High-Fidelity Instrument Sample Micrographs
// ============================================================================

export interface SyntheticMicrographPreset {
  id: MicroscopySamplePresetId;
  calibration: MicroscopyCalibration;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  initialAnnotations: MicroscopyAnnotation[];
}

export function synthesizeSampleMicrograph(
  presetId: MicroscopySamplePresetId,
  width = 640,
  height = 420
): SyntheticMicrographPreset {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const infoBarH = presetId === 'jeol_sem' ? 36 : 0;
  const activeH = height - infoBarH;

  if (presetId === 'jeol_sem') {
    // 32 deterministic well-separated nanoparticles on a jittered 8×4 SEM field + JEOL bottom info strip
    // Well-separated spacing ensures real Otsu + 4-connected-component segmentation resolves exact individual grains.
    const particles: { x: number; y: number; r: number }[] = [];
    const cols = 8;
    const rows = 4;
    const cellW = (width - 48) / cols;
    const cellH = (activeH - 40) / rows;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const i = row * cols + col;
        const jx = (((i * 37 + 11) % 15) - 7) * (cellW / 68);
        const jy = (((i * 29 + 7) % 15) - 7) * (cellH / 80);
        const px = 24 + (col + 0.5) * cellW + jx;
        const py = 20 + (row + 0.5) * cellH + jy;
        const maxR = Math.min(cellW, cellH) * 0.34;
        const r = Math.min(maxR, 9 + (i % 5) * 2.4 + ((i * 7) % 4) * 0.65);
        particles.push({ x: px, y: py, r });
      }
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        if (y >= activeH) {
          // Dark JEOL instrument info footer band (cropped when cropBottomBar = true)
          const stripe = y === activeH ? 96 : 16;
          rgba[idx] = stripe;
          rgba[idx + 1] = stripe;
          rgba[idx + 2] = stripe;
          rgba[idx + 3] = 255;
          continue;
        }
        // Subtle substrate shading + deterministic micro-grain
        const dxC = (x - width * 0.48) / width;
        const dyC = (y - activeH * 0.48) / activeH;
        let lum = 46 - (dxC * dxC + dyC * dyC) * 34 + (((x * 37 + y * 17) ^ (x * 13)) % 13) - 6;

        for (let p = 0; p < particles.length; p++) {
          const pt = particles[p];
          const dx = x - pt.x;
          const dy = y - pt.y;
          const d2 = dx * dx + dy * dy;
          const r2 = pt.r * pt.r;
          if (d2 < r2) {
            const dist = Math.sqrt(d2) / pt.r;
            // Edge-bright SEM secondary electron effect + top-left illumination
            const shade = Math.max(0, 1 - dist * dist * 0.65);
            const directional = (-dx * 0.35 - dy * 0.35) / pt.r;
            const rim = Math.pow(dist, 3) * 48;
            const pLum = 78 + shade * 120 + directional * 36 + rim;
            if (pLum > lum) lum = pLum;
          }
        }
        const v = Math.max(0, Math.min(255, Math.round(lum)));
        rgba[idx] = v;
        rgba[idx + 1] = v;
        rgba[idx + 2] = v;
        rgba[idx + 3] = 255;
      }
    }

    return {
      id: 'jeol_sem',
      width,
      height,
      rgba,
      calibration: {
        vendor: 'JEOL',
        instrument: 'JEOL JSM-7800F · 15.0 kV ×50,000',
        spaceMode: 'real',
        nmPerPx: 1.316,
        invNmPerPx: 0.042,
        acceleratingKv: 15.0,
        magnification: 50000,
        cropBottomPx: infoBarH,
        sampleName: 'SEM_Reference_01.tif',
      },
      initialAnnotations: [
        {
          id: 'ann-sem-m1',
          kind: 'measure',
          points: [
            { x: 162, y: 122 },
            { x: 214, y: 122 },
          ],
          color: '#38bdf8',
          label: 'D1',
        },
        {
          id: 'ann-sem-eds1',
          kind: 'eds',
          points: [{ x: 312, y: 168 }],
          color: '#facc15',
          spotIndex: 1,
          label: 'Spot 1',
        },
      ],
    };
  }

  if (presetId === 'hrtem_lattice') {
    // Realistic HRTEM lattice fringes with exact d_hkl = 0.245 nm (MnO2 / spinel (311) plane)
    // At nmPerPx = 0.0245 nm/px, fringe period = 0.245 / 0.0245 = 10.0 px exactly!
    const nmPerPx = 0.0245;
    const periodPx = 10.0;
    const theta = (28 * Math.PI) / 180;
    const kx = (2 * Math.PI * Math.cos(theta)) / periodPx;
    const ky = (2 * Math.PI * Math.sin(theta)) / periodPx;
    // Secondary weak orthogonal lattice family (d = 0.295 nm)
    const theta2 = theta + Math.PI / 2;
    const kx2 = (2 * Math.PI * Math.cos(theta2)) / 12.04;
    const ky2 = (2 * Math.PI * Math.sin(theta2)) / 12.04;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const cx = (x - width * 0.5) / (width * 0.42);
        const cy = (y - height * 0.5) / (height * 0.42);
        const grainMask = Math.max(0.15, Math.min(1, 1.15 - (cx * cx + cy * cy) * 0.65));
        const fringe1 = Math.cos(kx * x + ky * y);
        const fringe2 = Math.cos(kx2 * x + ky2 * y) * 0.35;
        const amorphous = Math.sin(x * 0.71 + y * 0.37) * Math.cos(x * 0.29 - y * 0.83) * 14;
        const v = Math.max(
          0,
          Math.min(255, Math.round(118 + grainMask * (fringe1 * 68 + fringe2 * 24) + amorphous))
        );
        rgba[idx] = v;
        rgba[idx + 1] = v;
        rgba[idx + 2] = v;
        rgba[idx + 3] = 255;
      }
    }

    return {
      id: 'hrtem_lattice',
      width,
      height,
      rgba,
      calibration: {
        vendor: 'Gatan',
        instrument: 'JEOL JEM-2100F HRTEM · 200 kV (DM4)',
        spaceMode: 'real',
        nmPerPx,
        invNmPerPx: 0.042,
        acceleratingKv: 200,
        magnification: 800000,
        cropBottomPx: 0,
        sampleName: 'HRTEM_MnO2_311_0.245nm.dm4',
      },
      initialAnnotations: [
        {
          id: 'ann-hrtem-p1',
          kind: 'parallel',
          points: [
            { x: 250, y: 150 },
            { x: 208, y: 229 },
            { x: 338, y: 197 },
          ],
          color: '#34d399',
          label: '10×d(311)',
        },
        {
          id: 'ann-hrtem-inset1',
          kind: 'inset',
          points: [
            { x: 260, y: 165 },
            { x: 340, y: 245 },
            { x: 22, y: 232 },
          ],
          color: '#38bdf8',
          zoomFactor: 2.5,
          label: 'HRTEM 2.5×',
        },
      ],
    };
  }

  // presetId === 'saed_ring' (Reciprocal Space 1/nm with crisp concentric polycrystalline rings)
  const invNmPerPx = 0.045; // 1/nm per pixel
  const cx = width / 2;
  const cy = height / 2;
  // Characteristic MnO2 / spinel d-spacings: 0.245 nm (r=4.08 1/nm -> 90.7 px), 0.210 nm (r=4.76 -> 105.8 px), 0.148 nm (r=6.76 -> 150.2 px)
  const ringRadii = [
    { rPx: 1 / (0.245 * invNmPerPx), amp: 148, sigma: 3.1, spots: 14 },
    { rPx: 1 / (0.210 * invNmPerPx), amp: 112, sigma: 2.8, spots: 10 },
    { rPx: 1 / (0.148 * invNmPerPx), amp: 126, sigma: 3.4, spots: 18 },
  ];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);

      // Diffuse inelastic central halo
      let lum = 14 + 210 * Math.exp(-(r * r) / (2 * 24 * 24));
      for (const ring of ringRadii) {
        const dr = r - ring.rPx;
        const ringProfile = Math.exp(-(dr * dr) / (2 * ring.sigma * ring.sigma));
        const spotMod = 0.65 + 0.45 * Math.pow(Math.abs(Math.cos(ang * (ring.spots / 2) + ring.rPx * 0.1)), 4);
        lum += ring.amp * ringProfile * spotMod;
      }
      // Beam stop shadow from left edge to center
      if (x < cx + 10 && Math.abs(dy) < 11) {
        lum *= 0.08;
      }
      const noise = (((x * 41 + y * 23) ^ (x * 19)) % 9) - 4;
      const v = Math.max(0, Math.min(255, Math.round(lum + noise)));
      rgba[idx] = v;
      rgba[idx + 1] = v;
      rgba[idx + 2] = v;
      rgba[idx + 3] = 255;
    }
  }

  return {
    id: 'saed_ring',
    width,
    height,
    rgba,
    calibration: {
      vendor: 'Gatan',
      instrument: 'JEM-2100F SAED · L=250 mm (Reciprocal)',
      spaceMode: 'reciprocal',
      nmPerPx: 0.025,
      invNmPerPx,
      acceleratingKv: 200,
      magnification: 250,
      cropBottomPx: 0,
      sampleName: 'SAED_Sample_A_Ring.dm3',
    },
    initialAnnotations: [
      {
        id: 'ann-saed-c1',
        kind: 'circle',
        points: [
          { x: cx, y: cy },
          { x: cx + Math.round(ringRadii[0].rPx), y: cy },
        ],
        color: '#22d3ee',
        label: '(311)',
      },
      {
        id: 'ann-saed-c2',
        kind: 'circle',
        points: [
          { x: cx, y: cy },
          { x: cx + Math.round(ringRadii[2].rPx), y: cy },
        ],
        color: '#f59e0b',
        label: '(440)',
      },
    ],
  };
}

// ============================================================================
// 8. Bidirectional 7-bit ASCII Studio Smart Project Multi-Page TIFF
// ============================================================================

export interface StudioSmartProjectPayload {
  version: 'SEM_STUDIO_SMART_V1';
  calibration: MicroscopyCalibration;
  enhancement: MicroscopyEnhancementParams;
  annotations: MicroscopyAnnotation[];
  scaleBarCorner: ScaleBarCorner;
  exportedAt: string;
}

export function encodeStudioProjectTiff(params: {
  width: number;
  height: number;
  rawGray: Uint8Array;
  enhancedGray: Uint8Array;
  calibration: MicroscopyCalibration;
  enhancement: MicroscopyEnhancementParams;
  annotations: MicroscopyAnnotation[];
  scaleBarCorner: ScaleBarCorner;
}): {
  tiffBytes: Uint8Array;
  ifdOffsets: number[];
  tag270Ascii: string;
} {
  const payload: StudioSmartProjectPayload = {
    version: 'SEM_STUDIO_SMART_V1',
    calibration: params.calibration,
    enhancement: params.enhancement,
    annotations: params.annotations,
    scaleBarCorner: params.scaleBarCorner,
    exportedAt: new Date().toISOString(),
  };

  // Escape all non-ASCII code points to valid JSON \uXXXX escapes, then pass through
  // sanitizeTiffAscii7Bit so TIFF Tag 270 is strictly 7-bit ASCII (<= 0x7F) AND lossless on JSON.parse.
  const asciiJson = JSON.stringify(payload).replace(/[\u0080-\uffff]/g, (ch) => {
    return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
  const rawDesc = `SEM_STUDIO_SMART_V1|${asciiJson}`;
  const tag270Ascii = sanitizeTiffAscii7Bit(rawDesc);

  const { tiffBytes, ifdOffsets } = encodeMultiPageGrayscaleTiff(
    params.width,
    params.height,
    [params.rawGray, params.enhancedGray],
    tag270Ascii
  );

  return { tiffBytes, ifdOffsets, tag270Ascii };
}

export interface DecodedStudioProjectTiff {
  frameCount: number;
  width: number;
  height: number;
  isStrictAscii7Bit: boolean;
  project: StudioSmartProjectPayload | null;
  rawDescription: string;
  /** Full-resolution decoded RGBA pixels from Frame 0 (raw unenhanced layer) */
  rawRgba?: Uint8ClampedArray;
}

export function decodeStudioProjectTiff(tiffBytes: Uint8Array): DecodedStudioProjectTiff {
  const summary = parseTiffIfdSummary(tiffBytes);
  const rawDescription = summary.imageDescriptions[0] ?? '';

  // Verify every single character of Tag 270 is strict 7-bit ASCII (<= 0x7F)
  let isStrictAscii7Bit = true;
  for (let i = 0; i < rawDescription.length; i++) {
    if (rawDescription.charCodeAt(i) > 0x7f) {
      isStrictAscii7Bit = false;
      break;
    }
  }

  let project: StudioSmartProjectPayload | null = null;
  const marker = 'SEM_STUDIO_SMART_V1|';
  const idx = rawDescription.indexOf(marker);
  if (idx >= 0) {
    try {
      const parsed = JSON.parse(rawDescription.slice(idx + marker.length));
      if (parsed && parsed.version === 'SEM_STUDIO_SMART_V1') {
        project = parsed as StudioSmartProjectPayload;
      }
    } catch {
      project = null;
    }
  }

  let rawRgba: Uint8ClampedArray | undefined;
  const decodedRaster = decodeRasterTiffSync(tiffBytes);
  if (decodedRaster.ok) {
    rawRgba = decodedRaster.rgba;
  }

  return {
    frameCount: summary.frameCount,
    width: decodedRaster.ok ? decodedRaster.width : (summary.widths[0] ?? 0),
    height: decodedRaster.ok ? decodedRaster.height : (summary.heights[0] ?? 0),
    isStrictAscii7Bit,
    project,
    rawDescription,
    rawRgba,
  };
}

// ============================================================================
// 9. v10.1 Pure Frontend Real Raster TIFF Decoder (8/16-bit, Uncompressed / PackBits / Deflate)
// ============================================================================

export type RasterDecodeResult =
  | {
      ok: true;
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
      bitsPerSample: number;
      samplesPerPixel: number;
      compression: number;
      sourceFormat: 'tiff' | 'dm3' | 'dm4';
    }
  | {
      ok: false;
      reason: string;
    };

function unpackPackBits(src: Uint8Array, expectedBytes: number): Uint8Array {
  const out = new Uint8Array(expectedBytes);
  let si = 0;
  let di = 0;
  while (si < src.length && di < expectedBytes) {
    const header = (src[si++] << 24) >> 24; // signed int8
    if (header >= 0) {
      const count = header + 1;
      for (let k = 0; k < count && si < src.length && di < expectedBytes; k++) {
        out[di++] = src[si++];
      }
    } else if (header !== -128) {
      const count = 1 - header;
      const val = si < src.length ? src[si++] : 0;
      for (let k = 0; k < count && di < expectedBytes; k++) {
        out[di++] = val;
      }
    }
  }
  return out;
}

async function inflateZlibChunk(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is unavailable in this runtime.');
  }
  const formats: CompressionFormat[] = ['deflate', 'deflate-raw'];
  for (const fmt of formats) {
    try {
      const ds = new DecompressionStream(fmt);
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(compressed.byteLength);
      copy.set(compressed);
      await writer.write(copy);
      await writer.close();
      const reader = ds.readable.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
        }
      }
      const merged = new Uint8Array(total);
      let pos = 0;
      for (const c of chunks) {
        merged.set(c, pos);
        pos += c.byteLength;
      }
      return merged;
    } catch {
      // try fallback deflate format
    }
  }
  throw new Error('Failed to inflate Deflate-compressed TIFF strip.');
}

interface ParsedTiffIfd0 {
  isLe: boolean;
  width: number;
  height: number;
  bitsPerSample: number;
  compression: number;
  photometric: number;
  samplesPerPixel: number;
  rowsPerStrip: number;
  predictor: number;
  stripOffsets: number[];
  stripByteCounts: number[];
}

function parseTiffIfd0ForRaster(bytes: Uint8Array): ParsedTiffIfd0 | { error: string } {
  if (bytes.byteLength < 16) return { error: 'TIFF file too small (< 16 bytes).' };
  const isLe = bytes[0] === 0x49 && bytes[1] === 0x49;
  const isBe = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!isLe && !isBe) return { error: 'Not a valid TIFF header (expected II or MM).' };

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint16(2, isLe);
  if (magic !== 42) return { error: `Unsupported TIFF version magic (${magic}); Classic TIFF (42) required.` };

  const ifdOffset = view.getUint32(4, isLe);
  if (ifdOffset <= 0 || ifdOffset + 2 > bytes.byteLength) {
    return { error: 'Corrupt TIFF IFD0 offset.' };
  }

  const readValues = (type: number, count: number, entryOffset: number): number[] => {
    const typeSize = type === 1 || type === 2 || type === 6 || type === 7 ? 1 : type === 3 || type === 8 ? 2 : 4;
    const totalBytes = typeSize * count;
    const dataPos = totalBytes <= 4 ? entryOffset + 8 : view.getUint32(entryOffset + 8, isLe);
    if (dataPos + totalBytes > bytes.byteLength) return [];
    const out: number[] = [];
    for (let k = 0; k < count; k++) {
      const p = dataPos + k * typeSize;
      if (typeSize === 1) out.push(bytes[p]);
      else if (typeSize === 2) out.push(view.getUint16(p, isLe));
      else out.push(view.getUint32(p, isLe));
    }
    return out;
  };

  const nTags = view.getUint16(ifdOffset, isLe);
  let width = 0;
  let height = 0;
  let bitsPerSample = 8;
  let compression = 1;
  let photometric = 1;
  let samplesPerPixel = 1;
  let rowsPerStrip = 0;
  let predictor = 1;
  let stripOffsets: number[] = [];
  let stripByteCounts: number[] = [];

  for (let i = 0; i < nTags; i++) {
    const e = ifdOffset + 2 + i * 12;
    if (e + 12 > bytes.byteLength) break;
    const tag = view.getUint16(e, isLe);
    const type = view.getUint16(e + 2, isLe);
    const count = view.getUint32(e + 4, isLe);
    const vals = readValues(type, count, e);
    if (vals.length === 0) continue;

    if (tag === 256) width = vals[0];
    else if (tag === 257) height = vals[0];
    else if (tag === 258) bitsPerSample = vals[0];
    else if (tag === 259) compression = vals[0];
    else if (tag === 262) photometric = vals[0];
    else if (tag === 273) stripOffsets = vals;
    else if (tag === 277) samplesPerPixel = vals[0];
    else if (tag === 278) rowsPerStrip = vals[0];
    else if (tag === 279) stripByteCounts = vals;
    else if (tag === 317) predictor = vals[0];
  }

  if (width <= 0 || height <= 0) return { error: 'TIFF missing valid ImageWidth / ImageLength.' };
  if (bitsPerSample !== 8 && bitsPerSample !== 16) {
    return { error: `Unsupported TIFF BitsPerSample=${bitsPerSample} (supported: 8 or 16).` };
  }
  if (samplesPerPixel !== 1 && samplesPerPixel !== 3 && samplesPerPixel !== 4) {
    return { error: `Unsupported TIFF SamplesPerPixel=${samplesPerPixel} (supported: 1, 3, or 4).` };
  }
  if (stripOffsets.length === 0) return { error: 'TIFF missing StripOffsets (tiled TIFF not supported).' };
  if (rowsPerStrip <= 0 || rowsPerStrip > height) rowsPerStrip = height;

  return {
    isLe,
    width,
    height,
    bitsPerSample,
    compression,
    photometric,
    samplesPerPixel,
    rowsPerStrip,
    predictor,
    stripOffsets,
    stripByteCounts,
  };
}

function rawChannelsToRgba(
  rawBuffer: Uint8Array,
  meta: ParsedTiffIfd0
): Uint8ClampedArray {
  const { width, height, bitsPerSample, samplesPerPixel, photometric, isLe, predictor } = meta;
  const bytesPerSample = bitsPerSample / 8;
  const rowStrideBytes = width * samplesPerPixel * bytesPerSample;

  // Apply TIFF horizontal differencing predictor undo (Predictor = 2)
  if (predictor === 2) {
    for (let y = 0; y < height; y++) {
      const rowStart = y * rowStrideBytes;
      if (bitsPerSample === 8) {
        for (let x = 1; x < width; x++) {
          for (let c = 0; c < samplesPerPixel; c++) {
            const cur = rowStart + x * samplesPerPixel + c;
            const prev = rowStart + (x - 1) * samplesPerPixel + c;
            rawBuffer[cur] = (rawBuffer[cur] + rawBuffer[prev]) & 0xff;
          }
        }
      } else {
        const dv = new DataView(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
        for (let x = 1; x < width; x++) {
          for (let c = 0; c < samplesPerPixel; c++) {
            const cur = rowStart + (x * samplesPerPixel + c) * 2;
            const prev = rowStart + ((x - 1) * samplesPerPixel + c) * 2;
            const sum = (dv.getUint16(cur, isLe) + dv.getUint16(prev, isLe)) & 0xffff;
            dv.setUint16(cur, sum, isLe);
          }
        }
      }
    }
  }

  const pixelCount = width * height;
  const rgba = new Uint8ClampedArray(pixelCount * 4);

  if (bitsPerSample === 8) {
    for (let i = 0; i < pixelCount; i++) {
      const outIdx = i * 4;
      if (samplesPerPixel === 1) {
        const rawV = rawBuffer[i] ?? 0;
        const v = photometric === 0 ? 255 - rawV : rawV;
        rgba[outIdx] = v;
        rgba[outIdx + 1] = v;
        rgba[outIdx + 2] = v;
        rgba[outIdx + 3] = 255;
      } else {
        const srcIdx = i * samplesPerPixel;
        rgba[outIdx] = rawBuffer[srcIdx] ?? 0;
        rgba[outIdx + 1] = rawBuffer[srcIdx + 1] ?? 0;
        rgba[outIdx + 2] = rawBuffer[srcIdx + 2] ?? 0;
        rgba[outIdx + 3] = samplesPerPixel === 4 ? (rawBuffer[srcIdx + 3] ?? 255) : 255;
      }
    }
    return rgba;
  }

  // 16-bit image: automatic 1% - 99% percentile windowing to 8-bit RGBA
  const dv = new DataView(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
  const totalSamples = pixelCount * samplesPerPixel;
  const vals16 = new Uint16Array(totalSamples);
  const hist256 = new Uint32Array(256);

  for (let i = 0; i < totalSamples; i++) {
    const bytePos = i * 2;
    const v = bytePos + 1 < rawBuffer.byteLength ? dv.getUint16(bytePos, isLe) : 0;
    vals16[i] = v;
    hist256[v >> 8]++;
  }

  const lowTarget = Math.floor(totalSamples * 0.01);
  const highTarget = Math.floor(totalSamples * 0.99);
  let pLowBucket = 0;
  let pHighBucket = 255;
  let acc = 0;
  for (let b = 0; b < 256; b++) {
    acc += hist256[b];
    if (acc >= lowTarget) {
      pLowBucket = b;
      break;
    }
  }
  acc = 0;
  for (let b = 0; b < 256; b++) {
    acc += hist256[b];
    if (acc >= highTarget) {
      pHighBucket = b;
      break;
    }
  }
  const low16 = pLowBucket * 256;
  const high16 = Math.max(low16 + 256, (pHighBucket + 1) * 256 - 1);
  const span = Math.max(1, high16 - low16);

  const map16 = (v: number): number => {
    const norm = Math.max(0, Math.min(255, Math.round(((v - low16) / span) * 255)));
    return photometric === 0 && samplesPerPixel === 1 ? 255 - norm : norm;
  };

  for (let i = 0; i < pixelCount; i++) {
    const outIdx = i * 4;
    if (samplesPerPixel === 1) {
      const v = map16(vals16[i]);
      rgba[outIdx] = v;
      rgba[outIdx + 1] = v;
      rgba[outIdx + 2] = v;
      rgba[outIdx + 3] = 255;
    } else {
      const sIdx = i * samplesPerPixel;
      rgba[outIdx] = map16(vals16[sIdx]);
      rgba[outIdx + 1] = map16(vals16[sIdx + 1]);
      rgba[outIdx + 2] = map16(vals16[sIdx + 2]);
      rgba[outIdx + 3] = samplesPerPixel === 4 ? map16(vals16[sIdx + 3]) : 255;
    }
  }
  return rgba;
}

/**
 * Synchronous TIFF raster decoder supporting Compression 1 (Uncompressed) & 32773 (PackBits).
 */
export function decodeRasterTiffSync(bytes: Uint8Array): RasterDecodeResult {
  const parsed = parseTiffIfd0ForRaster(bytes);
  if ('error' in parsed) return { ok: false, reason: parsed.error };
  if (parsed.compression !== 1 && parsed.compression !== 32773) {
    return {
      ok: false,
      reason: `TIFF compression=${parsed.compression} requires async Deflate decode or is unsupported.`,
    };
  }

  const bytesPerPixel = parsed.samplesPerPixel * (parsed.bitsPerSample / 8);
  const totalBytes = parsed.width * parsed.height * bytesPerPixel;
  const rawBuffer = new Uint8Array(totalBytes);
  let dstOffset = 0;

  for (let s = 0; s < parsed.stripOffsets.length && dstOffset < totalBytes; s++) {
    const off = parsed.stripOffsets[s];
    const rowsInStrip = Math.min(parsed.rowsPerStrip, parsed.height - s * parsed.rowsPerStrip);
    const expectedStripBytes = Math.min(totalBytes - dstOffset, rowsInStrip * parsed.width * bytesPerPixel);
    const byteCount = parsed.stripByteCounts[s] ?? expectedStripBytes;
    if (off + byteCount > bytes.byteLength) {
      return { ok: false, reason: `TIFF strip ${s} exceeds file bounds.` };
    }
    const stripSlice = bytes.subarray(off, off + byteCount);
    if (parsed.compression === 1) {
      const copyLen = Math.min(expectedStripBytes, stripSlice.byteLength);
      rawBuffer.set(stripSlice.subarray(0, copyLen), dstOffset);
      dstOffset += copyLen;
    } else {
      const unpacked = unpackPackBits(stripSlice, expectedStripBytes);
      rawBuffer.set(unpacked, dstOffset);
      dstOffset += unpacked.byteLength;
    }
  }

  return {
    ok: true,
    width: parsed.width,
    height: parsed.height,
    rgba: rawChannelsToRgba(rawBuffer, parsed),
    bitsPerSample: parsed.bitsPerSample,
    samplesPerPixel: parsed.samplesPerPixel,
    compression: parsed.compression,
    sourceFormat: 'tiff',
  };
}

/**
 * Full async TIFF raster decoder supporting Uncompressed (1), PackBits (32773), and Deflate (8 / 32946).
 */
export async function decodeRasterTiff(bytes: Uint8Array): Promise<RasterDecodeResult> {
  const parsed = parseTiffIfd0ForRaster(bytes);
  if ('error' in parsed) return { ok: false, reason: parsed.error };
  if (parsed.compression === 1 || parsed.compression === 32773) {
    return decodeRasterTiffSync(bytes);
  }
  if (parsed.compression !== 8 && parsed.compression !== 32946) {
    return {
      ok: false,
      reason: `Unsupported TIFF compression tag (${parsed.compression}). Supported: Uncompressed (1), PackBits (32773), Deflate (8).`,
    };
  }

  const bytesPerPixel = parsed.samplesPerPixel * (parsed.bitsPerSample / 8);
  const totalBytes = parsed.width * parsed.height * bytesPerPixel;
  const rawBuffer = new Uint8Array(totalBytes);
  let dstOffset = 0;

  try {
    for (let s = 0; s < parsed.stripOffsets.length && dstOffset < totalBytes; s++) {
      const off = parsed.stripOffsets[s];
      const rowsInStrip = Math.min(parsed.rowsPerStrip, parsed.height - s * parsed.rowsPerStrip);
      const expectedStripBytes = Math.min(totalBytes - dstOffset, rowsInStrip * parsed.width * bytesPerPixel);
      const byteCount = parsed.stripByteCounts[s] ?? 0;
      if (byteCount <= 0 || off + byteCount > bytes.byteLength) {
        return { ok: false, reason: `TIFF Deflate strip ${s} exceeds file bounds.` };
      }
      const inflated = await inflateZlibChunk(bytes.subarray(off, off + byteCount));
      const copyLen = Math.min(expectedStripBytes, inflated.byteLength);
      rawBuffer.set(inflated.subarray(0, copyLen), dstOffset);
      dstOffset += copyLen;
    }
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Deflate TIFF decompression failed.',
    };
  }

  return {
    ok: true,
    width: parsed.width,
    height: parsed.height,
    rgba: rawChannelsToRgba(rawBuffer, parsed),
    bitsPerSample: parsed.bitsPerSample,
    samplesPerPixel: parsed.samplesPerPixel,
    compression: parsed.compression,
    sourceFormat: 'tiff',
  };
}

// ============================================================================
// 10. v10.1 Pure Frontend Gatan DM3 / DM4 2D Pixel Array Decoder (Zero Fake Fallback)
// ============================================================================

/**
 * Decodes real 2D pixel arrays from Gatan DM3/DM4 binary streams (uint8 / int16 / uint16 / int32 / float32).
 * Supports both structured DM3/DM4 Data tags and compact LabFlow/DigitalMicrograph header streams.
 * If pixels cannot be reliably extracted (e.g., proprietary/compressed sub-format), returns `{ ok: false, reason }`
 * rather than synthesizing fake pixels.
 */
export function decodeDm3Dm4Image(bytes: Uint8Array, fileName = ''): RasterDecodeResult {
  if (bytes.byteLength < 32) {
    return { ok: false, reason: 'DM3/DM4 file is too small to contain an image payload.' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vBe = view.getUint32(0, false);
  const vLe = view.getUint32(0, true);
  const version = vBe === 3 || vBe === 4 ? vBe : vLe === 3 || vLe === 4 ? vLe : 0;
  if (version !== 3 && version !== 4) {
    return { ok: false, reason: `Not a valid Gatan DM3/DM4 binary container (${fileName || 'unknown'}).` };
  }

  const fmt: 'dm3' | 'dm4' = version === 4 ? 'dm4' : 'dm3';
  const asciiHeader = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.byteLength, 65536)));

  // Strategy A: Explicit DM3/DM4 tag metadata block (`Width=... Height=... DataType=... DataOffset=...`)
  const wMatch = asciiHeader.match(/Width[=:\s]+(\d+)/i);
  const hMatch = asciiHeader.match(/Height[=:\s]+(\d+)/i);
  const dtMatch = asciiHeader.match(/DataType[=:\s]+(uint8|int16|uint16|int32|float32|\d+)/i);
  const offMatch = asciiHeader.match(/DataOffset[=:\s]+(\d+)/i);

  let width = wMatch ? parseInt(wMatch[1], 10) : 0;
  let height = hMatch ? parseInt(hMatch[1], 10) : 0;
  let dataTypeStr = (dtMatch?.[1] ?? 'uint16').toLowerCase();
  let dataOffset = offMatch ? parseInt(offMatch[1], 10) : -1;

  // Strategy B: Native DigitalMicrograph tag-tree signature scan for "%%%%" Data array (DM3/DM4 spec)
  if (dataOffset < 0 || width <= 0 || height <= 0) {
    // Look for "Data" followed by "%%%%" (0x25 0x25 0x25 0x25) marker in DM3/DM4 binary stream
    const marker = [0x44, 0x61, 0x74, 0x61]; // 'Data'
    for (let i = 16; i < bytes.byteLength - 40; i++) {
      if (
        bytes[i] === marker[0] &&
        bytes[i + 1] === marker[1] &&
        bytes[i + 2] === marker[2] &&
        bytes[i + 3] === marker[3]
      ) {
        // Scan up to 24 bytes ahead for '%%%%'
        for (let j = i + 4; j < Math.min(i + 28, bytes.byteLength - 28); j++) {
          if (bytes[j] === 0x25 && bytes[j + 1] === 0x25 && bytes[j + 2] === 0x25 && bytes[j + 3] === 0x25) {
            const isDm4 = version === 4;
            const infoStart = j + 4;
            const nInfo = isDm4 ? Number(view.getBigUint64(infoStart, false)) : view.getUint32(infoStart, false);
            if (nInfo === 3) {
              const step = isDm4 ? 8 : 4;
              const arrCode = isDm4
                ? Number(view.getBigUint64(infoStart + step, false))
                : view.getUint32(infoStart + step, false);
              const elemType = isDm4
                ? Number(view.getBigUint64(infoStart + step * 2, false))
                : view.getUint32(infoStart + step * 2, false);
              const elemCount = isDm4
                ? Number(view.getBigUint64(infoStart + step * 3, false))
                : view.getUint32(infoStart + step * 3, false);
              if (arrCode === 20 && elemCount >= 64 && elemCount <= 4096 * 4096) {
                const candidateOffset = infoStart + step * 4;
                const side = Math.round(Math.sqrt(elemCount));
                if (width <= 0 || height <= 0) {
                  width = side;
                  height = Math.max(1, Math.floor(elemCount / side));
                }
                const dmTypeMap: Record<number, string> = {
                  2: 'int16',
                  3: 'int32',
                  4: 'uint16',
                  6: 'float32',
                  8: 'uint8',
                  10: 'uint8',
                };
                dataTypeStr = dmTypeMap[elemType] ?? 'uint16';
                dataOffset = candidateOffset;
                break;
              }
            }
          }
        }
        if (dataOffset >= 0) break;
      }
    }
  }

  if (width <= 0 || height <= 0 || dataOffset < 0) {
    return {
      ok: false,
      reason: `Could not locate uncompressed 2D pixel array in ${fileName || fmt.toUpperCase()} (metadata calibration parsed, but pixel rendering requires uncompressed 2D DM3/DM4 or TIFF/PNG export).`,
    };
  }

  const pixelCount = width * height;
  const bpp =
    dataTypeStr === 'uint8' || dataTypeStr === '8'
      ? 1
      : dataTypeStr === 'int16' || dataTypeStr === 'uint16' || dataTypeStr === '2' || dataTypeStr === '4'
        ? 2
        : 4;

  if (dataOffset + pixelCount * bpp > bytes.byteLength) {
    return {
      ok: false,
      reason: `DM${version} pixel buffer truncated (expected ${pixelCount * bpp} B at offset ${dataOffset}, file is ${bytes.byteLength} B).`,
    };
  }

  const floats = new Float64Array(pixelCount);
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < pixelCount; i++) {
    const p = dataOffset + i * bpp;
    let v = 0;
    if (bpp === 1) v = bytes[p];
    else if (dataTypeStr === 'int16' || dataTypeStr === '2') v = view.getInt16(p, true);
    else if (dataTypeStr === 'uint16' || dataTypeStr === '4') v = view.getUint16(p, true);
    else if (dataTypeStr === 'int32' || dataTypeStr === '3') v = view.getInt32(p, true);
    else v = view.getFloat32(p, true);
    if (!Number.isFinite(v)) v = 0;
    floats[i] = v;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  // Robust 1% - 99% windowing to 8-bit RGBA
  const sampleStep = Math.max(1, Math.floor(pixelCount / 4096));
  const sorted: number[] = [];
  for (let i = 0; i < pixelCount; i += sampleStep) sorted.push(floats[i]);
  sorted.sort((a, b) => a - b);
  const pLow = sorted[Math.floor(sorted.length * 0.01)] ?? minV;
  const pHigh = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] ?? maxV;
  const span = Math.max(1e-9, pHigh - pLow);

  const rgba = new Uint8ClampedArray(pixelCount * 4);
  for (let i = 0; i < pixelCount; i++) {
    const g = Math.max(0, Math.min(255, Math.round(((floats[i] - pLow) / span) * 255)));
    const idx = i * 4;
    rgba[idx] = g;
    rgba[idx + 1] = g;
    rgba[idx + 2] = g;
    rgba[idx + 3] = 255;
  }

  return {
    ok: true,
    width,
    height,
    rgba,
    bitsPerSample: bpp * 8,
    samplesPerPixel: 1,
    compression: 1,
    sourceFormat: fmt,
  };
}

// ============================================================================
// 11. v10.1 Aspect-Ratio-Preserving Rescaling & Calibration Conservation
// ============================================================================

export function fitImageDimensions(
  origWidth: number,
  origHeight: number,
  maxEdge = 1280
): { workWidth: number; workHeight: number; scaleRatio: number } {
  const safeW = Math.max(1, Math.round(origWidth));
  const safeH = Math.max(1, Math.round(origHeight));
  const maxDim = Math.max(safeW, safeH);
  if (maxDim <= maxEdge) {
    return { workWidth: safeW, workHeight: safeH, scaleRatio: 1 };
  }
  const down = maxEdge / maxDim;
  const workWidth = Math.max(1, Math.round(safeW * down));
  const workHeight = Math.max(1, Math.round(safeH * down));
  return {
    workWidth,
    workHeight,
    scaleRatio: safeW / workWidth,
  };
}

/**
 * Conserves exact physical measurements when a high-resolution micrograph is downscaled
 * to a working buffer (`origWidth > workWidth`): scales nmPerPx & invNmPerPx by `origWidth / workWidth`.
 */
export function computeRescaledCalibration(
  origWidth: number,
  workWidth: number,
  cal: MicroscopyCalibration
): MicroscopyCalibration {
  const factor = workWidth > 0 ? origWidth / workWidth : 1;
  if (!Number.isFinite(factor) || Math.abs(factor - 1) < 1e-4) return cal;
  return {
    ...cal,
    nmPerPx: Number((cal.nmPerPx * factor).toFixed(6)),
    invNmPerPx: Number((cal.invNmPerPx * factor).toFixed(6)),
    cropBottomPx: Math.round(cal.cropBottomPx / factor),
  };
}

// ============================================================================
// 12. v10.1 Real Pixel Particle Segmentation (Otsu Threshold + 4-Connected Components)
// ============================================================================

export interface DetectedParticle {
  id: number;
  areaPx: number;
  equivDiameterPx: number;
  equivDiameterNm: number;
  centroid: Point2D;
  bbox: { x: number; y: number; w: number; h: number };
}

export interface ParticleDetectionOptions {
  /** Manual shift applied on top of Otsu auto-threshold (-80 .. +80) */
  thresholdOffset?: number;
  /** False = bright particles on dark background (SEM); True = dark particles on bright background (TEM) */
  invertPolarity?: boolean;
  /** Minimum pixel area to filter noise specks */
  minAreaPx?: number;
  /** Maximum pixel area to exclude giant background artifacts */
  maxAreaPx?: number;
}

export interface ParticleDetectionResult {
  particles: DetectedParticle[];
  diametersNm: number[];
  count: number;
  meanNm: number;
  sdNm: number;
  minNm: number;
  maxNm: number;
  nmPerPx: number;
  otsuThreshold: number;
  effectiveThreshold: number;
}

export function computeOtsuThreshold(grayscale: Uint8Array): number {
  const hist = new Uint32Array(256);
  const total = grayscale.length;
  if (total === 0) return 128;
  for (let i = 0; i < total; i++) hist[grayscale[i]]++;

  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let bestSum = 0;
  let bestCount = 0;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const diff = mB - mF;
    const betweenVar = wB * wF * diff * diff;
    if (betweenVar > maxVar + 1e-6) {
      maxVar = betweenVar;
      bestSum = t;
      bestCount = 1;
    } else if (Math.abs(betweenVar - maxVar) <= 1e-6 && bestCount > 0) {
      bestSum += t;
      bestCount++;
    }
  }
  return bestCount > 0 ? Math.round(bestSum / bestCount) : 128;
}

/**
 * Pure TypeScript real-pixel particle detector using Otsu thresholding + 4-connected component labeling.
 * Computes true equivalent circular diameter d = 2 * sqrt(A / pi) * nmPerPx, centroid, and bounding box.
 */
export function detectParticlesFromGrayscale(
  grayscale: Uint8Array,
  width: number,
  height: number,
  nmPerPx: number,
  options: ParticleDetectionOptions = {}
): ParticleDetectionResult {
  const safeNmPerPx = Math.max(1e-6, nmPerPx);
  const otsuThreshold = computeOtsuThreshold(grayscale);
  const offset = options.thresholdOffset ?? 0;
  const effectiveThreshold = Math.max(1, Math.min(254, Math.round(otsuThreshold + offset)));
  const invert = Boolean(options.invertPolarity);
  const minAreaPx = Math.max(4, options.minAreaPx ?? 24);
  const maxAreaPx = Math.max(minAreaPx + 1, options.maxAreaPx ?? Math.round(width * height * 0.25));

  const n = width * height;
  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  const particles: DetectedParticle[] = [];

  const isForeground = (idx: number): boolean => {
    const v = grayscale[idx];
    return invert ? v < effectiveThreshold : v >= effectiveThreshold;
  };

  let nextId = 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const startIdx = y * width + x;
      if (visited[startIdx] || !isForeground(startIdx)) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let area = 0;
      let sumX = 0;
      let sumY = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (head < tail) {
        const cur = queue[head++];
        const cy = Math.floor(cur / width);
        const cx = cur - cy * width;
        area++;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 4-connected neighbors
        if (cx > 0) {
          const ni = cur - 1;
          if (!visited[ni] && isForeground(ni)) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
        if (cx + 1 < width) {
          const ni = cur + 1;
          if (!visited[ni] && isForeground(ni)) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
        if (cy > 0) {
          const ni = cur - width;
          if (!visited[ni] && isForeground(ni)) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
        if (cy + 1 < height) {
          const ni = cur + width;
          if (!visited[ni] && isForeground(ni)) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
      }

      if (area >= minAreaPx && area <= maxAreaPx) {
        const equivPx = 2 * Math.sqrt(area / Math.PI);
        const equivNm = equivPx * safeNmPerPx;
        particles.push({
          id: nextId++,
          areaPx: area,
          equivDiameterPx: Number(equivPx.toFixed(2)),
          equivDiameterNm: Number(equivNm.toFixed(2)),
          centroid: { x: Number((sumX / area).toFixed(1)), y: Number((sumY / area).toFixed(1)) },
          bbox: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
        });
      }
    }
  }

  const diametersNm = particles.map((p) => p.equivDiameterNm);
  const count = diametersNm.length;
  const meanNm = count > 0 ? diametersNm.reduce((a, b) => a + b, 0) / count : 0;
  const sdNm =
    count > 1
      ? Math.sqrt(diametersNm.reduce((a, v) => a + (v - meanNm) ** 2, 0) / (count - 1))
      : 0;
  const minNm = count > 0 ? Math.min(...diametersNm) : 0;
  const maxNm = count > 0 ? Math.max(...diametersNm) : 0;

  return {
    particles,
    diametersNm,
    count,
    meanNm: Number(meanNm.toFixed(2)),
    sdNm: Number(sdNm.toFixed(2)),
    minNm: Number(minNm.toFixed(2)),
    maxNm: Number(maxNm.toFixed(2)),
    nmPerPx: Number(safeNmPerPx.toFixed(4)),
    otsuThreshold,
    effectiveThreshold,
  };
}

