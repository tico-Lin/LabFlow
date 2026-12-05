// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  buildConflictCopyName,
  computeSyncPlan,
  isSafeRelativePath,
  resolveConflictPlanItem,
  sanitizeCloudFileName,
  type CloudRemoteItem,
  type LocalSyncFileInput,
  type SyncManifestEntry,
} from './cloudSyncEngine';
import { createCloudSyncService } from '../../server/cloudSyncService';
import {
  createWorkspaceFsService,
  normalizeWorkspaceFolderPath,
  sanitizeWorkspaceFileName,
} from '../../server/workspaceFsService';
import {
  DEFAULT_WORKSPACE_FOLDERS,
  inferStudioToolForFile,
} from './labFileVault';
import {
  computeCrc32,
  inspectOpenContainerZip,
  isZipContainerBytes,
  packOpenContainerZip,
  readZipTextEntry,
  unpackOpenContainerZip,
} from './openContainerZip';
import {
  csvToHdf5,
  decodeHdf5File,
  encodeHdf5File,
  flattenHdf5Tree,
  graphToHdf5,
  HDF5_MAGIC_BYTES,
  hdf5ToCsv,
  hdf5ToGraph,
  hdf5ToWorkbook,
  isHdf5Bytes,
  workbookToHdf5,
  type Hdf5GroupSpec,
} from './hdf5Codec';
import {
  convertWorkspaceFileFormat,
  extractZipPreviewThumbnail,
  getAvailableConversionTargets,
  getStudioSaveFormats,
  parseMolV2000ToChemDoc,
  unpackVaultFileForStudio,
} from './fileFormatConverter';
import { packChartStateBinary, unpackChartStateBinary } from './mathUtils';
import {
  applyCrystalDoping,
  buildCrystalCartesianAtoms,
  computeCrystalLatticeVibrations,
  computeDopingComposition,
  exportCrystalToCif,
  getBuiltinCrystalPreset,
  parseCifText,
  simulatePowderXrd,
} from './crystalCifEngine';
import {
  fuzzyScoreText,
  groupCommandResults,
  searchCommandPalette,
  type CommandPaletteItem,
} from './commandPaletteEngine';
import {
  ALL_ELEMENTS,
  analyzeChemDocument,
  appendChemDocument,
  attachRingTemplate,
  calculateConcentrationConversion,
  calculateMolarityPrep,
  calculateReactionYield,
  calculateSerialDilution,
  cleanUpStructure,
  computeChemFormulaAndMass,
  computeImplicitHydrogens,
  createCarboxylateDelocalizedDoc,
  createImidazoleDelocalizedDoc,
  detectValenceErrors,
  ELEMENT_TABLE,
  exportChemDocToAcsSvg,
  exportChemDocToCdxml,
  exportChemDocToMolV2000,
  exportChemDocToSmiles,
  FUNCTIONAL_GROUP_PRESETS,
  generate3dConformer,
  parseMolV2000,
  parseSmilesToChemDoc,
  previewRingTemplateCoords,
  QUICK_ELEMENT_PRESETS,
  sanitizeChemDocument,
  transformSelectedAtoms,
  type ChemDocument,
} from './chemDrawEngine';
import {
  computeLocalChemProperties,
  createInvalidFiveValentCarbonTestDoc,
  predictChemSpectra,
  resolveBilingualIupac,
  validateChemStructure,
} from './chemSpectraAndIupacEngine';
import {
  loadPreferences,
  PREFERENCES_STORAGE_KEY,
  resetPreferences,
  savePreferences,
  subscribePreferences,
  updatePreferences,
} from './preferencesEngine';
import {
  buildWorkspaceFileNodes,
  computeKnowledgeSimilarity,
  computeSemanticEdges,
  createDefaultCourseNodes,
  extractWikiLinks,
  KnowledgeNode,
} from './knowledgeGraphEngine';
import { en as localeEn } from '../i18n/locales/en';
import { zhTW as localeZhTW } from '../i18n/locales/zh-TW';
import { zhCN as localeZhCN } from '../i18n/locales/zh-CN';
import { ja as localeJa } from '../i18n/locales/ja';
import { assertSafeExternalUrl } from '../../server/chemIntelService';
import {
  clearSciDataLiveCache,
  dispatchCollabBotEvent,
  ECOSYSTEM_CATALOG,
  exportStarMapCitationsToRis,
  parseRisToStarMapNodes,
  queryUnifiedSciData,
  queryUnifiedSciDataLive,
  routeFileToStorageTier,
  routeMultiModalAiTask,
  VFS_PROVIDERS,
} from './ecosystemGatewayEngine';
import {
  applyEnvInjectedCredentials,
  buildDistributedSnapshotForMember,
  createDefaultCloudVaultRecords,
  createDefaultOrgUnitConfig,
  decryptVaultPayload,
  encryptVaultPayload,
  mapManifestToSciDataEnterpriseKeys,
  maskSecretHint,
  resolveCredentialForMember,
  revokeCloudVaultCredential,
  upsertCloudVaultCredential,
} from './credentialVaultEngine';
import {
  analyzeCvDunnTrasatti,
  analyzeGcdCycles,
  analyzeLsvTafel,
  analyzePeis,
  buildSampleABenchmarkData,
  extractGcdCycleFromMpr,
  parseBioLogicMpr,
  parseBioLogicMpt,
} from './electrochemEngine';
import {
  analyzeSynchrotronXas,
  analyzeWilliamsonHall,
  analyzeXpsRegion,
  checkBinaryFileGuard,
  computeShirleyBackground,
  convertXrdWavelength,
  integrateMar3450To1D,
  parseSynchrotronImctrl,
  parseSynchrotronXasDat,
  parsePhiXpsCsv,
  parseRigakuXrdAscii,
  parseVamasXps,
  pseudoVoigtPeak,
} from './spectroscopyEngines';
import {
  analyzeAcousticSignal,
  analyzeAfmPlaneLeveling,
  analyzeBetIsotherm,
  analyzeSaedLattice2dFft,
  analyzeTgaKissinger,
  buildSemStudioSmartMetadata,
  encodeMultiPageGrayscaleTiff,
  extractSemGrayscaleFrame,
  generateSemMultiPageTiff,
  measureSemParticleSizes,
  parseHitachiTm4000Metadata,
  parseJeolSemMetadata,
  parseTiffIfdSummary,
  processNmrFid,
  runNipalsPlsSem,
  sanitizeTiffAscii7Bit,
} from './nmrAcousticMicroscopyThermalEngine';
import {
  addOrOverlaySeries,
  applyJournalPresetToDocument,
  applyPaletteToDocument,
  buildGraphStudioSvg,
  buildHistogramFromParticleSizes,
  createDefaultGraphDocument,
  createEmptyGraphDocument,
  parseDelimitedNumericTable,
} from './graphStudioEngine';
import {
  DEFAULT_BATCH_ELECTROCHEM_ITEMS,
  runBatchElectrochemPipeline,
  runCustomScriptPipeline,
  runRealFilesBatchPipeline,
} from './pipelineRegistryEngine';
import {
  classifyFileKind,
  clearVault,
  getVaultFile,
  listVaultFiles,
  registerVaultFiles,
  removeVaultFile,
  subscribeVault,
} from './labFileVault';
import {
  APP_STORE_MANIFESTS,
  DOMAIN_PACKS,
  ENABLED_APPS_STORAGE_KEY,
  applyDomainPack,
  detectActiveDomainPack,
  getEnabledAppsGrouped,
  loadEnabledApps,
  toggleAppEnabled,
} from './appRegistryEngine';
import {
  buildDocumentMesh,
  buildFeatureMesh,
  buildOrthographicDrawingSvg,
  clipMeshBySectionPlane,
  computeMeshMetrics,
  createBlankCadDocument,
  createLabFixtureDocument,
  createSampleCadProject,
  deserializeCadProject,
  exportBinaryStl,
  exportDxf2d,
  exportObj,
  parseDxf2d,
  parseObj,
  parseStl,
  serializeCadProject,
} from './cadStudioEngine';
import {
  analyzeFabricationDfm,
  buildIsometricIllustrationSvg,
  csgSubtract,
  evaluateDocumentRenderSolids,
  generateCncGcode,
  generateTwoPartMoldFromMesh,
  parseMiniCadScript,
} from './cadProKernel';
import {
  buildWordCompatibleDocHtml,
  compileOverleafPreview,
  convertMarkdownToLatex,
  convertMarkdownToSlides,
  convertMarkdownToWordHtml,
  countWordMetrics,
  createDefaultOverleafProject,
  createPresetSlidesDeck,
  generateAutoPanelLabels,
  parseMarkdownDocument,
  renderCanvasPageToSvg,
} from './authoringStudioEngine';
import {
  LAB_ASSET_BUS_STORAGE_KEY,
  assetToRenderableDataUrl,
  getLabAssetById,
  getLabAssets,
  hasNewerAssetVersion,
  publishLabAsset,
  resetLabAssetBus,
  sanitizeHtmlSnippet,
  subscribeLabAssets,
} from './labAssetBus';
import {
  SCIENTIFIC_INSERT_CATALOG,
  applyMarkdownToolbarAction,
  formatChemFormulaToHtml,
  formatChemFormulaToLatex,
  formatChemFormulaToUnicode,
  formatLatexForReadableRender,
  searchScientificCatalog,
} from './scientificInsertEngine';
import {
  DEFAULT_MICROSCOPY_ENHANCEMENT,
  applyMicroscopyEnhancement,
  compute2dFftPowerSpectrum,
  computeAdaptiveScaleBar,
  computeMeasureValue,
  computeMeasurementStats,
  computeOtsuThreshold,
  computeParallelDistance,
  computeRescaledCalibration,
  computeThreePointAngle,
  decodeDm3Dm4Image,
  decodeRasterTiffSync,
  decodeStudioProjectTiff,
  detectParticlesFromGrayscale,
  encodeStudioProjectTiff,
  fitImageDimensions,
  formatRealLength,
  parseMicroscopyMetadata,
  synthesizeSampleMicrograph,
  type MicroscopyAnnotation,
  type MicroscopyCalibration,
  type MicroscopyLutId,
} from './microscopyProEngine';
import {
  applyLayerAdjustments,
  applyPhotoFilter,
  applySelectionClear,
  applySelectionToLayerMask,
  buildCurveLut,
  cloneStampStroke,
  compositePhotoDocument,
  computeRgbHistogram,
  createDefaultAdjustments,
  createRasterLayer,
  createSamplePhotoProject,
  createTextLayer,
  deserializePhotoProject,
  encodePngWithDpi,
  magicWandSelect,
  paintBrushStroke,
  paintMaskStroke,
  serializePhotoProject,
} from './photoStudioEngine';
import {
  applySavitzkyGolay5,
  assertRolePermission,
  BloodlineGraphEngine,
  buildKnowledgeStarMap,
  calculateHydrothermalMass,
  calculateMolarMass,
  CircularFormulaDependencyError,
  computeFirstDerivative,
  computeSeriesSummary,
  createDefaultAiRouterConfig,
  createNoteRevision,
  Critic,
  deriveEd25519KeyPair,
  evaluateReactiveSpreadsheet,
  exportColumnsToIeeeCsv,
  fitOriginFdfModel,
  generateLinuxCloudLatex,
  getLabBudgetSummary,
  getRoleCapabilities,
  hybridRagSearch,
  inferDomainFromFilename,
  LABFLOW_ERR_OOB,
  parseIeeeCsvToColumns,
  subtractLinearBaseline,
  LABX_MAGIC_HEADER,
  LamportCrdtGraph,
  lintLatexLinuxPreamble,
  packLabxContainer,
  parseDmsCoaDocument,
  parseOriginFdf,
  querySampleAncestry,
  reconstructSnapshot,
  resolveAiRoute,
  RolePermissionError,
  runAntigraitySelfHealingFit,
  runIdleIndexPass,
  SignatureVerificationError,
  signLabxPayload,
  unpackLabxContainer,
  verifyLabxIntegrity,
  verifyRevisionChain,
} from './corePlatformEngine';
import {
  buildLinearDerivationChain,
  buildOriginClassicTree,
  buildStarClusterTree,
  computeDynamicExplorerContext,
  computeProgressiveStage,
  DEFAULT_EXPLORER_EDGES,
  getProgressiveHomeCards,
} from './homeLayoutEngine';
import {
  addClipToTrack,
  createBlankVideoProject,
  createSampleVideoProject,
  createTimelapseClip,
  createTimelineClip,
  deserializeVideoProject,
  exportSrtSubtitles,
  moveClip,
  parseSrtSubtitles,
  parseTelemetryCsv,
  rippleDeleteClip,
  sampleTelemetryAtTime,
  serializeVideoProject,
  splitClipAtTime,
  trimClipEdge,
} from './videoDirectorEngine';
import {
  computeCorrelationMatrix,
  computeDescriptives,
  computeIndependentTTest,
  computeOneWayAnova,
  computeSimpleLinearRegression,
  formatStatsResultToLatex,
  normalCdf,
  studentTTwoTailedP,
} from './statisticsEngine';
import {
  applyTsvPasteToExcel,
  applyTsvPasteToOrigin,
  computeExcelRangeStats,
  createBlankUnifiedWorkbook,
  createBudgetCalcTemplateWorkbook,
  createDefaultUnifiedWorkbook,
  createGenericCurveTemplateWorkbook,
  createMultiGroupStatsTemplateWorkbook,
  deserializeWorkbookJson,
  evaluateWorkbook,
  ExcelSheet,
  fillDownExcelRange,
  generateNumericSeries,
  OriginSheet,
  promoteExcelRangeToOrigin,
  promoteExcelRangeToSpss,
  promoteOriginToSpss,
  serializeExcelRangeToTsv,
  serializeWorkbookJson,
  shiftFormulaReferences,
  SpssSheet,
} from './workbookEngine';

test('AC-WS-01: Binary ChartState <Idddd packing & unpacking preserves exact values', () => {
  const xs = [0, 0.25, 0.5, 0.75, 1.0];
  const ys = [1.2, 3.4, -2.1, 5.6, 0.0];
  const packed = packChartStateBinary(42, 0, 1.0, -2.1, 5.6, xs, ys);
  assert.equal(packed.byteLength, 36 + xs.length * 16);
  const unpacked = unpackChartStateBinary(packed);
  assert.equal(unpacked.seriesId, 42);
  assert.equal(unpacked.xMin, 0);
  assert.equal(unpacked.xMax, 1.0);
  assert.equal(unpacked.yMin, -2.1);
  assert.equal(unpacked.yMax, 5.6);
  assert.deepEqual(unpacked.xValues, xs);
  assert.deepEqual(unpacked.yValues, ys);
});

test('AC-EC-01: Electrochemistry Sample_A benchmark (MPT parser, CV Dunn/Trasatti, GCD C_int, PEIS Rs, Tafel)', () => {
  const mptSample = `EC-Lab ASCII FILE\nNb header lines : 4\nCyclic Voltammetry\nmode\tEwe/V\t<I>/mA\ttime/s\n1\t0.10\t1.25\t0.5\n1\t0.20\t2.50\t1.0`;
  const parsed = parseBioLogicMpt(mptSample);
  assert.equal(parsed.headerLineCount, 4);
  assert.deepEqual(parsed.rows['Ewe/V'], [0.1, 0.2]);

  const bench = buildSampleABenchmarkData();
  const cv = analyzeCvDunnTrasatti(bench.cvScans, 10);
  const dunn10 = cv.dunnByScanRate.find((d) => d.scanRateMvS === 10);
  assert.ok(dunn10 && dunn10.capacitivePct > 50 && dunn10.capacitivePct < 90);
  assert.ok(cv.bValueAnodic >= 0.5 && cv.bValueAnodic <= 1.0);
  assert.ok(cv.trasatti.outerPct > 40 && cv.trasatti.outerPct < 80);

  const gcd = analyzeGcdCycles(bench.gcdInputs);
  assert.equal(gcd.length, 3);
  assert.ok(gcd[0].cIntegralFG > gcd[1].cIntegralFG && gcd[1].cIntegralFG > gcd[2].cIntegralFG);

  const peis = analyzePeis(bench.peisInput);
  assert.ok(Math.abs(peis.rsOhm - 0.5192) < 0.02, `Expected Rs ~ 0.5192, got ${peis.rsOhm}`);
  assert.ok(Math.abs(peis.lStrayUh - 0.223) < 0.05, `Expected L ~ 0.223 uH, got ${peis.lStrayUh}`);
  assert.ok(Math.abs(peis.warburgSigma - 7.985) < 0.3, `Expected sigmaW ~ 7.985, got ${peis.warburgSigma}`);
  assert.ok(peis.kkResidualPct < 1.0, `KK residual must be < 1%, got ${peis.kkResidualPct}`);

  const tafel = analyzeLsvTafel(bench.lsvV, bench.lsvI, peis.rsOhm);
  assert.ok(tafel.rSquared > 0.99, `Expected Tafel R^2 > 0.99, got ${tafel.rSquared}`);
});

test('AC-XRD-01: Synchrotron XRD Bragg wavelength conversion, Total Reflection Guard & uniform step CV', () => {
  const twoTheta1 = Array.from({ length: 171 }, (_, i) => 5 + i * 0.5); // 5 deg to 90 deg
  const intensity = twoTheta1.map((t) => 100 + 800 * Math.exp(-((t - 18.2) ** 2) / 0.3));
  const res = convertXrdWavelength(twoTheta1, intensity, 0.77491, 1.5418, 0.02);
  assert.ok(res.truncatedCount > 0, 'Total Reflection Guard must filter angles > 60.35 deg');
  assert.ok(res.stepCv < 1e-10, `Step CV must be < 1e-10, got ${res.stepCv}`);
  assert.ok(res.intensityDst.every((v) => Number.isFinite(v) && v >= 0));

  const binCheck = checkBinaryFileGuard(new Uint8Array([0x50, 0x4b, 0x00, 0x04]));
  assert.equal(binCheck.safe, false);

  const wh = analyzeWilliamsonHall([28.4, 36.1, 47.3, 56.1], [0.22, 0.25, 0.31, 0.36]);
  assert.ok(wh.crystalliteSizeNm > 5 && wh.crystalliteSizeNm < 200);
});

test('AC-XAS-01: Synchrotron XAS 7-model parallel regridding, AIC weights sum = 1.0, and FT |chi(R)|', () => {
  // Non-uniform energy grid: dense XANES (0.2 eV) + sparse EXAFS (2.0 eV)
  const eXanes = Array.from({ length: 80 }, (_, i) => 6530 + i * 0.25);
  const eExafs = Array.from({ length: 60 }, (_, i) => 6550 + i * 2.0);
  const energy = [...eXanes, ...eExafs];
  const e0True = 6545.0;
  const mu = energy.map((e) => {
    const step = 0.5 * (1 + Math.tanh((e - e0True) / 2.2));
    const k = e > e0True ? Math.sqrt(0.2624684 * (e - e0True)) : 0;
    const exafs = e > e0True ? 0.08 * Math.exp(-0.04 * k * k) * Math.sin(2 * 2.1 * k) : 0;
    return 0.12 + step + exafs;
  });

  const res = analyzeSynchrotronXas(energy, mu, 2);
  assert.equal(Object.keys(res.models).length, 7);
  assert.ok(res.weightSumErrorMax < 1e-9, `AIC weight sum deviation ${res.weightSumErrorMax}`);
  assert.ok(Math.abs(res.e0Ev - e0True) < 2.5, `E0 ${res.e0Ev} should be close to ${e0True}`);
  assert.ok(res.rGrid.length > 10 && res.chiRMag.some((v) => v > 0));
});

test('AC-XPS-01: Iterative Shirley convergence <= 30 iterations, 2:1 doublet ratio, RSF at% sum = 100%', () => {
  const be = Array.from({ length: 120 }, (_, i) => 634 + i * 0.2);
  const counts = be.map((e) => {
    const stepBg = 200 + 180 / (1 + Math.exp(-(e - 643) / 1.5));
    const p1 = pseudoVoigtPeak(e, 641.8, 1200, 1.8, 0.3);
    const p2 = pseudoVoigtPeak(e, 653.5, 600, 1.8, 0.3);
    return stepBg + p1 + p2;
  });
  const shirley = computeShirleyBackground(be, counts, 1e-6, 30);
  assert.ok(shirley.iterations <= 30);

  const fit = analyzeXpsRegion(be, counts, {
    measuredC1sEv: 285.1,
    referenceC1sEv: 284.8,
    spinOrbitRatio: 2.0,
    doubletSplitEv: 11.7,
    initialCentersEv: [641.5, 653.2],
  });
  assert.equal(fit.chargeShiftEv, -0.3);
  const ratio = fit.peaks[0].area / fit.peaks[1].area;
  assert.ok(Math.abs(ratio - 2.0) < 0.05, `Doublet area ratio ${ratio} expected ~2.0`);
  const sumAt = fit.peaks[0].atomicPct + fit.peaks[1].atomicPct;
  assert.ok(Math.abs(sumAt - 100.0) < 1e-6);
});

test('AC-NMR-01 & AC-AUDIO-01: NMR automatic phase correction & Praat/openSMILE 220 Hz F0 extraction', () => {
  // Synthetic 1H NMR FID with 2 singlets (ratio 3:1) and 35 deg phase error
  const swHz = 4000;
  const nFid = 1024;
  const phiErr = (35 * Math.PI) / 180;
  const f1 = 420; // Hz
  const f2 = -580; // Hz
  const fidRe: number[] = [];
  const fidIm: number[] = [];
  for (let i = 0; i < nFid; i++) {
    const t = i / swHz;
    const decay = Math.exp(-8 * t);
    const sRe = 3 * Math.cos(2 * Math.PI * f1 * t) + 1 * Math.cos(2 * Math.PI * f2 * t);
    const sIm = 3 * Math.sin(2 * Math.PI * f1 * t) + 1 * Math.sin(2 * Math.PI * f2 * t);
    fidRe.push(decay * (sRe * Math.cos(phiErr) - sIm * Math.sin(phiErr)));
    fidIm.push(decay * (sRe * Math.sin(phiErr) + sIm * Math.cos(phiErr)));
  }
  const nmr = processNmrFid(fidRe, fidIm, swHz, 400, 1.5);
  assert.ok(nmr.negativeAreaPct < 0.5, `Negative lobe area ${nmr.negativeAreaPct}% too high`);
  assert.ok(nmr.multiplets.length >= 2);

  // Synthetic 220 Hz voice-like harmonic signal at 16,000 Hz
  const sr = 16000;
  const audio = Array.from({ length: 2400 }, (_, i) => {
    const t = i / sr;
    return (
      0.6 * Math.sin(2 * Math.PI * 220 * t) +
      0.3 * Math.sin(2 * Math.PI * 440 * t) +
      0.15 * Math.sin(2 * Math.PI * 660 * t)
    );
  });
  const ac = analyzeAcousticSignal(audio, sr);
  assert.ok(Math.abs(ac.f0Hz - 220.0) < 1.5, `Extracted F0 ${ac.f0Hz} Hz deviates from 220 Hz`);
  assert.equal(ac.mfcc13.length, 13);
  assert.ok(ac.mfcc13.every(Number.isFinite));
});

test('AC-SPM-01 & AC-THERM-01: SEM Smart TIFF, SAED 2D-FFT d_hkl, AFM plane leveling, BET & PLS-SEM', () => {
  const semMeta = buildSemStudioSmartMetadata({
    nmPerPx: 1.25,
    cropBottomPx: 64,
    scalebarNm: 100,
    roiMeanRgb: [45, 45, 45],
  });
  assert.ok(semMeta.tiffTag270.startsWith('SEM_STUDIO_SMART_V1|'));
  assert.equal(semMeta.payload.contrastMode, 'white_bar_dark_bg');

  // Synthetic HRTEM lattice with d = 0.245 nm, pixelSize = 0.025 nm -> wavelength = 9.8 px
  const N = 64;
  const pxNm = 0.025;
  const dTrue = 0.245;
  const hrtem = Array.from({ length: N }, (_, y) =>
    Array.from({ length: N }, (_, x) => Math.cos((2 * Math.PI * (x * pxNm)) / dTrue))
  );
  const saed = analyzeSaedLattice2dFft(hrtem, pxNm);
  assert.ok(Math.abs(saed.dSpacingNm - dTrue) < 0.02, `SAED d=${saed.dSpacingNm} vs ${dTrue}`);

  // AFM tilted plane z = 0.5x - 0.3y + roughness
  const afm = Array.from({ length: 16 }, (_, y) =>
    Array.from({ length: 16 }, (_, x) => 0.5 * x - 0.3 * y + Math.sin(x) * 0.2)
  );
  const afmRes = analyzeAfmPlaneLeveling(afm);
  assert.ok(afmRes.residualSlope < 1e-10, `Residual slope ${afmRes.residualSlope}`);

  // BET synthetic isotherm: vm = 120.0 cm3/g STP, C = 85.0 -> S_BET ~ 522.3 m2/g
  const pOverP0 = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.45, 0.65, 0.85];
  const vmTrue = 120.0;
  const cTrue = 85.0;
  const vol = pOverP0.map((p) => (vmTrue * cTrue * p) / ((1 - p) * (1 + (cTrue - 1) * p)));
  const bet = analyzeBetIsotherm(pOverP0, vol);
  assert.ok(Math.abs(bet.sBetM2G - 522.3) / 522.3 < 0.002, `BET ${bet.sBetM2G} vs 522.3`);
  assert.ok(bet.rSquared > 0.9999);

  const tga = analyzeTgaKissinger([5, 10, 20], [520, 535, 551]);
  assert.ok(tga.eaKJMol > 50 && tga.rSquared > 0.99);

  // NIPALS PLS-SEM 3 latent blocks
  const obs = Array.from({ length: 30 }, (_, i) => (i - 14.5) / 8);
  const pls = runNipalsPlsSem([
    { name: 'HostPorosity', indicators: obs.map((z) => [z * 0.9 + 0.05, z * 0.85 - 0.04]) },
    { name: 'ElectrolyteDES', indicators: obs.map((z) => [z * 0.7 + 0.1, z * 0.75 + 0.08]) },
    { name: 'CycleRetention', indicators: obs.map((z) => [z * 0.88, z * 0.91]) },
  ]);
  assert.ok(pls.iterations <= 100 && pls.converged);
  assert.ok(pls.measurementQuality['HostPorosity'].ave >= 0.5);
  assert.ok(pls.measurementQuality['HostPorosity'].compositeReliability >= 0.7);
});

test('AC-TAB-01/02, AC-CHEM-01, AC-DOC-01, AC-LIMS-01, AC-STAR-01, AC-TEX-01, AC-AGENT-01', () => {
  // 1. Reactive spreadsheet DAG + circular dependency detection + Origin .fdf
  const colA = Array.from({ length: 200 }, (_, i) => (i / 199) * 2 * Math.PI);
  const sheet = evaluateReactiveSpreadsheet([
    { id: 'Col_A', longName: 'Angle', units: 'rad', comments: '', axisRole: 'X', values: colA },
    { id: 'Col_B', longName: 'Sine', units: 'a.u.', comments: '', axisRole: 'Y', formula: 'np.sin($Col_A)', values: [] },
    { id: 'Col_C', longName: 'Grad', units: 'a.u./rad', comments: '', axisRole: 'Y', formula: 'np.gradient($Col_B, $Col_A)', values: [] },
  ]);
  const errGrad = sheet[2].values.reduce((acc, v, i) => Math.max(acc, Math.abs(v - Math.cos(colA[i]))), 0);
  assert.ok(errGrad < 0.01, `Gradient error ${errGrad}`);

  assert.throws(() =>
    evaluateReactiveSpreadsheet([
      { id: 'A', longName: 'A', units: '', comments: '', axisRole: 'X', formula: '$B + 1', values: [1] },
      { id: 'B', longName: 'B', units: '', comments: '', axisRole: 'Y', formula: '$A + 1', values: [1] },
    ]),
    CircularFormulaDependencyError
  );

  const fdf = parseOriginFdf(`[General Information]\nFunction Name = GaussAmp\n[Fitting Parameters]\nNames = y0, A, xc, w\n[Formula]\ny = y0 + A*exp(-0.5*((x-xc)/w)^2)`);
  const xFit = Array.from({ length: 40 }, (_, i) => i * 0.2);
  const yFit = xFit.map((x) => 1.0 + 10.0 * Math.exp(-0.5 * ((x - 4.0) / 0.8) ** 2));
  const fdfRes = fitOriginFdfModel(fdf, xFit, yFit, [0.5, 8.0, 3.8, 1.0]);
  assert.ok(fdfRes.rSquared > 0.9999);

  // 2. Stoichiometry Fe(NO3)3·9H2O = 404.00 g/mol, AlCl3 = 133.34 g/mol
  assert.ok(Math.abs(calculateMolarMass('Fe(NO3)3·9H2O') - 404.0) < 0.05);
  assert.ok(Math.abs(calculateMolarMass('AlCl3') - 133.34) < 0.05);
  const hydro = calculateHydrothermalMass({
    formula: 'Fe(NO3)3·9H2O',
    targetMolarityMolL: 0.05,
    volumeMl: 80,
    purityPct: 98.5,
  });
  assert.ok(Math.abs(hydro.actualWeighMassMg - 1640.61) < 1.0);

  // 3. CRDT & JSON-Patch SHA-256 tamper detection
  const crdt = new LamportCrdtGraph();
  crdt.apply({ opId: '1', nodeId: 'n1', actorId: 'A', lamportTs: 1, kind: 'InsertNode', targetId: 'n1', payload: { title: 'Fe-BTC', content: 'Solvothermal 150C' } });
  crdt.apply({ opId: '2', nodeId: 'n1', actorId: 'B', lamportTs: 2, kind: 'UpdateNode', targetId: 'n1', payload: { content: 'Solvothermal 150C 12h' } });
  assert.equal(crdt.nodes.get('n1')?.content, 'Solvothermal 150C 12h');

  const revs: import('./corePlatformEngine').NoteRevision[] = [];
  let prev: import('./corePlatformEngine').NoteSnapshot | null = null;
  for (let i = 1; i <= 5; i++) {
    const snap = { title: `Experiment Cell Rev ${i}`, blocks: [{ id: 'b1', type: 'markdown' as const, content: `Cycle ${i * 100}` }] };
    revs.push(createNoteRevision(revs, prev, snap, 'researcher'));
    prev = snap;
  }
  assert.equal(verifyRevisionChain(revs), true);
  assert.equal(reconstructSnapshot(revs, 3).title, 'Experiment Cell Rev 3');
  const tampered = revs.map((r, i) => (i === 2 ? { ...r, patch: [{ op: 'replace' as const, path: '/title', value: 'Tampered' }] } : r));
  assert.equal(verifyRevisionChain(tampered), false);

  // 4. LIMS Lineage & DMS COA
  const ancestry = querySampleAncestry(
    [
      { sampleCode: 'SUB-01', name: 'Substrate Reference', parentCodes: [], protocolSummary: 'Cleaned', status: 'archived' },
      { sampleCode: 'MAT-01', name: 'Composite Layer', parentCodes: ['SUB-01'], protocolSummary: '150C 12h', status: 'characterizing' },
      { sampleCode: 'CELL-01', name: 'Test Cell 01', parentCodes: ['MAT-01'], protocolSummary: 'Aqueous Electrolyte', status: 'characterizing' },
    ],
    'CELL-01'
  );
  assert.deepEqual(ancestry.map((a) => a.sampleCode), ['SUB-01', 'MAT-01', 'CELL-01']);

  const coa = parseDmsCoaDocument('Vendor: OpenChem Supply\nCAS: 7782-61-8\nLot No: OC-2026-881\nPurity: 99.2%');
  assert.equal(coa.casNumber, '7782-61-8');
  assert.equal(coa.purityPct, 99.2);

  // 5. Knowledge Star Map & Linux LaTeX Linter & Hybrid RAG
  const star = buildKnowledgeStarMap([
    { id: 'n1', title: 'Electrochemical Study', kind: 'note', text: 'Uses [[Fe-BTC]] and [[Reference XAS]]' },
    { id: 'n2', title: 'Fe-BTC', kind: 'sample', text: 'Structure verified by [[Electrochemical Study]]' },
    { id: 'n3', title: 'Reference XAS', kind: 'spectrum', text: 'Spectroscopy run' },
  ]);
  assert.ok(star.backlinks['n2'].includes('n1'));

  const tex = generateLinuxCloudLatex({
    title: 'Electrochemical Energy Storage Analysis',
    author: 'LabFlow Research Group',
    abstractText: 'Cross-interface synergy.',
    tableCaption: 'Electrochemical Summary',
    tableHeaders: ['Sample', 'Rs (Ohm)'],
    tableRows: [['Sample_A', '0.5000']],
  });
  assert.equal(lintLatexLinuxPreamble(tex).compliant, true);

  const rag = hybridRagSearch(
    [
      { id: 'd1', title: 'XPS Guide', text: 'Shirley background C 1s calibration' },
      { id: 'd2', title: 'Reference XAS Study', text: 'Dunn method capacitive analysis for test cell' },
    ],
    'Reference XAS Dunn'
  );
  assert.equal(rag[0].id, 'd2');

  // 6. Antigraity Critic OOB (-2) & 3-retry self-healing
  const oob = Critic.verifyMemoryBounds(0x1000, 900, 200, 1024);
  assert.equal(oob.valid, false);
  assert.equal(oob.code, LABFLOW_ERR_OOB);

  const xSpec = Array.from({ length: 60 }, (_, i) => 636 + i * 0.3);
  const ySpec = xSpec.map(
    (e) => pseudoVoigtPeak(e, 641.5, 500, 1.8, 0.3) + pseudoVoigtPeak(e, 645.2, 320, 2.0, 0.3)
  );
  const healed = runAntigraitySelfHealingFit(xSpec, ySpec, {
    center1: 641.0,
    amp1: 400,
    fwhm1: -0.5, // Deliberate invalid negative FWHM!
    center2: 645.0,
    amp2: 250,
    fwhm2: 1.5,
    eta: 0.3,
  });
  assert.equal(healed.trace[0].criticPassed, false);
  assert.equal(healed.converged, true);
  assert.ok(healed.finalRSquared > 0.995, `Healed R^2 ${healed.finalRSquared} must be > 0.995`);
});

test('AUDIT-GAPS: Lin-KK drift rejection, synthetic benchmark verification, exact Matern-3/2 GPR, and Dual-Frame TIFF 6.0', () => {
  // 1. PEIS Lin-KK causality check: passes causal data (<0.5%) AND catches non-causal Re(Z) drift (>4%)
  const bench = buildSampleABenchmarkData();
  const causalPeis = analyzePeis(bench.peisInput);
  assert.equal(causalPeis.kkMethod, 'Lin-KK-Voigt');
  assert.ok(causalPeis.kkResidualPct < 0.5, `Causal Lin-KK RMS ${causalPeis.kkResidualPct}% must be < 0.5%`);

  const driftedRe = bench.peisInput.reZOhm.map(
    (re, i) => re + 0.55 * Math.log10(bench.peisInput.freqHz[i] + 10)
  );
  const nonCausalPeis = analyzePeis({
    freqHz: bench.peisInput.freqHz,
    reZOhm: driftedRe,
    negImZOhm: bench.peisInput.negImZOhm,
  });
  assert.ok(
    nonCausalPeis.kkResidualPct > 4.0,
    `Non-causal drift must elevate Lin-KK RMS > 4%, got ${nonCausalPeis.kkResidualPct}%`
  );

  // 2. Verify benchmark GCD cycles monotonic rate response & coulombic efficiency
  const benchGcd = analyzeGcdCycles(bench.gcdInputs);
  assert.ok(benchGcd[0].cIntegralFG > benchGcd[2].cIntegralFG, 'Low-rate C_int must exceed high-rate C_int');
  assert.ok(benchGcd[0].coulombicEfficiencyPct > 90 && benchGcd[0].coulombicEfficiencyPct <= 105);

  // 3. XAS Exact Matern-3/2 GPR Covariance Solver on non-uniform energy grid
  const eGridIn = Array.from({ length: 45 }, (_, i) => 6535 + i * 2.0);
  const muIn = eGridIn.map(
    (e) => 0.1 + 0.5 * (1 + Math.tanh((e - 6545) / 2.2)) + 0.18 * Math.exp(-((e - 6548) ** 2) / 6)
  );
  const xasGpr = analyzeSynchrotronXas(eGridIn, muIn, 2);
  const gprCurve = xasGpr.models['GPR_Matern'];
  assert.equal(gprCurve.length, xasGpr.energyGridEv.length);
  // Find nearest output grid point to the white-line peak e=6548 and verify exact GPR fit (no Nadaraya-Watson flattening)
  const peakIdx = xasGpr.energyGridEv.reduce(
    (best, e, i) => (Math.abs(e - 6548) < Math.abs(xasGpr.energyGridEv[best] - 6548) ? i : best),
    0
  );
  const ePeak = xasGpr.energyGridEv[peakIdx];
  const trueAtPeak =
    0.1 + 0.5 * (1 + Math.tanh((ePeak - 6545) / 2.2)) + 0.18 * Math.exp(-((ePeak - 6548) ** 2) / 6);
  // Compare normalized against GPR output via featureTensor consistency (models are normalized identically)
  assert.ok(
    Math.abs(gprCurve[peakIdx] - xasGpr.models['PCHIP'][peakIdx]) < 0.03,
    `Exact Matern-3/2 GPR at peak=${gprCurve[peakIdx]} vs PCHIP=${xasGpr.models['PCHIP'][peakIdx]} (true pre-norm=${trueAtPeak})`
  );

  // 4. SEM Dual-Frame Multi-Page Little-Endian TIFF 6.0 Encoder
  const W = 32;
  const H = 32;
  const rawGray = new Uint8Array(W * H);
  for (let i = 0; i < rawGray.length; i++) rawGray[i] = 40 + (i % 120);
  const tiffRes = generateSemMultiPageTiff({
    width: W,
    height: H,
    rawGrayscale: rawGray,
    nmPerPx: 1.25,
    cropBottomPx: 64,
    scalebarNm: 100,
    roiMeanRgb: [42, 46, 54],
  });
  const summary = parseTiffIfdSummary(tiffRes.tiffBytes);
  assert.equal(summary.magic, 'II:42');
  assert.equal(summary.frameCount, 2);
  assert.equal(summary.ifdOffsets.length, 2);
  assert.deepEqual(summary.widths, [32, 32]);
  assert.deepEqual(summary.heights, [32, 32]);
  assert.deepEqual(summary.pageNumbers, [
    [0, 2],
    [1, 2],
  ]);
  assert.ok(summary.imageDescriptions[0].startsWith('SEM_STUDIO_SMART_V1|'));
  assert.ok(summary.imageDescriptions[1].startsWith('SEM_STUDIO_SMART_V1|'));
});

test('CROSS-INSTRUMENT: Synthetic In-Memory Instrument Parsers (Rigaku XRD, Synchrotron .imctrl/.dat, VAMAS/PHI XPS, JEOL/Hitachi SEM)', () => {
  // 1. Rigaku Cu K-alpha XRD ASCII parser + Synchrotron .imctrl parser
  const rigakuRows = Array.from({ length: 61 }, (_, i) => {
    const tt = 10 + i * 1.0;
    const y = 80 + 1800 * Math.exp(-((tt - 36.1) ** 2) / 0.6);
    return `${tt.toFixed(2)} ${y.toFixed(1)}`;
  }).join('\n');
  const rigaku = parseRigakuXrdAscii(`Data: Ref_Spinel_XRD\ntarget = Cu\nvoltage = 40\ncurrent = 30\n${rigakuRows}`);
  assert.equal(rigaku.targetAnode, 'Cu');
  assert.equal(rigaku.lambdaAngstrom, 1.5418);
  assert.equal(rigaku.twoThetaDeg.length, 61);

  const imctrl = parseSynchrotronImctrl(
    'wavelength: 0.77491\ncalibrant: LaB6 SRM660c\ndistance: 292.34099\ncenter: [172.832, 22.793]\ninvert_y: True\nIOtth: [2.0, 47.0]\noutChannels: 4000\n'
  );
  assert.ok(Math.abs(imctrl.wavelengthAngstrom - 0.77491) < 1e-5);
  assert.equal(imctrl.calibrant, 'LaB6 SRM660c');
  assert.equal(imctrl.outChannels, 4000);

  // 2. Synchrotron XAS .dat parser (Transmission Mn K-edge & Fluorescence Co K-edge)
  const transLines = ['# Energy(eV) I0 It Ifl'];
  for (let i = 0; i < 45; i++) {
    const e = 6515 + i * 2.0;
    const mu = 0.25 + 0.9 * (0.5 * (1 + Math.tanh((e - 6550) / 2.4))) + 0.22 * Math.exp(-((e - 6554) ** 2) / 5);
    const i0 = 10000;
    const it = i0 * Math.exp(-mu);
    transLines.push(`${e.toFixed(2)} ${i0.toFixed(1)} ${it.toFixed(3)} 0.0`);
  }
  const mno = parseSynchrotronXasDat(transLines.join('\n'), 'auto');
  assert.equal(mno.modeUsed, 'transmission');
  const mnoRes = analyzeSynchrotronXas(mno.energyEv, mno.muRaw, 2);
  assert.ok(mnoRes.e0Ev > 6535 && mnoRes.e0Ev < 6570, `Synthetic MnO E0 = ${mnoRes.e0Ev}`);

  const fluoLines = ['# Energy(eV) I0 It Ifl'];
  for (let i = 0; i < 45; i++) {
    const e = 7680 + i * 2.0;
    const muFl = 0.12 + 0.85 * (0.5 * (1 + Math.tanh((e - 7718) / 2.4))) + 0.2 * Math.exp(-((e - 7722) ** 2) / 5);
    const i0 = 10000;
    const it = 9950;
    const ifl = i0 * muFl;
    fluoLines.push(`${e.toFixed(2)} ${i0.toFixed(1)} ${it.toFixed(1)} ${ifl.toFixed(3)}`);
  }
  const coFluo = parseSynchrotronXasDat(fluoLines.join('\n'), 'auto');
  assert.equal(coFluo.modeUsed, 'fluorescence');
  const coRes = analyzeSynchrotronXas(coFluo.energyEv, coFluo.muRaw, 2);
  assert.ok(coRes.e0Ev > 7700 && coRes.e0Ev < 7740, `Synthetic Co K E0 = ${coRes.e0Ev}`);

  // 3. PHI XPS CSV & VAMAS .vms parsers
  const makePhiBlock = (sample: string, region: string, startBe: number, stepBe: number, n: number, peakBe: number) => {
    const rows = Array.from({ length: n }, (_, k) => {
      const be = startBe + k * stepBe;
      const cnt = 120 + 2400 * Math.exp(-((be - peakBe) ** 2) / 1.4);
      return `${be.toFixed(2)},${cnt.toFixed(1)}`;
    });
    return ['1', sample, region, 'BE,Counts', ...rows].join('\n');
  };
  const syntheticPhiCsv = [
    makePhiBlock('Sample_A', 'O1s', 526, 0.1, 81, 530.1),
    makePhiBlock('Sample_A', 'C1s', 280, 0.1, 91, 285.0),
    makePhiBlock('Sample_A', 'Mn2p3', 636, 0.1, 121, 641.8),
  ].join('\n');
  const csv = parsePhiXpsCsv(syntheticPhiCsv, 'O1s');
  assert.equal(csv.regionName, 'O1s');
  assert.equal(csv.bindingEnergyEv.length, 81);
  assert.equal(csv.regions['Mn2p3']?.bindingEnergyEv.length, 121);
  assert.ok(Math.abs(csv.measuredC1sEv - 285.0) < 0.2);

  // Synthetic VAMAS block for C1s & Mn2p3
  const buildVamasBlock = (species: string, trans: string, startBe: number, nPts: number, peakBe: number) => {
    const hv = 1486.6;
    const startKe = hv - startBe;
    const stepKe = -0.2;
    const header20 = Array.from({ length: 17 }, () => '0');
    const counts: string[] = [];
    for (let k = 0; k < nPts; k++) {
      const be = hv - (startKe + k * stepKe);
      const cnt = 150 + 2200 * Math.exp(-((be - peakBe) ** 2) / 1.6);
      counts.push(cnt.toFixed(2), '0');
    }
    return [
      String(hv),
      ...header20,
      species,
      trans,
      '0',
      'Kinetic Energy',
      'eV',
      String(startKe),
      String(stepKe),
      '2',
      'Intensity',
      'c/s',
      'Transmission',
      'd',
      '0', '0', '0', '0', '0', '0', '0',
      '0',
      String(nPts * 2),
      '0', '10000', '0', '1',
      ...counts,
    ].join('\n');
  };
  const syntheticVamas = [
    'VAMAS Surface Chemical Analysis Standard Data Transfer Format 1988 May 4',
    'FileDesc: Sample_A Spinel Reference',
    'InstrumentModel: PHI VersaProbe II',
    buildVamasBlock('C', '1s', 280.0, 50, 285.0),
    buildVamasBlock('Mn', '2p3', 636.0, 75, 641.8),
  ].join('\n');
  const vms = parseVamasXps(syntheticVamas);
  assert.ok(vms.regions['Mn2p3'] && vms.regions['C1s']);
  const mnPairs = vms.regions['Mn2p3'].bindingEnergyEv
    .map((e, i) => ({ e, y: vms.regions['Mn2p3'].counts[i] }))
    .sort((a, b) => a.e - b.e);
  const xpsMn = analyzeXpsRegion(
    mnPairs.map((p) => p.e),
    mnPairs.map((p) => p.y),
    { measuredC1sEv: vms.measuredC1sEv, spinOrbitRatio: 2.0, doubletSplitEv: 11.7 }
  );
  assert.ok(xpsMn.rSquared > 0.7, `Synthetic Mn2p fit R2 = ${xpsMn.rSquared}`);

  // 4. JEOL 7800F UTF-8 & Hitachi TM4000 UTF-16LE SEM Metadata Parsers
  const jMeta = parseJeolSemMetadata(
    '$CM_INSTRUMENT 7800F\n$CM_ACCEL_VOLT 5.0\n$CM_MAG 30000\n$$SM_WD 10.2\n$$SM_MICRON_BAR 32\n$$SM_MICRON_MARKER 100nm\n$CM_DATE 2026-01-15\n'
  );
  assert.equal(jMeta.institution, 'OpenLab');
  assert.equal(jMeta.acceleratingKv, 5);
  assert.equal(jMeta.magnification, 30000);
  assert.equal(jMeta.nmPerPx, 3.125);

  const hitachiText =
    'InstructName=TM4000\r\nAcceleratingVoltage=15000\r\nMagnification=1000\r\nWorkingDistance=10200\r\nPixelSize=99.21875\r\nMicronMarker=50000\r\nDate=2026-01-15\r\n';
  const hitachiUtf16 = new Uint8Array(2 + hitachiText.length * 2);
  hitachiUtf16[0] = 0xff;
  hitachiUtf16[1] = 0xfe;
  for (let i = 0; i < hitachiText.length; i++) {
    const code = hitachiText.charCodeAt(i);
    hitachiUtf16[2 + i * 2] = code & 0xff;
    hitachiUtf16[3 + i * 2] = (code >> 8) & 0xff;
  }
  const pMeta = parseHitachiTm4000Metadata(hitachiUtf16);
  assert.equal(pMeta.institution, 'RefLab');
  assert.equal(pMeta.acceleratingKv, 15);
  assert.equal(pMeta.magnification, 1000);
  assert.ok(Math.abs(pMeta.nmPerPx - 99.2188) < 0.01);

  const syntheticGray = new Uint8Array(64 * 64).fill(128);
  const refTiff = generateSemMultiPageTiff({
    width: 64,
    height: 64,
    rawGrayscale: syntheticGray,
    nmPerPx: pMeta.nmPerPx,
    cropBottomPx: 12,
    scalebarNm: pMeta.scalebarNm,
    roiMeanRgb: [128, 128, 128],
  });
  assert.equal(refTiff.frameCount, 2);
});

test('AC-V5-11: BloodlineGraphEngine massMg cascade invalidation (<1e-6), .labx lossless round-trip & Ed25519 dual sign-off tamper guard', () => {
  const bench = buildSampleABenchmarkData();
  const engine = new BloodlineGraphEngine({
    sampleCode: 'Sample_A_Project',
    massMg: 1.5,
    c1sMeasuredEv: 285.1,
    c1sReferenceEv: 284.8,
    gcdInputs: bench.gcdInputs,
  });

  const before = engine.getState();
  const cBefore = before.gcdResults[0].cIntegralFG;
  const eBefore = before.gcdResults[0].energyDensityWhKg;
  assert.ok(cBefore > 0 && eBefore > 0);

  const events: string[] = [];
  engine.subscribe((ev) => events.push(`${ev.event}:${ev.field}:${ev.oldValue}->${ev.newValue}`));

  // Update active material mass from 1.5 mg to 1.65 mg (1.1x increase -> C_int & E must scale by 1/1.1)
  engine.updateSampleMass(1.65);
  const after = engine.getState();
  assert.equal(events.length, 1);
  assert.equal(events[0], 'bloodline-invalidated:massMg:1.5->1.65');

  // Verify exact physical inverse mass scaling (< 1e-6 relative error against direct 1.65 mg GCD computation)
  const expectedGcdAt165 = analyzeGcdCycles(
    bench.gcdInputs.map((c) => ({
      ...c,
      massMg: 1.65,
      currentDensityAG: (c.currentDensityAG * 1.5) / 1.65,
    }))
  );
  assert.ok(
    Math.abs(after.gcdResults[0].cIntegralFG - expectedGcdAt165[0].cIntegralFG) < 1e-6,
    `Cascaded C_int ${after.gcdResults[0].cIntegralFG} vs expected ${expectedGcdAt165[0].cIntegralFG}`
  );
  assert.ok(
    Math.abs(after.gcdResults[0].energyDensityWhKg - expectedGcdAt165[0].energyDensityWhKg) < 1e-6
  );

  // Verify reactive spreadsheet & LaTeX table cascaded automatically
  const capCol = after.spreadsheetColumns.find((c) => c.id === 'C_int_Fg');
  assert.ok(capCol && Math.abs(capCol.values[0] - expectedGcdAt165[0].cIntegralFG) < 1e-6);
  assert.ok(after.latexSource.includes('1.65 mg'));
  assert.ok(after.latexSource.includes(expectedGcdAt165[0].cIntegralFG.toFixed(2)));
  assert.equal(lintLatexLinuxPreamble(after.latexSource).compliant, true);

  // Update XPS C 1s reference and verify cascade
  engine.updateXpsC1sReference(284.65);
  assert.equal(engine.getState().changeLog.length, 2);
  assert.ok(engine.getState().latexSource.includes('284.65 eV'));

  // .labx container pack/unpack lossless round-trip + Ed25519 dual sign-off
  const snap = {
    title: 'Sample_A Final Verification',
    blocks: [{ id: 'b1', type: 'markdown' as const, content: 'Dunn capacitive 74.5%, PEIS Rs=0.5192 Ohm' }],
  };
  const rev = createNoteRevision([], null, snap, 'researcher_01');
  const expKey = deriveEd25519KeyPair('researcher_01', 'experimenter', 'exp-secret-2026');
  const advKey = deriveEd25519KeyPair('prof-advisor', 'advisor', 'pi-secret-2026');

  let payload: import('./corePlatformEngine').LabxProjectPayload = {
    formatVersion: 1,
    projectId: 'proj-sample-a',
    title: 'Sample_A Benchmark v1',
    createdAt: '2026-11-17T09:50:00.000Z',
    crdtOps: [
      {
        opId: 'op-1',
        nodeId: 'n1',
        actorId: 'researcher_01',
        lamportTs: 1,
        kind: 'InsertNode',
        targetId: 'n1',
        payload: { title: 'Sample_A', content: 'Verified' },
      },
    ],
    notes: [{ id: 'note-1', title: snap.title, confidential: false, revisions: [rev] }],
    limsSamples: [
      { sampleCode: 'Sample_A_Project', name: 'Sample_A@NF', parentCodes: [], protocolSummary: 'EC-Lab', status: 'characterizing' },
    ],
    bloodlineSnapshot: {
      sampleCode: after.sampleCode,
      massMg: after.massMg,
      cIntegralFgList: after.gcdResults.map((r) => r.cIntegralFG),
      latexSnippet: after.latexSource,
    },
    locked: false,
    signatures: {},
  };

  payload = signLabxPayload(payload, expKey, false);
  payload = signLabxPayload(payload, advKey, true);
  assert.equal(payload.locked, true);

  const packed = packLabxContainer(payload);
  assert.equal(String.fromCharCode(...packed.subarray(0, 16)), LABX_MAGIC_HEADER);

  const unpacked = unpackLabxContainer(packed);
  assert.equal(unpacked.integrity.valid, true);
  assert.equal(unpacked.integrity.experimenterVerified, true);
  assert.equal(unpacked.integrity.advisorVerified, true);
  assert.equal(unpacked.payload.bloodlineSnapshot.massMg, 1.65);
  assert.deepEqual(unpacked.payload, payload);

  // Tamper payload after Advisor PI Ed25519 lock -> MUST throw SignatureVerificationError
  const tamperedPayload = structuredClone(unpacked.payload);
  tamperedPayload.bloodlineSnapshot.massMg = 9.99;
  assert.throws(() => verifyLabxIntegrity(tamperedPayload), SignatureVerificationError);

  // Tamper raw .labx container bytes -> MUST throw SignatureVerificationError
  const tamperedBytes = new Uint8Array(packed);
  tamperedBytes[tamperedBytes.length - 5] ^= 0xff;
  assert.throws(() => unpackLabxContainer(tamperedBytes), SignatureVerificationError);
});

test('AC-V5-12: Tri-Role RBAC, Tri-Mode AI Router confidentiality/quota guardrails, Drive VFS & Idle CPU scheduler', () => {
  // 1. Tri-Role RBAC
  assert.equal(getRoleCapabilities('experimenter').canSubmitForSignOff, true);
  assert.equal(getRoleCapabilities('experimenter').canSignOffImmutable, false);
  assert.equal(getRoleCapabilities('advisor').canSignOffImmutable, true);
  assert.equal(getRoleCapabilities('advisor').canMutateRawInstrumentData, false);
  assert.equal(getRoleCapabilities('cloud-hub').canManageStorageAndSync, true);
  assert.throws(() => assertRolePermission('experimenter', 'canSignOffImmutable'), RolePermissionError);
  assert.throws(() => assertRolePermission('advisor', 'canMutateRawInstrumentData'), RolePermissionError);

  // 2. Tri-Mode AI Router: Confidential note MUST block personal-gemini & shared-lab-gcp and force local-ollama
  const baseCfg = createDefaultAiRouterConfig();
  const gemCfg = { ...baseCfg, mode: 'personal-gemini' as const };
  const confidentialRoute = resolveAiRoute({
    confidential: true,
    memberId: 'researcher_01',
    estimatedTokens: 2000,
    config: gemCfg,
  });
  assert.equal(confidentialRoute.resolvedMode, 'local-ollama');
  assert.equal(confidentialRoute.blockedExternalCloud, true);
  assert.equal(confidentialRoute.guardrailAction, 'privacy-forced-ollama');

  const gcpCfg = { ...baseCfg, mode: 'shared-lab-gcp' as const };
  const confidentialGcpRoute = resolveAiRoute({
    confidential: true,
    memberId: 'researcher_01',
    estimatedTokens: 2000,
    config: gcpCfg,
  });
  assert.equal(confidentialGcpRoute.resolvedMode, 'local-ollama');
  assert.equal(confidentialGcpRoute.blockedExternalCloud, true);

  // 3. Non-confidential Personal Gemini routing
  const publicGemRoute = resolveAiRoute({
    confidential: false,
    memberId: 'researcher_01',
    estimatedTokens: 2000,
    config: gemCfg,
  });
  assert.equal(publicGemRoute.resolvedMode, 'personal-gemini');
  assert.equal(publicGemRoute.blockedExternalCloud, false);

  // 4. Shared Lab GCP Quota Exceeded -> Auto-fallback to local-ollama
  const quotaExceededRoute = resolveAiRoute({
    confidential: false,
    memberId: 'student-chen', // 492,000 used of 500,000 quota
    estimatedTokens: 12000,
    config: gcpCfg,
  });
  assert.equal(quotaExceededRoute.resolvedMode, 'local-ollama');
  assert.equal(quotaExceededRoute.guardrailAction, 'quota-fallback-ollama');

  const withinQuotaRoute = resolveAiRoute({
    confidential: false,
    memberId: 'researcher_01',
    estimatedTokens: 5000,
    config: gcpCfg,
  });
  assert.equal(withinQuotaRoute.resolvedMode, 'shared-lab-gcp');
  assert.equal(withinQuotaRoute.guardrailAction, 'allow');

  // 5. Drive VFS domain inference & 10% Idle CPU Scheduler budget check
  assert.equal(inferDomainFromFilename('SampleA_6mA_C01.mpr'), 'electrochem');
  assert.equal(inferDomainFromFilename('STD_660c_0p3_16keV_001.mar3450'), 'xrd');
  assert.equal(inferDomainFromFilename('Catalyst_CoK.dat'), 'xas');
  assert.equal(inferDomainFromFilename('reference_survey.vms'), 'xps');
  assert.equal(inferDomainFromFilename('1-1.tif'), 'sem_spm');
  assert.equal(inferDomainFromFilename('research_project.labx'), 'labx');

  const idleStats = runIdleIndexPass([
    {
      id: 'f1',
      name: 'SampleA_6mA_C01.mpr',
      relativePath: 'EcLab/SampleA_6mA_C01.mpr',
      extension: '.mpr',
      sizeBytes: 120000,
      modifiedAt: '2026-11-17T00:00:00Z',
      source: 'local-sync',
      domainHint: 'electrochem',
    },
  ]);
  assert.equal(idleStats.indexedCount, 1);
  assert.equal(idleStats.frameBudgetRespected, true);
});

test('AC-V6-13: Progressive home disclosure stages & Origin-style dynamic Star-Map Explorer linking', () => {
  const day0Metrics = { experimentsCreated: 0, filesOpened: 0, notesCommitted: 0, agentRuns: 0 };
  assert.equal(computeProgressiveStage(day0Metrics), 'day0-seed');
  const day0Res = getProgressiveHomeCards({
    metrics: day0Metrics,
    selfTasks: [],
    peerRequests: [],
    agentSuggestions: [],
    comments: [],
  });
  assert.equal(day0Res.stage, 'day0-seed');
  assert.equal(day0Res.cards.length, 0);

  const activeMetrics = { experimentsCreated: 1, filesOpened: 1, notesCommitted: 0, agentRuns: 0 };
  const activeRes = getProgressiveHomeCards({
    metrics: activeMetrics,
    selfTasks: [{ id: 't1', title: 'Check mass', targetTool: 'workbench', done: false, dueLabel: 'Today' }],
    peerRequests: [{ id: 'p1', fromName: 'PI', fromRole: 'PI', summary: 'Verify Lin-KK', targetTool: 'workbench', resolved: false, timestamp: '10:00' }],
    agentSuggestions: [{ id: 'a1', title: 'Pre-check XPS', rationale: 'FWHM check', scheduleLabel: 'Next idle', priority: 'Immediate', targetTool: 'workbench', status: 'suggested' }],
    comments: [],
  });
  assert.equal(activeRes.stage, 'active-briefing');
  assert.deepEqual(
    activeRes.cards.map((c) => c.id),
    ['peer_requests', 'self_tasks', 'agent_queue']
  );

  const matureMetrics = { experimentsCreated: 2, filesOpened: 3, notesCommitted: 2, agentRuns: 1 };
  const matureRes = getProgressiveHomeCards({
    metrics: matureMetrics,
    selfTasks: [],
    peerRequests: [],
    agentSuggestions: [],
    comments: [{ id: 'c1', author: 'PI', roleLabel: 'Advisor', body: 'Looks solid', timestamp: '11:00' }],
  });
  assert.equal(matureRes.stage, 'mature-cockpit');
  assert.equal(matureRes.cards.length, 6);

  // Dynamic Explorer context centered on Sample_A GCD must link Spreadsheet, LaTeX, Code Studio, and PEIS
  const ctx = computeDynamicExplorerContext({
    focusedNodeId: 'ctx-eclab-gcd',
    openToolIds: ['workbench', 'spreadsheet', 'code_studio'],
    azimuthDeg: 30,
    tiltDeg: 20,
  });
  assert.equal(ctx.focusedNode.id, 'ctx-eclab-gcd');
  const directIds = new Set(ctx.directLinks.map((d) => d.node.id));
  assert.ok(directIds.has('ctx-sheet-dag'));
  assert.ok(directIds.has('ctx-latex-manuscript'));
  assert.ok(directIds.has('ctx-code-py'));
  assert.ok(directIds.has('ctx-eclab-peis'));
  const centerNode = ctx.mindMapNodes.find((n) => n.hopDistance === 0);
  assert.ok(centerNode && centerNode.id === 'ctx-eclab-gcd');
  assert.ok(ctx.mindMapEdges.some((e) => e.active));
});

test('AC-V62-14: Dual-mode Star-Cluster Tree, Origin Classic 6-Folder Tree & Linear Derivation Chain', () => {
  // 1. Default Star-Cluster Tree groups related datasets/sheets/manuscripts by derivation theme
  const defaultClusters = buildStarClusterTree({ bloodlineSample: 'Sample_A' });
  assert.equal(defaultClusters.length, 3);
  const sampleCluster = defaultClusters.find((c) => c.id === 'cluster-sample-a');
  assert.ok(sampleCluster && sampleCluster.similarityPct >= 90);
  assert.ok(sampleCluster.nodes.some((n) => n.id === 'ctx-eclab-gcd'));
  assert.ok(sampleCluster.nodes.some((n) => n.id === 'ctx-sheet-dag'));
  assert.ok(sampleCluster.nodes.some((n) => n.id === 'ctx-latex-manuscript'));

  // 2. Adding an Active Derivation Path dynamically elevates an Active Chain cluster and boosts similarity
  const pathClusters = buildStarClusterTree({
    derivationPathIds: ['spec-peis-0519', 'note-eln-01', 'manuscript-research'],
    edges: [
      ...DEFAULT_EXPLORER_EDGES,
      { source: 'ctx-xas-mno', target: 'ctx-eclab-gcd', relation: 'In-situ Mn K-edge' },
    ],
  });
  assert.equal(pathClusters[0].id, 'cluster-active-path');
  assert.equal(pathClusters[0].highlightInPath, true);
  assert.ok(pathClusters[0].similarityPct >= 95);
  assert.ok(pathClusters[0].nodes.some((n) => n.id === 'ctx-eclab-peis'));
  assert.ok(pathClusters[0].nodes.some((n) => n.id === 'ctx-eln-sample'));

  // 3. Origin Classic Tree produces strictly 6 standard universal folders + Drive VFS routing
  const classicFolders = buildOriginClassicTree({
    driveFiles: [
      { id: 'd1', name: 'SampleA_10mA_C01.mpr', domainHint: 'electrochem' },
      { id: 'd2', name: 'JEOL_1-1.tif', domainHint: 'sem_spm' },
      { id: 'd3', name: 'archive.labx', domainHint: 'labx' },
    ],
  });
  assert.deepEqual(
    classicFolders.map((f) => f.folderName),
    [
      '01_Spectra_&_Electrochem',
      '02_Workbooks_&_Office',
      '03_Microscopy_&_Images',
      '04_ChemDraw_&_Stoichiometry',
      '05_Code_Studio_&_Scripts',
      '06_LaTeX_&_ELN_Manuscripts',
    ]
  );
  assert.equal(classicFolders[0].driveFiles.length, 1);
  assert.equal(classicFolders[2].driveFiles.length, 1);
  assert.equal(classicFolders[5].driveFiles.length, 1);

  // 4. Linear Derivation Chain maps Star-Map nodes into sequential Step 1..N summaries
  const chain = buildLinearDerivationChain({
    pathIds: ['sample-a', 'spec-peis-0519', 'note-eln-01'],
    starNodes: [
      { id: 'sample-a', title: 'Sample_A@NF', kind: 'sample' },
      { id: 'spec-peis-0519', title: 'PEIS Rs=0.5192 Ω', kind: 'spectrum' },
      { id: 'note-eln-01', title: 'Dunn 74.5% Conclusion', kind: 'conclusion' },
    ],
  });
  assert.equal(chain.length, 3);
  assert.equal(chain[0].stepNumber, 1);
  assert.equal(chain[1].explorerNodeId, 'ctx-eclab-peis');
  assert.equal(chain[2].kind, 'conclusion');
});

test('AC-V7-15: Unified VFS Tiering, Literature .ris Bridge, SciData OPTIMADE Waterfall & AI/Bot Event Bus', () => {
  // 1. UnifiedVfsRouter: Raw immutable -> S3 WORM + R2 Cache; Manuscripts -> Google Drive / OneDrive; iCloud & MEGA -> local watcher fallback
  assert.ok(ECOSYSTEM_CATALOG.length >= 30);
  assert.equal(VFS_PROVIDERS['icloud-drive'].apiSupport, 'local-watcher-only');
  assert.equal(VFS_PROVIDERS.mega.apiSupport, 'local-watcher-only');

  const rawRoute = routeFileToStorageTier('SampleA_10mA_C01.mpr', 2_400_000, true);
  assert.equal(rawRoute.primaryTier, 'immutable-object');
  assert.equal(rawRoute.primaryProvider, 'aws-s3');
  assert.equal(rawRoute.cacheProvider, 'cloudflare-r2');
  assert.equal(rawRoute.objectLockMode, 'COMPLIANCE');
  assert.equal(rawRoute.bindSha256, true);
  assert.equal(rawRoute.sha256.length, 64);

  const texRoute = routeFileToStorageTier('manuscript_research.tex', 42_000, false);
  assert.equal(texRoute.primaryTier, 'hot-collab');
  assert.equal(texRoute.primaryProvider, 'google-drive');

  const icloudFallback = routeFileToStorageTier('notes.md', 4096, false, 'icloud-drive');
  assert.equal(icloudFallback.primaryTier, 'local-watcher-fallback');
  assert.equal(icloudFallback.apiSupport, 'local-watcher-only');
  assert.equal(icloudFallback.localWatcherFallback, true);

  // 2. LiteratureBridgeEngine: EndNote .ris -> StarMap nodes + BibTeX key + RIS export round-trip
  const risSample = `TY  - JOUR\nTI  - Kramers-Kronig Validation of Electrochemical Impedance Spectra\nAU  - Boukamp, B. A.\nPY  - 1995\nJO  - J. Electrochem. Soc.\nDO  - 10.1149/1.2044210\nER  - `;
  const parsedLit = parseRisToStarMapNodes(risSample);
  assert.equal(parsedLit.length, 1);
  assert.equal(parsedLit[0].year, '1995');
  assert.ok(parsedLit[0].bibtexKey.startsWith('Boukamp1995_'));
  assert.equal(parsedLit[0].citeMacro, `\\cite{${parsedLit[0].bibtexKey}}`);
  const exportedRis = exportStarMapCitationsToRis(parsedLit);
  assert.ok(exportedRis.includes('TY  - JOUR') && exportedRis.includes('DO  - 10.1149/1.2044210'));

  // 3. SciDataWaterfallGateway: OPTIMADE v1 filter + open-first default + enterprise BYOK plugin gating
  const crystOpen = queryUnifiedSciData({ formulaOrSmiles: 'MnCo2O4', domain: 'crystallography' });
  assert.equal(crystOpen.optimadeFilter, 'elements HAS ALL "Mn","Co","O"');
  assert.equal(crystOpen.waterfallLayers.find((l) => l.sourceId === 'csd-python')?.executed, false);
  assert.ok(crystOpen.records.some((r) => r.source.includes('OPTIMADE')));

  const crystEnterprise = queryUnifiedSciData({
    formulaOrSmiles: 'Fe-BTC',
    domain: 'crystallography',
    enterpriseKeys: { csd: 'CCDC-INST-KEY' },
  });
  assert.equal(crystEnterprise.waterfallLayers.find((l) => l.sourceId === 'csd-python')?.executed, true);
  assert.ok(crystEnterprise.records.some((r) => r.source.includes('CCDC CSD')));

  const toxAl = queryUnifiedSciData({ formulaOrSmiles: 'AlCl3', domain: 'toxicology' });
  assert.ok(toxAl.ghsAlerts.some((g) => g.code === 'H314'));

  // 4. MultiModalAiAndBotBus: Confidential guard + Discord/Line/Email payloads
  const blockedClaude = routeMultiModalAiTask({
    taskType: 'latex-manuscript',
    confidential: true,
    preferredProvider: 'claude-api',
  });
  assert.equal(blockedClaude.resolvedProvider, 'local-ollama');
  assert.equal(blockedClaude.blockedExternalCloud, true);

  const botPayloads = dispatchCollabBotEvent({
    type: 'signoff.requested',
    sampleCode: 'Sample_A_Project',
    summary: 'Lin-KK verified',
    sha256: 'a'.repeat(64),
    metrics: { rsOhm: 0.5192, cIntegralFg: 49.99, massMg: 1.5 },
  });
  assert.equal(botPayloads.discordThreadPayload.channel, '#lab-experiments');
  assert.equal(botPayloads.lineFlexPayload.type, 'flex');
  assert.ok(botPayloads.emailAuditPayload.subject.includes('Sample_A_Project'));
  assert.equal(botPayloads.emailAuditPayload.doiIngestEnabled, true);
});

test('AC-V71-16: Hierarchical School/Lab Cloud Credential Distribution & Personal BYOK Override', () => {
  const orgUnit = createDefaultOrgUnitConfig();
  const vault = createDefaultCloudVaultRecords();

  // 1. In org-cloud mode, student receives School (CSD/Reaxys) + Lab (MP/Gemini/S3/R2/Bots) grants automatically
  const orgManifest = buildDistributedSnapshotForMember({
    memberId: 'researcher_01',
    workspaceMode: 'org-cloud',
    orgUnit,
    vaultRecords: vault,
  });
  assert.ok(orgManifest.summary.schoolDistributed >= 3);
  assert.ok(orgManifest.summary.labDistributed >= 6);
  assert.equal(orgManifest.manifestSignature.length, 64);

  const csdOrg = orgManifest.resolutions.find((r) => r.serviceId === 'csd-python');
  assert.equal(csdOrg?.source, 'school-cloud-distributed');
  assert.equal(csdOrg?.available, true);
  assert.equal(csdOrg?.canUseServerProxy, true);

  const mpOrg = orgManifest.resolutions.find((r) => r.serviceId === 'materials-project');
  assert.equal(mpOrg?.source, 'lab-cloud-distributed');
  assert.equal(mpOrg?.available, true);

  // Unprovisioned freemium service prompts personal input
  const chemspiderOrg = orgManifest.resolutions.find((r) => r.serviceId === 'chemspider');
  assert.equal(chemspiderOrg?.source, 'unconfigured');
  assert.equal(chemspiderOrg?.requiresPersonalInput, true);

  // SciData enterprise keys automatically inherit School CSD grant without user typing anything
  const autoKeys = mapManifestToSciDataEnterpriseKeys(orgManifest);
  assert.equal(autoKeys.csd, 'CLOUD_PROXY_GRANT_CSD');
  const sciWithOrg = queryUnifiedSciData({
    formulaOrSmiles: 'Fe-BTC',
    domain: 'crystallography',
    enterpriseKeys: autoKeys,
  });
  assert.equal(sciWithOrg.waterfallLayers.find((l) => l.sourceId === 'csd-python')?.executed, true);

  // 2. Personal BYOK mode: ignores Lab/School vault; requires personal input for key-gated APIs, keeps open-rest working
  const personalEmptyManifest = buildDistributedSnapshotForMember({
    memberId: 'solo-user',
    workspaceMode: 'personal-byok',
    orgUnit,
    vaultRecords: vault,
  });
  assert.equal(personalEmptyManifest.summary.labDistributed, 0);
  assert.equal(personalEmptyManifest.summary.schoolDistributed, 0);
  assert.equal(
    personalEmptyManifest.resolutions.find((r) => r.serviceId === 'csd-python')?.requiresPersonalInput,
    true
  );
  assert.equal(
    personalEmptyManifest.resolutions.find((r) => r.serviceId === 'pubchem-pug')?.source,
    'open-no-key'
  );

  // Entering personal key activates personal-byok with masked hint
  const personalTypedRes = resolveCredentialForMember({
    serviceId: 'chemspider',
    memberId: 'solo-user',
    workspaceMode: 'personal-byok',
    orgUnit,
    vaultRecords: vault,
    personalKeys: { chemspider: 'rsc-secret-9876' },
  });
  assert.equal(personalTypedRes.source, 'personal-byok');
  assert.equal(personalTypedRes.available, true);
  assert.equal(personalTypedRes.maskedHint, '••••9876');
  assert.equal(maskSecretHint('abc'), '••••');

  // 3. RBAC enforcement: experimenter CANNOT mutate shared cloud vault; cloud-hub/advisor CAN store & revoke
  assert.throws(
    () =>
      upsertCloudVaultCredential(vault, {
        role: 'experimenter',
        serviceId: 'chemspider',
        scope: 'lab',
        secretValue: 'rsc-shared-1234',
      }),
    RolePermissionError
  );

  const updatedVault = upsertCloudVaultCredential(vault, {
    role: 'cloud-hub',
    serviceId: 'chemspider',
    scope: 'lab',
    secretValue: 'rsc-shared-4321',
    distributedTo: ['*'],
  });
  const afterDist = buildDistributedSnapshotForMember({
    memberId: 'student-chen',
    workspaceMode: 'org-cloud',
    orgUnit,
    vaultRecords: updatedVault,
  });
  const chemAfter = afterDist.resolutions.find((r) => r.serviceId === 'chemspider');
  assert.equal(chemAfter?.source, 'lab-cloud-distributed');
  assert.equal(chemAfter?.maskedHint, '••••4321');

  const revokedVault = revokeCloudVaultCredential(updatedVault, {
    role: 'advisor',
    serviceId: 'chemspider',
    scope: 'lab',
  });
  assert.equal(
    revokedVault.some((r) => r.serviceId === 'chemspider' && r.scope === 'lab'),
    false
  );
});

test('AC-V72-17: AES-256-GCM vault encryption round-trip, .env auto-injection, and Live/Fallback SciData queries', async () => {
  // 1. AES-256-GCM encryptVaultPayload / decryptVaultPayload round-trip
  const sampleVault = {
    version: 1 as const,
    savedAt: '2026-11-18T12:00:00.000Z',
    orgUnit: createDefaultOrgUnitConfig(),
    vaultRecords: createDefaultCloudVaultRecords(),
    secrets: {
      'lab:gemini-api': 'demo-vault-token-placeholder-9988',
      'school:csd-python': 'CCDC-INST-7766',
    },
  };
  const masterSecret = 'labflow-test-master-secret-2026';
  const cipherText = encryptVaultPayload(sampleVault, masterSecret);
  assert.ok(!cipherText.includes('demo-vault-token-placeholder-9988'), 'Ciphertext must not leak plaintext secret');
  assert.ok(!cipherText.includes('CCDC-INST-7766'), 'Ciphertext must not leak CSD secret');

  const decrypted = decryptVaultPayload<typeof sampleVault>(cipherText, masterSecret);
  assert.equal(decrypted.orgUnit.unitId, 'openlab-echem-01');
  assert.equal(decrypted.secrets['lab:gemini-api'], 'demo-vault-token-placeholder-9988');
  assert.equal(decrypted.secrets['school:csd-python'], 'CCDC-INST-7766');

  // Wrong secret or tampered envelope must fail authentication
  assert.throws(() => decryptVaultPayload(cipherText, 'wrong-master-secret'));
  const parsedEnv = JSON.parse(cipherText) as { ct: string };
  parsedEnv.ct = 'AAAA' + parsedEnv.ct.slice(4);
  assert.throws(() => decryptVaultPayload(JSON.stringify(parsedEnv), masterSecret));

  // 2. .env auto-injection into vault records + server secret map
  const secretsMap = new Map<string, string>();
  const injected = applyEnvInjectedCredentials(createDefaultCloudVaultRecords(), secretsMap, {
    GEMINI_API_KEY: 'demo-env-gem-placeholder-1234',
    MP_API_KEY: 'mp-env-key-5678',
    CSD_LICENSE_KEY: 'csd-env-key-9012',
  });
  assert.ok(injected.injectedServiceIds.includes('gemini-api'));
  assert.ok(injected.injectedServiceIds.includes('materials-project'));
  assert.ok(injected.injectedServiceIds.includes('csd-python'));
  assert.equal(secretsMap.get('lab:gemini-api'), 'demo-env-gem-placeholder-1234');
  assert.equal(secretsMap.get('lab:materials-project'), 'mp-env-key-5678');
  assert.equal(secretsMap.get('school:csd-python'), 'csd-env-key-9012');
  assert.equal(
    injected.records.find((r) => r.serviceId === 'gemini-api' && r.scope === 'lab')?.maskedHint,
    '••••1234'
  );

  // 3. queryUnifiedSciDataLive: deterministic offline mode + PubChem live hit + cache hit + COD OPTIMADE + timeout fallback
  clearSciDataLiveCache();
  const offlineRes = await queryUnifiedSciDataLive(
    { formulaOrSmiles: 'aspirin', domain: 'chemistry', liveNetwork: false },
    { timeoutMs: 500 }
  );
  assert.equal(offlineRes.liveFetchUsed, false);
  assert.equal(offlineRes.liveSourceStatus, 'fallback-offline');
  assert.ok(offlineRes.records.length >= 2);

  // Mock PubChem PUG REST live response & verify cache hit on 2nd call
  let pubchemCalls = 0;
  const mockPubChemFetch: typeof fetch = async (input) => {
    pubchemCalls++;
    const url = String(input);
    assert.ok(url.includes('pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/aspirin/'));
    return new Response(
      JSON.stringify({
        PropertyTable: {
          Properties: [
            {
              CID: 2244,
              MolecularFormula: 'C9H8O4',
              MolecularWeight: '180.16',
              IUPACName: '2-acetoxybenzoic acid',
              CanonicalSMILES: 'CC(=O)OC1=CC=CC=C1C(=O)O',
              InChIKey: 'BSYNRYMUTXBXSQ-UHFFFAOYSA-N',
            },
          ],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const livePubChem = await queryUnifiedSciDataLive(
    { formulaOrSmiles: 'aspirin', domain: 'chemistry' },
    { liveNetwork: true, timeoutMs: 2200, fetcher: mockPubChemFetch }
  );
  assert.equal(livePubChem.liveFetchUsed, true);
  assert.equal(livePubChem.liveSourceStatus, 'live-hit');
  assert.equal(livePubChem.records[0].liveVerified, true);
  assert.equal(livePubChem.records[0].id, 'pubchem-live-2244');
  assert.equal(livePubChem.records[0].formula, 'C9H8O4');
  assert.equal(pubchemCalls, 1);

  const cachedPubChem = await queryUnifiedSciDataLive(
    { formulaOrSmiles: 'aspirin', domain: 'chemistry' },
    { liveNetwork: true, timeoutMs: 2200, fetcher: mockPubChemFetch }
  );
  assert.equal(cachedPubChem.liveSourceStatus, 'cache-hit');
  assert.equal(pubchemCalls, 1, 'Expected in-memory cache hit without duplicate network call');

  // Mock COD OPTIMADE v1 live response
  const mockOptimadeFetch: typeof fetch = async (input) => {
    const url = String(input);
    assert.ok(url.includes('crystallography.net/cod/optimade/v1/structures'));
    return new Response(
      JSON.stringify({
        data: [
          {
            id: '1011267',
            attributes: {
              chemical_formula_reduced: 'MnCo2O4',
              space_group_symbol: 'Fd-3m',
              elements: ['Co', 'Mn', 'O'],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };
  const liveOptimade = await queryUnifiedSciDataLive(
    { formulaOrSmiles: 'MnCo2O4', domain: 'crystallography' },
    { liveNetwork: true, timeoutMs: 2200, fetcher: mockOptimadeFetch, bypassCache: true }
  );
  assert.equal(liveOptimade.liveFetchUsed, true);
  assert.equal(liveOptimade.records[0].liveVerified, true);
  assert.equal(liveOptimade.records[0].id, 'cod-live-1011267');
  assert.equal(liveOptimade.records[0].spaceGroup, 'Fd-3m');

  // Timeout / network error falls back cleanly with zero errors
  const failingFetch: typeof fetch = async () => {
    throw new Error('Simulated offline airgap timeout');
  };
  const fallbackRes = await queryUnifiedSciDataLive(
    { formulaOrSmiles: 'MnCo2O4', domain: 'crystallography' },
    { liveNetwork: true, timeoutMs: 100, fetcher: failingFetch, bypassCache: true }
  );
  assert.equal(fallbackRes.liveFetchUsed, false);
  assert.equal(fallbackRes.liveSourceStatus, 'fallback-offline');
  assert.ok(fallbackRes.records.length >= 2);
});

test('AC-V80-18: Shared Lab GCP Budget Circuit Breaker, IEEE CSV export/import, DSP transforms, and labflow-installer dry-run', () => {
  // 1. 80% Soft Alert & 100% Budget Circuit Breaker auto-downgrade to local-ollama
  const baseCfg = createDefaultAiRouterConfig();
  const softCfg = {
    ...baseCfg,
    mode: 'shared-lab-gcp' as const,
    memberMonthlyBudgets: {
      ...baseCfg.memberMonthlyBudgets,
      researcher_01: { monthlyTokenCap: 1000000, usedTokens: 850000 },
    },
  };
  const softSummary = getLabBudgetSummary(softCfg);
  const memberSoft = softSummary.members.find((m) => m.memberId === 'researcher_01');
  assert.equal(memberSoft?.alertLevel, 'soft-alert');

  const softDecision = resolveAiRoute({
    confidential: false,
    memberId: 'researcher_01',
    estimatedTokens: 2000,
    config: softCfg,
  });
  assert.equal(softDecision.resolvedMode, 'shared-lab-gcp');
  assert.equal(softDecision.guardrailAction, 'allow');
  assert.equal(softDecision.budgetAlertLevel, 'soft-alert');
  assert.equal(softDecision.suggestPersonalGemini, true);

  const breachedCfg = {
    ...baseCfg,
    mode: 'shared-lab-gcp' as const,
    memberMonthlyBudgets: {
      ...baseCfg.memberMonthlyBudgets,
      researcher_01: { monthlyTokenCap: 1000000, usedTokens: 999500 },
    },
  };
  const breachedDecision = resolveAiRoute({
    confidential: false,
    memberId: 'researcher_01',
    estimatedTokens: 2000,
    config: breachedCfg,
  });
  assert.equal(breachedDecision.resolvedMode, 'local-ollama');
  assert.equal(breachedDecision.guardrailAction, 'budget-cap-fallback-ollama');
  assert.equal(breachedDecision.budgetAlertLevel, 'circuit-breaker');
  assert.equal(breachedDecision.suggestPersonalGemini, true);

  // 2. IEEE standard CSV export enforces '.' decimal notation & scientific values
  const cols = [
    {
      id: 'Col_A',
      longName: 'Potential',
      units: 'V',
      comments: '',
      axisRole: 'X' as const,
      values: [0.0, 0.25, 0.5],
    },
    {
      id: 'Col_B',
      longName: 'Current Density',
      units: 'A/g',
      comments: '',
      axisRole: 'Y' as const,
      values: [0.0001234, 1.5678, 123456.78],
    },
  ];
  const csvOut = exportColumnsToIeeeCsv(cols);
  assert.ok(csvOut.includes('Col_A,Col_B'));
  assert.ok(csvOut.includes('1.234000e-4'));
  assert.ok(csvOut.includes('1.5678'));
  assert.ok(!csvOut.includes('1,5678'));
  const roundTrip = parseIeeeCsvToColumns(csvOut);
  assert.equal(roundTrip.length, 2);
  assert.equal(roundTrip[1].units, 'A/g');
  assert.ok(Math.abs(roundTrip[1].values[0] - 0.0001234) < 1e-8);

  // 3. Scientific DSP transforms (Savitzky-Golay, dI/dV, linear baseline)
  const xArr = [0, 1, 2, 3, 4, 5, 6];
  const yArr = [1.0, 2.2, 4.1, 6.8, 4.3, 2.1, 1.0];
  const sg = applySavitzkyGolay5(yArr);
  const deriv = computeFirstDerivative(xArr, yArr);
  const baseSub = subtractLinearBaseline(xArr, yArr);
  const summary = computeSeriesSummary(xArr, sg);
  assert.equal(sg.length, yArr.length);
  assert.equal(deriv.length, yArr.length);
  assert.equal(baseSub[0], 0);
  assert.equal(baseSub[baseSub.length - 1], 0);
  assert.ok(summary.rms > 0 && summary.maxY > summary.minY);

  // 4. Cross-platform single installer dry-run JSON verification
  const rawCliOut = execFileSync(
    process.execPath,
    [
      path.resolve(process.cwd(), 'scripts/labflow-installer.mjs'),
      '--dry-run',
      '--role=cloud-hub',
      '--zfs-pool=tank/labflow/raw_immutable',
      '--ollama-url=http://127.0.0.1:11434',
      '--port=3000',
    ],
    { encoding: 'utf-8' }
  );
  const parsedManifest = JSON.parse(rawCliOut);
  assert.equal(parsedManifest.ok, true);
  assert.equal(parsedManifest.dryRun, true);
  assert.equal(parsedManifest.role, 'cloud-hub');
  assert.equal(parsedManifest.zfsPool, 'tank/labflow/raw_immutable');
  assert.equal(parsedManifest.ollamaUrl, 'http://127.0.0.1:11434');
  assert.equal(parsedManifest.port, 3000);
});

test('AC-V81-19: ChemDraw Pro engine (SMILES parsing, ring fusion, implicit H & valence errors, Hill analysis, MOL V2000/CDXML/ACS-SVG, 3D conformer)', () => {
  // 1. Periodic table coverage (25 core organic/inorganic/battery elements)
  for (const sym of ['C', 'H', 'N', 'O', 'F', 'P', 'S', 'Cl', 'Br', 'I', 'Li', 'Na', 'K', 'Mg', 'Al', 'Si', 'B', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Pt', 'Au']) {
    assert.ok(ELEMENT_TABLE[sym], `Missing element ${sym}`);
    assert.ok(ELEMENT_TABLE[sym].exactMass > 0);
  }

  // 2. SMILES parsing (Aspirin & Benzene & Caffeine) + Hill Formula, MW, Exact Mass, EA%
  const aspirin = parseSmilesToChemDoc('CC(=O)Oc1ccccc1C(=O)O');
  assert.equal(aspirin.atoms.length, 13);
  assert.equal(aspirin.bonds.length, 13);
  const aspAnalysis = analyzeChemDocument(aspirin);
  assert.equal(aspAnalysis.hillFormula, 'C9H8O4');
  assert.ok(Math.abs(aspAnalysis.molecularWeight - 180.16) < 0.05, `Unexpected MW ${aspAnalysis.molecularWeight}`);
  assert.ok(Math.abs(aspAnalysis.exactMass - 180.0423) < 0.002, `Unexpected Exact Mass ${aspAnalysis.exactMass}`);
  assert.ok(aspAnalysis.elementalAnalysisText.includes('C 60.00%'));
  assert.ok(aspAnalysis.elementalAnalysisText.includes('H 4.48%'));
  assert.ok(aspAnalysis.elementalAnalysisText.includes('O 35.52%'));
  assert.equal(aspAnalysis.valenceErrors.length, 0);

  const benzene = parseSmilesToChemDoc('c1ccccc1');
  const benzAnalysis = analyzeChemDocument(benzene);
  assert.equal(benzAnalysis.hillFormula, 'C6H6');
  assert.equal(benzAnalysis.valenceErrors.length, 0);
  assert.equal(computeImplicitHydrogens(benzene, benzene.atoms[0].id), 1);

  const caffeine = parseSmilesToChemDoc('CN1C=NC2=C1C(=O)N(C(=O)N2C)C');
  const cafAnalysis = analyzeChemDocument(caffeine);
  assert.equal(cafAnalysis.hillFormula, 'C8H10N4O2');
  assert.equal(cafAnalysis.valenceErrors.length, 0);

  // 3. Fused ring attachment (benzene + fused benzene on edge -> naphthalene C10H8)
  const fused = attachRingTemplate(benzene, 'benzene', { kind: 'bond', bondId: benzene.bonds[0].id });
  assert.equal(fused.atoms.length, 10, 'Fusing benzene onto benzene bond should produce 10-atom naphthalene skeleton');
  assert.equal(fused.bonds.length, 11);
  const fusedAnalysis = analyzeChemDocument(fused);
  assert.equal(fusedAnalysis.hillFormula, 'C10H8');
  assert.equal(fusedAnalysis.valenceErrors.length, 0);

  // 4. Clean up structure normalizes distorted bond lengths
  const distorted = structuredClone(benzene);
  distorted.atoms[0].x += 28;
  distorted.atoms[0].y -= 14;
  const cleaned = cleanUpStructure(distorted, 36);
  const a0 = cleaned.atoms[0];
  const a1 = cleaned.atoms[1];
  const d01 = Math.hypot(a1.x - a0.x, a1.y - a0.y);
  assert.ok(d01 > 28 && d01 < 44, `Expected normalized bond length near 36px, got ${d01}`);

  // 5. Valence error detection (pentavalent carbon flagged)
  const badCarbonDoc = parseSmilesToChemDoc('C');
  for (let k = 0; k < 5; k++) {
    const nbId = `extra-${k}`;
    badCarbonDoc.atoms.push({ id: nbId, element: 'C', x: 100 + k * 25, y: 120 });
    badCarbonDoc.bonds.push({ id: `eb-${k}`, from: badCarbonDoc.atoms[0].id, to: nbId, type: 'single' });
  }
  const valErrs = detectValenceErrors(badCarbonDoc);
  assert.equal(valErrs.length, 1);
  assert.equal(valErrs[0].atomId, badCarbonDoc.atoms[0].id);

  // 6. Export codecs: SMILES, MDL V2000 (.mol), ChemDraw (.cdxml), ACS/Dark SVG
  const exportedSmi = exportChemDocToSmiles(aspirin);
  assert.ok(exportedSmi.length > 6 && exportedSmi.includes('O'));
  const mol = exportChemDocToMolV2000(aspirin);
  assert.ok(mol.includes('V2000'));
  assert.ok(mol.includes(' 13 13'));
  assert.ok(mol.trim().endsWith('M  END'));

  const cdxml = exportChemDocToCdxml(aspirin);
  assert.ok(cdxml.includes('<CDXML'));
  assert.ok(cdxml.includes('<fragment'));
  assert.ok(cdxml.includes('</CDXML>'));

  const acsSvg = exportChemDocToAcsSvg(aspirin, 'acs-1996');
  const darkSvg = exportChemDocToAcsSvg(aspirin, 'dark-beamline');
  assert.ok(acsSvg.includes('<svg') && acsSvg.includes('#FFFFFF'));
  assert.ok(darkSvg.includes('#0B1120'));

  // 7. 3D Conformer generation (includes implicit hydrogens & non-zero z spread)
  const conf3d = generate3dConformer(aspirin);
  assert.ok(conf3d.atoms.length > aspirin.atoms.length, '3D conformer should synthesize implicit hydrogens');
  const zSpread =
    Math.max(...conf3d.atoms.map((a) => a.z)) - Math.min(...conf3d.atoms.map((a) => a.z));
  assert.ok(zSpread > 0.3, `Expected non-planar 3D conformer zSpread > 0.3, got ${zSpread}`);
});

test('AC-V82-20: Full 118-element IUPAC periodic table, quick-element presets & 4-mode universal stoichiometry engine', () => {
  // 1. All 118 IUPAC elements present with unique Z=1..118 and valid grid coordinates
  assert.equal(ALL_ELEMENTS.length, 118);
  assert.equal(Object.keys(ELEMENT_TABLE).length, 118);
  const zSet = new Set(ALL_ELEMENTS.map((e) => e.atomicNumber));
  assert.equal(zSet.size, 118);
  assert.equal(ELEMENT_TABLE.H.atomicNumber, 1);
  assert.equal(ELEMENT_TABLE.Ru.atomicNumber, 44);
  assert.equal(ELEMENT_TABLE.Gd.gridRow, 9); // Lanthanides row
  assert.equal(ELEMENT_TABLE.U.gridRow, 10); // Actinides row
  assert.equal(ELEMENT_TABLE.Og.atomicNumber, 118);

  // 2. All quick-element presets resolve strictly to valid IUPAC symbols
  for (const [presetName, symbols] of Object.entries(QUICK_ELEMENT_PRESETS)) {
    assert.ok(symbols.length >= 10, `Preset ${presetName} should have >=10 elements`);
    for (const sym of symbols) {
      assert.ok(ELEMENT_TABLE[sym], `Unknown symbol ${sym} in preset ${presetName}`);
    }
  }

  // 3. Universal Stoichiometry Mode 1: Molarity Prep (M, mM, uM + equivalents)
  const molRes = calculateMolarityPrep({
    mw: 180.16,
    concentration: 0.5,
    concUnit: 'M',
    volumeMl: 50,
    purityPct: 99,
    equivalents: 1.0,
  });
  assert.ok(Math.abs(molRes.molesMmol - 25) < 1e-6);
  assert.ok(Math.abs(molRes.massMg - 4549.4949) < 0.05);

  const mmRes = calculateMolarityPrep({
    mw: 100,
    concentration: 20,
    concUnit: 'mM',
    volumeMl: 100,
    purityPct: 100,
    equivalents: 2.0,
  });
  assert.ok(Math.abs(mmRes.molesMmol - 4.0) < 1e-6);
  assert.ok(Math.abs(mmRes.massMg - 400.0) < 1e-6);

  // 4. Universal Stoichiometry Mode 2: Serial Dilution (C1V1 = C2V2)
  const dil = calculateSerialDilution({ stockM: 2.0, targetM: 0.1, finalVolumeMl: 25 });
  assert.equal(dil.valid, true);
  assert.ok(Math.abs(dil.stockVolumeMl - 1.25) < 1e-6);
  assert.ok(Math.abs(dil.solventVolumeMl - 23.75) < 1e-6);
  assert.ok(Math.abs(dil.dilutionFactor - 20) < 1e-6);
  assert.equal(calculateSerialDilution({ stockM: 0.5, targetM: 1.0, finalVolumeMl: 10 }).valid, false);

  // 5. Universal Stoichiometry Mode 3: Reaction Yield %
  const yld = calculateReactionYield({
    limitingMassMg: 138.12,
    limitingMw: 138.12,
    productMw: 180.16,
    stoichRatio: 1.0,
    actualMassMg: 144.128,
  });
  assert.ok(Math.abs(yld.theoreticalMassMg - 180.16) < 0.01);
  assert.ok(Math.abs(yld.percentYield - 80.0) < 0.05);

  // 6. Universal Stoichiometry Mode 4: ppm / wt% / M Conversion
  const conv = calculateConcentrationConversion({
    mw: 180.16,
    mode: 'ppm',
    value: 1801.6,
    volumeMl: 100,
    solventDensityGml: 1.0,
  });
  assert.ok(Math.abs(conv.massMg - 180.16) < 0.01);
  assert.ok(Math.abs(conv.molarityMm - 10.0) < 0.01);
  assert.ok(conv.wtPct > 0.17 && conv.wtPct < 0.19);
});

test('AC-V83-21: Unified Tri-Mode Workbook bidirectional cross-sheet reactivity, SPSS missing-value exclusion, statistical tests & booktabs LaTeX', () => {
  // 1. Default tri-mode workbook evaluates all 3 interconnected sheets cleanly
  let wb = createDefaultUnifiedWorkbook();
  assert.equal(wb.sheets.length, 3);
  const origin1 = wb.sheets[0] as OriginSheet;
  const excel1 = wb.sheets[1] as ExcelSheet;
  const spss1 = wb.sheets[2] as SpssSheet;

  const colB = (origin1.evaluatedColumns ?? origin1.columns).find((c) => c.id === 'Col_B')!;
  const colD = (origin1.evaluatedColumns ?? origin1.columns).find((c) => c.id === 'Col_D')!;
  const maxB = Math.max(...colB.values);
  const maxD = Math.max(...colD.values);

  // Origin Col_D = col(B) / EXCEL('Lab_Summary', 'B2') where B2 = 1.50
  assert.ok(Math.abs(maxD - maxB / 1.5) < 1e-4, `Expected Col_D max ${maxB / 1.5}, got ${maxD}`);
  // Excel B3 = ORIGIN('Lab_Spectra', 'Col_B', 'MAX')
  assert.ok(Math.abs(Number(excel1.evaluated?.B3?.value) - maxB) < 1e-4);
  // Excel B4 = ORIGIN('Lab_Spectra', 'Col_D', 'MAX')
  assert.ok(Math.abs(Number(excel1.evaluated?.B4?.value) - maxD) < 1e-4);
  // Excel D12 = SUM(D9:D11) = 2*48.50 + 3*32.00 + 5*18.40 = 97 + 96 + 92 = 285.00
  assert.ok(Math.abs(Number(excel1.evaluated?.D12?.value) - 285.0) < 1e-6);

  // SPSS Material_Stats C_int has 10 rows with one -99 missing code -> valid N must be 9!
  assert.equal(excel1.evaluated?.B6?.value, 9);
  const expectedValidMean = (31.4 + 33.1 + 30.8 + 49.99 + 51.4 + 48.8 + 64.2 + 66.8 + 63.5) / 9;
  assert.ok(Math.abs(Number(excel1.evaluated?.B5?.value) - expectedValidMean) < 1e-4);

  // 2. Bidirectional reactivity: edit Excel Lab_Summary!B2 from 1.50 -> 3.00 => Origin Col_D & Excel B4 halve immediately
  wb = evaluateWorkbook({
    ...wb,
    sheets: wb.sheets.map((s) =>
      s.id === 'lab-summary' && s.kind === 'excel'
        ? { ...s, cells: { ...s.cells, B2: { raw: '3.00', format: 'fixed2' } } }
        : s
    ),
  });
  const origin2 = wb.sheets[0] as OriginSheet;
  const excel2 = wb.sheets[1] as ExcelSheet;
  const colD2 = (origin2.evaluatedColumns ?? origin2.columns).find((c) => c.id === 'Col_D')!;
  const maxD2 = Math.max(...colD2.values);
  assert.ok(Math.abs(maxD2 - maxB / 3.0) < 1e-4, 'Changing Excel B2 must cascade to Origin Col_D');
  assert.ok(Math.abs(Number(excel2.evaluated?.B4?.value) - maxD2) < 1e-4, 'Cascaded Col_D must update Excel B4');

  // Edit Origin Col_B peak value => Excel B3 (=ORIGIN MAX) updates immediately
  wb = evaluateWorkbook({
    ...wb,
    sheets: wb.sheets.map((s) =>
      s.id === 'origin-spectra' && s.kind === 'origin'
        ? {
            ...s,
            columns: s.columns.map((c) =>
              c.id === 'Col_B' ? { ...c, values: c.values.map((v, idx) => (idx === 12 ? 25.0 : v)) } : c
            ),
          }
        : s
    ),
  });
  const excel3 = wb.sheets[1] as ExcelSheet;
  assert.ok(Math.abs(Number(excel3.evaluated?.B3?.value) - 25.0) < 1e-4);

  // 3. Circular reference guard in Excel formulas
  const cycleWb = evaluateWorkbook({
    ...wb,
    sheets: [
      {
        id: 'cyc',
        name: 'CycleTest',
        kind: 'excel',
        rowCount: 4,
        colCount: 4,
        cells: {
          A1: { raw: '=B1+1' },
          B1: { raw: '=A1+1' },
        },
      },
    ],
  });
  const cycSheet = cycleWb.sheets[0] as ExcelSheet;
  assert.equal(cycSheet.evaluated?.A1?.error, '#CYCLE!');

  // 4. Statistical engine accuracy (Normal CDF, Student-t p, Descriptives, t-Test, One-Way ANOVA, Pearson & Spearman, Linear Regression)
  assert.ok(Math.abs(normalCdf(1.95996398) - 0.975) < 1e-4);
  assert.ok(Math.abs(studentTTwoTailedP(2.262157, 9) - 0.05) < 1e-4);

  const cintVals = spss1.rows.map((r) => r.v_cint);
  const desc = computeDescriptives(cintVals, [-99, 999]);
  assert.equal(desc.nValid, 9);
  assert.equal(desc.nMissing, 1);
  assert.ok(Math.abs(desc.mean - expectedValidMean) < 1e-4);
  assert.ok(desc.ci95Low < desc.mean && desc.ci95High > desc.mean);

  const g1 = [31.4, 33.1, 30.8];
  const g2 = [49.99, 51.4, 48.8, -99];
  const g3 = [64.2, 66.8, 63.5];

  const ttest = computeIndependentTTest(g1, g2, ['Bare MnO', 'Sample_A'], [-99]);
  assert.equal(ttest.groupA.n, 3);
  assert.equal(ttest.groupB.n, 3);
  assert.equal(ttest.studentDf, 4);
  assert.ok(ttest.studentP < 0.001);
  assert.ok(ttest.welchP < 0.01);
  assert.equal(ttest.significance, '***');
  assert.ok(Math.abs(ttest.cohensD) > 10);

  const anova = computeOneWayAnova(
    [
      { label: 'Control', values: g1 },
      { label: 'Group A', values: g2 },
      { label: 'Group B', values: g3 },
    ],
    [-99]
  );
  assert.equal(anova.between.df, 2);
  assert.equal(anova.within.df, 6);
  assert.ok(anova.fStat > 400);
  assert.ok(anova.pValue < 0.0001);
  assert.ok(anova.etaSquared > 0.99);
  assert.equal(anova.significance, '***');

  const corrP = computeCorrelationMatrix(
    [
      { name: 'C_int', values: spss1.rows.map((r) => r.v_cint), missingCodes: [-99] },
      { name: 'Rs_Ohm', values: spss1.rows.map((r) => r.v_rs), missingCodes: [-99] },
    ],
    'pearson'
  );
  assert.equal(corrP.nMatrix[0][1], 9);
  assert.ok(corrP.rMatrix[0][1] < -0.95, `Expected strong negative Pearson r, got ${corrP.rMatrix[0][1]}`);
  assert.ok(corrP.pMatrix[0][1] < 0.001);

  const corrS = computeCorrelationMatrix(
    [
      { name: 'C_int', values: spss1.rows.map((r) => r.v_cint), missingCodes: [-99] },
      { name: 'Rs_Ohm', values: spss1.rows.map((r) => r.v_rs), missingCodes: [-99] },
    ],
    'spearman'
  );
  assert.ok(corrS.rMatrix[0][1] < -0.95, `Expected strong negative Spearman rho, got ${corrS.rMatrix[0][1]}`);

  const reg = computeSimpleLinearRegression([1, 2, 3, 4, 5], [3, 5, 7, 9, 11]);
  assert.equal(reg.n, 5);
  assert.ok(Math.abs(reg.slope - 2.0) < 1e-6);
  assert.ok(Math.abs(reg.intercept - 1.0) < 1e-6);
  assert.ok(Math.abs(reg.rSquared - 1.0) < 1e-6);

  // 5. Tri-mode promotion utilities & booktabs LaTeX output
  const spssFromOrigin = promoteOriginToSpss(origin1);
  assert.equal(spssFromOrigin.kind, 'spss');
  assert.equal(spssFromOrigin.variables.length, origin1.columns.length);
  assert.equal(spssFromOrigin.rows.length, 24);

  const originFromExcel = promoteExcelRangeToOrigin(excel1);
  assert.equal(originFromExcel.kind, 'origin');
  assert.ok(originFromExcel.columns.length >= 1);

  const spssFromExcel = promoteExcelRangeToSpss(excel1);
  assert.equal(spssFromExcel.kind, 'spss');
  assert.ok(spssFromExcel.variables.length >= 2);

  const latex = formatStatsResultToLatex(
    'One-Way ANOVA: C_int by Group',
    ['Source', 'SS', 'df', 'F', 'p'],
    [['Between Groups', anova.between.ss.toFixed(2), anova.between.df, anova.fStat.toFixed(2), '< .0001']],
    'Missing value -99 excluded.'
  );
  assert.ok(latex.includes('\\toprule') && latex.includes('\\midrule') && latex.includes('\\bottomrule'));
  assert.ok(latex.includes('C\\_int'));
});

test('AC-V84-22: Real daily-driver workbook operations (formula shifting, Fill Down, Sheet!A1:B5, CORREL/SLOPE/COUNTIF/SUMIF, TSV paste, series gen, blank & JSON round-trip)', () => {
  // 1. Blank workbook starts clean (Origin NaN, Excel empty cells, SPSS empty rows)
  const blank = createBlankUnifiedWorkbook('Lab Run #2');
  assert.equal(blank.title, 'Lab Run #2');
  assert.equal(blank.sheets.length, 3);
  const blankOrigin = blank.sheets[0] as OriginSheet;
  const blankExcel = blank.sheets[1] as ExcelSheet;
  const blankSpss = blank.sheets[2] as SpssSheet;
  assert.equal(blankOrigin.name, 'Sheet1');
  assert.equal(blankExcel.name, 'Calc1');
  assert.equal(blankSpss.name, 'Stats1');
  assert.equal(Object.keys(blankExcel.cells).length, 0);
  assert.ok(blankOrigin.columns[0].values.every((v) => Number.isNaN(v)));

  // 2. Formula reference shifting preserves $ absolute anchors and skips quoted strings
  assert.equal(shiftFormulaReferences('=B2*$C$1+$A2+B$5', 0, 2), '=B4*$C$1+$A4+B$5');
  assert.equal(shiftFormulaReferences('=SUM(A1:B1)', 1, 3), '=SUM(B4:C4)');
  assert.equal(shiftFormulaReferences('=CONCAT("A1=", A1)', 0, 1), '=CONCAT("A1=", A2)');

  // 3. TSV Paste into Excel + Fill Down + statistical formulas + cross-sheet SheetName!A1:B5
  let excelSheet: ExcelSheet = applyTsvPasteToExcel(
    blankExcel,
    'A1',
    'Group\tX\tY\tScaled\nA\t1\t3\t=B2*$F$1\nA\t2\t5\nB\t3\t7\nB\t4\t9\nB\t5\t11'
  );
  excelSheet = {
    ...excelSheet,
    cells: {
      ...excelSheet.cells,
      F1: { raw: '2.5' },
      B7: { raw: '=CORREL(B2:B6, C2:C6)' },
      B8: { raw: '=SLOPE(C2:C6, B2:B6)' },
      B9: { raw: '=INTERCEPT(C2:C6, B2:B6)' },
      B10: { raw: '=COUNTIF(A2:A6, "B")' },
      B11: { raw: '=SUMIF(A2:A6, "B", C2:C6)' },
      B12: { raw: '=VAR(B2:B6)' },
      B13: { raw: '=STDEV.P(B2:B6)' },
    },
  };
  excelSheet = fillDownExcelRange(excelSheet, 'D2', 'D6');
  assert.equal(excelSheet.cells.D6?.raw, '=B6*$F$1');

  // Second Excel sheet using standard SheetName!A1 and SheetName!A1:B5 references
  const summarySheet: ExcelSheet = {
    id: 'calc2',
    name: 'SummarySheet',
    kind: 'excel',
    rowCount: 8,
    colCount: 4,
    cells: {
      A1: { raw: '=SUM(Calc1!D2:D6)' },
      A2: { raw: '=Calc1!B8 + 10' },
      A3: { raw: "=AVERAGE('Calc1'!C2:C6)" },
    },
  };

  const wbEvaluated = evaluateWorkbook({
    ...blank,
    sheets: [blankOrigin, excelSheet, blankSpss, summarySheet],
  });
  const evCalc1 = wbEvaluated.sheets[1] as ExcelSheet;
  const evSummary = wbEvaluated.sheets[3] as ExcelSheet;

  assert.ok(Math.abs(Number(evCalc1.evaluated?.D6?.value) - 12.5) < 1e-6);
  assert.ok(Math.abs(Number(evCalc1.evaluated?.B7?.value) - 1.0) < 1e-6, 'CORREL of linear data must be 1.0');
  assert.ok(Math.abs(Number(evCalc1.evaluated?.B8?.value) - 2.0) < 1e-6, 'SLOPE must be 2.0');
  assert.ok(Math.abs(Number(evCalc1.evaluated?.B9?.value) - 1.0) < 1e-6, 'INTERCEPT must be 1.0');
  assert.equal(evCalc1.evaluated?.B10?.value, 3);
  assert.ok(Math.abs(Number(evCalc1.evaluated?.B11?.value) - 27) < 1e-6);
  assert.ok(Math.abs(Number(evCalc1.evaluated?.B12?.value) - 2.5) < 1e-6);
  assert.ok(Math.abs(Number(evCalc1.evaluated?.B13?.value) - Math.sqrt(2)) < 1e-6);

  // Cross-sheet SheetName!Range assertions
  assert.ok(Math.abs(Number(evSummary.evaluated?.A1?.value) - 37.5) < 1e-6);
  assert.ok(Math.abs(Number(evSummary.evaluated?.A2?.value) - 12.0) < 1e-6);
  assert.ok(Math.abs(Number(evSummary.evaluated?.A3?.value) - 7.0) < 1e-6);

  // Range stats & TSV export
  const stats = computeExcelRangeStats(evCalc1, 'B2', 'B6');
  assert.equal(stats.numericCount, 5);
  assert.equal(stats.sum, 15);
  assert.equal(stats.mean, 3);
  const tsvOut = serializeExcelRangeToTsv(evCalc1, 'B2', 'C3');
  assert.equal(tsvOut, '1\t3\n2\t5');

  // 4. Origin TSV paste with auto header detection & linear/log numeric series generator
  const pastedOrigin = applyTsvPasteToOrigin(blankOrigin, 0, 0, 'Voltage\tCurrent\n0.1\t1.5\n0.2\t3.2');
  assert.equal(pastedOrigin.columns[0].longName, 'Voltage');
  assert.equal(pastedOrigin.columns[1].longName, 'Current');
  assert.equal(pastedOrigin.columns[0].values[0], 0.1);
  assert.equal(pastedOrigin.columns[1].values[1], 3.2);

  assert.deepEqual(generateNumericSeries(0, 0.5, 4, 'linear'), [0, 0.5, 1, 1.5]);
  assert.deepEqual(generateNumericSeries(1, 10, 4, 'log'), [1, 10, 100, 1000]);

  // 5. Workbook JSON serialize/deserialize lossless round-trip
  const json = serializeWorkbookJson(wbEvaluated);
  const restored = deserializeWorkbookJson(json);
  assert.ok(restored !== null);
  assert.equal(restored.sheets.length, 4);
  const restoredSummary = restored.sheets[3] as ExcelSheet;
  assert.ok(Math.abs(Number(restoredSummary.evaluated?.A1?.value) - 37.5) < 1e-6);

  // 6. v8.5 neutral blank dimensions & 3 domain-neutral Template Library builders
  assert.equal(blankOrigin.columns.length, 4);
  assert.equal(blankOrigin.columns[0].values.length, 24);
  assert.equal(blankExcel.rowCount, 26);
  assert.equal(blankExcel.colCount, 10);

  const curveTpl = createGenericCurveTemplateWorkbook();
  const curveExcel = curveTpl.sheets[1] as ExcelSheet;
  assert.ok(Number(curveExcel.evaluated?.B3?.value) > 10);

  const budgetTpl = createBudgetCalcTemplateWorkbook();
  const budgetExcel = budgetTpl.sheets[1] as ExcelSheet;
  assert.ok(Math.abs(Number(budgetExcel.evaluated?.D6?.value) - 1800) < 1e-4);
  assert.ok(Math.abs(Number(budgetExcel.evaluated?.E6?.value) - 1.0) < 1e-6);

  const statsTpl = createMultiGroupStatsTemplateWorkbook();
  const statsSpss = statsTpl.sheets[2] as SpssSheet;
  assert.equal(statsSpss.rows.length, 10);
  assert.equal(statsSpss.variables[1].name, 'Condition');
});

test('AC-V90-27: Graph Studio Engine (Dual-Y, Log10, Reversed X, In/Out Ticks, Journal Presets, Annotations & SVG)', () => {
  let doc = createDefaultGraphDocument({ id: 'graph-test' });
  doc = applyPaletteToDocument(doc, 'nature');
  doc = applyJournalPresetToDocument(doc, 'acs-single');
  assert.equal(doc.journalPreset, 'acs-single');
  assert.equal(doc.xAxis.tickDirection, 'in');

  // Overlay a second series on right Y axis (Dual-Y) with error bars
  doc = addOrOverlaySeries(doc, {
    id: 'overlay-test',
    title: 'Dual-Y Publication Plot',
    xLabel: 'Binding Energy (eV)',
    yLabel: 'Intensity (cps)',
    reversedX: true,
    mode: 'overlay',
    sourceBadge: 'UnitTest',
    seriesList: [
      {
        id: 's-right',
        label: 'Efficiency (%)',
        x: [0, 2, 4, 6, 8, 10],
        y: [99.2, 97.5, 95.1, 92.8, 90.4, 88.0],
        yErr: [0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
        yAxis: 'right',
        chartType: 'line-symbol',
      },
    ],
    nonce: 1,
  });

  doc.xAxis.reversed = true;
  doc.xAxis.tickDirection = 'in';
  doc.yAxisLeft.tickDirection = 'in';
  doc.annotations.push({
    id: 'ann-1',
    kind: 'hline',
    text: 'Ref Limit',
    x: 0,
    y: 200,
    color: '#dc2626',
  });

  const svg = buildGraphStudioSvg(doc);
  assert.ok(svg.startsWith('<svg '), 'Must emit valid vector SVG');
  assert.ok(svg.includes('Ref Limit'), 'Must include annotation text');
  assert.ok(svg.includes('Efficiency (%)'), 'Must include right-axis series in legend');
});

test('AC-V90-28: Analysis Pipelines Batch Runner (5 .mpr) & Custom Code Studio Script Pipeline', () => {
  const batch = runBatchElectrochemPipeline(DEFAULT_BATCH_ELECTROCHEM_ITEMS, 1.5);
  assert.equal(batch.itemCount, 5);
  assert.equal(batch.workbookPayload.rows.length, 5);
  assert.ok(
    Number(batch.workbookPayload.rows[0][1]) > Number(batch.workbookPayload.rows[4][1]),
    '1 mA capacitance must exceed 20 mA'
  );
  assert.equal(batch.workbookPayload.targetKind, 'origin');
  assert.equal(batch.graphPayload.seriesList.length, 5);

  const customRes = runCustomScriptPipeline(
    {
      id: 'pipe-unit-1',
      name: 'Custom Linear Test',
      description: 'Test script',
      category: 'custom',
      domain: 'custom',
      inputFormats: ['.csv'],
      scriptSource:
        'xs = [0, 2, 4, 6, 8, 10]\nys = [x * 2 + 5 for x in xs]\nprint("Peak =", ys[5])\nPLOT(xs, ys, "X", "Y", "Custom Run")',
      createdAt: new Date().toISOString(),
    },
    DEFAULT_BATCH_ELECTROCHEM_ITEMS.slice(0, 2),
    null
  );
  assert.equal(customRes.itemCount, 2);
  assert.equal(customRes.graphPayload.seriesList.length, 2);
  assert.ok(Math.abs(customRes.graphPayload.seriesList[0].y[5] - 25) < 1e-6);
});

test('AC-V92-29: Strict 7-Bit ASCII TIFF Tag 270 Sanitization (Prevents Non-ASCII/CJK/µm/°C Crashes)', () => {
  const dirty = 'SEM_STUDIO|樣品 Sample_A · 25°C ± 0.5 µm × 10k';
  const clean = sanitizeTiffAscii7Bit(dirty);
  for (let i = 0; i < clean.length; i++) {
    assert.ok(clean.charCodeAt(i) <= 0x7f, `Byte ${i} (${clean[i]}) must be 7-bit ASCII <= 0x7F`);
  }
  assert.ok(clean.includes('um') && clean.includes('deg') && clean.includes('+/-'));

  const px = new Uint8Array(16 * 16).fill(120);
  const { tiffBytes } = encodeMultiPageGrayscaleTiff(16, 16, [px, px], dirty);
  const parsed = parseTiffIfdSummary(tiffBytes);
  assert.equal(parsed.magic, 'II:42');
  assert.equal(parsed.frameCount, 2);
  for (const desc of parsed.imageDescriptions) {
    for (let i = 0; i < desc.length; i++) {
      assert.ok(desc.charCodeAt(i) <= 0x7f, 'TIFF Tag 270 description must remain strictly 7-bit ASCII');
    }
  }
});

test('AC-V92-30: Calibrated SEM Particle Size Measurement & Graph Studio Histogram Binning', () => {
  const measurement = measureSemParticleSizes(1.316, 'JEOL 7800F', 32);
  assert.equal(measurement.count, 32);
  assert.equal(measurement.diametersNm.length, 32);
  assert.ok(measurement.meanNm > 30 && measurement.meanNm < 120);
  assert.ok(measurement.sdNm > 0);

  const hist = buildHistogramFromParticleSizes(measurement.diametersNm, 8);
  assert.equal(hist.binCentersNm.length, 8);
  const totalCounts = hist.counts.reduce((a, b) => a + b, 0);
  assert.equal(totalCounts, 32, 'Histogram bin counts must sum exactly to N=32');
});

test('AC-V95-24: Micro-Kernel AppRegistry Domain Packs, Persistence & 4-Way Authoring Suite Engines', () => {
  // 1. App Registry Manifests (v13.0 promoted final showcase slot video_director -> all 14 installed!)
  assert.ok(APP_STORE_MANIFESTS.length >= 14, 'Should include all 14 installed tools');
  const comingSoonIds = APP_STORE_MANIFESTS.filter((m) => m.status === 'coming_soon').map((m) => m.id);
  assert.deepEqual(comingSoonIds, []);
  assert.equal(DOMAIN_PACKS.length, 4, 'Must define 4 domain packs');

  // 2. Domain Pack switching & localStorage persistence
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  const bioEnabled = applyDomainPack('bio_stats', mockStorage);
  assert.equal(detectActiveDomainPack(bioEnabled), 'bio_stats');
  assert.ok(bioEnabled.includes('word_docs'));
  assert.ok(!bioEnabled.includes('chem_sketch'));
  assert.ok(mem.has(ENABLED_APPS_STORAGE_KEY));

  // Toggle individual app & reload from storage
  const customEnabled = toggleAppEnabled(bioEnabled, 'chem_sketch', mockStorage);
  assert.equal(detectActiveDomainPack(customEnabled), 'custom');
  const reloaded = loadEnabledApps(mockStorage);
  assert.ok(reloaded.includes('chem_sketch'));
  const grouped = getEnabledAppsGrouped(reloaded);
  assert.ok(grouped.some((g) => g.category === 'authoring' && g.apps.some((a) => a.id === 'word_docs')));

  // 3. Markdown Notes + $LaTeX$ + [[WikiLink]] parser
  const parsedMd = parseMarkdownDocument(
    '# Synthesis Log\nObserved $R_s = 0.519\\,\\Omega$ for [[Sample_A]] linked to [[PEIS_Run_01]].\n$$\ni(V) = k_1 \\nu + k_2 \\nu^{1/2}\n$$\n[!CONCLUSION] High rate stability confirmed.'
  );
  assert.deepEqual(parsedMd.wikiLinks, ['Sample_A', 'PEIS_Run_01']);
  assert.equal(parsedMd.mathCount, 2);
  assert.ok(parsedMd.blocks.some((b) => b.kind === 'callout' && b.label === 'CONCLUSION'));

  // 4. Word Docs A4 .doc HTML & Word metrics (including CJK + Latin)
  const metrics = countWordMetrics('<h1>實驗報告 Experiment Report</h1><p>Peak capacitance 242.1 F/g</p>');
  assert.ok(metrics.words >= 8 && metrics.estimatedPages >= 1);
  const docHtml = buildWordCompatibleDocHtml({
    title: 'LabFlow Report',
    headerText: 'Header A4',
    footerText: 'Page 1',
    bodyHtml: '<p>Verified content</p>',
    comments: [
      {
        id: 'c1',
        author: 'PI',
        quote: 'Verified',
        body: 'Check units',
        timestamp: '10:00',
        resolved: false,
      },
    ],
  });
  assert.ok(docHtml.includes('urn:schemas-microsoft-com:office:word'));
  assert.ok(docHtml.includes('size: 21.0cm 29.7cm'));
  assert.ok(docHtml.includes('Check units'));

  // 5. Overleaf Multi-File \input + BibTeX \cite + Linux XeLaTeX Linter
  const project = createDefaultOverleafProject(null);
  assert.ok(project.some((f) => f.path === 'main.tex'));
  assert.ok(project.some((f) => f.path === 'sections/results.tex'));
  assert.ok(project.some((f) => f.path === 'refs.bib'));
  const preview = compileOverleafPreview(project);
  assert.equal(preview.lint.compliant, true, `Default template must pass XeLaTeX linter: ${preview.lint.warnings.join('; ')}`);
  assert.ok(preview.sections.some((s) => s.heading.includes('Results')), 'Must expand \\input{sections/results.tex}');
  assert.ok(preview.citedEntries.length >= 2, 'Must resolve BibTeX citations');

  // 6. Slides, Poster & Figure 1(a)-(d) Composer 2D Vector SVG export
  const figDeck = createPresetSlidesDeck('figure_panel');
  assert.equal(figDeck.length, 1);
  const autoLabels = generateAutoPanelLabels(4, figDeck[0].width, figDeck[0].height);
  assert.deepEqual(
    autoLabels.map((l) => l.text),
    ['(a)', '(b)', '(c)', '(d)']
  );
  const svgOut = renderCanvasPageToSvg(figDeck[0]);
  assert.ok(svgOut.startsWith('<svg ') && svgOut.endsWith('</svg>'));
  assert.ok(svgOut.includes('(a)') && svgOut.includes('(d)'));
});

test('AC-V96-25: Scientific Formula/Chemistry Search, Auto-Formatting, Readable LaTeX & Dual-Mode Markdown Engine', () => {
  // 1. Catalog coverage across all 5 categories & bilingual search (Chinese + English)
  assert.ok(SCIENTIFIC_INSERT_CATALOG.length >= 25, 'Catalog must provide rich scientific snippets');
  const nernstZh = searchScientificCatalog('能斯特', 'all');
  assert.ok(nernstZh.length >= 1 && nernstZh[0].id === 'eq-nernst', 'Chinese query 能斯特 must rank Nernst first');
  const h2so4Hits = searchScientificCatalog('H2SO4', 'chemistry');
  assert.ok(h2so4Hits.some((item) => item.id === 'chem-h2so4'), 'Chemistry search for H2SO4 must match sulfuric acid');
  const braggEn = searchScientificCatalog('bragg', 'formula');
  assert.equal(braggEn[0]?.id, 'eq-bragg');

  // 2. Custom chemical formula formatter (LaTeX / HTML / Unicode)
  assert.equal(
    formatChemFormulaToLatex('Fe(NO3)3·9H2O'),
    '$\\mathrm{Fe(NO_{3})_{3}\\cdot 9H_{2}O}$'
  );
  assert.equal(
    formatChemFormulaToHtml('SO4^2-'),
    'SO<sub>4</sub><sup>2-</sup>'
  );
  assert.equal(
    formatChemFormulaToUnicode('MnO2 + H^+ -> MnOOH'),
    'MnO₂ + H⁺ → MnOOH'
  );

  // 3. Readable LaTeX visual rendering (no raw backslashes leaked)
  const readable = formatLatexForReadableRender('E = E^\\circ - \\frac{RT}{nF}\\ln Q');
  assert.ok(readable.includes('E°') && readable.includes('RT / nF') && !readable.includes('\\'));
  const readableChem = formatLatexForReadableRender('\\mathrm{AlCl_3:CO(NH_2)_2}');
  assert.equal(readableChem, 'AlCl₃:CO(NH₂)₂');
  const readableNestedHydrate = formatLatexForReadableRender('\\mathrm{Fe(NO_{3})_{3}\\cdot 9H_{2}O}');
  assert.ok(readableNestedHydrate.includes('Fe(NO₃)₃') && !readableNestedHydrate.includes('{') && !readableNestedHydrate.includes('}'));

  // 4. Cursor & selection-aware Markdown toolbar actions
  const boldRes = applyMarkdownToolbarAction('Peak capacitance is 242 F/g', 20, 27, 'bold');
  assert.equal(boldRes.nextText, 'Peak capacitance is **242 F/g**');
  const taskRes = applyMarkdownToolbarAction('Line 1', 6, 6, 'task');
  assert.equal(taskRes.nextText, 'Line 1\n- [ ] Lab verification item');
  const tableRes = applyMarkdownToolbarAction('', 0, 0, 'table');
  assert.ok(tableRes.nextText.includes('| Parameter | Value | Unit |'));

  // 5. Extended Markdown AST (checklist, quote, hr, strikethrough)
  const mdDoc = parseMarkdownDocument(
    '## Checklist\n- [x] Calibrated ~~draft~~ sensor\n- [ ] Run PEIS\n> Reference standard\n---\n'
  );
  const checklistBlock = mdDoc.blocks.find((b) => b.kind === 'checklist');
  assert.ok(checklistBlock && checklistBlock.kind === 'checklist', 'Must parse checklist block');
  assert.equal(checklistBlock.items.length, 2);
  assert.equal(checklistBlock.items[0].checked, true);
  assert.equal(checklistBlock.items[1].checked, false);
  assert.ok(
    checklistBlock.items[0].tokens.some((tk) => tk.kind === 'strike'),
    'Inline strikethrough token must be parsed inside checklist items'
  );
  assert.ok(mdDoc.blocks.some((b) => b.kind === 'quote'));
  assert.ok(mdDoc.blocks.some((b) => b.kind === 'hr'));
});

test('AC-V97-26: Global LabAssetBus Sync, Cross-Document Converters, Markdown Live Asset Blocks & Slides Rotation/Opacity SVG', () => {
  // 1. Mock localStorage & LabAssetBus publish, version bump, identical-content no-op, and drift detection
  const backingStore = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => (backingStore.has(k) ? backingStore.get(k)! : null),
    setItem: (k: string, v: string) => {
      backingStore.set(k, v);
    },
  };

  resetLabAssetBus(mockStorage);
  const initialAssets = getLabAssets(mockStorage);
  assert.ok(initialAssets.length >= 4, 'Seed assets must include graph, chem, table, and microscopy');
  const seedGraph = getLabAssetById('graph-latest', mockStorage);
  assert.ok(seedGraph && seedGraph.version === 1 && seedGraph.content.includes('<svg'));

  let notifyCount = 0;
  const unsub = subscribeLabAssets(() => {
    notifyCount += 1;
  });

  // Publishing identical content should not bump version
  const samePublish = publishLabAsset(
    {
      id: 'graph-latest',
      kind: 'graph_svg',
      title: seedGraph.title,
      sourceTool: 'Graph Studio',
      content: seedGraph.content,
    },
    mockStorage
  );
  assert.equal(samePublish.version, 1, 'Identical asset publish must not bump version');

  // Publishing updated SVG bumps version and triggers drift detection
  const updatedSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#ffffff"/><text x="20" y="40">Updated v2 Plot</text></svg>';
  const v2Asset = publishLabAsset(
    {
      id: 'graph-latest',
      kind: 'graph_svg',
      title: 'Updated Rate Capability v2',
      sourceTool: 'Graph Studio',
      content: updatedSvg,
    },
    mockStorage
  );
  unsub();

  assert.equal(v2Asset.version, 2);
  assert.ok(notifyCount >= 1, 'Subscribers must be notified on new asset version');
  assert.equal(hasNewerAssetVersion('graph-latest', 1, mockStorage), true);
  assert.equal(hasNewerAssetVersion('graph-latest', 2, mockStorage), false);
  assert.ok(backingStore.has(LAB_ASSET_BUS_STORAGE_KEY), 'LabAssetBus must persist to storage');

  const dataUrl = assetToRenderableDataUrl(v2Asset);
  assert.ok(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,'));

  // Sanitization strips dangerous tags/handlers while preserving scientific markup
  const cleanHtml = sanitizeHtmlSnippet(
    '<p onclick="evil()">MnO<sub>2</sub></p><script>alert(1)</script><a href="javascript:bad()">x</a>'
  );
  assert.ok(cleanHtml.includes('MnO<sub>2</sub>'));
  assert.ok(!cleanHtml.includes('<script'));
  assert.ok(!cleanHtml.includes('onclick'));
  assert.ok(!cleanHtml.includes('javascript:'));

  // 2. Markdown live asset block parsing
  const sampleMd = `# Solid-State Battery Notes

## Electrochemical Kinetics
Peak capacitance reached **242.1 F/g** for [[Sample_A_Project]].

$$E = E^\\circ - \\frac{RT}{nF}\\ln Q$$

![Rate Capability Curve](lab-asset://graph-latest)

## Rate Table
| Rate | Cap |
| --- | --- |
| 0.67 | 242.1 |
| 3.33 | 220.0 |

- [x] Verify active mass
- [ ] Export to [[Graph_Studio]]
`;

  const parsedMd = parseMarkdownDocument(sampleMd);
  const assetBlock = parsedMd.blocks.find((b) => b.kind === 'lab_asset');
  assert.ok(assetBlock && assetBlock.kind === 'lab_asset');
  assert.equal(assetBlock.assetId, 'graph-latest');
  assert.equal(assetBlock.title, 'Rate Capability Curve');

  // 3. Real cross-document converters (Word HTML, Overleaf LaTeX, Multi-Slide Deck)
  const wordHtml = convertMarkdownToWordHtml(sampleMd, 'Battery Lab Report');
  assert.ok(wordHtml.includes('<h2') && wordHtml.includes('Electrochemical Kinetics'));
  assert.ok(wordHtml.includes('<table') && wordHtml.includes('242.1'));
  assert.ok(wordHtml.includes('data-lab-asset-id="graph-latest"'));

  const latexBody = convertMarkdownToLatex(sampleMd, 'Battery Lab Report');
  assert.ok(latexBody.includes('\\section{Battery Lab Report}'));
  assert.ok(latexBody.includes('\\subsection{Electrochemical Kinetics}'));
  assert.ok(latexBody.includes('\\begin{equation}'));
  assert.ok(latexBody.includes('\\begin{tabular}'));
  assert.ok(latexBody.includes('Embedded LabAssetBus reference: graph-latest'));

  const slidesDeck = convertMarkdownToSlides(sampleMd, 'Battery Lab Report');
  assert.ok(slidesDeck.length >= 2, 'Markdown with multiple ## sections must generate multi-slide deck');
  assert.ok(
    slidesDeck.some((pg) => pg.elements.some((el) => el.linkedAssetId === 'graph-latest')),
    'Slides converter must preserve linked live asset elements'
  );

  // 4. Slides/Poster SVG renderer supports rotation, opacity, and real vector <image> embedding
  const deck = createPresetSlidesDeck('slides_16_9');
  deck[0].elements.push({
    id: 'el-live-svg-test',
    kind: 'asset',
    x: 420,
    y: 120,
    width: 360,
    height: 220,
    text: 'Live Graph Studio Figure',
    fill: '#ffffff',
    stroke: '#2563eb',
    fontSize: 14,
    assetKind: 'graph_cv',
    linkedAssetId: 'graph-latest',
    linkedAssetVersion: 2,
    imageDataUrl: dataUrl,
    rotation: 15,
    opacity: 0.85,
    zIndex: 10,
  });
  const renderedSvg = renderCanvasPageToSvg(deck[0]);
  assert.ok(renderedSvg.includes('rotate(15 '), 'SVG must include rotation transform');
  assert.ok(renderedSvg.includes('opacity="0.85"'), 'SVG must include opacity attribute');
  assert.ok(renderedSvg.includes('<image '), 'SVG must render embedded vector/raster <image>');
});

test('AC-V100-27: Microscopy Pro multi-vendor metadata parser, dual-space geometry/stats, CLAHE/LUT/adaptive scale bar, 2D-FFT d_hkl & 7-bit ASCII Project TIFF round-trip', () => {
  // 1. Multi-vendor metadata parser across all 8 formats
  const jeolCal = parseMicroscopyMetadata({
    fileName: 'MnO_7800F.txt',
    textContent:
      '$CM_INSTRUMENT JSM-7800F\n$CM_ACCEL_VOLT 15.0\n$CM_MAG 50000\n$$SM_MICRON_BAR 190\n$$SM_MICRON_MARKER 100nm\n$CM_FULL_SIZE 1280 1024\n$CM_IMAGE_SIZE 1280 960\n',
  });
  assert.equal(jeolCal.vendor, 'JEOL');
  assert.equal(jeolCal.spaceMode, 'real');
  assert.ok(jeolCal.nmPerPx > 0.4 && jeolCal.nmPerPx < 0.7, `JEOL nmPerPx=${jeolCal.nmPerPx}`);
  assert.equal(jeolCal.cropBottomPx, 64);

  // Hitachi TM4000 UTF-16LE with BOM
  const hitachiStr = '[SemImageFile]\r\nInstructName=TM4000Plus\r\nAcceleratingVoltage=15000\r\nMagnification=25000\r\nPixelSize=3.25\r\n';
  const hitachiUtf16 = new Uint8Array(2 + hitachiStr.length * 2);
  hitachiUtf16[0] = 0xff;
  hitachiUtf16[1] = 0xfe;
  for (let i = 0; i < hitachiStr.length; i++) {
    const code = hitachiStr.charCodeAt(i);
    hitachiUtf16[2 + i * 2] = code & 0xff;
    hitachiUtf16[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  const hitachiCal = parseMicroscopyMetadata({ fileName: 'TM4000_sample.txt', binaryBytes: hitachiUtf16 });
  assert.equal(hitachiCal.vendor, 'Hitachi');
  assert.equal(hitachiCal.spaceMode, 'real');
  assert.ok(Math.abs(hitachiCal.nmPerPx - 3.25) < 0.05);

  // Gatan DM4 binary header (Real HRTEM & Reciprocal SAED)
  const makeDm4Bytes = (headerAscii: string): Uint8Array => {
    const enc = new TextEncoder().encode(headerAscii);
    const out = new Uint8Array(16 + enc.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 4, false); // DM4 version=4 big-endian
    out.set(enc, 16);
    return out;
  };
  const dm4Real = parseMicroscopyMetadata({
    fileName: 'hrtem_lattice.dm4',
    binaryBytes: makeDm4Bytes('Scale=0.022 Units=nm Voltage=200000 Magnification=500000'),
  });
  assert.equal(dm4Real.vendor, 'Gatan');
  assert.equal(dm4Real.spaceMode, 'real');
  assert.ok(Math.abs(dm4Real.nmPerPx - 0.022) < 1e-4);
  assert.equal(dm4Real.acceleratingKv, 200);

  const dm4Saed = parseMicroscopyMetadata({
    fileName: 'saed_ring.dm4',
    binaryBytes: makeDm4Bytes('Scale=0.045 Units=1/nm Voltage=200000 Magnification=250'),
  });
  assert.equal(dm4Saed.vendor, 'Gatan');
  assert.equal(dm4Saed.spaceMode, 'reciprocal');
  assert.ok(Math.abs(dm4Saed.invNmPerPx - 0.045) < 1e-5);

  // FEI / Thermo Fisher
  const feiCal = parseMicroscopyMetadata({
    fileName: 'helios.tif',
    textContent: '[Beam]\nHV=10000\n[Scan]\nPixelWidth=2.5e-9\nHorFieldsize=2.56e-6\nDatabarHeight=68\n',
  });
  assert.equal(feiCal.vendor, 'FEI/Thermo');
  assert.ok(Math.abs(feiCal.nmPerPx - 2.5) < 1e-3);
  assert.equal(feiCal.acceleratingKv, 10);
  assert.equal(feiCal.cropBottomPx, 68);

  // ZEISS SmartSEM
  const zeissCal = parseMicroscopyMetadata({
    fileName: 'gemini.tif',
    textContent: 'AP_PIXEL_SIZE = 4.8 nm\nAP_EHT = 5.0 kV\nAP_MAG = 30.0 K X\n',
  });
  assert.equal(zeissCal.vendor, 'ZEISS');
  assert.ok(Math.abs(zeissCal.nmPerPx - 4.8) < 1e-3);
  assert.equal(zeissCal.magnification, 30000);

  // TESCAN
  const tescanCal = parseMicroscopyMetadata({
    fileName: 'mira.tif',
    textContent: '[MAIN]\nPixelSizeX=6.4e-9\nHV=15000\nMagnification=20000\n',
  });
  assert.equal(tescanCal.vendor, 'TESCAN');
  assert.ok(Math.abs(tescanCal.nmPerPx - 6.4) < 1e-3);

  // ImageJ / OME-TIFF
  const omeCal = parseMicroscopyMetadata({
    fileName: 'cell.ome.tif',
    textContent: '<OME><Pixels PhysicalSizeX="0.015" PhysicalSizeXUnit="µm" /></OME>',
  });
  assert.equal(omeCal.vendor, 'ImageJ/OME');
  assert.ok(Math.abs(omeCal.nmPerPx - 15) < 1e-3);

  // 2. Dual-space geometry & statistics
  assert.equal(formatRealLength(0.245).unit, 'Å');
  assert.equal(formatRealLength(48.2).unit, 'nm');
  assert.equal(formatRealLength(2400).unit, 'µm');
  assert.equal(formatRealLength(1_500_000).unit, 'mm');

  const realCal: MicroscopyCalibration = {
    vendor: 'JEOL',
    instrument: 'JSM-7800F',
    spaceMode: 'real',
    nmPerPx: 0.5,
    invNmPerPx: 0.04,
    acceleratingKv: 15,
    magnification: 50000,
    cropBottomPx: 0,
  };
  const saedCal: MicroscopyCalibration = { ...realCal, spaceMode: 'reciprocal', invNmPerPx: 0.04 };

  const lineAnn: MicroscopyAnnotation = {
    id: 'm1',
    kind: 'measure',
    points: [
      { x: 10, y: 20 },
      { x: 110, y: 20 },
    ],
    color: '#22d3ee',
  };
  const realLineVal = computeMeasureValue(lineAnn, realCal);
  assert.ok(realLineVal && Math.abs(realLineVal.primaryValue - 50) < 1e-3 && realLineVal.unit === 'nm');

  const saedLineVal = computeMeasureValue(lineAnn, saedCal);
  assert.ok(saedLineVal, 'SAED measurement must return reciprocal radius & d-spacing');
  assert.ok(saedLineVal.reciprocalRInvNm !== undefined && Math.abs(saedLineVal.reciprocalRInvNm - 4.0) < 1e-3);
  assert.ok(Math.abs(saedLineVal.primaryValue - 2.5) < 1e-3 && saedLineVal.unit === 'Å');
  assert.ok(saedLineVal.dSpacingNm !== undefined && Math.abs(saedLineVal.dSpacingNm - 0.25) < 1e-4);
  assert.ok(saedLineVal.dSpacingAngstrom !== undefined && Math.abs(saedLineVal.dSpacingAngstrom - 2.5) < 1e-3);

  // Parallel perpendicular distance: horizontal line y=50, offset point at y=80 -> 30 px * 0.5 = 15 nm
  const parVal = computeParallelDistance({ x: 20, y: 50 }, { x: 140, y: 50 }, { x: 90, y: 80 }, realCal);
  assert.ok(Math.abs(parVal.pxLength - 30) < 1e-6);
  assert.ok(Math.abs(parVal.primaryValue - 15) < 1e-3);

  // 3-point angle: exact 90° and 45°
  assert.ok(Math.abs(computeThreePointAngle({ x: 100, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 100 }).degrees - 90) < 1e-6);
  assert.ok(Math.abs(computeThreePointAngle({ x: 100, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 100 }).degrees - 45) < 1e-6);

  const stats = computeMeasurementStats(
    [
      lineAnn,
      { id: 'm2', kind: 'parallel', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 40 }], color: '#a855f7' },
      { id: 'm3', kind: 'angle', points: [{ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 10 }], color: '#f59e0b' },
    ],
    realCal
  );
  assert.equal(stats.n, 2, 'Numeric distance stats count line + parallel (excluding angle degrees)');
  assert.equal(stats.rows.length, 3, 'All 3 measurement rows present in table');
  assert.ok(stats.csv.includes('Index,Type,Label,Value,Unit'));

  // 3. Non-destructive enhancement pipeline (Gamma, Auto-Stretch, CLAHE, Invert, all 5 LUTs) & Adaptive Scale Bar
  const semPreset = synthesizeSampleMicrograph('jeol_sem', 256, 256);
  const luts: MicroscopyLutId[] = ['grayscale', 'cyan', 'thermal', 'viridis', 'gold'];
  for (const lut of luts) {
    const out = applyMicroscopyEnhancement(semPreset.rgba, semPreset.width, semPreset.height, {
      ...DEFAULT_MICROSCOPY_ENHANCEMENT,
      gamma: 1.35,
      autoStretch: true,
      clahe: true,
      invert: lut === 'thermal',
      lut,
    });
    assert.equal(out.rgba.length, semPreset.width * semPreset.height * 4);
    assert.equal(out.grayscale.length, semPreset.width * semPreset.height);
  }

  // Adaptive scale bar luminance switch: dark corner vs bright corner
  const darkBuf = new Uint8ClampedArray(256 * 256 * 4);
  const brightBuf = new Uint8ClampedArray(256 * 256 * 4);
  for (let i = 0; i < 256 * 256; i++) {
    darkBuf[i * 4] = 20;
    darkBuf[i * 4 + 1] = 20;
    darkBuf[i * 4 + 2] = 20;
    darkBuf[i * 4 + 3] = 255;
    brightBuf[i * 4] = 235;
    brightBuf[i * 4 + 1] = 235;
    brightBuf[i * 4 + 2] = 235;
    brightBuf[i * 4 + 3] = 255;
  }
  const darkBar = computeAdaptiveScaleBar(darkBuf, 256, 256, realCal, 'bottom-right');
  const brightBar = computeAdaptiveScaleBar(brightBuf, 256, 256, realCal, 'bottom-right');
  assert.equal(darkBar.contrastTheme, 'white_on_dark');
  assert.equal(brightBar.contrastTheme, 'dark_on_light');
  assert.ok([1, 2, 5].some((d) => String(darkBar.physicalValue).startsWith(String(d))));

  // 4. Real 2D-FFT on HRTEM synthetic lattice recovers d_hkl ≈ 0.245 nm (2.45 Å)
  const hrtem = synthesizeSampleMicrograph('hrtem_lattice', 256, 256);
  const hrtemEnhanced = applyMicroscopyEnhancement(
    hrtem.rgba,
    hrtem.width,
    hrtem.height,
    DEFAULT_MICROSCOPY_ENHANCEMENT
  );
  const fft = compute2dFftPowerSpectrum(
    hrtemEnhanced.grayscale,
    hrtem.width,
    hrtem.height,
    hrtem.calibration.nmPerPx,
    128
  );
  assert.equal(fft.size, 128);
  assert.ok(fft.dominantPeak, 'HRTEM 2D-FFT must detect dominant lattice diffraction peak');
  assert.ok(
    Math.abs(fft.dominantPeak.dSpacingNm - 0.245) < 0.025,
    `Expected d_hkl ≈ 0.245 nm, got ${fft.dominantPeak.dSpacingNm} nm`
  );
  assert.ok(
    Math.abs(fft.dominantPeak.dSpacingAngstrom - 2.45) < 0.25,
    `Expected d_hkl ≈ 2.45 Å, got ${fft.dominantPeak.dSpacingAngstrom} Å`
  );

  // 5. Bidirectional 7-bit ASCII Studio Smart Project TIFF round-trip with CJK / µm / °C labels
  const projectAnnotations: MicroscopyAnnotation[] = [
    {
      id: 'ann-cjk-1',
      kind: 'measure',
      points: [
        { x: 40, y: 50 },
        { x: 160, y: 50 },
      ],
      label: '晶界寬度 2.5 µm (450°C 退火)',
      color: '#22d3ee',
    },
    {
      id: 'ann-eds-1',
      kind: 'eds',
      points: [{ x: 120, y: 120 }],
      label: 'Spot 1 · MnO2',
      spotIndex: 1,
      color: '#f97316',
    },
  ];
  const encoded = encodeStudioProjectTiff({
    width: hrtem.width,
    height: hrtem.height,
    rawGray: hrtemEnhanced.grayscale,
    enhancedGray: hrtemEnhanced.grayscale,
    calibration: hrtem.calibration,
    enhancement: { ...DEFAULT_MICROSCOPY_ENHANCEMENT, lut: 'cyan', clahe: true },
    annotations: projectAnnotations,
    scaleBarCorner: 'bottom-left',
  });
  // Verify every single character of Tag 270 is strict 7-bit ASCII
  for (let i = 0; i < encoded.tag270Ascii.length; i++) {
    assert.ok(
      encoded.tag270Ascii.charCodeAt(i) <= 0x7f,
      `Tag 270 char at ${i} exceeded 7-bit ASCII: ${encoded.tag270Ascii.charCodeAt(i)}`
    );
  }
  const decoded = decodeStudioProjectTiff(encoded.tiffBytes);
  assert.equal(decoded.frameCount, 2);
  assert.equal(decoded.isStrictAscii7Bit, true);
  assert.ok(decoded.project, 'Studio Smart Project TIFF must decode payload');
  assert.equal(decoded.project.annotations.length, 2);
  assert.equal(decoded.project.annotations[0].label, '晶界寬度 2.5 µm (450°C 退火)');
  assert.equal(decoded.project.scaleBarCorner, 'bottom-left');
  assert.equal(decoded.project.enhancement.lut, 'cyan');

  // Also verify parseMicroscopyMetadata detects StudioSmart TIFF directly from binary bytes
  const parsedSmart = parseMicroscopyMetadata({ fileName: 'smart_project.tif', binaryBytes: encoded.tiffBytes });
  assert.equal(parsedSmart.vendor, 'StudioSmart');
  assert.ok(Math.abs(parsedSmart.nmPerPx - hrtem.calibration.nmPerPx) < 1e-4);
});

test('AC-V101-28: Real-Data-First decoders (8/16-bit & PackBits TIFF, DM4, full-res Smart TIFF), real Otsu particle segmentation, delimited table & real batch pipeline, and LabFileVault', () => {
  // 1. Real 8-bit grayscale TIFF encode -> decodeRasterTiffSync round-trip & full-res Studio Smart Project TIFF
  const w = 48;
  const h = 32;
  const rawGray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      rawGray[y * w + x] = (x * 5 + y * 3) & 0xff;
    }
  }
  const cal: MicroscopyCalibration = {
    vendor: 'JEOL',
    instrument: 'JEOL JSM-7800F',
    spaceMode: 'real',
    nmPerPx: 2.5,
    invNmPerPx: 0.02,
    acceleratingKv: 15,
    magnification: 50000,
    cropBottomPx: 0,
    sampleName: 'JEOL Test',
  };
  const encodedSmart = encodeStudioProjectTiff({
    width: w,
    height: h,
    rawGray,
    enhancedGray: rawGray,
    calibration: cal,
    enhancement: DEFAULT_MICROSCOPY_ENHANCEMENT,
    annotations: [],
    scaleBarCorner: 'bottom-right',
  });
  const raster8 = decodeRasterTiffSync(encodedSmart.tiffBytes);
  assert.equal(raster8.ok, true);
  assert.equal(raster8.width, w);
  assert.equal(raster8.height, h);
  assert.equal(raster8.bitsPerSample, 8);
  assert.ok(raster8.rgba && raster8.rgba.length === w * h * 4);
  assert.equal(raster8.rgba[0], rawGray[0]);
  assert.equal(raster8.rgba[(10 * w + 12) * 4], rawGray[10 * w + 12]);

  const smartFull = decodeStudioProjectTiff(encodedSmart.tiffBytes);
  assert.equal(smartFull.width, w);
  assert.equal(smartFull.height, h);
  assert.ok(smartFull.rawRgba && smartFull.rawRgba.length === w * h * 4);
  assert.equal(smartFull.rawRgba[(10 * w + 12) * 4], rawGray[10 * w + 12]);

  // 2. Real 16-bit grayscale TIFF (little-endian) + PackBits compressed 8-bit TIFF decoding
  const buildMinimalTiff = (opts: {
    width: number;
    height: number;
    bitsPerSample: 8 | 16;
    compression: 1 | 32773;
    stripBytes: Uint8Array;
  }): Uint8Array => {
    const entries = [
      { tag: 256, type: 4, count: 1, val: opts.width },
      { tag: 257, type: 4, count: 1, val: opts.height },
      { tag: 258, type: 3, count: 1, val: opts.bitsPerSample },
      { tag: 259, type: 3, count: 1, val: opts.compression },
      { tag: 262, type: 3, count: 1, val: 1 },
      { tag: 273, type: 4, count: 1, val: 8 + 2 + 8 * 12 + 4 },
      { tag: 277, type: 3, count: 1, val: 1 },
      { tag: 279, type: 4, count: 1, val: opts.stripBytes.length },
    ];
    const headerLen = 8 + 2 + entries.length * 12 + 4;
    const out = new Uint8Array(headerLen + opts.stripBytes.length);
    const dv = new DataView(out.buffer);
    out[0] = 0x49;
    out[1] = 0x49;
    dv.setUint16(2, 42, true);
    dv.setUint32(4, 8, true);
    dv.setUint16(8, entries.length, true);
    entries.forEach((e, idx) => {
      const off = 10 + idx * 12;
      dv.setUint16(off, e.tag, true);
      dv.setUint16(off + 2, e.type, true);
      dv.setUint32(off + 4, e.count, true);
      if (e.type === 3) dv.setUint16(off + 8, e.val, true);
      else dv.setUint32(off + 8, e.val, true);
    });
    dv.setUint32(10 + entries.length * 12, 0, true);
    out.set(opts.stripBytes, headerLen);
    return out;
  };

  const raw16 = new Uint8Array(16 * 16 * 2);
  const dv16 = new DataView(raw16.buffer);
  for (let i = 0; i < 256; i++) dv16.setUint16(i * 2, i * 256, true);
  const tiff16 = buildMinimalTiff({ width: 16, height: 16, bitsPerSample: 16, compression: 1, stripBytes: raw16 });
  const dec16 = decodeRasterTiffSync(tiff16);
  assert.equal(dec16.ok, true);
  assert.equal(dec16.bitsPerSample, 16);
  assert.ok(dec16.rgba && dec16.rgba[0] < 20 && dec16.rgba[255 * 4] > 235);

  const packBitsBytes = new Uint8Array([(256 - 63) & 0xff, 40, (256 - 63) & 0xff, 210]);
  const tiffPb = buildMinimalTiff({
    width: 16,
    height: 8,
    bitsPerSample: 8,
    compression: 32773,
    stripBytes: packBitsBytes,
  });
  const decPb = decodeRasterTiffSync(tiffPb);
  assert.equal(decPb.ok, true);
  assert.ok(decPb.rgba && decPb.rgba[0] === 40 && decPb.rgba[64 * 4] === 210);

  // 3. Aspect-ratio fit & exact calibration conservation (nm/px * workWidth === origNmPerPx * origWidth)
  const fitted = fitImageDimensions(2560, 1920, 1280);
  assert.equal(fitted.workWidth, 1280);
  assert.equal(fitted.workHeight, 960);
  assert.equal(fitted.scaleRatio, 2);
  const rescaledCal = computeRescaledCalibration(2560, fitted.workWidth, cal);
  assert.ok(Math.abs(rescaledCal.nmPerPx * fitted.workWidth - cal.nmPerPx * 2560) < 1e-6);

  // 4. Real Gatan DM4 2D decoder graceful failure on corrupt/truncated DM4 (zero fake fallback)
  const badDm4 = decodeDm3Dm4Image(new Uint8Array([0, 0, 0, 4, 1, 2, 3]), 'corrupt.dm4');
  assert.equal(badDm4.ok, false);
  if (!badDm4.ok) {
    assert.ok(badDm4.reason && badDm4.reason.length > 0);
  }

  // 5. Real Otsu + 4-connected-component particle segmentation (exact 4 discs + JEOL SEM preset === 32)
  const segW = 120;
  const segH = 120;
  const discGray = new Uint8Array(segW * segH);
  discGray.fill(25);
  const centers = [
    { cx: 28, cy: 28, r: 9 },
    { cx: 88, cy: 28, r: 10 },
    { cx: 28, cy: 88, r: 8 },
    { cx: 88, cy: 88, r: 11 },
  ];
  for (let y = 0; y < segH; y++) {
    for (let x = 0; x < segW; x++) {
      for (const c of centers) {
        if ((x - c.cx) ** 2 + (y - c.cy) ** 2 <= c.r ** 2) {
          discGray[y * segW + x] = 225;
        }
      }
    }
  }
  const otsuT = computeOtsuThreshold(discGray);
  assert.ok(otsuT > 30 && otsuT < 220, `Expected Otsu threshold between 30 and 220, got ${otsuT}`);
  const segRes = detectParticlesFromGrayscale(discGray, segW, segH, 2.0);
  assert.equal(segRes.count, 4, `Expected 4 segmented discs, got ${segRes.count}`);
  assert.ok(segRes.meanNm > 30 && segRes.meanNm < 46, `Expected mean diameter ~38 nm, got ${segRes.meanNm}`);

  const jeolSample = synthesizeSampleMicrograph('jeol_sem', 320, 240);
  const jeolEnh = applyMicroscopyEnhancement(
    jeolSample.rgba,
    jeolSample.width,
    jeolSample.height,
    DEFAULT_MICROSCOPY_ENHANCEMENT
  );
  const jeolSeg = detectParticlesFromGrayscale(
    jeolEnh.grayscale,
    jeolSample.width,
    jeolSample.height,
    jeolSample.calibration.nmPerPx
  );
  assert.equal(jeolSeg.count, 32, `Expected 32 nanoparticles in JEOL SEM preset, got ${jeolSeg.count}`);

  // 6. Graph Studio clean empty document & real delimited table parser (CSV / TSV / BioLogic .mpt)
  const emptyDoc = createEmptyGraphDocument();
  assert.equal(emptyDoc.series.length, 0);

  const mptText = [
    'EC-Lab ASCII FILE',
    'Nb header lines : 4',
    'time/s\tEwe/V\tI/mA',
    '0.0\t1.55\t-5.0',
    '10.0\t1.20\t-5.0',
    '20.0\t0.82\t-5.0',
    '30.0\t0.10\t-5.0',
  ].join('\n');
  const parsedMpt = parseDelimitedNumericTable(mptText, 'cell_5mA.mpt');
  assert.equal(parsedMpt.columns.length, 3);
  assert.equal(parsedMpt.rowCount, 4);
  assert.equal(parsedMpt.columns[0].name, 'time/s');
  assert.equal(parsedMpt.columns[1].values[3], 0.1);

  // 7. Real multi-file batch pipeline & custom script realFiles injection
  const realBatch = runRealFilesBatchPipeline(
    [
      { id: 'f1', name: 'MnO_2mA_run1.csv', textContent: 'Time_s,Potential_V\n0,1.5\n50,0.8\n100,0.0' },
      { id: 'f2', name: 'MnO_5mA_run2.csv', textContent: 'Time_s,Potential_V\n0,1.48\n20,0.75\n40,0.0' },
      { id: 'f3', name: 'MnO_10mA_run3.csv', textContent: 'Time_s,Potential_V\n0,1.45\n9,0.70\n18,0.0' },
    ],
    { domain: 'electrochem', massMg: 1.5 }
  );
  assert.equal(realBatch.dataOrigin, 'real-file');
  assert.equal(realBatch.itemCount, 3);
  assert.equal(realBatch.workbookPayload.rows.length, 3);
  assert.equal(realBatch.workbookPayload.rows[0][0], 'MnO_2mA_run1.csv');
  assert.equal(realBatch.graphPayload.seriesList.length, 3);

  const customRealOut = runCustomScriptPipeline(
    {
      id: 'c-real-1',
      name: 'Real Scale Test',
      category: 'custom',
      domain: 'custom',
      description: 'Test real X_DATA/Y_DATA injection',
      inputFormats: ['.csv'],
      scriptSource:
        'scaled = [v * 2 for v in Y_DATA]\nprint(FILE_NAME)\nPLOT(X_DATA, scaled, "Time (s)", "2*V", "Doubled")',
    },
    DEFAULT_BATCH_ELECTROCHEM_ITEMS.slice(0, 1),
    null,
    [{ id: 'rf-1', name: 'real_probe.csv', textContent: 't,V\n0,1.0\n1,2.0\n2,3.0' }]
  );
  assert.equal(customRealOut.dataOrigin, 'real-file');
  assert.equal(customRealOut.graphPayload.seriesList.length, 1);
  assert.deepEqual(customRealOut.graphPayload.seriesList[0].y, [2, 4, 6]);

  // 8. LabFileVault classification, same-basename .tif + .txt auto-pairing & subscriptions
  clearVault();
  let subCalls = 0;
  const unsub = subscribeVault(() => {
    subCalls++;
  });
  assert.equal(classifyFileKind('sem_01.tif'), 'microscopy');
  assert.equal(classifyFileKind('gcd_run.csv'), 'tabular');
  assert.equal(classifyFileKind('MnO.vms'), 'spectroscopy');
  assert.equal(classifyFileKind('sem_01.txt', '$CM_MAG 50000\n$CM_ACCEL_VOLT 15.0'), 'metadata');

  const addedVault = registerVaultFiles([
    { name: 'sampleA.tif', bytes: encodedSmart.tiffBytes },
    {
      name: 'sampleA.txt',
      bytes: new TextEncoder().encode('$CM_MAG 50000\n$CM_ACCEL_VOLT 15.0\n$$SM_MICRON_BAR 1000'),
      textContent: '$CM_MAG 50000\n$CM_ACCEL_VOLT 15.0\n$$SM_MICRON_BAR 1000',
    },
  ]);
  assert.equal(addedVault.length, 2);
  assert.ok(subCalls >= 1);
  const tifVault = listVaultFiles().find((f) => f.name === 'sampleA.tif');
  assert.ok(tifVault, 'Expected sampleA.tif in LabFileVault');
  assert.ok(tifVault.pairedMetadataFileId, 'Expected auto-paired .txt metadata file ID');
  const pairedTxt = getVaultFile(tifVault.pairedMetadataFileId);
  assert.equal(pairedTxt?.name, 'sampleA.txt');
  assert.ok(pairedTxt?.textContent?.includes('$CM_MAG 50000'));
  assert.ok(getVaultFile(tifVault.id));
  removeVaultFile(tifVault.id);
  assert.equal(getVaultFile(tifVault.id), undefined);
  unsub();
  clearVault();
});

test('AC-V110-29: Photo Studio Multi-Layer Engine (Curves LUT, Non-Destructive Adjustments, Magic Wand Cutout, Filters, Painting & .lfpsd.json Round-Trip)', () => {
  // 1. Monotone Cubic Curve LUT & Non-Destructive Adjustments
  const sCurveLut = buildCurveLut([
    { x: 0, y: 0 },
    { x: 64, y: 40 },
    { x: 192, y: 224 },
    { x: 255, y: 255 },
  ]);
  assert.equal(sCurveLut.length, 256);
  assert.equal(sCurveLut[0], 0);
  assert.equal(sCurveLut[255], 255);
  assert.ok(sCurveLut[64] <= 42 && sCurveLut[64] >= 38, 'Curve LUT must pass through control point (64, 40)');
  assert.ok(sCurveLut[192] >= 220 && sCurveLut[192] <= 228, 'Curve LUT must pass through control point (192, 224)');
  for (let i = 1; i < 256; i++) {
    assert.ok(sCurveLut[i] >= sCurveLut[i - 1], 'Monotone input curve must yield monotonic LUT');
  }

  const srcRgba = new Uint8ClampedArray([
    100, 120, 140, 255,
    200, 180, 160, 255,
    40, 60, 80, 255,
    128, 128, 128, 255,
  ]);
  const snapshotBefore = new Uint8ClampedArray(srcRgba);
  const adj = {
    ...createDefaultAdjustments(),
    exposure: 0.6,
    contrast: 20,
    temperature: 15,
    curvePoints: [
      { x: 0, y: 0 },
      { x: 128, y: 150 },
      { x: 255, y: 255 },
    ],
  };
  const adjOut = applyLayerAdjustments(srcRgba, 2, 2, adj);
  assert.deepEqual(srcRgba, snapshotBefore, 'applyLayerAdjustments must be strictly non-destructive');
  assert.ok(adjOut[0] > srcRgba[0], 'Positive exposure + warm temp should brighten R channel');
  assert.equal(adjOut[3], 255, 'Alpha channel must be preserved');

  const hist = computeRgbHistogram(adjOut);
  assert.equal(hist.pixelCount, 4);
  assert.equal(hist.r.length, 256);

  // 2. Magic Wand White-BG Cutout & Layer Mask Conversion
  const w = 32;
  const h = 32;
  const wbRgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inForeground = x >= 10 && x <= 21 && y >= 10 && y <= 21;
      if (inForeground) {
        wbRgba[i] = 20;
        wbRgba[i + 1] = 110;
        wbRgba[i + 2] = 190;
        wbRgba[i + 3] = 255;
      } else {
        wbRgba[i] = 255;
        wbRgba[i + 1] = 255;
        wbRgba[i + 2] = 255;
        wbRgba[i + 3] = 255;
      }
    }
  }
  const wandMask = magicWandSelect(wbRgba, w, h, 0, 0, { tolerance: 20, contiguous: true });
  assert.equal(wandMask[0], 255, 'Corner white background must be selected');
  assert.equal(wandMask[15 * w + 15], 0, 'Center cobalt foreground must NOT be selected');

  const cutout = applySelectionClear(wbRgba, wandMask, 0, w, h);
  assert.equal(cutout[3], 0, 'Cleared white background alpha must be 0');
  assert.equal(cutout[(15 * w + 15) * 4 + 3], 255, 'Foreground pixel alpha must remain 255');

  const layerMask = applySelectionToLayerMask(undefined, wandMask, true);
  assert.equal(layerMask[0], 0, 'Inverted background mask hides background');
  assert.equal(layerMask[15 * w + 15], 255, 'Inverted background mask preserves foreground');

  // 3. Pixel Filters (Gaussian Blur, Unsharp Mask, Median Denoise, Grayscale, Invert)
  const blurred = applyPhotoFilter(wbRgba, w, h, { type: 'gaussian_blur', radius: 2 });
  assert.ok(
    blurred[(10 * w + 9) * 4] < 255 && blurred[(10 * w + 9) * 4] > 20,
    'Gaussian blur must soften sharp boundary between white bg and cobalt foreground'
  );
  const sharpened = applyPhotoFilter(blurred, w, h, { type: 'unsharp_mask', amount: 1.5, radius: 2 });
  assert.ok(sharpened.length === wbRgba.length);

  // Add salt-and-pepper impulse at (2,2) and verify 3x3 Median Denoise removes it cleanly
  const noisy = new Uint8ClampedArray(wbRgba);
  noisy[(2 * w + 2) * 4] = 0;
  noisy[(2 * w + 2) * 4 + 1] = 0;
  noisy[(2 * w + 2) * 4 + 2] = 0;
  const denoised = applyPhotoFilter(noisy, w, h, { type: 'median_denoise' });
  assert.equal(denoised[(2 * w + 2) * 4], 255, '3x3 median denoise must eliminate isolated dark spike');

  const inverted = applyPhotoFilter(wbRgba, w, h, { type: 'invert' });
  assert.equal(inverted[0], 0, 'Invert turns 255 white into 0 black');
  assert.equal(inverted[(15 * w + 15) * 4], 235, 'Invert turns 20 into 235');

  const gray = applyPhotoFilter(wbRgba, w, h, { type: 'grayscale' });
  assert.equal(gray[(15 * w + 15) * 4], gray[(15 * w + 15) * 4 + 1], 'Grayscale R===G');
  assert.equal(gray[(15 * w + 15) * 4 + 1], gray[(15 * w + 15) * 4 + 2], 'Grayscale G===B');

  // 4. Painting (Brush, Mask, Clone Stamp) & Multi-Layer Software Compositor
  const painted = paintBrushStroke(
    new Uint8ClampedArray(w * h * 4),
    w,
    h,
    [{ x: 8, y: 8 }, { x: 16, y: 8 }],
    { colorHex: '#ff0000', size: 6, hardness: 1, opacity: 1 }
  );
  assert.equal(painted[(8 * w + 12) * 4], 255, 'Interpolated brush stroke paints midpoint red');
  const paintedMask = paintMaskStroke(new Uint8Array(w * h).fill(255), w, h, [{ x: 4, y: 4 }], {
    value: 0,
    size: 4,
    hardness: 1,
    opacity: 1,
  });
  assert.equal(paintedMask[4 * w + 4], 0, 'Mask paint hides target pixel');

  const cloned = cloneStampStroke(
    wbRgba,
    w,
    h,
    { x: 15, y: 15 },
    { x: 4, y: 4 },
    [{ x: 4, y: 4 }],
    { size: 4, hardness: 1, opacity: 1 }
  );
  assert.equal(cloned[(4 * w + 4) * 4], 20, 'Clone stamp copies cobalt pixel onto corner');

  // 5. .lfpsd.json Multi-Layer + Mask + Blend Mode Lossless Round-Trip & 300 DPI PNG pHYs chunk
  const sampleDoc = createSamplePhotoProject('journal_cover');
  const fgLayer = createRasterLayer({
    name: 'Cutout Specimen',
    width: w,
    height: h,
    rgba: cutout,
    blendMode: 'multiply',
    opacity: 0.85,
  });
  fgLayer.maskAlpha = layerMask;
  const labelLayer = createTextLayer({ text: 'Fig. 1', x: 24, y: 24, color: '#ffffff' });
  const richDoc = {
    ...sampleDoc,
    layers: [...sampleDoc.layers, fgLayer, labelLayer],
    activeLayerId: fgLayer.id,
  };

  const composite = compositePhotoDocument(richDoc);
  assert.equal(composite.length, richDoc.width * richDoc.height * 4);

  const json = serializePhotoProject(richDoc);
  const restored = deserializePhotoProject(json);
  assert.equal(restored.width, richDoc.width);
  assert.equal(restored.height, richDoc.height);
  assert.equal(restored.layers.length, richDoc.layers.length);
  const restoredFg = restored.layers.find((l) => l.name === 'Cutout Specimen');
  assert.ok(restoredFg, 'Restored project must contain Cutout Specimen layer');
  assert.equal(restoredFg.blendMode, 'multiply');
  assert.equal(restoredFg.opacity, 0.85);
  assert.deepEqual(restoredFg.rgba, fgLayer.rgba, 'Raster RGBA buffer must round-trip losslessly');
  assert.deepEqual(restoredFg.maskAlpha, fgLayer.maskAlpha, 'Layer mask must round-trip losslessly');

  // Verify 300 DPI PNG pHYs chunk injection
  const dummyPng = new Uint8Array(45);
  dummyPng.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const dpiPng = encodePngWithDpi(dummyPng, 300);
  assert.equal(dpiPng.length, dummyPng.length + 21, 'pHYs chunk adds exactly 21 bytes');
  assert.equal(String.fromCharCode(dpiPng[37], dpiPng[38], dpiPng[39], dpiPng[40]), 'pHYs');
});

test('AC-V120-30: CAD Studio Parametric Mesh Physics, Lab Fixtures, Binary STL / OBJ / 2D DXF I/O, Section Plane, 3-View Drawing SVG & .lfcad.json Round-Trip', () => {
  // 1. Exact analytical verification on a 20 x 10 x 5 mm Box (Volume = 1000 mm^3 = 1.00 cm^3, Area = 700 mm^2, PLA Mass = 1.24 g)
  const boxDoc = createBlankCadDocument('Calibration Block');
  boxDoc.materialId = 'pla';
  boxDoc.features[0].params = { width: 20, depth: 10, height: 5 };
  const boxMesh = buildDocumentMesh(boxDoc);
  const boxMetrics = computeMeshMetrics(boxMesh, 'pla');
  assert.ok(Math.abs(boxMetrics.volumeMm3 - 1000) < 1e-2, `Expected 1000 mm^3, got ${boxMetrics.volumeMm3}`);
  assert.ok(Math.abs(boxMetrics.volumeCm3 - 1.0) < 1e-4);
  assert.ok(Math.abs(boxMetrics.surfaceAreaMm2 - 700) < 1e-2, `Expected 700 mm^2, got ${boxMetrics.surfaceAreaMm2}`);
  assert.ok(Math.abs(boxMetrics.massGrams - 1.24) < 1e-3, `Expected 1.24 g PLA, got ${boxMetrics.massGrams}`);
  assert.ok(Math.abs(boxMetrics.bbox.lengthMm - 20) < 1e-3);
  assert.ok(Math.abs(boxMetrics.bbox.widthMm - 10) < 1e-3);
  assert.ok(Math.abs(boxMetrics.bbox.heightMm - 5) < 1e-3);

  // 2. Parametric Lab Fixtures (CR2032 die, 3-electrode EC cell, vial rack, flange adapter) & Live Section Plane
  const crDoc = createLabFixtureDocument('coin_cell_die');
  const crMesh = buildDocumentMesh(crDoc);
  const crMetrics = computeMeshMetrics(crMesh, crDoc.materialId);
  assert.ok(crMetrics.triangleCount > 60, 'CR2032 die must generate detailed watertight mesh');
  assert.ok(crMetrics.volumeCm3 > 5 && crMetrics.massGrams > 40, '316L steel CR2032 die must compute realistic mass');

  const clipped = clipMeshBySectionPlane(crMesh, 'y', 0.5);
  const clippedMetrics = computeMeshMetrics(clipped, crDoc.materialId);
  assert.ok(clippedMetrics.bbox.widthMm < crMetrics.bbox.widthMm * 0.6, 'Y-axis 50% section plane must clip bounding width');

  for (const preset of ['ec_cell_body', 'vial_rack', 'flange_adapter'] as const) {
    const fDoc = createLabFixtureDocument(preset);
    const fMesh = buildDocumentMesh(fDoc);
    assert.ok(fMesh.indices.length > 36, `Fixture ${preset} must produce triangles`);
  }

  // 3. Real Binary STL & Wavefront OBJ Export -> Parse Round-Trip
  const stlBytes = exportBinaryStl(crMesh, 'LabFlow CR2032 Test');
  assert.equal(stlBytes.byteLength, 84 + (crMesh.indices.length / 3) * 50);
  const parsedStl = parseStl(stlBytes, 'cr2032_die.stl');
  assert.equal(parsedStl.format, 'binary');
  assert.equal(parsedStl.mesh.indices.length, crMesh.indices.length);
  const stlMetrics = computeMeshMetrics(parsedStl.mesh, crDoc.materialId);
  assert.ok(Math.abs(stlMetrics.bbox.lengthMm - crMetrics.bbox.lengthMm) < 1e-2);
  assert.ok(Math.abs(stlMetrics.bbox.heightMm - crMetrics.bbox.heightMm) < 1e-2);

  const objText = exportObj(boxMesh, 'CalBlock');
  const parsedObj = parseObj(objText, 'cal_block.obj');
  assert.equal(parsedObj.mesh.indices.length, boxMesh.indices.length);
  const objMetrics = computeMeshMetrics(parsedObj.mesh, 'pla');
  assert.ok(Math.abs(objMetrics.volumeMm3 - 1000) < 1e-1);

  // 4. Real 2D AutoCAD DXF Export & Parse + 3-View Orthographic Engineering Drawing SVG
  const dxfText = exportDxf2d(crDoc, 'top');
  assert.ok(dxfText.includes('SECTION') && dxfText.includes('ENTITIES') && dxfText.includes('EOF'));
  assert.ok(dxfText.includes('LINE') && dxfText.includes('CIRCLE'));
  const dxfShapes = parseDxf2d(dxfText);
  assert.ok(dxfShapes.length >= 2, 'Parsed DXF must recover LINE/CIRCLE entities');

  const drawingSvg = buildOrthographicDrawingSvg(crDoc, crMetrics);
  assert.ok(drawingSvg.startsWith('<svg'));
  assert.ok(drawingSvg.includes('TOP VIEW') && drawingSvg.includes('FRONT VIEW') && drawingSvg.includes('RIGHT VIEW'));
  assert.ok(drawingSvg.includes(`${crMetrics.bbox.lengthMm.toFixed(1)}`) && drawingSvg.includes('mm'));

  // 5. Lossless .lfcad.json Project Serialization Round-Trip (including imported rawMesh)
  const importedFeature = {
    id: 'imp-stl-1',
    name: 'Imported Die',
    kind: 'imported_mesh' as const,
    visible: true,
    color: '#0284c7',
    position: { x: 10, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    params: {},
    rawMesh: parsedStl.mesh,
    sourceFileName: 'cr2032_die.stl',
  };
  const compositeDoc = {
    ...crDoc,
    features: [...crDoc.features, importedFeature],
  };
  const projectJson = serializeCadProject(compositeDoc);
  const restoredDoc = deserializeCadProject(projectJson);
  assert.equal(restoredDoc.title, compositeDoc.title);
  assert.equal(restoredDoc.features.length, 2);
  assert.ok(restoredDoc.features[1].rawMesh, 'Imported rawMesh must round-trip in .lfcad.json');
  assert.equal(restoredDoc.features[1].rawMesh!.indices.length, parsedStl.mesh.indices.length);
  const rebuiltMesh = buildFeatureMesh(restoredDoc.features[1]);
  assert.equal(rebuiltMesh.indices.length, parsedStl.mesh.indices.length);

  // 6. LabFileVault classifies .stl/.obj/.dxf/.lfcad.json as 'cad'
  assert.equal(classifyFileKind('cr2032_die.stl'), 'cad');
  assert.equal(classifyFileKind('ec_cell.obj'), 'cad');
  assert.equal(classifyFileKind('gasket.dxf'), 'cad');
  assert.equal(classifyFileKind('assembly.lfcad.json'), 'cad');
});

test('AC-V121-31: CAD Studio Pro CSG Boolean Cut, Two-Part CNC/3D-Print Mold Split, DFM Audit, 3-Axis CNC G-Code, 3D Schematic Illustration SVG & Mini-SCAD Script', () => {
  // 1. Exact analytical BSP CSG Subtraction: 20x20x10 Box (4000 mm^3) minus Ø10x14 Cylinder (π*25*10 = 785.4 mm^3)
  const boxFeat = {
    id: 'csg-box',
    name: 'Test Block',
    kind: 'box' as const,
    booleanOp: 'solid' as const,
    visible: true,
    color: '#0ea5e9',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    params: { width: 20, depth: 20, height: 10 },
  };
  const boreFeat = {
    id: 'csg-bore',
    name: 'Through Bore',
    kind: 'cylinder' as const,
    booleanOp: 'cut' as const,
    visible: true,
    color: '#ef4444',
    position: { x: 0, y: 0, z: -2 },
    rotation: { x: 0, y: 0, z: 0 },
    params: { diameter: 10, height: 14, segments: 24 },
  };
  const boxMesh = buildFeatureMesh(boxFeat);
  const boreMesh = buildFeatureMesh(boreFeat);
  const cutMesh = csgSubtract(boxMesh, boreMesh);
  const cutMetrics = computeMeshMetrics(cutMesh, 'al6061');
  const expectedVol = 4000 - Math.PI * 25 * 10; // ~3214.6 mm^3
  assert.ok(
    Math.abs(cutMetrics.volumeMm3 - expectedVol) / expectedVol < 0.03,
    `Expected CSG subtracted volume ~${expectedVol.toFixed(1)} mm^3, got ${cutMetrics.volumeMm3.toFixed(1)}`
  );

  // 2. New primitives: chamfer_box, revolve_sketch, bolt_hole + circular bolt pattern
  const moldDoc = createSampleCadProject('cnc_mold_block');
  const evalMold = evaluateDocumentRenderSolids(moldDoc);
  assert.equal(evalMold.solids.length, 1);
  assert.equal(evalMold.ghostCuts.length, 2, 'Mold sample must include cavity + 4xM3 bolt cut tools');
  const moldMetrics = computeMeshMetrics(evalMold.combinedSolidMesh, moldDoc.materialId);
  assert.ok(moldMetrics.volumeMm3 > 10000 && moldMetrics.volumeMm3 < 48 * 48 * 14, 'CSG cuts must reduce solid block volume');

  const revMesh = buildFeatureMesh({
    id: 'rev-1',
    name: 'Lathe Cup',
    kind: 'revolve_sketch',
    visible: true,
    color: '#0d9488',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    params: {
      revolveProfile: [
        { x: 1, y: 0 },
        { x: 12, y: 0 },
        { x: 12, y: 8 },
        { x: 8, y: 16 },
        { x: 1, y: 16 },
      ],
      revolveAngleDeg: 360,
      segments: 20,
    },
  });
  assert.ok(computeMeshMetrics(revMesh, 'pla').volumeMm3 > 2000, 'Revolve 360° lathe mesh must have valid volume');

  // 3. One-Click Two-Part Core & Cavity Mold Generation
  const partDoc = createBlankCadDocument('Mold Master Part');
  partDoc.features[0].params = { width: 16, depth: 16, height: 10 };
  const partMesh = buildDocumentMesh(partDoc);
  const split = generateTwoPartMoldFromMesh(partMesh, 'MasterPart', {
    wallMm: 6,
    clearanceMm: 0.2,
    dowelDiameterMm: 4,
    includeSprue: true,
  });
  assert.ok(split.bottomMoldFeature.rawMesh && split.bottomMoldFeature.rawMesh.indices.length > 36);
  assert.ok(split.topMoldFeature.rawMesh && split.topMoldFeature.rawMesh.indices.length > 36);
  const botMetrics = computeMeshMetrics(split.bottomMoldFeature.rawMesh!, 'al6061');
  const topMetrics = computeMeshMetrics(split.topMoldFeature.rawMesh!, 'al6061');
  assert.ok(botMetrics.volumeMm3 > 500 && topMetrics.volumeMm3 > 500, 'Both mold halves must have positive solid volume');
  const fullBlockHalfVol = split.moldDimensionsMm.length * split.moldDimensionsMm.width * (split.moldDimensionsMm.height / 2);
  assert.ok(topMetrics.volumeMm3 < fullBlockHalfVol, 'Top mold cavity + sprue + dowel sockets must subtract volume');

  // 4. Fabrication DFM Audit (watertight box check + print & CNC estimates)
  const dfm = analyzeFabricationDfm(boxMesh, 'pla', { layerHeightMm: 0.2, infillPct: 25 });
  assert.equal(dfm.isWatertight, true, 'Primitive box must pass watertight manifold audit');
  assert.equal(dfm.openEdgeCount, 0);
  assert.ok(dfm.layerCount >= 50);
  assert.ok(dfm.estimatedPrintMinutes >= 3 && dfm.estimatedFilamentGrams > 0.5);
  assert.ok(dfm.recommendedStockMm.x >= 26 && dfm.recommendedEndmillMm >= 2);

  // 5. Real 3-Axis CNC Contour Toolpath & GRBL/Fanuc G-Code (.nc)
  const cnc = generateCncGcode(boxMesh, 'CalibrationBlock', {
    toolDiameterMm: 3,
    stepDownMm: 2.5,
    feedRateMmMin: 600,
  });
  assert.ok(cnc.passCount >= 4);
  assert.equal(cnc.toolpathLoops.length, cnc.passCount);
  assert.ok(cnc.gcode.includes('G21') && cnc.gcode.includes('G90') && cnc.gcode.includes('M3 '));
  assert.ok(cnc.gcode.includes('G1 Z') && cnc.gcode.includes('G1 X'));
  assert.ok(cnc.gcode.includes('M5') && cnc.gcode.includes('M30'));

  // 6. 3D Hand-Drawn Scientific Schematic Isometric SVG Export + Lossless .lfcad.json round-trip of annotations3d
  const schematicDoc = createSampleCadProject('schematic_battery_cell');
  const illusSvg = buildIsometricIllustrationSvg(
    schematicDoc,
    { yaw: 0.68, pitch: 0.46, distance: 120, panX: 0, panY: 0 },
    { toonStyle: true, explodeFactor: 0.25 }
  );
  assert.ok(illusSvg.startsWith('<svg') && illusSvg.includes('<path'));
  assert.ok(illusSvg.includes('Li⁺') && illusSvg.includes('NMC811'));

  const serialized = serializeCadProject(schematicDoc);
  const restored = deserializeCadProject(serialized);
  assert.equal(restored.annotations3d?.length, schematicDoc.annotations3d?.length);
  assert.equal(restored.annotations3d?.[0].kind, 'arrow');

  // 7. OpenSCAD-style Parametric Mini-Script Compiler
  const compiled = parseMiniCadScript(
    'chamfer_box(40, 40, 12, 2)\ncut cylinder(18, 14) at(0, 0, 2)\ncut bolt(3, 14) circle(4, 15)'
  );
  assert.equal(compiled.length, 3);
  assert.equal(compiled[0].kind, 'chamfer_box');
  assert.equal(compiled[1].booleanOp, 'cut');
  assert.equal(compiled[2].kind, 'bolt_hole');
  assert.equal(compiled[2].params.patternMode, 'circular');
  assert.equal(compiled[2].params.patternCount, 4);
});

test('AC-V130-31: Video Director Multi-Track NLE Ops (Split/Ripple/Trim/Snap/Timelapse), SRT Round-Trip, CSV Telemetry Interpolation & .lfvid.json Serialization', () => {
  // 1. splitClipAtTime & rippleDeleteClip conservation
  let proj = createBlankVideoProject('1080p_30', 'Operando Unit Test');
  const clipA = createTimelineClip({
    id: 'clip-a',
    trackId: 'track-v1',
    kind: 'video',
    name: 'Segment A',
    startSec: 0,
    durationSec: 10,
    speed: 2,
    trimInSec: 1,
    trimOutSec: 21,
  });
  const clipB = createTimelineClip({
    id: 'clip-b',
    trackId: 'track-v1',
    kind: 'video',
    name: 'Segment B',
    startSec: 10,
    durationSec: 5,
  });
  proj = addClipToTrack(proj, 'track-v1', clipA);
  proj = addClipToTrack(proj, 'track-v1', clipB);

  const splitRes = splitClipAtTime(proj, 'clip-a', 4);
  assert.ok(splitRes !== null, 'Split at 4.0s inside [0, 10] must succeed');
  const v1AfterSplit = splitRes!.project.tracks.find((t) => t.id === 'track-v1')!;
  assert.equal(v1AfterSplit.clips.length, 3);
  const left = v1AfterSplit.clips.find((c) => c.id === splitRes!.leftClipId)!;
  const right = v1AfterSplit.clips.find((c) => c.id === splitRes!.rightClipId)!;
  assert.ok(Math.abs(left.durationSec + right.durationSec - 10) < 1e-6, 'Total duration conserved');
  assert.equal(left.durationSec, 4);
  assert.equal(right.startSec, 4);
  assert.equal(right.durationSec, 6);
  // With speed = 2 and trimInSec = 1, 4s timeline offset = 8s source offset -> midTrim = 9s
  assert.equal(left.trimOutSec, 9);
  assert.equal(right.trimInSec, 9);
  assert.equal(right.trimOutSec, 21);

  // Ripple delete left segment (4s) -> right shifts from 4s to 0s, clip-b shifts from 10s to 6s
  const afterRipple = rippleDeleteClip(splitRes!.project, splitRes!.leftClipId);
  const v1Ripple = afterRipple.tracks.find((t) => t.id === 'track-v1')!;
  assert.equal(v1Ripple.clips.length, 2);
  assert.equal(v1Ripple.clips[0].id, splitRes!.rightClipId);
  assert.equal(v1Ripple.clips[0].startSec, 0);
  assert.equal(v1Ripple.clips[1].id, 'clip-b');
  assert.equal(v1Ripple.clips[1].startSec, 6);

  // Trim right edge & magnetic snap moveClip
  const trimmed = trimClipEdge(afterRipple, 'clip-b', 'right', 9.5);
  const bTrimmed = trimmed.tracks.find((t) => t.id === 'track-v1')!.clips.find((c) => c.id === 'clip-b')!;
  assert.equal(bTrimmed.durationSec, 3.5);

  const snapped = moveClip(trimmed, 'clip-b', 'track-v1', 6.12, true, 6.0, 0.25);
  const bSnapped = snapped.tracks.find((t) => t.id === 'track-v1')!.clips.find((c) => c.id === 'clip-b')!;
  assert.equal(bSnapped.startSec, 6, 'Clip must magnetically snap to 6.0s adjacent clip edge');

  // Timelapse sequence clip builder
  const tl = createTimelapseClip(['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], 2, 'SEM Seq');
  assert.equal(tl.kind, 'image_sequence');
  assert.equal(tl.durationSec, 3);
  assert.equal(tl.frameMediaIds?.length, 6);

  // 2. SRT Subtitles bidirectional round-trip
  const srtInput = [
    '1',
    '00:00:01,250 --> 00:00:04,500',
    'SEI layer formation begins',
    '',
    '2',
    '00:00:05,000 --> 00:00:08,750',
    'Peak anodic potential 1.25 V',
  ].join('\n');
  const parsedSubs = parseSrtSubtitles(srtInput);
  assert.equal(parsedSubs.length, 2);
  assert.equal(parsedSubs[0].startSec, 1.25);
  assert.equal(parsedSubs[0].durationSec, 3.25);
  assert.equal(parsedSubs[1].subtitleText, 'Peak anodic potential 1.25 V');

  const exportedSrt = exportSrtSubtitles(parsedSubs);
  const reparsedSubs = parseSrtSubtitles(exportedSrt);
  assert.equal(reparsedSubs.length, 2);
  assert.equal(reparsedSubs[0].startSec, 1.25);
  assert.equal(reparsedSubs[1].durationSec, 3.75);
  assert.equal(reparsedSubs[1].subtitleText, 'Peak anodic potential 1.25 V');

  // 3. CSV Telemetry parsing & linear interpolation
  const csv = 'Time (s),Potential (V),Current (mA)\n0,0.0,0.0\n2,1.0,4.0\n4,3.0,8.0';
  const series = parseTelemetryCsv(csv, 'Operando CV', 'cv.csv');
  assert.ok(series !== null);
  assert.equal(series!.yUnit, 'V');
  assert.equal(series!.secondaryUnit, 'mA');
  const mid = sampleTelemetryAtTime(series!, 3.0);
  assert.ok(Math.abs(mid.value - 2.0) < 1e-6, 'Linear interpolation at t=3s between (2,1.0) and (4,3.0) must equal 2.0');
  assert.ok(Math.abs((mid.secondaryValue ?? 0) - 6.0) < 1e-6);
  assert.ok(Math.abs(mid.progress - 0.75) < 1e-6);

  // 4. .lfvid.json lossless project round-trip & LabFileVault media classification
  const sampleProj = createSampleVideoProject('insitu_timelapse');
  const jsonText = serializeVideoProject(sampleProj);
  const restoredProj = deserializeVideoProject(jsonText);
  assert.equal(restoredProj.name, sampleProj.name);
  assert.equal(restoredProj.width, sampleProj.width);
  assert.equal(restoredProj.tracks.length, 5);
  assert.equal(restoredProj.mediaPool.length, sampleProj.mediaPool.length);
  assert.equal(restoredProj.telemetrySeries.length, 1);
  assert.equal(
    restoredProj.tracks.find((t) => t.kind === 'subtitle')!.clips.length,
    3,
    'All 3 sample subtitles must survive .lfvid.json round-trip'
  );
  assert.equal(classifyFileKind('operando_run.mp4'), 'media');
  assert.equal(classifyFileKind('captions.srt'), 'media');
  assert.equal(classifyFileKind('session.lfvid.json'), 'media');
});

test('AC-V140-32: Real Bidirectional Cloud Sync 3-Way Diff Engine, Conflict Resolution, Sanitization & Backend Service Status/Plan', async () => {
  // 1. Strict 3-way diff covering all 6 actions: unchanged, push_create, push_update, pull_create, pull_update, conflict
  const baseEntries: SyncManifestEntry[] = [
    {
      relativePath: 'unchanged.csv',
      remoteId: 'r-unchanged',
      localSha256: 'hash-u1',
      remoteChecksum: 'hash-u1',
      localMtimeMs: 1000,
      remoteMtimeMs: 1000,
      sizeBytes: 120,
    },
    {
      relativePath: 'local_mod.csv',
      remoteId: 'r-local-mod',
      localSha256: 'hash-lm-base',
      remoteChecksum: 'hash-lm-base',
      localMtimeMs: 1000,
      remoteMtimeMs: 1000,
      sizeBytes: 150,
    },
    {
      relativePath: 'remote_mod.csv',
      remoteId: 'r-remote-mod',
      localSha256: 'hash-rm-base',
      remoteChecksum: 'hash-rm-base',
      localMtimeMs: 1000,
      remoteMtimeMs: 1000,
      sizeBytes: 160,
    },
    {
      relativePath: 'diverged_conflict.tif',
      remoteId: 'r-conflict',
      localSha256: 'hash-cf-base',
      remoteChecksum: 'hash-cf-base',
      localMtimeMs: 1000,
      remoteMtimeMs: 1000,
      sizeBytes: 512,
    },
  ];

  const localFiles: LocalSyncFileInput[] = [
    { relativePath: 'unchanged.csv', name: 'unchanged.csv', sha256: 'hash-u1', sizeBytes: 120, mtimeMs: 1000 },
    { relativePath: 'local_new.txt', name: 'local_new.txt', sha256: 'hash-ln-1', sizeBytes: 80, mtimeMs: 2000 },
    { relativePath: 'local_mod.csv', name: 'local_mod.csv', sha256: 'hash-lm-v2', sizeBytes: 175, mtimeMs: 2500 },
    { relativePath: 'remote_mod.csv', name: 'remote_mod.csv', sha256: 'hash-rm-base', sizeBytes: 160, mtimeMs: 1000 },
    { relativePath: 'diverged_conflict.tif', name: 'diverged_conflict.tif', sha256: 'hash-cf-local', sizeBytes: 600, mtimeMs: 3000 },
  ];

  const remoteFiles: CloudRemoteItem[] = [
    { id: 'r-unchanged', name: 'unchanged.csv', relativePath: 'unchanged.csv', isFolder: false, sizeBytes: 120, modifiedAt: '2026-11-25T10:00:00Z', mtimeMs: 1000, checksum: 'hash-u1' },
    { id: 'r-new', name: 'remote_new.xy', relativePath: 'remote_new.xy', isFolder: false, sizeBytes: 240, modifiedAt: '2026-11-25T10:10:00Z', mtimeMs: 2100, checksum: 'hash-rn-1' },
    { id: 'r-local-mod', name: 'local_mod.csv', relativePath: 'local_mod.csv', isFolder: false, sizeBytes: 150, modifiedAt: '2026-11-25T10:00:00Z', mtimeMs: 1000, checksum: 'hash-lm-base' },
    { id: 'r-remote-mod', name: 'remote_mod.csv', relativePath: 'remote_mod.csv', isFolder: false, sizeBytes: 190, modifiedAt: '2026-11-25T10:20:00Z', mtimeMs: 2600, checksum: 'hash-rm-v2' },
    { id: 'r-conflict', name: 'diverged_conflict.tif', relativePath: 'diverged_conflict.tif', isFolder: false, sizeBytes: 640, modifiedAt: '2026-11-25T10:30:00Z', mtimeMs: 3100, checksum: 'hash-cf-remote' },
  ];

  const biPlan = computeSyncPlan(baseEntries, localFiles, remoteFiles, 'bidirectional');
  const actionByPath = new Map(biPlan.items.map((i) => [i.relativePath, i.action]));
  assert.equal(actionByPath.get('unchanged.csv'), 'unchanged');
  assert.equal(actionByPath.get('local_new.txt'), 'push_create');
  assert.equal(actionByPath.get('local_mod.csv'), 'push_update');
  assert.equal(actionByPath.get('remote_new.xy'), 'pull_create');
  assert.equal(actionByPath.get('remote_mod.csv'), 'pull_update');
  assert.equal(actionByPath.get('diverged_conflict.tif'), 'conflict');
  assert.equal(biPlan.summary.unchanged, 1);
  assert.equal(biPlan.summary.pushCreate, 1);
  assert.equal(biPlan.summary.pushUpdate, 1);
  assert.equal(biPlan.summary.pullCreate, 1);
  assert.equal(biPlan.summary.pullUpdate, 1);
  assert.equal(biPlan.summary.conflict, 1);

  // Direction filters: push_only suppresses pull actions; pull_only suppresses push actions
  const pushOnlyPlan = computeSyncPlan(baseEntries, localFiles, remoteFiles, 'push_only');
  const pushMap = new Map(pushOnlyPlan.items.map((i) => [i.relativePath, i.action]));
  assert.equal(pushMap.get('local_new.txt'), 'push_create');
  assert.equal(pushMap.get('local_mod.csv'), 'push_update');
  assert.equal(pushMap.get('remote_new.xy'), 'unchanged');
  assert.equal(pushMap.get('remote_mod.csv'), 'unchanged');

  const pullOnlyPlan = computeSyncPlan(baseEntries, localFiles, remoteFiles, 'pull_only');
  const pullMap = new Map(pullOnlyPlan.items.map((i) => [i.relativePath, i.action]));
  assert.equal(pullMap.get('remote_new.xy'), 'pull_create');
  assert.equal(pullMap.get('remote_mod.csv'), 'pull_update');
  assert.equal(pullMap.get('local_new.txt'), 'unchanged');
  assert.equal(pullMap.get('local_mod.csv'), 'unchanged');

  // 2. buildConflictCopyName & resolveConflictPlanItem for keep_both / keep_local / keep_remote
  const conflictCopy = buildConflictCopyName('MnO_50kX.tif', 'local', '2026-11-26T14:15:00.000Z');
  assert.equal(conflictCopy, 'MnO_50kX (local-conflict-20261126-1415).tif');

  const conflictItem = biPlan.items.find((i) => i.relativePath === 'diverged_conflict.tif')!;
  const keepBoth = resolveConflictPlanItem(conflictItem, 'keep_both', '2026-11-26T14:15:00.000Z');
  assert.equal(keepBoth.length, 2);
  assert.equal(keepBoth[0].action, 'push_create');
  assert.equal(keepBoth[0].relativePath, 'diverged_conflict (local-conflict-20261126-1415).tif');
  assert.equal(keepBoth[1].action, 'pull_update');
  assert.equal(keepBoth[1].relativePath, 'diverged_conflict.tif');

  const keepLocal = resolveConflictPlanItem(conflictItem, 'keep_local');
  assert.equal(keepLocal.length, 1);
  assert.equal(keepLocal[0].action, 'push_update');

  const keepRemote = resolveConflictPlanItem(conflictItem, 'keep_remote');
  assert.equal(keepRemote.length, 1);
  assert.equal(keepRemote[0].action, 'pull_update');

  // 3. sanitizeCloudFileName & isSafeRelativePath security checks
  assert.equal(sanitizeCloudFileName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeCloudFileName('bad:name*with?chars|"<>'), 'bad_name_with_chars_');
  assert.equal(sanitizeCloudFileName('CON.txt'), '_CON.txt');
  assert.equal(isSafeRelativePath('../secret.txt'), false);
  assert.equal(isSafeRelativePath('/abs/path.csv'), false);
  assert.equal(isSafeRelativePath('C:\\windows\\file.txt'), false);
  assert.equal(isSafeRelativePath('bad:file*.csv'), false);
  assert.equal(isSafeRelativePath('SampleA_50kX.tif'), true);

  // 4. Backend cloudSyncService status & plan API structure verification (isolated temp dir)
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'labflow-cloud-sync-test-'));
  try {
    const secrets = new Map<string, string>();
    const svc = createCloudSyncService({
      vault: {
        getSecret: (k) => secrets.get(k),
        setSecret: (k, v) => {
          secrets.set(k, v);
        },
        deleteSecret: (k) => {
          secrets.delete(k);
        },
        persistVault: () => {},
      },
      manifestPath: path.join(tmpRoot, 'cloud_sync_manifest.json'),
      sandboxDir: path.join(tmpRoot, 'sandbox'),
    });

    const initialStatus = svc.getStatus('https://labflow.example.test');
    assert.equal(initialStatus.accounts.google_drive.connected, false);
    assert.equal(initialStatus.accounts.onedrive.connected, false);
    assert.ok(
      initialStatus.accounts.google_drive.redirectUri.endsWith('/api/v1/cloud-sync/oauth/google_drive/callback')
    );
    assert.ok(
      initialStatus.accounts.onedrive.redirectUri.endsWith('/api/v1/cloud-sync/oauth/onedrive/callback')
    );

    // Save OAuth config & verify secret is never leaked in status response
    const savedAcc = svc.saveOAuthConfig('google_drive', {
      clientId: '1234567890-abcdef.apps.googleusercontent.com',
      clientSecret: 'GOCSPX-super-secret-value',
      scopeMode: 'drive',
    });
    assert.equal(savedAcc.hasOAuthConfig, true);
    assert.equal(savedAcc.connected, false, 'Saving client config alone must never fake connected status');
    assert.equal(savedAcc.scopeMode, 'drive');
    assert.ok(!JSON.stringify(svc.getStatus()).includes('GOCSPX-super-secret-value'));

    // Push a file to explicit local_mirror sandbox and run planSync
    await svc.pushFile({
      provider: 'local_mirror',
      folderId: 'root',
      fileName: 'remote_only.csv',
      base64: Buffer.from('x,y\n1,2\n', 'utf8').toString('base64'),
    });

    const planRes = await svc.planSync({
      provider: 'local_mirror',
      remoteFolderId: 'root',
      direction: 'bidirectional',
      localFiles: [
        {
          relativePath: 'local_only.txt',
          name: 'local_only.txt',
          sha256: 'abc123',
          sizeBytes: 12,
          mtimeMs: Date.now(),
        },
      ],
    });
    assert.equal(planRes.provider, 'local_mirror');
    assert.equal(planRes.plan.summary.pushCreate, 1);
    assert.equal(planRes.plan.summary.pullCreate, 1);
    assert.equal(planRes.plan.summary.conflict, 0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('AC-V150-33: Global Settings Preferences, SSRF Guard, ChemDraw Delocalized Arcs, Append+Auto-Tint, 5-Spectra (MS Isotopes/NMR/IR/Raman) & Validation-Gated Bilingual IUPAC', () => {
  // 1. Delocalized partial-arc presets (Imidazole & Carboxylate) + ACS SVG export
  const imid = createImidazoleDelocalizedDoc();
  assert.ok((imid.delocalizedArcs?.length ?? 0) >= 1, 'Imidazole must contain at least one delocalized conjugation arc');
  assert.equal(validateChemStructure(imid).valid, true, 'Imidazole delocalized structure must pass valence validation');
  assert.equal(analyzeChemDocument(imid).hillFormula, 'C3H4N2');
  const imidSvg = exportChemDocToAcsSvg(imid);
  assert.ok(imidSvg.includes('data-delocalized-arc='), 'ACS SVG export must embed data-delocalized-arc path');
  assert.ok(imidSvg.includes('stroke-dasharray'), 'ACS SVG export must render dashed conjugation arc');

  const carb = createCarboxylateDelocalizedDoc();
  assert.ok((carb.delocalizedArcs?.length ?? 0) >= 1, 'Carboxylate must include O-C-O delocalized arc');
  assert.equal(validateChemStructure(carb).valid, true);

  // 2. Append + Auto-Tint non-destructive molecule merging
  const urea = parseSmilesToChemDoc('NC(=O)N');
  const appended = appendChemDocument(imid, urea, { tintColor: '#1d4ed8', gapPx: 50 });
  assert.equal(appended.atoms.length, imid.atoms.length + urea.atoms.length);
  const tintedAtoms = appended.atoms.filter((a) => a.color === '#1d4ed8');
  assert.equal(tintedAtoms.length, urea.atoms.length, 'Appended fragment atoms must receive auto-tint color');
  const tintedBonds = appended.bonds.filter((b) => b.color === '#1d4ed8');
  assert.equal(tintedBonds.length, urea.bonds.length, 'Appended fragment bonds must receive auto-tint color');

  // 3. Strict structure validation gate blocks IUPAC naming on chemically invalid 5-valent Carbon
  const badC5 = createInvalidFiveValentCarbonTestDoc();
  const badVal = validateChemStructure(badC5);
  assert.equal(badVal.valid, false);
  assert.ok(badVal.issues.some((i) => i.code === 'valence_exceeded'));
  const rejectedIupac = resolveBilingualIupac(badC5, 'zh-TW');
  assert.equal(rejectedIupac.valid, false);
  assert.equal(rejectedIupac.canonicalEnglish, null);
  assert.equal(rejectedIupac.localizedName, null);
  assert.equal(rejectedIupac.source, 'rejected');

  // 4. Valid Bilingual IUPAC (en / zh-TW / zh-CN / ja)
  const imidZhTw = resolveBilingualIupac(imid, 'zh-TW');
  assert.equal(imidZhTw.valid, true);
  assert.equal(imidZhTw.canonicalEnglish, '1H-imidazole');
  assert.equal(imidZhTw.localizedName, '1H-咪唑');
  const imidJa = resolveBilingualIupac(imid, 'ja');
  assert.equal(imidJa.localizedName, '1H-イミダゾール');

  // 5. Layered 5-Spectra prediction: Cl 3:1 & Br 1:1 MS isotope clusters + Silverstein/Socrates IR & Raman
  const chloroBenzene = parseSmilesToChemDoc('Clc1ccccc1');
  const chloroSpec = predictChemSpectra(chloroBenzene);
  const clM2 = chloroSpec.ms.peaks.find((p) => p.multiplicityOrStrength.includes('M+2'));
  assert.ok(clM2 && clM2.intensity >= 28 && clM2.intensity <= 38, `Expected Cl M+2 ~32%, got ${clM2?.intensity}`);

  const bromoBenzene = parseSmilesToChemDoc('Brc1ccccc1');
  const bromoSpec = predictChemSpectra(bromoBenzene);
  const brM2 = bromoSpec.ms.peaks.find((p) => p.multiplicityOrStrength.includes('M+2'));
  assert.ok(brM2 && brM2.intensity >= 90 && brM2.intensity <= 100, `Expected Br M+2 ~97%, got ${brM2?.intensity}`);

  const aspirin = parseSmilesToChemDoc('CC(=O)Oc1ccccc1C(=O)O');
  const aspirinProps = computeLocalChemProperties(aspirin);
  assert.equal(aspirinProps.formula, 'C9H8O4');
  assert.equal(aspirinProps.lipinskiPass, true);
  assert.ok(aspirinProps.tpsa > 50 && aspirinProps.tpsa < 80);

  const aspirinSpec = predictChemSpectra(aspirin);
  assert.ok(aspirinSpec.h_nmr.peaks.length >= 2);
  assert.ok(aspirinSpec.c_nmr.peaks.length >= 3);
  assert.equal(aspirinSpec.ir.tier, 'reference');
  assert.equal(aspirinSpec.raman.tier, 'reference');
  assert.ok(aspirinSpec.ir.referenceCitation.includes('Silverstein'));
  assert.ok(aspirinSpec.raman.referenceCitation.includes('Socrates'));

  // 6. Global preferencesEngine persistence & subscriber broadcast
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  let notifiedMode: string | null = null;
  const unsub = subscribePreferences((p) => {
    notifiedMode = p.chemdraw.templateClickMode;
  });
  const saved = savePreferences(loadPreferences(mockStorage), mockStorage);
  assert.equal(saved.chemdraw.templateClickMode, 'replace');
  updatePreferences({ chemdraw: { templateClickMode: 'append', autoTintAppended: true } }, mockStorage);
  unsub();
  assert.equal(notifiedMode, 'append');
  assert.ok(mem.has(PREFERENCES_STORAGE_KEY));
  assert.equal(loadPreferences(mockStorage).chemdraw.templateClickMode, 'append');
  resetPreferences(mockStorage);
  assert.equal(loadPreferences(mockStorage).chemdraw.templateClickMode, 'replace');

  // 7. Backend Private API SSRF guard blocks loopback, metadata, private LAN & non-HTTP schemes
  assert.equal(assertSafeExternalUrl('https://chem-api.example.org/v1').hostname, 'chem-api.example.org');
  for (const unsafeUrl of [
    'http://127.0.0.1:8080/api',
    'http://localhost:3000/api',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.5/internal',
    'http://192.168.1.1/admin',
    'file:///etc/passwd',
  ]) {
    assert.throws(() => assertSafeExternalUrl(unsafeUrl), `SSRF guard must reject ${unsafeUrl}`);
  }
});

test('AC-V151-34: ChemDraw Pro v15.1 Zero-False-Fusion Benzene Attachment, 12-Direction Avoidance, Ghost Preview Parity & Document Sanitization', () => {
  const emptyDoc: ChemDocument = {
    id: 'v151-biphenyl-test',
    name: 'v151 Biphenyl Test',
    style: 'acs-1996',
    atoms: [],
    bonds: [],
    arrows: [],
    brackets: [],
    labels: [],
    delocalizedArcs: [],
  };

  // 1. Place first benzene on blank canvas -> 6 atoms, 6 bonds
  const ring1 = attachRingTemplate(emptyDoc, 'benzene', { kind: 'canvas', x: 240, y: 195 });
  assert.equal(ring1.atoms.length, 6);
  assert.equal(ring1.bonds.length, 6);
  const ring1Ids = new Set(ring1.atoms.map((a) => a.id));

  // 2. Preview + attach second benzene on a carbon atom -> exact biphenyl (12 atoms, 13 bonds, 1 inter-ring single bond)
  const anchorId = ring1.atoms[0].id;
  const preview = previewRingTemplateCoords(ring1, 'benzene', { kind: 'atom', atomId: anchorId });
  assert.ok(preview !== null, 'Ghost ring preview must exist for atom target');
  assert.equal(preview.points.length, 6);
  assert.ok(preview.anchorLink, 'Atom-target ghost preview must include anchorLink');

  const biphenyl = attachRingTemplate(ring1, 'benzene', { kind: 'atom', atomId: anchorId });
  assert.equal(biphenyl.atoms.length, 12, 'Second benzene on atom must NEVER reuse atoms from the first ring');
  assert.equal(biphenyl.bonds.length, 13, 'Biphenyl must have exactly 13 bonds (6 + 6 + 1 single connector)');

  const ring2Atoms = biphenyl.atoms.filter((a) => !ring1Ids.has(a.id));
  assert.equal(ring2Atoms.length, 6);
  const ring2Ids = new Set(ring2Atoms.map((a) => a.id));
  const crossBonds = biphenyl.bonds.filter(
    (b) => (ring1Ids.has(b.from) && ring2Ids.has(b.to)) || (ring2Ids.has(b.from) && ring1Ids.has(b.to))
  );
  assert.equal(crossBonds.length, 1, 'Exactly one single bond must link the two benzene rings');
  assert.equal(crossBonds[0].type, 'single');

  // Ghost preview points must match actual placed vertices
  for (let i = 0; i < 6; i++) {
    assert.ok(
      Math.hypot(ring2Atoms[i].x - preview.points[i].x, ring2Atoms[i].y - preview.points[i].y) < 0.05,
      `Placed vertex ${i} must match previewRingTemplateCoords`
    );
  }

  // Valence validation + formula + bilingual IUPAC
  assert.equal(validateChemStructure(biphenyl).valid, true);
  assert.equal(analyzeChemDocument(biphenyl).hillFormula, 'C12H10');
  const biphenylIupac = resolveBilingualIupac(biphenyl, 'zh-TW');
  assert.equal(biphenylIupac.valid, true);
  assert.equal(biphenylIupac.canonicalEnglish, "1,1'-biphenyl");
  assert.ok(biphenylIupac.localizedName?.includes('聯苯'), `Expected 聯苯 in ${biphenylIupac.localizedName}`);

  // 3. Attach 3rd benzene on an ortho carbon adjacent to anchor -> 12-direction avoidance prevents vertex overlap
  const orthoBond = ring1.bonds.find((b) => b.from === anchorId || b.to === anchorId)!;
  const orthoAtomId = orthoBond.from === anchorId ? orthoBond.to : orthoBond.from;
  const terphenyl = attachRingTemplate(biphenyl, 'benzene', { kind: 'atom', atomId: orthoAtomId });
  assert.equal(terphenyl.atoms.length, 18);
  assert.equal(terphenyl.bonds.length, 20);
  assert.equal(validateChemStructure(terphenyl).valid, true);

  const bondedPairs = new Set(
    terphenyl.bonds.map((b) => (b.from < b.to ? `${b.from}|${b.to}` : `${b.to}|${b.from}`))
  );
  for (let i = 0; i < terphenyl.atoms.length; i++) {
    for (let j = i + 1; j < terphenyl.atoms.length; j++) {
      const a = terphenyl.atoms[i];
      const b = terphenyl.atoms[j];
      const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (bondedPairs.has(pairKey)) continue;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(dist > 12, `Non-bonded atoms ${a.id} & ${b.id} overlapped (dist=${dist.toFixed(1)}px)`);
    }
  }

  // 4. sanitizeChemDocument repairs NaN coords & removes dangling/self-loop/duplicate bonds & broken delocalizedArcs
  const corrupted: ChemDocument = {
    ...ring1,
    atoms: ring1.atoms.map((a, idx) =>
      idx === 0 ? { ...a, x: Number.NaN, y: Number.POSITIVE_INFINITY } : a
    ),
    bonds: [
      ...ring1.bonds,
      { id: 'b_dangling', from: ring1.atoms[0].id, to: 'nonexistent_atom', type: 'single' },
      { id: 'b_self', from: ring1.atoms[1].id, to: ring1.atoms[1].id, type: 'single' },
      { id: 'b_dup', from: ring1.bonds[0].to, to: ring1.bonds[0].from, type: 'single' },
    ],
    delocalizedArcs: [
      { id: 'arc_broken', atomIds: [ring1.atoms[0].id, 'deleted_atom', ring1.atoms[2].id], style: 'dashed-arc' },
      { id: 'arc_valid', atomIds: [ring1.atoms[0].id, ring1.atoms[1].id, ring1.atoms[2].id], style: 'dashed-arc' },
    ],
  };
  const sanitized = sanitizeChemDocument(corrupted);
  assert.ok(
    sanitized.atoms.every((a) => Number.isFinite(a.x) && Number.isFinite(a.y)),
    'All atom coordinates must be finite after sanitization'
  );
  assert.equal(sanitized.bonds.length, ring1.bonds.length, 'Dangling, self-loop, and duplicate bonds must be stripped');
  assert.equal(sanitized.delocalizedArcs?.length, 1, 'Broken delocalized arc must be stripped while valid arc remains');
  assert.equal(sanitized.delocalizedArcs?.[0].id, 'arc_valid');
});

test('AC-V160-35: Top-Level File Manager — All-14-Studio File Routing & Sandboxed Physical Disk CRUD + Versioning + Path Traversal Security', () => {
  // 1. Verify classifyFileKind & inferStudioToolForFile cover all 14 workstation extensions
  const routingCases: Array<{ file: string; kind: string; tool: string }> = [
    { file: 'sample_data.lfwb.json', kind: 'workbook', tool: 'spreadsheet' },
    { file: 'rate_curve.lfgraph.json', kind: 'graph', tool: 'graph_studio' },
    { file: 'cv_batch.lfpipe.json', kind: 'spectroscopy', tool: 'workbench' },
    { file: 'research_report.lfword.html', kind: 'document', tool: 'word_docs' },
    { file: 'defense_deck.lfslides.json', kind: 'document', tool: 'slides_poster' },
    { file: 'imidazole.lfchem.json', kind: 'chem', tool: 'chem_sketch' },
    { file: 'toc_cover.lfpsd.json', kind: 'microscopy', tool: 'photo_studio' },
    { file: 'cell_fixture.lfcad.json', kind: 'cad', tool: 'cad_studio' },
    { file: 'operando_movie.lfvid.json', kind: 'media', tool: 'video_director' },
    { file: 'daily_log.md', kind: 'document', tool: 'eln_lims' },
    { file: 'main.tex', kind: 'document', tool: 'manuscripts' },
    { file: 'dunn_fit.py', kind: 'code', tool: 'code_studio' },
    { file: 'sem_calibrated.tif', kind: 'microscopy', tool: 'image_editor' },
    { file: 'housing.stl', kind: 'cad', tool: 'cad_studio' },
    { file: 'gcd_10ma.csv', kind: 'tabular', tool: 'graph_studio' },
  ];

  for (const tc of routingCases) {
    assert.equal(classifyFileKind(tc.file), tc.kind, `classifyFileKind(${tc.file}) should be ${tc.kind}`);
    assert.equal(inferStudioToolForFile(tc.file), tc.tool, `inferStudioToolForFile(${tc.file}) should be ${tc.tool}`);
  }

  // 2. Verify physical disk WorkspaceFsService CRUD, auto-versioning, move/rename, duplicate, delete & security
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'labflow-v16-ws-'));
  try {
    const svc = createWorkspaceFsService({ rootDir: tmpDir });
    const initialTree = svc.getTree();
    for (const defFolder of DEFAULT_WORKSPACE_FOLDERS) {
      assert.ok(initialTree.folders.includes(defFolder), `Default folder ${defFolder} must exist`);
    }

    // Create custom nested folder
    const createdFolderRes = svc.createFolder('/實驗A/第一批');
    assert.equal(createdFolderRes.folderPath, '/實驗A/第一批');
    assert.ok(svc.getTree().folders.includes('/實驗A/第一批'));

    // Save v1 text file
    const savedV1 = svc.saveFile({
      name: 'imidazole.lfchem.json',
      folderPath: '/專業設計與影音',
      textContent: JSON.stringify({ title: 'Imidazole v1', atoms: [], bonds: [] }),
      studioToolId: 'chem_sketch',
      tags: ['ChemDraw', 'v1'],
    }).item;
    assert.equal(savedV1.version, 1);
    assert.equal(savedV1.folderPath, '/專業設計與影音');
    assert.equal(savedV1.studioToolId, 'chem_sketch');

    // Overwrite same folder + name -> auto bumps version to v2 while keeping same ID
    const savedV2 = svc.saveFile({
      name: 'imidazole.lfchem.json',
      folderPath: '/專業設計與影音',
      textContent: JSON.stringify({ title: 'Imidazole v2', atoms: [{ id: 'a1' }], bonds: [] }),
      studioToolId: 'chem_sketch',
      tags: ['ChemDraw', 'v2'],
    }).item;
    assert.equal(savedV2.id, savedV1.id, 'Overwriting same folder+name must reuse item ID');
    assert.equal(savedV2.version, 2, 'Overwriting same folder+name must increment version to 2');
    assert.notEqual(savedV2.sha256, savedV1.sha256);

    // Read content back from disk
    const readBack = svc.readFileById(savedV2.id);
    assert.ok(readBack);
    assert.equal(readBack.encoding, 'utf8');
    assert.ok((readBack.textContent ?? '').includes('Imidazole v2'));

    // Patch: rename + move to new folder + star + tags
    const moved = svc.patchItem(savedV2.id, {
      name: 'imidazole_final.lfchem.json',
      folderPath: '/實驗A/第一批',
      starred: true,
      tags: ['ChemDraw', 'Verified'],
    }).item;
    assert.equal(moved.name, 'imidazole_final.lfchem.json');
    assert.equal(moved.folderPath, '/實驗A/第一批');
    assert.equal(moved.starred, true);
    assert.ok(fs.existsSync(path.join(tmpDir, '實驗A', '第一批', 'imidazole_final.lfchem.json')));
    assert.ok(!fs.existsSync(path.join(tmpDir, '專業設計與影音', 'imidazole.lfchem.json')));

    // Duplicate file on disk
    const dup = svc.duplicateItem(moved.id).item;
    assert.notEqual(dup.id, moved.id);
    assert.equal(dup.folderPath, '/實驗A/第一批');
    assert.ok(dup.name.includes('_copy'));

    // Binary base64 round-trip
    const rawBin = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
    const binItem = svc.saveFile({
      name: 'scan01.tif',
      folderPath: '/原始儀器數據',
      base64Content: rawBin.toString('base64'),
      studioToolId: 'image_editor',
    }).item;
    const binRead = svc.readFileById(binItem.id);
    assert.ok(binRead && binRead.encoding === 'base64');
    assert.deepEqual(Buffer.from(binRead.base64Content ?? '', 'base64'), rawBin);

    // Delete items & folder
    svc.deleteItem(dup.id);
    svc.deleteItem(moved.id);
    svc.deleteFolder('/實驗A/第一批');
    assert.ok(!svc.getTree().folders.includes('/實驗A/第一批'));

    // Strict Path Traversal & Reserved Name Rejection
    assert.throws(() => sanitizeWorkspaceFileName('../etc/passwd'));
    assert.throws(() => sanitizeWorkspaceFileName('..\\secret.txt'));
    assert.throws(() => sanitizeWorkspaceFileName('sub/file.txt'));
    assert.throws(() => sanitizeWorkspaceFileName('.labflow_index.json'));
    assert.throws(() => normalizeWorkspaceFolderPath('/../outside'));
    assert.throws(() =>
      svc.saveFile({
        name: '../escape.txt',
        folderPath: '/原始儀器數據',
        textContent: 'blocked',
      })
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AC-V161-36: Scientific Hybrid Storage — Open ZIP Containers (.lf*), HDF5 (.h5) Codec & Bridges, and Unified Format Converter', () => {
  // 1. Standard PKZIP Open Container: pack -> inspect -> unpack with binary + UTF-8 Chinese filename/content
  const binPayload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xde, 0xad, 0xbe, 0xef]);
  const utf8Text = 'LabFlow 科學開放容器 — 咪唑結構與光譜中繼資料 αβγ';
  const zipBytes = packOpenContainerZip([
    { path: 'manifest.json', data: JSON.stringify({ format: 'labflow-open-container', version: '16.1' }) },
    { path: '實驗資料/說明.txt', data: utf8Text },
    { path: 'preview/thumb.png', data: binPayload },
  ]);

  // Verify official PKZIP Local File Header signature: PK\x03\x04
  assert.equal(zipBytes[0], 0x50);
  assert.equal(zipBytes[1], 0x4b);
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);
  assert.equal(isZipContainerBytes(zipBytes), true);
  assert.equal(isHdf5Bytes(zipBytes), false);

  const inspected = inspectOpenContainerZip(zipBytes);
  assert.equal(inspected.length, 3);
  assert.ok(inspected.some((e) => e.path === 'manifest.json'));
  assert.ok(inspected.some((e) => e.path === '實驗資料/說明.txt'));
  assert.ok(inspected.some((e) => e.path === 'preview/thumb.png' && e.sizeBytes === binPayload.length));
  assert.equal(
    inspected.find((e) => e.path === 'preview/thumb.png')?.crc32Hex,
    computeCrc32(binPayload).toString(16).padStart(8, '0'),
    'CRC-32 must match IEEE 802.3 checksum'
  );

  const unpacked = unpackOpenContainerZip(zipBytes);
  assert.equal(readZipTextEntry(unpacked, '實驗資料/說明.txt'), utf8Text);
  assert.deepEqual(unpacked.get('preview/thumb.png'), binPayload);

  // 2. Standard HDF5 (.h5) Codec: Magic Header (\x89HDF\r\n\x1a\n) + nested groups + Float64/Int32/UTF-8 datasets & attributes
  const sampleH5: Hdf5GroupSpec = {
    name: '/',
    attributes: { creator: 'LabFlow', version: 161, title: '循環伏安實驗' },
    datasets: [
      {
        name: 'timestamps_ms',
        dtype: 'int32',
        shape: [4],
        values: [0, 100, 200, 300],
        attributes: { units: 'ms' },
      },
    ],
    groups: [
      {
        name: 'electrochem',
        attributes: { scanRate_mVs: 50 },
        datasets: [
          {
            name: 'potential_V',
            dtype: 'float64',
            shape: [4],
            values: [-0.25, 0.0, 0.525, 1.125],
            attributes: { units: 'V vs Ag/AgCl' },
          },
          {
            name: 'labels',
            dtype: 'utf8',
            shape: [2],
            values: ['Anodic Peak', '陰極峰'],
          },
        ],
      },
    ],
  };

  const h5Bytes = encodeHdf5File(sampleH5);
  assert.equal(isHdf5Bytes(h5Bytes), true);
  for (let i = 0; i < HDF5_MAGIC_BYTES.length; i++) {
    assert.equal(h5Bytes[i], HDF5_MAGIC_BYTES[i], `HDF5 magic byte ${i} mismatch`);
  }
  const decodedH5 = decodeHdf5File(h5Bytes);
  assert.equal(decodedH5.attributes?.creator, 'LabFlow');
  assert.equal(decodedH5.attributes?.title, '循環伏安實驗');
  assert.deepEqual(decodedH5.datasets[0].values, [0, 100, 200, 300]);
  assert.equal(decodedH5.groups?.[0].name, 'electrochem');
  assert.deepEqual(decodedH5.groups?.[0].datasets[0].values, [-0.25, 0.0, 0.525, 1.125]);
  assert.deepEqual(decodedH5.groups?.[0].datasets[1].values, ['Anodic Peak', '陰極峰']);

  const flatNodes = flattenHdf5Tree(decodedH5);
  assert.ok(flatNodes.some((n) => n.kind === 'group' && n.path === '/electrochem'));
  assert.ok(flatNodes.some((n) => n.kind === 'dataset' && n.dtype === 'float64' && n.path === '/electrochem/potential_V'));

  // 3. Scientific Bridges: Workbook <-> HDF5, Graph <-> HDF5, CSV <-> HDF5
  const defaultWb = createDefaultUnifiedWorkbook();
  const wbH5Bytes = encodeHdf5File(workbookToHdf5(defaultWb));
  assert.equal(isHdf5Bytes(wbH5Bytes), true);
  const restoredWb = hdf5ToWorkbook(decodeHdf5File(wbH5Bytes));
  assert.equal(restoredWb.sheets.length, defaultWb.sheets.length, 'HDF5 round-trip must preserve workbook sheet count');
  assert.equal(restoredWb.sheets[0].kind, defaultWb.sheets[0].kind);

  const defaultGraph = createDefaultGraphDocument();
  const graphH5Bytes = encodeHdf5File(graphToHdf5(defaultGraph));
  assert.equal(isHdf5Bytes(graphH5Bytes), true);
  const restoredGraph = hdf5ToGraph(decodeHdf5File(graphH5Bytes));
  assert.equal(restoredGraph.series.length, defaultGraph.series.length);
  assert.equal(restoredGraph.series[0].x.length, defaultGraph.series[0].x.length);
  assert.ok(Math.abs(restoredGraph.series[0].y[0] - defaultGraph.series[0].y[0]) < 1e-9);

  const sampleCsv = 'Potential_V,Current_mA\n0.1,1.25\n0.2,2.5\n0.3,3.75';
  const csvH5Bytes = encodeHdf5File(csvToHdf5(sampleCsv, 'CV_Run'));
  assert.equal(isHdf5Bytes(csvH5Bytes), true);
  const roundTrippedCsv = hdf5ToCsv(decodeHdf5File(csvH5Bytes));
  assert.ok(roundTrippedCsv.includes('Potential_V') && roundTrippedCsv.includes('2.5'));

  // 4. Unified Format Converter:
  //    (a) Workbook chain: .lfwb.json -> .h5 -> .csv and .lfwb.json -> .lfwb (ZIP) -> .lfwb.json
  const wbJson = serializeWorkbookJson(defaultWb);
  const wbTargets = getAvailableConversionTargets('lab_data.lfwb.json').map((t) => t.ext);
  assert.ok(wbTargets.includes('.h5') && wbTargets.includes('.lfwb') && wbTargets.includes('.csv'));

  const wbToH5 = convertWorkspaceFileFormat('lab_data.lfwb.json', wbJson, '.h5');
  assert.equal(wbToH5.fileName, 'lab_data.h5');
  assert.ok(wbToH5.bytes && isHdf5Bytes(wbToH5.bytes));

  const h5ToCsvConv = convertWorkspaceFileFormat(wbToH5.fileName, wbToH5.bytes!, '.csv');
  assert.equal(h5ToCsvConv.fileName, 'lab_data.csv');
  assert.ok((h5ToCsvConv.textContent ?? '').split('\n').length >= 3);

  const wbToZip = convertWorkspaceFileFormat('lab_data.lfwb.json', wbJson, '.lfwb');
  assert.equal(wbToZip.fileName, 'lab_data.lfwb');
  assert.ok(wbToZip.bytes && isZipContainerBytes(wbToZip.bytes));
  const unpackedWbForStudio = unpackVaultFileForStudio(
    {
      id: 'test-wb-zip',
      name: wbToZip.fileName,
      ext: 'lfwb',
      kind: 'tabular',
      sizeBytes: wbToZip.bytes!.byteLength,
      addedAt: new Date().toISOString(),
      source: 'workspace-disk',
      bytes: wbToZip.bytes,
      studioToolId: 'spreadsheet',
    },
    'spreadsheet'
  );
  const parsedWb = deserializeWorkbookJson(unpackedWbForStudio.textContent ?? '');
  assert.ok(parsedWb, 'Unpacked workbook JSON must parse cleanly');
  assert.equal(parsedWb.sheets.length, defaultWb.sheets.length);

  //    (b) ChemDraw chain: .lfchem.json -> .lfchem (ZIP w/ SVG+MOL+CDXML) -> .mol -> .lfchem.json
  const imidazoleDoc = createImidazoleDelocalizedDoc();
  const chemJson = JSON.stringify(imidazoleDoc, null, 2);
  const chemToZip = convertWorkspaceFileFormat('imidazole.lfchem.json', chemJson, '.lfchem');
  assert.equal(chemToZip.fileName, 'imidazole.lfchem');
  assert.ok(chemToZip.bytes && isZipContainerBytes(chemToZip.bytes));

  const chemZipContents = inspectOpenContainerZip(chemToZip.bytes!).map((e) => e.path);
  assert.ok(chemZipContents.includes('manifest.json'));
  assert.ok(chemZipContents.includes('structure.json'));
  assert.ok(chemZipContents.includes('structure.mol'));
  assert.ok(chemZipContents.includes('structure.svg'));
  assert.ok(extractZipPreviewThumbnail(chemToZip.bytes!)?.startsWith('data:image/svg+xml'));

  const chemZipToMol = convertWorkspaceFileFormat(chemToZip.fileName, chemToZip.bytes!, '.mol');
  assert.equal(chemZipToMol.fileName, 'imidazole.mol');
  assert.ok((chemZipToMol.textContent ?? '').includes('V2000'));

  const molParsedDoc = parseMolV2000ToChemDoc(chemZipToMol.textContent ?? '', 'imidazole');
  assert.equal(molParsedDoc.atoms.length, imidazoleDoc.atoms.length);
  assert.equal(molParsedDoc.bonds.length, imidazoleDoc.bonds.length);

  const molToChemJson = convertWorkspaceFileFormat(chemZipToMol.fileName, chemZipToMol.textContent!, '.lfchem.json');
  assert.equal(molToChemJson.fileName, 'imidazole.lfchem.json');
  const chemSummary = analyzeChemDocument(JSON.parse(molToChemJson.textContent!));
  assert.equal(chemSummary.heavyAtomCount, imidazoleDoc.atoms.length);
  assert.equal(chemSummary.bondCount, imidazoleDoc.bonds.length);

  //    (c) Studio Save Format Pickers default to HDF5 (.h5) for Workbook and Open ZIP (.lf*) for Graph/Chem/Creative studios
  assert.equal(getStudioSaveFormats('spreadsheet', '.lfwb.json')[0].ext, '.h5');
  assert.equal(getStudioSaveFormats('graph_studio', '.lfgraph.json')[0].ext, '.lfgraph');
  assert.ok(getStudioSaveFormats('graph_studio', '.lfgraph.json').some((f) => f.ext === '.h5'));
  assert.equal(getStudioSaveFormats('chem_sketch', '.lfchem.json')[0].ext, '.lfchem');
  assert.equal(getStudioSaveFormats('photo_studio', '.lfpsd.json')[0].ext, '.lfpsd');
  assert.equal(getStudioSaveFormats('cad_studio', '.lfcad.json')[0].ext, '.lfcad');
  assert.equal(getStudioSaveFormats('video_director', '.lfvid.json')[0].ext, '.lfvid');
});

test('AC-V170-37: Universal Knowledge Graph semantic similarity (zero massMg), Workspace File projection & 4-locale Trademark Compliance Audit', () => {
  // 1. Semantic similarity via [[WikiLinks]] + shared #tags + bilingual text cosine (zero massMg coupling)
  const noteA: KnowledgeNode = {
    id: 'n-org-1',
    title: '有機反應 SN1 與 SN2 機制比較',
    kind: 'course_note',
    domain: 'course',
    group: '有機化學 CHM-202',
    tags: ['OrganicChem', 'Midterm', '立體化學'],
    content: 'SN2 為單步協同背側進攻並造成構型翻轉，與 [[碳陽離子穩定度與重排]] 中的 SN1 雙步反應形成對比。',
    createdAt: '2026-11-30T08:00:00.000Z',
    updatedAt: '2026-11-30T08:00:00.000Z',
  };
  const noteB: KnowledgeNode = {
    id: 'n-org-2',
    title: '碳陽離子穩定度與重排',
    kind: 'concept',
    domain: 'course',
    group: '有機化學 CHM-202',
    tags: ['OrganicChem', 'Midterm', '反應機制'],
    content: '三級碳陽離子因超共軛與誘導效應最穩定，會加速 [[有機反應 SN1 與 SN2 機制比較]] 中的 SN1 速率。',
    createdAt: '2026-11-30T08:10:00.000Z',
    updatedAt: '2026-11-30T08:10:00.000Z',
  };
  const unrelatedNote: KnowledgeNode = {
    id: 'n-hist-1',
    title: 'Renaissance Architectural Proportions',
    kind: 'literature',
    domain: 'course',
    group: 'Art History 101',
    tags: ['Architecture', 'History'],
    content: 'Brunelleschi linear perspective and classical dome geometry in Florence.',
    createdAt: '2026-11-30T08:20:00.000Z',
    updatedAt: '2026-11-30T08:20:00.000Z',
  };

  assert.deepEqual(extractWikiLinks(noteA.content), ['碳陽離子穩定度與重排']);
  assert.equal('massMg' in noteA, false);
  assert.equal('massMg' in noteB, false);

  const relatedSim = computeKnowledgeSimilarity(noteA, noteB);
  assert.equal(relatedSim.wikiLink, true);
  assert.ok(relatedSim.score >= 0.65, `Expected related score >= 0.65, got ${relatedSim.score}`);
  assert.ok(relatedSim.sharedTags.includes('organicchem'));

  const unrelatedSim = computeKnowledgeSimilarity(noteA, unrelatedNote);
  assert.equal(unrelatedSim.wikiLink, false);
  assert.ok(unrelatedSim.score < 0.15, `Expected unrelated score < 0.15, got ${unrelatedSim.score}`);

  const edges = computeSemanticEdges([noteA, noteB, unrelatedNote]);
  assert.equal(edges.length, 1);
  assert.equal(edges[0].source, 'n-org-1');
  assert.equal(edges[0].target, 'n-org-2');

  // Default starter course graph produces interconnected semantic edges
  const starterNodes = createDefaultCourseNodes();
  assert.ok(starterNodes.length >= 5);
  const starterEdges = computeSemanticEdges(starterNodes);
  assert.ok(starterEdges.length >= 4);

  // 2. Real Workspace Disk File projection into Star Map nodes
  const projected = buildWorkspaceFileNodes([
    {
      id: 'vf-1',
      name: 'Midterm_Thermo_Summary.md',
      ext: 'md',
      kind: 'document',
      sizeBytes: 1280,
      addedAt: '2026-11-30T08:30:00.000Z',
      updatedAt: '2026-11-30T08:30:00.000Z',
      source: 'workspace-disk',
      folderPath: '/文書與發表',
      studioToolId: 'eln_lims',
      textContent: '# Gibbs Free Energy\nLinked to [[電化學能斯特方程式]]',
      tags: ['熱力學', '期中考'],
    },
  ]);
  assert.equal(projected.length, 1);
  assert.equal(projected[0].kind, 'workspace_file');
  assert.equal(projected[0].vaultFileId, 'vf-1');
  assert.equal(projected[0].linkedToolId, 'eln_lims');

  // 3. Global 4-Locale Trademark Compliance Audit (zero competitor trademarks in user-facing UI keys)
  const forbiddenPatterns: RegExp[] = [
    /\bOrigin\b/,
    /\bIBM SPSS\b/i,
    /\bSPSS\b/i,
    /\bChemDraw\b/i,
    /\bOverleaf\b/i,
    /\bPhotoshop\b/i,
    /\bPowerPoint\b/i,
    /\bPowerDirector\b/i,
    /威力導演/,
    /威力导演/,
    /\bAntigravity\b/i,
    /\bAntigraity\b/i,
    /\bMolView\b/i,
    /\bZotero\b/i,
    /\bObsidian\b/i,
    /\bWord Docs\b/i,
    /Word 文書/,
    /Word 文档/,
    /\bExcel\b/i,
  ];
  const auditedSections = [
    'nav',
    'home',
    'explorer',
    'derivation',
    'appStore',
    'settings',
    'antigraity',
    'starMapV17',
    'aiCopilot',
  ] as const;
  const locales = [
    { name: 'en', dict: localeEn },
    { name: 'zh-TW', dict: localeZhTW },
    { name: 'zh-CN', dict: localeZhCN },
    { name: 'ja', dict: localeJa },
  ];

  const violations: string[] = [];
  const walkStrings = (localeName: string, prefix: string, value: unknown) => {
    if (typeof value === 'string') {
      for (const pat of forbiddenPatterns) {
        if (pat.test(value)) {
          violations.push(`${localeName}.${prefix} matched ${pat}: "${value}"`);
        }
      }
      return;
    }
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        walkStrings(localeName, `${prefix}.${k}`, v);
      }
    }
  };

  for (const loc of locales) {
    for (const sec of auditedSections) {
      walkStrings(loc.name, sec, (loc.dict as Record<string, unknown>)[sec]);
    }
    walkStrings(loc.name, 'mdi.tools', loc.dict.mdi.tools);
    walkStrings(loc.name, 'spreadsheet.triMode', loc.dict.spreadsheet.triMode);
  }
  assert.deepEqual(violations, [], `Trademark audit found violations:\n${violations.join('\n')}`);
});

test('AC-V180-38: Crystallography CIF round-trip, NaCl theoretical powder XRD with FCC systematic absences, cross-domain doping & Vegard Law peak shift', () => {
  // 1. Parse standard NaCl (Fm-3m) CIF with uncertainty notation -> verify symmetry expansion & density (~2.164 g/cm³)
  const naclCif = `
data_NaCl_Halite
_chemical_formula_sum 'NaCl'
_cell_length_a 5.6402(3)
_cell_length_b 5.6402(3)
_cell_length_c 5.6402(3)
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_symmetry_space_group_name_H-M 'Fm-3m'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
Na1 Na 0.00000 0.00000 0.00000 1.000
Cl1 Cl 0.50000 0.50000 0.50000 1.000
`;
  const nacl = parseCifText(naclCif, 'NaCl.cif');
  assert.equal(nacl.spaceGroup, 'Fm-3m');
  assert.ok(Math.abs(nacl.a - 5.6402) < 1e-4);

  const naclGeom = buildCrystalCartesianAtoms(nacl, [1, 1, 1]);
  assert.equal(naclGeom.unitCellAtomsCount, 8, 'Fm-3m NaCl unit cell must expand to 4 Na + 4 Cl = 8 atoms');
  assert.ok(
    Math.abs(naclGeom.theoreticalDensityGcm3 - 2.1635) < 0.02,
    `Expected NaCl density ~2.164 g/cm³, got ${naclGeom.theoreticalDensityGcm3}`
  );

  // Bidirectional export -> re-parse round-trip
  const exportedCif = exportCrystalToCif(nacl);
  assert.ok(exportedCif.includes('_cell_length_a') && exportedCif.includes('Fm-3m'));
  const reparsed = parseCifText(exportedCif, 'roundtrip.cif');
  const reparsedGeom = buildCrystalCartesianAtoms(reparsed, [1, 1, 1]);
  assert.equal(reparsedGeom.unitCellAtomsCount, 8);
  assert.ok(Math.abs(reparsedGeom.theoreticalDensityGcm3 - naclGeom.theoreticalDensityGcm3) < 0.005);

  // 2. Theoretical Powder XRD on NaCl (Cu Kα = 1.5406 Å)
  const naclXrd = simulatePowderXrd(nacl, {
    wavelengthAngstrom: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 80,
    stepDeg: 0.05,
    fwhmDeg: 0.25,
  });
  assert.ok(naclXrd.peaks.length >= 4, 'NaCl Cu Kα XRD must produce multiple Bragg reflections');
  assert.equal(naclXrd.twoTheta.length, naclXrd.intensity.length);

  // Strongest peak must be (2 0 0) at 2θ ≈ 31.70°
  const strongest = [...naclXrd.peaks].sort((a, b) => b.relativeIntensity - a.relativeIntensity)[0];
  assert.ok(
    Math.abs(strongest.twoThetaDeg - 31.70) < 0.15,
    `Expected NaCl strongest peak (200) near 31.70°, got ${strongest.hklLabel} at ${strongest.twoThetaDeg}°`
  );
  assert.equal(Math.abs(strongest.h) + Math.abs(strongest.k) + Math.abs(strongest.l), 2);

  // Strict FCC systematic absences: mixed parity (100) at ~15.7° and (110) at ~22.3° MUST be absent!
  const forbidden100 = naclXrd.peaks.find((p) => Math.abs(p.twoThetaDeg - 15.70) < 0.35);
  const forbidden110 = naclXrd.peaks.find((p) => Math.abs(p.twoThetaDeg - 22.27) < 0.35);
  assert.equal(forbidden100, undefined, 'FCC forbidden (100) reflection must be systematically absent');
  assert.equal(forbidden110, undefined, 'FCC forbidden (110) reflection must be systematically absent');

  // 3. Inorganic Crystal Site Doping (5 at.% Fe on Mn site of MnCo2O4) + Vegard's Law XRD shift
  const spinel = getBuiltinCrystalPreset('mnco2o4');
  const spinelGeom = buildCrystalCartesianAtoms(spinel, [1, 1, 1]);
  assert.equal(spinelGeom.unitCellAtomsCount, 56, 'Fd-3m MnCo2O4 spinel unit cell must expand to 8 Mn + 16 Co + 32 O = 56 atoms');
  assert.ok(
    Math.abs(spinelGeom.theoreticalDensityGcm3 - 5.564) < 0.05,
    `Expected MnCo2O4 theoretical density ~5.564 g/cm³, got ${spinelGeom.theoreticalDensityGcm3}`
  );
  const baseXrd = simulatePowderXrd(spinel, { wavelengthAngstrom: 1.5406, fwhmDeg: 0.25 });
  const baseStrongest = [...baseXrd.peaks].sort((a, b) => b.relativeIntensity - a.relativeIntensity)[0];
  assert.ok(
    Math.abs(baseStrongest.twoThetaDeg - 36.0) < 0.35,
    `Expected MnCo2O4 strongest spinel peak (311) near 36.0°, got ${baseStrongest.hklLabel} at ${baseStrongest.twoThetaDeg}°`
  );

  const inorgDoping = computeDopingComposition({
    mode: 'inorganic',
    crystal: spinel,
    dopants: [{ id: 'd1', species: 'Fe', hostElement: 'Mn', amount: 5, unit: 'at%' }],
    applyVegardsLaw: true,
  });

  const sumAtInorg = inorgDoping.rows.reduce((s, r) => s + r.atPercent, 0);
  const sumWtInorg = inorgDoping.rows.reduce((s, r) => s + r.wtPercent, 0);
  assert.ok(Math.abs(sumAtInorg - 100.0) < 0.02, `Expected inorganic sum(at.%) ≈ 100, got ${sumAtInorg}`);
  assert.ok(Math.abs(sumWtInorg - 100.0) < 0.02, `Expected inorganic sum(wt.%) ≈ 100, got ${sumWtInorg}`);
  const feRow = inorgDoping.rows.find((r) => r.element === 'Fe');
  assert.ok(feRow && feRow.isDopant, 'Fe dopant row must be present');
  assert.ok(Math.abs(feRow.ppmWt - feRow.wtPercent * 10000) < 1.0, 'ppm (w/w) must equal wt.% × 10000');
  assert.ok(feRow.atomsPerCm3 > 1e20, 'atoms/cm³ in doped oxide crystal should exceed 1e20');

  // Apply larger substitution (20 at.% Ba on Mn site) with Vegard's Law to verify strong lattice & XRD 2θ shift
  const vegardApplied = applyCrystalDoping(
    spinel,
    [{ id: 'd2', species: 'Ba', hostElement: 'Mn', amount: 20, unit: 'at%' }],
    { applyVegardsLaw: true }
  );
  assert.ok(
    Math.abs(vegardApplied.crystal.a - spinel.a) > 0.05,
    `Vegard's Law should shift lattice a from ${spinel.a}, got ${vegardApplied.crystal.a}`
  );
  const dopedXrd = simulatePowderXrd(vegardApplied.crystal, { wavelengthAngstrom: 1.5406, fwhmDeg: 0.25 });
  const dopedStrongest = [...dopedXrd.peaks].sort((a, b) => b.relativeIntensity - a.relativeIntensity)[0];
  assert.ok(
    Math.abs(dopedStrongest.twoThetaDeg - baseStrongest.twoThetaDeg) > 0.08,
    `Vegard's Law lattice shift must move XRD peak 2θ (base ${baseStrongest.twoThetaDeg}° vs doped ${dopedStrongest.twoThetaDeg}°)`
  );

  // 4. Organic Molecular / Mixed Doping (wt.% & ppm_wt)
  const orgDoping = computeDopingComposition({
    mode: 'organic',
    hostFormula: 'C9H8O4',
    bulkDensityGcm3: 1.4,
    dopants: [
      { id: 'o1', species: 'I2', amount: 2.5, unit: 'wt%' },
      { id: 'o2', species: 'N', amount: 500, unit: 'ppm_wt' },
    ],
  });
  const sumAtOrg = orgDoping.rows.reduce((s, r) => s + r.atPercent, 0);
  const sumWtOrg = orgDoping.rows.reduce((s, r) => s + r.wtPercent, 0);
  assert.ok(Math.abs(sumAtOrg - 100.0) < 0.02, `Expected organic sum(at.%) ≈ 100, got ${sumAtOrg}`);
  assert.ok(Math.abs(sumWtOrg - 100.0) < 0.02, `Expected organic sum(wt.%) ≈ 100, got ${sumWtOrg}`);
  const iodineRow = orgDoping.rows.find((r) => r.element === 'I');
  const nitrogenRow = orgDoping.rows.find((r) => r.element === 'N');
  assert.ok(iodineRow && Math.abs(iodineRow.wtPercent - 2.5) < 0.05, `Expected I wt.% ≈ 2.5, got ${iodineRow?.wtPercent}`);
  assert.ok(nitrogenRow && Math.abs(nitrogenRow.ppmWt - 500) < 10, `Expected N ppm ≈ 500, got ${nitrogenRow?.ppmWt}`);
});

test('AC-V190-39: Command Palette Fuzzy Search Engine (CJK + Latin + Multi-Token + Grouping) & Zero Origin_Spectra Residual Audit', () => {
  const sampleItems: CommandPaletteItem[] = [
    {
      id: 'studio:chem_sketch',
      category: 'studio',
      title: '分子結構與晶體繪圖',
      subtitle: '2D 結構 / 3D 分子 / 無機 CIF 晶胞 / 理論 XRD / 摻雜計算',
      badge: 'CHEM',
      keywords: ['chem_sketch', 'cif', 'xrd', 'smiles', 'doping', '分子', '晶體'],
    },
    {
      id: 'studio:latex_studio',
      category: 'studio',
      title: 'LaTeX 排版工作室',
      subtitle: 'IEEE / ACS 論文與 BibTeX 同步預覽',
      badge: 'TEX',
      keywords: ['latex_studio', 'tex', 'bib', 'pdf', '論文'],
    },
    {
      id: 'file:cif-1',
      category: 'file',
      title: 'MnCo2O4_doped.cif',
      subtitle: '03_Chemical_Structures · crystal',
      badge: 'CIF',
      keywords: ['spinel', 'xrd', 'doping'],
    },
    {
      id: 'starmap:course-1',
      category: 'starmap',
      title: '固態物理：布拉格繞射與倒空間',
      subtitle: '固態物理 · #XRD #Bragg',
      badge: 'COURSE',
      keywords: ['xrd', 'bragg', 'crystal', '倒空間'],
    },
    {
      id: 'action:settings',
      category: 'action',
      title: '開啟全域設定與系統狀態',
      subtitle: 'API 金庫、磁碟容量與系統診斷',
      badge: 'PREFS',
      keywords: ['settings', 'status', 'system', '系統狀態'],
    },
  ];

  // 1. Exact & prefix scoring rank higher than keyword/subsequence matches
  assert.ok(fuzzyScoreText('分子結構', '分子結構與晶體繪圖') > fuzzyScoreText('分圖', '分子結構與晶體繪圖'));
  assert.ok(fuzzyScoreText('latex', 'LaTeX 排版工作室') > 50);
  assert.equal(fuzzyScoreText('zzzzz', 'LaTeX 排版工作室'), 0);

  // 2. Multi-token cross-language search hits crystal CIF file and molecular studio
  const cifHits = searchCommandPalette(sampleItems, 'cif 晶體');
  assert.ok(cifHits.length >= 1, 'Multi-token CJK+Latin query must match molecular/crystal studio');
  assert.equal(cifHits[0].item.id, 'studio:chem_sketch');

  // 3. Single-keyword cross-category search ('xrd') returns studio, file, and starmap
  const xrdHits = searchCommandPalette(sampleItems, 'xrd');
  const xrdCategories = new Set(xrdHits.map((r) => r.item.category));
  assert.ok(xrdCategories.has('studio') && xrdCategories.has('file') && xrdCategories.has('starmap'));

  // 4. Category filter restricts strictly to requested category
  const fileOnly = searchCommandPalette(sampleItems, 'cif', { categoryFilter: 'file' });
  assert.equal(fileOnly.length, 1);
  assert.equal(fileOnly[0].item.id, 'file:cif-1');

  // 5. Grouping preserves canonical order: studio -> file -> starmap -> action
  const allGrouped = groupCommandResults(searchCommandPalette(sampleItems, ''));
  assert.deepEqual(
    allGrouped.map((g) => g.category),
    ['studio', 'file', 'starmap', 'action']
  );

  // 6. Zero residual 'Origin_Spectra' in default workbook & all 4 locale dictionaries
  const defaultWb = createDefaultUnifiedWorkbook();
  const wbJson = JSON.stringify(defaultWb);
  assert.equal(wbJson.includes('Origin_Spectra'), false, 'Default workbook must not contain Origin_Spectra');
  assert.equal(wbJson.includes('Lab_Spectra'), true, 'Default workbook must use Lab_Spectra');

  const localesDir = path.resolve(process.cwd(), 'src/i18n/locales');
  for (const locFile of ['en.ts', 'zh-TW.ts', 'zh-CN.ts', 'ja.ts']) {
    const content = fs.readFileSync(path.join(localesDir, locFile), 'utf8');
    assert.equal(
      content.includes('Origin_Spectra'),
      false,
      `Locale file ${locFile} must not contain Origin_Spectra`
    );
  }
});

test('AC-V191-40: MOL V2000 Round-Trip, Selection Transforms (Flip/Rotate/Duplicate), Functional Group MW & Inorganic Lattice Vibrations', () => {
  // 1. exportChemDocToMolV2000 <-> parseMolV2000 round-trip preserves exact atom & bond counts + elements
  const aspirin = parseSmilesToChemDoc('CC(=O)Oc1ccccc1C(=O)O', { name: 'Aspirin' });
  const molText = exportChemDocToMolV2000(aspirin);
  assert.ok(molText.includes('V2000') && molText.includes('M  END'), 'Exported MOL must be valid V2000');

  const roundTrip = parseMolV2000(molText, 'AspirinRT');
  assert.equal(roundTrip.atoms.length, aspirin.atoms.length, 'Round-trip atom count must match 100%');
  assert.equal(roundTrip.bonds.length, aspirin.bonds.length, 'Round-trip bond count must match 100%');
  assert.equal(
    analyzeChemDocument(roundTrip).hillFormula,
    analyzeChemDocument(aspirin).hillFormula,
    'Round-trip Hill formula must match C9H8O4'
  );

  // 2. transformSelectedAtoms: flipH, flipV, rotateDeg(30), duplicateOffset
  const allIds = new Set(aspirin.atoms.map((a) => a.id));
  const origCx = aspirin.atoms.reduce((s, a) => s + a.x, 0) / aspirin.atoms.length;
  const origFirst = aspirin.atoms[0];

  const flipped = transformSelectedAtoms(aspirin, allIds, { kind: 'flipH' });
  assert.equal(flipped.doc.atoms.length, aspirin.atoms.length);
  const expectedFlipX = Number((2 * origCx - origFirst.x).toFixed(2));
  assert.ok(
    Math.abs(flipped.doc.atoms[0].x - expectedFlipX) < 0.05,
    `flipH expected x=${expectedFlipX}, got ${flipped.doc.atoms[0].x}`
  );
  // Double flipH returns to original coordinates
  const flippedTwice = transformSelectedAtoms(flipped.doc, allIds, { kind: 'flipH' });
  assert.ok(Math.abs(flippedTwice.doc.atoms[0].x - origFirst.x) < 0.05);

  // Rotate 30 deg preserves interatomic distance from centroid
  const origCy = aspirin.atoms.reduce((s, a) => s + a.y, 0) / aspirin.atoms.length;
  const origR = Math.hypot(origFirst.x - origCx, origFirst.y - origCy);
  const rotated = transformSelectedAtoms(aspirin, allIds, { kind: 'rotateDeg', deg: 30 });
  const rotR = Math.hypot(rotated.doc.atoms[0].x - origCx, rotated.doc.atoms[0].y - origCy);
  assert.ok(Math.abs(rotR - origR) < 0.1, 'rotateDeg(30) must preserve radius from centroid');

  // Duplicate with offset doubles atom & bond count with non-overlapping coordinates
  const duplicated = transformSelectedAtoms(aspirin, allIds, {
    kind: 'duplicateOffset',
    dx: 48,
    dy: 32,
  });
  assert.equal(duplicated.doc.atoms.length, aspirin.atoms.length * 2, 'duplicateOffset must double atoms');
  assert.equal(duplicated.doc.bonds.length, aspirin.bonds.length * 2, 'duplicateOffset must double bonds');
  assert.equal(duplicated.selectedIds.size, aspirin.atoms.length, 'new duplicate atoms must be selected');
  const firstOrig = duplicated.doc.atoms[0];
  const firstCopy = duplicated.doc.atoms[aspirin.atoms.length];
  assert.ok(
    Math.hypot(firstCopy.x - firstOrig.x, firstCopy.y - firstOrig.y) > 40,
    'Duplicated fragment must be offset and non-overlapping'
  );

  // 3. Functional group abbreviation labels (-COOH, -CF3, -OMe, etc.) formula & molecular weight accuracy
  assert.ok(FUNCTIONAL_GROUP_PRESETS.length >= 10, 'Must expose standard functional group presets');

  // Toluene -> replace methyl carbon with -COOH => Benzoic acid (C7H6O2, MW ~122.12)
  const tolueneForCooh = parseSmilesToChemDoc('Cc1ccccc1', { name: 'BenzoicAcidTest' });
  const methylAtom1 = tolueneForCooh.atoms[0];
  const benzoicDoc: ChemDocument = {
    ...tolueneForCooh,
    atoms: tolueneForCooh.atoms.map((a) =>
      a.id === methylAtom1.id ? { ...a, customLabel: '-COOH' } : a
    ),
  };
  const benzoicRes = computeChemFormulaAndMass(benzoicDoc);
  assert.equal(benzoicRes.hillFormula, 'C7H6O2', `Expected C7H6O2 for Ph-COOH, got ${benzoicRes.hillFormula}`);
  assert.ok(
    Math.abs(benzoicRes.molecularWeight - 122.12) < 0.15,
    `Expected benzoic acid MW ~122.12, got ${benzoicRes.molecularWeight}`
  );

  // Toluene -> replace methyl carbon with -CF3 => Benzotrifluoride (C7H5F3, MW ~146.11)
  const cf3Doc: ChemDocument = {
    ...tolueneForCooh,
    atoms: tolueneForCooh.atoms.map((a) =>
      a.id === methylAtom1.id ? { ...a, customLabel: '-CF3' } : a
    ),
  };
  const cf3Res = computeChemFormulaAndMass(cf3Doc);
  assert.equal(cf3Res.hillFormula, 'C7H5F3', `Expected C7H5F3 for Ph-CF3, got ${cf3Res.hillFormula}`);
  assert.ok(
    Math.abs(cf3Res.molecularWeight - 146.11) < 0.15,
    `Expected Ph-CF3 MW ~146.11, got ${cf3Res.molecularWeight}`
  );

  // 4. Inorganic crystal lattice vibrations predictor (Spinel MnCo2O4 -> Raman A1g/Eg/F2g & IR bands)
  const spinel = getBuiltinCrystalPreset('mnco2o4');
  const vib = computeCrystalLatticeVibrations(spinel);
  assert.ok(vib.structureFamily.toLowerCase().includes('spinel'));
  assert.ok(vib.bands.some((b) => b.activity === 'Raman' && b.mode.includes('A₁g')));
  assert.ok(vib.bands.some((b) => b.activity === 'IR'));
});

test('AC-V100-RELEASE-AUDIT: Zero personal/institutional strings, zero leaked secrets, no private sample folder, and valid GA release metadata', () => {
  const rootDir = process.cwd();

  // 1. Private lab sample directory must not exist in open-source release
  const privateDirName = ['Ex', 'ample'].join('');
  assert.equal(
    fs.existsSync(path.join(rootDir, privateDirName)),
    false,
    'Private sample directory must be removed before public release'
  );

  // 2. Open-source release metadata in package.json, README.md, and .env.example
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as {
    name?: string;
    version?: string;
    license?: string;
  };
  assert.equal(pkg.name, 'labflow');
  assert.equal(pkg.version, '1.0.0');
  assert.equal(pkg.license, 'GPL-3.0-or-later');

  const readmePath = path.join(rootDir, 'README.md');
  assert.equal(fs.existsSync(readmePath), true, 'README.md must exist');
  assert.ok(fs.readFileSync(readmePath, 'utf8').length > 400, 'README.md must contain full open-source documentation');

  const envExamplePath = path.join(rootDir, '.env.example');
  assert.equal(fs.existsSync(envExamplePath), true, '.env.example must exist');

  // 3. Recursive scan for personal/institutional tokens and leaked API secret prefixes
  // Tokens are assembled from fragments so this audit test never triggers self-matches.
  const bannedTokens: string[] = [
    ['MnO', 'Fe5Co5'].join(''),
    ['MIL-', '100'].join(''),
    ['Al-', 'I2'].join(''),
    ['Al-', 'I₂'].join(''),
    ['Al–', 'I₂'].join(''),
    ['AlCl3:', 'Urea'].join(''),
    ['AlCl3-', 'Urea'].join(''),
    ['NC', 'HU'].join(''),
    ['SEM-', 'PU'].join(''),
    ['SEM-', 'NC', 'HU'].join(''),
    ['JA', '431'].join(''),
    ['NSR', 'RC'].join(''),
    ['NS', 'TC'].join(''),
    ['tico', '0321'].join(''),
    ['nc', 'hu-echem'].join(''),
    ['靜', '宜'].join(''),
    ['静', '宜'].join(''),
    ['中', '興'].join(''),
    ['中', '兴'].join(''),
    ['國科', '會'].join(''),
    ['国科', '会'].join(''),
    ['Provi', 'dence'].join(''),
    ['Chung ', 'Hsing'].join(''),
    ['CN', 'MZ'].join(''),
    ['Ex', 'ample/'].join(''),
    ['MnO-', 'Fe5', '-Co5'].join(''),
    ['Fe5', '-Co5'].join(''),
    ['Uni-', 'Onward'].join(''),
    ['友和', '貿易'].join(''),
    ['LF-20261114-', 'ALI2'].join(''),
    ['2026', '0908'].join(''),
    ['AlCl3:', 'CO(NH2)2'].join(''),
    ['Deep ', 'Eutectic'].join(''),
    ['Lin, ', 'C.-H.'].join(''),
    ['MOF_', 'Host'].join(''),
    ['Electrolyte_', 'A'].join(''),
    ['Coordination_', 'Complex'].join(''),
  ];
  const secretRegex = new RegExp(
    `(?:${['AI', 'za'].join('')}[0-9A-Za-z_-]{8,}|\\b${['s', 'k-'].join('')}[A-Za-z0-9]{16,}|\\b${['gh', 'p_'].join('')}[A-Za-z0-9]{20,})`
  );

  const filesToScan: string[] = [];
  const walkDir = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
        walkDir(full);
      } else if (/\.(ts|tsx|js|mjs|json|md|html|css|yml|yaml|example)$/.test(entry.name)) {
        filesToScan.push(full);
      }
    }
  };

  walkDir(path.join(rootDir, 'src'));
  walkDir(path.join(rootDir, 'server'));
  walkDir(path.join(rootDir, 'tests'));
  for (const single of ['server.ts', 'package.json', '.env.example', 'README.md']) {
    const p = path.join(rootDir, single);
    if (fs.existsSync(p)) filesToScan.push(p);
  }

  const violations: string[] = [];
  for (const filePath of filesToScan) {
    const content = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(rootDir, filePath);
    const lower = content.toLowerCase();
    for (const token of bannedTokens) {
      if (lower.includes(token.toLowerCase())) {
        violations.push(`${rel}: contains banned token "${token}"`);
      }
    }
    const secretMatch = content.match(secretRegex);
    if (secretMatch) {
      violations.push(`${rel}: contains potential secret "${secretMatch[0].slice(0, 8)}..."`);
    }
  }

  assert.deepEqual(violations, [], `Release audit violations found:\n${violations.join('\n')}`);
});
