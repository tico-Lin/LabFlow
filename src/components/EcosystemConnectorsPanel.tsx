// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useState } from 'react';
import {
  dispatchCollabBotEvent,
  DispatchedBotPayloads,
  ECOSYSTEM_CATALOG,
  parseRisToStarMapNodes,
  queryUnifiedSciData,
  routeFileToStorageTier,
  SciDataDomain,
  StorageRoutingDecision,
  UnifiedSciDataResponse,
  VfsProviderId,
} from '../engines/ecosystemGatewayEngine';
import {
  buildDistributedSnapshotForMember,
  createDefaultCloudVaultRecords,
  createDefaultOrgUnitConfig,
  DistributedMemberManifest,
  mapManifestToSciDataEnterpriseKeys,
  ORG_UNIT_PRESETS,
  OrgUnitConfig,
  WorkspaceProvisionMode,
} from '../engines/credentialVaultEngine';
import { sha256Hex, SystemRole } from '../engines/corePlatformEngine';
import { useI18n } from '../i18n/I18nContext';

type ConnectorTab = 'vfs' | 'literature' | 'scidata' | 'bots';

const LS_REMEMBER_KEY = 'labflow_personal_byok_remember';
const LS_PERSONAL_KEYS = 'labflow_personal_byok_keys';

const PERSONAL_KEY_SERVICES = [
  { id: 'gemini-api', label: 'Google Gemini API' },
  { id: 'claude-api', label: 'Anthropic Claude API' },
  { id: 'openai-api', label: 'OpenAI API' },
  { id: 'materials-project', label: 'Materials Project' },
  { id: 'csd-python', label: 'CCDC CSD Python' },
  { id: 'reaxys-scifinder', label: 'Reaxys / SciFinder' },
  { id: 'chemspider', label: 'ChemSpider / CAS' },
  { id: 'zotero-web-v3', label: 'Zotero Web API v3' },
];

const SAMPLE_RIS = `TY  - JOUR
TI  - Kramers-Kronig Validation of Electrochemical Impedance Spectra
AU  - Boukamp, B. A.
PY  - 2024
JO  - Journal of Electroanalytical Chemistry
DO  - 10.1016/j.jelechem.2024.118001
KW  - Impedance
KW  - Lin-KK
ER  - `;

export const EcosystemConnectorsPanel: React.FC<{
  compact?: boolean;
  memberId?: string;
  vaultRevision?: number;
  role?: SystemRole;
}> = ({ compact = false, memberId = 'researcher_01', vaultRevision = 0, role }) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<ConnectorTab>('vfs');
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceProvisionMode>('org-cloud');
  const [rememberPersonalKeys, setRememberPersonalKeys] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(LS_REMEMBER_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [personalKeys, setPersonalKeys] = useState<Record<string, string>>(() => {
    try {
      if (typeof window === 'undefined') return {};
      if (window.localStorage.getItem(LS_REMEMBER_KEY) !== 'true') return {};
      const raw = window.localStorage.getItem(LS_PERSONAL_KEYS);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [selectedUnitId, setSelectedUnitId] = useState<string>('openlab-echem-01');
  const [availableUnits, setAvailableUnits] = useState<OrgUnitConfig[]>(ORG_UNIT_PRESETS);
  const [vaultConnected, setVaultConnected] = useState<boolean>(true);
  const [liveNetwork, setLiveNetwork] = useState<boolean>(true);
  const [manifest, setManifest] = useState<DistributedMemberManifest>(() =>
    buildDistributedSnapshotForMember({
      memberId,
      workspaceMode: 'org-cloud',
      orgUnit: createDefaultOrgUnitConfig(),
      vaultRecords: createDefaultCloudVaultRecords(),
    })
  );

  const [catalogMeta, setCatalogMeta] = useState<{
    totalServices: number;
    summary: { openRest: number; freemiumKey: number; enterpriseLicense: number; localWatcherOnly: number };
    services: typeof ECOSYSTEM_CATALOG;
  }>({
    totalServices: ECOSYSTEM_CATALOG.length,
    summary: {
      openRest: ECOSYSTEM_CATALOG.filter((s) => s.apiSupport === 'open-rest').length,
      freemiumKey: ECOSYSTEM_CATALOG.filter((s) => s.apiSupport === 'freemium-key').length,
      enterpriseLicense: ECOSYSTEM_CATALOG.filter((s) => s.apiSupport === 'enterprise-license').length,
      localWatcherOnly: ECOSYSTEM_CATALOG.filter((s) => s.apiSupport === 'local-watcher-only').length,
    },
    services: ECOSYSTEM_CATALOG,
  });

  // Tab 1: VFS Cold/Hot Tiering State
  const [vfsFile, setVfsFile] = useState('experiment_run_01.csv');
  const [vfsSize, setVfsSize] = useState(2418000);
  const [vfsRaw, setVfsRaw] = useState(true);
  const [vfsProvider, setVfsProvider] = useState<'' | VfsProviderId>('');
  const [vfsDecision, setVfsDecision] = useState<StorageRoutingDecision>(() =>
    routeFileToStorageTier('experiment_run_01.csv', 2418000, true)
  );

  // Tab 2: Zotero / EndNote .ris Bridge State
  const [risDraft, setRisDraft] = useState(SAMPLE_RIS);
  const [risNodes, setRisNodes] = useState(() => parseRisToStarMapNodes(SAMPLE_RIS));
  const [risRoundTrip, setRisRoundTrip] = useState('');

  // Tab 3: SciData Waterfall Query State
  const [sciFormula, setSciFormula] = useState('NaCl');
  const [sciDomain, setSciDomain] = useState<SciDataDomain>('crystallography');
  const [enterpriseKey, setEnterpriseKey] = useState('');
  const [sciResult, setSciResult] = useState<UnifiedSciDataResponse>(() =>
    queryUnifiedSciData({
      formulaOrSmiles: 'NaCl',
      domain: 'crystallography',
      enterpriseKeys: mapManifestToSciDataEnterpriseKeys(manifest),
    })
  );

  // Tab 4: Bot Dispatch Preview State
  const [botEventType, setBotEventType] = useState<
    'bloodline.invalidated' | 'signoff.requested' | 'experiment.created'
  >('signoff.requested');
  const [botSampleCode, setBotSampleCode] = useState('EXP-001');
  const [botSummary, setBotSummary] = useState('Dataset validation completed — ready for sign-off');
  const [botPayload, setBotPayload] = useState<DispatchedBotPayloads>(() =>
    dispatchCollabBotEvent({
      type: 'signoff.requested',
      sampleCode: 'EXP-001',
      summary: 'Dataset validation completed — ready for sign-off',
      sha256: sha256Hex('EXP-001:signoff'),
    })
  );

  useEffect(() => {
    fetch('/api/v1/ecosystem/catalog')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.services) setCatalogMeta(d);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    try {
      if (typeof window === 'undefined') return;
      if (rememberPersonalKeys) {
        window.localStorage.setItem(LS_REMEMBER_KEY, 'true');
        window.localStorage.setItem(LS_PERSONAL_KEYS, JSON.stringify(personalKeys));
      } else {
        window.localStorage.setItem(LS_REMEMBER_KEY, 'false');
        window.localStorage.removeItem(LS_PERSONAL_KEYS);
      }
    } catch {
      // Ignore storage quota errors in restricted sandboxes
    }
  }, [rememberPersonalKeys, personalKeys]);

  const handleClearPersonalKeys = () => {
    setPersonalKeys({});
    setRememberPersonalKeys(false);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(LS_PERSONAL_KEYS);
        window.localStorage.removeItem(LS_REMEMBER_KEY);
      }
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    fetch(
      `/api/v1/credentials/distribution?memberId=${encodeURIComponent(memberId)}&mode=${workspaceMode}&unitId=${encodeURIComponent(selectedUnitId)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.orgUnit && d?.vaultRecords) {
          setVaultConnected(true);
          if (Array.isArray(d.availableUnits) && d.availableUnits.length > 0) {
            setAvailableUnits(d.availableUnits);
          }
          setManifest(
            buildDistributedSnapshotForMember({
              memberId,
              workspaceMode,
              orgUnit: d.orgUnit,
              vaultRecords: d.vaultRecords,
              personalKeys,
            })
          );
        }
      })
      .catch(() => {
        setVaultConnected(false);
        const fallbackUnit =
          availableUnits.find((u) => u.unitId === selectedUnitId) ?? createDefaultOrgUnitConfig();
        setManifest(
          buildDistributedSnapshotForMember({
            memberId,
            workspaceMode,
            orgUnit: fallbackUnit,
            vaultRecords: createDefaultCloudVaultRecords(),
            personalKeys,
          })
        );
      });
  }, [memberId, workspaceMode, vaultRevision, personalKeys, selectedUnitId]);

  const handleUnitQuickSwitch = async (nextUnitId: string) => {
    setSelectedUnitId(nextUnitId);
    if (role === 'advisor' || role === 'cloud-hub') {
      try {
        await fetch('/api/v1/credentials/unit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role, unitId: nextUnitId }),
        });
      } catch {
        // Non-fatal fallback
      }
    }
  };

  const runVfsRoute = async () => {
    try {
      const r = await fetch('/api/v1/ecosystem/vfs-route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: vfsFile,
          sizeBytes: vfsSize,
          isImmutableRaw: vfsRaw,
          preferredProvider: vfsProvider || undefined,
        }),
      });
      if (r.ok) {
        const d = await r.json();
        if (d.decision) setVfsDecision(d.decision);
        return;
      }
    } catch {
      // fallback to deterministic engine
    }
    setVfsDecision(
      routeFileToStorageTier(vfsFile, vfsSize, vfsRaw, vfsProvider || undefined)
    );
  };

  const runRisParse = async () => {
    try {
      const r = await fetch('/api/v1/ecosystem/ris-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ risText: risDraft }),
      });
      if (r.ok) {
        const d = await r.json();
        setRisNodes(d.nodes ?? []);
        setRisRoundTrip(d.roundTripRis ?? '');
        return;
      }
    } catch {
      // fallback
    }
    setRisNodes(parseRisToStarMapNodes(risDraft));
  };

  const buildPersonalEnterpriseKeys = () => {
    const manualKey = enterpriseKey.trim();
    const out: Record<string, string> = {};
    if (personalKeys['csd-python']?.trim() || manualKey) {
      out.csd = (personalKeys['csd-python'] || manualKey).trim();
    }
    if (personalKeys['reaxys-scifinder']?.trim() || manualKey) {
      out.reaxys = (personalKeys['reaxys-scifinder'] || manualKey).trim();
      out.scifinder = (personalKeys['reaxys-scifinder'] || manualKey).trim();
    }
    if (personalKeys['materials-project']?.trim()) {
      out.mp = personalKeys['materials-project'].trim();
    }
    if (personalKeys['chemspider']?.trim()) {
      out.chemspider = personalKeys['chemspider'].trim();
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };

  const runSciQuery = async () => {
    const personalEnterprise = buildPersonalEnterpriseKeys();
    try {
      const r = await fetch('/api/v1/ecosystem/scidata-query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formulaOrSmiles: sciFormula,
          domain: sciDomain,
          workspaceMode,
          memberId,
          liveNetwork,
          enterpriseKeys: personalEnterprise,
        }),
      });
      if (r.ok) {
        const d = await r.json();
        setSciResult(d);
        return;
      }
    } catch {
      // fallback
    }
    setSciResult(
      queryUnifiedSciData({
        formulaOrSmiles: sciFormula,
        domain: sciDomain,
        enterpriseKeys: mapManifestToSciDataEnterpriseKeys(manifest, personalEnterprise),
      })
    );
  };

  const runBotDispatch = async () => {
    try {
      const r = await fetch('/api/v1/ecosystem/bot-dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: botEventType,
          sampleCode: botSampleCode,
          summary: botSummary,
        }),
      });
      if (r.ok) {
        const d = await r.json();
        if (d.payloads) {
          setBotPayload(d.payloads);
          return;
        }
      }
    } catch {
      // fallback
    }
    setBotPayload(
      dispatchCollabBotEvent({
        type: botEventType,
        sampleCode: botSampleCode,
        summary: botSummary,
        sha256: sha256Hex(`${botSampleCode}:${botEventType}:${botSummary}`),
      })
    );
  };

  const badgeTone = (support: string) => {
    if (support === 'open-rest') return 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
    if (support === 'freemium-key') return 'text-cyan-700 bg-cyan-50 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800';
    if (support === 'enterprise-license') return 'text-amber-700 bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
    return 'text-slate-600 bg-slate-100 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  };

  const sourceBadge = (serviceId: string) => {
    const res = manifest.resolutions.find((r) => r.serviceId === serviceId);
    if (!res) return null;
    if (res.source === 'school-cloud-distributed') {
      return { text: `${t('v7Gateway.credSourceSchool')} (${res.maskedHint})`, cls: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300' };
    }
    if (res.source === 'lab-cloud-distributed') {
      return { text: `${t('v7Gateway.credSourceLab')} (${res.maskedHint})`, cls: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' };
    }
    if (res.source === 'personal-byok') {
      return { text: `${t('v7Gateway.credSourcePersonal')} (${res.maskedHint})`, cls: 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300' };
    }
    if (res.source === 'open-no-key') {
      return { text: t('v7Gateway.credSourceOpen'), cls: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300' };
    }
    return { text: t('v7Gateway.credSourceMissing'), cls: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300' };
  };

  return (
    <div data-testid="ecosystem-connectors-panel" className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {t('v7Gateway.matrixTitle')}
        </span>
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {t('v7Gateway.catalogSummary', {
            total: catalogMeta.totalServices,
            open: catalogMeta.summary.openRest,
            freemium: catalogMeta.summary.freemiumKey,
            enterprise: catalogMeta.summary.enterpriseLicense,
            watcher: catalogMeta.summary.localWatcherOnly,
          })}
        </span>
      </div>

      {/* Credential Provisioning Mode: School/Lab Cloud Sync vs Personal Direct Key Entry */}
      <div className="border border-slate-200 bg-slate-50 p-2.5 space-y-2 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            data-testid="v7-credential-mode-group"
            className="inline-flex border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
          >
            <button
              type="button"
              data-testid="v7-mode-org-cloud"
              onClick={() => setWorkspaceMode('org-cloud')}
              className={`px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                workspaceMode === 'org-cloud'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {t('v7Gateway.credModeOrg')}
            </button>
            <button
              type="button"
              data-testid="v7-mode-personal-byok"
              onClick={() => setWorkspaceMode('personal-byok')}
              className={`px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                workspaceMode === 'personal-byok'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {t('v7Gateway.credModePersonal')}
            </button>
          </div>
          <span className="font-mono text-[10px] text-slate-500">
            {t('v7Gateway.credSyncBadge', { sig: manifest.manifestSignature.slice(0, 10) })}
          </span>
        </div>

        {workspaceMode === 'org-cloud' ? (
          <div data-testid="v7-org-sync-banner" className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-emerald-800 dark:text-emerald-300">
                {t('v7Gateway.credOrgBanner', {
                  unit: manifest.orgUnit.unitName,
                  lab: manifest.summary.labDistributed,
                  school: manifest.summary.schoolDistributed,
                })}
              </div>
              <span
                data-testid="v7-org-connection-badge"
                className={`border px-1.5 py-0.5 font-mono text-[10px] ${
                  vaultConnected
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {vaultConnected ? t('v7Gateway.credStatusConnected') : t('v7Gateway.credStatusOffline')}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">{t('v7Gateway.credOrgUnitLabel')}:</span>
                <code
                  data-testid="v7-org-unit-id"
                  className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {manifest.orgUnit.unitId}
                </code>
              </div>
              <select
                data-testid="v7-org-unit-switcher"
                aria-label={t('v7Gateway.credOrgUnitLabel')}
                value={selectedUnitId}
                onChange={(e) => handleUnitQuickSwitch(e.target.value)}
                className="border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {availableUnits.map((u) => (
                  <option key={u.unitId} value={u.unitId}>
                    {u.unitId} — {u.unitName}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div data-testid="v7-personal-byok-panel" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-blue-800 dark:text-cyan-300">
                {t('v7Gateway.credPersonalBanner')}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer dark:text-slate-300">
                <input
                  type="checkbox"
                  data-testid="v7-remember-personal-keys"
                  checked={rememberPersonalKeys}
                  onChange={(e) => setRememberPersonalKeys(e.target.checked)}
                />
                <span>{t('v7Gateway.credRememberLocal')}</span>
              </label>
              <button
                type="button"
                data-testid="v7-clear-personal-keys"
                onClick={handleClearPersonalKeys}
                className="border border-slate-300 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {t('v7Gateway.credClearLocalBtn')}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {PERSONAL_KEY_SERVICES.map((svc) => (
                <label
                  key={svc.id}
                  className="flex items-center justify-between gap-2 border border-slate-200 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900"
                >
                  <span className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-300">
                    {svc.label}
                  </span>
                  <input
                    type="password"
                    data-testid={`personal-key-${svc.id}`}
                    value={personalKeys[svc.id] ?? ''}
                    onChange={(e) =>
                      setPersonalKeys((prev) => ({ ...prev, [svc.id]: e.target.value }))
                    }
                    placeholder={t('v7Gateway.credPersonalKeyPlaceholder')}
                    className="w-32 border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 4 Adapter Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-2 dark:border-slate-800">
        {(
          [
            { id: 'vfs', label: t('v7Gateway.tabVfs') },
            { id: 'literature', label: t('v7Gateway.tabLit') },
            { id: 'scidata', label: t('v7Gateway.tabSci') },
            { id: 'bots', label: t('v7Gateway.tabBots') },
          ] as { id: ConnectorTab; label: string }[]
        ).map((tabItem) => (
          <button
            key={tabItem.id}
            type="button"
            data-testid={`v7-tab-${tabItem.id}`}
            onClick={() => setActiveTab(tabItem.id)}
            className={`px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
              activeTab === tabItem.id
                ? 'bg-slate-900 text-white dark:bg-cyan-600'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      {activeTab === 'vfs' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <label className="sm:col-span-2 block">
              <span className="text-[11px] text-slate-500">{t('v7Gateway.vfsTestFile')}</span>
              <input
                type="text"
                value={vfsFile}
                onChange={(e) => setVfsFile(e.target.value)}
                className="mt-0.5 block w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-500">{t('v7Gateway.vfsProviderHint')}</span>
              <select
                value={vfsProvider}
                onChange={(e) => setVfsProvider(e.target.value as '' | VfsProviderId)}
                className="mt-0.5 block w-full border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Auto Tier</option>
                <option value="google-drive">Google Drive</option>
                <option value="onedrive">OneDrive</option>
                <option value="dropbox">Dropbox</option>
                <option value="pcloud">pCloud</option>
                <option value="aws-s3">AWS S3 (WORM)</option>
                <option value="cloudflare-r2">Cloudflare R2</option>
                <option value="backblaze-b2">Backblaze B2</option>
                <option value="icloud-drive">iCloud Drive (Fallback)</option>
                <option value="mega">MEGA (Fallback)</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-500">{t('v7Gateway.vfsTestSize')}</span>
              <input
                type="number"
                value={vfsSize}
                onChange={(e) => setVfsSize(Number(e.target.value) || 0)}
                className="mt-0.5 block w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={vfsRaw} onChange={(e) => setVfsRaw(e.target.checked)} />
              <span>{t('v7Gateway.vfsImmutableRaw')}</span>
            </label>
            <button
              type="button"
              data-testid="v7-vfs-route-btn"
              onClick={runVfsRoute}
              className="bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700"
            >
              {t('v7Gateway.vfsRouteBtn')}
            </button>
          </div>
          <div
            data-testid="v7-vfs-result"
            className="border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] space-y-1 dark:border-slate-800 dark:bg-slate-950"
          >
            <div>
              Tier: <span className="font-semibold text-blue-700 dark:text-cyan-300">{vfsDecision.primaryTier}</span> · Provider:{' '}
              <span className="font-semibold">{vfsDecision.primaryProvider}</span>
              {vfsDecision.cacheProvider ? ` · Cache: ${vfsDecision.cacheProvider}` : ''}
              {vfsDecision.coldArchiveProvider ? ` · Archive: ${vfsDecision.coldArchiveProvider}` : ''}
            </div>
            <div>
              Lock: {vfsDecision.objectLockMode} · Support: {vfsDecision.apiSupport} · SHA-256: {vfsDecision.sha256.slice(0, 16)}…
            </div>
            <div className="font-sans text-slate-600 dark:text-slate-400">{vfsDecision.rationale}</div>
          </div>
          {!compact && (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-36 overflow-y-auto">
              {catalogMeta.services
                .filter((s) => s.pillar === 'vfs')
                .map((s) => {
                  const cred = sourceBadge(s.id);
                  return (
                    <div key={s.id} className="flex items-center justify-between gap-2 border border-slate-200 px-2 py-1 text-[11px] dark:border-slate-800">
                      <span className="truncate font-medium">{s.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {cred && (
                          <span className={`border px-1.5 py-0.5 font-mono text-[9px] ${cred.cls}`}>
                            {cred.text}
                          </span>
                        )}
                        <span className={`border px-1.5 py-0.5 font-mono text-[9px] ${badgeTone(s.apiSupport)}`}>
                          {s.apiSupport}
                        </span>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'literature' && (
        <div className="space-y-2.5">
          <textarea
            rows={4}
            value={risDraft}
            onChange={(e) => setRisDraft(e.target.value)}
            placeholder={t('v7Gateway.risPlaceholder')}
            className="w-full border border-slate-300 bg-white p-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="v7-ris-parse-btn"
              onClick={runRisParse}
              className="bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700"
            >
              {t('v7Gateway.parseRisBtn')}
            </button>
          </div>
          <div className="space-y-1.5">
            {risNodes.map((n) => (
              <div key={n.id} className="border border-slate-200 bg-slate-50 p-2 text-[11px] dark:border-slate-800 dark:bg-slate-950">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{n.title}</span>
                  <code className="shrink-0 font-mono text-cyan-700 dark:text-cyan-400">{n.citeMacro}</code>
                </div>
                <div className="text-slate-500">
                  {n.authors.join('; ')} · {n.journal} ({n.year}) {n.doi ? `· DOI:${n.doi}` : ''}
                </div>
              </div>
            ))}
            {risRoundTrip && (
              <pre className="max-h-24 overflow-auto border border-slate-200 bg-white p-2 font-mono text-[10px] dark:border-slate-800 dark:bg-slate-900">
                {risRoundTrip}
              </pre>
            )}
          </div>
        </div>
      )}

      {activeTab === 'scidata' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="text"
              value={sciFormula}
              onChange={(e) => setSciFormula(e.target.value)}
              placeholder={t('v7Gateway.formulaLabel')}
              className="border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <select
              value={sciDomain}
              onChange={(e) => setSciDomain(e.target.value as SciDataDomain)}
              className="border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="crystallography">{t('v7Gateway.domainCrystallography')}</option>
              <option value="chemistry">{t('v7Gateway.domainChemistry')}</option>
              <option value="toxicology">{t('v7Gateway.domainToxicology')}</option>
              <option value="spectra_bio">{t('v7Gateway.domainSpectraBio')}</option>
            </select>
            <input
              type="password"
              value={enterpriseKey}
              onChange={(e) => setEnterpriseKey(e.target.value)}
              placeholder={t('v7Gateway.enterpriseKeyPlaceholder')}
              className="border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <code className="truncate font-mono text-[11px] text-cyan-700 dark:text-cyan-400">
                OPTIMADE: {sciResult.optimadeFilter} · MW {sciResult.normalized.estimatedMw} g/mol
              </code>
              {sciResult.liveSourceStatus && (
                <span
                  data-testid="v7-scidata-live-status"
                  className={`shrink-0 border px-1.5 py-0.5 font-mono text-[10px] ${
                    sciResult.liveSourceStatus === 'live-hit' || sciResult.liveSourceStatus === 'cache-hit'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {sciResult.liveSourceStatus === 'live-hit'
                    ? t('v7Gateway.liveStatusVerified')
                    : sciResult.liveSourceStatus === 'cache-hit'
                    ? t('v7Gateway.liveStatusCache')
                    : t('v7Gateway.liveStatusOffline')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer dark:text-slate-300">
                <input
                  type="checkbox"
                  data-testid="v7-live-network-toggle"
                  checked={liveNetwork}
                  onChange={(e) => setLiveNetwork(e.target.checked)}
                />
                <span>{t('v7Gateway.liveNetworkToggle')}</span>
              </label>
              <button
                type="button"
                data-testid="v7-scidata-query-btn"
                onClick={runSciQuery}
                className="bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 shrink-0"
              >
                {t('v7Gateway.queryBtn')}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sciResult.waterfallLayers.map((l) => (
              <span
                key={l.sourceId}
                title={l.reason}
                className={`border px-1.5 py-0.5 font-mono text-[10px] ${
                  l.executed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                {l.executed ? '✓ ' : '○ '}
                {l.sourceName}
              </span>
            ))}
          </div>
          {sciResult.ghsAlerts.length > 0 && (
            <div className="space-y-1">
              {sciResult.ghsAlerts.map((g) => (
                <div key={g.code} className="border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                  <span className="font-mono font-bold">[{g.code} · {g.signalWord}]</span> {g.statement} — {g.precaution}
                </div>
              ))}
            </div>
          )}
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {sciResult.records.map((rec) => (
              <div key={rec.id} className="border border-slate-200 bg-slate-50 p-2 text-[11px] dark:border-slate-800 dark:bg-slate-950">
                <div className="flex flex-wrap items-center justify-between gap-1 font-semibold text-slate-900 dark:text-slate-100">
                  <span>
                    {rec.title} <span className="font-mono text-slate-500">({rec.source})</span>
                  </span>
                  {rec.liveVerified && (
                    <span className="border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                      {t('v7Gateway.liveStatusVerified')}
                    </span>
                  )}
                </div>
                <div className="text-slate-600 dark:text-slate-400">{rec.summary}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'bots' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              value={botEventType}
              onChange={(e) => setBotEventType(e.target.value as any)}
              className="border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="signoff.requested">signoff.requested</option>
              <option value="bloodline.invalidated">bloodline.invalidated</option>
              <option value="experiment.created">experiment.created</option>
            </select>
            <input
              type="text"
              value={botSampleCode}
              onChange={(e) => setBotSampleCode(e.target.value)}
              className="border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="button"
              data-testid="v7-bot-dispatch-btn"
              onClick={runBotDispatch}
              className="bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:bg-cyan-600"
            >
              {t('v7Gateway.botDispatchBtn')}
            </button>
          </div>
          <input
            type="text"
            value={botSummary}
            onChange={(e) => setBotSummary(e.target.value)}
            className="w-full border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
            <div className="border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
              <div className="font-semibold text-indigo-700 dark:text-indigo-300">{t('v7Gateway.discordPreview')}</div>
              <div className="mt-1 font-mono text-[10px] text-slate-500">{botPayload.discordThreadPayload.threadTitle}</div>
              <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-slate-300">{botPayload.discordThreadPayload.content}</p>
            </div>
            <div className="border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
              <div className="font-semibold text-emerald-700 dark:text-emerald-300">{t('v7Gateway.linePreview')}</div>
              <div className="mt-1 font-mono text-[10px] font-semibold">{botPayload.lineFlexPayload.contents.header}</div>
              {botPayload.lineFlexPayload.contents.body.map((b) => (
                <div key={b.label} className="flex justify-between gap-2 text-[10px] mt-0.5">
                  <span className="text-slate-500">{b.label}</span>
                  <span className="truncate font-mono">{b.value}</span>
                </div>
              ))}
            </div>
            <div className="border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
              <div className="font-semibold text-blue-700 dark:text-cyan-300">{t('v7Gateway.emailPreview')}</div>
              <div className="mt-1 font-mono text-[10px]">{botPayload.emailAuditPayload.subject}</div>
              <pre className="mt-1 whitespace-pre-wrap font-sans text-[10px] text-slate-600 dark:text-slate-400">
                {botPayload.emailAuditPayload.bodyText}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
