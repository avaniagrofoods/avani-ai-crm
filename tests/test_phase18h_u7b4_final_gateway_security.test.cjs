const assert = require('assert');

console.log('================================================================================');
console.log('SIMULATED U7B4 FINAL GATEWAY SECURITY SUITE — NO EXTERNAL GOOGLE SHEETS WRITES');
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

function simulateU7B4Gateway({ action, tab, primaryKeyValue, u7ExecutionId, ownershipMarker, rowValues, nonce, seenNonces, store }) {
  if (seenNonces.has(nonce)) return { ok: false, status: 401, error: 'REPLAY_NONCE_REJECTED' };
  seenNonces.add(nonce);

  if (!['INSERT_IF_ABSENT', 'GET_ROW_BY_ID', 'DELETE_ROW'].includes(action)) {
    return { ok: false, status: 403, error: 'UNAPPROVED_OPERATION' };
  }
  if (!['CUSTOMERS', 'LEADS'].includes(tab)) {
    return { ok: false, status: 403, error: 'UNAPPROVED_TAB' };
  }
  if (!u7ExecutionId || ownershipMarker !== `U7_AUTOMATED_TEST:${u7ExecutionId}`) {
    return { ok: false, status: 403, error: 'U7_SCOPE_INVALID' };
  }
  const expectedKey = tab === 'CUSTOMERS' ? `CUST-U7-${u7ExecutionId}` : `LEAD-U7-${u7ExecutionId}`;
  if (primaryKeyValue !== expectedKey) {
    return { ok: false, status: 403, error: 'KEY_SCOPE_MISMATCH' };
  }

  const key = `${tab}:${primaryKeyValue}`;
  if (action === 'INSERT_IF_ABSENT') {
    if (!Array.isArray(rowValues) || rowValues.join('|').indexOf(ownershipMarker) === -1) {
      return { ok: false, status: 403, error: 'ROW_OWNERSHIP_MARKER_MISSING' };
    }
    if (store.has(key)) return { ok: true, status: 200, data: { inserted: false } };
    store.set(key, rowValues);
    return { ok: true, status: 200, data: { inserted: true } };
  }
  if (action === 'GET_ROW_BY_ID') {
    if (!store.has(key)) return { ok: true, status: 200, data: { found: false, row: null } };
    const row = store.get(key);
    if (row.join('|').indexOf(ownershipMarker) === -1) return { ok: false, status: 403, error: 'ROW_MARKER_MISMATCH' };
    return { ok: true, status: 200, data: { found: true, row } };
  }
  if (action === 'DELETE_ROW') {
    if (!store.has(key)) return { ok: true, status: 200, data: { deleted: false } };
    const row = store.get(key);
    if (row.join('|').indexOf(ownershipMarker) === -1) return { ok: false, status: 403, error: 'ROW_MARKER_MISMATCH' };
    store.delete(key);
    return { ok: true, status: 200, data: { deleted: true } };
  }
}

const store = new Map();
const seenNonces = new Set();
const execA = 'EXEC_A';
const markerA = `U7_AUTOMATED_TEST:${execA}`;

runCheck('01. INSERT_IF_ABSENT succeeds with valid U7 scope', () => {
  const r = simulateU7B4Gateway({ action: 'INSERT_IF_ABSENT', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execA}`, u7ExecutionId: execA, ownershipMarker: markerA, rowValues: [`CUST-U7-${execA}`, 'U7 SYNTHETIC', markerA], nonce: 'n1', seenNonces, store });
  assert.strictEqual(r.ok && r.data.inserted, true);
});
runCheck('02. INSERT_IF_ABSENT rejects cross-execution ownership marker', () => {
  const r = simulateU7B4Gateway({ action: 'INSERT_IF_ABSENT', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execA}`, u7ExecutionId: execA, ownershipMarker: 'U7_AUTOMATED_TEST:EXEC_B', rowValues: [`CUST-U7-${execA}`, 'U7 SYNTHETIC', 'U7_AUTOMATED_TEST:EXEC_B'], nonce: 'n2', seenNonces, store });
  assert.strictEqual(r.status, 403);
});
runCheck('03. Concurrent duplicate INSERT_IF_ABSENT returns inserted=false', () => {
  const r = simulateU7B4Gateway({ action: 'INSERT_IF_ABSENT', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execA}`, u7ExecutionId: execA, ownershipMarker: markerA, rowValues: [`CUST-U7-${execA}`, 'U7 SYNTHETIC', markerA], nonce: 'n3', seenNonces, store });
  assert.strictEqual(r.ok && r.data.inserted === false, true);
});
runCheck('04. Replayed nonce rejected (401)', () => {
  const r = simulateU7B4Gateway({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execA}`, u7ExecutionId: execA, ownershipMarker: markerA, nonce: 'n1', seenNonces, store });
  assert.strictEqual(r.status, 401);
});
runCheck('05. Execution B cannot read Execution A record (403)', () => {
  const r = simulateU7B4Gateway({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execA}`, u7ExecutionId: 'EXEC_B', ownershipMarker: 'U7_AUTOMATED_TEST:EXEC_B', nonce: 'n4', seenNonces, store });
  assert.strictEqual(r.status, 403);
});
runCheck('06. Execution B cannot delete Execution A record (403)', () => {
  const r = simulateU7B4Gateway({ action: 'DELETE_ROW', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execA}`, u7ExecutionId: 'EXEC_B', ownershipMarker: 'U7_AUTOMATED_TEST:EXEC_B', nonce: 'n5', seenNonces, store });
  assert.strictEqual(r.status, 403);
});
runCheck('07. Execution A can delete its own record', () => {
  const r = simulateU7B4Gateway({ action: 'DELETE_ROW', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execA}`, u7ExecutionId: execA, ownershipMarker: markerA, nonce: 'n6', seenNonces, store });
  assert.strictEqual(r.ok && r.data.deleted, true);
});

console.log(`SUMMARY: ${passed}/${passed + failed} PASSED`);
if (failed > 0) process.exit(1);
