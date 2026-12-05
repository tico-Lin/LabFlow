// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CommandPaletteCategory,
  CommandPaletteItem,
  groupCommandResults,
  searchCommandPalette,
} from '../engines/commandPaletteEngine';
import { useI18n } from '../i18n/I18nContext';
import type { TranslationKey } from '../i18n/i18nEngine';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  items: CommandPaletteItem[];
  onSelectItem: (item: CommandPaletteItem) => void;
}

const CATEGORY_LABEL_KEYS: Record<CommandPaletteCategory, TranslationKey> = {
  studio: 'commandPalette.catStudio' as TranslationKey,
  file: 'commandPalette.catFile' as TranslationKey,
  starmap: 'commandPalette.catStarMap' as TranslationKey,
  action: 'commandPalette.catAction' as TranslationKey,
};

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  items,
  onSelectItem,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CommandPaletteCategory | 'all'>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCategoryFilter('all');
    setActiveIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  const results = useMemo(
    () => searchCommandPalette(items, query, { limit: 48, categoryFilter }),
    [items, query, categoryFilter]
  );

  const grouped = useMemo(() => groupCommandResults(results), [results]);

  const flatOrderedItems = useMemo(
    () => grouped.flatMap((g) => g.items.map((entry) => entry.item)),
    [grouped]
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query, categoryFilter]);

  useEffect(() => {
    if (!open) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-cp-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) =>
        flatOrderedItems.length === 0 ? 0 : (prev + 1) % flatOrderedItems.length
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        flatOrderedItems.length === 0
          ? 0
          : (prev - 1 + flatOrderedItems.length) % flatOrderedItems.length
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = flatOrderedItems[activeIndex];
      if (chosen) {
        onSelectItem(chosen);
        onClose();
      }
    }
  };

  let runningIndex = -1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('commandPalette.ariaLabel')}
      data-testid="command-palette-modal"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 px-4 pt-[10vh] backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        onKeyDown={handleKeyDown}
        className="flex max-h-[72vh] w-full max-w-2xl flex-col border border-slate-300 bg-white text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <span
            aria-hidden="true"
            className="font-mono text-xs font-bold text-slate-400 dark:text-slate-500"
          >
            ⌘K
          </span>
          <input
            ref={inputRef}
            type="text"
            data-testid="command-palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('commandPalette.placeholder')}
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              {t('commandPalette.clear')}
            </button>
          )}
          <button
            type="button"
            data-testid="command-palette-close-btn"
            onClick={onClose}
            className="border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            ESC
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div
          role="tablist"
          aria-label={t('commandPalette.filterAria')}
          className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-1.5 dark:border-slate-800 dark:bg-slate-950"
        >
          {(
            [
              { id: 'all', label: t('commandPalette.catAll') },
              { id: 'studio', label: t('commandPalette.catStudio') },
              { id: 'file', label: t('commandPalette.catFile') },
              { id: 'starmap', label: t('commandPalette.catStarMap') },
              { id: 'action', label: t('commandPalette.catAction') },
            ] as { id: CommandPaletteCategory | 'all'; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={categoryFilter === tab.id}
              data-testid={`command-palette-filter-${tab.id}`}
              onClick={() => {
                setCategoryFilter(tab.id);
                inputRef.current?.focus();
              }}
              className={`px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                categoryFilter === tab.id
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Results List */}
        <div
          ref={listRef}
          data-testid="command-palette-results"
          className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80"
        >
          {grouped.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('commandPalette.empty', { query })}
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.category} className="py-1.5">
                <div className="flex items-center justify-between px-4 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  <span>{t(CATEGORY_LABEL_KEYS[group.category])}</span>
                  <span className="font-mono tabular-nums">{group.items.length}</span>
                </div>
                <div>
                  {group.items.map(({ item }) => {
                    runningIndex += 1;
                    const idx = runningIndex;
                    const isSelected = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-cp-index={idx}
                        data-testid={`command-palette-item-${item.id}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          onSelectItem(item);
                          onClose();
                        }}
                        className={`flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs transition-colors ${
                          isSelected
                            ? 'bg-blue-50 text-blue-900 dark:bg-cyan-950/60 dark:text-cyan-100'
                            : 'text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center border border-slate-200 bg-slate-50 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                          >
                            {item.icon || '→'}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{item.title}</span>
                            {item.subtitle && (
                              <span className="block truncate font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                                {item.subtitle}
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {item.badge && (
                            <span className="border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {item.badge}
                            </span>
                          )}
                          {isSelected && (
                            <span className="font-mono text-[10px] font-semibold text-blue-700 dark:text-cyan-300">
                              ↵
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Keyboard Hints */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span>{t('commandPalette.footerHints')}</span>
          <span className="font-mono tabular-nums">
            {t('commandPalette.matchCount', { count: flatOrderedItems.length })}
          </span>
        </div>
      </div>
    </div>
  );
};
