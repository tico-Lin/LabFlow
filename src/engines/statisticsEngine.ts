// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v8.3 — Pure TypeScript Statistical Testing Engine
 *
 * Implements high-precision probability distributions (Normal CDF, Lanczos Log-Gamma,
 * Lentz Regularized Incomplete Beta, Student-t two-tailed p, F upper-tail p) and
 * five publication-grade SPSS-compatible statistical procedures with automatic
 * missing-value code exclusion and APA booktabs LaTeX table export.
 */

export type SignificanceLevel = 'ns' | '*' | '**' | '***';

export interface DescriptivesResult {
  nValid: number;
  nMissing: number;
  mean: number;
  sd: number;
  sem: number;
  median: number;
  q1: number;
  q3: number;
  iqr: number;
  min: number;
  max: number;
  ci95Low: number;
  ci95High: number;
}

export interface GroupSummary {
  label: string;
  n: number;
  mean: number;
  sd: number;
  sem: number;
}

export interface IndependentTTestResult {
  labels: [string, string];
  groupA: GroupSummary;
  groupB: GroupSummary;
  meanDiff: number;
  studentT: number;
  studentDf: number;
  studentP: number;
  welchT: number;
  welchDf: number;
  welchP: number;
  /** Convenience aliases defaulting to Student's t */
  df: number;
  pValue: number;
  cohensD: number;
  significance: SignificanceLevel;
  welchSignificance: SignificanceLevel;
}

export interface OneWayAnovaResult {
  between: { ss: number; df: number; ms: number };
  within: { ss: number; df: number; ms: number };
  total: { ss: number; df: number };
  fStat: number;
  pValue: number;
  etaSquared: number;
  significance: SignificanceLevel;
  groups: GroupSummary[];
}

export interface CorrelationMatrixResult {
  method: 'pearson' | 'spearman';
  names: string[];
  rMatrix: number[][];
  pMatrix: number[][];
  nMatrix: number[][];
  sigMatrix: SignificanceLevel[][];
}

export interface SimpleLinearRegressionResult {
  slope: number;
  intercept: number;
  r: number;
  rSquared: number;
  adjustedRSquared: number;
  fStat: number;
  pValue: number;
  stdErrSlope: number;
  n: number;
  significance: SignificanceLevel;
}

// ============================================================================
// 1. Special Functions & Exact Statistical Distributions
// ============================================================================

const LANCZOS_COEFFS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

export function logGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const shifted = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    x += LANCZOS_COEFFS[i] / (shifted + i);
  }
  const t = shifted + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
}

function betacf(a: number, b: number, x: number): number {
  const MAX_ITER = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-30;

  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;

  for (let m = 1; m <= MAX_ITER; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized Incomplete Beta function I_x(a, b) via Lentz continued fraction */
export function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
    return NaN;
  }
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return Math.min(1, Math.max(0, (bt * betacf(a, b, x)) / a));
  }
  return Math.min(1, Math.max(0, 1 - (bt * betacf(b, a, 1 - x)) / b));
}

/** Standard Normal CDF Phi(z) using Abramowitz & Stegun 7.1.26 */
export function normalCdf(z: number): number {
  if (!Number.isFinite(z)) return z > 0 ? 1 : 0;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

/** Exact two-tailed p-value for Student's t distribution */
export function studentTTwoTailedP(tStat: number, df: number): number {
  if (!Number.isFinite(tStat) || !Number.isFinite(df) || df <= 0) return 1;
  if (tStat === 0) return 1;
  const x = df / (df + tStat * tStat);
  return Math.min(1, Math.max(0, regularizedIncompleteBeta(x, df / 2, 0.5)));
}

/** Two-tailed critical t value at alpha = 0.05 (95% confidence interval) */
export function studentTCritical95(df: number): number {
  if (!Number.isFinite(df) || df <= 0) return NaN;
  if (df > 10000) return 1.9599639845;
  let lo = 0;
  let hi = 120;
  for (let i = 0; i < 64; i++) {
    const mid = (lo + hi) / 2;
    const p = studentTTwoTailedP(mid, df);
    if (p > 0.05) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

/** Exact upper-tail p-value for F(df1, df2) distribution */
export function fDistUpperTailP(fStat: number, df1: number, df2: number): number {
  if (!Number.isFinite(fStat) || !Number.isFinite(df1) || !Number.isFinite(df2) || df1 <= 0 || df2 <= 0) {
    return 1;
  }
  if (fStat <= 0) return 1;
  const x = df2 / (df2 + df1 * fStat);
  return Math.min(1, Math.max(0, regularizedIncompleteBeta(x, df2 / 2, df1 / 2)));
}

export function significanceStars(pValue: number): SignificanceLevel {
  if (!Number.isFinite(pValue)) return 'ns';
  if (pValue < 0.001) return '***';
  if (pValue < 0.01) return '**';
  if (pValue < 0.05) return '*';
  return 'ns';
}

// ============================================================================
// 2. Missing-Value Filtering & Basic Helpers
// ============================================================================

export function isMissingValue(
  raw: number | string | null | undefined,
  missingCodes: number[] = []
): boolean {
  if (raw === null || raw === undefined || raw === '') return true;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num)) return true;
  for (const code of missingCodes) {
    if (Number.isFinite(code) && Math.abs(num - code) < 1e-9) return true;
  }
  return false;
}

export function filterValidNumericValues(
  values: Array<number | string | null | undefined>,
  missingCodes: number[] = []
): { valid: number[]; nMissing: number } {
  const valid: number[] = [];
  let nMissing = 0;
  for (const raw of values) {
    if (isMissingValue(raw, missingCodes)) {
      nMissing++;
    } else {
      valid.push(typeof raw === 'number' ? raw : Number(String(raw).trim()));
    }
  }
  return { valid, nMissing };
}

function quantileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0];
  const idx = p * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

function meanOf(nums: number[]): number {
  if (nums.length === 0) return NaN;
  let sum = 0;
  for (const v of nums) sum += v;
  return sum / nums.length;
}

function sampleVarianceOf(nums: number[], mean: number): number {
  if (nums.length < 2) return 0;
  let acc = 0;
  for (const v of nums) {
    const d = v - mean;
    acc += d * d;
  }
  return acc / (nums.length - 1);
}

function assignAverageRanks(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && Math.abs(indexed[j + 1].v - indexed[i].v) < 1e-12) {
      j++;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].i] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

// ============================================================================
// 3. Five SPSS-Grade Statistical Analysis Modules
// ============================================================================

export function computeDescriptives(
  values: Array<number | string | null | undefined>,
  missingCodes: number[] = []
): DescriptivesResult {
  const { valid, nMissing } = filterValidNumericValues(values, missingCodes);
  const nValid = valid.length;
  if (nValid === 0) {
    return {
      nValid: 0,
      nMissing,
      mean: NaN,
      sd: NaN,
      sem: NaN,
      median: NaN,
      q1: NaN,
      q3: NaN,
      iqr: NaN,
      min: NaN,
      max: NaN,
      ci95Low: NaN,
      ci95High: NaN,
    };
  }
  const sorted = [...valid].sort((a, b) => a - b);
  const mean = meanOf(valid);
  const variance = sampleVarianceOf(valid, mean);
  const sd = Math.sqrt(variance);
  const sem = nValid > 0 ? sd / Math.sqrt(nValid) : NaN;
  const median = quantileSorted(sorted, 0.5);
  const q1 = quantileSorted(sorted, 0.25);
  const q3 = quantileSorted(sorted, 0.75);
  const iqr = q3 - q1;
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const tCrit = nValid > 1 ? studentTCritical95(nValid - 1) : 0;
  const halfWidth = nValid > 1 ? tCrit * sem : 0;

  return {
    nValid,
    nMissing,
    mean,
    sd,
    sem,
    median,
    q1,
    q3,
    iqr,
    min,
    max,
    ci95Low: mean - halfWidth,
    ci95High: mean + halfWidth,
  };
}

export function computeIndependentTTest(
  groupAValues: Array<number | string | null | undefined>,
  groupBValues: Array<number | string | null | undefined>,
  labels: [string, string] = ['Group A', 'Group B'],
  missingCodes: number[] = []
): IndependentTTestResult {
  const a = filterValidNumericValues(groupAValues, missingCodes).valid;
  const b = filterValidNumericValues(groupBValues, missingCodes).valid;

  const meanA = meanOf(a);
  const meanB = meanOf(b);
  const varA = sampleVarianceOf(a, meanA);
  const varB = sampleVarianceOf(b, meanB);
  const sdA = Math.sqrt(varA);
  const sdB = Math.sqrt(varB);

  const groupA: GroupSummary = {
    label: labels[0],
    n: a.length,
    mean: meanA,
    sd: sdA,
    sem: a.length > 0 ? sdA / Math.sqrt(a.length) : NaN,
  };
  const groupB: GroupSummary = {
    label: labels[1],
    n: b.length,
    mean: meanB,
    sd: sdB,
    sem: b.length > 0 ? sdB / Math.sqrt(b.length) : NaN,
  };

  const meanDiff = meanA - meanB;
  const studentDf = a.length + b.length - 2;
  let studentT = NaN;
  let studentP = 1;
  let cohensD = NaN;

  if (a.length >= 2 && b.length >= 2 && studentDf > 0) {
    const pooledVar = ((a.length - 1) * varA + (b.length - 1) * varB) / studentDf;
    const pooledSd = Math.sqrt(pooledVar);
    const sePooled = Math.sqrt(pooledVar * (1 / a.length + 1 / b.length));
    studentT = sePooled > 0 ? meanDiff / sePooled : meanDiff === 0 ? 0 : Math.sign(meanDiff) * Infinity;
    studentP = Number.isFinite(studentT) ? studentTTwoTailedP(studentT, studentDf) : 0;
    cohensD = pooledSd > 0 ? meanDiff / pooledSd : 0;
  }

  let welchT = NaN;
  let welchDf = NaN;
  let welchP = 1;
  if (a.length >= 2 && b.length >= 2) {
    const vaN = varA / a.length;
    const vbN = varB / b.length;
    const seWelch = Math.sqrt(vaN + vbN);
    welchT = seWelch > 0 ? meanDiff / seWelch : meanDiff === 0 ? 0 : Math.sign(meanDiff) * Infinity;
    const denom = (vaN * vaN) / (a.length - 1) + (vbN * vbN) / (b.length - 1);
    welchDf = denom > 0 ? ((vaN + vbN) * (vaN + vbN)) / denom : studentDf;
    welchP = Number.isFinite(welchT) && welchDf > 0 ? studentTTwoTailedP(welchT, welchDf) : 0;
  }

  return {
    labels,
    groupA,
    groupB,
    meanDiff,
    studentT,
    studentDf,
    studentP,
    welchT,
    welchDf,
    welchP,
    df: studentDf,
    pValue: studentP,
    cohensD,
    significance: significanceStars(studentP),
    welchSignificance: significanceStars(welchP),
  };
}

export function computeOneWayAnova(
  groupsInput: Array<{ label: string; values: Array<number | string | null | undefined> }>,
  missingCodes: number[] = []
): OneWayAnovaResult {
  const cleaned = groupsInput
    .map((g) => ({
      label: g.label,
      values: filterValidNumericValues(g.values, missingCodes).valid,
    }))
    .filter((g) => g.values.length > 0);

  const summaries: GroupSummary[] = cleaned.map((g) => {
    const m = meanOf(g.values);
    const sd = Math.sqrt(sampleVarianceOf(g.values, m));
    return {
      label: g.label,
      n: g.values.length,
      mean: m,
      sd,
      sem: sd / Math.sqrt(g.values.length),
    };
  });

  const k = cleaned.length;
  const totalN = cleaned.reduce((acc, g) => acc + g.values.length, 0);
  if (k < 2 || totalN <= k) {
    return {
      between: { ss: 0, df: Math.max(0, k - 1), ms: NaN },
      within: { ss: 0, df: Math.max(0, totalN - k), ms: NaN },
      total: { ss: 0, df: Math.max(0, totalN - 1) },
      fStat: NaN,
      pValue: 1,
      etaSquared: 0,
      significance: 'ns',
      groups: summaries,
    };
  }

  let grandSum = 0;
  for (const g of cleaned) {
    for (const v of g.values) grandSum += v;
  }
  const grandMean = grandSum / totalN;

  let ssBetween = 0;
  let ssWithin = 0;
  for (let idx = 0; idx < cleaned.length; idx++) {
    const g = cleaned[idx];
    const m = summaries[idx].mean;
    ssBetween += g.values.length * (m - grandMean) * (m - grandMean);
    for (const v of g.values) {
      ssWithin += (v - m) * (v - m);
    }
  }

  const dfBetween = k - 1;
  const dfWithin = totalN - k;
  const dfTotal = totalN - 1;
  const ssTotal = ssBetween + ssWithin;
  const msBetween = ssBetween / dfBetween;
  const msWithin = ssWithin / dfWithin;
  const fStat = msWithin > 0 ? msBetween / msWithin : msBetween > 0 ? Infinity : 0;
  const pValue = Number.isFinite(fStat) ? fDistUpperTailP(fStat, dfBetween, dfWithin) : 0;
  const etaSquared = ssTotal > 0 ? ssBetween / ssTotal : 0;

  return {
    between: { ss: ssBetween, df: dfBetween, ms: msBetween },
    within: { ss: ssWithin, df: dfWithin, ms: msWithin },
    total: { ss: ssTotal, df: dfTotal },
    fStat,
    pValue,
    etaSquared,
    significance: significanceStars(pValue),
    groups: summaries,
  };
}

function pearsonPair(xs: number[], ys: number[]): { r: number; pValue: number } {
  const n = xs.length;
  if (n < 3) return { r: NaN, pValue: 1 };
  const mx = meanOf(xs);
  const my = meanOf(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  const denom = Math.sqrt(sxx * syy);
  if (denom === 0) return { r: NaN, pValue: 1 };
  const r = Math.max(-1, Math.min(1, sxy / denom));
  if (Math.abs(r) >= 1 - 1e-12) return { r: Math.sign(r), pValue: 0 };
  const t = r * Math.sqrt((n - 2) / (1 - r * r));
  return { r, pValue: studentTTwoTailedP(t, n - 2) };
}

export function computeCorrelationMatrix(
  variables: Array<{
    name: string;
    values: Array<number | string | null | undefined>;
    missingCodes?: number[];
  }>,
  method: 'pearson' | 'spearman' = 'pearson',
  globalMissingCodes: number[] = []
): CorrelationMatrixResult {
  const m = variables.length;
  const names = variables.map((v) => v.name);
  const rMatrix: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(NaN));
  const pMatrix: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(1));
  const nMatrix: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  const sigMatrix: SignificanceLevel[][] = Array.from({ length: m }, () =>
    new Array<SignificanceLevel>(m).fill('ns')
  );

  for (let i = 0; i < m; i++) {
    const codesI = [...globalMissingCodes, ...(variables[i].missingCodes ?? [])];
    for (let j = i; j < m; j++) {
      const codesJ = [...globalMissingCodes, ...(variables[j].missingCodes ?? [])];
      const len = Math.min(variables[i].values.length, variables[j].values.length);
      const xs: number[] = [];
      const ys: number[] = [];
      for (let idx = 0; idx < len; idx++) {
        const vi = variables[i].values[idx];
        const vj = variables[j].values[idx];
        if (!isMissingValue(vi, codesI) && !isMissingValue(vj, codesJ)) {
          xs.push(typeof vi === 'number' ? vi : Number(String(vi).trim()));
          ys.push(typeof vj === 'number' ? vj : Number(String(vj).trim()));
        }
      }
      nMatrix[i][j] = xs.length;
      nMatrix[j][i] = xs.length;

      if (i === j) {
        rMatrix[i][j] = xs.length >= 2 ? 1 : NaN;
        pMatrix[i][j] = 0;
        sigMatrix[i][j] = 'ns';
        continue;
      }

      const xArr = method === 'spearman' ? assignAverageRanks(xs) : xs;
      const yArr = method === 'spearman' ? assignAverageRanks(ys) : ys;
      const { r, pValue } = pearsonPair(xArr, yArr);
      rMatrix[i][j] = r;
      rMatrix[j][i] = r;
      pMatrix[i][j] = pValue;
      pMatrix[j][i] = pValue;
      const sig = significanceStars(pValue);
      sigMatrix[i][j] = sig;
      sigMatrix[j][i] = sig;
    }
  }

  return { method, names, rMatrix, pMatrix, nMatrix, sigMatrix };
}

export function computeSimpleLinearRegression(
  xValues: Array<number | string | null | undefined>,
  yValues: Array<number | string | null | undefined>,
  missingCodesX: number[] = [],
  missingCodesY: number[] = []
): SimpleLinearRegressionResult {
  const len = Math.min(xValues.length, yValues.length);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < len; i++) {
    if (!isMissingValue(xValues[i], missingCodesX) && !isMissingValue(yValues[i], missingCodesY)) {
      xs.push(typeof xValues[i] === 'number' ? (xValues[i] as number) : Number(String(xValues[i]).trim()));
      ys.push(typeof yValues[i] === 'number' ? (yValues[i] as number) : Number(String(yValues[i]).trim()));
    }
  }
  const n = xs.length;
  if (n < 3) {
    return {
      slope: NaN,
      intercept: NaN,
      r: NaN,
      rSquared: NaN,
      adjustedRSquared: NaN,
      fStat: NaN,
      pValue: 1,
      stdErrSlope: NaN,
      n,
      significance: 'ns',
    };
  }

  const mx = meanOf(xs);
  const my = meanOf(ys);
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

  if (sxx === 0) {
    return {
      slope: NaN,
      intercept: my,
      r: NaN,
      rSquared: 0,
      adjustedRSquared: 0,
      fStat: 0,
      pValue: 1,
      stdErrSlope: NaN,
      n,
      significance: 'ns',
    };
  }

  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const resid = ys[i] - (intercept + slope * xs[i]);
    ssRes += resid * resid;
  }
  const ssReg = Math.max(0, syy - ssRes);
  const r = syy > 0 ? Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy))) : 0;
  const rSquared = syy > 0 ? Math.max(0, Math.min(1, ssReg / syy)) : 0;
  const adjustedRSquared = 1 - ((1 - rSquared) * (n - 1)) / (n - 2);
  const msRes = ssRes / (n - 2);
  const fStat = msRes > 0 ? ssReg / msRes : ssReg > 0 ? Infinity : 0;
  const pValue = Number.isFinite(fStat) ? fDistUpperTailP(fStat, 1, n - 2) : 0;
  const stdErrSlope = Math.sqrt(msRes / sxx);

  return {
    slope,
    intercept,
    r,
    rSquared,
    adjustedRSquared,
    fStat,
    pValue,
    stdErrSlope,
    n,
    significance: significanceStars(pValue),
  };
}

// ============================================================================
// 4. Publication Booktabs LaTeX Exporter
// ============================================================================

function escapeLatexCell(text: string): string {
  return String(text)
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/&/g, '\\&')
    .replace(/%/g, '\\%')
    .replace(/#/g, '\\#')
    .replace(/_/g, '\\_');
}

export function formatStatsResultToLatex(
  title: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  footnote?: string
): string {
  const colSpec = headers.map((_, idx) => (idx === 0 ? 'l' : 'r')).join('');
  const headerLine = headers.map((h) => `\\textbf{${escapeLatexCell(h)}}`).join(' & ') + ' \\\\';
  const bodyLines = rows.map(
    (row) => row.map((cell) => escapeLatexCell(String(cell))).join(' & ') + ' \\\\'
  );
  const noteBlock = footnote
    ? `\n  \\vspace{2pt}\n  {\\footnotesize \\textit{Note.} ${escapeLatexCell(footnote)}}`
    : '';

  return [
    '\\begin{table}[htbp]',
    '  \\centering',
    `  \\caption{${escapeLatexCell(title)}}`,
    `  \\begin{tabular}{${colSpec}}`,
    '    \\toprule',
    `    ${headerLine}`,
    '    \\midrule',
    ...bodyLines.map((line) => `    ${line}`),
    '    \\bottomrule',
    '  \\end{tabular}',
    noteBlock ? noteBlock.trimStart() : null,
    '\\end{table}',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}
