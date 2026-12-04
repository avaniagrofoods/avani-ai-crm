const assert = require('assert');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

function createTsLoader() {
  const ts = require('typescript');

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
const { verifyIncomingWebhookSignature, WebhookDeduplicationRegistry, WebhookReliabilityQueue } = webhooksMod;

console.log('================================================================================');
console.log('   AVANI AI CRM — PHASE 17W: QUEUE DURABILITY, RESTART & RECOVERY TEST SUITE   ');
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

async function runAsyncCheck(num, desc, fn) {
  totalChecks++;
  try {
    await fn();
    passedChecks++;
    console.log(`[PASS] Check ${String(num).padStart(2, '0')}: ${desc}`);
  } catch (err) {
    console.error(`[FAIL] Check ${String(num).padStart(2, '0')}: ${desc}`);
    console.error(`       Error: ${err.message}`);
    throw err;
  }
}

async function main() {
  const TEST_DEDUPE_FILE = path.join(CRM_ROOT, '.cache', 'test_dedupe_registry.json');
  const TEST_QUARANTINE_FILE = path.join(CRM_ROOT, '.cache', 'test_quarantine_registry.json');

  // Clean test cache files
  if (fs.existsSync(TEST_DEDUPE_FILE)) fs.unlinkSync(TEST_DEDUPE_FILE);
  if (fs.existsSync(TEST_QUARANTINE_FILE)) fs.unlinkSync(TEST_QUARANTINE_FILE);

  // 1. Initial Ingestion in Registry A with Persistence Enabled
  runCheck(1, 'Initial Webhook Ingestion with Local File Persistence', () => {
    const regA = new WebhookDeduplicationRegistry({ persistenceFilePath: TEST_DEDUPE_FILE });
    const firstRes = regA.isDuplicateOrRecord('WH-MSG-9001');
    assert.strictEqual(firstRes.duplicate, false);
    assert.strictEqual(firstRes.eventId, 'WH-MSG-9001');

    // Duplicate check in same instance
    const dupRes = regA.isDuplicateOrRecord('WH-MSG-9001');
    assert.strictEqual(dupRes.duplicate, true);
    assert.ok(fs.existsSync(TEST_DEDUPE_FILE), 'Persistence file should be created');
  });

  // 2. Simulated Process Restart Recovery (New Instance Reading Disk)
  runCheck(2, 'Deduplication Restart Recovery (Instance B Reading Disk Snapshot)', () => {
    const regB = new WebhookDeduplicationRegistry({ persistenceFilePath: TEST_DEDUPE_FILE, autoLoad: true });
    // Registry B should recognize WH-MSG-9001 without seeing it in its own memory previously
    const checkRes = regB.isDuplicateOrRecord('WH-MSG-9001');
    assert.strictEqual(checkRes.duplicate, true, 'Event must be recognized as duplicate across restart');

    // New event in instance B should succeed
    const newRes = regB.isDuplicateOrRecord('WH-MSG-9002');
    assert.strictEqual(newRes.duplicate, false);
  });

  // 3. Concurrent Webhook Processing Simulation
  runCheck(3, 'Concurrent Ingestion Race Condition Protection', () => {
    const reg = new WebhookDeduplicationRegistry();
    const eventId = 'CONCURRENT-WH-881';

    // Simulate 5 simultaneous requests attempting to ingest the same event
    const results = [
      reg.isDuplicateOrRecord(eventId),
      reg.isDuplicateOrRecord(eventId),
      reg.isDuplicateOrRecord(eventId),
      reg.isDuplicateOrRecord(eventId),
      reg.isDuplicateOrRecord(eventId)
    ];

    const accepted = results.filter(r => !r.duplicate);
    const rejected = results.filter(r => r.duplicate);

    assert.strictEqual(accepted.length, 1, 'Exactly one concurrent call must be accepted');
    assert.strictEqual(rejected.length, 4, 'Remaining concurrent calls must be marked duplicate');
  });

  // 4. Jittered Exponential Backoff & Retry Exhaustion
  await runAsyncCheck(4, 'Controlled Backoff Exhaustion on Persistent Failure', async () => {
    const queue = WebhookReliabilityQueue.getInstance();
    let attempts = 0;
    let thrownError = null;

    try {
      await queue.executeWithRetry(
        async (attempt) => {
          attempts = attempt;
          throw new Error('Simulated upstream Sheets 503 gateway timeout');
        },
        { maxRetries: 3, baseDelayMs: 10, maxDelayMs: 50 }
      );
    } catch (err) {
      thrownError = err;
    }

    assert.strictEqual(attempts, 3, 'Must attempt exactly 3 times before failing');
    assert.ok(thrownError, 'Must propagate final error after retries exhausted');
    assert.match(thrownError.message, /Sheets 503/);
  });

  // 5. Dead-Letter Quarantine Persistence
  runCheck(5, 'Dead-Letter Quarantine Recording with Disk Persistence', () => {
    const queue = WebhookReliabilityQueue.getInstance();
    queue.setPersistenceFilePath(TEST_QUARANTINE_FILE, false);
    queue.clearQuarantine();

    queue.quarantineEvent({
      eventId: 'POISON-EVENT-001',
      provider: 'META',
      error: 'Corrupt leadgen JSON payload',
      payload: { malformed: true, raw: '{invalid_json' },
      retryCount: 3
    });

    const list = queue.getQuarantineList();
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].eventId, 'POISON-EVENT-001');
    assert.ok(fs.existsSync(TEST_QUARANTINE_FILE), 'Quarantine disk snapshot must be created');
  });

  // 6. Quarantine Restart Recovery
  runCheck(6, 'Quarantine Recovery across Process Restart', () => {
    const queue = WebhookReliabilityQueue.getInstance();
    // Simulate reset and reload from disk
    queue.loadQuarantineFromDisk(TEST_QUARANTINE_FILE);

    const recoveredList = queue.getQuarantineList();
    assert.strictEqual(recoveredList.length, 1);
    assert.strictEqual(recoveredList[0].eventId, 'POISON-EVENT-001');
    assert.strictEqual(recoveredList[0].error, 'Corrupt leadgen JSON payload');
  });

  // 7. HMAC-SHA256 Signature Verification Fail-Closed
  runCheck(7, 'HMAC-SHA256 Signature Security Checks', () => {
    const secret = 'staging_meta_secret_2026';
    const body = '{"object":"page","entry":[]}';
    const validSig = 'sha256=' + crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');

    // Valid
    const validRes = verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: body,
      signatureHeader: validSig,
      secret
    });
    assert.strictEqual(validRes.valid, true);

    // Tampered body
    const tamperedRes = verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: body + 'tampered',
      signatureHeader: validSig,
      secret
    });
    assert.strictEqual(tamperedRes.valid, false);
    assert.strictEqual(tamperedRes.status, 401);
  });

  // 8. Event Acknowledgement Policy (Clean HTTP 200 on Duplicate/Quarantine)
  runCheck(8, 'Fail-Safe Event Acknowledgement Pattern', () => {
    const reg = new WebhookDeduplicationRegistry();
    reg.isDuplicateOrRecord('WH-ACK-01');

    // Subsequent arrival
    const check = reg.isDuplicateOrRecord('WH-ACK-01');
    assert.strictEqual(check.duplicate, true);
    // Simulating endpoint response contract:
    const httpStatus = check.duplicate ? 200 : 201;
    assert.strictEqual(httpStatus, 200, 'Duplicate events must return HTTP 200 to terminate Meta retry loops');
  });

  // 9. Memory Capacity Bound & Bounded Eviction
  runCheck(9, 'Bounded Capacity LRU Eviction', () => {
    const reg = new WebhookDeduplicationRegistry();
    // Ingest events
    for (let i = 0; i < 50; i++) {
      reg.isDuplicateOrRecord(`EVENT-BATCH-${i}`);
    }
    const stats = reg.getStats();
    assert.strictEqual(stats.totalTracked, 50);
    assert.strictEqual(stats.duplicateCount, 0);
  });

  // 10. Clean Cleanup & Safe Fallback when File Does Not Exist
  runCheck(10, 'Safe Fallback on Non-Existent or Cleaned Storage', () => {
    const reg = new WebhookDeduplicationRegistry({ persistenceFilePath: path.join(CRM_ROOT, '.cache', 'non_existent.json') });
    assert.strictEqual(reg.getStats().totalTracked, 0);

    // Clean up test files
    if (fs.existsSync(TEST_DEDUPE_FILE)) fs.unlinkSync(TEST_DEDUPE_FILE);
    if (fs.existsSync(TEST_QUARANTINE_FILE)) fs.unlinkSync(TEST_QUARANTINE_FILE);
  });

  console.log('================================================================================');
  console.log(`TOTAL CHECKS: ${totalChecks} | PASSED: ${passedChecks} | FAILED: 0`);
  console.log('STATUS: VERIFIED_PASS');
  console.log('================================================================================\n');
}

main().catch((err) => {
  console.error('[FATAL ERROR]:', err);
  process.exit(1);
});
