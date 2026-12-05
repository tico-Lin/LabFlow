// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useState } from 'react';
import {
  applySavitzkyGolay5,
  BloodlineState,
  computeFirstDerivative,
  computeSeriesSummary,
  subtractLinearBaseline,
} from '../engines/corePlatformEngine';
import { useI18n } from '../i18n/I18nContext';
import type { TranslationKey } from '../i18n/i18nEngine';
import { ChartSeries, ScientificCanvas } from './ScientificCanvas';
import type { ExternalWorkbenchPlotPayload } from './MdiSubWindowHost';
import { GraphDispatchPayload } from '../engines/graphStudioEngine';
import {
  PipelineDefinition,
  saveCustomPipeline,
  WorkbookImportPayload,
} from '../engines/pipelineRegistryEngine';
import { ChemDrawProStudio } from './ChemDrawProStudio';
import { MicroscopyProStudio } from './MicroscopyProStudio';
import { LabVaultFile } from '../engines/labFileVault';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';

// ============================================================================
// 1. Code Studio Window (Scientific Python/NumPy-subset & Bloodline Runner)
// ============================================================================

interface CodePreset {
  id: string;
  labelKey: TranslationKey;
  language: string;
  code: string;
}

const CODE_PRESETS: CodePreset[] = [
  {
    id: 'gcd-cap',
    labelKey: 'subtools.code.presetGcd',
    language: 'python/labflow',
    code: `# Compute specific capacitance C_sp = (I * int V dt) / (m * dV^2)
# Linked directly to live Bloodline massMg
mass_mg = BLOODLINE_MASS_MG
current_ma = 10.0
dv = 1.6
t_sec = [0, 12, 24, 36, 48, 60, 72]
v_volt = [0.0, 0.28, 0.56, 0.85, 1.12, 1.38, 1.60]
# Trapezoidal integral & rate-sweep curve
sweep_ma = [2, 4, 6, 8, 10, 15, 20]
cap_fg = [round((215.0 * (1.5 / mass_mg)) * Math.exp(-0.028 * r), 2) for r in sweep_ma]
print("Active mass (mg):", mass_mg)
print("C_sp @ 10 mA (F/g):", cap_fg[4])
PLOT(sweep_ma, cap_fg, "Current (mA)", "C_sp (F/g)", "GCD Rate Capability")`,
  },
  {
    id: 'arrhenius',
    labelKey: 'subtools.code.presetArrhenius',
    language: 'python/labflow',
    code: `# Arrhenius / VFT Ionic Conductivity Fit
temps_c = [20, 30, 40, 50, 60, 70, 80]
# Vogel-Fulcher-Tammann trend (mS/cm)
sigma_ms = [round(1.42 * Math.exp(0.031 * (t - 20)), 3) for t in temps_c]
print("Conductivity @ 25-80C:", sigma_ms)
PLOT(temps_c, sigma_ms, "Temperature (C)", "Sigma (mS/cm)", "Ionic Conductivity")`,
  },
  {
    id: 'xps-shift',
    labelKey: 'subtools.code.presetXps',
    language: 'python/labflow',
    code: `# Shift raw binding energy using Bloodline C 1s calibration
ref_c1s = BLOODLINE_C1S_EV
shift_ev = 284.8 - ref_c1s
be_raw = [639.0, 640.5, 642.0, 643.5, 645.0, 646.5]
be_corr = [round(e + shift_ev, 3) for e in be_raw]
intensity = [1820, 4650, 7420, 5180, 2910, 1640]
print("Applied C 1s shift (eV):", round(shift_ev, 3))
print("Corrected Peak Center:", be_corr[2])
PLOT(be_corr, intensity, "Binding Energy (eV)", "Intensity (cps)", "Corrected Mn 2p3/2 Envelope")`,
  },
];

function evaluateLabScript(
  source: string,
  bloodlineState: BloodlineState | null
): {
  logs: string[];
  chart: {
    x: number[];
    y: number[];
    xLabel: string;
    yLabel: string;
    title: string;
  } | null;
  error: string | null;
} {
  const massMg = bloodlineState?.massMg ?? 1.5;
  const c1sEv = bloodlineState?.c1sReferenceEv ?? 285.0;
  const env: Record<string, unknown> = {
    BLOODLINE_MASS_MG: massMg,
    BLOODLINE_C1S_EV: c1sEv,
    Math,
  };
  const logs: string[] = [];
  let chart: {
    x: number[];
    y: number[];
    xLabel: string;
    yLabel: string;
    title: string;
  } | null = null;

  const evalExpr = (expr: string): unknown => {
    const trimmed = expr.trim();
    // Python-like list comprehension: [BODY for VAR in ITER]
    const compMatch = trimmed.match(/^\[(.+)\s+for\s+([a-zA-Z_]\w*)\s+in\s+([a-zA-Z_]\w*|\[.+\])\]$/);
    if (compMatch) {
      const [, bodyExpr, loopVar, iterExpr] = compMatch;
      const iterVal = evalExpr(iterExpr);
      if (!Array.isArray(iterVal)) throw new Error(`Iterable expected for comprehension: ${iterExpr}`);
      return iterVal.map((item) => {
        const localEnv = { ...env, [loopVar]: item };
        return evalWithEnv(bodyExpr, localEnv);
      });
    }
    return evalWithEnv(trimmed, env);
  };

  const evalWithEnv = (expr: string, scope: Record<string, unknown>): unknown => {
    const keys = Object.keys(scope);
    const vals = Object.values(scope);
    const round = (v: number, digits = 0) => {
      const f = Math.pow(10, digits);
      return Math.round(v * f) / f;
    };
    const fn = new Function(...keys, 'round', `return (${expr});`);
    return fn(...vals, round);
  };

  try {
    const lines = source.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i].trim();
      if (!raw || raw.startsWith('#') || raw.startsWith('//')) continue;
      if (raw.startsWith('print(') && raw.endsWith(')')) {
        const inner = raw.slice(6, -1);
        const args = splitTopLevelArgs(inner).map((a) => evalExpr(a));
        logs.push(
          args
            .map((a) => (Array.isArray(a) ? `[${a.join(', ')}]` : String(a)))
            .join(' ')
        );
        continue;
      }
      if (raw.startsWith('PLOT(') && raw.endsWith(')')) {
        const inner = raw.slice(5, -1);
        const args = splitTopLevelArgs(inner).map((a) => evalExpr(a));
        const x = Array.isArray(args[0]) ? args[0].map(Number) : [];
        const y = Array.isArray(args[1]) ? args[1].map(Number) : [];
        chart = {
          x,
          y,
          xLabel: String(args[2] ?? 'X'),
          yLabel: String(args[3] ?? 'Y'),
          title: String(args[4] ?? 'Script Output'),
        };
        continue;
      }
      const assignMatch = raw.match(/^([a-zA-Z_]\w*)\s*=\s*(.+)$/);
      if (assignMatch) {
        const [, varName, rhs] = assignMatch;
        env[varName] = evalExpr(rhs);
        continue;
      }
      const res = evalExpr(raw);
      if (res !== undefined) {
        logs.push(String(res));
      }
    }
    return { logs, chart, error: null };
  } catch (err) {
    return {
      logs,
      chart,
      error: err instanceof Error ? err.message : 'Script evaluation error',
    };
  }
}

function splitTopLevelArgs(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      current += ch;
      if (ch === quote && text[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

export const CodeStudioWindow: React.FC<{
  bloodlineState: BloodlineState | null;
  onPushOverlayToWorkbench?: (payload: ExternalWorkbenchPlotPayload) => void;
  onPlotInGraphStudio?: (payload: GraphDispatchPayload) => void;
  onPipelineRegistered?: (pipeline: PipelineDefinition) => void;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}> = ({
  bloodlineState,
  onPushOverlayToWorkbench,
  onPlotInGraphStudio,
  onPipelineRegistered,
  incomingVaultFile = null,
}) => {
  const { t } = useI18n();
  const [presetId, setPresetId] = useState(CODE_PRESETS[0].id);
  const [code, setCode] = useState(CODE_PRESETS[0].code);
  const [scriptFileName, setScriptFileName] = useState('lab_analysis_script.py');
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const lastVaultNonceRef = React.useRef<number>(0);
  const [output, setOutput] = useState(() => evaluateLabScript(CODE_PRESETS[0].code, bloodlineState));
  const [pipelineFormOpen, setPipelineFormOpen] = useState(false);
  const [pipelineName, setPipelineName] = useState('Custom Electrochem DSP');
  const [pipelineDesc, setPipelineDesc] = useState('Registered from Code Studio script');
  const [pipelineNotice, setPipelineNotice] = useState<string | null>(null);
  const [sampleArray, setSampleArray] = useState<{ x: number[]; y: number[]; label: string }>({
    x: [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
    y: [0.18, 0.45, 0.82, 1.38, 1.84, 1.52, 0.96, 0.54, 0.29],
    label: 'Signal_CV',
  });
  const [dspResult, setDspResult] = useState<{
    kind: 'sg' | 'deriv' | 'baseline';
    label: string;
    x: number[];
    y: number[];
    summary: ReturnType<typeof computeSeriesSummary>;
  } | null>(null);

  useEffect(() => {
    setOutput(evaluateLabScript(code, bloodlineState));
  }, [bloodlineState]);

  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastVaultNonceRef.current) return;
    lastVaultNonceRef.current = incomingVaultFile.nonce;
    const vf = incomingVaultFile.file;
    const text = vf.textContent ?? (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
    if (text) {
      setCode(text);
      setScriptFileName(vf.name);
      setDspResult(null);
      setOutput(evaluateLabScript(text, bloodlineState));
      setPipelineNotice(t('fileManager.reopenedNotice', { name: vf.name }));
    }
  }, [incomingVaultFile, bloodlineState, t]);

  useEffect(() => {
    fetch('/api/v1/electrochem/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataset: 'benchmark' }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.cv?.dunnPotentialV) && Array.isArray(d?.cv?.dunnTotalMa)) {
          setSampleArray({
            x: d.cv.dunnPotentialV,
            y: d.cv.dunnTotalMa,
            label: `${bloodlineState?.sampleCode ?? 'Workspace'} CV`,
          });
        }
      })
      .catch(() => undefined);
  }, [bloodlineState?.sampleCode]);

  const handleSelectPreset = (id: string) => {
    const found = CODE_PRESETS.find((p) => p.id === id);
    if (!found) return;
    setPresetId(id);
    setCode(found.code);
    setDspResult(null);
    setOutput(evaluateLabScript(found.code, bloodlineState));
  };

  const handleRun = () => {
    setDspResult(null);
    setOutput(evaluateLabScript(code, bloodlineState));
  };

  const runDspTransform = (kind: 'sg' | 'deriv' | 'baseline') => {
    const { x, y, label } = sampleArray;
    const transformed =
      kind === 'sg'
        ? applySavitzkyGolay5(y)
        : kind === 'deriv'
        ? computeFirstDerivative(x, y)
        : subtractLinearBaseline(x, y);
    const summary = computeSeriesSummary(x, transformed);
    const opLabel =
      kind === 'sg'
        ? t('subtools.code.dspSgLabel')
        : kind === 'deriv'
        ? t('subtools.code.dspDerivLabel')
        : t('subtools.code.dspBaselineLabel');
    setDspResult({
      kind,
      label: `${label} · ${opLabel}`,
      x,
      y: transformed,
      summary,
    });
    setOutput({
      logs: [
        `[DSP] ${opLabel} on ${label} (N=${summary.pointCount})`,
        `RMS = ${summary.rms} · Peak Max = ${summary.maxY} @ x=${summary.maxX} · Min = ${summary.minY} @ x=${summary.minX}`,
      ],
      chart: {
        x,
        y: transformed,
        xLabel: 'Potential (V vs. Ag/AgCl)',
        yLabel: kind === 'deriv' ? 'dI/dV (mA/V)' : 'Current (mA)',
        title: `${opLabel} — ${label}`,
      },
      error: null,
    });
  };

  const handlePushOverlay = () => {
    const target = dspResult
      ? {
          id: `dsp-${dspResult.kind}`,
          label: dspResult.label,
          x: dspResult.x,
          y: dspResult.y,
        }
      : output.chart
      ? {
          id: `script-${presetId}`,
          label: output.chart.title,
          x: output.chart.x,
          y: output.chart.y,
        }
      : null;
    if (!target) return;
    if (onPlotInGraphStudio) {
      onPlotInGraphStudio({
        id: target.id,
        title: target.label,
        xLabel: output.chart?.xLabel ?? 'X',
        yLabel: output.chart?.yLabel ?? 'Y',
        mode: 'overlay',
        sourceBadge: `Code Studio · ${target.label}`,
        chartType: 'line',
        seriesList: [
          {
            id: target.id,
            label: target.label,
            x: target.x,
            y: target.y,
            color: '#7c3aed',
            lineWidth: 2,
            dashed: true,
            chartType: 'line',
          },
        ],
        nonce: Date.now(),
      });
      return;
    }
    if (!onPushOverlayToWorkbench) return;
    onPushOverlayToWorkbench({
      id: target.id,
      title: target.label,
      xLabel: output.chart?.xLabel ?? 'X',
      yLabel: output.chart?.yLabel ?? 'Y',
      mode: 'overlay',
      series: {
        id: target.id,
        label: target.label,
        x: target.x,
        y: target.y,
        color: '#7c3aed',
        lineWidth: 2,
        dashed: true,
      },
      nonce: Date.now(),
    });
  };

  const handleSaveAsPipeline = () => {
    const cleanName = pipelineName.trim() || 'Custom Script Pipeline';
    const registered = saveCustomPipeline({
      name: cleanName,
      description: pipelineDesc.trim() || 'Custom Code Studio pipeline',
      scriptSource: code,
    });
    onPipelineRegistered?.(registered);
    setPipelineFormOpen(false);
    setPipelineNotice(t('codePipeline.savedNotice', { name: registered.name }));
  };

  const series: ChartSeries[] = dspResult
    ? [
        {
          id: 'raw-ref',
          label: sampleArray.label,
          x: sampleArray.x,
          y: sampleArray.y,
          color: '#94a3b8',
          dashed: true,
        },
        {
          id: `dsp-${dspResult.kind}`,
          label: dspResult.label,
          x: dspResult.x,
          y: dspResult.y,
          color: '#7c3aed',
          lineWidth: 2,
        },
      ]
    : output.chart
    ? [
        {
          id: 'script-series',
          label: output.chart.title,
          x: output.chart.x,
          y: output.chart.y,
          color: '#0284c7',
          lineWidth: 2,
          fillAlpha: 0.08,
        },
      ]
    : [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {CODE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSelectPreset(p.id)}
              className={`border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                presetId === p.id && !dspResult
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-cyan-400 dark:bg-cyan-950/50 dark:text-cyan-200'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {t(p.labelKey)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="code-studio-run"
            onClick={handleRun}
            className="bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-cyan-600 dark:hover:bg-cyan-500"
          >
            {t('subtools.code.runScript')}
          </button>
          <button
            type="button"
            data-testid="code-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
          >
            💾 {t('fileManager.saveBtn')}
          </button>
          <button
            type="button"
            data-testid="code-save-pipeline-btn"
            onClick={() => setPipelineFormOpen((v) => !v)}
            className="border border-emerald-600 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200"
          >
            {t('codePipeline.saveAsPipelineBtn')}
          </button>
          {(onPlotInGraphStudio || onPushOverlayToWorkbench) && (output.chart || dspResult) && (
            <button
              type="button"
              data-testid="code-push-workbench-btn"
              onClick={handlePushOverlay}
              className="bg-violet-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-violet-800 whitespace-nowrap shrink-0"
            >
              {t('codePipeline.pushGraphBtn')}
            </button>
          )}
        </div>
      </div>

      {pipelineFormOpen && (
        <div
          data-testid="code-pipeline-form"
          className="flex flex-wrap items-center gap-2 border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs dark:border-emerald-800 dark:bg-emerald-950/30"
        >
          <input
            type="text"
            data-testid="code-pipeline-name-input"
            value={pipelineName}
            onChange={(e) => setPipelineName(e.target.value)}
            placeholder={t('codePipeline.pipelineNamePlaceholder')}
            className="w-52 border border-emerald-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={pipelineDesc}
            onChange={(e) => setPipelineDesc(e.target.value)}
            placeholder={t('codePipeline.pipelineDescPlaceholder')}
            className="min-w-[180px] flex-1 border border-emerald-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            data-testid="code-confirm-pipeline-btn"
            onClick={handleSaveAsPipeline}
            className="bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            {t('codePipeline.confirmSaveBtn')}
          </button>
        </div>
      )}

      {pipelineNotice && (
        <div
          data-testid="code-pipeline-notice"
          className="flex items-center justify-between border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <span>{pipelineNotice}</span>
          <button type="button" onClick={() => setPipelineNotice(null)} className="text-xs">
            ×
          </button>
        </div>
      )}

      {/* Real Active-Sample DSP Array Presets */}
      <div className="flex flex-wrap items-center gap-1.5 border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950">
        <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {t('subtools.code.dspBarLabel')}
        </span>
        <button
          type="button"
          data-testid="code-dsp-sg-btn"
          onClick={() => runDspTransform('sg')}
          className={`border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
            dspResult?.kind === 'sg'
              ? 'border-violet-600 bg-violet-50 text-violet-800 dark:border-violet-400 dark:bg-violet-950/60 dark:text-violet-200'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
          }`}
        >
          {t('subtools.code.dspSgLabel')}
        </button>
        <button
          type="button"
          data-testid="code-dsp-deriv-btn"
          onClick={() => runDspTransform('deriv')}
          className={`border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
            dspResult?.kind === 'deriv'
              ? 'border-violet-600 bg-violet-50 text-violet-800 dark:border-violet-400 dark:bg-violet-950/60 dark:text-violet-200'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
          }`}
        >
          {t('subtools.code.dspDerivLabel')}
        </button>
        <button
          type="button"
          data-testid="code-dsp-baseline-btn"
          onClick={() => runDspTransform('baseline')}
          className={`border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
            dspResult?.kind === 'baseline'
              ? 'border-violet-600 bg-violet-50 text-violet-800 dark:border-violet-400 dark:bg-violet-950/60 dark:text-violet-200'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
          }`}
        >
          {t('subtools.code.dspBaselineLabel')}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 @[820px]:grid-cols-12">
        <div className="@[820px]:col-span-6 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>{t('subtools.code.engineLabel')}</span>
            <span className="font-mono tabular-nums">
              massMg={(bloodlineState?.massMg ?? 1.5).toFixed(2)} · C1s={(bloodlineState?.c1sReferenceEv ?? 285.0).toFixed(2)} eV
            </span>
          </div>
          <textarea
            aria-label={t('subtools.code.engineLabel')}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            rows={10}
            spellCheck={false}
            className="w-full border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-emerald-300 focus:border-cyan-500 focus:outline-none dark:border-slate-700"
          />
          <div className="border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-slate-800 dark:bg-slate-950">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('subtools.code.consoleOutput')}
            </div>
            {output.error ? (
              <p className="text-rose-600 dark:text-rose-400">Error: {output.error}</p>
            ) : output.logs.length > 0 ? (
              <pre data-testid="code-studio-stdout" className="whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                {output.logs.join('\n')}
              </pre>
            ) : (
              <p className="text-slate-400">{t('subtools.code.noStdout')}</p>
            )}
            {dspResult && (
              <div
                data-testid="code-dsp-summary"
                className="mt-2 border-t border-slate-200 pt-1.5 text-[11px] text-violet-700 tabular-nums dark:border-slate-800 dark:text-violet-300"
              >
                RMS={dspResult.summary.rms} · Max={dspResult.summary.maxY} @ {dspResult.summary.maxX} · Min={dspResult.summary.minY} @ {dspResult.summary.minX}
              </div>
            )}
          </div>
        </div>

        <div className="@[820px]:col-span-6">
          {output.chart ? (
            <ScientificCanvas
              title={output.chart.title}
              xLabel={output.chart.xLabel}
              yLabel={output.chart.yLabel}
              series={series}
              height={310}
              testId="code-studio-canvas"
            />
          ) : (
            <div className="flex h-72 items-center justify-center border border-dashed border-slate-300 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              {t('subtools.code.plotHint')}
            </div>
          )}
        </div>
      </div>
      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={scriptFileName || `${presetId}.py`}
        extension=".py"
        defaultFolderPath="/程式碼與管線"
        studioToolId="code_studio"
        mimeType="text/x-python"
        defaultTags={['Python', 'CodeStudio']}
        getPayload={() => ({ content: code })}
        onSaved={(saved) => {
          setScriptFileName(saved.name);
          setSaveToast(
            t('fileManager.savedSuccess', {
              name: saved.name,
              folder: saved.folderPath ?? '/程式碼與管線',
              version: saved.version ?? 1,
            })
          );
          window.setTimeout(() => setSaveToast(null), 4000);
        }}
        onClose={() => setSaveModalOpen(false)}
      />
      <WorkspaceSaveToast message={saveToast} onDismiss={() => setSaveToast(null)} />
    </div>
  );
};

// ============================================================================
// 2. Chemical Structure & Reaction Sketcher (ChemDrawWindow -> ChemDrawProStudio)
// ============================================================================

export const ChemDrawWindow: React.FC<{
  onSendToGraphStudio?: (payload: GraphDispatchPayload) => void;
  onSendToWorkbook?: (payload: WorkbookImportPayload) => void;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}> = ({ onSendToGraphStudio, onSendToWorkbook, incomingVaultFile = null }) => {
  return (
    <ChemDrawProStudio
      onSendToGraphStudio={onSendToGraphStudio}
      onSendToWorkbook={onSendToWorkbook}
      incomingVaultFile={incomingVaultFile}
    />
  );
};

// ============================================================================
// 3. Microscopy Pro Workstation (ImageEditorWindow -> MicroscopyProStudio)
// ============================================================================

export const ImageEditorWindow: React.FC<{
  compactCanvasMode?: boolean;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
  onOpenInWorkbook?: (payload: WorkbookImportPayload) => void;
  onPlotInGraphStudio?: (payload: GraphDispatchPayload) => void;
}> = ({ compactCanvasMode = false, incomingVaultFile = null, onOpenInWorkbook, onPlotInGraphStudio }) => {
  return (
    <MicroscopyProStudio
      compactCanvasMode={compactCanvasMode}
      incomingVaultFile={incomingVaultFile}
      onOpenInWorkbook={onOpenInWorkbook}
      onPlotInGraphStudio={onPlotInGraphStudio}
    />
  );
};
