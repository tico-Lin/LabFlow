// SPDX-License-Identifier: GPL-3.0-or-later
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseMolV2000ToChemDoc } from '../engines/fileFormatConverter';
import {
  analyzeChemDocument,
  appendChemDocument,
  attachRingTemplate,
  type AtomTransformOp,
  ChemAtom,
  ChemBond,
  ChemBondType,
  ChemDelocalizedArc,
  ChemDocument,
  ChemStylePreset,
  cleanUpStructure,
  computeDelocalizedArcSvgPath,
  computeEndocyclicBondInwardSigns,
  computeImplicitHydrogens,
  createInitialChemDocument,
  DEFAULT_BOND_LENGTH,
  exportChemDocToAcsSvg,
  exportChemDocToCdxml,
  exportChemDocToMolV2000,
  exportChemDocToSmiles,
  formatChargeSuperscript,
  FUNCTIONAL_GROUP_PRESETS,
  getElementData,
  getStyleTheme,
  NAMED_STRUCTURE_PRESETS,
  nextChemId,
  parseMolV2000,
  parseSmilesToChemDoc,
  previewRingTemplateCoords,
  QUICK_ELEMENT_PRESETS,
  QuickElementPresetId,
  RingTarget,
  RingTemplateKind,
  sanitizeChemDocument,
  shouldRenderAtomLabel,
  toUnicodeSubscript,
  transformSelectedAtoms,
} from '../engines/chemDrawEngine';
import {
  BilingualIupacResult,
  ChemPropertiesResult,
  ChemSpectraBundle,
  computeLocalChemProperties,
  createInvalidFiveValentCarbonTestDoc,
  predictChemSpectra,
  resolveBilingualIupac,
  SpectrumKind,
  validateChemStructure,
} from '../engines/chemSpectraAndIupacEngine';
import {
  LabFlowPreferences,
  loadPreferences,
  pickNextAppendColor,
  subscribePreferences,
  updatePreferences,
} from '../engines/preferencesEngine';
import type { GraphDispatchPayload } from '../engines/graphStudioEngine';
import type { WorkbookImportPayload } from '../engines/pipelineRegistryEngine';
import {
  BUILTIN_CRYSTAL_PRESETS,
  cloneCrystalStructure,
  computeDopingComposition,
  CrystalGeometryResult,
  CrystalStructure,
  DopingEntry,
  DopingMode,
  exportCrystalToCif,
  getBuiltinCrystalPreset,
  parseCifText,
  simulatePowderXrd,
  XrdWavelengthPresetId,
} from '../engines/crystalCifEngine';
import { useI18n } from '../i18n/I18nContext';
import { publishLabAsset } from '../engines/labAssetBus';
import { registerVaultFiles, type LabVaultFile } from '../engines/labFileVault';
import {
  isZipContainerBytes,
  readZipTextEntry,
  unpackOpenContainerZip,
} from '../engines/openContainerZip';
import { CrystalRenderStyle, CrystalViewport3D } from './CrystalViewport3D';
import { CrystalMetricsSidebar } from './CrystalXrdAndDopingPanels';
import { SaveToWorkspaceModal, WorkspaceSaveToast } from './SaveToWorkspaceModal';
import { ChemAnalysisDeck, type ChemWorkbenchTab } from './chem/ChemAnalysisDeck';
import { ChemToolPalette, type PaletteToolId, type StudioTool } from './chem/ChemToolPalette';
import { ChemMol3DViewport } from './chem/ChemMol3DViewport';
import { ChemPeriodicTableModal } from './chem/ChemPeriodicTableModal';
import { queryUnifiedSciData } from '../engines/ecosystemGatewayEngine';

async function safeParseJson<T>(resp: Response | null | undefined): Promise<T | null> {
  if (!resp || !resp.ok) return null;
  try {
    const text = await resp.text();
    const trimmed = text.trim();
    if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return null;
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

const MAX_HISTORY = 50;
const CANVAS_W = 640;
const CANVAS_H = 390;

const RING_TOOLS: Set<StudioTool> = new Set([
  'benzene',
  'cyclohexane',
  'cyclopentane',
  'cyclobutane',
  'cyclopropane',
  'cyclopentadiene',
  'chair',
  'naphthalene',
]);

const BOND_TOOLS: Set<StudioTool> = new Set([
  'single',
  'double',
  'triple',
  'wedge',
  'hash',
  'wavy',
  'dative',
  'delocalized',
]);

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================================
// Localized Viewport Error Boundary (Isolates 2D/3D Render Faults Safely)
// ============================================================================

interface ChemViewportErrorBoundaryProps {
  title: string;
  recoverLabel: string;
  onRecover: () => void;
  testId?: string;
  children: React.ReactNode;
}

interface ChemViewportErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class ChemViewportErrorBoundary extends React.Component<
  ChemViewportErrorBoundaryProps,
  ChemViewportErrorBoundaryState
> {
  state: ChemViewportErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ChemViewportErrorBoundaryState {
    return { hasError: true, errorMessage: error?.message || 'Viewport render error' };
  }

  componentDidCatch(): void {
    // Error captured locally; user can recover to the previous safe structure
  }

  handleRecoverClick = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onRecover();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          data-testid={this.props.testId ?? 'chem-viewport-error-boundary'}
          className="flex h-full min-h-[240px] flex-1 flex-col items-center justify-center gap-2 bg-slate-50 p-4 text-center dark:bg-slate-950"
        >
          <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">
            {this.props.title}
          </p>
          <p className="max-w-xs font-mono text-[10px] text-slate-500 dark:text-slate-400">
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={this.handleRecoverClick}
            className="border border-blue-600 bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
          >
            {this.props.recoverLabel}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ============================================================================
// Main Molecular & Crystal Studio Orchestrator
// ============================================================================

export const ChemDrawProStudio: React.FC<{
  onSendToGraphStudio?: (payload: GraphDispatchPayload) => void;
  onSendToWorkbook?: (payload: WorkbookImportPayload) => void;
  incomingVaultFile?: { file: LabVaultFile; nonce: number } | null;
}> = ({ onSendToGraphStudio, onSendToWorkbook, incomingVaultFile = null }) => {
  const { t, locale } = useI18n();
  const [prefs, setPrefs] = useState<LabFlowPreferences>(() => loadPreferences());
  const [doc, setDoc] = useState<ChemDocument>(() => {
    const initial = createInitialChemDocument();
    return { ...initial, style: loadPreferences().chemdraw.defaultStyle };
  });
  const [history, setHistory] = useState<{ past: ChemDocument[]; future: ChemDocument[] }>({
    past: [],
    future: [],
  });
  const [activeTool, setActiveTool] = useState<StudioTool>('single');
  const [activeElement, setActiveElement] = useState<string>('C');
  const [viewMode, setViewMode] = useState<'2d' | '2d-3d' | 'crystal'>('2d-3d');
  const [smilesInput, setSmilesInput] = useState<string>('CC(=O)Oc1ccccc1C(=O)O');
  const [exportOpen, setExportOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [arcDraftAtomIds, setArcDraftAtomIds] = useState<string[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const lastVaultNonceRef = useRef<number>(0);

  // LabFlow v18.0 — Inorganic Crystal / CIF, Theoretical Powder XRD & Cross-Domain Doping State
  const [baseCrystal, setBaseCrystal] = useState<CrystalStructure>(() => getBuiltinCrystalPreset('mnco2o4'));
  const [crystal, setCrystal] = useState<CrystalStructure>(() => getBuiltinCrystalPreset('mnco2o4'));
  const [crystalGeometry, setCrystalGeometry] = useState<CrystalGeometryResult | null>(null);
  const [crystalSourceTier, setCrystalSourceTier] = useState<'private_api' | 'materials_project' | 'cod' | 'reference' | 'cif'>('reference');
  const [crystalSourceLabel, setCrystalSourceLabel] = useState<string>('Reference Library');
  const [crystalPresetId, setCrystalPresetId] = useState<string>('mnco2o4');
  const [crystalRenderStyle, setCrystalRenderStyle] = useState<CrystalRenderStyle>('polyhedra');
  const [crystalSupercell, setCrystalSupercell] = useState<[number, number, number]>([1, 1, 1]);
  const [crystalLookupQuery, setCrystalLookupQuery] = useState<string>('MnCo2O4');
  const [crystalLookupLoading, setCrystalLookupLoading] = useState<boolean>(false);
  const cifFileInputRef = useRef<HTMLInputElement | null>(null);

  // Powder XRD simulator settings
  const [xrdPresetId, setXrdPresetId] = useState<XrdWavelengthPresetId>('cu_ka');
  const [xrdLambda, setXrdLambda] = useState<number>(1.5406);
  const [xrdFwhm, setXrdFwhm] = useState<number>(0.25);

  // Cross-domain doping & elemental concentration settings
  const [dopingMode, setDopingMode] = useState<DopingMode>('organic');
  const [dopingHostFormula, setDopingHostFormula] = useState<string>('C9H8O4');
  const [dopingBulkDensity, setDopingBulkDensity] = useState<number>(1.4);
  const [dopingEntries, setDopingEntries] = useState<DopingEntry[]>([
    { id: 'dop-init-1', species: 'Fe', hostElement: 'Mn', amount: 5, unit: 'at%' },
  ]);
  const [vegardsLaw, setVegardsLaw] = useState<boolean>(true);

  // LabFlow v19.1 — 2D Viewport Zoom/Pan, Functional Group Quick-Apply & Structure Import
  const [viewport, setViewport] = useState<{ panX: number; panY: number; zoom: number }>({
    panX: 0,
    panY: 0,
    zoom: 1,
  });
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const isSpacePanningRef = useRef(false);
  isSpacePanningRef.current = isSpacePanning;
  const [pendingFunctionalGroup, setPendingFunctionalGroup] = useState<string | null>(null);
  const structFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!incomingVaultFile || incomingVaultFile.nonce === lastVaultNonceRef.current) return;
    lastVaultNonceRef.current = incomingVaultFile.nonce;
    const vf = incomingVaultFile.file;
    const text =
      vf.textContent ?? (vf.bytes ? new TextDecoder('utf-8').decode(vf.bytes) : '');
    if (!text.trim()) return;
    try {
      const lower = vf.name.toLowerCase();
      if (lower.endsWith('.cif')) {
        const parsedCrystal = parseCifText(text, vf.name);
        setBaseCrystal(cloneCrystalStructure(parsedCrystal));
        setCrystal(cloneCrystalStructure(parsedCrystal));
        setCrystalSourceTier('cif');
        setCrystalSourceLabel(vf.name);
        setViewMode('crystal');
        setStatusNotice(t('subtools.chem.v18.cifLoadedNotice', { name: parsedCrystal.name, sg: parsedCrystal.spaceGroup }));
        return;
      }
      if (lower.endsWith('.lfchem.json') || lower.endsWith('.lfchem') || lower.endsWith('.json')) {
        const parsed = JSON.parse(text) as ChemDocument;
        if (parsed && Array.isArray(parsed.atoms) && Array.isArray(parsed.bonds)) {
          const safe = sanitizeChemDocument(parsed);
          setDoc(safe);
          setSettledDoc(safe);
          setSelectedAtomIds(new Set());
          setArcDraftAtomIds([]);
          setStatusNotice(`${t('fileManager.reopenedNotice', { name: vf.name })}`);
          return;
        }
      }
      if (lower.endsWith('.mol') || lower.endsWith('.sdf')) {
        const parsedDoc = parseMolV2000ToChemDoc(text, vf.name.replace(/\.[^.]+$/, ''));
        setDoc(parsedDoc);
        setSettledDoc(parsedDoc);
        setSelectedAtomIds(new Set());
        setArcDraftAtomIds([]);
        setStatusNotice(`${t('fileManager.reopenedNotice', { name: vf.name })}`);
        return;
      }
      if (lower.endsWith('.smi') || lower.endsWith('.smiles')) {
        const firstLine = text.trim().split(/\r?\n/)[0]?.split(/\s+/)[0] ?? '';
        if (firstLine) {
          const parsedDoc = sanitizeChemDocument(parseSmilesToChemDoc(firstLine, { style: doc.style }));
          setDoc(parsedDoc);
          setSettledDoc(parsedDoc);
          setSmilesInput(firstLine);
          setSelectedAtomIds(new Set());
          setStatusNotice(`${t('fileManager.reopenedNotice', { name: vf.name })}`);
        }
      }
    } catch {
      // ignore malformed incoming file
    }
  }, [incomingVaultFile, doc.style, t]);

  // Live sync with Global Settings & Preferences Center
  useEffect(() => {
    const unsub = subscribePreferences((next) => {
      setPrefs(next);
      setDoc((prev) =>
        prev.style === next.chemdraw.defaultStyle
          ? prev
          : { ...prev, style: next.chemdraw.defaultStyle }
      );
    });
    return unsub;
  }, []);

  // Reset partial-arc atom picking whenever user changes tool
  useEffect(() => {
    if (activeTool !== 'delocalized' && arcDraftAtomIds.length > 0) {
      setArcDraftAtomIds([]);
    }
  }, [activeTool, arcDraftAtomIds.length]);

  // Canvas interaction state
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredAtomId, setHoveredAtomId] = useState<string | null>(null);
  const [hoveredBondId, setHoveredBondId] = useState<string | null>(null);
  const [selectedAtomIds, setSelectedAtomIds] = useState<Set<string>>(new Set());
  const [editingLabelTarget, setEditingLabelTarget] = useState<{
    kind: 'atom' | 'canvas';
    atomId?: string;
    x: number;
    y: number;
    draft: string;
  } | null>(null);

  // Interaction isolation state (pauses 3D conformer, backend API, and LabAssetBus during 60fps drag)
  const [isInteracting, setIsInteracting] = useState(false);
  const isInteractingRef = useRef(false);
  const docRef = useRef<ChemDocument>(doc);
  docRef.current = doc;
  const activeToolRef = useRef<StudioTool>(activeTool);
  activeToolRef.current = activeTool;
  const [settledDoc, setSettledDoc] = useState<ChemDocument>(doc);

  useEffect(() => {
    if (!isInteracting) {
      setSettledDoc(doc);
    }
  }, [doc, isInteracting]);

  // Hover point for live ghost ring preview
  const [hoverSvgPt, setHoverSvgPt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!RING_TOOLS.has(activeTool)) {
      setHoverSvgPt(null);
    }
  }, [activeTool]);

  // Pointer drag preview state (bond drawing / selection move / marquee / arrow / bracket)
  const [bondDragPreview, setBondDragPreview] = useState<{
    fromAtomId: string | null;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    snapAtomId: string | null;
    angleDeg: number;
  } | null>(null);
  const bondDragRef = useRef<{
    fromAtomId: string | null;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    snapAtomId: string | null;
    angleDeg: number;
  } | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const marqueeRef = useRef<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const moveDragRef = useRef<{
    startX: number;
    startY: number;
    origPositions: Map<string, { x: number; y: number }>;
    preDragDoc: ChemDocument;
    moved: boolean;
  } | null>(null);
  const [shapeDragPreview, setShapeDragPreview] = useState<{
    kind: 'arrow-reaction' | 'arrow-equilibrium' | 'arrow-retro' | 'bracket';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const shapeDragRef = useRef<{
    kind: 'arrow-reaction' | 'arrow-equilibrium' | 'arrow-retro' | 'bracket';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const windowDragCleanupRef = useRef<(() => void) | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  // Customizable Quick-Element Palette & 118-Element Periodic Table state
  const [periodicTableOpen, setPeriodicTableOpen] = useState<boolean>(false);
  const [quickElementPreset, setQuickElementPreset] = useState<QuickElementPresetId>(() => {
    try {
      const saved = window.localStorage.getItem('labflow.chemdraw.quickPreset') as QuickElementPresetId | null;
      if (saved && (saved === 'custom' || saved in QUICK_ELEMENT_PRESETS)) return saved;
    } catch {
      // ignore storage errors
    }
    return 'default';
  });
  const [quickElements, setQuickElements] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('labflow.chemdraw.quickElements');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((x) => typeof x === 'string')) {
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
    return [...QUICK_ELEMENT_PRESETS.default];
  });

  const handleApplyElementPreset = useCallback((preset: Exclude<QuickElementPresetId, 'custom'>) => {
    const list = [...QUICK_ELEMENT_PRESETS[preset]];
    setQuickElementPreset(preset);
    setQuickElements(list);
    try {
      window.localStorage.setItem('labflow.chemdraw.quickPreset', preset);
      window.localStorage.setItem('labflow.chemdraw.quickElements', JSON.stringify(list));
    } catch {
      // ignore
    }
  }, []);

  const handleTogglePinElement = useCallback((symbol: string) => {
    setQuickElements((prev) => {
      const exists = prev.includes(symbol);
      const next = exists
        ? prev.length > 1
          ? prev.filter((s) => s !== symbol)
          : prev
        : [...prev, symbol];
      try {
        window.localStorage.setItem('labflow.chemdraw.quickPreset', 'custom');
        window.localStorage.setItem('labflow.chemdraw.quickElements', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setQuickElementPreset('custom');
  }, []);

  // Bottom Context-Aware Scientific Analysis Deck
  const [workbenchExpanded, setWorkbenchExpanded] = useState<boolean>(true);
  const [workbenchTab, setWorkbenchTab] = useState<ChemWorkbenchTab>('properties');
  const [activeSpectrumKind, setActiveSpectrumKind] = useState<SpectrumKind>('h_nmr');
  const [lookupQuery, setLookupQuery] = useState<string>('');
  const [lookupLoading, setLookupLoading] = useState<boolean>(false);
  const [lookupGhsOverride, setLookupGhsOverride] = useState<{
    codes: string[];
    inChIKey?: string;
    formula?: string;
    mw?: number;
    sourceTag?: string;
  } | null>(null);

  const analysis = useMemo(() => analyzeChemDocument(doc), [doc]);
  const validation = useMemo(() => validateChemStructure(doc), [doc]);
  const localProps = useMemo(() => computeLocalChemProperties(doc), [doc]);
  const localSpectra = useMemo(() => predictChemSpectra(doc), [doc]);
  const localIupac = useMemo(() => resolveBilingualIupac(doc, locale), [doc, locale]);

  // LabFlow v19.1: Enforce strict Organic vs. Inorganic bottom deck & doping context alignment
  useEffect(() => {
    if (viewMode === 'crystal') {
      setDopingMode('inorganic');
      setWorkbenchTab((prev) =>
        prev === 'properties' || prev === 'spectra' || prev === 'iupac' ? 'xrd' : prev
      );
    } else {
      setDopingMode('organic');
      setWorkbenchTab((prev) =>
        prev === 'crystal_props' || prev === 'xrd' || prev === 'lattice_vib' ? 'properties' : prev
      );
    }
  }, [viewMode]);

  useEffect(() => {
    if (viewMode !== 'crystal' && analysis.hillFormula && analysis.hillFormula !== '—') {
      setDopingHostFormula(analysis.hillFormula);
    }
  }, [viewMode, analysis.hillFormula]);

  // v18.0 Crystallography, Theoretical Powder XRD & Doping Derived State
  const crystalHostElements = useMemo(() => {
    const set = new Set<string>();
    for (const s of baseCrystal.sites) set.add(s.element);
    return Array.from(set);
  }, [baseCrystal]);

  const xrdSimulation = useMemo(
    () =>
      simulatePowderXrd(crystal, {
        wavelengthAngstrom: xrdLambda,
        twoThetaMin: 10,
        twoThetaMax: 80,
        stepDeg: 0.05,
        fwhmDeg: xrdFwhm,
      }),
    [crystal, xrdLambda, xrdFwhm]
  );

  const dopingResult = useMemo(
    () =>
      computeDopingComposition({
        mode: dopingMode,
        crystal: baseCrystal,
        hostFormula: dopingHostFormula || analysis.hillFormula || 'C6H6',
        bulkDensityGcm3: dopingBulkDensity,
        dopants: dopingEntries,
        applyVegardsLaw: vegardsLaw,
      }),
    [dopingMode, baseCrystal, dopingHostFormula, analysis.hillFormula, dopingBulkDensity, dopingEntries, vegardsLaw]
  );

  const handleSelectCrystalPreset = (presetId: string) => {
    const preset = getBuiltinCrystalPreset(presetId);
    setCrystalPresetId(presetId);
    setBaseCrystal(cloneCrystalStructure(preset));
    setCrystal(cloneCrystalStructure(preset));
    setCrystalSourceTier('reference');
    setCrystalSourceLabel(t('subtools.chem.v18.sourceTierReference'));
    setCrystalLookupQuery(preset.formula);
    const firstEl = preset.sites[0]?.element ?? 'Mn';
    setDopingEntries((prev) =>
      prev.length > 0 ? prev.map((e, i) => (i === 0 ? { ...e, hostElement: firstEl } : e)) : prev
    );
    setStatusNotice(t('subtools.chem.v18.cifLoadedNotice', { name: preset.name, sg: preset.spaceGroup }));
  };

  const handleImportCifFile = async (file: File) => {
    const text = await file.text();
    const parsed = parseCifText(text, file.name);
    setBaseCrystal(cloneCrystalStructure(parsed));
    setCrystal(cloneCrystalStructure(parsed));
    setCrystalSourceTier('cif');
    setCrystalSourceLabel(file.name);
    setCrystalLookupQuery(parsed.formula);
    const firstEl = parsed.sites[0]?.element ?? 'Mn';
    setDopingEntries((prev) =>
      prev.length > 0 ? prev.map((e, i) => (i === 0 ? { ...e, hostElement: firstEl } : e)) : prev
    );
    setStatusNotice(t('subtools.chem.v18.cifLoadedNotice', { name: parsed.name, sg: parsed.spaceGroup }));
  };

  const handleCrystalDbLookup = async () => {
    const q = crystalLookupQuery.trim();
    if (!q || crystalLookupLoading) return;
    setCrystalLookupLoading(true);
    try {
      const resp = await fetch('/api/v1/chem/crystal-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      if (resp.ok) {
        const json = await safeParseJson<{
          crystal: CrystalStructure;
          sourceTier: 'private_api' | 'materials_project' | 'cod' | 'reference';
          sourceLabel: string;
        }>(resp);
        if (json?.crystal) {
          setBaseCrystal(cloneCrystalStructure(json.crystal));
          setCrystal(cloneCrystalStructure(json.crystal));
          setCrystalSourceTier(json.sourceTier);
          setCrystalSourceLabel(json.sourceLabel);
          const firstEl = json.crystal.sites[0]?.element ?? 'Mn';
          setDopingEntries((prev) =>
            prev.length > 0 ? prev.map((e, i) => (i === 0 ? { ...e, hostElement: firstEl } : e)) : prev
          );
          setStatusNotice(
            t('subtools.chem.v18.cifLoadedNotice', {
              name: json.crystal.name,
              sg: json.crystal.spaceGroup,
            })
          );
        }
      }
    } catch {
      // keep existing crystal on transient offline error
    } finally {
      setCrystalLookupLoading(false);
    }
  };

  const handleApplyDopingToCrystal = () => {
    if (dopingResult.dopedCrystal) {
      setCrystal(cloneCrystalStructure(dopingResult.dopedCrystal));
      setStatusNotice(
        t('subtools.chem.v18.dopingAppliedNotice', { formula: dopingResult.stoichiometricFormula })
      );
    }
  };

  const handleResetDopingCrystal = () => {
    setCrystal(cloneCrystalStructure(baseCrystal));
    setStatusNotice(t('subtools.chem.v18.cifLoadedNotice', { name: baseCrystal.name, sg: baseCrystal.spaceGroup }));
  };

  const handleSendXrdToGraphStudio = () => {
    if (!onSendToGraphStudio) return;
    onSendToGraphStudio({
      id: `chem-xrd-${Date.now().toString(36)}`,
      title: `${crystal.formula} (${crystal.spaceGroup}) — Theoretical Powder XRD`,
      xLabel: `2θ (deg, λ = ${xrdSimulation.wavelengthAngstrom.toFixed(4)} Å)`,
      yLabel: 'Normalized Intensity (a.u.)',
      mode: 'replace',
      sourceBadge: `Crystallography · ${crystal.spaceGroup}`,
      chartType: 'line',
      reversedX: false,
      seriesList: [
        {
          id: `xrd-${crystal.formula}`,
          label: `${crystal.formula} (λ=${xrdSimulation.wavelengthAngstrom.toFixed(4)} Å)`,
          x: xrdSimulation.twoTheta,
          y: xrdSimulation.intensity,
        },
      ],
      nonce: Date.now(),
    });
    setStatusNotice(t('subtools.chem.v18.xrdSentNotice', { formula: crystal.formula }));
  };

  const handleSendDopingToWorkbook = () => {
    if (!onSendToWorkbook) return;
    onSendToWorkbook({
      id: `chem-doping-${Date.now().toString(36)}`,
      sheetName: `Doping_${dopingResult.stoichiometricFormula}`.slice(0, 28),
      targetKind: 'origin',
      headers: [
        'Element',
        'at.%',
        'wt.%',
        'ppm (w/w)',
        'ppb (w/w)',
        'at. ppm',
        'atoms/cm³',
      ],
      units: ['', '%', '%', 'ppm', 'ppb', 'ppm', 'cm⁻³'],
      rows: dopingResult.rows.map((r) => [
        r.element,
        Number(r.atPercent.toFixed(4)),
        Number(r.wtPercent.toFixed(4)),
        Number(r.ppmWt.toFixed(2)),
        Math.round(r.ppbWt),
        Number(r.atPpm.toFixed(2)),
        Number(r.atomsPerCm3.toPrecision(4)),
      ]),
      sourceBadge: `Doping · ${dopingResult.stoichiometricFormula}`,
      nonce: Date.now(),
    });
    setStatusNotice(
      t('subtools.chem.v18.dopingSentWorkbookNotice', { formula: dopingResult.stoichiometricFormula })
    );
  };

  const [remoteProps, setRemoteProps] = useState<ChemPropertiesResult | null>(null);
  const [propsLoading, setPropsLoading] = useState<boolean>(false);
  const [remoteSpectra, setRemoteSpectra] = useState<ChemSpectraBundle | null>(null);
  const [remoteIupac, setRemoteIupac] = useState<BilingualIupacResult | null>(null);
  const [intelNonce, setIntelNonce] = useState<number>(0);

  const activeProps: ChemPropertiesResult = remoteProps ?? localProps;
  const activeSpectra: ChemSpectraBundle = remoteSpectra ?? localSpectra;
  const activeIupac: BilingualIupacResult = validation.valid
    ? remoteIupac && remoteIupac.valid && remoteIupac.locale === locale
      ? remoteIupac
      : localIupac
    : localIupac;

  const offendingAtomMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const issue of validation.issues) {
      if (issue.atomId && !m.has(issue.atomId)) {
        m.set(issue.atomId, issue.message);
      }
    }
    return m;
  }, [validation.issues]);

  // Debounced server enrichment for Properties, Spectra, and Validation-Gated Bilingual IUPAC
  // Paused automatically while user is actively dragging/drawing (settledDoc updates on pointerup)
  useEffect(() => {
    if (isInteracting) return;
    let active = true;
    setRemoteProps(null);
    setRemoteSpectra(null);
    setRemoteIupac(null);
    if (settledDoc.atoms.length === 0) return;

    const timer = window.setTimeout(async () => {
      setPropsLoading(true);
      try {
        const safeDoc = sanitizeChemDocument(settledDoc);
        const smiles = exportChemDocToSmiles(safeDoc);
        const reqs: Array<Promise<void>> = [
          fetch('/api/v1/chem/properties', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ doc: safeDoc, smiles }),
          })
            .then((r) => safeParseJson<ChemPropertiesResult>(r))
            .then((data) => {
              if (active && data && typeof data.molecularWeight === 'number') {
                setRemoteProps(data);
              }
            })
            .catch(() => undefined),
        ];

        if (prefs.privateApis.enablePrivateServer) {
          reqs.push(
            fetch('/api/v1/chem/spectra', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ doc: safeDoc, smiles }),
            })
              .then((r) => safeParseJson<ChemSpectraBundle>(r))
              .then((data) => {
                if (active && data?.h_nmr) setRemoteSpectra(data);
              })
              .catch(() => undefined)
          );
        }

        if (validation.valid) {
          reqs.push(
            fetch('/api/v1/chem/iupac', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ doc: safeDoc, smiles, locale }),
            })
              .then((r) => safeParseJson<BilingualIupacResult>(r))
              .then((data) => {
                if (active && data) setRemoteIupac(data);
              })
              .catch(() => undefined)
          );
        }

        await Promise.all(reqs);
      } finally {
        if (active) setPropsLoading(false);
      }
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [settledDoc, isInteracting, locale, validation.valid, prefs.privateApis.enablePrivateServer, intelNonce]);

  const commitDoc = useCallback((next: ChemDocument, explicitPrev?: ChemDocument) => {
    const safeNext = sanitizeChemDocument(next);
    setDoc((prev) => {
      const snapshot = explicitPrev ?? prev;
      setHistory((h) => ({
        past: [...h.past.slice(-(MAX_HISTORY - 1)), snapshot],
        future: [],
      }));
      return safeNext;
    });
    setLookupGhsOverride(null);
  }, []);

  const handleRecoverSafeDoc = useCallback(() => {
    isInteractingRef.current = false;
    setIsInteracting(false);
    setBondDragPreview(null);
    bondDragRef.current = null;
    setMarqueeBox(null);
    marqueeRef.current = null;
    setShapeDragPreview(null);
    shapeDragRef.current = null;
    moveDragRef.current = null;
    setArcDraftAtomIds([]);
    setSelectedAtomIds(new Set());
    setHistory((h) => {
      if (h.past.length > 0) {
        const safePrev = sanitizeChemDocument(h.past[h.past.length - 1]);
        setDoc(safePrev);
        setSettledDoc(safePrev);
        return { past: h.past.slice(0, -1), future: [] };
      }
      const fallback = sanitizeChemDocument(createInitialChemDocument());
      setDoc(fallback);
      setSettledDoc(fallback);
      return { past: [], future: [] };
    });
  }, []);

  const handleUndo = useCallback(() => {
    if (history.past.length === 0) return;
    const previous = history.past[history.past.length - 1];
    setHistory({
      past: history.past.slice(0, -1),
      future: [doc, ...history.future.slice(0, MAX_HISTORY - 1)],
    });
    setDoc(previous);
  }, [doc, history]);

  const handleRedo = useCallback(() => {
    if (history.future.length === 0) return;
    const next = history.future[0];
    setHistory({
      past: [...history.past.slice(-(MAX_HISTORY - 1)), doc],
      future: history.future.slice(1),
    });
    setDoc(next);
  }, [doc, history]);

  const showTempNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

  const handleParseSmilesOrName = (rawInput?: string, forceMode?: 'replace' | 'append') => {
    const query = (rawInput ?? smilesInput).trim();
    if (!query) return;
    const parsed = parseSmilesToChemDoc(query, {
      style: doc.style,
      bondLength: Math.round(DEFAULT_BOND_LENGTH * prefs.chemdraw.bondLengthScale),
    });
    if (parsed.atoms.length === 0) {
      showTempNotice('Unable to parse SMILES');
      return;
    }
    const mode = forceMode ?? prefs.chemdraw.templateClickMode;
    if (mode === 'append' && doc.atoms.length > 0) {
      const usedColors = Array.from(
        new Set(
          [...doc.atoms.map((a) => a.color), ...doc.bonds.map((b) => b.color)].filter(
            (c): c is string => Boolean(c)
          )
        )
      );
      const tintColor = prefs.chemdraw.autoTintAppended
        ? pickNextAppendColor(usedColors, prefs.chemdraw.appendPalette)
        : undefined;
      const merged = appendChemDocument(doc, parsed, {
        tintColor,
        gapPx: 54,
      });
      commitDoc(merged);
      setSmilesInput(exportChemDocToSmiles(merged) || query);
      showTempNotice(t('subtools.chem.v15.appendedNotice', { name: parsed.name || query }));
    } else {
      commitDoc(parsed);
      setSmilesInput(exportChemDocToSmiles(parsed) || query);
    }
    setSelectedAtomIds(new Set());
  };

  const handleCleanUp = () => {
    commitDoc(cleanUpStructure(doc, Math.round(DEFAULT_BOND_LENGTH * prefs.chemdraw.bondLengthScale)));
  };

  const handleClear = () => {
    commitDoc({
      ...doc,
      name: 'Untitled Structure',
      atoms: [],
      bonds: [],
      delocalizedArcs: [],
      arrows: [],
      brackets: [],
      labels: [],
    });
    setSelectedAtomIds(new Set());
    setArcDraftAtomIds([]);
  };

  const handleStyleChange = (style: ChemStylePreset) => {
    setDoc((prev) => ({ ...prev, style }));
    updatePreferences({ chemdraw: { defaultStyle: style } });
  };

  const handleExport = (fmt: 'cdxml' | 'mol' | 'svg' | 'png' | 'smiles') => {
    setExportOpen(false);
    const safeName = (doc.name || 'labflow_structure').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
    if (fmt === 'cdxml') {
      downloadTextFile(`${safeName}.cdxml`, exportChemDocToCdxml(doc), 'application/xml');
      showTempNotice('Exported .cdxml');
    } else if (fmt === 'mol') {
      downloadTextFile(`${safeName}.mol`, exportChemDocToMolV2000(doc), 'chemical/x-mdl-molfile');
      showTempNotice('Exported MDL V2000 .mol');
    } else if (fmt === 'svg') {
      downloadTextFile(`${safeName}.svg`, exportChemDocToAcsSvg(doc, doc.style), 'image/svg+xml');
      showTempNotice('Exported publication .svg');
    } else if (fmt === 'smiles') {
      const smi = exportChemDocToSmiles(doc);
      setSmilesInput(smi);
      navigator.clipboard?.writeText(smi).catch(() => undefined);
      showTempNotice(t('subtools.chem.smilesCopied'));
    } else if (fmt === 'png') {
      const svgText = exportChemDocToAcsSvg(doc, doc.style);
      const img = new Image();
      const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width * 2;
        c.height = img.height * 2;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.scale(2, 2);
          ctx.drawImage(img, 0, 0);
          const pngUrl = c.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `${safeName}.png`;
          a.click();
        }
        URL.revokeObjectURL(url);
      };
      img.src = url;
      showTempNotice('Exported 2x .png');
    }
  };

  // Auto-publish ACS vector SVG to global LabAssetBus whenever structure settles (paused during drag)
  useEffect(() => {
    if (isInteracting || settledDoc.atoms.length === 0) return;
    const timer = setTimeout(() => {
      const safe = sanitizeChemDocument(settledDoc);
      publishLabAsset({
        id: 'chem-latest',
        kind: 'chem_svg',
        title: `Molecular Sketcher · ${safe.name || 'Structure'}`,
        sourceTool: 'Molecular Sketcher',
        content: exportChemDocToAcsSvg(safe, safe.style),
      });
    }, 220);
    return () => clearTimeout(timer);
  }, [settledDoc, isInteracting]);

  const handlePublishChemAsset = () => {
    const asset = publishLabAsset({
      id: 'chem-latest',
      kind: 'chem_svg',
      title: `Molecular Sketcher · ${doc.name || 'Structure'}`,
      sourceTool: 'Molecular Sketcher',
      content: exportChemDocToAcsSvg(doc, doc.style),
    });
    showTempNotice(t('assetBus.publishedNotice', { title: asset.title, version: asset.version }));
  };

  // PubChem / SciData Live Lookup (preserves v8.0 E2E contract + GHS alert panel; blank input uses active molecule)
  const handleSciDataLookup = async () => {
    const q =
      lookupQuery.trim() ||
      (analysis.hillFormula && analysis.hillFormula !== '—' ? analysis.hillFormula : '') ||
      exportChemDocToSmiles(doc) ||
      'C9H8O4';
    setLookupLoading(true);
    try {
      let chemJson: ReturnType<typeof queryUnifiedSciData> | null = null;
      let toxJson: ReturnType<typeof queryUnifiedSciData> | null = null;
      try {
        const [chemRes, toxRes] = await Promise.all([
          fetch('/api/v1/ecosystem/scidata-query', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ formulaOrSmiles: q, domain: 'chemistry', liveNetwork: true }),
          }).catch(() => null),
          fetch('/api/v1/ecosystem/scidata-query', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ formulaOrSmiles: q, domain: 'toxicology', liveNetwork: false }),
          }).catch(() => null),
        ]);
        chemJson = await safeParseJson<ReturnType<typeof queryUnifiedSciData>>(chemRes);
        toxJson = await safeParseJson<ReturnType<typeof queryUnifiedSciData>>(toxRes);
      } catch {
        // Fall through to deterministic local SciData engine below
      }

      if (!chemJson) {
        chemJson = queryUnifiedSciData({ formulaOrSmiles: q, domain: 'chemistry', liveNetwork: false });
      }
      if (!toxJson) {
        toxJson = queryUnifiedSciData({ formulaOrSmiles: q, domain: 'toxicology', liveNetwork: false });
      }

      const rec0 = chemJson?.records?.[0];
      const summary = String(rec0?.summary ?? '');
      const mwMatch = summary.match(/MW\s+([\d.]+)\s+g\/mol/i);
      const ikMatch = summary.match(/InChIKey\s+([A-Z0-9-]{14,})/i);
      const resolvedMw = mwMatch
        ? parseFloat(mwMatch[1])
        : Number(chemJson?.normalized?.estimatedMw ?? analysis.molecularWeight ?? 60.06);
      const resolvedFormula = rec0?.formula ?? chemJson?.normalized?.canonicalFormula ?? q;
      const resolvedIk = ikMatch?.[1] ?? chemJson?.normalized?.inchikeyEstimate ?? 'N/A';
      const ghsCodes: string[] = Array.isArray(toxJson?.ghsAlerts)
        ? toxJson.ghsAlerts.map((g: { code: string }) => g.code)
        : ['H317'];
      setLookupGhsOverride({
        codes: ghsCodes,
        inChIKey: resolvedIk,
        formula: resolvedFormula,
        mw: Number(resolvedMw.toFixed(2)),
        sourceTag:
          chemJson?.liveSourceStatus === 'live-hit' || chemJson?.liveSourceStatus === 'cache-hit'
            ? 'PubChem Live'
            : 'SciData Local',
      });
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSendCurrentSpectrumToGraph = () => {
    const spec = activeSpectra[activeSpectrumKind];
    if (!spec || !onSendToGraphStudio) return;
    const isStick = spec.kind === 'ms';
    const xData = isStick ? spec.peaks.map((p) => p.position) : spec.curveX;
    const yData = isStick ? spec.peaks.map((p) => p.intensity) : spec.curveY;
    onSendToGraphStudio({
      id: `chem-spec-${spec.kind}-${Date.now().toString(36)}`,
      title: `${doc.name || activeProps.formula} — ${spec.kind.toUpperCase().replace('_', ' ')}`,
      xLabel: spec.xLabel,
      yLabel: spec.yLabel,
      mode: 'replace',
      sourceBadge: `Molecular Sketcher · ${spec.sourceLabel}`,
      chartType: isStick ? 'bar' : 'line',
      reversedX: spec.reversedX,
      seriesList: [
        {
          id: `series-${spec.kind}`,
          label: `${activeProps.formula} (${spec.sourceLabel})`,
          x: xData,
          y: yData,
        },
      ],
      nonce: Date.now(),
    });
    showTempNotice(
      t('subtools.chem.v15.sentToGraphNotice', { kind: spec.kind.toUpperCase().replace('_', ' ') })
    );
  };

  const scaledBondLength = Math.round(DEFAULT_BOND_LENGTH * prefs.chemdraw.bondLengthScale);
  const scaledBondLengthRef = useRef(scaledBondLength);
  scaledBondLengthRef.current = scaledBondLength;

  // Convert client coordinates into dynamic SVG viewBox coordinates (zoom/pan accurate)
  const toSvgCoordsFromClient = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const vp = viewportRef.current;
    if (!svg) {
      return {
        x: vp.panX + CANVAS_W / (2 * vp.zoom),
        y: vp.panY + CANVAS_H / (2 * vp.zoom),
      };
    }
    const rect = svg.getBoundingClientRect();
    const vbW = CANVAS_W / vp.zoom;
    const vbH = CANVAS_H / vp.zoom;
    return {
      x: vp.panX + ((clientX - rect.left) / Math.max(1, rect.width)) * vbW,
      y: vp.panY + ((clientY - rect.top) / Math.max(1, rect.height)) * vbH,
    };
  }, []);

  const toSvgCoords = (e: React.PointerEvent<SVGElement> | React.MouseEvent<SVGElement>) =>
    toSvgCoordsFromClient(e.clientX, e.clientY);

  const handleZoomTo = useCallback((nextZoomRaw: number, anchorClient?: { x: number; y: number }) => {
    const nextZoom = Math.max(0.5, Math.min(2.5, Number(nextZoomRaw.toFixed(2))));
    setViewport((prev) => {
      const svg = svgRef.current;
      let fracX = 0.5;
      let fracY = 0.5;
      if (anchorClient && svg) {
        const rect = svg.getBoundingClientRect();
        if (rect.width > 1 && rect.height > 1) {
          fracX = Math.max(0, Math.min(1, (anchorClient.x - rect.left) / rect.width));
          fracY = Math.max(0, Math.min(1, (anchorClient.y - rect.top) / rect.height));
        }
      }
      const oldW = CANVAS_W / prev.zoom;
      const oldH = CANVAS_H / prev.zoom;
      const newW = CANVAS_W / nextZoom;
      const newH = CANVAS_H / nextZoom;
      const anchorSvgX = prev.panX + fracX * oldW;
      const anchorSvgY = prev.panY + fracY * oldH;
      return {
        zoom: nextZoom,
        panX: Number((anchorSvgX - fracX * newW).toFixed(2)),
        panY: Number((anchorSvgY - fracY * newH).toFixed(2)),
      };
    });
  }, []);

  const handleFitView = useCallback((targetDoc?: ChemDocument) => {
    const d = targetDoc ?? docRef.current;
    if (d.atoms.length === 0) {
      setViewport({ panX: 0, panY: 0, zoom: 1 });
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const a of d.atoms) {
      if (a.x < minX) minX = a.x;
      if (a.x > maxX) maxX = a.x;
      if (a.y < minY) minY = a.y;
      if (a.y > maxY) maxY = a.y;
    }
    const pad = 48;
    const spanW = Math.max(80, maxX - minX + pad * 2);
    const spanH = Math.max(80, maxY - minY + pad * 2);
    const fitZoom = Math.max(0.5, Math.min(2.5, Math.min(CANVAS_W / spanW, CANVAS_H / spanH)));
    const vbW = CANVAS_W / fitZoom;
    const vbH = CANVAS_H / fitZoom;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setViewport({
      zoom: Number(fitZoom.toFixed(2)),
      panX: Number((cx - vbW / 2).toFixed(2)),
      panY: Number((cy - vbH / 2).toFixed(2)),
    });
  }, []);

  // Native non-passive Ctrl+Wheel zoom on 2D SVG canvas
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || viewMode === 'crystal') return;
    const onNativeWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.9 : 1.12;
      handleZoomTo(viewportRef.current.zoom * factor, { x: e.clientX, y: e.clientY });
    };
    svg.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      svg.removeEventListener('wheel', onNativeWheel);
    };
  }, [viewMode, handleZoomTo]);

  // Track Spacebar release cleanly for pan mode
  useEffect(() => {
    const onWinKeyUp = (ev: KeyboardEvent) => {
      if (ev.code === 'Space') {
        setIsSpacePanning(false);
      }
    };
    window.addEventListener('keyup', onWinKeyUp);
    return () => window.removeEventListener('keyup', onWinKeyUp);
  }, []);

  const startCanvasPan = useCallback((startClientX: number, startClientY: number) => {
    const origPanX = viewportRef.current.panX;
    const origPanY = viewportRef.current.panY;
    const onMove = (ev: PointerEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const vp = viewportRef.current;
      const vbW = CANVAS_W / vp.zoom;
      const vbH = CANVAS_H / vp.zoom;
      const dxSvg = ((ev.clientX - startClientX) / Math.max(1, rect.width)) * vbW;
      const dySvg = ((ev.clientY - startClientY) / Math.max(1, rect.height)) * vbH;
      setViewport((cur) => ({
        ...cur,
        panX: Number((origPanX - dxSvg).toFixed(2)),
        panY: Number((origPanY - dySvg).toFixed(2)),
      }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, []);

  const handleSelectionTransform = useCallback(
    (op: AtomTransformOp) => {
      if (selectedAtomIds.size === 0) return;
      const res = transformSelectedAtoms(docRef.current, selectedAtomIds, op);
      commitDoc(res.doc);
      setSelectedAtomIds(res.selectedIds);
    },
    [selectedAtomIds, commitDoc]
  );

  const handleDeleteSelectedAtoms = useCallback(() => {
    if (selectedAtomIds.size === 0) return;
    const removeSet = selectedAtomIds;
    commitDoc({
      ...docRef.current,
      atoms: docRef.current.atoms.filter((a) => !removeSet.has(a.id)),
      bonds: docRef.current.bonds.filter((b) => !removeSet.has(b.from) && !removeSet.has(b.to)),
    });
    setSelectedAtomIds(new Set());
    setArcDraftAtomIds((prev) => prev.filter((id) => !removeSet.has(id)));
    if (hoveredAtomId && removeSet.has(hoveredAtomId)) setHoveredAtomId(null);
  }, [selectedAtomIds, hoveredAtomId, commitDoc]);

  const handleSelectFunctionalGroup = useCallback(
    (displayLabel: string) => {
      if (!displayLabel) return;
      const preset = FUNCTIONAL_GROUP_PRESETS.find((p) => p.displayLabel === displayLabel);
      const anchorEl = preset?.anchorElement ?? 'C';
      if (selectedAtomIds.size > 0) {
        commitDoc({
          ...docRef.current,
          atoms: docRef.current.atoms.map((a) =>
            selectedAtomIds.has(a.id)
              ? { ...a, element: anchorEl, customLabel: displayLabel }
              : a
          ),
        });
        setPendingFunctionalGroup(null);
        showTempNotice(t('subtools.chem.v191.fgAppliedNotice', { group: displayLabel }));
      } else {
        setPendingFunctionalGroup(displayLabel);
        showTempNotice(t('subtools.chem.v191.fgSelectAtomHint', { group: displayLabel }));
      }
    },
    [selectedAtomIds, commitDoc, showTempNotice, t]
  );

  const handleImportStructureFile = useCallback(
    async (file: File) => {
      try {
        const lower = file.name.toLowerCase();
        const bytes = new Uint8Array(await file.arrayBuffer());
        let parsedDoc: ChemDocument | null = null;
        let textContent = '';

        if (isZipContainerBytes(bytes) || lower.endsWith('.lfchem')) {
          const entries = unpackOpenContainerZip(bytes);
          const jsonText =
            readZipTextEntry(entries, 'structure.json') ??
            readZipTextEntry(entries, 'document.json') ??
            readZipTextEntry(entries, 'chem.json');
          if (jsonText) {
            textContent = jsonText;
            const parsed = JSON.parse(jsonText) as ChemDocument;
            if (parsed && Array.isArray(parsed.atoms) && Array.isArray(parsed.bonds)) {
              parsedDoc = sanitizeChemDocument(parsed);
            }
          }
        } else {
          textContent = new TextDecoder('utf-8').decode(bytes);
          if (lower.endsWith('.mol') || lower.endsWith('.sdf')) {
            parsedDoc = parseMolV2000(textContent, file.name.replace(/\.[^.]+$/, ''));
          } else if (lower.endsWith('.json')) {
            const parsed = JSON.parse(textContent) as ChemDocument;
            if (parsed && Array.isArray(parsed.atoms) && Array.isArray(parsed.bonds)) {
              parsedDoc = sanitizeChemDocument(parsed);
            }
          } else if (lower.endsWith('.smi') || lower.endsWith('.smiles')) {
            const firstLine = textContent.trim().split(/\r?\n/)[0]?.split(/\s+/)[0] ?? '';
            if (firstLine) {
              parsedDoc = sanitizeChemDocument(parseSmilesToChemDoc(firstLine, { style: docRef.current.style }));
            }
          }
        }

        if (!parsedDoc || parsedDoc.atoms.length === 0) {
          showTempNotice(t('subtools.chem.v191.importStructError'));
          return;
        }

        const safeDoc = sanitizeChemDocument({ ...parsedDoc, style: docRef.current.style });
        commitDoc(safeDoc);
        setSelectedAtomIds(new Set());
        setArcDraftAtomIds([]);
        setSmilesInput(exportChemDocToSmiles(safeDoc));
        handleFitView(safeDoc);

        // Register imported structure into LabFileVault for cross-studio reuse
        registerVaultFiles([
          {
            name: file.name,
            bytes,
            textContent: textContent || undefined,
            studioToolId: 'chem_sketch',
            folderPath: '/專業設計與影音',
            source: 'local-upload',
            tags: ['ImportedStructure', analyzeChemDocument(safeDoc).hillFormula],
          },
        ]);

        showTempNotice(
          t('subtools.chem.v191.importStructSuccess', {
            name: file.name,
            atoms: safeDoc.atoms.length,
          })
        );
      } catch {
        showTempNotice(t('subtools.chem.v191.importStructError'));
      }
    },
    [commitDoc, handleFitView, showTempNotice, t]
  );

  const findNearestAtomInDoc = (
    targetDoc: ChemDocument,
    x: number,
    y: number,
    excludeId?: string | null,
    radius = 15
  ): ChemAtom | null => {
    let best: ChemAtom | null = null;
    let bestDist = radius;
    for (const a of targetDoc.atoms) {
      if (a.id === excludeId) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = a;
      }
    }
    return best;
  };

  const getIdealSproutAngleInDoc = (targetDoc: ChemDocument, atom: ChemAtom): number => {
    const nbs = targetDoc.bonds
      .filter((b) => b.from === atom.id || b.to === atom.id)
      .map((b) => targetDoc.atoms.find((a) => a.id === (b.from === atom.id ? b.to : b.from)))
      .filter((a): a is ChemAtom => Boolean(a));
    if (nbs.length === 0) return -Math.PI / 6; // -30° classic ChemDraw first bond
    if (nbs.length === 1) {
      const inc = Math.atan2(atom.y - nbs[0].y, atom.x - nbs[0].x);
      return inc - Math.PI / 3;
    }
    let sx = 0;
    let sy = 0;
    for (const nb of nbs) {
      const d = Math.hypot(nb.x - atom.x, nb.y - atom.y) || 1;
      sx += (nb.x - atom.x) / d;
      sy += (nb.y - atom.y) / d;
    }
    return Math.atan2(-sy, -sx);
  };

  const stopWindowDragTracking = useCallback(() => {
    if (windowDragCleanupRef.current) {
      windowDragCleanupRef.current();
      windowDragCleanupRef.current = null;
    }
    if (activePointerIdRef.current !== null && svgRef.current) {
      try {
        if (svgRef.current.hasPointerCapture(activePointerIdRef.current)) {
          svgRef.current.releasePointerCapture(activePointerIdRef.current);
        }
      } catch {
        // Ignore synthetic/unsupported pointer capture release
      }
    }
    activePointerIdRef.current = null;
    isInteractingRef.current = false;
    setIsInteracting(false);
  }, []);

  useEffect(() => {
    return () => {
      if (windowDragCleanupRef.current) {
        windowDragCleanupRef.current();
        windowDragCleanupRef.current = null;
      }
    };
  }, []);

  const updateActiveDragAtPoint = useCallback((pt: { x: number; y: number }) => {
    if (moveDragRef.current) {
      const drag = moveDragRef.current;
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (Math.hypot(dx, dy) > 1.5) drag.moved = true;
      const orig = drag.origPositions;
      setDoc((prev) => ({
        ...prev,
        atoms: prev.atoms.map((a) => {
          const op = orig.get(a.id);
          if (!op) return a;
          const nx = Number.isFinite(op.x + dx) ? Number((op.x + dx).toFixed(2)) : op.x;
          const ny = Number.isFinite(op.y + dy) ? Number((op.y + dy).toFixed(2)) : op.y;
          return { ...a, x: nx, y: ny };
        }),
      }));
      return;
    }

    if (marqueeRef.current) {
      const next = { ...marqueeRef.current, x2: pt.x, y2: pt.y };
      marqueeRef.current = next;
      setMarqueeBox(next);
      return;
    }

    if (shapeDragRef.current) {
      const next = { ...shapeDragRef.current, x2: pt.x, y2: pt.y };
      shapeDragRef.current = next;
      setShapeDragPreview(next);
      return;
    }

    if (bondDragRef.current) {
      const cur = bondDragRef.current;
      const curDoc = docRef.current;
      const bondLen = scaledBondLengthRef.current;
      const near = findNearestAtomInDoc(curDoc, pt.x, pt.y, cur.fromAtomId, 15);
      if (near) {
        const deg = Math.round((Math.atan2(near.y - cur.y1, near.x - cur.x1) * 180) / Math.PI);
        const next = {
          ...cur,
          x2: near.x,
          y2: near.y,
          snapAtomId: near.id,
          angleDeg: deg,
        };
        bondDragRef.current = next;
        setBondDragPreview(next);
      } else {
        const dx = pt.x - cur.x1;
        const dy = pt.y - cur.y1;
        const dist = Math.hypot(dx, dy);
        if (dist < 8) {
          const next = { ...cur, x2: pt.x, y2: pt.y, snapAtomId: null, angleDeg: 0 };
          bondDragRef.current = next;
          setBondDragPreview(next);
        } else {
          // 30° angle snap + locked standard bond length
          const rawAngle = Math.atan2(dy, dx);
          const snapStep = Math.PI / 6; // 30°
          const snapped = Math.round(rawAngle / snapStep) * snapStep;
          const lockedLen = dist > bondLen * 1.85 ? dist : bondLen;
          const next = {
            ...cur,
            x2: Number((cur.x1 + lockedLen * Math.cos(snapped)).toFixed(2)),
            y2: Number((cur.y1 + lockedLen * Math.sin(snapped)).toFixed(2)),
            snapAtomId: null,
            angleDeg: Math.round((snapped * 180) / Math.PI),
          };
          bondDragRef.current = next;
          setBondDragPreview(next);
        }
      }
    }
  }, []);

  const finishActiveDrag = useCallback(
    (cancelled = false) => {
      const activeMove = moveDragRef.current;
      const activeMarquee = marqueeRef.current;
      const activeShape = shapeDragRef.current;
      const activeBond = bondDragRef.current;

      moveDragRef.current = null;
      marqueeRef.current = null;
      shapeDragRef.current = null;
      bondDragRef.current = null;
      setMarqueeBox(null);
      setShapeDragPreview(null);
      setBondDragPreview(null);

      stopWindowDragTracking();

      if (cancelled) {
        if (activeMove && activeMove.moved) {
          setDoc(sanitizeChemDocument(activeMove.preDragDoc));
        }
        return;
      }

      const curDoc = docRef.current;
      const curTool = activeToolRef.current;
      const bondLen = scaledBondLengthRef.current;

      if (activeMove) {
        if (activeMove.moved) {
          // Push pre-drag snapshot to Undo history so Ctrl+Z cleanly reverts dragging
          commitDoc(sanitizeChemDocument(curDoc), activeMove.preDragDoc);
        }
        return;
      }

      if (activeMarquee) {
        const minX = Math.min(activeMarquee.x1, activeMarquee.x2);
        const maxX = Math.max(activeMarquee.x1, activeMarquee.x2);
        const minY = Math.min(activeMarquee.y1, activeMarquee.y2);
        const maxY = Math.max(activeMarquee.y1, activeMarquee.y2);
        const picked = new Set<string>();
        for (const a of curDoc.atoms) {
          if (a.x >= minX && a.x <= maxX && a.y >= minY && a.y <= maxY) picked.add(a.id);
        }
        setSelectedAtomIds(picked);
        return;
      }

      if (activeShape) {
        const dx = activeShape.x2 - activeShape.x1;
        const dy = activeShape.y2 - activeShape.y1;
        const dist = Math.hypot(dx, dy);
        if (activeShape.kind === 'bracket') {
          const w = dist > 16 ? Math.abs(dx) : 96;
          const h = dist > 16 ? Math.abs(dy) : 72;
          const x = dist > 16 ? Math.min(activeShape.x1, activeShape.x2) : activeShape.x1 - w / 2;
          const y = dist > 16 ? Math.min(activeShape.y1, activeShape.y2) : activeShape.y1 - h / 2;
          commitDoc({
            ...curDoc,
            brackets: [
              ...curDoc.brackets,
              {
                id: nextChemId('br'),
                x: Number(x.toFixed(1)),
                y: Number(y.toFixed(1)),
                width: Number(w.toFixed(1)),
                height: Number(h.toFixed(1)),
                repeatLabel: 'n',
              },
            ],
          });
        } else {
          const kind =
            activeShape.kind === 'arrow-equilibrium'
              ? 'equilibrium'
              : activeShape.kind === 'arrow-retro'
              ? 'retro'
              : 'reaction';
          const x2 = dist > 16 ? activeShape.x2 : activeShape.x1 + 84;
          const y2 = dist > 16 ? activeShape.y2 : activeShape.y1;
          commitDoc({
            ...curDoc,
            arrows: [
              ...curDoc.arrows,
              {
                id: nextChemId('ar'),
                x1: Number(activeShape.x1.toFixed(1)),
                y1: Number(activeShape.y1.toFixed(1)),
                x2: Number(x2.toFixed(1)),
                y2: Number(y2.toFixed(1)),
                kind,
              },
            ],
          });
        }
        return;
      }

      if (activeBond) {
        const p = activeBond;
        const bondType: ChemBondType = BOND_TOOLS.has(curTool) ? (curTool as ChemBondType) : 'single';
        const dragDist = Math.hypot(p.x2 - p.x1, p.y2 - p.y1);
        const nextAtoms = curDoc.atoms.map((a) => ({ ...a }));
        const nextBonds = curDoc.bonds.map((b) => ({ ...b }));

        let fromAtom = p.fromAtomId ? nextAtoms.find((a) => a.id === p.fromAtomId) ?? null : null;
        if (!fromAtom) {
          fromAtom = {
            id: nextChemId('a'),
            element: 'C',
            x: Number(p.x1.toFixed(2)),
            y: Number(p.y1.toFixed(2)),
          };
          nextAtoms.push(fromAtom);
        }

        let toAtom: ChemAtom | null = p.snapAtomId
          ? nextAtoms.find((a) => a.id === p.snapAtomId) ?? null
          : null;
        if (!toAtom) {
          let tx = p.x2;
          let ty = p.y2;
          if (dragDist < 10) {
            // Light tap on atom or canvas -> sprout immediately at ideal 120° steric angle
            const ang = getIdealSproutAngleInDoc(curDoc, fromAtom);
            tx = Number((fromAtom.x + bondLen * Math.cos(ang)).toFixed(2));
            ty = Number((fromAtom.y + bondLen * Math.sin(ang)).toFixed(2));
          }
          toAtom = { id: nextChemId('a'), element: 'C', x: tx, y: ty };
          nextAtoms.push(toAtom);
        }

        if (fromAtom.id !== toAtom.id) {
          const exists = nextBonds.some(
            (b) =>
              (b.from === fromAtom!.id && b.to === toAtom!.id) ||
              (b.from === toAtom!.id && b.to === fromAtom!.id)
          );
          if (!exists) {
            nextBonds.push({
              id: nextChemId('b'),
              from: fromAtom.id,
              to: toAtom.id,
              type: bondType,
            });
          }
        }

        commitDoc({ ...curDoc, atoms: nextAtoms, bonds: nextBonds });
      }
    },
    [commitDoc, stopWindowDragTracking]
  );

  const startWindowDragTracking = useCallback(
    (pointerId?: number) => {
      stopWindowDragTracking();
      isInteractingRef.current = true;
      setIsInteracting(true);
      setHoverSvgPt(null);
      if (typeof pointerId === 'number' && svgRef.current) {
        activePointerIdRef.current = pointerId;
        try {
          svgRef.current.setPointerCapture(pointerId);
        } catch {
          // Ignore synthetic/unsupported pointer capture
        }
      }

      const onWinMove = (ev: PointerEvent) => {
        const pt = toSvgCoordsFromClient(ev.clientX, ev.clientY);
        updateActiveDragAtPoint(pt);
      };
      const onWinUp = () => {
        finishActiveDrag(false);
      };
      const onWinCancel = () => {
        finishActiveDrag(true);
      };

      window.addEventListener('pointermove', onWinMove);
      window.addEventListener('pointerup', onWinUp);
      window.addEventListener('pointercancel', onWinCancel);
      windowDragCleanupRef.current = () => {
        window.removeEventListener('pointermove', onWinMove);
        window.removeEventListener('pointerup', onWinUp);
        window.removeEventListener('pointercancel', onWinCancel);
      };
    },
    [finishActiveDrag, stopWindowDragTracking, toSvgCoordsFromClient, updateActiveDragAtPoint]
  );

  // Keyboard shortcuts when canvas container is focused or hovered
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingLabelTarget) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.code === 'Space' && viewMode !== 'crystal') {
      e.preventDefault();
      if (!isSpacePanningRef.current) setIsSpacePanning(true);
      return;
    }

    const key = e.key.toLowerCase();

    if ((e.ctrlKey || e.metaKey) && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'a' && viewMode !== 'crystal') {
      e.preventDefault();
      setSelectedAtomIds(new Set(doc.atoms.map((a) => a.id)));
      return;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'd' && viewMode !== 'crystal') {
      e.preventDefault();
      if (selectedAtomIds.size > 0) {
        handleSelectionTransform({ kind: 'duplicateOffset', dx: 44, dy: 28 });
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && key === 's') {
      e.preventDefault();
      setSaveModalOpen(true);
      return;
    }

    // Arrow key nudging for selected atoms
    if (selectedAtomIds.size > 0 && viewMode !== 'crystal') {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSelectionTransform({ kind: 'translate', dx: -4, dy: 0 });
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSelectionTransform({ kind: 'translate', dx: 4, dy: 0 });
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleSelectionTransform({ kind: 'translate', dx: 0, dy: -4 });
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleSelectionTransform({ kind: 'translate', dx: 0, dy: 4 });
        return;
      }
    }

    // Hover atom element replacement shortcuts
    const elementHotkeyMap: Record<string, string> = {
      c: 'C',
      n: 'N',
      o: 'O',
      s: 'S',
      p: 'P',
      f: 'F',
      l: 'Cl',
      r: 'Br',
      i: 'I',
      h: 'H',
    };
    if (hoveredAtomId && elementHotkeyMap[key]) {
      e.preventDefault();
      const newEl = elementHotkeyMap[key];
      commitDoc({
        ...doc,
        atoms: doc.atoms.map((a) =>
          a.id === hoveredAtomId ? { ...a, element: newEl, customLabel: undefined } : a
        ),
      });
      return;
    }

    // Hover bond order shortcuts (1/2/3)
    if (hoveredBondId && (key === '1' || key === '2' || key === '3')) {
      e.preventDefault();
      const nextType: ChemBondType = key === '3' ? 'triple' : key === '2' ? 'double' : 'single';
      commitDoc({
        ...doc,
        bonds: doc.bonds.map((b) => (b.id === hoveredBondId ? { ...b, type: nextType } : b)),
      });
      return;
    }

    // Delete hovered or selected atoms/bonds (commitDoc runs sanitizeChemDocument to strip dangling bonds/arcs)
    if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      if (selectedAtomIds.size > 0) {
        handleDeleteSelectedAtoms();
      } else if (hoveredAtomId) {
        const delId = hoveredAtomId;
        commitDoc({
          ...doc,
          atoms: doc.atoms.filter((a) => a.id !== delId),
          bonds: doc.bonds.filter((b) => b.from !== delId && b.to !== delId),
        });
        setHoveredAtomId(null);
        setSelectedAtomIds((prev) => {
          const next = new Set(prev);
          next.delete(delId);
          return next;
        });
        setArcDraftAtomIds((prev) => prev.filter((id) => id !== delId));
      } else if (hoveredBondId) {
        commitDoc({
          ...doc,
          bonds: doc.bonds.filter((b) => b.id !== hoveredBondId),
        });
        setHoveredBondId(null);
      }
      return;
    }

    // Tool switch & Fit View shortcuts when nothing hovered
    if (!hoveredAtomId && !hoveredBondId) {
      if (key === 'f' && viewMode !== 'crystal') {
        e.preventDefault();
        handleFitView();
      } else if (key === 'v') setActiveTool('select');
      else if (key === 'e') setActiveTool('eraser');
      else if (key === '1') setActiveTool('single');
      else if (key === '2') setActiveTool('double');
      else if (key === '3') setActiveTool('triple');
      else if (key === 'w') setActiveTool('wedge');
      else if (key === 'd') setActiveTool('dative');
      else if (key === 'b') setActiveTool('benzene');
      else if (key === '6') setActiveTool('cyclohexane');
      else if (key === '5') setActiveTool('cyclopentane');
      else if (key === '4') setActiveTool('cyclobutane');
      else if (key === 'a') setActiveTool('text');
    }
  };

  // ============================================================================
  // Canvas Pointer Handlers
  // ============================================================================

  const handleAtomPointerDown = (e: React.PointerEvent<SVGGElement>, atom: ChemAtom) => {
    e.stopPropagation();
    if (e.button === 1 || isSpacePanningRef.current) {
      startCanvasPan(e.clientX, e.clientY);
      return;
    }
    if (e.button !== undefined && e.button !== 0) return;

    if (pendingFunctionalGroup) {
      const preset = FUNCTIONAL_GROUP_PRESETS.find((p) => p.displayLabel === pendingFunctionalGroup);
      commitDoc({
        ...doc,
        atoms: doc.atoms.map((a) =>
          a.id === atom.id
            ? { ...a, element: preset?.anchorElement ?? a.element, customLabel: pendingFunctionalGroup }
            : a
        ),
      });
      showTempNotice(t('subtools.chem.v191.fgAppliedNotice', { group: pendingFunctionalGroup }));
      setPendingFunctionalGroup(null);
      return;
    }

    if (activeTool === 'eraser') {
      commitDoc({
        ...doc,
        atoms: doc.atoms.filter((a) => a.id !== atom.id),
        bonds: doc.bonds.filter((b) => b.from !== atom.id && b.to !== atom.id),
      });
      setSelectedAtomIds((prev) => {
        const next = new Set(prev);
        next.delete(atom.id);
        return next;
      });
      setArcDraftAtomIds((prev) => prev.filter((id) => id !== atom.id));
      if (hoveredAtomId === atom.id) setHoveredAtomId(null);
      return;
    }
    if (activeTool === 'element') {
      commitDoc({
        ...doc,
        atoms: doc.atoms.map((a) =>
          a.id === atom.id ? { ...a, element: activeElement, customLabel: undefined } : a
        ),
      });
      return;
    }
    if (activeTool === 'charge-plus' || activeTool === 'charge-minus') {
      const delta = activeTool === 'charge-plus' ? 1 : -1;
      commitDoc({
        ...doc,
        atoms: doc.atoms.map((a) =>
          a.id === atom.id ? { ...a, charge: Math.max(-4, Math.min(6, (a.charge ?? 0) + delta)) } : a
        ),
      });
      return;
    }
    if (activeTool === 'radical') {
      commitDoc({
        ...doc,
        atoms: doc.atoms.map((a) => {
          if (a.id !== atom.id) return a;
          const nextRad = ((a.radical ?? 0) + 1) % 3;
          return { ...a, radical: nextRad as 0 | 1 | 2 };
        }),
      });
      return;
    }
    if (activeTool === 'text') {
      setEditingLabelTarget({
        kind: 'atom',
        atomId: atom.id,
        x: atom.x,
        y: atom.y,
        draft: atom.customLabel ?? atom.element,
      });
      return;
    }
    if (RING_TOOLS.has(activeTool)) {
      commitDoc(
        attachRingTemplate(
          doc,
          activeTool as RingTemplateKind,
          { kind: 'atom', atomId: atom.id },
          scaledBondLength
        )
      );
      return;
    }
    if (activeTool === 'select') {
      const nextSel = selectedAtomIds.has(atom.id) ? new Set(selectedAtomIds) : new Set([atom.id]);
      setSelectedAtomIds(nextSel);
      const pt = toSvgCoords(e);
      const origPositions = new Map<string, { x: number; y: number }>();
      for (const a of doc.atoms) {
        if (nextSel.has(a.id)) origPositions.set(a.id, { x: a.x, y: a.y });
      }
      moveDragRef.current = {
        startX: pt.x,
        startY: pt.y,
        origPositions,
        preDragDoc: {
          ...doc,
          atoms: doc.atoms.map((a) => ({ ...a })),
          bonds: doc.bonds.map((b) => ({ ...b })),
        },
        moved: false,
      };
      startWindowDragTracking(e.pointerId);
      return;
    }
    if (activeTool === 'delocalized') {
      const nextIds = arcDraftAtomIds.includes(atom.id)
        ? arcDraftAtomIds
        : [...arcDraftAtomIds, atom.id];
      if (nextIds.length >= 3) {
        const newArc: ChemDelocalizedArc = {
          id: nextChemId('arc'),
          atomIds: nextIds.slice(0, 3),
          style: prefs.chemdraw.delocalizedArcStyle === 'solid' ? 'solid-arc' : 'dashed-arc',
          color: atom.color,
        };
        commitDoc({
          ...doc,
          delocalizedArcs: [...(doc.delocalizedArcs ?? []), newArc],
        });
        setArcDraftAtomIds([]);
        showTempNotice(t('subtools.chem.v15.arcCreatedNotice'));
      } else {
        setArcDraftAtomIds(nextIds);
      }
      return;
    }
    if (BOND_TOOLS.has(activeTool)) {
      const initial = {
        fromAtomId: atom.id,
        x1: atom.x,
        y1: atom.y,
        x2: atom.x,
        y2: atom.y,
        snapAtomId: null,
        angleDeg: 0,
      };
      bondDragRef.current = initial;
      setBondDragPreview(initial);
      startWindowDragTracking(e.pointerId);
    }
  };

  const handleBondClick = (e: React.MouseEvent<SVGGElement>, bond: ChemBond) => {
    e.stopPropagation();
    if (activeTool === 'eraser') {
      commitDoc({ ...doc, bonds: doc.bonds.filter((b) => b.id !== bond.id) });
      if (hoveredBondId === bond.id) setHoveredBondId(null);
      return;
    }
    if (RING_TOOLS.has(activeTool)) {
      commitDoc(
        attachRingTemplate(
          doc,
          activeTool as RingTemplateKind,
          { kind: 'bond', bondId: bond.id },
          scaledBondLength
        )
      );
      return;
    }
    if (activeTool === 'delocalized') {
      commitDoc({
        ...doc,
        bonds: doc.bonds.map((b) =>
          b.id === bond.id
            ? { ...b, type: b.type === 'delocalized' ? 'single' : 'delocalized' }
            : b
        ),
      });
      return;
    }
    if (BOND_TOOLS.has(activeTool)) {
      const targetType = activeTool as ChemBondType;
      commitDoc({
        ...doc,
        bonds: doc.bonds.map((b) => {
          if (b.id !== bond.id) return b;
          if (targetType === 'wedge' || targetType === 'hash') {
            if (b.type === targetType) {
              return { ...b, from: b.to, to: b.from }; // flip stereo direction
            }
            return { ...b, type: targetType };
          }
          if (targetType === 'wavy' || targetType === 'dative') {
            return { ...b, type: targetType };
          }
          // Cycle single -> double -> triple -> single
          const cycle: ChemBondType =
            b.type === 'single' ? 'double' : b.type === 'double' ? 'triple' : 'single';
          return { ...b, type: cycle };
        }),
      });
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || isSpacePanningRef.current) {
      e.preventDefault();
      startCanvasPan(e.clientX, e.clientY);
      return;
    }
    if (e.button !== undefined && e.button !== 0) return;
    const pt = toSvgCoords(e);
    if (RING_TOOLS.has(activeTool)) {
      commitDoc(
        attachRingTemplate(
          doc,
          activeTool as RingTemplateKind,
          { kind: 'canvas', x: pt.x, y: pt.y },
          scaledBondLength
        )
      );
      return;
    }
    if (activeTool === 'element') {
      const newAtom: ChemAtom = {
        id: nextChemId('a'),
        element: activeElement,
        x: Number(pt.x.toFixed(2)),
        y: Number(pt.y.toFixed(2)),
        showCarbon: activeElement === 'C',
      };
      commitDoc({ ...doc, atoms: [...doc.atoms, newAtom] });
      return;
    }
    if (activeTool === 'text') {
      setEditingLabelTarget({ kind: 'canvas', x: pt.x, y: pt.y, draft: '' });
      return;
    }
    if (activeTool === 'select') {
      setSelectedAtomIds(new Set());
      const box = { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
      marqueeRef.current = box;
      setMarqueeBox(box);
      startWindowDragTracking(e.pointerId);
      return;
    }
    if (
      activeTool === 'arrow-reaction' ||
      activeTool === 'arrow-equilibrium' ||
      activeTool === 'arrow-retro' ||
      activeTool === 'bracket'
    ) {
      const shape = { kind: activeTool, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
      shapeDragRef.current = shape;
      setShapeDragPreview(shape);
      startWindowDragTracking(e.pointerId);
      return;
    }
    if (BOND_TOOLS.has(activeTool)) {
      const initial = {
        fromAtomId: null,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        snapAtomId: null,
        angleDeg: 0,
      };
      bondDragRef.current = initial;
      setBondDragPreview(initial);
      startWindowDragTracking(e.pointerId);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = toSvgCoords(e);
    if (isInteractingRef.current) {
      // Window-level pointermove handles active drags; keep local fallback in sync for synthetic SVG events
      updateActiveDragAtPoint(pt);
      return;
    }
    if (RING_TOOLS.has(activeTool)) {
      setHoverSvgPt(pt);
    }
  };

  const handleCanvasPointerUp = () => {
    if (isInteractingRef.current) {
      finishActiveDrag(false);
    }
  };

  // Live Ghost Ring Preview (1:1 geometry with attachRingTemplate)
  const ghostRingPreview = useMemo(() => {
    if (isInteracting || !RING_TOOLS.has(activeTool) || !hoverSvgPt) return null;
    const target: RingTarget = hoveredAtomId
      ? { kind: 'atom', atomId: hoveredAtomId }
      : hoveredBondId
      ? { kind: 'bond', bondId: hoveredBondId }
      : { kind: 'canvas', x: hoverSvgPt.x, y: hoverSvgPt.y };
    return previewRingTemplateCoords(doc, activeTool as RingTemplateKind, target, scaledBondLength);
  }, [isInteracting, activeTool, hoverSvgPt, hoveredAtomId, hoveredBondId, doc, scaledBondLength]);

  const applyInlineLabel = () => {
    if (!editingLabelTarget) return;
    const val = editingLabelTarget.draft.trim();
    if (editingLabelTarget.kind === 'atom' && editingLabelTarget.atomId) {
      if (val) {
        const isKnownEl = Boolean(getElementData(val).name && val.length <= 2 && /^[A-Z][a-z]?$/.test(val));
        commitDoc({
          ...doc,
          atoms: doc.atoms.map((a) =>
            a.id === editingLabelTarget.atomId
              ? isKnownEl
                ? { ...a, element: val, customLabel: undefined }
                : { ...a, customLabel: val }
              : a
          ),
        });
      }
    } else if (editingLabelTarget.kind === 'canvas' && val) {
      commitDoc({
        ...doc,
        labels: [
          ...doc.labels,
          { id: nextChemId('lbl'), x: editingLabelTarget.x, y: editingLabelTarget.y, text: val },
        ],
      });
    }
    setEditingLabelTarget(null);
  };

  // ============================================================================
  // Render Helpers for Bonds & Professional Chemical Typography
  // ============================================================================

  const theme = getStyleTheme(doc.style);
  const atomMap = useMemo(() => new Map(doc.atoms.map((a) => [a.id, a])), [doc.atoms]);
  const ringInwardSigns = useMemo(() => computeEndocyclicBondInwardSigns(doc), [doc]);

  const getAtomHydrogenSide = (atom: ChemAtom): 'left' | 'right' => {
    // Place H on the left (e.g. HO- or H2N-) when all bonds point purely to the right
    const nbs = doc.bonds
      .filter((b) => b.from === atom.id || b.to === atom.id)
      .map((b) => atomMap.get(b.from === atom.id ? b.to : b.from))
      .filter((a): a is ChemAtom => Boolean(a));
    if (nbs.length === 1 && nbs[0].x > atom.x + 8) {
      return 'left';
    }
    return 'right';
  };

  const renderBondSvg = (b: ChemBond) => {
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (!a1 || !a2) return null;
    const dx = a2.x - a1.x;
    const dy = a2.y - a1.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const trim1 = shouldRenderAtomLabel(doc, a1) ? 10 : 0;
    const trim2 = shouldRenderAtomLabel(doc, a2) ? 10 : 0;
    const x1 = a1.x + ux * trim1;
    const y1 = a1.y + uy * trim1;
    const x2 = a2.x - ux * trim2;
    const y2 = a2.y - uy * trim2;
    const nx = -uy;
    const ny = ux;
    const isHover = hoveredBondId === b.id;
    const stroke = isHover
      ? '#2563EB'
      : b.color
      ? b.color
      : b.type === 'dative'
      ? '#0284C7'
      : theme.stroke;

    return (
      <g
        key={b.id}
        data-chem-bond={b.id}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => handleBondClick(e, b)}
        onMouseEnter={() => setHoveredBondId(b.id)}
        onMouseLeave={() => setHoveredBondId((cur) => (cur === b.id ? null : cur))}
        className="cursor-pointer"
      >
        {/* Wide transparent hit area for effortless clicking (isolated from canvas pointerdown) */}
        <line x1={a1.x} y1={a1.y} x2={a2.x} y2={a2.y} stroke="transparent" strokeWidth={13} />

        {b.type === 'double' && (() => {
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
              <>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={theme.bondWidth} strokeLinecap="round" />
                <line x1={ix1} y1={iy1} x2={ix2} y2={iy2} stroke={stroke} strokeWidth={theme.bondWidth} strokeLinecap="round" />
              </>
            );
          }
          return (
            <>
              <line
                x1={x1 + nx * (theme.doubleGap / 2)}
                y1={y1 + ny * (theme.doubleGap / 2)}
                x2={x2 + nx * (theme.doubleGap / 2)}
                y2={y2 + ny * (theme.doubleGap / 2)}
                stroke={stroke}
                strokeWidth={theme.bondWidth}
                strokeLinecap="round"
              />
              <line
                x1={x1 - nx * (theme.doubleGap / 2)}
                y1={y1 - ny * (theme.doubleGap / 2)}
                x2={x2 - nx * (theme.doubleGap / 2)}
                y2={y2 - ny * (theme.doubleGap / 2)}
                stroke={stroke}
                strokeWidth={theme.bondWidth}
                strokeLinecap="round"
              />
            </>
          );
        })()}

        {b.type === 'triple' && (
          <>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={theme.bondWidth} strokeLinecap="round" />
            <line
              x1={x1 + nx * theme.doubleGap}
              y1={y1 + ny * theme.doubleGap}
              x2={x2 + nx * theme.doubleGap}
              y2={y2 + ny * theme.doubleGap}
              stroke={stroke}
              strokeWidth={theme.bondWidth}
              strokeLinecap="round"
            />
            <line
              x1={x1 - nx * theme.doubleGap}
              y1={y1 - ny * theme.doubleGap}
              x2={x2 - nx * theme.doubleGap}
              y2={y2 - ny * theme.doubleGap}
              stroke={stroke}
              strokeWidth={theme.bondWidth}
              strokeLinecap="round"
            />
          </>
        )}

        {b.type === 'wedge' && (
          <polygon
            points={`${x1},${y1} ${x2 + nx * 4.4},${y2 + ny * 4.4} ${x2 - nx * 4.4},${y2 - ny * 4.4}`}
            fill={stroke}
          />
        )}

        {b.type === 'hash' &&
          Array.from({ length: 6 }, (_, idx) => {
            const frac = (idx + 1) / 6;
            const px = x1 + (x2 - x1) * frac;
            const py = y1 + (y2 - y1) * frac;
            const hw = 1.1 + 3.4 * frac;
            return (
              <line
                key={idx}
                x1={px + nx * hw}
                y1={py + ny * hw}
                x2={px - nx * hw}
                y2={py - ny * hw}
                stroke={stroke}
                strokeWidth={1.35}
              />
            );
          })}

        {b.type === 'wavy' && (() => {
          const segs = 6;
          let d = `M ${x1} ${y1}`;
          for (let s = 1; s <= segs; s++) {
            const frac = s / segs;
            const prevFrac = (s - 0.5) / segs;
            const amp = s % 2 === 0 ? 3.2 : -3.2;
            const cx = x1 + (x2 - x1) * prevFrac + nx * amp;
            const cy = y1 + (y2 - y1) * prevFrac + ny * amp;
            const ex = x1 + (x2 - x1) * frac;
            const ey = y1 + (y2 - y1) * frac;
            d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          }
          return <path d={d} fill="none" stroke={stroke} strokeWidth={theme.bondWidth} strokeLinecap="round" />;
        })()}

        {b.type === 'dative' && (
          <>
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={stroke}
              strokeWidth={theme.bondWidth}
              strokeDasharray="4 3"
            />
            <polygon
              points={`${x2},${y2} ${x2 - ux * 6 + nx * 3},${y2 - uy * 6 + ny * 3} ${x2 - ux * 6 - nx * 3},${y2 - uy * 6 - ny * 3}`}
              fill={stroke}
            />
          </>
        )}

        {b.type === 'delocalized' && (() => {
          const inward = ringInwardSigns.get(b.id) ?? 1;
          const inset = Math.min(6, len * 0.16);
          const ox = nx * inward * theme.doubleGap * 0.92;
          const oy = ny * inward * theme.doubleGap * 0.92;
          const ix1 = x1 + ux * (trim1 === 0 ? inset : 2) + ox;
          const iy1 = y1 + uy * (trim1 === 0 ? inset : 2) + oy;
          const ix2 = x2 - ux * (trim2 === 0 ? inset : 2) + ox;
          const iy2 = y2 - uy * (trim2 === 0 ? inset : 2) + oy;
          return (
            <>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={stroke}
                strokeWidth={theme.bondWidth}
                strokeLinecap="round"
              />
              <line
                x1={ix1}
                y1={iy1}
                x2={ix2}
                y2={iy2}
                stroke={stroke}
                strokeWidth={Math.max(1.2, theme.bondWidth * 0.85)}
                strokeDasharray="3.5 2.5"
                strokeLinecap="round"
              />
            </>
          );
        })()}

        {b.type === 'single' && (
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={theme.bondWidth} strokeLinecap="round" />
        )}
      </g>
    );
  };

  const renderAtomSvg = (a: ChemAtom) => {
    const showLabel = shouldRenderAtomLabel(doc, a);
    const isHover = hoveredAtomId === a.id;
    const arcDraftIdx = arcDraftAtomIds.indexOf(a.id);
    const isArcPick = arcDraftIdx >= 0;
    const isSelected = selectedAtomIds.has(a.id);
    const isSnapTarget = bondDragPreview?.snapAtomId === a.id;
    const valErr = offendingAtomMap.get(a.id);
    const ed = getElementData(a.element);
    const color = a.color
      ? a.color
      : !prefs.chemdraw.colorHeteroatoms
      ? theme.stroke
      : doc.style === 'acs-1996' && a.element === 'C'
      ? '#111827'
      : theme.dark
      ? ed.canvasColorDark
      : ed.canvasColorLight;
    const impH = computeImplicitHydrogens(doc, a.id);
    const hSide = getAtomHydrogenSide(a);
    const hText = impH === 0 ? '' : impH === 1 ? 'H' : `H${toUnicodeSubscript(impH)}`;
    const chgText = formatChargeSuperscript(a.charge ?? 0);
    const fullText = a.customLabel
      ? a.customLabel
      : hSide === 'left'
      ? `${hText}${a.element}${chgText}`
      : `${a.element}${hText}${chgText}`;

    return (
      <g
        key={a.id}
        data-testid={`chem-atom-${a.id}`}
        data-chem-atom={a.id}
        data-fragment-color={a.color || undefined}
        onPointerDown={(e) => handleAtomPointerDown(e, a)}
        onMouseEnter={() => setHoveredAtomId(a.id)}
        onMouseLeave={() => setHoveredAtomId((cur) => (cur === a.id ? null : cur))}
        className="cursor-pointer"
      >
        {/* Green Snap-Closure Ring during Bond Drag */}
        {isSnapTarget && (
          <circle
            data-testid={`chem-snap-ring-${a.id}`}
            cx={a.x}
            cy={a.y}
            r={14}
            fill="rgba(22,163,74,0.18)"
            stroke="#16A34A"
            strokeWidth={2}
          />
        )}

        {/* Blue Hover / Selection Halo or Purple Delocalized-Arc Pick Ring */}
        {!isSnapTarget && (isHover || isSelected || isArcPick) && (
          <circle
            cx={a.x}
            cy={a.y}
            r={12}
            fill={
              isArcPick
                ? 'rgba(124,58,237,0.18)'
                : isSelected
                ? 'rgba(37,99,235,0.18)'
                : 'rgba(37,99,235,0.14)'
            }
            stroke={isArcPick ? '#7C3AED' : '#2563EB'}
            strokeWidth={isHover ? 1.6 : 1.4}
          />
        )}

        {/* Prominent Red Circle + Dashed Warning Box for Invalid Valence / Overlapping Atoms */}
        {valErr && (
          <g>
            <circle
              data-testid={`valence-err-circle-${a.id}`}
              cx={a.x}
              cy={a.y}
              r={14}
              fill="rgba(220,38,38,0.14)"
              stroke="#DC2626"
              strokeWidth={1.8}
            >
              <title>{valErr}</title>
            </circle>
            <rect
              data-testid={`valence-err-${a.id}`}
              x={a.x - 13}
              y={a.y - 11}
              width={26}
              height={22}
              fill="none"
              stroke="#DC2626"
              strokeWidth={1.1}
              strokeDasharray="3 2"
            >
              <title>{valErr}</title>
            </rect>
          </g>
        )}

        {/* Enlarged 13px invisible hit disk for effortless skeletal carbon targeting */}
        <circle cx={a.x} cy={a.y} r={13} fill="transparent" />

        {showLabel && (
          <>
            <rect
              x={a.x - Math.max(7, fullText.length * 4)}
              y={a.y - 8}
              width={Math.max(14, fullText.length * 8)}
              height={16}
              fill={theme.bg}
              fillOpacity={0.92}
            />
            <text
              x={a.x}
              y={a.y + 4.5}
              textAnchor="middle"
              fontFamily={theme.fontFamily}
              fontSize={theme.fontSize}
              fontWeight="600"
              fill={valErr ? '#DC2626' : color}
            >
              {fullText}
            </text>
          </>
        )}

        {/* Purple Numbered Badge (1 / 2) for Delocalized Arc Atom Picking */}
        {isArcPick && (
          <g data-testid={`chem-arc-badge-${arcDraftIdx + 1}`} className="pointer-events-none">
            <circle cx={a.x + 11} cy={a.y - 11} r={6.5} fill="#7C3AED" stroke="#FFFFFF" strokeWidth={1.2} />
            <text
              x={a.x + 11}
              y={a.y - 8}
              textAnchor="middle"
              fontFamily="ui-monospace, monospace"
              fontSize="8.5"
              fontWeight="700"
              fill="#FFFFFF"
            >
              {arcDraftIdx + 1}
            </text>
          </g>
        )}

        {/* Radical / Lone Pair Dots */}
        {(a.radical ?? 0) === 1 && <circle cx={a.x} cy={a.y - 12} r={2} fill={color} />}
        {(a.radical ?? 0) === 2 && (
          <>
            <circle cx={a.x - 2.6} cy={a.y - 12} r={1.8} fill={color} />
            <circle cx={a.x + 2.6} cy={a.y - 12} r={1.8} fill={color} />
          </>
        )}
      </g>
    );
  };

  const handleSelectPaletteTool = useCallback((tool: PaletteToolId) => {
    setActiveTool(tool);
  }, []);

  const handleSelectPeriodicElement = useCallback((sym: string) => {
    setActiveElement(sym);
    setActiveTool('element');
  }, []);

  const handleClosePeriodicTable = useCallback(() => {
    setPeriodicTableOpen(false);
  }, []);

  return (
    <div
      data-testid="chemdraw-pro-studio"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="flex flex-col border border-slate-200 bg-white text-slate-900 outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
    >
      {/* 1. Compact Single-Row Top Action Bar (Progressive Disclosure: Organic 2D controls hidden in Crystal/CIF mode) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        {viewMode === 'crystal' ? (
          <div
            data-testid="chem-crystal-toolbar-context"
            className="flex min-w-0 items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
          >
            <span className="whitespace-nowrap">{t('v19.crystalToolbarBadge')}</span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="truncate font-mono text-[11px] text-blue-700 dark:text-cyan-300">
              {crystal.formula} ({crystal.spaceGroup})
            </span>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                data-testid="chem-undo-btn"
                disabled={history.past.length === 0}
                onClick={handleUndo}
                title="Ctrl+Z"
                className="border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                ↶ {t('subtools.chem.undo')}
              </button>
              <button
                type="button"
                data-testid="chem-redo-btn"
                disabled={history.future.length === 0}
                onClick={handleRedo}
                title="Ctrl+Y"
                className="border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                ↷ {t('subtools.chem.redo')}
              </button>
              <button
                type="button"
                data-testid="chem-cleanup-btn"
                onClick={handleCleanUp}
                className="border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {t('subtools.chem.cleanUp')}
              </button>
              <button
                type="button"
                data-testid="chem-clear-btn"
                onClick={handleClear}
                className="border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {t('subtools.chem.clear')}
              </button>

              <select
                aria-label={t('subtools.chem.styleLabel')}
                data-testid="chem-style-select"
                value={doc.style}
                onChange={(e) => handleStyleChange(e.target.value as ChemStylePreset)}
                className="border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="acs-1996">ACS 1996</option>
                <option value="rsc">RSC</option>
                <option value="dark-beamline">Dark Beamline</option>
              </select>

              <input
                ref={structFileInputRef}
                type="file"
                accept=".mol,.sdf,.lfchem,.json,.smi,.smiles"
                data-testid="chem-import-struct-input"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportStructureFile(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                data-testid="chem-import-struct-btn"
                onClick={() => structFileInputRef.current?.click()}
                className="border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                📂 {t('subtools.chem.v191.importStructBtn')}
              </button>
            </div>

            {/* SMILES / Name Quick Parser + Preset Selector + Replace/Append Toggle */}
            <div
              data-testid="chem-organic-toolbar"
              className="order-last flex w-full items-center gap-1.5 border-t border-slate-200/80 pt-1.5 dark:border-slate-800 @[1280px]:order-none @[1280px]:w-auto @[1280px]:flex-1 @[1280px]:border-t-0 @[1280px]:pt-0"
            >
              <input
                type="text"
                data-testid="chem-smiles-input"
                value={smilesInput}
                onChange={(e) => setSmilesInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleParseSmilesOrName();
                }}
                placeholder={t('subtools.chem.smilesPlaceholder')}
                className="min-w-[140px] flex-1 border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                data-testid="chem-smiles-parse-btn"
                onClick={() => handleParseSmilesOrName()}
                className="bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                {t('subtools.chem.drawBtn')}
              </button>
              <select
                aria-label={t('subtools.chem.presetsLabel')}
                data-testid="chem-preset-select"
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    setSmilesInput(NAMED_STRUCTURE_PRESETS[e.target.value]?.smiles ?? e.target.value);
                    handleParseSmilesOrName(e.target.value);
                  }
                }}
                className="max-w-[180px] truncate border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="">{t('subtools.chem.presetsLabel')}…</option>
                <option value="imidazole">{t('subtools.chem.v15.presetImidazole')}</option>
                <option value="carboxylate">{t('subtools.chem.v15.presetCarboxylate')}</option>
                <option value="aspirin">Aspirin</option>
                <option value="caffeine">Caffeine</option>
                <option value="btc">Trimesic Acid (BTC)</option>
                <option value="urea">Urea</option>
                <option value="naphthalene">Naphthalene</option>
                <option value="benzene">Benzene</option>
                <option value="ibuprofen">Ibuprofen</option>
                <option value="alcl3">AlCl₃</option>
              </select>

              {/* Quick Replace vs Append (Auto-Tint) Mode Toggle synced with Global Preferences */}
              <div
                role="group"
                title={t('subtools.chem.v15.modeTooltip')}
                aria-label={t('subtools.chem.v15.modeTooltip')}
                className="flex items-center border border-slate-300 bg-white shrink-0 dark:border-slate-700 dark:bg-slate-950"
              >
                <button
                  type="button"
                  data-testid="chem-template-mode-replace"
                  aria-pressed={prefs.chemdraw.templateClickMode === 'replace'}
                  onClick={() => updatePreferences({ chemdraw: { templateClickMode: 'replace' } })}
                  className={`px-2 py-1 text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                    prefs.chemdraw.templateClickMode === 'replace'
                      ? 'bg-slate-900 text-white dark:bg-cyan-600'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {t('subtools.chem.v15.modeReplace')}
                </button>
                <button
                  type="button"
                  data-testid="chem-template-mode-append"
                  aria-pressed={prefs.chemdraw.templateClickMode === 'append'}
                  onClick={() => updatePreferences({ chemdraw: { templateClickMode: 'append' } })}
                  className={`border-l border-slate-300 px-2 py-1 text-[10.5px] font-medium whitespace-nowrap transition-colors dark:border-slate-700 ${
                    prefs.chemdraw.templateClickMode === 'append'
                      ? 'bg-blue-600 text-white dark:bg-cyan-600'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {t('subtools.chem.v15.modeAppend')}
                </button>
              </div>
            </div>
          </>
        )}

        {/* Export Menu + Save + Publish Asset + 2D / 2D+3D Mode Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="chem-save-workspace-btn"
            onClick={() => setSaveModalOpen(true)}
            className="border border-emerald-600 bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 whitespace-nowrap dark:border-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            💾 {t('fileManager.saveBtn')}
          </button>
          <button
            type="button"
            data-testid="chem-publish-asset-btn"
            onClick={handlePublishChemAsset}
            className="border border-indigo-500 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200"
          >
            {t('assetBus.publishBtn')}
          </button>
          <div className="relative">
            <button
              type="button"
              data-testid="chem-export-menu-btn"
              onClick={() => setExportOpen((o) => !o)}
              className="border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t('subtools.chem.exportMenu')}
            </button>
            {exportOpen && (
              <div
                data-testid="chem-export-dropdown"
                className="absolute right-0 top-full z-30 mt-1 w-40 border border-slate-200 bg-white py-1 shadow-md dark:border-slate-700 dark:bg-slate-900"
              >
                <button
                  type="button"
                  data-testid="chem-export-cdxml"
                  onClick={() => handleExport('cdxml')}
                  className="block w-full px-3 py-1 text-left font-mono text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Chemical XML (.cdxml)
                </button>
                <button
                  type="button"
                  data-testid="chem-export-mol"
                  onClick={() => handleExport('mol')}
                  className="block w-full px-3 py-1 text-left font-mono text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  MDL V2000 (.mol)
                </button>
                <button
                  type="button"
                  data-testid="chem-export-svg"
                  onClick={() => handleExport('svg')}
                  className="block w-full px-3 py-1 text-left font-mono text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Vector SVG (.svg)
                </button>
                <button
                  type="button"
                  data-testid="chem-export-png"
                  onClick={() => handleExport('png')}
                  className="block w-full px-3 py-1 text-left font-mono text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Image PNG (.png)
                </button>
                <button
                  type="button"
                  data-testid="chem-export-smiles"
                  onClick={() => handleExport('smiles')}
                  className="block w-full border-t border-slate-100 px-3 py-1 text-left font-mono text-[11px] hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                >
                  {t('subtools.chem.copySmiles')}
                </button>
              </div>
            )}
          </div>

          <div
            role="group"
            aria-label="2D / 3D Mode"
            className="flex items-center border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950"
          >
            <button
              type="button"
              data-testid="chem-mode-2d"
              onClick={() => setViewMode('2d')}
              className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                viewMode === '2d'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t('subtools.chem.mode2dOnly')}
            </button>
            <button
              type="button"
              data-testid="chem-mode-2d-3d"
              onClick={() => setViewMode('2d-3d')}
              className={`border-l border-slate-300 px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors dark:border-slate-700 ${
                viewMode === '2d-3d'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t('subtools.chem.mode2d3d')}
            </button>
            <button
              type="button"
              data-testid="chem-mode-crystal"
              onClick={() => setViewMode('crystal')}
              className={`border-l border-slate-300 px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors dark:border-slate-700 ${
                viewMode === 'crystal'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t('subtools.chem.v18.modeCrystal')}
            </button>
          </div>
        </div>
      </div>

      {/* 2. Main Stage: Either Inorganic Crystal / CIF Studio OR 2D SVG Canvas + 3D MolView */}
      {viewMode === 'crystal' ? (
        <div
          data-testid="chem-crystal-stage"
          className={`flex w-full flex-col overflow-hidden bg-slate-50 transition-[height] duration-150 dark:bg-slate-950 ${
            workbenchExpanded ? 'h-[392px] min-h-[360px]' : 'h-[580px] min-h-[520px]'
          }`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file && file.name.toLowerCase().endsWith('.cif')) {
              void handleImportCifFile(file);
            }
          }}
        >
          {/* Crystal Action Sub-Bar: CIF Import/Export + COD/MP Live Lookup + Reference Crystals */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={cifFileInputRef}
                type="file"
                accept=".cif,.CIF"
                data-testid="chem-cif-file-input"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportCifFile(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                data-testid="chem-cif-import-btn"
                onClick={() => cifFileInputRef.current?.click()}
                className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                📂 {t('subtools.chem.v18.importCifBtn')}
              </button>
              <button
                type="button"
                data-testid="chem-cif-export-btn"
                onClick={() =>
                  downloadTextFile(
                    `${crystal.formula.replace(/[^A-Za-z0-9_-]/g, '_')}.cif`,
                    exportCrystalToCif(crystal),
                    'chemical/x-cif;charset=utf-8'
                  )
                }
                className="whitespace-nowrap shrink-0 border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                ⬇ {t('subtools.chem.v18.exportCifBtn')}
              </button>

              <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="whitespace-nowrap">{t('subtools.chem.v18.presetLabel')}:</span>
                <select
                  data-testid="chem-crystal-preset-select"
                  value={crystalPresetId}
                  onChange={(e) => handleSelectCrystalPreset(e.target.value)}
                  className="border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {BUILTIN_CRYSTAL_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* COD / Materials Project Live Lookup */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                data-testid="chem-crystal-lookup-input"
                value={crystalLookupQuery}
                onChange={(e) => setCrystalLookupQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCrystalDbLookup();
                }}
                placeholder={t('subtools.chem.v18.lookupPlaceholder')}
                className="w-60 border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                data-testid="chem-crystal-lookup-btn"
                disabled={crystalLookupLoading}
                onClick={() => void handleCrystalDbLookup()}
                className="whitespace-nowrap shrink-0 border border-blue-600 bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-60 dark:border-cyan-500 dark:bg-cyan-600"
              >
                {crystalLookupLoading
                  ? t('subtools.chem.v18.lookupLoading')
                  : t('subtools.chem.v18.lookupBtn')}
              </button>
            </div>
          </div>

          {/* 3D Crystal Viewport + Right Crystallography Metrics Sidebar */}
          <div className="flex flex-1 min-h-0 overflow-hidden">
            <div className="flex-1 min-w-0">
              <CrystalViewport3D
                crystal={crystal}
                supercell={crystalSupercell}
                onChangeSupercell={setCrystalSupercell}
                renderStyle={crystalRenderStyle}
                onChangeRenderStyle={setCrystalRenderStyle}
                isDark={doc.style === 'dark-beamline'}
                onGeometryComputed={setCrystalGeometry}
              />
            </div>
            <CrystalMetricsSidebar
              crystal={crystal}
              geometry={crystalGeometry}
              sourceTier={crystalSourceTier}
              sourceLabel={crystalSourceLabel}
            />
          </div>
        </div>
      ) : (
      <div
        data-testid="chem-2d-stage"
        className={`flex w-full overflow-hidden transition-[height] duration-150 ${
          workbenchExpanded ? 'h-[392px] min-h-[360px]' : 'h-[580px] min-h-[520px]'
        }`}
      >
        {/* Left 2-Column Grouped Tool Palette (React.memo) */}
        <ChemToolPalette activeTool={activeTool} onSelectTool={handleSelectPaletteTool} />

        {/* Center High-Precision Interactive SVG Canvas + Docked Periodic Element Strip */}
        <div
          className={`relative flex flex-1 min-w-0 flex-col overflow-hidden ${
            doc.style === 'dark-beamline' ? 'bg-[#0B1120]' : 'bg-white'
          }`}
        >
          {/* Customizable Single-Row Periodic Element Strip + 118-Element Table Trigger */}
          <div
            data-testid="chemdraw-element-strip"
            className="flex shrink-0 items-center gap-1 border-b border-slate-200 bg-slate-50/90 px-2 py-1 dark:border-slate-800 dark:bg-slate-900/90"
          >
            <select
              aria-label={t('subtools.chem.pt.quickBarPresets')}
              data-testid="chem-element-preset-select"
              value={quickElementPreset}
              onChange={(e) => {
                const v = e.target.value as QuickElementPresetId;
                if (v === 'custom') {
                  setPeriodicTableOpen(true);
                } else {
                  handleApplyElementPreset(v);
                }
              }}
              className="h-5 shrink-0 border border-slate-300 bg-white px-1 font-mono text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="default">{t('subtools.chem.pt.preset_default')}</option>
              <option value="organic">{t('subtools.chem.pt.preset_organic')}</option>
              <option value="battery">{t('subtools.chem.pt.preset_battery')}</option>
              <option value="catalysis">{t('subtools.chem.pt.preset_catalysis')}</option>
              <option value="semiconductor">{t('subtools.chem.pt.preset_semiconductor')}</option>
              <option value="biochem">{t('subtools.chem.pt.preset_biochem')}</option>
              <option value="custom">{t('subtools.chem.pt.preset_custom')}</option>
            </select>

            <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
              {quickElements.map((sym) => {
                const isActive = activeTool === 'element' && activeElement === sym;
                return (
                  <button
                    key={sym}
                    type="button"
                    data-testid={`chem-el-${sym}`}
                    title={`${sym} (${getElementData(sym).name})`}
                    onClick={() => {
                      setActiveElement(sym);
                      setActiveTool('element');
                    }}
                    className={`flex h-5 min-w-[24px] shrink-0 items-center justify-center border px-1 font-mono text-[10px] font-bold transition-colors ${
                      isActive
                        ? 'border-blue-600 bg-blue-600 text-white dark:border-cyan-500 dark:bg-cyan-600'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    {sym}
                  </button>
                );
              })}

              {/* Show currently selected non-pinned element from the 118-element table */}
              {activeTool === 'element' && !quickElements.includes(activeElement) && (
                <button
                  type="button"
                  data-testid={`chem-el-${activeElement}`}
                  title={`${activeElement} (${getElementData(activeElement).name})`}
                  onClick={() => setPeriodicTableOpen(true)}
                  className="flex h-5 min-w-[26px] shrink-0 items-center justify-center border border-blue-600 bg-blue-600 px-1 font-mono text-[10px] font-bold text-white dark:border-cyan-500 dark:bg-cyan-600"
                >
                  {activeElement}
                </button>
              )}
            </div>

            <select
              aria-label={t('subtools.chem.v191.fgDropdownLabel')}
              data-testid="chem-fg-select"
              value=""
              onChange={(e) => {
                if (e.target.value) handleSelectFunctionalGroup(e.target.value);
              }}
              className="h-5 shrink-0 border border-slate-300 bg-white px-1 font-mono text-[10px] font-semibold text-slate-700 hover:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="">{t('subtools.chem.v191.fgDropdownLabel')} ▾</option>
              {FUNCTIONAL_GROUP_PRESETS.map((fg) => (
                <option key={fg.label} value={fg.displayLabel}>
                  {fg.displayLabel}
                </option>
              ))}
            </select>

            <button
              type="button"
              data-testid="chem-open-periodic-table-btn"
              onClick={() => setPeriodicTableOpen(true)}
              title={t('subtools.chem.pt.openTooltip')}
              className="flex h-5 shrink-0 items-center gap-1 border border-slate-300 bg-white px-1.5 font-mono text-[10px] font-semibold text-slate-800 hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-cyan-500 dark:hover:text-cyan-300"
            >
              <span>{t('subtools.chem.pt.openBtn')}</span>
            </button>
          </div>

          <div className="relative flex-1 min-h-0 overflow-hidden">
          <ChemViewportErrorBoundary
            testId="chem-2d-error-boundary"
            title={t('subtools.chem.v15.viewportErrorTitle')}
            recoverLabel={t('subtools.chem.v15.viewportErrorRecover')}
            onRecover={handleRecoverSafeDoc}
          >
          {/* Inline Atom/Text Label Editor Bar (no window.prompt) */}
          {editingLabelTarget && (
            <div className="absolute left-2 top-2 z-20 flex items-center gap-1.5 border border-blue-500 bg-white px-2 py-1 shadow-sm dark:bg-slate-900">
              <input
                type="text"
                autoFocus
                value={editingLabelTarget.draft}
                onChange={(e) =>
                  setEditingLabelTarget((cur) => (cur ? { ...cur, draft: e.target.value } : null))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyInlineLabel();
                  if (e.key === 'Escape') setEditingLabelTarget(null);
                }}
                placeholder={t('subtools.chem.labelPromptPlaceholder')}
                className="w-44 border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={applyInlineLabel}
                className="bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white"
              >
                {t('subtools.chem.applyLabel')}
              </button>
              <button
                type="button"
                onClick={() => setEditingLabelTarget(null)}
                className="border border-slate-300 px-1.5 py-0.5 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                ×
              </button>
            </div>
          )}

          {/* Top-Left Live Delocalized Arc Progress Banner */}
          {activeTool === 'delocalized' && !editingLabelTarget && (
            <div
              data-testid="chem-arc-progress-banner"
              className="absolute left-2 top-2 z-20 flex items-center gap-2 border border-violet-300 bg-violet-50/95 px-2 py-1 font-mono text-[10.5px] text-violet-900 shadow-xs dark:border-violet-700 dark:bg-violet-950/90 dark:text-violet-200"
            >
              <span>{t('subtools.chem.v15.arcToolHint', { count: arcDraftAtomIds.length })}</span>
              {arcDraftAtomIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setArcDraftAtomIds([])}
                  className="border border-violet-300 bg-white px-1.5 py-0.2 text-[10px] font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-700 dark:bg-violet-900 dark:text-violet-200"
                >
                  {t('subtools.chem.v15.arcProgressClear')}
                </button>
              )}
            </div>
          )}

          {/* Floating Selection Transform Bar (Flip H / Flip V / Rotate 30° / Duplicate / Delete) */}
          {selectedAtomIds.size > 0 && !editingLabelTarget && (
            <div
              data-testid="chem-selection-bar"
              className="absolute left-2 top-2 z-20 flex flex-wrap items-center gap-1 border border-blue-500/70 bg-white/95 px-1.5 py-1 text-[10.5px] shadow-sm dark:border-cyan-600/80 dark:bg-slate-900/95"
            >
              <span className="px-1 font-mono font-semibold text-blue-700 tabular-nums dark:text-cyan-300">
                {t('subtools.chem.v191.selCount', { count: selectedAtomIds.size })}
              </span>
              <button
                type="button"
                data-testid="chem-sel-flip-h"
                onClick={() => handleSelectionTransform({ kind: 'flipH' })}
                className="border border-slate-300 bg-white px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                ⇄ {t('subtools.chem.v191.selFlipH')}
              </button>
              <button
                type="button"
                data-testid="chem-sel-flip-v"
                onClick={() => handleSelectionTransform({ kind: 'flipV' })}
                className="border border-slate-300 bg-white px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                ⇅ {t('subtools.chem.v191.selFlipV')}
              </button>
              <button
                type="button"
                data-testid="chem-sel-rotate-30"
                onClick={() => handleSelectionTransform({ kind: 'rotateDeg', deg: 30 })}
                className="border border-slate-300 bg-white px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                ↻ {t('subtools.chem.v191.selRotate30')}
              </button>
              <button
                type="button"
                data-testid="chem-sel-duplicate"
                onClick={() => handleSelectionTransform({ kind: 'duplicateOffset', dx: 44, dy: 28 })}
                className="border border-slate-300 bg-white px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                ⧉ {t('subtools.chem.v191.selDuplicate')}
              </button>
              <button
                type="button"
                data-testid="chem-sel-delete"
                onClick={handleDeleteSelectedAtoms}
                className="border border-rose-300 bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700 hover:bg-rose-100 whitespace-nowrap dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
              >
                ✕ {t('subtools.chem.v191.selDelete')}
              </button>
            </div>
          )}

          {statusNotice && (
            <div
              role="status"
              className="pointer-events-none absolute right-2 top-2 z-20 border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/90 dark:text-emerald-300"
            >
              {statusNotice}
            </div>
          )}

          <svg
            ref={svgRef}
            id="labflow-chem-sketch-svg"
            data-testid="chem-sketch-svg"
            viewBox={`${viewport.panX.toFixed(2)} ${viewport.panY.toFixed(2)} ${(CANVAS_W / viewport.zoom).toFixed(2)} ${(CANVAS_H / viewport.zoom).toFixed(2)}`}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerLeave={() => {
              // Never abort an active drag on edge exit (window pointerup finishes it cleanly)
              if (!isInteractingRef.current) {
                setHoverSvgPt(null);
              }
            }}
            className={`h-full w-full select-none touch-none ${
              isSpacePanning ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
            }`}
          >
            <defs>
              <pattern id="chemProGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                <circle
                  cx="1"
                  cy="1"
                  r="0.7"
                  fill={doc.style === 'dark-beamline' ? 'rgba(148,163,184,0.18)' : 'rgba(148,163,184,0.26)'}
                />
              </pattern>
            </defs>
            <rect x={-1600} y={-1200} width={3840} height={2790} fill="url(#chemProGrid)" />

            {/* Reaction / Equilibrium / Retro Arrows */}
            {doc.arrows.map((ar) => {
              const dx = ar.x2 - ar.x1;
              const dy = ar.y2 - ar.y1;
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len;
              const uy = dy / len;
              const nx = -uy;
              const ny = ux;
              return (
                <g
                  key={ar.id}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeTool === 'eraser') {
                      commitDoc({ ...doc, arrows: doc.arrows.filter((x) => x.id !== ar.id) });
                    }
                  }}
                  className="cursor-pointer"
                >
                  {ar.kind === 'equilibrium' ? (
                    <>
                      <line x1={ar.x1 + nx * 2.5} y1={ar.y1 + ny * 2.5} x2={ar.x2 + nx * 2.5} y2={ar.y2 + ny * 2.5} stroke={theme.stroke} strokeWidth={1.5} />
                      <path
                        d={`M ${ar.x2 + nx * 2.5} ${ar.y2 + ny * 2.5} L ${ar.x2 - ux * 7 + nx * 6} ${ar.y2 - uy * 7 + ny * 6}`}
                        stroke={theme.stroke}
                        strokeWidth={1.5}
                      />
                      <line x1={ar.x1 - nx * 2.5} y1={ar.y1 - ny * 2.5} x2={ar.x2 - nx * 2.5} y2={ar.y2 - ny * 2.5} stroke={theme.stroke} strokeWidth={1.5} />
                      <path
                        d={`M ${ar.x1 - nx * 2.5} ${ar.y1 - ny * 2.5} L ${ar.x1 + ux * 7 - nx * 6} ${ar.y1 + uy * 7 - ny * 6}`}
                        stroke={theme.stroke}
                        strokeWidth={1.5}
                      />
                    </>
                  ) : ar.kind === 'retro' ? (
                    <>
                      <line x1={ar.x1 + nx * 2.5} y1={ar.y1 + ny * 2.5} x2={ar.x2 - ux * 5 + nx * 2.5} y2={ar.y2 - uy * 5 + ny * 2.5} stroke={theme.stroke} strokeWidth={1.5} />
                      <line x1={ar.x1 - nx * 2.5} y1={ar.y1 - ny * 2.5} x2={ar.x2 - ux * 5 - nx * 2.5} y2={ar.y2 - uy * 5 - ny * 2.5} stroke={theme.stroke} strokeWidth={1.5} />
                      <path
                        d={`M ${ar.x2 - ux * 8 + nx * 6} ${ar.y2 - uy * 8 + ny * 6} L ${ar.x2} ${ar.y2} L ${ar.x2 - ux * 8 - nx * 6} ${ar.y2 - uy * 8 - ny * 6}`}
                        fill="none"
                        stroke={theme.stroke}
                        strokeWidth={1.5}
                      />
                    </>
                  ) : (
                    <>
                      <line x1={ar.x1} y1={ar.y1} x2={ar.x2} y2={ar.y2} stroke={theme.stroke} strokeWidth={1.6} />
                      <polygon
                        points={`${ar.x2},${ar.y2} ${ar.x2 - ux * 8 + nx * 4},${ar.y2 - uy * 8 + ny * 4} ${ar.x2 - ux * 8 - nx * 4},${ar.y2 - uy * 8 - ny * 4}`}
                        fill={theme.stroke}
                      />
                    </>
                  )}
                </g>
              );
            })}

            {/* Polymer / Coordination Brackets */}
            {doc.brackets.map((br) => (
              <g
                key={br.id}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (activeTool === 'eraser') {
                    commitDoc({ ...doc, brackets: doc.brackets.filter((x) => x.id !== br.id) });
                  }
                }}
                className="cursor-pointer"
              >
                <path
                  d={`M ${br.x + 8} ${br.y} H ${br.x} V ${br.y + br.height} H ${br.x + 8}`}
                  fill="none"
                  stroke={theme.stroke}
                  strokeWidth={1.6}
                />
                <path
                  d={`M ${br.x + br.width - 8} ${br.y} H ${br.x + br.width} V ${br.y + br.height} H ${br.x + br.width - 8}`}
                  fill="none"
                  stroke={theme.stroke}
                  strokeWidth={1.6}
                />
                <text
                  x={br.x + br.width + 6}
                  y={br.y + br.height + 3}
                  fontFamily={theme.fontFamily}
                  fontSize="12"
                  fontStyle="italic"
                  fill={theme.stroke}
                >
                  {br.repeatLabel}
                </text>
              </g>
            ))}

            {/* Free Text Annotations */}
            {doc.labels.map((lbl) => (
              <text
                key={lbl.id}
                x={lbl.x}
                y={lbl.y}
                fontFamily={theme.fontFamily}
                fontSize={theme.fontSize}
                fontWeight="600"
                fill={theme.stroke}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (activeTool === 'eraser') {
                    commitDoc({ ...doc, labels: doc.labels.filter((x) => x.id !== lbl.id) });
                  }
                }}
                className="cursor-pointer"
              >
                {lbl.text}
              </text>
            ))}

            {/* Bonds */}
            {doc.bonds.map(renderBondSvg)}

            {/* Conjugated Partial-Arc Delocalized Overlays (Imidazole N–C–N, Carboxylate O–C–O⁻, Allyl, etc.) */}
            {(doc.delocalizedArcs ?? []).map((arc) => {
              const d = computeDelocalizedArcSvgPath(doc, arc);
              if (!d) return null;
              const arcStyle =
                arc.style ?? (prefs.chemdraw.delocalizedArcStyle === 'solid' ? 'solid-arc' : 'dashed-arc');
              const arcStroke = arc.color || theme.stroke;
              return (
                <g
                  key={arc.id}
                  data-delocalized-arc={arc.id}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeTool === 'eraser') {
                      commitDoc({
                        ...doc,
                        delocalizedArcs: (doc.delocalizedArcs ?? []).filter((x) => x.id !== arc.id),
                      });
                      showTempNotice(t('subtools.chem.v15.arcRemovedNotice'));
                    }
                  }}
                  className="cursor-pointer"
                >
                  <path d={d} fill="none" stroke="transparent" strokeWidth={10} />
                  <path
                    d={d}
                    fill="none"
                    stroke={arcStroke}
                    strokeWidth={Math.max(1.3, theme.bondWidth * 0.9)}
                    strokeDasharray={arcStyle === 'dashed-arc' ? '3.5 2.5' : undefined}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}

            {/* Translucent Dashed Ghost Ring Preview on Hover (WYSIWYG before click) */}
            {ghostRingPreview && (
              <g data-testid="chem-ghost-ring" className="pointer-events-none">
                {ghostRingPreview.anchorLink && (
                  <line
                    x1={ghostRingPreview.anchorLink.x1}
                    y1={ghostRingPreview.anchorLink.y1}
                    x2={ghostRingPreview.anchorLink.x2}
                    y2={ghostRingPreview.anchorLink.y2}
                    stroke="#3B82F6"
                    strokeWidth={1.8}
                    strokeDasharray="4 2.5"
                    strokeOpacity={0.85}
                  />
                )}
                {ghostRingPreview.points.length >= 3 && (
                  <polygon
                    points={ghostRingPreview.points
                      .slice(0, Math.min(8, ghostRingPreview.points.length))
                      .map((p) => `${p.x},${p.y}`)
                      .join(' ')}
                    fill="rgba(59,130,246,0.08)"
                    stroke="none"
                  />
                )}
                {ghostRingPreview.edges.map((edge, idx) => (
                  <line
                    key={idx}
                    x1={edge.x1}
                    y1={edge.y1}
                    x2={edge.x2}
                    y2={edge.y2}
                    stroke="#3B82F6"
                    strokeWidth={edge.type === 'double' ? 2.2 : 1.5}
                    strokeDasharray="4 2.5"
                    strokeOpacity={0.82}
                    strokeLinecap="round"
                  />
                ))}
              </g>
            )}

            {/* Atoms */}
            {doc.atoms.map(renderAtomSvg)}

            {/* Live Bond Drag Preview with Angle & Snap Feedback */}
            {bondDragPreview && Math.hypot(bondDragPreview.x2 - bondDragPreview.x1, bondDragPreview.y2 - bondDragPreview.y1) > 6 && (
              <g data-testid="chem-bond-drag-preview" className="pointer-events-none">
                <line
                  x1={bondDragPreview.x1}
                  y1={bondDragPreview.y1}
                  x2={bondDragPreview.x2}
                  y2={bondDragPreview.y2}
                  stroke={bondDragPreview.snapAtomId ? '#16A34A' : '#2563EB'}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                />
                <circle
                  cx={bondDragPreview.x2}
                  cy={bondDragPreview.y2}
                  r={bondDragPreview.snapAtomId ? 5 : 4}
                  fill={bondDragPreview.snapAtomId ? '#16A34A' : '#2563EB'}
                  fillOpacity={0.4}
                />
                <text
                  x={bondDragPreview.x2 + 8}
                  y={bondDragPreview.y2 - 8}
                  fontFamily="ui-monospace, monospace"
                  fontSize="9.5"
                  fontWeight="600"
                  fill={bondDragPreview.snapAtomId ? '#15803D' : '#1D4ED8'}
                >
                  {bondDragPreview.angleDeg}°
                </text>
              </g>
            )}

            {/* Live Shape Drag Preview */}
            {shapeDragPreview && (
              <rect
                x={Math.min(shapeDragPreview.x1, shapeDragPreview.x2)}
                y={Math.min(shapeDragPreview.y1, shapeDragPreview.y2)}
                width={Math.max(2, Math.abs(shapeDragPreview.x2 - shapeDragPreview.x1))}
                height={Math.max(2, Math.abs(shapeDragPreview.y2 - shapeDragPreview.y1))}
                fill="rgba(37,99,235,0.08)"
                stroke="#2563EB"
                strokeWidth={1.2}
                strokeDasharray="4 2"
              />
            )}

            {/* Marquee Selection Box */}
            {marqueeBox && (
              <rect
                x={Math.min(marqueeBox.x1, marqueeBox.x2)}
                y={Math.min(marqueeBox.y1, marqueeBox.y2)}
                width={Math.abs(marqueeBox.x2 - marqueeBox.x1)}
                height={Math.abs(marqueeBox.y2 - marqueeBox.y1)}
                fill="rgba(37,99,235,0.10)"
                stroke="#2563EB"
                strokeWidth={1}
                strokeDasharray="3 2"
              />
            )}
          </svg>

          {/* Quiet Bottom Corner Shortcut Telemetry + Compact Zoom / Fit View Controls */}
          <div className="pointer-events-none absolute bottom-1.5 left-2 right-2 flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
            <span className="truncate">
              {activeTool === 'delocalized'
                ? t('subtools.chem.v15.arcToolHint', { count: arcDraftAtomIds.length })
                : t('subtools.chem.v191.canvasPanHint')}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <span data-testid="chem-canvas-stats" className="shrink-0 tabular-nums">
                {doc.atoms.length} atoms · {doc.bonds.length} bonds
                {(doc.delocalizedArcs?.length ?? 0) > 0 ? ` · ${doc.delocalizedArcs!.length} arc` : ''}
                {bondDragPreview ? ` · ${bondDragPreview.angleDeg}°` : ''}
              </span>
              <div
                data-testid="chem-zoom-controls"
                className="pointer-events-auto flex items-center border border-slate-300 bg-white/95 text-slate-700 shadow-xs dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200"
              >
                <button
                  type="button"
                  data-testid="chem-zoom-out-btn"
                  title={t('subtools.chem.v191.zoomOutTooltip')}
                  onClick={() => handleZoomTo(viewport.zoom - 0.2)}
                  className="px-1.5 py-0.5 font-mono text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  −
                </button>
                <span
                  data-testid="chem-zoom-readout"
                  className="border-x border-slate-200 px-1.5 py-0.5 font-mono text-[10px] tabular-nums dark:border-slate-700"
                >
                  {Math.round(viewport.zoom * 100)}%
                </span>
                <button
                  type="button"
                  data-testid="chem-zoom-in-btn"
                  title={t('subtools.chem.v191.zoomInTooltip')}
                  onClick={() => handleZoomTo(viewport.zoom + 0.2)}
                  className="px-1.5 py-0.5 font-mono text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  +
                </button>
                <button
                  type="button"
                  data-testid="chem-fit-view-btn"
                  title={t('subtools.chem.v191.fitViewTooltip')}
                  onClick={() => handleFitView()}
                  className="border-l border-slate-200 px-1.5 py-0.5 font-sans text-[10px] font-medium hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  {t('subtools.chem.v191.fitViewBtn')}
                </button>
              </div>
            </div>
          </div>
          </ChemViewportErrorBoundary>
          </div>
        </div>

        {/* Right Standalone 3D Molecular Conformer Viewport (React.memo, isolated from 2D drag/zoom/pan) */}
        {viewMode === '2d-3d' && (
          <ChemViewportErrorBoundary
            testId="chem-3d-error-boundary"
            title={t('subtools.chem.v15.viewportErrorTitle')}
            recoverLabel={t('subtools.chem.v15.viewportErrorRecover')}
            onRecover={handleRecoverSafeDoc}
          >
            <ChemMol3DViewport doc={settledDoc} />
          </ChemViewportErrorBoundary>
        )}
      </div>
      )}

      {/* 3 & 4. Standalone Context-Aware Bottom Scientific Analysis Deck (React.memo) */}
      <ChemAnalysisDeck
        viewMode={viewMode}
        isDarkStyle={theme.dark}
        workbenchExpanded={workbenchExpanded}
        onToggleExpanded={() => setWorkbenchExpanded((v) => !v)}
        workbenchTab={workbenchTab}
        onSelectTab={(tab) => {
          setWorkbenchTab(tab);
          if (!workbenchExpanded) setWorkbenchExpanded(true);
        }}
        analysis={analysis}
        validation={validation}
        activeProps={activeProps}
        propsLoading={propsLoading}
        lookupQuery={lookupQuery}
        onChangeLookupQuery={setLookupQuery}
        lookupLoading={lookupLoading}
        lookupGhsOverride={lookupGhsOverride}
        onSciDataLookup={handleSciDataLookup}
        onRequeryDb={() => setIntelNonce((n) => n + 1)}
        activeSpectra={activeSpectra}
        activeSpectrumKind={activeSpectrumKind}
        onChangeSpectrumKind={setActiveSpectrumKind}
        onSendSpectrumToGraph={onSendToGraphStudio ? handleSendCurrentSpectrumToGraph : undefined}
        activeIupac={activeIupac}
        onTestInvalidC5={() => {
          const bad = createInvalidFiveValentCarbonTestDoc();
          commitDoc(bad);
          showTempNotice(t('subtools.chem.v15.iupacInvalidTitle'));
        }}
        onCopyText={(text) => {
          navigator.clipboard?.writeText(text).catch(() => undefined);
          showTempNotice(t('subtools.chem.v15.copiedNotice'));
        }}
        crystal={crystal}
        baseCrystal={baseCrystal}
        crystalGeometry={crystalGeometry}
        crystalSourceTier={crystalSourceTier}
        crystalSourceLabel={crystalSourceLabel}
        crystalHostElements={crystalHostElements}
        onCrystalRequery={() => void handleCrystalDbLookup()}
        xrdSimulation={xrdSimulation}
        xrdPresetId={xrdPresetId}
        xrdLambda={xrdLambda}
        xrdFwhm={xrdFwhm}
        onChangeXrdWavelengthPreset={(id, lambda) => {
          setXrdPresetId(id);
          setXrdLambda(lambda);
        }}
        onChangeXrdCustomLambda={(lambda) => {
          setXrdPresetId('synchrotron');
          setXrdLambda(lambda);
        }}
        onChangeXrdFwhm={setXrdFwhm}
        onSendXrdToGraph={onSendToGraphStudio ? handleSendXrdToGraphStudio : undefined}
        dopingMode={dopingMode}
        onChangeDopingMode={setDopingMode}
        dopingHostFormula={dopingHostFormula}
        onChangeDopingHostFormula={setDopingHostFormula}
        dopingBulkDensity={dopingBulkDensity}
        onChangeDopingBulkDensity={setDopingBulkDensity}
        dopingEntries={dopingEntries}
        onChangeDopingEntries={setDopingEntries}
        vegardsLaw={vegardsLaw}
        onChangeVegardsLaw={setVegardsLaw}
        dopingResult={dopingResult}
        onApplyDopingToCrystal={handleApplyDopingToCrystal}
        onResetDopingCrystal={handleResetDopingCrystal}
        onSendDopingToWorkbook={onSendToWorkbook ? handleSendDopingToWorkbook : undefined}
      />

      {/* 5. Standalone 118-Element Interactive IUPAC Periodic Table Modal (React.memo) */}
      <ChemPeriodicTableModal
        open={periodicTableOpen}
        activeElement={activeElement}
        pinnedElements={quickElements}
        activePreset={quickElementPreset}
        onSelectElement={handleSelectPeriodicElement}
        onTogglePinElement={handleTogglePinElement}
        onApplyPreset={handleApplyElementPreset}
        onClose={handleClosePeriodicTable}
      />

      {/* 6. Universal Save to Workspace Disk Modal */}
      <SaveToWorkspaceModal
        open={saveModalOpen}
        defaultFileName={
          viewMode === 'crystal'
            ? `${(crystal.formula || crystal.name || 'crystal').replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.cif`
            : `${(doc.name || analysis.hillFormula || 'structure').replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.lfchem.json`
        }
        extension={viewMode === 'crystal' ? '.cif' : '.lfchem.json'}
        formatOptions={
          viewMode === 'crystal'
            ? [{ ext: '.cif', badge: 'native', isRecommended: true }]
            : undefined
        }
        defaultFolderPath="/專業設計與影音"
        studioToolId="chem_sketch"
        mimeType={viewMode === 'crystal' ? 'chemical/x-cif' : 'application/json'}
        defaultTags={
          viewMode === 'crystal'
            ? ['Crystal', crystal.formula, crystal.spaceGroup]
            : ['MolecularSketcher', analysis.hillFormula || 'Molecule']
        }
        getPayload={() => {
          if (viewMode === 'crystal') {
            return {
              content: exportCrystalToCif(crystal),
              metaSummary: `${crystal.formula} (${crystal.spaceGroup}) · a=${crystal.a.toFixed(3)} Å`,
            };
          }
          const safe = sanitizeChemDocument(doc);
          const svg = exportChemDocToAcsSvg(safe, safe.style);
          return {
            content: JSON.stringify(safe, null, 2),
            thumbnailUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
          };
        }}
        onSaved={(saved) => {
          setSaveToast(
            t('fileManager.savedSuccess', {
              name: saved.name,
              folder: saved.folderPath ?? '/專業設計與影音',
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
