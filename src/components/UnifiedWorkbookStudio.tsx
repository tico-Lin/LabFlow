// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BloodlineState,
  exportColumnsToIeeeCsv,
  fitOriginFdfModel,
  parseIeeeCsvToColumns,
  parseOriginFdf,
  SpreadsheetColumn,
} from '../engines/corePlatformEngine';
import {
  computeCorrelationMatrix,
  computeDescriptives,
  computeIndependentTTest,
  computeOneWayAnova,
  computeSimpleLinearRegression,
  formatStatsResultToLatex,
  isMissingValue,
} from '../engines/statisticsEngine';
import {
  applyTsvPasteToExcel,
  applyTsvPasteToOrigin,
  colIndexToLetters,
  computeExcelRangeStats,
  createBlankExcelSheet,
  createBlankOriginSheet,
  createBlankSpssSheet,
  createBlankUnifiedWorkbook,
  createBudgetCalcTemplateWorkbook,
  createDefaultUnifiedWorkbook,
  createGenericCurveTemplateWorkbook,
  createMultiGroupStatsTemplateWorkbook,
  DEFAULT_FDF_PRESETS,
  deserializeWorkbookJson,
  evaluateWorkbook,
  ExcelNumberFormat,
  ExcelSheet,
  fillDownExcelRange,
  formatAxisRoleBadge,
  formatCellAddress,
  generateNumericSeries,
  nextAxisRole,
  normalizeRangeBounds,
  OriginAxisRole,
  OriginSheet,
  parseCellAddress,
  parseTsvBlock,
  promoteExcelRangeToOrigin,
  promoteExcelRangeToSpss,
  promoteOriginToSpss,
  serializeExcelRangeToTsv,
  serializeWorkbookJson,
  SheetKind,
  SpssMeasure,
  SpssSheet,
  SpssVariable,
  UnifiedWorkbook,
  WorkbookSheet,
} from '../engines/workbookEngine';
import type { GraphDispatchPayload } from '../engines/graphStudioEngine';
import type { WorkbookImportPayload } from '../engines/pipelineRegistryEngine';
import { publishLabAsset } from '../engines/labAssetBus';
import { escapeXmlHtml } from '../engines/authoringStudioEngine';
import { useI18n } from '../i18n/I18nContext';
import type { ExternalWorkbenchPlotPayload } from './MdiSubWindowHost';
import {
  FORMULA_CATALOG,
  SheetModeBadge,
  SpssAnalysisKind,
  SpssOutputBlock,
} from './workbook/workbookTypes';
import { OriginGridPane } from './workbook/OriginGridPane';
import { ExcelGridPane } from './workbook/ExcelGridPane';
import { SpssGridPane } from './workbook/SpssGridPane';
import type { LabVaultFile } from '../engines/labFileVault';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';

export interface UnifiedWorkbookStudioProps {
  windowInstanceId?: string;
  initialPreset?: 'demo' | 'blank';
  bloodlineState?: BloodlineState | null;
  onPlotInWorkbench?: (payload: ExternalWorkbenchPlotPayload) => void;
  onPlotInGraphStudio?: (payload: GraphDispatchPayload) => void;
  externalTableImport?: WorkbookImportPayload | null;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}

const STORAGE_PREFIX = 'labflow.v84.workbook.';

function loadInitialWorkbook(
  windowInstanceId: string,
  initialPreset: 'demo' | 'blank'
): UnifiedWorkbook {
  try {
    const saved = localStorage.getItem(`${STORAGE_PREFIX}${windowInstanceId}`);
    if (saved) {
      const parsed = deserializeWorkbookJson(saved);
      if (parsed) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return initialPreset === 'blank'
    ? createBlankUnifiedWorkbook(`Workbook (${windowInstanceId})`)
    : createDefaultUnifiedWorkbook();
}

function fmtNum(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

function fmtPValue(p: number): string {
  if (!Number.isFinite(p)) return '—';
  if (p < 0.0001) return '< .0001';
  return p.toFixed(4);
}

export const UnifiedWorkbookStudio: React.FC<UnifiedWorkbookStudioProps> = ({
  windowInstanceId = 'spreadsheet',
  initialPreset = 'demo',
  bloodlineState,
  onPlotInWorkbench,
  onPlotInGraphStudio,
  externalTableImport = null,
  incomingVaultFile = null,
}) => {
  const { t } = useI18n();
  const [workbook, setWorkbook] = useState<UnifiedWorkbook>(() =>
    loadInitialWorkbook(windowInstanceId, initialPreset)
  );
  const [undoStack, setUndoStack] = useState<UnifiedWorkbook[]>([]);
  const [redoStack, setRedoStack] = useState<UnifiedWorkbook[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const lastVaultNonceRef = useRef<number>(0);
  const isDirtyRef = useRef<boolean>(false);

  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastVaultNonceRef.current) return;
    lastVaultNonceRef.current = incomingVaultFile.nonce;
    const vf = incomingVaultFile.file;
    const text = vf.textContent ?? (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
    if (!text.trim()) return;
    const lower = vf.name.toLowerCase();
    if (
      lower.endsWith('.lfwb.json') ||
      lower.endsWith('.lfwb') ||
      lower.endsWith('.h5') ||
      lower.endsWith('.hdf5') ||
      lower.endsWith('.nxs') ||
      lower.endsWith('.json')
    ) {
      const parsed = deserializeWorkbookJson(text);
      if (parsed) {
        setWorkbook(parsed);
        setNotice(t('fileManager.reopenedNotice', { name: vf.name }));
        return;
      }
    }
    if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
      const cols = parseIeeeCsvToColumns(text);
      if (cols.length > 0) {
        const newSheetId = `sheet-vault-${Date.now().toString(36)}`;
        const originSheet: OriginSheet = {
          id: newSheetId,
          kind: 'origin',
          name: vf.name.replace(/\.[^.]+$/, '').slice(0, 28),
          columns: cols,
          fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
        };
        setWorkbook((prev) => ({
          ...prev,
          sheets: [...prev.sheets, originSheet],
          activeSheetId: newSheetId,
        }));
        setNotice(t('fileManager.reopenedNotice', { name: vf.name }));
      }
    }
  }, [incomingVaultFile, t]);

  // Origin UI state (bottom plot preview hidden by default on blank sheets for 100% table height)
  const [originBloodlineMode, setOriginBloodlineMode] = useState(false);
  const [plotPreviewOpen, setPlotPreviewOpen] = useState<boolean>(initialPreset === 'demo');
  const [fdfDrawerOpen, setFdfDrawerOpen] = useState(false);
  const [fdfPresetKey, setFdfPresetKey] = useState<string>('GaussAmp');
  const [fitResult, setFitResult] = useState<{
    modelName: string;
    fittedParams: Record<string, number>;
    rSquared: number;
    yPred: number[];
  } | null>(null);
  const [plotColId, setPlotColId] = useState<string>('Col_B');
  const [seriesPopoverOpen, setSeriesPopoverOpen] = useState(false);
  const [seriesTargetCol, setSeriesTargetCol] = useState<string>('Col_A');
  const [seriesStart, setSeriesStart] = useState<string>('0');
  const [seriesStep, setSeriesStep] = useState<string>('0.5');
  const [seriesCount, setSeriesCount] = useState<string>('20');
  const [seriesMode, setSeriesMode] = useState<'linear' | 'log'>('linear');

  // Consolidated menu popovers
  const [fileMenuOpen, setFileMenuOpen] = useState<boolean>(false);
  const [crossRefMenuOpen, setCrossRefMenuOpen] = useState<boolean>(false);
  const [convertMenuOpen, setConvertMenuOpen] = useState<boolean>(false);

  // Excel UI state (full multi-cell selection + keyboard navigation + inline edit)
  const [selectedCell, setSelectedCell] = useState<string>('A1');
  const [selectionEnd, setSelectionEnd] = useState<string>('A1');
  const [isSelectingRange, setIsSelectingRange] = useState<boolean>(false);
  const [isEditingExcelCell, setIsEditingExcelCell] = useState<boolean>(false);
  const [formulaDraft, setFormulaDraft] = useState<string>('');
  const excelInlineInputRef = useRef<HTMLInputElement | null>(null);
  const excelGridContainerRef = useRef<HTMLDivElement | null>(null);

  // SPSS UI state
  const [spssSubView, setSpssSubView] = useState<'data' | 'variable'>('data');
  const [showValueLabels, setShowValueLabels] = useState<boolean>(true);
  const [analyzeMenuOpen, setAnalyzeMenuOpen] = useState<boolean>(false);
  const [outputViewerOpen, setOutputViewerOpen] = useState<boolean>(false);
  const [activeAnalysis, setActiveAnalysis] = useState<SpssAnalysisKind>('anova');
  const [spssDepVarId, setSpssDepVarId] = useState<string>('');
  const [spssGroupVarId, setSpssGroupVarId] = useState<string>('');
  const [spssIndepVarId, setSpssIndepVarId] = useState<string>('');
  const [spssOutputs, setSpssOutputs] = useState<SpssOutputBlock[]>([]);
  const [expandedLatexIds, setExpandedLatexIds] = useState<Record<string, boolean>>({});

  // Tab rename state (no window.prompt)
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');

  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const crossRefMenuRef = useRef<HTMLDivElement | null>(null);
  const convertMenuRef = useRef<HTMLDivElement | null>(null);
  const analyzeMenuRef = useRef<HTMLDivElement | null>(null);
  const seriesPopoverRef = useRef<HTMLDivElement | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSheet = useMemo<WorkbookSheet>(() => {
    return workbook.sheets.find((s) => s.id === workbook.activeSheetId) ?? workbook.sheets[0];
  }, [workbook]);

  // Auto-save workbook to localStorage once modified
  useEffect(() => {
    if (!isDirtyRef.current) return;
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${windowInstanceId}`, serializeWorkbookJson(workbook));
    } catch {
      // ignore quota errors
    }
  }, [workbook, windowInstanceId]);

  // Release range drag on global mouseup
  useEffect(() => {
    if (!isSelectingRange) return;
    const onUp = () => setIsSelectingRange(false);
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, [isSelectingRange]);

  // Close popovers on outside click
  useEffect(() => {
    if (!analyzeMenuOpen && !seriesPopoverOpen && !fileMenuOpen && !crossRefMenuOpen && !convertMenuOpen) return;
    const onDocClick = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (fileMenuRef.current && !fileMenuRef.current.contains(target)) {
        setFileMenuOpen(false);
      }
      if (crossRefMenuRef.current && !crossRefMenuRef.current.contains(target)) {
        setCrossRefMenuOpen(false);
      }
      if (convertMenuRef.current && !convertMenuRef.current.contains(target)) {
        setConvertMenuOpen(false);
      }
      if (analyzeMenuRef.current && !analyzeMenuRef.current.contains(target)) {
        setAnalyzeMenuOpen(false);
      }
      if (seriesPopoverRef.current && !seriesPopoverRef.current.contains(target)) {
        setSeriesPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [analyzeMenuOpen, seriesPopoverOpen, fileMenuOpen, crossRefMenuOpen, convertMenuOpen]);

  // Sync Excel formula bar draft when active sheet or selected cell changes
  useEffect(() => {
    if (activeSheet.kind === 'excel') {
      setFormulaDraft(activeSheet.cells[selectedCell]?.raw ?? '');
    }
  }, [activeSheet, selectedCell]);

  // Focus inline Excel input when entering edit mode
  useEffect(() => {
    if (isEditingExcelCell && excelInlineInputRef.current) {
      excelInlineInputRef.current.focus();
    }
  }, [isEditingExcelCell, selectedCell]);

  // Keep valid Origin plotColId & seriesTargetCol
  useEffect(() => {
    if (activeSheet.kind === 'origin') {
      const cols =
        originBloodlineMode && bloodlineState?.spreadsheetColumns?.length
          ? bloodlineState.spreadsheetColumns
          : activeSheet.evaluatedColumns ?? activeSheet.columns;
      if (cols.length > 0 && !cols.some((c) => c.id === plotColId)) {
        const yCol = cols.find((c) => c.axisRole === 'Y') ?? cols[cols.length - 1];
        setPlotColId(yCol.id);
      }
      if (cols.length > 0 && !cols.some((c) => c.id === seriesTargetCol)) {
        setSeriesTargetCol(cols[0].id);
      }
    }
  }, [activeSheet, originBloodlineMode, bloodlineState, plotColId, seriesTargetCol]);

  // Keep valid SPSS variable selectors
  useEffect(() => {
    if (activeSheet.kind !== 'spss') return;
    const numericVars = activeSheet.variables.filter((v) => v.type === 'Numeric');
    const scaleVars = numericVars.filter((v) => v.measure === 'Scale');
    const groupVars = activeSheet.variables.filter(
      (v) => v.measure === 'Nominal' || v.measure === 'Ordinal'
    );
    if (!activeSheet.variables.some((v) => v.id === spssDepVarId)) {
      setSpssDepVarId(scaleVars[0]?.id ?? numericVars[0]?.id ?? '');
    }
    if (!activeSheet.variables.some((v) => v.id === spssGroupVarId)) {
      const preferredGroup =
        groupVars.find((v) => v.type === 'Numeric') ??
        groupVars.find((v) => v.id !== (scaleVars[0]?.id ?? '')) ??
        activeSheet.variables[0];
      setSpssGroupVarId(preferredGroup?.id ?? '');
    }
    if (!activeSheet.variables.some((v) => v.id === spssIndepVarId)) {
      setSpssIndepVarId(scaleVars[1]?.id ?? numericVars[1]?.id ?? numericVars[0]?.id ?? '');
    }
  }, [activeSheet, spssDepVarId, spssGroupVarId, spssIndepVarId]);

  const mutateWorkbook = useCallback(
    (updater: (prev: UnifiedWorkbook) => UnifiedWorkbook, pushHistory = true) => {
      isDirtyRef.current = true;
      setWorkbook((prev) => {
        const next = evaluateWorkbook(updater(prev));
        if (pushHistory) {
          setUndoStack((hist) => [...hist.slice(-39), prev]);
          setRedoStack([]);
        }
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((hist) => {
      if (hist.length === 0) return hist;
      const previous = hist[hist.length - 1];
      setWorkbook((curr) => {
        setRedoStack((r) => [...r.slice(-39), curr]);
        isDirtyRef.current = true;
        return evaluateWorkbook(previous);
      });
      return hist.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((hist) => {
      if (hist.length === 0) return hist;
      const next = hist[hist.length - 1];
      setWorkbook((curr) => {
        setUndoStack((u) => [...u.slice(-39), curr]);
        isDirtyRef.current = true;
        return evaluateWorkbook(next);
      });
      return hist.slice(0, -1);
    });
  }, []);

  const updateActiveSheet = useCallback(
    <T extends WorkbookSheet>(updater: (sheet: T) => T, pushHistory = true) => {
      mutateWorkbook(
        (prev) => ({
          ...prev,
          sheets: prev.sheets.map((s) => (s.id === prev.activeSheetId ? updater(s as T) : s)),
        }),
        pushHistory
      );
    },
    [mutateWorkbook]
  );

  // ============================================================================
  // Workbook-Level File Actions (Blank / Demo / Save JSON / Load JSON)
  // ============================================================================

  const handleResetToBlank = () => {
    setFitResult(null);
    setSpssOutputs([]);
    setOriginBloodlineMode(false);
    setPlotPreviewOpen(false);
    setFdfDrawerOpen(false);
    setSelectedCell('A1');
    setSelectionEnd('A1');
    setFileMenuOpen(false);
    mutateWorkbook(() => createBlankUnifiedWorkbook(`Workbook (${windowInstanceId})`));
  };

  const handleLoadTemplate = (templateKind: 'curve' | 'budget' | 'stats') => {
    setFitResult(null);
    setSpssOutputs([]);
    setOriginBloodlineMode(false);
    setPlotPreviewOpen(false);
    setFdfDrawerOpen(false);
    setSelectedCell('A1');
    setSelectionEnd('A1');
    setFileMenuOpen(false);
    const tpl =
      templateKind === 'curve'
        ? createGenericCurveTemplateWorkbook()
        : templateKind === 'budget'
        ? createBudgetCalcTemplateWorkbook()
        : createMultiGroupStatsTemplateWorkbook();
    mutateWorkbook(() => tpl);
    const name =
      templateKind === 'curve'
        ? t('spreadsheet.triMode.tplScientificCurve')
        : templateKind === 'budget'
        ? t('spreadsheet.triMode.tplBudgetCalc')
        : t('spreadsheet.triMode.tplMultiGroupStats');
    setNotice(t('spreadsheet.triMode.templateLoadedNotice', { name }));
  };

  const handleToggleWorkspaceDataImport = () => {
    setFileMenuOpen(false);
    const next = !originBloodlineMode;
    setOriginBloodlineMode(next);
    if (next) {
      const originTab = workbook.sheets.find((s) => s.kind === 'origin');
      if (originTab && activeSheet.id !== originTab.id) {
        setWorkbook((prev) => ({ ...prev, activeSheetId: originTab.id }));
      }
      setNotice(t('spreadsheet.triMode.workspaceDataImportedNotice'));
    }
  };

  const handleSaveWorkbookJson = () => {
    const json = serializeWorkbookJson(workbook);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workbook.title.toLowerCase().replace(/[^a-z0-9_-]+/g, '_')}.lfwb.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(t('spreadsheet.triMode.workbookSavedNotice'));
  };

  const handleLoadWorkbookJson = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const loaded = deserializeWorkbookJson(text);
      if (loaded) {
        setFitResult(null);
        mutateWorkbook(() => loaded);
        setNotice(
          t('spreadsheet.triMode.workbookLoadedNotice', {
            title: loaded.title,
            count: loaded.sheets.length,
          })
        );
      }
    };
    reader.readAsText(file);
    ev.target.value = '';
  };

  const handlePublishTableToAssetBus = () => {
    let headers: string[] = [];
    let rows: string[][] = [];
    let title = `${activeSheet.name} Table`;

    if (activeSheet.kind === 'origin') {
      const cols = originDisplayedColumns.slice(0, 8);
      headers = cols.map((c) => (c.units ? `${c.longName || c.id} (${c.units})` : c.longName || c.id));
      const maxR = Math.min(12, Math.max(0, ...cols.map((c) => c.values.length)));
      for (let r = 0; r < maxR; r++) {
        rows.push(
          cols.map((c) => {
            const v = c.values[r];
            return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(3).replace(/\.?0+$/, '') : '—';
          })
        );
      }
      title = `Origin · ${activeSheet.name}`;
    } else if (activeSheet.kind === 'excel') {
      const maxCols = Math.min(8, activeSheet.colCount);
      const maxRows = Math.min(12, activeSheet.rowCount);
      const evalCells = activeSheet.evaluated ?? {};
      const cellStr = (r: number, c: number) => {
        const addr = formatCellAddress(r, c);
        const ev = evalCells[addr];
        if (ev && ev.display !== undefined && ev.display !== '') return String(ev.display);
        return activeSheet.cells[addr]?.raw ?? '';
      };
      headers = Array.from({ length: maxCols }, (_, c) => cellStr(0, c) || colIndexToLetters(c));
      for (let r = 1; r < maxRows; r++) {
        const rowVals = Array.from({ length: maxCols }, (_, c) => cellStr(r, c));
        if (rowVals.some((v) => v.trim() !== '')) rows.push(rowVals);
      }
      title = `Excel · ${activeSheet.name}`;
    } else if (activeSheet.kind === 'spss') {
      if (spssOutputs.length > 0) {
        const latestOut = spssOutputs[0];
        headers = latestOut.headers;
        rows = latestOut.rows.slice(0, 12).map((row) => row.map((v) => String(v)));
        title = `SPSS APA · ${latestOut.title}`;
      } else {
        const vars = activeSheet.variables.slice(0, 8);
        headers = vars.map((v) => v.label || v.name);
        rows = activeSheet.rows.slice(0, 12).map((row) =>
          vars.map((v) => {
            const val = row[v.id];
            return val === null || val === undefined || val === '' ? '—' : String(val);
          })
        );
        title = `SPSS · ${activeSheet.name}`;
      }
    }

    if (headers.length === 0) {
      headers = ['Column A', 'Column B'];
      rows = [['—', '—']];
    }

    const thHtml = headers
      .map(
        (h) =>
          `<th style="border-top:2px solid #0f172a;border-bottom:1px solid #0f172a;padding:5px 8px;text-align:left;background:#f8fafc;">${escapeXmlHtml(h)}</th>`
      )
      .join('');
    const trHtml = rows
      .map((r, rIdx) => {
        const bottom = rIdx === rows.length - 1 ? 'border-bottom:2px solid #0f172a;' : 'border-bottom:1px solid #e2e8f0;';
        return `<tr>${r
          .map((c) => `<td style="${bottom}padding:4px 8px;">${escapeXmlHtml(c)}</td>`)
          .join('')}</tr>`;
      })
      .join('');
    const htmlTable = `<table style="width:100%;border-collapse:collapse;font-size:12px;margin:8px 0;"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table>`;

    const asset = publishLabAsset({
      id: 'table-latest',
      kind: 'table_html',
      title,
      sourceTool: 'Workbook Studio',
      content: htmlTable,
    });
    setNotice(t('assetBus.publishedNotice', { title: asset.title, version: asset.version }));
  };

  // ============================================================================
  // Origin Handlers
  // ============================================================================

  const originDisplayedColumns = useMemo<SpreadsheetColumn[]>(() => {
    if (activeSheet.kind !== 'origin') return [];
    if (originBloodlineMode && bloodlineState?.spreadsheetColumns?.length) {
      return bloodlineState.spreadsheetColumns;
    }
    return activeSheet.evaluatedColumns ?? activeSheet.columns;
  }, [activeSheet, originBloodlineMode, bloodlineState]);

  const handleOriginCellChange = (colId: string, rowIdx: number, raw: string) => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    const trimmed = raw.trim();
    const num = trimmed === '' ? NaN : Number(trimmed);
    if (trimmed !== '' && !Number.isFinite(num)) return;
    updateActiveSheet<OriginSheet>((sheet) => ({
      ...sheet,
      columns: sheet.columns.map((c) => {
        if (c.id !== colId) return c;
        const vals = [...c.values];
        while (vals.length <= rowIdx) vals.push(NaN);
        vals[rowIdx] = num;
        return { ...c, values: vals };
      }),
    }));
  };

  const handleOriginPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    colIdx: number,
    rowIdx: number
  ) => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    const text = e.clipboardData.getData('text/plain');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;
    e.preventDefault();
    const grid = parseTsvBlock(text);
    updateActiveSheet<OriginSheet>((sheet) => applyTsvPasteToOrigin(sheet, colIdx, rowIdx, text));
    setNotice(
      t('spreadsheet.triMode.pastedNotice', {
        rows: grid.length,
        cols: Math.max(...grid.map((r) => r.length), 1),
      })
    );
  };

  const handleOriginMetaChange = (
    colId: string,
    field: 'longName' | 'units' | 'comments' | 'formula',
    val: string
  ) => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    updateActiveSheet<OriginSheet>((sheet) => ({
      ...sheet,
      columns: sheet.columns.map((c) => (c.id === colId ? { ...c, [field]: val } : c)),
    }));
  };

  const handleOriginCycleAxis = (colId: string) => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    updateActiveSheet<OriginSheet>((sheet) => ({
      ...sheet,
      columns: sheet.columns.map((c) =>
        c.id === colId ? { ...c, axisRole: nextAxisRole(c.axisRole) } : c
      ),
    }));
  };

  const handleOriginSetAxisRole = (colId: string, role: OriginAxisRole) => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    updateActiveSheet<OriginSheet>((sheet) => ({
      ...sheet,
      columns: sheet.columns.map((c) => (c.id === colId ? { ...c, axisRole: role } : c)),
    }));
  };

  const handleOriginInsertColAt = (colId: string, side: 'left' | 'right') => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    updateActiveSheet<OriginSheet>((sheet) => {
      const idx = sheet.columns.findIndex((c) => c.id === colId);
      if (idx < 0) return sheet;
      const nextLetter = colIndexToLetters(sheet.columns.length);
      const rowLen = Math.max(8, ...sheet.columns.map((c) => c.values.length));
      const newCol = {
        id: `Col_${nextLetter}`,
        longName: '',
        units: '',
        comments: '',
        axisRole: 'Y' as OriginAxisRole,
        values: Array.from({ length: rowLen }, () => NaN),
      };
      const nextCols = [...sheet.columns];
      nextCols.splice(side === 'left' ? idx : idx + 1, 0, newCol);
      return { ...sheet, columns: nextCols };
    });
  };

  const handleOriginInsertRowBelow = (rowIdx: number) => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    updateActiveSheet<OriginSheet>((sheet) => ({
      ...sheet,
      columns: sheet.columns.map((c) => {
        if (c.formula?.trim()) return c;
        const nextVals = [...c.values];
        nextVals.splice(rowIdx + 1, 0, NaN);
        return { ...c, values: nextVals };
      }),
    }));
  };

  const handleOriginAddCol = () => {
    if (activeSheet.kind !== 'origin') return;
    setOriginBloodlineMode(false);
    updateActiveSheet<OriginSheet>((sheet) => {
      const nextLetter = colIndexToLetters(sheet.columns.length);
      const rowLen = Math.max(8, ...sheet.columns.map((c) => c.values.length));
      return {
        ...sheet,
        columns: [
          ...sheet.columns,
          {
            id: `Col_${nextLetter}`,
            longName: '',
            units: '',
            comments: '',
            axisRole: 'Y',
            values: Array.from({ length: rowLen }, () => NaN),
          },
        ],
      };
    });
  };

  const handleOriginDeleteCol = (colId: string) => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    if (activeSheet.columns.length <= 2) return;
    updateActiveSheet<OriginSheet>((sheet) => ({
      ...sheet,
      columns: sheet.columns.filter((c) => c.id !== colId),
    }));
  };

  const handleOriginAddRow = () => {
    if (activeSheet.kind !== 'origin') return;
    setOriginBloodlineMode(false);
    updateActiveSheet<OriginSheet>((sheet) => ({
      ...sheet,
      columns: sheet.columns.map((c) => {
        if (c.formula?.trim()) return c;
        return { ...c, values: [...c.values, NaN] };
      }),
    }));
  };

  const handleOriginDeleteRow = (rowIdx: number) => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    updateActiveSheet<OriginSheet>((sheet) => ({
      ...sheet,
      columns: sheet.columns.map((c) =>
        c.formula?.trim() ? c : { ...c, values: c.values.filter((_, idx) => idx !== rowIdx) }
      ),
    }));
  };

  const handleOriginApplySeries = () => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    const start = Number(seriesStart);
    const step = Number(seriesStep);
    const count = Number(seriesCount);
    if (!Number.isFinite(start) || !Number.isFinite(step) || !Number.isFinite(count)) return;
    const seq = generateNumericSeries(start, step, count, seriesMode);
    updateActiveSheet<OriginSheet>((sheet) => ({
      ...sheet,
      columns: sheet.columns.map((c) => {
        if (c.id === seriesTargetCol) {
          return { ...c, formula: undefined, values: seq };
        }
        if (c.formula?.trim()) return c;
        const padded = [...c.values];
        while (padded.length < seq.length) padded.push(NaN);
        return { ...c, values: padded };
      }),
    }));
    setSeriesPopoverOpen(false);
  };

  const handleOriginSortByCol = (colId: string, dir: 'asc' | 'desc') => {
    if (originBloodlineMode || activeSheet.kind !== 'origin') return;
    updateActiveSheet<OriginSheet>((sheet) => {
      const evalCols = sheet.evaluatedColumns ?? sheet.columns;
      const target = evalCols.find((c) => c.id === colId);
      if (!target) return sheet;
      const order = target.values.map((v, idx) => ({ v, idx }));
      order.sort((a, b) => {
        const av = Number.isFinite(a.v) ? a.v : dir === 'asc' ? Infinity : -Infinity;
        const bv = Number.isFinite(b.v) ? b.v : dir === 'asc' ? Infinity : -Infinity;
        return dir === 'asc' ? av - bv : bv - av;
      });
      return {
        ...sheet,
        columns: sheet.columns.map((col) => {
          if (col.formula?.trim()) return col;
          const reordered = order.map((o) => col.values[o.idx] ?? NaN);
          return { ...col, values: reordered };
        }),
      };
    });
  };

  const handleRunOriginFdfFit = () => {
    if (activeSheet.kind !== 'origin') return;
    const cols = originDisplayedColumns;
    const xCol = cols.find((c) => c.axisRole === 'X') ?? cols[0];
    const yCol =
      cols.find((c) => c.id === plotColId) ?? cols.find((c) => c.axisRole === 'Y') ?? cols[1];
    if (!xCol || !yCol) return;
    const xs: number[] = [];
    const ys: number[] = [];
    const n = Math.min(xCol.values.length, yCol.values.length);
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(xCol.values[i]) && Number.isFinite(yCol.values[i])) {
        xs.push(xCol.values[i]);
        ys.push(yCol.values[i]);
      }
    }
    if (xs.length < 3) return;
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const maxIdx = ys.indexOf(maxY);
    const xAtMax = xs[maxIdx] ?? xs[Math.floor(xs.length / 2)];
    const xSpan = Math.max(0.5, Math.max(...xs) - Math.min(...xs));
    const namesMatch = /Names\s*=\s*([^\n\r]+)/i.exec(activeSheet.fdfText);
    const paramCount = namesMatch
      ? namesMatch[1]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean).length
      : 4;
    const initialGuess =
      paramCount === 2
        ? [minY, (ys[ys.length - 1] - ys[0]) / xSpan]
        : paramCount === 3
          ? [minY, Math.max(0.5, maxY - minY), xSpan / 3]
          : [minY, Math.max(0.5, maxY - minY), xAtMax, xSpan / 6];
    try {
      const model = parseOriginFdf(activeSheet.fdfText);
      const res = fitOriginFdfModel(model, xs, ys, initialGuess);
      setFitResult(res);
      setNotice(`${res.modelName} R² = ${res.rSquared.toFixed(5)}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Fit failed');
    }
  };

  const handleSendOriginToSpss = () => {
    if (activeSheet.kind !== 'origin') return;
    const newSpss = promoteOriginToSpss(activeSheet);
    mutateWorkbook((prev) => ({
      ...prev,
      activeSheetId: newSpss.id,
      sheets: [...prev.sheets, newSpss],
    }));
    setNotice(
      t('spreadsheet.triMode.promotedNotice', {
        kind: 'SPSS',
        name: newSpss.name,
        source: activeSheet.name,
      })
    );
  };

  // ============================================================================
  // Excel Real Grid Handlers (Selection, Keyboard, Copy/Paste, Fill Down, Bold)
  // ============================================================================

  const excelSelectionBounds = useMemo(
    () => normalizeRangeBounds(selectedCell, selectionEnd),
    [selectedCell, selectionEnd]
  );

  const excelRangeStats = useMemo(() => {
    if (activeSheet.kind !== 'excel') return null;
    return computeExcelRangeStats(activeSheet, selectedCell, selectionEnd);
  }, [activeSheet, selectedCell, selectionEnd]);

  const commitExcelCell = useCallback(
    (addr: string, raw: string) => {
      if (activeSheet.kind !== 'excel') return;
      const existing = activeSheet.cells[addr]?.raw ?? '';
      if (existing === raw) return;
      updateActiveSheet<ExcelSheet>((sheet) => {
        const prevCell = sheet.cells[addr];
        const nextCells = { ...sheet.cells };
        if (raw === '' && !prevCell?.format && !prevCell?.bold) {
          delete nextCells[addr];
        } else {
          nextCells[addr] = { ...prevCell, raw };
        }
        return { ...sheet, cells: nextCells };
      });
    },
    [activeSheet, updateActiveSheet]
  );

  const selectExcelCell = (addr: string, extend = false) => {
    if (isEditingExcelCell) {
      commitExcelCell(selectedCell, formulaDraft);
      setIsEditingExcelCell(false);
    }
    if (extend) {
      setSelectionEnd(addr);
    } else {
      setSelectedCell(addr);
      setSelectionEnd(addr);
    }
  };

  const moveExcelSelection = (dCol: number, dRow: number, extend = false) => {
    if (activeSheet.kind !== 'excel') return;
    const base = parseCellAddress(extend ? selectionEnd : selectedCell);
    if (!base) return;
    const nextC = Math.max(0, Math.min(activeSheet.colCount - 1, base.col + dCol));
    const nextR = Math.max(1, Math.min(activeSheet.rowCount, base.row + dRow));
    const nextAddr = formatCellAddress(nextC, nextR);
    if (extend) {
      setSelectionEnd(nextAddr);
    } else {
      setSelectedCell(nextAddr);
      setSelectionEnd(nextAddr);
    }
  };

  const handleExcelClearSelectedRange = () => {
    if (activeSheet.kind !== 'excel' || !excelSelectionBounds) return;
    updateActiveSheet<ExcelSheet>((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let r = excelSelectionBounds.minR; r <= excelSelectionBounds.maxR; r++) {
        for (let c = excelSelectionBounds.minC; c <= excelSelectionBounds.maxC; c++) {
          delete nextCells[formatCellAddress(c, r)];
        }
      }
      return { ...sheet, cells: nextCells };
    });
    setFormulaDraft('');
  };

  const handleExcelToggleBold = () => {
    if (activeSheet.kind !== 'excel' || !excelSelectionBounds) return;
    const firstBold = Boolean(activeSheet.cells[selectedCell]?.bold);
    updateActiveSheet<ExcelSheet>((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let r = excelSelectionBounds.minR; r <= excelSelectionBounds.maxR; r++) {
        for (let c = excelSelectionBounds.minC; c <= excelSelectionBounds.maxC; c++) {
          const addr = formatCellAddress(c, r);
          const prev = nextCells[addr] ?? { raw: '' };
          nextCells[addr] = { ...prev, bold: !firstBold };
        }
      }
      return { ...sheet, cells: nextCells };
    });
  };

  const handleExcelFillDown = () => {
    if (activeSheet.kind !== 'excel' || !excelSelectionBounds) return;
    if (excelSelectionBounds.maxR <= excelSelectionBounds.minR) return;
    const rowsFilled = excelSelectionBounds.maxR - excelSelectionBounds.minR;
    updateActiveSheet<ExcelSheet>((sheet) =>
      fillDownExcelRange(sheet, selectedCell, selectionEnd)
    );
    setNotice(t('spreadsheet.triMode.filledDownNotice', { rows: rowsFilled }));
  };

  const handleExcelFormatChange = (fmt: ExcelNumberFormat) => {
    if (activeSheet.kind !== 'excel' || !excelSelectionBounds) return;
    updateActiveSheet<ExcelSheet>((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let r = excelSelectionBounds.minR; r <= excelSelectionBounds.maxR; r++) {
        for (let c = excelSelectionBounds.minC; c <= excelSelectionBounds.maxC; c++) {
          const addr = formatCellAddress(c, r);
          const prev = nextCells[addr] ?? { raw: '' };
          nextCells[addr] = { ...prev, format: fmt };
        }
      }
      return { ...sheet, cells: nextCells };
    });
  };

  const handleExcelDeleteRowOrCol = (axis: 'row' | 'col') => {
    if (activeSheet.kind !== 'excel') return;
    updateActiveSheet<ExcelSheet>((sheet) => {
      if (axis === 'row' && sheet.rowCount > 4) {
        return { ...sheet, rowCount: sheet.rowCount - 1 };
      }
      if (axis === 'col' && sheet.colCount > 2) {
        return { ...sheet, colCount: sheet.colCount - 1 };
      }
      return sheet;
    });
  };

  const handleExcelGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (activeSheet.kind !== 'excel') return;
    // Allow normal editing inside the inline cell input or formula bar
    if (isEditingExcelCell) return;

    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      handleUndo();
      return;
    }
    if (mod && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      e.preventDefault();
      handleRedo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      handleExcelToggleBold();
      return;
    }
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      handleExcelFillDown();
      return;
    }
    if (mod && e.key.toLowerCase() === 'c') {
      const tsv = serializeExcelRangeToTsv(activeSheet, selectedCell, selectionEnd);
      if (tsv && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(tsv).catch(() => {});
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveExcelSelection(0, -1, e.shiftKey);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveExcelSelection(0, 1, e.shiftKey);
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveExcelSelection(-1, 0, e.shiftKey);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveExcelSelection(1, 0, e.shiftKey);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      moveExcelSelection(e.shiftKey ? -1 : 1, 0, false);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      setIsEditingExcelCell(true);
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      setIsEditingExcelCell(true);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      handleExcelClearSelectedRange();
      return;
    }
    // Direct typing starts editing immediately (like real Excel)
    if (!mod && !e.altKey && e.key.length === 1) {
      e.preventDefault();
      setFormulaDraft(e.key);
      setIsEditingExcelCell(true);
    }
  };

  const handleExcelPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (activeSheet.kind !== 'excel' || isEditingExcelCell) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const grid = parseTsvBlock(text);
    updateActiveSheet<ExcelSheet>((sheet) => applyTsvPasteToExcel(sheet, selectedCell, text));
    setNotice(
      t('spreadsheet.triMode.pastedNotice', {
        rows: grid.length,
        cols: Math.max(...grid.map((r) => r.length), 1),
      })
    );
  };

  const handleExcelInsertCrossRef = (targetKind: 'origin' | 'spss') => {
    if (activeSheet.kind !== 'excel') return;
    let formula = '';
    if (targetKind === 'origin') {
      const originTab = workbook.sheets.find((s): s is OriginSheet => s.kind === 'origin');
      const sName = originTab?.name ?? 'Lab_Spectra';
      const yCol =
        originTab?.columns.find((c) => c.axisRole === 'Y')?.id ??
        originTab?.columns[1]?.id ??
        'Col_B';
      formula = `=ORIGIN('${sName}', '${yCol}', 'MAX')`;
    } else {
      const spssTab = workbook.sheets.find((s): s is SpssSheet => s.kind === 'spss');
      const sName = spssTab?.name ?? 'Material_Stats';
      const scaleVar =
        spssTab?.variables.find((v) => v.measure === 'Scale')?.name ??
        spssTab?.variables[0]?.name ??
        'C_int';
      formula = `=SPSS('${sName}', '${scaleVar}', 'MEAN')`;
    }
    setFormulaDraft(formula);
    commitExcelCell(selectedCell, formula);
  };

  const handlePromoteExcel = (target: 'origin' | 'spss') => {
    if (activeSheet.kind !== 'excel') return;
    const promoted =
      target === 'origin'
        ? promoteExcelRangeToOrigin(activeSheet)
        : promoteExcelRangeToSpss(activeSheet);
    mutateWorkbook((prev) => ({
      ...prev,
      activeSheetId: promoted.id,
      sheets: [...prev.sheets, promoted],
    }));
    setNotice(
      t('spreadsheet.triMode.promotedNotice', {
        kind: target === 'origin' ? 'Origin' : 'SPSS',
        name: promoted.name,
        source: activeSheet.name,
      })
    );
  };

  // ============================================================================
  // SPSS Handlers & Multi-Block Output Viewer Runner
  // ============================================================================

  const runSpssAnalysis = (
    kind: SpssAnalysisKind,
    sheetOverride?: SpssSheet,
    depIdOverride?: string,
    groupIdOverride?: string,
    indepIdOverride?: string
  ) => {
    const sheet = sheetOverride ?? (activeSheet.kind === 'spss' ? activeSheet : null);
    if (!sheet) return;

    const numericVars = sheet.variables.filter((v) => v.type === 'Numeric');
    const scaleVars = numericVars.filter((v) => v.measure === 'Scale');
    const depVar =
      sheet.variables.find((v) => v.id === (depIdOverride ?? spssDepVarId)) ??
      scaleVars[0] ??
      numericVars[0];
    const groupVar =
      sheet.variables.find((v) => v.id === (groupIdOverride ?? spssGroupVarId)) ??
      sheet.variables.find((v) => v.measure === 'Nominal' && v.type === 'Numeric') ??
      sheet.variables[0];
    const indepVar =
      sheet.variables.find((v) => v.id === (indepIdOverride ?? spssIndepVarId)) ??
      scaleVars.find((v) => v.id !== depVar?.id) ??
      numericVars.find((v) => v.id !== depVar?.id) ??
      depVar;

    let block: SpssOutputBlock | null = null;

    if (kind === 'descriptives') {
      const targetVars = scaleVars.length > 0 ? scaleVars : numericVars;
      const headers = ['Variable', 'N', 'Miss', 'Mean', 'SD', 'SEM', 'Median', 'IQR', '95% CI'];
      const rows = targetVars.map((v) => {
        const vals = sheet.rows.map((r) => r[v.id] ?? null);
        const d = computeDescriptives(vals, v.missingCodes);
        return [
          v.name,
          d.nValid,
          d.nMissing,
          fmtNum(d.mean, v.decimals),
          fmtNum(d.sd, v.decimals),
          fmtNum(d.sem, v.decimals),
          fmtNum(d.median, v.decimals),
          fmtNum(d.iqr, v.decimals),
          `[${fmtNum(d.ci95Low, v.decimals)}, ${fmtNum(d.ci95High, v.decimals)}]`,
        ];
      });
      const title = `Descriptive Statistics (${sheet.name})`;
      const footnote = 'Missing values defined in Variable View are automatically excluded.';
      block = {
        id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind,
        title,
        subtitle: `${targetVars.length} numeric variable(s)`,
        headers,
        rows,
        footnote,
        latex: formatStatsResultToLatex(title, headers, rows, footnote),
      };
    } else if (kind === 'ttest' && depVar && groupVar) {
      const grouped = new Map<string, Array<string | number | null>>();
      for (const r of sheet.rows) {
        const gRaw = r[groupVar.id];
        if (gRaw === null || gRaw === undefined || gRaw === '') continue;
        const gKey = String(gRaw);
        const arr = grouped.get(gKey) ?? [];
        arr.push(r[depVar.id] ?? null);
        grouped.set(gKey, arr);
      }
      const entries = Array.from(grouped.entries()).slice(0, 2);
      if (entries.length >= 2) {
        const labelA = groupVar.valueLabels[entries[0][0]] ?? entries[0][0];
        const labelB = groupVar.valueLabels[entries[1][0]] ?? entries[1][0];
        const res = computeIndependentTTest(
          entries[0][1],
          entries[1][1],
          [labelA, labelB],
          depVar.missingCodes
        );
        const headers = ['Test Variant', 't', 'df', 'p (2-tailed)', 'Mean Diff', "Cohen's d", 'Sig.'];
        const rows: Array<Array<string | number>> = [
          [
            "Student's t",
            fmtNum(res.studentT, 3),
            fmtNum(res.studentDf, 1),
            fmtPValue(res.studentP),
            fmtNum(res.meanDiff, depVar.decimals),
            fmtNum(res.cohensD, 3),
            res.significance,
          ],
          [
            "Welch's t",
            fmtNum(res.welchT, 3),
            fmtNum(res.welchDf, 2),
            fmtPValue(res.welchP),
            fmtNum(res.meanDiff, depVar.decimals),
            fmtNum(res.cohensD, 3),
            res.welchSignificance,
          ],
        ];
        const title = `Independent-Samples t-Test: ${depVar.name} (${labelA} vs. ${labelB})`;
        const footnote = `${labelA}: n=${res.groupA.n}, M=${fmtNum(res.groupA.mean, 2)}, SD=${fmtNum(res.groupA.sd, 2)}; ${labelB}: n=${res.groupB.n}, M=${fmtNum(res.groupB.mean, 2)}, SD=${fmtNum(res.groupB.sd, 2)}. * p<.05, ** p<.01, *** p<.001.`;
        block = {
          id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          kind,
          title,
          subtitle: `Grouping: ${groupVar.name} · Excluded: ${depVar.missingText || 'none'}`,
          headers,
          rows,
          footnote,
          latex: formatStatsResultToLatex(title, headers, rows, footnote),
          chart: {
            kind: 'bars',
            bars: [
              { label: labelA, mean: res.groupA.mean, sd: res.groupA.sd, n: res.groupA.n },
              { label: labelB, mean: res.groupB.mean, sd: res.groupB.sd, n: res.groupB.n },
            ],
          },
        };
      }
    } else if (kind === 'anova' && depVar && groupVar) {
      const grouped = new Map<string, Array<string | number | null>>();
      for (const r of sheet.rows) {
        const gRaw = r[groupVar.id];
        if (gRaw === null || gRaw === undefined || gRaw === '') continue;
        const gKey = String(gRaw);
        const arr = grouped.get(gKey) ?? [];
        arr.push(r[depVar.id] ?? null);
        grouped.set(gKey, arr);
      }
      const groupList = Array.from(grouped.entries()).map(([k, values]) => ({
        label: groupVar.valueLabels[k] ?? k,
        values,
      }));
      const res = computeOneWayAnova(groupList, depVar.missingCodes);
      const headers = ['Source', 'SS', 'df', 'MS', 'F', 'p-value', 'η² / Sig.'];
      const rows: Array<Array<string | number>> = [
        [
          'Between Groups',
          fmtNum(res.between.ss, 3),
          res.between.df,
          fmtNum(res.between.ms, 3),
          fmtNum(res.fStat, 3),
          fmtPValue(res.pValue),
          `${fmtNum(res.etaSquared, 3)} (${res.significance})`,
        ],
        [
          'Within Groups',
          fmtNum(res.within.ss, 3),
          res.within.df,
          fmtNum(res.within.ms, 3),
          '—',
          '—',
          '—',
        ],
        ['Total', fmtNum(res.total.ss, 3), res.total.df, '—', '—', '—', '—'],
      ];
      const groupSummaryNote = res.groups
        .map((g) => `${g.label} (n=${g.n}, M=${fmtNum(g.mean, 2)}±${fmtNum(g.sd, 2)})`)
        .join('; ');
      const title = `One-Way ANOVA: ${depVar.name} by ${groupVar.name}`;
      const footnote = `${groupSummaryNote}. Missing codes excluded: ${depVar.missingText || 'none'}.`;
      block = {
        id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind,
        title,
        subtitle: `k = ${res.groups.length} groups · N = ${res.total.df + 1} valid cases`,
        headers,
        rows,
        footnote,
        latex: formatStatsResultToLatex(title, headers, rows, footnote),
        chart: {
          kind: 'bars',
          bars: res.groups.map((g) => ({ label: g.label, mean: g.mean, sd: g.sd, n: g.n })),
        },
      };
    } else if (kind === 'pearson' || kind === 'spearman') {
      const targetVars = numericVars.length >= 2 ? numericVars : sheet.variables;
      const corr = computeCorrelationMatrix(
        targetVars.map((v) => ({
          name: v.name,
          values: sheet.rows.map((r) => r[v.id] ?? null),
          missingCodes: v.missingCodes,
        })),
        kind
      );
      const sym = kind === 'pearson' ? 'r' : 'ρ';
      const headers = [`${kind === 'pearson' ? 'Pearson' : 'Spearman'} (${sym})`, ...corr.names];
      const rows = corr.names.map((name, i) => [
        name,
        ...corr.names.map((_, j) => {
          if (i === j) return '1.000';
          const rVal = corr.rMatrix[i][j];
          const pVal = corr.pMatrix[i][j];
          const sig = corr.sigMatrix[i][j];
          if (!Number.isFinite(rVal)) return '—';
          return `${rVal.toFixed(3)}${sig !== 'ns' ? sig : ''} (p=${fmtPValue(pVal)})`;
        }),
      ]);
      const title = `${kind === 'pearson' ? 'Pearson' : 'Spearman'} Correlation Matrix (${sheet.name})`;
      const footnote = 'Pairwise valid cases (missing codes excluded). * p<.05, ** p<.01, *** p<.001.';
      block = {
        id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind,
        title,
        subtitle: `${corr.names.length} variables · Pairwise exclusion`,
        headers,
        rows,
        footnote,
        latex: formatStatsResultToLatex(title, headers, rows, footnote),
      };
    } else if (kind === 'regression' && depVar && indepVar) {
      const xVals = sheet.rows.map((r) => r[indepVar.id] ?? null);
      const yVals = sheet.rows.map((r) => r[depVar.id] ?? null);
      const reg = computeSimpleLinearRegression(
        xVals,
        yVals,
        indepVar.missingCodes,
        depVar.missingCodes
      );
      const points: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < Math.min(xVals.length, yVals.length); i++) {
        if (!isMissingValue(xVals[i], indepVar.missingCodes) && !isMissingValue(yVals[i], depVar.missingCodes)) {
          points.push({ x: Number(xVals[i]), y: Number(yVals[i]) });
        }
      }
      const headers = ['Metric', 'Estimate', 'Summary'];
      const rows: Array<Array<string | number>> = [
        ['Slope (β₁)', fmtNum(reg.slope, 4), `SE = ${fmtNum(reg.stdErrSlope, 4)}`],
        [
          'Intercept (β₀)',
          fmtNum(reg.intercept, 4),
          `y = ${fmtNum(reg.intercept, 3)} + ${fmtNum(reg.slope, 3)}·x`,
        ],
        [
          'R / R²',
          `${fmtNum(reg.r, 4)} / ${fmtNum(reg.rSquared, 4)}`,
          `Adj. R² = ${fmtNum(reg.adjustedRSquared, 4)}`,
        ],
        ['F-statistic', fmtNum(reg.fStat, 3), `p = ${fmtPValue(reg.pValue)} (${reg.significance})`],
        ['Valid N', reg.n, `X=${indepVar.name}, Y=${depVar.name}`],
      ];
      const title = `Simple Linear Regression: ${depVar.name} ~ ${indepVar.name}`;
      const footnote = 'Pairwise complete cases; missing codes excluded automatically.';
      block = {
        id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind,
        title,
        subtitle: `N = ${reg.n} · R² = ${fmtNum(reg.rSquared, 4)}`,
        headers,
        rows,
        footnote,
        latex: formatStatsResultToLatex(title, headers, rows, footnote),
        chart: {
          kind: 'scatter',
          points,
          slope: reg.slope,
          intercept: reg.intercept,
        },
      };
    }

    if (block) {
      setActiveAnalysis(kind);
      setSpssOutputs((prev) => [block!, ...prev.slice(0, 14)]);
      setOutputViewerOpen(true);
    }
    setAnalyzeMenuOpen(false);
  };

  const handleCopyLatexBlock = async (block: SpssOutputBlock) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(block.latex);
      }
    } catch {
      // ignore iframe clipboard restriction
    }
    setExpandedLatexIds((prev) => ({ ...prev, [block.id]: true }));
    setNotice(t('spreadsheet.triMode.latexCopied'));
  };

  const handleSpssCellChange = (rowIdx: number, variable: SpssVariable, raw: string) => {
    if (activeSheet.kind !== 'spss') return;
    updateActiveSheet<SpssSheet>((sheet) => {
      const nextRows = sheet.rows.map((r, idx) => {
        if (idx !== rowIdx) return r;
        if (variable.type === 'Numeric') {
          const trimmed = raw.trim();
          const num = trimmed === '' ? null : Number(trimmed);
          return { ...r, [variable.id]: num !== null && Number.isFinite(num) ? num : null };
        }
        return { ...r, [variable.id]: raw };
      });
      return { ...sheet, rows: nextRows };
    });
  };

  const handleSpssVariableChange = (
    varId: string,
    patch: Partial<
      Pick<
        SpssVariable,
        'name' | 'type' | 'decimals' | 'label' | 'valueLabelsText' | 'missingText' | 'measure'
      >
    >
  ) => {
    if (activeSheet.kind !== 'spss') return;
    updateActiveSheet<SpssSheet>((sheet) => ({
      ...sheet,
      variables: sheet.variables.map((v) => (v.id === varId ? { ...v, ...patch } : v)),
    }));
  };

  const handleSpssAddCase = () => {
    if (activeSheet.kind !== 'spss') return;
    updateActiveSheet<SpssSheet>((sheet) => {
      const row: Record<string, string | number | null> = {};
      sheet.variables.forEach((v) => {
        row[v.id] = v.type === 'String' ? `S-${String(sheet.rows.length + 1).padStart(2, '0')}` : null;
      });
      return { ...sheet, rows: [...sheet.rows, row] };
    });
  };

  const handleSpssDeleteCase = (rowIdx: number) => {
    if (activeSheet.kind !== 'spss' || activeSheet.rows.length <= 1) return;
    updateActiveSheet<SpssSheet>((sheet) => ({
      ...sheet,
      rows: sheet.rows.filter((_, idx) => idx !== rowIdx),
    }));
  };

  const handleSpssAddVariable = () => {
    if (activeSheet.kind !== 'spss') return;
    updateActiveSheet<SpssSheet>((sheet) => {
      const nextIdx = sheet.variables.length + 1;
      const newVar: SpssVariable = {
        id: `v_${Date.now()}`,
        name: `Var_${nextIdx}`,
        type: 'Numeric',
        decimals: 2,
        label: `Variable ${nextIdx}`,
        valueLabelsText: '',
        valueLabels: {},
        missingText: '',
        missingCodes: [],
        measure: 'Scale',
      };
      return {
        ...sheet,
        variables: [...sheet.variables, newVar],
        rows: sheet.rows.map((r) => ({ ...r, [newVar.id]: null })),
      };
    });
  };

  const handleSpssDeleteVariable = (varId: string) => {
    if (activeSheet.kind !== 'spss' || activeSheet.variables.length <= 1) return;
    updateActiveSheet<SpssSheet>((sheet) => ({
      ...sheet,
      variables: sheet.variables.filter((v) => v.id !== varId),
      rows: sheet.rows.map((r) => {
        const copy = { ...r };
        delete copy[varId];
        return copy;
      }),
    }));
  };

  // ============================================================================
  // Shared IEEE CSV & Plot in Workbench Handlers
  // ============================================================================

  const handleExportIeeeCsv = () => {
    let colsToExport: SpreadsheetColumn[] = [];
    if (activeSheet.kind === 'origin') {
      colsToExport = originDisplayedColumns;
    } else if (activeSheet.kind === 'excel') {
      const promoted = promoteExcelRangeToOrigin(activeSheet);
      colsToExport = promoted.columns;
    } else {
      colsToExport = activeSheet.variables
        .filter((v) => v.type === 'Numeric')
        .map((v, idx) => ({
          id: v.name,
          longName: v.label || v.name,
          units: '',
          comments: v.missingText ? `Missing: ${v.missingText}` : '',
          axisRole: idx === 0 ? 'X' : 'Y',
          values: activeSheet.rows.map((r) => {
            const val = r[v.id];
            return typeof val === 'number' && Number.isFinite(val) ? val : NaN;
          }),
        }));
    }

    const csvText = exportColumnsToIeeeCsv(colsToExport);
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSheet.name.toLowerCase()}_ieee.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(t('spreadsheet.csvExportedNotice'));
  };

  const handleImportIeeeCsv = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const imported = parseIeeeCsvToColumns(text);
      if (imported.length > 0) {
        if (activeSheet.kind === 'origin') {
          setOriginBloodlineMode(false);
          updateActiveSheet<OriginSheet>((sheet) => ({ ...sheet, columns: imported }));
        } else {
          const newOrigin: OriginSheet = {
            id: `origin-csv-${Date.now()}`,
            name: file.name.replace(/\.csv$/i, ''),
            kind: 'origin',
            columns: imported,
            fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
          };
          mutateWorkbook((prev) => ({
            ...prev,
            activeSheetId: newOrigin.id,
            sheets: [...prev.sheets, newOrigin],
          }));
        }
        setNotice(t('spreadsheet.csvImportedNotice', { cols: imported.length, file: file.name }));
      }
    };
    reader.readAsText(file);
    ev.target.value = '';
  };

  // External import bus from Analysis Pipelines & Microscopy Particle Analysis
  const lastImportNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!externalTableImport || externalTableImport.nonce === lastImportNonceRef.current) return;
    lastImportNonceRef.current = externalTableImport.nonce;
    if (externalTableImport.targetKind === 'origin' && externalTableImport.headers.length > 0) {
      const cols = externalTableImport.headers.map((hdr, cIdx) => ({
        id: `Col_${colIndexToLetters(cIdx)}`,
        longName: hdr,
        units: externalTableImport.units?.[cIdx] ?? '',
        comments: externalTableImport.sourceBadge,
        axisRole: (cIdx === 0 ? 'X' : 'Y') as OriginAxisRole,
        values: externalTableImport.rows.map((row) => {
          const v = Number(row[cIdx]);
          return Number.isFinite(v) ? v : NaN;
        }),
      }));
      const newOrigin: OriginSheet = {
        id: `origin-imp-${externalTableImport.nonce}`,
        name: externalTableImport.sheetName,
        kind: 'origin',
        columns: cols,
        fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
      };
      setOriginBloodlineMode(false);
      mutateWorkbook((prev) => ({
        ...prev,
        activeSheetId: newOrigin.id,
        sheets: prev.sheets.some((s) => s.id === newOrigin.id)
          ? prev.sheets
          : [...prev.sheets, newOrigin],
      }));
      setNotice(
        t('workbookPro.importedNotice', {
          name: externalTableImport.sheetName,
          source: externalTableImport.sourceBadge,
        })
      );
    } else if (externalTableImport.targetKind === 'spss' && externalTableImport.headers.length > 0) {
      const variables: SpssVariable[] = externalTableImport.headers.map((hdr, cIdx) => {
        const sampleVal = externalTableImport.rows[0]?.[cIdx];
        const isNum = typeof sampleVal === 'number' || (sampleVal !== undefined && !Number.isNaN(Number(sampleVal)));
        return {
          id: `v_imp_${cIdx}`,
          name: hdr.replace(/[^a-zA-Z0-9_]/g, '_') || `Var_${cIdx + 1}`,
          label: externalTableImport.units?.[cIdx] ? `${hdr} (${externalTableImport.units[cIdx]})` : hdr,
          type: isNum ? 'Numeric' : 'String',
          measure: isNum ? 'Scale' : 'Nominal',
          decimals: isNum ? 2 : 0,
          valueLabels: {},
          valueLabelsText: '',
          missingCodes: isNum ? [-99] : [],
          missingText: isNum ? '-99' : '',
        };
      });
      const rows = externalTableImport.rows.map((r) => {
        const obj: Record<string, string | number | null> = {};
        variables.forEach((v, idx) => {
          obj[v.id] = r[idx] ?? null;
        });
        return obj;
      });
      const newSpss: SpssSheet = {
        id: `spss-imp-${externalTableImport.nonce}`,
        name: externalTableImport.sheetName,
        kind: 'spss',
        variables,
        rows,
      };
      mutateWorkbook((prev) => ({
        ...prev,
        activeSheetId: newSpss.id,
        sheets: prev.sheets.some((s) => s.id === newSpss.id)
          ? prev.sheets
          : [...prev.sheets, newSpss],
      }));
      setNotice(
        t('workbookPro.importedNotice', {
          name: externalTableImport.sheetName,
          source: externalTableImport.sourceBadge,
        })
      );
    }
  }, [externalTableImport, mutateWorkbook, t]);

  const dispatchPlotToStudio = (
    payload: Omit<GraphDispatchPayload, 'nonce'>,
    fallbackLegacy?: Omit<ExternalWorkbenchPlotPayload, 'nonce'>
  ) => {
    const nonce = Date.now();
    if (onPlotInGraphStudio) {
      onPlotInGraphStudio({ ...payload, nonce });
      return;
    }
    if (onPlotInWorkbench && fallbackLegacy) {
      onPlotInWorkbench({ ...fallbackLegacy, nonce });
    }
  };

  const handlePlotOriginCol = (overrideColId?: string) => {
    if (activeSheet.kind !== 'origin') return;
    const cols = originDisplayedColumns;
    const xCol = cols.find((c) => c.axisRole === 'X') ?? cols[0];
    const targetId = overrideColId ?? plotColId;
    const requestedCol = cols.find((c) => c.id === targetId);
    const yCol =
      (requestedCol && requestedCol.id !== xCol?.id ? requestedCol : undefined) ??
      cols.find((c) => c.axisRole === 'Y' && c.id !== xCol?.id) ??
      cols.find((c) => c.id !== xCol?.id) ??
      cols[cols.length - 1];
    const errCol = cols.find((c) => c.axisRole === 'yEr±');
    if (!xCol || !yCol) return;
    const xs: number[] = [];
    const ys: number[] = [];
    const yErr: number[] = [];
    for (let i = 0; i < Math.min(xCol.values.length, yCol.values.length); i++) {
      if (Number.isFinite(xCol.values[i]) && Number.isFinite(yCol.values[i])) {
        xs.push(xCol.values[i]);
        ys.push(yCol.values[i]);
        if (errCol && Number.isFinite(errCol.values[i])) {
          yErr.push(Math.abs(errCol.values[i]));
        }
      }
    }
    const title = `${activeSheet.name} · ${yCol.longName || yCol.id} vs ${xCol.longName || xCol.id}`;
    const xLabel = `${xCol.longName || xCol.id}${xCol.units ? ` (${xCol.units})` : ''}`;
    const yLabel = `${yCol.longName || yCol.id}${yCol.units ? ` (${yCol.units})` : ''}`;
    dispatchPlotToStudio(
      {
        id: `sheet-${activeSheet.id}-${yCol.id}`,
        title,
        xLabel,
        yLabel,
        mode: 'replace',
        sourceBadge: `${activeSheet.name} · ${yCol.id}`,
        chartType: 'line-symbol',
        seriesList: [
          {
            id: `${activeSheet.id}-${yCol.id}`,
            label: yCol.longName || yCol.id,
            x: xs,
            y: ys,
            yErr: yErr.length === ys.length && yErr.length > 0 ? yErr : undefined,
            color: '#0891b2',
            chartType: 'line-symbol',
            lineWidth: 2,
          },
        ],
      },
      {
        id: `sheet-${activeSheet.id}-${yCol.id}`,
        title,
        xLabel,
        yLabel,
        mode: 'replace',
        series: {
          id: `${activeSheet.id}-${yCol.id}`,
          label: yCol.longName || yCol.id,
          color: '#0891b2',
          x: xs,
          y: ys,
        },
      }
    );
    setNotice(t('spreadsheet.plottedInWorkbenchNotice', { col: yCol.id }));
  };

  const handlePlotInWorkbench = () => {
    if (!onPlotInGraphStudio && !onPlotInWorkbench) return;
    if (activeSheet.kind === 'origin') {
      handlePlotOriginCol();
      return;
    }

    if (activeSheet.kind === 'excel') {
      const promoted = promoteExcelRangeToOrigin(activeSheet);
      const xCol = promoted.columns[0];
      const yCol = promoted.columns[1] ?? promoted.columns[0];
      dispatchPlotToStudio(
        {
          id: `sheet-${activeSheet.id}`,
          title: `${activeSheet.name} · ${yCol.longName}`,
          xLabel: xCol.longName,
          yLabel: yCol.longName,
          mode: 'replace',
          sourceBadge: `${activeSheet.name} (Excel)`,
          chartType: 'line-symbol',
          seriesList: [
            {
              id: `${activeSheet.id}-excel`,
              label: yCol.longName,
              color: '#059669',
              x: xCol.values,
              y: yCol.values,
              chartType: 'line-symbol',
              lineWidth: 2,
            },
          ],
        },
        {
          id: `sheet-${activeSheet.id}`,
          title: `${activeSheet.name} · ${yCol.longName}`,
          xLabel: xCol.longName,
          yLabel: yCol.longName,
          mode: 'replace',
          series: {
            id: `${activeSheet.id}-excel`,
            label: yCol.longName,
            color: '#059669',
            x: xCol.values,
            y: yCol.values,
          },
        }
      );
      setNotice(t('spreadsheet.plottedInWorkbenchNotice', { col: activeSheet.name }));
      return;
    }

    const depVar =
      activeSheet.variables.find((v) => v.id === spssDepVarId) ??
      activeSheet.variables.find((v) => v.type === 'Numeric');
    if (!depVar) return;
    const xs: number[] = [];
    const ys: number[] = [];
    activeSheet.rows.forEach((row, idx) => {
      const val = row[depVar.id];
      if (!isMissingValue(val, depVar.missingCodes)) {
        xs.push(idx + 1);
        ys.push(Number(val));
      }
    });
    dispatchPlotToStudio(
      {
        id: `sheet-${activeSheet.id}-${depVar.id}`,
        title: `${activeSheet.name} · ${depVar.label || depVar.name}`,
        xLabel: 'Case Index',
        yLabel: depVar.label || depVar.name,
        mode: 'replace',
        sourceBadge: `${activeSheet.name} · ${depVar.name}`,
        chartType: 'bar',
        seriesList: [
          {
            id: `${activeSheet.id}-${depVar.id}`,
            label: depVar.name,
            color: '#7c3aed',
            x: xs,
            y: ys,
            chartType: 'bar',
            lineWidth: 2,
          },
        ],
      },
      {
        id: `sheet-${activeSheet.id}-${depVar.id}`,
        title: `${activeSheet.name} · ${depVar.label || depVar.name}`,
        xLabel: 'Case Index',
        yLabel: depVar.label || depVar.name,
        mode: 'replace',
        series: {
          id: `${activeSheet.id}-${depVar.id}`,
          label: depVar.name,
          color: '#7c3aed',
          x: xs,
          y: ys,
        },
      }
    );
    setNotice(t('spreadsheet.plottedInWorkbenchNotice', { col: depVar.name }));
  };

  // ============================================================================
  // Sheet Tab Management
  // ============================================================================

  const handleAddSheet = (kind: SheetKind) => {
    const count = workbook.sheets.filter((s) => s.kind === kind).length + 1;
    const newSheet =
      kind === 'origin'
        ? createBlankOriginSheet(`Origin_${count}`)
        : kind === 'excel'
          ? createBlankExcelSheet(`Excel_${count}`)
          : createBlankSpssSheet(`SPSS_${count}`);
    mutateWorkbook((prev) => ({
      ...prev,
      activeSheetId: newSheet.id,
      sheets: [...prev.sheets, newSheet],
    }));
  };

  const handleDeleteSheet = (sheetId: string) => {
    if (workbook.sheets.length <= 1) return;
    mutateWorkbook((prev) => {
      const remaining = prev.sheets.filter((s) => s.id !== sheetId);
      const nextActive = prev.activeSheetId === sheetId ? remaining[0].id : prev.activeSheetId;
      return { ...prev, activeSheetId: nextActive, sheets: remaining };
    });
  };

  const commitTabRename = (sheetId: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      mutateWorkbook((prev) => ({
        ...prev,
        sheets: prev.sheets.map((s) => (s.id === sheetId ? { ...s, name: trimmed } : s)),
      }));
    }
    setRenamingTabId(null);
  };

  // ============================================================================
  // Derived Render Data
  // ============================================================================

  const originRowCount = useMemo(() => {
    if (activeSheet.kind !== 'origin') return 0;
    return Math.max(8, ...originDisplayedColumns.map((c) => c.values.length));
  }, [activeSheet, originDisplayedColumns]);

  const originPlotSeries = useMemo(() => {
    if (activeSheet.kind !== 'origin' || originDisplayedColumns.length === 0) return [];
    const xCol = originDisplayedColumns.find((c) => c.axisRole === 'X') ?? originDisplayedColumns[0];
    const yCol =
      originDisplayedColumns.find((c) => c.id === plotColId) ??
      originDisplayedColumns.find((c) => c.axisRole === 'Y') ??
      originDisplayedColumns[1];
    if (!xCol || !yCol) return [];

    const cleanPair = (colX: SpreadsheetColumn, colY: SpreadsheetColumn) => {
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i < Math.min(colX.values.length, colY.values.length); i++) {
        if (Number.isFinite(colX.values[i]) && Number.isFinite(colY.values[i])) {
          xs.push(colX.values[i]);
          ys.push(colY.values[i]);
        }
      }
      return { xs, ys };
    };

    const primary = cleanPair(xCol, yCol);
    const list = [
      {
        id: 'origin-primary',
        label: yCol.longName || yCol.id,
        color: '#0891b2',
        lineWidth: 2,
        x: primary.xs.length >= 2 ? primary.xs : [0, 1],
        y: primary.ys.length >= 2 ? primary.ys : [0, 0],
      },
    ];

    const colD = originDisplayedColumns.find((c) => c.id === 'Col_D' && c.id !== yCol.id);
    if (colD) {
      const pairD = cleanPair(xCol, colD);
      if (pairD.xs.length >= 2) {
        list.push({
          id: 'origin-norm',
          label: colD.longName || 'Col_D',
          color: '#059669',
          lineWidth: 1.5,
          x: pairD.xs,
          y: pairD.ys,
        });
      }
    }

    if (fitResult && primary.xs.length >= fitResult.yPred.length) {
      list.push({
        id: 'origin-fdf-fit',
        label: `Fit (${fitResult.modelName}, R²=${fitResult.rSquared.toFixed(4)})`,
        color: '#dc2626',
        lineWidth: 2,
        x: primary.xs.slice(0, fitResult.yPred.length),
        y: fitResult.yPred,
      });
    }
    return list;
  }, [activeSheet, originDisplayedColumns, plotColId, fitResult]);

  const activeExcelCellFormat: ExcelNumberFormat =
    activeSheet.kind === 'excel' ? activeSheet.cells[selectedCell]?.format ?? 'general' : 'general';
  const activeExcelCellBold =
    activeSheet.kind === 'excel' ? Boolean(activeSheet.cells[selectedCell]?.bold) : false;

  const spssNumericVars = useMemo(
    () => (activeSheet.kind === 'spss' ? activeSheet.variables.filter((v) => v.type === 'Numeric') : []),
    [activeSheet]
  );

  const selectionLabel =
    selectedCell === selectionEnd ? selectedCell : `${selectedCell}:${selectionEnd}`;

  return (
    <div
      data-testid="unified-workbook-studio"
      className="flex h-[calc(100vh-164px)] min-h-[520px] max-h-[756px] flex-col overflow-hidden bg-white text-slate-900"
    >
      {/* Ultra-Clean Single-Row Context-Aware Top Toolbar (<= 38px) */}
      <div
        data-testid="workbook-top-toolbar"
        className="flex h-9 shrink-0 flex-nowrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50 px-2"
      >
        {/* Hidden File Inputs triggered by File dropdown */}
        <input
          ref={jsonFileInputRef}
          type="file"
          accept=".json,.lfwb.json"
          data-testid="workbook-load-json-input"
          onChange={handleLoadWorkbookJson}
          className="hidden"
        />
        <input
          ref={csvFileInputRef}
          type="file"
          accept=".csv,.txt"
          data-testid="sheet-import-csv-input"
          onChange={handleImportIeeeCsv}
          className="hidden"
        />

        <div className="flex min-w-0 items-center gap-1">
          {/* Standard File Dropdown */}
          <div className="relative shrink-0" ref={fileMenuRef}>
            <button
              type="button"
              data-testid="workbook-file-menu-btn"
              aria-expanded={fileMenuOpen}
              onClick={() => setFileMenuOpen((o) => !o)}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap"
            >
              {t('spreadsheet.triMode.fileMenu')}
            </button>
            {fileMenuOpen && (
              <div
                data-testid="workbook-file-menu"
                className="absolute left-0 top-full z-40 mt-1 w-64 rounded border border-slate-200 bg-white py-1 shadow-lg"
              >
                <button
                  type="button"
                  data-testid="workbook-blank-btn"
                  onClick={handleResetToBlank}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                >
                  <span>{t('spreadsheet.triMode.fileNewBlank')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    jsonFileInputRef.current?.click();
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                >
                  <span>{t('spreadsheet.triMode.fileOpenJson')}</span>
                </button>
                <button
                  type="button"
                  data-testid="workbook-save-json-btn"
                  onClick={() => {
                    setFileMenuOpen(false);
                    handleSaveWorkbookJson();
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                >
                  <span>{t('spreadsheet.triMode.fileSaveJson')}</span>
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    csvFileInputRef.current?.click();
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                >
                  <span>{t('spreadsheet.triMode.fileImportCsv')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    handleExportIeeeCsv();
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                >
                  <span>{t('spreadsheet.triMode.fileExportCsv')}</span>
                </button>

                {bloodlineState && (
                  <>
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      data-testid="origin-bloodline-toggle"
                      onClick={handleToggleWorkspaceDataImport}
                      className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
                        originBloodlineMode
                          ? 'bg-emerald-50 font-medium text-emerald-800 hover:bg-emerald-100'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span>
                        {originBloodlineMode
                          ? t('spreadsheet.triMode.fileImportWorkspaceActive')
                          : t('spreadsheet.triMode.fileImportWorkspace')}
                      </span>
                    </button>
                  </>
                )}

                <div className="my-1 border-t border-slate-100" />
                <div className="px-3 py-1 text-[10px] font-semibold text-slate-400">
                  {t('spreadsheet.triMode.fileTemplatesHeader')}
                </div>
                <button
                  type="button"
                  data-testid="workbook-tpl-curve"
                  onClick={() => handleLoadTemplate('curve')}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                >
                  <span>{t('spreadsheet.triMode.tplScientificCurve')}</span>
                </button>
                <button
                  type="button"
                  data-testid="workbook-tpl-budget"
                  onClick={() => handleLoadTemplate('budget')}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                >
                  <span>{t('spreadsheet.triMode.tplBudgetCalc')}</span>
                </button>
                <button
                  type="button"
                  data-testid="workbook-tpl-stats"
                  onClick={() => handleLoadTemplate('stats')}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                >
                  <span>{t('spreadsheet.triMode.tplMultiGroupStats')}</span>
                </button>
              </div>
            )}
          </div>

          <span className="h-3.5 w-px shrink-0 bg-slate-300" />

          {/* Undo / Redo */}
          <div className="inline-flex shrink-0 items-center rounded border border-slate-300 bg-white">
            <button
              type="button"
              data-testid="workbook-undo-btn"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title={`${t('spreadsheet.triMode.undo')} (Ctrl+Z)`}
              className="px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-35"
            >
              ↶
            </button>
            <span className="h-3.5 w-px bg-slate-200" />
            <button
              type="button"
              data-testid="workbook-redo-btn"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title={`${t('spreadsheet.triMode.redo')} (Ctrl+Y)`}
              className="px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-35"
            >
              ↷
            </button>
          </div>

          <span className="h-3.5 w-px shrink-0 bg-slate-300" />

          {/* ORIGIN CONTEXT TOOLBAR (Single-Row) */}
          {activeSheet.kind === 'origin' && (
            <>
              <button
                type="button"
                data-testid="origin-add-col"
                onClick={handleOriginAddCol}
                className="shrink-0 whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                {t('spreadsheet.triMode.addCol')}
              </button>
              <button
                type="button"
                data-testid="origin-add-row"
                onClick={handleOriginAddRow}
                className="shrink-0 whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                {t('spreadsheet.triMode.addRow')}
              </button>
              {/* Series Generator Popover */}
              <div className="relative shrink-0" ref={seriesPopoverRef}>
                <button
                  type="button"
                  data-testid="origin-series-btn"
                  onClick={() => setSeriesPopoverOpen((o) => !o)}
                  className="whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  {t('spreadsheet.triMode.seriesBtn')}
                </button>
                {seriesPopoverOpen && (
                  <div
                    data-testid="origin-series-popover"
                    className="absolute left-0 top-full z-40 mt-1 w-64 rounded border border-slate-200 bg-white p-2.5 shadow-lg"
                  >
                    <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-800">
                      <span>{t('spreadsheet.triMode.seriesBtn')}</span>
                      <select
                        value={seriesTargetCol}
                        onChange={(e) => setSeriesTargetCol(e.target.value)}
                        className="rounded border border-slate-300 px-1 py-0.5 font-mono text-[10px]"
                      >
                        {activeSheet.columns.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.id}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                      <label className="flex flex-col gap-0.5 text-slate-600">
                        {t('spreadsheet.triMode.seriesStart')}
                        <input
                          type="number"
                          step="any"
                          data-testid="series-start-input"
                          value={seriesStart}
                          onChange={(e) => setSeriesStart(e.target.value)}
                          className="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-slate-900"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-slate-600">
                        {t('spreadsheet.triMode.seriesStep')}
                        <input
                          type="number"
                          step="any"
                          data-testid="series-step-input"
                          value={seriesStep}
                          onChange={(e) => setSeriesStep(e.target.value)}
                          className="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-slate-900"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-slate-600">
                        {t('spreadsheet.triMode.seriesCount')}
                        <input
                          type="number"
                          min={2}
                          max={500}
                          data-testid="series-count-input"
                          value={seriesCount}
                          onChange={(e) => setSeriesCount(e.target.value)}
                          className="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-slate-900"
                        />
                      </label>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <select
                        value={seriesMode}
                        onChange={(e) => setSeriesMode(e.target.value as 'linear' | 'log')}
                        className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] text-slate-700"
                      >
                        <option value="linear">Linear (+step)</option>
                        <option value="log">Log (×ratio)</option>
                      </select>
                      <button
                        type="button"
                        data-testid="series-apply-btn"
                        onClick={handleOriginApplySeries}
                        className="rounded bg-cyan-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-cyan-700"
                      >
                        {t('spreadsheet.triMode.seriesApply')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <span className="h-3.5 w-px shrink-0 bg-slate-300" />

              <button
                type="button"
                data-testid="origin-plot-preview-btn"
                aria-pressed={plotPreviewOpen || fdfDrawerOpen}
                onClick={() => setPlotPreviewOpen((v) => !v)}
                className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-medium ${
                  plotPreviewOpen || fdfDrawerOpen
                    ? 'border-cyan-600 bg-cyan-50 text-cyan-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t('spreadsheet.triMode.plotPreviewBtn')}
              </button>
              <button
                type="button"
                data-testid="origin-fdf-toggle"
                onClick={() => setFdfDrawerOpen((v) => !v)}
                className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-medium ${
                  fdfDrawerOpen
                    ? 'border-cyan-600 bg-cyan-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t('spreadsheet.triMode.fdfDrawerBtn')}
              </button>
              <button
                type="button"
                data-testid="origin-send-spss"
                onClick={handleSendOriginToSpss}
                className="shrink-0 whitespace-nowrap rounded border border-violet-300 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-800 hover:bg-violet-100"
              >
                {t('spreadsheet.triMode.sendToSpss')}
              </button>
            </>
          )}

          {/* EXCEL CONTEXT TOOLBAR (Single-Row with Cross-Ref & Convert Dropdowns) */}
          {activeSheet.kind === 'excel' && (
            <>
              <button
                type="button"
                data-testid="excel-bold-btn"
                onClick={handleExcelToggleBold}
                className={`shrink-0 rounded border px-2 py-0.5 font-serif text-[11px] font-bold ${
                  activeExcelCellBold
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {t('spreadsheet.triMode.bold')}
              </button>
              <select
                data-testid="excel-format-select"
                aria-label={t('spreadsheet.triMode.formatLabel')}
                value={activeExcelCellFormat}
                onChange={(e) => handleExcelFormatChange(e.target.value as ExcelNumberFormat)}
                className="shrink-0 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700"
              >
                <option value="general">{t('spreadsheet.triMode.fmtGeneral')}</option>
                <option value="fixed2">{t('spreadsheet.triMode.fmtFixed2')}</option>
                <option value="fixed4">{t('spreadsheet.triMode.fmtFixed4')}</option>
                <option value="percent">{t('spreadsheet.triMode.fmtPercent')}</option>
                <option value="sci">{t('spreadsheet.triMode.fmtSci')}</option>
              </select>
              <button
                type="button"
                data-testid="excel-fill-down-btn"
                onClick={handleExcelFillDown}
                title="Ctrl+D"
                className="shrink-0 whitespace-nowrap rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100"
              >
                {t('spreadsheet.triMode.fillDown')}
              </button>

              <span className="h-3.5 w-px shrink-0 bg-slate-300" />

              <button
                type="button"
                data-testid="excel-add-col"
                onClick={() =>
                  updateActiveSheet<ExcelSheet>((s) => ({ ...s, colCount: s.colCount + 1 }))
                }
                className="shrink-0 whitespace-nowrap rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                {t('spreadsheet.triMode.addCol')}
              </button>
              <button
                type="button"
                data-testid="excel-del-col"
                onClick={() => handleExcelDeleteRowOrCol('col')}
                className="shrink-0 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"
                title={t('spreadsheet.triMode.delCol')}
              >
                -C
              </button>
              <button
                type="button"
                data-testid="excel-add-row"
                onClick={() =>
                  updateActiveSheet<ExcelSheet>((s) => ({ ...s, rowCount: s.rowCount + 1 }))
                }
                className="shrink-0 whitespace-nowrap rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                {t('spreadsheet.triMode.addRow')}
              </button>
              <button
                type="button"
                data-testid="excel-del-row"
                onClick={() => handleExcelDeleteRowOrCol('row')}
                className="shrink-0 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"
                title={t('spreadsheet.triMode.delRow')}
              >
                -R
              </button>

              <span className="h-3.5 w-px shrink-0 bg-slate-300" />

              {/* Cross-Ref Dropdown (+Origin / +SPSS) */}
              <div className="relative shrink-0" ref={crossRefMenuRef}>
                <button
                  type="button"
                  data-testid="excel-crossref-menu-btn"
                  onClick={() => setCrossRefMenuOpen((o) => !o)}
                  className="whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  {t('spreadsheet.triMode.crossRefMenu')}
                </button>
                {crossRefMenuOpen && (
                  <div className="absolute left-0 top-full z-40 mt-1 w-44 rounded border border-slate-200 bg-white py-1 shadow-lg">
                    <button
                      type="button"
                      data-testid="excel-ref-origin-btn"
                      onClick={() => {
                        handleExcelInsertCrossRef('origin');
                        setCrossRefMenuOpen(false);
                      }}
                      className="flex w-full items-center px-3 py-1.5 text-left text-xs text-cyan-800 hover:bg-cyan-50"
                    >
                      {t('spreadsheet.triMode.insertOriginRef')}
                    </button>
                    <button
                      type="button"
                      data-testid="excel-ref-spss-btn"
                      onClick={() => {
                        handleExcelInsertCrossRef('spss');
                        setCrossRefMenuOpen(false);
                      }}
                      className="flex w-full items-center px-3 py-1.5 text-left text-xs text-violet-800 hover:bg-violet-50"
                    >
                      {t('spreadsheet.triMode.insertSpssRef')}
                    </button>
                  </div>
                )}
              </div>

              {/* Convert Sheet Dropdown (Promote to Origin / SPSS / Clear Range) */}
              <div className="relative shrink-0" ref={convertMenuRef}>
                <button
                  type="button"
                  data-testid="excel-convert-menu-btn"
                  onClick={() => setConvertMenuOpen((o) => !o)}
                  className="whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  {t('spreadsheet.triMode.convertSheetMenu')}
                </button>
                {convertMenuOpen && (
                  <div className="absolute left-0 top-full z-40 mt-1 w-44 rounded border border-slate-200 bg-white py-1 shadow-lg">
                    <button
                      type="button"
                      data-testid="excel-promote-origin"
                      onClick={() => {
                        handlePromoteExcel('origin');
                        setConvertMenuOpen(false);
                      }}
                      className="flex w-full items-center px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                    >
                      {t('spreadsheet.triMode.promoteToOrigin')}
                    </button>
                    <button
                      type="button"
                      data-testid="excel-promote-spss"
                      onClick={() => {
                        handlePromoteExcel('spss');
                        setConvertMenuOpen(false);
                      }}
                      className="flex w-full items-center px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100"
                    >
                      {t('spreadsheet.triMode.promoteToSpss')}
                    </button>
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      data-testid="excel-clear-btn"
                      onClick={() => {
                        handleExcelClearSelectedRange();
                        setConvertMenuOpen(false);
                      }}
                      className="flex w-full items-center px-3 py-1.5 text-left text-xs text-rose-700 hover:bg-rose-50"
                    >
                      {t('spreadsheet.triMode.clearRange')}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {/* SPSS CONTEXT TOOLBAR (Single-Row) */}
          {activeSheet.kind === 'spss' && (
            <>
              {spssSubView === 'data' ? (
                <button
                  type="button"
                  data-testid="spss-add-case"
                  onClick={handleSpssAddCase}
                  className="shrink-0 whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  {t('spreadsheet.triMode.addCase')}
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="spss-add-variable"
                  onClick={handleSpssAddVariable}
                  className="shrink-0 whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  {t('spreadsheet.triMode.addVariable')}
                </button>
              )}

              <button
                type="button"
                data-testid="spss-value-labels-toggle"
                onClick={() => setShowValueLabels((v) => !v)}
                className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-medium ${
                  showValueLabels
                    ? 'border-violet-600 bg-violet-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t('spreadsheet.triMode.valueLabelsBtn')}
              </button>

              <div className="relative shrink-0" ref={analyzeMenuRef}>
                <button
                  type="button"
                  data-testid="spss-analyze-btn"
                  onClick={() => setAnalyzeMenuOpen((o) => !o)}
                  className="whitespace-nowrap rounded border border-slate-900 bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                >
                  {t('spreadsheet.triMode.analyzeMenu')}
                </button>
                {analyzeMenuOpen && (
                  <div
                    data-testid="spss-analyze-dropdown"
                    className="absolute left-0 top-full z-40 mt-1 w-64 rounded border border-slate-200 bg-white py-1 shadow-lg"
                  >
                    {(
                      [
                        ['descriptives', t('spreadsheet.triMode.statDescriptives')],
                        ['ttest', t('spreadsheet.triMode.statTTest')],
                        ['anova', t('spreadsheet.triMode.statAnova')],
                        ['pearson', t('spreadsheet.triMode.statPearson')],
                        ['spearman', t('spreadsheet.triMode.statSpearman')],
                        ['regression', t('spreadsheet.triMode.statRegression')],
                      ] as Array<[SpssAnalysisKind, string]>
                    ).map(([kind, label]) => (
                      <button
                        key={kind}
                        type="button"
                        data-testid={`spss-analyze-item-${kind}`}
                        onClick={() => runSpssAnalysis(kind)}
                        className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-violet-50 hover:text-violet-900"
                      >
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                data-testid="spss-output-toggle"
                onClick={() => setOutputViewerOpen((v) => !v)}
                className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-medium ${
                  outputViewerOpen
                    ? 'border-violet-600 bg-violet-50 text-violet-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t('spreadsheet.triMode.outputViewer')}
                {spssOutputs.length > 0 ? ` (${spssOutputs.length})` : ''}
              </button>
            </>
          )}
        </div>

        {/* Right Minimal Export & Workbench Plot Actions */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="sheet-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="whitespace-nowrap rounded border border-emerald-600 bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            💾 {t('fileManager.saveBtn')}
          </button>

          <button
            type="button"
            data-testid="sheet-publish-table-btn"
            onClick={handlePublishTableToAssetBus}
            className="whitespace-nowrap rounded border border-indigo-500 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
          >
            {t('assetBus.publishTableBtn')}
          </button>

          <button
            type="button"
            data-testid="sheet-export-csv-btn"
            onClick={handleExportIeeeCsv}
            title={t('spreadsheet.triMode.fileExportCsv')}
            className="whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            {t('spreadsheet.triMode.csvExportCompact')}
          </button>

          {activeSheet.kind === 'origin' && (
            <select
              data-testid="sheet-plot-col-select"
              aria-label={t('spreadsheet.plotColumnAria')}
              value={plotColId}
              onChange={(e) => setPlotColId(e.target.value)}
              className="max-w-[92px] truncate rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700"
            >
              {originDisplayedColumns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id}
                </option>
              ))}
            </select>
          )}

          {(onPlotInGraphStudio || onPlotInWorkbench) && (
            <button
              type="button"
              data-testid="sheet-plot-workbench-btn"
              onClick={handlePlotInWorkbench}
              className="whitespace-nowrap rounded border border-cyan-600 bg-cyan-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-cyan-700"
            >
              {t('workbookPro.plotGraphBtn')}
            </button>
          )}
        </div>
      </div>

      {/* Transient Notice Banner */}
      {notice && (
        <div
          data-testid="spreadsheet-notice"
          className="flex items-center justify-between border-b border-cyan-200 bg-cyan-50 px-3 py-1 text-[11px] text-cyan-900"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="ml-2 font-mono text-xs text-cyan-700 hover:text-cyan-950"
          >
            ×
          </button>
        </div>
      )}

      {/* Excel fx Formula Bar + Formula Autocomplete Popover (Excel mode only) */}
      {activeSheet.kind === 'excel' && (() => {
        const trimmedFx = formulaDraft.trim();
        const fxQuery = trimmedFx.startsWith('=')
          ? trimmedFx.slice(1).split('(')[0].toUpperCase()
          : '';
        const showAutoComplete =
          trimmedFx.startsWith('=') && !trimmedFx.includes(')') && fxQuery.length <= 10;
        const matchingFormulas = showAutoComplete
          ? FORMULA_CATALOG.filter(
              (f) => !fxQuery || f.name.startsWith(fxQuery) || f.name.includes(fxQuery)
            ).slice(0, 6)
          : [];
        return (
          <div className="relative border-b border-slate-200 bg-white px-3 py-1">
            <div className="flex items-center gap-2">
              <span
                data-testid="excel-fx-addr"
                className="inline-flex min-w-[56px] items-center justify-center rounded border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800"
              >
                {selectionLabel}
              </span>
              <span className="font-serif text-xs font-bold italic text-slate-500">fx</span>
              <input
                type="text"
                data-testid="excel-fx-input"
                value={formulaDraft}
                onChange={(e) => setFormulaDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Tab' && matchingFormulas.length > 0) {
                    e.preventDefault();
                    setFormulaDraft(`=${matchingFormulas[0].snippet}`);
                  } else if (e.key === 'Enter') {
                    commitExcelCell(selectedCell, formulaDraft);
                    setIsEditingExcelCell(false);
                    excelGridContainerRef.current?.focus();
                  } else if (e.key === 'Escape') {
                    setFormulaDraft(activeSheet.cells[selectedCell]?.raw ?? '');
                    setIsEditingExcelCell(false);
                    excelGridContainerRef.current?.focus();
                  }
                }}
                onBlur={() => commitExcelCell(selectedCell, formulaDraft)}
                placeholder={t('spreadsheet.triMode.formulaPlaceholder')}
                className="flex-1 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
              />
              {activeSheet.evaluated?.[selectedCell] && (
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  = {activeSheet.evaluated[selectedCell].display}
                </span>
              )}
            </div>
            {matchingFormulas.length > 0 && (
              <div
                data-testid="excel-formula-autocomplete"
                className="absolute left-20 top-full z-40 mt-0.5 w-80 border border-slate-300 bg-white py-1 shadow-lg"
              >
                <div className="border-b border-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-500">
                  {t('workbookPro.formulaHintTitle')}
                </div>
                {matchingFormulas.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    data-testid={`formula-opt-${item.name}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setFormulaDraft(`=${item.snippet}`);
                    }}
                    className="flex w-full items-center justify-between gap-2 px-2.5 py-1 text-left text-[11px] hover:bg-emerald-50"
                  >
                    <span className="font-mono font-semibold text-emerald-700">
                      {item.signature}
                    </span>
                    <span className="truncate text-[10px] text-slate-500">{item.description}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Main Content Area — Modular React.memo Panes (v9.1) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {activeSheet.kind === 'origin' && (
          <OriginGridPane
            sheet={activeSheet}
            displayedColumns={originDisplayedColumns}
            originRowCount={originRowCount}
            originBloodlineMode={originBloodlineMode}
            bloodlineState={bloodlineState}
            plotColId={plotColId}
            plotPreviewOpen={plotPreviewOpen}
            fdfDrawerOpen={fdfDrawerOpen}
            fdfPresetKey={fdfPresetKey}
            fitResult={fitResult}
            originPlotSeries={originPlotSeries}
            windowInstanceId={windowInstanceId}
            onCycleAxis={handleOriginCycleAxis}
            onSetAxisRole={handleOriginSetAxisRole}
            onSortByCol={handleOriginSortByCol}
            onDeleteCol={handleOriginDeleteCol}
            onInsertColAt={handleOriginInsertColAt}
            onDeleteRow={handleOriginDeleteRow}
            onInsertRowBelow={handleOriginInsertRowBelow}
            onMetaChange={handleOriginMetaChange}
            onCellChange={handleOriginCellChange}
            onPaste={handleOriginPaste}
            onPlotColInGraphStudio={(colId) => handlePlotOriginCol(colId)}
            onChangeFdfPreset={(key, fdf) => {
              setFdfPresetKey(key);
              updateActiveSheet<OriginSheet>((sheet) => ({ ...sheet, fdfText: fdf }));
            }}
            onChangeFdfText={(fdf) =>
              updateActiveSheet<OriginSheet>((sheet) => ({ ...sheet, fdfText: fdf }))
            }
            onRunFdfFit={handleRunOriginFdfFit}
            onCloseFdfDrawer={() => setFdfDrawerOpen(false)}
          />
        )}

        {activeSheet.kind === 'excel' && (
          <ExcelGridPane
            sheet={activeSheet}
            selectedCell={selectedCell}
            selectionBounds={excelSelectionBounds}
            selectionLabel={selectionLabel}
            excelRangeStats={excelRangeStats}
            isEditingExcelCell={isEditingExcelCell}
            isSelectingRange={isSelectingRange}
            formulaDraft={formulaDraft}
            inlineInputRef={excelInlineInputRef}
            gridContainerRef={excelGridContainerRef}
            onKeyDown={handleExcelGridKeyDown}
            onPaste={handleExcelPaste}
            onSelectCell={selectExcelCell}
            onStartRangeSelect={() => setIsSelectingRange(true)}
            onExtendRangeSelect={(addr) => setSelectionEnd(addr)}
            onDoubleClickCell={(addr, raw) => {
              selectExcelCell(addr, false);
              setFormulaDraft(raw);
              setIsEditingExcelCell(true);
            }}
            onChangeDraft={setFormulaDraft}
            onCommitCell={commitExcelCell}
            onCancelEdit={(raw) => {
              setFormulaDraft(raw);
              setIsEditingExcelCell(false);
            }}
            onMoveSelection={moveExcelSelection}
            onSetCellFormat={handleExcelFormatChange}
            onClearSelected={handleExcelClearSelectedRange}
            onPlotExcelInGraphStudio={handlePlotInWorkbench}
          />
        )}

        {activeSheet.kind === 'spss' && (
          <SpssGridPane
            sheet={activeSheet}
            spssSubView={spssSubView}
            showValueLabels={showValueLabels}
            outputViewerOpen={outputViewerOpen}
            activeAnalysis={activeAnalysis}
            spssDepVarId={spssDepVarId}
            spssGroupVarId={spssGroupVarId}
            spssIndepVarId={spssIndepVarId}
            spssNumericVars={spssNumericVars}
            spssOutputs={spssOutputs}
            expandedLatexIds={expandedLatexIds}
            onChangeSubView={setSpssSubView}
            onDeleteCase={handleSpssDeleteCase}
            onCellChange={handleSpssCellChange}
            onDeleteVariable={handleSpssDeleteVariable}
            onVariableChange={handleSpssVariableChange}
            onChangeDepVar={setSpssDepVarId}
            onChangeGroupVar={setSpssGroupVarId}
            onChangeIndepVar={setSpssIndepVarId}
            onRunAnalysis={runSpssAnalysis}
            onCopyLatex={handleCopyLatexBlock}
            onRemoveOutput={(id) =>
              setSpssOutputs((prev) => prev.filter((item) => item.id !== id))
            }
            onClearOutputs={() => setSpssOutputs([])}
            onCloseOutputViewer={() => setOutputViewerOpen(false)}
            onToggleLatexExpand={(id, open) =>
              setExpandedLatexIds((prev) => ({ ...prev, [id]: open }))
            }
          />
        )}
      </div>

      {/* Bottom Workbook Sheet Tabs Bar */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-300 bg-slate-100 px-2 py-1">
        <div role="tablist" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {workbook.sheets.map((sheet) => {
            const isActive = sheet.id === activeSheet.id;
            const isRenaming = renamingTabId === sheet.id;
            return (
              <div
                key={sheet.id}
                role="tab"
                aria-selected={isActive}
                data-testid={`workbook-tab-${sheet.id}`}
                title={t('spreadsheet.triMode.renameSheetHint')}
                onClick={() => {
                  setWorkbook((prev) => ({ ...prev, activeSheetId: sheet.id }));
                }}
                onDoubleClick={() => {
                  setRenamingTabId(sheet.id);
                  setRenameDraft(sheet.name);
                }}
                className={`group flex shrink-0 cursor-pointer items-center gap-1.5 rounded-t border px-2.5 py-1 text-[11px] font-medium ${
                  isActive
                    ? 'border-slate-300 bg-white text-slate-950 shadow-xs'
                    : 'border-transparent bg-slate-200/70 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <SheetModeBadge kind={sheet.kind} />
                {isRenaming ? (
                  <input
                    type="text"
                    autoFocus
                    value={renameDraft}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitTabRename(sheet.id);
                      if (e.key === 'Escape') setRenamingTabId(null);
                    }}
                    onBlur={() => commitTabRename(sheet.id)}
                    className="w-24 rounded border border-cyan-500 bg-white px-1 text-[11px] text-slate-900 focus:outline-none"
                  />
                ) : (
                  <span>{sheet.name}</span>
                )}
                {workbook.sheets.length > 1 && !isRenaming && (
                  <button
                    type="button"
                    aria-label={t('spreadsheet.triMode.deleteSheet')}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSheet(sheet.id);
                    }}
                    className="ml-0.5 text-[11px] text-slate-400 opacity-60 hover:text-rose-600 hover:opacity-100"
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Quick-Add Typed Sheet Buttons */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="workbook-add-origin"
            onClick={() => handleAddSheet('origin')}
            className="rounded border border-cyan-300 bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold text-cyan-800 hover:bg-cyan-100"
          >
            {t('spreadsheet.triMode.addOriginSheet')}
          </button>
          <button
            type="button"
            data-testid="workbook-add-excel"
            onClick={() => handleAddSheet('excel')}
            className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            {t('spreadsheet.triMode.addExcelSheet')}
          </button>
          <button
            type="button"
            data-testid="workbook-add-spss"
            onClick={() => handleAddSheet('spss')}
            className="rounded border border-violet-300 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-800 hover:bg-violet-100"
          >
            {t('spreadsheet.triMode.addSpssSheet')}
          </button>
        </div>
      </div>
      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={`${(workbook.title || 'workbook').replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.lfwb.json`}
        extension=".lfwb.json"
        defaultFolderPath="/試算表與繪圖"
        studioToolId="spreadsheet"
        mimeType="application/json"
        defaultTags={['Workbook', activeSheet.kind.toUpperCase()]}
        getPayload={() => ({ content: serializeWorkbookJson(workbook) })}
        onSaved={(saved) => {
          setSaveToast(
            t('fileManager.savedSuccess', {
              name: saved.name,
              folder: saved.folderPath ?? '/試算表與繪圖',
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
