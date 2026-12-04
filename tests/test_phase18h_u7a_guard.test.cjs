const assert = require('assert');

console.log('================================================================================');
console.log('SIMULATED U7A GUARD TEST — NO EXTERNAL GOOGLE SHEETS WRITES');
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

function validateU7WriteGuard({
  globalLiveWrites,
  envDesignation,
  syntheticMode,
  u7AuthToken,
  u7ExpiresAtMs,
  nowMs,
  targetSpreadsheetName,
  action,
  tab,
  recordId,
  execId,
  ownershipMarker,
  isBrowserRequest,
  existingIds
}) {
  if (globalLiveWrites === true) return { ok: false, error: 'GLOBAL_LIVE_WRITES_MUST_BE_FALSE' };
  if (isBrowserRequest) return { ok: false, error: 'BROWSER_AUTH_FORBIDDEN' };
  if (envDesignation !== 'ISOLATED_TEST') return { ok: false, error: 'WRONG_ENVIRONMENT' };
  if (syntheticMode !== true) return { ok: false, error: 'SYNTHETIC_MODE_REQUIRED' };
  if (!u7AuthToken) return { ok: false, error: 'U7_AUTH_MISSING' };
  if (nowMs > u7ExpiresAtMs) return { ok: false, error: 'U7_AUTH_EXPIRED' };
  if (targetSpreadsheetName !== 'AVANI_AI_CRM_ISOLATED_TEST') return { ok: false, error: 'WRONG_SPREADSHEET_TARGET' };
  if (!['INSERT_IF_ABSENT', 'DELETE_ROW'].includes(action)) return { ok: false, error: 'UNAPPROVED_OPERATION' };
  if (!['CUSTOMERS', 'LEADS'].includes(tab)) return { ok: false, error: 'UNAPPROVED_TAB' };
  if (!recordId || !recordId.includes(execId)) return { ok: false, error: 'RECORD_ID_NOT_SCOPED_TO_EXEC' };
  if (ownershipMarker !== `U7_AUTOMATED_TEST:${execId}`) return { ok: false, error: 'INVALID_OWNERSHIP_MARKER' };
  if (action === 'INSERT_IF_ABSENT' && existingIds.has(recordId)) return { ok: false, error: 'ID_COLLISION_DETECTED' };
  if (action === 'DELETE_ROW' && !existingIds.has(recordId)) return { ok: false, error: 'CLEANUP_TARGET_NOT_FOUND' };
  return { ok: true };
}

const base = {
  globalLiveWrites: false,
  envDesignation: 'ISOLATED_TEST',
  syntheticMode: true,
  u7AuthToken: 'u7-server-token',
  u7ExpiresAtMs: 2000,
  nowMs: 1000,
  targetSpreadsheetName: 'AVANI_AI_CRM_ISOLATED_TEST',
  action: 'INSERT_IF_ABSENT',
  tab: 'CUSTOMERS',
  execId: 'EXEC123',
  recordId: 'CUST-U7-EXEC123',
  ownershipMarker: 'U7_AUTOMATED_TEST:EXEC123',
  isBrowserRequest: false,
  existingIds: new Set()
};

runCheck('01. Valid U7A INSERT_IF_ABSENT passes guard', () => {
  assert.strictEqual(validateU7WriteGuard(base).ok, true);
});
runCheck('02. Missing U7 auth fails closed', () => {
  assert.strictEqual(validateU7WriteGuard({ ...base, u7AuthToken: '' }).error, 'U7_AUTH_MISSING');
});
runCheck('03. Expired U7 auth fails closed', () => {
  assert.strictEqual(validateU7WriteGuard({ ...base, nowMs: 3000 }).error, 'U7_AUTH_EXPIRED');
});
runCheck('04. Wrong environment fails closed', () => {
  assert.strictEqual(validateU7WriteGuard({ ...base, envDesignation: 'PRODUCTION' }).error, 'WRONG_ENVIRONMENT');
});
runCheck('05. Wrong spreadsheet fails closed', () => {
  assert.strictEqual(validateU7WriteGuard({ ...base, targetSpreadsheetName: 'PROD_SHEET' }).error, 'WRONG_SPREADSHEET_TARGET');
});
runCheck('06. Unapproved UPSERT_ROW rejected', () => {
  assert.strictEqual(validateU7WriteGuard({ ...base, action: 'UPSERT_ROW' }).error, 'UNAPPROVED_OPERATION');
});
runCheck('07. Unapproved tab rejected', () => {
  assert.strictEqual(validateU7WriteGuard({ ...base, tab: 'APPLICATIONS' }).error, 'UNAPPROVED_TAB');
});
runCheck('08. Browser-controlled auth rejected', () => {
  assert.strictEqual(validateU7WriteGuard({ ...base, isBrowserRequest: true }).error, 'BROWSER_AUTH_FORBIDDEN');
});
runCheck('09. Existing ID collision rejected', () => {
  assert.strictEqual(validateU7WriteGuard({ ...base, existingIds: new Set(['CUST-U7-EXEC123']) }).error, 'ID_COLLISION_DETECTED');
});
runCheck('10. Cleanup with wrong ownership marker rejected', () => {
  assert.strictEqual(validateU7WriteGuard({ ...base, action: 'DELETE_ROW', ownershipMarker: 'WRONG', existingIds: new Set(['CUST-U7-EXEC123']) }).error, 'INVALID_OWNERSHIP_MARKER');
});

console.log(`SUMMARY: ${passed}/${passed + failed} PASSED`);
if (failed > 0) process.exit(1);
