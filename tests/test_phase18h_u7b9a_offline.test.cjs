const assert = require('assert');
const { validateRehearsalAuthGate, ALLOWED_OPERATIONS } = require('./test_phase18h_u7b9_live_rehearsal.cjs');

console.log('================================================================================');
console.log('OFFLINE U7B9A REHEARSAL HARDENING SUITE — NO LIVE GOOGLE SHEETS WRITES');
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

const fullAuth = {
  U7B9_LIVE_EXECUTION: 'true',
  U7B9_OWNER_APPROVED: 'true',
  U7B9_PHASE: 'PHASE18H-U7B9',
  CRM_ENV_DESIGNATION: 'ISOLATED_TEST',
  U7B9_TARGET_TAB: 'CUSTOMERS',
  U7B9_MAX_RECORDS: '1',
  U7B9_APPROVAL_REF: 'OWNER-APPROVAL-20261203'
};

runCheck('01. Default mode is PREPARATION_MODE (authorized=false)', () => {
  const r = validateRehearsalAuthGate({});
  assert.strictEqual(r.mode, 'PREPARATION_MODE');
  assert.strictEqual(r.authorized, false);
});
runCheck('02. Live requested without owner approval fails closed', () => {
  assert.strictEqual(validateRehearsalAuthGate({ ...fullAuth, U7B9_OWNER_APPROVED: 'false' }).authorized, false);
});
runCheck('03. Wrong phase identifier fails closed', () => {
  assert.strictEqual(validateRehearsalAuthGate({ ...fullAuth, U7B9_PHASE: 'PHASE18H-U7B8' }).authorized, false);
});
runCheck('04. Wrong environment fails closed', () => {
  assert.strictEqual(validateRehearsalAuthGate({ ...fullAuth, CRM_ENV_DESIGNATION: 'PRODUCTION' }).authorized, false);
});
runCheck('05. Wrong tab fails closed', () => {
  assert.strictEqual(validateRehearsalAuthGate({ ...fullAuth, U7B9_TARGET_TAB: 'APPLICATIONS' }).authorized, false);
});
runCheck('06. Max records > 1 fails closed', () => {
  assert.strictEqual(validateRehearsalAuthGate({ ...fullAuth, U7B9_MAX_RECORDS: '2' }).authorized, false);
});
runCheck('07. Missing approval ref fails closed', () => {
  assert.strictEqual(validateRehearsalAuthGate({ ...fullAuth, U7B9_APPROVAL_REF: '' }).authorized, false);
});
runCheck('08. All 7 gates satisfied returns LIVE_AUTHORIZED', () => {
  const r = validateRehearsalAuthGate(fullAuth);
  assert.strictEqual(r.mode, 'LIVE_AUTHORIZED');
  assert.strictEqual(r.authorized, true);
});
runCheck('09. Allowed operations restricted to GET_ROW_BY_ID, INSERT_IF_ABSENT, DELETE_ROW', () => {
  assert.deepStrictEqual(ALLOWED_OPERATIONS, ['GET_ROW_BY_ID', 'INSERT_IF_ABSENT', 'DELETE_ROW']);
});

console.log(`SUMMARY: ${passed}/${passed + failed} PASSED`);
if (failed > 0) process.exit(1);
