// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v9.1 — Modularized, React.memo-Optimized SPSS Statistical Grid & Output Viewer Pane
 */
import React, { useRef, useState } from 'react';
import { isMissingValue } from '../../engines/statisticsEngine';
import { SpssMeasure, SpssSheet, SpssVariable } from '../../engines/workbookEngine';
import { useI18n } from '../../i18n/I18nContext';
import { SpssAnalysisKind, SpssMiniChartSvg, SpssOutputBlock } from './workbookTypes';

interface SpssDataRowProps {
  rIdx: number;
  row: Record<string, string | number | null>;
  variables: SpssVariable[];
  colWidths: Record<string, number>;
  showValueLabels: boolean;
  canDelete: boolean;
  delRowLabel: string;
  onDeleteCase: (rIdx: number) => void;
  onCellChange: (rIdx: number, v: SpssVariable, val: string) => void;
}

const SpssDataRowItem = React.memo<SpssDataRowProps>(
  ({
    rIdx,
    row,
    variables,
    colWidths,
    showValueLabels,
    canDelete,
    delRowLabel,
    onDeleteCase,
    onCellChange,
  }) => (
    <tr className="group border-b border-slate-100 hover:bg-slate-50/70">
      <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-2 py-1 text-center font-mono text-[10px] text-slate-500 tabular-nums">
        <div className="flex items-center justify-between">
          <span>{rIdx + 1}</span>
          {canDelete && (
            <button
              type="button"
              title={delRowLabel}
              onClick={() => onDeleteCase(rIdx)}
              className="text-slate-300 opacity-0 group-hover:opacity-100 hover:text-rose-600"
            >
              ×
            </button>
          )}
        </div>
      </td>
      {variables.map((v) => {
        const rawVal = row[v.id];
        const isMissing = v.type === 'Numeric' && isMissingValue(rawVal, v.missingCodes);
        const valueLabelEntries = Object.entries(v.valueLabels);
        const useLabelDropdown = showValueLabels && valueLabelEntries.length > 0;
        const w = colWidths[v.id] ?? 142;

        return (
          <td
            key={v.id}
            data-testid={`spss-cell-${rIdx + 1}-${v.name}`}
            style={{ width: `${w}px`, minWidth: `${w}px` }}
            className={`border-r border-slate-100 px-1.5 py-0.5 text-[11px] tabular-nums ${
              isMissing ? 'bg-rose-50/60 text-rose-700' : 'text-slate-800'
            }`}
          >
            {useLabelDropdown ? (
              <select
                value={rawVal === null || rawVal === undefined ? '' : String(rawVal)}
                onChange={(e) => onCellChange(rIdx, v, e.target.value)}
                className="w-full bg-transparent text-[11px] font-medium text-violet-900 focus:bg-white focus:outline-none"
              >
                <option value="">—</option>
                {valueLabelEntries.map(([code, lbl]) => (
                  <option key={code} value={code}>
                    {lbl} ({code})
                  </option>
                ))}
              </select>
            ) : (
              <div className="flex items-center justify-between gap-1">
                <input
                  type={v.type === 'Numeric' ? 'number' : 'text'}
                  step="any"
                  value={rawVal === null || rawVal === undefined ? '' : String(rawVal)}
                  onChange={(e) => onCellChange(rIdx, v, e.target.value)}
                  className={`w-full bg-transparent text-[11px] focus:bg-white focus:outline-none ${
                    v.type === 'Numeric' ? 'text-right font-mono' : 'text-left'
                  }`}
                />
                {isMissing && rawVal !== null && rawVal !== '' && (
                  <span className="shrink-0 font-mono text-[9px] font-semibold text-rose-700">
                    Miss
                  </span>
                )}
              </div>
            )}
          </td>
        );
      })}
    </tr>
  )
);

export interface SpssGridPaneProps {
  sheet: SpssSheet;
  spssSubView: 'data' | 'variable';
  showValueLabels: boolean;
  outputViewerOpen: boolean;
  activeAnalysis: SpssAnalysisKind;
  spssDepVarId: string;
  spssGroupVarId: string;
  spssIndepVarId: string;
  spssNumericVars: SpssVariable[];
  spssOutputs: SpssOutputBlock[];
  expandedLatexIds: Record<string, boolean>;
  onChangeSubView: (v: 'data' | 'variable') => void;
  onDeleteCase: (rIdx: number) => void;
  onCellChange: (rIdx: number, v: SpssVariable, val: string) => void;
  onDeleteVariable: (varId: string) => void;
  onVariableChange: (
    varId: string,
    patch: Partial<SpssVariable> & { valueLabelsText?: string; missingText?: string }
  ) => void;
  onChangeDepVar: (id: string) => void;
  onChangeGroupVar: (id: string) => void;
  onChangeIndepVar: (id: string) => void;
  onRunAnalysis: (kind: SpssAnalysisKind) => void;
  onCopyLatex: (block: SpssOutputBlock) => void;
  onRemoveOutput: (id: string) => void;
  onClearOutputs: () => void;
  onCloseOutputViewer: () => void;
  onToggleLatexExpand: (id: string, open: boolean) => void;
}

export const SpssGridPane: React.FC<SpssGridPaneProps> = ({
  sheet,
  spssSubView,
  showValueLabels,
  outputViewerOpen,
  activeAnalysis,
  spssDepVarId,
  spssGroupVarId,
  spssIndepVarId,
  spssNumericVars,
  spssOutputs,
  expandedLatexIds,
  onChangeSubView,
  onDeleteCase,
  onCellChange,
  onDeleteVariable,
  onVariableChange,
  onChangeDepVar,
  onChangeGroupVar,
  onChangeIndepVar,
  onRunAnalysis,
  onCopyLatex,
  onRemoveOutput,
  onClearOutputs,
  onCloseOutputViewer,
  onToggleLatexExpand,
}) => {
  const { t } = useI18n();
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const resizeRef = useRef<{ varId: string; startX: number; origW: number } | null>(null);

  const startColResize = (e: React.PointerEvent, varId: string) => {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = { varId, startX: e.clientX, origW: colWidths[varId] ?? 142 };
    const onMove = (ev: PointerEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      const next = Math.max(96, Math.min(340, Math.round(r.origW + (ev.clientX - r.startX))));
      setColWidths((prev) => ({ ...prev, [r.varId]: next }));
    };
    const onUp = () => {
      resizeRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="flex min-w-0 flex-1 overflow-hidden">
      {/* Left Main Grid (Data View / Variable View) */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 overflow-auto">
          {spssSubView === 'data' ? (
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100">
                <tr className="border-b border-slate-300">
                  <th className="sticky left-0 z-20 w-12 border-r border-slate-300 bg-slate-200/70 px-2 py-1 text-center font-mono text-[10px] text-slate-500">
                    Case
                  </th>
                  {sheet.variables.map((v) => {
                    const w = colWidths[v.id] ?? 142;
                    return (
                      <th
                        key={v.id}
                        style={{ width: `${w}px`, minWidth: `${w}px` }}
                        className="relative border-r border-slate-300 px-2 py-1 text-left"
                      >
                        <div className="flex items-center justify-between gap-1 pr-1">
                          <span className="font-mono text-[11px] font-semibold text-slate-900">
                            {v.name}
                          </span>
                          <span className="font-mono text-[9.5px] font-semibold text-slate-500">
                            {v.measure}
                          </span>
                        </div>
                        <div className="truncate text-[10px] font-normal text-slate-500">
                          {v.label}
                        </div>
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          onPointerDown={(e) => startColResize(e, v.id)}
                          className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-violet-500/60"
                        />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((row, rIdx) => (
                  <SpssDataRowItem
                    key={rIdx}
                    rIdx={rIdx}
                    row={row}
                    variables={sheet.variables}
                    colWidths={colWidths}
                    showValueLabels={showValueLabels}
                    canDelete={sheet.rows.length > 1}
                    delRowLabel={t('spreadsheet.triMode.delRow')}
                    onDeleteCase={onDeleteCase}
                    onCellChange={onCellChange}
                  />
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full border-collapse text-xs" data-testid="spss-variable-table">
              <thead className="sticky top-0 z-10 bg-slate-100">
                <tr className="border-b border-slate-300 text-left text-[11px] font-semibold text-slate-700">
                  <th className="w-10 min-w-[40px] border-r border-slate-200 px-2 py-1">#</th>
                  <th className="min-w-[84px] border-r border-slate-200 px-2 py-1">
                    {t('spreadsheet.triMode.varName')}
                  </th>
                  <th className="min-w-[82px] border-r border-slate-200 px-2 py-1">
                    {t('spreadsheet.triMode.varType')}
                  </th>
                  <th className="w-14 min-w-[52px] border-r border-slate-200 px-2 py-1">
                    {t('spreadsheet.triMode.varDecimals')}
                  </th>
                  <th className="min-w-[136px] border-r border-slate-200 px-2 py-1">
                    {t('spreadsheet.triMode.varLabel')}
                  </th>
                  <th className="min-w-[148px] border-r border-slate-200 px-2 py-1">
                    {t('spreadsheet.triMode.varValues')}
                  </th>
                  <th className="min-w-[78px] border-r border-slate-200 px-2 py-1">
                    {t('spreadsheet.triMode.varMissing')}
                  </th>
                  <th className="min-w-[88px] px-2 py-1">
                    {t('spreadsheet.triMode.varMeasure')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sheet.variables.map((v, idx) => (
                  <tr key={v.id} className="group border-b border-slate-200 hover:bg-slate-50">
                    <td className="border-r border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-500">
                      <div className="flex items-center justify-between">
                        <span>{idx + 1}</span>
                        {sheet.variables.length > 1 && (
                          <button
                            type="button"
                            title={t('spreadsheet.triMode.delCol')}
                            onClick={() => onDeleteVariable(v.id)}
                            className="text-slate-300 opacity-0 group-hover:opacity-100 hover:text-rose-600"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="border-r border-slate-200 px-1 py-0.5">
                      <input
                        type="text"
                        value={v.name}
                        onChange={(e) => onVariableChange(v.id, { name: e.target.value })}
                        className="w-full px-1 font-mono text-[11px] font-semibold text-slate-900 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="border-r border-slate-200 px-1 py-0.5">
                      <select
                        value={v.type}
                        onChange={(e) =>
                          onVariableChange(v.id, { type: e.target.value as 'Numeric' | 'String' })
                        }
                        className="w-full bg-transparent text-[11px] text-slate-700"
                      >
                        <option value="Numeric">Numeric</option>
                        <option value="String">String</option>
                      </select>
                    </td>
                    <td className="border-r border-slate-200 px-1 py-0.5">
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={v.decimals}
                        onChange={(e) =>
                          onVariableChange(v.id, {
                            decimals: Math.max(0, Math.min(6, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-full px-1 text-right font-mono text-[11px] text-slate-800"
                      />
                    </td>
                    <td className="border-r border-slate-200 px-1 py-0.5">
                      <input
                        type="text"
                        value={v.label}
                        onChange={(e) => onVariableChange(v.id, { label: e.target.value })}
                        className="w-full px-1 text-[11px] text-slate-800"
                      />
                    </td>
                    <td className="border-r border-slate-200 px-1 py-0.5">
                      <input
                        type="text"
                        value={v.valueLabelsText}
                        placeholder="1=Control; 2=Doped"
                        onChange={(e) =>
                          onVariableChange(v.id, { valueLabelsText: e.target.value })
                        }
                        className="w-full px-1 font-mono text-[11px] text-violet-900"
                      />
                    </td>
                    <td className="border-r border-slate-200 px-1 py-0.5">
                      <input
                        type="text"
                        value={v.missingText}
                        placeholder="-99, 999"
                        onChange={(e) => onVariableChange(v.id, { missingText: e.target.value })}
                        className="w-full px-1 font-mono text-[11px] text-rose-700"
                      />
                    </td>
                    <td className="px-1 py-0.5">
                      <select
                        value={v.measure}
                        onChange={(e) =>
                          onVariableChange(v.id, { measure: e.target.value as SpssMeasure })
                        }
                        className="w-full bg-transparent text-[11px] text-slate-700"
                      >
                        <option value="Nominal">Nominal</option>
                        <option value="Ordinal">Ordinal</option>
                        <option value="Scale">Scale</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Classic SPSS Bottom-Left [Data View | Variable View] Sub-Tab Strip */}
        <div className="flex items-center gap-1 border-t border-slate-200 bg-slate-100 px-2 py-1">
          <button
            type="button"
            data-testid="spss-view-data"
            onClick={() => onChangeSubView('data')}
            className={`rounded px-2.5 py-0.5 text-[11px] font-semibold ${
              spssSubView === 'data'
                ? 'bg-white text-violet-900 shadow-xs ring-1 ring-slate-300'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t('spreadsheet.triMode.dataView')}
          </button>
          <button
            type="button"
            data-testid="spss-view-variable"
            onClick={() => onChangeSubView('variable')}
            className={`rounded px-2.5 py-0.5 text-[11px] font-semibold ${
              spssSubView === 'variable'
                ? 'bg-white text-violet-900 shadow-xs ring-1 ring-slate-300'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t('spreadsheet.triMode.variableView')}
          </button>
        </div>
      </div>

      {/* Right Collapsible SPSS Output Viewer */}
      {outputViewerOpen && (
        <div
          data-testid="spss-output-panel"
          className="flex w-[400px] shrink-0 flex-col border-l border-slate-200 bg-slate-50"
        >
          <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1.5">
            <span className="text-xs font-semibold text-violet-950">
              {t('spreadsheet.triMode.outputViewer')}
            </span>
            <div className="flex items-center gap-1.5">
              {spssOutputs.length > 0 && (
                <button
                  type="button"
                  onClick={onClearOutputs}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100"
                >
                  {t('spreadsheet.triMode.clearOutput')}
                </button>
              )}
              <button
                type="button"
                onClick={onCloseOutputViewer}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                ×
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-100/70 px-3 py-1.5 text-[11px]">
            {(activeAnalysis === 'ttest' ||
              activeAnalysis === 'anova' ||
              activeAnalysis === 'regression') && (
              <label className="flex items-center gap-1 text-slate-600">
                <span>{t('spreadsheet.triMode.depVar')}:</span>
                <select
                  value={spssDepVarId}
                  onChange={(e) => onChangeDepVar(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-800"
                >
                  {spssNumericVars.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {(activeAnalysis === 'ttest' || activeAnalysis === 'anova') && (
              <label className="flex items-center gap-1 text-slate-600">
                <span>{t('spreadsheet.triMode.groupVar')}:</span>
                <select
                  value={spssGroupVarId}
                  onChange={(e) => onChangeGroupVar(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-800"
                >
                  {sheet.variables.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {activeAnalysis === 'regression' && (
              <label className="flex items-center gap-1 text-slate-600">
                <span>{t('spreadsheet.triMode.indepVar')}:</span>
                <select
                  value={spssIndepVarId}
                  onChange={(e) => onChangeIndepVar(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-800"
                >
                  {spssNumericVars.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="button"
              data-testid="spss-run-analysis-btn"
              onClick={() => onRunAnalysis(activeAnalysis)}
              className="ml-auto rounded bg-violet-700 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-violet-800"
            >
              {t('spreadsheet.triMode.runAnalysis')}
            </button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-auto p-3">
            {spssOutputs.length > 0 ? (
              spssOutputs.map((block) => (
                <div
                  key={block.id}
                  className="rounded border border-slate-200 bg-white p-3 shadow-2xs"
                >
                  <div className="mb-1.5 flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-slate-900">{block.title}</div>
                      <div className="text-[10px] text-slate-500">{block.subtitle}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        data-testid="spss-copy-latex-btn"
                        onClick={() => onCopyLatex(block)}
                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {t('spreadsheet.triMode.copyLatex')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveOutput(block.id)}
                        className="px-1 text-xs text-slate-400 hover:text-rose-600"
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[11px] tabular-nums">
                      <thead>
                        <tr className="border-b border-t-2 border-slate-900 text-slate-900">
                          {block.headers.map((h, i) => (
                            <th
                              key={i}
                              className={`whitespace-nowrap px-1.5 py-1 font-semibold ${
                                i === 0 ? 'text-left' : 'text-right'
                              }`}
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="border-b-2 border-slate-900">
                        {block.rows.map((r, rIdx) => (
                          <tr key={rIdx} className="border-b border-slate-100 last:border-b-0">
                            {r.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className={`px-1.5 py-1 ${
                                  cIdx === 0
                                    ? 'text-left font-medium text-slate-800'
                                    : 'whitespace-nowrap text-right font-mono text-slate-700'
                                }`}
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {block.chart && <SpssMiniChartSvg chart={block.chart} />}

                  <p className="mt-2 text-[10px] italic leading-relaxed text-slate-500">
                    Note. {block.footnote}
                  </p>

                  {expandedLatexIds[block.id] && (
                    <div className="mt-2 rounded border border-slate-200 bg-slate-900 p-2">
                      <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
                        <span>LaTeX (booktabs)</span>
                        <button
                          type="button"
                          onClick={() => onToggleLatexExpand(block.id, false)}
                          className="text-slate-300 hover:text-white"
                        >
                          ×
                        </button>
                      </div>
                      <pre
                        data-testid="spss-latex-preview"
                        className="max-h-36 overflow-auto font-mono text-[10px] leading-snug text-emerald-300"
                      >
                        {block.latex}
                      </pre>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="rounded border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500">
                {t('spreadsheet.triMode.noOutputYet')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
