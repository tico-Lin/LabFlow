// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v8.3 — Unified Tri-Mode Scientific Workbook Engine
 *
 * Unifies Origin Scientific Sheets, Excel Freeform Grid Sheets, and IBM SPSS Statistical Sheets
 * under one reactive data container with bidirectional cross-sheet formula resolution:
 *  - Excel -> Origin/SPSS: =ORIGIN('SheetName', 'Col_B', 'MAX' | 'MEAN' | 'MIN' | 'SUM' | row)
 *                          =SPSS('SheetName', 'VarName', 'MEAN' | 'SD' | 'N' | row)
 *  - Origin -> Excel:      F(x)= col(B) / EXCEL('Lab_Summary', 'B2')
 *                          F(x)= np.gradient($Col_B, $Col_A)
 *  - Tri-Mode Promotion:   promoteOriginToSpss, promoteExcelRangeToOrigin, promoteExcelRangeToSpss
 */

import type { AxisRole, SpreadsheetColumn } from './corePlatformEngine';
import { computeDescriptives, filterValidNumericValues, isMissingValue } from './statisticsEngine';

export type OriginAxisRole = AxisRole;
export type OriginColumn = SpreadsheetColumn;
export type SheetKind = 'origin' | 'excel' | 'spss';

export type ExcelNumberFormat = 'general' | 'fixed2' | 'fixed4' | 'percent' | 'sci';

export interface ExcelCell {
  raw: string;
  format?: ExcelNumberFormat;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
}

export interface ExcelEvaluatedCell {
  value: string | number | boolean | null;
  display: string;
  error?: string;
}

export interface OriginSheet {
  id: string;
  name: string;
  kind: 'origin';
  columns: SpreadsheetColumn[];
  evaluatedColumns?: SpreadsheetColumn[];
  fdfText: string;
  lastError?: string | null;
}

export interface ExcelSheet {
  id: string;
  name: string;
  kind: 'excel';
  rowCount: number;
  colCount: number;
  cells: Record<string, ExcelCell>;
  evaluated?: Record<string, ExcelEvaluatedCell>;
}

export type SpssMeasure = 'Nominal' | 'Ordinal' | 'Scale';

export interface SpssVariable {
  id: string;
  name: string;
  type: 'Numeric' | 'String';
  decimals: number;
  label: string;
  valueLabelsText: string;
  valueLabels: Record<string, string>;
  missingText: string;
  missingCodes: number[];
  measure: SpssMeasure;
}

export interface SpssSheet {
  id: string;
  name: string;
  kind: 'spss';
  variables: SpssVariable[];
  rows: Array<Record<string, string | number | null>>;
}

export type WorkbookSheet = OriginSheet | ExcelSheet | SpssSheet;

export interface UnifiedWorkbook {
  id: string;
  title: string;
  activeSheetId: string;
  sheets: WorkbookSheet[];
}

export const DEFAULT_FDF_PRESETS: Record<string, { name: string; fdf: string }> = {
  GaussAmp: {
    name: 'GaussAmp (Peak)',
    fdf: `[General Information]
Function Name = GaussAmp
[Fitting Parameters]
Names = y0, A, xc, w
[Formula]
y = y0 + A*exp(-0.5*((x-xc)/w)^2)`,
  },
  Lorentz: {
    name: 'Lorentz (Spectroscopy)',
    fdf: `[General Information]
Function Name = Lorentz
[Fitting Parameters]
Names = y0, A, xc, w
[Formula]
y = y0 + (2*A/pi)*(w/(4*(x-xc)^2 + w^2))`,
  },
  Linear: {
    name: 'Linear (Calibration)',
    fdf: `[General Information]
Function Name = Linear
[Fitting Parameters]
Names = a, b
[Formula]
y = a + b*x`,
  },
  ExpDec1: {
    name: 'ExpDec1 (Relaxation)',
    fdf: `[General Information]
Function Name = ExpDec1
[Fitting Parameters]
Names = y0, A1, t1
[Formula]
y = y0 + A1*exp(-x/t1)`,
  },
};

export const AXIS_ROLE_CYCLE: AxisRole[] = ['X', 'Y', 'yEr±', 'Z', 'Label'];

export function nextAxisRole(current: AxisRole): AxisRole {
  const idx = AXIS_ROLE_CYCLE.indexOf(current);
  return AXIS_ROLE_CYCLE[(idx + 1) % AXIS_ROLE_CYCLE.length];
}

export function formatAxisRoleBadge(role: AxisRole): string {
  if (role === 'Label') return 'L';
  return role;
}

// ============================================================================
// 1. Address & SPSS Metadata Helpers
// ============================================================================

export function colIndexToLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function lettersToColIndex(letters: string): number {
  const upper = letters.toUpperCase();
  let acc = 0;
  for (let i = 0; i < upper.length; i++) {
    acc = acc * 26 + (upper.charCodeAt(i) - 64);
  }
  return acc - 1;
}

export function parseCellAddress(addr: string): { col: number; row: number } | null {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(addr.trim());
  if (!m) return null;
  const col = lettersToColIndex(m[1]);
  const row = Number(m[2]);
  if (!Number.isInteger(row) || row < 1 || col < 0) return null;
  return { col, row };
}

export function formatCellAddress(col: number, row: number): string {
  return `${colIndexToLetters(col)}${row}`;
}

export function parseValueLabelsString(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!text.trim()) return map;
  for (const part of text.split(/[;\n]/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    const v = trimmed.slice(eqIdx + 1).trim();
    if (k && v) map[k] = v;
  }
  return map;
}

export function parseMissingCodesString(text: string): number[] {
  if (!text.trim()) return [];
  const out: number[] = [];
  for (const part of text.split(/[,;\s]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const num = Number(trimmed);
    if (Number.isFinite(num)) out.push(num);
  }
  return out;
}

export function formatExcelDisplayValue(
  value: string | number | boolean | null,
  format: ExcelNumberFormat = 'general'
): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value)) return '#NUM!';
  switch (format) {
    case 'fixed2':
      return value.toFixed(2);
    case 'fixed4':
      return value.toFixed(4);
    case 'percent':
      return `${(value * 100).toFixed(2)}%`;
    case 'sci':
      return value.toExponential(3);
    default: {
      if (Number.isInteger(value)) return String(value);
      return Number(value.toPrecision(7)).toString();
    }
  }
}

// ============================================================================
// 2. Safe Recursive-Descent Expression Parser (Excel & Origin)
// ============================================================================

type TokenKind =
  | 'number'
  | 'string'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'colon'
  | 'bang'
  | 'eof';

interface Token {
  kind: TokenKind;
  value: string;
}

function tokenizeFormula(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let str = '';
      i++;
      while (i < n && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < n) {
          str += src[i + 1];
          i += 2;
        } else {
          str += src[i++];
        }
      }
      if (i < n && src[i] === quote) i++;
      tokens.push({ kind: 'string', value: str });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < n && /[0-9]/.test(src[i + 1]))) {
      let start = i;
      while (i < n && /[0-9.]/.test(src[i])) i++;
      if (i < n && (src[i] === 'e' || src[i] === 'E')) {
        i++;
        if (i < n && (src[i] === '+' || src[i] === '-')) i++;
        while (i < n && /[0-9]/.test(src[i])) i++;
      }
      tokens.push({ kind: 'number', value: src.slice(start, i) });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let start = i;
      while (i < n && /[A-Za-z0-9_$.]/.test(src[i])) i++;
      tokens.push({ kind: 'ident', value: src.slice(start, i) });
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ')' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', value: ',' });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ kind: 'colon', value: ':' });
      i++;
      continue;
    }
    if (ch === '!') {
      tokens.push({ kind: 'bang', value: '!' });
      i++;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<>' || two === '!=' || two === '<=' || two === '>=' || two === '**') {
      tokens.push({ kind: 'op', value: two === '**' ? '^' : two });
      i += 2;
      continue;
    }
    if ('+-*/^=<>'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}"`);
  }
  tokens.push({ kind: 'eof', value: '' });
  return tokens;
}

type EvalValue = string | number | boolean | null | Array<string | number | boolean | null>;

interface FormulaContext {
  resolveCell: (addr: string) => string | number | boolean | null;
  resolveRange: (startAddr: string, endAddr: string) => Array<string | number | boolean | null>;
  resolveOrigin: (sheetName: string, colRef: string, rowOrAgg: string | number) => number | null;
  resolveSpss: (sheetName: string, varName: string, rowOrAgg: string | number) => string | number | null;
  resolveExcelRef?: (sheetName: string, cellAddr: string) => number | null;
  resolveExcelRange?: (
    sheetName: string,
    startAddr: string,
    endAddr: string
  ) => Array<string | number | boolean | null>;
  resolveVariable?: (name: string) => number | null;
}

function toNumeric(v: EvalValue): number {
  if (Array.isArray(v)) return v.length > 0 ? toNumeric(v[0]) : 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function flattenNumbers(args: EvalValue[]): number[] {
  const out: number[] = [];
  for (const arg of args) {
    if (Array.isArray(arg)) {
      for (const item of arg) {
        if (typeof item === 'number' && Number.isFinite(item)) {
          out.push(item);
        } else if (typeof item === 'string' && item.trim() !== '') {
          const n = Number(item);
          if (Number.isFinite(n)) out.push(n);
        }
      }
    } else if (typeof arg === 'number' && Number.isFinite(arg)) {
      out.push(arg);
    } else if (typeof arg === 'string' && arg.trim() !== '') {
      const n = Number(arg);
      if (Number.isFinite(n)) out.push(n);
    }
  }
  return out;
}

function evalExcelFunction(name: string, args: EvalValue[], ctx: FormulaContext): EvalValue {
  const fn = name.toUpperCase();
  switch (fn) {
    case 'SUM': {
      const nums = flattenNumbers(args);
      return nums.reduce((a, b) => a + b, 0);
    }
    case 'AVERAGE':
    case 'AVG':
    case 'MEAN': {
      const nums = flattenNumbers(args);
      if (nums.length === 0) throw new Error('#DIV/0!');
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    }
    case 'MEDIAN': {
      const nums = flattenNumbers(args).sort((a, b) => a - b);
      if (nums.length === 0) throw new Error('#NUM!');
      const mid = Math.floor(nums.length / 2);
      return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
    }
    case 'STDEV':
    case 'STDEV.S': {
      const nums = flattenNumbers(args);
      if (nums.length < 2) throw new Error('#DIV/0!');
      const m = nums.reduce((a, b) => a + b, 0) / nums.length;
      const v = nums.reduce((acc, x) => acc + (x - m) ** 2, 0) / (nums.length - 1);
      return Math.sqrt(v);
    }
    case 'STDEV.P':
    case 'STDEVP': {
      const nums = flattenNumbers(args);
      if (nums.length < 1) throw new Error('#DIV/0!');
      const m = nums.reduce((a, b) => a + b, 0) / nums.length;
      const v = nums.reduce((acc, x) => acc + (x - m) ** 2, 0) / nums.length;
      return Math.sqrt(v);
    }
    case 'VAR':
    case 'VAR.S': {
      const nums = flattenNumbers(args);
      if (nums.length < 2) throw new Error('#DIV/0!');
      const m = nums.reduce((a, b) => a + b, 0) / nums.length;
      return nums.reduce((acc, x) => acc + (x - m) ** 2, 0) / (nums.length - 1);
    }
    case 'CORREL':
    case 'SLOPE':
    case 'INTERCEPT': {
      const arr1 = flattenNumbers([args[0] ?? []]);
      const arr2 = flattenNumbers([args[1] ?? []]);
      const n = Math.min(arr1.length, arr2.length);
      if (n < 2) throw new Error('#DIV/0!');
      // In Excel, SLOPE(known_y, known_x) and INTERCEPT(known_y, known_x) take Y first, X second
      const ys = fn === 'CORREL' ? arr2.slice(0, n) : arr1.slice(0, n);
      const xs = fn === 'CORREL' ? arr1.slice(0, n) : arr2.slice(0, n);
      const mx = xs.reduce((a, b) => a + b, 0) / n;
      const my = ys.reduce((a, b) => a + b, 0) / n;
      let sxx = 0;
      let syy = 0;
      let sxy = 0;
      for (let i = 0; i < n; i++) {
        const dx = xs[i] - mx;
        const dy = ys[i] - my;
        sxx += dx * dx;
        syy += dy * dy;
        sxy += dx * dy;
      }
      if (fn === 'CORREL') {
        const denom = Math.sqrt(sxx * syy);
        if (denom === 0) throw new Error('#DIV/0!');
        return sxy / denom;
      }
      if (sxx === 0) throw new Error('#DIV/0!');
      const slope = sxy / sxx;
      return fn === 'SLOPE' ? slope : my - slope * mx;
    }
    case 'COUNTIF':
    case 'SUMIF': {
      const range = Array.isArray(args[0]) ? args[0] : [args[0] ?? null];
      const crit = String(args[1] ?? '').trim();
      const sumRange = args[2] !== undefined ? (Array.isArray(args[2]) ? args[2] : [args[2]]) : range;
      const matchCrit = (val: string | number | boolean | null): boolean => {
        if (val === null || val === undefined || val === '') return false;
        const opMatch = /^(>=|<=|<>|!=|>|<|=)(.+)$/.exec(crit);
        if (opMatch) {
          const op = opMatch[1];
          const rhsStr = opMatch[2].trim();
          const rhsNum = Number(rhsStr);
          const lhsNum = typeof val === 'number' ? val : Number(val);
          if (Number.isFinite(lhsNum) && Number.isFinite(rhsNum)) {
            if (op === '>=') return lhsNum >= rhsNum;
            if (op === '<=') return lhsNum <= rhsNum;
            if (op === '>') return lhsNum > rhsNum;
            if (op === '<') return lhsNum < rhsNum;
            if (op === '=') return Math.abs(lhsNum - rhsNum) < 1e-12;
            return Math.abs(lhsNum - rhsNum) >= 1e-12;
          }
          if (op === '=') return String(val).toLowerCase() === rhsStr.toLowerCase();
          if (op === '<>' || op === '!=') return String(val).toLowerCase() !== rhsStr.toLowerCase();
          return false;
        }
        const critNum = Number(crit);
        if (Number.isFinite(critNum) && typeof val === 'number') {
          return Math.abs(val - critNum) < 1e-12;
        }
        return String(val).toLowerCase() === crit.toLowerCase();
      };
      let count = 0;
      let sum = 0;
      for (let i = 0; i < range.length; i++) {
        if (matchCrit(range[i])) {
          count++;
          const sv = sumRange[i];
          const n = typeof sv === 'number' ? sv : Number(sv);
          if (Number.isFinite(n)) sum += n;
        }
      }
      return fn === 'COUNTIF' ? count : sum;
    }
    case 'CONCAT':
    case 'CONCATENATE': {
      return args
        .flatMap((a) => (Array.isArray(a) ? a : [a]))
        .map((v) => (v === null || v === undefined ? '' : String(v)))
        .join('');
    }
    case 'MIN': {
      const nums = flattenNumbers(args);
      return nums.length === 0 ? 0 : Math.min(...nums);
    }
    case 'MAX': {
      const nums = flattenNumbers(args);
      return nums.length === 0 ? 0 : Math.max(...nums);
    }
    case 'COUNT': {
      return flattenNumbers(args).length;
    }
    case 'ROUND': {
      const val = toNumeric(args[0] ?? 0);
      const digits = Math.round(toNumeric(args[1] ?? 0));
      const factor = 10 ** digits;
      return Math.round(val * factor) / factor;
    }
    case 'ABS':
    case 'NP.ABS':
      return Math.abs(toNumeric(args[0] ?? 0));
    case 'SQRT':
    case 'NP.SQRT': {
      const val = toNumeric(args[0] ?? 0);
      if (val < 0) throw new Error('#NUM!');
      return Math.sqrt(val);
    }
    case 'POWER':
    case 'POW':
      return Math.pow(toNumeric(args[0] ?? 0), toNumeric(args[1] ?? 1));
    case 'LN':
    case 'LOG':
    case 'NP.LOG': {
      const val = toNumeric(args[0] ?? 0);
      if (val <= 0) throw new Error('#NUM!');
      return Math.log(val);
    }
    case 'LOG10':
    case 'NP.LOG10': {
      const val = toNumeric(args[0] ?? 0);
      if (val <= 0) throw new Error('#NUM!');
      return Math.log10(val);
    }
    case 'EXP':
    case 'NP.EXP':
      return Math.exp(toNumeric(args[0] ?? 0));
    case 'SIN':
    case 'NP.SIN':
      return Math.sin(toNumeric(args[0] ?? 0));
    case 'COS':
    case 'NP.COS':
      return Math.cos(toNumeric(args[0] ?? 0));
    case 'IF': {
      const cond = args[0];
      const truthy = typeof cond === 'boolean' ? cond : Boolean(toNumeric(cond ?? 0));
      return truthy ? (args[1] ?? true) : (args[2] ?? false);
    }
    case 'ORIGIN': {
      const sheetName = String(args[0] ?? '');
      const colRef = String(args[1] ?? '');
      const rowOrAggRaw = args[2] ?? 'MEAN';
      const rowOrAgg = typeof rowOrAggRaw === 'number' ? rowOrAggRaw : String(rowOrAggRaw);
      const res = ctx.resolveOrigin(sheetName, colRef, rowOrAgg);
      if (res === null || !Number.isFinite(res)) throw new Error('#REF!');
      return res;
    }
    case 'SPSS': {
      const sheetName = String(args[0] ?? '');
      const varName = String(args[1] ?? '');
      const rowOrAggRaw = args[2] ?? 'MEAN';
      const rowOrAgg = typeof rowOrAggRaw === 'number' ? rowOrAggRaw : String(rowOrAggRaw);
      const res = ctx.resolveSpss(sheetName, varName, rowOrAgg);
      if (res === null) throw new Error('#REF!');
      return res;
    }
    case 'EXCEL': {
      if (!ctx.resolveExcelRef) throw new Error('#NAME?');
      const sheetName = String(args[0] ?? '');
      const addr = String(args[1] ?? '');
      const res = ctx.resolveExcelRef(sheetName, addr);
      if (res === null || !Number.isFinite(res)) throw new Error('#REF!');
      return res;
    }
    default:
      throw new Error(`#NAME? (${name})`);
  }
}

function evaluateExpression(expr: string, ctx: FormulaContext): EvalValue {
  const tokens = tokenizeFormula(expr);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseComparison(): EvalValue {
    let left = parseAddSub();
    while (peek().kind === 'op' && ['=', '<>', '!=', '<', '<=', '>', '>='].includes(peek().value)) {
      const op = consume().value;
      const right = parseAddSub();
      if (typeof left === 'string' && typeof right === 'string') {
        if (op === '=') left = left === right;
        else if (op === '<>' || op === '!=') left = left !== right;
        else if (op === '<') left = left < right;
        else if (op === '<=') left = left <= right;
        else if (op === '>') left = left > right;
        else left = left >= right;
      } else {
        const l = toNumeric(left);
        const r = toNumeric(right);
        if (op === '=') left = Math.abs(l - r) < 1e-12;
        else if (op === '<>' || op === '!=') left = Math.abs(l - r) >= 1e-12;
        else if (op === '<') left = l < r;
        else if (op === '<=') left = l <= r;
        else if (op === '>') left = l > r;
        else left = l >= r;
      }
    }
    return left;
  }

  function parseAddSub(): EvalValue {
    let left = parseMulDiv();
    while (peek().kind === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMulDiv();
      left = op === '+' ? toNumeric(left) + toNumeric(right) : toNumeric(left) - toNumeric(right);
    }
    return left;
  }

  function parseMulDiv(): EvalValue {
    let left = parsePower();
    while (peek().kind === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parsePower();
      if (op === '*') {
        left = toNumeric(left) * toNumeric(right);
      } else {
        const denom = toNumeric(right);
        if (denom === 0) throw new Error('#DIV/0!');
        left = toNumeric(left) / denom;
      }
    }
    return left;
  }

  function parsePower(): EvalValue {
    const base = parseUnary();
    if (peek().kind === 'op' && peek().value === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(toNumeric(base), toNumeric(exp));
    }
    return base;
  }

  function parseUnary(): EvalValue {
    if (peek().kind === 'op' && peek().value === '+') {
      consume();
      return toNumeric(parseUnary());
    }
    if (peek().kind === 'op' && peek().value === '-') {
      consume();
      return -toNumeric(parseUnary());
    }
    return parsePrimary();
  }

  function parsePrimary(): EvalValue {
    const tok = peek();
    if (tok.kind === 'number') {
      consume();
      return Number(tok.value);
    }
    if (tok.kind === 'string') {
      consume();
      // Support 'Sheet Name'!A1 or 'Sheet Name'!A1:B5
      if (peek().kind === 'bang') {
        consume();
        const startTok = consume();
        if (startTok.kind !== 'ident') throw new Error('#REF!');
        if (peek().kind === 'colon') {
          consume();
          const endTok = consume();
          if (endTok.kind !== 'ident') throw new Error('#REF!');
          if (!ctx.resolveExcelRange) throw new Error('#REF!');
          return ctx.resolveExcelRange(tok.value, startTok.value, endTok.value);
        }
        if (!ctx.resolveExcelRef) throw new Error('#REF!');
        const val = ctx.resolveExcelRef(tok.value, startTok.value);
        if (val === null) throw new Error('#REF!');
        return val;
      }
      return tok.value;
    }
    if (tok.kind === 'lparen') {
      consume();
      const val = parseComparison();
      if (peek().kind !== 'rparen') throw new Error('Missing )');
      consume();
      return val;
    }
    if (tok.kind === 'ident') {
      consume();
      const upper = tok.value.toUpperCase();
      // Support SheetName!A1 or SheetName!A1:B5
      if (peek().kind === 'bang') {
        consume();
        const startTok = consume();
        if (startTok.kind !== 'ident') throw new Error('#REF!');
        if (peek().kind === 'colon') {
          consume();
          const endTok = consume();
          if (endTok.kind !== 'ident') throw new Error('#REF!');
          if (!ctx.resolveExcelRange) throw new Error('#REF!');
          return ctx.resolveExcelRange(tok.value, startTok.value, endTok.value);
        }
        if (!ctx.resolveExcelRef) throw new Error('#REF!');
        const val = ctx.resolveExcelRef(tok.value, startTok.value);
        if (val === null) throw new Error('#REF!');
        return val;
      }
      if (peek().kind === 'lparen') {
        consume();
        const args: EvalValue[] = [];
        if (peek().kind !== 'rparen') {
          args.push(parseComparison());
          while (peek().kind === 'comma') {
            consume();
            args.push(parseComparison());
          }
        }
        if (peek().kind !== 'rparen') throw new Error('Missing )');
        consume();
        return evalExcelFunction(tok.value, args, ctx);
      }
      if (upper === 'TRUE') return true;
      if (upper === 'FALSE') return false;
      if (upper === 'PI') return Math.PI;

      // Range A1:C10
      if (peek().kind === 'colon') {
        consume();
        const endTok = consume();
        if (endTok.kind !== 'ident') throw new Error('#REF!');
        return ctx.resolveRange(tok.value, endTok.value);
      }

      if (ctx.resolveVariable) {
        const varVal = ctx.resolveVariable(tok.value);
        if (varVal !== null) return varVal;
      }

      if (parseCellAddress(tok.value)) {
        return ctx.resolveCell(tok.value);
      }

      throw new Error(`#NAME? (${tok.value})`);
    }
    throw new Error(`Unexpected token "${tok.value}"`);
  }

  return parseComparison();
}

// ============================================================================
// 3. Cross-Sheet Resolvers & Multi-Pass Workbook Evaluation
// ============================================================================

function findOriginColumn(sheet: OriginSheet, colRef: string): SpreadsheetColumn | undefined {
  const cols = sheet.evaluatedColumns ?? sheet.columns;
  const trimmed = colRef.trim();
  const byExact = cols.find((c) => c.id.toLowerCase() === trimmed.toLowerCase());
  if (byExact) return byExact;
  // Support letter shorthand like 'B' -> index 1 or Col_B
  if (/^[A-Za-z]+$/.test(trimmed)) {
    const byPrefixed = cols.find((c) => c.id.toLowerCase() === `col_${trimmed.toLowerCase()}`);
    if (byPrefixed) return byPrefixed;
    const idx = lettersToColIndex(trimmed);
    if (idx >= 0 && idx < cols.length) return cols[idx];
  }
  return cols.find((c) => c.longName.toLowerCase() === trimmed.toLowerCase());
}

function aggregateNumbers(values: number[], agg: string): number | null {
  const finite = values.filter((v) => Number.isFinite(v));
  const key = agg.trim().toUpperCase();
  if (key === 'COUNT' || key === 'N') return finite.length;
  if (finite.length === 0) return null;
  switch (key) {
    case 'MAX':
      return Math.max(...finite);
    case 'MIN':
      return Math.min(...finite);
    case 'SUM':
      return finite.reduce((a, b) => a + b, 0);
    case 'MEAN':
    case 'AVERAGE':
    case 'AVG':
      return finite.reduce((a, b) => a + b, 0) / finite.length;
    case 'SD':
    case 'STDEV':
      return computeDescriptives(finite).sd;
    case 'MEDIAN':
      return computeDescriptives(finite).median;
    default:
      return null;
  }
}

function resolveOriginCrossRef(
  sheets: WorkbookSheet[],
  sheetName: string,
  colRef: string,
  rowOrAgg: string | number
): number | null {
  const sheet = sheets.find(
    (s): s is OriginSheet =>
      s.kind === 'origin' &&
      (s.name.toLowerCase() === sheetName.trim().toLowerCase() || s.id === sheetName.trim())
  );
  if (!sheet) return null;
  const col = findOriginColumn(sheet, colRef);
  if (!col) return null;
  if (typeof rowOrAgg === 'number' || /^\d+$/.test(String(rowOrAgg).trim())) {
    const idx = Math.floor(Number(rowOrAgg)) - 1;
    if (idx < 0 || idx >= col.values.length) return null;
    return Number.isFinite(col.values[idx]) ? col.values[idx] : null;
  }
  return aggregateNumbers(col.values, String(rowOrAgg));
}

function resolveSpssCrossRef(
  sheets: WorkbookSheet[],
  sheetName: string,
  varName: string,
  rowOrAgg: string | number
): string | number | null {
  const sheet = sheets.find(
    (s): s is SpssSheet =>
      s.kind === 'spss' &&
      (s.name.toLowerCase() === sheetName.trim().toLowerCase() || s.id === sheetName.trim())
  );
  if (!sheet) return null;
  const variable = sheet.variables.find(
    (v) => v.name.toLowerCase() === varName.trim().toLowerCase() || v.id === varName.trim()
  );
  if (!variable) return null;

  const rawValues = sheet.rows.map((r) => r[variable.id] ?? null);
  if (typeof rowOrAgg === 'number' || /^\d+$/.test(String(rowOrAgg).trim())) {
    const idx = Math.floor(Number(rowOrAgg)) - 1;
    if (idx < 0 || idx >= rawValues.length) return null;
    const raw = rawValues[idx];
    if (variable.type === 'Numeric' && isMissingValue(raw, variable.missingCodes)) return null;
    return raw;
  }

  const { valid } = filterValidNumericValues(rawValues, variable.missingCodes);
  return aggregateNumbers(valid, String(rowOrAgg));
}

function resolveExcelNumericCell(
  sheets: WorkbookSheet[],
  sheetName: string,
  cellAddr: string
): number | null {
  const sheet = sheets.find(
    (s): s is ExcelSheet =>
      s.kind === 'excel' &&
      (s.name.toLowerCase() === sheetName.trim().toLowerCase() || s.id === sheetName.trim())
  );
  if (!sheet) return null;
  const parsed = parseCellAddress(cellAddr);
  if (!parsed) return null;
  const canonical = formatCellAddress(parsed.col, parsed.row);
  const evalCell = sheet.evaluated?.[canonical];
  if (evalCell && typeof evalCell.value === 'number' && Number.isFinite(evalCell.value)) {
    return evalCell.value;
  }
  const raw = sheet.cells[canonical]?.raw;
  if (raw !== undefined && !raw.trim().startsWith('=')) {
    const n = Number(raw.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function evaluateExcelSheet(sheet: ExcelSheet, allSheets: WorkbookSheet[]): ExcelSheet {
  const evaluated: Record<string, ExcelEvaluatedCell> = {};
  const visiting = new Set<string>();

  const evalCellByAddr = (addr: string): string | number | boolean | null => {
    const parsed = parseCellAddress(addr);
    if (!parsed) throw new Error('#REF!');
    const key = formatCellAddress(parsed.col, parsed.row);
    if (evaluated[key]) {
      if (evaluated[key].error) throw new Error(evaluated[key].error);
      return evaluated[key].value;
    }
    if (visiting.has(key)) {
      evaluated[key] = { value: null, display: '#CYCLE!', error: '#CYCLE!' };
      throw new Error('#CYCLE!');
    }

    const cell = sheet.cells[key];
    if (!cell || cell.raw.trim() === '') {
      evaluated[key] = { value: null, display: '' };
      return null;
    }

    const raw = cell.raw.trim();
    if (!raw.startsWith('=')) {
      const asNum = Number(raw);
      if (raw !== '' && Number.isFinite(asNum)) {
        evaluated[key] = {
          value: asNum,
          display: formatExcelDisplayValue(asNum, cell.format),
        };
        return asNum;
      }
      if (raw.toUpperCase() === 'TRUE' || raw.toUpperCase() === 'FALSE') {
        const b = raw.toUpperCase() === 'TRUE';
        evaluated[key] = { value: b, display: b ? 'TRUE' : 'FALSE' };
        return b;
      }
      evaluated[key] = { value: raw, display: raw };
      return raw;
    }

    visiting.add(key);
    try {
      const ctx: FormulaContext = {
        resolveCell: (refAddr) => evalCellByAddr(refAddr),
        resolveRange: (startAddr, endAddr) => {
          const s = parseCellAddress(startAddr);
          const e = parseCellAddress(endAddr);
          if (!s || !e) throw new Error('#REF!');
          const minC = Math.min(s.col, e.col);
          const maxC = Math.max(s.col, e.col);
          const minR = Math.min(s.row, e.row);
          const maxR = Math.max(s.row, e.row);
          const vals: Array<string | number | boolean | null> = [];
          for (let r = minR; r <= maxR; r++) {
            for (let c = minC; c <= maxC; c++) {
              vals.push(evalCellByAddr(formatCellAddress(c, r)));
            }
          }
          return vals;
        },
        resolveOrigin: (sName, colRef, rowOrAgg) =>
          resolveOriginCrossRef(allSheets, sName, colRef, rowOrAgg),
        resolveSpss: (sName, varName, rowOrAgg) =>
          resolveSpssCrossRef(allSheets, sName, varName, rowOrAgg),
        resolveExcelRef: (sName, refAddr) => resolveExcelNumericCell(allSheets, sName, refAddr),
        resolveExcelRange: (sName, startAddr, endAddr) => {
          const target = allSheets.find(
            (s): s is ExcelSheet =>
              s.kind === 'excel' &&
              (s.name.toLowerCase() === sName.trim().toLowerCase() || s.id === sName.trim())
          );
          if (!target) throw new Error('#REF!');
          const s = parseCellAddress(startAddr);
          const e = parseCellAddress(endAddr);
          if (!s || !e) throw new Error('#REF!');
          const minC = Math.min(s.col, e.col);
          const maxC = Math.max(s.col, e.col);
          const minR = Math.min(s.row, e.row);
          const maxR = Math.max(s.row, e.row);
          const vals: Array<string | number | boolean | null> = [];
          for (let r = minR; r <= maxR; r++) {
            for (let c = minC; c <= maxC; c++) {
              const addr = formatCellAddress(c, r);
              const ev = target.evaluated?.[addr];
              if (ev && !ev.error) {
                vals.push(ev.value);
              } else {
                const rawVal = target.cells[addr]?.raw?.trim() ?? '';
                const num = Number(rawVal);
                vals.push(rawVal === '' ? null : Number.isFinite(num) ? num : rawVal);
              }
            }
          }
          return vals;
        },
      };

      const res = evaluateExpression(raw.slice(1), ctx);
      const scalar = Array.isArray(res) ? (res[0] ?? null) : res;
      evaluated[key] = {
        value: scalar,
        display: formatExcelDisplayValue(scalar, cell.format),
      };
      return scalar;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '#ERR!';
      const displayErr = msg.startsWith('#') ? msg : '#ERR!';
      evaluated[key] = { value: null, display: displayErr, error: displayErr };
      throw new Error(displayErr);
    } finally {
      visiting.delete(key);
    }
  };

  for (const key of Object.keys(sheet.cells)) {
    if (!evaluated[key]) {
      try {
        evalCellByAddr(key);
      } catch {
        // Error already recorded on evaluated[key]
      }
    }
  }

  return { ...sheet, evaluated };
}

function normalizeOriginFormula(formula: string, columns: SpreadsheetColumn[]): string {
  // Replace col(B) / col(Col_B) / col("Col_B") with $Col_B
  return formula.replace(/\bcol\(\s*['"]?([A-Za-z0-9_]+)['"]?\s*\)/gi, (_, ref: string) => {
    const byId = columns.find((c) => c.id.toLowerCase() === ref.toLowerCase());
    if (byId) return `$${byId.id}`;
    if (/^[A-Za-z]+$/.test(ref)) {
      const byPrefixed = columns.find((c) => c.id.toLowerCase() === `col_${ref.toLowerCase()}`);
      if (byPrefixed) return `$${byPrefixed.id}`;
      const idx = lettersToColIndex(ref);
      if (idx >= 0 && idx < columns.length) return `$${columns[idx].id}`;
    }
    return `$${ref}`;
  });
}

function evaluateOriginSheet(sheet: OriginSheet, allSheets: WorkbookSheet[]): OriginSheet {
  const colMap = new Map<string, SpreadsheetColumn>();
  for (const col of sheet.columns) {
    colMap.set(col.id, { ...col, values: [...col.values] });
  }

  // Topological sort based on normalized $Col_X dependencies
  const normalizedMap = new Map<string, string>();
  const deps = new Map<string, string[]>();
  for (const col of sheet.columns) {
    const norm = col.formula?.trim() ? normalizeOriginFormula(col.formula.trim(), sheet.columns) : '';
    normalizedMap.set(col.id, norm);
    const refs = new Set<string>();
    if (norm) {
      const matches = norm.match(/\$[A-Za-z0-9_]+/g) ?? [];
      for (const m of matches) {
        const refId = m.slice(1);
        if (colMap.has(refId)) refs.add(refId);
      }
    }
    deps.set(col.id, Array.from(refs));
  }

  const state = new Map<string, 0 | 1 | 2>();
  const order: string[] = [];
  let errorMsg: string | null = null;

  const visit = (id: string) => {
    const st = state.get(id) ?? 0;
    if (st === 1) {
      errorMsg = `Circular column formula dependency detected involving ${id}`;
      return;
    }
    if (st === 2) return;
    state.set(id, 1);
    for (const d of deps.get(id) ?? []) visit(d);
    state.set(id, 2);
    order.push(id);
  };

  for (const col of sheet.columns) visit(col.id);
  if (errorMsg) {
    return { ...sheet, evaluatedColumns: sheet.columns, lastError: errorMsg };
  }

  const maxLen = Math.max(0, ...sheet.columns.map((c) => c.values.length));

  for (const colId of order) {
    const col = colMap.get(colId)!;
    const norm = normalizedMap.get(colId) ?? '';
    if (!norm) continue;

    // 1. np.gradient($Col_Y, $Col_X)
    const gradMatch = /^np\.gradient\(\s*\$([A-Za-z0-9_]+)\s*,\s*\$([A-Za-z0-9_]+)\s*\)$/i.exec(norm);
    if (gradMatch) {
      const yCol = colMap.get(gradMatch[1]);
      const xCol = colMap.get(gradMatch[2]);
      if (yCol && xCol) {
        const n = Math.min(yCol.values.length, xCol.values.length);
        const out = new Array<number>(n);
        for (let i = 0; i < n; i++) {
          if (n < 2) {
            out[i] = 0;
          } else if (i === 0) {
            const dx = xCol.values[1] - xCol.values[0] || 1e-12;
            out[i] = Number(((yCol.values[1] - yCol.values[0]) / dx).toFixed(6));
          } else if (i === n - 1) {
            const dx = xCol.values[n - 1] - xCol.values[n - 2] || 1e-12;
            out[i] = Number(((yCol.values[n - 1] - yCol.values[n - 2]) / dx).toFixed(6));
          } else {
            const dx = xCol.values[i + 1] - xCol.values[i - 1] || 1e-12;
            out[i] = Number(((yCol.values[i + 1] - yCol.values[i - 1]) / dx).toFixed(6));
          }
        }
        col.values = out;
        continue;
      }
    }

    // 2. General row-wise expression (supports $Col_X, EXCEL('Sheet', 'B2'), SPSS(...), math fns)
    const out: number[] = [];
    for (let rowIdx = 0; rowIdx < maxLen; rowIdx++) {
      try {
        const ctx: FormulaContext = {
          resolveCell: () => null,
          resolveRange: () => [],
          resolveOrigin: (sName, colRef, rowOrAgg) =>
            resolveOriginCrossRef(allSheets, sName, colRef, rowOrAgg),
          resolveSpss: (sName, varName, rowOrAgg) =>
            resolveSpssCrossRef(allSheets, sName, varName, rowOrAgg),
          resolveExcelRef: (sName, refAddr) => resolveExcelNumericCell(allSheets, sName, refAddr),
          resolveVariable: (ident) => {
            if (ident.startsWith('$')) {
              const target = colMap.get(ident.slice(1));
              if (target && rowIdx < target.values.length) return target.values[rowIdx];
            }
            return null;
          },
        };
        const res = evaluateExpression(norm, ctx);
        const num = toNumeric(res);
        out.push(Number.isFinite(num) ? Number(num.toFixed(6)) : NaN);
      } catch (err) {
        errorMsg = err instanceof Error ? err.message : 'Formula error';
        out.push(NaN);
      }
    }
    col.values = out;
  }

  const evaluatedColumns = sheet.columns.map((c) => colMap.get(c.id)!);
  return { ...sheet, evaluatedColumns, lastError: errorMsg };
}

/**
 * Multi-pass reactive workbook evaluator:
 *  Pass 1: Evaluate base Excel sheets (so Excel parameters like B2 are ready)
 *  Pass 2: Evaluate Origin sheets (injecting EXCEL(...) values into Origin F(x)= columns)
 *  Pass 3: Re-evaluate Excel sheets (so =ORIGIN(...) and =SPSS(...) reflect newly updated Origin columns)
 */
export function evaluateWorkbook(workbook: UnifiedWorkbook): UnifiedWorkbook {
  let sheets: WorkbookSheet[] = workbook.sheets.map((s) =>
    s.kind === 'spss'
      ? {
          ...s,
          variables: s.variables.map((v) => ({
            ...v,
            valueLabels: parseValueLabelsString(v.valueLabelsText),
            missingCodes: parseMissingCodesString(v.missingText),
          })),
        }
      : s
  );

  // Pass 1: Excel
  sheets = sheets.map((s) => (s.kind === 'excel' ? evaluateExcelSheet(s, sheets) : s));
  // Pass 2: Origin
  sheets = sheets.map((s) => (s.kind === 'origin' ? evaluateOriginSheet(s, sheets) : s));
  // Pass 3: Re-evaluate Excel so =ORIGIN(...) picks up newly computed Origin formula columns
  sheets = sheets.map((s) => (s.kind === 'excel' ? evaluateExcelSheet(s, sheets) : s));

  return { ...workbook, sheets };
}

// ============================================================================
// 4. Tri-Mode Promotion & Cross-Conversion Utilities
// ============================================================================

export function promoteOriginToSpss(
  originSheet: OriginSheet,
  selectedColIds?: string[],
  newName?: string
): SpssSheet {
  const sourceCols = originSheet.evaluatedColumns ?? originSheet.columns;
  const chosen =
    selectedColIds && selectedColIds.length > 0
      ? sourceCols.filter((c) => selectedColIds.includes(c.id))
      : sourceCols;

  const variables: SpssVariable[] = chosen.map((col, idx) => ({
    id: `var_${idx + 1}`,
    name: col.id.replace(/[^A-Za-z0-9_]/g, '_'),
    type: 'Numeric',
    decimals: 3,
    label: col.units ? `${col.longName} (${col.units})` : col.longName,
    valueLabelsText: '',
    valueLabels: {},
    missingText: '',
    missingCodes: [],
    measure: 'Scale',
  }));

  const rowCount = Math.max(0, ...chosen.map((c) => c.values.length));
  const rows: Array<Record<string, string | number | null>> = [];
  for (let r = 0; r < rowCount; r++) {
    const row: Record<string, string | number | null> = {};
    chosen.forEach((col, idx) => {
      const val = col.values[r];
      row[variables[idx].id] = Number.isFinite(val) ? val : null;
    });
    rows.push(row);
  }

  return {
    id: `spss-from-${originSheet.id}-${Date.now()}`,
    name: newName ?? `${originSheet.name}_Stats`,
    kind: 'spss',
    variables,
    rows,
  };
}

function extractExcelMatrix(excelSheet: ExcelSheet): {
  headers: string[];
  dataRows: Array<Array<string | number | null>>;
} {
  let maxRow = 0;
  let maxCol = 0;
  for (const key of Object.keys(excelSheet.cells)) {
    const raw = excelSheet.cells[key]?.raw?.trim();
    if (!raw) continue;
    const p = parseCellAddress(key);
    if (!p) continue;
    if (p.row > maxRow) maxRow = p.row;
    if (p.col > maxCol) maxCol = p.col;
  }
  if (maxRow === 0) return { headers: [], dataRows: [] };

  const getCellVal = (c: number, r: number): string | number | null => {
    const addr = formatCellAddress(c, r);
    const ev = excelSheet.evaluated?.[addr];
    if (ev && !ev.error && ev.value !== null && ev.value !== undefined) {
      if (typeof ev.value === 'boolean') return ev.value ? 1 : 0;
      return ev.value;
    }
    const raw = excelSheet.cells[addr]?.raw?.trim();
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) ? num : raw;
  };

  // Detect if Row 1 is a text header row
  const row1Vals = Array.from({ length: maxCol + 1 }, (_, c) => getCellVal(c, 1));
  const hasTextHeader = row1Vals.some((v) => typeof v === 'string' && v.trim() !== '');
  const headers = row1Vals.map((v, c) =>
    hasTextHeader && typeof v === 'string' && v.trim() !== '' ? v.trim() : `Col_${colIndexToLetters(c)}`
  );

  const startRow = hasTextHeader ? 2 : 1;
  const dataRows: Array<Array<string | number | null>> = [];
  for (let r = startRow; r <= maxRow; r++) {
    const row = Array.from({ length: maxCol + 1 }, (_, c) => getCellVal(c, r));
    if (row.some((v) => v !== null && v !== '')) {
      dataRows.push(row);
    }
  }
  return { headers, dataRows };
}

export function promoteExcelRangeToOrigin(excelSheet: ExcelSheet, newName?: string): OriginSheet {
  const { headers, dataRows } = extractExcelMatrix(excelSheet);
  const columns: SpreadsheetColumn[] = [];

  headers.forEach((h, colIdx) => {
    const numericVals = dataRows.map((row) => {
      const v = row[colIdx];
      return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
    });
    const validCount = numericVals.filter((n) => Number.isFinite(n)).length;
    if (validCount === 0) return;

    const unitMatch = /\(([^)]+)\)\s*$/.exec(h);
    const units = unitMatch ? unitMatch[1].trim() : '';
    const longName = unitMatch ? h.replace(/\(([^)]+)\)\s*$/, '').trim() : h;
    const letter = colIndexToLetters(columns.length);
    columns.push({
      id: `Col_${letter}`,
      longName: longName || `Column ${letter}`,
      units,
      comments: `Promoted from ${excelSheet.name}`,
      axisRole: columns.length === 0 ? 'X' : 'Y',
      values: numericVals.map((v) => (Number.isFinite(v) ? v : 0)),
    });
  });

  if (columns.length === 0) {
    columns.push(
      { id: 'Col_A', longName: 'X', units: '', comments: '', axisRole: 'X', values: [0, 1, 2] },
      { id: 'Col_B', longName: 'Y', units: '', comments: '', axisRole: 'Y', values: [0, 1, 2] }
    );
  }

  return {
    id: `origin-from-${excelSheet.id}-${Date.now()}`,
    name: newName ?? `${excelSheet.name}_Origin`,
    kind: 'origin',
    columns,
    fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
  };
}

export function promoteExcelRangeToSpss(excelSheet: ExcelSheet, newName?: string): SpssSheet {
  const { headers, dataRows } = extractExcelMatrix(excelSheet);
  const variables: SpssVariable[] = headers.map((h, idx) => {
    const colVals = dataRows.map((r) => r[idx]).filter((v) => v !== null && v !== '');
    const numericCount = colVals.filter((v) => typeof v === 'number').length;
    const isNumeric = colVals.length > 0 && numericCount >= colVals.length * 0.6;
    const uniqueNums = new Set(colVals.filter((v): v is number => typeof v === 'number'));
    const allInts = Array.from(uniqueNums).every((n) => Number.isInteger(n));
    const measure: SpssMeasure = !isNumeric
      ? 'Nominal'
      : allInts && uniqueNums.size <= 5
        ? 'Nominal'
        : 'Scale';

    const cleanName = h.replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+|_+$/g, '') || `Var_${idx + 1}`;
    return {
      id: `var_${idx + 1}`,
      name: cleanName.slice(0, 24),
      type: isNumeric ? 'Numeric' : 'String',
      decimals: isNumeric ? (measure === 'Nominal' ? 0 : 2) : 0,
      label: h,
      valueLabelsText: '',
      valueLabels: {},
      missingText: '',
      missingCodes: [],
      measure,
    };
  });

  const rows = dataRows.map((row) => {
    const rec: Record<string, string | number | null> = {};
    variables.forEach((v, idx) => {
      const cellVal = row[idx];
      if (v.type === 'Numeric') {
        rec[v.id] = typeof cellVal === 'number' && Number.isFinite(cellVal) ? cellVal : null;
      } else {
        rec[v.id] = cellVal === null ? null : String(cellVal);
      }
    });
    return rec;
  });

  return {
    id: `spss-from-${excelSheet.id}-${Date.now()}`,
    name: newName ?? `${excelSheet.name}_SPSS`,
    kind: 'spss',
    variables,
    rows,
  };
}

// ============================================================================
// 5. Real Spreadsheet Operations: Formula Shifting, TSV Clipboard, Fill Down,
//    Series Generator, Range Stats & JSON Workbook Persistence
// ============================================================================

/**
 * Shift relative cell references in an Excel formula by (dCol, dRow) while
 * respecting $ absolute anchors ($A$1, $A1, A$1) and preserving quoted strings.
 */
export function shiftFormulaReferences(formula: string, dCol: number, dRow: number): string {
  if (!formula.trim().startsWith('=')) return formula;
  let out = '';
  let i = 0;
  const n = formula.length;
  while (i < n) {
    const ch = formula[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        out += formula[i];
        if (formula[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (/[A-Za-z$]/.test(ch)) {
      const rest = formula.slice(i);
      const cellMatch = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)\b/.exec(rest);
      const prevChar = i > 0 ? formula[i - 1] : '';
      if (cellMatch && !/[A-Za-z0-9_.]/.test(prevChar)) {
        const afterIdx = i + cellMatch[0].length;
        const nextChar = afterIdx < n ? formula[afterIdx] : '';
        if (nextChar !== '(') {
          const absCol = cellMatch[1] === '$';
          const colIdx = lettersToColIndex(cellMatch[2]);
          const absRow = cellMatch[3] === '$';
          const rowNum = Number(cellMatch[4]);
          const nextCol = absCol ? colIdx : Math.max(0, colIdx + dCol);
          const nextRow = absRow ? rowNum : Math.max(1, rowNum + dRow);
          out += `${absCol ? '$' : ''}${colIndexToLetters(nextCol)}${absRow ? '$' : ''}${nextRow}`;
          i = afterIdx;
          continue;
        }
      }
    }
    out += ch;
    i++;
  }
  return out;
}

export function normalizeRangeBounds(
  startAddr: string,
  endAddr: string
): { minC: number; maxC: number; minR: number; maxR: number } | null {
  const s = parseCellAddress(startAddr);
  const e = parseCellAddress(endAddr);
  if (!s || !e) return null;
  return {
    minC: Math.min(s.col, e.col),
    maxC: Math.max(s.col, e.col),
    minR: Math.min(s.row, e.row),
    maxR: Math.max(s.row, e.row),
  };
}

export function computeExcelRangeStats(
  sheet: ExcelSheet,
  startAddr: string,
  endAddr: string
): { count: number; numericCount: number; sum: number; mean: number; min: number; max: number } {
  const b = normalizeRangeBounds(startAddr, endAddr);
  if (!b) return { count: 0, numericCount: 0, sum: 0, mean: NaN, min: NaN, max: NaN };
  let count = 0;
  const nums: number[] = [];
  for (let r = b.minR; r <= b.maxR; r++) {
    for (let c = b.minC; c <= b.maxC; c++) {
      const addr = formatCellAddress(c, r);
      const ev = sheet.evaluated?.[addr];
      const raw = sheet.cells[addr]?.raw?.trim() ?? '';
      if (!raw && (!ev || ev.value === null)) continue;
      count++;
      if (ev && typeof ev.value === 'number' && Number.isFinite(ev.value)) {
        nums.push(ev.value);
      } else if (raw && !raw.startsWith('=')) {
        const n = Number(raw);
        if (Number.isFinite(n)) nums.push(n);
      }
    }
  }
  const sum = nums.reduce((a, v) => a + v, 0);
  return {
    count,
    numericCount: nums.length,
    sum,
    mean: nums.length > 0 ? sum / nums.length : NaN,
    min: nums.length > 0 ? Math.min(...nums) : NaN,
    max: nums.length > 0 ? Math.max(...nums) : NaN,
  };
}

export function fillDownExcelRange(
  sheet: ExcelSheet,
  startAddr: string,
  endAddr: string
): ExcelSheet {
  const b = normalizeRangeBounds(startAddr, endAddr);
  if (!b || b.maxR <= b.minR) return sheet;
  const nextCells = { ...sheet.cells };
  for (let c = b.minC; c <= b.maxC; c++) {
    const srcAddr = formatCellAddress(c, b.minR);
    const srcCell = sheet.cells[srcAddr];
    if (!srcCell) continue;
    for (let r = b.minR + 1; r <= b.maxR; r++) {
      const dstAddr = formatCellAddress(c, r);
      const shiftedRaw = srcCell.raw.trim().startsWith('=')
        ? shiftFormulaReferences(srcCell.raw, 0, r - b.minR)
        : srcCell.raw;
      nextCells[dstAddr] = { ...srcCell, raw: shiftedRaw };
    }
  }
  return { ...sheet, cells: nextCells };
}

export function parseTsvBlock(text: string): string[][] {
  const cleaned = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = cleaned.split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (lines.length === 0) return [];
  const hasTabs = lines.some((l) => l.includes('\t'));
  return lines.map((line) =>
    hasTabs ? line.split('\t').map((v) => v.trim()) : line.split(',').map((v) => v.trim())
  );
}

export function serializeExcelRangeToTsv(
  sheet: ExcelSheet,
  startAddr: string,
  endAddr: string
): string {
  const b = normalizeRangeBounds(startAddr, endAddr);
  if (!b) return '';
  const rows: string[] = [];
  for (let r = b.minR; r <= b.maxR; r++) {
    const cols: string[] = [];
    for (let c = b.minC; c <= b.maxC; c++) {
      const addr = formatCellAddress(c, r);
      cols.push(sheet.evaluated?.[addr]?.display ?? sheet.cells[addr]?.raw ?? '');
    }
    rows.push(cols.join('\t'));
  }
  return rows.join('\n');
}

export function applyTsvPasteToExcel(
  sheet: ExcelSheet,
  anchorAddr: string,
  tsvText: string
): ExcelSheet {
  const anchor = parseCellAddress(anchorAddr);
  const grid = parseTsvBlock(tsvText);
  if (!anchor || grid.length === 0) return sheet;
  const maxColsInPaste = Math.max(...grid.map((r) => r.length));
  const nextRowCount = Math.max(sheet.rowCount, anchor.row + grid.length - 1);
  const nextColCount = Math.max(sheet.colCount, anchor.col + maxColsInPaste);
  const nextCells = { ...sheet.cells };
  grid.forEach((rowVals, rOff) => {
    rowVals.forEach((val, cOff) => {
      const addr = formatCellAddress(anchor.col + cOff, anchor.row + rOff);
      const prev = nextCells[addr];
      nextCells[addr] = { ...prev, raw: val };
    });
  });
  return { ...sheet, rowCount: nextRowCount, colCount: nextColCount, cells: nextCells };
}

export function applyTsvPasteToOrigin(
  sheet: OriginSheet,
  startColIdx: number,
  startRowIdx: number,
  tsvText: string
): OriginSheet {
  const grid = parseTsvBlock(tsvText);
  if (grid.length === 0) return sheet;
  const maxColsNeeded = startColIdx + Math.max(...grid.map((r) => r.length));
  const nextCols: SpreadsheetColumn[] = sheet.columns.map((c) => ({ ...c, values: [...c.values] }));
  while (nextCols.length < maxColsNeeded) {
    const letter = colIndexToLetters(nextCols.length);
    nextCols.push({
      id: `Col_${letter}`,
      longName: `Column ${letter}`,
      units: '',
      comments: '',
      axisRole: nextCols.length === 0 ? 'X' : 'Y',
      values: [],
    });
  }
  const targetLen = Math.max(
    startRowIdx + grid.length,
    ...nextCols.map((c) => c.values.length)
  );
  for (const col of nextCols) {
    if (!col.formula?.trim()) {
      while (col.values.length < targetLen) col.values.push(NaN);
    }
  }
  // If row 0 of pasted text is non-numeric headers, put into longName and paste remaining rows
  const firstRowAllText =
    grid.length > 1 &&
    grid[0].every((cell) => cell !== '' && !Number.isFinite(Number(cell)));
  const dataStart = firstRowAllText ? 1 : 0;
  if (firstRowAllText) {
    grid[0].forEach((header, cOff) => {
      const col = nextCols[startColIdx + cOff];
      if (col && header) col.longName = header;
    });
  }
  for (let r = dataStart; r < grid.length; r++) {
    const rowIdx = startRowIdx + (r - dataStart);
    grid[r].forEach((cell, cOff) => {
      const col = nextCols[startColIdx + cOff];
      if (!col || col.formula?.trim()) return;
      const n = Number(cell);
      col.values[rowIdx] = cell === '' ? NaN : Number.isFinite(n) ? n : NaN;
    });
  }
  return { ...sheet, columns: nextCols };
}

export function generateNumericSeries(
  start: number,
  step: number,
  count: number,
  mode: 'linear' | 'log' = 'linear'
): number[] {
  const safeCount = Math.max(1, Math.min(2000, Math.floor(count)));
  const out: number[] = [];
  for (let i = 0; i < safeCount; i++) {
    const v = mode === 'log' ? start * Math.pow(step > 0 ? step : 10, i) : start + step * i;
    out.push(Number(v.toPrecision(10)));
  }
  return out;
}

export function serializeWorkbookJson(wb: UnifiedWorkbook): string {
  // Strip derived evaluated caches before saving for clean compact JSON
  const clean: UnifiedWorkbook = {
    ...wb,
    sheets: wb.sheets.map((s) => {
      if (s.kind === 'origin') {
        const { evaluatedColumns: _ec, lastError: _le, ...rest } = s;
        return rest;
      }
      if (s.kind === 'excel') {
        const { evaluated: _ev, ...rest } = s;
        return rest;
      }
      return s;
    }),
  };
  return JSON.stringify(clean, null, 2);
}

export function deserializeWorkbookJson(json: string): UnifiedWorkbook | null {
  try {
    const parsed = JSON.parse(json) as Partial<UnifiedWorkbook>;
    if (!parsed || !Array.isArray(parsed.sheets) || parsed.sheets.length === 0) return null;
    const validSheets = parsed.sheets.filter(
      (s): s is WorkbookSheet =>
        Boolean(s && typeof s.id === 'string' && typeof s.name === 'string') &&
        (s.kind === 'origin' || s.kind === 'excel' || s.kind === 'spss')
    );
    if (validSheets.length === 0) return null;
    const activeId = validSheets.some((s) => s.id === parsed.activeSheetId)
      ? (parsed.activeSheetId as string)
      : validSheets[0].id;
    return evaluateWorkbook({
      id: typeof parsed.id === 'string' ? parsed.id : `wb-${Date.now()}`,
      title: typeof parsed.title === 'string' ? parsed.title : 'Imported Workbook',
      activeSheetId: activeId,
      sheets: validSheets,
    });
  } catch {
    return null;
  }
}

// ============================================================================
// 6. Factory Functions & Prebuilt Interconnected Tri-Mode Demo Workbook
// ============================================================================

export function createBlankOriginSheet(name: string): OriginSheet {
  return {
    id: `origin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    kind: 'origin',
    columns: [
      {
        id: 'Col_A',
        longName: '',
        units: '',
        comments: '',
        axisRole: 'X',
        values: Array.from({ length: 24 }, () => NaN),
      },
      {
        id: 'Col_B',
        longName: '',
        units: '',
        comments: '',
        axisRole: 'Y',
        values: Array.from({ length: 24 }, () => NaN),
      },
      {
        id: 'Col_C',
        longName: '',
        units: '',
        comments: '',
        axisRole: 'Y',
        values: Array.from({ length: 24 }, () => NaN),
      },
      {
        id: 'Col_D',
        longName: '',
        units: '',
        comments: '',
        axisRole: 'Y',
        values: Array.from({ length: 24 }, () => NaN),
      },
    ],
    fdfText: DEFAULT_FDF_PRESETS.Linear.fdf,
  };
}

export function createBlankExcelSheet(name: string): ExcelSheet {
  return {
    id: `excel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    kind: 'excel',
    rowCount: 26,
    colCount: 10,
    cells: {},
  };
}

export function createBlankSpssSheet(name: string): SpssSheet {
  return {
    id: `spss-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    kind: 'spss',
    variables: [
      {
        id: 'v_id',
        name: 'ID',
        type: 'String',
        decimals: 0,
        label: 'Case Identifier',
        valueLabelsText: '',
        valueLabels: {},
        missingText: '',
        missingCodes: [],
        measure: 'Nominal',
      },
      {
        id: 'v_group',
        name: 'Group',
        type: 'Numeric',
        decimals: 0,
        label: 'Group',
        valueLabelsText: '1=Group A; 2=Group B',
        valueLabels: { '1': 'Group A', '2': 'Group B' },
        missingText: '',
        missingCodes: [],
        measure: 'Nominal',
      },
      {
        id: 'v_value',
        name: 'Value',
        type: 'Numeric',
        decimals: 3,
        label: 'Measurement',
        valueLabelsText: '',
        valueLabels: {},
        missingText: '-99',
        missingCodes: [-99],
        measure: 'Scale',
      },
    ],
    rows: Array.from({ length: 10 }, () => ({ v_id: '', v_group: null, v_value: null })),
  };
}

export function createBlankUnifiedWorkbook(title = 'New Workbook'): UnifiedWorkbook {
  const s1 = createBlankOriginSheet('Sheet1');
  const s2 = createBlankExcelSheet('Calc1');
  const s3 = createBlankSpssSheet('Stats1');
  return evaluateWorkbook({
    id: `wb-blank-${Date.now()}`,
    title,
    activeSheetId: s1.id,
    sheets: [s1, s2, s3],
  });
}

export function createGenericCurveTemplateWorkbook(): UnifiedWorkbook {
  const curveSheet: OriginSheet = {
    id: `origin-curve-${Date.now()}`,
    name: 'Curve_Data',
    kind: 'origin',
    columns: [
      {
        id: 'Col_A',
        longName: 'Independent X',
        units: 's',
        comments: 'Uniform grid',
        axisRole: 'X',
        values: Array.from({ length: 24 }, (_, i) => Number((i * 0.5).toFixed(2))),
      },
      {
        id: 'Col_B',
        longName: 'Signal Y',
        units: 'a.u.',
        comments: 'Gaussian response',
        axisRole: 'Y',
        values: Array.from({ length: 24 }, (_, i) => {
          const x = i * 0.5;
          return Number((0.8 + 10.0 * Math.exp(-0.5 * ((x - 5.5) / 1.4) ** 2)).toFixed(4));
        }),
      },
      {
        id: 'Col_C',
        longName: 'First Derivative dY/dX',
        units: 'a.u./s',
        comments: 'Reactive gradient',
        axisRole: 'Y',
        formula: 'np.gradient($Col_B, $Col_A)',
        values: [],
      },
      {
        id: 'Col_D',
        longName: 'Scaled Y',
        units: 'norm.',
        comments: 'Cross-linked to Summary!B2',
        axisRole: 'Y',
        formula: "col(B) / EXCEL('Summary', 'B2')",
        values: [],
      },
    ],
    fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
  };

  const summarySheet: ExcelSheet = {
    id: `excel-curve-sum-${Date.now()}`,
    name: 'Summary',
    kind: 'excel',
    rowCount: 16,
    colCount: 6,
    cells: {
      A1: { raw: 'Parameter', bold: true },
      B1: { raw: 'Value', bold: true },
      C1: { raw: 'Notes', bold: true },
      A2: { raw: 'Scale Factor' },
      B2: { raw: '2.00', format: 'fixed2' },
      C2: { raw: 'Edit B2 to rescale Curve_Data!Col_D' },
      A3: { raw: 'Peak Signal (MAX)' },
      B3: { raw: "=ORIGIN('Curve_Data', 'Col_B', 'MAX')", format: 'fixed4' },
      C3: { raw: 'Live from Curve_Data Col_B' },
      A4: { raw: 'Mean Signal' },
      B4: { raw: "=ORIGIN('Curve_Data', 'Col_B', 'MEAN')", format: 'fixed4' },
      C4: { raw: 'Live from Curve_Data Col_B' },
    },
  };

  return evaluateWorkbook({
    id: `wb-tpl-curve-${Date.now()}`,
    title: 'General Scientific Curve',
    activeSheetId: curveSheet.id,
    sheets: [curveSheet, summarySheet, createBlankSpssSheet('Stats1')],
  });
}

export function createBudgetCalcTemplateWorkbook(): UnifiedWorkbook {
  const excelSheet: ExcelSheet = {
    id: `excel-budget-${Date.now()}`,
    name: 'Budget_Calc',
    kind: 'excel',
    rowCount: 24,
    colCount: 8,
    cells: {
      A1: { raw: 'Item Description', bold: true },
      B1: { raw: 'Quantity', bold: true },
      C1: { raw: 'Unit Price', bold: true },
      D1: { raw: 'Subtotal', bold: true },
      E1: { raw: 'Share (%)', bold: true },
      A2: { raw: 'Item A' },
      B2: { raw: '4', format: 'general' },
      C2: { raw: '120.00', format: 'fixed2' },
      D2: { raw: '=B2*C2', format: 'fixed2' },
      E2: { raw: '=D2/$D$6', format: 'percent' },
      A3: { raw: 'Item B' },
      B3: { raw: '2', format: 'general' },
      C3: { raw: '260.00', format: 'fixed2' },
      D3: { raw: '=B3*C3', format: 'fixed2' },
      E3: { raw: '=D3/$D$6', format: 'percent' },
      A4: { raw: 'Item C' },
      B4: { raw: '10', format: 'general' },
      C4: { raw: '35.50', format: 'fixed2' },
      D4: { raw: '=B4*C4', format: 'fixed2' },
      E4: { raw: '=D4/$D$6', format: 'percent' },
      A5: { raw: 'Item D' },
      B5: { raw: '1', format: 'general' },
      C5: { raw: '445.00', format: 'fixed2' },
      D5: { raw: '=B5*C5', format: 'fixed2' },
      E5: { raw: '=D5/$D$6', format: 'percent' },
      A6: { raw: 'Total', bold: true },
      B6: { raw: '=SUM(B2:B5)', format: 'general', bold: true },
      C6: { raw: '=AVERAGE(C2:C5)', format: 'fixed2' },
      D6: { raw: '=SUM(D2:D5)', format: 'fixed2', bold: true },
      E6: { raw: '=SUM(E2:E5)', format: 'percent', bold: true },
    },
  };

  return evaluateWorkbook({
    id: `wb-tpl-budget-${Date.now()}`,
    title: 'Calculation & Budget Sheet',
    activeSheetId: excelSheet.id,
    sheets: [createBlankOriginSheet('Sheet1'), excelSheet, createBlankSpssSheet('Stats1')],
  });
}

export function createMultiGroupStatsTemplateWorkbook(): UnifiedWorkbook {
  const spssSheet: SpssSheet = {
    id: `spss-groups-${Date.now()}`,
    name: 'Group_Comparison',
    kind: 'spss',
    variables: [
      {
        id: 'v_id',
        name: 'CaseID',
        type: 'String',
        decimals: 0,
        label: 'Case Identifier',
        valueLabelsText: '',
        valueLabels: {},
        missingText: '',
        missingCodes: [],
        measure: 'Nominal',
      },
      {
        id: 'v_grp',
        name: 'Condition',
        type: 'Numeric',
        decimals: 0,
        label: 'Experimental Condition',
        valueLabelsText: '1=Control; 2=Treatment A; 3=Treatment B',
        valueLabels: { '1': 'Control', '2': 'Treatment A', '3': 'Treatment B' },
        missingText: '',
        missingCodes: [],
        measure: 'Nominal',
      },
      {
        id: 'v_score',
        name: 'Outcome',
        type: 'Numeric',
        decimals: 2,
        label: 'Measured Outcome',
        valueLabelsText: '',
        valueLabels: {},
        missingText: '-99',
        missingCodes: [-99],
        measure: 'Scale',
      },
      {
        id: 'v_cov',
        name: 'Baseline',
        type: 'Numeric',
        decimals: 2,
        label: 'Baseline Covariate',
        valueLabelsText: '',
        valueLabels: {},
        missingText: '-99',
        missingCodes: [-99],
        measure: 'Scale',
      },
    ],
    rows: [
      { v_id: 'C-01', v_grp: 1, v_score: 42.1, v_cov: 10.2 },
      { v_id: 'C-02', v_grp: 1, v_score: 44.5, v_cov: 10.8 },
      { v_id: 'C-03', v_grp: 1, v_score: 41.8, v_cov: 9.9 },
      { v_id: 'C-04', v_grp: 2, v_score: 56.4, v_cov: 14.1 },
      { v_id: 'C-05', v_grp: 2, v_score: 58.9, v_cov: 14.9 },
      { v_id: 'C-06', v_grp: 2, v_score: 55.2, v_cov: 13.8 },
      { v_id: 'C-07', v_grp: 2, v_score: -99, v_cov: 14.0 },
      { v_id: 'C-08', v_grp: 3, v_score: 71.3, v_cov: 18.4 },
      { v_id: 'C-09', v_grp: 3, v_score: 73.6, v_cov: 19.1 },
      { v_id: 'C-10', v_grp: 3, v_score: 69.8, v_cov: 17.9 },
    ],
  };

  return evaluateWorkbook({
    id: `wb-tpl-stats-${Date.now()}`,
    title: 'Multi-Group Comparison Stats',
    activeSheetId: spssSheet.id,
    sheets: [createBlankOriginSheet('Sheet1'), createBlankExcelSheet('Calc1'), spssSheet],
  });
}

export function createDefaultUnifiedWorkbook(): UnifiedWorkbook {
  const originSheet: OriginSheet = {
    id: 'origin-spectra',
    name: 'Lab_Spectra',
    kind: 'origin',
    columns: [
      {
        id: 'Col_A',
        longName: 'Binding Energy Shift',
        units: 'eV',
        comments: 'Calibrated C 1s ref',
        axisRole: 'X',
        values: Array.from({ length: 24 }, (_, i) => Number((i * 0.3).toFixed(2))),
      },
      {
        id: 'Col_B',
        longName: 'Gaussian Intensity',
        units: 'CPS',
        comments: '1.0 + 12*exp(-0.5*((x-3.6)/0.85)^2)',
        axisRole: 'Y',
        values: Array.from({ length: 24 }, (_, i) => {
          const x = i * 0.3;
          return Number((1.0 + 12.0 * Math.exp(-0.5 * ((x - 3.6) / 0.85) ** 2)).toFixed(4));
        }),
      },
      {
        id: 'Col_C',
        longName: 'First Derivative dI/dE',
        units: 'CPS/eV',
        comments: 'Auto DAG reactive column',
        axisRole: 'Y',
        formula: 'np.gradient($Col_B, $Col_A)',
        values: [],
      },
      {
        id: 'Col_D',
        longName: 'Mass-Normalized Intensity',
        units: 'CPS/mg',
        comments: 'Cross-linked to Lab_Summary!B2',
        axisRole: 'Y',
        formula: "col(B) / EXCEL('Lab_Summary', 'B2')",
        values: [],
      },
    ],
    fdfText: DEFAULT_FDF_PRESETS.GaussAmp.fdf,
  };

  const excelSheet: ExcelSheet = {
    id: 'lab-summary',
    name: 'Lab_Summary',
    kind: 'excel',
    rowCount: 14,
    colCount: 5,
    cells: {
      A1: { raw: 'Parameter / Summary Metric', bold: true },
      B1: { raw: 'Value', bold: true },
      C1: { raw: 'Units', bold: true },
      D1: { raw: 'Cross-Sheet Reactive Binding', bold: true },
      A2: { raw: 'Active Mass Calibration' },
      B2: { raw: '1.50', format: 'fixed2' },
      C2: { raw: 'mg' },
      D2: { raw: 'Edit B2 -> live updates Lab_Spectra!Col_D' },
      A3: { raw: 'Peak Intensity (MAX)' },
      B3: { raw: "=ORIGIN('Lab_Spectra', 'Col_B', 'MAX')", format: 'fixed4' },
      C3: { raw: 'CPS' },
      D3: { raw: 'Live from Lab_Spectra Col_B' },
      A4: { raw: 'Mass-Norm Peak (Col_D)' },
      B4: { raw: "=ORIGIN('Lab_Spectra', 'Col_D', 'MAX')", format: 'fixed4' },
      C4: { raw: 'CPS/mg' },
      D4: { raw: 'Reactive cascade: B2 -> Col_D -> B4' },
      A5: { raw: 'SPSS Mean Capacitance (Valid)' },
      B5: { raw: "=SPSS('Material_Stats', 'C_int', 'MEAN')", format: 'fixed2' },
      C5: { raw: 'F/g' },
      D5: { raw: 'Live from Material_Stats (excludes -99)' },
      A6: { raw: 'SPSS Valid Sample N' },
      B6: { raw: "=SPSS('Material_Stats', 'C_int', 'N')", format: 'general' },
      C6: { raw: 'cases' },
      D6: { raw: 'Auto count excluding missing codes' },
      A8: { raw: 'Reagent / Precursor', bold: true },
      B8: { raw: 'Qty', bold: true },
      C8: { raw: 'Unit USD', bold: true },
      D8: { raw: 'Subtotal USD', bold: true },
      A9: { raw: 'Reagent A (99%)' },
      B9: { raw: '2', format: 'general' },
      C9: { raw: '48.50', format: 'fixed2' },
      D9: { raw: '=B9*C9', format: 'fixed2' },
      A10: { raw: 'Reagent B (98%)' },
      B10: { raw: '3', format: 'general' },
      C10: { raw: '32.00', format: 'fixed2' },
      D10: { raw: '=B10*C10', format: 'fixed2' },
      A11: { raw: 'Substrate C (Standard)' },
      B11: { raw: '5', format: 'general' },
      C11: { raw: '18.40', format: 'fixed2' },
      D11: { raw: '=B11*C11', format: 'fixed2' },
      A12: { raw: 'Total Lab Budget' },
      B12: { raw: '=SUM(B9:B11)', format: 'general' },
      C12: { raw: 'USD' },
      D12: { raw: '=SUM(D9:D11)', format: 'fixed2' },
    },
  };

  const spssSheet: SpssSheet = {
    id: 'material-stats',
    name: 'Material_Stats',
    kind: 'spss',
    variables: [
      {
        id: 'v_sample',
        name: 'SampleID',
        type: 'String',
        decimals: 0,
        label: 'Sample Identifier',
        valueLabelsText: '',
        valueLabels: {},
        missingText: '',
        missingCodes: [],
        measure: 'Nominal',
      },
      {
        id: 'v_group',
        name: 'Group',
        type: 'Numeric',
        decimals: 0,
        label: 'Experimental Group',
        valueLabelsText: '1=Control; 2=Group A; 3=Group B',
        valueLabels: { '1': 'Control', '2': 'Group A', '3': 'Group B' },
        missingText: '',
        missingCodes: [],
        measure: 'Nominal',
      },
      {
        id: 'v_cint',
        name: 'C_int',
        type: 'Numeric',
        decimals: 2,
        label: 'Integral Capacitance (F/g)',
        valueLabelsText: '',
        valueLabels: {},
        missingText: '-99, 999',
        missingCodes: [-99, 999],
        measure: 'Scale',
      },
      {
        id: 'v_rs',
        name: 'Rs_Ohm',
        type: 'Numeric',
        decimals: 4,
        label: 'PEIS Zero-Cross Rs (Ω)',
        valueLabelsText: '',
        valueLabels: {},
        missingText: '-99',
        missingCodes: [-99],
        measure: 'Scale',
      },
    ],
    rows: [
      { v_sample: 'S-01', v_group: 1, v_cint: 31.4, v_rs: 0.892 },
      { v_sample: 'S-02', v_group: 1, v_cint: 33.1, v_rs: 0.845 },
      { v_sample: 'S-03', v_group: 1, v_cint: 30.8, v_rs: 0.911 },
      { v_sample: 'S-04', v_group: 2, v_cint: 49.99, v_rs: 0.520 },
      { v_sample: 'S-05', v_group: 2, v_cint: 51.4, v_rs: 0.504 },
      { v_sample: 'S-06', v_group: 2, v_cint: 48.8, v_rs: 0.5315 },
      { v_sample: 'S-07', v_group: 2, v_cint: -99, v_rs: 0.528 },
      { v_sample: 'S-08', v_group: 3, v_cint: 64.2, v_rs: 0.398 },
      { v_sample: 'S-09', v_group: 3, v_cint: 66.8, v_rs: 0.381 },
      { v_sample: 'S-10', v_group: 3, v_cint: 63.5, v_rs: 0.409 },
    ],
  };

  return evaluateWorkbook({
    id: 'wb-labflow-v83',
    title: 'LabFlow Tri-Mode Scientific Workbook',
    activeSheetId: originSheet.id,
    sheets: [originSheet, excelSheet, spssSheet],
  });
}
