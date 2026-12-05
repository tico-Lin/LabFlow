// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v7.1 Hierarchical Cloud API Credential Vault & Distribution Engine
 *
 * Supports two complementary operating models:
 * 1. School / Lab Unit (`org-cloud`): Shared APIs (institutional licenses & lab quotas)
 *    are stored in the Cloud Vault by Advisor/Cloud-Hub admins and distributed as
 *    zero-secret server-proxy grants to authorized lab members.
 * 2. Personal / Individual (`personal-byok`): Individual researchers enter and manage
 *    their own API keys directly (or override specific services) without relying on
 *    an institutional/lab cloud vault.
 */

import type * as NodeCrypto from 'node:crypto';
import { RolePermissionError, sha256Hex, SystemRole } from './corePlatformEngine';
import { ECOSYSTEM_CATALOG, SciDataQueryInput } from './ecosystemGatewayEngine';

export type OrgUnitScope = 'school' | 'lab' | 'personal';
export type WorkspaceProvisionMode = 'org-cloud' | 'personal-byok';

export interface PersistedVaultSnapshot {
  version: 1;
  savedAt: string;
  orgUnit: OrgUnitConfig;
  vaultRecords: CloudCredentialRecord[];
  secrets: Record<string, string>;
}

interface VaultCipherEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  kdf: 'pbkdf2-sha256';
  iter: number;
  salt: string;
  iv: string;
  tag: string;
  ct: string;
}

export interface OrgUnitConfig {
  unitType: 'school' | 'lab';
  unitId: string;
  unitName: string;
  schoolName: string;
  cloudVaultUrl: string;
  distributionEnabled: boolean;
  members: string[];
}

export interface CloudCredentialRecord {
  serviceId: string;
  serviceName: string;
  scope: 'school' | 'lab';
  maskedHint: string;
  configured: boolean;
  distributedTo: string[]; // ['*'] for all unit members, or explicit member IDs
  allowPersonalOverride: boolean;
  label: string;
  updatedBy: string;
  updatedAt: string;
}

export type CredentialResolutionSource =
  | 'personal-byok'
  | 'lab-cloud-distributed'
  | 'school-cloud-distributed'
  | 'open-no-key'
  | 'unconfigured';

export interface EffectiveCredentialResolution {
  serviceId: string;
  serviceName: string;
  apiSupport: 'open-rest' | 'freemium-key' | 'enterprise-license' | 'local-watcher-only';
  source: CredentialResolutionSource;
  available: boolean;
  maskedHint?: string;
  unitLabel?: string;
  canUseServerProxy: boolean;
  requiresPersonalInput: boolean;
  reason: string;
}

export interface DistributedMemberManifest {
  memberId: string;
  workspaceMode: WorkspaceProvisionMode;
  orgUnit: OrgUnitConfig;
  syncedAt: string;
  manifestSignature: string;
  summary: {
    total: number;
    schoolDistributed: number;
    labDistributed: number;
    personalByok: number;
    openNoKey: number;
    requiresPersonalInput: number;
  };
  resolutions: EffectiveCredentialResolution[];
}

export function maskSecretHint(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return '••••';
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

export function createDefaultOrgUnitConfig(): OrgUnitConfig {
  return {
    unitType: 'lab',
    unitId: 'openlab-echem-01',
    unitName: 'OpenLab Electrochem & Materials',
    schoolName: 'Open Research University (Campus License)',
    cloudVaultUrl: 'https://vault.labflow.cloud/orgs/openlab-echem-01',
    distributionEnabled: true,
    members: ['researcher_01', 'student-chen', 'student-lin'],
  };
}

export function createDefaultCloudVaultRecords(): CloudCredentialRecord[] {
  const now = '2026-11-18T00:00:00.000Z';
  return [
    // School / University-wide institutional licenses
    {
      serviceId: 'csd-python',
      serviceName: 'CCDC CSD Python API',
      scope: 'school',
      maskedHint: '••••CCDC',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: 'Campus Library Institutional License',
      updatedBy: 'campus-it-admin',
      updatedAt: now,
    },
    {
      serviceId: 'reaxys-scifinder',
      serviceName: 'Elsevier Reaxys & CAS SciFinder APIs',
      scope: 'school',
      maskedHint: '••••RXYS',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: 'University Chemistry DaaS Subscription',
      updatedBy: 'campus-it-admin',
      updatedAt: now,
    },
    {
      serviceId: 'onedrive',
      serviceName: 'Microsoft OneDrive',
      scope: 'school',
      maskedHint: '••••M365',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: 'Campus Entra ID Academic Tenant',
      updatedBy: 'campus-it-admin',
      updatedAt: now,
    },
    // Lab-wide shared API pool & storage/bot credentials
    {
      serviceId: 'materials-project',
      serviceName: 'Materials Project',
      scope: 'lab',
      maskedHint: '••••MP9K',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: 'Lab Shared mp-api Pool',
      updatedBy: 'prof-advisor',
      updatedAt: now,
    },
    {
      serviceId: 'gemini-api',
      serviceName: 'Google Gemini API',
      scope: 'lab',
      maskedHint: '••••GAI0',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: 'Lab Shared Research Vertex/Gemini Proxy',
      updatedBy: 'prof-advisor',
      updatedAt: now,
    },
    {
      serviceId: 'aws-s3',
      serviceName: 'Amazon S3 (AWS)',
      scope: 'lab',
      maskedHint: '••••WORM',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: 'Lab Raw Instrument Immutable Bucket',
      updatedBy: 'cloud-hub-leader',
      updatedAt: now,
    },
    {
      serviceId: 'cloudflare-r2',
      serviceName: 'Cloudflare R2',
      scope: 'lab',
      maskedHint: '••••R2ZE',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: 'Lab Zero-Egress Spectrum Cache',
      updatedBy: 'cloud-hub-leader',
      updatedAt: now,
    },
    {
      serviceId: 'zotero-web-v3',
      serviceName: 'Zotero',
      scope: 'lab',
      maskedHint: '••••ZOT3',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: 'Lab Group Library Token',
      updatedBy: 'prof-advisor',
      updatedAt: now,
    },
    {
      serviceId: 'discord-bot',
      serviceName: 'Discord Bot',
      scope: 'lab',
      maskedHint: '••••DC88',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: '#lab-experiments Thread Bot',
      updatedBy: 'cloud-hub-leader',
      updatedAt: now,
    },
    {
      serviceId: 'line-bot',
      serviceName: 'Line Bot',
      scope: 'lab',
      maskedHint: '••••LN42',
      configured: true,
      distributedTo: ['*'],
      allowPersonalOverride: true,
      label: 'PI Mobile Sign-Off Flex Bot',
      updatedBy: 'prof-advisor',
      updatedAt: now,
    },
  ];
}

function memberHasGrant(record: CloudCredentialRecord, memberId: string): boolean {
  if (!record.configured) return false;
  return record.distributedTo.includes('*') || record.distributedTo.includes(memberId);
}

export function resolveCredentialForMember(params: {
  serviceId: string;
  memberId: string;
  workspaceMode: WorkspaceProvisionMode;
  orgUnit: OrgUnitConfig;
  vaultRecords: CloudCredentialRecord[];
  personalKeys?: Record<string, string>;
}): EffectiveCredentialResolution {
  const { serviceId, memberId, workspaceMode, orgUnit, vaultRecords, personalKeys } = params;
  const catalogEntry = ECOSYSTEM_CATALOG.find((s) => s.id === serviceId);
  const serviceName = catalogEntry?.name ?? serviceId;
  const apiSupport = catalogEntry?.apiSupport ?? 'freemium-key';

  const personalSecret = personalKeys?.[serviceId]?.trim() ?? '';

  // Find matching Lab and School records in the Cloud Vault
  const labGrant = vaultRecords.find(
    (r) => r.serviceId === serviceId && r.scope === 'lab' && memberHasGrant(r, memberId)
  );
  const schoolGrant = vaultRecords.find(
    (r) => r.serviceId === serviceId && r.scope === 'school' && memberHasGrant(r, memberId)
  );

  // 1. Personal BYOK input takes precedence when provided (either in personal-byok mode or as per-service override)
  if (personalSecret) {
    return {
      serviceId,
      serviceName,
      apiSupport,
      source: 'personal-byok',
      available: true,
      maskedHint: maskSecretHint(personalSecret),
      unitLabel: 'Personal Key',
      canUseServerProxy: true,
      requiresPersonalInput: false,
      reason: 'Using researcher-entered personal API key (BYOK).',
    };
  }

  // 2. If in School / Lab Cloud Distribution mode, inherit Lab first, then School
  if (workspaceMode === 'org-cloud' && orgUnit.distributionEnabled) {
    if (labGrant) {
      return {
        serviceId,
        serviceName,
        apiSupport,
        source: 'lab-cloud-distributed',
        available: true,
        maskedHint: labGrant.maskedHint,
        unitLabel: orgUnit.unitName,
        canUseServerProxy: true,
        requiresPersonalInput: false,
        reason: `Distributed automatically from Lab Cloud Vault (${labGrant.label}) via zero-secret proxy.`,
      };
    }
    if (schoolGrant) {
      return {
        serviceId,
        serviceName,
        apiSupport,
        source: 'school-cloud-distributed',
        available: true,
        maskedHint: schoolGrant.maskedHint,
        unitLabel: orgUnit.schoolName,
        canUseServerProxy: true,
        requiresPersonalInput: false,
        reason: `Distributed automatically from School/Campus Cloud Vault (${schoolGrant.label}) via zero-secret proxy.`,
      };
    }
  }

  // 3. Open-access REST / local watcher services require no API key in either mode
  if (apiSupport === 'open-rest' || apiSupport === 'local-watcher-only') {
    return {
      serviceId,
      serviceName,
      apiSupport,
      source: 'open-no-key',
      available: true,
      canUseServerProxy: false,
      requiresPersonalInput: false,
      reason:
        apiSupport === 'local-watcher-only'
          ? 'Local folder watcher fallback; no cloud API key required.'
          : 'Open-access REST service; no API key required.',
    };
  }

  // 4. Paid / key-gated service with neither Cloud distribution nor Personal input
  return {
    serviceId,
    serviceName,
    apiSupport,
    source: 'unconfigured',
    available: false,
    canUseServerProxy: false,
    requiresPersonalInput: true,
    reason:
      workspaceMode === 'personal-byok'
        ? 'Personal mode active: enter your own API key to enable this connector.'
        : 'Not provisioned in Lab/School Cloud Vault; enter a personal API key or request Cloud Hub provisioning.',
  };
}

export function buildDistributedSnapshotForMember(params: {
  memberId: string;
  workspaceMode: WorkspaceProvisionMode;
  orgUnit: OrgUnitConfig;
  vaultRecords: CloudCredentialRecord[];
  personalKeys?: Record<string, string>;
}): DistributedMemberManifest {
  const resolutions = ECOSYSTEM_CATALOG.map((svc) =>
    resolveCredentialForMember({
      serviceId: svc.id,
      memberId: params.memberId,
      workspaceMode: params.workspaceMode,
      orgUnit: params.orgUnit,
      vaultRecords: params.vaultRecords,
      personalKeys: params.personalKeys,
    })
  );

  const summary = {
    total: resolutions.length,
    schoolDistributed: resolutions.filter((r) => r.source === 'school-cloud-distributed').length,
    labDistributed: resolutions.filter((r) => r.source === 'lab-cloud-distributed').length,
    personalByok: resolutions.filter((r) => r.source === 'personal-byok').length,
    openNoKey: resolutions.filter((r) => r.source === 'open-no-key').length,
    requiresPersonalInput: resolutions.filter((r) => r.source === 'unconfigured').length,
  };

  const signatureSeed = JSON.stringify({
    memberId: params.memberId,
    workspaceMode: params.workspaceMode,
    unitId: params.orgUnit.unitId,
    grants: resolutions.map((r) => `${r.serviceId}:${r.source}:${r.maskedHint ?? ''}`),
  });

  return {
    memberId: params.memberId,
    workspaceMode: params.workspaceMode,
    orgUnit: params.orgUnit,
    syncedAt: new Date().toISOString(),
    manifestSignature: sha256Hex(signatureSeed),
    summary,
    resolutions,
  };
}

export function assertCanManageOrgVault(role: SystemRole): void {
  if (role !== 'advisor' && role !== 'cloud-hub') {
    throw new RolePermissionError(
      `Role "${role}" cannot modify the shared School/Lab Cloud Credential Vault; switch to advisor or cloud-hub.`
    );
  }
}

export function upsertCloudVaultCredential(
  records: CloudCredentialRecord[],
  input: {
    role: SystemRole;
    serviceId: string;
    scope: 'school' | 'lab';
    secretValue: string;
    distributedTo?: string[];
    allowPersonalOverride?: boolean;
    label?: string;
    updatedBy?: string;
  }
): CloudCredentialRecord[] {
  assertCanManageOrgVault(input.role);
  const cleanSecret = input.secretValue.trim();
  if (!cleanSecret) {
    throw new Error('secretValue is required to store a credential in the Cloud Vault.');
  }
  const catalogEntry = ECOSYSTEM_CATALOG.find((s) => s.id === input.serviceId);
  const nextRecord: CloudCredentialRecord = {
    serviceId: input.serviceId,
    serviceName: catalogEntry?.name ?? input.serviceId,
    scope: input.scope,
    maskedHint: maskSecretHint(cleanSecret),
    configured: true,
    distributedTo:
      Array.isArray(input.distributedTo) && input.distributedTo.length > 0
        ? input.distributedTo
        : ['*'],
    allowPersonalOverride: input.allowPersonalOverride ?? true,
    label:
      input.label?.trim() ||
      (input.scope === 'school' ? 'Campus Shared License' : 'Lab Shared Cloud Pool'),
    updatedBy: input.updatedBy?.trim() || input.role,
    updatedAt: new Date().toISOString(),
  };

  const filtered = records.filter(
    (r) => !(r.serviceId === input.serviceId && r.scope === input.scope)
  );
  return [nextRecord, ...filtered];
}

export function revokeCloudVaultCredential(
  records: CloudCredentialRecord[],
  input: {
    role: SystemRole;
    serviceId: string;
    scope: 'school' | 'lab';
  }
): CloudCredentialRecord[] {
  assertCanManageOrgVault(input.role);
  return records.filter(
    (r) => !(r.serviceId === input.serviceId && r.scope === input.scope)
  );
}

/**
 * Translates resolved cloud grants + personal overrides into effective
 * SciDataQueryInput enterpriseKeys without leaking raw lab secrets to clients.
 */
export function mapManifestToSciDataEnterpriseKeys(
  manifest: DistributedMemberManifest,
  rawPersonalEnterpriseKeys?: SciDataQueryInput['enterpriseKeys']
): NonNullable<SciDataQueryInput['enterpriseKeys']> {
  const out: NonNullable<SciDataQueryInput['enterpriseKeys']> = {};
  const isAvailable = (serviceId: string): boolean => {
    const res = manifest.resolutions.find((r) => r.serviceId === serviceId);
    return Boolean(
      res &&
        res.available &&
        (res.source === 'lab-cloud-distributed' ||
          res.source === 'school-cloud-distributed' ||
          res.source === 'personal-byok')
    );
  };

  if (rawPersonalEnterpriseKeys?.csd?.trim()) out.csd = rawPersonalEnterpriseKeys.csd.trim();
  else if (isAvailable('csd-python')) out.csd = 'CLOUD_PROXY_GRANT_CSD';

  if (rawPersonalEnterpriseKeys?.reaxys?.trim()) out.reaxys = rawPersonalEnterpriseKeys.reaxys.trim();
  else if (isAvailable('reaxys-scifinder')) out.reaxys = 'CLOUD_PROXY_GRANT_REAXYS';

  if (rawPersonalEnterpriseKeys?.scifinder?.trim())
    out.scifinder = rawPersonalEnterpriseKeys.scifinder.trim();
  else if (isAvailable('reaxys-scifinder')) out.scifinder = 'CLOUD_PROXY_GRANT_SCIFINDER';

  if (rawPersonalEnterpriseKeys?.casCommon?.trim())
    out.casCommon = rawPersonalEnterpriseKeys.casCommon.trim();
  else if (isAvailable('cas-common')) out.casCommon = 'CLOUD_PROXY_GRANT_CAS';

  if (rawPersonalEnterpriseKeys?.chemspider?.trim())
    out.chemspider = rawPersonalEnterpriseKeys.chemspider.trim();
  else if (isAvailable('chemspider')) out.chemspider = 'CLOUD_PROXY_GRANT_CHEMSPIDER';

  if (rawPersonalEnterpriseKeys?.ibmRxn?.trim()) out.ibmRxn = rawPersonalEnterpriseKeys.ibmRxn.trim();
  else if (isAvailable('ibm-rxn')) out.ibmRxn = 'CLOUD_PROXY_GRANT_IBMRXN';

  if (rawPersonalEnterpriseKeys?.mp?.trim()) out.mp = rawPersonalEnterpriseKeys.mp.trim();
  else if (isAvailable('materials-project')) out.mp = 'CLOUD_PROXY_GRANT_MP';

  return out;
}

export const ORG_UNIT_PRESETS: OrgUnitConfig[] = [
  createDefaultOrgUnitConfig(),
  {
    unitType: 'school',
    unitId: 'synchrotron-beamline-consortium',
    unitName: 'Synchrotron Beamline User Consortium',
    schoolName: 'Open Synchrotron Research Facility',
    cloudVaultUrl: 'https://vault.labflow.cloud/orgs/synchrotron-beamline-consortium',
    distributionEnabled: true,
    members: ['researcher_01', 'student-chen', 'student-lin'],
  },
  {
    unitType: 'lab',
    unitId: 'reflab-catalysis-xrd',
    unitName: 'RefLab Catalysis & XRD Group',
    schoolName: 'Reference University (Department of Applied Chemistry)',
    cloudVaultUrl: 'https://vault.labflow.cloud/orgs/reflab-catalysis-xrd',
    distributionEnabled: true,
    members: ['researcher_01', 'student-chen', 'student-lin'],
  },
];

function getNodeCrypto(): typeof NodeCrypto {
  const proc = typeof process !== 'undefined' ? (process as unknown as { getBuiltinModule?: (id: string) => typeof NodeCrypto }) : null;
  const mod = proc?.getBuiltinModule?.('node:crypto');
  if (!mod) {
    throw new Error('Node crypto builtin module is required for server-side vault encryption.');
  }
  return mod;
}

const VAULT_AAD = 'labflow-cloud-vault-v1';
const PBKDF2_ITERATIONS = 100_000;

/**
 * Encrypts a serializable vault payload using AES-256-GCM with a PBKDF2-SHA256 derived key.
 */
export function encryptVaultPayload<T = unknown>(data: T, masterSecret: string): string {
  const secret = masterSecret.trim();
  if (!secret) {
    throw new Error('masterSecret is required for encryptVaultPayload.');
  }
  const cryptoMod = getNodeCrypto();
  const salt = cryptoMod.randomBytes(16);
  const iv = cryptoMod.randomBytes(12);
  const key = cryptoMod.pbkdf2Sync(secret, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  const cipher = cryptoMod.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(VAULT_AAD, 'utf8'));
  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: VaultCipherEnvelope = {
    v: 1,
    alg: 'aes-256-gcm',
    kdf: 'pbkdf2-sha256',
    iter: PBKDF2_ITERATIONS,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: encrypted.toString('base64'),
  };
  return JSON.stringify(envelope, null, 2);
}

/**
 * Decrypts an AES-256-GCM envelope produced by encryptVaultPayload.
 */
export function decryptVaultPayload<T = unknown>(cipherText: string, masterSecret: string): T {
  const secret = masterSecret.trim();
  if (!secret) {
    throw new Error('masterSecret is required for decryptVaultPayload.');
  }
  const cryptoMod = getNodeCrypto();
  const parsed = JSON.parse(cipherText) as Partial<VaultCipherEnvelope>;
  if (
    parsed.v !== 1 ||
    parsed.alg !== 'aes-256-gcm' ||
    parsed.kdf !== 'pbkdf2-sha256' ||
    typeof parsed.salt !== 'string' ||
    typeof parsed.iv !== 'string' ||
    typeof parsed.tag !== 'string' ||
    typeof parsed.ct !== 'string'
  ) {
    throw new Error('Invalid encrypted vault payload envelope.');
  }
  const iterations = typeof parsed.iter === 'number' && parsed.iter > 0 ? parsed.iter : PBKDF2_ITERATIONS;
  const salt = Buffer.from(parsed.salt, 'base64');
  const iv = Buffer.from(parsed.iv, 'base64');
  const tag = Buffer.from(parsed.tag, 'base64');
  const ct = Buffer.from(parsed.ct, 'base64');
  const key = cryptoMod.pbkdf2Sync(secret, salt, iterations, 32, 'sha256');

  const decipher = cryptoMod.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(VAULT_AAD, 'utf8'));
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as T;
}

const ENV_CREDENTIAL_BINDINGS: {
  envVar: string;
  serviceId: string;
  serviceName: string;
  scope: 'school' | 'lab';
  label: string;
}[] = [
  {
    envVar: 'GEMINI_API_KEY',
    serviceId: 'gemini-api',
    serviceName: 'Google Gemini API',
    scope: 'lab',
    label: 'Env Auto-Injected GEMINI_API_KEY',
  },
  {
    envVar: 'MP_API_KEY',
    serviceId: 'materials-project',
    serviceName: 'Materials Project',
    scope: 'lab',
    label: 'Env Auto-Injected MP_API_KEY',
  },
  {
    envVar: 'CSD_LICENSE_KEY',
    serviceId: 'csd-python',
    serviceName: 'CCDC CSD Python API',
    scope: 'school',
    label: 'Env Auto-Injected CSD_LICENSE_KEY',
  },
  {
    envVar: 'ANTHROPIC_API_KEY',
    serviceId: 'claude-api',
    serviceName: 'Anthropic Claude API',
    scope: 'lab',
    label: 'Env Auto-Injected ANTHROPIC_API_KEY',
  },
  {
    envVar: 'OPENAI_API_KEY',
    serviceId: 'openai-api',
    serviceName: 'OpenAI API (Responses / Whisper)',
    scope: 'lab',
    label: 'Env Auto-Injected OPENAI_API_KEY',
  },
  {
    envVar: 'CHEMSPIDER_API_KEY',
    serviceId: 'chemspider',
    serviceName: 'RSC ChemSpider API',
    scope: 'lab',
    label: 'Env Auto-Injected CHEMSPIDER_API_KEY',
  },
  {
    envVar: 'ZOTERO_API_KEY',
    serviceId: 'zotero-web-v3',
    serviceName: 'Zotero',
    scope: 'lab',
    label: 'Env Auto-Injected ZOTERO_API_KEY',
  },
];

export function applyEnvInjectedCredentials(
  records: CloudCredentialRecord[],
  secretsMap: Map<string, string>,
  env: Record<string, string | undefined>
): { records: CloudCredentialRecord[]; injectedServiceIds: string[] } {
  let nextRecords = [...records];
  const injectedServiceIds: string[] = [];

  for (const binding of ENV_CREDENTIAL_BINDINGS) {
    const rawVal = env[binding.envVar]?.trim();
    if (!rawVal) continue;
    const mapKey = `${binding.scope}:${binding.serviceId}`;
    secretsMap.set(mapKey, rawVal);
    injectedServiceIds.push(binding.serviceId);

    const existing = nextRecords.find(
      (r) => r.serviceId === binding.serviceId && r.scope === binding.scope
    );
    const updatedRecord: CloudCredentialRecord = {
      serviceId: binding.serviceId,
      serviceName: existing?.serviceName ?? binding.serviceName,
      scope: binding.scope,
      maskedHint: maskSecretHint(rawVal),
      configured: true,
      distributedTo: existing?.distributedTo ?? ['*'],
      allowPersonalOverride: existing?.allowPersonalOverride ?? true,
      label: binding.label,
      updatedBy: 'env-bootstrap',
      updatedAt: new Date().toISOString(),
    };
    nextRecords = [
      updatedRecord,
      ...nextRecords.filter(
        (r) => !(r.serviceId === binding.serviceId && r.scope === binding.scope)
      ),
    ];
  }

  return { records: nextRecords, injectedServiceIds };
}

