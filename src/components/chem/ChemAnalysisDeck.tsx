// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useMemo } from 'react';
import type { ChemAnalysisResult } from '../../engines/chemDrawEngine';
import type {
  BilingualIupacResult,
  ChemPropertiesResult,
  ChemSpectraBundle,
  ChemValidationResult,
  SpectrumKind,
} from '../../engines/chemSpectraAndIupacEngine';
import {
  computeCrystalLatticeVibrations,
  type CrystalGeometryResult,
  type CrystalStructure,
  type DopingCompositionResult,
  type DopingEntry,
  type DopingMode,
  type XrdSimulationResult,
  type XrdWavelengthPresetId,
} from '../../engines/crystalCifEngine';
import { useI18n } from '../../i18n/I18nContext';
import type { TranslationKey } from '../../i18n/i18nEngine';
import { ChemSpectrumSvgPlot } from '../ChemSpectrumSvgPlot';
import { CrystalXrdPanel, DopingConcentrationPanel } from '../CrystalXrdAndDopingPanels';

export type ChemWorkbenchTab =
  | 'properties'
  | 'spectra'
  | 'crystal_props'
  | 'xrd'
  | 'doping'
  | 'lattice_vib'
  | 'iupac';

export interface LookupGhsOverride {
  codes: string[];
  inChIKey?: string;
  formula?: string;
  mw?: number;
  sourceTag?: string;
}

export interface ChemAnalysisDeckProps {
  viewMode: '2d' | '2d-3d' | 'crystal';
  isDarkStyle: boolean;
  workbenchExpanded: boolean;
  onToggleExpanded: () => void;
  workbenchTab: ChemWorkbenchTab;
  onSelectTab: (tab: ChemWorkbenchTab) => void;

  // Organic analysis & DB lookup state
  analysis: ChemAnalysisResult;
  validation: ChemValidationResult;
  activeProps: ChemPropertiesResult;
  propsLoading: boolean;
  lookupQuery: string;
  onChangeLookupQuery: (val: string) => void;
  lookupLoading: boolean;
  lookupGhsOverride: LookupGhsOverride | null;
  onSciDataLookup: () => void;
  onRequeryDb: () => void;

  // Organic spectra & IUPAC
  activeSpectra: ChemSpectraBundle;
  activeSpectrumKind: SpectrumKind;
  onChangeSpectrumKind: (kind: SpectrumKind) => void;
  onSendSpectrumToGraph?: () => void;
  activeIupac: BilingualIupacResult;
  onTestInvalidC5: () => void;
  onCopyText: (text: string) => void;

  // Inorganic crystal, XRD & lattice vibrations
  crystal: CrystalStructure;
  baseCrystal: CrystalStructure;
  crystalGeometry: CrystalGeometryResult | null;
  crystalSourceTier: 'private_api' | 'materials_project' | 'cod' | 'reference' | 'cif';
  crystalSourceLabel: string;
  crystalHostElements: string[];
  onCrystalRequery: () => void;
  xrdSimulation: XrdSimulationResult;
  xrdPresetId: XrdWavelengthPresetId;
  xrdLambda: number;
  xrdFwhm: number;
  onChangeXrdWavelengthPreset: (id: XrdWavelengthPresetId, lambda: number) => void;
  onChangeXrdCustomLambda: (lambda: number) => void;
  onChangeXrdFwhm: (fwhm: number) => void;
  onSendXrdToGraph?: () => void;

  // Cross-domain doping
  dopingMode: DopingMode;
  onChangeDopingMode: (mode: DopingMode) => void;
  dopingHostFormula: string;
  onChangeDopingHostFormula: (formula: string) => void;
  dopingBulkDensity: number;
  onChangeDopingBulkDensity: (density: number) => void;
  dopingEntries: DopingEntry[];
  onChangeDopingEntries: (entries: DopingEntry[]) => void;
  vegardsLaw: boolean;
  onChangeVegardsLaw: (v: boolean) => void;
  dopingResult: DopingCompositionResult;
  onApplyDopingToCrystal: () => void;
  onResetDopingCrystal: () => void;
  onSendDopingToWorkbook?: () => void;
}

const ORGANIC_TABS: ReadonlyArray<{ id: ChemWorkbenchTab; labelKey: TranslationKey }> = [
  { id: 'properties', labelKey: 'subtools.chem.v15.tabProperties' },
  { id: 'spectra', labelKey: 'subtools.chem.v15.tabSpectra' },
  { id: 'doping', labelKey: 'subtools.chem.v18.tabDoping' },
  { id: 'iupac', labelKey: 'subtools.chem.v15.tabIupac' },
];

const INORGANIC_TABS: ReadonlyArray<{ id: ChemWorkbenchTab; labelKey: TranslationKey }> = [
  { id: 'crystal_props', labelKey: 'subtools.chem.v191.tabCrystalProps' },
  { id: 'xrd', labelKey: 'subtools.chem.v18.tabXrd' },
  { id: 'doping', labelKey: 'subtools.chem.v18.tabDoping' },
  { id: 'lattice_vib', labelKey: 'subtools.chem.v191.tabLatticeVib' },
];

export const ChemAnalysisDeck: React.FC<ChemAnalysisDeckProps> = React.memo((props) => {
  const {
    viewMode,
    isDarkStyle,
    workbenchExpanded,
    onToggleExpanded,
    workbenchTab,
    onSelectTab,
    analysis,
    validation,
    activeProps,
    propsLoading,
    lookupQuery,
    onChangeLookupQuery,
    lookupLoading,
    lookupGhsOverride,
    onSciDataLookup,
    onRequeryDb,
    activeSpectra,
    activeSpectrumKind,
    onChangeSpectrumKind,
    onSendSpectrumToGraph,
    activeIupac,
    onTestInvalidC5,
    onCopyText,
    crystal,
    baseCrystal,
    crystalGeometry,
    crystalSourceTier,
    crystalSourceLabel,
    crystalHostElements,
    onCrystalRequery,
    xrdSimulation,
    xrdPresetId,
    xrdLambda,
    xrdFwhm,
    onChangeXrdWavelengthPreset,
    onChangeXrdCustomLambda,
    onChangeXrdFwhm,
    onSendXrdToGraph,
    dopingMode,
    onChangeDopingMode,
    dopingHostFormula,
    onChangeDopingHostFormula,
    dopingBulkDensity,
    onChangeDopingBulkDensity,
    dopingEntries,
    onChangeDopingEntries,
    vegardsLaw,
    onChangeVegardsLaw,
    dopingResult,
    onApplyDopingToCrystal,
    onResetDopingCrystal,
    onSendDopingToWorkbook,
  } = props;

  const { t, locale } = useI18n();
  const isCrystal = viewMode === 'crystal';
  const visibleTabs = isCrystal ? INORGANIC_TABS : ORGANIC_TABS;

  // Enforce strict context alignment so organic panels can NEVER leak in crystal mode (and vice versa)
  const effectiveTab: ChemWorkbenchTab = useMemo(() => {
    if (visibleTabs.some((tb) => tb.id === workbenchTab)) return workbenchTab;
    return isCrystal ? 'xrd' : 'properties';
  }, [visibleTabs, workbenchTab, isCrystal]);

  const latticeVibReport = useMemo(
    () => (isCrystal ? computeCrystalLatticeVibrations(crystal) : null),
    [isCrystal, crystal]
  );

  return (
    <>
      {/* 1. Single-Line Live Scientific Analysis Summary Strip */}
      <div
        data-testid="chem-analysis-bar"
        className="flex flex-nowrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[10.5px] text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
      >
        <div className="flex min-w-0 flex-1 items-center gap-x-2 overflow-hidden whitespace-nowrap">
          {isCrystal ? (
            <>
              <span className="shrink-0">
                {t('subtools.chem.analysisFormula')}:{' '}
                <strong data-testid="chem-formula-value" className="text-slate-900 dark:text-cyan-300">
                  {crystal.formula}
                </strong>
              </span>
              <span aria-hidden="true" className="shrink-0 text-slate-300 dark:text-slate-700">·</span>
              <span className="shrink-0">
                {t('subtools.chem.v18.spaceGroupLabel')}:{' '}
                <strong className="text-slate-900 dark:text-slate-100">{crystal.spaceGroup}</strong>
              </span>
              <span aria-hidden="true" className="shrink-0 text-slate-300 dark:text-slate-700">·</span>
              <span className="shrink-0 tabular-nums">
                a={crystal.a.toFixed(4)} Å, b={crystal.b.toFixed(4)} Å, c={crystal.c.toFixed(4)} Å
              </span>
              <span aria-hidden="true" className="shrink-0 text-slate-300 dark:text-slate-700">·</span>
              <span className="shrink-0 tabular-nums">
                V={crystalGeometry ? `${crystalGeometry.unitCellVolumeA3.toFixed(2)} Å³` : '—'}
              </span>
              <span aria-hidden="true" className="shrink-0 text-slate-300 dark:text-slate-700">·</span>
              <span className="shrink-0 tabular-nums text-slate-600 dark:text-slate-400">
                ρ={crystalGeometry ? `${crystalGeometry.theoreticalDensityGcm3.toFixed(3)} g/cm³ (${crystalGeometry.unitCellAtomsCount} atoms/cell)` : '—'}
              </span>
            </>
          ) : (
            <>
              <span className="shrink-0">
                {t('subtools.chem.analysisFormula')}:{' '}
                <strong data-testid="chem-formula-value" className="text-slate-900 dark:text-cyan-300">
                  {analysis.unicodeFormula}
                </strong>
              </span>
              <span aria-hidden="true" className="shrink-0 text-slate-300 dark:text-slate-700">·</span>
              <span className="shrink-0">
                {t('subtools.chem.analysisMw')}:{' '}
                <strong data-testid="chem-mw-value" className="tabular-nums text-slate-900 dark:text-slate-100">
                  {analysis.molecularWeight.toFixed(2)}
                </strong>{' '}
                g/mol
              </span>
              <span aria-hidden="true" className="shrink-0 text-slate-300 dark:text-slate-700">·</span>
              <span className="shrink-0">
                {t('subtools.chem.analysisExactMass')}:{' '}
                <strong data-testid="chem-exact-mass-value" className="tabular-nums text-slate-900 dark:text-slate-100">
                  {analysis.exactMass.toFixed(4)}
                </strong>
              </span>
              {analysis.mzPeaks[0] && (
                <>
                  <span aria-hidden="true" className="shrink-0 text-slate-300 dark:text-slate-700">·</span>
                  <span className="shrink-0 tabular-nums">
                    {t('subtools.chem.analysisMz')}: {analysis.mzPeaks[0].mz.toFixed(2)} (100%)
                  </span>
                </>
              )}
              <span aria-hidden="true" className="shrink-0 text-slate-300 dark:text-slate-700">·</span>
              <span
                data-testid="chem-ea-value"
                title={analysis.elementalAnalysisText}
                className="min-w-0 truncate tabular-nums text-slate-600 dark:text-slate-400"
              >
                {t('subtools.chem.analysisEa')}: {analysis.elementalAnalysisText}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isCrystal && !validation.valid && (
            <span
              data-testid="chem-valence-warning"
              className="font-semibold text-rose-600 dark:text-rose-400"
            >
              ⚠ {t('subtools.chem.valenceWarning', { count: Math.max(1, validation.issues.length) })}
            </span>
          )}
          <button
            type="button"
            data-testid="chem-toggle-workbench-btn"
            onClick={onToggleExpanded}
            className="border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-sans font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {t('subtools.chem.v15.toggleWorkbench')} {workbenchExpanded ? '▾' : '▴'}
          </button>
        </div>
      </div>

      {/* 2. Collapsible Context-Aware Scientific Analysis Deck */}
      {workbenchExpanded && (
        <div
          data-testid="chem-intel-workbench"
          data-context={isCrystal ? 'inorganic' : 'organic'}
          className="border-t border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
        >
          {/* Context-Aware Tab Header Bar */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5 dark:border-slate-800">
            <div
              role="tablist"
              aria-label={t('subtools.chem.v15.toggleWorkbench')}
              className="flex flex-wrap items-center border border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
            >
              {visibleTabs.map((tab, idx) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={effectiveTab === tab.id}
                  data-testid={`chem-tab-${tab.id}`}
                  onClick={() => onSelectTab(tab.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    idx > 0 ? 'border-l border-slate-300 dark:border-slate-700' : ''
                  } ${
                    effectiveTab === tab.id
                      ? 'bg-slate-900 text-white dark:bg-cyan-600'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {t(tab.labelKey)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {!isCrystal && propsLoading && (
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  {t('subtools.chem.v15.propsRefreshing')}
                </span>
              )}
              <button
                type="button"
                data-testid="chem-requery-db-btn"
                onClick={isCrystal ? onCrystalRequery : onRequeryDb}
                className="border border-slate-300 bg-white px-2 py-0.5 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                ↻ {t('subtools.chem.v15.recheckBtn')}
              </button>
            </div>
          </div>

          {/* ================================================================
              ORGANIC MODE PANELS (2D / 2D+3D)
             ================================================================ */}

          {!isCrystal && effectiveTab === 'properties' && (
            <div data-testid="chem-panel-properties" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {t('subtools.chem.v15.propsHeading')}
                  </span>
                  <span
                    data-testid="chem-props-source-badge"
                    data-tier={activeProps.sourceTier}
                    className={`border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      activeProps.sourceTier === 'private_api'
                        ? 'border-violet-400 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                        : activeProps.sourceTier === 'pubchem'
                        ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    [
                    {activeProps.sourceTier === 'private_api'
                      ? t('subtools.chem.v15.tierPrivateApi')
                      : activeProps.sourceTier === 'pubchem'
                      ? t('subtools.chem.v15.tierPubChem')
                      : t('subtools.chem.v15.tierTheoretical')}
                    ]
                  </span>
                  {activeProps.cid ? (
                    <span className="font-mono text-[10px] text-slate-500">CID {activeProps.cid}</span>
                  ) : null}
                </div>

                {/* Live PubChem / SciData Quick Lookup (no hardcoded default query) */}
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    data-testid="chem-scidata-query-input"
                    value={lookupQuery}
                    onChange={(e) => onChangeLookupQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onSciDataLookup();
                    }}
                    placeholder={t('subtools.chem.v191.scidataEmptyPlaceholder')}
                    className="w-56 border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    data-testid="chem-scidata-lookup-btn"
                    onClick={onSciDataLookup}
                    disabled={lookupLoading}
                    className="bg-blue-600 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {lookupLoading ? '…' : t('subtools.chem.lookupBtn')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] @[620px]:grid-cols-4 @[960px]:grid-cols-6">
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricFormula')}</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {lookupGhsOverride?.formula ?? activeProps.unicodeFormula}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricMw')}</div>
                  <div data-testid="chem-lookup-mw" className="font-semibold tabular-nums text-slate-900 dark:text-cyan-300">
                    {(lookupGhsOverride?.mw ?? activeProps.molecularWeight).toFixed(2)} g/mol
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricExactMass')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {activeProps.exactMass.toFixed(4)} Da
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricLogP')}</div>
                  <div data-testid="chem-prop-logp" className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {activeProps.xlogp3.toFixed(2)}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricTpsa')}</div>
                  <div data-testid="chem-prop-tpsa" className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {activeProps.tpsa.toFixed(1)} Å²
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricDbe')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {activeProps.dbe.toFixed(1)}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricHbdHba')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {activeProps.hbd} / {activeProps.hba}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricRotBonds')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {activeProps.rotatableBonds}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricLipinski')}</div>
                  <div
                    className={`font-semibold ${
                      activeProps.lipinskiPass
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {activeProps.lipinskiPass
                      ? t('subtools.chem.v15.lipinskiPass')
                      : t('subtools.chem.v15.lipinskiFail', { count: activeProps.lipinskiViolations })}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricMp')}</div>
                  <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={activeProps.meltingPoint ?? ''}>
                    {activeProps.meltingPoint || t('subtools.chem.v15.notAvailable')}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricBp')}</div>
                  <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={activeProps.boilingPoint ?? ''}>
                    {activeProps.boilingPoint || t('subtools.chem.v15.notAvailable')}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v15.metricPka')}</div>
                  <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={activeProps.pKa ?? ''}>
                    {activeProps.pKa || t('subtools.chem.v15.notAvailable')}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1 font-mono text-[10.5px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <span className="truncate">
                  {t('subtools.chem.v15.metricInchiKey')}:{' '}
                  <strong data-testid="chem-inchikey-readout" className="text-slate-800 dark:text-slate-200">
                    {lookupGhsOverride?.inChIKey ?? activeProps.inChIKey ?? t('subtools.chem.v15.notAvailable')}
                  </strong>
                </span>
                <span>
                  {t('subtools.chem.v15.metricGhs')}:{' '}
                  <strong data-testid="chem-ghs-readout" className="text-amber-700 dark:text-amber-400">
                    {(lookupGhsOverride?.codes ?? activeProps.ghsCodes).join(', ') || 'None'}
                  </strong>
                </span>
              </div>
            </div>
          )}

          {!isCrystal && effectiveTab === 'spectra' && (() => {
            const spec = activeSpectra[activeSpectrumKind];
            return (
              <div data-testid="chem-panel-spectra" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'h_nmr', labelKey: 'subtools.chem.v15.spectraTabHNmr' },
                        { id: 'c_nmr', labelKey: 'subtools.chem.v15.spectraTabCNmr' },
                        { id: 'ms', labelKey: 'subtools.chem.v15.spectraTabMs' },
                        { id: 'ir', labelKey: 'subtools.chem.v15.spectraTabIr' },
                        { id: 'raman', labelKey: 'subtools.chem.v15.spectraTabRaman' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        data-testid={`chem-spec-kind-${s.id}`}
                        onClick={() => onChangeSpectrumKind(s.id)}
                        className={`border px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                          activeSpectrumKind === s.id
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {t(s.labelKey)}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      data-testid="chem-spectrum-tier-badge"
                      data-tier={spec.tier}
                      className={`border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        spec.tier === 'database'
                          ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : spec.tier === 'reference'
                          ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'border-cyan-400 bg-cyan-50 text-cyan-800 dark:border-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300'
                      }`}
                    >
                      [
                      {spec.tier === 'database'
                        ? t('subtools.chem.v15.tierDatabase')
                        : spec.tier === 'reference'
                        ? t('subtools.chem.v15.tierReference')
                        : t('subtools.chem.v15.tierTheoretical')}
                      ]
                    </span>
                    {onSendSpectrumToGraph && (
                      <button
                        type="button"
                        data-testid="chem-send-spectrum-graph-btn"
                        onClick={onSendSpectrumToGraph}
                        className="border border-blue-600 bg-blue-600 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-blue-700 whitespace-nowrap"
                      >
                        ↗ {t('subtools.chem.v15.sendToGraphBtn')}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 @[760px]:grid-cols-12">
                  <div className="@[760px]:col-span-7">
                    <ChemSpectrumSvgPlot spectrum={spec} isDarkStyle={isDarkStyle} />
                    <div
                      data-testid="chem-spectrum-citation"
                      className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400"
                    >
                      {spec.referenceCitation}
                    </div>
                  </div>
                  <div className="max-h-[212px] overflow-auto border border-slate-200 dark:border-slate-800 @[760px]:col-span-5">
                    <table className="w-full border-collapse text-left font-mono text-[10.5px]">
                      <thead className="sticky top-0 bg-slate-100 text-[9.5px] font-sans text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                        <tr>
                          <th className="border-b border-slate-200 px-1.5 py-1 dark:border-slate-800">
                            {t('subtools.chem.v15.colPosition')}
                          </th>
                          <th className="border-b border-slate-200 px-1.5 py-1 dark:border-slate-800">
                            {t('subtools.chem.v15.colMultStrength')}
                          </th>
                          <th className="border-b border-slate-200 px-1.5 py-1 dark:border-slate-800">
                            {t('subtools.chem.v15.colAssignment')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {spec.peaks.map((pk, idx) => (
                          <tr
                            key={`${spec.kind}-${idx}`}
                            className="border-b border-slate-100 last:border-b-0 dark:border-slate-800/70"
                          >
                            <td className="px-1.5 py-1 font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {pk.rangeText ?? pk.position.toFixed(spec.kind === 'ms' ? 1 : 2)}
                            </td>
                            <td className="px-1.5 py-1 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {pk.multiplicityOrStrength}
                              {pk.integration ? ` (${pk.integration}H)` : ''}
                            </td>
                            <td className="px-1.5 py-1 font-sans text-slate-700 dark:text-slate-300">
                              {pk.assignment}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}

          {!isCrystal && effectiveTab === 'iupac' && (
            <div data-testid="chem-panel-iupac" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    data-testid="chem-validation-status"
                    data-valid={validation.valid ? 'true' : 'false'}
                    className={`border px-2 py-0.5 text-[11px] font-semibold ${
                      validation.valid
                        ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-rose-500 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    }`}
                  >
                    {validation.valid
                      ? `✓ ${t('subtools.chem.v15.iupacValidTitle')}`
                      : `✕ ${t('subtools.chem.v15.iupacInvalidTitle')}`}
                  </span>
                  <span
                    data-testid="chem-iupac-source"
                    data-source={activeIupac.source}
                    className="font-mono text-[10px] text-slate-500 dark:text-slate-400"
                  >
                    {t('subtools.chem.v15.iupacSourceLabel')}:{' '}
                    <strong>
                      {activeIupac.source === 'private_api'
                        ? t('subtools.chem.v15.iupacSourcePrivate')
                        : activeIupac.source === 'pubchem'
                        ? t('subtools.chem.v15.iupacSourcePubchem')
                        : activeIupac.source === 'cactus'
                        ? t('subtools.chem.v15.iupacSourceCactus')
                        : activeIupac.source === 'local_systematic'
                        ? t('subtools.chem.v15.iupacSourceLocal')
                        : t('subtools.chem.v15.iupacSourceRejected')}
                    </strong>
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="chem-test-invalid-c5-btn"
                  onClick={onTestInvalidC5}
                  className="border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-700 hover:bg-rose-100 whitespace-nowrap dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  ⚠ {t('subtools.chem.v15.verifyInvalidBtn')}
                </button>
              </div>

              {!validation.valid ? (
                <div
                  data-testid="chem-validation-issues"
                  className="border border-rose-400 bg-rose-50 p-2.5 text-[11px] text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
                >
                  <p className="font-semibold">{t('subtools.chem.v15.iupacInvalidBanner')}</p>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 font-mono text-[10.5px]">
                    {validation.issues.map((issue, idx) => (
                      <li key={`${issue.code}-${idx}`}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 @[640px]:grid-cols-2">
                  <div className="border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-900/60">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-medium text-slate-500">
                        {t('subtools.chem.v15.iupacCanonicalLabel')}
                      </span>
                      <button
                        type="button"
                        onClick={() => activeIupac.canonicalEnglish && onCopyText(activeIupac.canonicalEnglish)}
                        className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {t('subtools.chem.v15.copyBtn')}
                      </button>
                    </div>
                    <div
                      data-testid="chem-iupac-en"
                      className="mt-1 break-all font-mono text-xs font-semibold text-slate-900 dark:text-slate-100"
                    >
                      {activeIupac.canonicalEnglish}
                    </div>
                  </div>

                  <div className="border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-900/60">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-medium text-slate-500">
                        {t('subtools.chem.v15.iupacLocalizedLabel', { locale })}
                      </span>
                      <button
                        type="button"
                        onClick={() => activeIupac.localizedName && onCopyText(activeIupac.localizedName)}
                        className="border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {t('subtools.chem.v15.copyBtn')}
                      </button>
                    </div>
                    <div
                      data-testid="chem-iupac-local"
                      className="mt-1 break-all text-xs font-semibold text-blue-800 dark:text-cyan-300"
                    >
                      {activeIupac.localizedName}
                    </div>
                  </div>

                  <div className="border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400 @[640px]:col-span-2">
                    {t('subtools.chem.v15.iupacSmilesLabel')}:{' '}
                    <span className="text-slate-900 dark:text-slate-200">{activeIupac.smiles}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              INORGANIC CRYSTAL / CIF MODE PANELS
             ================================================================ */}

          {isCrystal && effectiveTab === 'crystal_props' && (
            <div data-testid="chem-panel-crystal-props" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {t('subtools.chem.v191.crystalPropsHeading')}
                  </span>
                  <span
                    data-testid="chem-crystal-source-badge"
                    data-tier={crystalSourceTier}
                    className={`border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      crystalSourceTier === 'materials_project' || crystalSourceTier === 'cod'
                        ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : crystalSourceTier === 'private_api'
                        ? 'border-violet-400 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                        : 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    [{crystalSourceLabel}]
                  </span>
                  {crystal.externalId && (
                    <span className="font-mono text-[10px] text-slate-500">
                      {t('subtools.chem.v191.crystalExternalIdLabel')}: {crystal.externalId}
                    </span>
                  )}
                </div>
                <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                  {crystal.name}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] @[640px]:grid-cols-4 @[960px]:grid-cols-6">
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v191.crystalFormulaLabel')}</div>
                  <div className="font-semibold text-slate-900 dark:text-cyan-300">{crystal.formula}</div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v18.spaceGroupLabel')}</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {crystal.spaceGroup}
                    {crystal.spaceGroupNumber ? ` (#${crystal.spaceGroupNumber})` : ''}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v191.crystalLatticeLabel')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {crystal.a.toFixed(3)}, {crystal.b.toFixed(3)}, {crystal.c.toFixed(3)} Å
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v191.crystalAnglesLabel')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {crystal.alpha.toFixed(1)}°, {crystal.beta.toFixed(1)}°, {crystal.gamma.toFixed(1)}°
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v18.volumeLabel')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {crystalGeometry ? `${crystalGeometry.unitCellVolumeA3.toFixed(2)} Å³` : '—'}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v18.densityLabel')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-cyan-300">
                    {crystalGeometry ? `${crystalGeometry.theoreticalDensityGcm3.toFixed(3)} g/cm³` : '—'}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v18.bandGapLabel')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {typeof crystal.bandGapEv === 'number' ? `${crystal.bandGapEv.toFixed(2)} eV` : t('subtools.chem.v15.notAvailable')}
                  </div>
                </div>
                <div className="border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="text-[9.5px] font-sans text-slate-500">{t('subtools.chem.v18.formationEnergyLabel')}</div>
                  <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {typeof crystal.formationEnergyEv === 'number'
                      ? `${crystal.formationEnergyEv.toFixed(3)} eV/atom`
                      : t('subtools.chem.v15.notAvailable')}
                  </div>
                </div>
              </div>

              {/* Wyckoff / Asymmetric Sites Table */}
              <div className="max-h-[148px] overflow-auto border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left font-mono text-[10.5px]">
                  <thead className="sticky top-0 bg-slate-100 text-[9.5px] font-sans text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                    <tr>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                        {t('subtools.chem.v191.crystalColSite')}
                      </th>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                        {t('subtools.chem.v191.crystalColElement')}
                      </th>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                        {t('subtools.chem.v191.crystalColFrac')}
                      </th>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                        {t('subtools.chem.v191.crystalColOcc')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {crystal.sites.slice(0, 24).map((site, idx) => (
                      <tr
                        key={`${site.label}-${idx}`}
                        className="border-b border-slate-100 last:border-b-0 dark:border-slate-800/70"
                      >
                        <td className="px-2 py-1 font-semibold text-slate-900 dark:text-slate-100">{site.label}</td>
                        <td className="px-2 py-1 text-blue-700 dark:text-cyan-300">{site.element}</td>
                        <td className="px-2 py-1 tabular-nums text-slate-700 dark:text-slate-300">
                          ({site.x.toFixed(4)}, {site.y.toFixed(4)}, {site.z.toFixed(4)})
                        </td>
                        <td className="px-2 py-1 tabular-nums text-slate-600 dark:text-slate-300">
                          {site.occupancy.toFixed(3)}
                          {site.dopants && site.dopants.length > 0
                            ? ` · ${site.dopants.map((d) => `${d.element} ${(d.fraction * 100).toFixed(1)}%`).join(', ')}`
                            : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {isCrystal && effectiveTab === 'xrd' && (
            <CrystalXrdPanel
              crystal={crystal}
              xrd={xrdSimulation}
              wavelengthPreset={xrdPresetId}
              wavelengthAngstrom={xrdLambda}
              fwhmDeg={xrdFwhm}
              onChangeWavelengthPreset={onChangeXrdWavelengthPreset}
              onChangeCustomLambda={onChangeXrdCustomLambda}
              onChangeFwhm={onChangeXrdFwhm}
              onSendToGraphStudio={onSendXrdToGraph}
            />
          )}

          {isCrystal && effectiveTab === 'lattice_vib' && latticeVibReport && (
            <div data-testid="chem-panel-lattice-vib" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {t('subtools.chem.v191.latticeVibHeading')}
                </span>
                <span className="border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-cyan-300">
                  {t('subtools.chem.v191.latticeVibFamilyLabel')}: {latticeVibReport.structureFamily}
                </span>
              </div>

              <div className="max-h-[196px] overflow-auto border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left font-mono text-[10.5px]">
                  <thead className="sticky top-0 bg-slate-100 text-[9.5px] font-sans text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                    <tr>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                        {t('subtools.chem.v191.latticeVibColMode')}
                      </th>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                        {t('subtools.chem.v191.latticeVibColActivity')}
                      </th>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                        {t('subtools.chem.v191.latticeVibColRange')}
                      </th>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                        {t('subtools.chem.v191.latticeVibColStrength')}
                      </th>
                      <th className="border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                        {t('subtools.chem.v191.latticeVibColAssignment')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {latticeVibReport.bands.map((band, idx) => (
                      <tr
                        key={`${band.mode}-${idx}`}
                        className="border-b border-slate-100 last:border-b-0 dark:border-slate-800/70"
                      >
                        <td className="px-2 py-1 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {band.mode}
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap">
                          <span
                            className={`border px-1.5 py-0.2 text-[9.5px] font-semibold ${
                              band.activity === 'Raman'
                                ? 'border-cyan-400 bg-cyan-50 text-cyan-800 dark:border-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300'
                                : band.activity === 'IR'
                                ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'border-violet-400 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                            }`}
                          >
                            {band.activity}
                          </span>
                        </td>
                        <td className="px-2 py-1 font-semibold tabular-nums text-blue-700 dark:text-cyan-300 whitespace-nowrap">
                          {band.rangeCm1}
                        </td>
                        <td className="px-2 py-1 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {band.strength}
                        </td>
                        <td className="px-2 py-1 font-sans text-slate-700 dark:text-slate-300">
                          {band.assignment}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                {latticeVibReport.referenceCitation}
              </div>
            </div>
          )}

          {/* SHARED CROSS-DOMAIN TAB: Doping & Elemental Concentration */}
          {effectiveTab === 'doping' && (
            <DopingConcentrationPanel
              mode={dopingMode}
              onChangeMode={onChangeDopingMode}
              crystal={baseCrystal}
              hostElements={crystalHostElements}
              hostFormula={dopingHostFormula}
              onChangeHostFormula={onChangeDopingHostFormula}
              bulkDensity={dopingBulkDensity}
              onChangeBulkDensity={onChangeDopingBulkDensity}
              entries={dopingEntries}
              onChangeEntries={onChangeDopingEntries}
              vegardsLaw={vegardsLaw}
              onChangeVegardsLaw={onChangeVegardsLaw}
              result={dopingResult}
              onApplyToCrystal={onApplyDopingToCrystal}
              onResetCrystal={onResetDopingCrystal}
              onSendToWorkbook={onSendDopingToWorkbook}
            />
          )}
        </div>
      )}
    </>
  );
});

ChemAnalysisDeck.displayName = 'ChemAnalysisDeck';
