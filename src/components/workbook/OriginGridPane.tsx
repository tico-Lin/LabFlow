// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v9.1 — Modularized, React.memo-Optimized Origin Scientific Grid Pane
 * Adds: Draggable column width resizing, sticky frozen first column, quick row filter,
 * conditional numeric highlighting, right-click context menu (Insert/Delete/Sort/Role/Decimals/Plot in Graph Studio).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BloodlineState, SpreadsheetColumn } from '../../engines/corePlatformEngine';
import { computeDescriptives } from '../../engines/statisticsEngine';
import {
  DEFAULT_FDF_PRESETS,
  formatAxisRoleBadge,
  OriginAxisRole,
  OriginColumn,
  OriginSheet,
} from '../../engines/workbookEngine';
import { useI18n } from '../../i18n/I18nContext';
import { ChartSeries, ScientificCanvas } from '../ScientificCanvas';
import { ConditionalHighlightRule, SparklineSvg } from './workbookTypes';

interface OriginRowItemProps {
  rIdx: number;
  columns: OriginColumn[];
  colWidths: Record<string, number>;
  colDecimals: Record<string, number>;
  originBloodlineMode: boolean;
  originRowCount: number;
  freezeFirstCol: boolean;
  condRule: ConditionalHighlightRule | null;
  onDeleteRow: (rIdx: number) => void;
  onCellChange: (colId: string, rIdx: number, raw: string) => void;
  onPaste: (e: React.ClipboardEvent<HTMLInputElement>, cIdx: number, rIdx: number) => void;
  onContextMenu: (e: React.MouseEvent, colId: string, rIdx: number) => void;
  delRowLabel: string;
}

const OriginRowItem = React.memo<OriginRowItemProps>(
  ({
    rIdx,
    columns,
    colWidths,
    colDecimals,
    originBloodlineMode,
    originRowCount,
    freezeFirstCol,
    condRule,
    onDeleteRow,
    onCellChange,
    onPaste,
    onContextMenu,
    delRowLabel,
  }) => {
    return (
      <tr className="group border-b border-slate-100 hover:bg-slate-50/70">
        <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
          <div className="flex items-center justify-between">
            <span>{rIdx + 1}</span>
            {!originBloodlineMode && originRowCount > 2 && (
              <button
                type="button"
                title={delRowLabel}
                onClick={() => onDeleteRow(rIdx)}
                className="text-slate-300 opacity-0 group-hover:opacity-100 hover:text-rose-600"
              >
                ×
              </button>
            )}
          </div>
        </td>
        {columns.map((col, cIdx) => {
          const val = col.values[rIdx];
          const isFormulaCol = Boolean(col.formula?.trim());
          const decimals = colDecimals[col.id] ?? 4;
          const isHighlighted =
            condRule &&
            Number.isFinite(val) &&
            (condRule.operator === 'gt' ? val > condRule.threshold : val < condRule.threshold);
          const stickyStyle =
            freezeFirstCol && cIdx === 0 ? 'sticky left-14 z-10 bg-white shadow-[1px_0_0_#e2e8f0]' : '';
          const w = colWidths[col.id] ?? 150;

          return (
            <td
              key={col.id}
              style={{ width: `${w}px`, minWidth: `${w}px` }}
              onContextMenu={(e) => onContextMenu(e, col.id, rIdx)}
              className={`border-r border-slate-100 px-1 py-0.5 font-mono text-[11px] tabular-nums ${stickyStyle} ${
                isHighlighted
                  ? 'bg-rose-50 text-rose-800 font-semibold'
                  : isFormulaCol
                    ? 'bg-cyan-50/20 text-cyan-900'
                    : 'text-slate-800'
              }`}
            >
              {isFormulaCol || originBloodlineMode ? (
                <span
                  data-testid={`origin-val-${col.id}-${rIdx + 1}`}
                  className="block px-1 text-right"
                >
                  {Number.isFinite(val) ? val.toFixed(decimals) : '—'}
                </span>
              ) : (
                <input
                  type="number"
                  step="any"
                  data-testid={`origin-cell-${col.id}-${rIdx + 1}`}
                  value={Number.isFinite(val) ? val : ''}
                  onPaste={(e) => onPaste(e, cIdx, rIdx)}
                  onChange={(e) => onCellChange(col.id, rIdx, e.target.value)}
                  className="w-full bg-transparent px-1 text-right font-mono text-[11px] text-slate-800 focus:bg-white focus:outline-none"
                />
              )}
            </td>
          );
        })}
      </tr>
    );
  }
);

export interface OriginGridPaneProps {
  sheet: OriginSheet;
  displayedColumns: OriginColumn[];
  originRowCount: number;
  originBloodlineMode: boolean;
  bloodlineState?: BloodlineState | null;
  plotColId: string;
  plotPreviewOpen: boolean;
  fdfDrawerOpen: boolean;
  fdfPresetKey: string;
  fitResult: { modelName: string; rSquared: number; fittedParams: Record<string, number> } | null;
  originPlotSeries: ChartSeries[];
  windowInstanceId: string;
  onCycleAxis: (colId: string) => void;
  onSetAxisRole: (colId: string, role: OriginAxisRole) => void;
  onSortByCol: (colId: string, dir: 'asc' | 'desc') => void;
  onDeleteCol: (colId: string) => void;
  onInsertColAt: (colId: string, side: 'left' | 'right') => void;
  onDeleteRow: (rIdx: number) => void;
  onInsertRowBelow: (rIdx: number) => void;
  onMetaChange: (
    colId: string,
    field: 'longName' | 'units' | 'comments' | 'formula',
    val: string
  ) => void;
  onCellChange: (colId: string, rIdx: number, raw: string) => void;
  onPaste: (e: React.ClipboardEvent<HTMLInputElement>, cIdx: number, rIdx: number) => void;
  onPlotColInGraphStudio: (colId: string) => void;
  onChangeFdfPreset: (key: string, fdf: string) => void;
  onChangeFdfText: (fdf: string) => void;
  onRunFdfFit: () => void;
  onCloseFdfDrawer: () => void;
}

export const OriginGridPane: React.FC<OriginGridPaneProps> = ({
  sheet,
  displayedColumns,
  originRowCount,
  originBloodlineMode,
  bloodlineState,
  plotColId,
  plotPreviewOpen,
  fdfDrawerOpen,
  fdfPresetKey,
  fitResult,
  originPlotSeries,
  windowInstanceId,
  onCycleAxis,
  onSetAxisRole,
  onSortByCol,
  onDeleteCol,
  onInsertColAt,
  onDeleteRow,
  onInsertRowBelow,
  onMetaChange,
  onCellChange,
  onPaste,
  onPlotColInGraphStudio,
  onChangeFdfPreset,
  onChangeFdfText,
  onRunFdfFit,
  onCloseFdfDrawer,
}) => {
  const { t } = useI18n();
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [colDecimals, setColDecimals] = useState<Record<string, number>>({});
  const [freezeFirstCol, setFreezeFirstCol] = useState<boolean>(true);
  const [rowFilter, setRowFilter] = useState<string>('');
  const [condOp, setCondOp] = useState<'none' | 'gt' | 'lt'>('none');
  const [condThreshold, setCondThreshold] = useState<string>('100');
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    colId: string;
    rIdx: number;
  } | null>(null);

  const resizeRef = useRef<{ colId: string; startX: number; origW: number } | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const onDown = () => setCtxMenu(null);
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [ctxMenu]);

  const startColResize = (e: React.PointerEvent, colId: string) => {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = { colId, startX: e.clientX, origW: colWidths[colId] ?? 150 };
    const onMove = (ev: PointerEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      const next = Math.max(96, Math.min(380, Math.round(r.origW + (ev.clientX - r.startX))));
      setColWidths((prev) => ({ ...prev, [r.colId]: next }));
    };
    const onUp = () => {
      resizeRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const condRule: ConditionalHighlightRule | null = useMemo(() => {
    if (condOp === 'none') return null;
    const num = Number(condThreshold);
    if (!Number.isFinite(num)) return null;
    return { operator: condOp, threshold: num };
  }, [condOp, condThreshold]);

  const visibleRowIndices = useMemo(() => {
    const q = rowFilter.trim().toLowerCase();
    const all = Array.from({ length: originRowCount }, (_, i) => i);
    if (!q) return all;
    return all.filter((rIdx) =>
      displayedColumns.some((col) => {
        const v = col.values[rIdx];
        return Number.isFinite(v) && String(v).toLowerCase().includes(q);
      })
    );
  }, [originRowCount, rowFilter, displayedColumns]);

  const handleCellContextMenu = (e: React.MouseEvent, colId: string, rIdx: number) => {
    e.preventDefault();
    setCtxMenu({ x: Math.min(e.clientX, window.innerWidth - 220), y: Math.min(e.clientY, window.innerHeight - 280), colId, rIdx });
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact Pro Grid Controls Strip: Freeze Col 1 | Quick Filter | Conditional Highlight */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-2.5 py-1 text-[11px]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="origin-freeze-col-btn"
              onClick={() => setFreezeFirstCol((f) => !f)}
              className={`border px-1.5 py-0.5 text-[10.5px] font-medium ${
                freezeFirstCol
                  ? 'border-cyan-500 bg-cyan-50 text-cyan-900'
                  : 'border-slate-300 bg-white text-slate-600'
              }`}
            >
              {t('workbookPro.freezeColBtn')}
            </button>
            <input
              type="text"
              data-testid="origin-row-filter-input"
              value={rowFilter}
              onChange={(e) => setRowFilter(e.target.value)}
              placeholder={t('workbookPro.filterPlaceholder')}
              className="w-32 border border-slate-300 bg-white px-1.5 py-0.5 text-[10.5px] text-slate-700 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] text-slate-500">{t('workbookPro.condFmtBtn')}:</span>
            <select
              data-testid="origin-cond-op-select"
              value={condOp}
              onChange={(e) => setCondOp(e.target.value as 'none' | 'gt' | 'lt')}
              className="border border-slate-300 bg-white px-1 py-0.5 text-[10.5px] text-slate-700"
            >
              <option value="none">{t('workbookPro.condClear')}</option>
              <option value="gt">{t('workbookPro.condAbove')}</option>
              <option value="lt">{t('workbookPro.condBelow')}</option>
            </select>
            {condOp !== 'none' && (
              <input
                type="number"
                value={condThreshold}
                onChange={(e) => setCondThreshold(e.target.value)}
                className="w-16 border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-slate-800"
              />
            )}
          </div>
        </div>

        <div className="min-h-[210px] flex-1 overflow-auto">
          {sheet.lastError && (
            <div className="border-b border-rose-200 bg-rose-50 px-3 py-1 text-[11px] text-rose-800">
              {sheet.lastError}
            </div>
          )}
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-20 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className="sticky left-0 z-30 w-14 min-w-[56px] border-r border-slate-200 bg-slate-100 px-2 py-1 text-left font-mono text-[10px] font-semibold text-slate-500">
                  {t('spreadsheet.rowCol')}
                </th>
                {displayedColumns.map((col, cIdx) => {
                  const w = colWidths[col.id] ?? 150;
                  const stickyHead =
                    freezeFirstCol && cIdx === 0 ? 'sticky left-14 z-20 bg-slate-50 shadow-[1px_0_0_#e2e8f0]' : '';
                  return (
                    <th
                      key={col.id}
                      style={{ width: `${w}px`, minWidth: `${w}px` }}
                      onContextMenu={(e) => handleCellContextMenu(e, col.id, 0)}
                      className={`relative border-r border-slate-200 px-2 py-1 text-left font-mono ${stickyHead}`}
                    >
                      <div className="flex items-center justify-between gap-1 pr-1.5">
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] font-semibold text-slate-900">{col.id}</span>
                          <button
                            type="button"
                            data-testid={`origin-axis-${col.id}`}
                            title={t('spreadsheet.triMode.axisCycleTooltip')}
                            onClick={() => onCycleAxis(col.id)}
                            className={`rounded px-1 py-0.5 text-[10px] font-bold ${
                              col.axisRole === 'X'
                                ? 'bg-slate-800 text-white'
                                : col.axisRole === 'Y'
                                  ? 'bg-cyan-100 text-cyan-800'
                                  : col.axisRole === 'yEr±'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-violet-100 text-violet-800'
                            }`}
                          >
                            [{formatAxisRoleBadge(col.axisRole)}]
                          </button>
                        </div>
                        {!originBloodlineMode && (
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              title={t('spreadsheet.triMode.sortAsc')}
                              onClick={() => onSortByCol(col.id, 'asc')}
                              className="rounded px-1 text-[10px] text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              title={t('spreadsheet.triMode.sortDesc')}
                              onClick={() => onSortByCol(col.id, 'desc')}
                              className="rounded px-1 text-[10px] text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                            >
                              ↓
                            </button>
                            {displayedColumns.length > 2 && (
                              <button
                                type="button"
                                title={t('spreadsheet.triMode.delCol')}
                                onClick={() => onDeleteCol(col.id)}
                                className="rounded px-1 text-[10px] text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      {/* Draggable Column Width Handle */}
                      <div
                        role="separator"
                        aria-orientation="vertical"
                        data-testid={`origin-col-resize-${col.id}`}
                        onPointerDown={(e) => startColResize(e, col.id)}
                        className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-cyan-500/60"
                      />
                    </th>
                  );
                })}
              </tr>

              {/* Long Name */}
              <tr className="border-b border-slate-200 bg-amber-50/40">
                <td className="sticky left-0 z-20 border-r border-slate-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  {t('spreadsheet.longName')}
                </td>
                {displayedColumns.map((col, cIdx) => (
                  <td
                    key={col.id}
                    className={`border-r border-slate-200 px-1 py-0.5 ${
                      freezeFirstCol && cIdx === 0 ? 'sticky left-14 z-10 bg-amber-50/90' : ''
                    }`}
                  >
                    <input
                      type="text"
                      value={col.longName}
                      placeholder="Long Name..."
                      disabled={originBloodlineMode}
                      onChange={(e) => onMetaChange(col.id, 'longName', e.target.value)}
                      className="w-full bg-transparent px-1 text-[11px] font-medium text-slate-800 placeholder:text-slate-300 focus:bg-white focus:outline-none"
                    />
                  </td>
                ))}
              </tr>

              {/* Units */}
              <tr className="border-b border-slate-200 bg-amber-50/20">
                <td className="sticky left-0 z-20 border-r border-slate-200 bg-amber-50/80 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  {t('spreadsheet.units')}
                </td>
                {displayedColumns.map((col, cIdx) => (
                  <td
                    key={col.id}
                    className={`border-r border-slate-200 px-1 py-0.5 ${
                      freezeFirstCol && cIdx === 0 ? 'sticky left-14 z-10 bg-amber-50/70' : ''
                    }`}
                  >
                    <input
                      type="text"
                      value={col.units}
                      placeholder="Units..."
                      disabled={originBloodlineMode}
                      onChange={(e) => onMetaChange(col.id, 'units', e.target.value)}
                      className="w-full bg-transparent px-1 font-mono text-[11px] text-slate-600 placeholder:text-slate-300 focus:bg-white focus:outline-none"
                    />
                  </td>
                ))}
              </tr>

              {/* Comments */}
              <tr className="border-b border-slate-200 bg-slate-50/70">
                <td className="sticky left-0 z-20 border-r border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  {t('spreadsheet.triMode.comments')}
                </td>
                {displayedColumns.map((col, cIdx) => (
                  <td
                    key={col.id}
                    className={`border-r border-slate-200 px-1 py-0.5 ${
                      freezeFirstCol && cIdx === 0 ? 'sticky left-14 z-10 bg-slate-50' : ''
                    }`}
                  >
                    <input
                      type="text"
                      value={col.comments}
                      placeholder="Comments..."
                      disabled={originBloodlineMode}
                      onChange={(e) => onMetaChange(col.id, 'comments', e.target.value)}
                      className="w-full bg-transparent px-1 text-[10px] text-slate-500 placeholder:text-slate-300 focus:bg-white focus:outline-none"
                    />
                  </td>
                ))}
              </tr>

              {/* Sparklines */}
              <tr className="border-b border-slate-200 bg-white">
                <td className="sticky left-0 z-20 border-r border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  {t('spreadsheet.sparkline')}
                </td>
                {displayedColumns.map((col, cIdx) => (
                  <td
                    key={col.id}
                    className={`border-r border-slate-200 px-2 py-0.5 ${
                      freezeFirstCol && cIdx === 0 ? 'sticky left-14 z-10 bg-white' : ''
                    }`}
                  >
                    <SparklineSvg values={col.values} />
                  </td>
                ))}
              </tr>

              {/* F(x)= Formula Row */}
              <tr className="border-b border-slate-300 bg-cyan-50/40">
                <td className="sticky left-0 z-20 border-r border-slate-200 bg-cyan-50 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-800">
                  F(x)=
                </td>
                {displayedColumns.map((col, cIdx) => (
                  <td
                    key={col.id}
                    className={`border-r border-slate-200 px-1 py-0.5 ${
                      freezeFirstCol && cIdx === 0 ? 'sticky left-14 z-10 bg-cyan-50/90' : ''
                    }`}
                  >
                    <input
                      type="text"
                      data-testid={`origin-formula-${col.id}`}
                      value={col.formula ?? ''}
                      disabled={originBloodlineMode}
                      placeholder={t('spreadsheet.rawNumericPlaceholder')}
                      onChange={(e) => onMetaChange(col.id, 'formula', e.target.value)}
                      className="w-full rounded border border-transparent bg-transparent px-1 font-mono text-[11px] text-cyan-900 placeholder:text-slate-400 focus:border-cyan-400 focus:bg-white focus:outline-none"
                    />
                  </td>
                ))}
              </tr>
            </thead>

            <tbody>
              {visibleRowIndices.map((rIdx) => (
                <OriginRowItem
                  key={rIdx}
                  rIdx={rIdx}
                  columns={displayedColumns}
                  colWidths={colWidths}
                  colDecimals={colDecimals}
                  originBloodlineMode={originBloodlineMode}
                  originRowCount={originRowCount}
                  freezeFirstCol={freezeFirstCol}
                  condRule={condRule}
                  onDeleteRow={onDeleteRow}
                  onCellChange={onCellChange}
                  onPaste={onPaste}
                  onContextMenu={handleCellContextMenu}
                  delRowLabel={t('spreadsheet.triMode.delRow')}
                />
              ))}
            </tbody>

            {/* Live Column Summary Statistics Footer */}
            <tfoot className="sticky bottom-0 z-10 border-t border-slate-300 bg-slate-100/95">
              <tr>
                <td className="sticky left-0 z-20 border-r border-slate-200 bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">
                  {t('spreadsheet.triMode.statsSummaryRow')}
                </td>
                {displayedColumns.map((col) => {
                  const d = computeDescriptives(col.values);
                  return (
                    <td
                      key={col.id}
                      className="border-r border-slate-200 px-2 py-1 font-mono text-[10px] text-slate-600 tabular-nums"
                    >
                      {d.nValid > 0 ? (
                        <span className="block truncate">
                          n={d.nValid} · μ={d.mean.toFixed(2)} · σ={d.sd.toFixed(2)}
                        </span>
                      ) : (
                        <span className="text-slate-400">n=0</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Collapsible Origin Plot Preview Strip (hidden by default on blank sheets) */}
        {(plotPreviewOpen || fdfDrawerOpen) &&
          (() => {
            const xMeta = displayedColumns[0];
            const yMeta = displayedColumns.find((c) => c.id === plotColId) ?? displayedColumns[1];
            const xTitle = xMeta?.longName?.trim() || xMeta?.id || 'X';
            const yTitle = yMeta?.longName?.trim() || yMeta?.id || 'Y';
            const sheetLabel =
              originBloodlineMode && bloodlineState ? bloodlineState.sampleCode : sheet.name;
            return (
              <div
                data-testid="origin-plot-preview-strip"
                className="shrink-0 border-t border-slate-200 bg-white px-2.5 py-1.5"
              >
                <ScientificCanvas
                  title={`${sheetLabel} · ${yTitle} vs ${xTitle}`}
                  xLabel={`${xTitle}${xMeta?.units ? ` (${xMeta.units})` : ''}`}
                  yLabel={`${yTitle}${yMeta?.units ? ` (${yMeta.units})` : ''}`}
                  compact
                  exportButtonTestId={`sheet-export-svg-${windowInstanceId}`}
                  height={146}
                  series={originPlotSeries}
                />
              </div>
            );
          })()}
      </div>

      {/* Collapsible Origin .fdf Fit Drawer */}
      {fdfDrawerOpen && (
        <div
          data-testid="origin-fdf-drawer"
          className="flex w-full flex-col gap-2 overflow-y-auto border-t border-slate-200 bg-slate-50 p-3 lg:w-72 lg:border-l lg:border-t-0"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">{t('spreadsheet.fdfLabel')}</span>
            <button
              type="button"
              onClick={onCloseFdfDrawer}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              ×
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <select
              value={fdfPresetKey}
              onChange={(e) => {
                const key = e.target.value;
                const preset = DEFAULT_FDF_PRESETS[key];
                if (preset) onChangeFdfPreset(key, preset.fdf);
              }}
              className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
            >
              {Object.entries(DEFAULT_FDF_PRESETS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="origin-run-fdf-btn"
              onClick={onRunFdfFit}
              className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
            >
              {t('spreadsheet.triMode.runFdfFit')}
            </button>
          </div>
          <textarea
            rows={6}
            value={sheet.fdfText}
            onChange={(e) => onChangeFdfText(e.target.value)}
            className="w-full rounded border border-slate-300 bg-white p-2 font-mono text-[11px] text-slate-800"
          />
          {fitResult && (
            <div className="rounded border border-slate-200 bg-white p-2">
              <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-800">
                <span>{fitResult.modelName}</span>
                <span className="font-mono text-emerald-700">
                  R² = {fitResult.rSquared.toFixed(5)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1 font-mono text-[10px] text-slate-600">
                {Object.entries(fitResult.fittedParams).map(([pName, pVal]) => (
                  <div
                    key={pName}
                    className="flex justify-between rounded bg-slate-50 px-1.5 py-0.5"
                  >
                    <span>{pName}</span>
                    <span className="font-semibold text-slate-900">{Number(pVal).toFixed(4)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Right-Click Context Menu */}
      {ctxMenu && (
        <div
          data-testid="origin-context-menu"
          onMouseDown={(e) => e.stopPropagation()}
          style={{ position: 'fixed', left: `${ctxMenu.x}px`, top: `${ctxMenu.y}px`, zIndex: 60 }}
          className="w-52 border border-slate-300 bg-white py-1 text-xs shadow-lg"
        >
          <button
            type="button"
            data-testid="ctx-plot-graph-btn"
            onClick={() => {
              onPlotColInGraphStudio(ctxMenu.colId);
              setCtxMenu(null);
            }}
            className="flex w-full items-center px-3 py-1.5 text-left font-semibold text-cyan-800 hover:bg-cyan-50"
          >
            {t('workbookPro.ctxPlotGraph')} ({ctxMenu.colId})
          </button>
          <div className="my-1 border-t border-slate-200" />
          <button
            type="button"
            onClick={() => {
              onInsertColAt(ctxMenu.colId, 'left');
              setCtxMenu(null);
            }}
            className="flex w-full px-3 py-1 text-left text-slate-700 hover:bg-slate-100"
          >
            {t('workbookPro.ctxInsertColLeft')}
          </button>
          <button
            type="button"
            onClick={() => {
              onInsertColAt(ctxMenu.colId, 'right');
              setCtxMenu(null);
            }}
            className="flex w-full px-3 py-1 text-left text-slate-700 hover:bg-slate-100"
          >
            {t('workbookPro.ctxInsertColRight')}
          </button>
          <button
            type="button"
            onClick={() => {
              onInsertRowBelow(ctxMenu.rIdx);
              setCtxMenu(null);
            }}
            className="flex w-full px-3 py-1 text-left text-slate-700 hover:bg-slate-100"
          >
            {t('workbookPro.ctxInsertRow')}
          </button>
          <div className="my-1 border-t border-slate-200" />
          <button
            type="button"
            onClick={() => {
              onSortByCol(ctxMenu.colId, 'asc');
              setCtxMenu(null);
            }}
            className="flex w-full px-3 py-1 text-left text-slate-700 hover:bg-slate-100"
          >
            {t('workbookPro.ctxSortAsc')}
          </button>
          <button
            type="button"
            onClick={() => {
              onSortByCol(ctxMenu.colId, 'desc');
              setCtxMenu(null);
            }}
            className="flex w-full px-3 py-1 text-left text-slate-700 hover:bg-slate-100"
          >
            {t('workbookPro.ctxSortDesc')}
          </button>
          <div className="my-1 border-t border-slate-200" />
          <div className="px-3 py-1 text-[10px] font-semibold text-slate-500">
            {t('workbookPro.ctxRolePrefix')}
          </div>
          <div className="flex gap-1 px-3 pb-1">
            {(['X', 'Y', 'yEr±', 'Z', 'L'] as OriginAxisRole[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  onSetAxisRole(ctxMenu.colId, r);
                  setCtxMenu(null);
                }}
                className="border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] hover:bg-slate-200"
              >
                {r}
              </button>
            ))}
          </div>
          <div className="px-3 py-1 text-[10px] font-semibold text-slate-500">
            {t('workbookPro.ctxDecimalsPrefix')}
          </div>
          <div className="flex gap-1 px-3 pb-1">
            {[0, 2, 4].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setColDecimals((prev) => ({ ...prev, [ctxMenu.colId]: d }));
                  setCtxMenu(null);
                }}
                className="border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-[10px] hover:bg-slate-200"
              >
                .{d}
              </button>
            ))}
          </div>
          {!originBloodlineMode && displayedColumns.length > 2 && (
            <>
              <div className="my-1 border-t border-slate-200" />
              <button
                type="button"
                onClick={() => {
                  onDeleteCol(ctxMenu.colId);
                  setCtxMenu(null);
                }}
                className="flex w-full px-3 py-1 text-left text-rose-700 hover:bg-rose-50"
              >
                {t('workbookPro.ctxDeleteCol')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
