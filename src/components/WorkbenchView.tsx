// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useEffect, useState } from 'react';
import { ChartSeries, ChartTextMode, ScientificCanvas } from './ScientificCanvas';
import { unpackChartStateBinary } from '../engines/mathUtils';

import { BloodlineState, SystemRole } from '../engines/corePlatformEngine';
import type { GraphDispatchPayload } from '../engines/graphStudioEngine';
import {
  DEFAULT_BATCH_ELECTROCHEM_ITEMS,
  deleteCustomPipeline,
  PipelineBatchResult,
  PipelineDefinition,
  RealPipelineInputFile,
  runBatchElectrochemPipeline,
  runCustomScriptPipeline,
  runRealFilesBatchPipeline,
  WorkbookImportPayload,
} from '../engines/pipelineRegistryEngine';
import { importBrowserFilesToVault, LabVaultFile } from '../engines/labFileVault';
import { useI18n } from '../i18n/I18nContext';
import type { SupportedLocale } from '../i18n/types';
import { WorkspaceFilePickerModal } from './WorkspaceFilePickerModal';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';

import type { ExternalWorkbenchPlotPayload } from './MdiSubWindowHost';

type DomainTab = 'electrochem' | 'xrd' | 'xas' | 'xps' | 'nmr_audio' | 'sem_spm' | 'thermal_bet';

interface WorkbenchViewProps {
  isDark: boolean;
  onToggleTheme: () => void;
  systemRole: SystemRole;
  bloodlineState: BloodlineState | null;
  onUpdateBloodline: (updates: { massMg?: number; c1sReferenceEv?: number }) => Promise<void>;
  externalDriveMount?: {
    domainHint: string;
    fileName: string;
    base64?: string;
    nonce: number;
  } | null;
  compactCanvasMode?: boolean;
  externalCustomPlot?: ExternalWorkbenchPlotPayload | null;
  onClearExternalPlot?: () => void;
  customPipelines?: PipelineDefinition[];
  onDeleteCustomPipeline?: (id: string) => void;
  onOpenInWorkbook?: (payload: WorkbookImportPayload) => void;
  onSendToGraphStudio?: (payload: GraphDispatchPayload) => void;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

export const WorkbenchView: React.FC<WorkbenchViewProps> = ({
  isDark,
  onToggleTheme,
  systemRole,
  bloodlineState,
  onUpdateBloodline,
  externalDriveMount,
  compactCanvasMode = false,
  externalCustomPlot = null,
  onClearExternalPlot,
  customPipelines = [],
  onDeleteCustomPipeline,
  onOpenInWorkbook,
  onSendToGraphStudio,
  incomingVaultFile = null,
}) => {
  const { t, locale, tForLocale } = useI18n();
  const [domain, setDomain] = useState<DomainTab>('electrochem');
  const [chartTextMode, setChartTextMode] = useState<ChartTextMode>('auto');
  const [loading, setLoading] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [massDraft, setMassDraft] = useState<number>(bloodlineState?.massMg ?? 1.5);
  const [signOffNotice, setSignOffNotice] = useState<string | null>(null);
  const [batchPanelOpen, setBatchPanelOpen] = useState(false);
  const [batchResult, setBatchResult] = useState<PipelineBatchResult | null>(null);
  const [realBatchFiles, setRealBatchFiles] = useState<RealPipelineInputFile[]>([]);
  const [vaultModalOpen, setVaultModalOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [customOutput, setCustomOutput] = useState<{
    pipelineId: string;
    name: string;
    logs: string[];
    title: string;
    xLabel: string;
    yLabel: string;
    x: number[];
    y: number[];
    result: PipelineBatchResult;
  } | null>(null);

  // Electrochemistry state
  const [ecDataset, setEcDataset] = useState<'benchmark' | 'ref_mpr'>('benchmark');
  const [ecMode, setEcMode] = useState<'cv_dunn' | 'gcd' | 'nyquist' | 'tafel' | 'ws_stream'>('cv_dunn');
  const [ecData, setEcData] = useState<any>(null);
  const [ecNotice, setEcNotice] = useState<string | null>(null);
  const [wsFrame, setWsFrame] = useState<{ seriesId: number; x: number[]; y: number[] } | null>(null);

  // XRD state
  const [xrdDataset] = useState<string>('synthetic');
  const [lambdaSrc, setLambdaSrc] = useState(0.77491);
  const [lambdaDst, setLambdaDst] = useState(1.5418);
  const [xrdData, setXrdData] = useState<any>(null);

  // XAS state
  const [xasDataset] = useState<string>('synthetic');
  const [kWeight, setKWeight] = useState(2);
  const [xasView, setXasView] = useState<'xanes' | 'chiR'>('xanes');
  const [xasData, setXasData] = useState<any>(null);

  // XPS state
  const [xpsDataset] = useState<string>('synthetic');
  const [xpsBg, setXpsBg] = useState<'shirley' | 'tougaard'>('shirley');
  const [c1sMeasured, setC1sMeasured] = useState(285.1);
  const [xpsData, setXpsData] = useState<any>(null);

  // NMR + Acoustic state
  const [nmrLb, setNmrLb] = useState(1.5);
  const [f0Target, setF0Target] = useState(220);
  const [nmrData, setNmrData] = useState<any>(null);
  const [audioData, setAudioData] = useState<any>(null);

  // Microscopy state
  const [semDataset] = useState<string>('synthetic');
  const [dLatticeNm, setDLatticeNm] = useState(0.245);
  const [semData, setSemData] = useState<any>(null);
  const [domainNotice, setDomainNotice] = useState<string | null>(null);

  // Thermal / BET / PLS state
  const [thermData, setThermData] = useState<any>(null);

  // WebSocket binary ChartState receiver
  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/v1/stream`);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) {
        const unpacked = unpackChartStateBinary(new Uint8Array(ev.data));
        setWsFrame({ seriesId: unpacked.seriesId, x: unpacked.xValues, y: unpacked.yValues });
      }
    };
    return () => ws.close();
  }, []);

  const runDomainAnalysis = async (
    target: DomainTab,
    datasetOverride?: string,
    extraOverrides?: { lambdaSrc?: number; measuredC1sEv?: number }
  ) => {
    setLoading(true);
    setDomainNotice(null);
    try {
      if (target === 'electrochem') {
        const chosenDataset = (datasetOverride as 'benchmark' | 'ref_mpr' | undefined) ?? ecDataset;
        setEcNotice(null);
        const r = await fetch('/api/v1/electrochem/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataset: chosenDataset }),
        });
        const payload = await r.json();
        if (!r.ok) {
          setEcNotice(payload.detail ?? payload.title ?? 'Electrochemistry analysis error');
        } else {
          setEcData(payload);
        }
      } else if (target === 'xrd') {
        const chosen = datasetOverride ?? xrdDataset;
        const srcLam = extraOverrides?.lambdaSrc ?? lambdaSrc;
        const r = await fetch('/api/v1/xrd/convert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataset: chosen, lambdaSrc: srcLam, lambdaDst, stepDeg: 0.02 }),
        });
        const payload = await r.json();
        if (!r.ok) {
          setDomainNotice(payload.detail ?? payload.title ?? 'XRD conversion error');
        } else {
          setXrdData(payload);
        }
      } else if (target === 'xas') {
        const chosen = datasetOverride ?? xasDataset;
        const r = await fetch('/api/v1/xas/regrid-tensor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataset: chosen, kWeight }),
        });
        const payload = await r.json();
        if (!r.ok) {
          setDomainNotice(payload.detail ?? payload.title ?? 'XAS analysis error');
        } else {
          setXasData(payload);
        }
      } else if (target === 'xps') {
        const chosen = datasetOverride ?? xpsDataset;
        const useAutoC1s = extraOverrides?.measuredC1sEv === undefined && datasetOverride !== undefined;
        const r = await fetch('/api/v1/xps/deconvolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataset: chosen,
            backgroundMethod: xpsBg,
            ...(useAutoC1s ? {} : { measuredC1sEv: extraOverrides?.measuredC1sEv ?? c1sMeasured }),
          }),
        });
        const payload = await r.json();
        if (!r.ok) {
          setDomainNotice(payload.detail ?? payload.title ?? 'XPS deconvolution error');
        } else {
          setXpsData(payload);
          if (typeof payload.instrumentMeta?.autoC1sEv === 'number') {
            setC1sMeasured(payload.instrumentMeta.autoC1sEv);
          }
        }
      } else if (target === 'nmr_audio') {
        const [r1, r2] = await Promise.all([
          fetch('/api/v1/nmr/process-fid', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lbHz: nmrLb }),
          }),
          fetch('/api/v1/audio/extract-features', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ f0Target }),
          }),
        ]);
        setNmrData(await r1.json());
        setAudioData(await r2.json());
      } else if (target === 'sem_spm') {
        const chosen = datasetOverride ?? semDataset;
        const r = await fetch('/api/v1/sem-spm/standardize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataset: chosen, dLatticeNm }),
        });
        const payload = await r.json();
        if (!r.ok) {
          setDomainNotice(payload.detail ?? payload.title ?? 'Microscopy error');
        } else {
          setSemData(payload);
        }
      } else if (target === 'thermal_bet') {
        const r = await fetch('/api/v1/thermal-porosity/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        setThermData(await r.json());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (bloodlineState?.massMg && Number.isFinite(bloodlineState.massMg)) {
      setMassDraft(bloodlineState.massMg);
    }
  }, [bloodlineState?.massMg]);

  // Real-Data-First: Do not auto-load synthetic or personal benchmark datasets on cold start.
  // Users import real instrument files or explicitly click "Load Synthetic Calibration Reference".

  useEffect(() => {
    if (!externalDriveMount) return;
    const hint = externalDriveMount.domainHint;
    if (hint === 'electrochem' && externalDriveMount.base64) {
      setDomain('electrochem');
      const isMpr = externalDriveMount.fileName.toLowerCase().endsWith('.mpr');
      const bodyPayload = isMpr
        ? { rawMprBase64: externalDriveMount.base64, fileName: externalDriveMount.fileName }
        : { rawMpt: atob(externalDriveMount.base64), fileName: externalDriveMount.fileName };
      fetch('/api/v1/electrochem/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      })
        .then((r) => r.json())
        .then((payload) => {
          setEcData(payload);
          setEcNotice(t('workbench.notices.mountedDrive', { file: externalDriveMount.fileName }));
        })
        .catch(() => undefined);
    } else if (hint === 'xrd' || hint === 'xas' || hint === 'xps' || hint === 'sem_spm') {
      setDomain(hint);
      setDomainNotice(t('workbench.notices.mountedDrive', { file: externalDriveMount.fileName }));
    }
  }, [externalDriveMount?.nonce]);

  const decodeVaultToPipelineFile = (vf: LabVaultFile): RealPipelineInputFile => ({
    id: vf.id,
    name: vf.name,
    textContent:
      vf.textContent ?? new TextDecoder('utf-8', { fatal: false }).decode(vf.bytes),
  });

  const ingestRealPipelineFiles = (incoming: RealPipelineInputFile[]) => {
    if (incoming.length === 0) return;
    setRealBatchFiles((prev) => {
      const byName = new Map(prev.map((f) => [f.name, f]));
      incoming.forEach((f) => byName.set(f.name, f));
      const merged = Array.from(byName.values());
      const res = runRealFilesBatchPipeline(merged, {
        domain,
        massMg: bloodlineState?.massMg ?? massDraft,
      });
      setBatchResult(res);
      setCustomOutput(null);
      setBatchPanelOpen(true);
      return merged;
    });
  };

  useEffect(() => {
    if (!incomingVaultFile) return;
    const vf = incomingVaultFile.file;
    if (vf.name.toLowerCase().endsWith('.lfpipe.json')) {
      try {
        const text =
          vf.textContent ?? (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
        const snap = JSON.parse(text) as {
          domain?: DomainTab;
          ecDataset?: 'benchmark' | 'ref_mpr';
          ecMode?: 'cv_dunn' | 'gcd' | 'nyquist' | 'tafel' | 'ws_stream';
          lambdaSrc?: number;
          lambdaDst?: number;
          kWeight?: number;
          xpsBg?: 'shirley' | 'tougaard';
          c1sMeasured?: number;
          batchResult?: PipelineBatchResult | null;
        };
        if (snap.domain) setDomain(snap.domain);
        if (snap.ecDataset) setEcDataset(snap.ecDataset);
        if (snap.ecMode) setEcMode(snap.ecMode);
        if (typeof snap.lambdaSrc === 'number') setLambdaSrc(snap.lambdaSrc);
        if (typeof snap.lambdaDst === 'number') setLambdaDst(snap.lambdaDst);
        if (typeof snap.kWeight === 'number') setKWeight(snap.kWeight);
        if (snap.xpsBg) setXpsBg(snap.xpsBg);
        if (typeof snap.c1sMeasured === 'number') setC1sMeasured(snap.c1sMeasured);
        if (snap.batchResult) {
          setBatchResult(snap.batchResult);
          setBatchPanelOpen(true);
        }
        setSignOffNotice(t('fileManager.reopenedNotice', { name: vf.name }));
        return;
      } catch {
        // fallback to standard pipeline file ingestion
      }
    }
    const converted = decodeVaultToPipelineFile(vf);
    ingestRealPipelineFiles([converted]);
  }, [incomingVaultFile?.nonce]);

  const handleUploadRealPipelineFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const registered = await importBrowserFilesToVault(fileList);
    const converted = registered.map(decodeVaultToPipelineFile);
    ingestRealPipelineFiles(converted);
  };

  const handleSelectVaultFiles = (files: LabVaultFile[]) => {
    const converted = files.map(decodeVaultToPipelineFile);
    ingestRealPipelineFiles(converted);
  };

  const handleApplyBloodlineMass = async () => {
    setSignOffNotice(null);
    await onUpdateBloodline({ massMg: massDraft });
    setEcNotice(t('workbench.notices.bloodlineUpdated', { mass: massDraft.toFixed(2) }));
  };

  const handleSubmitForPiSignOff = async () => {
    setSignOffNotice(null);
    const r = await fetch('/api/v1/labx/sign-off', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'experimenter-submit' }),
    });
    const d = await r.json();
    if (r.ok) {
      setSignOffNotice(
        t('workbench.notices.submittedSignOff', {
          hash: d.verification?.canonicalHash?.slice(0, 12) ?? 'ok',
        })
      );
    } else {
      setSignOffNotice(d.detail ?? t('workbench.notices.signOffFailed'));
    }
  };

  const handleEcFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setEcNotice(null);
    try {
      const isBinaryMpr = file.name.toLowerCase().endsWith('.mpr');
      let bodyPayload: Record<string, string>;
      if (isBinaryMpr) {
        const buf = new Uint8Array(await file.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
        bodyPayload = { rawMprBase64: btoa(bin), fileName: file.name };
      } else {
        const text = await file.text();
        bodyPayload = { rawMpt: text, fileName: file.name };
      }
      const r = await fetch('/api/v1/electrochem/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const payload = await r.json();
      if (!r.ok) {
        setEcNotice(payload.detail ?? payload.title ?? `Failed to parse ${file.name}`);
      } else {
        setEcData(payload);
        setEcNotice(
          t('workbench.notices.parsedRecords', {
            file: file.name,
            count: String(payload.activeUpload?.pointCount ?? payload.parsedMpt?.columns?.length ?? 'ok'),
          })
        );
      }
    } catch (err) {
      setEcNotice(String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadSemTiff = () => {
    if (!semData?.tiffBase64) return;
    const bin = atob(semData.tiffBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'image/tiff' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'labflow_sem_dual_frame.tif';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const domainTabs: { id: DomainTab; label: string }[] = [
    { id: 'electrochem', label: t('workbench.tabs.electrochem') },
    { id: 'xrd', label: t('workbench.tabs.xrd') },
    { id: 'xas', label: t('workbench.tabs.xas') },
    { id: 'xps', label: t('workbench.tabs.xps') },
    { id: 'nmr_audio', label: t('workbench.tabs.nmr_audio') },
    { id: 'sem_spm', label: t('workbench.tabs.sem_spm') },
    { id: 'thermal_bet', label: t('workbench.tabs.thermal_bet') },
  ];

  // Build chart series for active domain in a target locale ('en' for Journal EN Lock or UI locale)
  const buildChartConfig = (
    targetLocale: SupportedLocale
  ): { title: string; xLabel: string; yLabel: string; invertX?: boolean; series: ChartSeries[] } => {
    const tc = (key: string, vars?: Record<string, string | number>) =>
      tForLocale(targetLocale, key, vars);

    if (batchResult?.dataOrigin === 'real-file' && batchResult.graphPayload.seriesList.length > 0) {
      return {
        title: batchResult.graphPayload.title,
        xLabel: batchResult.graphPayload.xLabel,
        yLabel: batchResult.graphPayload.yLabel,
        series: batchResult.graphPayload.seriesList.map((s) => ({
          id: s.id,
          label: s.label,
          x: s.x,
          y: s.y,
          color: s.color ?? '#2563eb',
          lineWidth: s.lineWidth ?? 2,
        })),
      };
    }

    if (domain === 'electrochem' && ecData) {
      if (ecMode === 'ws_stream' && wsFrame) {
        return {
          title: tc('chartLabels.wsTitle'),
          xLabel: tc('chartLabels.wsX'),
          yLabel: tc('chartLabels.wsY'),
          series: [
            {
              id: 'ws',
              label: tc('chartLabels.wsSeries', { id: wsFrame.seriesId }),
              x: wsFrame.x,
              y: wsFrame.y,
              color: '#0891b2',
            },
          ],
        };
      }
      if (ecMode === 'gcd' && Array.isArray(ecData.gcdCurves)) {
        const palette = ['#2563eb', '#0891b2', '#d97706', '#7c3aed'];
        const srcTag =
          ecData.datasetSource === 'ref_mpr' || ecData.datasetSource === 'example_eclab'
            ? tc('chartLabels.gcdSrcReal')
            : ecData.activeUpload?.fileName ?? tc('chartLabels.gcdSrcBenchmark');
        return {
          title: tc('chartLabels.gcdTitle', { src: srcTag }),
          xLabel: tc('chartLabels.gcdX'),
          yLabel: tc('chartLabels.gcdY'),
          series: ecData.gcdCurves.map((c: any, idx: number) => ({
            id: `gcd-${c.currentDensityAG}`,
            label: `${c.currentDensityAG} A/g (${ecData.gcd[idx]?.cIntegralFG ?? '—'} F/g)`,
            x: c.timeS,
            y: c.voltageV,
            color: palette[idx % palette.length],
            lineWidth: 2,
          })),
        };
      }
      if (ecMode === 'nyquist') {
        const srcTag =
          ecData.datasetSource === 'ref_mpr' || ecData.datasetSource === 'example_eclab'
            ? tc('chartLabels.gcdSrcReal')
            : ecData.activeUpload?.fileName ?? tc('chartLabels.gcdSrcBenchmark');
        const nyqSeries: ChartSeries[] = [
          {
            id: 'nyq',
            label: tc('chartLabels.nyquistSeriesExp'),
            x: ecData.peis.reZOhm,
            y: ecData.peis.negImZOhm,
            color: '#2563eb',
            lineWidth: 2,
          },
        ];
        if (Array.isArray(ecData.peis.kkReFitOhm) && Array.isArray(ecData.peis.kkNegImFitOhm)) {
          nyqSeries.push({
            id: 'linkk',
            label: tc('chartLabels.nyquistSeriesFit'),
            x: ecData.peis.kkReFitOhm,
            y: ecData.peis.kkNegImFitOhm,
            color: '#d97706',
            dashed: true,
          });
        }
        return {
          title: tc('chartLabels.nyquistTitle', { src: srcTag }),
          xLabel: tc('chartLabels.nyquistX'),
          yLabel: tc('chartLabels.nyquistY'),
          series: nyqSeries,
        };
      }
      if (ecMode === 'tafel') {
        return {
          title: tc('chartLabels.tafelTitle'),
          xLabel: tc('chartLabels.tafelX'),
          yLabel: tc('chartLabels.tafelY'),
          series: [
            {
              id: 'taf',
              label: tc('chartLabels.tafelSeries'),
              x: ecData.tafel.logCurrentDensity,
              y: ecData.tafel.logCurrentDensity.map(
                (lj: number) => ecData.tafel.tafelSlopeMvDec * lj + 120
              ),
              color: '#d97706',
            },
          ],
        };
      }
      const cvTag =
        ecData.datasetSource === 'ref_mpr' || ecData.datasetSource === 'example_eclab'
          ? tc('chartLabels.cvSrcReal')
          : ecData.activeUpload?.fileName ?? tc('chartLabels.gcdSrcBenchmark');
      return {
        title: tc('chartLabels.cvTitle', { src: cvTag }),
        xLabel: tc('chartLabels.cvX'),
        yLabel: tc('chartLabels.cvY'),
        series: [
          {
            id: 'tot',
            label: tc('chartLabels.cvSeriesTotal'),
            x: ecData.cv.dunnPotentialV,
            y: ecData.cv.dunnTotalMa,
            color: '#2563eb',
            lineWidth: 2,
          },
          {
            id: 'cap',
            label: tc('chartLabels.cvSeriesCap'),
            x: ecData.cv.dunnPotentialV,
            y: ecData.cv.dunnCapacitiveMa,
            color: '#0891b2',
            fillAlpha: 0.2,
            dashed: true,
          },
        ],
      };
    }
    if (domain === 'xrd' && xrdData) {
      const xrdLabel = xrdData.instrumentMeta?.sample ?? 'XRD';
      const lamUsed = xrdData.lambdaSrcUsed ?? lambdaSrc;
      return {
        title: tc('chartLabels.xrdTitle', {
          srcLam: lamUsed,
          dstLam: lambdaDst,
          sample: xrdLabel,
        }),
        xLabel: tc('chartLabels.xrdX'),
        yLabel: tc('chartLabels.xrdY'),
        series: [
          {
            id: 'src',
            label: tc('chartLabels.xrdSeriesSrc', { lam: lamUsed }),
            x: xrdData.srcX,
            y: xrdData.srcY,
            color: '#94a3b8',
            dashed: true,
          },
          {
            id: 'dst',
            label: tc('chartLabels.xrdSeriesDst', { lam: lambdaDst }),
            x: xrdData.converted.twoThetaDst,
            y: xrdData.converted.intensityDst,
            color: '#2563eb',
            lineWidth: 2,
          },
        ],
      };
    }
    if (domain === 'xas' && xasData) {
      const xasTag = xasData.instrumentMeta?.sample ?? 'Mn Edge';
      if (xasView === 'chiR') {
        return {
          title: tc('chartLabels.exafsTitle', { kw: kWeight, sample: xasTag }),
          xLabel: tc('chartLabels.exafsX'),
          yLabel: tc('chartLabels.exafsY'),
          series: [
            {
              id: 'chir',
              label: tc('chartLabels.exafsSeries'),
              x: xasData.rGrid,
              y: xasData.chiRMag,
              color: '#0891b2',
              lineWidth: 2,
              fillAlpha: 0.14,
            },
          ],
        };
      }
      return {
        title: tc('chartLabels.xanesTitle', {
          sample: xasTag,
          mode: xasData.instrumentMeta?.modeUsed ?? 'trans',
        }),
        xLabel: tc('chartLabels.xanesX'),
        yLabel: tc('chartLabels.xanesY'),
        series: [
          {
            id: 'aic',
            label: tc('chartLabels.xanesSeriesAic'),
            x: xasData.energyGridEv,
            y: xasData.featureTensor.aicWeightedMain,
            color: '#2563eb',
            lineWidth: 2.2,
          },
          {
            id: 'pchip',
            label: tc('chartLabels.xanesSeriesPchip'),
            x: xasData.energyGridEv,
            y: xasData.featureTensor.pchip,
            color: '#0891b2',
            dashed: true,
          },
          {
            id: 'gpr',
            label: tc('chartLabels.xanesSeriesGpr'),
            x: xasData.energyGridEv,
            y: xasData.featureTensor.gprSmooth,
            color: '#d97706',
            dashed: true,
          },
        ],
      };
    }
    if (domain === 'xps' && xpsData) {
      const xpsTag = xpsData.instrumentMeta
        ? `${xpsData.instrumentMeta.sample} · ${xpsData.instrumentMeta.region}`
        : 'Core Level';
      return {
        title: tc('chartLabels.xpsTitle', { tag: xpsTag, bg: xpsBg.toUpperCase() }),
        xLabel: tc('chartLabels.xpsX'),
        yLabel: tc('chartLabels.xpsY'),
        invertX: true,
        series: [
          {
            id: 'raw',
            label: tc('chartLabels.xpsSeriesRaw'),
            x: xpsData.bindingEnergyCalibrated,
            y: xpsData.rawCounts,
            color: '#64748b',
          },
          {
            id: 'fit',
            label: tc('chartLabels.xpsSeriesFit'),
            x: xpsData.bindingEnergyCalibrated,
            y: xpsData.fittedTotal,
            color: '#2563eb',
            lineWidth: 2,
          },
          {
            id: 'bg',
            label: tc('chartLabels.xpsSeriesBg', { bg: xpsBg }),
            x: xpsData.bindingEnergyCalibrated,
            y: xpsData.background,
            color: '#94a3b8',
            dashed: true,
          },
          {
            id: 'p1',
            label: xpsData.peakCurves[0].label,
            x: xpsData.bindingEnergyCalibrated,
            y: xpsData.peakCurves[0].y,
            color: '#0891b2',
            fillAlpha: 0.15,
          },
          {
            id: 'p2',
            label: xpsData.peakCurves[1].label,
            x: xpsData.bindingEnergyCalibrated,
            y: xpsData.peakCurves[1].y,
            color: '#d97706',
            fillAlpha: 0.15,
          },
        ],
      };
    }
    if (domain === 'nmr_audio' && nmrData) {
      return {
        title: tc('chartLabels.nmrTitle'),
        xLabel: tc('chartLabels.nmrX'),
        yLabel: tc('chartLabels.nmrY'),
        invertX: true,
        series: [
          {
            id: 'nmr',
            label: tc('chartLabels.nmrSeries', { phi: nmrData.phi0Deg }),
            x: nmrData.ppmAxis,
            y: nmrData.realSpectrum,
            color: '#2563eb',
          },
        ],
      };
    }
    if (domain === 'sem_spm' && semData) {
      if (Array.isArray(semData.semLineProfile) && semData.semLineProfile.length > 0) {
        const xPx = semData.semLineProfile.map((_: number, i: number) => i);
        return {
          title: tc('chartLabels.semTitle', {
            model: semData.instrumentMeta?.instrumentModel ?? 'SEM',
            file: semData.instrumentMeta?.sampleFile ?? '',
          }),
          xLabel: tc('chartLabels.semX'),
          yLabel: tc('chartLabels.semY'),
          series: [
            {
              id: 'sem-line',
              label: `${semData.instrumentMeta?.institution ?? ''} (${semData.instrumentMeta?.nmPerPx ?? ''} nm/px)`,
              x: xPx,
              y: semData.semLineProfile,
              color: '#2563eb',
              fillAlpha: 0.15,
            },
          ],
        };
      }
      const row = semData.afm.leveledMatrix[Math.floor(semData.afm.leveledMatrix.length / 2)] ?? [];
      const xPx = row.map((_: number, i: number) => i);
      return {
        title: tc('chartLabels.afmTitle'),
        xLabel: tc('chartLabels.afmX'),
        yLabel: tc('chartLabels.afmY'),
        series: [
          {
            id: 'afm',
            label: tc('chartLabels.afmSeries', { rq: semData.afm.rqNm }),
            x: xPx,
            y: row,
            color: '#0891b2',
            fillAlpha: 0.15,
          },
        ],
      };
    }
    if (domain === 'thermal_bet' && thermData) {
      return {
        title: tc('chartLabels.betTitle'),
        xLabel: tc('chartLabels.betX'),
        yLabel: tc('chartLabels.betY'),
        series: [
          {
            id: 'bet',
            label: tc('chartLabels.betSeries', { sbet: thermData.bet.sBetM2G }),
            x: thermData.pOverP0,
            y: thermData.volumeStp,
            color: '#2563eb',
            lineWidth: 2,
          },
        ],
      };
    }
    return {
      title: tc('workbench.notices.loadingEngine'),
      xLabel: 'X',
      yLabel: 'Y',
      series: [],
    };
  };

  const activeChartLocale: SupportedLocale = chartTextMode === 'en-journal' ? 'en' : locale;
  const baseChart = buildChartConfig(activeChartLocale);
  const baseChartEn = buildChartConfig('en');

  const chart = (() => {
    if (!externalCustomPlot) return baseChart;
    if (externalCustomPlot.mode === 'replace') {
      return {
        title: externalCustomPlot.title,
        xLabel: externalCustomPlot.xLabel,
        yLabel: externalCustomPlot.yLabel,
        series: [externalCustomPlot.series],
      };
    }
    return {
      ...baseChart,
      series: [...baseChart.series, externalCustomPlot.series],
    };
  })();

  const chartEn = externalCustomPlot?.mode === 'replace' ? chart : {
    ...baseChartEn,
    series: externalCustomPlot ? [...baseChartEn.series, externalCustomPlot.series] : baseChartEn.series,
  };
  const exportEnMeta = {
    title: chartEn.title,
    xLabel: chartEn.xLabel,
    yLabel: chartEn.yLabel,
    seriesLabels: Object.fromEntries(chartEn.series.map((s) => [s.id, s.label])),
  };

  const handleRunBatchElectrochem = () => {
    const mass = bloodlineState?.massMg ?? massDraft;
    if (realBatchFiles.length === 0) {
      setBatchResult(null);
      setCustomOutput(null);
      setBatchPanelOpen(true);
      return;
    }
    const res = runRealFilesBatchPipeline(realBatchFiles, { domain, massMg: mass });
    setBatchResult(res);
    setCustomOutput(null);
    setBatchPanelOpen(true);
  };

  const handleRunCustomPipeline = (pipeline: PipelineDefinition) => {
    const res = runCustomScriptPipeline(
      pipeline,
      DEFAULT_BATCH_ELECTROCHEM_ITEMS.slice(0, 3),
      bloodlineState,
      realBatchFiles.length > 0 ? realBatchFiles : undefined
    );
    setBatchResult(null);
    const firstSeries = res.graphPayload.seriesList[0];
    setCustomOutput({
      pipelineId: pipeline.id,
      name: pipeline.name,
      logs: res.logs,
      title: res.graphPayload.title,
      xLabel: res.graphPayload.xLabel,
      yLabel: res.graphPayload.yLabel,
      x: firstSeries?.x ?? [0, 1, 2, 3],
      y: firstSeries?.y ?? [0, 1, 2, 3],
      result: res,
    });
  };

  const isRealDataOrigin =
    realBatchFiles.length > 0 ||
    batchResult?.dataOrigin === 'real-file' ||
    customOutput?.result?.dataOrigin === 'real-file' ||
    Boolean(ecData?.activeUpload);

  const hasDomainDataset =
    (domain === 'electrochem' && Boolean(ecData)) ||
    (domain === 'xrd' && Boolean(xrdData)) ||
    (domain === 'xas' && Boolean(xasData)) ||
    (domain === 'xps' && Boolean(xpsData)) ||
    (domain === 'nmr_audio' && Boolean(nmrData)) ||
    (domain === 'sem_spm' && Boolean(semData)) ||
    (domain === 'thermal_bet' && Boolean(thermData));

  const hasActiveCanvasData =
    hasDomainDataset ||
    Boolean(customOutput) ||
    Boolean(externalCustomPlot) ||
    (batchResult?.dataOrigin === 'real-file' && batchResult.graphPayload.seriesList.length > 0);

  const dataOriginState: 'real-file' | 'sample' | 'empty' = isRealDataOrigin
    ? 'real-file'
    : hasActiveCanvasData
      ? 'sample'
      : 'empty';

  const clearCurrentDomainData = () => {
    setCustomOutput(null);
    setBatchResult(null);
    setRealBatchFiles([]);
    setEcNotice(null);
    setDomainNotice(null);
    if (domain === 'electrochem') setEcData(null);
    else if (domain === 'xrd') setXrdData(null);
    else if (domain === 'xas') setXasData(null);
    else if (domain === 'xps') setXpsData(null);
    else if (domain === 'nmr_audio') {
      setNmrData(null);
      setAudioData(null);
    } else if (domain === 'sem_spm') setSemData(null);
    else if (domain === 'thermal_bet') setThermData(null);
  };

  const domainAcceptedFormats: Record<DomainTab, string> = {
    electrochem: '.mpr · .mpt · .csv · .txt',
    xrd: '.xy · .csv · .dat · .txt',
    xas: '.dat · .xdi · .csv · .txt',
    xps: '.vms · .csv · .txt',
    nmr_audio: '.fid · .csv · .wav',
    sem_spm: '.tif · .bmp · .png · .txt',
    thermal_bet: '.csv · .tsv · .txt',
  };

  const handleSendToWorkbook = () => {
    if (!onOpenInWorkbook) return;
    if (batchResult) {
      onOpenInWorkbook({ ...batchResult.workbookPayload, nonce: Date.now() });
      return;
    }
    if (customOutput) {
      onOpenInWorkbook({ ...customOutput.result.workbookPayload, nonce: Date.now() });
      return;
    }
    const primarySeries = chart.series[0];
    if (!primarySeries || primarySeries.x.length === 0) return;
    const headers = [chart.xLabel, ...chart.series.slice(0, 4).map((s) => s.label)];
    const rows = primarySeries.x.map((xv, i) => [
      xv,
      ...chart.series.slice(0, 4).map((s) => s.y[i] ?? 0),
    ]);
    onOpenInWorkbook({
      id: `pipe-wb-${domain}`,
      sheetName: `${domain.toUpperCase()}_Data`,
      targetKind: 'origin',
      headers,
      rows,
      sourceBadge: `Analysis Pipeline (${domain.toUpperCase()})`,
      nonce: Date.now(),
    });
  };

  const handleSendToGraph = () => {
    if (!onSendToGraphStudio) return;
    if (batchResult) {
      onSendToGraphStudio({ ...batchResult.graphPayload, nonce: Date.now() });
      return;
    }
    if (customOutput) {
      onSendToGraphStudio({ ...customOutput.result.graphPayload, nonce: Date.now() });
      return;
    }
    if (chart.series.length === 0) return;
    onSendToGraphStudio({
      id: `pipe-graph-${domain}`,
      title: chart.title,
      xLabel: chart.xLabel,
      yLabel: chart.yLabel,
      reversedX: chart.invertX,
      mode: 'replace',
      sourceBadge: `Pipeline · ${domain.toUpperCase()}`,
      seriesList: chart.series.map((s) => ({
        id: s.id,
        label: s.label,
        x: s.x,
        y: s.y,
        color: s.color,
        lineWidth: s.lineWidth ?? 2,
        dashed: s.dashed,
        chartType: s.fillAlpha ? 'area' : 'line',
      })),
      nonce: Date.now(),
    });
  };

  const effectiveChart = customOutput
    ? {
        title: customOutput.title,
        xLabel: customOutput.xLabel,
        yLabel: customOutput.yLabel,
        invertX: false,
        series: customOutput.result.graphPayload.seriesList.map((s) => ({
          id: s.id,
          label: s.label,
          x: s.x,
          y: s.y,
          color: s.color ?? '#7c3aed',
          lineWidth: s.lineWidth ?? 2,
        })),
      }
    : batchResult?.dataOrigin === 'real-file' && batchResult.graphPayload.seriesList.length > 0
      ? {
          title: batchResult.graphPayload.title,
          xLabel: batchResult.graphPayload.xLabel,
          yLabel: batchResult.graphPayload.yLabel,
          invertX: false,
          series: batchResult.graphPayload.seriesList.map((s) => ({
            id: s.id,
            label: s.label,
            x: s.x,
            y: s.y,
            color: s.color ?? '#2563eb',
            lineWidth: s.lineWidth ?? 2,
          })),
        }
      : chart;

  return (
    <div className={`relative ${compactCanvasMode ? 'space-y-1.5' : 'space-y-2.5'}`}>
      {/* Compact Domain Tabs + Pipeline Handoff & Quick Actions */}
      <div
        className={`flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 ${
          compactCanvasMode ? 'flex-nowrap overflow-x-auto pb-1.5' : 'flex-wrap pb-2'
        }`}
      >
        <div
          className={`flex items-center gap-0.5 bg-slate-100 p-0.5 dark:bg-slate-900 ${
            compactCanvasMode ? 'flex-nowrap shrink-0' : 'flex-wrap'
          }`}
        >
          {domainTabs.map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => {
                setDomain(tabItem.id);
                setCustomOutput(null);
              }}
              className={`font-medium whitespace-nowrap shrink-0 transition-colors ${
                compactCanvasMode ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[11px]'
              } ${
                domain === tabItem.id && !customOutput
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 text-xs shrink-0">
          <button
            type="button"
            data-testid="workbench-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
          >
            💾 {t('fileManager.saveBtn')}
          </button>
          <button
            type="button"
            data-testid="pipeline-batch-toggle"
            onClick={() => setBatchPanelOpen((v) => !v)}
            className={`border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              batchPanelOpen
                ? 'border-indigo-600 bg-indigo-50 text-indigo-800 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {t('pipelines.batchToggle')}
          </button>
          {onOpenInWorkbook && (
            <button
              type="button"
              data-testid="pipeline-send-workbook-btn"
              onClick={handleSendToWorkbook}
              className="border border-emerald-600 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200"
            >
              {t('pipelines.openWorkbookBtn')}
            </button>
          )}
          {onSendToGraphStudio && (
            <button
              type="button"
              data-testid="pipeline-send-graph-btn"
              onClick={handleSendToGraph}
              className="bg-cyan-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-cyan-700 whitespace-nowrap"
            >
              {t('pipelines.refineGraphBtn')}
            </button>
          )}
          <button
            type="button"
            data-testid="workbench-params-toggle"
            aria-expanded={paramsOpen}
            onClick={() => setParamsOpen((o) => !o)}
            className={`border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              paramsOpen
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-cyan-400 dark:bg-cyan-950/60 dark:text-cyan-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {t('workbench.parameters')}
          </button>
          {systemRole === 'experimenter' && (
            <button
              type="button"
              onClick={handleSubmitForPiSignOff}
              className="bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              {t('workbench.submitSignOff')}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {isDark ? t('workbench.themeLight') : t('workbench.themeDark')}
          </button>
        </div>
      </div>

      {/* Unified Pipeline Data Source Bar ([Real File] vs [Synthetic Calibration] vs [Standby]) */}
      <div
        data-testid="pipeline-data-source-bar"
        className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-slate-50/90 px-2.5 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            data-testid="pipeline-data-origin-badge"
            data-origin={dataOriginState}
            className={`shrink-0 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
              dataOriginState === 'real-file'
                ? 'bg-emerald-600 text-white'
                : dataOriginState === 'sample'
                  ? 'border border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            {dataOriginState === 'real-file'
              ? t('fileVault.realFileBadge')
              : dataOriginState === 'sample'
                ? t('fileVault.sampleBadge')
                : t('workbench.standbyBadge')}
          </span>
          <span className="truncate font-mono text-[11px] text-slate-600 dark:text-slate-300">
            {realBatchFiles.length > 0
              ? t('pipelines.realSourceSummary', {
                  count: String(realBatchFiles.length),
                  names: realBatchFiles.map((f) => f.name).slice(0, 3).join(', '),
                })
              : ecData?.activeUpload?.fileName
                ? ecData.activeUpload.fileName
                : dataOriginState === 'sample'
                  ? t('workbench.syntheticActiveHint')
                  : t('workbench.standbyHint')}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <label className="cursor-pointer bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500">
            {t('pipelines.importRealFilesBtn')}
            <input
              type="file"
              multiple
              accept=".csv,.tsv,.txt,.mpt,.mpr,.xy,.dat,.vms"
              data-testid="pipeline-real-file-input"
              onChange={(e) => {
                handleUploadRealPipelineFiles(e.target.files);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
          </label>
          <button
            type="button"
            data-testid="pipeline-open-vault-btn"
            onClick={() => setVaultModalOpen(true)}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {t('fileVault.openVaultShortBtn')}
          </button>
          {hasActiveCanvasData && (
            <button
              type="button"
              data-testid="pipeline-clear-real-files-btn"
              onClick={clearCurrentDomainData}
              className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900"
            >
              {t('pipelines.clearRealFilesBtn')}
            </button>
          )}
        </div>
      </div>

      {/* User-Registered Custom Pipelines Strip (from Code Studio) */}
      {customPipelines.length > 0 && (
        <div
          data-testid="pipeline-custom-bar"
          className="flex flex-wrap items-center gap-1.5 border border-violet-200 bg-violet-50/70 px-2.5 py-1 text-[11px] dark:border-violet-800 dark:bg-violet-950/30"
        >
          <span className="font-semibold text-violet-800 dark:text-violet-300">
            {t('pipelines.customPipelinesLabel')}:
          </span>
          {customPipelines.map((cp) => (
            <div
              key={cp.id}
              className="inline-flex items-center border border-violet-300 bg-white text-violet-900 dark:border-violet-700 dark:bg-slate-900 dark:text-violet-200"
            >
              <button
                type="button"
                data-testid={`pipeline-run-custom-${cp.id}`}
                onClick={() => handleRunCustomPipeline(cp)}
                className="px-2 py-0.5 font-medium hover:bg-violet-100 dark:hover:bg-violet-900/40"
              >
                ▶ {cp.name}
              </button>
              <button
                type="button"
                aria-label="Remove custom pipeline"
                onClick={() => {
                  deleteCustomPipeline(cp.id);
                  onDeleteCustomPipeline?.(cp.id);
                  if (customOutput?.pipelineId === cp.id) setCustomOutput(null);
                }}
                className="border-l border-violet-200 px-1.5 py-0.5 text-slate-400 hover:text-rose-600"
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            data-testid="pipeline-run-custom-btn"
            onClick={() => handleRunCustomPipeline(customPipelines[0])}
            className="ml-auto bg-violet-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-violet-800"
          >
            {t('pipelines.runCustomBtn')}
          </button>
        </div>
      )}

      {/* Collapsible Multi-File Batch Pipeline Runner */}
      {batchPanelOpen && (
        <div
          data-testid="pipeline-batch-panel"
          className="space-y-2 border border-indigo-200 bg-indigo-50/40 p-2.5 text-xs dark:border-indigo-800 dark:bg-indigo-950/20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {realBatchFiles.length > 0
                  ? t('pipelines.realBatchQueueTitle', { count: String(realBatchFiles.length) })
                  : t('pipelines.batchPreviewCols')}
              </div>
              {realBatchFiles.length > 0 ? (
                <div className="mt-1 flex flex-wrap gap-1">
                  {realBatchFiles.map((rf) => (
                    <span
                      key={rf.id}
                      className="inline-flex items-center gap-1 border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
                    >
                      {rf.name}
                      <button
                        type="button"
                        aria-label={`Remove ${rf.name}`}
                        onClick={() =>
                          setRealBatchFiles((prev) => prev.filter((item) => item.id !== rf.id))
                        }
                        className="text-emerald-600 hover:text-rose-600"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <div className="font-mono text-[10px] text-slate-500">
                  {t('pipelines.batchEmptyRealHint')}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="pipeline-run-batch-btn"
                disabled={realBatchFiles.length === 0}
                onClick={handleRunBatchElectrochem}
                className="bg-indigo-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {realBatchFiles.length > 0
                  ? t('pipelines.runRealBatchBtn', { count: String(realBatchFiles.length) })
                  : t('pipelines.runBatchBtn')}
              </button>
              <button
                type="button"
                onClick={() => setBatchPanelOpen(false)}
                className="border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                ×
              </button>
            </div>
          </div>

          {batchResult && (
            <div
              data-testid="pipeline-batch-summary"
              className="space-y-2 border-t border-indigo-200 pt-2 dark:border-indigo-800"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                  {batchResult.itemCount} files ·{' '}
                  {batchResult.kpis.map((k) => `${k.label}: ${k.value}${k.unit ? ` ${k.unit}` : ''}`).join(' · ')}
                </span>
                <div className="flex items-center gap-1.5">
                  {onOpenInWorkbook && (
                    <button
                      type="button"
                      data-testid="batch-send-workbook-btn"
                      onClick={handleSendToWorkbook}
                      className="border border-emerald-600 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                    >
                      {t('pipelines.openWorkbookBtn')}
                    </button>
                  )}
                  {onSendToGraphStudio && (
                    <button
                      type="button"
                      data-testid="batch-send-graph-btn"
                      onClick={handleSendToGraph}
                      className="bg-cyan-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-cyan-700"
                    >
                      {t('pipelines.refineGraphBtn')}
                    </button>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                {(() => {
                  const hasFileCol = batchResult.workbookPayload.headers[0] === 'File';
                  return (
                    <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[10px] text-slate-500 dark:border-slate-700 dark:bg-slate-950">
                        <tr>
                          {!hasFileCol && <th className="px-2 py-1">File</th>}
                          {batchResult.workbookPayload.headers.map((h, i) => (
                            <th
                              key={h}
                              className={`px-2 py-1 ${i === 0 && hasFileCol ? 'text-left' : 'text-right'}`}
                            >
                              {h}
                              {batchResult.workbookPayload.units?.[i] &&
                              batchResult.workbookPayload.units[i] !== 'name'
                                ? ` (${batchResult.workbookPayload.units[i]})`
                                : ''}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {batchResult.workbookPayload.rows.map((row, idx) => (
                          <tr key={idx} className="border-b border-slate-100 dark:border-slate-800">
                            {!hasFileCol && (
                              <td className="px-2 py-1 font-medium text-slate-800 dark:text-slate-200">
                                {DEFAULT_BATCH_ELECTROCHEM_ITEMS[idx]?.fileName ?? `Run #${idx + 1}`}
                              </td>
                            )}
                            {row.map((val, cIdx) => (
                              <td
                                key={cIdx}
                                className={`px-2 py-1 ${
                                  cIdx === 0 && hasFileCol
                                    ? 'text-left font-medium text-slate-800 dark:text-slate-200'
                                    : 'text-right'
                                } ${
                                  cIdx === (hasFileCol ? 4 : 1)
                                    ? 'font-semibold text-cyan-700 dark:text-cyan-300'
                                    : ''
                                }`}
                              >
                                {val}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Single-Row Inline Control Strip (Clean Parameters — Zero Hardcoded Lab Presets) */}
      <div
        className={`flex items-center gap-2 bg-slate-50 px-2 text-xs dark:bg-slate-950 ${
          compactCanvasMode ? 'flex-nowrap overflow-x-auto py-1' : 'flex-wrap py-1.5'
        }`}
      >
        {domain === 'electrochem' && (
          <>
            <select
              aria-label={t('workbench.plotModeAria')}
              value={ecMode}
              onChange={(e) => setEcMode(e.target.value as any)}
              className="border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="cv_dunn">{t('workbench.ecModes.cv_dunn')}</option>
              <option value="gcd">{t('workbench.ecModes.gcd')}</option>
              <option value="nyquist">{t('workbench.ecModes.nyquist')}</option>
              <option value="tafel">{t('workbench.ecModes.tafel')}</option>
              <option value="ws_stream">{t('workbench.ecModes.ws_stream')}</option>
            </select>
            <label className="cursor-pointer border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              {t('workbench.uploadBiologic')}
              <input
                type="file"
                accept=".mpr,.mpt"
                onChange={handleEcFileUpload}
                className="hidden"
              />
            </label>
            <div className="ml-auto flex items-center gap-1.5">
              <span className="text-[11px] text-slate-500 whitespace-nowrap">{t('workbench.massMgLabel')}</span>
              <input
                aria-label={t('workbench.massInputAria')}
                type="number"
                step="0.05"
                min="0.1"
                value={massDraft}
                onChange={(e) => setMassDraft(parseFloat(e.target.value) || 1.0)}
                className="w-16 border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="button"
                onClick={handleApplyBloodlineMass}
                className="bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-700"
              >
                {t('workbench.apply')}
              </button>
            </div>
          </>
        )}

        {domain === 'xrd' && (
          <>
            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              λ₁={lambdaSrc} Å → λ₂={lambdaDst} Å
            </span>
            <button
              type="button"
              onClick={() => runDomainAnalysis('xrd', 'synthetic')}
              className="ml-auto bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              {t('workbench.convertLambda')}
            </button>
          </>
        )}

        {domain === 'xas' && (
          <>
            <select
              aria-label={t('workbench.spectrumViewAria')}
              value={xasView}
              onChange={(e) => setXasView(e.target.value as any)}
              className="border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="xanes">{t('workbench.xasViews.xanes')}</option>
              <option value="chiR">{t('workbench.xasViews.chiR')}</option>
            </select>
            <span className="font-mono text-[11px] text-slate-500">k^{kWeight}</span>
            <button
              type="button"
              onClick={() => runDomainAnalysis('xas', 'synthetic')}
              className="ml-auto bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              {t('workbench.recompute')}
            </button>
          </>
        )}

        {domain === 'xps' && (
          <>
            <select
              aria-label={t('workbench.bgAlgorithmAria')}
              value={xpsBg}
              onChange={(e) => setXpsBg(e.target.value as any)}
              className="border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="shirley">{t('workbench.xpsBgMethods.shirley')}</option>
              <option value="tougaard">{t('workbench.xpsBgMethods.tougaard')}</option>
            </select>
            <span className="font-mono text-[11px] text-slate-500">C 1s = {c1sMeasured} eV</span>
            <button
              type="button"
              onClick={() => runDomainAnalysis('xps', 'synthetic')}
              className="ml-auto bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              {t('workbench.runDoubletFit')}
            </button>
          </>
        )}

        {domain === 'nmr_audio' && (
          <>
            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              LB={nmrLb} Hz · F0={f0Target} Hz
            </span>
            <button
              type="button"
              onClick={() => runDomainAnalysis('nmr_audio')}
              className="ml-auto bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              {t('workbench.processFidPraat')}
            </button>
          </>
        )}

        {domain === 'sem_spm' && (
          <>
            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              d_hkl = {dLatticeNm} nm
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              {semData?.tiffBase64 && (
                <button
                  type="button"
                  onClick={handleDownloadSemTiff}
                  className="border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {t('workbench.downloadTif')}
                </button>
              )}
              <button
                type="button"
                onClick={() => runDomainAnalysis('sem_spm', 'synthetic')}
                className="bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                {t('workbench.recompute')}
              </button>
            </div>
          </>
        )}

        {domain === 'thermal_bet' && (
          <>
            <span className="text-[11px] text-slate-600 dark:text-slate-300">
              {t('workbench.thermalBanner')}
            </span>
            <button
              type="button"
              onClick={() => runDomainAnalysis('thermal_bet')}
              className="ml-auto bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              {t('workbench.recompute')}
            </button>
          </>
        )}

        {loading && <span className="font-mono text-[11px] text-cyan-600">{t('workbench.computing')}</span>}
      </div>

      {/* Collapsible Floating Parameters Popover */}
      {paramsOpen && (
        <div
          data-testid="workbench-params-popover"
          className="absolute right-0 top-10 z-40 w-80 space-y-3 border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {t('workbench.popoverTitle')}
            </span>
            <button
              type="button"
              onClick={() => setParamsOpen(false)}
              className="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              &times;
            </button>
          </div>

          {domain === 'electrochem' && (
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t('workbench.uploadBiologic')}
              <input
                type="file"
                accept=".mpr,.mpt"
                onChange={handleEcFileUpload}
                className="mt-1.5 block w-full border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 file:mr-2 file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:file:bg-slate-800"
              />
            </label>
          )}

          {domain === 'xrd' && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label>
                {t('workbench.sourceLambda')}
                <input
                  type="number"
                  step="0.0001"
                  value={lambdaSrc}
                  onChange={(e) => setLambdaSrc(parseFloat(e.target.value) || 0.77491)}
                  className="mt-1 block w-full border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label>
                {t('workbench.targetLambda')}
                <input
                  type="number"
                  step="0.0001"
                  value={lambdaDst}
                  onChange={(e) => setLambdaDst(parseFloat(e.target.value) || 1.5418)}
                  className="mt-1 block w-full border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>
          )}

          {domain === 'xas' && (
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t('workbench.exafsKWeight')}
              <select
                value={kWeight}
                onChange={(e) => setKWeight(parseInt(e.target.value, 10))}
                className="mt-1 block w-full border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value={1}>{t('workbench.kWeightOption', { w: 1 })}</option>
                <option value={2}>{t('workbench.kWeightOption', { w: 2 })}</option>
                <option value={3}>{t('workbench.kWeightOption', { w: 3 })}</option>
              </select>
            </label>
          )}

          {domain === 'xps' && (
            <div className="space-y-2 text-xs">
              <label className="block">
                {t('workbench.measuredC1s')}
                <input
                  type="number"
                  step="0.1"
                  value={c1sMeasured}
                  onChange={(e) => setC1sMeasured(parseFloat(e.target.value) || 284.8)}
                  className="mt-1 block w-full border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <button
                type="button"
                onClick={() => onUpdateBloodline({ c1sReferenceEv: 284.8 })}
                className="w-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {t('workbench.syncC1sBloodline')}
              </button>
            </div>
          )}

          {domain === 'nmr_audio' && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label>
                {t('workbench.lbHz')}
                <input
                  type="number"
                  step="0.5"
                  value={nmrLb}
                  onChange={(e) => setNmrLb(parseFloat(e.target.value) || 1.0)}
                  className="mt-1 block w-full border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label>
                {t('workbench.pitchF0Hz')}
                <input
                  type="number"
                  step="10"
                  value={f0Target}
                  onChange={(e) => setF0Target(parseFloat(e.target.value) || 220)}
                  className="mt-1 block w-full border border-slate-300 bg-white px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>
          )}

          {domain === 'sem_spm' && (
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t('workbench.targetDSpacing')}
              <input
                type="number"
                step="0.005"
                value={dLatticeNm}
                onChange={(e) => setDLatticeNm(parseFloat(e.target.value) || 0.245)}
                className="mt-1 block w-full border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          )}
        </div>
      )}

      {signOffNotice && (
        <div
          role="status"
          className="border border-emerald-300 bg-emerald-50 px-3 py-1.5 font-mono text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {signOffNotice}
        </div>
      )}
      {(ecNotice || domainNotice) && (
        <p className="border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {ecNotice ?? domainNotice}
        </p>
      )}

      {/* Canvas-First Primary Viewport (Fits comfortably above fold even in Tile 2-Up) */}
      <section className={compactCanvasMode ? 'space-y-2' : 'space-y-3'}>
        {externalCustomPlot && (
          <div
            data-testid="workbench-external-plot-badge"
            className="flex items-center justify-between gap-2 border border-cyan-300 bg-cyan-50/80 px-3 py-1 text-xs text-cyan-900 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-200"
          >
            <span className="font-mono truncate">
              {externalCustomPlot.mode === 'replace' ? 'Sheet Plot' : 'DSP Overlay'}: {externalCustomPlot.series.label}
            </span>
            {onClearExternalPlot && (
              <button
                type="button"
                data-testid="workbench-clear-external-plot"
                onClick={onClearExternalPlot}
                className="shrink-0 border border-cyan-400/60 bg-white px-2 py-0.5 text-[11px] font-medium text-cyan-900 hover:bg-cyan-100 dark:bg-slate-900 dark:text-cyan-200"
              >
                {t('workbench.clearExternalPlot')}
              </button>
            )}
          </div>
        )}
        {customOutput && (
          <div
            data-testid="pipeline-custom-output"
            className="flex items-center justify-between gap-2 border border-violet-300 bg-violet-50/80 px-3 py-1 text-xs text-violet-900 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200"
          >
            <span className="font-mono truncate">
              Custom Pipeline: {customOutput.name}
              {customOutput.logs[0] ? ` · ${customOutput.logs[0]}` : ''}
            </span>
            <button
              type="button"
              onClick={() => setCustomOutput(null)}
              className="shrink-0 border border-violet-300 bg-white px-2 py-0.5 text-[11px] text-violet-900 hover:bg-violet-100"
            >
              ×
            </button>
          </div>
        )}
        {hasActiveCanvasData ? (
          <>
            <ScientificCanvas
              title={effectiveChart.title}
              xLabel={effectiveChart.xLabel}
              yLabel={effectiveChart.yLabel}
              series={effectiveChart.series}
              invertX={effectiveChart.invertX}
              compact={compactCanvasMode}
              height={compactCanvasMode ? 245 : 365}
              chartTextMode={chartTextMode}
              onChangeChartTextMode={setChartTextMode}
              exportEnMeta={exportEnMeta}
            />

            {/* Bottom Telemetry & Quantitative Metrics Strip */}
            <div
              className={`border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${
                compactCanvasMode ? 'p-2.5' : 'p-4'
              }`}
            >
            {domain === 'electrochem' && ecData && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.dunnCapacitive')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {ecData.cv.dunnByScanRate.find((d: any) => d.scanRateMvS === 10)?.capacitivePct}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.peisRs')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {ecData.peis.rsOhm} <span className="text-xs font-normal text-slate-400">Ω</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">
                    {t('workbench.metrics.gcdCint', {
                      rate: String(
                        ecDataset === 'benchmark' && bloodlineState?.gcdResults?.[0]
                          ? bloodlineState.gcdResults[0].currentDensityAG
                          : ecData.gcd[0]?.currentDensityAG ?? 1
                      ),
                    })}
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {ecDataset === 'benchmark' && bloodlineState?.gcdResults?.[0]
                      ? bloodlineState.gcdResults[0].cIntegralFG
                      : ecData.gcd[0]?.cIntegralFG}{' '}
                    <span className="text-xs font-normal text-slate-400">F/g</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.tafelSlope')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {ecData.tafel.tafelSlopeMvDec} <span className="text-xs font-normal text-slate-400">mV/dec</span>
                  </div>
                </div>
              </div>
            )}

            {domain === 'xrd' && xrdData && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.gridStepCv')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {xrdData.converted.stepCv.toExponential(1)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.totalReflGuarded')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {xrdData.converted.truncatedCount} <span className="text-xs font-normal text-slate-400">pts</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.whSize')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {xrdData.williamsonHall.crystalliteSizeNm} <span className="text-xs font-normal text-slate-400">nm</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.microstrain')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {xrdData.williamsonHall.microstrain}
                  </div>
                </div>
              </div>
            )}

            {domain === 'xas' && xasData && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.edgeE0')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {xasData.e0Ev} <span className="text-xs font-normal text-slate-400">eV</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.modelsFused')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">7</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.aicErr')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {xasData.weightSumErrorMax.toExponential(1)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.tensorChannels')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">5</div>
                </div>
              </div>
            )}

            {domain === 'xps' && xpsData && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.chargeDeltaE')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {xpsData.chargeShiftEv} <span className="text-xs font-normal text-slate-400">eV</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.shirleyConv')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {xpsData.backgroundIterations} <span className="text-xs font-normal text-slate-400">iters</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.doubletRatio')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {(xpsData.peaks[0].area / xpsData.peaks[1].area).toFixed(3)} : 1
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.fitR2')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">{xpsData.rSquared}</div>
                </div>
              </div>
            )}

            {domain === 'nmr_audio' && nmrData && audioData && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.nmrNegArea')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">{nmrData.negativeAreaPct}%</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.praatF0')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {audioData.features.f0Hz} <span className="text-xs font-normal text-slate-400">Hz</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.hnrDb')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {audioData.features.hnrDb} <span className="text-xs font-normal text-slate-400">dB</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.formants')}</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                    {audioData.features.formantsHz[0]} / {audioData.features.formantsHz[1]} Hz
                  </div>
                </div>
              </div>
            )}

            {domain === 'sem_spm' && semData && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.semPixelScale')}</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                    {semData.instrumentMeta?.instrumentModel ?? 'SEM'} · {semData.semMeta.payload.nm_per_px} nm/px
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.beamMagSize')}</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                    {semData.instrumentMeta?.acceleratingKv ?? 15} kV · {semData.instrumentMeta?.magnification ?? 1000}× · {semData.instrumentMeta?.srcDimensions ?? '64x64'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.dualFrameTiff')}</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                    {semData.frameCount ?? 2} IFDs · {semData.tiffByteLength ?? 0} B
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.saedTag270')}</div>
                  <div className="mt-1 font-mono text-xs font-medium text-slate-700 dark:text-slate-300">
                    {semData.saed.dSpacingNm} nm · {semData.semMeta.payload.contrastMode}
                  </div>
                </div>
              </div>
            )}

            {domain === 'thermal_bet' && thermData && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.betArea')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {thermData.bet.sBetM2G} <span className="text-xs font-normal text-slate-400">m²/g</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.betR2')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">{thermData.bet.rSquared}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.tgaEa')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {thermData.tga.eaKJMol} <span className="text-xs font-normal text-slate-400">kJ/mol</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">{t('workbench.metrics.plsR2')}</div>
                  <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                    {thermData.pls.endogenousRSquared.CycleRetention}
                  </div>
                </div>
              </div>
            )}
            </div>
          </>
        ) : (
          <div
            data-testid="workbench-empty-stage"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files?.length) {
                handleUploadRealPipelineFiles(e.dataTransfer.files);
              }
            }}
            className={`flex flex-col items-center justify-center border border-dashed border-slate-300 bg-slate-50/70 px-6 text-center dark:border-slate-700 dark:bg-slate-950/60 ${
              compactCanvasMode ? 'min-h-[260px] py-6' : 'min-h-[380px] py-10'
            }`}
          >
            <div className="max-w-lg space-y-3">
              <div className="inline-block border border-slate-300 bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                {domainTabs.find((d) => d.id === domain)?.label} · {domainAcceptedFormats[domain]}
              </div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t('workbench.emptyTitle')}
              </h3>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {t('workbench.emptyDesc')}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <label className="cursor-pointer bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500">
                  {t('pipelines.importRealFilesBtn')}
                  <input
                    type="file"
                    multiple
                    accept=".csv,.tsv,.txt,.mpt,.mpr,.xy,.dat,.vms"
                    onChange={(e) => {
                      handleUploadRealPipelineFiles(e.target.files);
                      e.currentTarget.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setVaultModalOpen(true)}
                  className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {t('fileVault.openVaultShortBtn')}
                </button>
              </div>
            </div>
          </div>
        )}
        </section>

      <WorkspaceFilePickerModal
        open={vaultModalOpen}
        onClose={() => setVaultModalOpen(false)}
        title={t('pipelines.vaultPickerTitle')}
        acceptKinds={['tabular', 'spectroscopy', 'other']}
        multiple
        onSelectFiles={handleSelectVaultFiles}
      />

      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`pipeline_${domain}_${bloodlineState?.sampleCode ?? 'session'}.lfpipe.json`}
        extension=".lfpipe.json"
        defaultFolderPath="/程式碼與管線"
        studioToolId="workbench"
        mimeType="application/json"
        defaultTags={['Pipeline', domain.toUpperCase()]}
        getPayload={() => ({
          content: JSON.stringify(
            {
              schema: 'labflow.pipeline.v16',
              savedAt: new Date().toISOString(),
              domain,
              ecDataset,
              ecMode,
              lambdaSrc,
              lambdaDst,
              kWeight,
              xpsBg,
              c1sMeasured,
              sampleCode: bloodlineState?.sampleCode ?? null,
              batchResult,
              chartTitle: effectiveChart.title,
            },
            null,
            2
          ),
        })}
        onSaved={(saved) => {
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
