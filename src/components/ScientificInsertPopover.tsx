// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useMemo, useState } from 'react';
import {
  formatChemFormulaToHtml,
  formatChemFormulaToLatex,
  formatChemFormulaToUnicode,
  ScientificCategoryId,
  ScientificSnippetItem,
  searchScientificCatalog,
} from '../engines/scientificInsertEngine';
import { useI18n } from '../i18n/I18nContext';

interface ScientificInsertPopoverProps {
  open: boolean;
  onClose: () => void;
  onInsertSnippet: (snippet: ScientificSnippetItem) => void;
  onInsertCustomChem?: (payload: {
    raw: string;
    markdown: string;
    wordHtml: string;
    slideText: string;
  }) => void;
  testIdPrefix?: string;
}

export const ScientificInsertPopover: React.FC<ScientificInsertPopoverProps> = ({
  open,
  onClose,
  onInsertSnippet,
  onInsertCustomChem,
  testIdPrefix = 'sci-picker',
}) => {
  const { locale, t } = useI18n();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ScientificCategoryId>('all');
  const [customChemInput, setCustomChemInput] = useState('H2SO4');

  const isZh = locale === 'zh-TW' || locale === 'zh-CN';

  const results = useMemo(
    () => searchScientificCatalog(query, category),
    [query, category]
  );

  const customPreviewUnicode = useMemo(
    () => formatChemFormulaToUnicode(customChemInput),
    [customChemInput]
  );

  if (!open) return null;

  const categories: { id: ScientificCategoryId; label: string }[] = [
    { id: 'all', label: t('sciPicker.tabs.all') },
    { id: 'formula', label: t('sciPicker.tabs.formula') },
    { id: 'chemistry', label: t('sciPicker.tabs.chemistry') },
    { id: 'symbol', label: t('sciPicker.tabs.symbol') },
    { id: 'constant', label: t('sciPicker.tabs.constant') },
    { id: 'template', label: t('sciPicker.tabs.template') },
  ];

  const handleInsertCustom = () => {
    const raw = customChemInput.trim();
    if (!raw) return;
    const payload = {
      raw,
      markdown: formatChemFormulaToLatex(raw),
      wordHtml: formatChemFormulaToHtml(raw),
      slideText: formatChemFormulaToUnicode(raw),
    };
    if (onInsertCustomChem) {
      onInsertCustomChem(payload);
    } else {
      onInsertSnippet({
        id: `custom-chem-${Date.now()}`,
        category: 'chemistry',
        titleEn: raw,
        titleZh: raw,
        subtitleEn: 'Custom Chemical Formula',
        subtitleZh: '自訂化學式',
        keywords: [],
        markdown: payload.markdown,
        wordHtml: payload.wordHtml,
        slideText: payload.slideText,
        previewDisplay: payload.slideText,
      });
    }
    onClose();
  };

  return (
    <div
      data-testid={`${testIdPrefix}-panel`}
      className="z-40 mt-1 w-full max-w-[640px] border border-slate-300 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900"
    >
      {/* Header + Search Input */}
      <div className="flex items-center justify-between gap-2 pb-2">
        <div>
          <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
            {t('sciPicker.title')}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {t('sciPicker.subtitle')}
          </div>
        </div>
        <button
          type="button"
          data-testid={`${testIdPrefix}-close`}
          onClick={onClose}
          className="border border-slate-300 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          ×
        </button>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          data-testid={`${testIdPrefix}-search`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('sciPicker.searchPlaceholder')}
          autoFocus
          className="w-full border border-blue-400 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-cyan-600 dark:bg-slate-950 dark:text-slate-100"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="shrink-0 border border-slate-300 px-2 py-1.5 text-[11px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
          >
            {t('sciPicker.clearBtn')}
          </button>
        )}
      </div>

      {/* Category Filter Tabs */}
      <div className="mt-2 flex flex-wrap gap-1">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            data-testid={`${testIdPrefix}-tab-${cat.id}`}
            onClick={() => setCategory(cat.id)}
            className={`border px-2 py-0.5 text-[11px] font-medium transition-colors ${
              category === cat.id
                ? 'border-slate-900 bg-slate-900 text-white dark:border-cyan-500 dark:bg-cyan-600'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Custom Chemical Formula Auto-Formatter Strip */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border border-indigo-200 bg-indigo-50/60 px-2.5 py-1.5 dark:border-indigo-900 dark:bg-indigo-950/30">
        <span className="text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
          {t('sciPicker.customChemLabel')}
        </span>
        <input
          type="text"
          data-testid={`${testIdPrefix}-custom-chem-input`}
          value={customChemInput}
          onChange={(e) => setCustomChemInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleInsertCustom();
          }}
          placeholder="H2SO4 / NaCl / SO4^2-"
          className="min-w-[160px] flex-1 border border-indigo-300 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-900 dark:border-indigo-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <span className="border border-indigo-200 bg-white px-2 py-0.5 font-serif text-xs font-semibold text-indigo-900 dark:border-indigo-800 dark:bg-slate-950 dark:text-indigo-200">
          {customPreviewUnicode || '—'}
        </span>
        <button
          type="button"
          data-testid={`${testIdPrefix}-custom-chem-insert`}
          onClick={handleInsertCustom}
          className="bg-indigo-700 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-indigo-800"
        >
          {t('sciPicker.insertBtn')}
        </button>
      </div>

      {/* Searchable Results Grid */}
      <div className="mt-2.5 grid max-h-[260px] grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
        {results.length === 0 ? (
          <div className="col-span-2 py-6 text-center text-xs text-slate-500">
            {t('sciPicker.noMatches')}
          </div>
        ) : (
          results.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`${testIdPrefix}-item-${item.id}`}
              onClick={() => {
                onInsertSnippet(item);
                onClose();
              }}
              className="flex flex-col items-start gap-1 border border-slate-200 bg-slate-50/70 p-2 text-left transition-colors hover:border-blue-500 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-cyan-500"
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="truncate text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                  {isZh ? item.titleZh : item.titleEn}
                </span>
                <span className="shrink-0 bg-slate-200/80 px-1 py-0.2 font-mono text-[9px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  {item.category}
                </span>
              </div>
              <div className="w-full truncate border border-slate-200 bg-white px-2 py-1 font-serif text-xs text-blue-950 dark:border-slate-800 dark:bg-slate-900 dark:text-cyan-200">
                {item.previewDisplay}
              </div>
              <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                {isZh ? item.subtitleZh : item.subtitleEn}
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

export default ScientificInsertPopover;
