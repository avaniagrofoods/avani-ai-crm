/**
 * PHASE 9.6.4 — DURABLE IDEMPOTENCY_KEYS LEDGER ENGINE (STAGING-ONLY)
 *
 * Persists deduplication claims in Google Sheets tab `IDEMPOTENCY_KEYS` via LockService-protected
 * gateway actions (`IDEMPOTENCY_CLAIM`, `IDEMPOTENCY_COMPLETE`, `IDEMPOTENCY_FAIL`) when in
 * APPS_SCRIPT_GATEWAY mode, or in an in-memory mirror under `sheetsWriteMutex` in MOCK_IN_MEMORY mode.
 *
 * Security & Privacy:
 * - Zero raw PII (phone, email, name) or secrets stored in `IDEMPOTENCY_KEYS`.
 * - Scoped key hash = SHA-256(endpoint | operation | idempotencyKey).
 * - Payload hash = SHA-256(normalized enquiry fields).
 * - Monotonic fenceVersion + random ownerToken prevents stale workers from overwriting newer claims.
 */

import crypto from 'node:crypto';
import { defaultSheetsClient, getSheetsTransportMode } from './google-sheets-client';
import { sheetsWriteMutex } from './sheet-idempotency';
import { createValidationError } from './sheet-error-handler';

export const IDEMPOTENCY_LEDGER_TAB = 'IDEMPOTENCY_KEYS';
export const IDEMPOTENCY_LEDGER_COLUMNS = [
  'scoped_key_hash',
  'payload_hash',
  'operation_scope',
  'status',
  'fence_version',
  'owner_token',
  'customer_id',
  'lead_id',
  'lead_row_number',
  'error_code',
  'created_at',
  'updated_at'
] as const;

export const DEFAULT_CLAIM_LEASE_MS = 45000;

export interface DurableIdempotencyRecord {
  scoped_key_hash: string;
  payload_hash: string;
  operation_scope: string;
  status: 'PROCESSING' | 'COMPLETED' | 'FAILED';
  fence_version: number;
  owner_token: string;
  customer_id: string;
  lead_id: string;
  lead_row_number: number | null;
  error_code: string;
  created_at: string;
  updated_at: string;
}

export interface ClaimDurableResult {
  outcome: 'CLAIMED' | 'RECLAIMED' | 'COMPLETED' | 'IN_PROGRESS' | 'PAYLOAD_MISMATCH';
  scopedKeyHash: string;
  ownerToken: string;
  fenceVersion?: number;
  customerId?: string;
  leadId?: string;
  rowNumber?: number | null;
}

const mockLedger = new Map<string, DurableIdempotencyRecord>();

export function resetMockIdempotencyLedger(): void {
  mockLedger.clear();
}

export function getMockIdempotencyRecord(scopedKeyHash: string): DurableIdempotencyRecord | null {
  return mockLedger.get(scopedKeyHash) || null;
}

export function computeScopedKeyHash(params: {
  endpoint: string;
  operation: string;
  idempotencyKey: string;
}): string {
  const key = String(params.idempotencyKey || '').trim();
  if (!key || !/^[A-Za-z0-9._:-]{8,64}$/.test(key)) {
    throw createValidationError('Invalid idempotencyKey format (expected 8-64 safe chars).');
  }
  const ep = String(params.endpoint || '').trim().toLowerCase();
  const op = String(params.operation || '').trim().toLowerCase();
  return crypto.createHash('sha256').update(`${ep}|${op}|${key}`, 'utf8').digest('hex');
}

export function computeEnquiryPayloadHash(fields: {
  name: string;
  phone: string;
  city?: string;
  loanCategory: string;
  requestedAmount?: unknown;
}): string {
  const norm = [
    String(fields.name || '').trim().toLowerCase().replace(/\s+/g, ' '),
    String(fields.phone || '').replace(/\D/g, '').slice(-10),
    String(fields.city || '').trim().toLowerCase(),
    String(fields.loanCategory || '').trim().toUpperCase(),
    String(fields.requestedAmount ?? '0').trim()
  ];
  return crypto.createHash('sha256').update(JSON.stringify(norm), 'utf8').digest('hex');
}

export async function claimDurableIdempotency(params: {
  endpoint: string;
  operation: string;
  idempotencyKey: string;
  payloadHash: string;
  leaseMs?: number;
  nowMs?: number;
  ownerToken?: string;
}): Promise<ClaimDurableResult> {
  const scopedKeyHash = computeScopedKeyHash(params);
  const operationScope = `${params.endpoint}:${params.operation}`.toLowerCase();
  const ownerToken = params.ownerToken || crypto.randomBytes(12).toString('hex');
  const leaseMs = params.leaseMs ?? DEFAULT_CLAIM_LEASE_MS;

  if (getSheetsTransportMode() === 'APPS_SCRIPT_GATEWAY') {
    const data = await defaultSheetsClient.executeIdempotencyGatewayAction<Record<string, any>>({
      action: 'IDEMPOTENCY_CLAIM',
      scopedKeyHash,
      payloadHash: params.payloadHash,
      operationScope,
      ownerToken,
      leaseMs
    });
    return {
      outcome: data.outcome,
      scopedKeyHash,
      ownerToken: String(data.ownerToken || ownerToken),
      fenceVersion: data.fenceVersion ? Number(data.fenceVersion) : undefined,
      customerId: data.customerId || undefined,
      leadId: data.leadId || undefined,
      rowNumber: data.rowNumber ? Number(data.rowNumber) : null
    };
  }

  return sheetsWriteMutex.withLock(async () => {
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const existing = mockLedger.get(scopedKeyHash);

    if (!existing) {
      mockLedger.set(scopedKeyHash, {
        scoped_key_hash: scopedKeyHash,
        payload_hash: params.payloadHash,
        operation_scope: operationScope,
        status: 'PROCESSING',
        fence_version: 1,
        owner_token: ownerToken,
        customer_id: '',
        lead_id: '',
        lead_row_number: null,
        error_code: '',
        created_at: nowIso,
        updated_at: nowIso
      });
      return { outcome: 'CLAIMED', scopedKeyHash, ownerToken, fenceVersion: 1 };
    }

    if (existing.payload_hash !== params.payloadHash || existing.operation_scope !== operationScope) {
      return { outcome: 'PAYLOAD_MISMATCH', scopedKeyHash, ownerToken };
    }

    if (existing.status === 'COMPLETED') {
      return {
        outcome: 'COMPLETED',
        scopedKeyHash,
        ownerToken,
        fenceVersion: existing.fence_version,
        customerId: existing.customer_id,
        leadId: existing.lead_id,
        rowNumber: existing.lead_row_number
      };
    }

    const ageMs = nowMs - (Date.parse(existing.updated_at) || 0);
    if (existing.status === 'PROCESSING' && ageMs < leaseMs) {
      return { outcome: 'IN_PROGRESS', scopedKeyHash, ownerToken, fenceVersion: existing.fence_version };
    }

    existing.fence_version += 1;
    existing.status = 'PROCESSING';
    existing.owner_token = ownerToken;
    existing.updated_at = nowIso;
    return {
      outcome: 'RECLAIMED',
      scopedKeyHash,
      ownerToken,
      fenceVersion: existing.fence_version,
      customerId: existing.customer_id || undefined,
      leadId: existing.lead_id || undefined
    };
  });
}

export async function completeDurableIdempotency(params: {
  scopedKeyHash: string;
  ownerToken: string;
  customerId: string;
  leadId: string;
  rowNumber?: number | null;
  nowMs?: number;
}): Promise<'OK' | 'STALE_OWNER' | 'ALREADY_COMPLETED' | 'EXPIRED_OR_MISSING'> {
  if (getSheetsTransportMode() === 'APPS_SCRIPT_GATEWAY') {
    const data = await defaultSheetsClient.executeIdempotencyGatewayAction<Record<string, any>>({
      action: 'IDEMPOTENCY_COMPLETE',
      scopedKeyHash: params.scopedKeyHash,
      ownerToken: params.ownerToken,
      customerId: params.customerId,
      leadId: params.leadId,
      rowNumber: params.rowNumber ?? null
    });
    return data.outcome;
  }

  return sheetsWriteMutex.withLock(async () => {
    const rec = mockLedger.get(params.scopedKeyHash);
    if (!rec) return 'EXPIRED_OR_MISSING';
    if (rec.owner_token !== params.ownerToken) return 'STALE_OWNER';
    if (rec.status === 'COMPLETED') return 'ALREADY_COMPLETED';
    rec.status = 'COMPLETED';
    rec.customer_id = params.customerId;
    rec.lead_id = params.leadId;
    rec.lead_row_number = params.rowNumber ?? null;
    rec.error_code = '';
    rec.updated_at = new Date(params.nowMs ?? Date.now()).toISOString();
    return 'OK';
  });
}

export async function failDurableIdempotency(params: {
  scopedKeyHash: string;
  ownerToken: string;
  errorCode: string;
  customerId?: string;
  leadId?: string;
  nowMs?: number;
}): Promise<'OK' | 'STALE_OWNER' | 'EXPIRED_OR_MISSING'> {
  const safeErr = String(params.errorCode || 'FAILED').replace(/[^A-Za-z0-9_:-]/g, '_').slice(0, 64);
  if (getSheetsTransportMode() === 'APPS_SCRIPT_GATEWAY') {
    const data = await defaultSheetsClient.executeIdempotencyGatewayAction<Record<string, any>>({
      action: 'IDEMPOTENCY_FAIL',
      scopedKeyHash: params.scopedKeyHash,
      ownerToken: params.ownerToken,
      errorCode: safeErr,
      customerId: params.customerId || '',
      leadId: params.leadId || ''
    });
    return data.outcome;
  }

  return sheetsWriteMutex.withLock(async () => {
    const rec = mockLedger.get(params.scopedKeyHash);
    if (!rec) return 'EXPIRED_OR_MISSING';
    if (rec.owner_token !== params.ownerToken) return 'STALE_OWNER';
    rec.status = 'FAILED';
    rec.error_code = safeErr;
    if (params.customerId) rec.customer_id = params.customerId;
    if (params.leadId) rec.lead_id = params.leadId;
    rec.updated_at = new Date(params.nowMs ?? Date.now()).toISOString();
    return 'OK';
  });
}
