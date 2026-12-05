// SPDX-License-Identifier: GPL-3.0-or-later
// LabFlow v8.2 Full 118-Element IUPAC Periodic Table & Universal Chemistry Stoichiometry Engine

export type ElementCategory =
  | 'nonmetal'
  | 'noble-gas'
  | 'alkali'
  | 'alkaline-earth'
  | 'metalloid'
  | 'halogen'
  | 'transition-metal'
  | 'post-transition'
  | 'lanthanide'
  | 'actinide';

export interface ElementData {
  symbol: string;
  name: string;
  atomicNumber: number;
  atomicWeight: number;
  exactMass: number;
  period: number;
  group: number; // 1..18 (0 for f-block lanthanide/actinide rows)
  gridRow: number; // 1..7 main table, 9 lanthanides, 10 actinides
  gridCol: number; // 1..18
  category: ElementCategory;
  cpkColor: string;
  canvasColorLight: string;
  canvasColorDark: string;
  covalentRadius: number;
  defaultValences: number[];
  organicSubset: boolean;
}

type RawElementTuple = [
  z: number,
  symbol: string,
  name: string,
  atomicWeight: number,
  exactMass: number,
  period: number,
  group: number,
  category: ElementCategory,
  covalentRadius: number,
  valences: number[],
  cpkColor: string,
  canvasLight?: string,
  canvasDark?: string,
];

const ORGANIC_SUBSET = new Set(['H', 'B', 'C', 'N', 'O', 'F', 'Si', 'P', 'S', 'Cl', 'Br', 'I']);

const CATEGORY_TEXT_LIGHT: Record<ElementCategory, string> = {
  nonmetal: '#1E3A8A',
  'noble-gas': '#0E7490',
  alkali: '#6B21A8',
  'alkaline-earth': '#047857',
  metalloid: '#92400E',
  halogen: '#15803D',
  'transition-metal': '#0369A1',
  'post-transition': '#334155',
  lanthanide: '#0F766E',
  actinide: '#9D174D',
};

const CATEGORY_TEXT_DARK: Record<ElementCategory, string> = {
  nonmetal: '#93C5FD',
  'noble-gas': '#22D3EE',
  alkali: '#D8B4FE',
  'alkaline-earth': '#6EE7B7',
  metalloid: '#FCD34D',
  halogen: '#4ADE80',
  'transition-metal': '#38BDF8',
  'post-transition': '#CBD5E1',
  lanthanide: '#2DD4BF',
  actinide: '#F472B6',
};

// Complete 118 IUPAC elements (Z = 1..118) with standard atomic weights, monoisotopic masses,
// CPK/Jmol 3D colors, covalent radii (Angstrom), and common valences.
const RAW_ELEMENTS: RawElementTuple[] = [
  [1, 'H', 'Hydrogen', 1.008, 1.007825, 1, 1, 'nonmetal', 0.31, [1], '#F1F5F9', '#334155', '#E2E8F0'],
  [2, 'He', 'Helium', 4.0026, 4.002603, 1, 18, 'noble-gas', 0.28, [0], '#D9FFFF'],
  [3, 'Li', 'Lithium', 6.94, 7.016003, 2, 1, 'alkali', 1.28, [1], '#A855F7', '#6B21A8', '#C084FC'],
  [4, 'Be', 'Beryllium', 9.0122, 9.012183, 2, 2, 'alkaline-earth', 0.96, [2], '#C2FF00'],
  [5, 'B', 'Boron', 10.81, 11.009305, 2, 13, 'metalloid', 0.84, [3], '#FFB5B5', '#C2410C', '#FDBA74'],
  [6, 'C', 'Carbon', 12.011, 12.0, 2, 14, 'nonmetal', 0.76, [4], '#475569', '#0F172A', '#F8FAFC'],
  [7, 'N', 'Nitrogen', 14.007, 14.003074, 2, 15, 'nonmetal', 0.71, [3], '#3B82F6', '#1D4ED8', '#60A5FA'],
  [8, 'O', 'Oxygen', 15.999, 15.994915, 2, 16, 'nonmetal', 0.66, [2], '#EF4444', '#DC2626', '#F87171'],
  [9, 'F', 'Fluorine', 18.9984, 18.998403, 2, 17, 'halogen', 0.57, [1], '#22C55E', '#15803D', '#4ADE80'],
  [10, 'Ne', 'Neon', 20.1797, 19.99244, 2, 18, 'noble-gas', 0.58, [0], '#B3E3F5'],
  [11, 'Na', 'Sodium', 22.9898, 22.989769, 3, 1, 'alkali', 1.66, [1], '#8B5CF6', '#5B21B6', '#A78BFA'],
  [12, 'Mg', 'Magnesium', 24.305, 23.985042, 3, 2, 'alkaline-earth', 1.41, [2], '#10B981', '#047857', '#34D399'],
  [13, 'Al', 'Aluminum', 26.9815, 26.981538, 3, 13, 'post-transition', 1.21, [3, 4], '#94A3B8', '#047857', '#6EE7B7'],
  [14, 'Si', 'Silicon', 28.085, 27.976927, 3, 14, 'metalloid', 1.11, [4], '#D4A373', '#92400E', '#FCD34D'],
  [15, 'P', 'Phosphorus', 30.9738, 30.973762, 3, 15, 'nonmetal', 1.07, [3, 5], '#F97316', '#C2410C', '#FB923C'],
  [16, 'S', 'Sulfur', 32.06, 31.972071, 3, 16, 'nonmetal', 1.05, [2, 4, 6], '#EAB308', '#A16207', '#FACC15'],
  [17, 'Cl', 'Chlorine', 35.45, 34.968853, 3, 17, 'halogen', 1.02, [1], '#16A34A', '#15803D', '#4ADE80'],
  [18, 'Ar', 'Argon', 39.948, 39.962383, 3, 18, 'noble-gas', 1.06, [0], '#80D1E3'],
  [19, 'K', 'Potassium', 39.0983, 38.963706, 4, 1, 'alkali', 2.03, [1], '#7C3AED', '#4C1D95', '#A78BFA'],
  [20, 'Ca', 'Calcium', 40.078, 39.962591, 4, 2, 'alkaline-earth', 1.76, [2], '#3DFF00'],
  [21, 'Sc', 'Scandium', 44.9559, 44.955908, 4, 3, 'transition-metal', 1.7, [3], '#E6E6E6'],
  [22, 'Ti', 'Titanium', 47.867, 47.947942, 4, 4, 'transition-metal', 1.6, [2, 3, 4], '#BFC2C7'],
  [23, 'V', 'Vanadium', 50.9415, 50.943957, 4, 5, 'transition-metal', 1.53, [2, 3, 4, 5], '#A6A6AB'],
  [24, 'Cr', 'Chromium', 51.9961, 51.940506, 4, 6, 'transition-metal', 1.39, [2, 3, 6], '#8A99C7'],
  [25, 'Mn', 'Manganese', 54.938, 54.938044, 4, 7, 'transition-metal', 1.39, [2, 3, 4, 7], '#9333EA', '#0369A1', '#38BDF8'],
  [26, 'Fe', 'Iron', 55.845, 55.934937, 4, 8, 'transition-metal', 1.32, [2, 3, 6], '#EA580C', '#B45309', '#FB923C'],
  [27, 'Co', 'Cobalt', 58.9332, 58.933194, 4, 9, 'transition-metal', 1.26, [2, 3, 6], '#EC4899', '#4338CA', '#818CF8'],
  [28, 'Ni', 'Nickel', 58.6934, 57.935342, 4, 10, 'transition-metal', 1.24, [2, 4], '#22C55E', '#0F766E', '#2DD4BF'],
  [29, 'Cu', 'Copper', 63.546, 62.929597, 4, 11, 'transition-metal', 1.32, [1, 2, 4], '#C2410C', '#9A3412', '#FDBA74'],
  [30, 'Zn', 'Zinc', 65.38, 63.929142, 4, 12, 'transition-metal', 1.22, [2, 4], '#64748B', '#475569', '#94A3B8'],
  [31, 'Ga', 'Gallium', 69.723, 68.925574, 4, 13, 'post-transition', 1.22, [3], '#C28F8F'],
  [32, 'Ge', 'Germanium', 72.63, 73.921178, 4, 14, 'metalloid', 1.2, [2, 4], '#668F8F'],
  [33, 'As', 'Arsenic', 74.9216, 74.921595, 4, 15, 'metalloid', 1.19, [3, 5], '#BD80E3'],
  [34, 'Se', 'Selenium', 78.971, 79.916522, 4, 16, 'nonmetal', 1.2, [2, 4, 6], '#FFA100'],
  [35, 'Br', 'Bromine', 79.904, 78.918337, 4, 17, 'halogen', 1.2, [1], '#991B1B', '#991B1B', '#F87171'],
  [36, 'Kr', 'Krypton', 83.798, 83.911498, 4, 18, 'noble-gas', 1.16, [0, 2], '#5CB8D1'],
  [37, 'Rb', 'Rubidium', 85.4678, 84.91179, 5, 1, 'alkali', 2.2, [1], '#702EB0'],
  [38, 'Sr', 'Strontium', 87.62, 87.905613, 5, 2, 'alkaline-earth', 1.95, [2], '#00FF00'],
  [39, 'Y', 'Yttrium', 88.9058, 88.90584, 5, 3, 'transition-metal', 1.9, [3], '#94FFFF'],
  [40, 'Zr', 'Zirconium', 91.224, 89.904698, 5, 4, 'transition-metal', 1.75, [4], '#94E0E0'],
  [41, 'Nb', 'Niobium', 92.9064, 92.906373, 5, 5, 'transition-metal', 1.64, [3, 5], '#73C2C9'],
  [42, 'Mo', 'Molybdenum', 95.95, 97.905404, 5, 6, 'transition-metal', 1.54, [2, 4, 6], '#54B5B5'],
  [43, 'Tc', 'Technetium', 98.0, 97.907212, 5, 7, 'transition-metal', 1.47, [4, 7], '#3B9E9E'],
  [44, 'Ru', 'Ruthenium', 101.07, 101.904344, 5, 8, 'transition-metal', 1.46, [2, 3, 4, 6, 8], '#248F8F'],
  [45, 'Rh', 'Rhodium', 102.9055, 102.905498, 5, 9, 'transition-metal', 1.42, [1, 3, 4], '#0A7D8C'],
  [46, 'Pd', 'Palladium', 106.42, 105.90348, 5, 10, 'transition-metal', 1.39, [2, 4], '#006985'],
  [47, 'Ag', 'Silver', 107.8682, 106.905092, 5, 11, 'transition-metal', 1.45, [1, 2], '#C0C0C0'],
  [48, 'Cd', 'Cadmium', 112.414, 113.903365, 5, 12, 'transition-metal', 1.44, [2], '#FFD98F'],
  [49, 'In', 'Indium', 114.818, 114.903879, 5, 13, 'post-transition', 1.42, [1, 3], '#A67573'],
  [50, 'Sn', 'Tin', 118.71, 119.902202, 5, 14, 'post-transition', 1.39, [2, 4], '#668080'],
  [51, 'Sb', 'Antimony', 121.76, 120.903812, 5, 15, 'metalloid', 1.39, [3, 5], '#9E63B5'],
  [52, 'Te', 'Tellurium', 127.6, 129.906223, 5, 16, 'metalloid', 1.38, [2, 4, 6], '#D47A00'],
  [53, 'I', 'Iodine', 126.9045, 126.904473, 5, 17, 'halogen', 1.39, [1], '#7E22CE', '#7E22CE', '#C084FC'],
  [54, 'Xe', 'Xenon', 131.293, 131.904155, 5, 18, 'noble-gas', 1.4, [0, 2, 4, 6], '#429EB0'],
  [55, 'Cs', 'Cesium', 132.9055, 132.905452, 6, 1, 'alkali', 2.44, [1], '#57178F'],
  [56, 'Ba', 'Barium', 137.327, 137.905247, 6, 2, 'alkaline-earth', 2.15, [2], '#00C900'],
  [57, 'La', 'Lanthanum', 138.9055, 138.906356, 6, 0, 'lanthanide', 2.07, [3], '#70D4FF'],
  [58, 'Ce', 'Cerium', 140.116, 139.905443, 6, 0, 'lanthanide', 2.04, [3, 4], '#FFFFC7'],
  [59, 'Pr', 'Praseodymium', 140.9077, 140.907658, 6, 0, 'lanthanide', 2.03, [3, 4], '#D9FFC7'],
  [60, 'Nd', 'Neodymium', 144.242, 141.907729, 6, 0, 'lanthanide', 2.01, [3], '#C7FFC7'],
  [61, 'Pm', 'Promethium', 145.0, 144.912756, 6, 0, 'lanthanide', 1.99, [3], '#A3FFC7'],
  [62, 'Sm', 'Samarium', 150.36, 151.919739, 6, 0, 'lanthanide', 1.98, [2, 3], '#8FFFC7'],
  [63, 'Eu', 'Europium', 151.964, 152.921238, 6, 0, 'lanthanide', 1.98, [2, 3], '#61FFC7'],
  [64, 'Gd', 'Gadolinium', 157.25, 157.924112, 6, 0, 'lanthanide', 1.96, [3], '#45FFC7'],
  [65, 'Tb', 'Terbium', 158.9254, 158.925355, 6, 0, 'lanthanide', 1.94, [3, 4], '#30FFC7'],
  [66, 'Dy', 'Dysprosium', 162.5, 163.929182, 6, 0, 'lanthanide', 1.92, [3], '#1FFFC7'],
  [67, 'Ho', 'Holmium', 164.9303, 164.930329, 6, 0, 'lanthanide', 1.92, [3], '#00FF9C'],
  [68, 'Er', 'Erbium', 167.259, 165.930299, 6, 0, 'lanthanide', 1.89, [3], '#00E675'],
  [69, 'Tm', 'Thulium', 168.9342, 168.934218, 6, 0, 'lanthanide', 1.9, [2, 3], '#00D452'],
  [70, 'Yb', 'Ytterbium', 173.045, 173.938867, 6, 0, 'lanthanide', 1.87, [2, 3], '#00BF38'],
  [71, 'Lu', 'Lutetium', 174.9668, 174.940777, 6, 0, 'lanthanide', 1.87, [3], '#00AB24'],
  [72, 'Hf', 'Hafnium', 178.49, 179.946557, 6, 4, 'transition-metal', 1.75, [4], '#4DC2FF'],
  [73, 'Ta', 'Tantalum', 180.9479, 180.947996, 6, 5, 'transition-metal', 1.7, [5], '#4DA6FF'],
  [74, 'W', 'Tungsten', 183.84, 183.950931, 6, 6, 'transition-metal', 1.62, [2, 4, 6], '#2194D6'],
  [75, 'Re', 'Rhenium', 186.207, 186.955751, 6, 7, 'transition-metal', 1.51, [2, 4, 6, 7], '#267DAB'],
  [76, 'Os', 'Osmium', 190.23, 191.961481, 6, 8, 'transition-metal', 1.44, [2, 3, 4, 6, 8], '#266696'],
  [77, 'Ir', 'Iridium', 192.217, 192.962922, 6, 9, 'transition-metal', 1.41, [1, 3, 4, 6], '#175487'],
  [78, 'Pt', 'Platinum', 195.084, 194.964791, 6, 10, 'transition-metal', 1.36, [2, 4], '#CBD5E1', '#334155', '#E2E8F0'],
  [79, 'Au', 'Gold', 196.9666, 196.966569, 6, 11, 'transition-metal', 1.36, [1, 3], '#F59E0B', '#B45309', '#FCD34D'],
  [80, 'Hg', 'Mercury', 200.592, 201.970643, 6, 12, 'transition-metal', 1.32, [1, 2], '#B8B8D0'],
  [81, 'Tl', 'Thallium', 204.38, 204.974427, 6, 13, 'post-transition', 1.45, [1, 3], '#A6544D'],
  [82, 'Pb', 'Lead', 207.2, 207.976652, 6, 14, 'post-transition', 1.46, [2, 4], '#575961'],
  [83, 'Bi', 'Bismuth', 208.9804, 208.980399, 6, 15, 'post-transition', 1.48, [3, 5], '#9E4FB5'],
  [84, 'Po', 'Polonium', 209.0, 208.98243, 6, 16, 'post-transition', 1.4, [2, 4], '#AB5C00'],
  [85, 'At', 'Astatine', 210.0, 209.987148, 6, 17, 'halogen', 1.5, [1, 3, 5], '#754F45'],
  [86, 'Rn', 'Radon', 222.0, 222.017578, 6, 18, 'noble-gas', 1.5, [0, 2], '#428296'],
  [87, 'Fr', 'Francium', 223.0, 223.019736, 7, 1, 'alkali', 2.6, [1], '#420066'],
  [88, 'Ra', 'Radium', 226.0, 226.02541, 7, 2, 'alkaline-earth', 2.21, [2], '#007D00'],
  [89, 'Ac', 'Actinium', 227.0, 227.027752, 7, 0, 'actinide', 2.15, [3], '#70ABFA'],
  [90, 'Th', 'Thorium', 232.0377, 232.038055, 7, 0, 'actinide', 2.06, [4], '#00BAFF'],
  [91, 'Pa', 'Protactinium', 231.0359, 231.035884, 7, 0, 'actinide', 2.0, [4, 5], '#00A1FF'],
  [92, 'U', 'Uranium', 238.0289, 238.050788, 7, 0, 'actinide', 1.96, [3, 4, 5, 6], '#008FFF'],
  [93, 'Np', 'Neptunium', 237.0, 237.048173, 7, 0, 'actinide', 1.9, [3, 4, 5, 6], '#0080FF'],
  [94, 'Pu', 'Plutonium', 244.0, 244.064204, 7, 0, 'actinide', 1.87, [3, 4, 5, 6], '#006BFF'],
  [95, 'Am', 'Americium', 243.0, 243.061381, 7, 0, 'actinide', 1.8, [3, 4, 5, 6], '#545CF2'],
  [96, 'Cm', 'Curium', 247.0, 247.070354, 7, 0, 'actinide', 1.69, [3], '#785CE3'],
  [97, 'Bk', 'Berkelium', 247.0, 247.070307, 7, 0, 'actinide', 1.66, [3, 4], '#8A4FE3'],
  [98, 'Cf', 'Californium', 251.0, 251.079587, 7, 0, 'actinide', 1.68, [3], '#A136D4'],
  [99, 'Es', 'Einsteinium', 252.0, 252.08298, 7, 0, 'actinide', 1.65, [3], '#B31FD4'],
  [100, 'Fm', 'Fermium', 257.0, 257.095106, 7, 0, 'actinide', 1.67, [3], '#B31FBA'],
  [101, 'Md', 'Mendelevium', 258.0, 258.098431, 7, 0, 'actinide', 1.73, [2, 3], '#B30DA6'],
  [102, 'No', 'Nobelium', 259.0, 259.10103, 7, 0, 'actinide', 1.76, [2, 3], '#BD0D87'],
  [103, 'Lr', 'Lawrencium', 266.0, 266.11983, 7, 0, 'actinide', 1.61, [3], '#C70066'],
  [104, 'Rf', 'Rutherfordium', 267.0, 267.12179, 7, 4, 'transition-metal', 1.57, [4], '#CC0059'],
  [105, 'Db', 'Dubnium', 268.0, 268.12567, 7, 5, 'transition-metal', 1.49, [5], '#D1004F'],
  [106, 'Sg', 'Seaborgium', 269.0, 269.12863, 7, 6, 'transition-metal', 1.43, [6], '#D90045'],
  [107, 'Bh', 'Bohrium', 270.0, 270.13336, 7, 7, 'transition-metal', 1.41, [7], '#E00038'],
  [108, 'Hs', 'Hassium', 277.0, 277.1519, 7, 8, 'transition-metal', 1.34, [8], '#E6002E'],
  [109, 'Mt', 'Meitnerium', 278.0, 278.15631, 7, 9, 'transition-metal', 1.29, [3], '#EB0026'],
  [110, 'Ds', 'Darmstadtium', 281.0, 281.16451, 7, 10, 'transition-metal', 1.28, [2, 4], '#EB0026'],
  [111, 'Rg', 'Roentgenium', 282.0, 282.16912, 7, 11, 'transition-metal', 1.21, [1, 3], '#EB0026'],
  [112, 'Cn', 'Copernicium', 285.0, 285.17712, 7, 12, 'transition-metal', 1.22, [2], '#EB0026'],
  [113, 'Nh', 'Nihonium', 286.0, 286.18221, 7, 13, 'post-transition', 1.36, [1, 3], '#EB0026'],
  [114, 'Fl', 'Flerovium', 289.0, 289.19042, 7, 14, 'post-transition', 1.43, [2, 4], '#EB0026'],
  [115, 'Mc', 'Moscovium', 290.0, 290.19598, 7, 15, 'post-transition', 1.62, [1, 3], '#EB0026'],
  [116, 'Lv', 'Livermorium', 293.0, 293.20449, 7, 16, 'post-transition', 1.75, [2, 4], '#EB0026'],
  [117, 'Ts', 'Tennessine', 294.0, 294.21046, 7, 17, 'halogen', 1.65, [1, 3], '#EB0026'],
  [118, 'Og', 'Oganesson', 294.0, 294.21392, 7, 18, 'noble-gas', 1.57, [0, 2], '#EB0026'],
];

export const ALL_ELEMENTS: ElementData[] = RAW_ELEMENTS.map(
  ([z, symbol, name, atomicWeight, exactMass, period, group, category, covalentRadius, defaultValences, cpkColor, canvasLight, canvasDark]) => {
    let gridRow = period;
    let gridCol = group;
    if (z >= 57 && z <= 71) {
      gridRow = 9;
      gridCol = z - 57 + 4;
    } else if (z >= 89 && z <= 103) {
      gridRow = 10;
      gridCol = z - 89 + 4;
    }
    return {
      symbol,
      name,
      atomicNumber: z,
      atomicWeight,
      exactMass,
      period,
      group,
      gridRow,
      gridCol,
      category,
      cpkColor,
      canvasColorLight: canvasLight ?? CATEGORY_TEXT_LIGHT[category],
      canvasColorDark: canvasDark ?? CATEGORY_TEXT_DARK[category],
      covalentRadius,
      defaultValences,
      organicSubset: ORGANIC_SUBSET.has(symbol),
    };
  }
);

export const ELEMENT_TABLE: Record<string, ElementData> = Object.fromEntries(
  ALL_ELEMENTS.map((el) => [el.symbol, el])
);

export type QuickElementPresetId =
  | 'default'
  | 'organic'
  | 'battery'
  | 'catalysis'
  | 'semiconductor'
  | 'biochem'
  | 'custom';

export const QUICK_ELEMENT_PRESETS: Record<Exclude<QuickElementPresetId, 'custom'>, string[]> = {
  default: ['C', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'I', 'Fe', 'Mn', 'Co', 'Al'],
  organic: ['C', 'H', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'I', 'B', 'Si', 'Se'],
  battery: ['C', 'N', 'O', 'F', 'P', 'S', 'Li', 'Na', 'K', 'Mg', 'Al', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn'],
  catalysis: ['C', 'N', 'O', 'P', 'S', 'Ti', 'Cr', 'Fe', 'Co', 'Ni', 'Cu', 'Ru', 'Rh', 'Pd', 'Ir', 'Pt', 'Au'],
  semiconductor: ['B', 'C', 'N', 'O', 'Si', 'P', 'S', 'Ga', 'Ge', 'As', 'Se', 'Cd', 'In', 'Sn', 'Sb', 'Te', 'Pb'],
  biochem: ['C', 'H', 'N', 'O', 'P', 'S', 'Na', 'K', 'Mg', 'Ca', 'Fe', 'Zn', 'Cu', 'Se'],
};

export const QUICK_ELEMENTS = QUICK_ELEMENT_PRESETS.default;

// ============================================================================
// Universal Laboratory Chemistry Stoichiometry & Solution Preparation Engine
// ============================================================================

export type ConcentrationUnit = 'M' | 'mM' | 'uM';

export interface MolarityPrepInput {
  mw: number; // g/mol
  concentration: number;
  concUnit: ConcentrationUnit;
  volumeMl: number;
  purityPct: number;
  equivalents?: number; // default 1.0
}

export interface MolarityPrepResult {
  molesMmol: number;
  massMg: number;
  massG: number;
}

export function calculateMolarityPrep(input: MolarityPrepInput): MolarityPrepResult {
  const mw = Math.max(0.001, input.mw);
  const unitFactor = input.concUnit === 'M' ? 1 : input.concUnit === 'mM' ? 1e-3 : 1e-6;
  const concM = Math.max(0, input.concentration) * unitFactor;
  const volMl = Math.max(0, input.volumeMl);
  const purity = Math.min(100, Math.max(0.1, input.purityPct)) / 100;
  const eq = Math.max(0.001, input.equivalents ?? 1);

  const molesMmol = concM * volMl * eq; // M * mL = mmol
  const massMg = (molesMmol * mw) / purity;
  return {
    molesMmol,
    massMg,
    massG: massMg / 1000,
  };
}

export interface SerialDilutionInput {
  stockM: number; // C1
  targetM: number; // C2
  finalVolumeMl: number; // V2
}

export interface SerialDilutionResult {
  valid: boolean;
  stockVolumeMl: number;
  stockVolumeUl: number;
  solventVolumeMl: number;
  dilutionFactor: number;
}

export function calculateSerialDilution(input: SerialDilutionInput): SerialDilutionResult {
  const c1 = Math.max(0, input.stockM);
  const c2 = Math.max(0, input.targetM);
  const v2 = Math.max(0, input.finalVolumeMl);
  if (c1 <= 0 || c2 <= 0 || c2 > c1) {
    return {
      valid: false,
      stockVolumeMl: 0,
      stockVolumeUl: 0,
      solventVolumeMl: v2,
      dilutionFactor: c2 > 0 ? c1 / c2 : 0,
    };
  }
  const v1 = (c2 * v2) / c1;
  return {
    valid: true,
    stockVolumeMl: v1,
    stockVolumeUl: v1 * 1000,
    solventVolumeMl: Math.max(0, v2 - v1),
    dilutionFactor: c1 / c2,
  };
}

export interface ReactionYieldInput {
  limitingMassMg: number;
  limitingMw: number;
  productMw: number;
  stoichRatio: number; // mol product per 1 mol limiting reagent
  actualMassMg: number;
}

export interface ReactionYieldResult {
  limitingMmol: number;
  theoreticalMmol: number;
  theoreticalMassMg: number;
  percentYield: number;
}

export function calculateReactionYield(input: ReactionYieldInput): ReactionYieldResult {
  const limMw = Math.max(0.001, input.limitingMw);
  const prodMw = Math.max(0.001, input.productMw);
  const ratio = Math.max(0.001, input.stoichRatio);
  const limMmol = Math.max(0, input.limitingMassMg) / limMw;
  const theoreticalMmol = limMmol * ratio;
  const theoreticalMassMg = theoreticalMmol * prodMw;
  const percentYield = theoreticalMassMg > 0 ? (Math.max(0, input.actualMassMg) / theoreticalMassMg) * 100 : 0;
  return {
    limitingMmol: limMmol,
    theoreticalMmol,
    theoreticalMassMg,
    percentYield,
  };
}

export interface ConcentrationConversionInput {
  mw: number;
  mode: 'mass-mg' | 'ppm' | 'wt-pct';
  value: number;
  volumeMl: number;
  solventDensityGml: number;
}

export interface ConcentrationConversionResult {
  massMg: number;
  molarityM: number;
  molarityMm: number;
  ppmMgL: number;
  wtPct: number;
}

export function calculateConcentrationConversion(
  input: ConcentrationConversionInput
): ConcentrationConversionResult {
  const mw = Math.max(0.001, input.mw);
  const volMl = Math.max(0.001, input.volumeMl);
  const volL = volMl / 1000;
  const density = Math.max(0.1, input.solventDensityGml);
  const solventMassMg = volMl * density * 1000;
  const val = Math.max(0, input.value);

  let massMg = 0;
  if (input.mode === 'mass-mg') {
    massMg = val;
  } else if (input.mode === 'ppm') {
    // ppm = mg/L
    massMg = val * volL;
  } else {
    // wt% = m_solute / (m_solute + m_solvent) * 100
    const frac = Math.min(99.9, val) / 100;
    massMg = (frac * solventMassMg) / Math.max(1e-6, 1 - frac);
  }

  const molarityM = massMg / 1000 / mw / volL;
  const ppmMgL = massMg / volL;
  const wtPct = (massMg / Math.max(1e-6, massMg + solventMassMg)) * 100;
  return {
    massMg,
    molarityM,
    molarityMm: molarityM * 1000,
    ppmMgL,
    wtPct,
  };
}
