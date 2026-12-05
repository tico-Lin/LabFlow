// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v15.0 — ChemDraw Pro Structure Validation, Local Physicochemical Descriptors,
 * Layered 5-Spectra Prediction (1H NMR, 13C NMR, MS, IR, Raman), and Bilingual IUPAC Engine.
 *
 * Pure TypeScript (zero DOM dependencies), 100% unit-testable and shared between browser and server.
 */

import {
  analyzeChemDocument,
  bondTypeToOrder,
  computeImplicitHydrogens,
  detectValenceErrors,
  exportChemDocToSmiles,
  getAtomBondOrderSum,
  getElementData,
  parseSmilesToChemDoc,
  type ChemAtom,
  type ChemBond,
  type ChemDocument,
  type ValenceError,
} from './chemDrawEngine';
import type { SupportedLocale } from '../i18n/types';

// ============================================================================
// 1. Strict Chemical Structure Validity Checker
// ============================================================================

export interface ChemValidationIssue {
  code: 'empty' | 'valence_exceeded' | 'overlapping_atoms' | 'invalid_charge';
  atomId?: string;
  element?: string;
  message: string;
}

export interface ChemValidationResult {
  valid: boolean;
  issues: ChemValidationIssue[];
  valenceErrors: ValenceError[];
  offendingAtomIds: string[];
  summary: string;
}

export function validateChemStructure(doc: ChemDocument): ChemValidationResult {
  const issues: ChemValidationIssue[] = [];
  const offendingSet = new Set<string>();

  if (!doc || doc.atoms.length === 0) {
    return {
      valid: false,
      issues: [{ code: 'empty', message: 'Canvas is empty — draw or load a molecule first.' }],
      valenceErrors: [],
      offendingAtomIds: [],
      summary: 'No atoms present on canvas.',
    };
  }

  const valenceErrors = detectValenceErrors(doc);
  for (const ve of valenceErrors) {
    offendingSet.add(ve.atomId);
    const atomIdx = doc.atoms.findIndex((a) => a.id === ve.atomId) + 1;
    issues.push({
      code: 'valence_exceeded',
      atomId: ve.atomId,
      element: ve.element,
      message: `${ve.element}#${atomIdx}: bond order sum ${ve.bondOrderSum} exceeds max valence ${ve.maxAllowedValence}`,
    });
  }

  // Check for physically overlapping zero-distance atoms (< 3.5 px)
  for (let i = 0; i < doc.atoms.length; i++) {
    for (let j = i + 1; j < doc.atoms.length; j++) {
      const a = doc.atoms[i];
      const b = doc.atoms[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < 3.5) {
        offendingSet.add(a.id);
        offendingSet.add(b.id);
        issues.push({
          code: 'overlapping_atoms',
          atomId: a.id,
          element: a.element,
          message: `Atoms ${a.element}#${i + 1} and ${b.element}#${j + 1} overlap at identical coordinates`,
        });
      }
    }
  }

  // Check unreasonable extreme formal charges on organic subset
  for (let i = 0; i < doc.atoms.length; i++) {
    const a = doc.atoms[i];
    const chg = a.charge ?? 0;
    const el = getElementData(a.element);
    if (el.organicSubset && Math.abs(chg) > 2) {
      offendingSet.add(a.id);
      issues.push({
        code: 'invalid_charge',
        atomId: a.id,
        element: a.element,
        message: `${a.element}#${i + 1} has chemically implausible formal charge ${chg > 0 ? `+${chg}` : chg}`,
      });
    }
  }

  const valid = issues.length === 0;
  return {
    valid,
    issues,
    valenceErrors,
    offendingAtomIds: Array.from(offendingSet),
    summary: valid ? 'Structure passes valence and geometric checks.' : issues[0].message,
  };
}

// ============================================================================
// 2. Graph Topology & Functional Group Detection Helpers
// ============================================================================

interface AtomGraphContext {
  atomMap: Map<string, ChemAtom>;
  adj: Map<string, Array<{ neighbor: ChemAtom; bond: ChemBond }>>;
  ringAtomIds: Set<string>;
  rings: string[][];
}

function buildGraphContext(doc: ChemDocument): AtomGraphContext {
  const atomMap = new Map(doc.atoms.map((a) => [a.id, a]));
  const adj = new Map<string, Array<{ neighbor: ChemAtom; bond: ChemBond }>>();
  for (const a of doc.atoms) adj.set(a.id, []);
  for (const b of doc.bonds) {
    const u = atomMap.get(b.from);
    const v = atomMap.get(b.to);
    if (u && v) {
      adj.get(u.id)!.push({ neighbor: v, bond: b });
      adj.get(v.id)!.push({ neighbor: u, bond: b });
    }
  }

  // Fundamental small rings (3..8)
  const rings: string[][] = [];
  const seenKeys = new Set<string>();
  const ringAtomIds = new Set<string>();

  for (const b of doc.bonds) {
    const uId = b.from;
    const vId = b.to;
    const parent = new Map<string, string | null>([[uId, null]]);
    const dist = new Map<string, number>([[uId, 0]]);
    const queue = [uId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const cd = dist.get(cur) ?? 0;
      if (cd >= 7) continue;
      if (cur === vId) break;
      for (const edge of adj.get(cur) ?? []) {
        if (edge.bond.id === b.id) continue;
        if (!dist.has(edge.neighbor.id)) {
          dist.set(edge.neighbor.id, cd + 1);
          parent.set(edge.neighbor.id, cur);
          queue.push(edge.neighbor.id);
        }
      }
    }
    const dv = dist.get(vId);
    if (dv !== undefined && dv + 1 >= 3 && dv + 1 <= 8) {
      const cycle: string[] = [];
      let cur: string | null | undefined = vId;
      while (cur) {
        cycle.push(cur);
        cur = parent.get(cur);
      }
      const key = [...cycle].sort().join(',');
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        rings.push(cycle);
        for (const id of cycle) ringAtomIds.add(id);
      }
    }
  }

  return { atomMap, adj, ringAtomIds, rings };
}

function isAromaticRing(ctx: AtomGraphContext, ring: string[]): boolean {
  if (ring.length !== 5 && ring.length !== 6) return false;
  const ringSet = new Set(ring);
  let piBonds = 0;
  let delocBonds = 0;
  let lonePairHetero = 0;
  for (const id of ring) {
    const atom = ctx.atomMap.get(id);
    if (!atom) continue;
    if (atom.element === 'O' || atom.element === 'S') lonePairHetero += 1;
    if (atom.element === 'N') {
      const nbs = ctx.adj.get(id) ?? [];
      const inRingDouble = nbs.some((e) => ringSet.has(e.neighbor.id) && e.bond.type === 'double');
      if (!inRingDouble) lonePairHetero += 1;
    }
    for (const e of ctx.adj.get(id) ?? []) {
      if (ringSet.has(e.neighbor.id) && id < e.neighbor.id) {
        if (e.bond.type === 'double') piBonds += 1;
        if (e.bond.type === 'delocalized') delocBonds += 1;
      }
    }
  }
  if (ring.length === 6) return piBonds >= 3 || delocBonds >= 3;
  // 5-membered heteroaromatic (imidazole, pyrrole, furan, thiophene)
  return (piBonds >= 2 && lonePairHetero >= 1) || (piBonds >= 1 && delocBonds >= 2 && lonePairHetero >= 1);
}

export interface FunctionalGroupSummary {
  hasBenzene: boolean;
  hasImidazole: boolean;
  hasPyridine: boolean;
  hasCarboxylicAcid: boolean;
  hasCarboxylate: boolean;
  hasEster: boolean;
  hasAmide: boolean;
  hasKetone: boolean;
  hasAldehyde: boolean;
  hasAlcohol: boolean;
  hasPhenol: boolean;
  hasAmine: boolean;
  hasNitrile: boolean;
  hasAlkyne: boolean;
  hasAlkene: boolean;
  hasEther: boolean;
  hasCarbonChlorine: boolean;
  hasCarbonBromine: boolean;
  hasCarbonFluorine: boolean;
  hasSulfurBond: boolean;
  hasMetalCoordination: boolean;
  hasAliphaticCH: boolean;
  hasAromaticCH: boolean;
  aromaticAtomIds: Set<string>;
  imidazoleRingIds: Set<string>;
}

export function detectFunctionalGroups(doc: ChemDocument): FunctionalGroupSummary {
  const ctx = buildGraphContext(doc);
  const aromaticAtomIds = new Set<string>();
  const imidazoleRingIds = new Set<string>();
  let hasBenzene = false;
  let hasImidazole = false;
  let hasPyridine = false;

  for (const ring of ctx.rings) {
    if (!isAromaticRing(ctx, ring)) continue;
    for (const id of ring) aromaticAtomIds.add(id);
    const elems = ring.map((id) => ctx.atomMap.get(id)?.element ?? 'C');
    const nCount = elems.filter((e) => e === 'N').length;
    const cCount = elems.filter((e) => e === 'C').length;
    if (ring.length === 6 && cCount === 6) hasBenzene = true;
    if (ring.length === 6 && cCount === 5 && nCount === 1) hasPyridine = true;
    if (ring.length === 5 && cCount === 3 && nCount === 2) {
      hasImidazole = true;
      for (const id of ring) imidazoleRingIds.add(id);
    }
  }

  let hasCarboxylicAcid = false;
  let hasCarboxylate = false;
  let hasEster = false;
  let hasAmide = false;
  let hasKetone = false;
  let hasAldehyde = false;
  let hasAlcohol = false;
  let hasPhenol = false;
  let hasAmine = false;
  let hasNitrile = false;
  let hasAlkyne = false;
  let hasAlkene = false;
  let hasEther = false;
  let hasCarbonChlorine = false;
  let hasCarbonBromine = false;
  let hasCarbonFluorine = false;
  let hasSulfurBond = false;
  let hasMetalCoordination = false;
  let hasAliphaticCH = false;
  let hasAromaticCH = false;

  for (const atom of doc.atoms) {
    const nbs = ctx.adj.get(atom.id) ?? [];
    const impH = computeImplicitHydrogens(doc, atom.id);
    const ed = getElementData(atom.element);

    if (!ed.organicSubset && nbs.length > 0) {
      hasMetalCoordination = true;
    }

    if (atom.element === 'C') {
      const isArom = aromaticAtomIds.has(atom.id);
      if (isArom && impH > 0) hasAromaticCH = true;
      if (!isArom && impH > 0) hasAliphaticCH = true;

      const doubleO = nbs.filter((e) => e.neighbor.element === 'O' && e.bond.type === 'double');
      const delocO = nbs.filter((e) => e.neighbor.element === 'O' && e.bond.type === 'delocalized');
      const singleO = nbs.filter((e) => e.neighbor.element === 'O' && e.bond.type === 'single');
      const singleN = nbs.filter((e) => e.neighbor.element === 'N' && e.bond.type === 'single');
      const cNeighbors = nbs.filter((e) => e.neighbor.element === 'C');

      if (delocO.length >= 2) {
        hasCarboxylate = true;
      } else if (doubleO.length >= 1) {
        if (singleO.length >= 1) {
          const oh = singleO.some((e) => {
            const oNbs = ctx.adj.get(e.neighbor.id) ?? [];
            const oChg = e.neighbor.charge ?? 0;
            if (oChg < 0) return false;
            return oNbs.length === 1;
          });
          const oNeg = singleO.some((e) => (e.neighbor.charge ?? 0) < 0);
          if (oNeg) hasCarboxylate = true;
          else if (oh) hasCarboxylicAcid = true;
          else hasEster = true;
        } else if (singleN.length >= 1) {
          hasAmide = true;
        } else if (impH >= 1) {
          hasAldehyde = true;
        } else if (cNeighbors.length >= 2) {
          hasKetone = true;
        }
      }

      if (nbs.some((e) => e.neighbor.element === 'N' && e.bond.type === 'triple')) hasNitrile = true;
      if (nbs.some((e) => e.neighbor.element === 'C' && e.bond.type === 'triple')) hasAlkyne = true;
      if (!isArom && nbs.some((e) => e.neighbor.element === 'C' && e.bond.type === 'double' && !aromaticAtomIds.has(e.neighbor.id))) {
        hasAlkene = true;
      }
      if (nbs.some((e) => e.neighbor.element === 'Cl')) hasCarbonChlorine = true;
      if (nbs.some((e) => e.neighbor.element === 'Br')) hasCarbonBromine = true;
      if (nbs.some((e) => e.neighbor.element === 'F')) hasCarbonFluorine = true;
    }

    if (atom.element === 'O') {
      const cSingle = nbs.filter((e) => e.neighbor.element === 'C' && e.bond.type === 'single');
      const isAttachedToCarbonyl = cSingle.some((e) =>
        (ctx.adj.get(e.neighbor.id) ?? []).some((ce) => ce.neighbor.element === 'O' && (ce.bond.type === 'double' || ce.bond.type === 'delocalized'))
      );
      if (cSingle.length === 1 && !isAttachedToCarbonyl && (atom.charge ?? 0) === 0) {
        if (aromaticAtomIds.has(cSingle[0].neighbor.id)) hasPhenol = true;
        else hasAlcohol = true;
      } else if (cSingle.length === 2 && !isAttachedToCarbonyl) {
        hasEther = true;
      }
    }

    if (atom.element === 'N' && !aromaticAtomIds.has(atom.id)) {
      const isAmideN = nbs.some(
        (e) =>
          e.neighbor.element === 'C' &&
          (ctx.adj.get(e.neighbor.id) ?? []).some((ce) => ce.neighbor.element === 'O' && ce.bond.type === 'double')
      );
      const isNitrileN = nbs.some((e) => e.bond.type === 'triple');
      if (!isAmideN && !isNitrileN) hasAmine = true;
    }

    if (atom.element === 'S') {
      hasSulfurBond = true;
    }
  }

  return {
    hasBenzene,
    hasImidazole,
    hasPyridine,
    hasCarboxylicAcid,
    hasCarboxylate,
    hasEster,
    hasAmide,
    hasKetone,
    hasAldehyde,
    hasAlcohol,
    hasPhenol,
    hasAmine,
    hasNitrile,
    hasAlkyne,
    hasAlkene,
    hasEther,
    hasCarbonChlorine,
    hasCarbonBromine,
    hasCarbonFluorine,
    hasSulfurBond,
    hasMetalCoordination,
    hasAliphaticCH,
    hasAromaticCH,
    aromaticAtomIds,
    imidazoleRingIds,
  };
}

// ============================================================================
// 3. Physicochemical Property Calculator (Theoretical Local Layer)
// ============================================================================

export type ChemPropertySourceTier = 'private_api' | 'pubchem' | 'theoretical';

export interface ChemPropertiesResult {
  formula: string;
  unicodeFormula: string;
  smiles: string;
  molecularWeight: number;
  exactMass: number;
  dbe: number;
  xlogp3: number;
  tpsa: number;
  hbd: number;
  hba: number;
  rotatableBonds: number;
  heavyAtomCount: number;
  lipinskiPass: boolean;
  lipinskiViolations: number;
  meltingPoint?: string | null;
  boilingPoint?: string | null;
  pKa?: string | null;
  density?: string | null;
  solubility?: string | null;
  inChIKey?: string | null;
  cid?: number | null;
  ghsCodes: string[];
  sourceTier: ChemPropertySourceTier;
  sourceLabel: string;
  fieldSources?: Record<string, ChemPropertySourceTier>;
}

export function computeLocalChemProperties(doc: ChemDocument): ChemPropertiesResult {
  const analysis = analyzeChemDocument(doc);
  const ctx = buildGraphContext(doc);
  const fg = detectFunctionalGroups(doc);
  const smiles = exportChemDocToSmiles(doc);

  const countMap = new Map<string, number>();
  for (const ea of analysis.elementalAnalysis) {
    countMap.set(ea.element, ea.count);
  }
  const cCnt = countMap.get('C') ?? 0;
  const hCnt = countMap.get('H') ?? 0;
  const nCnt = countMap.get('N') ?? 0;
  const xCnt =
    (countMap.get('F') ?? 0) +
    (countMap.get('Cl') ?? 0) +
    (countMap.get('Br') ?? 0) +
    (countMap.get('I') ?? 0);

  const rawDbe = cCnt > 0 ? cCnt - (hCnt + xCnt) / 2 + nCnt / 2 + 1 : 0;
  const dbe = Math.max(0, Number(rawDbe.toFixed(1)));

  // Ertl TPSA approximation & HBD/HBA counts + Wildman-Crippen XLogP3 estimate
  let tpsa = 0;
  let hbd = 0;
  let hba = 0;
  let logp = 0;

  for (const atom of doc.atoms) {
    const nbs = ctx.adj.get(atom.id) ?? [];
    const impH = computeImplicitHydrogens(doc, atom.id);
    const isArom = fg.aromaticAtomIds.has(atom.id);
    const chg = atom.charge ?? 0;

    if (atom.element === 'C') {
      if (isArom) logp += 0.29;
      else if (nbs.some((e) => e.neighbor.element === 'O' && e.bond.type === 'double')) logp -= 0.12;
      else logp += 0.15 + impH * 0.12;
    } else if (atom.element === 'O') {
      hba += 1;
      if (impH > 0) hbd += 1;
      const isDouble = nbs.some((e) => e.bond.type === 'double');
      const isDeloc = nbs.some((e) => e.bond.type === 'delocalized');
      if (chg < 0 || isDeloc) {
        tpsa += chg < 0 ? 23.06 : 17.07;
        logp -= 0.85;
      } else if (isDouble) {
        tpsa += 17.07;
        logp -= 0.55;
      } else if (impH > 0) {
        tpsa += 20.23;
        logp -= 0.72;
      } else {
        tpsa += 9.23;
        logp -= 0.28;
      }
    } else if (atom.element === 'N') {
      if (chg <= 0) hba += 1;
      if (impH > 0) hbd += 1;
      if (isArom) {
        tpsa += impH > 0 ? 15.79 : 12.89;
        logp -= 0.42;
      } else if (nbs.some((e) => e.bond.type === 'triple')) {
        tpsa += 23.79;
        logp -= 0.25;
      } else if (impH >= 2) {
        tpsa += 26.02;
        logp -= 0.88;
      } else if (impH === 1) {
        tpsa += 12.03;
        logp -= 0.52;
      } else {
        tpsa += 3.24;
        logp -= 0.35;
      }
    } else if (atom.element === 'F') {
      logp += 0.42;
    } else if (atom.element === 'Cl') {
      logp += 0.69;
    } else if (atom.element === 'Br') {
      logp += 0.85;
    } else if (atom.element === 'I') {
      logp += 1.05;
    } else if (atom.element === 'S') {
      tpsa += 25.3;
      logp += 0.45;
    } else if (atom.element === 'P') {
      tpsa += 13.59;
      logp += 0.2;
    }
  }

  // Rotatable bonds: single bonds not in a ring, between two non-terminal heavy atoms (excluding amide C-N)
  let rotatableBonds = 0;
  for (const b of doc.bonds) {
    if (b.type !== 'single') continue;
    const u = ctx.atomMap.get(b.from);
    const v = ctx.atomMap.get(b.to);
    if (!u || !v) continue;
    if (u.element === 'H' || v.element === 'H') continue;
    const inSameRing = ctx.rings.some((r) => r.includes(u.id) && r.includes(v.id));
    if (inSameRing) continue;
    const uDeg = (ctx.adj.get(u.id) ?? []).filter((e) => e.neighbor.element !== 'H').length;
    const vDeg = (ctx.adj.get(v.id) ?? []).filter((e) => e.neighbor.element !== 'H').length;
    if (uDeg <= 1 || vDeg <= 1) continue;
    // Exclude amide C-N bond
    const isAmideBond =
      (u.element === 'C' && v.element === 'N' && (ctx.adj.get(u.id) ?? []).some((e) => e.neighbor.element === 'O' && e.bond.type === 'double')) ||
      (v.element === 'C' && u.element === 'N' && (ctx.adj.get(v.id) ?? []).some((e) => e.neighbor.element === 'O' && e.bond.type === 'double'));
    if (isAmideBond) continue;
    rotatableBonds += 1;
  }

  let violations = 0;
  if (analysis.molecularWeight > 500) violations += 1;
  if (logp > 5) violations += 1;
  if (hbd > 5) violations += 1;
  if (hba > 10) violations += 1;

  // Basic GHS heuristic for known hazards (corrosive AlCl3, acidic/irritant, etc.)
  const ghsCodes: string[] = [];
  if (countMap.has('Al') && countMap.has('Cl')) ghsCodes.push('H314', 'H290');
  else if (fg.hasCarboxylicAcid || fg.hasPhenol) ghsCodes.push('H302', 'H319');
  else if (fg.hasImidazole) ghsCodes.push('H302', 'H314', 'H360D');
  else if (fg.hasBenzene) ghsCodes.push('H225', 'H315', 'H319');
  else ghsCodes.push('H319');

  return {
    formula: analysis.hillFormula,
    unicodeFormula: analysis.unicodeFormula,
    smiles,
    molecularWeight: analysis.molecularWeight,
    exactMass: analysis.exactMass,
    dbe,
    xlogp3: Number(logp.toFixed(2)),
    tpsa: Number(tpsa.toFixed(1)),
    hbd,
    hba,
    rotatableBonds,
    heavyAtomCount: analysis.heavyAtomCount,
    lipinskiPass: violations <= 1,
    lipinskiViolations: violations,
    meltingPoint: null,
    boilingPoint: null,
    pKa: null,
    density: null,
    solubility: null,
    inChIKey: null,
    cid: null,
    ghsCodes,
    sourceTier: 'theoretical',
    sourceLabel: 'Theoretical Graph Calculation',
  };
}

// ============================================================================
// 4. Layered 5-Spectra Engine (1H NMR, 13C NMR, MS, IR, Raman)
// ============================================================================

export type SpectrumKind = 'h_nmr' | 'c_nmr' | 'ms' | 'ir' | 'raman';
export type SpectrumSourceTier = 'database' | 'theoretical' | 'reference';

export interface SpectrumPeakRow {
  position: number; // ppm, m/z, or cm^-1
  rangeText?: string; // e.g. "1735–1750 cm⁻¹"
  intensity: number; // 0..100
  multiplicityOrStrength: string; // "s", "d", "t", "strong", "vs", "M+2"
  integration?: number; // for 1H NMR
  assignment: string;
  note?: string;
}

export interface SpectrumDataBlock {
  kind: SpectrumKind;
  tier: SpectrumSourceTier;
  sourceLabel: string;
  referenceCitation: string;
  xLabel: string;
  yLabel: string;
  xMin: number;
  xMax: number;
  reversedX: boolean;
  peaks: SpectrumPeakRow[];
  curveX: number[];
  curveY: number[];
}

export interface ChemSpectraBundle {
  smiles: string;
  formula: string;
  h_nmr: SpectrumDataBlock;
  c_nmr: SpectrumDataBlock;
  ms: SpectrumDataBlock;
  ir: SpectrumDataBlock;
  raman: SpectrumDataBlock;
}

function buildLorentzianCurve(
  peaks: Array<{ x: number; height: number; width: number }>,
  xStart: number,
  xEnd: number,
  nPoints: number,
  invertForTransmittance = false
): { x: number[]; y: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < nPoints; i++) {
    const xv = xStart + ((xEnd - xStart) * i) / Math.max(1, nPoints - 1);
    let val = 0;
    for (const p of peaks) {
      const dx = (xv - p.x) / p.width;
      val += p.height / (1 + dx * dx);
    }
    xs.push(Number(xv.toFixed(2)));
    if (invertForTransmittance) {
      const clamped = Math.min(92, val);
      ys.push(Number((100 - clamped).toFixed(2)));
    } else {
      ys.push(Number(Math.min(100, val).toFixed(2)));
    }
  }
  return { x: xs, y: ys };
}

function buildMsSpectrum(doc: ChemDocument, fg: FunctionalGroupSummary): SpectrumDataBlock {
  const analysis = analyzeChemDocument(doc);
  const counts = new Map<string, number>();
  for (const ea of analysis.elementalAnalysis) counts.set(ea.element, ea.count);

  const exactM = analysis.exactMass;
  const cCount = counts.get('C') ?? 0;
  const nCount = counts.get('N') ?? 0;
  const sCount = counts.get('S') ?? 0;
  const clCount = counts.get('Cl') ?? 0;
  const brCount = counts.get('Br') ?? 0;

  // Convolve discrete isotope distributions for exact M, M+1, M+2, M+3, M+4 clusters
  let dist = new Map<number, number>([[0, 1.0]]);
  const convolve = (weights: Array<[number, number]>, times: number) => {
    for (let t = 0; t < times; t++) {
      const next = new Map<number, number>();
      for (const [k, prob] of dist.entries()) {
        if (prob < 1e-6) continue;
        for (const [dk, wp] of weights) {
          const nk = k + dk;
          if (nk > 8) continue;
          next.set(nk, (next.get(nk) ?? 0) + prob * wp);
        }
      }
      dist = next;
    }
  };

  if (cCount > 0) convolve([[0, 0.9893], [1, 0.0107]], Math.min(cCount, 60));
  if (nCount > 0) convolve([[0, 0.9963], [1, 0.0037]], Math.min(nCount, 20));
  if (sCount > 0) convolve([[0, 0.9499], [1, 0.0075], [2, 0.0425]], Math.min(sCount, 10));
  if (clCount > 0) convolve([[0, 0.7576], [2, 0.2424]], Math.min(clCount, 8));
  if (brCount > 0) convolve([[0, 0.5069], [2, 0.4931]], Math.min(brCount, 8));

  let maxProb = 0;
  for (const p of dist.values()) maxProb = Math.max(maxProb, p);
  if (maxProb <= 0) maxProb = 1;

  const peaks: SpectrumPeakRow[] = [];
  if (exactM > 0) {
    const sortedOffsets = Array.from(dist.keys()).sort((a, b) => a - b);
    for (const off of sortedOffsets) {
      const rel = ((dist.get(off) ?? 0) / maxProb) * 100;
      if (rel < 0.8 && off > 0) continue;
      const mz = Number((exactM + off * 1.0005).toFixed(2));
      const label = off === 0 ? '[M]⁺•' : `[M+${off}]⁺•`;
      let note = 'Molecular ion isotope cluster';
      if (off === 2 && brCount > 0) note = `⁷⁹Br/⁸¹Br ~1:1 doublet signature (${brCount} Br)`;
      else if (off === 2 && clCount > 0) note = `³⁵Cl/³⁷Cl ~3:1 isotope signature (${clCount} Cl)`;
      else if (off === 2 && sCount > 0) note = `³²S/³⁴S isotope contribution`;
      peaks.push({
        position: mz,
        intensity: Number(rel.toFixed(1)),
        multiplicityOrStrength: label,
        assignment: off === 0 ? 'Molecular Ion [M]⁺•' : `Isotope ${label}`,
        note,
      });
    }

    // ESI Adducts reference peaks (displayed in table & minor annotation)
    peaks.push({
      position: Number((exactM + 1.0078).toFixed(2)),
      intensity: 42,
      multiplicityOrStrength: '[M+H]⁺',
      assignment: 'ESI+ Protonated Adduct [M+H]⁺',
      note: 'Expected base peak under positive-mode ESI-MS',
    });
    peaks.push({
      position: Number((exactM + 22.9898).toFixed(2)),
      intensity: 24,
      multiplicityOrStrength: '[M+Na]⁺',
      assignment: 'ESI+ Sodiated Adduct [M+Na]⁺',
    });

    // Rational EI fragmentation pathways from detected functional groups
    const addFrag = (loss: number, intensity: number, label: string, assign: string) => {
      const mz = exactM - loss;
      if (mz > 14.5) {
        peaks.push({
          position: Number(mz.toFixed(2)),
          intensity,
          multiplicityOrStrength: `M−${loss}`,
          assignment: assign,
          note: label,
        });
      }
    };

    if (fg.hasEster) addFrag(42, 78, 'Ketene loss (CH₂=C=O)', '[M − CH₂CO]⁺ (e.g., O-acetyl cleavage)');
    if (fg.hasCarboxylicAcid) {
      addFrag(17, 38, 'Hydroxyl loss (•OH)', '[M − OH]⁺ acylium ion');
      addFrag(45, 62, 'Carboxyl loss (•COOH)', '[M − COOH]⁺');
    }
    if (fg.hasCarboxylate) addFrag(44, 65, 'Decarboxylation (CO₂)', '[M − CO₂]⁻');
    if (fg.hasAlcohol || fg.hasPhenol) addFrag(18, 52, 'Dehydration (H₂O)', '[M − H₂O]⁺•');
    if (fg.hasKetone || fg.hasAldehyde || fg.hasAmide) addFrag(28, 48, 'Carbonyl loss (CO)', '[M − CO]⁺•');
    if (fg.hasAliphaticCH && exactM > 32) addFrag(15, 44, 'Methyl loss (•CH₃)', '[M − CH₃]⁺');
    if (fg.hasCarbonChlorine) addFrag(35, 68, 'Chlorine radical loss (•Cl)', '[M − Cl]⁺');
    if (fg.hasCarbonBromine) addFrag(79, 74, 'Bromine radical loss (•Br)', '[M − Br]⁺');
    if (fg.hasImidazole) {
      addFrag(27, 60, 'HCN ring cleavage', '[M − HCN]⁺ (imidazole ring fragmentation)');
    }
    if (fg.hasBenzene && exactM > 82) {
      peaks.push({
        position: 77.04,
        intensity: 34,
        multiplicityOrStrength: 'C₆H₅⁺',
        assignment: 'Phenyl cation [C₆H₅]⁺',
      });
    }
  }

  peaks.sort((a, b) => a.position - b.position);
  const maxMz = Math.max(100, Math.ceil((exactM + 35) / 20) * 20);
  // Stick spectrum curve
  const curveX: number[] = [0];
  const curveY: number[] = [0];
  for (const p of peaks) {
    curveX.push(Number((p.position - 0.15).toFixed(2)), p.position, Number((p.position + 0.15).toFixed(2)));
    curveY.push(0, p.intensity, 0);
  }
  curveX.push(maxMz);
  curveY.push(0);

  return {
    kind: 'ms',
    tier: 'theoretical',
    sourceLabel: 'Theoretical Exact Isotope & Fragmentation',
    referenceCitation: 'IUPAC Atomic Weights & Multinomial Isotope Distribution (EI / ESI+)',
    xLabel: 'm/z',
    yLabel: 'Relative Intensity (%)',
    xMin: 0,
    xMax: maxMz,
    reversedX: false,
    peaks,
    curveX,
    curveY,
  };
}

function buildHNmrSpectrum(doc: ChemDocument, ctx: AtomGraphContext, fg: FunctionalGroupSummary): SpectrumDataBlock {
  const rawSignals: Array<{ ppm: number; hCount: number; mult: string; assignment: string }> = [];

  for (const atom of doc.atoms) {
    const hCount = computeImplicitHydrogens(doc, atom.id);
    if (hCount <= 0) continue;
    const nbs = ctx.adj.get(atom.id) ?? [];
    const isArom = fg.aromaticAtomIds.has(atom.id);
    const inImidazole = fg.imidazoleRingIds.has(atom.id);

    let ppm = 1.25;
    let assignment = 'Aliphatic C–H';
    let mult = 's';

    if (atom.element === 'O') {
      const attachedC = nbs.find((e) => e.neighbor.element === 'C')?.neighbor;
      const isAcid =
        attachedC &&
        (ctx.adj.get(attachedC.id) ?? []).some((e) => e.neighbor.element === 'O' && e.bond.type === 'double');
      const isPhenol = attachedC && fg.aromaticAtomIds.has(attachedC.id);
      if (isAcid) {
        ppm = 11.45;
        assignment = 'Carboxylic acid –COOH';
      } else if (isPhenol) {
        ppm = 6.2;
        assignment = 'Phenolic Ar–OH';
      } else {
        ppm = 3.45;
        assignment = 'Alcohol –OH (exchangeable)';
      }
      mult = 'br s';
    } else if (atom.element === 'N') {
      if (inImidazole) {
        ppm = 11.4;
        assignment = 'Imidazole N1–H (tautomeric exchange)';
        mult = 'br s';
      } else {
        const isAmide = nbs.some(
          (e) =>
            e.neighbor.element === 'C' &&
            (ctx.adj.get(e.neighbor.id) ?? []).some((ce) => ce.neighbor.element === 'O' && ce.bond.type === 'double')
        );
        ppm = isAmide ? 6.1 : 2.15;
        assignment = isAmide ? 'Amide / Urea –NH' : 'Amine –NH';
        mult = 'br s';
      }
    } else if (atom.element === 'C') {
      // Count vicinal H on directly bonded carbons for 3J splitting
      let vicinalH = 0;
      for (const e of nbs) {
        if (e.neighbor.element === 'C') {
          vicinalH += computeImplicitHydrogens(doc, e.neighbor.id);
        }
      }
      mult =
        vicinalH === 0
          ? 's'
          : vicinalH === 1
          ? 'd'
          : vicinalH === 2
          ? 't'
          : vicinalH === 3
          ? 'q'
          : 'm';

      const hasDoubleO = nbs.some((e) => e.neighbor.element === 'O' && e.bond.type === 'double');
      if (hasDoubleO) {
        ppm = 9.76;
        assignment = 'Aldehyde –CHO';
      } else if (inImidazole) {
        const nNeighborCount = nbs.filter((e) => e.neighbor.element === 'N').length;
        if (nNeighborCount >= 2) {
          ppm = 7.72;
          assignment = 'Imidazole C2–H (N–CH=N)';
          mult = 's';
        } else {
          ppm = 7.12;
          assignment = 'Imidazole C4/C5–H';
          mult = 's';
        }
      } else if (isArom) {
        ppm = 7.28;
        assignment = 'Aromatic Ar–H';
        // Substituent deshielding / shielding increments from ortho neighbors
        for (const e of nbs) {
          if (!fg.aromaticAtomIds.has(e.neighbor.id)) continue;
          for (const sub of ctx.adj.get(e.neighbor.id) ?? []) {
            if (fg.aromaticAtomIds.has(sub.neighbor.id)) continue;
            if (sub.neighbor.element === 'C') {
              const isCarbonylSub = (ctx.adj.get(sub.neighbor.id) ?? []).some(
                (ce) => ce.neighbor.element === 'O' && ce.bond.type === 'double'
              );
              if (isCarbonylSub) ppm += 0.65; // -COOH / -COR ortho deshielding
              else ppm -= 0.12; // alkyl
            } else if (sub.neighbor.element === 'O') {
              ppm -= 0.28; // -OH / -OR shielding
            } else if (sub.neighbor.element === 'N') {
              ppm -= 0.35;
            } else if (sub.neighbor.element === 'Cl' || sub.neighbor.element === 'Br') {
              ppm += 0.08;
            }
          }
        }
      } else if (nbs.some((e) => e.neighbor.element === 'C' && e.bond.type === 'double')) {
        ppm = 5.45;
        assignment = 'Alkene =C–H';
      } else if (nbs.some((e) => e.neighbor.element === 'C' && e.bond.type === 'triple')) {
        ppm = 2.45;
        assignment = 'Terminal alkyne ≡C–H';
      } else {
        // sp3 carbon: base + alpha substituent increments
        ppm = hCount === 3 ? 0.92 : hCount === 2 ? 1.32 : 1.65;
        assignment = hCount === 3 ? 'Methyl –CH₃' : hCount === 2 ? 'Methylene –CH₂–' : 'Methine –CH–';
        for (const e of nbs) {
          if (e.neighbor.element === 'O') {
            ppm += 2.35;
            assignment = `α-Oxygen ${assignment} (–O–CH)`;
          } else if (e.neighbor.element === 'N') {
            ppm += 1.95;
            assignment = `α-Nitrogen ${assignment} (–N–CH)`;
          } else if (e.neighbor.element === 'Cl') {
            ppm += 2.45;
            assignment = `α-Chloro ${assignment}`;
          } else if (e.neighbor.element === 'Br') {
            ppm += 2.25;
            assignment = `α-Bromo ${assignment}`;
          } else if (e.neighbor.element === 'C') {
            const nbEdges = ctx.adj.get(e.neighbor.id) ?? [];
            const isCarbonyl = nbEdges.some((ce) => ce.neighbor.element === 'O' && (ce.bond.type === 'double' || ce.bond.type === 'delocalized'));
            const isCarboxylate = nbEdges.filter((ce) => ce.neighbor.element === 'O' && ce.bond.type === 'delocalized').length >= 2;
            if (isCarboxylate) {
              ppm += 1.0;
              assignment = `α-Carboxylate ${assignment} (CH₃COO⁻)`;
            } else if (isCarbonyl) {
              ppm += 1.32;
              assignment = `α-Carbonyl ${assignment} (–CO–CH)`;
            } else if (fg.aromaticAtomIds.has(e.neighbor.id)) {
              ppm += 1.42;
              assignment = `Benzylic ${assignment} (Ar–CH)`;
            }
          }
        }
      }
    }

    rawSignals.push({ ppm: Number(ppm.toFixed(2)), hCount, mult, assignment });
  }

  // Merge equivalent protons within 0.05 ppm & same assignment
  rawSignals.sort((a, b) => b.ppm - a.ppm);
  const merged: Array<{ ppm: number; hCount: number; mult: string; assignment: string }> = [];
  for (const sig of rawSignals) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.ppm - sig.ppm) <= 0.05 && prev.assignment === sig.assignment) {
      prev.hCount += sig.hCount;
    } else {
      merged.push({ ...sig });
    }
  }

  const maxH = Math.max(1, ...merged.map((m) => m.hCount));
  const peaks: SpectrumPeakRow[] = merged.map((m) => ({
    position: m.ppm,
    intensity: Number(((m.hCount / maxH) * 95).toFixed(1)),
    multiplicityOrStrength: m.mult,
    integration: m.hCount,
    assignment: m.assignment,
  }));

  const lor = buildLorentzianCurve(
    peaks.map((p) => ({
      x: p.position,
      height: p.intensity,
      width: p.multiplicityOrStrength.includes('br') ? 0.18 : 0.055,
    })),
    12.5,
    0,
    260,
    false
  );

  return {
    kind: 'h_nmr',
    tier: 'theoretical',
    sourceLabel: 'Theoretical ¹H Increment Prediction',
    referenceCitation: 'Pretsch / Silverstein ¹H-NMR Chemical Shift Increment Rules (CDCl₃ / DMSO-d₆)',
    xLabel: 'Chemical Shift δ (ppm)',
    yLabel: 'Normalized Intensity',
    xMin: 0,
    xMax: 12.5,
    reversedX: true,
    peaks,
    curveX: lor.x,
    curveY: lor.y,
  };
}

function buildCNmrSpectrum(doc: ChemDocument, ctx: AtomGraphContext, fg: FunctionalGroupSummary): SpectrumDataBlock {
  const rawSignals: Array<{ ppm: number; count: number; mult: string; assignment: string }> = [];

  for (const atom of doc.atoms) {
    if (atom.element !== 'C') continue;
    const nbs = ctx.adj.get(atom.id) ?? [];
    const impH = computeImplicitHydrogens(doc, atom.id);
    const isArom = fg.aromaticAtomIds.has(atom.id);
    const inImidazole = fg.imidazoleRingIds.has(atom.id);
    const dept = impH === 3 ? 'CH₃' : impH === 2 ? 'CH₂' : impH === 1 ? 'CH' : 'C(quat)';

    let ppm = 24.0;
    let assignment = `Aliphatic ${dept}`;

    const doubleO = nbs.some((e) => e.neighbor.element === 'O' && e.bond.type === 'double');
    const delocO = nbs.filter((e) => e.neighbor.element === 'O' && e.bond.type === 'delocalized');
    const singleO = nbs.filter((e) => e.neighbor.element === 'O' && e.bond.type === 'single');
    const singleN = nbs.filter((e) => e.neighbor.element === 'N' && e.bond.type === 'single');

    if (delocO.length >= 2) {
      ppm = 181.5;
      assignment = 'Carboxylate C=O (–COO⁻)';
    } else if (doubleO) {
      if (singleO.length >= 1) {
        const isAcid = singleO.some((e) => (ctx.adj.get(e.neighbor.id) ?? []).length === 1);
        ppm = isAcid ? 171.8 : 169.8;
        assignment = isAcid ? 'Carboxylic acid C=O' : 'Ester C=O';
      } else if (singleN.length >= 1) {
        ppm = singleN.length >= 2 ? 160.2 : 165.8;
        assignment = singleN.length >= 2 ? 'Urea C=O' : 'Amide C=O';
      } else if (impH >= 1) {
        ppm = 198.5;
        assignment = 'Aldehyde C=O';
      } else {
        ppm = 206.4;
        assignment = 'Ketone C=O';
      }
    } else if (nbs.some((e) => e.neighbor.element === 'N' && e.bond.type === 'triple')) {
      ppm = 118.2;
      assignment = 'Nitrile C≡N';
    } else if (inImidazole) {
      const nCount = nbs.filter((e) => e.neighbor.element === 'N').length;
      if (nCount >= 2) {
        ppm = 135.4;
        assignment = 'Imidazole C2 (N–CH=N)';
      } else {
        ppm = 121.8;
        assignment = 'Imidazole C4/C5';
      }
    } else if (isArom) {
      ppm = 128.5;
      assignment = impH === 0 ? 'Aromatic ipso C' : 'Aromatic Ar–CH';
      for (const e of nbs) {
        if (fg.aromaticAtomIds.has(e.neighbor.id)) continue;
        if (e.neighbor.element === 'O') ppm += 24.5;
        else if (e.neighbor.element === 'N') ppm += 18.0;
        else if (e.neighbor.element === 'C') ppm += 8.2;
        else if (e.neighbor.element === 'Cl') ppm += 6.2;
        else if (e.neighbor.element === 'Br') ppm -= 5.4;
      }
    } else if (nbs.some((e) => e.neighbor.element === 'C' && e.bond.type === 'double')) {
      ppm = 126.4;
      assignment = `Alkene ${dept}`;
    } else if (nbs.some((e) => e.neighbor.element === 'C' && e.bond.type === 'triple')) {
      ppm = 78.5;
      assignment = `Alkyne ${dept}`;
    } else {
      ppm = impH === 3 ? 16.5 : impH === 2 ? 28.4 : impH === 1 ? 37.2 : 42.0;
      for (const e of nbs) {
        if (e.neighbor.element === 'O') {
          ppm += 42.0;
          assignment = `C–O ${dept}`;
        } else if (e.neighbor.element === 'N') {
          ppm += 26.5;
          assignment = `C–N ${dept}`;
        } else if (e.neighbor.element === 'Cl') {
          ppm += 31.0;
          assignment = `C–Cl ${dept}`;
        } else if (e.neighbor.element === 'Br') {
          ppm += 20.0;
          assignment = `C–Br ${dept}`;
        } else if (e.neighbor.element === 'C') {
          const isCarb = (ctx.adj.get(e.neighbor.id) ?? []).some(
            (ce) => ce.neighbor.element === 'O' && (ce.bond.type === 'double' || ce.bond.type === 'delocalized')
          );
          if (isCarb) {
            ppm += 7.5;
            assignment = `α-Carbonyl ${dept}`;
          }
        }
      }
    }

    rawSignals.push({ ppm: Number(ppm.toFixed(1)), count: 1, mult: dept, assignment });
  }

  rawSignals.sort((a, b) => b.ppm - a.ppm);
  const merged: Array<{ ppm: number; count: number; mult: string; assignment: string }> = [];
  for (const sig of rawSignals) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.ppm - sig.ppm) <= 0.4 && prev.assignment === sig.assignment) {
      prev.count += 1;
    } else {
      merged.push({ ...sig });
    }
  }

  const maxC = Math.max(1, ...merged.map((m) => m.count));
  const peaks: SpectrumPeakRow[] = merged.map((m) => ({
    position: m.ppm,
    intensity: Number((45 + (m.count / maxC) * 52).toFixed(1)),
    multiplicityOrStrength: m.mult,
    integration: m.count,
    assignment: m.assignment,
  }));

  const lor = buildLorentzianCurve(
    peaks.map((p) => ({ x: p.position, height: p.intensity, width: 0.7 })),
    220,
    0,
    240,
    false
  );

  return {
    kind: 'c_nmr',
    tier: 'theoretical',
    sourceLabel: 'Theoretical ¹³C Increment Prediction',
    referenceCitation: 'Pretsch / Silverstein ¹³C-NMR Decoupled Shift Model',
    xLabel: 'Chemical Shift δ (ppm)',
    yLabel: 'Relative Intensity',
    xMin: 0,
    xMax: 220,
    reversedX: true,
    peaks,
    curveX: lor.x,
    curveY: lor.y,
  };
}

function buildIrSpectrum(fg: FunctionalGroupSummary): SpectrumDataBlock {
  const bands: SpectrumPeakRow[] = [];

  if (fg.hasCarboxylicAcid) {
    bands.push({
      position: 3000,
      rangeText: '2500–3300 cm⁻¹',
      intensity: 72,
      multiplicityOrStrength: 's, very br',
      assignment: 'Carboxylic acid O–H stretch (H-bonded dimer)',
    });
    bands.push({
      position: 1710,
      rangeText: '1700–1725 cm⁻¹',
      intensity: 90,
      multiplicityOrStrength: 'vs',
      assignment: 'Carboxylic acid C=O stretch',
    });
  }
  if (fg.hasAlcohol || fg.hasPhenol) {
    bands.push({
      position: 3360,
      rangeText: '3200–3550 cm⁻¹',
      intensity: 80,
      multiplicityOrStrength: 's, br',
      assignment: fg.hasPhenol ? 'Phenolic O–H stretch' : 'Alcohol O–H stretch (H-bonded)',
    });
    bands.push({
      position: fg.hasPhenol ? 1230 : 1060,
      rangeText: fg.hasPhenol ? '1180–1260 cm⁻¹' : '1020–1150 cm⁻¹',
      intensity: 74,
      multiplicityOrStrength: 's',
      assignment: 'C–O stretch',
    });
  }
  if (fg.hasImidazole) {
    bands.push({
      position: 3125,
      rangeText: '3050–3200 cm⁻¹',
      intensity: 66,
      multiplicityOrStrength: 'm–s, br',
      assignment: 'Imidazole N–H & ring C–H stretch',
    });
    bands.push({
      position: 1542,
      rangeText: '1530–1560 cm⁻¹',
      intensity: 78,
      multiplicityOrStrength: 's',
      assignment: 'Imidazole delocalized N–C–N ring stretch',
    });
    bands.push({
      position: 1324,
      rangeText: '1310–1345 cm⁻¹',
      intensity: 68,
      multiplicityOrStrength: 'm–s',
      assignment: 'Imidazole C–N ring vibration',
    });
  } else if (fg.hasAmine || fg.hasAmide) {
    bands.push({
      position: 3380,
      rangeText: '3300–3500 cm⁻¹',
      intensity: 70,
      multiplicityOrStrength: 'm',
      assignment: fg.hasAmide ? 'Amide / Urea N–H stretch' : 'Amine N–H stretch',
    });
  }
  if (fg.hasCarboxylate) {
    bands.push({
      position: 1575,
      rangeText: '1550–1610 cm⁻¹',
      intensity: 90,
      multiplicityOrStrength: 'vs',
      assignment: 'Carboxylate COO⁻ asymmetric stretch',
    });
    bands.push({
      position: 1408,
      rangeText: '1380–1425 cm⁻¹',
      intensity: 72,
      multiplicityOrStrength: 's',
      assignment: 'Carboxylate COO⁻ symmetric stretch',
    });
  }
  if (fg.hasEster) {
    bands.push({
      position: 1745,
      rangeText: '1735–1760 cm⁻¹',
      intensity: 92,
      multiplicityOrStrength: 'vs',
      assignment: 'Ester C=O stretch',
    });
    bands.push({
      position: 1215,
      rangeText: '1160–1250 cm⁻¹',
      intensity: 82,
      multiplicityOrStrength: 's',
      assignment: 'Ester C–O–C asymmetric stretch',
    });
  }
  if (fg.hasAmide) {
    bands.push({
      position: 1665,
      rangeText: '1630–1690 cm⁻¹',
      intensity: 88,
      multiplicityOrStrength: 'vs',
      assignment: 'Amide I (C=O stretch)',
    });
  }
  if (fg.hasKetone) {
    bands.push({
      position: 1715,
      rangeText: '1705–1725 cm⁻¹',
      intensity: 88,
      multiplicityOrStrength: 'vs',
      assignment: 'Ketone C=O stretch',
    });
  }
  if (fg.hasAldehyde) {
    bands.push({
      position: 1728,
      rangeText: '1720–1740 cm⁻¹',
      intensity: 88,
      multiplicityOrStrength: 'vs',
      assignment: 'Aldehyde C=O stretch',
    });
    bands.push({
      position: 2740,
      rangeText: '2700–2820 cm⁻¹',
      intensity: 50,
      multiplicityOrStrength: 'm',
      assignment: 'Aldehyde C–H Fermi doublet',
    });
  }
  if (fg.hasNitrile) {
    bands.push({
      position: 2240,
      rangeText: '2210–2260 cm⁻¹',
      intensity: 75,
      multiplicityOrStrength: 'm–s, sharp',
      assignment: 'Nitrile C≡N stretch',
    });
  }
  if (fg.hasAlkyne) {
    bands.push({
      position: 2140,
      rangeText: '2100–2260 cm⁻¹',
      intensity: 55,
      multiplicityOrStrength: 'w–m',
      assignment: 'Alkyne C≡C stretch',
    });
  }
  if (fg.hasBenzene || fg.hasPyridine) {
    bands.push({
      position: 3055,
      rangeText: '3010–3100 cm⁻¹',
      intensity: 44,
      multiplicityOrStrength: 'w–m',
      assignment: 'Aromatic =C–H stretch',
    });
    bands.push({
      position: 1600,
      rangeText: '1580–1615 cm⁻¹',
      intensity: 64,
      multiplicityOrStrength: 'm–s',
      assignment: 'Aromatic C=C skeletal ring stretch',
    });
    bands.push({
      position: 1485,
      rangeText: '1450–1500 cm⁻¹',
      intensity: 62,
      multiplicityOrStrength: 'm–s',
      assignment: 'Aromatic C=C in-plane ring stretch',
    });
    bands.push({
      position: 755,
      rangeText: '690–860 cm⁻¹',
      intensity: 76,
      multiplicityOrStrength: 's',
      assignment: 'Aromatic C–H out-of-plane bend',
    });
  } else if (fg.hasAlkene) {
    bands.push({
      position: 1648,
      rangeText: '1620–1680 cm⁻¹',
      intensity: 56,
      multiplicityOrStrength: 'm',
      assignment: 'Alkene C=C stretch',
    });
  }
  if (fg.hasAliphaticCH) {
    bands.push({
      position: 2935,
      rangeText: '2850–2970 cm⁻¹',
      intensity: 58,
      multiplicityOrStrength: 'm–s',
      assignment: 'Aliphatic sp³ C–H stretch',
    });
    bands.push({
      position: 1455,
      rangeText: '1370–1470 cm⁻¹',
      intensity: 46,
      multiplicityOrStrength: 'm',
      assignment: 'Aliphatic C–H scissoring / bending',
    });
  }
  if (fg.hasCarbonChlorine) {
    bands.push({
      position: 720,
      rangeText: '600–800 cm⁻¹',
      intensity: 74,
      multiplicityOrStrength: 's',
      assignment: 'C–Cl stretch',
    });
  }
  if (fg.hasCarbonBromine) {
    bands.push({
      position: 590,
      rangeText: '500–650 cm⁻¹',
      intensity: 72,
      multiplicityOrStrength: 's',
      assignment: 'C–Br stretch',
    });
  }
  if (fg.hasMetalCoordination) {
    bands.push({
      position: 485,
      rangeText: '400–600 cm⁻¹',
      intensity: 62,
      multiplicityOrStrength: 'm–s',
      assignment: 'Metal–Ligand (M–X / M–O / M–N) stretch',
    });
  }
  if (bands.length === 0) {
    bands.push({
      position: 1050,
      rangeText: '800–1300 cm⁻¹',
      intensity: 48,
      multiplicityOrStrength: 'm',
      assignment: 'Skeletal fingerprint vibration',
    });
  }

  bands.sort((a, b) => b.position - a.position);
  const lor = buildLorentzianCurve(
    bands.map((b) => ({
      x: b.position,
      height: b.intensity,
      width: b.multiplicityOrStrength.includes('very br')
        ? 220
        : b.multiplicityOrStrength.includes('br')
        ? 110
        : 28,
    })),
    4000,
    400,
    260,
    true
  );

  return {
    kind: 'ir',
    tier: 'reference',
    sourceLabel: 'Reference Band Table · Silverstein / Socrates',
    referenceCitation: 'Silverstein (8th ed.) & Socrates — Infrared Characteristic Group Frequencies',
    xLabel: 'Wavenumber (cm⁻¹)',
    yLabel: 'Transmittance (%T)',
    xMin: 400,
    xMax: 4000,
    reversedX: true,
    peaks: bands,
    curveX: lor.x,
    curveY: lor.y,
  };
}

function buildRamanSpectrum(fg: FunctionalGroupSummary): SpectrumDataBlock {
  const bands: SpectrumPeakRow[] = [];

  if (fg.hasBenzene || fg.hasPyridine) {
    bands.push({
      position: 1002,
      rangeText: '990–1015 cm⁻¹',
      intensity: 95,
      multiplicityOrStrength: 'vs (Raman marker)',
      assignment: 'Aromatic symmetric ring breathing mode',
    });
    bands.push({
      position: 1602,
      rangeText: '1585–1615 cm⁻¹',
      intensity: 76,
      multiplicityOrStrength: 's',
      assignment: 'Aromatic C=C quadrant stretch',
    });
    bands.push({
      position: 3062,
      rangeText: '3040–3080 cm⁻¹',
      intensity: 64,
      multiplicityOrStrength: 'm–s',
      assignment: 'Aromatic C–H symmetric stretch',
    });
  }
  if (fg.hasImidazole) {
    bands.push({
      position: 1262,
      rangeText: '1245–1280 cm⁻¹',
      intensity: 88,
      multiplicityOrStrength: 'vs',
      assignment: 'Imidazole ring breathing & C–H in-plane bend',
    });
    bands.push({
      position: 1148,
      rangeText: '1135–1165 cm⁻¹',
      intensity: 78,
      multiplicityOrStrength: 's',
      assignment: 'Imidazole N–C–N symmetric skeletal mode',
    });
    bands.push({
      position: 1495,
      rangeText: '1480–1515 cm⁻¹',
      intensity: 64,
      multiplicityOrStrength: 'm–s',
      assignment: 'Imidazole ring C=C / C–N stretch',
    });
  }
  if (fg.hasCarboxylate) {
    bands.push({
      position: 1412,
      rangeText: '1395–1430 cm⁻¹',
      intensity: 86,
      multiplicityOrStrength: 'vs (stronger than IR)',
      assignment: 'Carboxylate COO⁻ symmetric stretch',
    });
    bands.push({
      position: 928,
      rangeText: '910–945 cm⁻¹',
      intensity: 68,
      multiplicityOrStrength: 's',
      assignment: 'C–C(OO⁻) skeletal stretch',
    });
  }
  if (fg.hasAlkene) {
    bands.push({
      position: 1652,
      rangeText: '1620–1680 cm⁻¹',
      intensity: 90,
      multiplicityOrStrength: 'vs',
      assignment: 'Alkene C=C stretch (high polarizability)',
    });
  }
  if (fg.hasAlkyne || fg.hasNitrile) {
    bands.push({
      position: fg.hasNitrile ? 2242 : 2135,
      rangeText: fg.hasNitrile ? '2220–2260 cm⁻¹' : '2100–2260 cm⁻¹',
      intensity: 92,
      multiplicityOrStrength: 'vs',
      assignment: fg.hasNitrile ? 'Nitrile C≡N symmetric stretch' : 'Alkyne C≡C stretch',
    });
  }
  if (fg.hasEster || fg.hasCarboxylicAcid || fg.hasKetone || fg.hasAmide) {
    bands.push({
      position: fg.hasEster ? 1742 : fg.hasAmide ? 1662 : 1712,
      rangeText: '1660–1750 cm⁻¹',
      intensity: 52,
      multiplicityOrStrength: 'm (weaker than IR)',
      assignment: 'Carbonyl C=O stretch (IR-complementary)',
    });
  }
  if (fg.hasAliphaticCH) {
    bands.push({
      position: 2930,
      rangeText: '2860–2970 cm⁻¹',
      intensity: 72,
      multiplicityOrStrength: 's',
      assignment: 'Aliphatic C–H symmetric stretch',
    });
  }
  if (fg.hasSulfurBond) {
    bands.push({
      position: 645,
      rangeText: '500–710 cm⁻¹',
      intensity: 88,
      multiplicityOrStrength: 'vs',
      assignment: 'C–S / S–S symmetric stretch',
    });
  }
  if (fg.hasCarbonChlorine || fg.hasCarbonBromine) {
    bands.push({
      position: fg.hasCarbonBromine ? 560 : 685,
      rangeText: fg.hasCarbonBromine ? '510–620 cm⁻¹' : '620–740 cm⁻¹',
      intensity: 85,
      multiplicityOrStrength: 'vs',
      assignment: fg.hasCarbonBromine ? 'C–Br stretch' : 'C–Cl stretch',
    });
  }
  if (fg.hasMetalCoordination) {
    bands.push({
      position: 340,
      rangeText: '150–550 cm⁻¹',
      intensity: 82,
      multiplicityOrStrength: 's',
      assignment: 'Low-frequency Metal–Ligand (M–Cl / M–O) symmetric stretch',
    });
  }
  if (bands.length === 0) {
    bands.push({
      position: 880,
      rangeText: '750–1050 cm⁻¹',
      intensity: 60,
      multiplicityOrStrength: 'm',
      assignment: 'Symmetric skeletal breathing vibration',
    });
  }

  bands.sort((a, b) => a.position - b.position);
  const lor = buildLorentzianCurve(
    bands.map((b) => ({ x: b.position, height: b.intensity, width: 20 })),
    200,
    3600,
    260,
    false
  );

  return {
    kind: 'raman',
    tier: 'reference',
    sourceLabel: 'Reference Band Table · Socrates / Larkin',
    referenceCitation: 'Socrates & Larkin — Infrared and Raman Characteristic Group Frequencies',
    xLabel: 'Raman Shift (cm⁻¹)',
    yLabel: 'Raman Intensity (a.u.)',
    xMin: 200,
    xMax: 3600,
    reversedX: false,
    peaks: bands,
    curveX: lor.x,
    curveY: lor.y,
  };
}

export function predictChemSpectra(doc: ChemDocument): ChemSpectraBundle {
  const analysis = analyzeChemDocument(doc);
  const ctx = buildGraphContext(doc);
  const fg = detectFunctionalGroups(doc);
  const smiles = exportChemDocToSmiles(doc);

  return {
    smiles,
    formula: analysis.hillFormula,
    h_nmr: buildHNmrSpectrum(doc, ctx, fg),
    c_nmr: buildCNmrSpectrum(doc, ctx, fg),
    ms: buildMsSpectrum(doc, fg),
    ir: buildIrSpectrum(fg),
    raman: buildRamanSpectrum(fg),
  };
}

// ============================================================================
// 5. Strict Validation-Gated Bilingual IUPAC Resolution Engine
// ============================================================================

export type IupacSourceTier = 'private_api' | 'pubchem' | 'cactus' | 'local_systematic' | 'rejected';

export interface BilingualIupacResult {
  valid: boolean;
  canonicalEnglish: string | null;
  localizedName: string | null;
  locale: SupportedLocale;
  smiles: string;
  formula: string;
  source: IupacSourceTier;
  validation: ChemValidationResult;
}

interface KnownIupacEntry {
  en: string;
  'zh-TW': string;
  'zh-CN': string;
  ja: string;
}

const KNOWN_IUPAC_BY_FORMULA_AND_HINT: Array<{
  match: (formula: string, fg: FunctionalGroupSummary, doc: ChemDocument, smiles: string) => boolean;
  names: KnownIupacEntry;
}> = [
  {
    match: (f, fg) => f === 'C3H4N2' && fg.hasImidazole,
    names: {
      en: '1H-imidazole',
      'zh-TW': '1H-咪唑',
      'zh-CN': '1H-咪唑',
      ja: '1H-イミダゾール',
    },
  },
  {
    match: (f, fg) => f === 'C2H3O2' && fg.hasCarboxylate,
    names: {
      en: 'acetate',
      'zh-TW': '乙酸根（醋酸根）',
      'zh-CN': '乙酸根（醋酸根）',
      ja: '酢酸イオン（アセタート）',
    },
  },
  {
    match: (f, fg) => f === 'C9H8O4' && fg.hasBenzene && fg.hasEster && fg.hasCarboxylicAcid,
    names: {
      en: '2-acetyloxybenzoic acid',
      'zh-TW': '2-乙醯氧基苯甲酸（阿斯匹靈）',
      'zh-CN': '2-乙酰氧基苯甲酸（阿司匹林）',
      ja: '2-アセトキシ安息香酸（アスピリン）',
    },
  },
  {
    match: (f, _fg, doc) => f === 'C8H10N4O2' && doc.atoms.length === 14,
    names: {
      en: '1,3,7-trimethylpurine-2,6-dione',
      'zh-TW': '1,3,7-三甲基嘌呤-2,6-二酮（咖啡因）',
      'zh-CN': '1,3,7-三甲基嘌呤-2,6-二酮（咖啡因）',
      ja: '1,3,7-トリメチルプリン-2,6-ジオン（カフェイン）',
    },
  },
  {
    match: (f, fg) => f === 'CH4N2O' && fg.hasAmide,
    names: {
      en: 'urea',
      'zh-TW': '尿素（碳醯二胺）',
      'zh-CN': '尿素（碳酰二胺）',
      ja: '尿素（カルバミド）',
    },
  },
  {
    match: (f, fg) => f === 'C9H6O6' && fg.hasBenzene && fg.hasCarboxylicAcid,
    names: {
      en: 'benzene-1,3,5-tricarboxylic acid',
      'zh-TW': '苯-1,3,5-三甲酸（均苯三甲酸）',
      'zh-CN': '苯-1,3,5-三甲酸（均苯三甲酸）',
      ja: 'ベンゼン-1,3,5-トリカルボン酸（トリメシン酸）',
    },
  },
  {
    match: (f, fg) => f === 'C6H6' && fg.hasBenzene,
    names: {
      en: 'benzene',
      'zh-TW': '苯',
      'zh-CN': '苯',
      ja: 'ベンゼン',
    },
  },
  {
    match: (f, fg) => f === 'C10H8' && fg.hasBenzene,
    names: {
      en: 'naphthalene',
      'zh-TW': '萘',
      'zh-CN': '萘',
      ja: 'ナフタレン',
    },
  },
  {
    match: (f, fg, doc) => f === 'C12H10' && fg.hasBenzene && doc.bonds.length === 13,
    names: {
      en: "1,1'-biphenyl",
      'zh-TW': "1,1'-聯苯（聯苯）",
      'zh-CN': "1,1'-联苯（联苯）",
      ja: "1,1'-ビフェニル",
    },
  },
  {
    match: (f, fg, doc) => f === 'C18H14' && fg.hasBenzene && doc.bonds.length === 20,
    names: {
      en: "1,1':4',1''-terphenyl",
      'zh-TW': '聯三苯',
      'zh-CN': '联三苯',
      ja: 'テルフェニル',
    },
  },
  {
    match: (f, fg) => f === 'C7H8' && fg.hasBenzene,
    names: {
      en: 'methylbenzene',
      'zh-TW': '甲苯',
      'zh-CN': '甲苯',
      ja: 'メチルベンゼン（トルエン）',
    },
  },
  {
    match: (f, fg) => f === 'C6H6O' && fg.hasPhenol,
    names: {
      en: 'phenol',
      'zh-TW': '苯酚',
      'zh-CN': '苯酚',
      ja: 'フェノール',
    },
  },
  {
    match: (f, fg) => f === 'C13H18O2' && fg.hasBenzene && fg.hasCarboxylicAcid,
    names: {
      en: '2-[4-(2-methylpropyl)phenyl]propanoic acid',
      'zh-TW': '2-[4-(2-甲基丙基)苯基]丙酸（布洛芬）',
      'zh-CN': '2-[4-(2-甲基丙基)苯基]丙酸（布洛芬）',
      ja: '2-[4-(2-メチルプロピル)フェニル]プロパン酸（イブプロフェン）',
    },
  },
  {
    match: (f, fg) => f === 'C2H6O' && fg.hasAlcohol,
    names: {
      en: 'ethanol',
      'zh-TW': '乙醇',
      'zh-CN': '乙醇',
      ja: 'エタノール',
    },
  },
  {
    match: (f, fg) => f === 'CH4O' && fg.hasAlcohol,
    names: {
      en: 'methanol',
      'zh-TW': '甲醇',
      'zh-CN': '甲醇',
      ja: 'メタノール',
    },
  },
  {
    match: (f, fg) => f === 'C2H4O2' && fg.hasCarboxylicAcid,
    names: {
      en: 'acetic acid',
      'zh-TW': '乙酸',
      'zh-CN': '乙酸',
      ja: '酢酸（エタン酸）',
    },
  },
  {
    match: (f, fg) => f === 'C5H5N' && fg.hasPyridine,
    names: {
      en: 'pyridine',
      'zh-TW': '吡啶',
      'zh-CN': '吡啶',
      ja: 'ピリジン',
    },
  },
  {
    match: (f, fg) => f === 'C6H5Cl' && fg.hasBenzene && fg.hasCarbonChlorine,
    names: {
      en: 'chlorobenzene',
      'zh-TW': '氯苯',
      'zh-CN': '氯苯',
      ja: 'クロロベンゼン',
    },
  },
  {
    match: (f, fg) => f === 'C6H5Br' && fg.hasBenzene && fg.hasCarbonBromine,
    names: {
      en: 'bromobenzene',
      'zh-TW': '溴苯',
      'zh-CN': '溴苯',
      ja: 'ブロモベンゼン',
    },
  },
  {
    match: (f) => f === 'AlCl3',
    names: {
      en: 'aluminum trichloride',
      'zh-TW': '三氯化鋁',
      'zh-CN': '三氯化铝',
      ja: '塩化アルミニウム(III)',
    },
  },
  {
    match: (f) => f === 'H2O',
    names: {
      en: 'oxidane (water)',
      'zh-TW': '水（氧化二氫）',
      'zh-CN': '水（氧化二氢）',
      ja: '水（オキシダン）',
    },
  },
];

const EXACT_EN_TO_LOCAL: Record<string, KnownIupacEntry> = {
  '1h-imidazole': { en: '1H-imidazole', 'zh-TW': '1H-咪唑', 'zh-CN': '1H-咪唑', ja: '1H-イミダゾール' },
  imidazole: { en: '1H-imidazole', 'zh-TW': '1H-咪唑', 'zh-CN': '1H-咪唑', ja: '1H-イミダゾール' },
  acetate: { en: 'acetate', 'zh-TW': '乙酸根', 'zh-CN': '乙酸根', ja: '酢酸イオン' },
  '2-acetyloxybenzoic acid': {
    en: '2-acetyloxybenzoic acid',
    'zh-TW': '2-乙醯氧基苯甲酸',
    'zh-CN': '2-乙酰氧基苯甲酸',
    ja: '2-アセトキシ安息香酸',
  },
  '2-acetoxybenzoic acid': {
    en: '2-acetoxybenzoic acid',
    'zh-TW': '2-乙醯氧基苯甲酸',
    'zh-CN': '2-乙酰氧基苯甲酸',
    ja: '2-アセトキシ安息香酸',
  },
  '1,3,7-trimethylpurine-2,6-dione': {
    en: '1,3,7-trimethylpurine-2,6-dione',
    'zh-TW': '1,3,7-三甲基嘌呤-2,6-二酮',
    'zh-CN': '1,3,7-三甲基嘌呤-2,6-二酮',
    ja: '1,3,7-トリメチルプリン-2,6-ジオン',
  },
  'benzene-1,3,5-tricarboxylic acid': {
    en: 'benzene-1,3,5-tricarboxylic acid',
    'zh-TW': '苯-1,3,5-三甲酸',
    'zh-CN': '苯-1,3,5-三甲酸',
    ja: 'ベンゼン-1,3,5-トリカルボン酸',
  },
  ethanol: { en: 'ethanol', 'zh-TW': '乙醇', 'zh-CN': '乙醇', ja: 'エタノール' },
  methanol: { en: 'methanol', 'zh-TW': '甲醇', 'zh-CN': '甲醇', ja: 'メタノール' },
  'acetic acid': { en: 'acetic acid', 'zh-TW': '乙酸', 'zh-CN': '乙酸', ja: '酢酸' },
  urea: { en: 'urea', 'zh-TW': '尿素', 'zh-CN': '尿素', ja: '尿素' },
  benzene: { en: 'benzene', 'zh-TW': '苯', 'zh-CN': '苯', ja: 'ベンゼン' },
  toluene: { en: 'toluene', 'zh-TW': '甲苯', 'zh-CN': '甲苯', ja: 'トルエン' },
  methylbenzene: { en: 'methylbenzene', 'zh-TW': '甲苯', 'zh-CN': '甲苯', ja: 'メチルベンゼン' },
  phenol: { en: 'phenol', 'zh-TW': '苯酚', 'zh-CN': '苯酚', ja: 'フェノール' },
  naphthalene: { en: 'naphthalene', 'zh-TW': '萘', 'zh-CN': '萘', ja: 'ナフタレン' },
  biphenyl: { en: "1,1'-biphenyl", 'zh-TW': "1,1'-聯苯", 'zh-CN': "1,1'-联苯", ja: "1,1'-ビフェニル" },
  "1,1'-biphenyl": {
    en: "1,1'-biphenyl",
    'zh-TW': "1,1'-聯苯",
    'zh-CN': "1,1'-联苯",
    ja: "1,1'-ビフェニル",
  },
  phenylbenzene: {
    en: "1,1'-biphenyl",
    'zh-TW': "1,1'-聯苯",
    'zh-CN': "1,1'-联苯",
    ja: "1,1'-ビフェニル",
  },
  pyridine: { en: 'pyridine', 'zh-TW': '吡啶', 'zh-CN': '吡啶', ja: 'ピリジン' },
  chlorobenzene: { en: 'chlorobenzene', 'zh-TW': '氯苯', 'zh-CN': '氯苯', ja: 'クロロベンゼン' },
  bromobenzene: { en: 'bromobenzene', 'zh-TW': '溴苯', 'zh-CN': '溴苯', ja: 'ブロモベンゼン' },
  '2-[4-(2-methylpropyl)phenyl]propanoic acid': {
    en: '2-[4-(2-methylpropyl)phenyl]propanoic acid',
    'zh-TW': '2-[4-(2-甲基丙基)苯基]丙酸',
    'zh-CN': '2-[4-(2-甲基丙基)苯基]丙酸',
    ja: '2-[4-(2-メチルプロピル)フェニル]プロパン酸',
  },
};

export function translateIupacEnglishToLocale(englishName: string, locale: SupportedLocale): string {
  const trimmed = englishName.trim();
  if (!trimmed || locale === 'en') return trimmed;
  const exact = EXACT_EN_TO_LOCAL[trimmed.toLowerCase()];
  if (exact) return exact[locale];

  const isTw = locale === 'zh-TW';
  const isJa = locale === 'ja';

  if (isJa) {
    return trimmed
      .replace(/acetyloxy|acetoxy/gi, 'アセトキシ')
      .replace(/benzoic acid/gi, '安息香酸')
      .replace(/tricarboxylic acid/gi, 'トリカルボン酸')
      .replace(/carboxylic acid/gi, 'カルボン酸')
      .replace(/propanoic acid/gi, 'プロパン酸')
      .replace(/butanoic acid/gi, 'ブタン酸')
      .replace(/ethanoic acid|acetic acid/gi, '酢酸')
      .replace(/imidazole/gi, 'イミダゾール')
      .replace(/pyridine/gi, 'ピリジン')
      .replace(/biphenyl/gi, 'ビフェニル')
      .replace(/benzene/gi, 'ベンゼン')
      .replace(/phenyl/gi, 'フェニル')
      .replace(/trimethyl/gi, 'トリメチル')
      .replace(/dimethyl/gi, 'ジメチル')
      .replace(/methyl/gi, 'メチル')
      .replace(/ethyl/gi, 'エチル')
      .replace(/propyl/gi, 'プロピル')
      .replace(/butyl/gi, 'ブチル')
      .replace(/hydroxy/gi, 'ヒドロキシ')
      .replace(/chloro/gi, 'クロロ')
      .replace(/bromo/gi, 'ブロモ')
      .replace(/fluoro/gi, 'フルオロ')
      .replace(/amino/gi, 'アミノ')
      .replace(/methane/gi, 'メタン')
      .replace(/ethane/gi, 'エタン')
      .replace(/propane/gi, 'プロパン')
      .replace(/butane/gi, 'ブタン')
      .replace(/pentane/gi, 'ペンタン')
      .replace(/hexane/gi, 'ヘキサン')
      .replace(/-(\d+)-ol\b/gi, '-$1-オール')
      .replace(/ol\b/gi, 'オール');
  }

  // Traditional Chinese (Taiwan IUPAC convention: 醯 / 羥 / 苯甲酸) vs Simplified Chinese (酰 / 羟)
  return trimmed
    .replace(/acetyloxy|acetoxy/gi, isTw ? '乙醯氧基' : '乙酰氧基')
    .replace(/tricarboxylic acid/gi, '三甲酸')
    .replace(/dicarboxylic acid/gi, '二甲酸')
    .replace(/carboxylic acid/gi, '甲酸')
    .replace(/benzoic acid/gi, '苯甲酸')
    .replace(/methanoic acid|formic acid/gi, '甲酸')
    .replace(/ethanoic acid|acetic acid/gi, '乙酸')
    .replace(/propanoic acid/gi, '丙酸')
    .replace(/butanoic acid/gi, '丁酸')
    .replace(/pentanoic acid/gi, '戊酸')
    .replace(/hexanoic acid/gi, '己酸')
    .replace(/imidazole/gi, '咪唑')
    .replace(/pyridine/gi, '吡啶')
    .replace(/purine/gi, '嘌呤')
    .replace(/naphthalene/gi, '萘')
    .replace(/biphenyl/gi, isTw ? '聯苯' : '联苯')
    .replace(/benzene/gi, '苯')
    .replace(/phenyl/gi, '苯基')
    .replace(/trimethyl/gi, '三甲基')
    .replace(/dimethyl/gi, '二甲基')
    .replace(/methyl/gi, '甲基')
    .replace(/ethyl/gi, '乙基')
    .replace(/propyl/gi, '丙基')
    .replace(/butyl/gi, '丁基')
    .replace(/hydroxy/gi, isTw ? '羥基' : '羟基')
    .replace(/methoxy/gi, '甲氧基')
    .replace(/ethoxy/gi, '乙氧基')
    .replace(/chloro/gi, '氯')
    .replace(/bromo/gi, '溴')
    .replace(/fluoro/gi, '氟')
    .replace(/iodo/gi, '碘')
    .replace(/amino/gi, '胺基')
    .replace(/nitro/gi, '硝基')
    .replace(/propan-(\d+)-ol/gi, '丙-$1-醇')
    .replace(/butan-(\d+)-ol/gi, '丁-$1-醇')
    .replace(/pentan-(\d+)-ol/gi, '戊-$1-醇')
    .replace(/hexan-(\d+)-ol/gi, '己-$1-醇')
    .replace(/propan-(\d+)-one/gi, '丙-$1-酮')
    .replace(/butan-(\d+)-one/gi, '丁-$1-酮')
    .replace(/but-(\d+)-ene/gi, '丁-$1-烯')
    .replace(/prop-(\d+)-ene/gi, '丙-$1-烯')
    .replace(/pent-(\d+)-ene/gi, '戊-$1-烯')
    .replace(/methane/gi, '甲烷')
    .replace(/ethane/gi, '乙烷')
    .replace(/propane/gi, '丙烷')
    .replace(/butane/gi, '丁烷')
    .replace(/pentane/gi, '戊烷')
    .replace(/hexane/gi, '己烷')
    .replace(/heptane/gi, '庚烷')
    .replace(/octane/gi, '辛烷')
    .replace(/ethene/gi, '乙烯')
    .replace(/propene/gi, '丙烯')
    .replace(/ethyne/gi, '乙炔')
    .replace(/propyne/gi, '丙炔')
    .replace(/dione/gi, '二酮')
    .replace(/diol/gi, '二醇');
}

const ALKANE_ROOTS = ['', 'meth', 'eth', 'prop', 'but', 'pent', 'hex', 'hept', 'oct', 'non', 'dec'];

function generateSystematicEnglishIupac(doc: ChemDocument, ctx: AtomGraphContext, fg: FunctionalGroupSummary): string {
  const analysis = analyzeChemDocument(doc);
  const carbons = doc.atoms.filter((a) => a.element === 'C');

  // Acyclic carbon-chain systematic generator (longest C-C chain + principal group + branches)
  if (ctx.rings.length === 0 && carbons.length >= 1 && carbons.length <= 10) {
    const cIds = new Set(carbons.map((c) => c.id));
    // Find longest simple path among carbons
    let longestPath: string[] = [carbons[0].id];
    const dfs = (cur: string, path: string[], visited: Set<string>) => {
      if (path.length > longestPath.length) longestPath = [...path];
      for (const e of ctx.adj.get(cur) ?? []) {
        if (cIds.has(e.neighbor.id) && !visited.has(e.neighbor.id)) {
          visited.add(e.neighbor.id);
          path.push(e.neighbor.id);
          dfs(e.neighbor.id, path, visited);
          path.pop();
          visited.delete(e.neighbor.id);
        }
      }
    };
    for (const c of carbons) {
      dfs(c.id, [c.id], new Set([c.id]));
    }

    const root = ALKANE_ROOTS[longestPath.length] ?? `C${longestPath.length}`;
    const mainSet = new Set(longestPath);

    // Determine principal functional group on main chain and number from closest end
    const getGroupLocants = (order: string[]) => {
      const acidLocs: number[] = [];
      const ohLocs: number[] = [];
      const ketoneLocs: number[] = [];
      const dblLocs: number[] = [];
      const trpLocs: number[] = [];
      const subs: Array<{ loc: number; name: string }> = [];

      order.forEach((cid, idx) => {
        const loc = idx + 1;
        const nbs = ctx.adj.get(cid) ?? [];
        const hasDblO = nbs.some((e) => e.neighbor.element === 'O' && e.bond.type === 'double');
        const hasOH = nbs.some(
          (e) =>
            e.neighbor.element === 'O' &&
            e.bond.type === 'single' &&
            (ctx.adj.get(e.neighbor.id) ?? []).length === 1 &&
            (e.neighbor.charge ?? 0) === 0
        );
        if (hasDblO && hasOH) acidLocs.push(loc);
        else if (hasOH) ohLocs.push(loc);
        else if (hasDblO && loc > 1 && loc < order.length) ketoneLocs.push(loc);

        for (const e of nbs) {
          if (e.neighbor.element === 'Cl') subs.push({ loc, name: 'chloro' });
          else if (e.neighbor.element === 'Br') subs.push({ loc, name: 'bromo' });
          else if (e.neighbor.element === 'F') subs.push({ loc, name: 'fluoro' });
          else if (e.neighbor.element === 'C' && !mainSet.has(e.neighbor.id)) {
            subs.push({ loc, name: 'methyl' });
          }
        }
        if (idx < order.length - 1) {
          const nextId = order[idx + 1];
          const edge = nbs.find((e) => e.neighbor.id === nextId);
          if (edge?.bond.type === 'double') dblLocs.push(loc);
          if (edge?.bond.type === 'triple') trpLocs.push(loc);
        }
      });
      return { acidLocs, ohLocs, ketoneLocs, dblLocs, trpLocs, subs };
    };

    const fwd = getGroupLocants(longestPath);
    const rev = getGroupLocants([...longestPath].reverse());
    const score = (g: ReturnType<typeof getGroupLocants>) =>
      (g.acidLocs[0] ?? 99) * 10000 +
      (g.ohLocs[0] ?? 99) * 1000 +
      (g.ketoneLocs[0] ?? 99) * 100 +
      (g.dblLocs[0] ?? 99) * 10 +
      (g.subs[0]?.loc ?? 99);
    const chosen = score(rev) < score(fwd) ? rev : fwd;

    const prefix = chosen.subs
      .sort((a, b) => a.name.localeCompare(b.name) || a.loc - b.loc)
      .map((s) => (longestPath.length <= 2 && chosen.ohLocs.length === 0 && chosen.acidLocs.length === 0 ? s.name : `${s.loc}-${s.name}`))
      .join('-');

    let stem = `${root}ane`;
    if (chosen.acidLocs.length > 0) {
      stem = longestPath.length === 2 ? 'acetic acid' : `${root}anoic acid`;
    } else if (chosen.ohLocs.length > 0) {
      stem = longestPath.length <= 2 ? `${root}anol` : `${root}an-${chosen.ohLocs[0]}-ol`;
    } else if (chosen.ketoneLocs.length > 0) {
      stem = `${root}an-${chosen.ketoneLocs[0]}-one`;
    } else if (chosen.trpLocs.length > 0) {
      stem = longestPath.length <= 3 ? `${root}yne` : `${root}-${chosen.trpLocs[0]}-yne`;
    } else if (chosen.dblLocs.length > 0) {
      stem = longestPath.length <= 3 ? `${root}ene` : `${root}-${chosen.dblLocs[0]}-ene`;
    }

    return prefix ? `${prefix}${prefix.endsWith('-') ? '' : ''}${stem}` : stem;
  }

  // Ring-containing fallback descriptive systematic label
  if (fg.hasImidazole) return `substituted 1H-imidazole (${analysis.hillFormula})`;
  if (fg.hasBenzene && fg.hasCarboxylicAcid) return `substituted benzoic acid (${analysis.hillFormula})`;
  if (fg.hasBenzene && fg.hasPhenol) return `substituted phenol (${analysis.hillFormula})`;
  if (fg.hasBenzene) return `substituted benzene (${analysis.hillFormula})`;
  if (ctx.rings.length === 1 && carbons.length === ctx.rings[0].length) {
    const r = ALKANE_ROOTS[ctx.rings[0].length];
    if (r) return `cyclo${r}ane`;
  }

  return `${doc.name && doc.name !== 'Untitled Structure' ? doc.name : analysis.hillFormula}`;
}

export function resolveBilingualIupac(
  docOrSmiles: ChemDocument | string,
  locale: SupportedLocale = 'zh-TW',
  externalCanonicalEnglish?: string | null,
  externalSource?: Exclude<IupacSourceTier, 'rejected' | 'local_systematic'>
): BilingualIupacResult {
  const doc =
    typeof docOrSmiles === 'string'
      ? parseSmilesToChemDoc(docOrSmiles)
      : docOrSmiles;

  const validation = validateChemStructure(doc);
  const analysis = analyzeChemDocument(doc);
  const smiles = exportChemDocToSmiles(doc);

  // HARD GATE: Never fabricate an IUPAC name when chemical valence/structure is invalid
  if (!validation.valid) {
    return {
      valid: false,
      canonicalEnglish: null,
      localizedName: null,
      locale,
      smiles,
      formula: analysis.hillFormula,
      source: 'rejected',
      validation,
    };
  }

  if (externalCanonicalEnglish && externalCanonicalEnglish.trim()) {
    const enName = externalCanonicalEnglish.trim();
    return {
      valid: true,
      canonicalEnglish: enName,
      localizedName: translateIupacEnglishToLocale(enName, locale),
      locale,
      smiles,
      formula: analysis.hillFormula,
      source: externalSource ?? 'pubchem',
      validation,
    };
  }

  const ctx = buildGraphContext(doc);
  const fg = detectFunctionalGroups(doc);
  for (const item of KNOWN_IUPAC_BY_FORMULA_AND_HINT) {
    if (item.match(analysis.hillFormula, fg, doc, smiles)) {
      return {
        valid: true,
        canonicalEnglish: item.names.en,
        localizedName: item.names[locale],
        locale,
        smiles,
        formula: analysis.hillFormula,
        source: 'local_systematic',
        validation,
      };
    }
  }

  const enName = generateSystematicEnglishIupac(doc, ctx, fg);
  return {
    valid: true,
    canonicalEnglish: enName,
    localizedName: translateIupacEnglishToLocale(enName, locale),
    locale,
    smiles,
    formula: analysis.hillFormula,
    source: 'local_systematic',
    validation,
  };
}

export function createInvalidFiveValentCarbonTestDoc(): ChemDocument {
  // Helper for deterministic validation testing (central C bonded to 5 carbons -> bondOrderSum = 5 > 4)
  return {
    id: 'invalid-c5-doc',
    name: 'Invalid Pentavalent Carbon',
    style: 'acs-1996',
    atoms: [
      { id: 'c-center', element: 'C', x: 320, y: 195 },
      { id: 'c-1', element: 'C', x: 320, y: 155 },
      { id: 'c-2', element: 'C', x: 358, y: 183 },
      { id: 'c-3', element: 'C', x: 344, y: 228 },
      { id: 'c-4', element: 'C', x: 296, y: 228 },
      { id: 'c-5', element: 'C', x: 282, y: 183 },
    ],
    bonds: [
      { id: 'b-1', from: 'c-center', to: 'c-1', type: 'single' },
      { id: 'b-2', from: 'c-center', to: 'c-2', type: 'single' },
      { id: 'b-3', from: 'c-center', to: 'c-3', type: 'single' },
      { id: 'b-4', from: 'c-center', to: 'c-4', type: 'single' },
      { id: 'b-5', from: 'c-center', to: 'c-5', type: 'single' },
    ],
    arrows: [],
    brackets: [],
    labels: [],
  };
}

export { getAtomBondOrderSum, bondTypeToOrder };
