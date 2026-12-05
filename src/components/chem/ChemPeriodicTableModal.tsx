// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useMemo, useState } from 'react';
import {
  ALL_ELEMENTS,
  ElementCategory,
  ElementData,
  QUICK_ELEMENT_PRESETS,
  QuickElementPresetId,
} from '../../engines/chemDrawEngine';
import { useI18n } from '../../i18n/I18nContext';
import type { TranslationKey } from '../../i18n/i18nEngine';

export interface ChemPeriodicTableModalProps {
  open: boolean;
  activeElement: string;
  pinnedElements: string[];
  activePreset: QuickElementPresetId;
  onSelectElement: (symbol: string) => void;
  onTogglePinElement: (symbol: string) => void;
  onApplyPreset: (preset: Exclude<QuickElementPresetId, 'custom'>) => void;
  onClose: () => void;
}

const CATEGORY_CELL_STYLES: Record<ElementCategory, string> = {
  nonmetal:
    'border-blue-200 bg-blue-50/70 text-blue-950 hover:bg-blue-100 dark:border-blue-900/70 dark:bg-blue-950/50 dark:text-blue-100',
  'noble-gas':
    'border-cyan-200 bg-cyan-50/70 text-cyan-950 hover:bg-cyan-100 dark:border-cyan-900/70 dark:bg-cyan-950/50 dark:text-cyan-100',
  alkali:
    'border-purple-200 bg-purple-50/70 text-purple-950 hover:bg-purple-100 dark:border-purple-900/70 dark:bg-purple-950/50 dark:text-purple-100',
  'alkaline-earth':
    'border-emerald-200 bg-emerald-50/70 text-emerald-950 hover:bg-emerald-100 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-100',
  metalloid:
    'border-amber-200 bg-amber-50/70 text-amber-950 hover:bg-amber-100 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-100',
  halogen:
    'border-green-200 bg-green-50/70 text-green-950 hover:bg-green-100 dark:border-green-900/70 dark:bg-green-950/50 dark:text-green-100',
  'transition-metal':
    'border-sky-200 bg-sky-50/60 text-sky-950 hover:bg-sky-100 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-100',
  'post-transition':
    'border-slate-300 bg-slate-100/80 text-slate-900 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100',
  lanthanide:
    'border-teal-200 bg-teal-50/70 text-teal-950 hover:bg-teal-100 dark:border-teal-900/70 dark:bg-teal-950/50 dark:text-teal-100',
  actinide:
    'border-rose-200 bg-rose-50/70 text-rose-950 hover:bg-rose-100 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-100',
};

const CATEGORY_FILTER_OPTIONS: Array<{ id: ElementCategory | 'all'; labelKey: TranslationKey }> = [
  { id: 'all', labelKey: 'subtools.chem.pt.catAll' },
  { id: 'nonmetal', labelKey: 'subtools.chem.pt.catNonmetal' },
  { id: 'transition-metal', labelKey: 'subtools.chem.pt.catTransition' },
  { id: 'alkali', labelKey: 'subtools.chem.pt.catAlkali' },
  { id: 'alkaline-earth', labelKey: 'subtools.chem.pt.catAlkalineEarth' },
  { id: 'metalloid', labelKey: 'subtools.chem.pt.catMetalloid' },
  { id: 'halogen', labelKey: 'subtools.chem.pt.catHalogen' },
  { id: 'post-transition', labelKey: 'subtools.chem.pt.catPostTransition' },
  { id: 'lanthanide', labelKey: 'subtools.chem.pt.catLanthanide' },
  { id: 'actinide', labelKey: 'subtools.chem.pt.catActinide' },
  { id: 'noble-gas', labelKey: 'subtools.chem.pt.catNobleGas' },
];

export const ChemPeriodicTableModal: React.FC<ChemPeriodicTableModalProps> = React.memo(
  ({
    open,
    activeElement,
    pinnedElements,
    activePreset,
    onSelectElement,
    onTogglePinElement,
    onApplyPreset,
    onClose,
  }) => {
    const { t } = useI18n();
    const [search, setSearch] = useState('');
    const [categoryFilter, setCategoryFilter] = useState<ElementCategory | 'all'>('all');
    const [clickMode, setClickMode] = useState<'select' | 'pin'>('select');
    const [hovered, setHovered] = useState<ElementData | null>(null);

    const pinnedSet = useMemo(() => new Set(pinnedElements), [pinnedElements]);

    const cellMap = useMemo(() => {
      const map = new Map<string, ElementData>();
      for (const el of ALL_ELEMENTS) {
        map.set(`${el.gridRow}-${el.gridCol}`, el);
      }
      return map;
    }, []);

    const inspected = useMemo(
      () => hovered ?? ALL_ELEMENTS.find((e) => e.symbol === activeElement) ?? ALL_ELEMENTS[5],
      [hovered, activeElement]
    );

    const matchesFilter = (el: ElementData): boolean => {
      if (categoryFilter !== 'all' && el.category !== categoryFilter) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        el.symbol.toLowerCase().includes(q) ||
        el.name.toLowerCase().includes(q) ||
        String(el.atomicNumber) === q
      );
    };

    if (!open) return null;

    const renderCell = (row: number, col: number) => {
      if (row === 6 && col === 3) {
        return (
          <div
            key={`${row}-${col}`}
            className="flex h-[42px] flex-col items-center justify-center border border-dashed border-teal-300 bg-teal-50/40 font-mono text-[9px] text-teal-700 dark:border-teal-800 dark:bg-teal-950/30 dark:text-teal-300"
          >
            <span>57–71</span>
            <span className="text-[8px]">La–Lu</span>
          </div>
        );
      }
      if (row === 7 && col === 3) {
        return (
          <div
            key={`${row}-${col}`}
            className="flex h-[42px] flex-col items-center justify-center border border-dashed border-rose-300 bg-rose-50/40 font-mono text-[9px] text-rose-700 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-300"
          >
            <span>89–103</span>
            <span className="text-[8px]">Ac–Lr</span>
          </div>
        );
      }

      const el = cellMap.get(`${row}-${col}`);
      if (!el) {
        return <div key={`${row}-${col}`} className="h-[42px]" aria-hidden="true" />;
      }

      const isMatched = matchesFilter(el);
      const isPinned = pinnedSet.has(el.symbol);
      const isActive = activeElement === el.symbol;

      return (
        <div
          key={el.symbol}
          data-testid={`pt-cell-${el.symbol}`}
          onMouseEnter={() => setHovered(el)}
          onClick={() => {
            if (clickMode === 'pin') {
              onTogglePinElement(el.symbol);
            } else {
              onSelectElement(el.symbol);
              onClose();
            }
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (clickMode === 'pin') onTogglePinElement(el.symbol);
              else {
                onSelectElement(el.symbol);
                onClose();
              }
            }
          }}
          title={`${el.atomicNumber} ${el.symbol} (${el.name}) — ${el.atomicWeight} g/mol`}
          className={`relative flex h-[42px] cursor-pointer select-none flex-col justify-between border px-1 py-0.5 transition-all ${
            CATEGORY_CELL_STYLES[el.category]
          } ${isActive ? 'ring-2 ring-blue-600 dark:ring-cyan-400 z-10' : ''} ${
            !isMatched ? 'opacity-20' : 'opacity-100'
          }`}
        >
          <div className="flex items-center justify-between leading-none">
            <span className="font-mono text-[8px] tabular-nums opacity-75">{el.atomicNumber}</span>
            <button
              type="button"
              data-testid={`pt-pin-${el.symbol}`}
              aria-label={`Pin ${el.symbol}`}
              title={isPinned ? t('subtools.chem.pt.unpinTooltip') : t('subtools.chem.pt.pinTooltip')}
              onClick={(e) => {
                e.stopPropagation();
                onTogglePinElement(el.symbol);
              }}
              className={`text-[9px] leading-none transition-colors ${
                isPinned
                  ? 'text-amber-500 dark:text-amber-400'
                  : 'text-slate-400/50 hover:text-amber-500 dark:text-slate-500/60'
              }`}
            >
              {isPinned ? '★' : '☆'}
            </button>
          </div>
          <div className="text-center font-sans text-[12px] font-bold leading-none">{el.symbol}</div>
          <div className="truncate text-center font-mono text-[7.5px] tabular-nums leading-none opacity-75">
            {el.atomicWeight.toFixed(el.atomicWeight >= 100 ? 1 : 2)}
          </div>
        </div>
      );
    };

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('subtools.chem.pt.title')}
        data-testid="periodic-table-modal"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]"
        onClick={onClose}
      >
        <div
          className="flex max-h-[92vh] w-full max-w-[1060px] flex-col border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-950"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {t('subtools.chem.pt.title')}
              </h3>
              <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                118 {t('subtools.chem.pt.elementsCount')} · {pinnedElements.length}{' '}
                {t('subtools.chem.pt.pinnedCount')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                data-testid="pt-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('subtools.chem.pt.searchPlaceholder')}
                className="w-40 border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <select
                aria-label={t('subtools.chem.pt.categoryLabel')}
                data-testid="pt-category-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as ElementCategory | 'all')}
                className="border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {CATEGORY_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {t(opt.labelKey)}
                  </option>
                ))}
              </select>

              <div
                role="group"
                aria-label="Periodic Table Click Mode"
                className="flex items-center border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950"
              >
                <button
                  type="button"
                  data-testid="pt-mode-select"
                  onClick={() => setClickMode('select')}
                  className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                    clickMode === 'select'
                      ? 'bg-slate-900 text-white dark:bg-cyan-600'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {t('subtools.chem.pt.modeDraw')}
                </button>
                <button
                  type="button"
                  data-testid="pt-mode-pin"
                  onClick={() => setClickMode('pin')}
                  className={`border-l border-slate-300 px-2 py-1 text-[11px] font-medium whitespace-nowrap dark:border-slate-700 ${
                    clickMode === 'pin'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  ★ {t('subtools.chem.pt.modePin')}
                </button>
              </div>

              <button
                type="button"
                data-testid="pt-close-btn"
                onClick={onClose}
                className="border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Quick Palette Preset Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {t('subtools.chem.pt.quickBarPresets')}:
              </span>
              {(
                Object.keys(QUICK_ELEMENT_PRESETS) as Array<Exclude<QuickElementPresetId, 'custom'>>
              ).map((presetId) => (
                <button
                  key={presetId}
                  type="button"
                  data-testid={`pt-preset-${presetId}`}
                  onClick={() => onApplyPreset(presetId)}
                  className={`border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                    activePreset === presetId
                      ? 'border-blue-600 bg-blue-600 text-white dark:border-cyan-500 dark:bg-cyan-600'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {t(`subtools.chem.pt.preset_${presetId}` as TranslationKey)}
                </button>
              ))}
            </div>
            <span className="font-mono text-[10px] text-slate-500">
              {t('subtools.chem.pt.pinHint')}
            </span>
          </div>

          {/* 18-Column IUPAC Periodic Table Grid */}
          <div className="overflow-auto p-3">
            <div className="min-w-[880px] space-y-1">
              <div className="grid grid-cols-18 gap-0.5 pb-0.5 font-mono text-[9px] text-slate-400">
                {Array.from({ length: 18 }, (_, i) => (
                  <div key={i} className="text-center tabular-nums">
                    {i + 1}
                  </div>
                ))}
              </div>

              {[1, 2, 3, 4, 5, 6, 7].map((row) => (
                <div key={row} className="grid grid-cols-18 gap-0.5">
                  {Array.from({ length: 18 }, (_, idx) => renderCell(row, idx + 1))}
                </div>
              ))}

              <div className="h-2" />

              {[9, 10].map((row) => (
                <div key={row} className="grid grid-cols-18 gap-0.5">
                  <div className="col-span-3 flex items-center justify-end pr-2 font-mono text-[9.5px] font-semibold text-slate-500">
                    {row === 9 ? 'Lanthanides (57–71)' : 'Actinides (89–103)'}
                  </div>
                  {Array.from({ length: 15 }, (_, idx) => renderCell(row, idx + 4))}
                </div>
              ))}
            </div>
          </div>

          {/* Live Element Inspector Footer */}
          <div
            data-testid="pt-inspector-footer"
            className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0" aria-hidden="true">
                  <rect
                    width="12"
                    height="12"
                    fill={inspected.cpkColor}
                    stroke="#94A3B8"
                    strokeWidth="1"
                  />
                </svg>
                Z={inspected.atomicNumber} {inspected.symbol} ({inspected.name})
              </span>
              <span className="tabular-nums">AW: {inspected.atomicWeight.toFixed(4)} g/mol</span>
              <span className="tabular-nums">Exact: {inspected.exactMass.toFixed(4)}</span>
              <span className="tabular-nums">Valences: {inspected.defaultValences.join(', ')}</span>
              <span className="tabular-nums">r_cov: {inspected.covalentRadius.toFixed(2)} Å</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onTogglePinElement(inspected.symbol)}
                className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-sans font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {pinnedSet.has(inspected.symbol)
                  ? `★ ${t('subtools.chem.pt.unpinAction')}`
                  : `☆ ${t('subtools.chem.pt.pinAction')}`}
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectElement(inspected.symbol);
                  onClose();
                }}
                className="bg-blue-600 px-2.5 py-0.5 text-[11px] font-sans font-medium text-white hover:bg-blue-700"
              >
                {t('subtools.chem.pt.selectForDraw')} ({inspected.symbol})
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

ChemPeriodicTableModal.displayName = 'ChemPeriodicTableModal';
