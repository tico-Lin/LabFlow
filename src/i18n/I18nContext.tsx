// SPDX-License-Identifier: GPL-3.0-or-later
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  detectPreferredLocale,
  formatLocaleDateTime,
  formatLocaleNumber,
  formatLocaleRelativeMinutes,
  getLocaleMeta,
  LOCALE_STORAGE_KEY,
  translate,
  type TranslationKey,
} from './i18nEngine';
import { SUPPORTED_LOCALES, type LocaleMeta, type SupportedLocale, type TranslationVars } from './types';

interface I18nContextValue {
  locale: SupportedLocale;
  localeMeta: LocaleMeta;
  locales: LocaleMeta[];
  setLocale: (next: SupportedLocale) => void;
  t: (key: TranslationKey | (string & {}), vars?: TranslationVars) => string;
  tForLocale: (
    targetLocale: SupportedLocale,
    key: TranslationKey | (string & {}),
    vars?: TranslationVars
  ) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDateTime: (date: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatRelativeMinutes: (minutesAgo: number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function resolveInitialLocale(): SupportedLocale {
  if (typeof window === 'undefined') return 'en';
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    stored = null;
  }
  const navLangs =
    typeof navigator !== 'undefined'
      ? navigator.languages?.length
        ? navigator.languages
        : navigator.language
        ? [navigator.language]
        : []
      : [];
  return detectPreferredLocale({
    search: window.location.search,
    stored,
    navigatorLanguages: navLangs,
  });
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<SupportedLocale>(resolveInitialLocale);

  const setLocale = useCallback((next: SupportedLocale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const localeMeta = useMemo(() => getLocaleMeta(locale), [locale]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = localeMeta.bcp47;
    document.documentElement.dir = localeMeta.dir;
    document.title = translate(locale, 'meta.title');
  }, [locale, localeMeta]);

  const t = useCallback(
    (key: TranslationKey | (string & {}), vars?: TranslationVars) => translate(locale, key, vars),
    [locale]
  );

  const tForLocale = useCallback(
    (
      targetLocale: SupportedLocale,
      key: TranslationKey | (string & {}),
      vars?: TranslationVars
    ) => translate(targetLocale, key, vars),
    []
  );

  const formatNumber = useCallback(
    (value: number, options?: Intl.NumberFormatOptions) => formatLocaleNumber(locale, value, options),
    [locale]
  );

  const formatDateTime = useCallback(
    (date: Date | number | string, options?: Intl.DateTimeFormatOptions) =>
      formatLocaleDateTime(locale, date, options),
    [locale]
  );

  const formatRelativeMinutes = useCallback(
    (minutesAgo: number) => formatLocaleRelativeMinutes(locale, minutesAgo),
    [locale]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      localeMeta,
      locales: SUPPORTED_LOCALES,
      setLocale,
      t,
      tForLocale,
      formatNumber,
      formatDateTime,
      formatRelativeMinutes,
    }),
    [
      locale,
      localeMeta,
      setLocale,
      t,
      tForLocale,
      formatNumber,
      formatDateTime,
      formatRelativeMinutes,
    ]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      locale: 'en',
      localeMeta: SUPPORTED_LOCALES[0],
      locales: SUPPORTED_LOCALES,
      setLocale: () => undefined,
      t: (key, vars) => translate('en', key, vars),
      tForLocale: (targetLocale, key, vars) => translate(targetLocale, key, vars),
      formatNumber: (v, opts) => formatLocaleNumber('en', v, opts),
      formatDateTime: (d, opts) => formatLocaleDateTime('en', d, opts),
      formatRelativeMinutes: (m) => formatLocaleRelativeMinutes('en', m),
    };
  }
  return ctx;
}

export const LanguageSwitcher: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { locale, locales, setLocale, t } = useI18n();
  return (
    <select
      aria-label={t('nav.languageLabel')}
      data-testid="language-switcher"
      value={locale}
      onChange={(e) => setLocale(e.target.value as SupportedLocale)}
      className={`border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 ${className}`}
    >
      {locales.map((item) => (
        <option key={item.code} value={item.code}>
          {item.nativeLabel}
        </option>
      ))}
    </select>
  );
};
