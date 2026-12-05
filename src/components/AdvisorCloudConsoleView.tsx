// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useState } from 'react';
import {
  BloodlineState,
  DriveVfsFile,
  runIdleIndexPass,
  SystemRole,
} from '../engines/corePlatformEngine';
import { ChartSeries, ScientificCanvas } from './ScientificCanvas';
import { EcosystemConnectorsPanel } from './EcosystemConnectorsPanel';
import { ECOSYSTEM_CATALOG } from '../engines/ecosystemGatewayEngine';
import {
  CloudCredentialRecord,
  createDefaultCloudVaultRecords,
  createDefaultOrgUnitConfig,
  OrgUnitConfig,
} from '../engines/credentialVaultEngine';
import { useI18n } from '../i18n/I18nContext';

interface AdvisorCloudConsoleViewProps {
  role: 'advisor' | 'cloud-hub';
  bloodlineState: BloodlineState | null;
  onRefreshBloodline: () => void;
  onSwitchRole: (role: SystemRole) => void;
}

type DrillTargetId = 'gcd_sample_a' | 'peis_linkk' | 'xrd_ref_lab6';

export const AdvisorCloudConsoleView: React.FC<AdvisorCloudConsoleViewProps> = ({
  role,
  bloodlineState,
  onRefreshBloodline,
}) => {
  const { t, locale } = useI18n();
  const [sysStatus, setSysStatus] = useState<any>(null);
  const [starMap, setStarMap] = useState<any>(null);
  const [notes, setNotes] = useState<any[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveVfsFile[]>([]);
  const [loading, setLoading] = useState(false);

  // Advisor: Left submission queue selection + provenance drill-down state
  const [selectedSubId, setSelectedSubId] = useState<'sub1' | 'sub2' | 'sub3'>('sub1');
  const [activeDrillId, setActiveDrillId] = useState<DrillTargetId>('peis_linkk');
  const [drillChart, setDrillChart] = useState<{
    title: string;
    xLabel: string;
    yLabel: string;
    series: ChartSeries[];
    metrics: { label: string; value: string }[];
    sourceFile: string;
  } | null>(null);

  // Advisor: Sign-off & diagnostics menu state
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    ok: boolean;
    title: string;
    detail: string;
  } | null>(null);

  // Advisor: Shared Lab GCP quota & budget circuit breaker editor
  const [quotaDraft, setQuotaDraft] = useState<number>(500000);
  const [monthlyCapDraft, setMonthlyCapDraft] = useState<number>(1500000);
  const [quotaSavedMsg, setQuotaSavedMsg] = useState<string | null>(null);
  const [budgetProbeResult, setBudgetProbeResult] = useState<{
    resolvedMode: string;
    guardrailAction: string;
    budgetAlertLevel: string;
    budgetUtilizationPct: number;
    reason: string;
  } | null>(null);

  // Cloud Hub: Idle scheduler + installer generator
  const [idleLocalStats, setIdleLocalStats] = useState<{
    indexedCount: number;
    elapsedMs: number;
    frameBudgetRespected: boolean;
  } | null>(null);
  const [installerRole, setInstallerRole] = useState<SystemRole>('cloud-hub');
  const [installerPool, setInstallerPool] = useState('tank/labflow/raw_immutable');
  const [installerOllama, setInstallerOllama] = useState('http://127.0.0.1:11434');
  const [copiedCli, setCopiedCli] = useState(false);

  // Cloud Hub / Advisor: Shared School & Lab API Vault & Distribution
  const [orgUnit, setOrgUnit] = useState<OrgUnitConfig>(() => createDefaultOrgUnitConfig());
  const [vaultRecords, setVaultRecords] = useState<CloudCredentialRecord[]>(() =>
    createDefaultCloudVaultRecords()
  );
  const [vaultServiceId, setVaultServiceId] = useState<string>('chemspider');
  const [vaultScope, setVaultScope] = useState<'lab' | 'school'>('lab');
  const [vaultSecret, setVaultSecret] = useState<string>('');
  const [vaultTarget, setVaultTarget] = useState<string>('*');
  const [vaultRevision, setVaultRevision] = useState<number>(0);
  const [vaultNotice, setVaultNotice] = useState<string | null>(null);

  const loadConsoleData = async () => {
    setLoading(true);
    try {
      const [sysRes, starRes, notesRes, driveRes, credRes] = await Promise.all([
        fetch(`/api/v1/system/status?role=${role}`),
        fetch('/api/v1/starmap/build', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }),
        fetch('/api/v1/notes'),
        fetch('/api/v1/drive/files?mode=local-sync'),
        fetch('/api/v1/credentials/distribution?memberId=researcher_01&mode=org-cloud'),
      ]);
      const sysJson = await sysRes.json();
      setSysStatus(sysJson);
      if (sysJson?.aiRouterConfig?.dailyQuotaTokens) {
        setQuotaDraft(sysJson.aiRouterConfig.dailyQuotaTokens);
      }
      if (sysJson?.aiRouterConfig?.memberMonthlyBudgets?.researcher_01?.monthlyTokenCap) {
        setMonthlyCapDraft(sysJson.aiRouterConfig.memberMonthlyBudgets.researcher_01.monthlyTokenCap);
      }
      setStarMap(await starRes.json());
      const notesJson = await notesRes.json();
      setNotes(notesJson.notes ?? []);
      const driveJson = await driveRes.json();
      setDriveFiles(driveJson.files ?? []);
      if (credRes.ok) {
        const credJson = await credRes.json();
        if (credJson.orgUnit) setOrgUnit(credJson.orgUnit);
        if (Array.isArray(credJson.vaultRecords)) setVaultRecords(credJson.vaultRecords);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleStoreDistributeVault = async () => {
    if (!vaultSecret.trim()) return;
    setVaultNotice(null);
    const r = await fetch('/api/v1/credentials/vault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role,
        action: 'upsert',
        serviceId: vaultServiceId,
        scope: vaultScope,
        secretValue: vaultSecret.trim(),
        distributedTo: vaultTarget === '*' ? ['*'] : [vaultTarget],
      }),
    });
    const d = await r.json();
    if (r.ok) {
      if (Array.isArray(d.vaultRecords)) setVaultRecords(d.vaultRecords);
      if (d.orgUnit) setOrgUnit(d.orgUnit);
      setVaultSecret('');
      setVaultRevision((n) => n + 1);
      setVaultNotice(`${vaultServiceId} (${vaultScope}) → distributed (${d.manifest?.manifestSignature?.slice(0, 10) ?? 'ok'})`);
    } else {
      setVaultNotice(d.detail ?? d.title ?? 'Vault error');
    }
  };

  const handleRevokeVault = async (serviceId: string, scope: 'school' | 'lab') => {
    setVaultNotice(null);
    const r = await fetch('/api/v1/credentials/vault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, action: 'revoke', serviceId, scope }),
    });
    const d = await r.json();
    if (r.ok && Array.isArray(d.vaultRecords)) {
      setVaultRecords(d.vaultRecords);
      setVaultRevision((n) => n + 1);
    }
  };

  const runProvenanceDrillDown = async (target: DrillTargetId) => {
    setActiveDrillId(target);
    if (target === 'peis_linkk') {
      const r = await fetch('/api/v1/electrochem/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataset: 'benchmark' }),
      });
      const d = await r.json();
      const series: ChartSeries[] = [
        {
          id: 'peis-exp',
          label: 'PEIS Experimental',
          x: d.peis.reZOhm,
          y: d.peis.negImZOhm,
          color: '#2563eb',
          lineWidth: 2,
        },
        ...(Array.isArray(d.peis.kkReFitOhm)
          ? [
              {
                id: 'peis-kk',
                label: 'Lin-KK Voigt Fit',
                x: d.peis.kkReFitOhm,
                y: d.peis.kkNegImFitOhm,
                color: '#d97706',
                dashed: true,
              },
            ]
          : []),
      ];
      setDrillChart({
        title: 'Provenance Raw Trace: PEIS Nyquist & Lin-KK Residual Verification',
        xLabel: "Z' Re(Z) (Ohm)",
        yLabel: "-Z'' -Im(Z) (Ohm)",
        series,
        sourceFile: 'workspace/electrochem/SampleA_PEIS.mpr',
        metrics: [
          { label: 'PEIS Zero-Cross Rs', value: `${d.peis.rsOhm} Ω` },
          { label: 'Lin-KK RMS Residual', value: `${d.peis.kkResidualPct}%` },
          { label: 'Lin-KK Max Residual', value: `${d.peis.kkMaxResidualPct}%` },
          { label: 'Warburg σW', value: `${d.peis.warburgSigma} Ω·s⁻¹/²` },
        ],
      });
    } else if (target === 'gcd_sample_a') {
      const r = await fetch('/api/v1/electrochem/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataset: 'ref_mpr' }),
      });
      const d = await r.json();
      const palette = ['#2563eb', '#0891b2', '#d97706', '#7c3aed'];
      const series: ChartSeries[] = (d.gcdCurves ?? []).map((c: any, idx: number) => ({
        id: `gcd-drill-${idx}`,
        label: `${c.currentDensityAG} A/g`,
        x: c.timeS,
        y: c.voltageV,
        color: palette[idx % palette.length],
        lineWidth: 2,
      }));
      const blGcd = bloodlineState?.gcdResults?.[0];
      setDrillChart({
        title: `Provenance Raw Trace: BioLogic .mpr GCD @ ${bloodlineState?.massMg ?? 1.5} mg`,
        xLabel: 'Time (s)',
        yLabel: 'Potential Ewe (V)',
        series,
        sourceFile: 'workspace/electrochem/SampleA_GCD_10mA.mpr',
        metrics: [
          { label: 'Bloodline Active Mass', value: `${bloodlineState?.massMg ?? 1.5} mg` },
          { label: 'GCD Integral C_int', value: `${blGcd?.cIntegralFG ?? d.gcd?.[0]?.cIntegralFG ?? '—'} F/g` },
          { label: 'Energy Density', value: `${blGcd?.energyDensityWhKg ?? '—'} Wh/kg` },
          { label: 'Dunn Cap (10 mV/s)', value: `${d.cv?.dunnByScanRate?.[0]?.capacitivePct ?? '74.5'}%` },
        ],
      });
    } else {
      const r = await fetch('/api/v1/xrd/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataset: 'xrd_ref_lab6',
          lambdaSrc: 0.77491,
          lambdaDst: 1.5418,
          stepDeg: 0.02,
        }),
      });
      const d = await r.json();
      setDrillChart({
        title: 'Provenance Raw Trace: Reference XRD Calibration (0.77491 Å → Cu Kα)',
        xLabel: '2θ (Degrees)',
        yLabel: 'Intensity (a.u.)',
        sourceFile: 'workspace/xrd/Reference_XRD_Pattern.dat',
        series: [
          { id: 'xrd-raw', label: 'Raw 0.77491 Å', x: d.srcX, y: d.srcY, color: '#94a3b8', dashed: true },
          { id: 'xrd-cu', label: 'Bragg Converted 1.5418 Å', x: d.converted.twoThetaDst, y: d.converted.intensityDst, color: '#0891b2', lineWidth: 2 },
        ],
        metrics: [
          { label: 'Grid Step CV', value: d.converted.stepCv.toExponential(1) },
          { label: 'Williamson-Hall D', value: `${d.williamsonHall.crystalliteSizeNm} nm` },
          { label: 'Microstrain ε', value: `${d.williamsonHall.microstrain}` },
          { label: 'Total Reflection Guarded', value: `${d.converted.truncatedCount} pts` },
        ],
      });
    }
  };

  useEffect(() => {
    loadConsoleData();
    if (role === 'advisor') {
      runProvenanceDrillDown(activeDrillId);
    }
  }, [role]);

  const handleSignOffAction = async (action: 'advisor-lock' | 'reset-lock') => {
    const r = await fetch('/api/v1/labx/sign-off', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const d = await r.json();
    if (r.ok) {
      setVerifyFeedback({
        ok: true,
        title: action === 'advisor-lock' ? 'Ed25519 Dual Sign-Off Locked' : 'Sign-Off Lock Cleared',
        detail:
          action === 'advisor-lock'
            ? `Canonical SHA-256 ${d.verification.canonicalHash.slice(0, 18)}… locked by Advisor PI.`
            : 'Project unlocked for Experimenter revision.',
      });
      await loadConsoleData();
    } else {
      setVerifyFeedback({ ok: false, title: d.title ?? 'Sign-Off Error', detail: d.detail ?? 'Failed' });
    }
  };

  const handleVerifyIntegrity = async (simulateTamper: boolean) => {
    const r = await fetch('/api/v1/labx/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ simulateTamper }),
    });
    const d = await r.json();
    if (r.ok && d.valid) {
      setVerifyFeedback({
        ok: true,
        title: 'Ed25519 & SHA-256 Chain Verified',
        detail: `Canonical Hash: ${d.verification.canonicalHash.slice(0, 20)}… · Experimenter=${String(d.verification.experimenterVerified)} · Advisor=${String(d.verification.advisorVerified)}`,
      });
    } else {
      setVerifyFeedback({
        ok: false,
        title: d.errorType ?? 'SignatureVerificationError',
        detail: d.message ?? d.detail ?? 'Payload integrity check failed.',
      });
    }
  };

  const handleSaveQuota = async () => {
    setQuotaSavedMsg(null);
    const r = await fetch('/api/v1/system/quotas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dailyQuotaTokens: quotaDraft,
        memberMonthlyBudgets: {
          researcher_01: { monthlyTokenCap: monthlyCapDraft },
        },
      }),
    });
    if (r.ok) {
      setQuotaSavedMsg(t('advisor.quotaUpdatedMsg', { quota: quotaDraft.toLocaleString(locale) }));
      await loadConsoleData();
    }
  };

  const handleBudgetSimulation = async (action: 'soft-alert' | 'breach' | 'reset') => {
    setQuotaSavedMsg(null);
    if (action === 'reset') {
      setBudgetProbeResult(null);
    }
    const body =
      action === 'soft-alert'
        ? { simulateSoftAlertForMember: 'researcher_01' }
        : action === 'breach'
        ? { simulateBreachForMember: 'researcher_01' }
        : { resetBudgetUsage: true };
    const r = await fetch('/api/v1/system/quotas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.ok) {
      await loadConsoleData();
      await handleVerifyBudgetRoute();
    }
  };

  const handleVerifyBudgetRoute = async () => {
    const r = await fetch('/api/v1/ai/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Verify Shared Lab GCP budget circuit breaker state.',
        confidential: false,
        requestedMode: 'shared-lab-gcp',
        memberId: 'researcher_01',
        probeOnly: true,
      }),
    });
    const d = await r.json();
    if (d?.decision) {
      setBudgetProbeResult({
        resolvedMode: d.decision.resolvedMode,
        guardrailAction: d.decision.guardrailAction,
        budgetAlertLevel: d.decision.budgetAlertLevel,
        budgetUtilizationPct: d.decision.budgetUtilizationPct,
        reason: d.decision.reason,
      });
    }
  };

  const triggerIdlePass = async () => {
    const files = driveFiles;
    const runPass = () => {
      const stats = runIdleIndexPass(files, 1.6);
      setIdleLocalStats(stats);
    };
    const w = window as unknown as { requestIdleCallback?: (cb: () => void) => void };
    if (typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(runPass);
    } else {
      runPass();
    }
  };

  const cliCommand = `labflow-installer --role=${installerRole} --zfs-pool=${installerPool} --ollama-url=${installerOllama} --port=3000`;

  const copyCli = () => {
    navigator.clipboard?.writeText(cliCommand).catch(() => undefined);
    setCopiedCli(true);
    setTimeout(() => setCopiedCli(false), 1800);
  };

  const conclusionFindings = notes.flatMap((n) =>
    (n.blocks ?? [])
      .filter((b: any) => String(b.content).includes('[!CONCLUSION]') || String(b.content).includes('[['))
      .map((b: any) => ({
        noteTitle: n.title,
        confidential: Boolean(n.confidential),
        content: String(b.content),
      }))
  );

  const submissions: {
    id: 'sub1' | 'sub2' | 'sub3';
    title: string;
    meta: string;
    status: string;
    drill: DrillTargetId;
  }[] = [
    {
      id: 'sub1',
      title: t('advisor.sub1Title'),
      meta: t('advisor.sub1Meta'),
      status: sysStatus?.signOffState?.locked ? t('advisor.statusApproved') : t('advisor.statusReady'),
      drill: 'peis_linkk',
    },
    {
      id: 'sub2',
      title: t('advisor.sub2Title'),
      meta: t('advisor.sub2Meta'),
      status: t('advisor.statusPending'),
      drill: 'gcd_sample_a',
    },
    {
      id: 'sub3',
      title: t('advisor.sub3Title'),
      meta: t('advisor.sub3Meta'),
      status: t('advisor.statusApproved'),
      drill: 'xrd_ref_lab6',
    },
  ];

  const memberUsage: Record<string, number> = sysStatus?.aiRouterConfig?.memberDailyUsage ?? {};
  const activeDailyQuota: number = sysStatus?.aiRouterConfig?.dailyQuotaTokens ?? quotaDraft;

  return (
    <div
      data-testid={role === 'advisor' ? 'advisor-pi-shell' : 'cloud-hub-shell'}
      className="mx-auto max-w-[1600px] space-y-4 py-2"
    >
      {/* Dedicated Console Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {role === 'advisor' ? t('advisor.advisorTitle') : t('advisor.cloudTitle')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {role === 'advisor' ? t('advisor.advisorSubtitle') : t('advisor.cloudSubtitle')}
          </p>
        </div>

        <div className="relative flex flex-wrap items-center gap-2">
          {role === 'advisor' && (
            <div className="relative">
              <button
                type="button"
                data-testid="advisor-diagnostics-toggle"
                aria-expanded={diagnosticsOpen}
                onClick={() => setDiagnosticsOpen((o) => !o)}
                className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {t('advisor.verifyDiagnostics')}
              </button>
              {diagnosticsOpen && (
                <div
                  data-testid="advisor-diagnostics-menu"
                  className="absolute right-0 z-40 mt-1 w-72 space-y-2 border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {t('advisor.cryptoAuditHeading')}
                  </div>
                  <div className="space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    <div>
                      {t('advisor.experimenterSig')}{' '}
                      {sysStatus?.signOffState?.experimenterSigned
                        ? t('advisor.signedPrefix', {
                            hex: sysStatus.signOffState.experimenterSig.signatureHex.slice(0, 10),
                          })
                        : t('advisor.pending')}
                    </div>
                    <div>
                      {t('advisor.advisorSig')}{' '}
                      {sysStatus?.signOffState?.advisorSigned
                        ? t('advisor.lockedPrefix', {
                            hex: sysStatus.signOffState.advisorSig.signatureHex.slice(0, 10),
                          })
                        : t('advisor.unlocked')}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        handleVerifyIntegrity(false);
                        setDiagnosticsOpen(false);
                      }}
                      className="w-full border border-slate-300 px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {t('advisor.verifyEd25519')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleVerifyIntegrity(true);
                        setDiagnosticsOpen(false);
                      }}
                      className="w-full border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-left text-xs font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                    >
                      {t('advisor.simulateTamper')}
                    </button>
                    {sysStatus?.signOffState?.locked && (
                      <button
                        type="button"
                        onClick={() => {
                          handleSignOffAction('reset-lock');
                          setDiagnosticsOpen(false);
                        }}
                        className="w-full border border-slate-300 px-2.5 py-1.5 text-left text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {t('advisor.unlockArchive')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              onRefreshBloodline();
              loadConsoleData();
            }}
            className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {loading ? t('advisor.refreshing') : t('advisor.refresh')}
          </button>
        </div>
      </div>

      {role === 'advisor' ? (
        /* Standalone 3-Column Advisor PI Review Cockpit */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left 3 cols: Student & Project Submission Queue */}
          <aside className="space-y-4 lg:col-span-3">
            <section className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="border-b border-slate-200 pb-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:border-slate-800 dark:text-slate-300">
                {t('advisor.submissionQueueTitle')}
              </h2>
              <div className="mt-3 space-y-2">
                {submissions.map((sub) => {
                  const active = selectedSubId === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      data-testid={`advisor-sub-${sub.id}`}
                      onClick={() => {
                        setSelectedSubId(sub.id);
                        runProvenanceDrillDown(sub.drill);
                      }}
                      className={`w-full border p-3 text-left text-xs transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50/70 dark:border-cyan-400 dark:bg-cyan-950/30'
                          : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {sub.title}
                        </span>
                        <span className="font-mono text-[10px] text-blue-700 dark:text-cyan-300 shrink-0">
                          {sub.status}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {sub.meta}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Conclusion Star Map Summary */}
            <section className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  {t('advisor.progressStarMap')}
                </h2>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {t('advisor.nodesLinks', {
                    nodes: starMap?.nodes?.length ?? 0,
                    links: starMap?.edges?.length ?? 0,
                  })}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-b border-slate-100 pb-3 text-xs dark:border-slate-800">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">{t('advisor.activeSample')}</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900 truncate dark:text-slate-100">
                    {bloodlineState?.sampleCode ?? 'Sample_A'}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">{t('advisor.limsMass')}</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-blue-600 dark:text-cyan-400">
                    {bloodlineState?.massMg.toFixed(2) ?? '1.50'} mg
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500">{t('advisor.orphanNodes')}</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums">
                    {(starMap?.nodes ?? []).filter((n: any) => n.isOrphan).length}
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t('advisor.validatedConclusions', { count: conclusionFindings.length })}
                </div>
                {conclusionFindings.slice(0, 3).map((item, idx) => (
                  <div
                    key={idx}
                    className="border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                      <span className="truncate">{item.noteTitle}</span>
                      <span className="whitespace-nowrap shrink-0">
                        {item.confidential ? t('advisor.confidentialLocalAi') : t('advisor.standard')}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-800 dark:text-slate-200">{item.content}</p>
                  </div>
                ))}
              </div>
            </section>
          </aside>

          {/* Center 5 cols: One-Click Provenance Drill-Down & Raw Curve Canvas */}
          <div className="space-y-4 lg:col-span-5">
            <section className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 pb-2 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t('advisor.drillDownTitle')}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {t('advisor.drillDownSubtitle')}
                </p>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => runProvenanceDrillDown('peis_linkk')}
                  className={`border p-2.5 text-left text-xs transition-colors ${
                    activeDrillId === 'peis_linkk'
                      ? 'border-blue-600 bg-blue-50/60 dark:border-cyan-400 dark:bg-cyan-950/30'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="text-[11px] text-slate-500">{t('advisor.peisRsLabel')}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {(bloodlineState?.peisRsOhm ?? 0.5).toFixed(4)} Ω
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-blue-700 dark:text-cyan-400">
                    {t('advisor.inspectMprLinkk')}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => runProvenanceDrillDown('gcd_sample_a')}
                  className={`border p-2.5 text-left text-xs transition-colors ${
                    activeDrillId === 'gcd_sample_a'
                      ? 'border-blue-600 bg-blue-50/60 dark:border-cyan-400 dark:bg-cyan-950/30'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="text-[11px] text-slate-500">
                    {t('advisor.gcdAtMass', { mass: bloodlineState?.massMg.toFixed(2) ?? '1.50' })}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {bloodlineState?.gcdResults?.[0]?.cIntegralFG ?? '43.51'} F/g
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-blue-700 dark:text-cyan-400">
                    {t('advisor.inspectSampleMpr')}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => runProvenanceDrillDown('xrd_ref_lab6')}
                  className={`border p-2.5 text-left text-xs transition-colors ${
                    activeDrillId === 'xrd_ref_lab6'
                      ? 'border-blue-600 bg-blue-50/60 dark:border-cyan-400 dark:bg-cyan-950/30'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="text-[11px] text-slate-500">{t('advisor.synchrotronLab6Label')}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    0.77491 Å
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-blue-700 dark:text-cyan-400">
                    {t('advisor.inspectMar3450')}
                  </div>
                </button>
              </div>
            </section>

            {drillChart && (
              <>
                <ScientificCanvas
                  title={drillChart.title}
                  xLabel={drillChart.xLabel}
                  yLabel={drillChart.yLabel}
                  series={drillChart.series}
                  height={320}
                  testId="advisor-provenance-canvas"
                />

                <div className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-500">{t('advisor.rawSourceFile')}</span>
                    <span className="font-mono text-slate-800 dark:text-slate-200">{drillChart.sourceFile}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 sm:grid-cols-4 dark:border-slate-800">
                    {drillChart.metrics.map((m) => (
                      <div key={m.label}>
                        <div className="text-[11px] text-slate-500">{m.label}</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {m.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Right 4 cols: Ed25519 Dual Sign-Off Lock & Shared Lab GCP Quota Table */}
          <aside className="space-y-4 lg:col-span-4">
            <section className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t('advisor.signOffHeading')}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {sysStatus?.signOffState?.locked
                      ? t('advisor.signOffLockedDesc')
                      : t('advisor.signOffPendingDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="advisor-approve-lock-btn"
                  onClick={() => handleSignOffAction('advisor-lock')}
                  className="shrink-0 whitespace-nowrap bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  {sysStatus?.signOffState?.locked ? t('advisor.lockedBtn') : t('advisor.approveLockBtn')}
                </button>
              </div>

              {verifyFeedback && (
                <div
                  role={verifyFeedback.ok ? 'status' : 'alert'}
                  className={`mt-3 border p-2.5 text-xs ${
                    verifyFeedback.ok
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                  }`}
                >
                  <div className="font-mono font-semibold">{verifyFeedback.title}</div>
                  <div className="mt-0.5 break-all">{verifyFeedback.detail}</div>
                </div>
              )}
            </section>

            <section className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t('advisor.quotaTableTitle')}
                </h2>
                <span className="font-mono text-xs text-slate-500">
                  {sysStatus?.aiRouterConfig?.gcpProjectId ?? 'labflow-open-research'}
                </span>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                      <th className="py-1.5 pr-2 font-medium">{t('advisor.colMember')}</th>
                      <th className="py-1.5 pr-2 text-right font-medium">{t('advisor.colUsed')}</th>
                      <th className="py-1.5 pr-2 text-right font-medium">{t('advisor.colLimit')}</th>
                      <th className="py-1.5 text-right font-medium">{t('advisor.colRoutePolicy')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(memberUsage).map(([member, used]) => {
                      const pct = Math.min(100, Math.round((used / Math.max(1, activeDailyQuota)) * 100));
                      const nearCap = used >= activeDailyQuota;
                      return (
                        <tr key={member} className="border-b border-slate-100 dark:border-slate-800/70">
                          <td className="py-2 pr-2 font-mono font-medium text-slate-900 dark:text-slate-100">
                            {member}
                          </td>
                          <td className="py-2 pr-2 text-right font-mono tabular-nums">
                            {used.toLocaleString(locale)}
                          </td>
                          <td className="py-2 pr-2 text-right font-mono tabular-nums text-slate-500">
                            {activeDailyQuota.toLocaleString(locale)} ({pct}%)
                          </td>
                          <td
                            className={`py-2 text-right font-mono ${
                              nearCap ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {nearCap ? t('advisor.fallbackOllama') : t('advisor.gcpActive')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t('advisor.dailyCapLabel')}
                  <input
                    type="number"
                    step="10000"
                    min="1000"
                    value={quotaDraft}
                    onChange={(e) => setQuotaDraft(parseInt(e.target.value, 10) || 100000)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t('advisor.monthlyCapLabel')}
                  <input
                    type="number"
                    step="50000"
                    min="10000"
                    data-testid="advisor-monthly-cap-input"
                    value={monthlyCapDraft}
                    onChange={(e) => setMonthlyCapDraft(parseInt(e.target.value, 10) || 1500000)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="advisor-apply-quota-btn"
                  onClick={handleSaveQuota}
                  className="bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  {t('advisor.applyQuota')}
                </button>
                <button
                  type="button"
                  data-testid="simulate-budget-soft-alert-btn"
                  onClick={() => handleBudgetSimulation('soft-alert')}
                  className="border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                >
                  {t('advisor.simulateSoftAlert')}
                </button>
                <button
                  type="button"
                  data-testid="simulate-budget-breach-btn"
                  onClick={() => handleBudgetSimulation('breach')}
                  className="border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100 whitespace-nowrap dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  {t('advisor.simulateCircuitBreaker')}
                </button>
                <button
                  type="button"
                  data-testid="reset-budget-btn"
                  onClick={() => handleBudgetSimulation('reset')}
                  className="border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  {t('advisor.resetBudget')}
                </button>
              </div>
              {quotaSavedMsg && (
                <p className="mt-1.5 font-mono text-xs text-emerald-700 dark:text-emerald-400">{quotaSavedMsg}</p>
              )}
              {budgetProbeResult && (
                <div
                  data-testid="budget-route-probe-result"
                  className={`mt-2 border px-2.5 py-1.5 font-mono text-[11px] ${
                    budgetProbeResult.guardrailAction === 'budget-cap-fallback-ollama'
                      ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                      : budgetProbeResult.budgetAlertLevel === 'soft-alert'
                      ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  }`}
                >
                  <div className="font-semibold">
                    {budgetProbeResult.guardrailAction === 'budget-cap-fallback-ollama'
                      ? t('advisor.circuitBreakerBadge')
                      : budgetProbeResult.budgetAlertLevel === 'soft-alert'
                      ? t('advisor.softAlertBadge')
                      : 'GCP OK'}{' '}
                    ({budgetProbeResult.budgetUtilizationPct}%) · {budgetProbeResult.guardrailAction}
                  </div>
                  <div className="mt-0.5 text-[10px] opacity-90">{budgetProbeResult.reason}</div>
                </div>
              )}

              <div
                data-testid="advisor-distributed-vault-summary"
                className="mt-3 border-t border-slate-200 pt-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{t('v7Gateway.credVaultTitle')}</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-400">
                    {vaultRecords.filter((v) => v.scope === 'lab').length} Lab ·{' '}
                    {vaultRecords.filter((v) => v.scope === 'school').length} School
                  </span>
                </div>
                <div className="mt-1 font-mono text-[10px] text-slate-500 truncate">
                  {orgUnit.unitName} · {orgUnit.members.join(', ')}
                </div>
              </div>
            </section>
          </aside>
        </div>
      ) : (
        /* Standalone Cloud Hub Server & Storage Pool Console */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section className="space-y-4 border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('advisor.zfsTitle')}
              </h2>
              <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {sysStatus?.zfsPool?.health ?? 'ONLINE'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="text-slate-500">{t('advisor.poolDataset')}</div>
                <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {sysStatus?.zfsPool?.poolName ?? 'tank/labflow/raw_immutable'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('advisor.compression')}</div>
                <div className="mt-1 font-mono font-semibold">
                  {sysStatus?.zfsPool?.compression ?? 'zstd-3'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('advisor.immutableSnapshots')}</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                  {sysStatus?.zfsPool?.readonlySnapshotCount ?? 42}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('advisor.rawCorpusIndexed')}</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                  {((sysStatus?.zfsPool?.usedBytes ?? 0) / (1024 * 1024)).toFixed(2)} MiB
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('advisor.idleSchedulerTitle')}
                </h3>
                <button
                  type="button"
                  onClick={triggerIdlePass}
                  className="border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  {t('advisor.runIdleSlice')}
                </button>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-3 font-mono text-xs">
                <div>
                  <div className="text-slate-500">{t('advisor.cpuCap')}</div>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {sysStatus?.idleScheduler?.cpuBudgetPct ?? 10}% Max
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t('advisor.sliceElapsed')}</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-cyan-700 dark:text-cyan-400">
                    {(idleLocalStats?.elapsedMs ?? sysStatus?.idleScheduler?.elapsedMs ?? 0.24)} ms / 1.6 ms
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t('advisor.filesAligned')}</div>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {idleLocalStats?.indexedCount ?? sysStatus?.idleScheduler?.indexedFiles ?? 0}
                  </div>
                </div>
              </div>
            </div>

            {/* Tri-Mode AI Gateway & Monthly Budget Circuit Breaker Status */}
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('advisor.aiGatewayTitle')}
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="cloud-simulate-soft-alert-btn"
                    onClick={() => handleBudgetSimulation('soft-alert')}
                    className="border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                  >
                    {t('advisor.simulateSoftAlert')}
                  </button>
                  <button
                    type="button"
                    data-testid="cloud-simulate-breach-btn"
                    onClick={() => handleBudgetSimulation('breach')}
                    className="border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                  >
                    {t('advisor.simulateCircuitBreaker')}
                  </button>
                  <button
                    type="button"
                    data-testid="cloud-reset-budget-btn"
                    onClick={() => handleBudgetSimulation('reset')}
                    className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    {t('advisor.resetBudget')}
                  </button>
                </div>
              </div>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs font-mono">
                <div className="border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-slate-500">local-ollama</div>
                  <div className="mt-0.5 font-semibold text-emerald-700 dark:text-emerald-400">
                    ACTIVE (Confidential Guard)
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-slate-500">personal-gemini</div>
                  <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                    Server Proxy Ready
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-slate-500">shared-lab-gcp</div>
                  <div className="mt-0.5 font-semibold text-cyan-700 dark:text-cyan-400 tabular-nums">
                    {((sysStatus?.labBudgetSummary?.labPoolUsedTokens ?? 1250000) / 1000).toFixed(0)}k /{' '}
                    {((sysStatus?.labBudgetSummary?.labPoolMonthlyCap ?? 5000000) / 1000).toFixed(0)}k
                  </div>
                </div>
              </div>
              {(() => {
                const researcher = (sysStatus?.labBudgetSummary?.members ?? []).find(
                  (m: any) => m.memberId === 'researcher_01'
                );
                const level = budgetProbeResult?.budgetAlertLevel ?? researcher?.alertLevel ?? 'ok';
                const pct = budgetProbeResult?.budgetUtilizationPct ?? researcher?.utilizationPct ?? 28;
                return (
                  <div
                    data-testid="cloud-budget-circuit-status"
                    className={`mt-2 border px-3 py-1.5 font-mono text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                      level === 'circuit-breaker'
                        ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                        : level === 'soft-alert'
                        ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                        : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    <span>
                      researcher_01 Monthly Budget: <strong className="tabular-nums">{pct}%</strong>
                    </span>
                    <span className="font-semibold">
                      {level === 'circuit-breaker'
                        ? t('advisor.circuitBreakerBadge')
                        : level === 'soft-alert'
                        ? t('advisor.softAlertBadge')
                        : 'Budget Healthy (<80%)'}
                    </span>
                  </div>
                );
              })()}
            </div>
          </section>

          <section className="space-y-4 border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('advisor.crdtMeshTitle')}
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                Lamport #{sysStatus?.crdtSync?.lamportClock ?? 0} · {sysStatus?.crdtSync?.opLogCount ?? 0} ops
              </span>
            </div>

            <div className="space-y-2 text-xs">
              {(sysStatus?.crdtSync?.activePeers ?? []).map((p: any) => (
                <div
                  key={p.nodeId}
                  className="flex items-center justify-between border border-slate-200 bg-slate-50 px-3 py-2 font-mono dark:border-slate-800 dark:bg-slate-950"
                >
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{p.nodeId}</span>
                  <span className="text-slate-500">
                    {p.role} · <span className="text-emerald-700 dark:text-emerald-400">{p.status}</span>
                  </span>
                </div>
              ))}
            </div>

            {/* Google Drive Incremental Sync Log */}
            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t('advisor.driveSyncLogTitle')}
              </h3>
              <div className="max-h-28 space-y-1 overflow-y-auto font-mono text-[11px] text-slate-600 dark:text-slate-300">
                {driveFiles.slice(0, 4).map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between border-b border-slate-100 py-1 dark:border-slate-800/60"
                  >
                    <span className="truncate">{f.relativePath || f.name}</span>
                    <span className="shrink-0 text-emerald-700 dark:text-emerald-400">
                      {f.domainHint} · synced
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {t('advisor.installerTitle')}
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 text-xs">
                <label className="block">
                  {t('advisor.targetRole')}
                  <select
                    value={installerRole}
                    onChange={(e) => setInstallerRole(e.target.value as SystemRole)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="experimenter">experimenter</option>
                    <option value="advisor">advisor</option>
                    <option value="cloud-hub">cloud-hub</option>
                  </select>
                </label>
                <label className="block">
                  {t('advisor.zfsDataset')}
                  <input
                    type="text"
                    value={installerPool}
                    onChange={(e) => setInstallerPool(e.target.value)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  {t('advisor.localOllamaUrl')}
                  <input
                    type="text"
                    value={installerOllama}
                    onChange={(e) => setInstallerOllama(e.target.value)}
                    className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>
              <div className="flex items-center gap-2 border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950">
                <code className="flex-1 overflow-x-auto font-mono text-xs text-blue-700 dark:text-cyan-400">
                  {cliCommand}
                </code>
                <button
                  type="button"
                  onClick={copyCli}
                  className="border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {copiedCli ? t('advisor.copied') : t('advisor.copy')}
                </button>
              </div>
            </div>
          </section>

          <section
            data-testid="cloud-api-vault-card"
            className="space-y-3 border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-12"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t('v7Gateway.credVaultTitle')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('v7Gateway.credVaultSubtitle')}
                </p>
              </div>
              <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                {orgUnit.unitName} · {vaultRecords.length} Distributed APIs
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 text-xs">
              <label className="block sm:col-span-3">
                <span className="text-[11px] text-slate-500">{t('v7Gateway.credServiceLabel')}</span>
                <select
                  data-testid="vault-service-select"
                  value={vaultServiceId}
                  onChange={(e) => setVaultServiceId(e.target.value)}
                  className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {ECOSYSTEM_CATALOG.filter((s) => s.apiSupport !== 'local-watcher-only').map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block sm:col-span-2">
                <span className="text-[11px] text-slate-500">{t('v7Gateway.credScopeLabel')}</span>
                <select
                  data-testid="vault-scope-select"
                  value={vaultScope}
                  onChange={(e) => setVaultScope(e.target.value as 'lab' | 'school')}
                  className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="lab">{t('v7Gateway.credScopeLab')}</option>
                  <option value="school">{t('v7Gateway.credScopeSchool')}</option>
                </select>
              </label>

              <label className="block sm:col-span-3">
                <span className="text-[11px] text-slate-500">{t('v7Gateway.credSecretLabel')}</span>
                <input
                  type="password"
                  data-testid="vault-secret-input"
                  value={vaultSecret}
                  onChange={(e) => setVaultSecret(e.target.value)}
                  placeholder="sk- / token…"
                  className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="text-[11px] text-slate-500">{t('v7Gateway.credDistributeTarget')}</span>
                <select
                  data-testid="vault-target-select"
                  value={vaultTarget}
                  onChange={(e) => setVaultTarget(e.target.value)}
                  className="mt-1 block w-full border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="*">{t('v7Gateway.credDistributeAll')}</option>
                  {orgUnit.members.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex items-end sm:col-span-2">
                <button
                  type="button"
                  data-testid="vault-store-distribute-btn"
                  onClick={handleStoreDistributeVault}
                  className="w-full bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
                >
                  {t('v7Gateway.credStoreDistributeBtn')}
                </button>
              </div>
            </div>

            {vaultNotice && (
              <div
                role="status"
                className="border border-emerald-300 bg-emerald-50 px-3 py-1.5 font-mono text-[11px] text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                {vaultNotice}
              </div>
            )}

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3 max-h-44 overflow-y-auto">
              {vaultRecords.map((rec) => (
                <div
                  key={`${rec.scope}:${rec.serviceId}`}
                  data-testid={`vault-entry-${rec.scope}-${rec.serviceId}`}
                  className="flex items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-950"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {rec.serviceName}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      <span
                        className={
                          rec.scope === 'school'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }
                      >
                        [{rec.scope === 'school' ? t('v7Gateway.credSourceSchool') : t('v7Gateway.credSourceLab')}]
                      </span>{' '}
                      {rec.maskedHint} · {rec.distributedTo.join(',')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRevokeVault(rec.serviceId, rec.scope)}
                    className="shrink-0 border border-slate-300 bg-white px-2 py-0.5 text-[10px] text-slate-600 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    {t('v7Gateway.credRevokeBtn')}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-12">
            <EcosystemConnectorsPanel vaultRevision={vaultRevision} role={role} />
          </section>
        </div>
      )}
    </div>
  );
};
