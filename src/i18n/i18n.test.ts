// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectLeafKeys,
  detectPreferredLocale,
  formatLocaleNumber,
  formatLocaleRelativeMinutes,
  getLocaleMeta,
  LOCALE_DICTIONARIES,
  normalizeLocaleTag,
  translate,
} from './i18nEngine';
import { SUPPORTED_LOCALES } from './types';

test('AC-I18N-01: 100% key parity and non-empty strings across all supported locales (en, zh-TW, zh-CN, ja)', () => {
  const baseKeys = collectLeafKeys(LOCALE_DICTIONARIES.en);
  assert.ok(baseKeys.length >= 250, `Expected comprehensive dictionary (>=250 keys), got ${baseKeys.length}`);

  for (const meta of SUPPORTED_LOCALES) {
    const dict = LOCALE_DICTIONARIES[meta.code];
    const localeKeys = collectLeafKeys(dict);

    const missingInLocale = baseKeys.filter((k) => !localeKeys.includes(k));
    const extraInLocale = localeKeys.filter((k) => !baseKeys.includes(k));
    assert.deepEqual(missingInLocale, [], `Missing keys in ${meta.code}: ${missingInLocale.join(', ')}`);
    assert.deepEqual(extraInLocale, [], `Extra keys in ${meta.code}: ${extraInLocale.join(', ')}`);

    for (const k of baseKeys) {
      const rendered = translate(meta.code, k);
      assert.ok(rendered.trim().length > 0, `Empty translation for ${meta.code}:${k}`);
      assert.notEqual(rendered, k, `Key ${k} fell back to raw key path in ${meta.code}`);
    }
  }
});

test('AC-I18N-02: Template interpolation, fallback behavior, and locale detection priority', () => {
  assert.equal(
    translate('zh-TW', 'workbench.notices.bloodlineUpdated', { mass: '1.65' }),
    '血緣 DAG 已連動：活性質量 = 1.65 mg → GCD、試算表與 LaTeX 表格已重算'
  );
  assert.equal(
    translate('ja', 'explorer.activeContextLinks', { count: 4 }),
    '関連コンテキスト (4)'
  );
  assert.equal(
    translate('zh-CN', 'home.replyPrefix', { text: '收到' }),
    '回复：收到'
  );

  // Unknown key falls back safely to key name without crashing
  assert.equal(translate('en', 'nonexistent.key'), 'nonexistent.key');

  // Locale tag normalization
  assert.equal(normalizeLocaleTag('zh-Hant-TW'), 'zh-TW');
  assert.equal(normalizeLocaleTag('zh-HK'), 'zh-TW');
  assert.equal(normalizeLocaleTag('zh-Hans-CN'), 'zh-CN');
  assert.equal(normalizeLocaleTag('zh-SG'), 'zh-CN');
  assert.equal(normalizeLocaleTag('ja-JP'), 'ja');
  assert.equal(normalizeLocaleTag('en-US'), 'en');
  assert.equal(normalizeLocaleTag('fr-FR'), null);

  // Priority: query > stored > navigator > fallback
  assert.equal(
    detectPreferredLocale({
      search: '?lang=ja',
      stored: 'zh-TW',
      navigatorLanguages: ['en-US'],
    }),
    'ja'
  );
  assert.equal(
    detectPreferredLocale({
      search: '?autostart=1',
      stored: 'zh-TW',
      navigatorLanguages: ['ja-JP'],
    }),
    'zh-TW'
  );
  assert.equal(
    detectPreferredLocale({
      search: '',
      stored: null,
      navigatorLanguages: ['zh-CN', 'en-US'],
    }),
    'zh-CN'
  );
  assert.equal(
    detectPreferredLocale({
      search: '',
      stored: null,
      navigatorLanguages: ['de-DE'],
    }),
    'en'
  );
});

test('AC-I18N-03: Locale metadata and Intl number/relative time formatters', () => {
  assert.equal(getLocaleMeta('zh-TW').bcp47, 'zh-TW');
  assert.equal(getLocaleMeta('ja').dir, 'ltr');

  const formattedEn = formatLocaleNumber('en', 500000);
  assert.equal(formattedEn, '500,000');
  const formattedJa = formatLocaleNumber('ja', 500000);
  assert.equal(formattedJa, '500,000');

  const relZhTw = formatLocaleRelativeMinutes('zh-TW', 14);
  assert.ok(relZhTw.includes('14') && relZhTw.length > 2);
});

test('AC-I18N-04: Localized Origin Classic folders and Chart Canvas UI Locale vs EN Journal Lock parity', () => {
  // Verify zh-TW, zh-CN, ja localize classicFolders.f01..f06 away from raw English placeholders
  for (const loc of ['zh-TW', 'zh-CN', 'ja'] as const) {
    for (const fKey of ['f01', 'f02', 'f03', 'f04', 'f05', 'f06'] as const) {
      const localized = translate(loc, `explorer.classicFolders.${fKey}`);
      const enVal = translate('en', `explorer.classicFolders.${fKey}`);
      assert.notEqual(
        localized,
        enVal,
        `Expected localized folder name for ${loc}:${fKey}, got English '${localized}'`
      );
    }
  }
  assert.equal(translate('zh-TW', 'explorer.classicFolders.f01'), '01_光譜與電化學');

  // Verify chartLabels switch cleanly between UI locale and Journal EN Lock
  assert.notEqual(
    translate('zh-TW', 'chartLabels.cvX'),
    translate('en', 'chartLabels.cvX')
  );
  assert.equal(translate('en', 'chartLabels.cvX'), 'Potential (V vs. Ag/AgCl)');
  assert.equal(
    translate('en', 'chartLabels.cvTitle', { src: 'Sample_A_Project' }),
    'CV Dunn Separation — Sample_A_Project'
  );
});

