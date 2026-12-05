// SPDX-License-Identifier: GPL-3.0-or-later

export type SupportedLocale = 'en' | 'zh-TW' | 'zh-CN' | 'ja';

export interface LocaleMeta {
  code: SupportedLocale;
  nativeLabel: string;
  englishLabel: string;
  bcp47: string;
  dir: 'ltr' | 'rtl';
}

export const SUPPORTED_LOCALES: LocaleMeta[] = [
  { code: 'en', nativeLabel: 'English', englishLabel: 'English', bcp47: 'en', dir: 'ltr' },
  { code: 'zh-TW', nativeLabel: '繁體中文', englishLabel: 'Traditional Chinese', bcp47: 'zh-TW', dir: 'ltr' },
  { code: 'zh-CN', nativeLabel: '简体中文', englishLabel: 'Simplified Chinese', bcp47: 'zh-CN', dir: 'ltr' },
  { code: 'ja', nativeLabel: '日本語', englishLabel: 'Japanese', bcp47: 'ja', dir: 'ltr' },
];

export type TranslationVars = Record<string, string | number>;
