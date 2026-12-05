// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v15.0 — Global Private Chem/Spectral API Vault & Chemical Intelligence Proxy Service
 *
 * Security guarantees:
 * - Secret API keys (PRIVATE_CHEM_API_KEY, CHEMSPIDER_API_KEY, REAXYS_API_KEY) are stored strictly
 *   in the server-side AES-256-GCM encrypted vault (data/vault/cloud_vault.enc.json). Raw keys are
 *   NEVER serialized to disk in plaintext or returned to browser clients.
 * - Strict SSRF protection blocks private networks, loopback, link-local, metadata endpoints,
 *   and non-http(s) URLs on user-configured private API base URLs and test probes.
 * - Strict structure validation gate rejects chemically invalid drawings (e.g., 5-valent Carbon)
 *   before querying external IUPAC services or returning a systematic name.
 */

import type { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  exportChemDocToSmiles,
  parseSmilesToChemDoc,
  type ChemDocument,
} from '../src/engines/chemDrawEngine';
import {
  computeLocalChemProperties,
  predictChemSpectra,
  resolveBilingualIupac,
  validateChemStructure,
  type BilingualIupacResult,
  type ChemPropertiesResult,
  type ChemPropertySourceTier,
  type ChemSpectraBundle,
  type IupacSourceTier,
} from '../src/engines/chemSpectraAndIupacEngine';
import {
  exportCrystalToCif,
  getBuiltinCrystalPreset,
  matchBuiltinCrystalByQuery,
  parseCifText,
  type CrystalStructure,
} from '../src/engines/crystalCifEngine';
import type { SupportedLocale } from '../src/i18n/types';

export interface ChemVaultBridge {
  getSecret(key: string): string | undefined;
  setSecret(key: string, value: string): void;
  deleteSecret(key: string): void;
  persistVault(): void;
}

export interface PersistedChemApiConfig {
  enablePrivateServer: boolean;
  priorityOrder: Array<'private' | 'pubchem' | 'cactus' | 'local'>;
  privateBaseUrl: string;
  authMode: 'bearer' | 'x-api-key';
  propertiesPath: string;
  spectraPath: string;
  iupacPath: string;
  allowPublicFallback: boolean;
  enablePubChem: boolean;
  enableNciCactus: boolean;
  enableMassBankNmrShiftDb: boolean;
  enableCodOptimade: boolean;
  timeoutMs: number;
  updatedAt: string;
}

export interface MaskedKeyStatus {
  configured: boolean;
  source: 'vault' | 'env' | 'none';
  masked: string;
}

export interface ChemApiSettingsPayload {
  config: PersistedChemApiConfig;
  keys: {
    PRIVATE_CHEM_API_KEY: MaskedKeyStatus;
    CHEMSPIDER_API_KEY: MaskedKeyStatus;
    REAXYS_API_KEY: MaskedKeyStatus;
    MATERIALS_PROJECT_API_KEY: MaskedKeyStatus;
  };
}

export type CrystalLookupSourceTier = 'private_api' | 'materials_project' | 'cod' | 'reference';

export interface CrystalLookupResponse {
  crystal: CrystalStructure;
  cifText: string;
  sourceTier: CrystalLookupSourceTier;
  sourceLabel: string;
  externalId?: string;
  bandGapEv?: number | null;
  formationEnergyEv?: number | null;
  query: string;
  matched: boolean;
}

const DEFAULT_CONFIG: PersistedChemApiConfig = {
  enablePrivateServer: false,
  priorityOrder: ['private', 'pubchem', 'cactus', 'local'],
  privateBaseUrl: '',
  authMode: 'bearer',
  propertiesPath: '/properties',
  spectraPath: '/spectra',
  iupacPath: '/iupac',
  allowPublicFallback: true,
  enablePubChem: true,
  enableNciCactus: true,
  enableMassBankNmrShiftDb: true,
  enableCodOptimade: true,
  timeoutMs: 4000,
  updatedAt: new Date(0).toISOString(),
};

const VALID_LOCALES = new Set<SupportedLocale>(['en', 'zh-TW', 'zh-CN', 'ja']);

function maskSecret(val: string | undefined): string {
  if (!val || !val.trim()) return '';
  const trimmed = val.trim();
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

function sanitizeSubPath(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.includes('..') || trimmed.includes('@') || trimmed.includes('//') || /\s/.test(trimmed)) {
    throw new Error(`Invalid API endpoint sub-path: ${trimmed}`);
  }
  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (!/^\/[a-zA-Z0-9._~/-]{0,120}$/.test(normalized)) {
    throw new Error(`Unsupported characters in API endpoint sub-path: ${trimmed}`);
  }
  return normalized;
}

/**
 * Strict SSRF guard for user-supplied external API base URLs.
 * Allows only public http(s) hosts; blocks loopback, RFC1918, link-local/cloud metadata, and IPv6 ULA.
 */
export function assertSafeExternalUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 300) {
    throw new Error('Private API base URL is empty or exceeds maximum length.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Private API base URL is not a valid URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// or https:// endpoints are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URL are not permitted; use the encrypted API key vault.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    throw new Error('URL hostname is missing.');
  }
  // Block loopback & local DNS names
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1'
  ) {
    throw new Error('Loopback, local, and internal metadata hostnames are blocked for security.');
  }
  // Block pure decimal/hex/octal obfuscated IPv4 forms
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    throw new Error('Numeric IP literals are not permitted.');
  }
  // Check dotted IPv4 ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      throw new Error('Invalid IPv4 address.');
    }
    const [a, b] = octets;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      throw new Error('Private, loopback, and cloud metadata IP ranges are blocked for security.');
    }
  }
  // Block IPv6 loopback / link-local / ULA / IPv4-mapped
  if (host.includes(':')) {
    if (
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.includes('127.') ||
      host.includes('169.254.') ||
      host.includes('10.') ||
      host.includes('192.168.')
    ) {
      throw new Error('Private or link-local IPv6 addresses are blocked for security.');
    }
  }
  return parsed;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 10 * 60 * 1000;

interface PubChemExperimentalExtras {
  meltingPoint?: string | null;
  boilingPoint?: string | null;
  pKa?: string | null;
  density?: string | null;
  solubility?: string | null;
}

function extractFirstPugViewString(node: unknown, targetHeading: RegExp): string | null {
  if (!node || typeof node !== 'object') return null;
  const obj = node as Record<string, unknown>;
  const heading = typeof obj.TOCHeading === 'string' ? obj.TOCHeading : '';
  if (heading && targetHeading.test(heading)) {
    const info = obj.Information;
    if (Array.isArray(info)) {
      for (const item of info) {
        const val = (item as Record<string, unknown>)?.Value as Record<string, unknown> | undefined;
        const swm = val?.StringWithMarkup;
        if (Array.isArray(swm) && swm[0] && typeof (swm[0] as Record<string, unknown>).String === 'string') {
          return String((swm[0] as Record<string, unknown>).String).slice(0, 80);
        }
        const num = val?.Number;
        const unit = typeof val?.Unit === 'string' ? ` ${val.Unit}` : '';
        if (Array.isArray(num) && typeof num[0] === 'number') {
          return `${num[0]}${unit}`;
        }
      }
    }
  }
  const sections = obj.Section;
  if (Array.isArray(sections)) {
    for (const sec of sections) {
      const found = extractFirstPugViewString(sec, targetHeading);
      if (found) return found;
    }
  }
  return null;
}

export function createChemIntelService(opts: { vault: ChemVaultBridge; configPath?: string }) {
  const defaultDataDir = path.resolve(
    process.env.LABFLOW_DATA_DIR?.trim() || path.resolve(process.cwd(), 'data')
  );
  const configPath = opts.configPath ?? path.join(defaultDataDir, 'vault', 'chem_api_config.json');
  let config: PersistedChemApiConfig = { ...DEFAULT_CONFIG };

  const propsCache = new Map<string, CacheEntry<ChemPropertiesResult>>();
  const iupacCache = new Map<string, CacheEntry<{ name: string; source: IupacSourceTier }>>();

  function loadConfigFromDisk(): void {
    if (!fs.existsSync(configPath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<PersistedChemApiConfig>;
      config = {
        ...DEFAULT_CONFIG,
        ...raw,
        priorityOrder:
          Array.isArray(raw.priorityOrder) && raw.priorityOrder.length > 0
            ? raw.priorityOrder.filter((x) => x === 'private' || x === 'pubchem' || x === 'cactus' || x === 'local')
            : [...DEFAULT_CONFIG.priorityOrder],
      };
    } catch {
      config = { ...DEFAULT_CONFIG };
    }
  }

  function persistConfigToDisk(): void {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const tmp = `${configPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(config, null, 2), 'utf8');
    fs.renameSync(tmp, configPath);
  }

  loadConfigFromDisk();

  function getSecretWithEnvFallback(
    keyName: 'PRIVATE_CHEM_API_KEY' | 'CHEMSPIDER_API_KEY' | 'REAXYS_API_KEY' | 'MATERIALS_PROJECT_API_KEY'
  ): { value: string | undefined; source: 'vault' | 'env' | 'none' } {
    const fromVault = opts.vault.getSecret(keyName)?.trim();
    if (fromVault) return { value: fromVault, source: 'vault' };
    const fromEnv = process.env[keyName]?.trim();
    if (fromEnv) return { value: fromEnv, source: 'env' };
    return { value: undefined, source: 'none' };
  }

  function getMaskedSettings(): ChemApiSettingsPayload {
    const keyNames = [
      'PRIVATE_CHEM_API_KEY',
      'CHEMSPIDER_API_KEY',
      'REAXYS_API_KEY',
      'MATERIALS_PROJECT_API_KEY',
    ] as const;
    const keys = {} as ChemApiSettingsPayload['keys'];
    for (const k of keyNames) {
      const res = getSecretWithEnvFallback(k);
      keys[k] = {
        configured: Boolean(res.value),
        source: res.source,
        masked: maskSecret(res.value),
      };
    }
    return {
      config: { ...config },
      keys,
    };
  }

  function saveSettings(body: Record<string, unknown>): ChemApiSettingsPayload {
    const nextBaseUrl =
      typeof body.privateBaseUrl === 'string' ? body.privateBaseUrl.trim() : config.privateBaseUrl;
    if (nextBaseUrl) {
      assertSafeExternalUrl(nextBaseUrl);
    }
    const propertiesPath = sanitizeSubPath(body.propertiesPath, config.propertiesPath);
    const spectraPath = sanitizeSubPath(body.spectraPath, config.spectraPath);
    const iupacPath = sanitizeSubPath(body.iupacPath, config.iupacPath);

    const authMode = body.authMode === 'x-api-key' ? 'x-api-key' : 'bearer';
    const timeoutMs =
      typeof body.timeoutMs === 'number' && Number.isFinite(body.timeoutMs)
        ? Math.max(1000, Math.min(10000, Math.round(body.timeoutMs)))
        : config.timeoutMs;

    const priorityOrder =
      Array.isArray(body.priorityOrder) && body.priorityOrder.length > 0
        ? (body.priorityOrder.filter(
            (x) => x === 'private' || x === 'pubchem' || x === 'cactus' || x === 'local'
          ) as PersistedChemApiConfig['priorityOrder'])
        : config.priorityOrder;

    config = {
      enablePrivateServer:
        typeof body.enablePrivateServer === 'boolean' ? body.enablePrivateServer : config.enablePrivateServer,
      priorityOrder: priorityOrder.length > 0 ? priorityOrder : [...DEFAULT_CONFIG.priorityOrder],
      privateBaseUrl: nextBaseUrl.replace(/\/+$/, ''),
      authMode,
      propertiesPath,
      spectraPath,
      iupacPath,
      allowPublicFallback:
        typeof body.allowPublicFallback === 'boolean' ? body.allowPublicFallback : config.allowPublicFallback,
      enablePubChem:
        typeof body.enablePubChem === 'boolean' ? body.enablePubChem : config.enablePubChem,
      enableNciCactus:
        typeof body.enableNciCactus === 'boolean' ? body.enableNciCactus : config.enableNciCactus,
      enableMassBankNmrShiftDb:
        typeof body.enableMassBankNmrShiftDb === 'boolean'
          ? body.enableMassBankNmrShiftDb
          : config.enableMassBankNmrShiftDb,
      enableCodOptimade:
        typeof body.enableCodOptimade === 'boolean'
          ? body.enableCodOptimade
          : config.enableCodOptimade,
      timeoutMs,
      updatedAt: new Date().toISOString(),
    };
    persistConfigToDisk();

    let vaultDirty = false;
    const keyUpdates = (body.keys ?? {}) as Record<string, unknown>;
    const keyNames = [
      'PRIVATE_CHEM_API_KEY',
      'CHEMSPIDER_API_KEY',
      'REAXYS_API_KEY',
      'MATERIALS_PROJECT_API_KEY',
    ] as const;
    for (const keyName of keyNames) {
      const val = keyUpdates[keyName];
      if (val === null) {
        opts.vault.deleteSecret(keyName);
        vaultDirty = true;
      } else if (typeof val === 'string' && val.trim().length > 0) {
        opts.vault.setSecret(keyName, val.trim());
        vaultDirty = true;
      }
    }
    if (vaultDirty) {
      opts.vault.persistVault();
    }

    return getMaskedSettings();
  }

  function buildPrivateAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const key = getSecretWithEnvFallback('PRIVATE_CHEM_API_KEY').value;
    if (key) {
      if (config.authMode === 'x-api-key') {
        headers['X-API-Key'] = key;
      } else {
        headers['Authorization'] = `Bearer ${key}`;
      }
    }
    return headers;
  }

  async function testPrivateConnection(overrideBaseUrl?: string): Promise<{
    ok: boolean;
    target: string;
    status?: number;
    latencyMs: number;
    message: string;
  }> {
    const started = Date.now();
    const candidate = (overrideBaseUrl ?? config.privateBaseUrl).trim().replace(/\/+$/, '');
    if (!candidate) {
      // Test PubChem PUG-REST connectivity when no private URL is entered
      try {
        const resp = await fetch(
          'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/aspirin/property/MolecularWeight/JSON',
          { signal: AbortSignal.timeout(3500) }
        );
        return {
          ok: resp.ok,
          target: 'PubChem PUG-REST (Public Fallback)',
          status: resp.status,
          latencyMs: Date.now() - started,
          message: resp.ok
            ? 'PubChem public API reachable (private server URL not configured).'
            : `PubChem responded with HTTP ${resp.status}.`,
        };
      } catch (err) {
        return {
          ok: false,
          target: 'PubChem PUG-REST (Public Fallback)',
          latencyMs: Date.now() - started,
          message: err instanceof Error ? err.message : 'Network unreachable (offline fallback active).',
        };
      }
    }

    let safeUrl: URL;
    try {
      safeUrl = assertSafeExternalUrl(candidate);
    } catch (err) {
      return {
        ok: false,
        target: candidate,
        latencyMs: Date.now() - started,
        message: err instanceof Error ? err.message : 'URL blocked by security policy.',
      };
    }

    const probeUrl = `${safeUrl.origin}${safeUrl.pathname.replace(/\/+$/, '')}${config.propertiesPath}`;
    try {
      const resp = await fetch(probeUrl, {
        method: 'POST',
        headers: buildPrivateAuthHeaders(),
        body: JSON.stringify({ smiles: 'CC(=O)Oc1ccccc1C(=O)O', probe: true }),
        signal: AbortSignal.timeout(Math.min(config.timeoutMs, 5000)),
      });
      return {
        ok: resp.ok,
        target: probeUrl,
        status: resp.status,
        latencyMs: Date.now() - started,
        message: resp.ok
          ? `Connected to private server (${resp.status}).`
          : `Private server returned HTTP ${resp.status}.`,
      };
    } catch (err) {
      return {
        ok: false,
        target: probeUrl,
        latencyMs: Date.now() - started,
        message: err instanceof Error ? err.message : 'Private API connection failed.',
      };
    }
  }

  function coerceChemDoc(body: Record<string, unknown>): { doc: ChemDocument; smiles: string } {
    const rawDoc = body.doc as ChemDocument | undefined;
    if (rawDoc && Array.isArray(rawDoc.atoms) && Array.isArray(rawDoc.bonds)) {
      const smiles =
        typeof body.smiles === 'string' && body.smiles.trim()
          ? body.smiles.trim()
          : exportChemDocToSmiles(rawDoc);
      return { doc: rawDoc, smiles };
    }
    const q =
      (typeof body.smiles === 'string' && body.smiles.trim()) ||
      (typeof body.query === 'string' && body.query.trim()) ||
      'CC(=O)Oc1ccccc1C(=O)O';
    const parsed = parseSmilesToChemDoc(q);
    return { doc: parsed, smiles: exportChemDocToSmiles(parsed) || q };
  }

  async function fetchPubChemProperties(
    smiles: string,
    timeoutMs: number
  ): Promise<{
    mw?: number;
    exactMass?: number;
    xlogp3?: number;
    tpsa?: number;
    hbd?: number;
    hba?: number;
    rotatableBonds?: number;
    inChIKey?: string;
    iupacName?: string;
    cid?: number;
    experimental?: PubChemExperimentalExtras;
  } | null> {
    const cleanSmiles = smiles.trim();
    if (!cleanSmiles || cleanSmiles.length > 260) return null;
    try {
      const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/${encodeURIComponent(
        cleanSmiles
      )}/property/MolecularWeight,ExactMass,XLogP,TPSA,HBondDonorCount,HBondAcceptorCount,RotatableBondCount,InChIKey,IUPACName/JSON`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(Math.min(timeoutMs, 3600)) });
      if (!resp.ok) return null;
      const json = (await resp.json()) as {
        PropertyTable?: { Properties?: Array<Record<string, unknown>> };
      };
      const row = json?.PropertyTable?.Properties?.[0];
      if (!row) return null;
      const cid = typeof row.CID === 'number' ? row.CID : undefined;

      // Best-effort experimental physical properties via PUG-View (non-blocking fast timeout)
      let experimental: PubChemExperimentalExtras | undefined;
      if (cid) {
        try {
          const viewResp = await fetch(
            `https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/${cid}/JSON?heading=Experimental+Properties`,
            { signal: AbortSignal.timeout(2200) }
          );
          if (viewResp.ok) {
            const viewJson = (await viewResp.json()) as { Record?: unknown };
            if (viewJson?.Record) {
              experimental = {
                meltingPoint: extractFirstPugViewString(viewJson.Record, /Melting Point/i),
                boilingPoint: extractFirstPugViewString(viewJson.Record, /Boiling Point/i),
                pKa: extractFirstPugViewString(viewJson.Record, /Dissociation Constants/i),
                density: extractFirstPugViewString(viewJson.Record, /Density/i),
                solubility: extractFirstPugViewString(viewJson.Record, /Solubility/i),
              };
            }
          }
        } catch {
          // Optional PUG-View experimental enrichment failed; keep PUG-REST data cleanly
        }
      }

      const toNum = (v: unknown): number | undefined => {
        if (typeof v === 'number' && Number.isFinite(v)) return v;
        if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
        return undefined;
      };

      return {
        cid,
        mw: toNum(row.MolecularWeight),
        exactMass: toNum(row.ExactMass),
        xlogp3: toNum(row.XLogP),
        tpsa: toNum(row.TPSA),
        hbd: toNum(row.HBondDonorCount),
        hba: toNum(row.HBondAcceptorCount),
        rotatableBonds: toNum(row.RotatableBondCount),
        inChIKey: typeof row.InChIKey === 'string' ? row.InChIKey : undefined,
        iupacName: typeof row.IUPACName === 'string' ? row.IUPACName : undefined,
        experimental,
      };
    } catch {
      return null;
    }
  }

  async function queryProperties(body: Record<string, unknown>): Promise<ChemPropertiesResult> {
    const { doc, smiles } = coerceChemDoc(body);
    const localProps = computeLocalChemProperties(doc);
    const cacheKey = `${smiles}|${config.enablePrivateServer}|${config.allowPublicFallback}|${config.enablePubChem}`;
    const cached = propsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const fieldSources: Record<string, ChemPropertySourceTier> = {
      molecularWeight: 'theoretical',
      exactMass: 'theoretical',
      xlogp3: 'theoretical',
      tpsa: 'theoretical',
      hbd: 'theoretical',
      hba: 'theoretical',
      rotatableBonds: 'theoretical',
    };

    let merged: ChemPropertiesResult = { ...localProps, fieldSources };

    // 1. Private Lab API
    if (config.enablePrivateServer && config.privateBaseUrl) {
      try {
        const safeUrl = assertSafeExternalUrl(config.privateBaseUrl);
        const endpoint = `${safeUrl.origin}${safeUrl.pathname.replace(/\/+$/, '')}${config.propertiesPath}`;
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: buildPrivateAuthHeaders(),
          body: JSON.stringify({ smiles, formula: localProps.formula }),
          signal: AbortSignal.timeout(config.timeoutMs),
        });
        if (resp.ok) {
          const priv = (await resp.json()) as Partial<ChemPropertiesResult>;
          merged = {
            ...merged,
            ...priv,
            formula: priv.formula || merged.formula,
            unicodeFormula: priv.unicodeFormula || merged.unicodeFormula,
            smiles: priv.smiles || smiles,
            sourceTier: 'private_api',
            sourceLabel: 'Private Lab API',
            fieldSources: {
              ...fieldSources,
              molecularWeight: 'private_api',
              xlogp3: 'private_api',
              tpsa: 'private_api',
              meltingPoint: priv.meltingPoint ? 'private_api' : 'theoretical',
            },
          };
          propsCache.set(cacheKey, { value: merged, expiresAt: Date.now() + CACHE_TTL_MS });
          return merged;
        }
      } catch {
        // Fall through to public fallback if permitted
      }
    }

    // 2. Public PubChem PUG-REST + PUG-View Fallback
    if (config.allowPublicFallback && config.enablePubChem && smiles) {
      const pc = await fetchPubChemProperties(smiles, config.timeoutMs);
      if (pc) {
        if (pc.iupacName) {
          iupacCache.set(smiles, {
            value: { name: pc.iupacName, source: 'pubchem' },
            expiresAt: Date.now() + CACHE_TTL_MS,
          });
        }
        const nextFieldSources: Record<string, ChemPropertySourceTier> = { ...fieldSources };
        if (pc.mw !== undefined) nextFieldSources.molecularWeight = 'pubchem';
        if (pc.exactMass !== undefined) nextFieldSources.exactMass = 'pubchem';
        if (pc.xlogp3 !== undefined) nextFieldSources.xlogp3 = 'pubchem';
        if (pc.tpsa !== undefined) nextFieldSources.tpsa = 'pubchem';
        if (pc.hbd !== undefined) nextFieldSources.hbd = 'pubchem';
        if (pc.hba !== undefined) nextFieldSources.hba = 'pubchem';
        if (pc.rotatableBonds !== undefined) nextFieldSources.rotatableBonds = 'pubchem';
        if (pc.experimental?.meltingPoint) nextFieldSources.meltingPoint = 'pubchem';
        if (pc.experimental?.boilingPoint) nextFieldSources.boilingPoint = 'pubchem';
        if (pc.experimental?.pKa) nextFieldSources.pKa = 'pubchem';

        const mw = pc.mw ?? merged.molecularWeight;
        const xlogp3 = pc.xlogp3 ?? merged.xlogp3;
        const hbd = pc.hbd ?? merged.hbd;
        const hba = pc.hba ?? merged.hba;
        let violations = 0;
        if (mw > 500) violations += 1;
        if (xlogp3 > 5) violations += 1;
        if (hbd > 5) violations += 1;
        if (hba > 10) violations += 1;

        merged = {
          ...merged,
          molecularWeight: Number(mw.toFixed(2)),
          exactMass: pc.exactMass !== undefined ? Number(pc.exactMass.toFixed(4)) : merged.exactMass,
          xlogp3: Number(xlogp3.toFixed(2)),
          tpsa: pc.tpsa !== undefined ? Number(pc.tpsa.toFixed(1)) : merged.tpsa,
          hbd,
          hba,
          rotatableBonds: pc.rotatableBonds ?? merged.rotatableBonds,
          lipinskiPass: violations <= 1,
          lipinskiViolations: violations,
          meltingPoint: pc.experimental?.meltingPoint ?? merged.meltingPoint,
          boilingPoint: pc.experimental?.boilingPoint ?? merged.boilingPoint,
          pKa: pc.experimental?.pKa ?? merged.pKa,
          density: pc.experimental?.density ?? merged.density,
          solubility: pc.experimental?.solubility ?? merged.solubility,
          inChIKey: pc.inChIKey ?? merged.inChIKey,
          cid: pc.cid ?? merged.cid,
          sourceTier: 'pubchem',
          sourceLabel: 'PubChem PUG-REST / PUG-View',
          fieldSources: nextFieldSources,
        };
      }
    }

    propsCache.set(cacheKey, { value: merged, expiresAt: Date.now() + CACHE_TTL_MS });
    return merged;
  }

  async function querySpectra(body: Record<string, unknown>): Promise<ChemSpectraBundle> {
    const { doc, smiles } = coerceChemDoc(body);
    const localBundle = predictChemSpectra(doc);

    // 1. Optional Private Spectral Library API
    if (config.enablePrivateServer && config.privateBaseUrl) {
      try {
        const safeUrl = assertSafeExternalUrl(config.privateBaseUrl);
        const endpoint = `${safeUrl.origin}${safeUrl.pathname.replace(/\/+$/, '')}${config.spectraPath}`;
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: buildPrivateAuthHeaders(),
          body: JSON.stringify({ smiles, formula: localBundle.formula }),
          signal: AbortSignal.timeout(config.timeoutMs),
        });
        if (resp.ok) {
          const priv = (await resp.json()) as Partial<ChemSpectraBundle>;
          return {
            ...localBundle,
            h_nmr: priv.h_nmr ? { ...priv.h_nmr, tier: 'database' } : localBundle.h_nmr,
            c_nmr: priv.c_nmr ? { ...priv.c_nmr, tier: 'database' } : localBundle.c_nmr,
            ms: priv.ms ? { ...priv.ms, tier: 'database' } : localBundle.ms,
            ir: priv.ir ? { ...priv.ir, tier: 'database' } : localBundle.ir,
            raman: priv.raman ? { ...priv.raman, tier: 'database' } : localBundle.raman,
          };
        }
      } catch {
        // Fallback to deterministic local scientific spectra model
      }
    }

    return localBundle;
  }

  async function queryIupac(body: Record<string, unknown>): Promise<BilingualIupacResult> {
    const rawLocale = typeof body.locale === 'string' ? (body.locale as SupportedLocale) : 'en';
    const locale: SupportedLocale = VALID_LOCALES.has(rawLocale) ? rawLocale : 'en';
    const { doc, smiles } = coerceChemDoc(body);

    // STRICT VALIDATION GATE FIRST — never fabricate IUPAC names for chemically invalid structures!
    const validation = validateChemStructure(doc);
    if (!validation.valid) {
      return resolveBilingualIupac(doc, locale);
    }

    let externalCanonical: string | null = null;
    let externalSource: IupacSourceTier | undefined;

    const cached = iupacCache.get(smiles);
    if (cached && cached.expiresAt > Date.now()) {
      externalCanonical = cached.value.name;
      externalSource = cached.value.source;
    }

    // 1. Private API
    if (!externalCanonical && config.enablePrivateServer && config.privateBaseUrl) {
      try {
        const safeUrl = assertSafeExternalUrl(config.privateBaseUrl);
        const endpoint = `${safeUrl.origin}${safeUrl.pathname.replace(/\/+$/, '')}${config.iupacPath}`;
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: buildPrivateAuthHeaders(),
          body: JSON.stringify({ smiles, locale }),
          signal: AbortSignal.timeout(config.timeoutMs),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { canonicalEnglish?: string; iupacName?: string };
          const name = (data.canonicalEnglish || data.iupacName || '').trim();
          if (name) {
            externalCanonical = name;
            externalSource = 'private_api';
          }
        }
      } catch {
        // fallback below
      }
    }

    // 2. PubChem IUPACName
    if (!externalCanonical && config.allowPublicFallback && config.enablePubChem && smiles) {
      try {
        const resp = await fetch(
          `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/${encodeURIComponent(
            smiles
          )}/property/IUPACName/JSON`,
          { signal: AbortSignal.timeout(Math.min(config.timeoutMs, 3000)) }
        );
        if (resp.ok) {
          const json = (await resp.json()) as {
            PropertyTable?: { Properties?: Array<{ IUPACName?: string }> };
          };
          const name = json?.PropertyTable?.Properties?.[0]?.IUPACName?.trim();
          if (name) {
            externalCanonical = name;
            externalSource = 'pubchem';
            iupacCache.set(smiles, {
              value: { name, source: 'pubchem' },
              expiresAt: Date.now() + CACHE_TTL_MS,
            });
          }
        }
      } catch {
        // fallback below
      }
    }

    // 3. NCI CACTUS IUPAC Name Resolver
    if (!externalCanonical && config.allowPublicFallback && config.enableNciCactus && smiles) {
      try {
        const resp = await fetch(
          `https://cactus.nci.nih.gov/chemical/structure/${encodeURIComponent(smiles)}/iupac_name`,
          { signal: AbortSignal.timeout(Math.min(config.timeoutMs, 2800)) }
        );
        if (resp.ok) {
          const text = (await resp.text()).trim();
          if (text && !text.startsWith('<') && text.length < 220) {
            externalCanonical = text.split('\n')[0].trim();
            externalSource = 'cactus';
            iupacCache.set(smiles, {
              value: { name: externalCanonical, source: 'cactus' },
              expiresAt: Date.now() + CACHE_TTL_MS,
            });
          }
        }
      } catch {
        // fallback to local systematic engine
      }
    }

    const resolvedExtSource =
      externalSource === 'private_api' || externalSource === 'pubchem' || externalSource === 'cactus'
        ? externalSource
        : undefined;
    return resolveBilingualIupac(doc, locale, externalCanonical, resolvedExtSource);
  }

  const crystalCache = new Map<string, CacheEntry<CrystalLookupResponse>>();

  function convertOptimadeToCrystal(
    item: Record<string, unknown>,
    queryFormula: string
  ): CrystalStructure | null {
    const attrs = (item.attributes ?? {}) as Record<string, unknown>;
    const vectors = attrs.lattice_vectors as number[][] | undefined;
    const positions = attrs.cartesian_site_positions as number[][] | undefined;
    const speciesAtSites = attrs.species_at_sites as string[] | undefined;
    if (!Array.isArray(vectors) || vectors.length !== 3 || !Array.isArray(positions) || !Array.isArray(speciesAtSites)) {
      return null;
    }
    const len = (v: number[]) => Math.hypot(v[0] || 0, v[1] || 0, v[2] || 0);
    const dot = (u: number[], v: number[]) => (u[0] || 0) * (v[0] || 0) + (u[1] || 0) * (v[1] || 0) + (u[2] || 0) * (v[2] || 0);
    const a = len(vectors[0]);
    const b = len(vectors[1]);
    const c = len(vectors[2]);
    if (a < 1.5 || b < 1.5 || c < 1.5) return null;

    const clampCos = (v: number) => Math.max(-0.99, Math.min(0.99, v));
    const rad2deg = 180 / Math.PI;
    const alpha = Math.acos(clampCos(dot(vectors[1], vectors[2]) / (b * c))) * rad2deg;
    const beta = Math.acos(clampCos(dot(vectors[0], vectors[2]) / (a * c))) * rad2deg;
    const gamma = Math.acos(clampCos(dot(vectors[0], vectors[1]) / (a * b))) * rad2deg;

    // Invert 3x3 lattice matrix (rows = aVec, bVec, cVec) to convert Cartesian -> fractional
    const m = [vectors[0], vectors[1], vectors[2]];
    const det =
      m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
      m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
      m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    if (Math.abs(det) < 1e-6) return null;

    const invDet = 1 / det;
    const inv = [
      [
        (m[1][1] * m[2][2] - m[1][2] * m[2][1]) * invDet,
        (m[0][2] * m[2][1] - m[0][1] * m[2][2]) * invDet,
        (m[0][1] * m[1][2] - m[0][2] * m[1][1]) * invDet,
      ],
      [
        (m[1][2] * m[2][0] - m[1][0] * m[2][2]) * invDet,
        (m[0][0] * m[2][2] - m[0][2] * m[2][0]) * invDet,
        (m[0][2] * m[1][0] - m[0][0] * m[1][2]) * invDet,
      ],
      [
        (m[1][0] * m[2][1] - m[1][1] * m[2][0]) * invDet,
        (m[0][1] * m[2][0] - m[0][0] * m[2][1]) * invDet,
        (m[0][0] * m[1][1] - m[0][1] * m[1][0]) * invDet,
      ],
    ];

    const sites = positions.slice(0, 128).map((pos, idx) => {
      const fx = pos[0] * inv[0][0] + pos[1] * inv[1][0] + pos[2] * inv[2][0];
      const fy = pos[0] * inv[0][1] + pos[1] * inv[1][1] + pos[2] * inv[2][1];
      const fz = pos[0] * inv[0][2] + pos[1] * inv[1][2] + pos[2] * inv[2][2];
      const rawEl = String(speciesAtSites[idx] || 'X').replace(/[^A-Za-z]/g, '');
      const el = rawEl ? rawEl[0].toUpperCase() + rawEl.slice(1, 2).toLowerCase() : 'C';
      const wrap = (v: number) => {
        const w = v - Math.floor(v);
        return w >= 1 - 1e-6 || Math.abs(w) < 1e-6 ? 0 : w;
      };
      return {
        label: `${el}${idx + 1}`,
        element: el,
        x: Number(wrap(fx).toFixed(6)),
        y: Number(wrap(fy).toFixed(6)),
        z: Number(wrap(fz).toFixed(6)),
        occupancy: 1.0,
      };
    });

    const codId = typeof item.id === 'string' ? `COD-${item.id}` : undefined;
    const formula =
      (typeof attrs.chemical_formula_reduced === 'string' && attrs.chemical_formula_reduced) ||
      (typeof attrs.chemical_formula_descriptive === 'string' && attrs.chemical_formula_descriptive) ||
      queryFormula;

    return {
      id: `cod-${String(item.id ?? Date.now())}`,
      name: `${formula} (${codId ?? 'COD'})`,
      formula,
      spaceGroup:
        (typeof attrs._cod_sg === 'string' && attrs._cod_sg) ||
        (typeof attrs.space_group_symbol === 'string' && attrs.space_group_symbol) ||
        'P 1',
      a: Number(a.toFixed(5)),
      b: Number(b.toFixed(5)),
      c: Number(c.toFixed(5)),
      alpha: Number(alpha.toFixed(3)),
      beta: Number(beta.toFixed(3)),
      gamma: Number(gamma.toFixed(3)),
      sites,
      alreadyExpanded: true,
      source: 'cod',
      externalId: codId,
    };
  }

  async function queryCrystalLookup(body: Record<string, unknown>): Promise<CrystalLookupResponse> {
    const rawQuery =
      typeof body.query === 'string'
        ? body.query
        : typeof body.formula === 'string'
          ? body.formula
          : '';
    const sanitized = rawQuery.trim().replace(/['"\\;\r\n\t]/g, '').slice(0, 80);
    if (!sanitized) {
      throw new Error('Crystal lookup query (formula, mineral name, or COD/MP ID) is required.');
    }

    const cacheKey = sanitized.toLowerCase();
    const cached = crystalCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    // 1. Optional Private Lab Crystal API (strict SSRF guard)
    if (config.enablePrivateServer && config.privateBaseUrl) {
      try {
        const safeBase = assertSafeExternalUrl(config.privateBaseUrl);
        const target = new URL('/crystal', `${safeBase.origin}${safeBase.pathname}`);
        const resp = await fetch(target.toString(), {
          method: 'POST',
          headers: buildPrivateAuthHeaders(),
          body: JSON.stringify({ query: sanitized }),
          signal: AbortSignal.timeout(Math.min(config.timeoutMs, 3500)),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            cifText?: string;
            externalId?: string;
            bandGapEv?: number | null;
            formationEnergyEv?: number | null;
          };
          if (typeof data.cifText === 'string' && data.cifText.includes('_cell_length_a')) {
            const parsed = parseCifText(data.cifText, sanitized);
            parsed.source = 'private_api';
            parsed.externalId = data.externalId;
            parsed.bandGapEv = data.bandGapEv ?? null;
            parsed.formationEnergyEv = data.formationEnergyEv ?? null;
            const out: CrystalLookupResponse = {
              crystal: parsed,
              cifText: data.cifText,
              sourceTier: 'private_api',
              sourceLabel: 'Private Lab Crystal API',
              externalId: data.externalId,
              bandGapEv: parsed.bandGapEv,
              formationEnergyEv: parsed.formationEnergyEv,
              query: sanitized,
              matched: true,
            };
            crystalCache.set(cacheKey, { value: out, expiresAt: Date.now() + CACHE_TTL_MS });
            return out;
          }
        }
      } catch {
        // fall through to Materials Project / COD / reference
      }
    }

    // 2. Materials Project API v2 (only if MATERIALS_PROJECT_API_KEY is configured in AES-256-GCM vault or env)
    const mpKey = getSecretWithEnvFallback('MATERIALS_PROJECT_API_KEY').value;
    if (mpKey) {
      try {
        const isMpId = /^mp-\d+$/i.test(sanitized);
        const mpUrl = isMpId
          ? `https://api.materialsproject.org/materials/summary/?material_ids=${encodeURIComponent(sanitized.toLowerCase())}&_limit=1`
          : `https://api.materialsproject.org/materials/summary/?formula=${encodeURIComponent(sanitized)}&_limit=1`;
        const resp = await fetch(mpUrl, {
          headers: {
            'X-API-KEY': mpKey,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(Math.min(config.timeoutMs, 3500)),
        });
        if (resp.ok) {
          const json = (await resp.json()) as {
            data?: Array<{
              material_id?: string;
              formula_pretty?: string;
              symmetry?: { symbol?: string; number?: number };
              band_gap?: number;
              formation_energy_per_atom?: number;
              structure?: {
                lattice?: { a?: number; b?: number; c?: number; alpha?: number; beta?: number; gamma?: number };
                sites?: Array<{ species?: Array<{ element?: string; occu?: number }>; abc?: [number, number, number] }>;
              };
            }>;
          };
          const doc = json?.data?.[0];
          const lat = doc?.structure?.lattice;
          const rawSites = doc?.structure?.sites;
          if (doc && lat && Array.isArray(rawSites) && rawSites.length > 0) {
            const sites = rawSites.slice(0, 128).map((s, idx) => {
              const sp0 = s.species?.[0];
              const el = sp0?.element || 'X';
              return {
                label: `${el}${idx + 1}`,
                element: el,
                x: Number((s.abc?.[0] ?? 0).toFixed(6)),
                y: Number((s.abc?.[1] ?? 0).toFixed(6)),
                z: Number((s.abc?.[2] ?? 0).toFixed(6)),
                occupancy: sp0?.occu ?? 1.0,
              };
            });
            const crystal: CrystalStructure = {
              id: `mp-${doc.material_id ?? Date.now()}`,
              name: `${doc.formula_pretty ?? sanitized} (${doc.material_id ?? 'MP'})`,
              formula: doc.formula_pretty ?? sanitized,
              spaceGroup: doc.symmetry?.symbol ?? 'P 1',
              spaceGroupNumber: doc.symmetry?.number,
              a: lat.a ?? 5,
              b: lat.b ?? 5,
              c: lat.c ?? 5,
              alpha: lat.alpha ?? 90,
              beta: lat.beta ?? 90,
              gamma: lat.gamma ?? 90,
              sites,
              alreadyExpanded: true,
              source: 'materials_project',
              externalId: doc.material_id,
              bandGapEv: typeof doc.band_gap === 'number' ? Number(doc.band_gap.toFixed(3)) : null,
              formationEnergyEv:
                typeof doc.formation_energy_per_atom === 'number'
                  ? Number(doc.formation_energy_per_atom.toFixed(3))
                  : null,
            };
            const out: CrystalLookupResponse = {
              crystal,
              cifText: exportCrystalToCif(crystal),
              sourceTier: 'materials_project',
              sourceLabel: 'Materials Project API',
              externalId: doc.material_id,
              bandGapEv: crystal.bandGapEv,
              formationEnergyEv: crystal.formationEnergyEv,
              query: sanitized,
              matched: true,
            };
            crystalCache.set(cacheKey, { value: out, expiresAt: Date.now() + CACHE_TTL_MS });
            return out;
          }
        }
      } catch {
        // fall through to COD OPTIMADE
      }
    }

    // 3. Public COD OPTIMADE API (free, no key required)
    if (config.allowPublicFallback && config.enableCodOptimade) {
      try {
        const cleanFormula = sanitized.replace(/[^A-Za-z0-9]/g, '');
        if (cleanFormula) {
          const filterExpr = `chemical_formula_reduced="${cleanFormula}"`;
          const codUrl = `https://www.crystallography.net/cod/optimade/v1/structures?filter=${encodeURIComponent(
            filterExpr
          )}&page_limit=1`;
          const resp = await fetch(codUrl, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(Math.min(config.timeoutMs, 3500)),
          });
          if (resp.ok) {
            const json = (await resp.json()) as { data?: Array<Record<string, unknown>> };
            const first = json?.data?.[0];
            if (first) {
              const converted = convertOptimadeToCrystal(first, cleanFormula);
              if (converted) {
                const out: CrystalLookupResponse = {
                  crystal: converted,
                  cifText: exportCrystalToCif(converted),
                  sourceTier: 'cod',
                  sourceLabel: 'COD OPTIMADE (Open)',
                  externalId: converted.externalId,
                  bandGapEv: null,
                  formationEnergyEv: null,
                  query: sanitized,
                  matched: true,
                };
                crystalCache.set(cacheKey, { value: out, expiresAt: Date.now() + CACHE_TTL_MS });
                return out;
              }
            }
          }
        }
      } catch {
        // fall through to built-in reference fallback
      }
    }

    // 4. Built-in Standard Crystallographic Reference Fallback
    const matchedRef = matchBuiltinCrystalByQuery(sanitized);
    const fallbackCrystal = matchedRef ?? getBuiltinCrystalPreset('mnco2o4');
    fallbackCrystal.source = 'reference';
    const out: CrystalLookupResponse = {
      crystal: fallbackCrystal,
      cifText: exportCrystalToCif(fallbackCrystal),
      sourceTier: 'reference',
      sourceLabel: matchedRef ? 'Reference Crystal Library' : 'Reference Library (Default)',
      externalId: fallbackCrystal.externalId,
      bandGapEv: fallbackCrystal.bandGapEv ?? null,
      formationEnergyEv: fallbackCrystal.formationEnergyEv ?? null,
      query: sanitized,
      matched: Boolean(matchedRef),
    };
    return out;
  }

  return {
    getMaskedSettings,
    saveSettings,
    testPrivateConnection,
    queryProperties,
    querySpectra,
    queryIupac,
    queryCrystalLookup,
  };
}

export type ChemIntelService = ReturnType<typeof createChemIntelService>;

export function registerChemIntelRoutes(app: Express, service: ChemIntelService): void {
  app.get('/api/v1/settings/private-apis', (_req: Request, res: Response) => {
    res.json(service.getMaskedSettings());
  });

  app.post('/api/v1/settings/private-apis', (req: Request, res: Response) => {
    try {
      const updated = service.saveSettings((req.body ?? {}) as Record<string, unknown>);
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid private API configuration.',
      });
    }
  });

  app.post('/api/v1/settings/private-apis/test', async (req: Request, res: Response) => {
    try {
      const override =
        typeof req.body?.privateBaseUrl === 'string' ? req.body.privateBaseUrl : undefined;
      const result = await service.testPrivateConnection(override);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        target: '',
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    }
  });

  app.post('/api/v1/chem/properties', async (req: Request, res: Response) => {
    try {
      const result = await service.queryProperties((req.body ?? {}) as Record<string, unknown>);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to compute chemical properties.',
      });
    }
  });

  app.post('/api/v1/chem/spectra', async (req: Request, res: Response) => {
    try {
      const result = await service.querySpectra((req.body ?? {}) as Record<string, unknown>);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to compute chemical spectra.',
      });
    }
  });

  app.post('/api/v1/chem/iupac', async (req: Request, res: Response) => {
    try {
      const result = await service.queryIupac((req.body ?? {}) as Record<string, unknown>);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to resolve IUPAC name.',
      });
    }
  });

  app.post('/api/v1/chem/crystal-lookup', async (req: Request, res: Response) => {
    try {
      const result = await service.queryCrystalLookup((req.body ?? {}) as Record<string, unknown>);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to look up inorganic crystal structure.',
      });
    }
  });
}
