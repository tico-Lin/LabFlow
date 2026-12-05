// SPDX-License-Identifier: GPL-3.0-or-later
import { en, type TranslationDict } from './locales/en';
import { zhTW } from './locales/zh-TW';
import { zhCN } from './locales/zh-CN';
import { ja } from './locales/ja';
import {
  SUPPORTED_LOCALES,
  type LocaleMeta,
  type SupportedLocale,
  type TranslationVars,
} from './types';

export const LOCALE_STORAGE_KEY = 'labflow.v6.locale';

export const LOCALE_DICTIONARIES: Record<SupportedLocale, TranslationDict> = {
  en,
  'zh-TW': zhTW,
  'zh-CN': zhCN,
  ja,
};

type DotPaths<T, Prefix extends string = ''> = T extends string
  ? Prefix
  : T extends Record<string, unknown>
  ? {
      [K in Extract<keyof T, string>]: DotPaths<
        T[K],
        Prefix extends '' ? K : `${Prefix}.${K}`
      >;
    }[Extract<keyof T, string>]
  : never;

export type TranslationKey = DotPaths<TranslationDict>;

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && value in LOCALE_DICTIONARIES;
}

export function normalizeLocaleTag(tag?: string | null): SupportedLocale | null {
  if (!tag || typeof tag !== 'string') return null;
  const trimmed = tag.trim();
  if (isSupportedLocale(trimmed)) return trimmed;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('zh')) {
    if (
      lower.includes('tw') ||
      lower.includes('hk') ||
      lower.includes('mo') ||
      lower.includes('hant')
    ) {
      return 'zh-TW';
    }
    return 'zh-CN';
  }
  if (lower.startsWith('ja')) return 'ja';
  if (lower.startsWith('en')) return 'en';
  return null;
}

export function detectPreferredLocale(options?: {
  search?: string;
  stored?: string | null;
  navigatorLanguages?: readonly string[];
}): SupportedLocale {
  if (options?.search) {
    try {
      const params = new URLSearchParams(
        options.search.startsWith('?') ? options.search : `?${options.search}`
      );
      const fromQuery = normalizeLocaleTag(params.get('lang'));
      if (fromQuery) return fromQuery;
    } catch {
      // ignore malformed query string
    }
  }

  const fromStorage = normalizeLocaleTag(options?.stored);
  if (fromStorage) return fromStorage;

  if (Array.isArray(options?.navigatorLanguages)) {
    for (const lang of options.navigatorLanguages) {
      const matched = normalizeLocaleTag(lang);
      if (matched) return matched;
    }
  }

  return 'en';
}

export function getLocaleMeta(locale: SupportedLocale): LocaleMeta {
  return SUPPORTED_LOCALES.find((m) => m.code === locale) ?? SUPPORTED_LOCALES[0];
}

function getNestedValue(obj: unknown, keyPath: string): string | undefined {
  const parts = keyPath.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof current === 'string' ? current : undefined;
}

export function interpolateTemplate(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, token: string) => {
    const val = vars[token];
    return val !== undefined && val !== null ? String(val) : `{{${token}}}`;
  });
}

export function translate(
  locale: SupportedLocale,
  key: TranslationKey | (string & {}),
  vars?: TranslationVars
): string {
  const dict = LOCALE_DICTIONARIES[locale] ?? LOCALE_DICTIONARIES.en;
  const raw = getNestedValue(dict, key) ?? getNestedValue(LOCALE_DICTIONARIES.en, key);
  if (raw === undefined) {
    return key;
  }
  return interpolateTemplate(raw, vars);
}

export function formatLocaleNumber(
  locale: SupportedLocale,
  value: number,
  options?: Intl.NumberFormatOptions
): string {
  const meta = getLocaleMeta(locale);
  try {
    return new Intl.NumberFormat(meta.bcp47, options).format(value);
  } catch {
    return String(value);
  }
}

export function formatLocaleDateTime(
  locale: SupportedLocale,
  date: Date | number | string,
  options?: Intl.DateTimeFormatOptions
): string {
  const meta = getLocaleMeta(locale);
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return String(date);
  try {
    return new Intl.DateTimeFormat(meta.bcp47, options).format(d);
  } catch {
    return d.toISOString();
  }
}

export function formatLocaleRelativeMinutes(
  locale: SupportedLocale,
  minutesAgo: number
): string {
  const meta = getLocaleMeta(locale);
  try {
    const rtf = new Intl.RelativeTimeFormat(meta.bcp47, { numeric: 'auto' });
    if (Math.abs(minutesAgo) < 60) {
      return rtf.format(-Math.round(minutesAgo), 'minute');
    }
    const hours = Math.round(minutesAgo / 60);
    if (Math.abs(hours) < 24) {
      return rtf.format(-hours, 'hour');
    }
    return rtf.format(-Math.round(hours / 24), 'day');
  } catch {
    return `${minutesAgo}m`;
  }
}

export function collectLeafKeys(obj: unknown, prefix = ''): string[] {
  if (!obj || typeof obj !== 'object') return [];
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      keys.push(full);
    } else if (v && typeof v === 'object') {
      keys.push(...collectLeafKeys(v, full));
    }
  }
  return keys;
}
