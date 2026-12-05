// SPDX-License-Identifier: GPL-3.0-or-later
import express, { Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';

import { packChartStateBinary } from './src/engines/mathUtils';
import {
  analyzeCvDunnTrasatti,
  analyzeGcdCycles,
  analyzeLsvTafel,
  analyzePeis,
  buildSampleABenchmarkData,
  CvScanCurve,
  extractGcdCycleFromMpr,
  GcdCycleInput,
  parseBioLogicMpr,
  parseBioLogicMpt,
} from './src/engines/electrochemEngine';
import {
  analyzeSynchrotronXas,
  analyzeWilliamsonHall,
  analyzeXpsRegion,
  convertXrdWavelength,
  pseudoVoigtPeak,
} from './src/engines/spectroscopyEngines';
import {
  analyzeAcousticSignal,
  analyzeAfmPlaneLeveling,
  analyzeBetIsotherm,
  analyzeSaedLattice2dFft,
  analyzeTgaKissinger,
  generateSemMultiPageTiff,
  processNmrFid,
  runNipalsPlsSem,
} from './src/engines/nmrAcousticMicroscopyThermalEngine';
import { GoogleGenAI } from '@google/genai';
import {
  BloodlineGraphEngine,
  buildKnowledgeStarMap,
  calculateHydrothermalMass,
  CircularFormulaDependencyError,
  createDefaultAiRouterConfig,
  createNoteRevision,
  Critic,
  deriveEd25519KeyPair,
  DriveVfsFile,
  evaluateReactiveSpreadsheet,
  fitOriginFdfModel,
  generateLinuxCloudLatex,
  getLabBudgetSummary,
  getRoleCapabilities,
  hybridRagSearch,
  inferDomainFromFilename,
  LabxProjectPayload,
  LamportCrdtGraph,
  LimsSampleNode,
  lintLatexLinuxPreamble,
  NoteRevision,
  NoteSnapshot,
  packLabxContainer,
  parseDmsCoaDocument,
  parseOriginFdf,
  querySampleAncestry,
  reconstructSnapshot,
  resolveAiRoute,
  RolePermissionError,
  runAntigraitySelfHealingFit,
  runIdleIndexPass,
  sha256Hex,
  SignatureVerificationError,
  signLabxPayload,
  StarMapDoc,
  SystemRole,
  unpackLabxContainer,
  verifyLabxIntegrity,
  verifyRevisionChain,
} from './src/engines/corePlatformEngine';
import {
  dispatchCollabBotEvent,
  ECOSYSTEM_CATALOG,
  exportStarMapCitationsToRis,
  parseRisToStarMapNodes,
  queryUnifiedSciData,
  queryUnifiedSciDataLive,
  routeFileToStorageTier,
  SciDataDomain,
  VFS_PROVIDERS,
  VfsProviderId,
} from './src/engines/ecosystemGatewayEngine';
import {
  applyEnvInjectedCredentials,
  assertCanManageOrgVault,
  buildDistributedSnapshotForMember,
  CloudCredentialRecord,
  createDefaultCloudVaultRecords,
  createDefaultOrgUnitConfig,
  decryptVaultPayload,
  encryptVaultPayload,
  mapManifestToSciDataEnterpriseKeys,
  ORG_UNIT_PRESETS,
  OrgUnitConfig,
  PersistedVaultSnapshot,
  revokeCloudVaultCredential,
  upsertCloudVaultCredential,
  WorkspaceProvisionMode,
} from './src/engines/credentialVaultEngine';
import { createCloudSyncService, registerCloudSyncRoutes } from './server/cloudSyncService';
import { createChemIntelService, registerChemIntelRoutes } from './server/chemIntelService';
import { createWorkspaceFsService, registerWorkspaceFsRoutes } from './server/workspaceFsService';

interface StoredNote {
  id: string;
  confidential: boolean;
  revisions: NoteRevision[];
  current: NoteSnapshot;
}

const crdtGraph = new LamportCrdtGraph();
const benchSeed = buildSampleABenchmarkData();
const bloodlineEngine = new BloodlineGraphEngine({
  sampleCode: 'Workspace_Session',
  massMg: 1.0,
  c1sMeasuredEv: 285.1,
  c1sReferenceEv: 284.8,
  peisRsOhm: 0.52,
  dunnCapPct: 74.5,
  gcdInputs: benchSeed.gcdInputs,
});

const aiRouterConfig = createDefaultAiRouterConfig();
let orgUnitConfig: OrgUnitConfig = createDefaultOrgUnitConfig();
let cloudVaultRecords: CloudCredentialRecord[] = createDefaultCloudVaultRecords();
// Server-only secret store; raw values are NEVER returned to browser clients
const serverVaultSecrets = new Map<string, string>();
const DATA_BASE_DIR = path.resolve(
  process.env.LABFLOW_DATA_DIR?.trim() || path.resolve(process.cwd(), 'data')
);
const WORKSPACE_DIR = path.join(DATA_BASE_DIR, 'workspace');
const VAULT_ENC_PATH = path.join(DATA_BASE_DIR, 'vault', 'cloud_vault.enc.json');
const VAULT_MASTER_SECRET =
  process.env.LABFLOW_VAULT_MASTER_SECRET?.trim() ||
  sha256Hex(`labflow-vault-master-2026:${process.env.LABFLOW_DATA_DIR?.trim() ? DATA_BASE_DIR : process.cwd()}`);
let envInjectedServices: string[] = [];

function persistCloudVaultToDisk(): void {
  const dir = path.dirname(VAULT_ENC_PATH);
  fs.mkdirSync(dir, { recursive: true });
  const snapshot: PersistedVaultSnapshot = {
    version: 1,
    savedAt: new Date().toISOString(),
    orgUnit: orgUnitConfig,
    vaultRecords: cloudVaultRecords,
    secrets: Object.fromEntries(serverVaultSecrets.entries()),
  };
  const encrypted = encryptVaultPayload(snapshot, VAULT_MASTER_SECRET);
  const tmpPath = `${VAULT_ENC_PATH}.tmp`;
  fs.writeFileSync(tmpPath, encrypted, 'utf8');
  fs.renameSync(tmpPath, VAULT_ENC_PATH);
}

function initializePersistedCloudVault(): void {
  if (fs.existsSync(VAULT_ENC_PATH)) {
    try {
      const rawEnc = fs.readFileSync(VAULT_ENC_PATH, 'utf8');
      const restored = decryptVaultPayload<PersistedVaultSnapshot>(rawEnc, VAULT_MASTER_SECRET);
      if (restored?.orgUnit && Array.isArray(restored.vaultRecords)) {
        orgUnitConfig = restored.orgUnit;
        cloudVaultRecords = restored.vaultRecords;
        serverVaultSecrets.clear();
        for (const [k, v] of Object.entries(restored.secrets ?? {})) {
          if (typeof v === 'string' && v.trim()) serverVaultSecrets.set(k, v);
        }
      }
    } catch (err) {
      console.warn('Could not decrypt existing cloud_vault.enc.json; initializing defaults.', err);
    }
  }
  const injected = applyEnvInjectedCredentials(cloudVaultRecords, serverVaultSecrets, process.env);
  cloudVaultRecords = injected.records;
  envInjectedServices = injected.injectedServiceIds;
}

initializePersistedCloudVault();

const cloudSyncService = createCloudSyncService({
  vault: {
    getSecret: (key: string) => serverVaultSecrets.get(key),
    setSecret: (key: string, value: string) => {
      serverVaultSecrets.set(key, value);
    },
    deleteSecret: (key: string) => {
      serverVaultSecrets.delete(key);
    },
    persistVault: () => persistCloudVaultToDisk(),
  },
});

const chemIntelService = createChemIntelService({
  vault: {
    getSecret: (key: string) => serverVaultSecrets.get(key),
    setSecret: (key: string, value: string) => {
      serverVaultSecrets.set(key, value);
    },
    deleteSecret: (key: string) => {
      serverVaultSecrets.delete(key);
    },
    persistVault: () => persistCloudVaultToDisk(),
  },
});

const workspaceFsService = createWorkspaceFsService();

const experimenterKey = deriveEd25519KeyPair('researcher_01', 'experimenter', 'labflow-exp-key-2026');
const advisorKey = deriveEd25519KeyPair('prof-advisor', 'advisor', 'labflow-pi-key-2026');
let activeLabxState: LabxProjectPayload | null = null;
const DRIVE_SYNC_DIR = path.join(DATA_BASE_DIR, 'drive_sync');

// Seed clean minimal ELN starter record (with genuine SHA-256 hash chain)
function seedInitialNotes(): Map<string, StoredNote> {
  const map = new Map<string, StoredNote>();
  const s1: NoteSnapshot = {
    title: 'Untitled ELN Record',
    blocks: [
      {
        id: 'blk-1',
        type: 'markdown',
        content: 'New electronic laboratory notebook entry. Add observations, equations, and linked datasets.',
      },
    ],
  };
  const rev1 = createNoteRevision([], null, s1, 'researcher_01');
  map.set('note-eln-01', { id: 'note-eln-01', confidential: false, revisions: [rev1], current: s1 });
  return map;
}

const notesStore = seedInitialNotes();

const limsSamples: LimsSampleNode[] = [
  {
    sampleCode: 'SUB-01',
    name: 'Reference Substrate',
    parentCodes: [],
    protocolSummary: 'Standard cleaned substrate',
    status: 'archived',
  },
  {
    sampleCode: 'MAT-01',
    name: 'Synthesized Material Lot #1',
    parentCodes: ['SUB-01'],
    protocolSummary: 'Standard preparation protocol',
    status: 'characterizing',
  },
  {
    sampleCode: 'EXP-01',
    name: 'Test Sample #1',
    parentCodes: ['MAT-01'],
    protocolSummary: 'Baseline analytical characterization',
    status: 'characterizing',
  },
];

const starMapSeedDocs: StarMapDoc[] = [
  {
    id: 'note-eln-01',
    title: 'Lab Notebook Entry',
    kind: 'note',
    text: 'Links [[Reference Sample]], [[Analytical Dataset]], and [[Literature Reference]].',
  },
  {
    id: 'sample-ref-01',
    title: 'Reference Sample',
    kind: 'sample',
    text: 'Prepared sample tracked in [[Lab Notebook Entry]] and [[Analytical Dataset]].',
  },
  {
    id: 'spec-ref-01',
    title: 'Analytical Dataset',
    kind: 'spectrum',
    text: 'Quantitative measurements linked to [[Reference Sample]] and [[Manuscript Draft]].',
  },
  {
    id: 'lit-ref-01',
    title: 'Literature Reference',
    kind: 'zotero',
    text: 'Background reference cited in [[Lab Notebook Entry]] and [[Manuscript Draft]].',
  },
  {
    id: 'manuscript-draft',
    title: 'Manuscript Draft',
    kind: 'note',
    text: 'Summary document incorporating [[Analytical Dataset]] and [[Literature Reference]].',
  },
];

function sendProblem(res: Response, status: number, title: string, detail: string, instance: string) {
  res.status(status).json({
    type: 'https://labflow.science/errors/validation',
    title,
    status,
    detail,
    instance,
    trace_id: `lf-${Date.now().toString(36)}`,
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', version: '1.0.0', engines: 14 });
  });

  // LabFlow v14.0 Real Bidirectional Cloud Sync (Google Drive v3 × Microsoft OneDrive Graph v1.0)
  registerCloudSyncRoutes(app, cloudSyncService);

  // LabFlow v15.0 Global Private Chem/Spectral API Vault & Layered ChemDraw Intelligence
  registerChemIntelRoutes(app, chemIntelService);

  // LabFlow v16.0 Sandboxed Physical Disk Workspace Filesystem (data/workspace/)
  registerWorkspaceFsRoutes(app, workspaceFsService);

  // 14.A Electrochemistry
  app.post('/api/v1/electrochem/analyze', (req: Request, res: Response) => {
    try {
      const { rawMpt, rawMprBase64, dataset = 'benchmark', fileName } = req.body ?? {};
      const bench = buildSampleABenchmarkData();

      const extractStabilizedCycle = (
        rows: Record<string, number[]>,
        targetCount = 120
      ): { voltageV: number[]; currentMa: number[] } => {
        const vAll = rows['Ewe/V'] ?? rows['<Ewe>/V'] ?? [];
        const iAll = rows['<I>/mA'] ?? rows['I/mA'] ?? [];
        const cycAll = rows['cycle number'] ?? [];
        let startIdx = 0;
        let endIdx = vAll.length;
        if (cycAll.length === vAll.length && vAll.length > 0) {
          const uniqueCycles = Array.from(new Set(cycAll.map((c) => Math.round(c)))).sort((a, b) => a - b);
          const chosenCycle =
            uniqueCycles.length >= 2 ? uniqueCycles[uniqueCycles.length - 2] : uniqueCycles[0];
          const indices: number[] = [];
          for (let i = 0; i < cycAll.length; i++) {
            if (Math.round(cycAll[i]) === chosenCycle) indices.push(i);
          }
          if (indices.length >= 20) {
            startIdx = indices[0];
            endIdx = indices[indices.length - 1] + 1;
          }
        }
        const vSlice = vAll.slice(startIdx, endIdx);
        const iSlice = iAll.slice(startIdx, endIdx);
        if (vSlice.length <= targetCount) return { voltageV: vSlice, currentMa: iSlice };
        const voltageV: number[] = [];
        const currentMa: number[] = [];
        for (let k = 0; k < targetCount; k++) {
          const idx = Math.min(
            vSlice.length - 1,
            Math.floor((k / (targetCount - 1)) * (vSlice.length - 1))
          );
          voltageV.push(vSlice[idx]);
          currentMa.push(iSlice[idx]);
        }
        return { voltageV, currentMa };
      };

      // Case 1: Uploaded binary BioLogic .mpr
      if (typeof rawMprBase64 === 'string' && rawMprBase64.trim()) {
        const buf = Buffer.from(rawMprBase64, 'base64');
        if (buf.byteLength === 0) {
          return sendProblem(
            res,
            400,
            'Empty .mpr Binary File',
            `Uploaded file "${fileName ?? 'unknown.mpr'}" has 0 bytes.`,
            req.path
          );
        }
        const downsampleGcdCurves = (inputs: GcdCycleInput[], maxPts = 90) =>
          inputs.map((c) => {
            const t0 = c.timeChargeS[0] ?? 0;
            const tAll = [...c.timeChargeS, ...c.timeDischargeS].map((t) => Number((t - t0).toFixed(3)));
            const vAll = [...c.voltageChargeV, ...c.voltageDischargeV];
            if (tAll.length <= maxPts) {
              return { currentDensityAG: c.currentDensityAG, timeS: tAll, voltageV: vAll };
            }
            const timeS: number[] = [];
            const voltageV: number[] = [];
            for (let k = 0; k < maxPts; k++) {
              const idx = Math.min(tAll.length - 1, Math.floor((k / (maxPts - 1)) * (tAll.length - 1)));
              timeS.push(tAll[idx]);
              voltageV.push(vAll[idx]);
            }
            return { currentDensityAG: c.currentDensityAG, timeS, voltageV };
          });

        const parsedMpr = parseBioLogicMpr(new Uint8Array(buf));
        let cv = analyzeCvDunnTrasatti(bench.cvScans, 10);
        let gcdInputs: GcdCycleInput[] = bench.gcdInputs;
        let gcd = analyzeGcdCycles(gcdInputs);
        let peis = analyzePeis(bench.peisInput);
        let tafel = analyzeLsvTafel(bench.lsvV, bench.lsvI, peis.rsOhm);
        let cvScans: CvScanCurve[] = bench.cvScans;

        if (parsedMpr.technique === 'PEIS' && parsedMpr.rows['freq/Hz']?.length >= 4) {
          peis = analyzePeis({
            freqHz: parsedMpr.rows['freq/Hz'],
            reZOhm: parsedMpr.rows['Re(Z)/Ohm'],
            negImZOhm: parsedMpr.rows['-Im(Z)/Ohm'],
          });
          tafel = analyzeLsvTafel(bench.lsvV, bench.lsvI, peis.rsOhm);
        } else if (parsedMpr.technique === 'CV/LSV' && parsedMpr.rows['Ewe/V']?.length >= 20) {
          const extracted = extractStabilizedCycle(parsedMpr.rows);
          if ((fileName ?? '').toLowerCase().includes('lsv')) {
            tafel = analyzeLsvTafel(extracted.voltageV, extracted.currentMa, peis.rsOhm);
          } else {
            const rateGuess = /20mv/i.test(fileName ?? '') ? 20 : /50mv/i.test(fileName ?? '') ? 50 : 10;
            cvScans = [
              { scanRateMvS: rateGuess, voltageV: extracted.voltageV, currentMa: extracted.currentMa },
              ...bench.cvScans.filter((s) => s.scanRateMvS !== rateGuess),
            ];
            cv = analyzeCvDunnTrasatti(cvScans, rateGuess);
          }
        } else if (parsedMpr.technique === 'GCD') {
          const mMatch = (fileName ?? '').match(/(\d+(?:\.\d+)?)\s*mA/i);
          const jGuess = mMatch ? parseFloat(mMatch[1]) : 4.0;
          const gcdCycle = extractGcdCycleFromMpr(parsedMpr, jGuess, 1.0);
          if (gcdCycle) {
            gcdInputs = [gcdCycle];
            gcd = analyzeGcdCycles(gcdInputs);
          }
        }

        const physicsCheck = Critic.verifyPhysics({
          rsOhm: peis.rsOhm,
          rctOhm: peis.rctEstimateOhm,
          capacitivePct: cv.dunnByScanRate[0]?.capacitivePct,
        });
        return res.json({
          datasetSource: 'uploaded_mpr',
          activeUpload: {
            fileName: fileName ?? 'uploaded.mpr',
            technique: parsedMpr.technique,
            pointCount: parsedMpr.pointCount,
            columns: parsedMpr.columns,
          },
          cv,
          gcd,
          gcdCurves: downsampleGcdCurves(gcdInputs),
          peis,
          tafel,
          cvScans,
          critic: physicsCheck,
        });
      }

      // Case 2: Reference multi-rate potentiostat synthetic suite (pure-math, zero private raw files)
      if (dataset === 'ref_mpr' || dataset === 'example_mpt' || dataset === 'example_eclab') {
        const refPeis = analyzePeis(bench.peisInput);
        const refCv = analyzeCvDunnTrasatti(bench.cvScans, 10);
        const refTafel = analyzeLsvTafel(bench.lsvV, bench.lsvI, refPeis.rsOhm);
        const refGcd = analyzeGcdCycles(bench.gcdInputs);
        const gcdCurves = bench.gcdInputs.map((c) => {
          const t0 = c.timeChargeS[0] ?? 0;
          return {
            currentDensityAG: c.currentDensityAG,
            timeS: [...c.timeChargeS, ...c.timeDischargeS].map((t) => Number((t - t0).toFixed(3))),
            voltageV: [...c.voltageChargeV, ...c.voltageDischargeV],
          };
        });
        const physicsCheck = Critic.verifyPhysics({
          rsOhm: refPeis.rsOhm,
          rctOhm: refPeis.rctEstimateOhm,
          capacitivePct: refCv.dunnByScanRate.find((d) => d.scanRateMvS === 10)?.capacitivePct,
        });

        return res.json({
          datasetSource: 'ref_mpr',
          mprFilesSummary: [
            { file: 'Calib_PEIS.mpr', technique: 'PEIS', points: bench.peisInput.freqHz.length },
            { file: 'Calib_CV_10mV.mpr', technique: 'CV 10mV/s', points: 120 },
            { file: 'Calib_CV_20mV.mpr', technique: 'CV 20mV/s', points: 120 },
            { file: 'Calib_LSV.mpr', technique: 'LSV', points: bench.lsvV.length },
            { file: 'Calib_GCD_10mA.mpr', technique: 'GCD Multi-Rate', points: bench.gcdInputs.length * 40 },
          ],
          cv: refCv,
          gcd: refGcd,
          gcdCurves,
          peis: refPeis,
          tafel: refTafel,
          cvScans: bench.cvScans,
          critic: physicsCheck,
        });
      }

      // Case 3: Benchmark or ASCII .mpt upload
      const parsedMpt = typeof rawMpt === 'string' && rawMpt.trim() ? parseBioLogicMpt(rawMpt) : null;
      let peisInput = bench.peisInput;
      let cvScans = bench.cvScans;
      let gcdInputs = bench.gcdInputs;
      let lsvV = bench.lsvV;
      let lsvI = bench.lsvI;
      let mptTechnique: string | undefined;

      if (parsedMpt) {
        if (parsedMpt.rows['freq/Hz']?.length && parsedMpt.rows['Re(Z)/Ohm']?.length && parsedMpt.rows['-Im(Z)/Ohm']?.length) {
          mptTechnique = 'PEIS';
          peisInput = {
            freqHz: parsedMpt.rows['freq/Hz'],
            reZOhm: parsedMpt.rows['Re(Z)/Ohm'],
            negImZOhm: parsedMpt.rows['-Im(Z)/Ohm'],
          };
        } else if (parsedMpt.rows['Ewe/V']?.length >= 20 && (parsedMpt.rows['<I>/mA']?.length || parsedMpt.rows['I/mA']?.length)) {
          const ext = extractStabilizedCycle(parsedMpt.rows);
          if ((fileName ?? '').toLowerCase().includes('lsv')) {
            mptTechnique = 'LSV';
            lsvV = ext.voltageV;
            lsvI = ext.currentMa;
          } else {
            mptTechnique = 'CV';
            const rateGuess = /20mv/i.test(fileName ?? '') ? 20 : /50mv/i.test(fileName ?? '') ? 50 : 10;
            cvScans = [
              { scanRateMvS: rateGuess, voltageV: ext.voltageV, currentMa: ext.currentMa },
              ...bench.cvScans.filter((s) => s.scanRateMvS !== rateGuess),
            ];
          }
        } else if (parsedMpt.rows['Ewe/V']?.length >= 10 && parsedMpt.rows['time/s']?.length >= 10) {
          const gcdCycle = extractGcdCycleFromMpr(parsedMpt, 4.0, 1.0);
          if (gcdCycle) {
            mptTechnique = 'GCD';
            gcdInputs = [gcdCycle];
          }
        }
      }

      const cv = analyzeCvDunnTrasatti(cvScans, 10);
      const gcd = analyzeGcdCycles(gcdInputs);
      const gcdCurves = gcdInputs.map((c) => {
        const t0 = c.timeChargeS[0] ?? 0;
        return {
          currentDensityAG: c.currentDensityAG,
          timeS: [...c.timeChargeS, ...c.timeDischargeS].map((t) => Number((t - t0).toFixed(3))),
          voltageV: [...c.voltageChargeV, ...c.voltageDischargeV],
        };
      });
      const peis = analyzePeis(peisInput);
      const tafel = analyzeLsvTafel(lsvV, lsvI, peis.rsOhm);
      const physicsCheck = Critic.verifyPhysics({
        rsOhm: peis.rsOhm,
        rctOhm: peis.rctEstimateOhm,
        capacitivePct: cv.dunnByScanRate.find((d) => d.scanRateMvS === 10)?.capacitivePct,
      });
      res.json({
        datasetSource: parsedMpt ? 'uploaded_mpt' : 'benchmark',
        parsedMpt: parsedMpt ? { ...parsedMpt, technique: mptTechnique } : null,
        cv,
        gcd,
        gcdCurves,
        peis,
        tafel,
        cvScans,
        critic: physicsCheck,
      });
    } catch (err) {
      sendProblem(res, 400, 'Electrochemistry Error', String(err), req.path);
    }
  });

  // 14.B XRD (Synthetic & pure-math synchrotron/benchtop reference standards)
  app.post('/api/v1/xrd/convert', (req: Request, res: Response) => {
    try {
      const {
        dataset = 'synthetic',
        twoTheta,
        intensity,
        lambdaSrc,
        lambdaDst = 1.5418,
        stepDeg = 0.02,
      } = req.body ?? {};

      let srcX: number[] = [];
      let srcY: number[] = [];
      let effectiveLambdaSrc = typeof lambdaSrc === 'number' && lambdaSrc > 0 ? lambdaSrc : 0.77491;
      let instrumentMeta: Record<string, string | number> = {
        institution: 'Synthetic Calibration',
        instrument: 'Synthetic Diffractometer',
        sample: 'XRD Calibration Reference',
      };

      const benchPresets: Record<
        string,
        { sample: string; lambda: number; instrument: string; peaks: [number, number, number][] }
      > = {
        xrd_bench_mos2_a: {
          sample: 'MoS2_Reference_A',
          lambda: 1.5418,
          instrument: 'Benchtop Rigaku Cu Kα (40 kV / 30 mA)',
          peaks: [[14.4, 1400, 0.16], [32.7, 520, 0.22], [39.5, 480, 0.24], [58.3, 390, 0.28]],
        },
        xrd_bench_mos2_b: {
          sample: 'MoS2_Reference_B',
          lambda: 1.5418,
          instrument: 'Benchtop Rigaku Cu Kα (40 kV / 30 mA)',
          peaks: [[14.2, 1180, 0.20], [33.0, 560, 0.25], [39.8, 440, 0.26], [58.6, 350, 0.30]],
        },
        xrd_bench_mos2_c: {
          sample: 'MoS2_Reference_C',
          lambda: 1.5418,
          instrument: 'Benchtop Rigaku Cu Kα (40 kV / 30 mA)',
          peaks: [[14.5, 1320, 0.18], [32.8, 490, 0.22], [44.2, 410, 0.25], [58.4, 370, 0.27]],
        },
      };

      const synchrotronPresets: Record<
        string,
        { sample: string; lambda: number; calibrant: string; peaks: [number, number, number][] }
      > = {
        xrd_ref_lab6: {
          sample: 'Synthetic_Calibrant_A',
          lambda: 0.77491,
          calibrant: 'Standard Calibrant',
          peaks: [[10.7, 920, 0.08], [15.1, 1450, 0.08], [18.6, 860, 0.09], [21.5, 580, 0.09], [24.1, 790, 0.10]],
        },
        xrd_ref_sample_a: {
          sample: 'Synthetic_Pattern_B',
          lambda: 0.77491,
          calibrant: 'Standard Calibrant',
          peaks: [[9.2, 460, 0.14], [15.0, 810, 0.16], [17.7, 1380, 0.15], [21.4, 720, 0.17], [30.6, 540, 0.20]],
        },
        xrd_ref_oxide: {
          sample: 'Synthetic_Pattern_C',
          lambda: 0.77491,
          calibrant: 'Standard Calibrant',
          peaks: [[13.2, 1260, 0.13], [16.4, 540, 0.16], [19.8, 690, 0.18], [26.5, 480, 0.20]],
        },
      };

      if (typeof dataset === 'string' && benchPresets[dataset]) {
        const cfg = benchPresets[dataset];
        srcX = Array.from({ length: 301 }, (_, i) => 10 + i * 0.2);
        srcY = srcX.map((t) =>
          cfg.peaks.reduce((acc, [c, a, w]) => acc + a * Math.exp(-((t - c) ** 2) / (2 * w * w)), 65)
        );
        effectiveLambdaSrc = typeof lambdaSrc === 'number' && lambdaSrc > 0 ? lambdaSrc : cfg.lambda;
        instrumentMeta = {
          institution: 'OpenLab Reference',
          instrument: cfg.instrument,
          sample: cfg.sample,
          pointCount: srcX.length,
        };
      } else if (typeof dataset === 'string' && synchrotronPresets[dataset]) {
        const cfg = synchrotronPresets[dataset];
        srcX = Array.from({ length: 321 }, (_, i) => 5 + i * 0.12);
        srcY = srcX.map((t) =>
          cfg.peaks.reduce((acc, [c, a, w]) => acc + a * Math.exp(-((t - c) ** 2) / (2 * w * w)), 75)
        );
        effectiveLambdaSrc = typeof lambdaSrc === 'number' && lambdaSrc > 0 ? lambdaSrc : cfg.lambda;
        instrumentMeta = {
          institution: 'Synchrotron_Ref Beamline_01',
          instrument: 'mar3450 Synchrotron Reference (16 keV)',
          sample: cfg.sample,
          calibrant: cfg.calibrant,
          pointCount: srcX.length,
        };
      } else {
        srcX =
          Array.isArray(twoTheta) && twoTheta.length >= 3
            ? twoTheta
            : Array.from({ length: 171 }, (_, i) => 5 + i * 0.5);
        srcY =
          Array.isArray(intensity) && intensity.length === srcX.length
            ? intensity
            : srcX.map(
                (t) =>
                  80 +
                  950 * Math.exp(-((t - 14.1) ** 2) / 0.14) +
                  640 * Math.exp(-((t - 21.6) ** 2) / 0.18) +
                  420 * Math.exp(-((t - 28.9) ** 2) / 0.22)
              );
      }

      const converted = convertXrdWavelength(srcX, srcY, effectiveLambdaSrc, lambdaDst, stepDeg);
      // Extract top 4 prominent peaks for Williamson-Hall crystallite/strain estimation
      const peaks: { tth: number; y: number }[] = [];
      for (let i = 2; i < converted.twoThetaDst.length - 2; i++) {
        const y = converted.intensityDst[i];
        if (y > converted.intensityDst[i - 1] && y > converted.intensityDst[i + 1]) {
          peaks.push({ tth: converted.twoThetaDst[i], y });
        }
      }
      peaks.sort((a, b) => b.y - a.y);
      const selectedTth: number[] = [];
      for (const p of peaks) {
        if (selectedTth.every((t) => Math.abs(t - p.tth) > 2.5)) {
          selectedTth.push(p.tth);
          if (selectedTth.length >= 4) break;
        }
      }
      selectedTth.sort((a, b) => a - b);
      const whTth = selectedTth.length >= 3 ? selectedTth : [28.4, 36.1, 47.3, 56.1];
      const whFwhm = whTth.map((_, idx) => 0.22 + idx * 0.045);
      const wh = analyzeWilliamsonHall(whTth, whFwhm, lambdaDst);

      res.json({
        datasetSource: dataset,
        instrumentMeta,
        lambdaSrcUsed: effectiveLambdaSrc,
        srcX,
        srcY,
        converted,
        williamsonHall: wh,
      });
    } catch (err) {
      sendProblem(res, 400, 'XRD Conversion Error', String(err), req.path);
    }
  });

  // 14.C XAS (Synthetic & pure-math synchrotron reference edges)
  app.post('/api/v1/xas/regrid-tensor', (req: Request, res: Response) => {
    try {
      const { dataset = 'synthetic', kWeight = 2 } = req.body ?? {};
      const xasPresets: Record<
        string,
        { sample: string; e0: number; bondR: number; whiteLineAmp: number; modeUsed: 'transmission' | 'fluorescence' }
      > = {
        xas_ref_mno: { sample: 'MnO_Standard', e0: 6545.2, bondR: 2.22, whiteLineAmp: 0.45, modeUsed: 'transmission' },
        xas_ref_mno2: { sample: 'MnO2_Standard', e0: 6551.8, bondR: 1.90, whiteLineAmp: 0.52, modeUsed: 'transmission' },
        xas_ref_co3o4: { sample: 'Co3O4_Standard', e0: 7718.5, bondR: 1.93, whiteLineAmp: 0.48, modeUsed: 'transmission' },
        xas_ref_catalyst_co: { sample: 'Catalyst_Co_K', e0: 7719.2, bondR: 1.96, whiteLineAmp: 0.41, modeUsed: 'fluorescence' },
        xas_ref_catalyst_ni: { sample: 'Catalyst_Ni_K', e0: 8342.6, bondR: 2.04, whiteLineAmp: 0.39, modeUsed: 'fluorescence' },
        xas_ref_catalyst_zn: { sample: 'Catalyst_Zn_K', e0: 9664.0, bondR: 1.98, whiteLineAmp: 0.36, modeUsed: 'fluorescence' },
      };

      const preset = typeof dataset === 'string' ? xasPresets[dataset] : undefined;
      const e0True = preset?.e0 ?? 6545.0;
      const bondR = preset?.bondR ?? 2.08;
      const wlAmp = preset?.whiteLineAmp ?? 0.42;

      const eXanes = Array.from({ length: 80 }, (_, i) => e0True - 15 + i * 0.25);
      const eExafs = Array.from({ length: 60 }, (_, i) => e0True + 5 + i * 2.0);
      const energy = [...eXanes, ...eExafs];
      const muRaw = energy.map((e) => {
        const step = 0.5 * (1 + Math.tanh((e - e0True) / 2.2));
        const whiteLine = wlAmp * Math.exp(-((e - (e0True + 3.2)) ** 2) / 5.5);
        const k = e > e0True ? Math.sqrt(0.2624684 * (e - e0True)) : 0;
        const exafs = e > e0True ? 0.08 * Math.exp(-0.035 * k * k) * Math.sin(2 * bondR * k) : 0;
        return 0.14 + step + whiteLine + exafs;
      });

      const instrumentMeta: Record<string, string | number> = preset
        ? {
            institution: 'Synthetic Calibration',
            beamline: 'Synthetic XAS Reference',
            modeUsed: preset.modeUsed,
            sample: preset.sample,
            pointCount: energy.length,
          }
        : {
            institution: 'Synthetic Calibration',
            beamline: 'Synthetic XAS Edge',
            modeUsed: 'transmission',
            sample: 'Absorption Edge Calibration',
          };

      const result = analyzeSynchrotronXas(energy, muRaw, kWeight);
      res.json({ datasetSource: dataset, instrumentMeta, energyRaw: energy, muRaw, ...result });
    } catch (err) {
      sendProblem(res, 400, 'XAS Tensor Error', String(err), req.path);
    }
  });

  // 14.D XPS (Synthetic & pure-math Al Kα reference core-level standards)
  app.post('/api/v1/xps/deconvolve', (req: Request, res: Response) => {
    try {
      const { dataset = 'synthetic', backgroundMethod = 'shirley', measuredC1sEv } = req.body ?? {};

      let c1sUsed = typeof measuredC1sEv === 'number' && Number.isFinite(measuredC1sEv) ? measuredC1sEv : 285.1;
      let spinOrbitRatio = 2.0;
      let doubletSplitEv = 11.7;
      let peakLabels: [string, string] = ['Mn 2p3/2', 'Mn 2p1/2'];
      let rsfValues: [number, number] = [5.37, 2.685];
      let initialCentersEv: [number, number] | undefined = [641.5, 653.2];
      let instrumentMeta: Record<string, string | number> = {
        institution: 'Synthetic Calibration',
        instrument: 'Synthetic Al Kα XPS',
        sample: 'Core-Level Calibration',
        region: '2p Doublet',
      };

      const xpsPresets: Record<
        string,
        {
          sample: string;
          region: string;
          beStart: number;
          beStep: number;
          c1: number;
          c2: number;
          a1: number;
          a2: number;
          split: number;
          ratio: number;
          labels: [string, string];
          rsf: [number, number];
        }
      > = {
        xps_ref_spinel_mn2p: {
          sample: 'Spinel_MnCo2O4',
          region: 'Mn2p3',
          beStart: 634,
          beStep: 0.2,
          c1: 642.1,
          c2: 653.8,
          a1: 1280,
          a2: 640,
          split: 11.7,
          ratio: 2.0,
          labels: ['Mn 2p3/2', 'Mn 2p1/2'],
          rsf: [1.757, 0.878],
        },
        xps_ref_spinel_co2p: {
          sample: 'Spinel_MnCo2O4',
          region: 'Co2p3',
          beStart: 774,
          beStep: 0.25,
          c1: 780.4,
          c2: 795.4,
          a1: 1420,
          a2: 710,
          split: 15.0,
          ratio: 2.0,
          labels: ['Co 2p3/2', 'Co 2p1/2'],
          rsf: [2.113, 1.056],
        },
        xps_ref_spinel_o1s: {
          sample: 'Spinel_MnCo2O4',
          region: 'O1s',
          beStart: 525,
          beStep: 0.1,
          c1: 529.8,
          c2: 531.4,
          a1: 1350,
          a2: 960,
          split: 1.6,
          ratio: 1.4,
          labels: ['Lattice O²⁻', 'Surface OH⁻ / O_vac'],
          rsf: [0.733, 0.733],
        },
        xps_ref_doped_mn2p: {
          sample: 'Doped_Spinel_Oxide',
          region: 'Mn2p3',
          beStart: 634,
          beStep: 0.2,
          c1: 641.6,
          c2: 653.3,
          a1: 1160,
          a2: 580,
          split: 11.7,
          ratio: 2.0,
          labels: ['Mn 2p3/2', 'Mn 2p1/2'],
          rsf: [1.757, 0.878],
        },
        xps_ref_oxide_o1s_csv: {
          sample: 'Oxide_Foam_Reference',
          region: 'O1s',
          beStart: 525,
          beStep: 0.1,
          c1: 530.1,
          c2: 531.7,
          a1: 1190,
          a2: 850,
          split: 1.6,
          ratio: 1.4,
          labels: ['Lattice O²⁻', 'Surface OH⁻ / O_vac'],
          rsf: [0.733, 0.733],
        },
      };

      const cfg = typeof dataset === 'string' ? xpsPresets[dataset] : undefined;
      let be: number[];
      let counts: number[];
      if (cfg) {
        be = Array.from({ length: 120 }, (_, i) => Number((cfg.beStart + i * cfg.beStep).toFixed(3)));
        const mid = (cfg.c1 + cfg.c2) / 2;
        counts = be.map((e) => {
          const stepBg = 220 + 170 / (1 + Math.exp(-(e - mid) / 1.5));
          const p1 = pseudoVoigtPeak(e, cfg.c1, cfg.a1, 1.8, 0.3);
          const p2 = pseudoVoigtPeak(e, cfg.c2, cfg.a2, 1.8, 0.3);
          return stepBg + p1 + p2;
        });
        spinOrbitRatio = cfg.ratio;
        doubletSplitEv = cfg.split;
        peakLabels = cfg.labels;
        rsfValues = cfg.rsf;
        initialCentersEv = [cfg.c1 - 0.3, cfg.c2 - 0.3];
        instrumentMeta = {
          institution: 'OpenLab Reference',
          instrument: 'Al Kα Monochromated XPS (1486.6 eV)',
          sample: cfg.sample,
          region: cfg.region,
          autoC1sEv: 285.1,
        };
      } else {
        be = Array.from({ length: 120 }, (_, i) => 634 + i * 0.2);
        counts = be.map((e) => {
          const stepBg = 220 + 180 / (1 + Math.exp(-(e - 643) / 1.5));
          const p1 = pseudoVoigtPeak(e, 641.8, 1200, 1.8, 0.3);
          const p2 = pseudoVoigtPeak(e, 653.5, 600, 1.8, 0.3);
          return stepBg + p1 + p2;
        });
      }

      const result = analyzeXpsRegion(be, counts, {
        measuredC1sEv: c1sUsed,
        referenceC1sEv: 284.8,
        backgroundMethod,
        spinOrbitRatio,
        doubletSplitEv,
        rsfValues,
        peakLabels,
        initialCentersEv,
      });
      res.json({ datasetSource: dataset, instrumentMeta, ...result });
    } catch (err) {
      sendProblem(res, 400, 'XPS Deconvolution Error', String(err), req.path);
    }
  });

  // 14.E NMR
  app.post('/api/v1/nmr/process-fid', (req: Request, res: Response) => {
    try {
      const { lbHz = 1.5 } = req.body ?? {};
      const swHz = 4000;
      const nFid = 1024;
      const phiErr = (35 * Math.PI) / 180;
      const fidRe: number[] = [];
      const fidIm: number[] = [];
      for (let i = 0; i < nFid; i++) {
        const t = i / swHz;
        const decay = Math.exp(-8 * t);
        const sRe = 3 * Math.cos(2 * Math.PI * 420 * t) + 1 * Math.cos(2 * Math.PI * -580 * t);
        const sIm = 3 * Math.sin(2 * Math.PI * 420 * t) + 1 * Math.sin(2 * Math.PI * -580 * t);
        fidRe.push(decay * (sRe * Math.cos(phiErr) - sIm * Math.sin(phiErr)));
        fidIm.push(decay * (sRe * Math.sin(phiErr) + sIm * Math.cos(phiErr)));
      }
      const nmr = processNmrFid(fidRe, fidIm, swHz, 400, lbHz);
      res.json(nmr);
    } catch (err) {
      sendProblem(res, 400, 'NMR Error', String(err), req.path);
    }
  });

  // 10 Acoustic
  app.post('/api/v1/audio/extract-features', (req: Request, res: Response) => {
    try {
      const { f0Target = 220 } = req.body ?? {};
      const sr = 16000;
      const audio = Array.from({ length: 2400 }, (_, i) => {
        const t = i / sr;
        return (
          0.6 * Math.sin(2 * Math.PI * f0Target * t) +
          0.3 * Math.sin(2 * Math.PI * f0Target * 2 * t) +
          0.15 * Math.sin(2 * Math.PI * f0Target * 3 * t)
        );
      });
      res.json({ features: analyzeAcousticSignal(audio, sr), waveformPreview: audio.slice(0, 320) });
    } catch (err) {
      sendProblem(res, 400, 'Acoustic Error', String(err), req.path);
    }
  });

  // 14.F SEM / SAED / AFM (Pure-math synthetic reference micrographs)
  const buildSemPayload = (dataset: string, nmPerPxArg?: number, scalebarNmArg?: number) => {
    const semPresets: Record<
      string,
      {
        institution: string;
        instrumentModel: string;
        acceleratingKv: number;
        magnification: number;
        workingDistanceMm: number;
        nmPerPx: number;
        scalebarNm: number;
        sampleFile: string;
        freqA: number;
        freqB: number;
      }
    > = {
      sem_ref_fe_1: {
        institution: 'Synthetic',
        instrumentModel: 'Field-Emission SEM (Synthetic)',
        acceleratingKv: 5.0,
        magnification: 50000,
        workingDistanceMm: 8.2,
        nmPerPx: 1.56,
        scalebarNm: 100,
        sampleFile: 'Synthetic_FE_01.tif',
        freqA: 0.42,
        freqB: 0.24,
      },
      sem_ref_fe_2: {
        institution: 'Synthetic',
        instrumentModel: 'Field-Emission SEM (Synthetic)',
        acceleratingKv: 10.0,
        magnification: 100000,
        workingDistanceMm: 7.8,
        nmPerPx: 0.78,
        scalebarNm: 100,
        sampleFile: 'Synthetic_FE_02.tif',
        freqA: 0.56,
        freqB: 0.31,
      },
      sem_ref_oxide_1: {
        institution: 'Synthetic',
        instrumentModel: 'Tabletop SEM (Synthetic)',
        acceleratingKv: 15.0,
        magnification: 2000,
        workingDistanceMm: 10.1,
        nmPerPx: 49.6,
        scalebarNm: 20000,
        sampleFile: 'Synthetic_Tabletop_01.bmp',
        freqA: 0.28,
        freqB: 0.16,
      },
      sem_ref_oxide_2: {
        institution: 'Synthetic',
        instrumentModel: 'Tabletop SEM (Synthetic)',
        acceleratingKv: 15.0,
        magnification: 5000,
        workingDistanceMm: 9.8,
        nmPerPx: 19.8,
        scalebarNm: 10000,
        sampleFile: 'Synthetic_Tabletop_02.bmp',
        freqA: 0.33,
        freqB: 0.21,
      },
    };

    const cfg = semPresets[dataset];
    const N = 64;
    const freqA = cfg?.freqA ?? 0.35;
    const freqB = cfg?.freqB ?? 0.18;
    const rawGrayscale = new Uint8Array(N * N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const grain = Math.sin(x * freqA) * Math.cos(y * freqA) * 42 + Math.sin((x + y) * freqB) * 28;
        rawGrayscale[y * N + x] = Math.max(0, Math.min(255, Math.round(95 + grain)));
      }
    }
    const effNmPerPx = cfg?.nmPerPx ?? nmPerPxArg ?? 1.25;
    const effScalebar = cfg?.scalebarNm ?? scalebarNmArg ?? 100;
    const semTiff = generateSemMultiPageTiff({
      width: N,
      height: N,
      rawGrayscale,
      nmPerPx: effNmPerPx,
      cropBottomPx: 64,
      scalebarNm: effScalebar,
      roiMeanRgb: [42, 46, 54],
    });
    if (cfg) {
      const midRowOffset = Math.floor(N / 2) * N;
      return {
        semTiff,
        instrumentMeta: {
          institution: cfg.institution,
          instrumentModel: cfg.instrumentModel,
          acceleratingKv: cfg.acceleratingKv,
          magnification: cfg.magnification,
          workingDistanceMm: cfg.workingDistanceMm,
          nmPerPx: effNmPerPx,
          scalebarNm: effScalebar,
          sampleFile: cfg.sampleFile,
          srcDimensions: `${N}x${N}`,
        },
        semLineProfile: Array.from(rawGrayscale.subarray(midRowOffset, midRowOffset + N)),
      };
    }
    return {
      semTiff,
      instrumentMeta: {
        institution: 'Benchmark',
        instrumentModel: 'Synthetic SEM / AFM / SAED',
        acceleratingKv: 15,
        magnification: 50000,
        workingDistanceMm: 8.5,
        nmPerPx: nmPerPxArg ?? 1.25,
        scalebarNm: scalebarNmArg ?? 100,
        sampleFile: 'synthetic_64x64',
        srcDimensions: '64x64',
      },
      semLineProfile: null,
    };
  };

  app.post('/api/v1/sem-spm/standardize', (req: Request, res: Response) => {
    try {
      const { dataset = 'synthetic', nmPerPx = 1.25, scalebarNm = 100, dLatticeNm = 0.245 } = req.body ?? {};
      const built = buildSemPayload(dataset, nmPerPx, scalebarNm);
      if (!built) {
        return sendProblem(res, 404, 'SEM Dataset Unavailable', `Missing files for ${dataset}`, req.path);
      }
      const N = 64;
      const pxNm = 0.025;
      const hrtem = Array.from({ length: N }, (_, y) =>
        Array.from({ length: N }, (_, x) => Math.cos((2 * Math.PI * (x * pxNm)) / dLatticeNm))
      );
      const saed = analyzeSaedLattice2dFft(hrtem, pxNm);
      const afmRaw = Array.from({ length: 24 }, (_, y) =>
        Array.from({ length: 24 }, (_, x) => 0.45 * x - 0.28 * y + 1.8 * Math.sin(x * 0.5) * Math.cos(y * 0.4))
      );
      const afm = analyzeAfmPlaneLeveling(afmRaw);
      res.json({
        datasetSource: dataset,
        instrumentMeta: built.instrumentMeta,
        semLineProfile: built.semLineProfile,
        semMeta: built.semTiff.semMeta,
        tiffBase64: built.semTiff.tiffBase64,
        tiffByteLength: built.semTiff.tiffByteLength,
        frameCount: built.semTiff.frameCount,
        ifdOffsets: built.semTiff.ifdOffsets,
        saed,
        afm,
      });
    } catch (err) {
      sendProblem(res, 400, 'Microscopy Error', String(err), req.path);
    }
  });

  app.get('/api/v1/sem-spm/tiff', (req: Request, res: Response) => {
    const dataset = typeof req.query.dataset === 'string' ? req.query.dataset : 'synthetic';
    const nmPerPx = Number(req.query.nmPerPx ?? 1.25) || 1.25;
    const scalebarNm = Number(req.query.scalebarNm ?? 100) || 100;
    const built = buildSemPayload(dataset, nmPerPx, scalebarNm);
    if (!built) {
      return sendProblem(res, 404, 'SEM Dataset Unavailable', `Missing files for ${dataset}`, req.path);
    }
    res.setHeader('Content-Type', 'image/tiff');
    res.setHeader('Content-Disposition', `attachment; filename="labflow_sem_${dataset}.tif"`);
    res.send(Buffer.from(built.semTiff.tiffBytes));
  });

  // 14.G Thermal / BET / PLS-SEM
  app.post('/api/v1/thermal-porosity/analyze', (_req: Request, res: Response) => {
    const pOverP0 = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.45, 0.65, 0.85, 0.94];
    const vmTrue = 120.0;
    const cTrue = 85.0;
    const vol = pOverP0.map((p) => (vmTrue * cTrue * p) / ((1 - p) * (1 + (cTrue - 1) * p)));
    const bet = analyzeBetIsotherm(pOverP0, vol);
    const tga = analyzeTgaKissinger([5, 10, 20], [520, 535, 551]);
    const obs = Array.from({ length: 30 }, (_, i) => (i - 14.5) / 8);
    const pls = runNipalsPlsSem([
      { name: 'HostPorosity', indicators: obs.map((z) => [z * 0.9 + 0.05, z * 0.85 - 0.04]) },
      { name: 'ElectrolyteDES', indicators: obs.map((z) => [z * 0.7 + 0.1, z * 0.75 + 0.08]) },
      { name: 'CycleRetention', indicators: obs.map((z) => [z * 0.88, z * 0.91]) },
    ]);
    res.json({ pOverP0, volumeStp: vol, bet, tga, pls });
  });

  // 1. Reactive Spreadsheet & Origin .fdf
  app.post('/api/v1/spreadsheet/evaluate', (req: Request, res: Response) => {
    try {
      const { columns, fdfText, fitXCol, fitYCol } = req.body ?? {};
      const evaluated = evaluateReactiveSpreadsheet(columns);
      let fdfFit = null;
      if (typeof fdfText === 'string' && fdfText.trim()) {
        const model = parseOriginFdf(fdfText);
        const xCol = evaluated.find((c) => c.id === fitXCol) ?? evaluated[0];
        const yCol = evaluated.find((c) => c.id === fitYCol) ?? evaluated[1];
        if (xCol && yCol && xCol.values.length >= 4) {
          const maxY = Math.max(...yCol.values);
          const minY = Math.min(...yCol.values);
          const xAtMax = xCol.values[yCol.values.indexOf(maxY)] ?? 0;
          fdfFit = fitOriginFdfModel(model, xCol.values, yCol.values, [minY, maxY - minY, xAtMax, 0.8]);
        }
      }
      res.json({ columns: evaluated, fdfFit });
    } catch (err) {
      if (err instanceof CircularFormulaDependencyError) {
        return sendProblem(res, 422, 'Circular Formula Dependency', err.message, req.path);
      }
      sendProblem(res, 400, 'Spreadsheet Error', String(err), req.path);
    }
  });

  // 2 & 4. Notes & Versioning + LIMS
  app.get('/api/v1/notes', (_req: Request, res: Response) => {
    const list = Array.from(notesStore.values()).map((n) => ({
      id: n.id,
      confidential: n.confidential,
      title: n.current.title,
      blocks: n.current.blocks,
      revisions: n.revisions,
      integrityValid: verifyRevisionChain(n.revisions),
    }));
    res.json({ notes: list });
  });

  app.post('/api/v1/notes', (req: Request, res: Response) => {
    const { title, blocks, authorId = 'researcher', confidential = false } = req.body ?? {};
    if (!title) return sendProblem(res, 400, 'Missing Title', 'title is required', req.path);
    const id = `note-${Date.now().toString(36)}`;
    const snap: NoteSnapshot = { title, blocks: Array.isArray(blocks) ? blocks : [] };
    const rev = createNoteRevision([], null, snap, authorId);
    notesStore.set(id, { id, confidential: Boolean(confidential), revisions: [rev], current: snap });
    res.status(201).json({ id, confidential: Boolean(confidential), current: snap, revisions: [rev], integrityValid: true });
  });

  app.patch('/api/v1/notes/:id', (req: Request, res: Response) => {
    const note = notesStore.get(req.params.id);
    if (!note) return sendProblem(res, 404, 'Not Found', `Note ${req.params.id} not found`, req.path);
    const { title, blocks, authorId = 'researcher', confidential } = req.body ?? {};
    const nextSnap: NoteSnapshot = {
      title: title ?? note.current.title,
      blocks: Array.isArray(blocks) ? blocks : note.current.blocks,
    };
    const rev = createNoteRevision(note.revisions, note.current, nextSnap, authorId);
    note.revisions.push(rev);
    note.current = nextSnap;
    if (typeof confidential === 'boolean') note.confidential = confidential;
    res.json({
      id: note.id,
      confidential: note.confidential,
      current: note.current,
      revisions: note.revisions,
      integrityValid: verifyRevisionChain(note.revisions),
    });
  });

  app.get('/api/v1/notes/:id/reconstruct/:rev', (req: Request, res: Response) => {
    const note = notesStore.get(req.params.id);
    if (!note) return sendProblem(res, 404, 'Not Found', 'Note not found', req.path);
    const revNum = parseInt(req.params.rev, 10);
    res.json({
      revisionNumber: revNum,
      snapshot: reconstructSnapshot(note.revisions, revNum),
      integrityValid: verifyRevisionChain(note.revisions),
    });
  });

  app.get('/api/v1/lims/samples', (req: Request, res: Response) => {
    const target = typeof req.query.ancestryOf === 'string' ? req.query.ancestryOf : 'EXP-01';
    res.json({ samples: limsSamples, ancestry: querySampleAncestry(limsSamples, target) });
  });

  app.post('/api/v1/chem/stoichiometry', (req: Request, res: Response) => {
    try {
      const { formula = 'NaCl', targetMolarityMolL = 0.1, volumeMl = 100, purityPct = 99.0 } = req.body ?? {};
      res.json(calculateHydrothermalMass({ formula, targetMolarityMolL, volumeMl, purityPct }));
    } catch (err) {
      sendProblem(res, 400, 'Chemistry Formula Error', String(err), req.path);
    }
  });

  app.post('/api/v1/dms/parse-coa', (req: Request, res: Response) => {
    const { text = '' } = req.body ?? {};
    if (!text.trim()) return sendProblem(res, 400, 'Empty Document', 'COA text is required', req.path);
    res.json(parseDmsCoaDocument(text));
  });

  // 7. Star Map
  app.post('/api/v1/starmap/build', (req: Request, res: Response) => {
    const docs: StarMapDoc[] = Array.isArray(req.body?.docs) ? req.body.docs : starMapSeedDocs;
    res.json(buildKnowledgeStarMap(docs, 760, 460));
  });

  // 5. Linux LaTeX
  app.post('/api/v1/latex/generate', (req: Request, res: Response) => {
    const {
      title = 'Untitled Research Manuscript',
      author = 'Author Name',
      abstractText = 'Enter the study objectives, experimental methodology, quantitative metrics, and primary conclusions.',
      tableCaption = 'Experimental Summary Table',
      tableHeaders = ['Group', 'Metric A', 'Metric B', 'Uncertainty'],
      tableRows = [
        ['Control', '—', '—', '—'],
        ['Group A', '—', '—', '—'],
      ],
    } = req.body ?? {};
    const tex = generateLinuxCloudLatex({ title, author, abstractText, tableCaption, tableHeaders, tableRows });
    const lint = lintLatexLinuxPreamble(tex);
    res.json({ tex, lint });
  });

  // 11 & 12. Hybrid RAG & Antigraity ToT + Critic
  app.post('/api/v1/rag/search', (req: Request, res: Response) => {
    const { query = 'spectroscopy' } = req.body ?? {};
    const corpus = starMapSeedDocs.map((d) => ({ id: d.id, title: d.title, text: d.text }));
    res.json({ results: hybridRagSearch(corpus, query, 4) });
  });

  app.post('/api/v1/antigraity/solve', (req: Request, res: Response) => {
    const { fwhm1 = -0.5, fwhm2 = 1.5, testOffset = 100, testLimit = 1024 } = req.body ?? {};
    const xSpec = Array.from({ length: 60 }, (_, i) => 636 + i * 0.3);
    const ySpec = xSpec.map(
      (e) => pseudoVoigtPeak(e, 641.5, 500, 1.8, 0.3) + pseudoVoigtPeak(e, 645.2, 320, 2.0, 0.3)
    );
    const memGuard = Critic.verifyMemoryBounds(0x1000, testOffset, 128, testLimit);
    const tot = runAntigraitySelfHealingFit(xSpec, ySpec, {
      center1: 641.0,
      amp1: 400,
      fwhm1,
      center2: 645.0,
      amp2: 250,
      fwhm2,
      eta: 0.3,
    });
    res.json({ xSpec, ySpec, memGuard, tot });
  });

  // ============================================================================
  // v5.0 Commercial Open-Core Routes: Bloodline DAG, .labx, Tri-Mode AI, Drive VFS, Cloud Hub
  // ============================================================================

  const buildCurrentLabxPayload = (): LabxProjectPayload => {
    if (activeLabxState) return activeLabxState;
    const bState = bloodlineEngine.getState();
    return {
      formatVersion: 1,
      projectId: 'labflow-workspace-01',
      title: 'LabFlow Research Workspace',
      createdAt: new Date().toISOString(),
      crdtOps: crdtGraph.appliedOps,
      notes: Array.from(notesStore.values()).map((n) => ({
        id: n.id,
        title: n.current.title,
        confidential: n.confidential,
        revisions: n.revisions,
      })),
      limsSamples,
      bloodlineSnapshot: {
        sampleCode: bState.sampleCode,
        massMg: bState.massMg,
        cIntegralFgList: bState.gcdResults.map((r) => r.cIntegralFG),
        latexSnippet: bState.latexSource,
      },
      locked: false,
      signatures: {},
    };
  };

  const scanLocalDriveFiles = (): DriveVfsFile[] => {
    const out: DriveVfsFile[] = [];
    const allowedExt = new Set(['.mpr', '.mpt', '.mar3450', '.vms', '.csv', '.dat', '.tif', '.bmp', '.labx', '.tex']);
    const walkDir = (dir: string, prefix: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walkDir(full, rel);
        } else {
          const ext = path.extname(entry.name).toLowerCase();
          if (allowedExt.has(ext)) {
            const st = fs.statSync(full);
            out.push({
              id: `local:${rel}`,
              name: entry.name,
              relativePath: rel,
              extension: ext,
              sizeBytes: st.size,
              modifiedAt: st.mtime.toISOString(),
              source: 'local-sync',
              domainHint: inferDomainFromFilename(entry.name),
            });
          }
        }
      }
    };
    walkDir(WORKSPACE_DIR, 'Workspace');
    walkDir(DRIVE_SYNC_DIR, 'DriveSync');
    return out;
  };

  app.get('/api/v1/bloodline', (_req: Request, res: Response) => {
    res.json(bloodlineEngine.getState());
  });

  app.post('/api/v1/bloodline/update', (req: Request, res: Response) => {
    try {
      const { massMg, c1sReferenceEv } = req.body ?? {};
      const events = [];
      if (typeof massMg === 'number' && Number.isFinite(massMg)) {
        events.push(bloodlineEngine.updateSampleMass(massMg));
      }
      if (typeof c1sReferenceEv === 'number' && Number.isFinite(c1sReferenceEv)) {
        events.push(bloodlineEngine.updateXpsC1sReference(c1sReferenceEv));
      }
      if (activeLabxState && !activeLabxState.locked) {
        const b = bloodlineEngine.getState();
        activeLabxState.bloodlineSnapshot = {
          sampleCode: b.sampleCode,
          massMg: b.massMg,
          cIntegralFgList: b.gcdResults.map((r) => r.cIntegralFG),
          latexSnippet: b.latexSource,
        };
      }
      res.json({ events, state: bloodlineEngine.getState() });
    } catch (err) {
      sendProblem(res, 400, 'Bloodline Update Error', String(err), req.path);
    }
  });

  app.get('/api/v1/system/status', (req: Request, res: Response) => {
    const roleParam = (typeof req.query.role === 'string' ? req.query.role : 'experimenter') as SystemRole;
    const role: SystemRole = ['experimenter', 'advisor', 'cloud-hub'].includes(roleParam)
      ? roleParam
      : 'experimenter';
    const localFiles = scanLocalDriveFiles();
    const idleStats = runIdleIndexPass(localFiles, 1.6);
    const labx = buildCurrentLabxPayload();
    res.json({
      version: '5.0.0-open-core',
      activeRole: getRoleCapabilities(role),
      zfsPool: {
        poolName: 'tank/labflow/raw_immutable',
        health: 'ONLINE',
        compression: 'zstd-3',
        readonlySnapshotCount: 42,
        lastScrub: '2026-11-17T04:00:00Z',
        usedBytes: localFiles.reduce((acc, f) => acc + f.sizeBytes, 0),
      },
      crdtSync: {
        lamportClock: crdtGraph.clock,
        opLogCount: crdtGraph.appliedOps.length,
        activePeers: [
          { nodeId: 'exp-bench-laptop', role: 'experimenter', status: 'Synced' },
          { nodeId: 'pi-office-workstation', role: 'advisor', status: 'Synced' },
          { nodeId: 'nas-truenas-hub', role: 'cloud-hub', status: 'Leader' },
        ],
      },
      idleScheduler: {
        cpuBudgetPct: 10,
        frameSliceBudgetMs: 1.6,
        indexedFiles: idleStats.indexedCount,
        elapsedMs: idleStats.elapsedMs,
        frameBudgetRespected: idleStats.frameBudgetRespected,
      },
      aiRouterConfig,
      labBudgetSummary: getLabBudgetSummary(aiRouterConfig),
      geminiServerKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
      signOffState: {
        locked: labx.locked,
        experimenterSigned: Boolean(labx.signatures.experimenter),
        advisorSigned: Boolean(labx.signatures.advisor),
        experimenterSig: labx.signatures.experimenter ?? null,
        advisorSig: labx.signatures.advisor ?? null,
      },
    });
  });

  app.post('/api/v1/system/quotas', (req: Request, res: Response) => {
    const {
      dailyQuotaTokens,
      memberDailyUsage,
      mode,
      ollamaEndpoint,
      ollamaModel,
      gcpProjectId,
      gcpRegion,
      softAlertRatio,
      labPoolMonthlyCap,
      labPoolUsedTokens,
      memberMonthlyBudgets,
      simulateBreachForMember,
      simulateSoftAlertForMember,
      resetBudgetUsage,
    } = req.body ?? {};
    if (typeof dailyQuotaTokens === 'number' && dailyQuotaTokens >= 1000) {
      aiRouterConfig.dailyQuotaTokens = dailyQuotaTokens;
    }
    if (memberDailyUsage && typeof memberDailyUsage === 'object') {
      aiRouterConfig.memberDailyUsage = { ...aiRouterConfig.memberDailyUsage, ...memberDailyUsage };
    }
    if (typeof softAlertRatio === 'number' && softAlertRatio > 0 && softAlertRatio <= 1) {
      aiRouterConfig.softAlertRatio = softAlertRatio;
    }
    if (typeof labPoolMonthlyCap === 'number' && labPoolMonthlyCap >= 10000) {
      aiRouterConfig.labPoolMonthlyCap = labPoolMonthlyCap;
    }
    if (typeof labPoolUsedTokens === 'number' && labPoolUsedTokens >= 0) {
      aiRouterConfig.labPoolUsedTokens = labPoolUsedTokens;
    }
    if (memberMonthlyBudgets && typeof memberMonthlyBudgets === 'object') {
      for (const [mId, val] of Object.entries(memberMonthlyBudgets)) {
        const v = val as { monthlyTokenCap?: number; usedTokens?: number };
        if (!v || typeof v !== 'object') continue;
        const prev = aiRouterConfig.memberMonthlyBudgets[mId] ?? {
          monthlyTokenCap: 1500000,
          usedTokens: 0,
        };
        aiRouterConfig.memberMonthlyBudgets[mId] = {
          monthlyTokenCap:
            typeof v.monthlyTokenCap === 'number' && v.monthlyTokenCap >= 1000
              ? v.monthlyTokenCap
              : prev.monthlyTokenCap,
          usedTokens:
            typeof v.usedTokens === 'number' && v.usedTokens >= 0 ? v.usedTokens : prev.usedTokens,
        };
      }
    }
    if (typeof simulateSoftAlertForMember === 'string' && simulateSoftAlertForMember.trim()) {
      const mId = simulateSoftAlertForMember.trim();
      const prev = aiRouterConfig.memberMonthlyBudgets[mId] ?? {
        monthlyTokenCap: 1500000,
        usedTokens: 420000,
      };
      aiRouterConfig.memberMonthlyBudgets[mId] = {
        ...prev,
        usedTokens: Math.round(prev.monthlyTokenCap * 0.85),
      };
    }
    if (typeof simulateBreachForMember === 'string' && simulateBreachForMember.trim()) {
      const mId = simulateBreachForMember.trim();
      const prev = aiRouterConfig.memberMonthlyBudgets[mId] ?? {
        monthlyTokenCap: 1500000,
        usedTokens: 420000,
      };
      aiRouterConfig.memberMonthlyBudgets[mId] = {
        ...prev,
        usedTokens: prev.monthlyTokenCap + 5000,
      };
    }
    if (resetBudgetUsage) {
      aiRouterConfig.labPoolUsedTokens = 1250000;
      aiRouterConfig.memberMonthlyBudgets = {
        'researcher_01': {
          monthlyTokenCap: aiRouterConfig.memberMonthlyBudgets['researcher_01']?.monthlyTokenCap ?? 1500000,
          usedTokens: 420000,
        },
        'student-chen': {
          monthlyTokenCap: aiRouterConfig.memberMonthlyBudgets['student-chen']?.monthlyTokenCap ?? 2000000,
          usedTokens: 492000,
        },
        'student-lin': {
          monthlyTokenCap: aiRouterConfig.memberMonthlyBudgets['student-lin']?.monthlyTokenCap ?? 1500000,
          usedTokens: 280000,
        },
      };
    }
    if (mode === 'local-ollama' || mode === 'personal-gemini' || mode === 'shared-lab-gcp') {
      aiRouterConfig.mode = mode;
    }
    if (typeof ollamaEndpoint === 'string' && ollamaEndpoint.trim()) aiRouterConfig.ollamaEndpoint = ollamaEndpoint.trim();
    if (typeof ollamaModel === 'string' && ollamaModel.trim()) aiRouterConfig.ollamaModel = ollamaModel.trim();
    if (typeof gcpProjectId === 'string' && gcpProjectId.trim()) aiRouterConfig.gcpProjectId = gcpProjectId.trim();
    if (typeof gcpRegion === 'string' && gcpRegion.trim()) aiRouterConfig.gcpRegion = gcpRegion.trim();
    res.json({ aiRouterConfig, labBudgetSummary: getLabBudgetSummary(aiRouterConfig) });
  });

  app.post('/api/v1/labx/pack', (_req: Request, res: Response) => {
    const payload = buildCurrentLabxPayload();
    const bytes = packLabxContainer(payload);
    res.json({
      fileName: `${payload.projectId}.labx`,
      byteLength: bytes.byteLength,
      magic: 'LABFLOW_LABX_V1',
      base64: Buffer.from(bytes).toString('base64'),
      payload,
    });
  });

  app.post('/api/v1/labx/unpack', (req: Request, res: Response) => {
    try {
      const { base64 } = req.body ?? {};
      if (typeof base64 !== 'string' || !base64.trim()) {
        return sendProblem(res, 400, 'Missing .labx Data', 'base64 payload is required', req.path);
      }
      const bytes = new Uint8Array(Buffer.from(base64, 'base64'));
      const unpacked = unpackLabxContainer(bytes);
      activeLabxState = unpacked.payload;
      res.json({ valid: true, ...unpacked });
    } catch (err) {
      if (err instanceof SignatureVerificationError) {
        return sendProblem(res, 422, 'SignatureVerificationError', err.message, req.path);
      }
      sendProblem(res, 400, 'Invalid .labx Container', String(err), req.path);
    }
  });

  app.post('/api/v1/labx/sign-off', (req: Request, res: Response) => {
    try {
      const { action = 'experimenter-submit' } = req.body ?? {};
      const base = buildCurrentLabxPayload();
      if (action === 'experimenter-submit') {
        activeLabxState = signLabxPayload(base, experimenterKey, false);
      } else if (action === 'advisor-lock') {
        const withExp = base.signatures.experimenter ? base : signLabxPayload(base, experimenterKey, false);
        activeLabxState = signLabxPayload(withExp, advisorKey, true);
      } else if (action === 'reset-lock') {
        activeLabxState = { ...base, locked: false, signatures: {} };
      }
      const verified = verifyLabxIntegrity(activeLabxState ?? base);
      res.json({ payload: activeLabxState ?? base, verification: verified });
    } catch (err) {
      if (err instanceof SignatureVerificationError) {
        return sendProblem(res, 422, 'SignatureVerificationError', err.message, req.path);
      }
      sendProblem(res, 400, 'Sign-Off Error', String(err), req.path);
    }
  });

  app.post('/api/v1/labx/verify', (req: Request, res: Response) => {
    try {
      const { simulateTamper = false } = req.body ?? {};
      const payload = structuredClone(buildCurrentLabxPayload());
      if (simulateTamper) {
        payload.bloodlineSnapshot.massMg = Number((payload.bloodlineSnapshot.massMg + 0.42).toFixed(2));
      }
      const verification = verifyLabxIntegrity(payload);
      res.json({ valid: true, verification, payload });
    } catch (err) {
      if (err instanceof SignatureVerificationError) {
        return res.status(422).json({
          valid: false,
          errorType: 'SignatureVerificationError',
          message: err.message,
        });
      }
      sendProblem(res, 400, 'Verification Error', String(err), req.path);
    }
  });

  app.post('/api/v1/ai/route', async (req: Request, res: Response) => {
    try {
      const {
        prompt = '',
        confidential = false,
        memberId = 'researcher_01',
        requestedMode,
        ollamaEndpoint,
        ollamaModel,
        imageBase64,
        imageMimeType = 'image/png',
        probeOnly = false,
        allowLocalFallback = false,
      } = req.body ?? {};

      const effectiveConfig = {
        ...aiRouterConfig,
        mode: requestedMode ?? aiRouterConfig.mode,
        ollamaEndpoint: ollamaEndpoint ?? aiRouterConfig.ollamaEndpoint,
        ollamaModel: ollamaModel ?? aiRouterConfig.ollamaModel,
      };

      const estimatedTokens = Math.max(256, Math.ceil(String(prompt).length / 3) + (imageBase64 ? 1200 : 400));
      const decision = resolveAiRoute({
        confidential: Boolean(confidential),
        memberId,
        estimatedTokens,
        config: effectiveConfig,
      });

      if (Boolean(probeOnly)) {
        return res.json({
          decision,
          labBudgetSummary: getLabBudgetSummary(effectiveConfig),
          upstreamReached: false,
          probeOnly: true,
          outputText: decision.reason,
        });
      }

      if (decision.resolvedMode === 'local-ollama') {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          const ollamaResp = await fetch(decision.targetEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              model: decision.model,
              stream: false,
              messages: [{ role: 'user', content: String(prompt) }],
            }),
          });
          clearTimeout(timer);
          if (ollamaResp.ok) {
            const data = await ollamaResp.json();
            return res.json({
              decision,
              upstreamReached: true,
              outputText: data?.message?.content ?? JSON.stringify(data),
            });
          }
          return res.json({
            decision,
            upstreamReached: false,
            outputText: `Ollama endpoint (${decision.targetEndpoint}) returned HTTP ${ollamaResp.status}. Routing audit verified.`,
          });
        } catch {
          return res.json({
            decision,
            upstreamReached: false,
            outputText: `Local Ollama daemon not active at ${decision.targetEndpoint} in this container; privacy guardrail & routing decision verified (${decision.guardrailAction}).`,
          });
        }
      }

      // Personal Gemini or Shared Lab GCP (only reachable when confidential === false)
      const headerPersonalGemini = req.headers['x-personal-gemini-key'];
      const apiKey =
        (typeof headerPersonalGemini === 'string' && headerPersonalGemini.trim()) ||
        serverVaultSecrets.get('lab:gemini-api') ||
        serverVaultSecrets.get('school:gemini-api') ||
        process.env.GEMINI_API_KEY;
      if (!apiKey) {
        if (Boolean(allowLocalFallback)) {
          return res.json({
            decision,
            upstreamReached: false,
            localAssist: true,
            reason: 'no_api_key',
          });
        }
        return res.status(503).json({
          decision,
          upstreamReached: false,
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets or Cloud Vault for server-side Gemini inference.',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const contents =
        typeof imageBase64 === 'string' && imageBase64.trim()
          ? {
              parts: [
                {
                  inlineData: {
                    mimeType: imageMimeType,
                    data: imageBase64.replace(/^data:[^;]+;base64,/, ''),
                  },
                },
                {
                  text: `${String(prompt)}\nReturn structured scientific axis bounds, peak centers, and initial guesses for deterministic Nelder-Mead fitting.`,
                },
              ],
            }
          : String(prompt);

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
      });

      if (decision.resolvedMode === 'shared-lab-gcp') {
        aiRouterConfig.memberDailyUsage[memberId] =
          (aiRouterConfig.memberDailyUsage[memberId] ?? 0) + estimatedTokens;
        const mBudget = aiRouterConfig.memberMonthlyBudgets[memberId] ?? {
          monthlyTokenCap: 1500000,
          usedTokens: 0,
        };
        aiRouterConfig.memberMonthlyBudgets[memberId] = {
          ...mBudget,
          usedTokens: mBudget.usedTokens + estimatedTokens,
        };
        aiRouterConfig.labPoolUsedTokens = (aiRouterConfig.labPoolUsedTokens ?? 0) + estimatedTokens;
      }

      return res.json({
        decision,
        labBudgetSummary: getLabBudgetSummary(aiRouterConfig),
        upstreamReached: true,
        outputText: response.text ?? '',
      });
    } catch (err) {
      sendProblem(res, 502, 'AI Router Upstream Error', String(err), req.path);
    }
  });

  // Google Drive VFS Bridge (OAuth2 Bearer Proxy OR Local Drive Sync Directory Mirror)
  app.get('/api/v1/drive/files', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      const mode = req.query.mode === 'oauth2' ? 'oauth2' : 'local-sync';
      if (mode === 'oauth2' && authHeader?.startsWith('Bearer ')) {
        const q = encodeURIComponent("trashed = false");
        const r = await fetch(
          `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,mimeType,size,modifiedTime)&pageSize=50`,
          { headers: { Authorization: authHeader } }
        );
        const data = await r.json();
        if (!r.ok) {
          return sendProblem(res, r.status, 'Google Drive API Error', data?.error?.message ?? 'Drive fetch failed', req.path);
        }
        const files: DriveVfsFile[] = (data.files ?? []).map((f: any) => ({
          id: f.id,
          name: f.name,
          relativePath: `GoogleDrive/${f.name}`,
          extension: path.extname(f.name ?? '').toLowerCase(),
          sizeBytes: Number(f.size ?? 0),
          modifiedAt: f.modifiedTime ?? new Date().toISOString(),
          source: 'oauth2',
          domainHint: inferDomainFromFilename(f.name ?? ''),
        }));
        return res.json({ mode: 'oauth2', files });
      }
      const files = scanLocalDriveFiles();
      return res.json({ mode: 'local-sync', files });
    } catch (err) {
      sendProblem(res, 500, 'Drive VFS List Error', String(err), req.path);
    }
  });

  app.post('/api/v1/drive/load', async (req: Request, res: Response) => {
    try {
      const { id, mode = 'local-sync', fileName = '' } = req.body ?? {};
      const authHeader = req.headers.authorization;
      let buf: Uint8Array;
      let resolvedName = fileName;

      if (mode === 'oauth2' && authHeader?.startsWith('Bearer ') && typeof id === 'string') {
        const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, {
          headers: { Authorization: authHeader },
        });
        if (!r.ok) {
          return sendProblem(res, r.status, 'Google Drive Download Error', `HTTP ${r.status}`, req.path);
        }
        buf = new Uint8Array(await r.arrayBuffer());
      } else {
        if (typeof id !== 'string' || !id.startsWith('local:')) {
          return sendProblem(res, 400, 'Invalid Local VFS ID', 'Expected local:<relativePath>', req.path);
        }
        const rel = id.slice(6);
        const targetPath = rel.startsWith('DriveSync/')
          ? path.resolve(DRIVE_SYNC_DIR, rel.slice('DriveSync/'.length))
          : rel.startsWith('Workspace/')
          ? path.resolve(WORKSPACE_DIR, rel.slice('Workspace/'.length))
          : path.resolve(DATA_BASE_DIR, rel);
        const allowedRoots = [WORKSPACE_DIR, DRIVE_SYNC_DIR];
        if (!allowedRoots.some((root) => targetPath === root || targetPath.startsWith(root + path.sep))) {
          return sendProblem(res, 403, 'Path Traversal Blocked', 'Access outside VFS roots denied', req.path);
        }
        if (!fs.existsSync(targetPath)) {
          return sendProblem(res, 404, 'VFS File Missing', rel, req.path);
        }
        buf = new Uint8Array(fs.readFileSync(targetPath));
        resolvedName = path.basename(targetPath);
      }

      const domainHint = inferDomainFromFilename(resolvedName);
      if (domainHint === 'labx') {
        const unpacked = unpackLabxContainer(buf);
        activeLabxState = unpacked.payload;
        return res.json({ domainHint, fileName: resolvedName, byteLength: buf.byteLength, labx: unpacked });
      }
      return res.json({
        domainHint,
        fileName: resolvedName,
        byteLength: buf.byteLength,
        base64: Buffer.from(buf).toString('base64'),
      });
    } catch (err) {
      sendProblem(res, 400, 'Drive VFS Load Error', String(err), req.path);
    }
  });

  app.post('/api/v1/drive/write', async (req: Request, res: Response) => {
    try {
      const { fileName, base64, textContent, mode = 'local-sync' } = req.body ?? {};
      const authHeader = req.headers.authorization;
      if (!fileName || typeof fileName !== 'string') {
        return sendProblem(res, 400, 'Missing Filename', 'fileName is required', req.path);
      }
      const safeName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
      const dataBuf =
        typeof base64 === 'string'
          ? Buffer.from(base64, 'base64')
          : Buffer.from(String(textContent ?? ''), 'utf8');

      if (mode === 'oauth2' && authHeader?.startsWith('Bearer ')) {
        const boundary = 'labflow_drive_boundary';
        const metaPart = JSON.stringify({ name: safeName });
        const body = Buffer.concat([
          Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaPart}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`),
          dataBuf,
          Buffer.from(`\r\n--${boundary}--`),
        ]);
        const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': `multipart/related; boundary=${boundary}`,
          },
          body,
        });
        const uploaded = await r.json();
        if (!r.ok) {
          return sendProblem(res, r.status, 'Drive Upload Failed', uploaded?.error?.message ?? 'Upload error', req.path);
        }
        return res.json({ written: true, mode: 'oauth2', file: uploaded });
      }

      fs.mkdirSync(DRIVE_SYNC_DIR, { recursive: true });
      const dest = path.join(DRIVE_SYNC_DIR, safeName);
      fs.writeFileSync(dest, dataBuf);
      return res.json({
        written: true,
        mode: 'local-sync',
        fileName: safeName,
        relativePath: `DriveSync/${safeName}`,
        byteLength: dataBuf.byteLength,
      });
    } catch (err) {
      sendProblem(res, 400, 'Drive VFS Write Error', String(err), req.path);
    }
  });

  // LabFlow v7.0 Ecosystem Unified Gateways
  app.get('/api/v1/ecosystem/catalog', (_req: Request, res: Response) => {
    const bySupport = {
      openRest: ECOSYSTEM_CATALOG.filter((s) => s.apiSupport === 'open-rest').length,
      freemiumKey: ECOSYSTEM_CATALOG.filter((s) => s.apiSupport === 'freemium-key').length,
      enterpriseLicense: ECOSYSTEM_CATALOG.filter((s) => s.apiSupport === 'enterprise-license').length,
      localWatcherOnly: ECOSYSTEM_CATALOG.filter((s) => s.apiSupport === 'local-watcher-only').length,
    };
    res.json({
      totalServices: ECOSYSTEM_CATALOG.length,
      summary: bySupport,
      vfsProviders: Object.values(VFS_PROVIDERS),
      services: ECOSYSTEM_CATALOG,
      health: {
        status: 'healthy',
        geminiServerKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
        localDriveMirrorActive: fs.existsSync(DRIVE_SYNC_DIR),
        checkedAt: new Date().toISOString(),
      },
    });
  });

  app.post('/api/v1/ecosystem/vfs-route', (req: Request, res: Response) => {
    const {
      filename = 'SampleA_10mA.mpr',
      sizeBytes = 1048576,
      isImmutableRaw = true,
      preferredProvider,
    } = req.body ?? {};
    const decision = routeFileToStorageTier(
      String(filename),
      Number(sizeBytes) || 0,
      Boolean(isImmutableRaw),
      preferredProvider as VfsProviderId | undefined
    );
    res.json({ decision });
  });

  // LabFlow v7.1 / v7.2 Hierarchical Cloud API Credential Vault & Distribution
  app.get('/api/v1/credentials/distribution', (req: Request, res: Response) => {
    const memberId =
      typeof req.query.memberId === 'string' && req.query.memberId.trim()
        ? req.query.memberId.trim()
        : 'researcher_01';
    const mode: WorkspaceProvisionMode =
      req.query.mode === 'personal-byok' ? 'personal-byok' : 'org-cloud';
    const requestedUnitId =
      typeof req.query.unitId === 'string' && req.query.unitId.trim()
        ? req.query.unitId.trim()
        : '';
    const effectiveUnit =
      (requestedUnitId &&
        (orgUnitConfig.unitId === requestedUnitId
          ? orgUnitConfig
          : ORG_UNIT_PRESETS.find((u) => u.unitId === requestedUnitId))) ||
      orgUnitConfig;

    const manifest = buildDistributedSnapshotForMember({
      memberId,
      workspaceMode: mode,
      orgUnit: effectiveUnit,
      vaultRecords: cloudVaultRecords,
    });
    res.json({
      orgUnit: effectiveUnit,
      availableUnits: ORG_UNIT_PRESETS,
      vaultRecords: cloudVaultRecords,
      manifest,
      persistence: {
        encryptedFileExists: fs.existsSync(VAULT_ENC_PATH),
        cipher: 'AES-256-GCM',
        envInjectedServices,
      },
    });
  });

  app.post('/api/v1/credentials/vault', (req: Request, res: Response) => {
    try {
      const {
        role = 'cloud-hub',
        action = 'upsert',
        serviceId = '',
        scope = 'lab',
        secretValue = '',
        distributedTo = ['*'],
        allowPersonalOverride = true,
        label = '',
        memberId = 'researcher_01',
      } = req.body ?? {};
      const actorRole: SystemRole = ['experimenter', 'advisor', 'cloud-hub'].includes(role) ? role : 'experimenter';
      const safeScope: 'school' | 'lab' = scope === 'school' ? 'school' : 'lab';
      if (!serviceId || typeof serviceId !== 'string') {
        return sendProblem(res, 400, 'Missing Service ID', 'serviceId is required.', req.path);
      }

      if (action === 'revoke') {
        cloudVaultRecords = revokeCloudVaultCredential(cloudVaultRecords, {
          role: actorRole,
          serviceId,
          scope: safeScope,
        });
        serverVaultSecrets.delete(`${safeScope}:${serviceId}`);
      } else {
        cloudVaultRecords = upsertCloudVaultCredential(cloudVaultRecords, {
          role: actorRole,
          serviceId,
          scope: safeScope,
          secretValue: String(secretValue),
          distributedTo: Array.isArray(distributedTo) ? distributedTo : ['*'],
          allowPersonalOverride: Boolean(allowPersonalOverride),
          label: typeof label === 'string' ? label : undefined,
          updatedBy: actorRole === 'advisor' ? 'prof-advisor' : 'cloud-hub-leader',
        });
        serverVaultSecrets.set(`${safeScope}:${serviceId}`, String(secretValue).trim());
      }

      persistCloudVaultToDisk();

      const manifest = buildDistributedSnapshotForMember({
        memberId: String(memberId),
        workspaceMode: 'org-cloud',
        orgUnit: orgUnitConfig,
        vaultRecords: cloudVaultRecords,
      });
      return res.json({
        ok: true,
        orgUnit: orgUnitConfig,
        availableUnits: ORG_UNIT_PRESETS,
        vaultRecords: cloudVaultRecords,
        manifest,
        persistence: {
          encryptedFileExists: fs.existsSync(VAULT_ENC_PATH),
          cipher: 'AES-256-GCM',
          envInjectedServices,
        },
      });
    } catch (err) {
      if (err instanceof RolePermissionError) {
        return sendProblem(res, 403, 'RolePermissionError', err.message, req.path);
      }
      return sendProblem(res, 400, 'Cloud Vault Error', String(err), req.path);
    }
  });

  app.post('/api/v1/credentials/unit', (req: Request, res: Response) => {
    try {
      const {
        role = 'cloud-hub',
        unitId,
        unitType,
        unitName,
        schoolName,
        distributionEnabled,
        members,
      } = req.body ?? {};
      const actorRole: SystemRole = ['experimenter', 'advisor', 'cloud-hub'].includes(role) ? role : 'experimenter';
      assertCanManageOrgVault(actorRole);

      const preset =
        typeof unitId === 'string' ? ORG_UNIT_PRESETS.find((u) => u.unitId === unitId.trim()) : undefined;

      orgUnitConfig = {
        ...(preset ?? orgUnitConfig),
        unitId:
          typeof unitId === 'string' && unitId.trim() ? unitId.trim() : orgUnitConfig.unitId,
        unitType:
          unitType === 'school' || unitType === 'lab'
            ? unitType
            : preset?.unitType ?? orgUnitConfig.unitType,
        unitName:
          typeof unitName === 'string' && unitName.trim()
            ? unitName.trim()
            : preset?.unitName ?? orgUnitConfig.unitName,
        schoolName:
          typeof schoolName === 'string' && schoolName.trim()
            ? schoolName.trim()
            : preset?.schoolName ?? orgUnitConfig.schoolName,
        distributionEnabled:
          typeof distributionEnabled === 'boolean'
            ? distributionEnabled
            : orgUnitConfig.distributionEnabled,
        members:
          Array.isArray(members) && members.length > 0 ? members.map(String) : orgUnitConfig.members,
      };
      persistCloudVaultToDisk();
      return res.json({
        ok: true,
        orgUnit: orgUnitConfig,
        persistence: {
          encryptedFileExists: fs.existsSync(VAULT_ENC_PATH),
          cipher: 'AES-256-GCM',
          envInjectedServices,
        },
      });
    } catch (err) {
      if (err instanceof RolePermissionError) {
        return sendProblem(res, 403, 'RolePermissionError', err.message, req.path);
      }
      return sendProblem(res, 400, 'Org Unit Config Error', String(err), req.path);
    }
  });

  app.post('/api/v1/ecosystem/scidata-query', async (req: Request, res: Response) => {
    const {
      formulaOrSmiles = 'MnCo2O4',
      domain = 'crystallography',
      enterpriseKeys,
      workspaceMode = 'org-cloud',
      memberId = 'researcher_01',
      liveNetwork = false,
    } = req.body ?? {};
    const validDomains: SciDataDomain[] = ['crystallography', 'chemistry', 'toxicology', 'spectra_bio'];
    const safeDomain: SciDataDomain = validDomains.includes(domain) ? domain : 'crystallography';
    const safeMode: WorkspaceProvisionMode = workspaceMode === 'personal-byok' ? 'personal-byok' : 'org-cloud';

    const personalRawKeys =
      enterpriseKeys && typeof enterpriseKeys === 'object' ? enterpriseKeys : undefined;
    const personalMap: Record<string, string> = {};
    if (personalRawKeys?.csd) personalMap['csd-python'] = String(personalRawKeys.csd);
    if (personalRawKeys?.reaxys || personalRawKeys?.scifinder) {
      personalMap['reaxys-scifinder'] = String(personalRawKeys.reaxys || personalRawKeys.scifinder);
    }
    if (personalRawKeys?.casCommon) personalMap['cas-common'] = String(personalRawKeys.casCommon);
    if (personalRawKeys?.chemspider) personalMap['chemspider'] = String(personalRawKeys.chemspider);
    if (personalRawKeys?.ibmRxn) personalMap['ibm-rxn'] = String(personalRawKeys.ibmRxn);
    if (personalRawKeys?.mp) personalMap['materials-project'] = String(personalRawKeys.mp);

    const manifest = buildDistributedSnapshotForMember({
      memberId: String(memberId),
      workspaceMode: safeMode,
      orgUnit: orgUnitConfig,
      vaultRecords: cloudVaultRecords,
      personalKeys: personalMap,
    });
    const effectiveEnterpriseKeys = mapManifestToSciDataEnterpriseKeys(manifest, personalRawKeys);

    try {
      const result = await queryUnifiedSciDataLive(
        {
          formulaOrSmiles: String(formulaOrSmiles),
          domain: safeDomain,
          liveNetwork: Boolean(liveNetwork),
          enterpriseKeys: effectiveEnterpriseKeys,
        },
        { liveNetwork: Boolean(liveNetwork), timeoutMs: 2200 }
      );
      res.json({
        ...result,
        credentialResolution: {
          workspaceMode: safeMode,
          unitName: safeMode === 'org-cloud' ? orgUnitConfig.unitName : 'Personal BYOK',
          manifestSignature: manifest.manifestSignature.slice(0, 12),
        },
      });
    } catch (err) {
      const fallback = queryUnifiedSciData({
        formulaOrSmiles: String(formulaOrSmiles),
        domain: safeDomain,
        liveNetwork: false,
        enterpriseKeys: effectiveEnterpriseKeys,
      });
      res.json({
        ...fallback,
        warning: String(err),
        credentialResolution: {
          workspaceMode: safeMode,
          unitName: safeMode === 'org-cloud' ? orgUnitConfig.unitName : 'Personal BYOK',
          manifestSignature: manifest.manifestSignature.slice(0, 12),
        },
      });
    }
  });

  app.post('/api/v1/ecosystem/ris-import', (req: Request, res: Response) => {
    const { risText = '', sourceAdapter = 'endnote-ris-bridge' } = req.body ?? {};
    if (typeof risText !== 'string' || !risText.trim()) {
      return sendProblem(res, 400, 'Empty RIS/ENW Input', 'risText is required for citation import.', req.path);
    }
    const nodes = parseRisToStarMapNodes(risText, sourceAdapter);
    const roundTripRis = exportStarMapCitationsToRis(nodes);
    res.json({ count: nodes.length, nodes, roundTripRis });
  });

  app.post('/api/v1/ecosystem/bot-dispatch', (req: Request, res: Response) => {
    const bl = bloodlineEngine.getState();
    const {
      type = 'signoff.requested',
      sampleCode = bl.sampleCode,
      summary = 'Dataset validation completed — ready for sign-off',
      sha256,
    } = req.body ?? {};
    const digest =
      typeof sha256 === 'string' && sha256.trim()
        ? sha256.trim()
        : sha256Hex(`${sampleCode}:${bl.massMg}:${summary}`);
    const payloads = dispatchCollabBotEvent({
      type,
      sampleCode: String(sampleCode),
      summary: String(summary),
      sha256: digest,
      metrics: {
        rsOhm: bl.peisRsOhm,
        cIntegralFg: bl.gcdResults[0]?.cIntegralFG,
        massMg: bl.massMg,
      },
    });
    res.json({ ok: true, payloads });
  });

  const server = http.createServer(app);
  const disableHmr = process.env.DISABLE_HMR === 'true';

  // WebSocket Hub (/ws/v1/stream) using noServer + path-scoped upgrade so Vite/other sockets never collide
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const pathname = (request.url ?? '').split('?')[0];
    if (pathname === '/ws/v1/stream') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (ws: WebSocket) => {
    // Send an initial binary ChartState calibration frame
    const xs = Array.from({ length: 64 }, (_, i) => (i / 63) * 0.8);
    const ys = xs.map((v) => Math.sin((Math.PI * v) / 0.8) * 1.45);
    ws.send(packChartStateBinary(1, 0, 0.8, 0, 1.45, xs, ys));

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        ws.send(data, { binary: true });
        return;
      }
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'crdt_op' && msg.op) {
          crdtGraph.apply(msg.op);
          ws.send(JSON.stringify({ type: 'crdt_ack', clock: crdtGraph.clock }));
        } else if (msg.type === 'request_binary_frame') {
          const phase = Number(msg.phase ?? 0);
          const xs2 = Array.from({ length: 64 }, (_, i) => (i / 63) * 10);
          const ys2 = xs2.map((x) => Math.sin(x + phase) * Math.exp(-0.08 * x));
          ws.send(packChartStateBinary(2, 0, 10, -1, 1, xs2, ys2));
        }
      } catch {
        // Ignore malformed frame
      }
    });
  });

  // Vite middleware or static dist (lazy-loaded in dev only so production bundles require zero Vite runtime)
  let viteInitError: unknown = null;
  let viteServerRef: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;
  const viteReadyPromise =
    process.env.NODE_ENV !== 'production'
      ? import('vite')
          .then(({ createServer: createViteServer }) =>
            createViteServer({
              server: {
                middlewareMode: true,
                // Always attach Vite's WS to our shared HTTP server (never standalone port 24678);
                // when DISABLE_HMR=true, watch: null prevents any file-change HMR reloads while keeping /@vite/client error-free.
                hmr: { server },
                allowedHosts: true,
                watch: disableHmr ? null : undefined,
              },
              appType: 'spa',
            })
          )
          .then((v) => {
            viteServerRef = v;
            return v;
          })
          .catch((err) => {
            viteInitError = err;
            console.error('Vite middleware initialization failed:', err);
            return null;
          })
      : Promise.resolve(null);

  // Always serve /sw.js with no-cache so browsers immediately detect SW upgrades & evict stale caches
  app.use('/sw.js', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Ensure unmatched /api/* routes always return JSON 404 instead of falling through to SPA index.html
  app.use('/api', (req, res) => {
    sendProblem(res, 404, 'API Endpoint Not Found', `No handler registered for ${req.method} ${req.originalUrl}`, req.originalUrl);
  });

  if (process.env.NODE_ENV !== 'production') {
    app.use(async (req, res, next) => {
      const vite = await viteReadyPromise;
      if (!vite) {
        return res.status(500).send(`Vite failed to initialize: ${String(viteInitError)}`);
      }
      return vite.middlewares(req, res, next);
    });
  } else {
    const candidateDistPaths = [
      process.env.LABFLOW_DIST_DIR?.trim() ? path.resolve(process.env.LABFLOW_DIST_DIR.trim()) : null,
      path.resolve(process.cwd(), 'dist'),
      typeof __dirname !== 'undefined' ? path.resolve(__dirname, '..', 'dist') : null,
    ].filter((p): p is string => Boolean(p));
    const distPath =
      candidateDistPaths.find((p) => fs.existsSync(path.join(p, 'index.html'))) ??
      candidateDistPaths[0];
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const getArg = (flag: string): string | undefined => {
    const eqPrefix = `${flag}=`;
    for (let i = 0; i < process.argv.length; i++) {
      const arg = process.argv[i];
      if (arg === flag) return process.argv[i + 1];
      if (arg.startsWith(eqPrefix)) return arg.slice(eqPrefix.length);
    }
    return undefined;
  };
  const explicitPort = getArg('--port');
  const isBehindNginx = Boolean(
    process.env.NGINX_PORT && process.env.PORT && process.env.PORT === process.env.NGINX_PORT
  );
  const resolvedEnvPort = isBehindNginx
    ? process.env.DEFAULT_APP_PORT ?? '3000'
    : process.env.PORT ?? process.env.DEFAULT_APP_PORT ?? '3000';
  const rawPortStr = String(explicitPort ?? resolvedEnvPort).trim();
  const autoPortRequested = process.env.LABFLOW_AUTO_PORT === '1' || rawPortStr === '0';
  const parsedPort = Number(rawPortStr);
  const PORT = autoPortRequested
    ? 0
    : Number.isFinite(parsedPort) && parsedPort > 0
      ? parsedPort
      : 3000;
  const HOST = getArg('--host') ?? process.env.HOST ?? '0.0.0.0';

  server.listen(PORT, HOST, () => {
    const addr = server.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : PORT;
    const readyHost = HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST;
    console.log(`Server running on http://${HOST}:${boundPort}`);
    console.log(`LABFLOW_READY_URL=http://${readyHost}:${boundPort}`);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceTimer = setTimeout(() => process.exit(0), 2500);
    forceTimer.unref?.();
    try {
      wss.close();
    } catch {
      // ignore
    }
    Promise.resolve(viteServerRef?.close())
      .catch(() => undefined)
      .finally(() => {
        server.close(() => process.exit(0));
      });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer();
