const assert = require('assert');

console.log('================================================================================');
console.log('SIMULATED GATEWAY TEST — NOT REAL GOOGLE SHEETS PERSISTENCE');
console.log('PHASE 18H-U4: GOOGLE APPS SCRIPT GATEWAY CONTRACT & FAILURE HARNESS');
console.log('================================================================================');

let passed = 0;
let failed = 0;

function runCheck(name, fn) {
  try {
    fn();
    console.log(`[PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`[FAIL] ${name}: ${err.message}`);
    failed++;
  }
}

// Simulated Gateway Contract Validator
function simulateGatewayWrite({ gatewayUrl, liveWritesAuthorized, payload, simulatedStatus, simulatedBody }) {
  if (!liveWritesAuthorized) {
    return { mode: 'LOCAL_DEMONSTRATION_ONLY', durable: false, ok: true, warning: 'Non-durable in-memory overlay' };
  }
  if (!gatewayUrl) {
    return { mode: 'AUTHORIZED_GATEWAY', durable: false, ok: false, error: 'GATEWAY_URL_MISSING' };
  }
  if (!payload || !payload.tab || !payload.record) {
    return { mode: 'AUTHORIZED_GATEWAY', durable: false, ok: false, error: 'INVALID_GATEWAY_PAYLOAD' };
  }
  if (simulatedStatus === 'TIMEOUT') {
    return { mode: 'AUTHORIZED_GATEWAY', durable: false, ok: false, error: 'GATEWAY_TIMEOUT' };
  }
  if (simulatedStatus >= 400) {
    return { mode: 'AUTHORIZED_GATEWAY', durable: false, ok: false, error: `GATEWAY_HTTP_${simulatedStatus}` };
  }
  if (!simulatedBody || typeof simulatedBody !== 'object' || !simulatedBody.success) {
    return { mode: 'AUTHORIZED_GATEWAY', durable: false, ok: false, error: 'MALFORMED_GATEWAY_RESPONSE' };
  }
  return { mode: 'AUTHORIZED_GATEWAY', durable: true, ok: true, id: simulatedBody.id };
}

runCheck('01. Mode A (unauthorized) marks write as non-durable LOCAL_DEMONSTRATION_ONLY', () => {
  const res = simulateGatewayWrite({ liveWritesAuthorized: false, payload: { tab: 'LEADS', record: { id: 'L1' } } });
  assert.strictEqual(res.durable, false);
  assert.strictEqual(res.mode, 'LOCAL_DEMONSTRATION_ONLY');
});

runCheck('02. Mode B with missing Gateway URL fails closed (no silent memory fallback)', () => {
  const res = simulateGatewayWrite({ liveWritesAuthorized: true, gatewayUrl: '', payload: { tab: 'LEADS', record: { id: 'L1' } } });
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.durable, false);
  assert.strictEqual(res.error, 'GATEWAY_URL_MISSING');
});

runCheck('03. Mode B with invalid payload rejects before network call', () => {
  const res = simulateGatewayWrite({ liveWritesAuthorized: true, gatewayUrl: 'https://script.google.com/macros/s/test/exec', payload: {} });
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.error, 'INVALID_GATEWAY_PAYLOAD');
});

runCheck('04. Mode B Gateway timeout fails closed (no false success)', () => {
  const res = simulateGatewayWrite({ liveWritesAuthorized: true, gatewayUrl: 'https://script.google.com/macros/s/test/exec', payload: { tab: 'FOLLOWUPS', record: { id: 'T1' } }, simulatedStatus: 'TIMEOUT' });
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.durable, false);
  assert.strictEqual(res.error, 'GATEWAY_TIMEOUT');
});

runCheck('05. Mode B Gateway HTTP 500 fails closed (no silent memory fallback)', () => {
  const res = simulateGatewayWrite({ liveWritesAuthorized: true, gatewayUrl: 'https://script.google.com/macros/s/test/exec', payload: { tab: 'SYSTEM_CONFIG', record: { config_key: 'LENDER_CATALOG_1' } }, simulatedStatus: 500 });
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.error, 'GATEWAY_HTTP_500');
});

runCheck('06. Mode B Gateway malformed response fails closed', () => {
  const res = simulateGatewayWrite({ liveWritesAuthorized: true, gatewayUrl: 'https://script.google.com/macros/s/test/exec', payload: { tab: 'LEADS', record: { id: 'L1' } }, simulatedStatus: 200, simulatedBody: 'NOT_JSON' });
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.error, 'MALFORMED_GATEWAY_RESPONSE');
});

runCheck('07. Mode B valid Gateway response confirms durable=true', () => {
  const res = simulateGatewayWrite({ liveWritesAuthorized: true, gatewayUrl: 'https://script.google.com/macros/s/test/exec', payload: { tab: 'LEADS', record: { id: 'L1' } }, simulatedStatus: 200, simulatedBody: { success: true, id: 'L1' } });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.durable, true);
});

console.log(`SUMMARY: ${passed}/${passed + failed} PASSED`);
if (failed > 0) process.exit(1);
