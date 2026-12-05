// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v12.1 — CAD Studio Right 3-Tab Inspector
 * Tab 1: Parameters, CSG Boolean Mode & Array Patterning
 * Tab 2: Two-Part CNC/3D-Print Mold Split, Exploded View, DFM Audit & 3-Axis CNC CAM
 * Tab 3: Engineering Physics (Volume/Mass/Envelope), X/Y/Z Live Section Plane & 3D Schematic Annotations
 */

import React from 'react';
import {
  CAD_MATERIALS,
  CadAnnotation3D,
  CadBooleanOp,
  CadDocument,
  CadFeature,
  CadMaterialId,
  CadMeshMetrics,
} from '../engines/cadStudioEngine';
import {
  CncCamParams,
  CncToolpathResult,
  FabricationDfmReport,
  MoldSplitOptions,
} from '../engines/cadProKernel';
import { useI18n } from '../i18n/I18nContext';

export type CadInspectorTab = 'params' | 'cam' | 'physics';

interface CadInspectorPanelProps {
  doc: CadDocument;
  activeFeature: CadFeature | null;
  metrics: CadMeshMetrics | null;
  dfmReport: FabricationDfmReport | null;
  cncResult: CncToolpathResult | null;
  inspectorTab: CadInspectorTab;
  onTabChange: (tab: CadInspectorTab) => void;
  // Feature parameter callbacks
  onUpdateFeature: (updater: (f: CadFeature) => CadFeature) => void;
  onUpdateParam: (key: keyof CadFeature['params'], value: number) => void;
  onUpdateDocument: (updater: (d: CadDocument) => CadDocument) => void;
  // Mold & Explode
  moldOptions: Required<MoldSplitOptions>;
  onChangeMoldOptions: (next: Required<MoldSplitOptions>) => void;
  onGenerateTwoPartMold: () => void;
  explodeFactor: number;
  onChangeExplodeFactor: (val: number) => void;
  // DFM & CNC CAM
  layerHeightMm: number;
  infillPct: number;
  onChangeLayerHeight: (val: number) => void;
  onChangeInfillPct: (val: number) => void;
  cncParams: Required<CncCamParams>;
  onChangeCncParams: (next: Required<CncCamParams>) => void;
  showCncToolpath: boolean;
  onToggleCncToolpath: () => void;
  onExportGcode: () => void;
  // Section plane
  sectionEnabled: boolean;
  sectionAxis: 'x' | 'y' | 'z';
  sectionRatio: number;
  onToggleSection: () => void;
  onChangeSectionAxis: (axis: 'x' | 'y' | 'z') => void;
  onChangeSectionRatio: (ratio: number) => void;
  // 3D Annotations
  onDeleteAnnotation: (id: string) => void;
  onUpdateAnnotationText: (id: string, text: string) => void;
  onClearAnnotations: () => void;
}

export const CadInspectorPanel: React.FC<CadInspectorPanelProps> = ({
  doc,
  activeFeature,
  metrics,
  dfmReport,
  cncResult,
  inspectorTab,
  onTabChange,
  onUpdateFeature,
  onUpdateParam,
  onUpdateDocument,
  moldOptions,
  onChangeMoldOptions,
  onGenerateTwoPartMold,
  explodeFactor,
  onChangeExplodeFactor,
  layerHeightMm,
  infillPct,
  onChangeLayerHeight,
  onChangeInfillPct,
  cncParams,
  onChangeCncParams,
  showCncToolpath,
  onToggleCncToolpath,
  onExportGcode,
  sectionEnabled,
  sectionAxis,
  sectionRatio,
  onToggleSection,
  onChangeSectionAxis,
  onChangeSectionRatio,
  onDeleteAnnotation,
  onUpdateAnnotationText,
  onClearAnnotations,
}) => {
  const { t } = useI18n();

  const renderParamField = (
    label: string,
    paramKey: keyof CadFeature['params'],
    val: number | undefined,
    min = 0.5,
    max = 300,
    step = 0.5
  ) => (
    <label key={String(paramKey)} className="flex items-center justify-between gap-2 text-[11px]">
      <span className="text-slate-600 dark:text-slate-300">{label}</span>
      <input
        type="number"
        data-testid={`cad-param-${String(paramKey)}`}
        value={val ?? 0}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onUpdateParam(paramKey, parseFloat(e.target.value))}
        className="w-20 border border-slate-300 bg-white px-1.5 py-0.5 text-right font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
      />
    </label>
  );

  const annotations: CadAnnotation3D[] = doc.annotations3d ?? [];

  return (
    <aside
      data-testid="cad-inspector"
      className="flex w-72 shrink-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* 3-Tab Header */}
      <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-[10.5px] font-semibold dark:border-slate-800 dark:bg-slate-950">
        <button
          type="button"
          data-testid="cad-tab-params"
          onClick={() => onTabChange('params')}
          className={`px-1 py-2 text-center ${
            inspectorTab === 'params'
              ? 'border-b-2 border-blue-600 bg-white text-slate-900 dark:border-cyan-400 dark:bg-slate-900 dark:text-white'
              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
          }`}
        >
          {t('cadStudio.tabParams')}
        </button>
        <button
          type="button"
          data-testid="cad-tab-cam"
          onClick={() => onTabChange('cam')}
          className={`px-1 py-2 text-center ${
            inspectorTab === 'cam'
              ? 'border-b-2 border-blue-600 bg-white text-slate-900 dark:border-cyan-400 dark:bg-slate-900 dark:text-white'
              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
          }`}
        >
          {t('cadStudio.tabCam')}
        </button>
        <button
          type="button"
          data-testid="cad-tab-physics"
          onClick={() => onTabChange('physics')}
          className={`px-1 py-2 text-center ${
            inspectorTab === 'physics'
              ? 'border-b-2 border-blue-600 bg-white text-slate-900 dark:border-cyan-400 dark:bg-slate-900 dark:text-white'
              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
          }`}
        >
          {t('cadStudio.tabPhysics')}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {/* ================= TAB 1: PARAMETERS, CSG & PATTERNS ================= */}
        {inspectorTab === 'params' && activeFeature && (
          <div className="flex flex-col gap-3">
            {/* Feature Identity & Color */}
            <div className="flex flex-col gap-1.5 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {t('cadStudio.featureNameLabel')}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={activeFeature.name}
                  onChange={(e) => onUpdateFeature((f) => ({ ...f, name: e.target.value }))}
                  className="min-w-0 flex-1 border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="color"
                  aria-label={t('cadStudio.featureColorAria')}
                  value={activeFeature.color}
                  onChange={(e) => onUpdateFeature((f) => ({ ...f, color: e.target.value }))}
                  className="h-7 w-8 cursor-pointer border border-slate-300 bg-white p-0.5 dark:border-slate-700"
                />
              </div>
            </div>

            {/* CSG Boolean Operation Selector (Tinkercad / OpenSCAD Solid vs Cut vs Intersect) */}
            <div className="flex flex-col gap-1.5 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {t('cadStudio.booleanOpTitle')}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { op: 'solid', label: t('cadStudio.boolSolid'), activeCls: 'border-blue-600 bg-blue-600 text-white' },
                    { op: 'cut', label: t('cadStudio.boolCut'), activeCls: 'border-rose-600 bg-rose-600 text-white' },
                    { op: 'intersect', label: t('cadStudio.boolIntersect'), activeCls: 'border-amber-600 bg-amber-600 text-white' },
                  ] as { op: CadBooleanOp; label: string; activeCls: string }[]
                ).map((item) => {
                  const current = activeFeature.booleanOp ?? 'solid';
                  return (
                    <button
                      key={item.op}
                      type="button"
                      data-testid={`cad-bool-select-${item.op}`}
                      onClick={() => onUpdateFeature((f) => ({ ...f, booleanOp: item.op }))}
                      className={`border px-1 py-1 text-[10px] font-semibold transition-colors ${
                        current === item.op
                          ? item.activeCls
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Parametric Dimensions (mm) */}
            <div className="flex flex-col gap-1.5 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {t('cadStudio.dimensionsTitle')}
              </div>

              {activeFeature.kind === 'box' && (
                <>
                  {renderParamField(t('cadStudio.paramWidth'), 'width', activeFeature.params.width)}
                  {renderParamField(t('cadStudio.paramDepth'), 'depth', activeFeature.params.depth)}
                  {renderParamField(t('cadStudio.paramHeight'), 'height', activeFeature.params.height)}
                </>
              )}

              {activeFeature.kind === 'chamfer_box' && (
                <>
                  {renderParamField(t('cadStudio.paramWidth'), 'width', activeFeature.params.width)}
                  {renderParamField(t('cadStudio.paramDepth'), 'depth', activeFeature.params.depth)}
                  {renderParamField(t('cadStudio.paramHeight'), 'height', activeFeature.params.height)}
                  {renderParamField(t('cadStudio.paramChamfer'), 'chamfer', activeFeature.params.chamfer, 0, 20, 0.2)}
                </>
              )}

              {(activeFeature.kind === 'cylinder' || activeFeature.kind === 'hex_prism') && (
                <>
                  {renderParamField(t('cadStudio.paramDiameter'), 'diameter', activeFeature.params.diameter)}
                  {renderParamField(t('cadStudio.paramHeight'), 'height', activeFeature.params.height)}
                </>
              )}

              {activeFeature.kind === 'bolt_hole' && (
                <>
                  {renderParamField(t('cadStudio.paramDiameter'), 'diameter', activeFeature.params.diameter, 1, 20, 0.2)}
                  {renderParamField(t('cadStudio.paramHeadDiameter'), 'headDiameter', activeFeature.params.headDiameter, 2, 30, 0.2)}
                  {renderParamField(t('cadStudio.paramHeadDepth'), 'headDepth', activeFeature.params.headDepth, 0.5, 15, 0.2)}
                  {renderParamField(t('cadStudio.paramHeight'), 'height', activeFeature.params.height, 2, 120, 0.5)}
                </>
              )}

              {activeFeature.kind === 'tube' && (
                <>
                  {renderParamField(t('cadStudio.paramOuterDiameter'), 'outerDiameter', activeFeature.params.outerDiameter)}
                  {renderParamField(t('cadStudio.paramInnerDiameter'), 'innerDiameter', activeFeature.params.innerDiameter)}
                  {renderParamField(t('cadStudio.paramHeight'), 'height', activeFeature.params.height)}
                </>
              )}

              {activeFeature.kind === 'cone' && (
                <>
                  {renderParamField(t('cadStudio.paramBottomDiameter'), 'bottomDiameter', activeFeature.params.bottomDiameter)}
                  {renderParamField(t('cadStudio.paramTopDiameter'), 'topDiameter', activeFeature.params.topDiameter, 0)}
                  {renderParamField(t('cadStudio.paramHeight'), 'height', activeFeature.params.height)}
                </>
              )}

              {activeFeature.kind === 'extrude_sketch' &&
                renderParamField(t('cadStudio.paramHeight'), 'height', activeFeature.params.height)}

              {activeFeature.kind === 'revolve_sketch' &&
                renderParamField(
                  t('cadStudio.paramRevolveAngle'),
                  'revolveAngleDeg',
                  activeFeature.params.revolveAngleDeg ?? 360,
                  30,
                  360,
                  15
                )}

              {activeFeature.kind === 'lab_fixture' && (
                <>
                  {activeFeature.params.fixturePreset === 'vial_rack' ? (
                    <>
                      {renderParamField(t('cadStudio.paramCols'), 'cols', activeFeature.params.cols, 1, 12, 1)}
                      {renderParamField(t('cadStudio.paramRows'), 'rows', activeFeature.params.rows, 1, 8, 1)}
                      {renderParamField(t('cadStudio.paramHoleDiameter'), 'holeDiameter', activeFeature.params.holeDiameter, 4, 40)}
                      {renderParamField(t('cadStudio.paramHeight'), 'height', activeFeature.params.height, 8, 120)}
                    </>
                  ) : (
                    <>
                      {renderParamField(t('cadStudio.paramOuterDiameter'), 'outerDiameter', activeFeature.params.outerDiameter, 10, 200)}
                      {renderParamField(t('cadStudio.paramInnerDiameter'), 'innerDiameter', activeFeature.params.innerDiameter, 4, 180)}
                      {renderParamField(t('cadStudio.paramHeight'), 'height', activeFeature.params.height, 6, 180)}
                      {activeFeature.params.flangeThickness !== undefined &&
                        renderParamField(t('cadStudio.paramFlangeThickness'), 'flangeThickness', activeFeature.params.flangeThickness, 2, 30)}
                    </>
                  )}
                </>
              )}

              {activeFeature.kind === 'imported_mesh' && (
                <div className="bg-slate-50 px-2 py-1.5 font-mono text-[10.5px] text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                  {t('cadStudio.importedMeshInfo', {
                    file: activeFeature.sourceFileName ?? 'Mesh',
                  })}
                </div>
              )}
            </div>

            {/* Position & Rotation */}
            <div className="flex flex-col gap-1.5 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {t('cadStudio.transformTitle')}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <label key={`pos-${axis}`} className="flex flex-col gap-0.5 text-[10px]">
                    <span className="font-mono uppercase text-slate-500">Pos {axis}</span>
                    <input
                      type="number"
                      step={1}
                      value={activeFeature.position[axis]}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (!Number.isFinite(val)) return;
                        onUpdateFeature((f) => ({
                          ...f,
                          position: { ...f.position, [axis]: val },
                        }));
                      }}
                      className="w-full border border-slate-300 bg-white px-1 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <label key={`rot-${axis}`} className="flex flex-col gap-0.5 text-[10px]">
                    <span className="font-mono uppercase text-slate-500">Rot {axis}°</span>
                    <input
                      type="number"
                      step={5}
                      value={activeFeature.rotation[axis]}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (!Number.isFinite(val)) return;
                        onUpdateFeature((f) => ({
                          ...f,
                          rotation: { ...f.rotation, [axis]: val },
                        }));
                      }}
                      className="w-full border border-slate-300 bg-white px-1 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Linear & Circular Array Patterning */}
            <div className="flex flex-col gap-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {t('cadStudio.patternTitle')}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'none', label: t('cadStudio.patternNone') },
                    { id: 'linear', label: t('cadStudio.patternLinear') },
                    { id: 'circular', label: t('cadStudio.patternCircular') },
                  ] as const
                ).map((pm) => {
                  const cur = activeFeature.params.patternMode ?? 'none';
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() =>
                        onUpdateFeature((f) => ({
                          ...f,
                          params: {
                            ...f.params,
                            patternMode: pm.id,
                            patternCount: pm.id === 'none' ? 1 : Math.max(2, f.params.patternCount ?? 4),
                            patternRadius: f.params.patternRadius ?? 18,
                            patternSpacing: f.params.patternSpacing ?? 16,
                          },
                        }))
                      }
                      className={`border px-1 py-1 text-[10px] font-medium ${
                        cur === pm.id
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-cyan-500 dark:bg-cyan-600'
                          : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {pm.label}
                    </button>
                  );
                })}
              </div>
              {(activeFeature.params.patternMode ?? 'none') !== 'none' && (
                <div className="mt-1 flex flex-col gap-1.5">
                  {renderParamField(t('cadStudio.patternCount'), 'patternCount', activeFeature.params.patternCount ?? 4, 2, 24, 1)}
                  {activeFeature.params.patternMode === 'linear' &&
                    renderParamField(t('cadStudio.patternSpacing'), 'patternSpacing', activeFeature.params.patternSpacing ?? 16, 2, 120, 1)}
                  {activeFeature.params.patternMode === 'circular' &&
                    renderParamField(t('cadStudio.patternRadius'), 'patternRadius', activeFeature.params.patternRadius ?? 18, 2, 120, 1)}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 2: MOLD SPLIT, DFM & 3-AXIS CNC CAM ================= */}
        {inspectorTab === 'cam' && (
          <div className="flex flex-col gap-3">
            {/* Two-Part CNC / 3D-Print Mold Generator */}
            <div className="flex flex-col gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                {t('cadStudio.moldSplitTitle')}
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-500">{t('cadStudio.moldWallMm')}</span>
                  <input
                    type="number"
                    min={4}
                    max={30}
                    step={0.5}
                    value={moldOptions.wallMm}
                    onChange={(e) =>
                      onChangeMoldOptions({ ...moldOptions, wallMm: Math.max(4, parseFloat(e.target.value) || 7) })
                    }
                    className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-500">{t('cadStudio.moldClearanceMm')}</span>
                  <input
                    type="number"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={moldOptions.clearanceMm}
                    onChange={(e) =>
                      onChangeMoldOptions({ ...moldOptions, clearanceMm: Math.max(0, parseFloat(e.target.value) || 0.25) })
                    }
                    className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-500">{t('cadStudio.moldDowelMm')}</span>
                  <input
                    type="number"
                    min={2.5}
                    max={8}
                    step={0.5}
                    value={moldOptions.dowelDiameterMm}
                    onChange={(e) =>
                      onChangeMoldOptions({ ...moldOptions, dowelDiameterMm: Math.max(2.5, parseFloat(e.target.value) || 4) })
                    }
                    className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={moldOptions.includeSprue}
                  onChange={(e) =>
                    onChangeMoldOptions({ ...moldOptions, includeSprue: e.target.checked })
                  }
                />
                <span>{t('cadStudio.moldIncludeSprue')}</span>
              </label>
              <button
                type="button"
                data-testid="cad-mold-split-btn"
                onClick={onGenerateTwoPartMold}
                className="w-full bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500"
              >
                {t('cadStudio.moldSplitBtn')}
              </button>

              {/* Exploded Assembly / Open-Mold Slider */}
              <div className="mt-1 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-slate-600 dark:text-slate-300">{t('cadStudio.explodeViewLabel')}</span>
                  <span className="font-mono font-semibold text-blue-700 dark:text-cyan-400">
                    {Math.round(explodeFactor * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  data-testid="cad-explode-slider"
                  min={0}
                  max={1}
                  step={0.05}
                  value={explodeFactor}
                  onChange={(e) => onChangeExplodeFactor(parseFloat(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </div>

            {/* DFM Audit + 3D Print & CNC Estimates */}
            {dfmReport && (
              <div className="flex flex-col gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {t('cadStudio.dfmTitle')}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                      dfmReport.isWatertight
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {dfmReport.isWatertight
                      ? t('cadStudio.dfmWatertightOk')
                      : t('cadStudio.dfmWatertightWarn', { count: dfmReport.openEdgeCount })}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-slate-500">{t('cadStudio.dfmLayerHeight')}</span>
                    <select
                      value={layerHeightMm}
                      onChange={(e) => onChangeLayerHeight(parseFloat(e.target.value))}
                      className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value={0.12}>0.12 mm</option>
                      <option value={0.2}>0.20 mm</option>
                      <option value={0.28}>0.28 mm</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-slate-500">{t('cadStudio.dfmInfill')}</span>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      step={5}
                      value={infillPct}
                      onChange={(e) => onChangeInfillPct(Math.max(10, Math.min(100, parseInt(e.target.value, 10) || 25)))}
                      className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-1.5 bg-slate-50 p-2 font-mono text-[10.5px] dark:bg-slate-950">
                  <div>
                    <div className="text-[9.5px] text-slate-500">{t('cadStudio.dfmPrintEst')}</div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {dfmReport.estimatedPrintMinutes} min · {dfmReport.estimatedFilamentGrams.toFixed(1)} g
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-500">{t('cadStudio.dfmOverhang')}</div>
                    <div className={`font-bold ${dfmReport.needsSupports ? 'text-amber-600' : 'text-emerald-700'}`}>
                      {dfmReport.overhangAreaPct.toFixed(1)}% ({dfmReport.layerCount} L)
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-500">{t('cadStudio.dfmCncStock')}</div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {dfmReport.recommendedStockMm.x}×{dfmReport.recommendedStockMm.y}×{dfmReport.recommendedStockMm.z}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-500">{t('cadStudio.dfmEndmill')}</div>
                    <div className="font-bold text-blue-700 dark:text-cyan-400">
                      Ø{dfmReport.recommendedEndmillMm} mm Flat
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 3-Axis CNC Contour CAM & G-Code Export */}
            <div className="flex flex-col gap-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {t('cadStudio.cncCamTitle')}
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-500">{t('cadStudio.cncToolD')}</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    step={0.5}
                    value={cncParams.toolDiameterMm}
                    onChange={(e) =>
                      onChangeCncParams({ ...cncParams, toolDiameterMm: Math.max(1, parseFloat(e.target.value) || 3) })
                    }
                    className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-500">{t('cadStudio.cncStepdown')}</span>
                  <input
                    type="number"
                    min={0.5}
                    max={8}
                    step={0.5}
                    value={cncParams.stepDownMm}
                    onChange={(e) =>
                      onChangeCncParams({ ...cncParams, stepDownMm: Math.max(0.5, parseFloat(e.target.value) || 2.5) })
                    }
                    className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-slate-500">{t('cadStudio.cncFeed')}</span>
                  <input
                    type="number"
                    min={100}
                    max={3000}
                    step={50}
                    value={cncParams.feedRateMmMin}
                    onChange={(e) =>
                      onChangeCncParams({ ...cncParams, feedRateMmMin: Math.max(100, parseFloat(e.target.value) || 600) })
                    }
                    className="border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  data-testid="cad-cnc-toolpath-toggle"
                  onClick={onToggleCncToolpath}
                  className={`w-full border px-2 py-1 text-[11px] font-semibold ${
                    showCncToolpath
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {t('cadStudio.cncShowToolpath')}
                  {cncResult ? ` (${cncResult.passCount}Z · ${cncResult.estimatedMachiningMinutes}m)` : ''}
                </button>
                <button
                  type="button"
                  data-testid="cad-export-gcode-btn"
                  onClick={onExportGcode}
                  className="w-full border border-blue-600 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200"
                >
                  {t('cadStudio.cncExportGcode')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 3: PHYSICS, SECTION PLANE & 3D ANNOTATIONS ================= */}
        {inspectorTab === 'physics' && metrics && (
          <div className="flex flex-col gap-3">
            {/* Material Selector */}
            <div className="flex flex-col gap-1.5 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {t('cadStudio.materialLabel')}
              </label>
              <select
                data-testid="cad-material-select"
                value={doc.materialId}
                onChange={(e) =>
                  onUpdateDocument((d) => ({
                    ...d,
                    materialId: e.target.value as CadMaterialId,
                  }))
                }
                className="border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {CAD_MATERIALS.map((mat) => (
                  <option key={mat.id} value={mat.id}>
                    {mat.name} ({mat.densityGPerCm3.toFixed(2)} g/cm³)
                  </option>
                ))}
              </select>
            </div>

            {/* Live Engineering Metrics */}
            <div className="flex flex-col gap-1.5 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {t('cadStudio.physicsTitle')}
              </div>
              <div className="flex flex-col divide-y divide-slate-100 border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-slate-500">{t('cadStudio.metricEnvelope')}</span>
                  <span className="font-mono font-semibold">
                    {metrics.bbox.lengthMm.toFixed(1)}×{metrics.bbox.widthMm.toFixed(1)}×{metrics.bbox.heightMm.toFixed(1)} mm
                  </span>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-slate-500">{t('cadStudio.metricVolume')}</span>
                  <span data-testid="cad-metric-volume" className="font-mono font-semibold">
                    {metrics.volumeCm3.toFixed(2)} cm³
                  </span>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-slate-500">{t('cadStudio.metricArea')}</span>
                  <span className="font-mono font-semibold">{metrics.surfaceAreaCm2.toFixed(1)} cm²</span>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-slate-500">{t('cadStudio.metricTriangles')}</span>
                  <span className="font-mono font-semibold">{metrics.triangleCount}</span>
                </div>
                <div className="flex items-center justify-between bg-blue-50/70 px-2 py-1.5 dark:bg-cyan-950/40">
                  <span className="font-semibold text-blue-900 dark:text-cyan-200">
                    {t('cadStudio.metricMass')}
                  </span>
                  <span data-testid="cad-metric-mass" className="font-mono font-bold text-blue-700 dark:text-cyan-300">
                    {metrics.massGrams.toFixed(2)} g
                  </span>
                </div>
              </div>
            </div>

            {/* Live X / Y / Z Section Plane */}
            <div className="flex flex-col gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {t('cadStudio.sectionPlaneTitle')}
                </span>
                <button
                  type="button"
                  data-testid="cad-section-toggle"
                  onClick={onToggleSection}
                  className={`border px-2 py-0.5 text-[10.5px] font-semibold ${
                    sectionEnabled
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {sectionEnabled ? t('cadStudio.sectionOn') : t('cadStudio.sectionOff')}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['x', 'y', 'z'] as const).map((ax) => (
                  <button
                    key={ax}
                    type="button"
                    onClick={() => onChangeSectionAxis(ax)}
                    className={`border py-0.5 font-mono text-[11px] font-bold uppercase ${
                      sectionAxis === ax
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-cyan-500 dark:bg-cyan-600'
                        : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {ax}
                  </button>
                ))}
              </div>
              <label className="flex flex-col gap-1 text-[10.5px]">
                <div className="flex justify-between text-slate-500">
                  <span>{t('cadStudio.sectionCutDepth')}</span>
                  <span className="font-mono font-semibold">{Math.round(sectionRatio * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={0.98}
                  step={0.02}
                  value={sectionRatio}
                  onChange={(e) => onChangeSectionRatio(parseFloat(e.target.value))}
                  className="w-full accent-amber-600"
                />
              </label>
            </div>

            {/* 3D Hand-Drawn Schematic Annotations Manager */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {t('cadStudio.annotationsTitle')} ({annotations.length})
                </span>
                {annotations.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearAnnotations}
                    className="text-[10px] font-medium text-rose-600 hover:underline"
                  >
                    {t('cadStudio.clearAnnotationsBtn')}
                  </button>
                )}
              </div>
              {annotations.length === 0 ? (
                <p className="text-[10.5px] leading-relaxed text-slate-500">
                  {t('cadStudio.noAnnotationsHint')}
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  {annotations.map((ann, idx) => (
                    <div
                      key={ann.id}
                      className="flex items-center gap-1.5 border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-950"
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0"
                        style={{ backgroundColor: ann.color }}
                      />
                      {ann.kind === 'freehand' ? (
                        <span className="flex-1 truncate font-mono text-[10px] text-slate-600 dark:text-slate-300">
                          Curve #{idx + 1} ({ann.points.length} pts)
                        </span>
                      ) : (
                        <input
                          type="text"
                          value={ann.text ?? ''}
                          onChange={(e) => onUpdateAnnotationText(ann.id, e.target.value)}
                          className="min-w-0 flex-1 border border-slate-200 bg-white px-1 py-0.5 text-[10.5px] dark:border-slate-700 dark:bg-slate-900"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteAnnotation(ann.id)}
                        className="px-1 text-xs text-rose-500 hover:text-rose-700"
                        aria-label="Delete annotation"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
