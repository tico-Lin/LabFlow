// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useState } from 'react';
import {
  AiRouteDecision,
  AiRouterMode,
  BloodlineState,
  DriveMountMode,
  DriveVfsFile,
} from '../engines/corePlatformEngine';
import { useI18n } from '../i18n/I18nContext';
import { EcosystemConnectorsPanel } from './EcosystemConnectorsPanel';

interface EcosystemHubDrawerProps {
  open: boolean;
  onClose: () => void;
  bloodlineState: BloodlineState | null;
  onRefreshBloodline: () => void;
  onDriveDatasetLoaded: (payload: {
    domainHint: DriveVfsFile['domainHint'];
    fileName: string;
    base64?: string;
  }) => void;
}

type HubTab = 'labx' | 'drive' | 'ai_router' | 'gateways';

const DRIVE_PREFS_STORAGE_KEY = 'labflow.v5.driveMountPrefs';

export const EcosystemHubDrawer: React.FC<EcosystemHubDrawerProps> = ({
  open,
  onClose,
  bloodlineState,
  onRefreshBloodline,
  onDriveDatasetLoaded,
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<HubTab>('labx');

  // .labx state
  const [labxStatus, setLabxStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [lastPackedInfo, setLastPackedInfo] = useState<{
    fileName: string;
    byteLength: number;
    magic: string;
    locked: boolean;
  } | null>(null);

  // Google Drive VFS state (NOTE: oauthToken is NEVER persisted to localStorage!)
  const [driveMode, setDriveMode] = useState<DriveMountMode>(() => {
    try {
      const raw = localStorage.getItem(DRIVE_PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.mode === 'oauth2' || parsed.mode === 'local-sync') return parsed.mode;
      }
    } catch {
      // ignore
    }
    return 'local-sync';
  });
  const [oauthAccessToken, setOauthAccessToken] = useState<string>(''); // Memory only
  const [driveFiles, setDriveFiles] = useState<DriveVfsFile[]>([]);
  const [driveExtFilter, setDriveExtFilter] = useState<string>('all');
  const [driveMsg, setDriveMsg] = useState<string | null>(null);

  // Tri-Mode AI Router state
  const [aiMode, setAiMode] = useState<AiRouterMode>('personal-gemini');
  const [ollamaEndpoint, setOllamaEndpoint] = useState('http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState('qwen2.5-abliterated:14b');
  const [memberId, setMemberId] = useState('researcher_01');
  const [confidential, setConfidential] = useState(true);
  const [prompt, setPrompt] = useState(
    'Reverse-estimate Mn 2p3/2 and Mn 2p1/2 binding energy peaks, Shirley bounds, and initial FWHM guess.'
  );
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDecision, setAiDecision] = useState<AiRouteDecision | null>(null);
  const [aiOutput, setAiOutput] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        DRIVE_PREFS_STORAGE_KEY,
        JSON.stringify({ mode: driveMode, filter: driveExtFilter, updatedAt: new Date().toISOString() })
      );
    } catch {
      // ignore storage quota
    }
  }, [driveMode, driveExtFilter]);

  const listDriveFiles = async (modeOverride?: DriveMountMode) => {
    const activeMode = modeOverride ?? driveMode;
    setDriveMsg(null);
    const headers: Record<string, string> = {};
    if (activeMode === 'oauth2' && oauthAccessToken.trim()) {
      headers.Authorization = `Bearer ${oauthAccessToken.trim()}`;
    }
    const r = await fetch(`/api/v1/drive/files?mode=${activeMode}`, { headers });
    const data = await r.json();
    if (!r.ok) {
      setDriveMsg(data.detail ?? data.title ?? 'Drive VFS listing failed');
      return;
    }
    setDriveFiles(data.files ?? []);
  };

  useEffect(() => {
    if (!open) return;
    fetch('/api/v1/system/status')
      .then((r) => r.json())
      .then((d) => {
        setGeminiConfigured(Boolean(d.geminiServerKeyConfigured));
        if (d.aiRouterConfig?.ollamaEndpoint) setOllamaEndpoint(d.aiRouterConfig.ollamaEndpoint);
        if (d.aiRouterConfig?.ollamaModel) setOllamaModel(d.aiRouterConfig.ollamaModel);
      })
      .catch(() => undefined);
    listDriveFiles();
  }, [open]);

  if (!open) return null;

  const handlePackLabx = async () => {
    setLabxStatus(null);
    const r = await fetch('/api/v1/labx/pack', { method: 'POST' });
    const d = await r.json();
    if (!r.ok) {
      setLabxStatus({ ok: false, msg: d.detail ?? 'Failed to pack .labx' });
      return;
    }
    setLastPackedInfo({
      fileName: d.fileName,
      byteLength: d.byteLength,
      magic: d.magic,
      locked: Boolean(d.payload?.locked),
    });
    const bin = atob(d.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = d.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setLabxStatus({
      ok: true,
      msg: `Exported ${d.fileName} (${d.byteLength} bytes, ${d.magic} + SHA-256 verified)`,
    });
  };

  const handleUnpackLabxFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    const r = await fetch('/api/v1/labx/unpack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64: btoa(bin) }),
    });
    const d = await r.json();
    if (!r.ok) {
      setLabxStatus({ ok: false, msg: `${d.title ?? 'Verification Failed'}: ${d.detail ?? ''}` });
      return;
    }
    setLabxStatus({
      ok: true,
      msg: `Unpacked ${file.name} (${d.magic}) · Canonical SHA-256 ${d.payloadSha256.slice(0, 14)}… · Locked=${String(d.payload.locked)}`,
    });
    onRefreshBloodline();
  };

  const handleLoadFromDrive = async (f: DriveVfsFile) => {
    setDriveMsg(null);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (driveMode === 'oauth2' && oauthAccessToken.trim()) {
      headers.Authorization = `Bearer ${oauthAccessToken.trim()}`;
    }
    const r = await fetch('/api/v1/drive/load', {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: f.id, mode: f.source, fileName: f.name }),
    });
    const d = await r.json();
    if (!r.ok) {
      setDriveMsg(d.detail ?? d.title ?? `Failed loading ${f.name}`);
      return;
    }
    if (d.domainHint === 'labx') {
      setDriveMsg(`Mounted .labx project "${f.name}" (${d.byteLength} B)`);
      onRefreshBloodline();
      return;
    }
    setDriveMsg(`Loaded ${f.name} (${d.byteLength} bytes) → ${d.domainHint} workbench`);
    onDriveDatasetLoaded({ domainHint: d.domainHint, fileName: f.name, base64: d.base64 });
  };

  const handleWriteCurrentToDrive = async () => {
    const packRes = await fetch('/api/v1/labx/pack', { method: 'POST' });
    const pack = await packRes.json();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (driveMode === 'oauth2' && oauthAccessToken.trim()) {
      headers.Authorization = `Bearer ${oauthAccessToken.trim()}`;
    }
    const r = await fetch('/api/v1/drive/write', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fileName: pack.fileName ?? 'labflow_snapshot.labx',
        base64: pack.base64,
        mode: driveMode,
      }),
    });
    const d = await r.json();
    if (!r.ok) {
      setDriveMsg(d.detail ?? d.title ?? 'Drive write failed');
      return;
    }
    setDriveMsg(`Synced ${d.file?.name ?? 'snapshot.labx'} to ${driveMode} VFS`);
    await listDriveFiles();
  };

  const handleSpectrumImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageBase64(reader.result);
        setImageName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunAiRoute = async () => {
    setAiLoading(true);
    setAiOutput(null);
    try {
      const r = await fetch('/api/v1/ai/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          confidential,
          memberId,
          requestedMode: aiMode,
          ollamaEndpoint,
          ollamaModel,
          imageBase64,
        }),
      });
      const d = await r.json();
      setAiDecision(d.decision ?? null);
      setAiOutput(d.outputText ?? d.error ?? d.detail ?? JSON.stringify(d));
    } finally {
      setAiLoading(false);
    }
  };

  const filteredDriveFiles = driveFiles.filter((f) =>
    driveExtFilter === 'all' ? true : f.extension === driveExtFilter
  );

  return (
    <div
      role="dialog"
      aria-label={t('ecosystem.dialogAria')}
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t('ecosystem.title')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('ecosystem.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {t('ecosystem.close')}
          </button>
        </div>

        {/* Sub-tab bar */}
        <div className="flex overflow-x-auto border-b border-slate-200 px-5 pt-2 dark:border-slate-800">
          {[
            { id: 'labx' as HubTab, label: t('ecosystem.tabs.labx') },
            { id: 'drive' as HubTab, label: t('ecosystem.tabs.drive') },
            { id: 'ai_router' as HubTab, label: t('ecosystem.tabs.aiRouter') },
            { id: 'gateways' as HubTab, label: t('v7Gateway.drawerTab') },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`ecosystem-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`border-b-2 px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                tab === item.id
                  ? 'border-blue-600 text-slate-900 dark:border-cyan-400 dark:text-white'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'labx' && (
            <div className="space-y-4">
              <div className="border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {t('ecosystem.snapshotHeading')}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-3 font-mono">
                  <div>
                    <span className="text-slate-500">{t('ecosystem.sampleLabel')}</span>{' '}
                    <span className="font-semibold">{bloodlineState?.sampleCode ?? 'Sample_A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">{t('ecosystem.activeMassLabel')}</span>{' '}
                    <span className="font-semibold tabular-nums">
                      {bloodlineState?.massMg.toFixed(2) ?? '1.50'} mg
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">{t('ecosystem.headerSpecLabel')}</span>{' '}
                    <span className="font-semibold">LABFLOW_LABX_V1 (116 B)</span>
                  </div>
                  <div>
                    <span className="text-slate-500">GCD C_int[0]:</span>{' '}
                    <span className="font-semibold tabular-nums">
                      {bloodlineState?.gcdResults?.[0]?.cIntegralFG ?? '—'} F/g
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handlePackLabx}
                  className="bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                >
                  {t('ecosystem.packExport')}
                </button>
                <label className="cursor-pointer border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                  {t('ecosystem.importVerify')}
                  <input type="file" accept=".labx" onChange={handleUnpackLabxFile} className="hidden" />
                </label>
              </div>

              {lastPackedInfo && (
                <div className="border border-slate-200 p-3 font-mono text-xs dark:border-slate-800">
                  {t('ecosystem.colFile')}: {lastPackedInfo.fileName} · {t('ecosystem.colSize')}: {lastPackedInfo.byteLength} B · {String(lastPackedInfo.locked)}
                </div>
              )}

              {labxStatus && (
                <div
                  role={labxStatus.ok ? 'status' : 'alert'}
                  className={`border p-3 font-mono text-xs ${
                    labxStatus.ok
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                  }`}
                >
                  {labxStatus.msg}
                </div>
              )}
            </div>
          )}

          {tab === 'drive' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  {t('ecosystem.vfsMountMode')}
                  <select
                    value={driveMode}
                    onChange={(e) => {
                      const m = e.target.value as DriveMountMode;
                      setDriveMode(m);
                      listDriveFiles(m);
                    }}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="local-sync">{t('ecosystem.localSyncMirror')}</option>
                    <option value="oauth2">{t('ecosystem.googleDriveOauth')}</option>
                  </select>
                </label>

                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  {t('ecosystem.extFilter')}
                  <select
                    value={driveExtFilter}
                    onChange={(e) => setDriveExtFilter(e.target.value)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="all">{t('ecosystem.allSupported')}</option>
                    <option value=".mpr">.mpr (BioLogic)</option>
                    <option value=".mar3450">.mar3450 (Synchrotron XRD)</option>
                    <option value=".vms">.vms (Lab XPS)</option>
                    <option value=".dat">.dat (Synchrotron XAS)</option>
                    <option value=".tif">.tif (SEM)</option>
                    <option value=".labx">.labx (Archives)</option>
                  </select>
                </label>
              </div>

              {driveMode === 'oauth2' && (
                <div className="border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    {t('ecosystem.oauthTokenLabel')}
                    <input
                      type="password"
                      value={oauthAccessToken}
                      onChange={(e) => setOauthAccessToken(e.target.value)}
                      placeholder="ya29.a0..."
                      className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </label>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => listDriveFiles()}
                  className="border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  {t('ecosystem.refreshVfs', { count: filteredDriveFiles.length })}
                </button>
                <button
                  type="button"
                  onClick={handleWriteCurrentToDrive}
                  className="bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                >
                  {t('ecosystem.writeCurrentLabx')}
                </button>
              </div>

              {driveMsg && (
                <div className="border border-cyan-300 bg-cyan-50 px-3 py-2 font-mono text-xs text-cyan-900 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-200">
                  {driveMsg}
                </div>
              )}

              <div className="max-h-72 overflow-y-auto border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-950">
                    <tr className="border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-1.5 font-medium">{t('ecosystem.colFile')}</th>
                      <th className="px-3 py-1.5 font-medium">{t('ecosystem.colDomain')}</th>
                      <th className="px-3 py-1.5 text-right font-medium">{t('ecosystem.colSize')}</th>
                      <th className="px-3 py-1.5 text-right font-medium">{t('ecosystem.colAction')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDriveFiles.slice(0, 40).map((f) => (
                      <tr key={f.id} className="border-b border-slate-100 dark:border-slate-800/70">
                        <td className="px-3 py-1.5 font-mono text-slate-800 dark:text-slate-200">
                          {f.name}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-slate-500">{f.domainHint}</td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-500">
                          {(f.sizeBytes / 1024).toFixed(1)} KB
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleLoadFromDrive(f)}
                            className="border border-slate-300 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            {t('ecosystem.mount')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'ai_router' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  {t('ecosystem.aiRouteLabel')}
                  <select
                    value={aiMode}
                    onChange={(e) => setAiMode(e.target.value as AiRouterMode)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="local-ollama">{t('ecosystem.routeOllama')}</option>
                    <option value="personal-gemini">{t('ecosystem.routeGemini')}</option>
                    <option value="shared-lab-gcp">{t('ecosystem.routeGcp')}</option>
                  </select>
                </label>

                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  {t('ecosystem.memberIdentity')}
                  <select
                    value={memberId}
                    onChange={(e) => setMemberId(e.target.value)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="researcher_01">researcher_01</option>
                    <option value="student-chen">student-chen</option>
                    <option value="student-lin">student-lin</option>
                  </select>
                </label>

                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  {t('ecosystem.ollamaEndpoint')}
                  <input
                    type="text"
                    value={ollamaEndpoint}
                    onChange={(e) => setOllamaEndpoint(e.target.value)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>

                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  {t('ecosystem.ollamaModel')}
                  <input
                    type="text"
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                <label className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                  <input
                    type="checkbox"
                    checked={confidential}
                    onChange={(e) => setConfidential(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <span>{t('ecosystem.confidentialLabel')}</span>
                </label>
                <span className="font-mono text-[11px] text-slate-500">
                  {t('ecosystem.serverGeminiEnv', {
                    status: geminiConfigured ? t('ecosystem.configured') : t('ecosystem.notSet'),
                  })}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  {t('ecosystem.legacyScreenshot')}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleSpectrumImageUpload}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs file:mr-2 file:border-0 file:bg-slate-100 file:px-2 file:py-1 dark:border-slate-700 dark:bg-slate-950 dark:file:bg-slate-800"
                  />
                </label>
                {imageName && (
                  <div className="font-mono text-[11px] text-cyan-700 dark:text-cyan-400">
                    {t('ecosystem.attachedImage', { name: imageName })}
                  </div>
                )}

                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  {t('ecosystem.scientificPrompt')}
                  <textarea
                    rows={3}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    className="mt-1 block w-full border border-slate-300 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleRunAiRoute}
                  disabled={aiLoading}
                  className="bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  {aiLoading ? t('ecosystem.routingInference') : t('ecosystem.executeAiRoute')}
                </button>
              </div>

              {aiDecision && (
                <div className="border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono font-semibold">
                    <span>
                      {t('ecosystem.resolvedRoute', {
                        mode: aiDecision.resolvedMode,
                        model: aiDecision.model,
                      })}
                    </span>
                    <span
                      className={
                        aiDecision.blockedExternalCloud
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-blue-700 dark:text-cyan-400'
                      }
                    >
                      {aiDecision.guardrailAction}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-400">{aiDecision.reason}</p>
                  {aiOutput && (
                    <pre className="mt-2 max-h-40 overflow-auto border border-slate-200 bg-white p-2.5 font-mono text-[11px] whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-900">
                      {aiOutput}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'gateways' && <EcosystemConnectorsPanel compact />}
        </div>
      </div>
    </div>
  );
};
