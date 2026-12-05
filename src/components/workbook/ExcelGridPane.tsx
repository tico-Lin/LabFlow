// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v9.1 — Modularized, React.memo-Optimized Excel Freeform Grid Pane
 * Adds: Draggable column width resizing, frozen first column, quick filter,
 * conditional highlighting, right-click context menu (Plot in Graph Studio, Clear, Format, Insert/Delete).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  colIndexToLetters,
  ExcelNumberFormat,
  ExcelSheet,
  formatCellAddress,
} from '../../engines/workbookEngine';
import { useI18n } from '../../i18n/I18nContext';
import { ConditionalHighlightRule } from './workbookTypes';

interface ExcelRowItemProps {
  rowNum: number;
  sheet: ExcelSheet;
  colWidths: Record<number, number>;
  selectedCell: string;
  selectionBounds: { minC: number; maxC: number; minR: number; maxR: number } | null;
  isEditingExcelCell: boolean;
  isSelectingRange: boolean;
  formulaDraft: string;
  freezeFirstCol: boolean;
  condRule: ConditionalHighlightRule | null;
  inlineInputRef: React.RefObject<HTMLInputElement | null>;
  gridContainerRef: React.RefObject<HTMLDivElement | null>;
  onSelectCell: (addr: string, extend: boolean) => void;
  onStartRangeSelect: () => void;
  onExtendRangeSelect: (addr: string) => void;
  onDoubleClickCell: (addr: string, raw: string) => void;
  onChangeDraft: (val: string) => void;
  onCommitCell: (addr: string, raw: string) => void;
  onCancelEdit: (raw: string) => void;
  onMoveSelection: (dCol: number, dRow: number, extend: boolean) => void;
  onContextMenu: (e: React.MouseEvent, addr: string, cIdx: number, rowNum: number) => void;
}

const ExcelRowItem = React.memo<ExcelRowItemProps>(
  ({
    rowNum,
    sheet,
    colWidths,
    selectedCell,
    selectionBounds,
    isEditingExcelCell,
    isSelectingRange,
    formulaDraft,
    freezeFirstCol,
    condRule,
    inlineInputRef,
    gridContainerRef,
    onSelectCell,
    onStartRangeSelect,
    onExtendRangeSelect,
    onDoubleClickCell,
    onChangeDraft,
    onCommitCell,
    onCancelEdit,
    onMoveSelection,
    onContextMenu,
  }) => {
    const rowInRange =
      selectionBounds && rowNum >= selectionBounds.minR && rowNum <= selectionBounds.maxR;

    return (
      <tr className="border-b border-slate-200">
        <td
          className={`sticky left-0 z-10 border-r border-slate-300 px-1.5 py-1 text-center font-mono text-[10px] tabular-nums ${
            rowInRange ? 'bg-emerald-100 font-semibold text-emerald-900' : 'bg-slate-100 text-slate-500'
          }`}
        >
          {rowNum}
        </td>
        {Array.from({ length: sheet.colCount }).map((_, cIdx) => {
          const addr = formatCellAddress(cIdx, rowNum);
          const cell = sheet.cells[addr];
          const evalCell = sheet.evaluated?.[addr];
          const isAnchor = selectedCell === addr;
          const inSelection =
            selectionBounds &&
            cIdx >= selectionBounds.minC &&
            cIdx <= selectionBounds.maxC &&
            rowNum >= selectionBounds.minR &&
            rowNum <= selectionBounds.maxR;
          const isFormula = Boolean(cell?.raw.trim().startsWith('='));
          const hasError = Boolean(evalCell?.error);
          const isNumericVal = typeof evalCell?.value === 'number';
          const isBold = Boolean(cell?.bold);
          const isCondHit =
            condRule &&
            typeof evalCell?.value === 'number' &&
            Number.isFinite(evalCell.value) &&
            (condRule.operator === 'gt'
              ? evalCell.value > condRule.threshold
              : evalCell.value < condRule.threshold);
          const w = colWidths[cIdx] ?? 124;
          const stickyStyle =
            freezeFirstCol && cIdx === 0 ? 'sticky left-10 z-10 shadow-[1px_0_0_#cbd5e1]' : '';

          return (
            <td
              key={addr}
              data-testid={`excel-cell-${addr}`}
              style={{ width: `${w}px`, minWidth: `${w}px` }}
              onContextMenu={(e) => onContextMenu(e, addr, cIdx, rowNum)}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                if (isAnchor && isEditingExcelCell) return;
                e.preventDefault();
                gridContainerRef.current?.focus();
                onSelectCell(addr, e.shiftKey);
                onStartRangeSelect();
              }}
              onMouseEnter={() => {
                if (isSelectingRange) {
                  onExtendRangeSelect(addr);
                }
              }}
              onDoubleClick={() => onDoubleClickCell(addr, cell?.raw ?? '')}
              className={`cursor-cell border-r border-slate-200 px-2 py-1 text-[11px] tabular-nums ${stickyStyle} ${
                isAnchor
                  ? 'bg-emerald-50 ring-2 ring-inset ring-emerald-500'
                  : inSelection
                    ? 'bg-emerald-50/60'
                    : hasError
                      ? 'bg-rose-50 text-rose-700'
                      : isCondHit
                        ? 'bg-amber-50 text-amber-900 font-semibold'
                        : isFormula
                          ? 'bg-cyan-50/40 text-cyan-950'
                          : 'bg-white text-slate-800'
              } ${isNumericVal ? 'text-right font-mono' : 'text-left'} ${
                isBold ? 'font-semibold' : ''
              }`}
            >
              {isAnchor && isEditingExcelCell ? (
                <input
                  ref={inlineInputRef}
                  type="text"
                  data-testid={`excel-inline-input-${addr}`}
                  value={formulaDraft}
                  onChange={(e) => onChangeDraft(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      onCommitCell(addr, formulaDraft);
                      onMoveSelection(0, e.shiftKey ? -1 : 1, false);
                      gridContainerRef.current?.focus();
                    } else if (e.key === 'Tab') {
                      e.preventDefault();
                      onCommitCell(addr, formulaDraft);
                      onMoveSelection(e.shiftKey ? -1 : 1, 0, false);
                      gridContainerRef.current?.focus();
                    } else if (e.key === 'Escape') {
                      onCancelEdit(cell?.raw ?? '');
                      gridContainerRef.current?.focus();
                    }
                  }}
                  onBlur={() => onCommitCell(addr, formulaDraft)}
                  className="w-full bg-white font-mono text-[11px] text-slate-900 focus:outline-none"
                />
              ) : (
                <span className="block min-h-[16px] truncate" title={evalCell?.error ?? undefined}>
                  {evalCell?.display ?? cell?.raw ?? ''}
                </span>
              )}
            </td>
          );
        })}
      </tr>
    );
  }
);

export interface ExcelGridPaneProps {
  sheet: ExcelSheet;
  selectedCell: string;
  selectionBounds: { minC: number; maxC: number; minR: number; maxR: number } | null;
  selectionLabel: string;
  excelRangeStats: {
    count: number;
    numericCount: number;
    sum: number;
    mean: number;
    min: number;
    max: number;
  } | null;
  isEditingExcelCell: boolean;
  isSelectingRange: boolean;
  formulaDraft: string;
  inlineInputRef: React.RefObject<HTMLInputElement | null>;
  gridContainerRef: React.RefObject<HTMLDivElement | null>;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onPaste: (e: React.ClipboardEvent<HTMLDivElement>) => void;
  onSelectCell: (addr: string, extend: boolean) => void;
  onStartRangeSelect: () => void;
  onExtendRangeSelect: (addr: string) => void;
  onDoubleClickCell: (addr: string, raw: string) => void;
  onChangeDraft: (val: string) => void;
  onCommitCell: (addr: string, raw: string) => void;
  onCancelEdit: (raw: string) => void;
  onMoveSelection: (dCol: number, dRow: number, extend: boolean) => void;
  onSetCellFormat: (fmt: ExcelNumberFormat) => void;
  onClearSelected: () => void;
  onPlotExcelInGraphStudio: () => void;
}

export const ExcelGridPane: React.FC<ExcelGridPaneProps> = ({
  sheet,
  selectedCell,
  selectionBounds,
  selectionLabel,
  excelRangeStats,
  isEditingExcelCell,
  isSelectingRange,
  formulaDraft,
  inlineInputRef,
  gridContainerRef,
  onKeyDown,
  onPaste,
  onSelectCell,
  onStartRangeSelect,
  onExtendRangeSelect,
  onDoubleClickCell,
  onChangeDraft,
  onCommitCell,
  onCancelEdit,
  onMoveSelection,
  onSetCellFormat,
  onClearSelected,
  onPlotExcelInGraphStudio,
}) => {
  const { t } = useI18n();
  const [colWidths, setColWidths] = useState<Record<number, number>>({});
  const [freezeFirstCol, setFreezeFirstCol] = useState<boolean>(false);
  const [rowFilter, setRowFilter] = useState<string>('');
  const [condOp, setCondOp] = useState<'none' | 'gt' | 'lt'>('none');
  const [condThreshold, setCondThreshold] = useState<string>('500');
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    addr: string;
  } | null>(null);

  const resizeRef = useRef<{ cIdx: number; startX: number; origW: number } | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const onDown = () => setCtxMenu(null);
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [ctxMenu]);

  const startColResize = (e: React.PointerEvent, cIdx: number) => {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = { cIdx, startX: e.clientX, origW: colWidths[cIdx] ?? 124 };
    const onMove = (ev: PointerEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      const next = Math.max(76, Math.min(360, Math.round(r.origW + (ev.clientX - r.startX))));
      setColWidths((prev) => ({ ...prev, [r.cIdx]: next }));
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

  const visibleRowNums = useMemo(() => {
    const q = rowFilter.trim().toLowerCase();
    const all = Array.from({ length: sheet.rowCount }, (_, i) => i + 1);
    if (!q) return all;
    return all.filter((rowNum) => {
      if (rowNum === 1) return true; // Keep header row visible
      for (let c = 0; c < sheet.colCount; c++) {
        const addr = formatCellAddress(c, rowNum);
        const disp = sheet.evaluated?.[addr]?.display ?? sheet.cells[addr]?.raw ?? '';
        if (String(disp).toLowerCase().includes(q)) return true;
      }
      return false;
    });
  }, [sheet, rowFilter]);

  const handleCellContextMenu = (e: React.MouseEvent, addr: string) => {
    e.preventDefault();
    onSelectCell(addr, false);
    setCtxMenu({
      x: Math.min(e.clientX, window.innerWidth - 220),
      y: Math.min(e.clientY, window.innerHeight - 240),
      addr,
    });
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Compact Pro Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-2.5 py-1 text-[11px]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFreezeFirstCol((f) => !f)}
            className={`border px-1.5 py-0.5 text-[10.5px] font-medium ${
              freezeFirstCol
                ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                : 'border-slate-300 bg-white text-slate-600'
            }`}
          >
            {t('workbookPro.freezeColBtn')}
          </button>
          <input
            type="text"
            value={rowFilter}
            onChange={(e) => setRowFilter(e.target.value)}
            placeholder={t('workbookPro.filterPlaceholder')}
            className="w-32 border border-slate-300 bg-white px-1.5 py-0.5 text-[10.5px] text-slate-700 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[10.5px] text-slate-500">{t('workbookPro.condFmtBtn')}:</span>
          <select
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

      <div
        ref={gridContainerRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        data-testid="excel-grid-container"
        className="flex-1 overflow-auto focus:outline-none select-none"
      >
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-20 bg-slate-100">
            <tr className="border-b border-slate-300">
              <th className="sticky left-0 z-30 w-10 min-w-[40px] border-r border-slate-300 bg-slate-200/70 px-1.5 py-1 text-center font-mono text-[10px] text-slate-500">
                #
              </th>
              {Array.from({ length: sheet.colCount }).map((_, cIdx) => {
                const colInRange =
                  selectionBounds && cIdx >= selectionBounds.minC && cIdx <= selectionBounds.maxC;
                const w = colWidths[cIdx] ?? 124;
                return (
                  <th
                    key={cIdx}
                    style={{ width: `${w}px`, minWidth: `${w}px` }}
                    className={`relative border-r border-slate-300 px-2 py-1 text-center font-mono text-[11px] font-semibold ${
                      freezeFirstCol && cIdx === 0 ? 'sticky left-10 z-20 shadow-[1px_0_0_#cbd5e1]' : ''
                    } ${colInRange ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-700'}`}
                  >
                    {colIndexToLetters(cIdx)}
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      onPointerDown={(e) => startColResize(e, cIdx)}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-emerald-500/60"
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visibleRowNums.map((rowNum) => (
              <ExcelRowItem
                key={rowNum}
                rowNum={rowNum}
                sheet={sheet}
                colWidths={colWidths}
                selectedCell={selectedCell}
                selectionBounds={selectionBounds}
                isEditingExcelCell={isEditingExcelCell}
                isSelectingRange={isSelectingRange}
                formulaDraft={formulaDraft}
                freezeFirstCol={freezeFirstCol}
                condRule={condRule}
                inlineInputRef={inlineInputRef}
                gridContainerRef={gridContainerRef}
                onSelectCell={onSelectCell}
                onStartRangeSelect={onStartRangeSelect}
                onExtendRangeSelect={onExtendRangeSelect}
                onDoubleClickCell={onDoubleClickCell}
                onChangeDraft={onChangeDraft}
                onCommitCell={onCommitCell}
                onCancelEdit={onCancelEdit}
                onMoveSelection={onMoveSelection}
                onContextMenu={handleCellContextMenu}
              />
            ))}
          </tbody>
        </table>
      </div>

      {/* Live Excel Status Bar */}
      <div
        data-testid="excel-status-bar"
        className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1 font-mono text-[10px] text-slate-600 tabular-nums"
      >
        <span className="text-slate-500">{t('spreadsheet.triMode.rangeStatusHint')}</span>
        {excelRangeStats && excelRangeStats.numericCount > 0 ? (
          <div className="flex items-center gap-3 text-slate-800">
            <span>Range: {selectionLabel}</span>
            <span>Count: {excelRangeStats.count}</span>
            <span>Sum: {excelRangeStats.sum.toFixed(4)}</span>
            <span>Mean: {excelRangeStats.mean.toFixed(4)}</span>
            <span>
              Min/Max: {excelRangeStats.min.toFixed(2)} / {excelRangeStats.max.toFixed(2)}
            </span>
          </div>
        ) : (
          <span>Cell: {selectionLabel}</span>
        )}
      </div>

      {/* Right-Click Context Menu */}
      {ctxMenu && (
        <div
          data-testid="excel-context-menu"
          onMouseDown={(e) => e.stopPropagation()}
          style={{ position: 'fixed', left: `${ctxMenu.x}px`, top: `${ctxMenu.y}px`, zIndex: 60 }}
          className="w-48 border border-slate-300 bg-white py-1 text-xs shadow-lg"
        >
          <button
            type="button"
            onClick={() => {
              onPlotExcelInGraphStudio();
              setCtxMenu(null);
            }}
            className="flex w-full px-3 py-1.5 text-left font-semibold text-emerald-800 hover:bg-emerald-50"
          >
            {t('workbookPro.ctxPlotGraph')}
          </button>
          <div className="my-1 border-t border-slate-200" />
          {(['general', 'fixed2', 'percent', 'sci'] as ExcelNumberFormat[]).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => {
                onSetCellFormat(fmt);
                setCtxMenu(null);
              }}
              className="flex w-full px-3 py-1 text-left text-slate-700 hover:bg-slate-100"
            >
              Format: {fmt}
            </button>
          ))}
          <div className="my-1 border-t border-slate-200" />
          <button
            type="button"
            onClick={() => {
              onClearSelected();
              setCtxMenu(null);
            }}
            className="flex w-full px-3 py-1 text-left text-rose-700 hover:bg-rose-50"
          >
            {t('workbookPro.ctxClearCell')}
          </button>
        </div>
      )}
    </div>
  );
};
