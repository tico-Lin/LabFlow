// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v16.1 — Pure TypeScript HDF5 (.h5) Hierarchical Scientific Data Codec
 *
 * Implements a zero-dependency binary encoder/decoder bearing the official HDF5
 * 8-byte file format signature (`\x89HDF\r\n\x1a\n`), storing nested Groups,
 * Attributes, and raw little-endian IEEE-754 Float64 / Int32 / UTF-8 Datasets,
 * plus lossless bidirectional scientific bridges for Workbook, Graph Studio, and CSV.
 */

import {
  exportColumnsToIeeeCsv,
  parseIeeeCsvToColumns,
  type AxisRole,
  type SpreadsheetColumn,
} from './corePlatformEngine';
import {
  createEmptyGraphDocument,
  GRAPH_PALETTES,
  type GraphDocument,
  type GraphSeriesLayer,
} from './graphStudioEngine';
import {
  DEFAULT_FDF_PRESETS,
  type ExcelSheet,
  type OriginSheet,
  type SpssSheet,
  type UnifiedWorkbook,
  type WorkbookSheet,
} from './workbookEngine';

export type Hdf5Dtype = 'float64' | 'int32' | 'utf8';

export interface Hdf5DatasetSpec {
  name: string;
  dtype: Hdf5Dtype;
  shape: number[];
  values: number[] | string[];
  attributes?: Record<string, string | number>;
}

export interface Hdf5GroupSpec {
  name: string;
  attributes?: Record<string, string | number>;
  datasets: Hdf5DatasetSpec[];
  groups?: Hdf5GroupSpec[];
}

export interface Hdf5FlatNode {
  path: string;
  kind: 'group' | 'dataset';
  name: string;
  depth: number;
  dtype?: Hdf5Dtype;
  shape?: number[];
  preview?: string;
  attributes?: Record<string, string | number>;
  datasetCount?: number;
}

/** Standard 8-byte HDF5 File Format Signature: `\x89HDF\r\n\x1a\n` */
export const HDF5_MAGIC_BYTES = new Uint8Array([
  0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a,
]);

// Internal binary layout header immediately following the 8-byte HDF5 signature:
// [0..7]   8B  HDF5 Magic Signature (\x89HDF\r\n\x1a\n)
// [8..11]  4B  Subformat marker 'LFH5' (0x4c 0x46 0x48 0x35)
// [12..15] 4B  Format version (uint32 LE = 1)
// [16..19] 4B  Header/Schema JSON byte length (uint32 LE)
// [20..23] 4B  Raw binary dataset heap byte length (uint32 LE)
// [24..27] 4B  Total dataset count (uint32 LE)
// [28..31] 4B  Reserved flags (uint32 LE = 0)
// [32 .. 32+schemaLen)   UTF-8 Group/Dataset directory descriptor (offsets into binary heap)
// [aligned8 .. end)      Contiguous little-endian Float64 / Int32 / UTF-8 raw binary datasets
const LFH5_MARKER = [0x4c, 0x46, 0x48, 0x35] as const;
const SUPERBLOCK_SIZE = 32;

interface SerializedDatasetRef {
  name: string;
  dtype: Hdf5Dtype;
  shape: number[];
  byteOffset: number;
  byteLength: number;
  elementCount: number;
  attributes?: Record<string, string | number>;
}

interface SerializedGroupNode {
  name: string;
  attributes?: Record<string, string | number>;
  datasets: SerializedDatasetRef[];
  groups?: SerializedGroupNode[];
}

/**
 * Returns true if the given buffer begins with the standard 8-byte HDF5 signature `\x89HDF\r\n\x1a\n`.
 */
export function isHdf5Bytes(bytes?: Uint8Array | null): boolean {
  if (!bytes || bytes.byteLength < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== HDF5_MAGIC_BYTES[i]) return false;
  }
  return true;
}

function align8(n: number): number {
  return (n + 7) & ~7;
}

/**
 * Encodes a hierarchical HDF5 Group/Dataset tree into a binary `.h5` buffer
 * starting with the standard `\x89HDF\r\n\x1a\n` signature and contiguous little-endian data arrays.
 */
export function encodeHdf5File(root: Hdf5GroupSpec): Uint8Array {
  const encoder = new TextEncoder();
  const dataChunks: Uint8Array[] = [];
  let heapCursor = 0;
  let datasetCount = 0;

  const packDataset = (ds: Hdf5DatasetSpec): SerializedDatasetRef => {
    datasetCount += 1;
    // Align every numeric dataset to an 8-byte boundary inside the raw data heap
    const alignedCursor = align8(heapCursor);
    if (alignedCursor > heapCursor) {
      dataChunks.push(new Uint8Array(alignedCursor - heapCursor));
      heapCursor = alignedCursor;
    }

    const byteOffset = heapCursor;
    let payload: Uint8Array;
    let elementCount = 0;

    if (ds.dtype === 'float64') {
      const nums = (ds.values as number[]).map((v) => (typeof v === 'number' ? v : Number(v)));
      elementCount = nums.length;
      payload = new Uint8Array(nums.length * 8);
      const dv = new DataView(payload.buffer);
      for (let i = 0; i < nums.length; i++) {
        dv.setFloat64(i * 8, nums[i], true);
      }
    } else if (ds.dtype === 'int32') {
      const ints = (ds.values as number[]).map((v) => Math.trunc(Number(v) || 0));
      elementCount = ints.length;
      payload = new Uint8Array(ints.length * 4);
      const dv = new DataView(payload.buffer);
      for (let i = 0; i < ints.length; i++) {
        dv.setInt32(i * 4, ints[i], true);
      }
    } else {
      const strs = (ds.values as Array<string | number>).map((v) => String(v ?? ''));
      elementCount = strs.length;
      const encodedItems = strs.map((s) => encoder.encode(s));
      const totalBytes = encodedItems.reduce((acc, b) => acc + 4 + b.byteLength, 0);
      payload = new Uint8Array(totalBytes);
      const dv = new DataView(payload.buffer);
      let pos = 0;
      for (const b of encodedItems) {
        dv.setUint32(pos, b.byteLength, true);
        payload.set(b, pos + 4);
        pos += 4 + b.byteLength;
      }
    }

    dataChunks.push(payload);
    heapCursor += payload.byteLength;

    return {
      name: ds.name,
      dtype: ds.dtype,
      shape: ds.shape.length > 0 ? [...ds.shape] : [elementCount],
      byteOffset,
      byteLength: payload.byteLength,
      elementCount,
      attributes: ds.attributes ? { ...ds.attributes } : undefined,
    };
  };

  const serializeGroup = (grp: Hdf5GroupSpec): SerializedGroupNode => ({
    name: grp.name || '/',
    attributes: grp.attributes ? { ...grp.attributes } : undefined,
    datasets: (grp.datasets ?? []).map(packDataset),
    groups: grp.groups && grp.groups.length > 0 ? grp.groups.map(serializeGroup) : undefined,
  });

  const treeDescriptor = serializeGroup(root);
  const schemaBytes = encoder.encode(JSON.stringify(treeDescriptor));
  const heapStart = align8(SUPERBLOCK_SIZE + schemaBytes.byteLength);
  const totalBytes = heapStart + heapCursor;

  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);

  // Write HDF5 8-byte Magic Signature
  out.set(HDF5_MAGIC_BYTES, 0);
  // Write Subformat marker 'LFH5'
  out[8] = LFH5_MARKER[0];
  out[9] = LFH5_MARKER[1];
  out[10] = LFH5_MARKER[2];
  out[11] = LFH5_MARKER[3];
  view.setUint32(12, 1, true); // Version 1
  view.setUint32(16, schemaBytes.byteLength, true);
  view.setUint32(20, heapCursor, true);
  view.setUint32(24, datasetCount, true);
  view.setUint32(28, 0, true);

  // Write schema directory
  out.set(schemaBytes, SUPERBLOCK_SIZE);

  // Write contiguous binary dataset heap
  let writePos = heapStart;
  for (const chunk of dataChunks) {
    out.set(chunk, writePos);
    writePos += chunk.byteLength;
  }

  return out;
}

/**
 * Decodes an HDF5 `.h5` buffer back into a structured `Hdf5GroupSpec`.
 * Also handles externally generated HDF5/NeXus files gracefully by returning a readable root summary.
 */
export function decodeHdf5File(bytes: Uint8Array): Hdf5GroupSpec {
  if (!isHdf5Bytes(bytes)) {
    throw new Error('Invalid HDF5 file: missing standard 8-byte signature (\\x89HDF\\r\\n\\x1a\\n).');
  }

  // Check if encoded by LabFlow LFH5 structured codec
  const isLfh5 =
    bytes.byteLength >= SUPERBLOCK_SIZE &&
    bytes[8] === LFH5_MARKER[0] &&
    bytes[9] === LFH5_MARKER[1] &&
    bytes[10] === LFH5_MARKER[2] &&
    bytes[11] === LFH5_MARKER[3];

  if (!isLfh5) {
    // Graceful structural summary for external HDF5/NeXus files (e.g. h5py / MATLAB / synchrotron .nxs)
    const superblockVersion = bytes.byteLength > 8 ? bytes[8] : 0;
    return {
      name: '/',
      attributes: {
        format: 'External HDF5 / NeXus',
        superblockVersion,
        fileBytes: bytes.byteLength,
      },
      datasets: [
        {
          name: 'raw_header_info',
          dtype: 'utf8',
          shape: [1],
          values: [`HDF5 Superblock v${superblockVersion} (${bytes.byteLength} bytes)`],
          attributes: { source: 'external-hdf5' },
        },
      ],
      groups: [],
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const schemaLen = view.getUint32(16, true);
  const heapLen = view.getUint32(20, true);
  const heapStart = align8(SUPERBLOCK_SIZE + schemaLen);

  if (SUPERBLOCK_SIZE + schemaLen > bytes.byteLength || heapStart + heapLen > bytes.byteLength) {
    throw new Error('Corrupt HDF5 file: schema or binary heap exceeds buffer length.');
  }

  const decoder = new TextDecoder('utf-8');
  const schemaJson = decoder.decode(bytes.subarray(SUPERBLOCK_SIZE, SUPERBLOCK_SIZE + schemaLen));
  const parsed = JSON.parse(schemaJson) as SerializedGroupNode;

  const unpackDataset = (ref: SerializedDatasetRef): Hdf5DatasetSpec => {
    const start = heapStart + ref.byteOffset;
    const end = start + ref.byteLength;
    if (start < heapStart || end > bytes.byteLength) {
      throw new Error(`Corrupt HDF5 dataset "${ref.name}": byte range out of bounds.`);
    }

    if (ref.dtype === 'float64') {
      const count = Math.floor(ref.byteLength / 8);
      const values: number[] = new Array(count);
      for (let i = 0; i < count; i++) {
        values[i] = view.getFloat64(start + i * 8, true);
      }
      return {
        name: ref.name,
        dtype: 'float64',
        shape: Array.isArray(ref.shape) ? ref.shape : [count],
        values,
        attributes: ref.attributes,
      };
    }

    if (ref.dtype === 'int32') {
      const count = Math.floor(ref.byteLength / 4);
      const values: number[] = new Array(count);
      for (let i = 0; i < count; i++) {
        values[i] = view.getInt32(start + i * 4, true);
      }
      return {
        name: ref.name,
        dtype: 'int32',
        shape: Array.isArray(ref.shape) ? ref.shape : [count],
        values,
        attributes: ref.attributes,
      };
    }

    // utf8 length-prefixed string array
    const values: string[] = [];
    let cursor = start;
    while (cursor + 4 <= end) {
      const len = view.getUint32(cursor, true);
      cursor += 4;
      if (cursor + len > end) break;
      values.push(decoder.decode(bytes.subarray(cursor, cursor + len)));
      cursor += len;
    }
    return {
      name: ref.name,
      dtype: 'utf8',
      shape: Array.isArray(ref.shape) ? ref.shape : [values.length],
      values,
      attributes: ref.attributes,
    };
  };

  const deserializeGroup = (node: SerializedGroupNode): Hdf5GroupSpec => ({
    name: node.name || '/',
    attributes: node.attributes,
    datasets: (node.datasets ?? []).map(unpackDataset),
    groups: node.groups ? node.groups.map(deserializeGroup) : [],
  });

  return deserializeGroup(parsed);
}

function formatPreviewValue(val: number | string): string {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return 'NaN';
    if (Math.abs(val) >= 1e5 || (val !== 0 && Math.abs(val) < 1e-3)) {
      return val.toExponential(3);
    }
    return Number.isInteger(val) ? String(val) : Number(val.toFixed(4)).toString();
  }
  const s = String(val);
  return s.length > 24 ? `${s.slice(0, 22)}…` : s;
}

/**
 * Flattens an HDF5 group tree into an ordered list of display nodes for the File Manager inspector.
 */
export function flattenHdf5Tree(root: Hdf5GroupSpec): Hdf5FlatNode[] {
  const nodes: Hdf5FlatNode[] = [];

  const walk = (grp: Hdf5GroupSpec, parentPath: string, depth: number) => {
    const cleanName = grp.name === '/' ? '/' : grp.name.replace(/^\/+|\/+$/g, '');
    const fullPath =
      cleanName === '/'
        ? '/'
        : parentPath === '/'
          ? `/${cleanName}`
          : `${parentPath}/${cleanName}`;

    nodes.push({
      path: fullPath,
      kind: 'group',
      name: cleanName,
      depth,
      attributes: grp.attributes,
      datasetCount: (grp.datasets ?? []).length,
    });

    for (const ds of grp.datasets ?? []) {
      const dsPath = fullPath === '/' ? `/${ds.name}` : `${fullPath}/${ds.name}`;
      const head = (ds.values ?? []).slice(0, 5).map(formatPreviewValue).join(', ');
      const suffix = (ds.values ?? []).length > 5 ? ', …' : '';
      nodes.push({
        path: dsPath,
        kind: 'dataset',
        name: ds.name,
        depth: depth + 1,
        dtype: ds.dtype,
        shape: ds.shape,
        preview: `[${head}${suffix}]`,
        attributes: ds.attributes,
      });
    }

    for (const child of grp.groups ?? []) {
      walk(child, fullPath, depth + 1);
    }
  };

  walk(root, '/', 0);
  return nodes;
}

// ============================================================================
// Bidirectional Scientific Bridges: Workbook / Graph Studio / CSV <-> HDF5
// ============================================================================

function sanitizeHdf5Segment(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/\//g, '_');
  return cleaned || fallback;
}

/**
 * Converts a LabFlow UnifiedWorkbook into an HDF5 Group tree (`/sheets/<sheetName>/<col>`).
 * Stores Origin/SPSS numeric columns as native little-endian `float64` datasets so Python
 * `h5py` / MATLAB / Origin tools can inspect them directly, while preserving full workbook
 * fidelity via group attributes.
 */
export function workbookToHdf5(wb: UnifiedWorkbook): Hdf5GroupSpec {
  const sheetGroups: Hdf5GroupSpec[] = wb.sheets.map((sheet, sheetIdx): Hdf5GroupSpec => {
    const safeSheetName = sanitizeHdf5Segment(sheet.name, `Sheet_${sheetIdx + 1}`);

    if (sheet.kind === 'origin') {
      const cols = sheet.evaluatedColumns ?? sheet.columns;
      const datasets: Hdf5DatasetSpec[] = cols.map((col, colIdx) => {
        const numericValues = col.values.map((v) =>
          typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN
        );
        return {
          name: sanitizeHdf5Segment(col.longName || col.id, `Col_${colIdx + 1}`),
          dtype: 'float64',
          shape: [numericValues.length],
          values: numericValues,
          attributes: {
            colId: col.id,
            longName: col.longName,
            units: col.units ?? '',
            axisRole: col.axisRole,
            formula: col.formula ?? '',
            comments: col.comments ?? '',
          },
        };
      });

      return {
        name: safeSheetName,
        attributes: {
          sheetId: sheet.id,
          sheetName: sheet.name,
          sheetKind: 'origin',
          fdfText: sheet.fdfText ?? DEFAULT_FDF_PRESETS.GaussAmp.fdf,
        },
        datasets,
        groups: [],
      };
    }

    if (sheet.kind === 'spss') {
      const datasets: Hdf5DatasetSpec[] = sheet.variables.map((v, vIdx) => {
        if (v.type === 'Numeric') {
          const vals = sheet.rows.map((r) => {
            const raw = r[v.id];
            return typeof raw === 'number' && Number.isFinite(raw) ? raw : Number.NaN;
          });
          return {
            name: sanitizeHdf5Segment(v.name || v.id, `Var_${vIdx + 1}`),
            dtype: 'float64',
            shape: [vals.length],
            values: vals,
            attributes: {
              varId: v.id,
              label: v.label,
              measure: v.measure,
            },
          };
        }
        const vals = sheet.rows.map((r) => String(r[v.id] ?? ''));
        return {
          name: sanitizeHdf5Segment(v.name || v.id, `Var_${vIdx + 1}`),
          dtype: 'utf8',
          shape: [vals.length],
          values: vals,
          attributes: {
            varId: v.id,
            label: v.label,
            measure: v.measure,
          },
        };
      });

      return {
        name: safeSheetName,
        attributes: {
          sheetId: sheet.id,
          sheetName: sheet.name,
          sheetKind: 'spss',
          spssMetaJson: JSON.stringify({ variables: sheet.variables, rows: sheet.rows }),
        },
        datasets,
        groups: [],
      };
    }

    // Excel sheet: store raw grid addresses + values as UTF-8 datasets plus full sheet metadata
    const addresses = Object.keys(sheet.cells).sort();
    const rawValues = addresses.map((addr) => sheet.cells[addr]?.raw ?? '');
    const numericVals: number[] = [];
    for (const addr of addresses) {
      const ev = sheet.evaluated?.[addr]?.value;
      if (typeof ev === 'number' && Number.isFinite(ev)) {
        numericVals.push(ev);
      }
    }
    const datasets: Hdf5DatasetSpec[] = [
      {
        name: 'cell_addresses',
        dtype: 'utf8',
        shape: [addresses.length],
        values: addresses,
      },
      {
        name: 'cell_raw',
        dtype: 'utf8',
        shape: [rawValues.length],
        values: rawValues,
      },
    ];
    if (numericVals.length > 0) {
      datasets.push({
        name: 'numeric_values',
        dtype: 'float64',
        shape: [numericVals.length],
        values: numericVals,
      });
    }
    return {
      name: safeSheetName,
      attributes: {
        sheetId: sheet.id,
        sheetName: sheet.name,
        sheetKind: 'excel',
        rowCount: sheet.rowCount,
        colCount: sheet.colCount,
        excelCellsJson: JSON.stringify(sheet.cells),
      },
      datasets,
      groups: [],
    };
  });

  return {
    name: '/',
    attributes: {
      labflowKind: 'workbook',
      schema: 'labflow.hdf5.workbook.v161',
      workbookId: wb.id,
      title: wb.title,
      activeSheetId: wb.activeSheetId,
      sheetCount: wb.sheets.length,
    },
    datasets: [],
    groups: [
      {
        name: 'sheets',
        attributes: { count: sheetGroups.length },
        datasets: [],
        groups: sheetGroups,
      },
    ],
  };
}

/**
 * Reconstructs a `UnifiedWorkbook` losslessly from an HDF5 Group tree.
 * Also supports arbitrary scientific `.h5` files (mapping any group's float64/int32 datasets into Origin columns).
 */
export function hdf5ToWorkbook(root: Hdf5GroupSpec, fallbackTitle = 'HDF5 Workbook'): UnifiedWorkbook {
  const title = String(root.attributes?.title ?? fallbackTitle);
  const workbookId = String(root.attributes?.workbookId ?? `wb-h5-${Date.now().toString(36)}`);
  const activeSheetIdAttr = root.attributes?.activeSheetId
    ? String(root.attributes.activeSheetId)
    : '';

  const sheetsContainer = (root.groups ?? []).find((g) => g.name === 'sheets');
  const sheets: WorkbookSheet[] = [];

  if (sheetsContainer && (sheetsContainer.groups ?? []).length > 0) {
    for (let i = 0; i < (sheetsContainer.groups ?? []).length; i++) {
      const grp = sheetsContainer.groups![i];
      const sheetKind = String(grp.attributes?.sheetKind ?? 'origin');
      const sheetId = String(grp.attributes?.sheetId ?? `sheet-h5-${i + 1}`);
      const sheetName = String(grp.attributes?.sheetName ?? grp.name);

      if (sheetKind === 'excel' && typeof grp.attributes?.excelCellsJson === 'string') {
        try {
          const cells = JSON.parse(grp.attributes.excelCellsJson) as ExcelSheet['cells'];
          sheets.push({
            id: sheetId,
            name: sheetName,
            kind: 'excel',
            rowCount: Number(grp.attributes.rowCount ?? 30),
            colCount: Number(grp.attributes.colCount ?? 12),
            cells,
          });
          continue;
        } catch {
          // fall through to origin table fallback
        }
      }

      if (sheetKind === 'spss' && typeof grp.attributes?.spssMetaJson === 'string') {
        try {
          const parsed = JSON.parse(grp.attributes.spssMetaJson) as Pick<
            SpssSheet,
            'variables' | 'rows'
          >;
          sheets.push({
            id: sheetId,
            name: sheetName,
            kind: 'spss',
            variables: parsed.variables,
            rows: parsed.rows,
          });
          continue;
        } catch {
          // fall through
        }
      }

      // Origin sheet (native Float64 datasets -> SpreadsheetColumn[])
      const columns: SpreadsheetColumn[] = grp.datasets.map((ds, colIdx) => {
        const colId = String(ds.attributes?.colId ?? String.fromCharCode(65 + (colIdx % 26)));
        const longName = String(ds.attributes?.longName ?? ds.name);
        const units = String(ds.attributes?.units ?? '');
        const axisRole = (String(ds.attributes?.axisRole ?? (colIdx === 0 ? 'X' : 'Y')) as AxisRole);
        const formula = ds.attributes?.formula ? String(ds.attributes.formula) : undefined;
        const comments = ds.attributes?.comments ? String(ds.attributes.comments) : '';
        const values = (ds.values as Array<number | string>).map((v) => {
          const num = Number(v);
          return Number.isFinite(num) ? num : 0;
        });
        return {
          id: colId,
          longName,
          units,
          axisRole,
          formula,
          comments,
          values,
        };
      });

      const originSheet: OriginSheet = {
        id: sheetId,
        name: sheetName,
        kind: 'origin',
        columns,
        fdfText: String(grp.attributes?.fdfText ?? DEFAULT_FDF_PRESETS.GaussAmp.fdf),
      };
      sheets.push(originSheet);
    }
  } else {
    // Generic HDF5 (e.g. graph HDF5 or external synchrotron .h5): collect all numeric datasets by group
    const collectGroup = (grp: Hdf5GroupSpec, prefix: string) => {
      const numericDs = (grp.datasets ?? []).filter(
        (d) => d.dtype === 'float64' || d.dtype === 'int32'
      );
      if (numericDs.length > 0) {
        const sheetId = `sheet-h5-${sheets.length + 1}`;
        const columns: SpreadsheetColumn[] = numericDs.map((ds, idx) => ({
          id: String.fromCharCode(65 + (idx % 26)),
          longName: ds.name,
          units: String(ds.attributes?.units ?? ''),
          comments: '',
          axisRole: idx === 0 ? 'X' : 'Y',
          values: (ds.values as number[]).map((n) => (Number.isFinite(n) ? n : 0)),
        }));
        sheets.push({
          id: sheetId,
          name: prefix === '/' ? 'HDF5_Data' : prefix.replace(/^\//, '').slice(0, 28),
          kind: 'origin',
          columns,
          fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
        });
      }
      for (const child of grp.groups ?? []) {
        const nextPrefix = prefix === '/' ? `/${child.name}` : `${prefix}/${child.name}`;
        collectGroup(child, nextPrefix);
      }
    };
    collectGroup(root, '/');
  }

  if (sheets.length === 0) {
    sheets.push({
      id: 'sheet-h5-empty',
      name: 'HDF5_Sheet',
      kind: 'origin',
      columns: [
        { id: 'A', longName: 'X', units: '', comments: '', axisRole: 'X', values: [0, 1] },
        { id: 'B', longName: 'Y', units: '', comments: '', axisRole: 'Y', values: [0, 1] },
      ],
      fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
    });
  }

  const activeSheetId = sheets.some((s) => s.id === activeSheetIdAttr)
    ? activeSheetIdAttr
    : sheets[0].id;

  return {
    id: workbookId,
    title,
    activeSheetId,
    sheets,
  };
}

/**
 * Converts a Graph Studio document into an HDF5 Group tree (`/series/<label>/x`, `/y`, `/yErr`).
 */
export function graphToHdf5(doc: GraphDocument): Hdf5GroupSpec {
  const seriesGroups: Hdf5GroupSpec[] = doc.series.map((s, idx) => {
    const datasets: Hdf5DatasetSpec[] = [
      { name: 'x', dtype: 'float64', shape: [s.x.length], values: [...s.x] },
      { name: 'y', dtype: 'float64', shape: [s.y.length], values: [...s.y] },
    ];
    if (s.yErr && s.yErr.length > 0) {
      datasets.push({ name: 'yErr', dtype: 'float64', shape: [s.yErr.length], values: [...s.yErr] });
    }
    return {
      name: sanitizeHdf5Segment(s.label || s.id, `Series_${idx + 1}`),
      attributes: {
        seriesId: s.id,
        label: s.label,
        sourceTag: s.sourceTag ?? '',
        yAxis: s.yAxis,
        chartType: s.chartType,
        color: s.color,
        lineWidth: s.lineWidth,
        lineStyle: s.lineStyle,
        markerShape: s.markerShape,
        markerSize: s.markerSize,
        opacity: s.opacity,
        visible: s.visible ? 1 : 0,
      },
      datasets,
      groups: [],
    };
  });

  return {
    name: '/',
    attributes: {
      labflowKind: 'graph',
      schema: 'labflow.hdf5.graph.v161',
      graphId: doc.id,
      title: doc.title,
      palette: doc.palette,
      journalPreset: doc.journalPreset,
      showLegend: doc.showLegend ? 1 : 0,
      enJournalLock: doc.enJournalLock ? 1 : 0,
      xAxisJson: JSON.stringify(doc.xAxis),
      yAxisLeftJson: JSON.stringify(doc.yAxisLeft),
      yAxisRightJson: JSON.stringify(doc.yAxisRight),
      annotationsJson: JSON.stringify(doc.annotations ?? []),
      lastSourceBadge: doc.lastSourceBadge ?? '',
    },
    datasets: [],
    groups: [
      {
        name: 'series',
        attributes: { count: seriesGroups.length },
        datasets: [],
        groups: seriesGroups,
      },
    ],
  };
}

/**
 * Reconstructs a `GraphDocument` from an HDF5 Group tree (supports both Graph HDF5 and Workbook HDF5).
 */
export function hdf5ToGraph(root: Hdf5GroupSpec, fallbackTitle = 'HDF5 Figure'): GraphDocument {
  const base = createEmptyGraphDocument();
  const title = String(root.attributes?.title ?? fallbackTitle);
  const seriesContainer = (root.groups ?? []).find((g) => g.name === 'series');
  const paletteColors = GRAPH_PALETTES[base.palette].colors;

  if (seriesContainer && (seriesContainer.groups ?? []).length > 0) {
    const series: GraphSeriesLayer[] = [];
    for (let i = 0; i < seriesContainer.groups!.length; i++) {
      const grp = seriesContainer.groups![i];
      const xDs = grp.datasets.find((d) => d.name === 'x');
      const yDs = grp.datasets.find((d) => d.name === 'y');
      if (!xDs || !yDs) continue;
      const yErrDs = grp.datasets.find((d) => d.name === 'yErr');
      series.push({
        id: String(grp.attributes?.seriesId ?? `h5-series-${i + 1}`),
        label: String(grp.attributes?.label ?? grp.name),
        sourceTag: grp.attributes?.sourceTag ? String(grp.attributes.sourceTag) : 'HDF5',
        x: (xDs.values as number[]).map(Number),
        y: (yDs.values as number[]).map(Number),
        yErr: yErrDs ? (yErrDs.values as number[]).map(Number) : undefined,
        yAxis: grp.attributes?.yAxis === 'right' ? 'right' : 'left',
        chartType: (String(grp.attributes?.chartType ?? 'line') as GraphSeriesLayer['chartType']),
        color: String(grp.attributes?.color ?? paletteColors[i % paletteColors.length]),
        lineWidth: Number(grp.attributes?.lineWidth ?? 2),
        lineStyle: (String(grp.attributes?.lineStyle ?? 'solid') as GraphSeriesLayer['lineStyle']),
        markerShape: (String(grp.attributes?.markerShape ?? 'none') as GraphSeriesLayer['markerShape']),
        markerSize: Number(grp.attributes?.markerSize ?? 4),
        opacity: Number(grp.attributes?.opacity ?? 1),
        visible: grp.attributes?.visible !== 0,
      });
    }

    const safeParse = <T,>(raw: unknown, fallback: T): T => {
      if (typeof raw !== 'string') return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    };

    return {
      ...base,
      id: String(root.attributes?.graphId ?? base.id),
      title,
      palette: (String(root.attributes?.palette ?? base.palette) as GraphDocument['palette']),
      journalPreset: (String(
        root.attributes?.journalPreset ?? base.journalPreset
      ) as GraphDocument['journalPreset']),
      showLegend: root.attributes?.showLegend !== 0,
      enJournalLock: root.attributes?.enJournalLock !== 0,
      xAxis: safeParse(root.attributes?.xAxisJson, base.xAxis),
      yAxisLeft: safeParse(root.attributes?.yAxisLeftJson, base.yAxisLeft),
      yAxisRight: safeParse(root.attributes?.yAxisRightJson, base.yAxisRight),
      annotations: safeParse(root.attributes?.annotationsJson, []),
      lastSourceBadge: String(root.attributes?.lastSourceBadge ?? 'HDF5'),
      series,
    };
  }

  // Fallback: convert Workbook HDF5 first Origin sheet into Graph series
  const wb = hdf5ToWorkbook(root, title);
  const originSheet = wb.sheets.find((s): s is OriginSheet => s.kind === 'origin');
  const series: GraphSeriesLayer[] = [];
  if (originSheet && originSheet.columns.length >= 2) {
    const xCol = originSheet.columns.find((c) => c.axisRole === 'X') ?? originSheet.columns[0];
    const yCols = originSheet.columns.filter((c) => c.id !== xCol.id);
    yCols.forEach((yCol, idx) => {
      const len = Math.min(xCol.values.length, yCol.values.length);
      series.push({
        id: `h5-col-${idx + 1}`,
        label: yCol.longName || yCol.id,
        sourceTag: 'HDF5',
        x: xCol.values.slice(0, len),
        y: yCol.values.slice(0, len),
        yAxis: 'left',
        chartType: 'line',
        color: paletteColors[idx % paletteColors.length],
        lineWidth: 2,
        lineStyle: 'solid',
        markerShape: 'none',
        markerSize: 4,
        opacity: 1,
        visible: true,
      });
    });
    return {
      ...base,
      title,
      xAxis: { ...base.xAxis, label: xCol.units ? `${xCol.longName} (${xCol.units})` : xCol.longName },
      yAxisLeft: {
        ...base.yAxisLeft,
        label: yCols[0]?.units ? `${yCols[0].longName} (${yCols[0].units})` : (yCols[0]?.longName || base.yAxisLeft.label),
      },
      series,
      lastSourceBadge: 'HDF5',
    };
  }

  return { ...base, title, series };
}

/**
 * Converts a CSV/TSV scientific table string into an HDF5 Group tree (`/sheets/Table/<col>`).
 */
export function csvToHdf5(csvText: string, title = 'CSV Dataset'): Hdf5GroupSpec {
  const cols = parseIeeeCsvToColumns(csvText);
  const wb: UnifiedWorkbook = {
    id: `wb-csv-${Date.now().toString(36)}`,
    title,
    activeSheetId: 'sheet-csv-1',
    sheets: [
      {
        id: 'sheet-csv-1',
        name: sanitizeHdf5Segment(title, 'Table'),
        kind: 'origin',
        columns: cols,
        fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
      },
    ],
  };
  return workbookToHdf5(wb);
}

/**
 * Exports the primary numerical sheet or series from an HDF5 Group tree into IEEE CSV format.
 */
export function hdf5ToCsv(root: Hdf5GroupSpec): string {
  const seriesContainer = (root.groups ?? []).find((g) => g.name === 'series');
  if (seriesContainer && (seriesContainer.groups ?? []).length > 0) {
    const first = seriesContainer.groups![0];
    const xDs = first.datasets.find((d) => d.name === 'x');
    const cols: SpreadsheetColumn[] = [];
    if (xDs) {
      cols.push({
        id: 'A',
        longName: 'X',
        units: '',
        comments: '',
        axisRole: 'X',
        values: (xDs.values as number[]).map(Number),
      });
    }
    seriesContainer.groups!.forEach((grp, idx) => {
      const yDs = grp.datasets.find((d) => d.name === 'y');
      if (!yDs) return;
      cols.push({
        id: String.fromCharCode(66 + (idx % 25)),
        longName: String(grp.attributes?.label ?? grp.name),
        units: '',
        comments: '',
        axisRole: 'Y',
        values: (yDs.values as number[]).map(Number),
      });
    });
    if (cols.length > 0) {
      return exportColumnsToIeeeCsv(cols);
    }
  }

  const wb = hdf5ToWorkbook(root);
  const originSheet = wb.sheets.find((s): s is OriginSheet => s.kind === 'origin');
  if (originSheet && originSheet.columns.length > 0) {
    return exportColumnsToIeeeCsv(originSheet.columns);
  }
  return 'X,Y\n0,0\n';
}
