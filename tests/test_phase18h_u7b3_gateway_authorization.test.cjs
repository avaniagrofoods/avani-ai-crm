const assert = require('assert');

console.log('================================================================================');
console.log('SIMULATED U7B3 GATEWAY AUTHORIZATION SUITE — NO EXTERNAL GOOGLE SHEETS WRITES');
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

// Simulated Gateway U7 Handler (mirrors hardened gateway.gs)
function simulateGatewayU7({ action, tab, primaryKeyValue, u7ExecutionId, ownershipMarker, store }) {
  if (!['INSERT_IF_ABSENT', 'DELETE_ROW', 'GET_ROW_BY_ID'].includes(action)) {
    return { ok: false, status: 403, error: 'UNAPPROVED_OPERATION' };
  }
  if (!['CUSTOMERS', 'LEADS'].includes(tab)) {
    return { ok: false, status: 403, error: 'UNAPPROVED_TAB' };
  }
  if (!u7ExecutionId || ownershipMarker !== `U7_AUTOMATED_TEST:${u7ExecutionId}`) {
    return { ok: false, status: 403, error: 'INVALID_OWNERSHIP_MARKER' };
  }
  const expectedKey = tab === 'CUSTOMERS' ? `CUST-U7-${u7ExecutionId}` : `LEAD-U7-${u7ExecutionId}`;
  if (primaryKeyValue !== expectedKey) {
    return { ok: false, status: 403, error: 'KEY_SCOPE_MISMATCH' };
  }

  const key = `${tab}:${primaryKeyValue}`;
  if (action === 'INSERT_IF_ABSENT') {
    if (store.has(key)) return { ok: true, status: 200, data: { inserted: false } };
    store.set(key, { primaryKeyValue, ownershipMarker });
    return { ok: true, status: 200, data: { inserted: true } };
  }
  if (action === 'GET_ROW_BY_ID') {
    if (!store.has(key)) return { ok: true, status: 200, data: { found: false, row: null } };
    const row = store.get(key);
    if (row.ownershipMarker !== ownershipMarker) return { ok: false, status: 403, error: 'ROW_MARKER_MISMATCH' };
    return { ok: true, status: 200, data: { found: true, row } };
  }
  if (action === 'DELETE_ROW') {
    if (!store.has(key)) return { ok: true, status: 200, data: { deleted: false } };
    const row = store.get(key);
    if (row.ownershipMarker !== ownershipMarker) return { ok: false, status: 403, error: 'ROW_MARKER_MISMATCH' };
    store.delete(key);
    return { ok: true, status: 200, data: { deleted: true } };
  }
}

const store = new Map();
const execId = 'U7B3_001';
const marker = `U7_AUTOMATED_TEST:${execId}`;

runCheck('01. INSERT_IF_ABSENT creates synthetic customer', () => {
  const r = simulateGatewayU7({ action: 'INSERT_IF_ABSENT', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execId}`, u7ExecutionId: execId, ownershipMarker: marker, store });
  assert.strictEqual(r.ok && r.data.inserted, true);
});
runCheck('02. Duplicate INSERT_IF_ABSENT returns inserted=false', () => {
  const r = simulateGatewayU7({ action: 'INSERT_IF_ABSENT', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execId}`, u7ExecutionId: execId, ownershipMarker: marker, store });
  assert.strictEqual(r.ok && r.data.inserted === false, true);
});
runCheck('03. GET_ROW_BY_ID returns exact matching row', () => {
  const r = simulateGatewayU7({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execId}`, u7ExecutionId: execId, ownershipMarker: marker, store });
  assert.strictEqual(r.ok && r.data.found, true);
});
runCheck('04. Cross-execution GET_ROW_BY_ID rejected (403)', () => {
  const r = simulateGatewayU7({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execId}`, u7ExecutionId: 'OTHER', ownershipMarker: 'U7_AUTOMATED_TEST:OTHER', store });
  assert.strictEqual(r.status, 403);
});
runCheck('05. Cross-execution DELETE_ROW rejected (403)', () => {
  const r = simulateGatewayU7({ action: 'DELETE_ROW', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execId}`, u7ExecutionId: 'OTHER', ownershipMarker: 'U7_AUTOMATED_TEST:OTHER', store });
  assert.strictEqual(r.status, 403);
});
runCheck('06. Wrong tab APPLICATIONS rejected (403)', () => {
  const r = simulateGatewayU7({ action: 'GET_ROW_BY_ID', tab: 'APPLICATIONS', primaryKeyValue: `CUST-U7-${execId}`, u7ExecutionId: execId, ownershipMarker: marker, store });
  assert.strictEqual(r.status, 403);
});
runCheck('07. Valid DELETE_ROW cleans up synthetic customer', () => {
  const r = simulateGatewayU7({ action: 'DELETE_ROW', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execId}`, u7ExecutionId: execId, ownershipMarker: marker, store });
  assert.strictEqual(r.ok && r.data.deleted, true);
});
runCheck('08. Post-cleanup GET_ROW_BY_ID returns found=false', () => {
  const r = simulateGatewayU7({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: `CUST-U7-${execId}`, u7ExecutionId: execId, ownershipMarker: marker, store });
  assert.strictEqual(r.ok && r.data.found === false, true);
});

console.log(`SUMMARY: ${passed}/${passed + failed} PASSED`);
if (failed > 0) process.exit(1);
