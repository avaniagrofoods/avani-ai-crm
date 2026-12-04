const assert = require('assert');

console.log('================================================================================');
console.log('SIMULATED U7B2 ADVERSARIAL SECURITY SUITE — NO EXTERNAL GOOGLE SHEETS WRITES');
console.log('================================================================================');

let passed = 0;
let failed = 0;
function runCheck(name, fn) {
  try {
    fn();
    console.log(`[PASS] ${name}`);
    passed++;
  } catch (e) {
    console.error(`[FAIL] ${name}: ${e.message}`);
    failed++;
  }
}

// Simulated U7B2 Token & Boundary Validator
function simulateU7B2Boundary({
  isBrowser,
  globalLiveWrites,
  env,
  syntheticMode,
  token,
  revokedTokens,
  expiresAtMs,
  nowMs,
  execId,
  action,
  tab,
  recordId,
  ownershipMarker,
  role
}) {
  if (isBrowser) return { ok: false, error: 'BROWSER_AUTH_FORBIDDEN' };
  if (globalLiveWrites === true) return { ok: false, error: 'GLOBAL_LIVE_WRITES_MUST_BE_FALSE' };
  if (env !== 'ISOLATED_TEST') return { ok: false, error: 'WRONG_ENVIRONMENT' };
  if (syntheticMode !== true) return { ok: false, error: 'SYNTHETIC_MODE_REQUIRED' };
  if (!token || revokedTokens.has(token)) return { ok: false, error: 'TOKEN_INVALID_OR_REVOKED' };
  if (nowMs > expiresAtMs) return { ok: false, error: 'TOKEN_EXPIRED' };
  if (!execId) return { ok: false, error: 'EXEC_ID_MISSING' };
  if (!['INSERT_IF_ABSENT', 'DELETE_ROW'].includes(action)) return { ok: false, error: 'UNAPPROVED_OPERATION' };
  if (!['CUSTOMERS', 'LEADS'].includes(tab)) return { ok: false, error: 'UNAPPROVED_TAB' };
  if (!recordId || !recordId.includes(execId)) return { ok: false, error: 'RECORD_ID_MISMATCH' };
  if (ownershipMarker !== `U7_AUTOMATED_TEST:${execId}`) return { ok: false, error: 'OWNERSHIP_MARKER_MISMATCH' };
  // Role alone cannot bypass U7 token
  if (role === 'ADMIN' && !token) return { ok: false, error: 'ADMIN_CANNOT_BYPASS_TOKEN' };
  return { ok: true };
}

const base = {
  isBrowser: false,
  globalLiveWrites: false,
  env: 'ISOLATED_TEST',
  syntheticMode: true,
  token: 'u7-ephemeral-1',
  revokedTokens: new Set(),
  expiresAtMs: 5000,
  nowMs: 1000,
  execId: 'EXEC999',
  action: 'INSERT_IF_ABSENT',
  tab: 'CUSTOMERS',
  recordId: 'CUST-U7-EXEC999',
  ownershipMarker: 'U7_AUTOMATED_TEST:EXEC999',
  role: 'ADMIN'
};

runCheck('01. Valid U7B2 scoped request passes', () => assert.strictEqual(simulateU7B2Boundary(base).ok, true));
runCheck('02. Revoked token rejected', () => assert.strictEqual(simulateU7B2Boundary({ ...base, revokedTokens: new Set(['u7-ephemeral-1']) }).error, 'TOKEN_INVALID_OR_REVOKED'));
runCheck('03. Expired token rejected', () => assert.strictEqual(simulateU7B2Boundary({ ...base, nowMs: 6000 }).error, 'TOKEN_EXPIRED'));
runCheck('04. Browser state/query bypass rejected', () => assert.strictEqual(simulateU7B2Boundary({ ...base, isBrowser: true }).error, 'BROWSER_AUTH_FORBIDDEN'));
runCheck('05. ADMIN role without token rejected', () => assert.strictEqual(simulateU7B2Boundary({ ...base, token: '' }).error, 'TOKEN_INVALID_OR_REVOKED'));
runCheck('06. Global live writes true rejected for U7', () => assert.strictEqual(simulateU7B2Boundary({ ...base, globalLiveWrites: true }).error, 'GLOBAL_LIVE_WRITES_MUST_BE_FALSE'));
runCheck('07. Wrong tab APPLICATIONS rejected', () => assert.strictEqual(simulateU7B2Boundary({ ...base, tab: 'APPLICATIONS' }).error, 'UNAPPROVED_TAB'));
runCheck('08. Wrong operation UPSERT_ROW rejected', () => assert.strictEqual(simulateU7B2Boundary({ ...base, action: 'UPSERT_ROW' }).error, 'UNAPPROVED_OPERATION'));
runCheck('09. Forged ownership marker rejected', () => assert.strictEqual(simulateU7B2Boundary({ ...base, ownershipMarker: 'FORGED' }).error, 'OWNERSHIP_MARKER_MISMATCH'));
runCheck('10. Unscoped recordId rejected', () => assert.strictEqual(simulateU7B2Boundary({ ...base, recordId: 'CUST-123' }).error, 'RECORD_ID_MISMATCH'));

console.log(`SUMMARY: ${passed}/${passed + failed} PASSED`);
if (failed > 0) process.exit(1);
