// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useState } from 'react';
import {
  APP_STORE_MANIFESTS,
  AppCategoryId,
  detectActiveDomainPack,
  DOMAIN_PACKS,
  DomainPackId,
  LabFlowAppManifest,
} from '../engines/appRegistryEngine';
import type { WorkspaceToolId } from '../engines/homeLayoutEngine';
import { useI18n } from '../i18n/I18nContext';
import type { TranslationKey } from '../i18n/i18nEngine';

interface AppStoreModalProps {
  open: boolean;
  enabledApps: WorkspaceToolId[];
  onClose: () => void;
  onApplyPack: (packId: DomainPackId) => void;
  onToggleApp: (appId: WorkspaceToolId) => void;
  onLaunchApp: (appId: WorkspaceToolId) => void;
}

const CATEGORY_ORDER: AppCategoryId[] = ['core_data', 'authoring', 'science_pro', 'media_cad'];

export const AppStoreModal: React.FC<AppStoreModalProps> = ({
  open,
  enabledApps,
  onClose,
  onApplyPack,
  onToggleApp,
  onLaunchApp,
}) => {
  const { t } = useI18n();
  const [categoryFilter, setCategoryFilter] = useState<AppCategoryId | 'all'>('all');

  if (!open) return null;

  const activePack = detectActiveDomainPack(enabledApps);
  const enabledSet = new Set<string>(enabledApps);
  const visibleManifests =
    categoryFilter === 'all'
      ? APP_STORE_MANIFESTS
      : APP_STORE_MANIFESTS.filter((m) => m.category === categoryFilter);

  const renderCard = (app: LabFlowAppManifest) => {
    const isComingSoon = app.status === 'coming_soon';
    const isEnabled = !isComingSoon && enabledSet.has(app.id);

    return (
      <div
        key={app.id}
        data-testid={`appstore-card-${app.id}`}
        className={`flex flex-col justify-between border p-3 transition-colors ${
          isComingSoon
            ? 'border-dashed border-slate-300 bg-slate-50/80 dark:border-slate-700 dark:bg-slate-900/60'
            : isEnabled
              ? 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
              : 'border-slate-200 bg-slate-50/60 opacity-80 dark:border-slate-800 dark:bg-slate-950/60'
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center border text-sm ${app.accentClass}`}
              >
                {app.icon}
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {t(app.nameKey as TranslationKey)}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  {app.version} · {t(`appStore.categories.${app.category}` as TranslationKey)}
                </div>
              </div>
            </div>

            {isComingSoon ? (
              <span className="shrink-0 border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200">
                {t('appStore.comingSoonBadge')}
              </span>
            ) : (
              <label className="inline-flex cursor-pointer items-center gap-1.5 shrink-0">
                <input
                  type="checkbox"
                  data-testid={`appstore-toggle-${app.id}`}
                  checked={isEnabled}
                  onChange={() => onToggleApp(app.id as WorkspaceToolId)}
                  className="h-3.5 w-3.5 accent-blue-600"
                />
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  {isEnabled ? t('appStore.enabledLabel') : t('appStore.disabledLabel')}
                </span>
              </label>
            )}
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
            {t(app.descKey as TranslationKey)}
          </p>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 dark:border-slate-800">
          <span className="font-mono text-[10px] text-slate-400">
            {app.supportsMultiInstance ? t('appStore.multiWindowTag') : t('appStore.singleWindowTag')}
          </span>
          {!isComingSoon && (
            <button
              type="button"
              data-testid={`appstore-launch-${app.id}`}
              disabled={!isEnabled}
              onClick={() => {
                onLaunchApp(app.id as WorkspaceToolId);
                onClose();
              }}
              className={`px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                isEnabled
                  ? 'bg-slate-900 text-white hover:bg-blue-700 dark:bg-cyan-600 dark:hover:bg-cyan-500'
                  : 'cursor-not-allowed bg-slate-200 text-slate-400 dark:bg-slate-800'
              }`}
            >
              {t('appStore.launchBtn')}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="appstore-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t('appStore.modalTitle')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[86vh] w-full max-w-5xl flex-col overflow-hidden border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-950">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('appStore.modalTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t('appStore.modalSubtitle', { count: enabledApps.length })}
            </p>
          </div>
          <button
            type="button"
            data-testid="appstore-close-btn"
            onClick={onClose}
            className="border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('appStore.closeBtn')}
          </button>
        </header>

        {/* Domain Packs 1-Click Preset Strip */}
        <section className="border-b border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-slate-950">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {t('appStore.domainPacksTitle')}
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              {activePack === 'custom'
                ? t('appStore.customPackActive')
                : t(`appStore.packs.${activePack}.name` as TranslationKey)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {DOMAIN_PACKS.map((pack) => {
              const isSelected = activePack === pack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  data-testid={`appstore-pack-${pack.id}`}
                  onClick={() => onApplyPack(pack.id)}
                  className={`border p-2.5 text-left transition-colors ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/80 dark:border-cyan-400 dark:bg-cyan-950/40'
                      : 'border-slate-200 bg-slate-50/70 hover:border-slate-400 dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {t(pack.nameKey as TranslationKey)}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {pack.enabledAppIds.length}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                    {t(pack.descKey as TranslationKey)}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Category Filter Bar */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50/80 px-5 py-2 dark:border-slate-800 dark:bg-slate-900/70">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`border px-2.5 py-0.5 text-[11px] font-medium ${
              categoryFilter === 'all'
                ? 'border-slate-900 bg-slate-900 text-white dark:border-cyan-400 dark:bg-cyan-600'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {t('appStore.filterAll')} ({APP_STORE_MANIFESTS.length})
          </button>
          {CATEGORY_ORDER.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`border px-2.5 py-0.5 text-[11px] font-medium ${
                categoryFilter === cat
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-cyan-400 dark:bg-cyan-600'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {t(`appStore.categories.${cat}` as TranslationKey)}
            </button>
          ))}
        </div>

        {/* App Cards Grid */}
        <div className="flex-1 overflow-y-auto bg-slate-100/60 p-5 dark:bg-slate-950">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {visibleManifests.map(renderCard)}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AppStoreModal;
