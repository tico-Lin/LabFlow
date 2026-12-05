// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useState } from 'react';
import {
  AutoSaveIntervalPref,
  ChemTemplateClickMode,
  DefaultLayoutPref,
  DelocalizedArcStylePref,
  LabFlowPreferences,
  loadPreferences,
  PrivateApiAuthMode,
  resetPreferences,
  subscribePreferences,
  updatePreferences,
} from '../engines/preferencesEngine';
import type { ChemStylePreset } from '../engines/chemDrawEngine';
import { formatFileSize } from '../engines/labFileVault';
import { ONBOARDING_RESET_EVENT, ONBOARDING_STORAGE_KEY } from './HomePortalView';
import { useI18n } from '../i18n/I18nContext';
import type { SupportedLocale } from '../i18n/types';

interface MaskedKeyStatus {
  configured: boolean;
  source: 'vault' | 'env' | 'none';
  masked: string;
}

interface ServerPrivateApiState {
  config: {
    enablePrivateServer: boolean;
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
  };
  keys: {
    PRIVATE_CHEM_API_KEY: MaskedKeyStatus;
    CHEMSPIDER_API_KEY: MaskedKeyStatus;
    REAXYS_API_KEY: MaskedKeyStatus;
    MATERIALS_PROJECT_API_KEY: MaskedKeyStatus;
  };
}

interface SystemDiagnosticsSnapshot {
  checkedAt: string;
  backendOk: boolean;
  backendVersion: string;
  backendEngines: number;
  diskFiles: number;
  diskBytes: number;
  diskFolders: number;
  cloudConnectedCount: number;
  googleConnected: boolean;
  oneDriveConnected: boolean;
}

interface SettingsPreferencesModalProps {
  open: boolean;
  onClose: () => void;
  isDark: boolean;
  onSetDark: (dark: boolean) => void;
  onApplyDefaultLayout?: (layout: DefaultLayoutPref) => void;
  onOpenGateways?: () => void;
  onOpenCloudSync?: () => void;
}

type SettingsTab = 'general' | 'chemdraw' | 'private_apis' | 'system_status';

export const SettingsPreferencesModal: React.FC<SettingsPreferencesModalProps> = ({
  open,
  onClose,
  isDark,
  onSetDark,
  onApplyDefaultLayout,
  onOpenGateways,
  onOpenCloudSync,
}) => {
  const { t, locale, locales, setLocale } = useI18n();
  const [activeTab, setActiveTab] = useState<SettingsTab>('chemdraw');
  const [prefs, setPrefs] = useState<LabFlowPreferences>(() => loadPreferences());
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagnostics, setDiagnostics] = useState<SystemDiagnosticsSnapshot>({
    checkedAt: '',
    backendOk: false,
    backendVersion: '—',
    backendEngines: 14,
    diskFiles: 0,
    diskBytes: 0,
    diskFolders: 0,
    cloudConnectedCount: 0,
    googleConnected: false,
    oneDriveConnected: false,
  });

  // Server Private API Vault state
  const [serverKeys, setServerKeys] = useState<ServerPrivateApiState['keys']>({
    PRIVATE_CHEM_API_KEY: { configured: false, source: 'none', masked: '' },
    CHEMSPIDER_API_KEY: { configured: false, source: 'none', masked: '' },
    REAXYS_API_KEY: { configured: false, source: 'none', masked: '' },
    MATERIALS_PROJECT_API_KEY: { configured: false, source: 'none', masked: '' },
  });
  const [keyDrafts, setKeyDrafts] = useState<{
    PRIVATE_CHEM_API_KEY: string;
    CHEMSPIDER_API_KEY: string;
    REAXYS_API_KEY: string;
    MATERIALS_PROJECT_API_KEY: string;
  }>({
    PRIVATE_CHEM_API_KEY: '',
    CHEMSPIDER_API_KEY: '',
    REAXYS_API_KEY: '',
    MATERIALS_PROJECT_API_KEY: '',
  });
  const [savingApi, setSavingApi] = useState(false);
  const [testingApi, setTestingApi] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    target: string;
    status?: number;
    latencyMs: number;
    message: string;
  } | null>(null);

  useEffect(() => {
    const unsub = subscribePreferences((next) => setPrefs(next));
    return unsub;
  }, []);

  const fetchLiveDiagnostics = async () => {
    setDiagLoading(true);
    try {
      const [healthRes, treeRes, cloudRes] = await Promise.allSettled([
        fetch('/api/v1/health').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/v1/workspace-fs/tree').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/v1/cloud-sync/status').then((r) => (r.ok ? r.json() : null)),
      ]);
      const health = healthRes.status === 'fulfilled' ? healthRes.value : null;
      const tree = treeRes.status === 'fulfilled' ? treeRes.value : null;
      const cloud = cloudRes.status === 'fulfilled' ? cloudRes.value : null;
      const gConn = Boolean(
        cloud?.accounts?.google_drive?.connected ?? cloud?.providers?.google_drive?.connected
      );
      const oConn = Boolean(
        cloud?.accounts?.onedrive?.connected ?? cloud?.providers?.onedrive?.connected
      );
      setDiagnostics({
        checkedAt: new Date().toLocaleTimeString(),
        backendOk: Boolean(health && health.status === 'ok'),
        backendVersion: health?.version ? String(health.version) : '—',
        backendEngines: typeof health?.engines === 'number' ? health.engines : 14,
        diskFiles: typeof tree?.stats?.totalFiles === 'number' ? tree.stats.totalFiles : 0,
        diskBytes: typeof tree?.stats?.totalBytes === 'number' ? tree.stats.totalBytes : 0,
        diskFolders: Array.isArray(tree?.folders) ? tree.folders.length : 0,
        cloudConnectedCount: (gConn ? 1 : 0) + (oConn ? 1 : 0),
        googleConnected: gConn,
        oneDriveConnected: oConn,
      });
    } finally {
      setDiagLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    setErrorMsg(null);
    void fetchLiveDiagnostics();
    fetch('/api/v1/settings/private-apis')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ServerPrivateApiState | null) => {
        if (!active || !data) return;
        setServerKeys(data.keys);
        if (data.config) {
          updatePreferences({
            privateApis: {
              enablePrivateServer: data.config.enablePrivateServer,
              privateBaseUrl: data.config.privateBaseUrl,
              authMode: data.config.authMode,
              propertiesPath: data.config.propertiesPath,
              spectraPath: data.config.spectraPath,
              iupacPath: data.config.iupacPath,
              allowPublicFallback: data.config.allowPublicFallback,
              enablePubChem: data.config.enablePubChem,
              enableNciCactus: data.config.enableNciCactus,
              enableMassBankNmrShiftDb: data.config.enableMassBankNmrShiftDb,
              enableCodOptimade: data.config.enableCodOptimade ?? true,
              timeoutMs: data.config.timeoutMs,
            },
          });
        }
      })
      .catch(() => {
        // offline mode keeps local preference defaults
      });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setErrorMsg(null);
    window.setTimeout(() => {
      setNotice((cur) => (cur === msg ? null : cur));
    }, 3000);
  };

  const handleResetDefaults = () => {
    const next = resetPreferences();
    setPrefs(next);
    onApplyDefaultLayout?.(next.general.defaultLayout);
    flashNotice(t('settings.savedNotice'));
  };

  const handleExportPreferencesJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      appVersion: 'LabFlow v1.0',
      locale,
      preferences: loadPreferences(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'labflow-preferences.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    flashNotice(t('v19.statusExportedNotice'));
  };

  const handleResetOnboardingGuide = () => {
    try {
      window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
      window.dispatchEvent(new Event(ONBOARDING_RESET_EVENT));
    } catch {
      // ignore storage errors
    }
    flashNotice(t('v19.statusOnboardingResetNotice'));
  };

  const configuredVaultKeysCount = Object.values(serverKeys).filter((k) => k.configured).length;
  const totalVaultKeysCount = Object.keys(serverKeys).length;

  const handleSavePrivateApiConfig = async (clearKeyName?: keyof typeof keyDrafts) => {
    setSavingApi(true);
    setErrorMsg(null);
    try {
      const keysPayload: Record<string, string | null> = {};
      if (clearKeyName) {
        keysPayload[clearKeyName] = null;
      } else {
        for (const k of [
          'PRIVATE_CHEM_API_KEY',
          'CHEMSPIDER_API_KEY',
          'REAXYS_API_KEY',
          'MATERIALS_PROJECT_API_KEY',
        ] as const) {
          if (keyDrafts[k].trim()) {
            keysPayload[k] = keyDrafts[k].trim();
          }
        }
      }
      const resp = await fetch('/api/v1/settings/private-apis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...prefs.privateApis,
          keys: keysPayload,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setErrorMsg(json?.error || 'Failed to save private API settings.');
        return;
      }
      if (json.keys) setServerKeys(json.keys);
      setKeyDrafts({
        PRIVATE_CHEM_API_KEY: '',
        CHEMSPIDER_API_KEY: '',
        REAXYS_API_KEY: '',
        MATERIALS_PROJECT_API_KEY: '',
      });
      flashNotice(t('settings.apiSavedNotice'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error saving private API settings.');
    } finally {
      setSavingApi(false);
    }
  };

  const handleTestPrivateApi = async () => {
    setTestingApi(true);
    setTestResult(null);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/v1/settings/private-apis/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          privateBaseUrl: prefs.privateApis.privateBaseUrl,
        }),
      });
      const json = await resp.json();
      setTestResult(json);
    } catch (err) {
      setTestResult({
        ok: false,
        target: prefs.privateApis.privateBaseUrl || 'PubChem',
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'Test request failed.',
      });
    } finally {
      setTestingApi(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('settings.modalTitle')}
      data-testid="settings-preferences-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col border border-slate-300 bg-white text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="min-w-0">
            <h2 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              {t('settings.modalTitle')}
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {t('settings.modalSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="settings-reset-btn"
              onClick={handleResetDefaults}
              className="border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {t('settings.resetDefaultsBtn')}
            </button>
            <button
              type="button"
              data-testid="settings-close-btn"
              onClick={onClose}
              className="border border-slate-300 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800 whitespace-nowrap dark:border-slate-600 dark:bg-slate-100 dark:text-slate-900"
            >
              {t('settings.closeBtn')}
            </button>
          </div>
        </div>

        {/* 4-Tab Strip */}
        <div
          role="tablist"
          aria-label={t('settings.modalTitle')}
          className="flex overflow-x-auto border-b border-slate-200 bg-slate-100/70 px-5 dark:border-slate-800 dark:bg-slate-950/70"
        >
          {(
            [
              { id: 'general', labelKey: 'settings.tabGeneral' },
              { id: 'chemdraw', labelKey: 'settings.tabChemdraw' },
              { id: 'private_apis', labelKey: 'settings.tabPrivateApis' },
              { id: 'system_status', labelKey: 'v19.settingsTabSystemStatus' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`settings-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`border-b-2 px-4 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-blue-600 bg-white text-blue-700 dark:border-cyan-400 dark:bg-slate-900 dark:text-cyan-300'
                    : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {t(tab.labelKey)}
              </button>
            );
          })}
        </div>

        {/* Live Feedback Banner */}
        {(notice || errorMsg) && (
          <div
            role="status"
            data-testid="settings-status-banner"
            className={`border-b px-5 py-2 text-xs font-medium ${
              errorMsg
                ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
            }`}
          >
            {errorMsg || notice}
          </div>
        )}

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 text-xs">
          {/* TAB 1: General Preferences */}
          {activeTab === 'general' && (
            <div data-testid="settings-pane-general" className="space-y-4">
              <div className="border-b border-slate-200 pb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                {t('settings.generalSectionTitle')}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="mb-2 font-semibold text-slate-800 dark:text-slate-200">
                    {t('settings.themeLabel')}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="settings-theme-light"
                      onClick={() => {
                        onSetDark(false);
                        flashNotice(t('settings.savedNotice'));
                      }}
                      className={`border px-3 py-2 text-xs font-medium transition-colors ${
                        !isDark
                          ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {t('settings.themeLight')}
                    </button>
                    <button
                      type="button"
                      data-testid="settings-theme-dark"
                      onClick={() => {
                        onSetDark(true);
                        flashNotice(t('settings.savedNotice'));
                      }}
                      className={`border px-3 py-2 text-xs font-medium transition-colors ${
                        isDark
                          ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {t('settings.themeDark')}
                    </button>
                  </div>
                </div>

                <div className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="mb-2 font-semibold text-slate-800 dark:text-slate-200">
                    {t('settings.defaultLayoutLabel')}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['tabbed', 'tile-split'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        data-testid={`settings-layout-${mode}`}
                        onClick={() => {
                          updatePreferences({ general: { defaultLayout: mode } });
                          onApplyDefaultLayout?.(mode);
                          flashNotice(t('settings.savedNotice'));
                        }}
                        className={`border px-3 py-2 text-xs font-medium transition-colors ${
                          prefs.general.defaultLayout === mode
                            ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {mode === 'tabbed' ? t('settings.layoutTabbed') : t('settings.layoutTileSplit')}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <label className="block">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {t('v19.settingsLanguageLabel')}
                    </span>
                    <select
                      data-testid="settings-language-select"
                      value={locale}
                      onChange={(e) => {
                        setLocale(e.target.value as SupportedLocale);
                        flashNotice(t('settings.savedNotice'));
                      }}
                      className="mt-2 block w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      {locales.map((item) => (
                        <option key={item.code} value={item.code}>
                          {item.nativeLabel}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <label className="block">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {t('settings.chartLocaleLockLabel')}
                    </span>
                    <select
                      data-testid="settings-chart-locale-lock"
                      value={prefs.general.chartLocaleLock}
                      onChange={(e) => {
                        updatePreferences({
                          general: { chartLocaleLock: e.target.value as 'follow-ui' | 'en-journal' },
                        });
                        flashNotice(t('settings.savedNotice'));
                      }}
                      className="mt-2 block w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="follow-ui">{t('settings.chartLockFollow')}</option>
                      <option value="en-journal">{t('settings.chartLockEn')}</option>
                    </select>
                  </label>
                </div>

                <div className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <label className="block">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {t('settings.autoSaveLabel')}
                    </span>
                    <select
                      data-testid="settings-autosave-select"
                      value={prefs.general.autoSaveSec}
                      onChange={(e) => {
                        updatePreferences({
                          general: { autoSaveSec: Number(e.target.value) as AutoSaveIntervalPref },
                        });
                        flashNotice(t('settings.savedNotice'));
                      }}
                      className="mt-2 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value={0}>{t('settings.autoSaveOff')}</option>
                      <option value={30}>{t('settings.autoSaveSec', { sec: 30 })}</option>
                      <option value={120}>{t('settings.autoSaveSec', { sec: 120 })}</option>
                      <option value={300}>{t('settings.autoSaveSec', { sec: 300 })}</option>
                    </select>
                  </label>
                </div>

                {onOpenGateways && (
                  <div className="flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {t('v19.settingsOpenGatewaysBtn')}
                    </div>
                    <button
                      type="button"
                      data-testid="settings-open-gateways-btn"
                      onClick={() => {
                        onClose();
                        onOpenGateways();
                      }}
                      className="mt-2 border border-blue-600 bg-blue-50 px-3 py-1.5 text-left text-xs font-semibold text-blue-800 hover:bg-blue-100 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200"
                    >
                      {t('v19.settingsOpenGatewaysBtn')} →
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Drawing & Molecular Sketcher Preferences */}
          {activeTab === 'chemdraw' && (
            <div data-testid="settings-pane-chemdraw" className="space-y-4">
              <div className="border-b border-slate-200 pb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                {t('settings.chemdrawSectionTitle')}
              </div>

              {/* Replace vs Append Mode */}
              <div className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="mb-2 font-semibold text-slate-900 dark:text-slate-100">
                  {t('settings.templateModeLabel')}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(
                    [
                      { id: 'replace', labelKey: 'settings.templateModeReplace' },
                      { id: 'append', labelKey: 'settings.templateModeAppend' },
                    ] as Array<{ id: ChemTemplateClickMode; labelKey: 'settings.templateModeReplace' | 'settings.templateModeAppend' }>
                  ).map((opt) => (
                    <label
                      key={opt.id}
                      data-testid={`settings-template-mode-${opt.id}`}
                      className={`flex cursor-pointer items-center gap-2 border px-3 py-2 text-xs font-medium transition-colors ${
                        prefs.chemdraw.templateClickMode === opt.id
                          ? 'border-blue-600 bg-blue-50 text-blue-900 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="chemTemplateClickMode"
                        checked={prefs.chemdraw.templateClickMode === opt.id}
                        onChange={() => {
                          updatePreferences({ chemdraw: { templateClickMode: opt.id } });
                          flashNotice(t('settings.savedNotice'));
                        }}
                        className="accent-blue-600"
                      />
                      <span>{t(opt.labelKey)}</span>
                    </label>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      data-testid="settings-auto-tint-checkbox"
                      checked={prefs.chemdraw.autoTintAppended}
                      onChange={(e) => {
                        updatePreferences({ chemdraw: { autoTintAppended: e.target.checked } });
                        flashNotice(t('settings.savedNotice'));
                      }}
                      className="mt-0.5 accent-blue-600"
                    />
                    <span>
                      <strong className="block text-slate-900 dark:text-slate-100">
                        {t('settings.autoTintLabel')}
                      </strong>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('settings.autoTintDesc')}
                      </span>
                    </span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">{t('settings.paletteLabel')}:</span>
                    {prefs.chemdraw.appendPalette.map((hex, i) => (
                      <span
                        key={`${hex}-${i}`}
                        title={hex}
                        className="inline-block h-4 w-4 border border-slate-300 dark:border-slate-600"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Rendering Style, Bond Scale, Heteroatoms & Delocalized Arc Style */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <label className="block">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {t('settings.defaultStyleLabel')}
                    </span>
                    <select
                      data-testid="settings-chemdraw-style"
                      value={prefs.chemdraw.defaultStyle}
                      onChange={(e) => {
                        updatePreferences({
                          chemdraw: { defaultStyle: e.target.value as ChemStylePreset },
                        });
                        flashNotice(t('settings.savedNotice'));
                      }}
                      className="mt-2 block w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="acs-1996">ACS Document 1996</option>
                      <option value="rsc">RSC (Royal Society of Chemistry)</option>
                      <option value="dark-beamline">Dark Beamline</option>
                    </select>
                  </label>

                  <label className="mt-3 block">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {t('settings.bondLengthScaleLabel')}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-blue-700 dark:text-cyan-300">
                        {Math.round(prefs.chemdraw.bondLengthScale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.85}
                      max={1.35}
                      step={0.05}
                      data-testid="settings-bond-scale"
                      value={prefs.chemdraw.bondLengthScale}
                      onChange={(e) => {
                        updatePreferences({
                          chemdraw: { bondLengthScale: parseFloat(e.target.value) },
                        });
                      }}
                      className="mt-1.5 w-full accent-blue-600"
                    />
                  </label>
                </div>

                <div className="space-y-3 border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div>
                    <div className="mb-1.5 font-semibold text-slate-800 dark:text-slate-200">
                      {t('settings.arcStyleLabel')}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'dashed', labelKey: 'settings.arcStyleDashed' },
                          { id: 'solid', labelKey: 'settings.arcStyleSolid' },
                        ] as Array<{ id: DelocalizedArcStylePref; labelKey: 'settings.arcStyleDashed' | 'settings.arcStyleSolid' }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`settings-arc-style-${opt.id}`}
                          onClick={() => {
                            updatePreferences({ chemdraw: { delocalizedArcStyle: opt.id } });
                            flashNotice(t('settings.savedNotice'));
                          }}
                          className={`border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                            prefs.chemdraw.delocalizedArcStyle === opt.id
                              ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200'
                              : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          {t(opt.labelKey)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    <input
                      type="checkbox"
                      data-testid="settings-color-heteroatoms"
                      checked={prefs.chemdraw.colorHeteroatoms}
                      onChange={(e) => {
                        updatePreferences({ chemdraw: { colorHeteroatoms: e.target.checked } });
                        flashNotice(t('settings.savedNotice'));
                      }}
                      className="accent-blue-600"
                    />
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {t('settings.colorHeteroatomsLabel')}
                    </span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Private Chemical & Spectral API Vault */}
          {activeTab === 'private_apis' && (
            <div data-testid="settings-pane-private-apis" className="space-y-4">
              <div className="border-b border-slate-200 pb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                {t('settings.apiSectionTitle')}
              </div>

              <div className="border-l-2 border-blue-600 bg-blue-50/70 px-3 py-2 text-[11px] text-slate-700 dark:border-cyan-400 dark:bg-slate-950 dark:text-slate-300">
                {t('settings.apiSecurityNotice')}
              </div>

              {/* Private Server Endpoint Config */}
              <div className="space-y-3 border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                  <input
                    type="checkbox"
                    data-testid="settings-enable-private-api"
                    checked={prefs.privateApis.enablePrivateServer}
                    onChange={(e) =>
                      updatePreferences({ privateApis: { enablePrivateServer: e.target.checked } })
                    }
                    className="accent-blue-600"
                  />
                  <span>{t('settings.enablePrivateLabel')}</span>
                </label>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <label className="block md:col-span-2">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {t('settings.privateBaseUrlLabel')}
                    </span>
                    <input
                      type="url"
                      data-testid="settings-private-base-url"
                      value={prefs.privateApis.privateBaseUrl}
                      onChange={(e) =>
                        updatePreferences({ privateApis: { privateBaseUrl: e.target.value } })
                      }
                      placeholder={t('settings.privateBaseUrlPlaceholder')}
                      className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {t('settings.authModeLabel')}
                    </span>
                    <select
                      data-testid="settings-private-auth-mode"
                      value={prefs.privateApis.authMode}
                      onChange={(e) =>
                        updatePreferences({
                          privateApis: { authMode: e.target.value as PrivateApiAuthMode },
                        })
                      }
                      className="mt-1 block w-full border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="bearer">{t('settings.authBearer')}</option>
                      <option value="x-api-key">{t('settings.authXApiKey')}</option>
                    </select>
                  </label>
                </div>

                <div>
                  <div className="mb-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {t('settings.pathsHeading')}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{t('settings.pathProps')}</span>
                      <input
                        type="text"
                        value={prefs.privateApis.propertiesPath}
                        onChange={(e) =>
                          updatePreferences({ privateApis: { propertiesPath: e.target.value } })
                        }
                        className="mt-0.5 block w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{t('settings.pathSpectra')}</span>
                      <input
                        type="text"
                        value={prefs.privateApis.spectraPath}
                        onChange={(e) =>
                          updatePreferences({ privateApis: { spectraPath: e.target.value } })
                        }
                        className="mt-0.5 block w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{t('settings.pathIupac')}</span>
                      <input
                        type="text"
                        value={prefs.privateApis.iupacPath}
                        onChange={(e) =>
                          updatePreferences({ privateApis: { iupacPath: e.target.value } })
                        }
                        className="mt-0.5 block w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Encrypted Vault Keys */}
              <div className="space-y-2.5 border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {t('settings.keysHeading')}
                </div>
                {(
                  [
                    { id: 'PRIVATE_CHEM_API_KEY', labelKey: 'settings.keyPrivateLabel' },
                    { id: 'CHEMSPIDER_API_KEY', labelKey: 'settings.keyChemSpiderLabel' },
                    { id: 'REAXYS_API_KEY', labelKey: 'settings.keyReaxysLabel' },
                    { id: 'MATERIALS_PROJECT_API_KEY', labelKey: 'settings.keyMaterialsProjectLabel' },
                  ] as const
                ).map((item) => {
                  const st = serverKeys[item.id];
                  return (
                    <div
                      key={item.id}
                      className="grid grid-cols-1 items-center gap-2 border-t border-slate-200/80 pt-2 first:border-t-0 first:pt-0 sm:grid-cols-12 dark:border-slate-800"
                    >
                      <div className="sm:col-span-5">
                        <div className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
                          {t(item.labelKey)}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                          {st.configured ? (
                            <span
                              data-testid={`settings-key-status-${item.id}`}
                              className="font-semibold text-emerald-700 dark:text-emerald-400"
                            >
                              {t('settings.keyConfiguredBadge', { masked: st.masked })}
                            </span>
                          ) : (
                            <span data-testid={`settings-key-status-${item.id}`}>
                              {t('settings.keyNotConfiguredBadge')}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 sm:col-span-7">
                        <input
                          type="password"
                          autoComplete="off"
                          data-testid={`settings-key-input-${item.id}`}
                          value={keyDrafts[item.id]}
                          onChange={(e) =>
                            setKeyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          placeholder={t('settings.keyPlaceholder')}
                          className="min-w-0 flex-1 border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                        />
                        {st.configured && st.source === 'vault' && (
                          <button
                            type="button"
                            onClick={() => handleSavePrivateApiConfig(item.id)}
                            className="border border-rose-300 bg-white px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:bg-slate-900 dark:text-rose-300"
                          >
                            {t('settings.clearKeyBtn')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Public Fallback Controls */}
              <div className="space-y-2 border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {t('settings.publicFallbackHeading')}
                </div>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    data-testid="settings-allow-public-fallback"
                    checked={prefs.privateApis.allowPublicFallback}
                    onChange={(e) =>
                      updatePreferences({ privateApis: { allowPublicFallback: e.target.checked } })
                    }
                    className="accent-blue-600"
                  />
                  <span className="font-medium">{t('settings.allowPublicFallbackLabel')}</span>
                </label>
                <div className="grid grid-cols-1 gap-1.5 pl-5 text-[11px] text-slate-600 dark:text-slate-300">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={prefs.privateApis.enablePubChem}
                      onChange={(e) =>
                        updatePreferences({ privateApis: { enablePubChem: e.target.checked } })
                      }
                      className="accent-blue-600"
                    />
                    <span>{t('settings.enablePubChemLabel')}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={prefs.privateApis.enableNciCactus}
                      onChange={(e) =>
                        updatePreferences({ privateApis: { enableNciCactus: e.target.checked } })
                      }
                      className="accent-blue-600"
                    />
                    <span>{t('settings.enableCactusLabel')}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={prefs.privateApis.enableMassBankNmrShiftDb}
                      onChange={(e) =>
                        updatePreferences({
                          privateApis: { enableMassBankNmrShiftDb: e.target.checked },
                        })
                      }
                      className="accent-blue-600"
                    />
                    <span>{t('settings.enableSpectralRefLabel')}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      data-testid="settings-enable-cod-optimade"
                      checked={prefs.privateApis.enableCodOptimade}
                      onChange={(e) =>
                        updatePreferences({
                          privateApis: { enableCodOptimade: e.target.checked },
                        })
                      }
                      className="accent-blue-600"
                    />
                    <span>{t('settings.enableCodOptimadeLabel')}</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <label className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-600 dark:text-slate-300">
                      {t('settings.timeoutLabel')}:
                    </span>
                    <input
                      type="number"
                      min={1000}
                      max={10000}
                      step={500}
                      value={prefs.privateApis.timeoutMs}
                      onChange={(e) =>
                        updatePreferences({
                          privateApis: { timeoutMs: parseInt(e.target.value, 10) || 4000 },
                        })
                      }
                      className="w-24 border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="settings-test-api-btn"
                      disabled={testingApi}
                      onClick={handleTestPrivateApi}
                      className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {testingApi ? t('settings.testingBtn') : t('settings.testConnBtn')}
                    </button>
                    <button
                      type="button"
                      data-testid="settings-save-api-btn"
                      disabled={savingApi}
                      onClick={() => handleSavePrivateApiConfig()}
                      className="bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {t('settings.saveApiBtn')}
                    </button>
                  </div>
                </div>

                {testResult && (
                  <div
                    data-testid="settings-test-result"
                    className={`border px-3 py-2 font-mono text-[11px] ${
                      testResult.ok
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                        : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                    }`}
                  >
                    <strong>{testResult.ok ? 'OK' : 'NOTICE'}</strong> · {testResult.target} ({testResult.latencyMs} ms) —{' '}
                    {testResult.message}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: SYSTEM STATUS & DIAGNOSTICS */}
          {activeTab === 'system_status' && (
            <div data-testid="settings-pane-system-status" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t('v19.statusSectionTitle')}
                  </h3>
                  {diagnostics.checkedAt && (
                    <p className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                      {diagnostics.checkedAt}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  data-testid="settings-status-refresh-btn"
                  disabled={diagLoading}
                  onClick={() => void fetchLiveDiagnostics()}
                  className="border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {diagLoading ? '…' : t('v19.statusRefreshBtn')}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* 1. Backend API Health */}
                <div
                  data-testid="status-card-backend"
                  className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {t('v19.statusBackendTitle')}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap">
                      <span
                        className={`h-2 w-2 shrink-0 ${
                          diagnostics.backendOk ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <span
                        className={
                          diagnostics.backendOk
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {diagnostics.backendOk
                          ? t('v19.statusBackendOnline')
                          : t('v19.statusBackendOffline')}
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                    v{diagnostics.backendVersion} · {diagnostics.backendEngines} engines
                  </div>
                </div>

                {/* 2. Physical Disk Workspace */}
                <div
                  data-testid="status-card-disk"
                  className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {t('v19.statusDiskTitle')}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      <span className="h-2 w-2 shrink-0 bg-emerald-500" />
                      <span>HDF5 / ZIP</span>
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {t('v19.statusDiskPath')}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                    {t('v19.statusDiskSummary', {
                      files: diagnostics.diskFiles,
                      size: formatFileSize(diagnostics.diskBytes),
                      folders: diagnostics.diskFolders,
                    })}
                  </div>
                </div>

                {/* 3. AES-256-GCM Encrypted Key Vault */}
                <div
                  data-testid="status-card-vault"
                  className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {t('v19.statusVaultTitle')}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap">
                      <span
                        className={`h-2 w-2 shrink-0 ${
                          configuredVaultKeysCount > 0 ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {configuredVaultKeysCount}/{totalVaultKeysCount}
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 text-[11px] text-slate-600 dark:text-slate-300">
                    {t('v19.statusVaultSummary', {
                      count: configuredVaultKeysCount,
                      total: totalVaultKeysCount,
                    })}
                  </div>
                </div>

                {/* 4. Cloud Sync Providers */}
                <div
                  data-testid="status-card-cloud"
                  className="border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {t('v19.statusCloudTitle')}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap">
                      <span
                        className={`h-2 w-2 shrink-0 ${
                          diagnostics.cloudConnectedCount > 0 ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {diagnostics.cloudConnectedCount}/2
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 text-[11px] text-slate-600 dark:text-slate-300">
                    {diagnostics.cloudConnectedCount > 0
                      ? t('v19.statusCloudConnected', { count: diagnostics.cloudConnectedCount })
                      : t('v19.statusCloudNone')}
                  </div>
                </div>
              </div>

              {/* Maintenance & Backup Actions */}
              <div className="border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <h4 className="mb-3 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {t('v19.statusToolsTitle')}
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="settings-export-prefs-btn"
                    onClick={handleExportPreferencesJson}
                    className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    {t('v19.statusExportPrefsBtn')}
                  </button>
                  <button
                    type="button"
                    data-testid="settings-reset-onboarding-btn"
                    onClick={handleResetOnboardingGuide}
                    className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    {t('v19.statusResetOnboardingBtn')}
                  </button>
                  {onOpenCloudSync && (
                    <button
                      type="button"
                      data-testid="settings-open-cloudsync-btn"
                      onClick={() => {
                        onClose();
                        onOpenCloudSync();
                      }}
                      className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      {t('v19.statusOpenCloudSyncBtn')}
                    </button>
                  )}
                  {onOpenGateways && (
                    <button
                      type="button"
                      data-testid="settings-status-open-gateways-btn"
                      onClick={() => {
                        onClose();
                        onOpenGateways();
                      }}
                      className="border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap dark:border-blue-800 dark:bg-blue-950/60 dark:text-cyan-300 dark:hover:bg-blue-900/50"
                    >
                      {t('v19.settingsOpenGatewaysBtn')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
