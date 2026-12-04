/**
 * Server-only U7 Synthetic Write Authorization Guard.
 * Never import into client components.
 * Enforces fail-closed checks before any U7 external write is dispatched.
 */

export interface U7WriteGuardInput {
  action: string;
  tab?: string;
  recordId?: string;
  ownershipMarker?: string;
  nowMs?: number;
}

export interface U7WriteGuardResult {
  ok: boolean;
  error?: string;
}

const U7_APPROVED_ACTIONS = new Set(['INSERT_IF_ABSENT', 'DELETE_ROW']);
const U7_APPROVED_TABS = new Set(['CUSTOMERS', 'LEADS']);

export function validateU7WriteGuard(input: U7WriteGuardInput): U7WriteGuardResult {
  if (typeof window !== 'undefined') {
    return { ok: false, error: 'BROWSER_AUTH_FORBIDDEN' };
  }

  if (process.env.GOOGLE_SHEETS_LIVE_WRITES_AUTHORIZED === 'true') {
    return { ok: false, error: 'GLOBAL_LIVE_WRITES_MUST_BE_FALSE' };
  }

  if (process.env.CRM_ENV_DESIGNATION !== 'ISOLATED_TEST') {
    return { ok: false, error: 'WRONG_ENVIRONMENT' };
  }

  if (process.env.GOOGLE_SHEETS_SYNTHETIC_MODE !== 'true') {
    return { ok: false, error: 'SYNTHETIC_MODE_REQUIRED' };
  }

  const u7Token = String(process.env.U7_TEST_WRITE_TOKEN || '').trim();
  if (!u7Token) {
    return { ok: false, error: 'U7_AUTH_MISSING' };
  }

  const expiresAtMs = Number(process.env.U7_TEST_WRITE_EXPIRES_AT_MS || 0);
  const nowMs = input.nowMs ?? Date.now();
  if (!Number.isFinite(expiresAtMs) || nowMs > expiresAtMs) {
    return { ok: false, error: 'U7_AUTH_EXPIRED' };
  }

  const execId = String(process.env.U7_EXECUTION_ID || '').trim();
  if (!execId) {
    return { ok: false, error: 'U7_EXECUTION_ID_MISSING' };
  }

  if (!U7_APPROVED_ACTIONS.has(input.action)) {
    return { ok: false, error: 'UNAPPROVED_OPERATION' };
  }

  if (!input.tab || !U7_APPROVED_TABS.has(input.tab)) {
    return { ok: false, error: 'UNAPPROVED_TAB' };
  }

  if (!input.recordId || !input.recordId.includes(execId)) {
    return { ok: false, error: 'RECORD_ID_NOT_SCOPED_TO_EXEC' };
  }

  if (input.ownershipMarker !== `U7_AUTOMATED_TEST:${execId}`) {
    return { ok: false, error: 'INVALID_OWNERSHIP_MARKER' };
  }

  return { ok: true };
}
