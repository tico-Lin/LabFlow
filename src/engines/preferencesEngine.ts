// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v15.0 — Global Settings & Preferences Engine
 * Persists user workspace preferences (General, Drawing/ChemDraw, Private API routing)
 * to localStorage['labflow.v15.preferences'] and broadcasts live updates to all open workstations.
 * Note: Secret API keys are NEVER stored here — they live exclusively in the server-side
 * AES-256-GCM encrypted vault (data/vault/cloud_vault.enc.json).
 */

import type { ChemStylePreset } from './chemDrawEngine';

export const PREFERENCES_STORAGE_KEY = 'labflow.v15.preferences';

export type DefaultLayoutPref = 'tabbed' | 'tile-split';
export type ChartLocaleLockPref = 'follow-ui' | 'en-journal';
export type AutoSaveIntervalPref = 0 | 30 | 120 | 300;
export type HomeContextPreset = 'course' | 'research' | 'engineering';
export type ChemTemplateClickMode = 'replace' | 'append';
export type DelocalizedArcStylePref = 'dashed' | 'solid';
export type PrivateApiAuthMode = 'bearer' | 'x-api-key';

export interface GeneralPreferences {
  defaultLayout: DefaultLayoutPref;
  chartLocaleLock: ChartLocaleLockPref;
  autoSaveSec: AutoSaveIntervalPref;
  homePreset: HomeContextPreset;
}

export interface ChemDrawPreferences {
  templateClickMode: ChemTemplateClickMode;
  autoTintAppended: boolean;
  appendPalette: string[];
  defaultStyle: ChemStylePreset;
  bondLengthScale: number; // 0.85 .. 1.35
  colorHeteroatoms: boolean;
  delocalizedArcStyle: DelocalizedArcStylePref;
}

export interface PrivateApiPreferences {
  enablePrivateServer: boolean;
  priorityOrder: Array<'private' | 'pubchem' | 'cactus' | 'local'>;
  privateBaseUrl: string;
  authMode: PrivateApiAuthMode;
  propertiesPath: string;
  spectraPath: string;
  iupacPath: string;
  allowPublicFallback: boolean;
  enablePubChem: boolean;
  enableNciCactus: boolean;
  enableMassBankNmrShiftDb: boolean;
  enableCodOptimade: boolean;
  timeoutMs: number;
}

export interface LabFlowPreferences {
  version: 1;
  general: GeneralPreferences;
  chemdraw: ChemDrawPreferences;
  privateApis: PrivateApiPreferences;
}

export const DEFAULT_APPEND_PALETTE: string[] = [
  '#1d4ed8', // Cobalt Blue
  '#047857', // Emerald Green
  '#7c3aed', // Royal Violet
  '#c2410c', // Burnt Orange
];

export function createDefaultPreferences(): LabFlowPreferences {
  return {
    version: 1,
    general: {
      defaultLayout: 'tabbed',
      chartLocaleLock: 'follow-ui',
      autoSaveSec: 120,
      homePreset: 'course',
    },
    chemdraw: {
      templateClickMode: 'replace',
      autoTintAppended: true,
      appendPalette: [...DEFAULT_APPEND_PALETTE],
      defaultStyle: 'acs-1996',
      bondLengthScale: 1.0,
      colorHeteroatoms: true,
      delocalizedArcStyle: 'dashed',
    },
    privateApis: {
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
      timeoutMs: 4500,
    },
  };
}

export interface PreferencesStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type PreferencesListener = (prefs: LabFlowPreferences) => void;
const listeners = new Set<PreferencesListener>();

function getDefaultStorage(): PreferencesStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore private-mode storage errors
  }
  return null;
}

function mergePreferences(raw: unknown): LabFlowPreferences {
  const defaults = createDefaultPreferences();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Partial<LabFlowPreferences>;
  const gen = (obj.general ?? {}) as Partial<GeneralPreferences>;
  const cd = (obj.chemdraw ?? {}) as Partial<ChemDrawPreferences>;
  const api = (obj.privateApis ?? {}) as Partial<PrivateApiPreferences>;

  const validLayout: DefaultLayoutPref =
    gen.defaultLayout === 'tile-split' ? 'tile-split' : 'tabbed';
  const validChartLock: ChartLocaleLockPref =
    gen.chartLocaleLock === 'en-journal' ? 'en-journal' : 'follow-ui';
  const validAutoSave: AutoSaveIntervalPref =
    gen.autoSaveSec === 0 || gen.autoSaveSec === 30 || gen.autoSaveSec === 120 || gen.autoSaveSec === 300
      ? gen.autoSaveSec
      : defaults.general.autoSaveSec;
  const validHomePreset: HomeContextPreset =
    gen.homePreset === 'research' || gen.homePreset === 'engineering' || gen.homePreset === 'course'
      ? gen.homePreset
      : defaults.general.homePreset;

  const validTemplateMode: ChemTemplateClickMode =
    cd.templateClickMode === 'append' ? 'append' : 'replace';
  const validStyle: ChemStylePreset =
    cd.defaultStyle === 'rsc' || cd.defaultStyle === 'dark-beamline' ? cd.defaultStyle : 'acs-1996';
  const validArcStyle: DelocalizedArcStylePref =
    cd.delocalizedArcStyle === 'solid' ? 'solid' : 'dashed';
  const palette =
    Array.isArray(cd.appendPalette) && cd.appendPalette.length >= 2 && cd.appendPalette.every((c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))
      ? [...cd.appendPalette]
      : [...DEFAULT_APPEND_PALETTE];
  const scale =
    typeof cd.bondLengthScale === 'number' && Number.isFinite(cd.bondLengthScale)
      ? Math.max(0.85, Math.min(1.35, Number(cd.bondLengthScale.toFixed(2))))
      : 1.0;

  const authMode: PrivateApiAuthMode = api.authMode === 'x-api-key' ? 'x-api-key' : 'bearer';
  const timeoutMs =
    typeof api.timeoutMs === 'number' && Number.isFinite(api.timeoutMs)
      ? Math.max(1000, Math.min(10000, Math.round(api.timeoutMs)))
      : defaults.privateApis.timeoutMs;

  const sanitizePath = (p: unknown, fallback: string) => {
    if (typeof p !== 'string' || !p.trim()) return fallback;
    const trimmed = p.trim();
    return trimmed.startsWith('/') ? trimmed.slice(0, 120) : `/${trimmed.slice(0, 120)}`;
  };

  return {
    version: 1,
    general: {
      defaultLayout: validLayout,
      chartLocaleLock: validChartLock,
      autoSaveSec: validAutoSave,
      homePreset: validHomePreset,
    },
    chemdraw: {
      templateClickMode: validTemplateMode,
      autoTintAppended: typeof cd.autoTintAppended === 'boolean' ? cd.autoTintAppended : defaults.chemdraw.autoTintAppended,
      appendPalette: palette,
      defaultStyle: validStyle,
      bondLengthScale: scale,
      colorHeteroatoms: typeof cd.colorHeteroatoms === 'boolean' ? cd.colorHeteroatoms : defaults.chemdraw.colorHeteroatoms,
      delocalizedArcStyle: validArcStyle,
    },
    privateApis: {
      enablePrivateServer: Boolean(api.enablePrivateServer),
      priorityOrder:
        Array.isArray(api.priorityOrder) && api.priorityOrder.length > 0
          ? (api.priorityOrder.filter((x) => x === 'private' || x === 'pubchem' || x === 'cactus' || x === 'local') as PrivateApiPreferences['priorityOrder'])
          : [...defaults.privateApis.priorityOrder],
      privateBaseUrl: typeof api.privateBaseUrl === 'string' ? api.privateBaseUrl.trim().slice(0, 260) : '',
      authMode,
      propertiesPath: sanitizePath(api.propertiesPath, '/properties'),
      spectraPath: sanitizePath(api.spectraPath, '/spectra'),
      iupacPath: sanitizePath(api.iupacPath, '/iupac'),
      allowPublicFallback:
        typeof api.allowPublicFallback === 'boolean' ? api.allowPublicFallback : defaults.privateApis.allowPublicFallback,
      enablePubChem: typeof api.enablePubChem === 'boolean' ? api.enablePubChem : defaults.privateApis.enablePubChem,
      enableNciCactus: typeof api.enableNciCactus === 'boolean' ? api.enableNciCactus : defaults.privateApis.enableNciCactus,
      enableMassBankNmrShiftDb:
        typeof api.enableMassBankNmrShiftDb === 'boolean'
          ? api.enableMassBankNmrShiftDb
          : defaults.privateApis.enableMassBankNmrShiftDb,
      enableCodOptimade:
        typeof api.enableCodOptimade === 'boolean'
          ? api.enableCodOptimade
          : defaults.privateApis.enableCodOptimade,
      timeoutMs,
    },
  };
}

let inMemoryCache: LabFlowPreferences | null = null;

export function loadPreferences(storage?: PreferencesStorageLike | null): LabFlowPreferences {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (store) {
    try {
      const raw = store.getItem(PREFERENCES_STORAGE_KEY);
      if (raw) {
        const parsed = mergePreferences(JSON.parse(raw));
        if (storage === undefined) inMemoryCache = parsed;
        return parsed;
      }
    } catch {
      // ignore corrupted storage
    }
  }
  if (storage === undefined && inMemoryCache) {
    return inMemoryCache;
  }
  return createDefaultPreferences();
}

export function savePreferences(
  next: LabFlowPreferences,
  storage?: PreferencesStorageLike | null
): LabFlowPreferences {
  const normalized = mergePreferences(next);
  if (storage === undefined) {
    inMemoryCache = normalized;
  }
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (store) {
    try {
      store.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
  }
  for (const listener of listeners) {
    try {
      listener(normalized);
    } catch {
      // isolate listener errors
    }
  }
  return normalized;
}

export interface PartialPreferencesUpdate {
  general?: Partial<GeneralPreferences>;
  chemdraw?: Partial<ChemDrawPreferences>;
  privateApis?: Partial<PrivateApiPreferences>;
}

export function updatePreferences(
  patch: PartialPreferencesUpdate,
  storage?: PreferencesStorageLike | null
): LabFlowPreferences {
  const current = loadPreferences(storage);
  const merged: LabFlowPreferences = {
    version: 1,
    general: { ...current.general, ...(patch.general ?? {}) },
    chemdraw: { ...current.chemdraw, ...(patch.chemdraw ?? {}) },
    privateApis: { ...current.privateApis, ...(patch.privateApis ?? {}) },
  };
  return savePreferences(merged, storage);
}

export function resetPreferences(storage?: PreferencesStorageLike | null): LabFlowPreferences {
  return savePreferences(createDefaultPreferences(), storage);
}

export function subscribePreferences(listener: PreferencesListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function pickNextAppendColor(
  usedColors: string[],
  palette: string[] = DEFAULT_APPEND_PALETTE
): string {
  const cleanPalette = palette.length > 0 ? palette : DEFAULT_APPEND_PALETTE;
  const usedSet = new Set(usedColors.map((c) => c.toLowerCase()));
  for (const col of cleanPalette) {
    if (!usedSet.has(col.toLowerCase())) return col;
  }
  return cleanPalette[usedColors.length % cleanPalette.length];
}
