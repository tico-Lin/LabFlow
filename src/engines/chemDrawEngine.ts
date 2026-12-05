// SPDX-License-Identifier: GPL-3.0-or-later
// LabFlow v8.2 Professional Chemical Structure Graph Engine (ChemDraw Pro + MolView 3D + 118-Element IUPAC Table)

import {
  ALL_ELEMENTS,
  ELEMENT_TABLE,
  QUICK_ELEMENT_PRESETS,
  QUICK_ELEMENTS,
  calculateConcentrationConversion,
  calculateMolarityPrep,
  calculateReactionYield,
  calculateSerialDilution,
  type ConcentrationConversionInput,
  type ConcentrationConversionResult,
  type ConcentrationUnit,
  type ElementCategory,
  type ElementData,
  type MolarityPrepInput,
  type MolarityPrepResult,
  type QuickElementPresetId,
  type ReactionYieldInput,
  type ReactionYieldResult,
  type SerialDilutionInput,
  type SerialDilutionResult,
} from './periodicTableData';

export {
  ALL_ELEMENTS,
  ELEMENT_TABLE,
  QUICK_ELEMENT_PRESETS,
  QUICK_ELEMENTS,
  calculateConcentrationConversion,
  calculateMolarityPrep,
  calculateReactionYield,
  calculateSerialDilution,
  type ConcentrationConversionInput,
  type ConcentrationConversionResult,
  type ConcentrationUnit,
  type ElementCategory,
  type ElementData,
  type MolarityPrepInput,
  type MolarityPrepResult,
  type QuickElementPresetId,
  type ReactionYieldInput,
  type ReactionYieldResult,
  type SerialDilutionInput,
  type SerialDilutionResult,
};

export type ChemBondType =
  | 'single'
  | 'double'
  | 'triple'
  | 'wedge'
  | 'hash'
  | 'wavy'
  | 'dative'
  | 'delocalized';
export type ChemStylePreset = 'acs-1996' | 'rsc' | 'dark-beamline';
export type RingTemplateKind =
  | 'benzene'
  | 'cyclopentadiene'
  | 'cyclopropane'
  | 'cyclobutane'
  | 'cyclopentane'
  | 'cyclohexane'
  | 'cycloheptane'
  | 'cyclooctane'
  | 'chair'
  | 'naphthalene';

export interface ChemAtom {
  id: string;
  element: string;
  x: number;
  y: number;
  charge?: number;
  radical?: 0 | 1 | 2;
  lonePairs?: number;
  explicitHydrogens?: number;
  customLabel?: string;
  showCarbon?: boolean;
  fragmentId?: string;
  color?: string;
}

export interface ChemBond {
  id: string;
  from: string;
  to: string;
  type: ChemBondType;
  fragmentId?: string;
  color?: string;
}

export interface ChemDelocalizedArc {
  id: string;
  atomIds: string[];
  radiusRatio?: number;
  style: 'dashed-arc' | 'solid-arc';
  color?: string;
  fragmentId?: string;
}

export interface ChemArrow {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'reaction' | 'equilibrium' | 'retro';
  labelAbove?: string;
  labelBelow?: string;
}

export interface ChemBracket {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  repeatLabel: string;
}

export interface ChemTextLabel {
  id: string;
  x: number;
  y: number;
  text: string;
}

export interface ChemDocument {
  id: string;
  name: string;
  style: ChemStylePreset;
  atoms: ChemAtom[];
  bonds: ChemBond[];
  arrows: ChemArrow[];
  brackets: ChemBracket[];
  labels: ChemTextLabel[];
  delocalizedArcs?: ChemDelocalizedArc[];
}

export interface ValenceError {
  atomId: string;
  element: string;
  bondOrderSum: number;
  maxAllowedValence: number;
  message: string;
}

export interface ChemAnalysisResult {
  hillFormula: string;
  unicodeFormula: string;
  molecularWeight: number;
  exactMass: number;
  mzPeaks: Array<{ mz: number; intensityPct: number; label: string }>;
  elementalAnalysis: Array<{ element: string; count: number; pct: number }>;
  elementalAnalysisText: string;
  atomCount: number;
  heavyAtomCount: number;
  bondCount: number;
  valenceErrors: ValenceError[];
}

export interface ConformerAtom3D {
  id: string;
  element: string;
  x: number;
  y: number;
  z: number;
  cpkColor: string;
  radius: number;
  isImplicitH?: boolean;
}

export interface ConformerBond3D {
  fromIndex: number;
  toIndex: number;
  order: 1 | 2 | 3;
  dative?: boolean;
}

export interface Conformer3D {
  atoms: ConformerAtom3D[];
  bonds: ConformerBond3D[];
}

export const DEFAULT_BOND_LENGTH = 36;

export const NAMED_STRUCTURE_PRESETS: Record<string, { label: string; smiles: string; note?: string }> = {
  imidazole: { label: 'Imidazole (1H-Imidazole · N–C–N Arc)', smiles: 'c1c[nH]cn1' },
  carboxylate: { label: 'Carboxylate (Acetate · O–C–O⁻ Arc)', smiles: 'CC(=O)[O-]' },
  aspirin: { label: 'Aspirin (Acetylsalicylic Acid)', smiles: 'CC(=O)Oc1ccccc1C(=O)O' },
  caffeine: { label: 'Caffeine', smiles: 'CN1C=NC2=C1C(=O)N(C(=O)N2C)C' },
  urea: { label: 'Urea (Hydrogen-Bond Donor Ligand)', smiles: 'NC(=O)N' },
  btc: { label: 'Trimesic Acid (BTC)', smiles: 'O=C(O)c1cc(C(=O)O)cc(C(=O)O)c1' },
  'trimesic acid': { label: 'Trimesic Acid (BTC)', smiles: 'O=C(O)c1cc(C(=O)O)cc(C(=O)O)c1' },
  'mof linker': { label: 'BTC Linker (Trimesic Acid)', smiles: 'O=C(O)c1cc(C(=O)O)cc(C(=O)O)c1' },
  benzene: { label: 'Benzene', smiles: 'c1ccccc1' },
  naphthalene: { label: 'Naphthalene', smiles: 'c1ccc2ccccc2c1' },
  ethanol: { label: 'Ethanol', smiles: 'CCO' },
  phenol: { label: 'Phenol', smiles: 'Oc1ccccc1' },
  toluene: { label: 'Toluene', smiles: 'Cc1ccccc1' },
  ibuprofen: { label: 'Ibuprofen', smiles: 'CC(C)Cc1ccc(C(C)C(=O)O)cc1' },
  alcl3: { label: 'Aluminum Chloride (AlCl₃)', smiles: '[Al](Cl)(Cl)Cl' },
  'acetic acid': { label: 'Acetic Acid', smiles: 'CC(=O)O' },
  water: { label: 'Water', smiles: 'O' },
};

let uidCounter = 1;
export function nextChemId(prefix: string): string {
  uidCounter += 1;
  return `${prefix}-${uidCounter.toString(36)}-${Math.floor(Math.random() * 1000).toString(36)}`;
}

export function getElementData(symbol: string): ElementData {
  return ELEMENT_TABLE[symbol] ?? {
    symbol,
    name: symbol,
    atomicNumber: 6,
    atomicWeight: 12.011,
    exactMass: 12.0,
    period: 2,
    group: 14,
    gridRow: 2,
    gridCol: 14,
    category: 'nonmetal',
    cpkColor: '#64748B',
    canvasColorLight: '#0F172A',
    canvasColorDark: '#F8FAFC',
    covalentRadius: 0.9,
    defaultValences: [4],
    organicSubset: false,
  };
}

export function bondTypeToOrder(type: ChemBondType): number {
  if (type === 'double') return 2;
  if (type === 'triple') return 3;
  if (type === 'delocalized') return 1.5;
  if (type === 'dative') return 1;
  return 1;
}

export function getAtomBondOrderSum(doc: ChemDocument, atomId: string): number {
  let sum = 0;
  for (const b of doc.bonds) {
    if (b.from === atomId || b.to === atomId) {
      sum += bondTypeToOrder(b.type);
    }
  }
  return sum;
}

function atomHasDelocalizedBond(doc: ChemDocument, atomId: string): boolean {
  return doc.bonds.some((b) => (b.from === atomId || b.to === atomId) && b.type === 'delocalized');
}

export function getMaxAllowedValence(element: string, charge = 0): number {
  const el = getElementData(element);
  const baseMax = Math.max(...el.defaultValences);
  if (element === 'C') return charge === 0 ? 4 : 3;
  if (element === 'N') return charge > 0 ? 4 : charge < 0 ? 2 : 3;
  if (element === 'O') return charge > 0 ? 3 : charge < 0 ? 1 : 2;
  if (element === 'B') return charge < 0 ? 4 : 3;
  if (element === 'P') return charge > 0 ? 4 : 5;
  if (element === 'S') return charge < 0 ? 1 : 6;
  if (element === 'F' || element === 'Cl' || element === 'Br' || element === 'I') {
    return charge < 0 ? 0 : 1;
  }
  return Math.max(0, baseMax + Math.abs(charge));
}

export function computeImplicitHydrogens(doc: ChemDocument, atomId: string): number {
  const atom = doc.atoms.find((a) => a.id === atomId);
  if (!atom) return 0;
  if (typeof atom.explicitHydrogens === 'number') {
    return Math.max(0, atom.explicitHydrogens);
  }
  if (atom.customLabel) return 0;
  const el = getElementData(atom.element);
  if (!el.organicSubset || atom.element === 'H') return 0;

  const charge = atom.charge ?? 0;
  const radical = atom.radical ?? 0;
  const bondSum = getAtomBondOrderSum(doc, atomId);

  let targetValences = [...el.defaultValences];
  if (atom.element === 'C') {
    targetValences = charge === 0 ? [4] : [3];
  } else if (atom.element === 'N') {
    targetValences = charge > 0 ? [4] : charge < 0 ? [2] : [3];
  } else if (atom.element === 'O') {
    targetValences = charge > 0 ? [3] : charge < 0 ? [1] : [2];
  } else if (atom.element === 'B') {
    targetValences = charge < 0 ? [4] : [3];
  } else if (atom.element === 'F' || atom.element === 'Cl' || atom.element === 'Br' || atom.element === 'I') {
    targetValences = charge < 0 ? [0] : [1];
  }

  const needed = bondSum + radical;
  for (const v of targetValences) {
    if (v >= needed - 1e-6) {
      return Math.max(0, Math.floor(v - needed + 1e-6));
    }
  }
  return 0;
}

export function detectValenceErrors(doc: ChemDocument): ValenceError[] {
  const errors: ValenceError[] = [];
  for (const atom of doc.atoms) {
    if (atom.customLabel) continue;
    const el = getElementData(atom.element);
    const charge = atom.charge ?? 0;
    const radical = atom.radical ?? 0;
    const bondSum = getAtomBondOrderSum(doc, atom.id);
    const explicitH = typeof atom.explicitHydrogens === 'number' ? atom.explicitHydrogens : 0;
    const maxVal = getMaxAllowedValence(atom.element, charge);
    const totalOccupied = bondSum + radical + explicitH;
    // Resonance-delocalized heteroatoms (e.g. imidazole N1-C2-N3 or carboxylate O-C-O-) share 0.5 pi bond order
    const delocSlack =
      atomHasDelocalizedBond(doc, atom.id) && (atom.element === 'N' || atom.element === 'O' || atom.element === 'S')
        ? 0.5
        : 0;
    // Metals tolerate coordination bonds flexibly unless wildly exceeded
    if (!el.organicSubset) {
      if (bondSum > Math.max(maxVal, 6)) {
        errors.push({
          atomId: atom.id,
          element: atom.element,
          bondOrderSum: bondSum,
          maxAllowedValence: Math.max(maxVal, 6),
          message: `${atom.element} coordination number ${bondSum} exceeds limit`,
        });
      }
      continue;
    }
    if (totalOccupied > maxVal + delocSlack + 1e-6) {
      errors.push({
        atomId: atom.id,
        element: atom.element,
        bondOrderSum: totalOccupied,
        maxAllowedValence: maxVal,
        message: `${atom.element} valence ${totalOccupied} exceeds max ${maxVal}`,
      });
    }
  }
  return errors;
}

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
};

export function toUnicodeSubscript(num: number): string {
  return String(num)
    .split('')
    .map((ch) => SUBSCRIPT_MAP[ch] ?? ch)
    .join('');
}

export function formatChargeSuperscript(charge: number): string {
  if (!charge) return '';
  const abs = Math.abs(charge);
  const supDigits = abs > 1 ? String(abs).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)] ?? d) : '';
  return `${supDigits}${charge > 0 ? '⁺' : '⁻'}`;
}

export interface FunctionalGroupPreset {
  label: string;
  displayLabel: string;
  formulaCounts: Record<string, number>;
  anchorElement: string;
}

export const FUNCTIONAL_GROUP_PRESETS: readonly FunctionalGroupPreset[] = [
  { label: 'OH', displayLabel: '-OH', formulaCounts: { O: 1, H: 1 }, anchorElement: 'O' },
  { label: 'NH2', displayLabel: '-NH2', formulaCounts: { N: 1, H: 2 }, anchorElement: 'N' },
  { label: 'COOH', displayLabel: '-COOH', formulaCounts: { C: 1, O: 2, H: 1 }, anchorElement: 'C' },
  { label: 'CHO', displayLabel: '-CHO', formulaCounts: { C: 1, H: 1, O: 1 }, anchorElement: 'C' },
  { label: 'NO2', displayLabel: '-NO2', formulaCounts: { N: 1, O: 2 }, anchorElement: 'N' },
  { label: 'CN', displayLabel: '-CN', formulaCounts: { C: 1, N: 1 }, anchorElement: 'C' },
  { label: 'CF3', displayLabel: '-CF3', formulaCounts: { C: 1, F: 3 }, anchorElement: 'C' },
  { label: 'OMe', displayLabel: '-OMe', formulaCounts: { O: 1, C: 1, H: 3 }, anchorElement: 'O' },
  { label: 'SO3H', displayLabel: '-SO3H', formulaCounts: { S: 1, O: 3, H: 1 }, anchorElement: 'S' },
  { label: 'Ph', displayLabel: '-Ph', formulaCounts: { C: 6, H: 5 }, anchorElement: 'C' },
  { label: 'tBu', displayLabel: '-tBu', formulaCounts: { C: 4, H: 9 }, anchorElement: 'C' },
];

const FUNCTIONAL_GROUP_LOOKUP: Record<string, Record<string, number>> = {
  OH: { O: 1, H: 1 },
  HO: { O: 1, H: 1 },
  NH2: { N: 1, H: 2 },
  H2N: { N: 1, H: 2 },
  COOH: { C: 1, O: 2, H: 1 },
  HOOC: { C: 1, O: 2, H: 1 },
  CO2H: { C: 1, O: 2, H: 1 },
  CHO: { C: 1, H: 1, O: 1 },
  OHC: { C: 1, H: 1, O: 1 },
  NO2: { N: 1, O: 2 },
  O2N: { N: 1, O: 2 },
  CN: { C: 1, N: 1 },
  NC: { C: 1, N: 1 },
  CF3: { C: 1, F: 3 },
  F3C: { C: 1, F: 3 },
  OME: { O: 1, C: 1, H: 3 },
  MEO: { O: 1, C: 1, H: 3 },
  OCH3: { O: 1, C: 1, H: 3 },
  CH3O: { O: 1, C: 1, H: 3 },
  OET: { O: 1, C: 2, H: 5 },
  SO3H: { S: 1, O: 3, H: 1 },
  HO3S: { S: 1, O: 3, H: 1 },
  PH: { C: 6, H: 5 },
  TBU: { C: 4, H: 9 },
  ME: { C: 1, H: 3 },
  ET: { C: 2, H: 5 },
  AC: { C: 2, H: 3, O: 1 },
  OAC: { C: 2, H: 3, O: 2 },
  NHAC: { C: 2, H: 4, N: 1, O: 1 },
  SH: { S: 1, H: 1 },
};

const UNICODE_SUBSCRIPT_TO_ASCII: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
};

export function parseFunctionalGroupCounts(rawLabel?: string): Record<string, number> | null {
  if (!rawLabel) return null;
  const ascii = rawLabel
    .trim()
    .replace(/[₀-₉]/g, (ch) => UNICODE_SUBSCRIPT_TO_ASCII[ch] ?? ch)
    .replace(/^[-–—]+|[-–—]+$/g, '')
    .replace(/\s+/g, '');
  if (!ascii) return null;
  const exact = FUNCTIONAL_GROUP_LOOKUP[ascii.toUpperCase()];
  if (exact) return exact;
  return null;
}

export function analyzeChemDocument(doc: ChemDocument): ChemAnalysisResult {
  const counts = new Map<string, number>();
  for (const atom of doc.atoms) {
    const fgCounts = parseFunctionalGroupCounts(atom.customLabel);
    if (fgCounts) {
      for (const [sym, cnt] of Object.entries(fgCounts)) {
        counts.set(sym, (counts.get(sym) ?? 0) + cnt);
      }
      continue;
    }
    const el = atom.element;
    counts.set(el, (counts.get(el) ?? 0) + 1);
    const impH = computeImplicitHydrogens(doc, atom.id);
    if (impH > 0) {
      counts.set('H', (counts.get('H') ?? 0) + impH);
    }
  }

  // Hill System ordering: C first, then H (if C present), then alphabetical
  const elements = Array.from(counts.keys());
  const hasC = counts.has('C');
  elements.sort((a, b) => {
    if (hasC) {
      if (a === 'C') return -1;
      if (b === 'C') return 1;
      if (a === 'H') return -1;
      if (b === 'H') return 1;
    }
    return a.localeCompare(b);
  });

  let hillFormula = '';
  let unicodeFormula = '';
  let mw = 0;
  let exactMass = 0;
  let totalAtoms = 0;

  for (const sym of elements) {
    const cnt = counts.get(sym) ?? 0;
    if (cnt <= 0) continue;
    totalAtoms += cnt;
    hillFormula += cnt === 1 ? sym : `${sym}${cnt}`;
    unicodeFormula += cnt === 1 ? sym : `${sym}${toUnicodeSubscript(cnt)}`;
    const ed = getElementData(sym);
    mw += ed.atomicWeight * cnt;
    exactMass += ed.exactMass * cnt;
  }

  const elementalAnalysis = elements.map((sym) => {
    const cnt = counts.get(sym) ?? 0;
    const ed = getElementData(sym);
    const pct = mw > 0 ? ((ed.atomicWeight * cnt) / mw) * 100 : 0;
    return { element: sym, count: cnt, pct: Number(pct.toFixed(2)) };
  });

  const elementalAnalysisText = elementalAnalysis
    .map((e) => `${e.element} ${e.pct.toFixed(2)}%`)
    .join(', ');

  // Major isotopic m/z envelope (M, M+1, M+2 approximation)
  const cCount = counts.get('C') ?? 0;
  const clCount = counts.get('Cl') ?? 0;
  const brCount = counts.get('Br') ?? 0;
  const m1Rel = Math.min(99, Number((cCount * 1.1).toFixed(1)));
  const m2Rel = Math.min(99, Number((clCount * 32.0 + brCount * 97.3 + (cCount * (cCount - 1) * 0.006)).toFixed(1)));
  const mzPeaks: Array<{ mz: number; intensityPct: number; label: string }> =
    exactMass > 0
      ? [
          { mz: Number(exactMass.toFixed(2)), intensityPct: 100.0, label: 'M⁺' },
          ...(m1Rel >= 0.5 ? [{ mz: Number((exactMass + 1.0034).toFixed(2)), intensityPct: m1Rel, label: 'M+1' }] : []),
          ...(m2Rel >= 0.5 ? [{ mz: Number((exactMass + 1.997).toFixed(2)), intensityPct: m2Rel, label: 'M+2' }] : []),
        ]
      : [];

  const heavyAtomCount = doc.atoms.filter((a) => a.element !== 'H').length;
  const valenceErrors = detectValenceErrors(doc);

  return {
    hillFormula: hillFormula || '—',
    unicodeFormula: unicodeFormula || '—',
    molecularWeight: Number(mw.toFixed(2)),
    exactMass: Number(exactMass.toFixed(4)),
    mzPeaks,
    elementalAnalysis,
    elementalAnalysisText: elementalAnalysisText || '—',
    atomCount: totalAtoms,
    heavyAtomCount,
    bondCount: doc.bonds.length,
    valenceErrors,
  };
}

export function computeChemFormulaAndMass(doc: ChemDocument): {
  hillFormula: string;
  unicodeFormula: string;
  molecularWeight: number;
  exactMass: number;
  elementalAnalysis: Array<{ element: string; count: number; pct: number }>;
  elementalAnalysisText: string;
} {
  const res = analyzeChemDocument(doc);
  return {
    hillFormula: res.hillFormula,
    unicodeFormula: res.unicodeFormula,
    molecularWeight: res.molecularWeight,
    exactMass: res.exactMass,
    elementalAnalysis: res.elementalAnalysis,
    elementalAnalysisText: res.elementalAnalysisText,
  };
}

// ============================================================================
// Ring Template Attachment & Fused-Ring Geometry Engine
// ============================================================================

export type RingTarget =
  | { kind: 'canvas'; x: number; y: number }
  | { kind: 'atom'; atomId: string }
  | { kind: 'bond'; bondId: string };

function getRingSize(template: RingTemplateKind): number {
  switch (template) {
    case 'cyclopropane':
      return 3;
    case 'cyclobutane':
      return 4;
    case 'cyclopentane':
    case 'cyclopentadiene':
      return 5;
    case 'cyclohexane':
    case 'benzene':
    case 'chair':
    case 'naphthalene':
      return 6;
    case 'cycloheptane':
      return 7;
    case 'cyclooctane':
      return 8;
  }
}

function getNeighborCentroid(doc: ChemDocument, atomIds: string[]): { x: number; y: number } | null {
  const idSet = new Set(atomIds);
  const pts: Array<{ x: number; y: number }> = [];
  for (const b of doc.bonds) {
    if (idSet.has(b.from) && !idSet.has(b.to)) {
      const a = doc.atoms.find((at) => at.id === b.to);
      if (a) pts.push({ x: a.x, y: a.y });
    } else if (idSet.has(b.to) && !idSet.has(b.from)) {
      const a = doc.atoms.find((at) => at.id === b.from);
      if (a) pts.push({ x: a.x, y: a.y });
    }
  }
  if (pts.length === 0) return null;
  return {
    x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
    y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
  };
}

function findOrReuseAtom(
  atoms: ChemAtom[],
  x: number,
  y: number,
  tolerance = 10
): ChemAtom | null {
  for (const a of atoms) {
    if (Math.hypot(a.x - x, a.y - y) <= tolerance) return a;
  }
  return null;
}

function hasBondBetween(bonds: ChemBond[], aId: string, bId: string): boolean {
  return bonds.some((b) => (b.from === aId && b.to === bId) || (b.from === bId && b.to === aId));
}

export interface RingPreviewGeometry {
  points: Array<{ x: number; y: number }>;
  edges: Array<{ x1: number; y1: number; x2: number; y2: number; type: 'single' | 'double' }>;
  anchorLink?: { x1: number; y1: number; x2: number; y2: number };
}

/**
 * Sanitizes a ChemDocument by clamping/repairing any non-finite coordinates,
 * removing dangling or self-loop bonds, deduplicating edges, and stripping
 * delocalized arcs that reference deleted atoms.
 */
export function sanitizeChemDocument(doc: ChemDocument): ChemDocument {
  const seenAtomIds = new Set<string>();
  const atoms: ChemAtom[] = [];
  for (const a of doc.atoms ?? []) {
    if (!a || !a.id || seenAtomIds.has(a.id)) continue;
    seenAtomIds.add(a.id);
    const x = Number.isFinite(a.x) ? Number(a.x.toFixed(2)) : 320;
    const y = Number.isFinite(a.y) ? Number(a.y.toFixed(2)) : 195;
    atoms.push({ ...a, x, y });
  }

  const seenPairs = new Set<string>();
  const bonds: ChemBond[] = [];
  for (const b of doc.bonds ?? []) {
    if (!b || !b.id || !b.from || !b.to || b.from === b.to) continue;
    if (!seenAtomIds.has(b.from) || !seenAtomIds.has(b.to)) continue;
    const pairKey = b.from < b.to ? `${b.from}|${b.to}` : `${b.to}|${b.from}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    bonds.push({ ...b });
  }

  const delocalizedArcs: ChemDelocalizedArc[] = (doc.delocalizedArcs ?? []).filter(
    (arc) =>
      Boolean(arc && arc.id && Array.isArray(arc.atomIds) && arc.atomIds.length >= 3) &&
      arc.atomIds.every((id) => seenAtomIds.has(id))
  );

  const arrows: ChemArrow[] = (doc.arrows ?? []).filter(
    (ar) =>
      Boolean(ar && ar.id) &&
      Number.isFinite(ar.x1) &&
      Number.isFinite(ar.y1) &&
      Number.isFinite(ar.x2) &&
      Number.isFinite(ar.y2)
  );

  const brackets: ChemBracket[] = (doc.brackets ?? []).filter(
    (br) =>
      Boolean(br && br.id) &&
      Number.isFinite(br.x) &&
      Number.isFinite(br.y) &&
      Number.isFinite(br.width) &&
      Number.isFinite(br.height) &&
      br.width > 0 &&
      br.height > 0
  );

  const labels: ChemTextLabel[] = (doc.labels ?? []).filter(
    (lbl) => Boolean(lbl && lbl.id) && Number.isFinite(lbl.x) && Number.isFinite(lbl.y)
  );

  return {
    ...doc,
    atoms,
    bonds,
    delocalizedArcs,
    arrows,
    brackets,
    labels,
  };
}

function makeRegularRingCoords(
  n: number,
  cx: number,
  cy: number,
  startAngle: number,
  radius: number
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < n; i++) {
    const ang = startAngle + (2 * Math.PI * i) / n;
    pts.push({
      x: Number((cx + radius * Math.cos(ang)).toFixed(2)),
      y: Number((cy + radius * Math.sin(ang)).toFixed(2)),
    });
  }
  return pts;
}

function makeChairCoords(cx: number, cy: number, bondLength: number): Array<{ x: number; y: number }> {
  const s = bondLength / 36;
  return [
    { x: Number((cx - 34 * s).toFixed(2)), y: Number((cy + 8 * s).toFixed(2)) },
    { x: Number((cx - 10 * s).toFixed(2)), y: Number((cy - 10 * s).toFixed(2)) },
    { x: Number((cx + 22 * s).toFixed(2)), y: Number((cy - 2 * s).toFixed(2)) },
    { x: Number((cx + 34 * s).toFixed(2)), y: Number((cy - 14 * s).toFixed(2)) },
    { x: Number((cx + 10 * s).toFixed(2)), y: Number((cy + 12 * s).toFixed(2)) },
    { x: Number((cx - 22 * s).toFixed(2)), y: Number((cy + 4 * s).toFixed(2)) },
  ];
}

/**
 * 12-direction smart obstacle-avoidance placement for attaching an independent ring
 * to an existing anchor atom. Evaluates every 30° direction starting from the outward
 * angle away from the anchor's neighbor centroid and selects the direction with maximum
 * minimum clearance to all non-anchor atoms (zero overlap, zero false fusion).
 */
function pickSmartAtomRingPlacement(
  doc: ChemDocument,
  anchor: ChemAtom,
  n: number,
  bondLength: number,
  isChair = false
): { pts: Array<{ x: number; y: number }>; chosenAngle: number } {
  const radius = bondLength / (2 * Math.sin(Math.PI / n));
  const nc = getNeighborCentroid(doc, [anchor.id]);
  const prefAngle = nc ? Math.atan2(anchor.y - nc.y, anchor.x - nc.x) : 0;
  const otherAtoms = doc.atoms.filter((a) => a.id !== anchor.id);

  let bestPts: Array<{ x: number; y: number }> = [];
  let bestAngle = prefAngle;
  let bestMinDist = -Infinity;
  let bestAlign = -Infinity;

  for (let k = 0; k < 12; k++) {
    const candAngle = prefAngle + (k * Math.PI) / 6;
    let pts: Array<{ x: number; y: number }>;
    if (isChair) {
      const s = bondLength / 36;
      const basePts = makeChairCoords(0, 0, bondLength);
      // Anchor vertex 0 at bondLength along candAngle
      const tx = anchor.x + bondLength * Math.cos(candAngle) - basePts[0].x;
      const ty = anchor.y + bondLength * Math.sin(candAngle) - basePts[0].y;
      pts = basePts.map((p) => ({
        x: Number((p.x + tx + (s * 0)).toFixed(2)),
        y: Number((p.y + ty).toFixed(2)),
      }));
    } else {
      const cx = anchor.x + (bondLength + radius) * Math.cos(candAngle);
      const cy = anchor.y + (bondLength + radius) * Math.sin(candAngle);
      const startAngle = candAngle + Math.PI;
      pts = makeRegularRingCoords(n, cx, cy, startAngle, radius);
    }

    let minDist = Infinity;
    for (const pt of pts) {
      for (const oa of otherAtoms) {
        const d = Math.hypot(pt.x - oa.x, pt.y - oa.y);
        if (d < minDist) minDist = d;
      }
      // Also ensure non-first vertices stay well clear of anchor itself
      const dAnchor = Math.hypot(pt.x - anchor.x, pt.y - anchor.y);
      if (dAnchor < bondLength * 0.75 && dAnchor < minDist) {
        minDist = dAnchor;
      }
    }
    if (otherAtoms.length === 0) {
      minDist = 1000;
    }

    const align = Math.cos(candAngle - prefAngle);
    if (
      minDist > bestMinDist + 1.5 ||
      (Math.abs(minDist - bestMinDist) <= 1.5 && align > bestAlign)
    ) {
      bestMinDist = minDist;
      bestAlign = align;
      bestPts = pts;
      bestAngle = candAngle;
    }
  }

  return { pts: bestPts, chosenAngle: bestAngle };
}

/**
 * Pure preview helper for rendering a translucent dashed ghost ring on hover
 * before the user clicks, matching attachRingTemplate geometry 1:1.
 */
export function previewRingTemplateCoords(
  doc: ChemDocument,
  template: RingTemplateKind,
  target: RingTarget,
  bondLength = DEFAULT_BOND_LENGTH
): RingPreviewGeometry | null {
  const n = getRingSize(template);
  const radius = bondLength / (2 * Math.sin(Math.PI / n));

  if (template === 'chair') {
    if (target.kind === 'atom') {
      const anchor = doc.atoms.find((a) => a.id === target.atomId);
      if (!anchor) return null;
      const { pts } = pickSmartAtomRingPlacement(doc, anchor, 6, bondLength, true);
      const edges = pts.map((u, i) => {
        const v = pts[(i + 1) % pts.length];
        return { x1: u.x, y1: u.y, x2: v.x, y2: v.y, type: 'single' as const };
      });
      return {
        points: pts,
        edges,
        anchorLink: { x1: anchor.x, y1: anchor.y, x2: pts[0].x, y2: pts[0].y },
      };
    }
    const cx = target.kind === 'canvas' ? target.x : 320;
    const cy = target.kind === 'canvas' ? target.y : 200;
    const pts = makeChairCoords(cx, cy, bondLength);
    const edges = pts.map((u, i) => {
      const v = pts[(i + 1) % pts.length];
      return { x1: u.x, y1: u.y, x2: v.x, y2: v.y, type: 'single' as const };
    });
    return { points: pts, edges };
  }

  if (template === 'naphthalene' && target.kind === 'canvas') {
    const startAngle = -Math.PI / 6;
    const ring1 = makeRegularRingCoords(6, target.x, target.y, startAngle, radius);
    const apothem = (bondLength / 2) / Math.tan(Math.PI / 6);
    const ring2Cx = target.x + apothem * 2;
    const ring2 = makeRegularRingCoords(6, ring2Cx, target.y, startAngle, radius);
    const edges: RingPreviewGeometry['edges'] = [];
    for (let i = 0; i < 6; i++) {
      const u = ring1[i];
      const v = ring1[(i + 1) % 6];
      edges.push({ x1: u.x, y1: u.y, x2: v.x, y2: v.y, type: i % 2 === 0 ? 'double' : 'single' });
    }
    for (let i = 0; i < 6; i++) {
      const u = ring2[i];
      const v = ring2[(i + 1) % 6];
      edges.push({ x1: u.x, y1: u.y, x2: v.x, y2: v.y, type: i % 2 === 1 ? 'double' : 'single' });
    }
    return { points: [...ring1, ...ring2], edges };
  }

  if (target.kind === 'bond') {
    const bond = doc.bonds.find((b) => b.id === target.bondId);
    if (!bond) return null;
    const a1 = doc.atoms.find((a) => a.id === bond.from);
    const a2 = doc.atoms.find((a) => a.id === bond.to);
    if (!a1 || !a2) return null;

    const dx = a2.x - a1.x;
    const dy = a2.y - a1.y;
    const edgeLen = Math.hypot(dx, dy) || bondLength;
    const mx = (a1.x + a2.x) / 2;
    const my = (a1.y + a2.y) / 2;
    let nx = -dy / edgeLen;
    let ny = dx / edgeLen;
    const neighborCentroid = getNeighborCentroid(doc, [a1.id, a2.id]);
    if (neighborCentroid) {
      const toExistingX = neighborCentroid.x - mx;
      const toExistingY = neighborCentroid.y - my;
      if (nx * toExistingX + ny * toExistingY > 0) {
        nx = -nx;
        ny = -ny;
      }
    }
    const apothem = (edgeLen / 2) / Math.tan(Math.PI / n);
    const cx = mx + nx * apothem;
    const cy = my + ny * apothem;
    const r = Math.hypot(a1.x - cx, a1.y - cy);
    const ang1 = Math.atan2(a1.y - cy, a1.x - cx);
    const ang2 = Math.atan2(a2.y - cy, a2.x - cx);
    let diff = ang2 - ang1;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    const step = diff > 0 ? -(2 * Math.PI) / n : (2 * Math.PI) / n;

    const pts: Array<{ x: number; y: number }> = [{ x: a1.x, y: a1.y }];
    for (let k = 1; k <= n - 2; k++) {
      const ang = ang1 + step * k;
      pts.push({
        x: Number((cx + r * Math.cos(ang)).toFixed(2)),
        y: Number((cy + r * Math.sin(ang)).toFixed(2)),
      });
    }
    pts.push({ x: a2.x, y: a2.y });

    const edges: RingPreviewGeometry['edges'] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const u = pts[i];
      const v = pts[i + 1];
      const isDouble =
        (template === 'benzene' || template === 'naphthalene') &&
        (bond.type === 'double' ? i === 1 || i === 3 : i === 0 || i === 2 || i === 4);
      edges.push({ x1: u.x, y1: u.y, x2: v.x, y2: v.y, type: isDouble ? 'double' : 'single' });
    }
    return { points: pts, edges };
  }

  if (target.kind === 'atom') {
    const anchor = doc.atoms.find((a) => a.id === target.atomId);
    if (!anchor) return null;
    const { pts } = pickSmartAtomRingPlacement(doc, anchor, n, bondLength, false);
    const edges: RingPreviewGeometry['edges'] = [];
    for (let i = 0; i < n; i++) {
      const u = pts[i];
      const v = pts[(i + 1) % n];
      const isDouble =
        ((template === 'benzene' || template === 'naphthalene') && i % 2 === 1) ||
        (template === 'cyclopentadiene' && (i === 1 || i === 3));
      edges.push({ x1: u.x, y1: u.y, x2: v.x, y2: v.y, type: isDouble ? 'double' : 'single' });
    }
    return {
      points: pts,
      edges,
      anchorLink: { x1: anchor.x, y1: anchor.y, x2: pts[0].x, y2: pts[0].y },
    };
  }

  // Blank canvas placement
  const startAngle = n === 6 ? -Math.PI / 6 : -Math.PI / 2;
  const pts = makeRegularRingCoords(n, target.x, target.y, startAngle, radius);
  const edges: RingPreviewGeometry['edges'] = [];
  for (let i = 0; i < n; i++) {
    const u = pts[i];
    const v = pts[(i + 1) % n];
    const isDouble =
      (template === 'benzene' && i % 2 === 0) ||
      (template === 'cyclopentadiene' && (i === 0 || i === 2));
    edges.push({ x1: u.x, y1: u.y, x2: v.x, y2: v.y, type: isDouble ? 'double' : 'single' });
  }
  return { points: pts, edges };
}

export function attachRingTemplate(
  doc: ChemDocument,
  template: RingTemplateKind,
  target: RingTarget,
  bondLength = DEFAULT_BOND_LENGTH
): ChemDocument {
  const atoms = doc.atoms.map((a) => ({ ...a }));
  const bonds = doc.bonds.map((b) => ({ ...b }));

  if (template === 'chair') {
    if (target.kind === 'atom') {
      const anchor = atoms.find((a) => a.id === target.atomId);
      if (!anchor) return doc;
      // NEVER reuse existing atoms when attaching to an atom
      const { pts } = pickSmartAtomRingPlacement(doc, anchor, 6, bondLength, true);
      const ringAtoms: ChemAtom[] = pts.map((pt) => {
        const na: ChemAtom = { id: nextChemId('a'), element: 'C', x: pt.x, y: pt.y };
        atoms.push(na);
        return na;
      });
      bonds.push({ id: nextChemId('b'), from: anchor.id, to: ringAtoms[0].id, type: 'single' });
      for (let i = 0; i < ringAtoms.length; i++) {
        const a1 = ringAtoms[i];
        const a2 = ringAtoms[(i + 1) % ringAtoms.length];
        bonds.push({ id: nextChemId('b'), from: a1.id, to: a2.id, type: 'single' });
      }
      return sanitizeChemDocument({ ...doc, atoms, bonds });
    }
    const cx = target.kind === 'canvas' ? target.x : 320;
    const cy = target.kind === 'canvas' ? target.y : 200;
    const chairPts = makeChairCoords(cx, cy, bondLength);
    const ringAtoms: ChemAtom[] = chairPts.map((pt) => {
      const na: ChemAtom = { id: nextChemId('a'), element: 'C', x: pt.x, y: pt.y };
      atoms.push(na);
      return na;
    });
    for (let i = 0; i < ringAtoms.length; i++) {
      const a1 = ringAtoms[i];
      const a2 = ringAtoms[(i + 1) % ringAtoms.length];
      bonds.push({ id: nextChemId('b'), from: a1.id, to: a2.id, type: 'single' });
    }
    return sanitizeChemDocument({ ...doc, atoms, bonds });
  }

  if (template === 'naphthalene' && target.kind === 'canvas') {
    const base = attachRingTemplate(doc, 'benzene', target, bondLength);
    // Fuse second benzene onto the rightmost edge of the newly placed first ring
    const newRingBonds = base.bonds.slice(doc.bonds.length);
    let rightmostBond = newRingBonds[0] ?? base.bonds[0];
    let bestMidX = -Infinity;
    for (const b of newRingBonds) {
      const a1 = base.atoms.find((a) => a.id === b.from);
      const a2 = base.atoms.find((a) => a.id === b.to);
      if (!a1 || !a2) continue;
      const mx = (a1.x + a2.x) / 2;
      if (mx > bestMidX) {
        bestMidX = mx;
        rightmostBond = b;
      }
    }
    if (rightmostBond) {
      return attachRingTemplate(base, 'benzene', { kind: 'bond', bondId: rightmostBond.id }, bondLength);
    }
    return base;
  }

  const n = getRingSize(template);
  const radius = bondLength / (2 * Math.sin(Math.PI / n));

  if (target.kind === 'bond') {
    const bond = bonds.find((b) => b.id === target.bondId);
    if (!bond) return doc;
    const a1 = atoms.find((a) => a.id === bond.from);
    const a2 = atoms.find((a) => a.id === bond.to);
    if (!a1 || !a2) return doc;

    const dx = a2.x - a1.x;
    const dy = a2.y - a1.y;
    const edgeLen = Math.hypot(dx, dy) || bondLength;
    const mx = (a1.x + a2.x) / 2;
    const my = (a1.y + a2.y) / 2;
    // Outward normal unit vector
    let nx = -dy / edgeLen;
    let ny = dx / edgeLen;
    const neighborCentroid = getNeighborCentroid(doc, [a1.id, a2.id]);
    if (neighborCentroid) {
      const toExistingX = neighborCentroid.x - mx;
      const toExistingY = neighborCentroid.y - my;
      if (nx * toExistingX + ny * toExistingY > 0) {
        nx = -nx;
        ny = -ny;
      }
    }

    const apothem = (edgeLen / 2) / Math.tan(Math.PI / n);
    const cx = mx + nx * apothem;
    const cy = my + ny * apothem;
    const r = Math.hypot(a1.x - cx, a1.y - cy);
    const ang1 = Math.atan2(a1.y - cy, a1.x - cx);
    const ang2 = Math.atan2(a2.y - cy, a2.x - cx);

    // Determine angular direction from a1 -> a2 around (cx, cy) so remaining n-2 vertices sweep the outer arc
    let diff = ang2 - ang1;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    const step = diff > 0 ? -(2 * Math.PI) / n : (2 * Math.PI) / n;

    const ringNodes: ChemAtom[] = [a1];
    for (let k = 1; k <= n - 2; k++) {
      const ang = ang1 + step * k;
      const px = Number((cx + r * Math.cos(ang)).toFixed(2));
      const py = Number((cy + r * Math.sin(ang)).toFixed(2));
      // Strict < 4px overlap tolerance for bond-fused rings only, avoiding accidental grab of unrelated rings
      const reused = findOrReuseAtom(atoms, px, py, 3.9);
      if (reused) {
        ringNodes.push(reused);
      } else {
        const na: ChemAtom = { id: nextChemId('a'), element: 'C', x: px, y: py };
        atoms.push(na);
        ringNodes.push(na);
      }
    }
    ringNodes.push(a2);

    const sharedIsDouble = bond.type === 'double';
    for (let i = 0; i < ringNodes.length - 1; i++) {
      const u = ringNodes[i];
      const v = ringNodes[i + 1];
      if (hasBondBetween(bonds, u.id, v.id)) continue;
      let bType: ChemBondType = 'single';
      if (template === 'benzene' || template === 'naphthalene') {
        if (sharedIsDouble) {
          if (i === 1 || i === 3) bType = 'double';
        } else {
          if (i === 0 || i === 2 || i === 4) {
            const uHasDouble = bonds.some(
              (eb) => (eb.from === u.id || eb.to === u.id) && eb.type === 'double'
            );
            const vHasDouble = bonds.some(
              (eb) => (eb.from === v.id || eb.to === v.id) && eb.type === 'double'
            );
            if (!uHasDouble && !vHasDouble) bType = 'double';
          }
        }
      } else if (template === 'cyclopentadiene') {
        if (!sharedIsDouble && (i === 1 || i === 3)) bType = 'double';
      }
      bonds.push({ id: nextChemId('b'), from: u.id, to: v.id, type: bType });
    }
    return sanitizeChemDocument({ ...doc, atoms, bonds });
  }

  if (target.kind === 'atom') {
    const anchor = atoms.find((a) => a.id === target.atomId);
    if (!anchor) return doc;
    // 12-direction smart obstacle avoidance; NEVER call findOrReuseAtom so new ring vertices are 100% independent
    const { pts } = pickSmartAtomRingPlacement(doc, anchor, n, bondLength, false);
    const ringNodes: ChemAtom[] = pts.map((pt) => {
      const na: ChemAtom = { id: nextChemId('a'), element: 'C', x: pt.x, y: pt.y };
      atoms.push(na);
      return na;
    });
    // Exactly ONE single bond linking the anchor carbon to vertex 0 of the new independent ring
    bonds.push({ id: nextChemId('b'), from: anchor.id, to: ringNodes[0].id, type: 'single' });
    for (let i = 0; i < n; i++) {
      const u = ringNodes[i];
      const v = ringNodes[(i + 1) % n];
      let bType: ChemBondType = 'single';
      if ((template === 'benzene' || template === 'naphthalene') && i % 2 === 1) bType = 'double';
      if (template === 'cyclopentadiene' && (i === 1 || i === 3)) bType = 'double';
      bonds.push({ id: nextChemId('b'), from: u.id, to: v.id, type: bType });
    }
    return sanitizeChemDocument({ ...doc, atoms, bonds });
  }

  // Blank canvas placement (always independent fresh atoms)
  const startAngle = n === 6 ? -Math.PI / 6 : -Math.PI / 2;
  const pts = makeRegularRingCoords(n, target.x, target.y, startAngle, radius);
  const ringNodes: ChemAtom[] = pts.map((pt) => {
    const na: ChemAtom = { id: nextChemId('a'), element: 'C', x: pt.x, y: pt.y };
    atoms.push(na);
    return na;
  });
  for (let i = 0; i < n; i++) {
    const u = ringNodes[i];
    const v = ringNodes[(i + 1) % n];
    let bType: ChemBondType = 'single';
    if (template === 'benzene' && i % 2 === 0) bType = 'double';
    if (template === 'cyclopentadiene' && (i === 0 || i === 2)) bType = 'double';
    bonds.push({ id: nextChemId('b'), from: u.id, to: v.id, type: bType });
  }
  return sanitizeChemDocument({ ...doc, atoms, bonds });
}

// ============================================================================
// 2D Structure Clean Up (15° / 30° Snapping + Normalized Bond Length)
// ============================================================================

export function cleanUpStructure(doc: ChemDocument, bondLength = DEFAULT_BOND_LENGTH): ChemDocument {
  if (doc.atoms.length <= 1) return doc;
  const atoms = doc.atoms.map((a) => ({ ...a }));
  const atomMap = new Map(atoms.map((a) => [a.id, a]));

  // Build adjacency
  const adj = new Map<string, string[]>();
  for (const a of atoms) adj.set(a.id, []);
  for (const b of doc.bonds) {
    adj.get(b.from)?.push(b.to);
    adj.get(b.to)?.push(b.from);
  }

  // Identify ring atoms via edge-removal reachability
  const ringAtomSet = new Set<string>();
  for (const b of doc.bonds) {
    // BFS from b.from to b.to without edge b
    const visited = new Set<string>([b.from]);
    const queue = [b.from];
    let reachable = false;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === b.to) {
        reachable = true;
        break;
      }
      for (const nb of adj.get(cur) ?? []) {
        if ((cur === b.from && nb === b.to) || (cur === b.to && nb === b.from)) continue;
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    if (reachable) {
      ringAtomSet.add(b.from);
      ringAtomSet.add(b.to);
    }
  }

  // Spring relaxation on all bonds toward target bondLength, with stronger stability on rings
  for (let iter = 0; iter < 40; iter++) {
    for (const b of doc.bonds) {
      const a1 = atomMap.get(b.from);
      const a2 = atomMap.get(b.to);
      if (!a1 || !a2) continue;
      const dx = a2.x - a1.x;
      const dy = a2.y - a1.y;
      const d = Math.hypot(dx, dy) || 1;
      const delta = (d - bondLength) / d;
      const k = 0.28;
      a1.x += dx * delta * k;
      a1.y += dy * delta * k;
      a2.x -= dx * delta * k;
      a2.y -= dy * delta * k;
    }
    // Gentle non-bonded repulsion to avoid overlapping atoms
    for (let i = 0; i < atoms.length; i++) {
      for (let j = i + 1; j < atoms.length; j++) {
        const a1 = atoms[i];
        const a2 = atoms[j];
        if ((adj.get(a1.id) ?? []).includes(a2.id)) continue;
        const dx = a2.x - a1.x;
        const dy = a2.y - a1.y;
        const d = Math.hypot(dx, dy) || 0.1;
        const minDist = bondLength * 0.92;
        if (d < minDist) {
          const push = ((minDist - d) / d) * 0.25;
          a1.x -= dx * push;
          a1.y -= dy * push;
          a2.x += dx * push;
          a2.y += dy * push;
        }
      }
    }
  }

  // Snap non-ring terminal/chain bonds to exact 15°/30° multiples with exact bondLength
  const visited = new Set<string>();
  const snapRad = Math.PI / 12; // 15°
  for (const start of atoms) {
    if (visited.has(start.id)) continue;
    const queue = [start.id];
    visited.add(start.id);
    while (queue.length > 0) {
      const uId = queue.shift()!;
      const u = atomMap.get(uId)!;
      for (const vId of adj.get(uId) ?? []) {
        if (visited.has(vId)) continue;
        visited.add(vId);
        queue.push(vId);
        if (!ringAtomSet.has(vId)) {
          const v = atomMap.get(vId)!;
          const ang = Math.atan2(v.y - u.y, v.x - u.x);
          const snapped = Math.round(ang / snapRad) * snapRad;
          v.x = u.x + bondLength * Math.cos(snapped);
          v.y = u.y + bondLength * Math.sin(snapped);
        }
      }
    }
  }

  // Re-center around current document bounding center
  const oldCx = doc.atoms.reduce((s, a) => s + a.x, 0) / doc.atoms.length;
  const oldCy = doc.atoms.reduce((s, a) => s + a.y, 0) / doc.atoms.length;
  const newCx = atoms.reduce((s, a) => s + a.x, 0) / atoms.length;
  const newCy = atoms.reduce((s, a) => s + a.y, 0) / atoms.length;
  for (const a of atoms) {
    a.x = Number((a.x + (oldCx - newCx)).toFixed(2));
    a.y = Number((a.y + (oldCy - newCy)).toFixed(2));
  }

  return { ...doc, atoms };
}

// ============================================================================
// SMILES Parser (with Aromatic Kekulization & Ring-Aware 2D Layout)
// ============================================================================

interface RawSmilesAtom {
  idx: number;
  element: string;
  aromatic: boolean;
  charge: number;
  explicitH?: number;
}

interface RawSmilesBond {
  u: number;
  v: number;
  order: 1 | 2 | 3;
  aromatic: boolean;
}

export function createImidazoleDelocalizedDoc(options?: {
  bondLength?: number;
  centerX?: number;
  centerY?: number;
  style?: ChemStylePreset;
  arcStyle?: 'dashed-arc' | 'solid-arc';
  color?: string;
}): ChemDocument {
  const bondLength = options?.bondLength ?? DEFAULT_BOND_LENGTH;
  const cx = options?.centerX ?? 320;
  const cy = options?.centerY ?? 195;
  const r = bondLength / (2 * Math.sin(Math.PI / 5));
  const fragmentId = nextChemId('frag');
  // Regular pentagon with C2 at top (-90°), N3 upper-right (-18°), C4 lower-right (54°), C5 lower-left (126°), N1 upper-left (198°)
  const angles = [
    (198 * Math.PI) / 180, // N1 (H)
    (-90 * Math.PI) / 180, // C2
    (-18 * Math.PI) / 180, // N3
    (54 * Math.PI) / 180, // C4
    (126 * Math.PI) / 180, // C5
  ];
  const pts = angles.map((ang) => ({
    x: Number((cx + r * Math.cos(ang)).toFixed(2)),
    y: Number((cy + r * Math.sin(ang)).toFixed(2)),
  }));
  const n1Id = nextChemId('a');
  const c2Id = nextChemId('a');
  const n3Id = nextChemId('a');
  const c4Id = nextChemId('a');
  const c5Id = nextChemId('a');
  const colOpt = options?.color ? { color: options.color } : {};

  const atoms: ChemAtom[] = [
    { id: n1Id, element: 'N', x: pts[0].x, y: pts[0].y, explicitHydrogens: 1, fragmentId, ...colOpt },
    { id: c2Id, element: 'C', x: pts[1].x, y: pts[1].y, fragmentId, ...colOpt },
    { id: n3Id, element: 'N', x: pts[2].x, y: pts[2].y, explicitHydrogens: 0, fragmentId, ...colOpt },
    { id: c4Id, element: 'C', x: pts[3].x, y: pts[3].y, fragmentId, ...colOpt },
    { id: c5Id, element: 'C', x: pts[4].x, y: pts[4].y, fragmentId, ...colOpt },
  ];

  const bonds: ChemBond[] = [
    { id: nextChemId('b'), from: n1Id, to: c2Id, type: 'delocalized', fragmentId, ...colOpt },
    { id: nextChemId('b'), from: c2Id, to: n3Id, type: 'delocalized', fragmentId, ...colOpt },
    { id: nextChemId('b'), from: n3Id, to: c4Id, type: 'single', fragmentId, ...colOpt },
    { id: nextChemId('b'), from: c4Id, to: c5Id, type: 'double', fragmentId, ...colOpt },
    { id: nextChemId('b'), from: c5Id, to: n1Id, type: 'single', fragmentId, ...colOpt },
  ];

  const delocalizedArcs: ChemDelocalizedArc[] = [
    {
      id: nextChemId('arc'),
      atomIds: [n1Id, c2Id, n3Id],
      radiusRatio: 0.66,
      style: options?.arcStyle ?? 'dashed-arc',
      fragmentId,
      ...colOpt,
    },
  ];

  return {
    id: nextChemId('doc'),
    name: 'Imidazole (1H-Imidazole)',
    style: options?.style ?? 'acs-1996',
    atoms,
    bonds,
    arrows: [],
    brackets: [],
    labels: [],
    delocalizedArcs,
  };
}

export function createCarboxylateDelocalizedDoc(options?: {
  bondLength?: number;
  centerX?: number;
  centerY?: number;
  style?: ChemStylePreset;
  arcStyle?: 'dashed-arc' | 'solid-arc';
  color?: string;
}): ChemDocument {
  const bondLength = options?.bondLength ?? DEFAULT_BOND_LENGTH;
  const cx = options?.centerX ?? 320;
  const cy = options?.centerY ?? 195;
  const fragmentId = nextChemId('frag');
  const colOpt = options?.color ? { color: options.color } : {};

  const cMeId = nextChemId('a');
  const cCarbId = nextChemId('a');
  const o1Id = nextChemId('a');
  const o2Id = nextChemId('a');

  const atoms: ChemAtom[] = [
    { id: cMeId, element: 'C', x: Number((cx - bondLength).toFixed(2)), y: Number(cy.toFixed(2)), fragmentId, ...colOpt },
    { id: cCarbId, element: 'C', x: Number(cx.toFixed(2)), y: Number(cy.toFixed(2)), fragmentId, ...colOpt },
    {
      id: o1Id,
      element: 'O',
      x: Number((cx + bondLength * Math.cos(-Math.PI / 3)).toFixed(2)),
      y: Number((cy + bondLength * Math.sin(-Math.PI / 3)).toFixed(2)),
      explicitHydrogens: 0,
      fragmentId,
      ...colOpt,
    },
    {
      id: o2Id,
      element: 'O',
      x: Number((cx + bondLength * Math.cos(Math.PI / 3)).toFixed(2)),
      y: Number((cy + bondLength * Math.sin(Math.PI / 3)).toFixed(2)),
      charge: -1,
      explicitHydrogens: 0,
      fragmentId,
      ...colOpt,
    },
  ];

  const bonds: ChemBond[] = [
    { id: nextChemId('b'), from: cMeId, to: cCarbId, type: 'single', fragmentId, ...colOpt },
    { id: nextChemId('b'), from: cCarbId, to: o1Id, type: 'delocalized', fragmentId, ...colOpt },
    { id: nextChemId('b'), from: cCarbId, to: o2Id, type: 'delocalized', fragmentId, ...colOpt },
  ];

  const delocalizedArcs: ChemDelocalizedArc[] = [
    {
      id: nextChemId('arc'),
      atomIds: [o1Id, cCarbId, o2Id],
      radiusRatio: 0.62,
      style: options?.arcStyle ?? 'dashed-arc',
      fragmentId,
      ...colOpt,
    },
  ];

  return {
    id: nextChemId('doc'),
    name: 'Carboxylate (Acetate)',
    style: options?.style ?? 'acs-1996',
    atoms,
    bonds,
    arrows: [],
    brackets: [],
    labels: [],
    delocalizedArcs,
  };
}

export function appendChemDocument(
  baseDoc: ChemDocument,
  incomingDoc: ChemDocument,
  options?: { tintColor?: string; gapPx?: number }
): ChemDocument {
  const fragmentId = nextChemId('frag');
  const tint = options?.tintColor;
  const gapPx = options?.gapPx ?? 48;

  if (baseDoc.atoms.length === 0) {
    const idMap = new Map<string, string>();
    const atoms = incomingDoc.atoms.map((a) => {
      const nid = nextChemId('a');
      idMap.set(a.id, nid);
      return { ...a, id: nid, fragmentId, ...(tint ? { color: tint } : {}) };
    });
    const bonds = incomingDoc.bonds.map((b) => ({
      ...b,
      id: nextChemId('b'),
      from: idMap.get(b.from) ?? b.from,
      to: idMap.get(b.to) ?? b.to,
      fragmentId,
      ...(tint ? { color: tint } : {}),
    }));
    const arcs = (incomingDoc.delocalizedArcs ?? []).map((arc) => ({
      ...arc,
      id: nextChemId('arc'),
      atomIds: arc.atomIds.map((aid) => idMap.get(aid) ?? aid),
      fragmentId,
      ...(tint ? { color: tint } : {}),
    }));
    return {
      ...baseDoc,
      name: incomingDoc.name,
      atoms,
      bonds,
      delocalizedArcs: arcs,
    };
  }

  let baseMaxX = -Infinity;
  let baseMinY = Infinity;
  let baseMaxY = -Infinity;
  for (const a of baseDoc.atoms) {
    baseMaxX = Math.max(baseMaxX, a.x);
    baseMinY = Math.min(baseMinY, a.y);
    baseMaxY = Math.max(baseMaxY, a.y);
  }
  const baseMidY = (baseMinY + baseMaxY) / 2;

  let incMinX = Infinity;
  let incMaxX = -Infinity;
  let incMinY = Infinity;
  let incMaxY = -Infinity;
  for (const a of incomingDoc.atoms) {
    incMinX = Math.min(incMinX, a.x);
    incMaxX = Math.max(incMaxX, a.x);
    incMinY = Math.min(incMinY, a.y);
    incMaxY = Math.max(incMaxY, a.y);
  }
  if (!Number.isFinite(incMinX)) return baseDoc;
  const incMidY = (incMinY + incMaxY) / 2;
  const incWidth = Math.max(40, incMaxX - incMinX);

  // Place cleanly to the right; if canvas right edge (610) would be exceeded, wrap slightly below/left
  let shiftX = baseMaxX + gapPx - incMinX;
  let shiftY = baseMidY - incMidY;
  if (baseMaxX + gapPx + incWidth > 615) {
    let baseMinX = Infinity;
    for (const a of baseDoc.atoms) baseMinX = Math.min(baseMinX, a.x);
    shiftX = Math.max(40, baseMinX) - incMinX;
    shiftY = baseMaxY + 46 - incMinY;
  }

  const idMap = new Map<string, string>();
  const appendedAtoms: ChemAtom[] = incomingDoc.atoms.map((a) => {
    const nid = nextChemId('a');
    idMap.set(a.id, nid);
    return {
      ...a,
      id: nid,
      x: Number((a.x + shiftX).toFixed(2)),
      y: Number((a.y + shiftY).toFixed(2)),
      fragmentId,
      ...(tint ? { color: tint } : {}),
    };
  });

  const appendedBonds: ChemBond[] = incomingDoc.bonds.map((b) => ({
    ...b,
    id: nextChemId('b'),
    from: idMap.get(b.from) ?? b.from,
    to: idMap.get(b.to) ?? b.to,
    fragmentId,
    ...(tint ? { color: tint } : {}),
  }));

  const appendedArcs: ChemDelocalizedArc[] = (incomingDoc.delocalizedArcs ?? []).map((arc) => ({
    ...arc,
    id: nextChemId('arc'),
    atomIds: arc.atomIds.map((aid) => idMap.get(aid) ?? aid),
    fragmentId,
    ...(tint ? { color: tint } : {}),
  }));

  return {
    ...baseDoc,
    name: `${baseDoc.name} + ${incomingDoc.name}`,
    atoms: [...baseDoc.atoms, ...appendedAtoms],
    bonds: [...baseDoc.bonds, ...appendedBonds],
    delocalizedArcs: [...(baseDoc.delocalizedArcs ?? []), ...appendedArcs],
  };
}

export function parseSmilesToChemDoc(
  smilesInput: string,
  options?: {
    name?: string;
    bondLength?: number;
    centerX?: number;
    centerY?: number;
    style?: ChemStylePreset;
    arcStyle?: 'dashed-arc' | 'solid-arc';
  }
): ChemDocument {
  const bondLength = options?.bondLength ?? DEFAULT_BOND_LENGTH;
  const centerX = options?.centerX ?? 320;
  const centerY = options?.centerY ?? 195;
  const trimmed = smilesInput.trim();
  const presetKey = trimmed.toLowerCase();

  if (presetKey === 'imidazole' || trimmed === 'c1c[nH]cn1' || trimmed === 'C1=CNC=N1') {
    return createImidazoleDelocalizedDoc({
      bondLength,
      centerX,
      centerY,
      style: options?.style,
      arcStyle: options?.arcStyle,
    });
  }
  if (presetKey === 'carboxylate' || trimmed === 'CC(=O)[O-]') {
    return createCarboxylateDelocalizedDoc({
      bondLength,
      centerX,
      centerY,
      style: options?.style,
      arcStyle: options?.arcStyle,
    });
  }

  const preset = NAMED_STRUCTURE_PRESETS[presetKey];
  const smiles = preset ? preset.smiles : trimmed;
  const docName = options?.name ?? preset?.label ?? trimmed;

  const rawAtoms: RawSmilesAtom[] = [];
  const rawBonds: RawSmilesBond[] = [];

  const stack: number[] = [];
  const ringOpenings = new Map<number, { atomIdx: number; pendingOrder: 1 | 2 | 3 | null; pendingAromatic: boolean }>();

  let currentAtom: number | null = null;
  let pendingOrder: 1 | 2 | 3 | null = null;
  let pendingAromatic = false;

  let i = 0;
  while (i < smiles.length) {
    const ch = smiles[i];
    if (ch === ' ' || ch === '\t') {
      i++;
      continue;
    }
    if (ch === '(') {
      if (currentAtom !== null) stack.push(currentAtom);
      i++;
      continue;
    }
    if (ch === ')') {
      currentAtom = stack.length > 0 ? stack.pop()! : null;
      pendingOrder = null;
      pendingAromatic = false;
      i++;
      continue;
    }
    if (ch === '.') {
      currentAtom = null;
      pendingOrder = null;
      pendingAromatic = false;
      i++;
      continue;
    }
    if (ch === '-') {
      pendingOrder = 1;
      i++;
      continue;
    }
    if (ch === '=') {
      pendingOrder = 2;
      i++;
      continue;
    }
    if (ch === '#') {
      pendingOrder = 3;
      i++;
      continue;
    }
    if (ch === ':') {
      pendingOrder = 1;
      pendingAromatic = true;
      i++;
      continue;
    }
    if (ch === '/' || ch === '\\') {
      pendingOrder = 1;
      i++;
      continue;
    }

    // Ring closure digits (1-9 or %NN)
    if ((ch >= '0' && ch <= '9') || ch === '%') {
      let ringNum = 0;
      if (ch === '%') {
        ringNum = parseInt(smiles.slice(i + 1, i + 3), 10);
        i += 3;
      } else {
        ringNum = parseInt(ch, 10);
        i += 1;
      }
      if (currentAtom !== null) {
        const existing = ringOpenings.get(ringNum);
        if (existing) {
          const u = existing.atomIdx;
          const v = currentAtom;
          const bothAromatic = rawAtoms[u].aromatic && rawAtoms[v].aromatic;
          const order = pendingOrder ?? existing.pendingOrder ?? 1;
          const isArom =
            pendingAromatic ||
            existing.pendingAromatic ||
            (bothAromatic && pendingOrder === null && existing.pendingOrder === null);
          rawBonds.push({ u, v, order, aromatic: isArom });
          ringOpenings.delete(ringNum);
        } else {
          ringOpenings.set(ringNum, {
            atomIdx: currentAtom,
            pendingOrder,
            pendingAromatic,
          });
        }
        pendingOrder = null;
        pendingAromatic = false;
      }
      continue;
    }

    // Bracket atom e.g. [Fe+3], [nH], [Al], [O-]
    let atomObj: RawSmilesAtom | null = null;
    if (ch === '[') {
      const closeIdx = smiles.indexOf(']', i);
      const inside = closeIdx > i ? smiles.slice(i + 1, closeIdx) : smiles.slice(i + 1);
      i = closeIdx > i ? closeIdx + 1 : smiles.length;

      // Strip leading isotope digits
      const stripped = inside.replace(/^\d+/, '');
      const elMatch = stripped.match(/^([A-Z][a-z]?|[bcnops])/);
      const rawSym = elMatch ? elMatch[1] : 'C';
      const isArom = rawSym === rawSym.toLowerCase() && rawSym.length === 1;
      const element = isArom ? rawSym.toUpperCase() : rawSym;
      const rest = stripped.slice(rawSym.length).replace(/@+/g, '');

      let explicitH = 0;
      const hMatch = rest.match(/H(\d*)/);
      if (hMatch) {
        explicitH = hMatch[1] ? parseInt(hMatch[1], 10) : 1;
      }

      let charge = 0;
      const chgMatch = rest.match(/([+-])(\d*|\+*|-*)/);
      if (chgMatch) {
        const sign = chgMatch[1] === '+' ? 1 : -1;
        const magStr = chgMatch[2];
        if (!magStr) charge = sign;
        else if (/^\d+$/.test(magStr)) charge = sign * parseInt(magStr, 10);
        else charge = sign * (1 + magStr.length);
      }

      atomObj = {
        idx: rawAtoms.length,
        element,
        aromatic: isArom,
        charge,
        explicitH,
      };
    } else {
      // Unbracketed organic subset or aromatic lowercase
      const twoChar = smiles.slice(i, i + 2);
      if (twoChar === 'Cl' || twoChar === 'Br' || twoChar === 'Si' || twoChar === 'Fe' || twoChar === 'Mn' || twoChar === 'Co' || twoChar === 'Al') {
        atomObj = { idx: rawAtoms.length, element: twoChar, aromatic: false, charge: 0 };
        i += 2;
      } else if ('bcnops'.includes(ch)) {
        atomObj = { idx: rawAtoms.length, element: ch.toUpperCase(), aromatic: true, charge: 0 };
        i += 1;
      } else if ('BCNOPSFIH'.includes(ch)) {
        atomObj = { idx: rawAtoms.length, element: ch, aromatic: false, charge: 0 };
        i += 1;
      } else {
        i += 1;
        continue;
      }
    }

    rawAtoms.push(atomObj);
    if (currentAtom !== null) {
      const prev = rawAtoms[currentAtom];
      const bothAromatic = prev.aromatic && atomObj.aromatic;
      const order = pendingOrder ?? 1;
      const isArom = pendingAromatic || (bothAromatic && pendingOrder === null);
      rawBonds.push({ u: currentAtom, v: atomObj.idx, order, aromatic: isArom });
    }
    currentAtom = atomObj.idx;
    pendingOrder = null;
    pendingAromatic = false;
  }

  // Kekulize aromatic bonds via exact matching on aromatic atoms that require a pi bond
  const aromaticBondIndices = rawBonds
    .map((b, idx) => (b.aromatic ? idx : -1))
    .filter((idx) => idx >= 0);

  if (aromaticBondIndices.length > 0) {
    // Determine which aromatic atoms can accept a double bond (e.g., [nH], o, s already have lone pair in pi system)
    const canDouble = new Set<number>();
    for (const a of rawAtoms) {
      if (!a.aromatic) continue;
      if (a.element === 'O' || a.element === 'S') continue;
      if (a.element === 'N' && (a.explicitH ?? 0) > 0) continue;
      // Also check if already has an exocyclic double bond (e.g. pyridone carbonyl)
      const hasExoDouble = rawBonds.some(
        (b) => !b.aromatic && b.order === 2 && (b.u === a.idx || b.v === a.idx)
      );
      if (hasExoDouble) continue;
      canDouble.add(a.idx);
    }

    const candidateEdges = aromaticBondIndices.filter(
      (bi) => canDouble.has(rawBonds[bi].u) && canDouble.has(rawBonds[bi].v)
    );
    const matchedAtoms = new Set<number>();
    const chosenEdges = new Set<number>();

    const backtrack = (edgePos: number, best: Set<number>): void => {
      if (chosenEdges.size > best.size) {
        best.clear();
        for (const e of chosenEdges) best.add(e);
      }
      if (edgePos >= candidateEdges.length) return;
      if (chosenEdges.size + (candidateEdges.length - edgePos) <= best.size) return;

      const bi = candidateEdges[edgePos];
      const bond = rawBonds[bi];
      if (!matchedAtoms.has(bond.u) && !matchedAtoms.has(bond.v)) {
        matchedAtoms.add(bond.u);
        matchedAtoms.add(bond.v);
        chosenEdges.add(bi);
        backtrack(edgePos + 1, best);
        chosenEdges.delete(bi);
        matchedAtoms.delete(bond.u);
        matchedAtoms.delete(bond.v);
      }
      backtrack(edgePos + 1, best);
    };

    const bestMatch = new Set<number>();
    backtrack(0, bestMatch);
    for (const bi of bestMatch) {
      rawBonds[bi].order = 2;
    }
  }

  // Generate clean ring-aware 2D coordinates
  const coords = layoutMolecularGraph2D(rawAtoms, rawBonds, bondLength, centerX, centerY);

  const atoms: ChemAtom[] = rawAtoms.map((a, idx) => ({
    id: nextChemId('a'),
    element: a.element,
    x: Number((coords[idx]?.x ?? centerX).toFixed(2)),
    y: Number((coords[idx]?.y ?? centerY).toFixed(2)),
    ...(a.charge !== 0 ? { charge: a.charge } : {}),
    ...(typeof a.explicitH === 'number' && !getElementData(a.element).organicSubset
      ? { explicitHydrogens: a.explicitH }
      : typeof a.explicitH === 'number' && a.aromatic && a.element === 'N' && a.explicitH > 0
      ? { explicitHydrogens: a.explicitH }
      : {}),
  }));

  const bonds: ChemBond[] = rawBonds.map((b) => ({
    id: nextChemId('b'),
    from: atoms[b.u].id,
    to: atoms[b.v].id,
    type: b.order === 3 ? 'triple' : b.order === 2 ? 'double' : 'single',
  }));

  return {
    id: nextChemId('doc'),
    name: docName,
    style: options?.style ?? 'acs-1996',
    atoms,
    bonds,
    arrows: [],
    brackets: [],
    labels: [],
  };
}

function findSmallRings(nAtoms: number, adj: number[][]): number[][] {
  const rings: number[][] = [];
  const seenKeys = new Set<string>();

  for (let u = 0; u < nAtoms; u++) {
    for (const v of adj[u]) {
      if (v <= u) continue;
      // Shortest path between u and v excluding edge (u, v)
      const parent = new Array<number>(nAtoms).fill(-1);
      const dist = new Array<number>(nAtoms).fill(-1);
      dist[u] = 0;
      const queue = [u];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (dist[cur] >= 7) continue;
        if (cur === v) break;
        for (const nb of adj[cur]) {
          if ((cur === u && nb === v) || (cur === v && nb === u)) continue;
          if (dist[nb] === -1) {
            dist[nb] = dist[cur] + 1;
            parent[nb] = cur;
            queue.push(nb);
          }
        }
      }
      if (dist[v] !== -1 && dist[v] + 1 >= 3 && dist[v] + 1 <= 8) {
        const cycle: number[] = [];
        let cur = v;
        while (cur !== -1) {
          cycle.push(cur);
          cur = parent[cur];
        }
        const key = [...cycle].sort((a, b) => a - b).join(',');
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          rings.push(cycle);
        }
      }
    }
  }
  // Prefer smallest fundamental rings first (size 5/6 before fused outer envelopes)
  rings.sort((a, b) => a.length - b.length);
  return rings;
}

function layoutMolecularGraph2D(
  atoms: RawSmilesAtom[],
  bonds: RawSmilesBond[],
  bondLength: number,
  centerX: number,
  centerY: number
): Array<{ x: number; y: number }> {
  const n = atoms.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: centerX, y: centerY }];

  const adj: number[][] = Array.from({ length: n }, () => []);
  const bondOrderMap = new Map<string, number>();
  for (const b of bonds) {
    adj[b.u].push(b.v);
    adj[b.v].push(b.u);
    bondOrderMap.set(`${Math.min(b.u, b.v)}-${Math.max(b.u, b.v)}`, b.order);
  }

  const pos: Array<{ x: number; y: number } | null> = new Array(n).fill(null);
  const rings = findSmallRings(n, adj);

  // Place rings (fused rings first via shared-edge reflection)
  const placedRings = new Set<number>();
  const placePolygon = (ring: number[], cx: number, cy: number, startAngle: number) => {
    const r = bondLength / (2 * Math.sin(Math.PI / ring.length));
    for (let k = 0; k < ring.length; k++) {
      const ang = startAngle + (2 * Math.PI * k) / ring.length;
      pos[ring[k]] = { x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) };
    }
  };

  if (rings.length > 0) {
    // Seed with first 6-ring if present, else first ring
    const seedIdx = rings.findIndex((r) => r.length === 6);
    const firstIdx = seedIdx >= 0 ? seedIdx : 0;
    placePolygon(rings[firstIdx], centerX, centerY, -Math.PI / 6);
    placedRings.add(firstIdx);

    let progress = true;
    while (progress) {
      progress = false;
      for (let ri = 0; ri < rings.length; ri++) {
        if (placedRings.has(ri)) continue;
        const ring = rings[ri];
        // Look for an already-placed consecutive edge in this ring
        let sharedPos = -1;
        for (let k = 0; k < ring.length; k++) {
          const u = ring[k];
          const v = ring[(k + 1) % ring.length];
          if (pos[u] && pos[v]) {
            sharedPos = k;
            break;
          }
        }
        if (sharedPos === -1) continue;

        const u = ring[sharedPos];
        const v = ring[(sharedPos + 1) % ring.length];
        const pu = pos[u]!;
        const pv = pos[v]!;
        const dx = pv.x - pu.x;
        const dy = pv.y - pu.y;
        const edgeLen = Math.hypot(dx, dy) || bondLength;
        const mx = (pu.x + pv.x) / 2;
        const my = (pu.y + pv.y) / 2;

        // Compute outward normal away from already-placed neighbors of u & v
        let nx = -dy / edgeLen;
        let ny = dx / edgeLen;
        const existingPts: Array<{ x: number; y: number }> = [];
        for (const nb of [...adj[u], ...adj[v]]) {
          if (nb !== u && nb !== v && pos[nb]) existingPts.push(pos[nb]!);
        }
        if (existingPts.length > 0) {
          const ecx = existingPts.reduce((s, p) => s + p.x, 0) / existingPts.length;
          const ecy = existingPts.reduce((s, p) => s + p.y, 0) / existingPts.length;
          if (nx * (ecx - mx) + ny * (ecy - my) > 0) {
            nx = -nx;
            ny = -ny;
          }
        }

        const m = ring.length;
        const apothem = (edgeLen / 2) / Math.tan(Math.PI / m);
        const cx = mx + nx * apothem;
        const cy = my + ny * apothem;
        const r = Math.hypot(pu.x - cx, pu.y - cy);
        const angU = Math.atan2(pu.y - cy, pu.x - cx);
        const angV = Math.atan2(pv.y - cy, pv.x - cx);
        let diff = angV - angU;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        const step = diff > 0 ? -(2 * Math.PI) / m : (2 * Math.PI) / m;

        // Place remaining vertices in ring order going backward from u to v
        for (let offset = 1; offset < m - 1; offset++) {
          const idxInRing = (sharedPos - offset + m) % m;
          const atomId = ring[idxInRing];
          if (!pos[atomId]) {
            const ang = angU + step * offset;
            pos[atomId] = { x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) };
          }
        }
        placedRings.add(ri);
        progress = true;
      }
    }
  }

  // Helper: estimate unplaced subtree size so bulky groups get the higher-clearance angle
  const estimateSubtreeSize = (root: number, blockedParent: number): number => {
    const seen = new Set<number>([blockedParent, root]);
    const stack = [root];
    let count = 0;
    while (stack.length > 0 && count < 12) {
      const cur = stack.pop()!;
      count++;
      for (const nb of adj[cur]) {
        if (!seen.has(nb) && !pos[nb]) {
          seen.add(nb);
          stack.push(nb);
        }
      }
    }
    return count;
  };

  // BFS place remaining acyclic atoms starting from seed atoms
  const runBfsPlacement = (seeds: number[]) => {
    const queue = [...seeds];
    const inQueue = new Set<number>(seeds);

    while (queue.length > 0) {
      const u = queue.shift()!;
      const pu = pos[u]!;
      const unplaced = adj[u].filter((v) => !pos[v]);
      if (unplaced.length === 0) continue;

      const placedNbs = adj[u].filter((v) => pos[v] !== null);
      let baseAngle = -Math.PI / 6;
      if (placedNbs.length === 1) {
        const prev = pos[placedNbs[0]]!;
        const incoming = Math.atan2(pu.y - prev.y, pu.x - prev.x);
        const ord = bondOrderMap.get(`${Math.min(u, placedNbs[0])}-${Math.max(u, placedNbs[0])}`) ?? 1;
        if (ord === 3 && unplaced.length === 1) {
          baseAngle = incoming;
        } else if (unplaced.length === 1) {
          // Pick ±60° zig-zag that maximizes clearance from already-placed atoms
          const candA = incoming + Math.PI / 3;
          const candB = incoming - Math.PI / 3;
          baseAngle =
            scoreCandidateAngle(pu, candA, bondLength, pos) >= scoreCandidateAngle(pu, candB, bondLength, pos)
              ? candA
              : candB;
        } else {
          baseAngle = incoming;
        }
      } else if (placedNbs.length >= 2) {
        // Bisect strictly outward away from existing neighbors (e.g., exocyclic substituent on a ring)
        let sx = 0;
        let sy = 0;
        for (const nb of placedNbs) {
          const pnb = pos[nb]!;
          const d = Math.hypot(pnb.x - pu.x, pnb.y - pu.y) || 1;
          sx += (pnb.x - pu.x) / d;
          sy += (pnb.y - pu.y) / d;
        }
        baseAngle = Math.atan2(-sy, -sx);
      }

      if (unplaced.length === 1) {
        const v = unplaced[0];
        pos[v] = {
          x: pu.x + bondLength * Math.cos(baseAngle),
          y: pu.y + bondLength * Math.sin(baseAngle),
        };
        if (!inQueue.has(v)) {
          queue.push(v);
          inQueue.add(v);
        }
      } else if (unplaced.length === 2) {
        const spread = placedNbs.length === 0 ? (2 * Math.PI) / 3 : Math.PI / 3;
        const angA = baseAngle - spread;
        const angB = baseAngle + spread;
        const scoreA = scoreCandidateAngle(pu, angA, bondLength, pos);
        const scoreB = scoreCandidateAngle(pu, angB, bondLength, pos);
        const size0 = estimateSubtreeSize(unplaced[0], u);
        const size1 = estimateSubtreeSize(unplaced[1], u);
        // Put the bulkier child (or higher-order branch) on the angle with larger clearance
        const ordered =
          (size0 >= size1 && scoreA >= scoreB) || (size1 > size0 && scoreB > scoreA)
            ? [unplaced[0], unplaced[1]]
            : [unplaced[1], unplaced[0]];
        const angles = [angA, angB];
        ordered.forEach((v, idx) => {
          const ang = angles[idx];
          pos[v] = { x: pu.x + bondLength * Math.cos(ang), y: pu.y + bondLength * Math.sin(ang) };
          if (!inQueue.has(v)) {
            queue.push(v);
            inQueue.add(v);
          }
        });
      } else {
        // 3+ unplaced neighbors (e.g., t-butyl, AlCl3, quaternary center)
        const step = placedNbs.length === 0 ? (2 * Math.PI) / unplaced.length : (Math.PI * 1.1) / unplaced.length;
        const start = placedNbs.length === 0 ? -Math.PI / 2 : baseAngle - ((unplaced.length - 1) * step) / 2;
        unplaced.forEach((v, idx) => {
          const ang = start + idx * step;
          pos[v] = { x: pu.x + bondLength * Math.cos(ang), y: pu.y + bondLength * Math.sin(ang) };
          if (!inQueue.has(v)) {
            queue.push(v);
            inQueue.add(v);
          }
        });
      }
    }
  };

  // Phase 1: Expand ALL substituents connected to already-placed ring atoms FIRST!
  const placedRingSeeds: number[] = [];
  for (let a = 0; a < n; a++) {
    if (pos[a] !== null) placedRingSeeds.push(a);
  }
  if (placedRingSeeds.length > 0) {
    runBfsPlacement(placedRingSeeds);
  }

  // Phase 2: Place any remaining acyclic molecules or disconnected fragments without overlap
  for (let a = 0; a < n; a++) {
    if (!pos[a]) {
      const existingXs = pos.filter((p): p is { x: number; y: number } => p !== null).map((p) => p.x);
      const startX = existingXs.length > 0 ? Math.max(...existingXs) + bondLength * 2.4 : centerX;
      pos[a] = { x: startX, y: centerY };
      runBfsPlacement([a]);
    }
  }

  // Center entire molecule at (centerX, centerY)
  const resolved = pos.map((p) => p ?? { x: centerX, y: centerY });
  const minX = Math.min(...resolved.map((p) => p.x));
  const maxX = Math.max(...resolved.map((p) => p.x));
  const minY = Math.min(...resolved.map((p) => p.y));
  const maxY = Math.max(...resolved.map((p) => p.y));
  const curCx = (minX + maxX) / 2;
  const curCy = (minY + maxY) / 2;
  return resolved.map((p) => ({
    x: p.x + (centerX - curCx),
    y: p.y + (centerY - curCy),
  }));
}

function scoreCandidateAngle(
  origin: { x: number; y: number },
  angle: number,
  bondLength: number,
  positions: Array<{ x: number; y: number } | null>
): number {
  const tx = origin.x + bondLength * Math.cos(angle);
  const ty = origin.y + bondLength * Math.sin(angle);
  let minDist = Infinity;
  let repulsion = 0;
  for (const p of positions) {
    if (!p) continue;
    // Skip the origin atom itself (always at distance = bondLength)
    if (Math.hypot(p.x - origin.x, p.y - origin.y) < 1e-3) continue;
    const d = Math.hypot(p.x - tx, p.y - ty);
    if (d < minDist) minDist = d;
    repulsion += 1 / (d * d + 16);
  }
  if (!Number.isFinite(minDist)) return bondLength * 10;
  // Prioritize large minimum clearance, tie-breaking by lowest steric repulsion from all other atoms
  return minDist - repulsion * 4000;
}

// ============================================================================
// Multi-Format Exporters: SMILES, MDL V2000 (.mol), ChemDraw (.cdxml), ACS SVG
// ============================================================================

export function exportChemDocToSmiles(doc: ChemDocument): string {
  if (doc.atoms.length === 0) return '';
  const adj = new Map<string, Array<{ to: string; bond: ChemBond }>>();
  for (const a of doc.atoms) adj.set(a.id, []);
  for (const b of doc.bonds) {
    adj.get(b.from)?.push({ to: b.to, bond: b });
    adj.get(b.to)?.push({ to: b.from, bond: b });
  }
  const atomMap = new Map(doc.atoms.map((a) => [a.id, a]));
  const visited = new Set<string>();
  const ringClosures = new Map<string, Array<{ label: number; bondSym: string }>>();
  const seenClosureEdges = new Set<string>();
  let nextRingNum = 1;

  // Assign Kekule double bond for one bond per delocalized conjugated pair so exported SMILES stays valid for PubChem/CACTUS
  const delocKekuleDoubleIds = new Set<string>();
  const delocBonds = doc.bonds.filter((b) => b.type === 'delocalized');
  if (delocBonds.length > 0) {
    const usedAtoms = new Set<string>();
    // Prefer neutral uncharged atoms without explicit H for the pi bond (e.g. C2=N3 in imidazole, C=O1 in carboxylate)
    const sortedDeloc = [...delocBonds].sort((b1, b2) => {
      const score = (b: ChemBond) => {
        const a1 = atomMap.get(b.from);
        const a2 = atomMap.get(b.to);
        let s = 0;
        if (a1 && ((a1.charge ?? 0) !== 0 || (a1.explicitHydrogens ?? 0) > 0)) s += 2;
        if (a2 && ((a2.charge ?? 0) !== 0 || (a2.explicitHydrogens ?? 0) > 0)) s += 2;
        return s;
      };
      return score(b1) - score(b2);
    });
    for (const b of sortedDeloc) {
      if (!usedAtoms.has(b.from) && !usedAtoms.has(b.to)) {
        delocKekuleDoubleIds.add(b.id);
        usedAtoms.add(b.from);
        usedAtoms.add(b.to);
      }
    }
  }

  const bondSymbol = (bond: ChemBond): string => {
    if (bond.type === 'double' || delocKekuleDoubleIds.has(bond.id)) return '=';
    if (bond.type === 'triple') return '#';
    return '';
  };

  // First pass: DFS to assign ring closures
  const dfsRingDetect = (uId: string, parentId: string | null, ancestors: Set<string>) => {
    visited.add(uId);
    ancestors.add(uId);
    for (const edge of adj.get(uId) ?? []) {
      const vId = edge.to;
      if (vId === parentId) continue;
      if (!visited.has(vId)) {
        dfsRingDetect(vId, uId, ancestors);
      } else if (ancestors.has(vId)) {
        const edgeKey = [uId, vId].sort().join('|');
        if (!seenClosureEdges.has(edgeKey)) {
          seenClosureEdges.add(edgeKey);
          const num = nextRingNum++;
          const sym = bondSymbol(edge.bond);
          ringClosures.set(uId, [...(ringClosures.get(uId) ?? []), { label: num, bondSym: sym }]);
          ringClosures.set(vId, [...(ringClosures.get(vId) ?? []), { label: num, bondSym: '' }]);
        }
      }
    }
    ancestors.delete(uId);
  };

  const components: string[] = [];
  for (const a of doc.atoms) {
    if (!visited.has(a.id)) {
      dfsRingDetect(a.id, null, new Set());
    }
  }

  const emitted = new Set<string>();
  const formatAtomToken = (a: ChemAtom): string => {
    const el = getElementData(a.element);
    const charge = a.charge ?? 0;
    if (el.organicSubset && charge === 0 && a.element !== 'H' && a.element !== 'Si') {
      return a.element;
    }
    const chgStr =
      charge === 0
        ? ''
        : charge > 0
        ? charge === 1
          ? '+'
          : `+${charge}`
        : charge === -1
        ? '-'
        : `${charge}`;
    return `[${a.element}${chgStr}]`;
  };

  const emitDfs = (uId: string, parentId: string | null): string => {
    emitted.add(uId);
    const a = atomMap.get(uId)!;
    let out = formatAtomToken(a);
    const closures = ringClosures.get(uId) ?? [];
    for (const c of closures) {
      out += `${c.bondSym}${c.label >= 10 ? `%${c.label}` : c.label}`;
    }

    const children = (adj.get(uId) ?? []).filter((e) => {
      if (e.to === parentId) return false;
      const edgeKey = [uId, e.to].sort().join('|');
      if (seenClosureEdges.has(edgeKey)) return false;
      return !emitted.has(e.to);
    });

    children.forEach((child, idx) => {
      if (emitted.has(child.to)) return;
      const bSym = bondSymbol(child.bond);
      const sub = `${bSym}${emitDfs(child.to, uId)}`;
      if (idx < children.length - 1) {
        out += `(${sub})`;
      } else {
        out += sub;
      }
    });
    return out;
  };

  for (const a of doc.atoms) {
    if (!emitted.has(a.id)) {
      components.push(emitDfs(a.id, null));
    }
  }
  return components.join('.');
}

export function exportChemDocToMolV2000(doc: ChemDocument): string {
  const atomCount = doc.atoms.length;
  const bondCount = doc.bonds.length;
  const lines: string[] = [
    doc.name || 'LabFlow Structure',
    '  LabFlow-v8.1 2D',
    '  Generated by LabFlow ChemDraw Pro Engine',
    `${String(atomCount).padStart(3, ' ')}${String(bondCount).padStart(3, ' ')}  0  0  0  0  0  0  0  0999 V2000`,
  ];

  const atomIndexMap = new Map<string, number>();
  const cx = atomCount > 0 ? doc.atoms.reduce((s, a) => s + a.x, 0) / atomCount : 0;
  const cy = atomCount > 0 ? doc.atoms.reduce((s, a) => s + a.y, 0) / atomCount : 0;
  const scale = 1.5 / DEFAULT_BOND_LENGTH;

  doc.atoms.forEach((a, idx) => {
    atomIndexMap.set(a.id, idx + 1);
    const x = ((a.x - cx) * scale).toFixed(4).padStart(10, ' ');
    const y = (-(a.y - cy) * scale).toFixed(4).padStart(10, ' ');
    const z = (0).toFixed(4).padStart(10, ' ');
    const sym = a.element.padEnd(3, ' ');
    lines.push(`${x}${y}${z} ${sym} 0  0  0  0  0  0  0  0  0  0  0  0`);
  });

  for (const b of doc.bonds) {
    const i1 = atomIndexMap.get(b.from);
    const i2 = atomIndexMap.get(b.to);
    if (!i1 || !i2) continue;
    const order = b.type === 'double' ? 2 : b.type === 'triple' ? 3 : 1;
    const stereo = b.type === 'wedge' ? 1 : b.type === 'hash' ? 6 : b.type === 'wavy' ? 4 : 0;
    lines.push(
      `${String(i1).padStart(3, ' ')}${String(i2).padStart(3, ' ')}${String(order).padStart(3, ' ')}${String(stereo).padStart(3, ' ')}  0  0  0`
    );
  }

  const charged = doc.atoms
    .map((a, idx) => ({ idx: idx + 1, charge: a.charge ?? 0 }))
    .filter((c) => c.charge !== 0);
  if (charged.length > 0) {
    const pairs = charged.map((c) => `${String(c.idx).padStart(4, ' ')}${String(c.charge).padStart(4, ' ')}`).join('');
    lines.push(`M  CHG${String(charged.length).padStart(3, ' ')}${pairs}`);
  }

  lines.push('M  END');
  return lines.join('\n');
}

function xmlEsc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportChemDocToCdxml(doc: ChemDocument): string {
  const atomNumId = new Map<string, number>();
  let nextId = 10;
  for (const a of doc.atoms) {
    atomNumId.set(a.id, nextId++);
  }

  const nodeLines = doc.atoms.map((a) => {
    const id = atomNumId.get(a.id)!;
    const el = getElementData(a.element);
    const impH = computeImplicitHydrogens(doc, a.id);
    const chgAttr = a.charge ? ` Charge="${a.charge}"` : '';
    const elAttr = a.element !== 'C' ? ` Element="${el.atomicNumber}"` : '';
    const labelBlock =
      a.element !== 'C' || a.customLabel
        ? `><t p="${a.x.toFixed(2)} ${a.y.toFixed(2)}"><s font="3" size="10">${xmlEsc(
            a.customLabel ?? `${a.element}${impH > 0 ? (impH === 1 ? 'H' : `H${impH}`) : ''}`
          )}</s></t></n>`
        : ' />';
    return `      <n id="${id}" p="${a.x.toFixed(2)} ${a.y.toFixed(2)}"${elAttr}${chgAttr} NumHydrogens="${impH}"${labelBlock}`;
  });

  const bondLines = doc.bonds
    .map((b) => {
      const bId = atomNumId.get(b.from);
      const eId = atomNumId.get(b.to);
      if (!bId || !eId) return null;
      const id = nextId++;
      const orderAttr = b.type === 'double' ? ' Order="2"' : b.type === 'triple' ? ' Order="3"' : b.type === 'dative' ? ' Order="dative"' : '';
      const dispAttr =
        b.type === 'wedge'
          ? ' Display="WedgeBegin"'
          : b.type === 'hash'
          ? ' Display="WedgedHashBegin"'
          : b.type === 'wavy'
          ? ' Display="Wavy"'
          : '';
      return `      <b id="${id}" B="${bId}" E="${eId}"${orderAttr}${dispAttr} />`;
    })
    .filter(Boolean);

  const arrowLines = doc.arrows.map((ar) => {
    const id = nextId++;
    const headType = ar.kind === 'equilibrium' ? 'Full' : ar.kind === 'retro' ? 'Retro' : 'Full';
    return `    <graphic id="${id}" BoundingBox="${ar.x1.toFixed(2)} ${ar.y1.toFixed(2)} ${ar.x2.toFixed(2)} ${ar.y2.toFixed(2)}" GraphicType="Line" ArrowType="${headType}" />`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8" ?>',
    '<!DOCTYPE CDXML SYSTEM "http://www.cambridgesoft.com/xml/cdxml.dtd" >',
    `<CDXML CreationProgram="LabFlow ChemDraw Pro v8.1" BondLength="${DEFAULT_BOND_LENGTH}" Name="${xmlEsc(doc.name)}">`,
    '  <fonttable>',
    '    <font id="3" charset="iso-8859-1" name="Arial" />',
    '  </fonttable>',
    '  <page id="1" WidthPages="1" HeightPages="1">',
    '    <fragment id="2">',
    ...nodeLines,
    ...bondLines,
    '    </fragment>',
    ...arrowLines,
    '  </page>',
    '</CDXML>',
  ].join('\n');
}

export function getStyleTheme(style: ChemStylePreset) {
  if (style === 'dark-beamline') {
    return {
      bg: '#0B1120',
      stroke: '#E2E8F0',
      bondWidth: 1.7,
      fontSize: 13,
      fontFamily: 'Arial, Helvetica, sans-serif',
      doubleGap: 4.2,
      dark: true,
    };
  }
  if (style === 'rsc') {
    return {
      bg: '#FFFFFF',
      stroke: '#0F172A',
      bondWidth: 1.9,
      fontSize: 13.5,
      fontFamily: 'Helvetica, Arial, sans-serif',
      doubleGap: 4.5,
      dark: false,
    };
  }
  // ACS 1996 standard
  return {
    bg: '#FFFFFF',
    stroke: '#111827',
    bondWidth: 1.5,
    fontSize: 12.5,
    fontFamily: 'Arial, Helvetica, sans-serif',
    doubleGap: 3.8,
    dark: false,
  };
}

export function shouldRenderAtomLabel(doc: ChemDocument, atom: ChemAtom): boolean {
  if (atom.customLabel) return true;
  if (atom.element !== 'C') return true;
  if (atom.showCarbon) return true;
  if ((atom.charge ?? 0) !== 0 || (atom.radical ?? 0) > 0) return true;
  const degree = doc.bonds.filter((b) => b.from === atom.id || b.to === atom.id).length;
  return degree === 0;
}

/**
 * For every endocyclic bond belonging to a 3..8-membered ring, returns the sign (+1 or -1)
 * along the bond normal `(-uy, ux)` that points strictly INSIDE the smallest ring centroid.
 * Used by both interactive 2D SVG and exported ACS 1996 SVG to draw textbook inner double bonds.
 */
export function computeEndocyclicBondInwardSigns(doc: ChemDocument): Map<string, number> {
  const result = new Map<string, number>();
  const n = doc.atoms.length;
  if (n < 3) return result;
  const idxById = new Map<string, number>(doc.atoms.map((a, i) => [a.id, i]));
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const b of doc.bonds) {
    const u = idxById.get(b.from);
    const v = idxById.get(b.to);
    if (u !== undefined && v !== undefined) {
      adj[u].push(v);
      adj[v].push(u);
    }
  }
  const rings = findSmallRings(n, adj);
  const bondByPair = new Map<string, ChemBond>();
  for (const b of doc.bonds) {
    const u = idxById.get(b.from);
    const v = idxById.get(b.to);
    if (u !== undefined && v !== undefined) {
      bondByPair.set(`${Math.min(u, v)}-${Math.max(u, v)}`, b);
    }
  }

  for (const ring of rings) {
    const cx = ring.reduce((s, idx) => s + doc.atoms[idx].x, 0) / ring.length;
    const cy = ring.reduce((s, idx) => s + doc.atoms[idx].y, 0) / ring.length;
    for (let k = 0; k < ring.length; k++) {
      const u = ring[k];
      const v = ring[(k + 1) % ring.length];
      const bond = bondByPair.get(`${Math.min(u, v)}-${Math.max(u, v)}`);
      if (!bond || result.has(bond.id)) continue;
      const a1 = doc.atoms[idxById.get(bond.from)!];
      const a2 = doc.atoms[idxById.get(bond.to)!];
      const dx = a2.x - a1.x;
      const dy = a2.y - a1.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const mx = (a1.x + a2.x) / 2;
      const my = (a1.y + a2.y) / 2;
      const dot = nx * (cx - mx) + ny * (cy - my);
      result.set(bond.id, dot >= 0 ? 1 : -1);
    }
  }
  return result;
}

/**
 * Computes an inward smooth SVG path `d` for a 3+ atom delocalized partial arc
 * (e.g. Imidazole N1–C2–N3 or Carboxylate O1–C–O2⁻).
 */
export function computeDelocalizedArcSvgPath(
  doc: ChemDocument,
  arc: ChemDelocalizedArc
): string | null {
  if (!arc.atomIds || arc.atomIds.length < 3) return null;
  const atomMap = new Map(doc.atoms.map((a) => [a.id, a]));
  const pts = arc.atomIds
    .map((id) => atomMap.get(id))
    .filter((a): a is ChemAtom => Boolean(a && Number.isFinite(a.x) && Number.isFinite(a.y)));
  if (pts.length !== arc.atomIds.length || pts.length < 3) return null;

  // Detect if all arc atoms belong to a shared small ring -> use that ring's centroid
  const idxById = new Map<string, number>(doc.atoms.map((a, i) => [a.id, i]));
  const adj: number[][] = Array.from({ length: doc.atoms.length }, () => []);
  for (const b of doc.bonds) {
    const u = idxById.get(b.from);
    const v = idxById.get(b.to);
    if (u !== undefined && v !== undefined) {
      adj[u].push(v);
      adj[v].push(u);
    }
  }
  const rings = findSmallRings(doc.atoms.length, adj);
  const arcIndices = pts.map((p) => idxById.get(p.id)!);
  const enclosingRing = rings.find((r) => arcIndices.every((idx) => r.includes(idx)));

  let cx = 0;
  let cy = 0;
  if (enclosingRing) {
    cx = enclosingRing.reduce((s, idx) => s + doc.atoms[idx].x, 0) / enclosingRing.length;
    cy = enclosingRing.reduce((s, idx) => s + doc.atoms[idx].y, 0) / enclosingRing.length;
  } else {
    cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    if (pts.length === 3) {
      const chordMidX = (pts[0].x + pts[2].x) / 2;
      const chordMidY = (pts[0].y + pts[2].y) / 2;
      cx = chordMidX * 0.72 + pts[1].x * 0.28;
      cy = chordMidY * 0.72 + pts[1].y * 0.28;
    }
  }

  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;

  const ratio = Math.max(0.42, Math.min(0.84, arc.radiusRatio ?? 0.66));
  const inner = pts.map((p) => ({
    x: cx + (p.x - cx) * ratio,
    y: cy + (p.y - cy) * ratio,
  }));

  const trimFrac = 0.16;
  const startPt = {
    x: inner[0].x + (inner[1].x - inner[0].x) * trimFrac,
    y: inner[0].y + (inner[1].y - inner[0].y) * trimFrac,
  };
  const lastIdx = inner.length - 1;
  const endPt = {
    x: inner[lastIdx].x + (inner[lastIdx - 1].x - inner[lastIdx].x) * trimFrac,
    y: inner[lastIdx].y + (inner[lastIdx - 1].y - inner[lastIdx].y) * trimFrac,
  };

  if (
    !Number.isFinite(startPt.x) ||
    !Number.isFinite(startPt.y) ||
    !Number.isFinite(endPt.x) ||
    !Number.isFinite(endPt.y)
  ) {
    return null;
  }

  if (inner.length === 3) {
    const mid = inner[1];
    const ctrlX = 2 * mid.x - 0.5 * (startPt.x + endPt.x);
    const ctrlY = 2 * mid.y - 0.5 * (startPt.y + endPt.y);
    if (!Number.isFinite(ctrlX) || !Number.isFinite(ctrlY)) return null;
    return `M ${startPt.x.toFixed(2)} ${startPt.y.toFixed(2)} Q ${ctrlX.toFixed(2)} ${ctrlY.toFixed(2)} ${endPt.x.toFixed(2)} ${endPt.y.toFixed(2)}`;
  }

  const chain = [startPt, ...inner.slice(1, -1), endPt];
  let d = `M ${chain[0].x.toFixed(2)} ${chain[0].y.toFixed(2)}`;
  for (let i = 1; i < chain.length - 1; i++) {
    const mx = (chain[i].x + chain[i + 1].x) / 2;
    const my = (chain[i].y + chain[i + 1].y) / 2;
    if (!Number.isFinite(mx) || !Number.isFinite(my)) return null;
    d += ` Q ${chain[i].x.toFixed(2)} ${chain[i].y.toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`;
  }
  const last = chain[chain.length - 1];
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}

export function exportChemDocToAcsSvg(doc: ChemDocument, stylePreset?: ChemStylePreset): string {
  const style = stylePreset ?? doc.style ?? 'acs-1996';
  const theme = getStyleTheme(style);
  const atomMap = new Map(doc.atoms.map((a) => [a.id, a]));
  const ringInwardSigns = computeEndocyclicBondInwardSigns(doc);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const a of doc.atoms) {
    minX = Math.min(minX, a.x);
    maxX = Math.max(maxX, a.x);
    minY = Math.min(minY, a.y);
    maxY = Math.max(maxY, a.y);
  }
  for (const ar of doc.arrows) {
    minX = Math.min(minX, ar.x1, ar.x2);
    maxX = Math.max(maxX, ar.x1, ar.x2);
    minY = Math.min(minY, ar.y1, ar.y2);
    maxY = Math.max(maxY, ar.y1, ar.y2);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 320;
    minY = 0;
    maxY = 200;
  }
  const pad = 42;
  const vx = minX - pad;
  const vy = minY - pad;
  const vw = Math.max(220, maxX - minX + pad * 2);
  const vh = Math.max(140, maxY - minY + pad * 2);

  // Track bonds already covered by an explicit ChemDelocalizedArc so we draw clean solid skeleton + shared inner arc
  const arcCoveredEdgeKeys = new Set<string>();
  for (const arc of doc.delocalizedArcs ?? []) {
    for (let i = 0; i < arc.atomIds.length - 1; i++) {
      arcCoveredEdgeKeys.add([arc.atomIds[i], arc.atomIds[i + 1]].sort().join('|'));
    }
  }

  const bondSvgs = doc.bonds
    .map((b) => {
      const a1 = atomMap.get(b.from);
      const a2 = atomMap.get(b.to);
      if (!a1 || !a2) return '';
      const dx = a2.x - a1.x;
      const dy = a2.y - a1.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const trim1 = shouldRenderAtomLabel(doc, a1) ? 9.5 : 0;
      const trim2 = shouldRenderAtomLabel(doc, a2) ? 9.5 : 0;
      const x1 = a1.x + ux * trim1;
      const y1 = a1.y + uy * trim1;
      const x2 = a2.x - ux * trim2;
      const y2 = a2.y - uy * trim2;
      const nx = -uy;
      const ny = ux;
      const bondStroke = b.color ?? theme.stroke;

      if (b.type === 'double') {
        const inward = ringInwardSigns.get(b.id);
        if (inward !== undefined) {
          const inset = Math.min(6, len * 0.16);
          const ox = nx * inward * theme.doubleGap * 0.95;
          const oy = ny * inward * theme.doubleGap * 0.95;
          const ix1 = x1 + ux * (trim1 === 0 ? inset : 2) + ox;
          const iy1 = y1 + uy * (trim1 === 0 ? inset : 2) + oy;
          const ix2 = x2 - ux * (trim2 === 0 ? inset : 2) + ox;
          const iy2 = y2 - uy * (trim2 === 0 ? inset : 2) + oy;
          return (
            `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />` +
            `<line x1="${ix1.toFixed(2)}" y1="${iy1.toFixed(2)}" x2="${ix2.toFixed(2)}" y2="${iy2.toFixed(2)}" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />`
          );
        }
        const g = theme.doubleGap / 2;
        return `<line x1="${(x1 + nx * g).toFixed(2)}" y1="${(y1 + ny * g).toFixed(2)}" x2="${(x2 + nx * g).toFixed(2)}" y2="${(y2 + ny * g).toFixed(2)}" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />` +
          `<line x1="${(x1 - nx * g).toFixed(2)}" y1="${(y1 - ny * g).toFixed(2)}" x2="${(x2 - nx * g).toFixed(2)}" y2="${(y2 - ny * g).toFixed(2)}" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />`;
      }
      if (b.type === 'delocalized') {
        const edgeKey = [b.from, b.to].sort().join('|');
        if (arcCoveredEdgeKeys.has(edgeKey)) {
          // Outer solid sigma bond (shared curved dashed arc is rendered cleanly below)
          return `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" data-bond-type="delocalized" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />`;
        }
        const inward = ringInwardSigns.get(b.id) ?? 1;
        const inset = Math.min(5, len * 0.14);
        const ox = nx * inward * theme.doubleGap * 0.95;
        const oy = ny * inward * theme.doubleGap * 0.95;
        const ix1 = x1 + ux * (trim1 === 0 ? inset : 2) + ox;
        const iy1 = y1 + uy * (trim1 === 0 ? inset : 2) + oy;
        const ix2 = x2 - ux * (trim2 === 0 ? inset : 2) + ox;
        const iy2 = y2 - uy * (trim2 === 0 ? inset : 2) + oy;
        return (
          `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" data-bond-type="delocalized" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />` +
          `<line x1="${ix1.toFixed(2)}" y1="${iy1.toFixed(2)}" x2="${ix2.toFixed(2)}" y2="${iy2.toFixed(2)}" data-bond-type="delocalized-dash" stroke="${bondStroke}" stroke-width="${Math.max(1.2, theme.bondWidth * 0.88)}" stroke-dasharray="3.2 2.4" stroke-linecap="round" />`
        );
      }
      if (b.type === 'triple') {
        const g = theme.doubleGap;
        return `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />` +
          `<line x1="${(x1 + nx * g).toFixed(2)}" y1="${(y1 + ny * g).toFixed(2)}" x2="${(x2 + nx * g).toFixed(2)}" y2="${(y2 + ny * g).toFixed(2)}" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />` +
          `<line x1="${(x1 - nx * g).toFixed(2)}" y1="${(y1 - ny * g).toFixed(2)}" x2="${(x2 - nx * g).toFixed(2)}" y2="${(y2 - ny * g).toFixed(2)}" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />`;
      }
      if (b.type === 'wedge') {
        const hw = 4.2;
        return `<polygon points="${x1.toFixed(2)},${y1.toFixed(2)} ${(x2 + nx * hw).toFixed(2)},${(y2 + ny * hw).toFixed(2)} ${(x2 - nx * hw).toFixed(2)},${(y2 - ny * hw).toFixed(2)}" fill="${bondStroke}" />`;
      }
      if (b.type === 'hash') {
        const steps = 6;
        const bars: string[] = [];
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const px = x1 + (x2 - x1) * t;
          const py = y1 + (y2 - y1) * t;
          const hw = 1 + 3.4 * t;
          bars.push(
            `<line x1="${(px + nx * hw).toFixed(2)}" y1="${(py + ny * hw).toFixed(2)}" x2="${(px - nx * hw).toFixed(2)}" y2="${(py - ny * hw).toFixed(2)}" stroke="${bondStroke}" stroke-width="1.3" />`
          );
        }
        return bars.join('');
      }
      if (b.type === 'dative') {
        return `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${b.color ?? '#0284C7'}" stroke-width="${theme.bondWidth}" stroke-dasharray="4 3" />`;
      }
      return `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${bondStroke}" stroke-width="${theme.bondWidth}" stroke-linecap="round" />`;
    })
    .join('\n  ');

  const arcSvgs = (doc.delocalizedArcs ?? [])
    .map((arc) => {
      const d = computeDelocalizedArcSvgPath(doc, arc);
      if (!d) return '';
      const arcStroke = arc.color ?? theme.stroke;
      const dashAttr = arc.style === 'solid-arc' ? '' : ' stroke-dasharray="3.5 2.5"';
      return `<path data-delocalized-arc="${xmlEsc(arc.id)}" d="${d}" fill="none" stroke="${arcStroke}" stroke-width="${Math.max(1.25, theme.bondWidth * 0.92).toFixed(2)}"${dashAttr} stroke-linecap="round" />`;
    })
    .filter(Boolean)
    .join('\n  ');

  const atomSvgs = doc.atoms
    .filter((a) => shouldRenderAtomLabel(doc, a))
    .map((a) => {
      const ed = getElementData(a.element);
      const color =
        a.color ??
        (style === 'acs-1996' ? '#111827' : theme.dark ? ed.canvasColorDark : ed.canvasColorLight);
      const impH = computeImplicitHydrogens(doc, a.id);
      const hPart = impH === 0 ? '' : impH === 1 ? 'H' : `H${toUnicodeSubscript(impH)}`;
      const chgPart = formatChargeSuperscript(a.charge ?? 0);
      const text = a.customLabel ?? `${a.element}${hPart}${chgPart}`;
      return `<text x="${a.x.toFixed(2)}" y="${(a.y + 4.5).toFixed(2)}" text-anchor="middle" font-family="${theme.fontFamily}" font-size="${theme.fontSize}" font-weight="600" fill="${color}">${xmlEsc(text)}</text>`;
    })
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" width="${Math.round(vw)}" height="${Math.round(vh)}">
  <rect x="${vx.toFixed(1)}" y="${vy.toFixed(1)}" width="${vw.toFixed(1)}" height="${vh.toFixed(1)}" fill="${theme.bg}" />
  ${bondSvgs}
  ${arcSvgs}
  ${atomSvgs}
</svg>`;
}

// ============================================================================
// Lightweight 2D -> 3D Conformer Generator (for MolView-Style 3D Canvas Viewer)
// ============================================================================

export function generate3dConformer(rawDoc: ChemDocument): Conformer3D {
  const doc = sanitizeChemDocument(rawDoc);
  if (doc.atoms.length === 0) return { atoms: [], bonds: [] };

  const cx = doc.atoms.reduce((s, a) => s + a.x, 0) / doc.atoms.length;
  const cy = doc.atoms.reduce((s, a) => s + a.y, 0) / doc.atoms.length;
  const scale = 1.48 / DEFAULT_BOND_LENGTH;

  const atomIndex = new Map<string, number>();
  const zCoords = new Array<number>(doc.atoms.length).fill(0);

  // Determine unsaturated (sp2/sp) atoms vs saturated (sp3) atoms
  const hasMultipleBond = new Set<string>();
  for (const b of doc.bonds) {
    if (b.type === 'double' || b.type === 'triple') {
      hasMultipleBond.add(b.from);
      hasMultipleBond.add(b.to);
    }
  }

  // Assign z-offsets from stereo wedge/hash bonds & sp3 chair/tetrahedral puckering
  doc.atoms.forEach((a, idx) => {
    atomIndex.set(a.id, idx);
    if (!hasMultipleBond.has(a.id)) {
      // Gentle tetrahedral/chair puckering for saturated carbons & heteroatoms
      zCoords[idx] = (idx % 2 === 0 ? 1 : -1) * 0.24;
    }
  });

  for (const b of doc.bonds) {
    const i1 = atomIndex.get(b.from);
    const i2 = atomIndex.get(b.to);
    if (i1 === undefined || i2 === undefined) continue;
    if (b.type === 'wedge') {
      zCoords[i2] = zCoords[i1] + 0.65;
    } else if (b.type === 'hash') {
      zCoords[i2] = zCoords[i1] - 0.65;
    }
  }

  const atoms3d: ConformerAtom3D[] = doc.atoms.map((a, idx) => {
    const ed = getElementData(a.element);
    return {
      id: a.id,
      element: a.element,
      x: Number(((a.x - cx) * scale).toFixed(4)),
      y: Number((-(a.y - cy) * scale).toFixed(4)),
      z: Number(zCoords[idx].toFixed(4)),
      cpkColor: ed.cpkColor,
      radius: ed.covalentRadius,
    };
  });

  const bonds3d: ConformerBond3D[] = [];
  for (const b of doc.bonds) {
    const i1 = atomIndex.get(b.from);
    const i2 = atomIndex.get(b.to);
    if (i1 === undefined || i2 === undefined) continue;
    bonds3d.push({
      fromIndex: i1,
      toIndex: i2,
      order: b.type === 'triple' ? 3 : b.type === 'double' ? 2 : 1,
      dative: b.type === 'dative',
    });
  }

  // Synthesize 3D implicit hydrogens for realistic MolView ball-and-stick depth
  const heavyCount = doc.atoms.length;
  for (let i = 0; i < heavyCount; i++) {
    const src = doc.atoms[i];
    const impH = computeImplicitHydrogens(doc, src.id);
    if (impH <= 0) continue;

    const p = atoms3d[i];
    // Average vector toward existing heavy neighbors
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let deg = 0;
    for (const b of bonds3d) {
      if (b.fromIndex === i || b.toIndex === i) {
        const nb = atoms3d[b.fromIndex === i ? b.toIndex : b.fromIndex];
        const vx = nb.x - p.x;
        const vy = nb.y - p.y;
        const vz = nb.z - p.z;
        const len = Math.hypot(vx, vy, vz) || 1;
        sx += vx / len;
        sy += vy / len;
        sz += vz / len;
        deg++;
      }
    }
    const ox = deg > 0 ? -sx : 1;
    const oy = deg > 0 ? -sy : 0;
    const oz = deg > 0 ? -sz : 0;
    const olen = Math.hypot(ox, oy, oz) || 1;
    const ux = ox / olen;
    const uy = oy / olen;
    const uz = oz / olen;
    const hLen = 1.08;
    const isPlanar = hasMultipleBond.has(src.id);

    for (let k = 0; k < impH; k++) {
      let hx = p.x + ux * hLen;
      let hy = p.y + uy * hLen;
      let hz = p.z + uz * hLen;
      if (impH === 1 && !isPlanar) {
        hz += (i % 2 === 0 ? 1 : -1) * 0.55;
      } else if (impH === 2) {
        const sign = k === 0 ? 1 : -1;
        const px = -uy;
        const py = ux;
        hx = p.x + (ux * 0.62 + px * 0.35 * sign) * hLen;
        hy = p.y + (uy * 0.62 + py * 0.35 * sign) * hLen;
        hz = p.z + (isPlanar ? 0.12 * sign : 0.72 * sign) * hLen;
      } else if (impH >= 3) {
        const phi = (2 * Math.PI * k) / impH + 0.4;
        const px = -uy;
        const py = ux;
        hx = p.x + (ux * 0.42 + px * Math.cos(phi) * 0.85) * hLen;
        hy = p.y + (uy * 0.42 + py * Math.cos(phi) * 0.85) * hLen;
        hz = p.z + Math.sin(phi) * 0.85 * hLen;
      }

      const hIdx = atoms3d.length;
      atoms3d.push({
        id: `${src.id}-H${k + 1}`,
        element: 'H',
        x: Number(hx.toFixed(4)),
        y: Number(hy.toFixed(4)),
        z: Number(hz.toFixed(4)),
        cpkColor: ELEMENT_TABLE.H.cpkColor,
        radius: ELEMENT_TABLE.H.covalentRadius,
        isImplicitH: true,
      });
      bonds3d.push({ fromIndex: i, toIndex: hIdx, order: 1 });
    }
  }

  return { atoms: atoms3d, bonds: bonds3d };
}

export function createInitialChemDocument(): ChemDocument {
  // Default showcase structure: Aspirin (clear benzene ring, ester, carboxylic acid, 2D+3D clarity)
  return parseSmilesToChemDoc('CC(=O)Oc1ccccc1C(=O)O', {
    name: 'Aspirin (Acetylsalicylic Acid)',
    style: 'acs-1996',
  });
}

// ============================================================================
// LabFlow v19.1: Standard MDL MOL V2000 Parser & Selection Transform Utilities
// ============================================================================

export function parseMolV2000(molText: string, fallbackName = 'Imported Structure'): ChemDocument {
  const rawRecord = (molText || '').split(/\$\$\$\$/)[0] ?? '';
  const lines = rawRecord.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  if (lines.length < 4) {
    return {
      id: nextChemId('chem'),
      name: fallbackName,
      style: 'acs-1996',
      atoms: [],
      bonds: [],
      delocalizedArcs: [],
      arrows: [],
      brackets: [],
      labels: [],
    };
  }

  const title = (lines[0] ?? '').trim() || fallbackName;
  // Locate the V2000 counts line (standard line index 3, with fallback scan)
  let countsIdx = 3;
  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    if (lines[i].includes('V2000')) {
      countsIdx = i;
      break;
    }
  }
  const countsLine = lines[countsIdx] ?? '';
  let atomCount = Number.parseInt(countsLine.slice(0, 3).trim(), 10);
  let bondCount = Number.parseInt(countsLine.slice(3, 6).trim(), 10);
  if (!Number.isFinite(atomCount) || !Number.isFinite(bondCount)) {
    const parts = countsLine.trim().split(/\s+/);
    atomCount = Number.parseInt(parts[0] ?? '0', 10) || 0;
    bondCount = Number.parseInt(parts[1] ?? '0', 10) || 0;
  }

  const rawAtoms: Array<{ x: number; y: number; element: string; charge: number }> = [];
  const atomStart = countsIdx + 1;
  for (let i = 0; i < atomCount; i++) {
    const line = lines[atomStart + i];
    if (!line) break;
    // Standard fixed-width MDL V2000 columns: x(0..10) y(10..20) z(20..30) sym(31..34)
    let x = Number.parseFloat(line.slice(0, 10).trim());
    let y = Number.parseFloat(line.slice(10, 20).trim());
    let sym = line.slice(30, 34).trim();
    if (!Number.isFinite(x) || !Number.isFinite(y) || !sym) {
      const parts = line.trim().split(/\s+/);
      x = Number.parseFloat(parts[0] ?? '0') || 0;
      y = Number.parseFloat(parts[1] ?? '0') || 0;
      sym = parts[3] ?? 'C';
    }
    const cleanSym = sym.replace(/[^A-Za-z]/g, '') || 'C';
    const normSym = cleanSym.charAt(0).toUpperCase() + cleanSym.slice(1).toLowerCase();
    // Legacy atom block charge code (col 36..39): 1=+3, 2=+2, 3=+1, 5=-1, 6=-2, 7=-3
    const chgCode = Number.parseInt(line.slice(36, 39).trim(), 10) || 0;
    const legacyChargeMap: Record<number, number> = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 };
    rawAtoms.push({
      x,
      y,
      element: normSym,
      charge: legacyChargeMap[chgCode] ?? 0,
    });
  }

  const bondStart = atomStart + atomCount;
  const rawBonds: Array<{ i1: number; i2: number; type: ChemBondType }> = [];
  for (let i = 0; i < bondCount; i++) {
    const line = lines[bondStart + i];
    if (!line) break;
    let i1 = Number.parseInt(line.slice(0, 3).trim(), 10);
    let i2 = Number.parseInt(line.slice(3, 6).trim(), 10);
    let order = Number.parseInt(line.slice(6, 9).trim(), 10);
    let stereo = Number.parseInt(line.slice(9, 12).trim(), 10) || 0;
    if (!Number.isFinite(i1) || !Number.isFinite(i2)) {
      const parts = line.trim().split(/\s+/);
      i1 = Number.parseInt(parts[0] ?? '0', 10);
      i2 = Number.parseInt(parts[1] ?? '0', 10);
      order = Number.parseInt(parts[2] ?? '1', 10) || 1;
      stereo = Number.parseInt(parts[3] ?? '0', 10) || 0;
    }
    if (i1 < 1 || i2 < 1 || i1 > rawAtoms.length || i2 > rawAtoms.length || i1 === i2) continue;

    let type: ChemBondType = 'single';
    if (order === 2) type = 'double';
    else if (order === 3) type = 'triple';
    else if (order === 4) type = 'delocalized';
    else if (stereo === 1) type = 'wedge';
    else if (stereo === 6) type = 'hash';
    else if (stereo === 4) type = 'wavy';
    rawBonds.push({ i1: i1 - 1, i2: i2 - 1, type });
  }

  // Parse M  CHG properties block
  for (let i = bondStart + bondCount; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (line.startsWith('M  END')) break;
    if (line.startsWith('M  CHG')) {
      const tokens = line.slice(6).trim().split(/\s+/).map((n) => Number.parseInt(n, 10));
      const count = tokens[0] ?? 0;
      for (let k = 0; k < count; k++) {
        const atomIdx = (tokens[1 + k * 2] ?? 0) - 1;
        const chargeVal = tokens[2 + k * 2] ?? 0;
        if (atomIdx >= 0 && atomIdx < rawAtoms.length && Number.isFinite(chargeVal)) {
          rawAtoms[atomIdx].charge = chargeVal;
        }
      }
    }
  }

  // Compute scale from median bond length (fallback 1.5 Å -> DEFAULT_BOND_LENGTH)
  const bondLengths: number[] = [];
  for (const b of rawBonds) {
    const a1 = rawAtoms[b.i1];
    const a2 = rawAtoms[b.i2];
    const d = Math.hypot(a2.x - a1.x, a2.y - a1.y);
    if (d > 1e-4) bondLengths.push(d);
  }
  bondLengths.sort((a, b) => a - b);
  const medianLen = bondLengths.length > 0 ? bondLengths[Math.floor(bondLengths.length / 2)] : 1.5;
  const scale = DEFAULT_BOND_LENGTH / Math.max(0.2, medianLen);

  // Center inside 640×390 SVG viewport (flip Y: MOL +Y is up, SVG +Y is down)
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const a of rawAtoms) {
    const sx = a.x * scale;
    const sy = -a.y * scale;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }
  const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
  const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 0;

  const atoms: ChemAtom[] = rawAtoms.map((a) => ({
    id: nextChemId('a'),
    element: a.element,
    x: Number((320 + (a.x * scale - cx)).toFixed(2)),
    y: Number((195 + (-a.y * scale - cy)).toFixed(2)),
    ...(a.charge !== 0 ? { charge: a.charge } : {}),
  }));

  const bonds: ChemBond[] = rawBonds.map((b) => ({
    id: nextChemId('b'),
    from: atoms[b.i1].id,
    to: atoms[b.i2].id,
    type: b.type,
  }));

  return sanitizeChemDocument({
    id: nextChemId('chem'),
    name: title,
    style: 'acs-1996',
    atoms,
    bonds,
    delocalizedArcs: [],
    arrows: [],
    brackets: [],
    labels: [],
  });
}

export type AtomTransformOp =
  | { kind: 'flipH' }
  | { kind: 'flipV' }
  | { kind: 'rotateDeg'; deg: number }
  | { kind: 'translate'; dx: number; dy: number }
  | { kind: 'duplicateOffset'; dx?: number; dy?: number };

export function transformSelectedAtoms(
  doc: ChemDocument,
  selectedIds: Set<string> | string[],
  op: AtomTransformOp
): { doc: ChemDocument; selectedIds: Set<string> } {
  const selSet = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  if (selSet.size === 0) {
    return { doc, selectedIds: new Set() };
  }

  const selectedAtoms = doc.atoms.filter((a) => selSet.has(a.id));
  if (selectedAtoms.length === 0) {
    return { doc, selectedIds: new Set() };
  }

  if (op.kind === 'duplicateOffset') {
    const dx = Number.isFinite(op.dx) ? (op.dx as number) : 44;
    const dy = Number.isFinite(op.dy) ? (op.dy as number) : 28;
    const idMap = new Map<string, string>();
    const newAtoms: ChemAtom[] = selectedAtoms.map((a) => {
      const nid = nextChemId('a');
      idMap.set(a.id, nid);
      return {
        ...a,
        id: nid,
        x: Number((a.x + dx).toFixed(2)),
        y: Number((a.y + dy).toFixed(2)),
      };
    });
    const newBonds: ChemBond[] = [];
    for (const b of doc.bonds) {
      const nf = idMap.get(b.from);
      const nt = idMap.get(b.to);
      if (nf && nt) {
        newBonds.push({
          ...b,
          id: nextChemId('b'),
          from: nf,
          to: nt,
        });
      }
    }
    const newArcs: ChemDelocalizedArc[] = [];
    for (const arc of doc.delocalizedArcs ?? []) {
      if (arc.atomIds.every((id) => idMap.has(id))) {
        newArcs.push({
          ...arc,
          id: nextChemId('arc'),
          atomIds: arc.atomIds.map((id) => idMap.get(id)!),
        });
      }
    }
    const nextDoc = sanitizeChemDocument({
      ...doc,
      atoms: [...doc.atoms, ...newAtoms],
      bonds: [...doc.bonds, ...newBonds],
      delocalizedArcs: [...(doc.delocalizedArcs ?? []), ...newArcs],
    });
    return { doc: nextDoc, selectedIds: new Set(newAtoms.map((a) => a.id)) };
  }

  if (op.kind === 'translate') {
    const nextDoc = sanitizeChemDocument({
      ...doc,
      atoms: doc.atoms.map((a) =>
        selSet.has(a.id)
          ? {
              ...a,
              x: Number((a.x + op.dx).toFixed(2)),
              y: Number((a.y + op.dy).toFixed(2)),
            }
          : a
      ),
    });
    return { doc: nextDoc, selectedIds: new Set(selSet) };
  }

  const cx = selectedAtoms.reduce((s, a) => s + a.x, 0) / selectedAtoms.length;
  const cy = selectedAtoms.reduce((s, a) => s + a.y, 0) / selectedAtoms.length;

  if (op.kind === 'flipH') {
    const nextDoc = sanitizeChemDocument({
      ...doc,
      atoms: doc.atoms.map((a) =>
        selSet.has(a.id) ? { ...a, x: Number((2 * cx - a.x).toFixed(2)) } : a
      ),
    });
    return { doc: nextDoc, selectedIds: new Set(selSet) };
  }

  if (op.kind === 'flipV') {
    const nextDoc = sanitizeChemDocument({
      ...doc,
      atoms: doc.atoms.map((a) =>
        selSet.has(a.id) ? { ...a, y: Number((2 * cy - a.y).toFixed(2)) } : a
      ),
    });
    return { doc: nextDoc, selectedIds: new Set(selSet) };
  }

  const rad = (op.deg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const nextDoc = sanitizeChemDocument({
    ...doc,
    atoms: doc.atoms.map((a) => {
      if (!selSet.has(a.id)) return a;
      const rx = a.x - cx;
      const ry = a.y - cy;
      return {
        ...a,
        x: Number((cx + rx * cosA - ry * sinA).toFixed(2)),
        y: Number((cy + rx * sinA + ry * cosA).toFixed(2)),
      };
    }),
  });
  return { doc: nextDoc, selectedIds: new Set(selSet) };
}
