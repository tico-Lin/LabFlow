// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v18.0 — Crystallography Metrics Sidebar, Theoretical Powder XRD Panel,
 * and Cross-Domain Organic/Inorganic Doping & Full-Unit Elemental Concentration Panel.
 */
import React, { useMemo } from 'react';
import {
  CrystalGeometryResult,
  CrystalStructure,
  DopingCompositionResult,
  DopingEntry,
  DopingInputUnit,
  DopingMode,
  exportDopingToCsv,
  exportXrdToCsv,
  XRD_WAVELENGTH_PRESETS,
  XrdSimulationResult,
  XrdWavelengthPresetId,
} from '../engines/crystalCifEngine';
import { useI18n } from '../i18n/I18nContext';

function downloadCsv(fileName: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ============================================================================
// 1. Crystal Metrics Sidebar (paired with CrystalViewport3D)
// ============================================================================

export const CrystalMetricsSidebar: React.FC<{
  crystal: CrystalStructure;
  geometry: CrystalGeometryResult | null;
  sourceTier: 'private_api' | 'materials_project' | 'cod' | 'reference' | 'cif';
  sourceLabel: string;
}> = ({ crystal, geometry, sourceTier, sourceLabel }) => {
  const { t } = useI18n();

  const tierBadgeClass =
    sourceTier === 'private_api'
      ? 'border-violet-400 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
      : sourceTier === 'materials_project'
        ? 'border-blue-400 bg-blue-50 text-blue-800 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
        : sourceTier === 'cod'
          ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
          : 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';

  return (
    <aside
      data-testid="crystal-metrics-sidebar"
      className="flex w-[260px] shrink-0 flex-col gap-1.5 overflow-y-auto border-l border-slate-200 bg-white p-2 text-[11px] dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center justify-between gap-1 border-b border-slate-200 pb-1 dark:border-slate-800">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {t('subtools.chem.v18.crystalMetricsTitle')}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span
          data-testid="chem-crystal-source-badge"
          data-tier={sourceTier}
          className={`border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${tierBadgeClass}`}
        >
          [{sourceLabel}]
        </span>
        {crystal.externalId && (
          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
            {crystal.externalId}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1 font-mono text-[10.5px] tabular-nums">
        <div className="border border-slate-200 bg-slate-50 px-2 py-0.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="font-sans text-[9px] text-slate-500">{t('subtools.chem.v15.metricFormula')}</div>
          <div data-testid="crystal-formula-readout" className="truncate font-semibold text-slate-900 dark:text-cyan-300">
            {crystal.formula}
          </div>
        </div>
        <div className="border border-slate-200 bg-slate-50 px-2 py-0.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="font-sans text-[9px] text-slate-500">{t('subtools.chem.v18.spaceGroupLabel')}</div>
          <div data-testid="crystal-sg-readout" className="truncate font-semibold text-slate-900 dark:text-slate-100">
            {crystal.spaceGroup}
            {crystal.spaceGroupNumber ? ` (#${crystal.spaceGroupNumber})` : ''}
          </div>
        </div>

        <div className="col-span-2 grid grid-cols-3 gap-x-1 gap-y-0.5 border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-950">
          <div>
            <span className="text-rose-600 dark:text-rose-400">a</span>={crystal.a.toFixed(4)}
          </div>
          <div>
            <span className="text-emerald-600 dark:text-emerald-400">b</span>={crystal.b.toFixed(4)}
          </div>
          <div>
            <span className="text-blue-600 dark:text-blue-400">c</span>={crystal.c.toFixed(4)}
          </div>
          <div className="text-slate-600 dark:text-slate-400">α={crystal.alpha.toFixed(1)}°</div>
          <div className="text-slate-600 dark:text-slate-400">β={crystal.beta.toFixed(1)}°</div>
          <div className="text-slate-600 dark:text-slate-400">γ={crystal.gamma.toFixed(1)}°</div>
        </div>

        <div className="border border-slate-200 bg-slate-50 px-2 py-0.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="font-sans text-[9px] text-slate-500">{t('subtools.chem.v18.volumeLabel')}</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {geometry ? `${geometry.unitCellVolumeA3.toFixed(2)} Å³` : '—'}
          </div>
        </div>
        <div className="border border-slate-200 bg-slate-50 px-2 py-0.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="font-sans text-[9px] text-slate-500">{t('subtools.chem.v18.densityLabel')}</div>
          <div data-testid="crystal-density-readout" className="font-semibold text-slate-900 dark:text-slate-100">
            {geometry ? `${geometry.theoreticalDensityGcm3.toFixed(3)} g/cm³` : '—'}
          </div>
        </div>

        {typeof crystal.bandGapEv === 'number' && (
          <div className="border border-slate-200 bg-slate-50 px-2 py-0.5 dark:border-slate-800 dark:bg-slate-950">
            <div className="font-sans text-[9px] text-slate-500">{t('subtools.chem.v18.bandGapLabel')}</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{crystal.bandGapEv.toFixed(2)} eV</div>
          </div>
        )}
        {typeof crystal.formationEnergyEv === 'number' && (
          <div className="border border-slate-200 bg-slate-50 px-2 py-0.5 dark:border-slate-800 dark:bg-slate-950">
            <div className="font-sans text-[9px] text-slate-500">{t('subtools.chem.v18.formationEnergyLabel')}</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {crystal.formationEnergyEv.toFixed(2)} eV/at
            </div>
          </div>
        )}
      </div>

      {/* Asymmetric / Site Occupancy Table */}
      <div className="min-h-[82px] flex-1 overflow-auto border border-slate-200 bg-slate-50/70 px-1.5 py-1 dark:border-slate-800 dark:bg-slate-950">
        <div className="mb-0.5 flex items-center justify-between font-sans text-[10px] font-semibold text-slate-600 dark:text-slate-400">
          <span>Wyckoff / Sites ({crystal.sites.length})</span>
          <span>Occ.</span>
        </div>
        <div className="space-y-0.5 font-mono text-[10px] tabular-nums">
          {crystal.sites.slice(0, 24).map((s, idx) => (
            <div
              key={`${s.label}-${idx}`}
              className="flex items-center justify-between gap-1 border-b border-slate-200/60 py-0.5 last:border-b-0 dark:border-slate-800/70"
            >
              <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                {s.label} ({s.element}
                {s.dopants && s.dopants.length > 0
                  ? `/${s.dopants.map((d) => d.element).join('/')}`
                  : ''}
                )
              </span>
              <span className="shrink-0 text-slate-500 dark:text-slate-400">
                {s.dopants && s.dopants.length > 0
                  ? `${(s.occupancy * 100).toFixed(1)}% / ${s.dopants
                      .map((d) => `${(d.fraction * 100).toFixed(1)}%`)
                      .join(' / ')}`
                  : s.occupancy.toFixed(2)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
};

// ============================================================================
// 2. Theoretical Powder XRD Panel (Tab 3)
// ============================================================================

export const CrystalXrdPanel: React.FC<{
  crystal: CrystalStructure;
  xrd: XrdSimulationResult;
  wavelengthPreset: XrdWavelengthPresetId;
  wavelengthAngstrom: number;
  fwhmDeg: number;
  onChangeWavelengthPreset: (id: XrdWavelengthPresetId, lambda: number) => void;
  onChangeCustomLambda: (lambda: number) => void;
  onChangeFwhm: (fwhm: number) => void;
  onSendToGraphStudio?: () => void;
}> = ({
  crystal,
  xrd,
  wavelengthPreset,
  wavelengthAngstrom,
  fwhmDeg,
  onChangeWavelengthPreset,
  onChangeCustomLambda,
  onChangeFwhm,
  onSendToGraphStudio,
}) => {
  const { t } = useI18n();

  const svgWidth = 640;
  const svgHeight = 185;
  const padL = 42;
  const padR = 14;
  const padT = 22;
  const padB = 28;
  const plotW = svgWidth - padL - padR;
  const plotH = svgHeight - padT - padB;

  const mapX = (tt: number) =>
    padL + ((tt - xrd.twoThetaMin) / Math.max(1, xrd.twoThetaMax - xrd.twoThetaMin)) * plotW;
  const mapY = (inten: number) => padT + plotH - (Math.max(0, Math.min(100, inten)) / 100) * plotH;

  const polylinePoints = useMemo(() => {
    const pts: string[] = [];
    const stride = Math.max(1, Math.floor(xrd.twoTheta.length / 450));
    for (let i = 0; i < xrd.twoTheta.length; i += stride) {
      pts.push(`${mapX(xrd.twoTheta[i]).toFixed(1)},${mapY(xrd.intensity[i]).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [xrd]);

  // Select up to 8 non-overlapping top peaks to annotate with (hkl)
  const annotatedPeaks = useMemo(() => {
    const sorted = [...xrd.peaks].sort((a, b) => b.relativeIntensity - a.relativeIntensity);
    const chosen: typeof sorted = [];
    for (const pk of sorted) {
      if (chosen.length >= 8) break;
      if (chosen.every((c) => Math.abs(c.twoThetaDeg - pk.twoThetaDeg) >= 3.2)) {
        chosen.push(pk);
      }
    }
    return chosen.sort((a, b) => a.twoThetaDeg - b.twoThetaDeg);
  }, [xrd.peaks]);

  const xTicks = [10, 20, 30, 40, 50, 60, 70, 80].filter(
    (v) => v >= xrd.twoThetaMin && v <= xrd.twoThetaMax
  );

  return (
    <div data-testid="chem-panel-xrd" className="space-y-2">
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="whitespace-nowrap text-[11.5px] font-semibold text-slate-900 dark:text-slate-100">
            {t('subtools.chem.v18.xrdTitle')} — <span className="font-mono text-blue-700 dark:text-cyan-300">{crystal.formula}</span>
          </span>
          <label className="flex items-center gap-1 text-[10.5px] text-slate-600 dark:text-slate-300">
            <span className="whitespace-nowrap">{t('subtools.chem.v18.xrdSourceLabel')}:</span>
            <select
              data-testid="chem-xrd-source-select"
              value={wavelengthPreset}
              onChange={(e) => {
                const id = e.target.value as XrdWavelengthPresetId;
                const found = XRD_WAVELENGTH_PRESETS.find((p) => p.id === id);
                if (found) onChangeWavelengthPreset(id, found.wavelengthAngstrom);
              }}
              className="border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10.5px] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {XRD_WAVELENGTH_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 font-mono text-[10.5px] text-slate-600 dark:text-slate-300">
            <span>λ:</span>
            <input
              type="number"
              step="0.0001"
              min="0.2"
              max="3.0"
              aria-label={t('subtools.chem.v18.xrdCustomLambdaLabel')}
              data-testid="chem-xrd-lambda-input"
              value={wavelengthAngstrom}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v >= 0.2 && v <= 3.0) onChangeCustomLambda(v);
              }}
              className="w-[66px] border border-slate-300 bg-white px-1 py-0.5 tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="flex items-center gap-1 font-mono text-[10.5px] text-slate-600 dark:text-slate-300">
            <span>FWHM:</span>
            <input
              type="number"
              step="0.05"
              min="0.05"
              max="1.5"
              aria-label={t('subtools.chem.v18.xrdFwhmLabel')}
              data-testid="chem-xrd-fwhm-input"
              value={fwhmDeg}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v >= 0.05 && v <= 1.5) onChangeFwhm(v);
              }}
              className="w-[52px] border border-slate-300 bg-white px-1 py-0.5 tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          {onSendToGraphStudio && (
            <button
              type="button"
              data-testid="chem-xrd-send-graph-btn"
              onClick={onSendToGraphStudio}
              className="whitespace-nowrap shrink-0 border border-blue-600 bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700 dark:border-cyan-500 dark:bg-cyan-600 dark:hover:bg-cyan-500"
            >
              ↗ {t('subtools.chem.v18.xrdSendGraphBtn')}
            </button>
          )}
          <button
            type="button"
            data-testid="chem-xrd-export-csv-btn"
            onClick={() => downloadCsv(`${crystal.formula}_theoretical_XRD.csv`, exportXrdToCsv(xrd, crystal.formula))}
            className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('subtools.chem.v18.xrdExportCsvBtn')}
          </button>
        </div>
      </div>

      {/* SVG Plot + Scrollable (hkl) Peak Table */}
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
        <div className="border border-slate-200 bg-white p-1.5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <svg
            data-testid="chem-xrd-svg"
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="h-[185px] w-full"
          >
            {/* Gridlines */}
            {[25, 50, 75, 100].map((v) => (
              <g key={v}>
                <line
                  x1={padL}
                  y1={mapY(v)}
                  x2={svgWidth - padR}
                  y2={mapY(v)}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  strokeDasharray="2 2"
                />
                <text
                  x={padL - 5}
                  y={mapY(v) + 3}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[9px]"
                >
                  {v}
                </text>
              </g>
            ))}

            {/* Axes */}
            <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#64748b" strokeWidth={1} />
            <line
              x1={padL}
              y1={padT + plotH}
              x2={svgWidth - padR}
              y2={padT + plotH}
              stroke="#64748b"
              strokeWidth={1}
            />

            {/* X Ticks */}
            {xTicks.map((tick) => (
              <g key={tick}>
                <line
                  x1={mapX(tick)}
                  y1={padT + plotH}
                  x2={mapX(tick)}
                  y2={padT + plotH + 4}
                  stroke="#64748b"
                />
                <text
                  x={mapX(tick)}
                  y={padT + plotH + 14}
                  textAnchor="middle"
                  className="fill-slate-600 font-mono text-[9.5px] dark:fill-slate-400"
                >
                  {tick}°
                </text>
              </g>
            ))}

            {/* Stick lines for reflections */}
            {xrd.peaks.map((pk, idx) => (
              <line
                key={`${pk.hklLabel}-${idx}`}
                x1={mapX(pk.twoThetaDeg)}
                y1={padT + plotH}
                x2={mapX(pk.twoThetaDeg)}
                y2={mapY(pk.relativeIntensity)}
                stroke="#94a3b8"
                strokeWidth={0.8}
                opacity={0.55}
              />
            ))}

            {/* Continuous Pseudo-Voigt XRD Profile */}
            <polyline
              fill="none"
              stroke="#2563eb"
              strokeWidth={1.6}
              points={polylinePoints}
            />

            {/* Top (hkl) Peak Labels */}
            {annotatedPeaks.map((pk, idx) => (
              <text
                key={`lbl-${pk.hklLabel}-${idx}`}
                x={mapX(pk.twoThetaDeg)}
                y={Math.max(11, mapY(pk.relativeIntensity) - 4)}
                textAnchor="middle"
                className="fill-slate-800 font-mono text-[8.5px] font-semibold dark:fill-cyan-300"
              >
                {pk.hklLabel.replace(/\s+/g, '')}
              </text>
            ))}

            {/* Axis Titles */}
            <text
              x={padL + plotW / 2}
              y={svgHeight - 2}
              textAnchor="middle"
              className="fill-slate-600 font-sans text-[9.5px] font-medium dark:fill-slate-400"
            >
              2θ (deg) · λ = {xrd.wavelengthAngstrom.toFixed(4)} Å
            </text>
          </svg>
        </div>

        {/* Peak Table */}
        <div className="max-h-[197px] overflow-auto border border-slate-200 bg-white lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <table
            data-testid="chem-xrd-peak-table"
            className="w-full border-collapse text-left font-mono text-[10.5px] tabular-nums"
          >
            <thead className="sticky top-0 bg-slate-100 text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <tr>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.xrdColHkl')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.xrdColTwoTheta')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.xrdColDSpacing')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.xrdColRelInt')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.xrdColMult')}
                </th>
              </tr>
            </thead>
            <tbody>
              {xrd.peaks.map((pk, idx) => (
                <tr
                  key={`${pk.hklLabel}-${pk.twoThetaDeg}-${idx}`}
                  data-testid={idx === 0 ? 'chem-xrd-peak-first' : undefined}
                  className={`border-b border-slate-100 dark:border-slate-800 ${
                    pk.relativeIntensity >= 99
                      ? 'bg-blue-50/70 font-semibold dark:bg-cyan-950/30'
                      : ''
                  }`}
                >
                  <td className="px-2 py-0.5 text-slate-900 dark:text-cyan-300">{pk.hklLabel}</td>
                  <td className="px-2 py-0.5">{pk.twoThetaDeg.toFixed(3)}</td>
                  <td className="px-2 py-0.5">{pk.dSpacingA.toFixed(4)}</td>
                  <td className="px-2 py-0.5">{pk.relativeIntensity.toFixed(1)}</td>
                  <td className="px-2 py-0.5 text-slate-500">{pk.multiplicity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. Cross-Domain Doping & Full-Unit Elemental Concentration Panel (Tab 4)
// ============================================================================

export const DopingConcentrationPanel: React.FC<{
  mode: DopingMode;
  onChangeMode: (m: DopingMode) => void;
  crystal: CrystalStructure;
  hostElements: string[];
  hostFormula: string;
  onChangeHostFormula: (f: string) => void;
  bulkDensity: number;
  onChangeBulkDensity: (d: number) => void;
  entries: DopingEntry[];
  onChangeEntries: (next: DopingEntry[]) => void;
  vegardsLaw: boolean;
  onChangeVegardsLaw: (v: boolean) => void;
  result: DopingCompositionResult;
  onApplyToCrystal: () => void;
  onResetCrystal: () => void;
  onSendToWorkbook?: () => void;
}> = ({
  mode,
  onChangeMode,
  crystal,
  hostElements,
  hostFormula,
  onChangeHostFormula,
  bulkDensity,
  onChangeBulkDensity,
  entries,
  onChangeEntries,
  vegardsLaw,
  onChangeVegardsLaw,
  result,
  onApplyToCrystal,
  onResetCrystal,
  onSendToWorkbook,
}) => {
  const { t } = useI18n();

  const handleUpdateEntry = (id: string, patch: Partial<DopingEntry>) => {
    onChangeEntries(entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const handleAddEntry = () => {
    const defaultHost = hostElements[0] ?? 'Mn';
    onChangeEntries([
      ...entries,
      {
        id: `dop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        species: mode === 'inorganic' ? 'Fe' : 'I2',
        hostElement: mode === 'inorganic' ? defaultHost : undefined,
        amount: mode === 'inorganic' ? 5 : 2,
        unit: mode === 'inorganic' ? 'at%' : 'wt%',
      },
    ]);
  };

  const handleRemoveEntry = (id: string) => {
    onChangeEntries(entries.filter((e) => e.id !== id));
  };

  const formatAtomsCm3 = (val: number) => {
    if (!Number.isFinite(val) || val <= 0) return '—';
    return val.toExponential(2);
  };

  return (
    <div data-testid="chem-panel-doping" className="space-y-2">
      {/* Header + Mode Switch + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {t('subtools.chem.v18.dopingTitle')}
          </span>
          <div className="flex items-center border border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              data-testid="chem-doping-mode-inorganic"
              onClick={() => onChangeMode('inorganic')}
              className={`whitespace-nowrap px-2 py-0.5 text-[11px] font-medium ${
                mode === 'inorganic'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300'
              }`}
            >
              {t('subtools.chem.v18.dopingModeInorganic')}
            </button>
            <button
              type="button"
              data-testid="chem-doping-mode-organic"
              onClick={() => onChangeMode('organic')}
              className={`whitespace-nowrap border-l border-slate-300 px-2 py-0.5 text-[11px] font-medium dark:border-slate-700 ${
                mode === 'organic'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300'
              }`}
            >
              {t('subtools.chem.v18.dopingModeOrganic')}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {mode === 'inorganic' && (
            <>
              <label className="flex cursor-pointer items-center gap-1 text-[11px] text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  data-testid="chem-doping-vegards-toggle"
                  checked={vegardsLaw}
                  onChange={(e) => onChangeVegardsLaw(e.target.checked)}
                  className="accent-blue-600"
                />
                <span className="whitespace-nowrap">{t('subtools.chem.v18.dopingVegardsLabel')}</span>
              </label>
              <button
                type="button"
                data-testid="chem-doping-apply-btn"
                onClick={onApplyToCrystal}
                className="whitespace-nowrap shrink-0 border border-emerald-600 bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                ✓ {t('subtools.chem.v18.dopingApplyCrystalBtn')}
              </button>
              <button
                type="button"
                data-testid="chem-doping-reset-btn"
                onClick={onResetCrystal}
                className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {t('subtools.chem.v18.dopingResetCrystalBtn')}
              </button>
            </>
          )}
          {onSendToWorkbook && (
            <button
              type="button"
              data-testid="chem-doping-send-sheet-btn"
              onClick={onSendToWorkbook}
              className="whitespace-nowrap shrink-0 border border-blue-600 bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700 dark:border-cyan-500 dark:bg-cyan-600"
            >
              ↗ {t('subtools.chem.v18.dopingSendWorkbookBtn')}
            </button>
          )}
          <button
            type="button"
            data-testid="chem-doping-export-csv-btn"
            onClick={() =>
              downloadCsv(
                `${result.stoichiometricFormula}_elemental_concentration.csv`,
                exportDopingToCsv(result)
              )
            }
            className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('subtools.chem.v18.dopingExportCsvBtn')}
          </button>
        </div>
      </div>

      {/* Main Split: Left Controls & KPI Summary | Right Full-Unit Concentration Table */}
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
        {/* Left Input Controls */}
        <div className="space-y-2 border border-slate-200 bg-slate-50/70 p-2 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900/70">
          {mode === 'organic' ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10.5px] text-slate-600 dark:text-slate-300">
                <div className="mb-0.5 font-medium">{t('subtools.chem.v18.dopingHostFormulaLabel')}</div>
                <input
                  type="text"
                  data-testid="chem-doping-host-formula"
                  value={hostFormula}
                  onChange={(e) => onChangeHostFormula(e.target.value)}
                  placeholder="C9H8O4"
                  className="w-full border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
              <label className="text-[10.5px] text-slate-600 dark:text-slate-300">
                <div className="mb-0.5 font-medium">{t('subtools.chem.v18.dopingBulkDensityLabel')}</div>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="25"
                  data-testid="chem-doping-bulk-density"
                  value={bulkDensity}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v > 0) onChangeBulkDensity(v);
                  }}
                  className="w-full border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
            </div>
          ) : (
            <div className="flex items-center justify-between border-b border-slate-200 pb-1 text-[10.5px] text-slate-600 dark:border-slate-800 dark:text-slate-300">
              <span>
                {t('subtools.chem.v18.dopingHostCrystalLabel')}: <strong className="font-mono text-slate-900 dark:text-cyan-300">{crystal.name}</strong> ({crystal.spaceGroup})
              </span>
            </div>
          )}

          {/* Dopant Rows */}
          <div className="space-y-1">
            {entries.map((entry, idx) => (
              <div key={entry.id} className="flex items-center gap-1">
                {mode === 'inorganic' && (
                  <select
                    data-testid={`chem-doping-host-${idx}`}
                    value={entry.hostElement || hostElements[0] || 'Mn'}
                    onChange={(e) => handleUpdateEntry(entry.id, { hostElement: e.target.value })}
                    className="w-20 border border-slate-300 bg-white px-1 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  >
                    {hostElements.map((el) => (
                      <option key={el} value={el}>
                        {el} {t('subtools.chem.v18.dopingSiteSuffix')}
                      </option>
                    ))}
                    <option value="INTERSTITIAL">Interst.</option>
                  </select>
                )}
                <input
                  type="text"
                  data-testid={`chem-doping-species-${idx}`}
                  value={entry.species}
                  onChange={(e) => handleUpdateEntry(entry.id, { species: e.target.value })}
                  placeholder={mode === 'inorganic' ? 'Fe' : 'I2 / LiTFSI'}
                  className="min-w-0 flex-1 border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="1000000"
                  data-testid={`chem-doping-amount-${idx}`}
                  value={entry.amount}
                  onChange={(e) =>
                    handleUpdateEntry(entry.id, { amount: Math.max(0, parseFloat(e.target.value) || 0) })
                  }
                  className="w-16 border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  data-testid={`chem-doping-unit-${idx}`}
                  value={entry.unit}
                  onChange={(e) => handleUpdateEntry(entry.id, { unit: e.target.value as DopingInputUnit })}
                  className="w-20 border border-slate-300 bg-white px-1 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="at%">at.%</option>
                  <option value="mol%">mol%</option>
                  <option value="wt%">wt.%</option>
                  <option value="ppm_wt">ppm (wt)</option>
                </select>
                <button
                  type="button"
                  aria-label="Remove dopant"
                  onClick={() => handleRemoveEntry(entry.id)}
                  className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-900 dark:text-rose-400"
                >
                  ×
                </button>
              </div>
            ))}
            <button
              type="button"
              data-testid="chem-doping-add-btn"
              onClick={handleAddEntry}
              className="border border-dashed border-slate-400 bg-white px-2 py-0.5 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-300"
            >
              {t('subtools.chem.v18.dopingAddBtn')}
            </button>
          </div>

          {/* Summary Readout Strip */}
          <div className="grid grid-cols-3 gap-1 border-t border-slate-200 pt-1.5 font-mono text-[10px] tabular-nums dark:border-slate-800">
            <div>
              <div className="font-sans text-[9.5px] text-slate-500">{t('subtools.chem.v18.dopingStoichLabel')}</div>
              <div data-testid="chem-doping-formula" className="truncate font-semibold text-slate-900 dark:text-cyan-300">
                {result.stoichiometricFormula}
              </div>
            </div>
            <div>
              <div className="font-sans text-[9.5px] text-slate-500">{t('subtools.chem.v18.dopingDensityShiftLabel')}</div>
              <div data-testid="chem-doping-density" className="font-semibold text-slate-800 dark:text-slate-200">
                {result.baseDensityGcm3.toFixed(3)} → {result.dopedDensityGcm3.toFixed(3)}
              </div>
            </div>
            <div>
              <div className="font-sans text-[9.5px] text-slate-500">{t('subtools.chem.v18.dopingLatticeShiftLabel')}</div>
              <div data-testid="chem-doping-lattice-shift" className="font-semibold text-indigo-700 dark:text-indigo-300">
                {result.latticeShiftPercent >= 0 ? '+' : ''}
                {result.latticeShiftPercent.toFixed(3)}%
              </div>
            </div>
          </div>
        </div>

        {/* Right Full-Unit Elemental Concentration Table */}
        <div className="max-h-[195px] overflow-auto border border-slate-200 bg-white lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <table
            data-testid="chem-doping-table"
            className="w-full border-collapse text-left font-mono text-[10.5px] tabular-nums"
          >
            <thead className="sticky top-0 bg-slate-100 text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <tr>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.dopingColElement')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.dopingColAtPct')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.dopingColWtPct')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.dopingColPpm')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.dopingColPpb')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.dopingColAtPpm')}
                </th>
                <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-700">
                  {t('subtools.chem.v18.dopingColAtomsCm3')}
                </th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row) => (
                <tr
                  key={row.element}
                  data-testid={`chem-doping-row-${row.element}`}
                  className={`border-b border-slate-100 dark:border-slate-800 ${
                    row.isDopant
                      ? 'bg-amber-50/70 font-semibold text-amber-950 dark:bg-amber-950/30 dark:text-amber-200'
                      : 'text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <td className="px-2 py-0.5 font-bold">
                    {row.element}
                    {row.isDopant ? ' *' : ''}
                  </td>
                  <td className="px-2 py-0.5">{row.atPercent.toFixed(3)}</td>
                  <td className="px-2 py-0.5">{row.wtPercent.toFixed(3)}</td>
                  <td className="px-2 py-0.5">{row.ppmWt.toFixed(1)}</td>
                  <td className="px-2 py-0.5">{row.ppbWt.toLocaleString()}</td>
                  <td className="px-2 py-0.5">{row.atPpm.toFixed(1)}</td>
                  <td className="px-2 py-0.5">{formatAtomsCm3(row.atomsPerCm3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
