// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v16.1 — Pure TypeScript Standard PKZIP Open Container Engine
 *
 * Implements standard PKZIP (APPNOTE.TXT) archive packing, unpacking, and inspection
 * with IEEE 802.3 CRC-32 and UTF-8 filename flag (bit 11 / 0x0800), zero external
 * native/WASM dependencies. Any `.lfwb`, `.lfgraph`, `.lfchem`, `.lfpsd`, `.lfcad`,
 * `.lfvid`, or `.lfslides` file produced here can be renamed to `.zip` and extracted
 * by macOS Archive Utility, Windows Explorer, Info-ZIP `unzip`, or Python `zipfile`.
 */

export interface OpenContainerEntry {
  /** Forward-slash relative path inside archive (e.g. 'manifest.json', 'sheets/Sheet1.csv') */
  path: string;
  /** UTF-8 string or raw binary payload */
  data: Uint8Array | string;
}

export interface OpenContainerInspectionItem {
  path: string;
  sizeBytes: number;
  compressedBytes: number;
  compressionMethod: number;
  isText: boolean;
  crc32Hex: string;
}

const SIG_LOCAL_FILE_HEADER = 0x04034b50;
const SIG_CENTRAL_DIR_HEADER = 0x02014b50;
const SIG_END_OF_CENTRAL_DIR = 0x06054b50;
const FLAG_UTF8 = 0x0800;

const TEXT_EXTENSIONS = new Set([
  'json',
  'csv',
  'tsv',
  'txt',
  'svg',
  'mol',
  'sdf',
  'cdxml',
  'xml',
  'html',
  'htm',
  'md',
  'tex',
  'srt',
  'vtt',
  'obj',
  'dxf',
  'scad',
  'gcode',
  'py',
  'js',
  'ts',
  'yaml',
  'yml',
]);

// Precompute IEEE 802.3 CRC-32 table (polynomial 0xEDB88320)
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function normalizeEntryPath(rawPath: string): string {
  const clean = rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/');
  if (!clean) {
    throw new Error(`Invalid ZIP entry path: "${rawPath}"`);
  }
  return clean;
}

function encodeDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function isLikelyTextPath(entryPath: string): boolean {
  const dot = entryPath.lastIndexOf('.');
  if (dot < 0) return false;
  return TEXT_EXTENSIONS.has(entryPath.slice(dot + 1).toLowerCase());
}

/**
 * Checks whether a byte array begins with a standard PKZIP signature (`PK\x03\x04` or empty `PK\x05\x06`).
 */
export function isZipContainerBytes(bytes?: Uint8Array | null): boolean {
  if (!bytes || bytes.byteLength < 4) return false;
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  );
}

/**
 * Packs entries into a standards-compliant PKZIP binary archive (Store method 0, UTF-8 paths, IEEE CRC-32).
 */
export function packOpenContainerZip(entries: OpenContainerEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = encodeDosTimeDate(new Date());

  interface PreparedEntry {
    nameBytes: Uint8Array;
    payload: Uint8Array;
    crc32: number;
    localHeaderOffset: number;
  }

  const prepared: PreparedEntry[] = [];
  let localSectionBytes = 0;
  let centralDirBytes = 0;

  for (const entry of entries) {
    const cleanPath = normalizeEntryPath(entry.path);
    const nameBytes = encoder.encode(cleanPath);
    const payload =
      typeof entry.data === 'string' ? encoder.encode(entry.data) : new Uint8Array(entry.data);
    const crc32 = computeCrc32(payload);
    prepared.push({
      nameBytes,
      payload,
      crc32,
      localHeaderOffset: localSectionBytes,
    });
    localSectionBytes += 30 + nameBytes.byteLength + payload.byteLength;
    centralDirBytes += 46 + nameBytes.byteLength;
  }

  const totalSize = localSectionBytes + centralDirBytes + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // 1. Write Local File Headers + Payloads
  let offset = 0;
  for (const item of prepared) {
    view.setUint32(offset, SIG_LOCAL_FILE_HEADER, true);
    view.setUint16(offset + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(offset + 6, FLAG_UTF8, true); // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true); // Compression method 0 (Store)
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, item.crc32, true);
    view.setUint32(offset + 18, item.payload.byteLength, true);
    view.setUint32(offset + 22, item.payload.byteLength, true);
    view.setUint16(offset + 26, item.nameBytes.byteLength, true);
    view.setUint16(offset + 28, 0, true); // Extra field length
    out.set(item.nameBytes, offset + 30);
    out.set(item.payload, offset + 30 + item.nameBytes.byteLength);
    offset += 30 + item.nameBytes.byteLength + item.payload.byteLength;
  }

  // 2. Write Central Directory Headers
  const centralDirOffset = offset;
  for (const item of prepared) {
    view.setUint32(offset, SIG_CENTRAL_DIR_HEADER, true);
    view.setUint16(offset + 4, 20, true); // Version made by
    view.setUint16(offset + 6, 20, true); // Version needed
    view.setUint16(offset + 8, FLAG_UTF8, true);
    view.setUint16(offset + 10, 0, true); // Store
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, item.crc32, true);
    view.setUint32(offset + 20, item.payload.byteLength, true);
    view.setUint32(offset + 24, item.payload.byteLength, true);
    view.setUint16(offset + 28, item.nameBytes.byteLength, true);
    view.setUint16(offset + 30, 0, true); // Extra length
    view.setUint16(offset + 32, 0, true); // Comment length
    view.setUint16(offset + 34, 0, true); // Disk number start
    view.setUint16(offset + 36, 0, true); // Internal attrs
    view.setUint32(offset + 38, 0, true); // External attrs
    view.setUint32(offset + 42, item.localHeaderOffset, true);
    out.set(item.nameBytes, offset + 46);
    offset += 46 + item.nameBytes.byteLength;
  }

  // 3. Write End of Central Directory Record (EOCD)
  view.setUint32(offset, SIG_END_OF_CENTRAL_DIR, true);
  view.setUint16(offset + 4, 0, true); // Disk number
  view.setUint16(offset + 6, 0, true); // Disk with central dir
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralDirBytes, true);
  view.setUint32(offset + 16, centralDirOffset, true);
  view.setUint16(offset + 20, 0, true); // Comment length

  return out;
}

interface CentralDirRecord {
  path: string;
  compressionMethod: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

function parseCentralDirectory(bytes: Uint8Array): CentralDirRecord[] {
  if (bytes.byteLength < 22) {
    throw new Error('ZIP container is too short to contain an End of Central Directory record.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP container: End of Central Directory signature not found.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  if (centralDirOffset + centralDirSize > bytes.byteLength) {
    throw new Error('Invalid ZIP container: Central Directory exceeds file bounds.');
  }

  const decoder = new TextDecoder('utf-8');
  const records: CentralDirRecord[] = [];
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > bytes.byteLength) {
      throw new Error('Truncated ZIP Central Directory entry.');
    }
    const sig = view.getUint32(cursor, true);
    if (sig !== SIG_CENTRAL_DIR_HEADER) {
      throw new Error('Corrupt ZIP Central Directory header signature.');
    }
    const compressionMethod = view.getUint16(cursor + 10, true);
    const crc32 = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd > bytes.byteLength) {
      throw new Error('Truncated ZIP entry filename.');
    }
    const path = decoder.decode(bytes.subarray(cursor + 46, nameEnd));
    records.push({
      path,
      compressionMethod,
      crc32,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor = nameEnd + extraLen + commentLen;
  }

  return records;
}

/**
 * Inspects entries inside a PKZIP open container without copying entry buffers.
 */
export function inspectOpenContainerZip(zipBytes: Uint8Array): OpenContainerInspectionItem[] {
  const records = parseCentralDirectory(zipBytes);
  return records
    .filter((r) => !r.path.endsWith('/'))
    .map((r) => ({
      path: r.path,
      sizeBytes: r.uncompressedSize,
      compressedBytes: r.compressedSize,
      compressionMethod: r.compressionMethod,
      isText: isLikelyTextPath(r.path),
      crc32Hex: r.crc32.toString(16).padStart(8, '0'),
    }));
}

/**
 * Unpacks all entries from a PKZIP open container into a `Map<path, Uint8Array>` and verifies CRC-32.
 */
export function unpackOpenContainerZip(zipBytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const records = parseCentralDirectory(zipBytes);
  const out = new Map<string, Uint8Array>();

  for (const rec of records) {
    if (rec.path.endsWith('/')) continue;
    const lh = rec.localHeaderOffset;
    if (lh + 30 > zipBytes.byteLength) {
      throw new Error(`Truncated local file header for "${rec.path}".`);
    }
    if (view.getUint32(lh, true) !== SIG_LOCAL_FILE_HEADER) {
      throw new Error(`Invalid local file header signature for "${rec.path}".`);
    }
    const localNameLen = view.getUint16(lh + 26, true);
    const localExtraLen = view.getUint16(lh + 28, true);
    const dataStart = lh + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + rec.compressedSize;
    if (dataEnd > zipBytes.byteLength) {
      throw new Error(`Entry payload out of bounds for "${rec.path}".`);
    }

    if (rec.compressionMethod !== 0) {
      throw new Error(
        `Unsupported ZIP compression method ${rec.compressionMethod} for "${rec.path}" (Store method 0 expected).`
      );
    }

    const slice = zipBytes.slice(dataStart, dataEnd);
    const actualCrc = computeCrc32(slice);
    if (actualCrc !== rec.crc32) {
      throw new Error(
        `CRC-32 mismatch for "${rec.path}" (expected ${rec.crc32.toString(16)}, got ${actualCrc.toString(16)}).`
      );
    }
    out.set(rec.path, slice);
  }

  return out;
}

/**
 * Convenience helper to decode a UTF-8 text entry from an unpacked ZIP map.
 */
export function readZipTextEntry(entries: Map<string, Uint8Array>, path: string): string | null {
  const raw = entries.get(path);
  if (!raw) return null;
  return new TextDecoder('utf-8').decode(raw);
}
