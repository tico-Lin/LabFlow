// SPDX-License-Identifier: GPL-3.0-or-later
import type { WorkspaceToolId } from './homeLayoutEngine';

export type AppCategoryId = 'core_data' | 'authoring' | 'science_pro' | 'media_cad';

export type DomainPackId = 'materials_chem' | 'bio_stats' | 'engineering' | 'all_installed';

export type AppStoreToolId = WorkspaceToolId;

export interface LabFlowAppManifest {
  id: AppStoreToolId;
  category: AppCategoryId;
  nameKey: string;
  descKey: string;
  icon: string;
  defaultEnabled: boolean;
  status: 'installed' | 'available' | 'coming_soon';
  supportsMultiInstance: boolean;
  packs: DomainPackId[];
  version: string;
  accentClass: string;
}

export interface DomainPackPreset {
  id: DomainPackId;
  nameKey: string;
  descKey: string;
  enabledAppIds: WorkspaceToolId[];
}

export const ENABLED_APPS_STORAGE_KEY = 'labflow.v95.enabledApps';

export interface SimpleKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const APP_STORE_MANIFESTS: LabFlowAppManifest[] = [
  // Core Data & Plotting
  {
    id: 'workbench',
    category: 'core_data',
    nameKey: 'appStore.apps.workbench.name',
    descKey: 'appStore.apps.workbench.desc',
    icon: '⚗',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'engineering', 'all_installed'],
    version: 'v9.2',
    accentClass: 'border-blue-200 bg-blue-50 text-blue-800',
  },
  {
    id: 'spreadsheet',
    category: 'core_data',
    nameKey: 'appStore.apps.spreadsheet.name',
    descKey: 'appStore.apps.spreadsheet.desc',
    icon: '⊞',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'bio_stats', 'engineering', 'all_installed'],
    version: 'v9.1',
    accentClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  {
    id: 'graph_studio',
    category: 'core_data',
    nameKey: 'appStore.apps.graph_studio.name',
    descKey: 'appStore.apps.graph_studio.desc',
    icon: '📈',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'bio_stats', 'engineering', 'all_installed'],
    version: 'v9.0',
    accentClass: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  },
  {
    id: 'code_studio',
    category: 'core_data',
    nameKey: 'appStore.apps.code_studio.name',
    descKey: 'appStore.apps.code_studio.desc',
    icon: '⌘',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'engineering', 'all_installed'],
    version: 'v9.2',
    accentClass: 'border-violet-200 bg-violet-50 text-violet-800',
  },

  // Authoring & Publishing (4-Way Decoupled Suite)
  {
    id: 'eln_lims',
    category: 'authoring',
    nameKey: 'appStore.apps.eln_lims.name',
    descKey: 'appStore.apps.eln_lims.desc',
    icon: '📝',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'bio_stats', 'engineering', 'all_installed'],
    version: 'v9.5',
    accentClass: 'border-slate-300 bg-slate-100 text-slate-800',
  },
  {
    id: 'word_docs',
    category: 'authoring',
    nameKey: 'appStore.apps.word_docs.name',
    descKey: 'appStore.apps.word_docs.desc',
    icon: '📄',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['bio_stats', 'engineering', 'all_installed'],
    version: 'v9.5',
    accentClass: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  {
    id: 'manuscripts',
    category: 'authoring',
    nameKey: 'appStore.apps.manuscripts.name',
    descKey: 'appStore.apps.manuscripts.desc',
    icon: '📐',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'engineering', 'all_installed'],
    version: 'v9.5',
    accentClass: 'border-teal-200 bg-teal-50 text-teal-800',
  },
  {
    id: 'slides_poster',
    category: 'authoring',
    nameKey: 'appStore.apps.slides_poster.name',
    descKey: 'appStore.apps.slides_poster.desc',
    icon: '🎨',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'bio_stats', 'engineering', 'all_installed'],
    version: 'v9.5',
    accentClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },

  // Science Pro Modules
  {
    id: 'chem_sketch',
    category: 'science_pro',
    nameKey: 'appStore.apps.chem_sketch.name',
    descKey: 'appStore.apps.chem_sketch.desc',
    icon: '⬡',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'all_installed'],
    version: 'v8.2',
    accentClass: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  },
  {
    id: 'image_editor',
    category: 'science_pro',
    nameKey: 'appStore.apps.image_editor.name',
    descKey: 'appStore.apps.image_editor.desc',
    icon: '🔬',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'bio_stats', 'all_installed'],
    version: 'v9.2',
    accentClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  {
    id: 'starmap',
    category: 'science_pro',
    nameKey: 'appStore.apps.starmap.name',
    descKey: 'appStore.apps.starmap.desc',
    icon: '✦',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: false,
    packs: ['materials_chem', 'bio_stats', 'engineering', 'all_installed'],
    version: 'v7.2',
    accentClass: 'border-purple-200 bg-purple-50 text-purple-800',
  },

  // Creative & Publication Imaging Workstation (v11.0 Installed)
  {
    id: 'photo_studio',
    category: 'media_cad',
    nameKey: 'appStore.apps.photo_studio.name',
    descKey: 'appStore.apps.photo_studio.desc',
    icon: '🖌',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['materials_chem', 'all_installed'],
    version: 'v11.0',
    accentClass: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-800',
  },
  {
    id: 'cad_studio',
    category: 'media_cad',
    nameKey: 'appStore.apps.cad_studio.name',
    descKey: 'appStore.apps.cad_studio.desc',
    icon: '🧊',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['engineering', 'all_installed'],
    version: 'v12.0',
    accentClass: 'border-orange-200 bg-orange-50 text-orange-800',
  },
  {
    id: 'video_director',
    category: 'media_cad',
    nameKey: 'appStore.apps.video_director.name',
    descKey: 'appStore.apps.video_director.desc',
    icon: '🎬',
    defaultEnabled: true,
    status: 'installed',
    supportsMultiInstance: true,
    packs: ['all_installed'],
    version: 'v13.0',
    accentClass: 'border-rose-200 bg-rose-50 text-rose-800',
  },
];

export const INSTALLABLE_APP_IDS: WorkspaceToolId[] = APP_STORE_MANIFESTS.filter(
  (m) => m.status === 'installed'
).map((m) => m.id as WorkspaceToolId);

export const DEFAULT_ENABLED_APPS: WorkspaceToolId[] = APP_STORE_MANIFESTS.filter(
  (m) => m.status === 'installed' && m.defaultEnabled
).map((m) => m.id as WorkspaceToolId);

export const DOMAIN_PACKS: DomainPackPreset[] = [
  {
    id: 'materials_chem',
    nameKey: 'appStore.packs.materials_chem.name',
    descKey: 'appStore.packs.materials_chem.desc',
    enabledAppIds: [
      'workbench',
      'spreadsheet',
      'graph_studio',
      'code_studio',
      'chem_sketch',
      'image_editor',
      'photo_studio',
      'eln_lims',
      'manuscripts',
      'slides_poster',
      'starmap',
    ],
  },
  {
    id: 'bio_stats',
    nameKey: 'appStore.packs.bio_stats.name',
    descKey: 'appStore.packs.bio_stats.desc',
    enabledAppIds: [
      'spreadsheet',
      'graph_studio',
      'image_editor',
      'eln_lims',
      'word_docs',
      'slides_poster',
      'starmap',
    ],
  },
  {
    id: 'engineering',
    nameKey: 'appStore.packs.engineering.name',
    descKey: 'appStore.packs.engineering.desc',
    enabledAppIds: [
      'workbench',
      'spreadsheet',
      'graph_studio',
      'code_studio',
      'eln_lims',
      'word_docs',
      'manuscripts',
      'slides_poster',
      'cad_studio',
    ],
  },
  {
    id: 'all_installed',
    nameKey: 'appStore.packs.all_installed.name',
    descKey: 'appStore.packs.all_installed.desc',
    enabledAppIds: [...INSTALLABLE_APP_IDS],
  },
];

function getDefaultStorage(): SimpleKeyValueStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeEnabledApps(raw: unknown): WorkspaceToolId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_ENABLED_APPS];
  const validSet = new Set<string>(INSTALLABLE_APP_IDS);
  const filtered = raw.filter(
    (id): id is WorkspaceToolId => typeof id === 'string' && validSet.has(id)
  );
  // Guarantee at least one core app stays enabled
  if (filtered.length === 0) return ['workbench', 'spreadsheet'];
  return Array.from(new Set(filtered));
}

export function loadEnabledApps(storage?: SimpleKeyValueStorage | null): WorkspaceToolId[] {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return [...DEFAULT_ENABLED_APPS];
  try {
    const raw = store.getItem(ENABLED_APPS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_ENABLED_APPS];
    return sanitizeEnabledApps(JSON.parse(raw));
  } catch {
    return [...DEFAULT_ENABLED_APPS];
  }
}

export function saveEnabledApps(
  ids: WorkspaceToolId[],
  storage?: SimpleKeyValueStorage | null
): WorkspaceToolId[] {
  const clean = sanitizeEnabledApps(ids);
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (store) {
    try {
      store.setItem(ENABLED_APPS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota errors
    }
  }
  return clean;
}

export function applyDomainPack(
  packId: DomainPackId,
  storage?: SimpleKeyValueStorage | null
): WorkspaceToolId[] {
  const pack = DOMAIN_PACKS.find((p) => p.id === packId) ?? DOMAIN_PACKS[0];
  return saveEnabledApps([...pack.enabledAppIds], storage);
}

export function toggleAppEnabled(
  current: WorkspaceToolId[],
  appId: WorkspaceToolId,
  storage?: SimpleKeyValueStorage | null
): WorkspaceToolId[] {
  const exists = current.includes(appId);
  let next: WorkspaceToolId[];
  if (exists) {
    // Keep at least 1 tool enabled
    if (current.length <= 1) return current;
    next = current.filter((id) => id !== appId);
  } else {
    next = [...current, appId];
  }
  return saveEnabledApps(next, storage);
}

export function detectActiveDomainPack(enabledIds: WorkspaceToolId[]): DomainPackId | 'custom' {
  const currentSorted = [...new Set(enabledIds)].sort().join(',');
  for (const pack of DOMAIN_PACKS) {
    const packSorted = [...new Set(pack.enabledAppIds)].sort().join(',');
    if (packSorted === currentSorted) return pack.id;
  }
  return 'custom';
}

export function getEnabledAppsGrouped(enabledIds: WorkspaceToolId[]): {
  category: AppCategoryId;
  apps: LabFlowAppManifest[];
}[] {
  const enabledSet = new Set<string>(enabledIds);
  const order: AppCategoryId[] = ['core_data', 'authoring', 'science_pro', 'media_cad'];
  return order
    .map((category) => ({
      category,
      apps: APP_STORE_MANIFESTS.filter(
        (m) => m.category === category && m.status === 'installed' && enabledSet.has(m.id)
      ),
    }))
    .filter((group) => group.apps.length > 0);
}
