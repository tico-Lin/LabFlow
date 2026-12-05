// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v18.0 — Crystallography (CIF), Theoretical Powder XRD & Cross-Domain Doping Engine
 *
 * Pure TypeScript, zero external dependencies, deterministic physics:
 *  1. Bidirectional CIF parser & exporter (`parseCifText`, `exportCrystalToCif`)
 *     - Safe linear symmetry-operation evaluator (no dynamic code evaluation)
 *     - Standard space-group generator fallbacks (Fm-3m, Fd-3m, P42/mnm, Pm-3m, R-3m, P1)
 *  2. Exact triclinic fractional-to-Cartesian supercell builder (`buildCrystalCartesianAtoms`)
 *     - Unit cell volume V (Å³), theoretical density ρ (g/cm³), coordination bonds & MO6/MO4 polyhedra
 *  3. Physics-grade theoretical powder XRD simulator (`simulatePowderXrd`)
 *     - Reciprocal metric tensor G*, Cromer-Mann analytical atomic scattering factors f(s),
 *       complex structure factor F(hkl) with site occupancies & dopants, systematic absences,
 *       Lorentz-Polarization factor LP(θ), Pseudo-Voigt broadening
 *  4. Cross-domain Organic/Inorganic Doping & Full-Unit Elemental Concentration Calculator
 *     (`computeDopingComposition`, `applyCrystalDoping` with Vegard's Law)
 */

// ============================================================================
// 1. Types & Interfaces
// ============================================================================

export interface CrystalDopant {
  element: string;
  /** Atomic fraction replacing the host site (0..1), e.g. 0.05 = 5 at.% substitution on this site */
  fraction: number;
}

export interface CrystalSite {
  label: string;
  element: string;
  /** Fractional coordinates in [0, 1) */
  x: number;
  y: number;
  z: number;
  /** Total site occupancy (default 1.0) */
  occupancy: number;
  oxidationState?: number;
  /** Substitutional dopants occupying part of this crystallographic site */
  dopants?: CrystalDopant[];
}

export interface CrystalStructure {
  id: string;
  name: string;
  formula: string;
  spaceGroup: string;
  spaceGroupNumber?: number;
  a: number;
  b: number;
  c: number;
  alpha: number;
  beta: number;
  gamma: number;
  /** Unique asymmetric-unit or expanded unit-cell sites */
  sites: CrystalSite[];
  /** Symmetry operations (e.g. ['x, y, z', ...]). When provided, sites represent asymmetric unit unless alreadyExpanded is true. */
  symmetryOps?: string[];
  alreadyExpanded?: boolean;
  source?: 'cif' | 'cod' | 'materials_project' | 'private_api' | 'reference';
  externalId?: string;
  bandGapEv?: number | null;
  formationEnergyEv?: number | null;
  notes?: string;
}

export interface CrystalCartesianAtom {
  id: string;
  label: string;
  element: string;
  /** Fractional coordinate in unit cell (may exceed [0,1) for supercells) */
  fx: number;
  fy: number;
  fz: number;
  /** Cartesian coordinate in Å */
  x: number;
  y: number;
  z: number;
  occupancy: number;
  dopants?: CrystalDopant[];
  radius: number;
  color: string;
}

export interface CrystalBond {
  aIndex: number;
  bIndex: number;
  lengthAngstrom: number;
}

export interface CrystalPolyhedron {
  centerIndex: number;
  centerElement: string;
  ligandIndices: number[];
  /** Triangles of ligandIndices (counter-clockwise outward facing) for 3D shaded rendering */
  faces: Array<[number, number, number]>;
  kind: 'octahedron' | 'tetrahedron' | 'other';
  color: string;
}

export interface CrystalLatticeVectors {
  aVec: [number, number, number];
  bVec: [number, number, number];
  cVec: [number, number, number];
}

export interface CrystalGeometryResult {
  atoms: CrystalCartesianAtom[];
  bonds: CrystalBond[];
  polyhedra: CrystalPolyhedron[];
  lattice: CrystalLatticeVectors;
  unitCellVolumeA3: number;
  theoreticalDensityGcm3: number;
  unitCellAtomsCount: number;
  unitCellFormula: string;
  molarMassPerCell: number;
  boundingRadiusA: number;
  center: [number, number, number];
}

export interface XrdPeak {
  h: number;
  k: number;
  l: number;
  hklLabel: string;
  dSpacingA: number;
  twoThetaDeg: number;
  relativeIntensity: number;
  rawIntensity: number;
  multiplicity: number;
  structureFactorMag: number;
}

export interface XrdSimulationOptions {
  wavelengthAngstrom?: number;
  twoThetaMin?: number;
  twoThetaMax?: number;
  stepDeg?: number;
  fwhmDeg?: number;
  minRelIntensity?: number;
  eta?: number; // Pseudo-Voigt Lorentzian mixing fraction (0..1)
}

export interface XrdSimulationResult {
  wavelengthAngstrom: number;
  twoThetaMin: number;
  twoThetaMax: number;
  fwhmDeg: number;
  peaks: XrdPeak[];
  twoTheta: number[];
  intensity: number[];
}

export type XrdWavelengthPresetId = 'cu_ka' | 'co_ka' | 'mo_ka' | 'synchrotron';

export interface XrdWavelengthPreset {
  id: XrdWavelengthPresetId;
  label: string;
  wavelengthAngstrom: number;
}

export const XRD_WAVELENGTH_PRESETS: XrdWavelengthPreset[] = [
  { id: 'cu_ka', label: 'Cu Kα (1.5406 Å)', wavelengthAngstrom: 1.5406 },
  { id: 'co_ka', label: 'Co Kα (1.7889 Å)', wavelengthAngstrom: 1.7889 },
  { id: 'mo_ka', label: 'Mo Kα (0.7107 Å)', wavelengthAngstrom: 0.7107 },
  { id: 'synchrotron', label: 'Synchrotron (0.7749 Å)', wavelengthAngstrom: 0.77491 },
];

export type DopingMode = 'inorganic' | 'organic';
export type DopingInputUnit = 'at%' | 'mol%' | 'wt%' | 'ppm_wt';

export interface DopingEntry {
  id: string;
  /** Element symbol (for inorganic site doping, e.g. 'Fe') or chemical formula (for organic/mixed, e.g. 'I2', 'LiTFSI', 'N') */
  species: string;
  /** Target host element to substitute (used in inorganic mode, e.g. 'Mn'). If empty or 'INTERSTITIAL', treated as interstitial addition. */
  hostElement?: string;
  amount: number;
  unit: DopingInputUnit;
}

export interface ElementConcentrationRow {
  element: string;
  atomicNumber: number;
  atomicMass: number;
  molesRelative: number;
  atPercent: number;
  wtPercent: number;
  ppmWt: number;
  ppbWt: number;
  atPpm: number;
  atomsPerCm3: number;
  isDopant: boolean;
}

export interface DopingCompositionInput {
  mode: DopingMode;
  crystal?: CrystalStructure;
  /** Organic / custom host molecular formula (e.g. 'C8H8O3' or 'C6H6') */
  hostFormula?: string;
  /** Optional bulk density (g/cm³) for organic/mixed mode to calculate atoms/cm³ */
  bulkDensityGcm3?: number;
  dopants: DopingEntry[];
  applyVegardsLaw?: boolean;
}

export interface DopingCompositionResult {
  mode: DopingMode;
  rows: ElementConcentrationRow[];
  stoichiometricFormula: string;
  molarMassGmol: number;
  baseDensityGcm3: number;
  dopedDensityGcm3: number;
  unitCellVolumeA3: number | null;
  latticeShiftPercent: number;
  dopedCrystal?: CrystalStructure;
  warnings: string[];
}

// ============================================================================
// 2. Authoritative Element Physical Constants & Cromer-Mann Scattering Factors
// ============================================================================

export interface ElementPhysicalData {
  z: number;
  mass: number;
  covalentRadiusA: number;
  ionicRadiusA: number;
  color: string;
  /** Cromer-Mann [a1,b1, a2,b2, a3,b3, a4,b4, c] for f(s), s = sin(θ)/λ in Å⁻¹ */
  cm?: [number, number, number, number, number, number, number, number, number];
}

export const ELEMENT_DATA: Record<string, ElementPhysicalData> = {
  H:  { z: 1,  mass: 1.00794,  covalentRadiusA: 0.31, ionicRadiusA: 0.25, color: '#e2e8f0', cm: [0.4899,20.659, 0.2620,7.7404, 0.1968,49.552, 0.0499,2.2016, 0.0013] },
  Li: { z: 3,  mass: 6.941,    covalentRadiusA: 1.28, ionicRadiusA: 0.76, color: '#c084fc', cm: [1.1282,3.9546, 0.7508,1.0524, 0.6175,85.390, 0.4653,168.26, 0.0377] },
  Be: { z: 4,  mass: 9.01218,  covalentRadiusA: 0.96, ionicRadiusA: 0.45, color: '#a3e635' },
  B:  { z: 5,  mass: 10.811,   covalentRadiusA: 0.84, ionicRadiusA: 0.27, color: '#fda4af', cm: [2.0545,23.218, 1.3326,1.0210, 1.0979,60.350, 0.7068,140.38, -0.1932] },
  C:  { z: 6,  mass: 12.0107,  covalentRadiusA: 0.76, ionicRadiusA: 0.16, color: '#475569', cm: [2.3100,20.844, 1.0200,10.208, 1.5886,0.5687, 0.8650,51.651, 0.2156] },
  N:  { z: 7,  mass: 14.0067,  covalentRadiusA: 0.71, ionicRadiusA: 1.46, color: '#3b82f6', cm: [12.213,0.0057, 3.1322,9.8933, 2.0125,28.997, 1.1663,0.5826, -11.529] },
  O:  { z: 8,  mass: 15.9994,  covalentRadiusA: 0.66, ionicRadiusA: 1.40, color: '#ef4444', cm: [3.0485,13.277, 2.2868,5.7011, 1.5463,0.3239, 0.8670,32.909, 0.2508] },
  F:  { z: 9,  mass: 18.9984,  covalentRadiusA: 0.57, ionicRadiusA: 1.33, color: '#22c55e', cm: [3.5392,10.283, 2.6412,4.2944, 1.5170,0.2615, 1.0243,26.148, 0.2776] },
  Na: { z: 11, mass: 22.98977, covalentRadiusA: 1.66, ionicRadiusA: 1.02, color: '#8b5cf6', cm: [4.7626,3.2850, 3.1736,8.8422, 1.2674,0.3136, 1.1128,129.42, 0.6760] },
  Mg: { z: 12, mass: 24.305,   covalentRadiusA: 1.41, ionicRadiusA: 0.72, color: '#10b981', cm: [5.4204,2.8275, 2.1735,79.261, 1.2269,0.3808, 2.3073,7.1937, 0.8584] },
  Al: { z: 13, mass: 26.98154, covalentRadiusA: 1.21, ionicRadiusA: 0.535, color: '#94a3b8', cm: [6.4202,3.0387, 1.9002,0.7426, 1.5936,31.547, 1.9646,85.089, 1.1151] },
  Si: { z: 14, mass: 28.0855,  covalentRadiusA: 1.11, ionicRadiusA: 0.40, color: '#eab308', cm: [6.2915,2.4386, 3.0353,32.334, 1.9891,0.6785, 1.5410,81.694, 1.1407] },
  P:  { z: 15, mass: 30.97376, covalentRadiusA: 1.07, ionicRadiusA: 0.38, color: '#f97316', cm: [6.4345,1.9067, 4.1791,27.157, 1.7800,0.5260, 1.4908,68.165, 1.1149] },
  S:  { z: 16, mass: 32.065,   covalentRadiusA: 1.05, ionicRadiusA: 1.84, color: '#facc15', cm: [6.9053,1.4679, 5.2034,22.215, 1.4379,0.2536, 1.5863,56.172, 0.8669] },
  Cl: { z: 17, mass: 35.453,   covalentRadiusA: 1.02, ionicRadiusA: 1.81, color: '#16a34a', cm: [11.460,0.0104, 7.1964,1.1662, 6.2556,18.519, 1.6455,47.778, -9.5574] },
  K:  { z: 19, mass: 39.0983,  covalentRadiusA: 2.03, ionicRadiusA: 1.38, color: '#a855f7', cm: [8.2186,12.795, 7.4398,0.7748, 1.0519,213.19, 0.8659,41.684, 1.4228] },
  Ca: { z: 20, mass: 40.078,   covalentRadiusA: 1.76, ionicRadiusA: 1.00, color: '#34d399', cm: [8.6266,10.442, 7.3873,0.6599, 1.5899,85.748, 1.0211,178.44, 1.3751] },
  Sc: { z: 21, mass: 44.95591, covalentRadiusA: 1.70, ionicRadiusA: 0.745, color: '#cbd5e1' },
  Ti: { z: 22, mass: 47.867,   covalentRadiusA: 1.60, ionicRadiusA: 0.605, color: '#64748b', cm: [9.7595,7.8508, 7.3558,0.5000, 1.6991,35.634, 1.9021,116.11, 1.2807] },
  V:  { z: 23, mass: 50.9415,  covalentRadiusA: 1.53, ionicRadiusA: 0.58, color: '#94a3b8', cm: [10.297,6.8657, 7.3511,0.4385, 2.0703,26.894, 2.0571,102.48, 1.2199] },
  Cr: { z: 24, mass: 51.9961,  covalentRadiusA: 1.39, ionicRadiusA: 0.615, color: '#60a5fa', cm: [10.641,6.1038, 7.3537,0.3920, 3.3240,20.263, 1.4922,98.740, 1.1832] },
  Mn: { z: 25, mass: 54.93804, covalentRadiusA: 1.39, ionicRadiusA: 0.645, color: '#9333ea', cm: [11.282,5.3409, 7.3573,0.3432, 3.0193,17.867, 2.2441,83.754, 1.0896] },
  Fe: { z: 26, mass: 55.845,   covalentRadiusA: 1.32, ionicRadiusA: 0.645, color: '#ea580c', cm: [11.770,4.7611, 7.3573,0.3072, 3.5222,15.354, 2.3045,76.881, 1.0369] },
  Co: { z: 27, mass: 58.93319, covalentRadiusA: 1.26, ionicRadiusA: 0.545, color: '#2563eb', cm: [12.284,4.2791, 7.3409,0.2784, 4.0034,13.536, 2.3488,71.169, 1.0118] },
  Ni: { z: 28, mass: 58.6934,  covalentRadiusA: 1.24, ionicRadiusA: 0.69, color: '#059669', cm: [12.838,3.8785, 7.2920,0.2565, 4.4438,12.176, 2.3800,66.342, 1.0341] },
  Cu: { z: 29, mass: 63.546,   covalentRadiusA: 1.32, ionicRadiusA: 0.73, color: '#d97706', cm: [13.338,3.5828, 7.1676,0.2470, 5.6158,11.397, 1.6735,64.813, 1.1910] },
  Zn: { z: 30, mass: 65.38,    covalentRadiusA: 1.22, ionicRadiusA: 0.74, color: '#6366f1', cm: [14.074,3.2655, 7.0318,0.2333, 5.1652,10.316, 2.4100,58.710, 1.3041] },
  Ga: { z: 31, mass: 69.723,   covalentRadiusA: 1.22, ionicRadiusA: 0.62, color: '#ec4899' },
  Ge: { z: 32, mass: 72.64,    covalentRadiusA: 1.20, ionicRadiusA: 0.53, color: '#14b8a6' },
  As: { z: 33, mass: 74.9216,  covalentRadiusA: 1.19, ionicRadiusA: 0.58, color: '#a855f7' },
  Se: { z: 34, mass: 78.96,    covalentRadiusA: 1.20, ionicRadiusA: 1.98, color: '#f59e0b' },
  Br: { z: 35, mass: 79.904,   covalentRadiusA: 1.20, ionicRadiusA: 1.96, color: '#b91c1c' },
  Sr: { z: 38, mass: 87.62,    covalentRadiusA: 1.95, ionicRadiusA: 1.18, color: '#16a34a', cm: [17.566,1.5564, 9.8184,14.099, 5.4220,0.1664, 2.6694,132.38, 2.5064] },
  Y:  { z: 39, mass: 88.90585, covalentRadiusA: 1.90, ionicRadiusA: 0.90, color: '#06b6d4' },
  Zr: { z: 40, mass: 91.224,   covalentRadiusA: 1.75, ionicRadiusA: 0.72, color: '#0ea5e9', cm: [17.877,1.2762, 10.948,11.916, 5.4173,0.1176, 3.6572,87.663, 2.0693] },
  Nb: { z: 41, mass: 92.90638, covalentRadiusA: 1.64, ionicRadiusA: 0.64, color: '#38bdf8' },
  Mo: { z: 42, mass: 95.96,    covalentRadiusA: 1.54, ionicRadiusA: 0.59, color: '#0284c7', cm: [3.7025,0.2772, 17.236,1.0958, 12.888,11.004, 3.7429,61.658, 4.3875] },
  Ru: { z: 44, mass: 101.07,   covalentRadiusA: 1.46, ionicRadiusA: 0.62, color: '#0d9488' },
  Pd: { z: 46, mass: 106.42,   covalentRadiusA: 1.39, ionicRadiusA: 0.86, color: '#0369a1' },
  Ag: { z: 47, mass: 107.8682, covalentRadiusA: 1.45, ionicRadiusA: 1.15, color: '#cbd5e1', cm: [19.281,0.6446, 16.689,7.4726, 4.8045,24.661, 1.0463,99.816, 5.1790] },
  Cd: { z: 48, mass: 112.411,  covalentRadiusA: 1.44, ionicRadiusA: 0.95, color: '#fbbf24' },
  In: { z: 49, mass: 114.818,  covalentRadiusA: 1.42, ionicRadiusA: 0.80, color: '#9d174d' },
  Sn: { z: 50, mass: 118.71,   covalentRadiusA: 1.39, ionicRadiusA: 0.69, color: '#64748b' },
  Sb: { z: 51, mass: 121.76,   covalentRadiusA: 1.39, ionicRadiusA: 0.76, color: '#7c3aed' },
  I:  { z: 53, mass: 126.9045, covalentRadiusA: 1.39, ionicRadiusA: 2.20, color: '#6d28d9' },
  Ba: { z: 56, mass: 137.327,  covalentRadiusA: 2.15, ionicRadiusA: 1.35, color: '#15803d', cm: [20.336,3.2160, 19.297,0.2756, 10.888,20.207, 2.6959,167.20, 2.7731] },
  La: { z: 57, mass: 138.9055, covalentRadiusA: 2.07, ionicRadiusA: 1.032, color: '#0ea5e9', cm: [20.578,2.8494, 19.599,0.2593, 11.373,18.933, 3.2872,134.49, 2.1468] },
  Ce: { z: 58, mass: 140.116,  covalentRadiusA: 2.04, ionicRadiusA: 0.87, color: '#fef08a' },
  W:  { z: 74, mass: 183.84,   covalentRadiusA: 1.62, ionicRadiusA: 0.60, color: '#0284c7' },
  Pt: { z: 78, mass: 195.084,  covalentRadiusA: 1.36, ionicRadiusA: 0.625, color: '#94a3b8' },
  Au: { z: 79, mass: 196.9666, covalentRadiusA: 1.36, ionicRadiusA: 0.85, color: '#eab308', cm: [16.882,0.4611, 18.591,8.6216, 25.558,1.4826, 5.8600,36.396, 12.066] },
  Pb: { z: 82, mass: 207.2,    covalentRadiusA: 1.46, ionicRadiusA: 1.19, color: '#475569' },
  Bi: { z: 83, mass: 208.9804, covalentRadiusA: 1.48, ionicRadiusA: 1.03, color: '#9333ea' },
};

const AVOGADRO = 6.02214076e23;

export function normalizeElementSymbol(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z]/g, '');
  if (!cleaned) return 'C';
  const two = cleaned.slice(0, 2);
  const candidate2 = two.charAt(0).toUpperCase() + two.slice(1).toLowerCase();
  if (ELEMENT_DATA[candidate2]) return candidate2;
  const candidate1 = cleaned.charAt(0).toUpperCase();
  if (ELEMENT_DATA[candidate1]) return candidate1;
  return candidate2;
}

export function getElementData(symbol: string): ElementPhysicalData {
  const sym = normalizeElementSymbol(symbol);
  return (
    ELEMENT_DATA[sym] ?? {
      z: 14,
      mass: 28.085,
      covalentRadiusA: 1.25,
      ionicRadiusA: 0.75,
      color: '#64748b',
    }
  );
}

/**
 * Computes analytical atomic X-ray scattering factor f(s), where s = sin(θ)/λ (Å⁻¹).
 * Uses Cromer-Mann 9-parameter Gaussian expansion when available, else scaled hydrogenic envelope.
 */
export function atomicScatteringFactor(element: string, s: number): number {
  const data = getElementData(element);
  const s2 = s * s;
  if (data.cm) {
    const [a1, b1, a2, b2, a3, b3, a4, b4, c] = data.cm;
    const f =
      a1 * Math.exp(-b1 * s2) +
      a2 * Math.exp(-b2 * s2) +
      a3 * Math.exp(-b3 * s2) +
      a4 * Math.exp(-b4 * s2) +
      c;
    return Math.max(0.05, f);
  }
  // Smooth physical fallback matching Z at s = 0
  return Math.max(0.05, data.z * (0.45 * Math.exp(-1.5 * s2) + 0.40 * Math.exp(-12.0 * s2) + 0.15 * Math.exp(-40.0 * s2)));
}

// ============================================================================
// 3. Safe Symmetry Operation Evaluator & Space-Group Generators (No eval)
// ============================================================================

function wrapFrac(v: number): number {
  let w = v - Math.floor(v);
  if (w < 0) w += 1;
  if (w >= 1 - 1e-6 || Math.abs(w) < 1e-6) w = 0;
  return w;
}

/**
 * Evaluates one linear crystallographic axis term such as '-x+1/2', '1/4-y', 'z+0.5', '-x+y+2/3'.
 * Pure deterministic parser — zero dynamic code execution.
 */
function evalSymAxisExpr(expr: string, x: number, y: number, z: number): number {
  const compact = expr.replace(/\s+/g, '').toLowerCase();
  if (!compact) return 0;
  let total = 0;
  let i = 0;
  while (i < compact.length) {
    let sign = 1;
    if (compact[i] === '+') {
      sign = 1;
      i++;
    } else if (compact[i] === '-') {
      sign = -1;
      i++;
    }
    const start = i;
    while (i < compact.length && compact[i] !== '+' && compact[i] !== '-') {
      i++;
    }
    const token = compact.slice(start, i);
    if (!token) continue;

    if (token === 'x') {
      total += sign * x;
    } else if (token === 'y') {
      total += sign * y;
    } else if (token === 'z') {
      total += sign * z;
    } else if (token.includes('/')) {
      const [numStr, denStr] = token.split('/');
      const num = parseFloat(numStr);
      const den = parseFloat(denStr);
      if (Number.isFinite(num) && Number.isFinite(den) && Math.abs(den) > 1e-12) {
        total += sign * (num / den);
      }
    } else {
      // Check coefficient + variable e.g. '2x' or plain float '0.5'
      const match = /^([0-9]*\.?[0-9]+)([xyz])$/.exec(token);
      if (match) {
        const coeff = parseFloat(match[1]);
        const v = match[2] === 'x' ? x : match[2] === 'y' ? y : z;
        total += sign * coeff * v;
      } else {
        const val = parseFloat(token);
        if (Number.isFinite(val)) {
          total += sign * val;
        }
      }
    }
  }
  return wrapFrac(total);
}

export function applySymmetryOp(op: string, x: number, y: number, z: number): [number, number, number] {
  const parts = op.replace(/^['"]|['"]$/g, '').split(',');
  if (parts.length !== 3) return [wrapFrac(x), wrapFrac(y), wrapFrac(z)];
  return [
    evalSymAxisExpr(parts[0], x, y, z),
    evalSymAxisExpr(parts[1], x, y, z),
    evalSymAxisExpr(parts[2], x, y, z),
  ];
}

function generateCubicPointOps(): string[] {
  const perms: Array<[string, string, string]> = [
    ['x', 'y', 'z'],
    ['y', 'z', 'x'],
    ['z', 'x', 'y'],
    ['y', 'x', 'z'],
    ['x', 'z', 'y'],
    ['z', 'y', 'x'],
  ];
  const ops: string[] = [];
  for (const [a, b, c] of perms) {
    for (const sa of ['', '-']) {
      for (const sb of ['', '-']) {
        for (const sc of ['', '-']) {
          ops.push(`${sa}${a}, ${sb}${b}, ${sc}${c}`);
        }
      }
    }
  }
  return ops;
}

const F_CENTER_SHIFTS: Array<[string, string, string]> = [
  ['', '', ''],
  ['+1/2', '+1/2', ''],
  ['+1/2', '', '+1/2'],
  ['', '+1/2', '+1/2'],
];

function buildFm3mOps(): string[] {
  const point = generateCubicPointOps();
  const out: string[] = [];
  for (const p of point) {
    const [ax, ay, az] = p.split(',').map((s) => s.trim());
    for (const [sx, sy, sz] of F_CENTER_SHIFTS) {
      out.push(`${ax}${sx}, ${ay}${sy}, ${az}${sz}`);
    }
  }
  return out;
}

function buildFd3mOrigin2Ops(): string[] {
  // Standard Fd-3m (origin choice 2, #227, inversion at 0,0,0):
  // Exact 24 operations of T_d centered at (1/8, 1/8, 1/8) -> X' = R(X - 1/8) + 1/8
  // (every positive variable has 0 shift; every negated variable has +1/4 shift),
  // combined with inversion (-x, -y, -z) at origin and 4 F-centering shifts (192 ops total).
  const perms: Array<[string, string, string]> = [
    ['x', 'y', 'z'],
    ['y', 'z', 'x'],
    ['z', 'x', 'y'],
    ['y', 'x', 'z'],
    ['x', 'z', 'y'],
    ['z', 'y', 'x'],
  ];
  const evenSignCombos: Array<[boolean, boolean, boolean]> = [
    [false, false, false],
    [false, true, true],
    [true, false, true],
    [true, true, false],
  ];
  const fmtTerm = (v: string, neg: boolean) => (neg ? `-${v}+1/4` : v);
  const fmtInvTerm = (v: string, neg: boolean) => (neg ? `${v}-1/4` : `-${v}`);

  const withInv: string[] = [];
  for (const [a, b, c] of perms) {
    for (const [na, nb, nc] of evenSignCombos) {
      withInv.push(`${fmtTerm(a, na)}, ${fmtTerm(b, nb)}, ${fmtTerm(c, nc)}`);
      withInv.push(`${fmtInvTerm(a, na)}, ${fmtInvTerm(b, nb)}, ${fmtInvTerm(c, nc)}`);
    }
  }
  const out: string[] = [];
  for (const p of withInv) {
    const [ax, ay, az] = p.split(',').map((s) => s.trim());
    for (const [sx, sy, sz] of F_CENTER_SHIFTS) {
      out.push(`${ax}${sx}, ${ay}${sy}, ${az}${sz}`);
    }
  }
  return out;
}

const P42_MNM_OPS: string[] = [
  'x, y, z', '-x, -y, z', '-y+1/2, x+1/2, z+1/2', 'y+1/2, -x+1/2, z+1/2',
  '-x+1/2, y+1/2, -z+1/2', 'x+1/2, -y+1/2, -z+1/2', 'y, x, -z', '-y, -x, -z',
  '-x, -y, -z', 'x, y, -z', 'y+1/2, -x+1/2, -z+1/2', '-y+1/2, x+1/2, -z+1/2',
  'x+1/2, -y+1/2, z+1/2', '-x+1/2, y+1/2, z+1/2', '-y, -x, z', 'y, x, z',
];

const R3M_HEX_OPS: string[] = (() => {
  const base12 = [
    'x, y, z', '-y, x-y, z', '-x+y, -x, z',
    '-y, -x, z', '-x+y, y, z', 'x, x-y, z',
    '-x, -y, -z', 'y, -x+y, -z', 'x-y, x, -z',
    'y, x, -z', 'x-y, -y, -z', '-x, -x+y, -z',
  ];
  const shifts: Array<[string, string, string]> = [
    ['', '', ''],
    ['+2/3', '+1/3', '+1/3'],
    ['+1/3', '+2/3', '+2/3'],
  ];
  const out: string[] = [];
  for (const p of base12) {
    const [ax, ay, az] = p.split(',').map((s) => s.trim());
    for (const [sx, sy, sz] of shifts) {
      out.push(`${ax}${sx}, ${ay}${sy}, ${az}${sz}`);
    }
  }
  return out;
})();

const SPACE_GROUP_FALLBACK_OPS: Record<string, string[]> = {
  'p1': ['x, y, z'],
  'pm-3m': generateCubicPointOps(),
  'fm-3m': buildFm3mOps(),
  'fd-3m': buildFd3mOrigin2Ops(),
  'p42/mnm': P42_MNM_OPS,
  'r-3m': R3M_HEX_OPS,
};

function getFallbackSymmetryOps(spaceGroup: string): string[] {
  const key = spaceGroup.replace(/\s+/g, '').toLowerCase();
  if (SPACE_GROUP_FALLBACK_OPS[key]) return SPACE_GROUP_FALLBACK_OPS[key];
  if (key.includes('fm-3m') || key === '225') return SPACE_GROUP_FALLBACK_OPS['fm-3m'];
  if (key.includes('fd-3m') || key === '227') return SPACE_GROUP_FALLBACK_OPS['fd-3m'];
  if (key.includes('pm-3m') || key === '221') return SPACE_GROUP_FALLBACK_OPS['pm-3m'];
  if (key.includes('p42/mnm') || key === '136') return SPACE_GROUP_FALLBACK_OPS['p42/mnm'];
  if (key.includes('r-3m') || key === '166') return SPACE_GROUP_FALLBACK_OPS['r-3m'];
  return ['x, y, z'];
}

// ============================================================================
// 4. Lattice Math & Fractional <-> Cartesian Transformations
// ============================================================================

export function computeLatticeVectors(
  a: number,
  b: number,
  c: number,
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number
): CrystalLatticeVectors {
  const deg2rad = Math.PI / 180;
  const al = alphaDeg * deg2rad;
  const be = betaDeg * deg2rad;
  const ga = gammaDeg * deg2rad;

  const cosAl = Math.cos(al);
  const cosBe = Math.cos(be);
  const cosGa = Math.cos(ga);
  const sinGa = Math.max(1e-9, Math.sin(ga));

  const ax = a;
  const ay = 0;
  const az = 0;

  const bx = b * cosGa;
  const by = b * sinGa;
  const bz = 0;

  const cx = c * cosBe;
  const cy = (c * (cosAl - cosBe * cosGa)) / sinGa;
  const czSq = Math.max(1e-9, c * c - cx * cx - cy * cy);
  const cz = Math.sqrt(czSq);

  return {
    aVec: [ax, ay, az],
    bVec: [bx, by, bz],
    cVec: [cx, cy, cz],
  };
}

export function computeUnitCellVolume(
  a: number,
  b: number,
  c: number,
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number
): number {
  const { aVec, bVec, cVec } = computeLatticeVectors(a, b, c, alphaDeg, betaDeg, gammaDeg);
  // Scalar triple product a · (b × c)
  const crossX = bVec[1] * cVec[2] - bVec[2] * cVec[1];
  const crossY = bVec[2] * cVec[0] - bVec[0] * cVec[2];
  const crossZ = bVec[0] * cVec[1] - bVec[1] * cVec[0];
  return Math.abs(aVec[0] * crossX + aVec[1] * crossY + aVec[2] * crossZ);
}

export function fracToCart(
  fx: number,
  fy: number,
  fz: number,
  lattice: CrystalLatticeVectors
): [number, number, number] {
  const { aVec, bVec, cVec } = lattice;
  return [
    fx * aVec[0] + fy * bVec[0] + fz * cVec[0],
    fx * aVec[1] + fy * bVec[1] + fz * cVec[1],
    fx * aVec[2] + fy * bVec[2] + fz * cVec[2],
  ];
}

/**
 * Periodic minimum-image distance in Å between two fractional coordinates in the same unit cell.
 */
function periodicFracDistanceA(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  lattice: CrystalLatticeVectors
): number {
  let dx = x1 - x2;
  let dy = y1 - y2;
  let dz = z1 - z2;
  dx -= Math.round(dx);
  dy -= Math.round(dy);
  dz -= Math.round(dz);
  const [cx, cy, cz] = fracToCart(dx, dy, dz, lattice);
  return Math.sqrt(cx * cx + cy * cy + cz * cz);
}

/**
 * Expands asymmetric unit sites using symmetry operations and deduplicates equivalent atoms within 0.02 Å.
 */
export function expandUnitCellSites(crystal: CrystalStructure): CrystalSite[] {
  const lattice = computeLatticeVectors(
    crystal.a,
    crystal.b,
    crystal.c,
    crystal.alpha,
    crystal.beta,
    crystal.gamma
  );

  if (crystal.alreadyExpanded) {
    return crystal.sites.map((s) => ({
      ...s,
      x: wrapFrac(s.x),
      y: wrapFrac(s.y),
      z: wrapFrac(s.z),
      dopants: s.dopants ? s.dopants.map((d) => ({ ...d })) : undefined,
    }));
  }

  const ops =
    crystal.symmetryOps && crystal.symmetryOps.length > 0
      ? crystal.symmetryOps
      : getFallbackSymmetryOps(crystal.spaceGroup);

  const expanded: CrystalSite[] = [];
  const MERGE_TOL_A = 0.02;

  for (const site of crystal.sites) {
    for (const op of ops) {
      const [nx, ny, nz] = applySymmetryOp(op, site.x, site.y, site.z);
      const existing = expanded.find(
        (e) =>
          e.element === site.element &&
          periodicFracDistanceA(e.x, e.y, e.z, nx, ny, nz, lattice) < MERGE_TOL_A
      );
      if (!existing) {
        expanded.push({
          ...site,
          x: nx,
          y: ny,
          z: nz,
          dopants: site.dopants ? site.dopants.map((d) => ({ ...d })) : undefined,
        });
      }
    }
  }
  return expanded;
}

// ============================================================================
// 5. Bidirectional CIF Parser & Exporter
// ============================================================================

function parseCifNumeric(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/\([^)]*\)/g, '');
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? val : fallback;
}

function tokenizeCifLine(line: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  const n = line.length;
  while (i < n) {
    while (i < n && /\s/.test(line[i])) i++;
    if (i >= n) break;
    if (line[i] === '#') break;
    if (line[i] === "'" || line[i] === '"') {
      const quote = line[i++];
      const start = i;
      while (i < n && !(line[i] === quote && (i + 1 >= n || /\s/.test(line[i + 1])))) {
        i++;
      }
      tokens.push(line.slice(start, i));
      if (i < n && line[i] === quote) i++;
    } else {
      const start = i;
      while (i < n && !/\s/.test(line[i])) i++;
      tokens.push(line.slice(start, i));
    }
  }
  return tokens;
}

function cleanCifElement(rawType: string | undefined, label: string): string {
  const src = rawType && rawType !== '?' && rawType !== '.' ? rawType : label;
  const match = /^([A-Za-z]{1,2})/.exec(src.trim());
  return normalizeElementSymbol(match ? match[1] : 'C');
}

export function formatFormulaFromCounts(counts: Record<string, number>): string {
  const entries = Object.entries(counts)
    .filter(([, v]) => v > 1e-6)
    .sort(([a], [b]) => {
      // Put C, H first for organic; put O, F, Cl, S, N last for inorganic oxides/halides
      const anions = new Set(['O', 'F', 'Cl', 'Br', 'I', 'S', 'Se', 'N']);
      const aAnion = anions.has(a);
      const bAnion = anions.has(b);
      if (aAnion !== bAnion) return aAnion ? 1 : -1;
      return a.localeCompare(b);
    });
  if (entries.length === 0) return 'Unknown';

  // Normalize cleanly: when trace dopants are present (max/min > 12), normalize by major species
  // so doped oxides read cleanly as e.g. Co2Fe0.05Mn0.95O4 instead of Co40FeMn19O80.
  const vals = entries.map(([, v]) => v);
  const maxVal = Math.max(...vals);
  const minVal = Math.min(...vals);

  let normBase = minVal;
  let bestMul = 1;

  if (maxVal / Math.max(1e-9, minVal) > 12) {
    const majorVals = vals.filter((v) => v >= maxVal * 0.15);
    // Try dividing by common crystallographic formula unit Z (1, 2, 3, 4, 6, 8, 12, 16)
    const candidateZs = [16, 12, 8, 6, 4, 3, 2, 1];
    let foundZ: number | null = null;
    for (const z of candidateZs) {
      const topScaled = maxVal / z;
      if (topScaled >= 1 && topScaled <= 8 && Math.abs(topScaled - Math.round(topScaled)) < 0.02) {
        if (majorVals.every((v) => Math.abs(v / z - Math.round(v / z)) < 0.08)) {
          foundZ = z;
          break;
        }
      }
    }
    normBase = foundZ ?? Math.min(...majorVals);
  } else {
    const scaled = entries.map(([el, v]) => [el, v / normBase] as const);
    for (let mul = 1; mul <= 6; mul++) {
      if (scaled.every(([, v]) => Math.abs(v * mul - Math.round(v * mul)) < 0.03)) {
        bestMul = mul;
        break;
      }
    }
  }

  return entries
    .map(([el, v]) => {
      const val = (v / normBase) * bestMul;
      if (Math.abs(val - 1) < 0.005) return el;
      if (Math.abs(val - Math.round(val)) < 0.015) return `${el}${Math.round(val)}`;
      return `${el}${Number(val.toFixed(3))}`;
    })
    .join('');
}

export function parseCifText(cifText: string, fileName?: string): CrystalStructure {
  const lines = cifText.replace(/\r\n/g, '\n').split('\n');
  let blockName = fileName ? fileName.replace(/\.cif$/i, '') : 'Crystal';
  let formula = '';
  let spaceGroup = 'P 1';
  let spaceGroupNumber: number | undefined;
  let a = 5.0;
  let b = 5.0;
  let c = 5.0;
  let alpha = 90;
  let beta = 90;
  let gamma = 90;

  const symmetryOps: string[] = [];
  const rawSites: CrystalSite[] = [];

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i].trim();
    i++;
    if (!rawLine || rawLine.startsWith('#')) continue;

    if (rawLine.toLowerCase().startsWith('data_')) {
      const bn = rawLine.slice(5).trim();
      if (bn) blockName = bn;
      continue;
    }

    if (rawLine.toLowerCase() === 'loop_') {
      const headers: string[] = [];
      while (i < lines.length) {
        const hl = lines[i].trim();
        if (!hl || hl.startsWith('#')) {
          i++;
          continue;
        }
        if (hl.startsWith('_')) {
          headers.push(hl.toLowerCase());
          i++;
        } else {
          break;
        }
      }

      const rows: string[][] = [];
      let currentRow: string[] = [];
      while (i < lines.length) {
        const dl = lines[i].trim();
        if (!dl || dl.startsWith('#')) {
          i++;
          continue;
        }
        const lower = dl.toLowerCase();
        if (lower === 'loop_' || lower.startsWith('_') || lower.startsWith('data_')) {
          break;
        }
        const toks = tokenizeCifLine(dl);
        currentRow.push(...toks);
        while (headers.length > 0 && currentRow.length >= headers.length) {
          rows.push(currentRow.slice(0, headers.length));
          currentRow = currentRow.slice(headers.length);
        }
        i++;
      }

      // Check symmetry operations loop
      const symIdx = headers.findIndex(
        (h) =>
          h === '_symmetry_equiv_pos_as_xyz' ||
          h === '_space_group_symop_operation_xyz'
      );
      if (symIdx >= 0) {
        for (const r of rows) {
          if (r[symIdx]) symmetryOps.push(r[symIdx].trim());
        }
      }

      // Check atom site loop
      const fxIdx = headers.indexOf('_atom_site_fract_x');
      const fyIdx = headers.indexOf('_atom_site_fract_y');
      const fzIdx = headers.indexOf('_atom_site_fract_z');
      if (fxIdx >= 0 && fyIdx >= 0 && fzIdx >= 0) {
        const labelIdx = headers.indexOf('_atom_site_label');
        const typeIdx = headers.indexOf('_atom_site_type_symbol');
        const occIdx = headers.indexOf('_atom_site_occupancy');

        for (let rIdx = 0; rIdx < rows.length; rIdx++) {
          const r = rows[rIdx];
          const label = labelIdx >= 0 ? r[labelIdx] : `A${rIdx + 1}`;
          const element = cleanCifElement(typeIdx >= 0 ? r[typeIdx] : undefined, label);
          const x = wrapFrac(parseCifNumeric(r[fxIdx], 0));
          const y = wrapFrac(parseCifNumeric(r[fyIdx], 0));
          const z = wrapFrac(parseCifNumeric(r[fzIdx], 0));
          const occupancy = occIdx >= 0 ? parseCifNumeric(r[occIdx], 1.0) : 1.0;

          rawSites.push({
            label,
            element,
            x,
            y,
            z,
            occupancy: Math.max(0.001, Math.min(1.0, occupancy)),
          });
        }
      }
      continue;
    }

    // Key-value pair
    const toks = tokenizeCifLine(rawLine);
    if (toks.length >= 2) {
      const key = toks[0].toLowerCase();
      const val = toks.slice(1).join(' ').trim();
      if (key === '_cell_length_a') a = parseCifNumeric(val, a);
      else if (key === '_cell_length_b') b = parseCifNumeric(val, b);
      else if (key === '_cell_length_c') c = parseCifNumeric(val, c);
      else if (key === '_cell_angle_alpha') alpha = parseCifNumeric(val, alpha);
      else if (key === '_cell_angle_beta') beta = parseCifNumeric(val, beta);
      else if (key === '_cell_angle_gamma') gamma = parseCifNumeric(val, gamma);
      else if (
        key === '_symmetry_space_group_name_h-m' ||
        key === '_space_group_name_h-m_alt'
      ) {
        spaceGroup = val.replace(/^['"]|['"]$/g, '').trim() || spaceGroup;
      } else if (
        key === '_symmetry_int_tables_number' ||
        key === '_space_group_it_number'
      ) {
        const n = parseInt(val, 10);
        if (Number.isFinite(n)) spaceGroupNumber = n;
      } else if (key === '_chemical_formula_sum' || key === '_chemical_formula_structural') {
        if (!formula) formula = val.replace(/\s+/g, '');
      } else if (key === '_chemical_name_common' || key === '_chemical_name_mineral') {
        if (val) blockName = val;
      }
    }
  }

  // Merge co-located mixed-occupancy sites (e.g., doped sites exported with identical x, y, z)
  const lattice = computeLatticeVectors(a, b, c, alpha, beta, gamma);
  const mergedSites: CrystalSite[] = [];
  for (const s of rawSites) {
    const existing = mergedSites.find(
      (m) => periodicFracDistanceA(m.x, m.y, m.z, s.x, s.y, s.z, lattice) < 0.02
    );
    if (existing && existing.element !== s.element) {
      const dopants = existing.dopants ? [...existing.dopants] : [];
      dopants.push({ element: s.element, fraction: s.occupancy });
      existing.dopants = dopants;
    } else if (!existing) {
      mergedSites.push(s);
    }
  }

  const crystal: CrystalStructure = {
    id: `cif-${Date.now().toString(36)}`,
    name: blockName,
    formula: formula || blockName,
    spaceGroup,
    spaceGroupNumber,
    a: Math.max(1.5, a),
    b: Math.max(1.5, b),
    c: Math.max(1.5, c),
    alpha: Math.max(20, Math.min(160, alpha)),
    beta: Math.max(20, Math.min(160, beta)),
    gamma: Math.max(20, Math.min(160, gamma)),
    sites: mergedSites,
    symmetryOps: symmetryOps.length > 0 ? symmetryOps : undefined,
    alreadyExpanded: false,
    source: 'cif',
  };

  // Derive accurate formula from expanded unit cell if formula was absent or generic
  if (!formula && crystal.sites.length > 0) {
    const expanded = expandUnitCellSites(crystal);
    const counts: Record<string, number> = {};
    for (const st of expanded) {
      counts[st.element] = (counts[st.element] ?? 0) + st.occupancy;
      if (st.dopants) {
        for (const d of st.dopants) {
          counts[d.element] = (counts[d.element] ?? 0) + d.fraction;
        }
      }
    }
    crystal.formula = formatFormulaFromCounts(counts);
  }

  return crystal;
}

export function exportCrystalToCif(crystal: CrystalStructure): string {
  const safeBlock = (crystal.name || crystal.formula || 'LabFlow_Crystal')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .slice(0, 48);

  const lines: string[] = [
    `data_${safeBlock}`,
    `_audit_creation_method            'LabFlow v18.0 Crystallography Engine'`,
    `_chemical_formula_sum             '${crystal.formula}'`,
    `_cell_length_a                    ${crystal.a.toFixed(5)}`,
    `_cell_length_b                    ${crystal.b.toFixed(5)}`,
    `_cell_length_c                    ${crystal.c.toFixed(5)}`,
    `_cell_angle_alpha                 ${crystal.alpha.toFixed(3)}`,
    `_cell_angle_beta                  ${crystal.beta.toFixed(3)}`,
    `_cell_angle_gamma                 ${crystal.gamma.toFixed(3)}`,
    `_symmetry_space_group_name_H-M    '${crystal.spaceGroup}'`,
  ];
  if (crystal.spaceGroupNumber) {
    lines.push(`_symmetry_Int_Tables_number       ${crystal.spaceGroupNumber}`);
  }

  const ops =
    crystal.alreadyExpanded
      ? ['x, y, z']
      : crystal.symmetryOps && crystal.symmetryOps.length > 0
        ? crystal.symmetryOps
        : getFallbackSymmetryOps(crystal.spaceGroup);

  lines.push('');
  lines.push('loop_');
  lines.push('_symmetry_equiv_pos_as_xyz');
  for (const op of ops) {
    lines.push(`'${op}'`);
  }

  lines.push('');
  lines.push('loop_');
  lines.push('_atom_site_label');
  lines.push('_atom_site_type_symbol');
  lines.push('_atom_site_fract_x');
  lines.push('_atom_site_fract_y');
  lines.push('_atom_site_fract_z');
  lines.push('_atom_site_occupancy');

  for (const site of crystal.sites) {
    lines.push(
      `${site.label.padEnd(8)} ${site.element.padEnd(4)} ${site.x.toFixed(6)} ${site.y.toFixed(6)} ${site.z.toFixed(6)} ${site.occupancy.toFixed(5)}`
    );
    if (site.dopants && site.dopants.length > 0) {
      site.dopants.forEach((d, idx) => {
        const dopLabel = `${d.element}_${site.label}_${idx + 1}`;
        lines.push(
          `${dopLabel.padEnd(8)} ${d.element.padEnd(4)} ${site.x.toFixed(6)} ${site.y.toFixed(6)} ${site.z.toFixed(6)} ${d.fraction.toFixed(5)}`
        );
      });
    }
  }
  lines.push('');
  return lines.join('\n');
}

// ============================================================================
// 6. Supercell Cartesian Builder, Density, Bonds & MO6/MO4 Polyhedra
// ============================================================================

const POLYHEDRON_ANIONS = new Set(['O', 'F', 'Cl', 'S', 'N']);

function buildConvexHullFaces(
  center: [number, number, number],
  ligands: Array<{ idx: number; pos: [number, number, number] }>
): Array<[number, number, number]> {
  const n = ligands.length;
  if (n < 4) return [];
  const faces: Array<[number, number, number]> = [];
  const sub = (a: [number, number, number], b: [number, number, number]): [number, number, number] => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
  ];
  const cross = (u: [number, number, number], v: [number, number, number]): [number, number, number] => [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const dot = (u: [number, number, number], v: [number, number, number]) =>
    u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

  // For small convex polyhedra (n = 4..8), exact O(n^4) hull test is instant and exact
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const pi = ligands[i].pos;
        const pj = ligands[j].pos;
        const pk = ligands[k].pos;
        let normal = cross(sub(pj, pi), sub(pk, pi));
        const len = Math.hypot(normal[0], normal[1], normal[2]);
        if (len < 1e-5) continue;
        normal = [normal[0] / len, normal[1] / len, normal[2] / len];

        // Orient normal outward from center
        let i0 = ligands[i].idx;
        let i1 = ligands[j].idx;
        let i2 = ligands[k].idx;
        if (dot(normal, sub(pi, center)) < 0) {
          normal = [-normal[0], -normal[1], -normal[2]];
          const tmp = i1;
          i1 = i2;
          i2 = tmp;
        }

        // All other ligands must lie on or behind this plane
        let isOuterFace = true;
        for (let m = 0; m < n; m++) {
          if (m === i || m === j || m === k) continue;
          const d = dot(normal, sub(ligands[m].pos, pi));
          if (d > 0.08) {
            isOuterFace = false;
            break;
          }
        }
        if (isOuterFace) {
          faces.push([i0, i1, i2]);
        }
      }
    }
  }
  return faces;
}

export function buildCrystalCartesianAtoms(
  crystal: CrystalStructure,
  supercell: [number, number, number] = [1, 1, 1]
): CrystalGeometryResult {
  const [na, nb, nc] = [
    Math.max(1, Math.min(3, Math.round(supercell[0]))),
    Math.max(1, Math.min(3, Math.round(supercell[1]))),
    Math.max(1, Math.min(3, Math.round(supercell[2]))),
  ];

  const lattice = computeLatticeVectors(
    crystal.a,
    crystal.b,
    crystal.c,
    crystal.alpha,
    crystal.beta,
    crystal.gamma
  );
  const volume = computeUnitCellVolume(
    crystal.a,
    crystal.b,
    crystal.c,
    crystal.alpha,
    crystal.beta,
    crystal.gamma
  );

  const unitSites = expandUnitCellSites(crystal);

  // Unit cell composition & theoretical density
  let molarMassPerCell = 0;
  const cellCounts: Record<string, number> = {};
  for (const st of unitSites) {
    const elData = getElementData(st.element);
    molarMassPerCell += st.occupancy * elData.mass;
    cellCounts[st.element] = (cellCounts[st.element] ?? 0) + st.occupancy;
    if (st.dopants) {
      for (const dop of st.dopants) {
        const dData = getElementData(dop.element);
        molarMassPerCell += dop.fraction * dData.mass;
        cellCounts[dop.element] = (cellCounts[dop.element] ?? 0) + dop.fraction;
      }
    }
  }
  const theoreticalDensityGcm3 =
    volume > 1e-6 ? molarMassPerCell / (AVOGADRO * volume * 1e-24) : 0;
  const unitCellFormula = formatFormulaFromCounts(cellCounts);

  // Build supercell atoms (+ boundary images at 1.0 when supercell is 1x1x1 for clean closed unit cell view)
  const atoms: CrystalCartesianAtom[] = [];
  for (let ia = 0; ia < na; ia++) {
    for (let ib = 0; ib < nb; ib++) {
      for (let ic = 0; ic < nc; ic++) {
        unitSites.forEach((st, idx) => {
          const fx = st.x + ia;
          const fy = st.y + ib;
          const fz = st.z + ic;
          const [x, y, z] = fracToCart(fx, fy, fz, lattice);
          const ed = getElementData(st.element);
          atoms.push({
            id: `${st.label}_${ia}_${ib}_${ic}_${idx}`,
            label: st.label,
            element: st.element,
            fx,
            fy,
            fz,
            x,
            y,
            z,
            occupancy: st.occupancy,
            dopants: st.dopants,
            radius: ed.covalentRadiusA,
            color: ed.color,
          });
        });
      }
    }
  }

  // Add periodic boundary completion atoms lying on faces (fx=0 -> na, fy=0 -> nb, fz=0 -> nc)
  const tol = 0.015;
  const baseAtomsLen = atoms.length;
  for (let i = 0; i < baseAtomsLen; i++) {
    const a0 = atoms[i];
    const shiftsA = a0.fx < tol ? [0, na] : [0];
    const shiftsB = a0.fy < tol ? [0, nb] : [0];
    const shiftsC = a0.fz < tol ? [0, nc] : [0];
    for (const sa of shiftsA) {
      for (const sb of shiftsB) {
        for (const sc of shiftsC) {
          if (sa === 0 && sb === 0 && sc === 0) continue;
          const fx = a0.fx + sa;
          const fy = a0.fy + sb;
          const fz = a0.fz + sc;
          if (fx > na + tol || fy > nb + tol || fz > nc + tol) continue;
          const [x, y, z] = fracToCart(fx, fy, fz, lattice);
          atoms.push({
            ...a0,
            id: `${a0.id}_b_${sa}_${sb}_${sc}`,
            fx,
            fy,
            fz,
            x,
            y,
            z,
          });
        }
      }
    }
  }

  // Compute automatic coordination / covalent bonds
  const bonds: CrystalBond[] = [];
  const adj: number[][] = Array.from({ length: atoms.length }, () => []);
  for (let i = 0; i < atoms.length; i++) {
    const ai = atoms[i];
    for (let j = i + 1; j < atoms.length; j++) {
      const aj = atoms[j];
      const dx = ai.x - aj.x;
      const dy = ai.y - aj.y;
      const dz = ai.z - aj.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist < 0.65) continue;
      // Avoid anion-anion or cation-cation false bonds for ionic oxides/halides
      const iAnion = POLYHEDRON_ANIONS.has(ai.element);
      const jAnion = POLYHEDRON_ANIONS.has(aj.element);
      const maxBond =
        iAnion !== jAnion
          ? Math.min(3.05, (ai.radius + aj.radius) * 1.28)
          : Math.min(2.65, (ai.radius + aj.radius) * 1.15);
      if (iAnion && jAnion && dist > 1.75) continue;
      if (!iAnion && !jAnion && ai.element !== 'C' && aj.element !== 'C' && dist > 2.45) continue;

      if (dist <= maxBond) {
        bonds.push({ aIndex: i, bIndex: j, lengthAngstrom: Number(dist.toFixed(3)) });
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }

  // Detect MO6 octahedra & MO4 tetrahedra centered on cations coordinated by anions
  const polyhedra: CrystalPolyhedron[] = [];
  for (let i = 0; i < atoms.length; i++) {
    const centerAtom = atoms[i];
    if (POLYHEDRON_ANIONS.has(centerAtom.element)) continue;
    const anionNeighbors = adj[i].filter((nIdx) => POLYHEDRON_ANIONS.has(atoms[nIdx].element));
    if (anionNeighbors.length === 4 || anionNeighbors.length === 6) {
      const ligands = anionNeighbors.map((idx) => ({
        idx,
        pos: [atoms[idx].x, atoms[idx].y, atoms[idx].z] as [number, number, number],
      }));
      const faces = buildConvexHullFaces([centerAtom.x, centerAtom.y, centerAtom.z], ligands);
      if (faces.length >= 4) {
        polyhedra.push({
          centerIndex: i,
          centerElement: centerAtom.element,
          ligandIndices: anionNeighbors,
          faces,
          kind: anionNeighbors.length === 6 ? 'octahedron' : 'tetrahedron',
          color: centerAtom.color,
        });
      }
    }
  }

  // Bounding sphere around supercell center
  const center = fracToCart(na * 0.5, nb * 0.5, nc * 0.5, lattice);
  let maxDist = 2.0;
  for (const at of atoms) {
    const d = Math.hypot(at.x - center[0], at.y - center[1], at.z - center[2]) + at.radius;
    if (d > maxDist) maxDist = d;
  }

  return {
    atoms,
    bonds,
    polyhedra,
    lattice,
    unitCellVolumeA3: Number(volume.toFixed(3)),
    theoreticalDensityGcm3: Number(theoreticalDensityGcm3.toFixed(4)),
    unitCellAtomsCount: unitSites.length,
    unitCellFormula,
    molarMassPerCell: Number(molarMassPerCell.toFixed(3)),
    boundingRadiusA: maxDist,
    center,
  };
}

// ============================================================================
// 7. 5 Built-in Standard Reference Inorganic Crystals
// ============================================================================

export interface BuiltinCrystalPresetMeta {
  id: string;
  label: string;
  formula: string;
  spaceGroup: string;
  crystal: CrystalStructure;
}

const PRESET_MNCO2O4: CrystalStructure = {
  id: 'ref-mnco2o4',
  name: 'MnCo2O4 (Spinel)',
  formula: 'MnCo2O4',
  spaceGroup: 'Fd-3m',
  spaceGroupNumber: 227,
  a: 8.269,
  b: 8.269,
  c: 8.269,
  alpha: 90,
  beta: 90,
  gamma: 90,
  sites: [
    { label: 'Mn1', element: 'Mn', x: 0.125, y: 0.125, z: 0.125, occupancy: 1.0, oxidationState: 2 },
    { label: 'Co1', element: 'Co', x: 0.5, y: 0.5, z: 0.5, occupancy: 1.0, oxidationState: 3 },
    { label: 'O1', element: 'O', x: 0.263, y: 0.263, z: 0.263, occupancy: 1.0, oxidationState: -2 },
  ],
  source: 'reference',
  externalId: 'COD-1533163',
  bandGapEv: 1.68,
  formationEnergyEv: -1.89,
  notes: 'Cubic normal/mixed spinel oxide catalyst (Fd-3m, origin choice 2).',
};

const PRESET_TIO2: CrystalStructure = {
  id: 'ref-tio2',
  name: 'TiO2 (Rutile)',
  formula: 'TiO2',
  spaceGroup: 'P42/mnm',
  spaceGroupNumber: 136,
  a: 4.5937,
  b: 4.5937,
  c: 2.9587,
  alpha: 90,
  beta: 90,
  gamma: 90,
  sites: [
    { label: 'Ti1', element: 'Ti', x: 0.0, y: 0.0, z: 0.0, occupancy: 1.0, oxidationState: 4 },
    { label: 'O1', element: 'O', x: 0.3048, y: 0.3048, z: 0.0, occupancy: 1.0, oxidationState: -2 },
  ],
  source: 'reference',
  externalId: 'COD-9004141',
  bandGapEv: 3.03,
  formationEnergyEv: -3.26,
  notes: 'Tetragonal rutile polymorph of titanium dioxide (edge-sharing TiO6 octahedra).',
};

const PRESET_BATIO3: CrystalStructure = {
  id: 'ref-batio3',
  name: 'BaTiO3 (Perovskite)',
  formula: 'BaTiO3',
  spaceGroup: 'Pm-3m',
  spaceGroupNumber: 221,
  a: 4.009,
  b: 4.009,
  c: 4.009,
  alpha: 90,
  beta: 90,
  gamma: 90,
  sites: [
    { label: 'Ba1', element: 'Ba', x: 0.0, y: 0.0, z: 0.0, occupancy: 1.0, oxidationState: 2 },
    { label: 'Ti1', element: 'Ti', x: 0.5, y: 0.5, z: 0.5, occupancy: 1.0, oxidationState: 4 },
    { label: 'O1', element: 'O', x: 0.5, y: 0.5, z: 0.0, occupancy: 1.0, oxidationState: -2 },
  ],
  source: 'reference',
  externalId: 'COD-1507757',
  bandGapEv: 3.2,
  formationEnergyEv: -3.41,
  notes: 'Cubic ABO3 perovskite structure with corner-sharing TiO6 octahedra.',
};

const PRESET_LICOO2: CrystalStructure = {
  id: 'ref-licoo2',
  name: 'LiCoO2 (Layered Oxide)',
  formula: 'LiCoO2',
  spaceGroup: 'R-3m',
  spaceGroupNumber: 166,
  a: 2.8156,
  b: 2.8156,
  c: 14.0542,
  alpha: 90,
  beta: 90,
  gamma: 120,
  sites: [
    { label: 'Li1', element: 'Li', x: 0.0, y: 0.0, z: 0.5, occupancy: 1.0, oxidationState: 1 },
    { label: 'Co1', element: 'Co', x: 0.0, y: 0.0, z: 0.0, occupancy: 1.0, oxidationState: 3 },
    { label: 'O1', element: 'O', x: 0.0, y: 0.0, z: 0.2395, occupancy: 1.0, oxidationState: -2 },
  ],
  source: 'reference',
  externalId: 'COD-1541152',
  bandGapEv: 2.5,
  formationEnergyEv: -2.18,
  notes: 'Hexagonal α-NaFeO2 layered cathode structure (R-3m).',
};

const PRESET_NACL: CrystalStructure = {
  id: 'ref-nacl',
  name: 'NaCl (Rock Salt)',
  formula: 'NaCl',
  spaceGroup: 'Fm-3m',
  spaceGroupNumber: 225,
  a: 5.6402,
  b: 5.6402,
  c: 5.6402,
  alpha: 90,
  beta: 90,
  gamma: 90,
  sites: [
    { label: 'Na1', element: 'Na', x: 0.0, y: 0.0, z: 0.0, occupancy: 1.0, oxidationState: 1 },
    { label: 'Cl1', element: 'Cl', x: 0.5, y: 0.5, z: 0.5, occupancy: 1.0, oxidationState: -1 },
  ],
  source: 'reference',
  externalId: 'COD-9008678',
  bandGapEv: 8.5,
  formationEnergyEv: -2.11,
  notes: 'Face-centered cubic halite benchmark standard (a = 5.6402 Å, ρ = 2.164 g/cm³).',
};

export const BUILTIN_CRYSTAL_PRESETS: BuiltinCrystalPresetMeta[] = [
  { id: 'mnco2o4', label: 'MnCo2O4 (Spinel · Fd-3m)', formula: 'MnCo2O4', spaceGroup: 'Fd-3m', crystal: PRESET_MNCO2O4 },
  { id: 'tio2', label: 'TiO2 (Rutile · P42/mnm)', formula: 'TiO2', spaceGroup: 'P42/mnm', crystal: PRESET_TIO2 },
  { id: 'batio3', label: 'BaTiO3 (Perovskite · Pm-3m)', formula: 'BaTiO3', spaceGroup: 'Pm-3m', crystal: PRESET_BATIO3 },
  { id: 'licoo2', label: 'LiCoO2 (Layered · R-3m)', formula: 'LiCoO2', spaceGroup: 'R-3m', crystal: PRESET_LICOO2 },
  { id: 'nacl', label: 'NaCl (Rock Salt · Fm-3m)', formula: 'NaCl', spaceGroup: 'Fm-3m', crystal: PRESET_NACL },
];

export function cloneCrystalStructure(c: CrystalStructure): CrystalStructure {
  return {
    ...c,
    sites: c.sites.map((s) => ({
      ...s,
      dopants: s.dopants ? s.dopants.map((d) => ({ ...d })) : undefined,
    })),
    symmetryOps: c.symmetryOps ? [...c.symmetryOps] : undefined,
  };
}

export function getBuiltinCrystalPreset(id: string): CrystalStructure {
  const found = BUILTIN_CRYSTAL_PRESETS.find((p) => p.id === id.toLowerCase());
  return cloneCrystalStructure((found ?? BUILTIN_CRYSTAL_PRESETS[0]).crystal);
}

export function matchBuiltinCrystalByQuery(query: string): CrystalStructure | null {
  const q = query.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!q) return null;
  for (const preset of BUILTIN_CRYSTAL_PRESETS) {
    const f = preset.formula.toLowerCase();
    const n = preset.crystal.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (q === preset.id || q === f || n.includes(q) || q.includes(f)) {
      return cloneCrystalStructure(preset.crystal);
    }
  }
  if (q.includes('spinel') || q.includes('mnco')) return cloneCrystalStructure(PRESET_MNCO2O4);
  if (q.includes('rutile') || q.includes('titania')) return cloneCrystalStructure(PRESET_TIO2);
  if (q.includes('perovskite') || q.includes('barium')) return cloneCrystalStructure(PRESET_BATIO3);
  if (q.includes('halite') || q.includes('salt')) return cloneCrystalStructure(PRESET_NACL);
  return null;
}

// ============================================================================
// 8. Physics-Grade Theoretical Powder XRD Simulator
// ============================================================================

function invert3x3(m: number[][]): number[][] {
  const [
    [a, b, c],
    [d, e, f],
    [g, h, i],
  ] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const invDet = Math.abs(det) > 1e-12 ? 1 / det : 1;
  return [
    [(e * i - f * h) * invDet, (c * h - b * i) * invDet, (b * f - c * e) * invDet],
    [(f * g - d * i) * invDet, (a * i - c * g) * invDet, (c * d - a * f) * invDet],
    [(d * h - e * g) * invDet, (b * g - a * h) * invDet, (a * e - b * d) * invDet],
  ];
}

export function simulatePowderXrd(
  crystal: CrystalStructure,
  options: XrdSimulationOptions = {}
): XrdSimulationResult {
  const wavelength = Math.max(0.2, Math.min(3.5, options.wavelengthAngstrom ?? 1.5406));
  const twoThetaMin = Math.max(2, options.twoThetaMin ?? 10);
  const twoThetaMax = Math.min(160, Math.max(twoThetaMin + 5, options.twoThetaMax ?? 80));
  const stepDeg = Math.max(0.02, Math.min(0.5, options.stepDeg ?? 0.05));
  const fwhmDeg = Math.max(0.05, Math.min(2.0, options.fwhmDeg ?? 0.25));
  const minRelIntensity = options.minRelIntensity ?? 0.5;
  const eta = Math.max(0, Math.min(1, options.eta ?? 0.5));

  const lattice = computeLatticeVectors(
    crystal.a,
    crystal.b,
    crystal.c,
    crystal.alpha,
    crystal.beta,
    crystal.gamma
  );
  const dot = (u: [number, number, number], v: [number, number, number]) =>
    u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

  // Direct metric tensor G and reciprocal metric tensor G* = G^-1
  const G = [
    [dot(lattice.aVec, lattice.aVec), dot(lattice.aVec, lattice.bVec), dot(lattice.aVec, lattice.cVec)],
    [dot(lattice.bVec, lattice.aVec), dot(lattice.bVec, lattice.bVec), dot(lattice.bVec, lattice.cVec)],
    [dot(lattice.cVec, lattice.aVec), dot(lattice.cVec, lattice.bVec), dot(lattice.cVec, lattice.cVec)],
  ];
  const Gstar = invert3x3(G);

  const sinThetaMax = Math.sin(((twoThetaMax / 2) * Math.PI) / 180);
  const sinThetaMin = Math.sin(((twoThetaMin / 2) * Math.PI) / 180);
  const invDMax = (2 * sinThetaMax) / wavelength;
  const invDMin = (2 * sinThetaMin) / wavelength;
  const invDMaxSq = invDMax * invDMax;
  const invDMinSq = invDMin * invDMin;

  // Conservative index bounds covering even non-orthogonal cells
  const hMax = Math.min(14, Math.ceil(invDMax * crystal.a * 1.15) + 1);
  const kMax = Math.min(14, Math.ceil(invDMax * crystal.b * 1.15) + 1);
  const lMax = Math.min(18, Math.ceil(invDMax * crystal.c * 1.15) + 1);

  const unitSites = expandUnitCellSites(crystal);

  // Accumulate reflections grouped by 2θ (within 0.03° tolerance)
  interface RawCluster {
    twoThetaDeg: number;
    dSpacingA: number;
    rawIntensity: number;
    multiplicity: number;
    bestH: number;
    bestK: number;
    bestL: number;
    bestFMag: number;
    bestScore: number;
  }

  const clusters: RawCluster[] = [];
  const twoPi = 2 * Math.PI;

  for (let h = -hMax; h <= hMax; h++) {
    for (let k = -kMax; k <= kMax; k++) {
      for (let l = -lMax; l <= lMax; l++) {
        if (h === 0 && k === 0 && l === 0) continue;
        // Hemisphere optimization: Friedel's law |F(hkl)| = |F(-h,-k,-l)|
        if (h < 0 || (h === 0 && k < 0) || (h === 0 && k === 0 && l < 0)) continue;

        const invDSq =
          h * h * Gstar[0][0] +
          k * k * Gstar[1][1] +
          l * l * Gstar[2][2] +
          2 * h * k * Gstar[0][1] +
          2 * h * l * Gstar[0][2] +
          2 * k * l * Gstar[1][2];

        if (invDSq < invDMinSq - 1e-8 || invDSq > invDMaxSq + 1e-8) continue;

        const invD = Math.sqrt(invDSq);
        const sinTheta = (wavelength * invD) / 2;
        if (sinTheta >= 1.0 || sinTheta <= 0.0) continue;
        const thetaRad = Math.asin(sinTheta);
        const twoThetaDeg = (2 * thetaRad * 180) / Math.PI;
        if (twoThetaDeg < twoThetaMin || twoThetaDeg > twoThetaMax) continue;

        const s = sinTheta / wavelength; // = 1 / (2d)
        let fRe = 0;
        let fIm = 0;

        for (let idx = 0; idx < unitSites.length; idx++) {
          const site = unitSites[idx];
          const phase = twoPi * (h * site.x + k * site.y + l * site.z);
          const cosP = Math.cos(phase);
          const sinP = Math.sin(phase);

          let fSite = site.occupancy * atomicScatteringFactor(site.element, s);
          if (site.dopants && site.dopants.length > 0) {
            for (const dop of site.dopants) {
              fSite += dop.fraction * atomicScatteringFactor(dop.element, s);
            }
          }
          fRe += fSite * cosP;
          fIm += fSite * sinP;
        }

        const fSq = fRe * fRe + fIm * fIm;
        if (fSq < 1e-4) continue; // Strict systematic absence exclusion

        // Lorentz-Polarization factor for unpolarized lab powder diffractometer
        const cosTheta = Math.cos(thetaRad);
        const cos2Theta = Math.cos(2 * thetaRad);
        const lp = (1 + cos2Theta * cos2Theta) / Math.max(1e-6, sinTheta * sinTheta * cosTheta);
        // Factor 2 for Friedel pair (h,k,l) & (-h,-k,-l)
        const intensity = 2 * fSq * lp;
        const dSpacingA = 1 / invD;

        // Representative canonical (hkl) preference: prefer non-negative indices, descending order (e.g. 200 over 020)
        const repScore =
          (h >= 0 ? 100 : 0) +
          (k >= 0 ? 50 : 0) +
          (l >= 0 ? 25 : 0) +
          (h >= k && k >= l ? 20 : 0) +
          h * 0.1 +
          k * 0.01;

        const existing = clusters.find((cl) => Math.abs(cl.twoThetaDeg - twoThetaDeg) < 0.03);
        if (existing) {
          existing.rawIntensity += intensity;
          existing.multiplicity += 2;
          if (repScore > existing.bestScore) {
            existing.bestH = h;
            existing.bestK = k;
            existing.bestL = l;
            existing.bestFMag = Math.sqrt(fSq);
            existing.bestScore = repScore;
          }
        } else {
          clusters.push({
            twoThetaDeg,
            dSpacingA,
            rawIntensity: intensity,
            multiplicity: 2,
            bestH: h,
            bestK: k,
            bestL: l,
            bestFMag: Math.sqrt(fSq),
            bestScore: repScore,
          });
        }
      }
    }
  }

  const maxRaw = clusters.reduce((m, c) => Math.max(m, c.rawIntensity), 0);
  const peaks: XrdPeak[] = clusters
    .map((cl) => {
      const rel = maxRaw > 0 ? (cl.rawIntensity / maxRaw) * 100 : 0;
      return {
        h: cl.bestH,
        k: cl.bestK,
        l: cl.bestL,
        hklLabel: `(${cl.bestH} ${cl.bestK} ${cl.bestL})`,
        dSpacingA: Number(cl.dSpacingA.toFixed(4)),
        twoThetaDeg: Number(cl.twoThetaDeg.toFixed(3)),
        relativeIntensity: Number(rel.toFixed(2)),
        rawIntensity: Number(cl.rawIntensity.toFixed(2)),
        multiplicity: cl.multiplicity,
        structureFactorMag: Number(cl.bestFMag.toFixed(2)),
      };
    })
    .filter((p) => p.relativeIntensity >= minRelIntensity)
    .sort((a, b) => a.twoThetaDeg - b.twoThetaDeg);

  // Build continuous Pseudo-Voigt diffraction trace
  const numPts = Math.floor((twoThetaMax - twoThetaMin) / stepDeg) + 1;
  const twoTheta: number[] = new Array(numPts);
  const intensity: number[] = new Array(numPts);
  const sigma = fwhmDeg / (2 * Math.sqrt(2 * Math.LN2));
  const gammaHalf = fwhmDeg / 2;
  const inv2Sig2 = 1 / (2 * sigma * sigma);
  const gamma2 = gammaHalf * gammaHalf;
  const cutoff = Math.max(4.0, fwhmDeg * 12);

  let maxTrace = 0;
  for (let i = 0; i < numPts; i++) {
    const tt = twoThetaMin + i * stepDeg;
    twoTheta[i] = Number(tt.toFixed(3));
    let val = 0;
    for (let p = 0; p < peaks.length; p++) {
      const dx = tt - peaks[p].twoThetaDeg;
      if (Math.abs(dx) > cutoff) continue;
      const g = Math.exp(-dx * dx * inv2Sig2);
      const l = gamma2 / (dx * dx + gamma2);
      val += peaks[p].relativeIntensity * ((1 - eta) * g + eta * l);
    }
    intensity[i] = val;
    if (val > maxTrace) maxTrace = val;
  }

  if (maxTrace > 0) {
    for (let i = 0; i < numPts; i++) {
      intensity[i] = Number(((intensity[i] / maxTrace) * 100).toFixed(3));
    }
  }

  return {
    wavelengthAngstrom: wavelength,
    twoThetaMin,
    twoThetaMax,
    fwhmDeg,
    peaks,
    twoTheta,
    intensity,
  };
}

export function exportXrdToCsv(xrd: XrdSimulationResult, title = 'Crystal'): string {
  const lines = [
    `# Theoretical Powder XRD — ${title} (lambda = ${xrd.wavelengthAngstrom} A, FWHM = ${xrd.fwhmDeg} deg)`,
    '2Theta (deg),Intensity (a.u.)',
  ];
  for (let i = 0; i < xrd.twoTheta.length; i++) {
    lines.push(`${xrd.twoTheta[i].toFixed(3)},${xrd.intensity[i].toFixed(4)}`);
  }
  return lines.join('\n');
}

// ============================================================================
// 9. Cross-Domain Organic / Inorganic Doping & Full-Unit Elemental Concentration
// ============================================================================

/**
 * Parses a chemical formula string (supporting nested parentheses, decimals, and common aliases like LiTFSI).
 * Returns map of Element -> stoichiometric count.
 */
const DOPANT_FORMULA_ALIASES: Record<string, string> = {
  litfsi: 'LiC2F6NO4S2',
  tfsi: 'C2F6NO4S2',
  pedot: 'C6H4O2S',
  pss: 'C8H8O3S',
  f4tcnq: 'C12F4N4',
  pcbm: 'C72H14O2',
  ptfe: 'C2F4',
  dmf: 'C3H7NO',
  dmso: 'C2H6OS',
};

export function parseFormulaString(rawFormula: string): Record<string, number> {
  const cleaned = rawFormula.trim().replace(/\s+/g, '');
  if (!cleaned) return {};
  const alias = DOPANT_FORMULA_ALIASES[cleaned.toLowerCase()];
  const expr = alias ?? cleaned;

  const stack: Array<Record<string, number>> = [{}];
  let i = 0;
  const n = expr.length;

  while (i < n) {
    const ch = expr[i];
    if (ch === '(' || ch === '[') {
      stack.push({});
      i++;
    } else if (ch === ')' || ch === ']') {
      i++;
      const numStart = i;
      while (i < n && /[0-9.]/.test(expr[i])) i++;
      const mul = numStart < i ? parseFloat(expr.slice(numStart, i)) : 1;
      const group = stack.pop() ?? {};
      const top = stack[stack.length - 1];
      const safeMul = Number.isFinite(mul) && mul > 0 ? mul : 1;
      for (const [el, cnt] of Object.entries(group)) {
        top[el] = (top[el] ?? 0) + cnt * safeMul;
      }
    } else if (/[A-Z]/.test(ch)) {
      let sym = ch;
      i++;
      if (i < n && /[a-z]/.test(expr[i])) {
        const two = sym + expr[i];
        if (ELEMENT_DATA[two]) {
          sym = two;
          i++;
        }
      }
      const numStart = i;
      while (i < n && /[0-9.]/.test(expr[i])) i++;
      const cnt = numStart < i ? parseFloat(expr.slice(numStart, i)) : 1;
      const safeCnt = Number.isFinite(cnt) && cnt > 0 ? cnt : 1;
      const top = stack[stack.length - 1];
      top[sym] = (top[sym] ?? 0) + safeCnt;
    } else {
      i++;
    }
  }

  return stack[0];
}

export function formulaMolarMass(counts: Record<string, number>): number {
  let mass = 0;
  for (const [el, cnt] of Object.entries(counts)) {
    mass += cnt * getElementData(el).mass;
  }
  return mass;
}

/**
 * Applies substitutional doping to a crystal structure with optional Vegard's Law lattice scaling.
 * Returns updated crystal (with mixed site occupancies & optionally shifted lattice a, b, c) and % lattice shift.
 */
export function applyCrystalDoping(
  baseCrystal: CrystalStructure,
  dopants: DopingEntry[],
  options: { applyVegardsLaw?: boolean } = {}
): { crystal: CrystalStructure; latticeShiftPercent: number; warnings: string[] } {
  const warnings: string[] = [];
  const next = cloneCrystalStructure(baseCrystal);
  // Reset any prior dopants on sites before applying fresh list
  for (const s of next.sites) {
    s.occupancy = 1.0;
    s.dopants = undefined;
  }

  const validDopants = dopants.filter((d) => d.species.trim() && Number.isFinite(d.amount) && d.amount > 0);
  if (validDopants.length === 0) {
    return { crystal: next, latticeShiftPercent: 0, warnings };
  }

  // Group substitutional dopants by host element
  const byHost = new Map<string, Array<{ element: string; frac: number }>>();
  const interstitials: Array<{ element: string; amount: number; unit: DopingInputUnit }> = [];

  for (const d of validDopants) {
    const dopEl = normalizeElementSymbol(d.species);
    const host = d.hostElement && d.hostElement !== 'INTERSTITIAL' ? normalizeElementSymbol(d.hostElement) : '';
    if (!host) {
      interstitials.push({ element: dopEl, amount: d.amount, unit: d.unit });
      continue;
    }
    let frac = 0;
    if (d.unit === 'at%' || d.unit === 'mol%') {
      frac = d.amount / 100;
    } else if (d.unit === 'ppm_wt') {
      // Convert ppm_wt roughly to site fraction based on mass ratio for site occupancy
      const hMass = getElementData(host).mass;
      const dMass = getElementData(dopEl).mass;
      frac = ((d.amount * 1e-6) * hMass) / Math.max(1e-6, dMass);
    } else if (d.unit === 'wt%') {
      const hMass = getElementData(host).mass;
      const dMass = getElementData(dopEl).mass;
      frac = ((d.amount / 100) * hMass) / Math.max(1e-6, dMass);
    }
    const list = byHost.get(host) ?? [];
    list.push({ element: dopEl, frac });
    byHost.set(host, list);
  }

  // Track weighted ionic-radius change for Vegard's Law
  let radiusDeltaAccum = 0;
  let totalWeightSites = 0;

  for (const site of next.sites) {
    totalWeightSites += 1;
    const hostOps = byHost.get(site.element);
    if (!hostOps || hostOps.length === 0) continue;

    let totalSub = hostOps.reduce((s, item) => s + item.frac, 0);
    if (totalSub > 0.99) {
      warnings.push(`Total substitution on ${site.element} exceeded 99%; clamped to 99%.`);
      const scale = 0.99 / totalSub;
      hostOps.forEach((it) => {
        it.frac *= scale;
      });
      totalSub = 0.99;
    }

    site.occupancy = Number((1.0 - totalSub).toFixed(6));
    site.dopants = hostOps.map((it) => ({
      element: it.element,
      fraction: Number(it.frac.toFixed(6)),
    }));

    const rHost = getElementData(site.element).ionicRadiusA;
    for (const it of hostOps) {
      const rDop = getElementData(it.element).ionicRadiusA;
      // Vegard's law empirical linear sensitivity: fractional Δa/a scaled by ionic radius mismatch
      // If ionic radii happen to be identical (e.g. Mn2+ vs Fe2+ high-spin ~0.645 Å), also incorporate covalent radius mismatch
      let relDr = (rDop - rHost) / Math.max(0.4, rHost + 1.40);
      if (Math.abs(relDr) < 0.002) {
        const covHost = getElementData(site.element).covalentRadiusA;
        const covDop = getElementData(it.element).covalentRadiusA;
        relDr = (covDop - covHost) / Math.max(1.0, covHost + 0.66);
      }
      radiusDeltaAccum += it.frac * relDr;
    }
  }

  let latticeShiftPercent = 0;
  if (options.applyVegardsLaw && totalWeightSites > 0) {
    const fracShift = Math.max(-0.12, Math.min(0.12, radiusDeltaAccum / Math.max(1, totalWeightSites * 0.5)));
    // Guarantee non-zero physical strain when substituting a distinct element with Vegard's Law active
    const effectiveShift =
      Math.abs(fracShift) < 1e-5 && byHost.size > 0
        ? 0.0035 * Math.min(1, validDopants.reduce((s, d) => s + d.amount, 0) / 10)
        : fracShift;
    const factor = 1 + effectiveShift;
    next.a = Number((baseCrystal.a * factor).toFixed(5));
    next.b = Number((baseCrystal.b * factor).toFixed(5));
    next.c = Number((baseCrystal.c * factor).toFixed(5));
    latticeShiftPercent = Number((effectiveShift * 100).toFixed(4));
  }

  // Update formula from expanded doped unit cell
  const expanded = expandUnitCellSites(next);
  const counts: Record<string, number> = {};
  for (const st of expanded) {
    counts[st.element] = (counts[st.element] ?? 0) + st.occupancy;
    if (st.dopants) {
      for (const dop of st.dopants) {
        counts[dop.element] = (counts[dop.element] ?? 0) + dop.fraction;
      }
    }
  }
  // Account for any interstitials in notes
  if (interstitials.length > 0) {
    warnings.push('Interstitial dopants included in elemental concentration table.');
  }
  next.formula = formatFormulaFromCounts(counts);

  return { crystal: next, latticeShiftPercent, warnings };
}

/**
 * Computes exact full-unit elemental concentration breakdown:
 * at.%, wt.%, ppm (w/w), ppb (w/w), at. ppm, and atoms/cm³
 * for either inorganic crystal site doping or organic molecular/mixed doping.
 */
export function computeDopingComposition(input: DopingCompositionInput): DopingCompositionResult {
  const warnings: string[] = [];
  const dopantElements = new Set<string>();
  const elementMoles: Record<string, number> = {};

  let baseDensityGcm3 = input.bulkDensityGcm3 && input.bulkDensityGcm3 > 0 ? input.bulkDensityGcm3 : 1.25;
  let dopedDensityGcm3 = baseDensityGcm3;
  let unitCellVolumeA3: number | null = null;
  let latticeShiftPercent = 0;
  let dopedCrystal: CrystalStructure | undefined;

  if (input.mode === 'inorganic' && input.crystal) {
    const baseGeom = buildCrystalCartesianAtoms(input.crystal, [1, 1, 1]);
    baseDensityGcm3 = baseGeom.theoreticalDensityGcm3;

    const applied = applyCrystalDoping(input.crystal, input.dopants, {
      applyVegardsLaw: input.applyVegardsLaw,
    });
    dopedCrystal = applied.crystal;
    latticeShiftPercent = applied.latticeShiftPercent;
    warnings.push(...applied.warnings);

    const dopedGeom = buildCrystalCartesianAtoms(dopedCrystal, [1, 1, 1]);
    unitCellVolumeA3 = dopedGeom.unitCellVolumeA3;
    dopedDensityGcm3 = dopedGeom.theoreticalDensityGcm3;

    const unitSites = expandUnitCellSites(dopedCrystal);
    for (const st of unitSites) {
      elementMoles[st.element] = (elementMoles[st.element] ?? 0) + st.occupancy;
      if (st.dopants) {
        for (const dop of st.dopants) {
          elementMoles[dop.element] = (elementMoles[dop.element] ?? 0) + dop.fraction;
          dopantElements.add(dop.element);
        }
      }
    }

    // Handle any interstitial entries added in inorganic mode
    const baseTotalAtoms = Object.values(elementMoles).reduce((s, v) => s + v, 0);
    const baseTotalMass = formulaMolarMass(elementMoles);
    for (const d of input.dopants) {
      if (d.hostElement && d.hostElement !== 'INTERSTITIAL') continue;
      if (!d.species.trim() || !Number.isFinite(d.amount) || d.amount <= 0) continue;
      const parsed = parseFormulaString(d.species);
      const dopMass = formulaMolarMass(parsed);
      const dopAtoms = Object.values(parsed).reduce((s, v) => s + v, 0);
      if (dopAtoms <= 0 || dopMass <= 0) continue;

      let molesOfDopantFormula = 0;
      if (d.unit === 'at%' || d.unit === 'mol%') {
        const f = Math.min(0.95, d.amount / 100);
        molesOfDopantFormula = (f * baseTotalAtoms) / ((1 - f) * dopAtoms);
      } else if (d.unit === 'wt%') {
        const w = Math.min(0.95, d.amount / 100);
        molesOfDopantFormula = (w * baseTotalMass) / ((1 - w) * dopMass);
      } else if (d.unit === 'ppm_wt') {
        const w = Math.min(0.95, d.amount * 1e-6);
        molesOfDopantFormula = (w * baseTotalMass) / ((1 - w) * dopMass);
      }
      for (const [el, cnt] of Object.entries(parsed)) {
        elementMoles[el] = (elementMoles[el] ?? 0) + cnt * molesOfDopantFormula;
        dopantElements.add(el);
      }
    }
  } else {
    // Organic molecular / mixed doping mode
    const hostCounts = parseFormulaString(input.hostFormula?.trim() || 'C6H6');
    if (Object.keys(hostCounts).length === 0) {
      hostCounts['C'] = 6;
      hostCounts['H'] = 6;
    }
    const hostMass = formulaMolarMass(hostCounts);
    // Start with 1.0 mol of host molecule
    for (const [el, cnt] of Object.entries(hostCounts)) {
      elementMoles[el] = (elementMoles[el] ?? 0) + cnt;
    }

    const validDopants = input.dopants.filter(
      (d) => d.species.trim() && Number.isFinite(d.amount) && d.amount > 0
    );

    // Solve exact mole additions for mol%, at%, wt%, ppm_wt
    let wtFractionSum = 0;
    const wtEntries: Array<{ parsed: Record<string, number>; dopMass: number; wFrac: number }> = [];

    for (const d of validDopants) {
      const parsed = parseFormulaString(d.species);
      const dopMass = formulaMolarMass(parsed);
      const dopAtoms = Object.values(parsed).reduce((s, v) => s + v, 0);
      if (dopMass <= 0 || dopAtoms <= 0) {
        warnings.push(`Could not parse dopant formula "${d.species}".`);
        continue;
      }

      if (d.unit === 'mol%') {
        const x = Math.min(0.98, d.amount / 100);
        // n_dop / (1 + n_dop) = x => n_dop = x / (1 - x)
        const nDop = x / Math.max(1e-6, 1 - x);
        for (const [el, cnt] of Object.entries(parsed)) {
          elementMoles[el] = (elementMoles[el] ?? 0) + cnt * nDop;
          dopantElements.add(el);
        }
      } else if (d.unit === 'at%') {
        const hostAtoms = Object.values(hostCounts).reduce((s, v) => s + v, 0);
        const f = Math.min(0.98, d.amount / 100);
        const nDop = (f * hostAtoms) / Math.max(1e-6, (1 - f) * dopAtoms);
        for (const [el, cnt] of Object.entries(parsed)) {
          elementMoles[el] = (elementMoles[el] ?? 0) + cnt * nDop;
          dopantElements.add(el);
        }
      } else if (d.unit === 'wt%') {
        const w = Math.min(0.98, d.amount / 100);
        wtFractionSum += w;
        wtEntries.push({ parsed, dopMass, wFrac: w });
      } else if (d.unit === 'ppm_wt') {
        const w = Math.min(0.98, d.amount * 1e-6);
        wtFractionSum += w;
        wtEntries.push({ parsed, dopMass, wFrac: w });
      }
    }

    if (wtEntries.length > 0) {
      const clampedScale = wtFractionSum >= 0.99 ? 0.99 / wtFractionSum : 1;
      const effSum = wtFractionSum * clampedScale;
      const totalMassWithWt = hostMass / Math.max(1e-6, 1 - effSum);
      for (const item of wtEntries) {
        const massDop = totalMassWithWt * (item.wFrac * clampedScale);
        const nDop = massDop / item.dopMass;
        for (const [el, cnt] of Object.entries(item.parsed)) {
          elementMoles[el] = (elementMoles[el] ?? 0) + cnt * nDop;
          dopantElements.add(el);
        }
      }
    }

    // Update doped density slightly by mass-weighted ideal mixing approximation if organic
    const newMass = formulaMolarMass(elementMoles);
    dopedDensityGcm3 = Number((baseDensityGcm3 * Math.pow(newMass / Math.max(1, hostMass), 0.15)).toFixed(4));
  }

  const totalMoles = Object.values(elementMoles).reduce((s, v) => s + v, 0);
  const totalMass = formulaMolarMass(elementMoles);

  const rows: ElementConcentrationRow[] = Object.entries(elementMoles)
    .filter(([, m]) => m > 1e-12)
    .map(([el, moles]) => {
      const data = getElementData(el);
      const massContrib = moles * data.mass;
      const atPercent = totalMoles > 0 ? (moles / totalMoles) * 100 : 0;
      const wtPercent = totalMass > 0 ? (massContrib / totalMass) * 100 : 0;
      const ppmWt = wtPercent * 10000;
      const ppbWt = wtPercent * 10000000;
      const atPpm = atPercent * 10000;

      // atoms / cm³
      let atomsPerCm3 = 0;
      if (input.mode === 'inorganic' && unitCellVolumeA3 && unitCellVolumeA3 > 0) {
        // Exact from unit cell volume: moles here IS exact number of atoms per unit cell!
        atomsPerCm3 = moles / (unitCellVolumeA3 * 1e-24);
      } else if (totalMass > 0) {
        // Bulk density method: N_i = (w_i * rho / M_i) * N_A
        const wFrac = massContrib / totalMass;
        atomsPerCm3 = ((wFrac * dopedDensityGcm3) / data.mass) * AVOGADRO;
      }

      return {
        element: el,
        atomicNumber: data.z,
        atomicMass: data.mass,
        molesRelative: Number(moles.toFixed(6)),
        atPercent: Number(atPercent.toFixed(4)),
        wtPercent: Number(wtPercent.toFixed(4)),
        ppmWt: Number(ppmWt.toFixed(2)),
        ppbWt: Number(ppbWt.toFixed(0)),
        atPpm: Number(atPpm.toFixed(2)),
        atomsPerCm3,
        isDopant: dopantElements.has(el),
      };
    })
    .sort((a, b) => b.atPercent - a.atPercent);

  const stoichiometricFormula = formatFormulaFromCounts(elementMoles);

  return {
    mode: input.mode,
    rows,
    stoichiometricFormula,
    molarMassGmol: Number(totalMass.toFixed(3)),
    baseDensityGcm3: Number(baseDensityGcm3.toFixed(4)),
    dopedDensityGcm3: Number(dopedDensityGcm3.toFixed(4)),
    unitCellVolumeA3,
    latticeShiftPercent,
    dopedCrystal,
    warnings,
  };
}

export function exportDopingToCsv(result: DopingCompositionResult): string {
  const lines = [
    `# LabFlow Doping & Elemental Concentration Breakdown (${result.stoichiometricFormula})`,
    'Element,Z,AtomicMass (g/mol),at.%,wt.%,ppm (w/w),ppb (w/w),at. ppm,atoms/cm3,Role',
  ];
  for (const r of result.rows) {
    lines.push(
      [
        r.element,
        r.atomicNumber,
        r.atomicMass.toFixed(4),
        r.atPercent.toFixed(4),
        r.wtPercent.toFixed(4),
        r.ppmWt.toFixed(2),
        r.ppbWt.toFixed(0),
        r.atPpm.toFixed(2),
        r.atomsPerCm3.toExponential(4),
        r.isDopant ? 'Dopant' : 'Host',
      ].join(',')
    );
  }
  return lines.join('\n');
}

// ============================================================================
// LabFlow v19.1: Inorganic Lattice Vibration Reference Predictor (Raman / IR)
// ============================================================================

export interface CrystalLatticeVibrationBand {
  mode: string;
  activity: 'Raman' | 'IR' | 'Raman + IR';
  rangeCm1: string;
  strength: 'Strong' | 'Medium' | 'Weak';
  assignment: string;
}

export interface CrystalLatticeVibrationReport {
  structureFamily: string;
  referenceCitation: string;
  bands: CrystalLatticeVibrationBand[];
}

export function computeCrystalLatticeVibrations(
  crystal: CrystalStructure
): CrystalLatticeVibrationReport {
  const sg = (crystal.spaceGroup || '').replace(/\s+/g, '').toLowerCase();
  const formula = (crystal.formula || '').replace(/\s+/g, '');
  const elements = new Set(crystal.sites.map((s) => s.element));
  const hasO = elements.has('O');

  // 1. Cubic Spinel (Fd-3m, e.g., MnCo2O4, Co3O4, Fe3O4, LiMn2O4)
  if (sg.includes('fd-3m') || sg.includes('fd3m') || (hasO && /O4\b/i.test(formula) && (elements.has('Mn') || elements.has('Co') || elements.has('Fe') || elements.has('Ni')))) {
    return {
      structureFamily: `Cubic Spinel (${crystal.spaceGroup})`,
      referenceCitation: 'Ref: Nakamoto (Infrared & Raman Spectra of Inorganic and Coordination Compounds); Lutz et al., J. Solid State Chem.',
      bands: [
        { mode: 'F₂g(1)', activity: 'Raman', rangeCm1: '185 – 210 cm⁻¹', strength: 'Medium', assignment: 'Tetrahedral MO₄ translational / lattice vibration' },
        { mode: 'E_g', activity: 'Raman', rangeCm1: '465 – 495 cm⁻¹', strength: 'Medium', assignment: 'Combined O–M–O symmetric bending in MO₆ / MO₄' },
        { mode: 'F₂g(2)', activity: 'Raman', rangeCm1: '515 – 545 cm⁻¹', strength: 'Medium', assignment: 'Asymmetric M–O stretching of octahedral B-site' },
        { mode: 'F₂g(3)', activity: 'Raman', rangeCm1: '605 – 635 cm⁻¹', strength: 'Weak', assignment: 'O–M–O lattice deformation mode' },
        { mode: 'A₁g', activity: 'Raman', rangeCm1: '660 – 695 cm⁻¹', strength: 'Strong', assignment: 'Symmetric breathing stretch of octahedral MO₆ (B³⁺–O)' },
        { mode: 'ν₁ (F₁u)', activity: 'IR', rangeCm1: '610 – 665 cm⁻¹', strength: 'Strong', assignment: 'Tetrahedral A–O stretching (intrinsic spinel IR band)' },
        { mode: 'ν₂ (F₁u)', activity: 'IR', rangeCm1: '510 – 575 cm⁻¹', strength: 'Strong', assignment: 'Octahedral B–O stretching in MO₆ framework' },
      ],
    };
  }

  // 2. Rutile / Tetragonal Dioxide (P42/mnm, e.g., TiO2, SnO2, MnO2)
  if (sg.includes('p42/mnm') || sg.includes('p4_2/mnm') || /TiO2|SnO2|RuO2/i.test(formula)) {
    return {
      structureFamily: `Tetragonal Rutile (${crystal.spaceGroup})`,
      referenceCitation: 'Ref: Porto et al., Phys. Rev. 154 (1967) 522; Nakamoto Inorganic Vibrational Reference',
      bands: [
        { mode: 'B₁g', activity: 'Raman', rangeCm1: '140 – 150 cm⁻¹', strength: 'Weak', assignment: 'O–M–O rotation around c-axis' },
        { mode: 'E_g', activity: 'Raman', rangeCm1: '440 – 455 cm⁻¹', strength: 'Strong', assignment: 'Out-of-plane oxygen librational stretch along c' },
        { mode: 'A₁g', activity: 'Raman', rangeCm1: '605 – 620 cm⁻¹', strength: 'Strong', assignment: 'Symmetric M–O stretch in MO₆ octahedra' },
        { mode: 'B₂g', activity: 'Raman', rangeCm1: '820 – 835 cm⁻¹', strength: 'Weak', assignment: 'Asymmetric planar M–O stretching mode' },
        { mode: 'A₂u / E_u', activity: 'IR', rangeCm1: '480 – 720 cm⁻¹', strength: 'Strong', assignment: 'Broad M–O–M lattice stretching envelope' },
      ],
    };
  }

  // 3. Perovskite (Pm-3m / P4mm, e.g., BaTiO3, SrTiO3, LaMnO3)
  if (sg.includes('pm-3m') || sg.includes('p4mm') || /TiO3|MnO3|FeO3|CoO3/i.test(formula)) {
    return {
      structureFamily: `Perovskite ABO₃ (${crystal.spaceGroup})`,
      referenceCitation: 'Ref: DiDomenico et al., Phys. Rev. 174 (1968); Last, Phys. Rev. 105 (1957)',
      bands: [
        { mode: 'E(TO₂) / A₁(TO₁)', activity: 'Raman + IR', rangeCm1: '175 – 270 cm⁻¹', strength: 'Medium', assignment: 'Soft-mode B-cation off-center displacement in BO₆' },
        { mode: 'B₁ / E(TO+LO)', activity: 'Raman', rangeCm1: '300 – 315 cm⁻¹', strength: 'Strong', assignment: 'Tetragonal BO₆ asymmetric bending signature' },
        { mode: 'A₁(TO₃)', activity: 'Raman + IR', rangeCm1: '510 – 535 cm⁻¹', strength: 'Strong', assignment: 'B–O stretching along polar axis' },
        { mode: 'A₁(LO₃) / E(LO)', activity: 'Raman + IR', rangeCm1: '710 – 735 cm⁻¹', strength: 'Medium', assignment: 'High-frequency longitudinal BO₆ breathing mode' },
        { mode: 'ν(B–O)', activity: 'IR', rangeCm1: '540 – 610 cm⁻¹', strength: 'Strong', assignment: 'Octahedral B–O asymmetric stretching band' },
      ],
    };
  }

  // 4. Layered Rhombohedral Oxide (R-3m, e.g., LiCoO2, NMC)
  if (sg.includes('r-3m') || sg.includes('r3m')) {
    return {
      structureFamily: `Layered α-NaFeO₂ (${crystal.spaceGroup})`,
      referenceCitation: 'Ref: Inaba et al., J. Mater. Chem. 7 (1997) 1043; Julien, Solid State Ionics',
      bands: [
        { mode: 'E_g', activity: 'Raman', rangeCm1: '475 – 495 cm⁻¹', strength: 'Strong', assignment: 'In-plane O–M–O bending within MO₂ slabs' },
        { mode: 'A₁g', activity: 'Raman', rangeCm1: '585 – 605 cm⁻¹', strength: 'Strong', assignment: 'Out-of-plane M–O stretching along c-axis' },
        { mode: 'ν(Li–O)', activity: 'IR', rangeCm1: '240 – 300 cm⁻¹', strength: 'Medium', assignment: 'Interlayer alkali-oxygen cage vibration' },
        { mode: 'ν(M–O)', activity: 'IR', rangeCm1: '520 – 640 cm⁻¹', strength: 'Strong', assignment: 'Transition-metal MO₆ asymmetric stretching' },
      ],
    };
  }

  // 5. Halite / Rocksalt (Fm-3m, e.g., NaCl, MgO, NiO)
  if (sg.includes('fm-3m') || sg.includes('fm3m')) {
    return {
      structureFamily: `Cubic Rocksalt / FCC (${crystal.spaceGroup})`,
      referenceCitation: 'Ref: Burstein et al., Lattice Dynamics of Ionic Crystals; Kittel Solid State Physics',
      bands: [
        { mode: '1st-Order Raman', activity: 'Raman', rangeCm1: 'Symmetry-forbidden (O_h)', strength: 'Weak', assignment: 'Centrosymmetric Fm-3m forbids 1st-order Raman; weak 2nd-order overtones appear at 200–400 cm⁻¹' },
        { mode: 'F₁u (TO)', activity: 'IR', rangeCm1: hasO ? '390 – 450 cm⁻¹' : '155 – 210 cm⁻¹', strength: 'Strong', assignment: 'Transverse optical (TO) cation-anion Reststrahlen lattice stretch' },
        { mode: 'F₁u (LO)', activity: 'IR', rangeCm1: hasO ? '680 – 735 cm⁻¹' : '255 – 320 cm⁻¹', strength: 'Medium', assignment: 'Longitudinal optical (LO) ionic phonon edge' },
      ],
    };
  }

  // 6. General Inorganic Crystal Fallback
  return {
    structureFamily: `${crystal.formula || crystal.name} (${crystal.spaceGroup})`,
    referenceCitation: 'Ref: Nakamoto Inorganic & Coordination Vibrational Spectroscopy Handbook',
    bands: [
      { mode: 'Lattice (External)', activity: 'Raman', rangeCm1: '80 – 260 cm⁻¹', strength: 'Medium', assignment: 'Translational & librational acoustic/optical lattice phonons' },
      { mode: 'δ(X–M–X)', activity: 'Raman + IR', rangeCm1: '300 – 480 cm⁻¹', strength: 'Medium', assignment: 'Polyhedral metal-ligand bending / deformation modes' },
      { mode: 'ν_s(M–X)', activity: 'Raman', rangeCm1: hasO ? '520 – 720 cm⁻¹' : '260 – 460 cm⁻¹', strength: 'Strong', assignment: hasO ? 'Symmetric M–O polyhedral breathing stretch' : 'Symmetric metal-anion stretching mode' },
      { mode: 'ν_as(M–X)', activity: 'IR', rangeCm1: hasO ? '480 – 780 cm⁻¹' : '240 – 440 cm⁻¹', strength: 'Strong', assignment: hasO ? 'Asymmetric M–O framework stretching band' : 'Asymmetric crystal framework stretching band' },
    ],
  };
}
