// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v9.7 — Global Live Scientific Asset Bus
 * Cross-window real-time repository for vector SVGs (Graph Studio, ChemDraw),
 * HTML tables (Workbook / SPSS APA), and microscopy raster DataURLs.
 * Supports subscriber notifications, version-drift detection, and localStorage persistence.
 */

export type LabAssetKind = 'graph_svg' | 'chem_svg' | 'table_html' | 'image_dataurl';

export interface LabSharedAsset {
  id: string;
  kind: LabAssetKind;
  title: string;
  sourceTool: string;
  content: string;
  version: number;
  updatedAt: string;
}

export interface LabAssetStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const LAB_ASSET_BUS_STORAGE_KEY = 'labflow.v97.sharedAssets';

export function svgToDataUrl(svgMarkup: string): string {
  const cleaned = svgMarkup.trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('data:image/')) return cleaned;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleaned)}`;
}

export function sanitizeHtmlSnippet(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<(?:object|embed)[\s\S]*?(?:<\/(?:object|embed)>|\/>)/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(?:"\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*'|[^\s>]*(?:javascript|vbscript):[^\s>]*)/gi, '$1="#"');
}

const DEFAULT_GRAPH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="300" viewBox="0 0 520 300">
  <rect width="520" height="300" fill="#ffffff"/>
  <rect x="64" y="34" width="424" height="210" fill="#f8fafc" stroke="#1e293b" stroke-width="1.4"/>
  <line x1="64" y1="86" x2="488" y2="86" stroke="#e2e8f0" stroke-dasharray="3,3"/>
  <line x1="64" y1="139" x2="488" y2="139" stroke="#e2e8f0" stroke-dasharray="3,3"/>
  <line x1="64" y1="191" x2="488" y2="191" stroke="#e2e8f0" stroke-dasharray="3,3"/>
  <polyline fill="none" stroke="#1d4ed8" stroke-width="2.6" points="80,218 148,184 220,122 296,68 378,94 468,162"/>
  <polyline fill="none" stroke="#0891b2" stroke-width="2.1" stroke-dasharray="6,3" points="80,224 148,200 220,158 296,120 378,136 468,182"/>
  <circle cx="80" cy="218" r="3.5" fill="#1d4ed8"/>
  <circle cx="220" cy="122" r="3.5" fill="#1d4ed8"/>
  <circle cx="296" cy="68" r="3.5" fill="#1d4ed8"/>
  <circle cx="468" cy="162" r="3.5" fill="#1d4ed8"/>
  <text x="276" y="22" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="700" fill="#0f172a">Graph Studio · Sample_A CV Dunn Separation</text>
  <text x="276" y="276" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="11" fill="#334155">Potential E (V vs. Ag/AgCl)</text>
  <text x="20" y="140" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="11" fill="#334155" transform="rotate(-90 20 140)">Current Density (A/g)</text>
  <rect x="332" y="44" width="144" height="42" fill="#ffffff" fill-opacity="0.92" stroke="#cbd5e1"/>
  <line x1="342" y1="58" x2="364" y2="58" stroke="#1d4ed8" stroke-width="2.4"/>
  <text x="370" y="62" font-family="Inter, Arial, sans-serif" font-size="10" fill="#0f172a">Total CV (10 mV/s)</text>
  <line x1="342" y1="74" x2="364" y2="74" stroke="#0891b2" stroke-width="2" stroke-dasharray="4,2"/>
  <text x="370" y="78" font-family="Inter, Arial, sans-serif" font-size="10" fill="#0f172a">Fitted Curve</text>
</svg>`;

const DEFAULT_CHEM_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="240" viewBox="0 0 380 240">
  <rect width="380" height="240" fill="#ffffff"/>
  <g stroke="#111827" stroke-width="2" fill="none" stroke-linecap="round">
    <polygon points="150,74 196,100 196,152 150,178 104,152 104,100"/>
    <line x1="150" y1="84" x2="187" y2="105"/>
    <line x1="187" y1="147" x2="150" y2="168"/>
    <line x1="113" y1="147" x2="113" y2="105"/>
    <line x1="196" y1="100" x2="238" y2="76"/>
    <line x1="238" y1="76" x2="274" y2="96"/>
    <line x1="235" y1="76" x2="235" y2="42"/>
    <line x1="241" y1="76" x2="241" y2="42"/>
    <line x1="196" y1="152" x2="238" y2="176"/>
    <line x1="238" y1="176" x2="274" y2="156"/>
  </g>
  <text x="238" y="36" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" font-weight="700" fill="#dc2626">O</text>
  <text x="288" y="103" font-family="Arial, sans-serif" font-size="14" font-weight="700" fill="#dc2626">OH</text>
  <text x="288" y="162" font-family="Arial, sans-serif" font-size="14" font-weight="700" fill="#1d4ed8">Fe(III)</text>
  <text x="190" y="220" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="11" fill="#475569">Molecular Sketcher · Aromatic Carboxylate Motif</text>
</svg>`;

const DEFAULT_TABLE_HTML = `<table style="width:100%;border-collapse:collapse;font-size:12px;margin:8px 0;">
  <thead>
    <tr>
      <th style="border-top:2px solid #0f172a;border-bottom:1px solid #0f172a;padding:5px 8px;text-align:left;background:#f8fafc;">Condition</th>
      <th style="border-top:2px solid #0f172a;border-bottom:1px solid #0f172a;padding:5px 8px;text-align:right;background:#f8fafc;">Metric A</th>
      <th style="border-top:2px solid #0f172a;border-bottom:1px solid #0f172a;padding:5px 8px;text-align:right;background:#f8fafc;">Metric B</th>
      <th style="border-top:2px solid #0f172a;border-bottom:1px solid #0f172a;padding:5px 8px;text-align:right;background:#f8fafc;">Retention (%)</th>
    </tr>
  </thead>
  <tbody>
    <tr><td style="padding:4px 8px;">Run 1</td><td style="padding:4px 8px;text-align:right;">100.0</td><td style="padding:4px 8px;text-align:right;">5.0</td><td style="padding:4px 8px;text-align:right;">100.0</td></tr>
    <tr><td style="padding:4px 8px;">Run 2</td><td style="padding:4px 8px;text-align:right;">94.5</td><td style="padding:4px 8px;text-align:right;">12.0</td><td style="padding:4px 8px;text-align:right;">94.5</td></tr>
    <tr><td style="border-bottom:2px solid #0f172a;padding:4px 8px;">Run 3</td><td style="border-bottom:2px solid #0f172a;padding:4px 8px;text-align:right;">88.0</td><td style="border-bottom:2px solid #0f172a;padding:4px 8px;text-align:right;">24.0</td><td style="border-bottom:2px solid #0f172a;padding:4px 8px;text-align:right;">88.0</td></tr>
  </tbody>
</table>`;

const DEFAULT_SEM_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="280" viewBox="0 0 440 280">
  <defs><radialGradient id="sem-p" cx="35%" cy="35%" r="65%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="55%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#1e293b"/></radialGradient></defs>
  <rect width="440" height="280" fill="#0f172a"/>
  <circle cx="96" cy="96" r="24" fill="url(#sem-p)"/>
  <circle cx="158" cy="142" r="28" fill="url(#sem-p)"/>
  <circle cx="222" cy="88" r="22" fill="url(#sem-p)"/>
  <circle cx="288" cy="134" r="30" fill="url(#sem-p)"/>
  <circle cx="348" cy="92" r="20" fill="url(#sem-p)"/>
  <circle cx="118" cy="198" r="22" fill="url(#sem-p)"/>
  <circle cx="216" cy="192" r="26" fill="url(#sem-p)"/>
  <circle cx="328" cy="202" r="24" fill="url(#sem-p)"/>
  <rect x="298" y="236" width="124" height="28" fill="rgba(15,23,42,0.85)" stroke="#334155"/>
  <rect x="310" y="254" width="60" height="3" fill="#ffffff"/>
  <text x="378" y="258" font-family="monospace" font-size="11" font-weight="700" fill="#ffffff">100 nm</text>
  <text x="16" y="24" font-family="Inter, Arial, sans-serif" font-size="11" font-weight="600" fill="#e2e8f0">Microscopy Reference · Synthetic Calibration Field</text>
</svg>`;

export function createSeedLabAssets(): LabSharedAsset[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'graph-latest',
      kind: 'graph_svg',
      title: 'Graph Studio · Reference Curve',
      sourceTool: 'Graph Studio',
      content: DEFAULT_GRAPH_SVG,
      version: 1,
      updatedAt: now,
    },
    {
      id: 'chem-latest',
      kind: 'chem_svg',
      title: 'Molecular Sketcher · Structure Motif',
      sourceTool: 'Molecular Sketcher',
      content: DEFAULT_CHEM_SVG,
      version: 1,
      updatedAt: now,
    },
    {
      id: 'table-latest',
      kind: 'table_html',
      title: 'Workbook · Summary Table',
      sourceTool: 'Workbook Studio',
      content: DEFAULT_TABLE_HTML,
      version: 1,
      updatedAt: now,
    },
    {
      id: 'image-latest',
      kind: 'image_dataurl',
      title: 'Microscopy · Calibration Image (100 nm)',
      sourceTool: 'Microscopy Studio',
      content: svgToDataUrl(DEFAULT_SEM_SVG),
      version: 1,
      updatedAt: now,
    },
  ];
}

type AssetListener = (assets: LabSharedAsset[]) => void;

let memoryCache: LabSharedAsset[] | null = null;
const listeners = new Set<AssetListener>();

function getDefaultStorage(): LabAssetStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore SSR / restricted contexts
  }
  return null;
}

function hydrateAssets(storage?: LabAssetStorageLike | null): LabSharedAsset[] {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!storage && memoryCache) {
    return memoryCache;
  }
  if (store) {
    try {
      const raw = store.getItem(LAB_ASSET_BUS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter(
            (a): a is LabSharedAsset =>
              Boolean(a && typeof a.id === 'string' && typeof a.kind === 'string' && typeof a.content === 'string')
          );
          if (valid.length > 0) {
            if (!storage) memoryCache = valid;
            return valid;
          }
        }
      }
    } catch {
      // fall through to seed assets
    }
  }
  const seeded = createSeedLabAssets();
  if (!storage) memoryCache = seeded;
  if (store) {
    try {
      store.setItem(LAB_ASSET_BUS_STORAGE_KEY, JSON.stringify(seeded));
    } catch {
      // ignore quota errors
    }
  }
  return seeded;
}

function persistAssets(assets: LabSharedAsset[], storage?: LabAssetStorageLike | null): void {
  if (!storage) {
    memoryCache = assets;
  }
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (store) {
    try {
      store.setItem(LAB_ASSET_BUS_STORAGE_KEY, JSON.stringify(assets));
    } catch {
      // ignore quota errors (e.g. very large raster snapshots)
    }
  }
  listeners.forEach((fn) => {
    try {
      fn(assets);
    } catch {
      // isolate listener errors
    }
  });
}

export function getLabAssets(storage?: LabAssetStorageLike | null): LabSharedAsset[] {
  return [...hydrateAssets(storage)];
}

export function getLabAssetById(
  id: string,
  storage?: LabAssetStorageLike | null
): LabSharedAsset | undefined {
  return hydrateAssets(storage).find((a) => a.id === id);
}

export function getLatestLabAssetByKind(
  kind: LabAssetKind,
  storage?: LabAssetStorageLike | null
): LabSharedAsset | undefined {
  const list = hydrateAssets(storage).filter((a) => a.kind === kind);
  if (list.length === 0) return undefined;
  return [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.version - a.version)[0];
}

export function publishLabAsset(
  input: {
    id: string;
    kind: LabAssetKind;
    title: string;
    sourceTool: string;
    content: string;
  },
  storage?: LabAssetStorageLike | null
): LabSharedAsset {
  const current = hydrateAssets(storage);
  const existing = current.find((a) => a.id === input.id);
  const cleanContent =
    input.kind === 'table_html' ? sanitizeHtmlSnippet(input.content) : input.content;

  // Avoid spurious version bumps if content and title are identical
  if (existing && existing.content === cleanContent && existing.title === input.title) {
    return existing;
  }

  const nextAsset: LabSharedAsset = {
    id: input.id,
    kind: input.kind,
    title: input.title.trim() || input.sourceTool,
    sourceTool: input.sourceTool,
    content: cleanContent,
    version: existing ? existing.version + 1 : 1,
    updatedAt: new Date().toISOString(),
  };

  const nextList = existing
    ? current.map((a) => (a.id === input.id ? nextAsset : a))
    : [nextAsset, ...current];

  persistAssets(nextList, storage);
  return nextAsset;
}

export function hasNewerAssetVersion(
  embeddedAssetId: string | undefined,
  embeddedVersion: number | undefined,
  storage?: LabAssetStorageLike | null
): boolean {
  if (!embeddedAssetId || typeof embeddedVersion !== 'number') return false;
  const latest = getLabAssetById(embeddedAssetId, storage);
  if (!latest) return false;
  return latest.version > embeddedVersion;
}

export function subscribeLabAssets(listener: AssetListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetLabAssetBus(storage?: LabAssetStorageLike | null): LabSharedAsset[] {
  const seeded = createSeedLabAssets();
  persistAssets(seeded, storage);
  return seeded;
}

export function assetToRenderableDataUrl(asset: LabSharedAsset): string {
  if (asset.kind === 'image_dataurl') return asset.content;
  if (asset.kind === 'graph_svg' || asset.kind === 'chem_svg') {
    return svgToDataUrl(asset.content);
  }
  return '';
}
