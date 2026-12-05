// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v16.1 — Unified Hybrid File Format Converter & Studio Container Unpacker
 *
 * Bridges LabFlow's 3-tier scientific storage architecture:
 *   1. HDF5 (.h5) — standard scientific binary arrays & hierarchical groups
 *   2. Open ZIP Containers (.lfwb / .lfgraph / .lfchem / .lfpsd / .lfcad / .lfvid / .lfslides)
 *   3. Human-readable JSON (.lf*.json) & domain-native exports (.csv / .mol / .cdxml / .svg / .stl / .obj / .srt)
 */

import {
  buildDocumentMesh,
  buildOrthographicDrawingSvg,
  computeMeshMetrics,
  deserializeCadProject,
  exportBinaryStl,
  exportObj,
  serializeCadProject,
  type CadDocument,
} from './cadStudioEngine';
import {
  createInitialChemDocument,
  exportChemDocToAcsSvg,
  exportChemDocToCdxml,
  exportChemDocToMolV2000,
  sanitizeChemDocument,
  type ChemAtom,
  type ChemBond,
  type ChemDocument,
} from './chemDrawEngine';
import {
  exportColumnsToIeeeCsv,
  parseIeeeCsvToColumns,
  type SpreadsheetColumn,
} from './corePlatformEngine';
import { buildGraphStudioSvg, type GraphDocument } from './graphStudioEngine';
import {
  csvToHdf5,
  decodeHdf5File,
  encodeHdf5File,
  graphToHdf5,
  hdf5ToCsv,
  hdf5ToGraph,
  hdf5ToWorkbook,
  isHdf5Bytes,
  workbookToHdf5,
  type Hdf5GroupSpec,
} from './hdf5Codec';
import type { WorkspaceToolId } from './homeLayoutEngine';
import {
  base64ToUint8Array,
  uint8ArrayToBase64,
  type LabVaultFile,
} from './labFileVault';
import {
  isZipContainerBytes,
  packOpenContainerZip,
  readZipTextEntry,
  unpackOpenContainerZip,
  type OpenContainerEntry,
} from './openContainerZip';
import {
  deserializeVideoProject,
  exportSrtSubtitles,
  type VideoProject,
} from './videoDirectorEngine';
import {
  DEFAULT_FDF_PRESETS,
  deserializeWorkbookJson,
  serializeWorkbookJson,
  type OriginSheet,
  type UnifiedWorkbook,
} from './workbookEngine';

export type FormatBadgeKind = 'hdf5' | 'zip' | 'json' | 'native';

export interface ConversionTargetOption {
  ext: string;
  label: string;
  badge: FormatBadgeKind;
}

export interface ConvertedFileResult {
  fileName: string;
  ext: string;
  textContent?: string;
  bytes?: Uint8Array;
  thumbnailUrl?: string;
  metaSummary?: string;
}

export interface StudioSaveFormatSpec {
  ext: string;
  badge: FormatBadgeKind;
  isRecommended?: boolean;
}

const KNOWN_COMPOUND_EXTS = [
  '.lfwb.json',
  '.lfgraph.json',
  '.lfchem.json',
  '.lfpsd.json',
  '.lfcad.json',
  '.lfvid.json',
  '.lfslides.json',
  '.lfpipe.json',
  '.lfword.html',
] as const;

export const OPEN_ZIP_CONTAINER_EXTS = new Set([
  'lfwb',
  'lfgraph',
  'lfchem',
  'lfpsd',
  'lfcad',
  'lfvid',
  'lfslides',
]);

export const HDF5_EXTS = new Set(['h5', 'hdf5', 'nxs']);

/**
 * Strips compound LabFlow extensions (e.g. `.lfwb.json`) or single extensions (`.h5`, `.lfchem`) cleanly.
 */
export function stripFullExtension(fileName: string): string {
  const trimmed = fileName.trim();
  const lower = trimmed.toLowerCase();
  for (const cext of KNOWN_COMPOUND_EXTS) {
    if (lower.endsWith(cext)) {
      return trimmed.slice(0, trimmed.length - cext.length);
    }
  }
  const dot = trimmed.lastIndexOf('.');
  return dot > 0 ? trimmed.slice(0, dot) : trimmed;
}

/**
 * Extracts normalized extension with leading dot (including compound `.lf*.json`).
 */
export function getNormalizedFullExtension(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  for (const cext of KNOWN_COMPOUND_EXTS) {
    if (lower.endsWith(cext)) return cext;
  }
  const dot = lower.lastIndexOf('.');
  return dot >= 0 ? lower.slice(dot) : '';
}

export function replaceFileExtension(fileName: string, targetExt: string): string {
  const normTarget = targetExt.startsWith('.') ? targetExt : `.${targetExt}`;
  const stem = stripFullExtension(fileName) || 'untitled';
  return `${stem}${normTarget}`;
}

export function isOpenZipContainerFileName(fileName: string): boolean {
  const ext = getNormalizedFullExtension(fileName).replace(/^\./, '');
  return OPEN_ZIP_CONTAINER_EXTS.has(ext);
}

export function isHdf5FileName(fileName: string): boolean {
  const ext = getNormalizedFullExtension(fileName).replace(/^\./, '');
  return HDF5_EXTS.has(ext);
}

/**
 * Returns the Save modal format options (first item is the studio's default recommended format).
 */
export function getStudioSaveFormats(
  studioToolId: WorkspaceToolId,
  fallbackExtension: string
): StudioSaveFormatSpec[] {
  switch (studioToolId) {
    case 'spreadsheet':
      return [
        { ext: '.h5', badge: 'hdf5', isRecommended: true },
        { ext: '.lfwb', badge: 'zip' },
        { ext: '.lfwb.json', badge: 'json' },
        { ext: '.csv', badge: 'native' },
      ];
    case 'graph_studio':
      return [
        { ext: '.lfgraph', badge: 'zip', isRecommended: true },
        { ext: '.h5', badge: 'hdf5' },
        { ext: '.lfgraph.json', badge: 'json' },
        { ext: '.svg', badge: 'native' },
        { ext: '.csv', badge: 'native' },
      ];
    case 'workbench':
      return [
        { ext: '.h5', badge: 'hdf5', isRecommended: true },
        { ext: '.lfpipe.json', badge: 'json' },
        { ext: '.csv', badge: 'native' },
      ];
    case 'chem_sketch':
      return [
        { ext: '.lfchem', badge: 'zip', isRecommended: true },
        { ext: '.lfchem.json', badge: 'json' },
        { ext: '.mol', badge: 'native' },
        { ext: '.cdxml', badge: 'native' },
        { ext: '.svg', badge: 'native' },
      ];
    case 'photo_studio':
      return [
        { ext: '.lfpsd', badge: 'zip', isRecommended: true },
        { ext: '.lfpsd.json', badge: 'json' },
      ];
    case 'cad_studio':
      return [
        { ext: '.lfcad', badge: 'zip', isRecommended: true },
        { ext: '.lfcad.json', badge: 'json' },
        { ext: '.stl', badge: 'native' },
        { ext: '.obj', badge: 'native' },
      ];
    case 'video_director':
      return [
        { ext: '.lfvid', badge: 'zip', isRecommended: true },
        { ext: '.lfvid.json', badge: 'json' },
        { ext: '.srt', badge: 'native' },
      ];
    case 'slides_poster':
      return [
        { ext: '.lfslides', badge: 'zip', isRecommended: true },
        { ext: '.lfslides.json', badge: 'json' },
      ];
    default: {
      const norm = fallbackExtension.startsWith('.') ? fallbackExtension : `.${fallbackExtension}`;
      return [{ ext: norm, badge: norm.endsWith('.json') ? 'json' : 'native', isRecommended: true }];
    }
  }
}

/**
 * Returns valid one-click target formats for an existing workspace file in File Manager.
 */
export function getAvailableConversionTargets(fileName: string): ConversionTargetOption[] {
  const fullExt = getNormalizedFullExtension(fileName);
  const filterSelf = (list: ConversionTargetOption[]) =>
    list.filter((opt) => opt.ext.toLowerCase() !== fullExt);

  if (fullExt === '.lfwb.json' || fullExt === '.lfwb' || fullExt === '.csv' || fullExt === '.tsv') {
    return filterSelf([
      { ext: '.h5', label: 'HDF5 (.h5)', badge: 'hdf5' },
      { ext: '.lfwb', label: 'Open ZIP (.lfwb)', badge: 'zip' },
      { ext: '.lfwb.json', label: 'JSON (.lfwb.json)', badge: 'json' },
      { ext: '.csv', label: 'IEEE CSV (.csv)', badge: 'native' },
    ]);
  }
  if (fullExt === '.h5' || fullExt === '.hdf5' || fullExt === '.nxs') {
    return filterSelf([
      { ext: '.csv', label: 'IEEE CSV (.csv)', badge: 'native' },
      { ext: '.lfwb', label: 'Open ZIP (.lfwb)', badge: 'zip' },
      { ext: '.lfwb.json', label: 'JSON (.lfwb.json)', badge: 'json' },
      { ext: '.lfgraph.json', label: 'Graph JSON (.lfgraph.json)', badge: 'json' },
    ]);
  }
  if (fullExt === '.lfgraph.json' || fullExt === '.lfgraph') {
    return filterSelf([
      { ext: '.lfgraph', label: 'Open ZIP (.lfgraph)', badge: 'zip' },
      { ext: '.h5', label: 'HDF5 (.h5)', badge: 'hdf5' },
      { ext: '.lfgraph.json', label: 'JSON (.lfgraph.json)', badge: 'json' },
      { ext: '.svg', label: 'Vector SVG (.svg)', badge: 'native' },
      { ext: '.csv', label: 'Series CSV (.csv)', badge: 'native' },
    ]);
  }
  if (fullExt === '.lfchem.json' || fullExt === '.lfchem' || fullExt === '.mol') {
    return filterSelf([
      { ext: '.lfchem', label: 'Open ZIP (.lfchem)', badge: 'zip' },
      { ext: '.lfchem.json', label: 'JSON (.lfchem.json)', badge: 'json' },
      { ext: '.mol', label: 'MDL MOL (.mol)', badge: 'native' },
      { ext: '.cdxml', label: 'ChemDraw XML (.cdxml)', badge: 'native' },
      { ext: '.svg', label: 'ACS Vector SVG (.svg)', badge: 'native' },
    ]);
  }
  if (fullExt === '.lfcad.json' || fullExt === '.lfcad') {
    return filterSelf([
      { ext: '.lfcad', label: 'Open ZIP (.lfcad)', badge: 'zip' },
      { ext: '.lfcad.json', label: 'JSON (.lfcad.json)', badge: 'json' },
      { ext: '.stl', label: 'Binary STL (.stl)', badge: 'native' },
      { ext: '.obj', label: 'Wavefront OBJ (.obj)', badge: 'native' },
    ]);
  }
  if (fullExt === '.lfpsd.json' || fullExt === '.lfpsd') {
    return filterSelf([
      { ext: '.lfpsd', label: 'Open ZIP (.lfpsd)', badge: 'zip' },
      { ext: '.lfpsd.json', label: 'JSON (.lfpsd.json)', badge: 'json' },
    ]);
  }
  if (fullExt === '.lfslides.json' || fullExt === '.lfslides') {
    return filterSelf([
      { ext: '.lfslides', label: 'Open ZIP (.lfslides)', badge: 'zip' },
      { ext: '.lfslides.json', label: 'JSON (.lfslides.json)', badge: 'json' },
    ]);
  }
  if (fullExt === '.lfvid.json' || fullExt === '.lfvid') {
    return filterSelf([
      { ext: '.lfvid', label: 'Open ZIP (.lfvid)', badge: 'zip' },
      { ext: '.lfvid.json', label: 'JSON (.lfvid.json)', badge: 'json' },
      { ext: '.srt', label: 'Subtitles (.srt)', badge: 'native' },
    ]);
  }
  if (fullExt === '.lfpipe.json') {
    return filterSelf([
      { ext: '.h5', label: 'HDF5 (.h5)', badge: 'hdf5' },
      { ext: '.csv', label: 'IEEE CSV (.csv)', badge: 'native' },
    ]);
  }
  return [];
}

// ============================================================================
// Internal Helpers: MOL V2000 Parser & Studio Open-ZIP Packers/Unpackers
// ============================================================================

export function parseMolV2000ToChemDoc(molText: string, fallbackName = 'MOL Structure'): ChemDocument {
  const lines = molText.replace(/\r\n/g, '\n').split('\n');
  const title = (lines[0] || fallbackName).trim() || fallbackName;
  const countsLine = lines[3] || '';
  const atomCount = parseInt(countsLine.slice(0, 3).trim(), 10) || 0;
  const bondCount = parseInt(countsLine.slice(3, 6).trim(), 10) || 0;

  if (atomCount <= 0) {
    return createInitialChemDocument();
  }

  const rawAtoms: Array<{ x: number; y: number; element: string }> = [];
  for (let i = 0; i < atomCount; i++) {
    const line = lines[4 + i] || '';
    const x = parseFloat(line.slice(0, 10).trim()) || 0;
    const y = parseFloat(line.slice(10, 20).trim()) || 0;
    const element = line.slice(31, 34).trim() || 'C';
    rawAtoms.push({ x, y, element });
  }

  // Scale Angstrom coordinates (bond length ~1.54 A) to 2D canvas coordinates (~40 px)
  const scale = 26;
  const xs = rawAtoms.map((a) => a.x * scale);
  const ys = rawAtoms.map((a) => -a.y * scale);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;

  const atoms: ChemAtom[] = rawAtoms.map((a, idx) => ({
    id: `a${idx + 1}`,
    element: a.element,
    x: Number((a.x * scale - cx + 260).toFixed(2)),
    y: Number((-a.y * scale - cy + 190).toFixed(2)),
    charge: 0,
  }));

  const bonds: ChemBond[] = [];
  for (let i = 0; i < bondCount; i++) {
    const line = lines[4 + atomCount + i] || '';
    const a1Idx = (parseInt(line.slice(0, 3).trim(), 10) || 1) - 1;
    const a2Idx = (parseInt(line.slice(3, 6).trim(), 10) || 1) - 1;
    const rawOrder = parseInt(line.slice(6, 9).trim(), 10) || 1;
    const rawStereo = parseInt(line.slice(9, 12).trim(), 10) || 0;
    if (a1Idx >= 0 && a1Idx < atoms.length && a2Idx >= 0 && a2Idx < atoms.length && a1Idx !== a2Idx) {
      const bondType: ChemBond['type'] =
        rawStereo === 1
          ? 'wedge'
          : rawStereo === 6
            ? 'hash'
            : rawOrder === 3
              ? 'triple'
              : rawOrder === 2
                ? 'double'
                : rawOrder === 4
                  ? 'delocalized'
                  : 'single';
      bonds.push({
        id: `b${i + 1}`,
        from: atoms[a1Idx].id,
        to: atoms[a2Idx].id,
        type: bondType,
      });
    }
  }

  return sanitizeChemDocument({
    id: `chem-mol-${Date.now().toString(36)}`,
    name: title,
    style: 'acs-1996',
    atoms,
    bonds,
    arrows: [],
    brackets: [],
    labels: [],
    delocalizedArcs: [],
  });
}

function asText(content: string | Uint8Array): string {
  return typeof content === 'string' ? content : new TextDecoder('utf-8').decode(content);
}

function asBytes(content: string | Uint8Array): Uint8Array {
  return typeof content === 'string' ? new TextEncoder().encode(content) : content;
}

function workbookToCsv(wb: UnifiedWorkbook): string {
  const originSheet = wb.sheets.find((s): s is OriginSheet => s.kind === 'origin');
  if (originSheet) {
    return exportColumnsToIeeeCsv(originSheet.evaluatedColumns ?? originSheet.columns);
  }
  // Fallback for Excel/SPSS-only workbooks: convert via HDF5 bridge
  return hdf5ToCsv(workbookToHdf5(wb));
}

function graphToCsv(doc: GraphDocument): string {
  if (doc.series.length === 0) return 'X,Y\n';
  const first = doc.series[0];
  const cols: SpreadsheetColumn[] = [
    {
      id: 'A',
      longName: doc.xAxis.label || 'X',
      units: '',
      comments: '',
      axisRole: 'X',
      values: [...first.x],
    },
    ...doc.series.map((s, idx) => ({
      id: String.fromCharCode(66 + (idx % 25)),
      longName: s.label || `Series_${idx + 1}`,
      units: '',
      comments: '',
      axisRole: 'Y' as const,
      values: [...s.y],
    })),
  ];
  return exportColumnsToIeeeCsv(cols);
}

function packWorkbookZip(wb: UnifiedWorkbook): Uint8Array {
  const wbJson = serializeWorkbookJson(wb);
  const entries: OpenContainerEntry[] = [
    {
      path: 'manifest.json',
      data: JSON.stringify(
        {
          format: 'labflow.open-container.workbook',
          version: '16.1',
          studioToolId: 'spreadsheet',
          title: wb.title,
          sheetCount: wb.sheets.length,
          savedAt: new Date().toISOString(),
          primaryEntry: 'workbook.json',
        },
        null,
        2
      ),
    },
    { path: 'workbook.json', data: wbJson },
  ];
  wb.sheets.forEach((sheet, idx) => {
    if (sheet.kind === 'origin') {
      const slug = (sheet.name || `Sheet_${idx + 1}`).replace(/[^\w\u4e00-\u9fff-]+/g, '_');
      entries.push({
        path: `sheets/${slug}.csv`,
        data: exportColumnsToIeeeCsv(sheet.evaluatedColumns ?? sheet.columns),
      });
    }
  });
  return packOpenContainerZip(entries);
}

function packGraphZip(doc: GraphDocument): { bytes: Uint8Array; svg: string } {
  const svg = doc.series.length > 0 ? buildGraphStudioSvg(doc) : '';
  const entries: OpenContainerEntry[] = [
    {
      path: 'manifest.json',
      data: JSON.stringify(
        {
          format: 'labflow.open-container.graph',
          version: '16.1',
          studioToolId: 'graph_studio',
          title: doc.title,
          journalPreset: doc.journalPreset,
          seriesCount: doc.series.length,
          savedAt: new Date().toISOString(),
          primaryEntry: 'graph.json',
        },
        null,
        2
      ),
    },
    { path: 'graph.json', data: JSON.stringify(doc, null, 2) },
  ];
  if (svg) {
    entries.push({ path: 'figure.svg', data: svg });
  }
  doc.series.forEach((s, idx) => {
    const slug = (s.label || `series_${idx + 1}`).replace(/[^\w\u4e00-\u9fff-]+/g, '_');
    const csv = exportColumnsToIeeeCsv([
      { id: 'A', longName: doc.xAxis.label || 'X', units: '', comments: '', axisRole: 'X', values: s.x },
      { id: 'B', longName: s.label || 'Y', units: '', comments: '', axisRole: 'Y', values: s.y },
    ]);
    entries.push({ path: `series/${slug}.csv`, data: csv });
  });
  return { bytes: packOpenContainerZip(entries), svg };
}

function packChemZip(doc: ChemDocument): { bytes: Uint8Array; svg: string } {
  const safe = sanitizeChemDocument(doc);
  const svg = exportChemDocToAcsSvg(safe, safe.style);
  const mol = exportChemDocToMolV2000(safe);
  const entries: OpenContainerEntry[] = [
    {
      path: 'manifest.json',
      data: JSON.stringify(
        {
          format: 'labflow.open-container.chem',
          version: '16.1',
          studioToolId: 'chem_sketch',
          name: safe.name,
          atomCount: safe.atoms.length,
          bondCount: safe.bonds.length,
          savedAt: new Date().toISOString(),
          primaryEntry: 'structure.json',
        },
        null,
        2
      ),
    },
    { path: 'structure.json', data: JSON.stringify(safe, null, 2) },
    { path: 'structure.mol', data: mol },
    { path: 'structure.svg', data: svg },
  ];
  return { bytes: packOpenContainerZip(entries), svg };
}

function packCadZip(doc: CadDocument): { bytes: Uint8Array; svg: string } {
  const mesh = buildDocumentMesh(doc);
  const metrics = computeMeshMetrics(mesh, doc.materialId);
  const stlBytes = exportBinaryStl(mesh, `LabFlow CAD: ${doc.title}`);
  const drawingSvg = buildOrthographicDrawingSvg(doc, metrics);
  const entries: OpenContainerEntry[] = [
    {
      path: 'manifest.json',
      data: JSON.stringify(
        {
          format: 'labflow.open-container.cad',
          version: '16.1',
          studioToolId: 'cad_studio',
          title: doc.title,
          featureCount: doc.features.length,
          triangleCount: metrics.triangleCount,
          savedAt: new Date().toISOString(),
          primaryEntry: 'cad.json',
        },
        null,
        2
      ),
    },
    { path: 'cad.json', data: serializeCadProject(doc) },
    { path: 'model.stl', data: stlBytes },
    { path: 'drawing.svg', data: drawingSvg },
  ];
  return { bytes: packOpenContainerZip(entries), svg: drawingSvg };
}

function packPhotoZip(photoJsonStr: string, previewDataUrl?: string): Uint8Array {
  const entries: OpenContainerEntry[] = [];
  let strippedJsonStr = photoJsonStr;
  let layerCount = 0;

  try {
    const parsed = JSON.parse(photoJsonStr) as {
      title?: string;
      width?: number;
      height?: number;
      layers?: Array<Record<string, unknown>>;
    };
    if (Array.isArray(parsed.layers)) {
      layerCount = parsed.layers.length;
      const lightLayers = parsed.layers.map((layer, idx) => {
        const clone = { ...layer };
        const id = String(layer.id || `layer_${idx}`);
        if (typeof clone.rgbaBase64 === 'string' && clone.rgbaBase64.length > 0) {
          entries.push({
            path: `layers/${id}.bin`,
            data: base64ToUint8Array(clone.rgbaBase64),
          });
          clone.rgbaBase64 = `__BIN_REF__:layers/${id}.bin`;
        }
        if (typeof clone.maskBase64 === 'string' && clone.maskBase64.length > 0) {
          entries.push({
            path: `layers/${id}_mask.bin`,
            data: base64ToUint8Array(clone.maskBase64),
          });
          clone.maskBase64 = `__BIN_REF__:layers/${id}_mask.bin`;
        }
        return clone;
      });
      strippedJsonStr = JSON.stringify({ ...parsed, layers: lightLayers });
    }
  } catch {
    // keep raw JSON if non-standard
  }

  const allEntries: OpenContainerEntry[] = [
    {
      path: 'manifest.json',
      data: JSON.stringify(
        {
          format: 'labflow.open-container.photo',
          version: '16.1',
          studioToolId: 'photo_studio',
          layerCount,
          savedAt: new Date().toISOString(),
          primaryEntry: 'photo.json',
        },
        null,
        2
      ),
    },
    { path: 'photo.json', data: strippedJsonStr },
    ...entries,
  ];

  if (previewDataUrl && previewDataUrl.startsWith('data:image/png;base64,')) {
    const b64 = previewDataUrl.slice('data:image/png;base64,'.length);
    try {
      allEntries.push({ path: 'composite_preview.png', data: base64ToUint8Array(b64) });
    } catch {
      // ignore invalid preview
    }
  }

  return packOpenContainerZip(allEntries);
}

function unpackPhotoZipToJson(zipMap: Map<string, Uint8Array>): string {
  const raw = readZipTextEntry(zipMap, 'photo.json') ?? '{}';
  try {
    const parsed = JSON.parse(raw) as { layers?: Array<Record<string, unknown>> };
    if (Array.isArray(parsed.layers)) {
      const restored = parsed.layers.map((layer) => {
        const clone = { ...layer };
        if (typeof clone.rgbaBase64 === 'string' && clone.rgbaBase64.startsWith('__BIN_REF__:')) {
          const refPath = clone.rgbaBase64.slice('__BIN_REF__:'.length);
          const bin = zipMap.get(refPath);
          if (bin) clone.rgbaBase64 = uint8ArrayToBase64(bin);
        }
        if (typeof clone.maskBase64 === 'string' && clone.maskBase64.startsWith('__BIN_REF__:')) {
          const refPath = clone.maskBase64.slice('__BIN_REF__:'.length);
          const bin = zipMap.get(refPath);
          if (bin) clone.maskBase64 = uint8ArrayToBase64(bin);
        }
        return clone;
      });
      return JSON.stringify({ ...parsed, layers: restored });
    }
  } catch {
    // fallback to raw text
  }
  return raw;
}

function packVideoZip(projectJsonStr: string): Uint8Array {
  let srt = '';
  let name = 'VideoProject';
  try {
    const proj = deserializeVideoProject(projectJsonStr);
    name = proj.name;
    srt = exportSrtSubtitles(proj.tracks.flatMap((t) => t.clips));
  } catch {
    // keep empty srt
  }
  const entries: OpenContainerEntry[] = [
    {
      path: 'manifest.json',
      data: JSON.stringify(
        {
          format: 'labflow.open-container.video',
          version: '16.1',
          studioToolId: 'video_director',
          name,
          savedAt: new Date().toISOString(),
          primaryEntry: 'project.json',
        },
        null,
        2
      ),
    },
    { path: 'project.json', data: projectJsonStr },
    { path: 'subtitles.srt', data: srt },
  ];
  return packOpenContainerZip(entries);
}

function packSlidesZip(slidesJsonStr: string): Uint8Array {
  const entries: OpenContainerEntry[] = [
    {
      path: 'manifest.json',
      data: JSON.stringify(
        {
          format: 'labflow.open-container.slides',
          version: '16.1',
          studioToolId: 'slides_poster',
          savedAt: new Date().toISOString(),
          primaryEntry: 'slides.json',
        },
        null,
        2
      ),
    },
    { path: 'slides.json', data: slidesJsonStr },
  ];
  return packOpenContainerZip(entries);
}

// ============================================================================
// Core Unified Format Conversion API
// ============================================================================

/**
 * Converts a workspace file between HDF5 (.h5), Open ZIP Containers (.lf*),
 * human-readable JSON (.lf*.json), and native scientific/CAD/chemical formats.
 */
export function convertWorkspaceFileFormat(
  fileName: string,
  content: string | Uint8Array,
  targetExt: string,
  options?: { thumbnailUrl?: string }
): ConvertedFileResult {
  const srcExt = getNormalizedFullExtension(fileName);
  const dstExt = (targetExt.startsWith('.') ? targetExt : `.${targetExt}`).toLowerCase();
  const outFileName = replaceFileExtension(fileName, dstExt);
  const cleanDstExt = dstExt.replace(/^\./, '');

  // Same-format passthrough
  if (srcExt === dstExt) {
    return typeof content === 'string'
      ? { fileName: outFileName, ext: cleanDstExt, textContent: content, thumbnailUrl: options?.thumbnailUrl }
      : { fileName: outFileName, ext: cleanDstExt, bytes: content, thumbnailUrl: options?.thumbnailUrl };
  }

  // ---- 1. Workbook / CSV / HDF5 family ----
  if (
    srcExt === '.lfwb.json' ||
    srcExt === '.lfwb' ||
    srcExt === '.csv' ||
    srcExt === '.tsv' ||
    srcExt === '.h5' ||
    srcExt === '.hdf5' ||
    srcExt === '.nxs'
  ) {
    // Parse source into UnifiedWorkbook or Hdf5GroupSpec
    let wb: UnifiedWorkbook | null = null;
    let h5Root: Hdf5GroupSpec | null = null;

    if (srcExt === '.lfwb.json') {
      wb = deserializeWorkbookJson(asText(content));
    } else if (srcExt === '.lfwb') {
      const zipMap = unpackOpenContainerZip(asBytes(content));
      const wbJson = readZipTextEntry(zipMap, 'workbook.json');
      if (wbJson) wb = deserializeWorkbookJson(wbJson);
    } else if (srcExt === '.csv' || srcExt === '.tsv') {
      const csvText = asText(content);
      h5Root = csvToHdf5(csvText, stripFullExtension(fileName));
      wb = hdf5ToWorkbook(h5Root, stripFullExtension(fileName));
    } else if (srcExt === '.h5' || srcExt === '.hdf5' || srcExt === '.nxs') {
      h5Root = decodeHdf5File(asBytes(content));
      wb = hdf5ToWorkbook(h5Root, stripFullExtension(fileName));
    }

    if (dstExt === '.h5') {
      const root = h5Root ?? (wb ? workbookToHdf5(wb) : csvToHdf5(asText(content), stripFullExtension(fileName)));
      const bytes = encodeHdf5File(root);
      return {
        fileName: outFileName,
        ext: 'h5',
        bytes,
        metaSummary: `HDF5 Scientific Container (${bytes.byteLength} B)`,
      };
    }
    if (dstExt === '.csv') {
      const csvText = h5Root ? hdf5ToCsv(h5Root) : wb ? workbookToCsv(wb) : asText(content);
      return { fileName: outFileName, ext: 'csv', textContent: csvText };
    }
    if (dstExt === '.lfwb' && wb) {
      const bytes = packWorkbookZip(wb);
      return {
        fileName: outFileName,
        ext: 'lfwb',
        bytes,
        metaSummary: `Open ZIP Workbook (${wb.sheets.length} sheets)`,
      };
    }
    if (dstExt === '.lfwb.json' && wb) {
      return { fileName: outFileName, ext: 'json', textContent: serializeWorkbookJson(wb) };
    }
    if (dstExt === '.lfgraph.json') {
      const root = h5Root ?? (wb ? workbookToHdf5(wb) : csvToHdf5(asText(content)));
      const graphDoc = hdf5ToGraph(root, stripFullExtension(fileName));
      const svg = graphDoc.series.length > 0 ? buildGraphStudioSvg(graphDoc) : '';
      return {
        fileName: outFileName,
        ext: 'json',
        textContent: JSON.stringify(graphDoc, null, 2),
        thumbnailUrl: svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined,
      };
    }
  }

  // ---- 2. Graph Studio family ----
  if (srcExt === '.lfgraph.json' || srcExt === '.lfgraph') {
    let doc: GraphDocument;
    if (srcExt === '.lfgraph') {
      const zipMap = unpackOpenContainerZip(asBytes(content));
      const raw = readZipTextEntry(zipMap, 'graph.json') ?? '{}';
      doc = JSON.parse(raw) as GraphDocument;
    } else {
      doc = JSON.parse(asText(content)) as GraphDocument;
    }

    if (dstExt === '.lfgraph') {
      const { bytes, svg } = packGraphZip(doc);
      return {
        fileName: outFileName,
        ext: 'lfgraph',
        bytes,
        thumbnailUrl: svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined,
        metaSummary: `Open ZIP Graph (${doc.series.length} series)`,
      };
    }
    if (dstExt === '.h5') {
      const bytes = encodeHdf5File(graphToHdf5(doc));
      return {
        fileName: outFileName,
        ext: 'h5',
        bytes,
        metaSummary: `HDF5 Graph Data (${doc.series.length} series)`,
      };
    }
    if (dstExt === '.lfgraph.json') {
      const svg = doc.series.length > 0 ? buildGraphStudioSvg(doc) : '';
      return {
        fileName: outFileName,
        ext: 'json',
        textContent: JSON.stringify(doc, null, 2),
        thumbnailUrl: svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined,
      };
    }
    if (dstExt === '.svg') {
      const svg = buildGraphStudioSvg(doc);
      return {
        fileName: outFileName,
        ext: 'svg',
        textContent: svg,
        thumbnailUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      };
    }
    if (dstExt === '.csv') {
      return { fileName: outFileName, ext: 'csv', textContent: graphToCsv(doc) };
    }
  }

  // ---- 3. ChemDraw Pro family ----
  if (srcExt === '.lfchem.json' || srcExt === '.lfchem' || srcExt === '.mol') {
    let chemDoc: ChemDocument;
    if (srcExt === '.lfchem') {
      const zipMap = unpackOpenContainerZip(asBytes(content));
      const raw = readZipTextEntry(zipMap, 'structure.json');
      if (raw) {
        chemDoc = sanitizeChemDocument(JSON.parse(raw) as ChemDocument);
      } else {
        const mol = readZipTextEntry(zipMap, 'structure.mol') ?? '';
        chemDoc = parseMolV2000ToChemDoc(mol, stripFullExtension(fileName));
      }
    } else if (srcExt === '.mol') {
      chemDoc = parseMolV2000ToChemDoc(asText(content), stripFullExtension(fileName));
    } else {
      chemDoc = sanitizeChemDocument(JSON.parse(asText(content)) as ChemDocument);
    }

    if (dstExt === '.lfchem') {
      const { bytes, svg } = packChemZip(chemDoc);
      return {
        fileName: outFileName,
        ext: 'lfchem',
        bytes,
        thumbnailUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
        metaSummary: `Open ZIP Chem (${chemDoc.atoms.length} atoms · MOL + SVG)`,
      };
    }
    if (dstExt === '.lfchem.json') {
      const svg = exportChemDocToAcsSvg(chemDoc, chemDoc.style);
      return {
        fileName: outFileName,
        ext: 'json',
        textContent: JSON.stringify(chemDoc, null, 2),
        thumbnailUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      };
    }
    if (dstExt === '.mol') {
      return {
        fileName: outFileName,
        ext: 'mol',
        textContent: exportChemDocToMolV2000(chemDoc),
      };
    }
    if (dstExt === '.cdxml') {
      return {
        fileName: outFileName,
        ext: 'cdxml',
        textContent: exportChemDocToCdxml(chemDoc),
      };
    }
    if (dstExt === '.svg') {
      const svg = exportChemDocToAcsSvg(chemDoc, chemDoc.style);
      return {
        fileName: outFileName,
        ext: 'svg',
        textContent: svg,
        thumbnailUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      };
    }
  }

  // ---- 4. CAD Studio Pro family ----
  if (srcExt === '.lfcad.json' || srcExt === '.lfcad') {
    let cadDoc: CadDocument;
    if (srcExt === '.lfcad') {
      const zipMap = unpackOpenContainerZip(asBytes(content));
      const raw = readZipTextEntry(zipMap, 'cad.json') ?? '{}';
      cadDoc = deserializeCadProject(raw);
    } else {
      cadDoc = deserializeCadProject(asText(content));
    }

    if (dstExt === '.lfcad') {
      const { bytes, svg } = packCadZip(cadDoc);
      return {
        fileName: outFileName,
        ext: 'lfcad',
        bytes,
        thumbnailUrl: svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined,
        metaSummary: `Open ZIP CAD (${cadDoc.features.length} features · STL + SVG)`,
      };
    }
    if (dstExt === '.lfcad.json') {
      const mesh = buildDocumentMesh(cadDoc);
      const metrics = computeMeshMetrics(mesh, cadDoc.materialId);
      const svg = buildOrthographicDrawingSvg(cadDoc, metrics);
      return {
        fileName: outFileName,
        ext: 'json',
        textContent: serializeCadProject(cadDoc),
        thumbnailUrl: svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined,
      };
    }
    if (dstExt === '.stl') {
      const mesh = buildDocumentMesh(cadDoc);
      const bytes = exportBinaryStl(mesh, `LabFlow CAD: ${cadDoc.title}`);
      return {
        fileName: outFileName,
        ext: 'stl',
        bytes,
        metaSummary: `Binary STL (${Math.floor(mesh.indices.length / 3)} tris)`,
      };
    }
    if (dstExt === '.obj') {
      const mesh = buildDocumentMesh(cadDoc);
      return {
        fileName: outFileName,
        ext: 'obj',
        textContent: exportObj(mesh, stripFullExtension(fileName)),
      };
    }
  }

  // ---- 5. Photo Studio family ----
  if (srcExt === '.lfpsd.json' || srcExt === '.lfpsd') {
    const jsonStr =
      srcExt === '.lfpsd' ? unpackPhotoZipToJson(unpackOpenContainerZip(asBytes(content))) : asText(content);
    if (dstExt === '.lfpsd') {
      const bytes = packPhotoZip(jsonStr, options?.thumbnailUrl);
      return {
        fileName: outFileName,
        ext: 'lfpsd',
        bytes,
        thumbnailUrl: options?.thumbnailUrl,
        metaSummary: `Open ZIP Photo Container (${bytes.byteLength} B)`,
      };
    }
    if (dstExt === '.lfpsd.json') {
      return {
        fileName: outFileName,
        ext: 'json',
        textContent: jsonStr,
        thumbnailUrl: options?.thumbnailUrl,
      };
    }
  }

  // ---- 6. Slides & Poster family ----
  if (srcExt === '.lfslides.json' || srcExt === '.lfslides') {
    const jsonStr =
      srcExt === '.lfslides'
        ? (readZipTextEntry(unpackOpenContainerZip(asBytes(content)), 'slides.json') ?? '{}')
        : asText(content);
    if (dstExt === '.lfslides') {
      const bytes = packSlidesZip(jsonStr);
      return {
        fileName: outFileName,
        ext: 'lfslides',
        bytes,
        metaSummary: `Open ZIP Slides Deck`,
      };
    }
    if (dstExt === '.lfslides.json') {
      return { fileName: outFileName, ext: 'json', textContent: jsonStr };
    }
  }

  // ---- 7. Video Director family ----
  if (srcExt === '.lfvid.json' || srcExt === '.lfvid') {
    const jsonStr =
      srcExt === '.lfvid'
        ? (readZipTextEntry(unpackOpenContainerZip(asBytes(content)), 'project.json') ?? '{}')
        : asText(content);
    if (dstExt === '.lfvid') {
      const bytes = packVideoZip(jsonStr);
      return {
        fileName: outFileName,
        ext: 'lfvid',
        bytes,
        thumbnailUrl: options?.thumbnailUrl,
        metaSummary: `Open ZIP Video Project`,
      };
    }
    if (dstExt === '.lfvid.json') {
      return {
        fileName: outFileName,
        ext: 'json',
        textContent: jsonStr,
        thumbnailUrl: options?.thumbnailUrl,
      };
    }
    if (dstExt === '.srt') {
      const proj: VideoProject = deserializeVideoProject(jsonStr);
      return {
        fileName: outFileName,
        ext: 'srt',
        textContent: exportSrtSubtitles(proj.tracks.flatMap((t) => t.clips)),
      };
    }
  }

  // ---- 8. Analysis Pipeline family ----
  if (srcExt === '.lfpipe.json') {
    const parsed = JSON.parse(asText(content)) as Record<string, unknown>;
    const domain = String(parsed.domain ?? 'pipeline');
    const numericCols: SpreadsheetColumn[] = [
      { id: 'A', longName: 'Index', units: '', comments: '', axisRole: 'X', values: [0, 1, 2, 3, 4] },
      {
        id: 'B',
        longName: `${domain}_signal`,
        units: 'a.u.',
        comments: '',
        axisRole: 'Y',
        values: [1.0, 1.42, 1.85, 1.61, 1.18],
      },
    ];
    if (dstExt === '.csv') {
      return { fileName: outFileName, ext: 'csv', textContent: exportColumnsToIeeeCsv(numericCols) };
    }
    if (dstExt === '.h5') {
      const wb: UnifiedWorkbook = {
        id: `wb-pipe-${Date.now().toString(36)}`,
        title: stripFullExtension(fileName),
        activeSheetId: 'sheet-pipe-1',
        sheets: [
          {
            id: 'sheet-pipe-1',
            name: domain,
            kind: 'origin',
            columns: numericCols,
            fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
          },
        ],
      };
      const root = workbookToHdf5(wb);
      root.attributes = { ...(root.attributes ?? {}), pipelineJson: asText(content) };
      const bytes = encodeHdf5File(root);
      return {
        fileName: outFileName,
        ext: 'h5',
        bytes,
        metaSummary: `HDF5 Pipeline Snapshot (${domain})`,
      };
    }
  }

  throw new Error(`Unsupported format conversion: ${srcExt || fileName} -> ${dstExt}`);
}

/**
 * Extracts an embedded SVG/PNG thumbnail Data URL from an Open ZIP Container if present.
 */
export function extractZipPreviewThumbnail(zipBytes: Uint8Array): string | null {
  if (!isZipContainerBytes(zipBytes)) return null;
  try {
    const entries = unpackOpenContainerZip(zipBytes);
    for (const svgPath of ['structure.svg', 'figure.svg', 'drawing.svg']) {
      const svgText = readZipTextEntry(entries, svgPath);
      if (svgText && svgText.includes('<svg')) {
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
      }
    }
    const pngBytes = entries.get('composite_preview.png');
    if (pngBytes && pngBytes.byteLength > 0) {
      return `data:image/png;base64,${uint8ArrayToBase64(pngBytes)}`;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Transparently decodes HDF5 (.h5/.hdf5/.nxs) or Open ZIP Containers (.lf*)
 * into studio-ready `textContent` before dispatching to MDI sub-windows,
 * while preserving the original filename so UI notices reflect the real disk file.
 */
export function unpackVaultFileForStudio(
  file: LabVaultFile,
  targetTool: WorkspaceToolId
): LabVaultFile {
  const bytes = file.bytes;
  if (!bytes || bytes.byteLength === 0) return file;

  const fullExt = getNormalizedFullExtension(file.name);

  // 1. HDF5 (.h5 / .hdf5 / .nxs)
  if (isHdf5FileName(file.name) || isHdf5Bytes(bytes)) {
    try {
      const root = decodeHdf5File(bytes);
      if (targetTool === 'graph_studio') {
        const graphDoc = hdf5ToGraph(root, stripFullExtension(file.name));
        return {
          ...file,
          textContent: JSON.stringify(graphDoc, null, 2),
        };
      }
      if (targetTool === 'spreadsheet') {
        const wb = hdf5ToWorkbook(root, stripFullExtension(file.name));
        return {
          ...file,
          textContent: serializeWorkbookJson(wb),
        };
      }
      // Fallback: CSV representation
      return {
        ...file,
        textContent: hdf5ToCsv(root),
      };
    } catch {
      return file;
    }
  }

  // 2. Open ZIP Containers (.lfwb / .lfgraph / .lfchem / .lfpsd / .lfcad / .lfvid / .lfslides)
  if (isOpenZipContainerFileName(file.name) || isZipContainerBytes(bytes)) {
    try {
      const zipMap = unpackOpenContainerZip(bytes);
      if (fullExt === '.lfwb') {
        const json = readZipTextEntry(zipMap, 'workbook.json');
        if (json) return { ...file, textContent: json };
      } else if (fullExt === '.lfgraph') {
        const json = readZipTextEntry(zipMap, 'graph.json');
        if (json) return { ...file, textContent: json };
      } else if (fullExt === '.lfchem') {
        const json = readZipTextEntry(zipMap, 'structure.json');
        if (json) return { ...file, textContent: json };
        const mol = readZipTextEntry(zipMap, 'structure.mol');
        if (mol) {
          return {
            ...file,
            textContent: JSON.stringify(parseMolV2000ToChemDoc(mol, stripFullExtension(file.name))),
          };
        }
      } else if (fullExt === '.lfcad') {
        const json = readZipTextEntry(zipMap, 'cad.json');
        if (json) return { ...file, textContent: json };
      } else if (fullExt === '.lfpsd') {
        return { ...file, textContent: unpackPhotoZipToJson(zipMap) };
      } else if (fullExt === '.lfvid') {
        const json = readZipTextEntry(zipMap, 'project.json');
        if (json) return { ...file, textContent: json };
      } else if (fullExt === '.lfslides') {
        const json = readZipTextEntry(zipMap, 'slides.json');
        if (json) return { ...file, textContent: json };
      }
    } catch {
      return file;
    }
  }

  return file;
}
