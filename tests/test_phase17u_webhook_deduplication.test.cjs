const assert = require('assert');
const path = require('path');
const crypto = require('crypto');

function createTsLoader() {
  const ts = require('typescript');
  const fs = require('fs');

  function resolveTs(modulePath) {
    if (fs.existsSync(modulePath)) return modulePath;
    if (fs.existsSync(modulePath + '.ts')) return modulePath + '.ts';
    if (fs.existsSync(modulePath + '.tsx')) return modulePath + '.tsx';
    return modulePath;
  }

  function load(filePath) {
    const resolved = resolveTs(filePath);
    const content = fs.readFileSync(resolved, 'utf8');
    const compiled = ts.transpileModule(content, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true
      }
    });

    const mod = { exports: {} };
    const dirname = path.dirname(resolved);
    const customRequire = (id) => {
      if (id.startsWith('@/')) {
        const target = path.join(__dirname, '..', 'src', id.slice(2));
        return load(target);
      }
      if (id.startsWith('./') || id.startsWith('../')) {
        const target = path.resolve(dirname, id);
        return load(target);
      }
      return require(id);
    };

    const fn = new Function('require', 'module', 'exports', '__dirname', '__filename', compiled.outputText);
    fn(customRequire, mod, mod.exports, dirname, resolved);
    return mod.exports;
  }

  return { load };
}

const loader = createTsLoader();
const CRM_ROOT = path.resolve(__dirname, '..');
const webhooksMod = loader.load(path.join(CRM_ROOT, 'src', 'lib', 'webhooks.ts'));
const { verifyIncomingWebhookSignature, WebhookDeduplicationRegistry } = webhooksMod;

console.log('================================================================================');
console.log('   AVANI AI CRM — PHASE 17U: WEBHOOK DEDUPLICATION & SECURITY TEST SUITE       ');
console.log('================================================================================');

let passedChecks = 0;
let totalChecks = 0;

function runCheck(num, desc, fn) {
  totalChecks++;
  try {
    fn();
    passedChecks++;
    console.log(`[PASS] Check ${String(num).padStart(2, '0')}: ${desc}`);
  } catch (err) {
    console.error(`[FAIL] Check ${String(num).padStart(2, '0')}: ${desc}`);
    console.error(`       Error: ${err.message}`);
    throw err;
  }
}

async function main() {
  const TEST_SECRET = 'meta_test_secret_for_hardening_audit_2026';
  const RAW_PAYLOAD = JSON.stringify({
    object: 'page',
    entry: [{ id: 'ENTRY-01', time: 1795745000, changes: [{ field: 'leadgen', value: { leadgen_id: 'LEAD-101' } }] }]
  });

  const validHmac = crypto.createHmac('sha256', TEST_SECRET).update(RAW_PAYLOAD, 'utf8').digest('hex');

  // 1. Valid HMAC Signature Verification
  runCheck(1, 'HMAC-SHA256 Signature Verification for Valid Meta Webhook', () => {
    const res = verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: RAW_PAYLOAD,
      signatureHeader: `sha256=${validHmac}`,
      secret: TEST_SECRET
    });
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.status, 200);
  });

  // 2. Invalid Signature Rejection (Fail-Closed)
  runCheck(2, 'Invalid Signature Rejection (HTTP 401 Fail-Closed)', () => {
    const res = verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: RAW_PAYLOAD,
      signatureHeader: 'sha256=0000000000000000000000000000000000000000000000000000000000000000',
      secret: TEST_SECRET
    });
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.errorCode, 'INVALID_META_SIGNATURE');
  });

  // 3. Missing Signature Rejection (Fail-Closed)
  runCheck(3, 'Missing Signature Header Rejection (HTTP 401 Fail-Closed)', () => {
    const res = verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: RAW_PAYLOAD,
      signatureHeader: '',
      secret: TEST_SECRET
    });
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.errorCode, 'MISSING_WEBHOOK_SIGNATURE');
  });

  // 4. Missing Secret Rejection (Fail-Closed)
  runCheck(4, 'Unconfigured Secret Rejection (HTTP 401 Fail-Closed)', () => {
    const res = verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: RAW_PAYLOAD,
      signatureHeader: `sha256=${validHmac}`,
      secret: ''
    });
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.errorCode, 'WEBHOOK_SECRET_UNCONFIGURED');
  });

  // 5. Replay Attack Prevention (Timestamp Skew Check)
  runCheck(5, 'Replay Attack Prevention via Timestamp Skew Window (> 300s)', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const expiredSec = nowSec - 500; // 500s in past (> 300s limit)

    const res = verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: RAW_PAYLOAD,
      signatureHeader: `sha256=${validHmac}`,
      secret: TEST_SECRET,
      timestampSec: expiredSec,
      maxSkewSeconds: 300
    });
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.errorCode, 'WEBHOOK_TIMESTAMP_EXPIRED');
  });

  // 6. First-time Webhook Event Registration
  const registry = new WebhookDeduplicationRegistry();
  runCheck(6, 'First-Time Webhook Event Registration (duplicate=false)', () => {
    const check1 = registry.isDuplicateOrRecord('EVT-1001');
    assert.strictEqual(check1.duplicate, false);
    assert.strictEqual(check1.eventId, 'EVT-1001');
  });

  // 7. Duplicate Webhook Event Rejection
  runCheck(7, 'Duplicate Webhook Event Detection (duplicate=true)', () => {
    const check2 = registry.isDuplicateOrRecord('EVT-1001');
    assert.strictEqual(check2.duplicate, true);
    assert.strictEqual(check2.eventId, 'EVT-1001');
    assert.strictEqual(registry.getStats().duplicateCount, 1);
  });

  // 8. Distinct Events Handled Independently
  runCheck(8, 'Distinct Event Identifiers Recorded Separately', () => {
    const check3 = registry.isDuplicateOrRecord('EVT-1002');
    const check4 = registry.isDuplicateOrRecord('EVT-1003');
    assert.strictEqual(check3.duplicate, false);
    assert.strictEqual(check4.duplicate, false);
    assert.strictEqual(registry.getStats().totalTracked, 3);
  });

  // 9. Status Progression Recording
  runCheck(9, 'Webhook Event Processing Status Progression', () => {
    registry.markStatus('EVT-1001', 'PROCESSED');
    // Verify registry maintains tracking and accepts status
    const stats = registry.getStats();
    assert.strictEqual(stats.totalTracked, 3);
  });

  // 10. Registry Reset and State Cleanliness
  runCheck(10, 'Registry Reset and Complete Cleanliness', () => {
    registry.clear();
    const stats = registry.getStats();
    assert.strictEqual(stats.totalTracked, 0);
    assert.strictEqual(stats.duplicateCount, 0);

    // After reset, previous event can be registered fresh
    const fresh = registry.isDuplicateOrRecord('EVT-1001');
    assert.strictEqual(fresh.duplicate, false);
  });

  console.log('================================================================================');
  console.log(`PHASE 17U WEBHOOK DEDUPLICATION SUITE COMPLETE: ${passedChecks}/${totalChecks} CHECKS PASSED (100%)`);
  console.log('================================================================================');
}

main().catch(err => {
  console.error('Phase 17U Webhook Deduplication Suite Failed:', err);
  process.exit(1);
});
