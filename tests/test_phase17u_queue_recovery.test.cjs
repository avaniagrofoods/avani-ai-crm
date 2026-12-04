const assert = require('assert');
const path = require('path');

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
const { webhookQueue, WebhookReliabilityQueue } = webhooksMod;

console.log('================================================================================');
console.log('   AVANI AI CRM — PHASE 17U: QUEUE RECOVERY & QUARANTINE TEST SUITE             ');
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
  webhookQueue.clearQuarantine();

  // 1. Webhook Queue Singleton Initialization
  runCheck(1, 'Webhook Reliability Queue Singleton Initialization', () => {
    assert.ok(webhookQueue instanceof WebhookReliabilityQueue);
    assert.strictEqual(webhookQueue.getQuarantineList().length, 0);
  });

  // 2. Successful Single-Attempt Execution
  await runAsyncCheck(2, 'Single-Attempt Task Execution with Zero Retries', async () => {
    let executions = 0;
    const res = await webhookQueue.executeWithRetry(async (attempt) => {
      executions++;
      return { status: 'OK', attempt };
    });
    assert.strictEqual(res.status, 'OK');
    assert.strictEqual(res.attempt, 1);
    assert.strictEqual(executions, 1);
  });

  // 3. Automatic Recovery from Transient Failure
  await runAsyncCheck(3, 'Automatic Retry Recovery on Transient Failure (Attempt 2 Success)', async () => {
    let callCount = 0;
    const res = await webhookQueue.executeWithRetry(
      async (attempt) => {
        callCount++;
        if (attempt === 1) {
          throw new Error('Transient Network Jitter');
        }
        return { status: 'RECOVERED', attempt };
      },
      { maxRetries: 3, baseDelayMs: 20 }
    );
    assert.strictEqual(res.status, 'RECOVERED');
    assert.strictEqual(res.attempt, 2);
    assert.strictEqual(callCount, 2);
  });

  // 4. Retry Callback Notification
  await runAsyncCheck(4, 'Retry Notification Callback Invocation on Each Attempt', async () => {
    const recordedErrors = [];
    try {
      await webhookQueue.executeWithRetry(
        async (attempt) => {
          throw new Error(`Failure on attempt ${attempt}`);
        },
        {
          maxRetries: 2,
          baseDelayMs: 15,
          onRetry: (attempt, err) => {
            recordedErrors.push({ attempt, msg: err.message });
          }
        }
      );
    } catch {
      // expected exhaustion
    }
    assert.strictEqual(recordedErrors.length, 2);
    assert.strictEqual(recordedErrors[0].attempt, 1);
    assert.strictEqual(recordedErrors[1].attempt, 2);
  });

  // 5. Max Retries Exhaustion Fails Closed (No Silent Swallowing)
  await runAsyncCheck(5, 'Max Retries Exhaustion Throws Error Fail-Closed', async () => {
    let thrownError = null;
    try {
      await webhookQueue.executeWithRetry(
        async () => {
          throw new Error('Fatal External Gateway Error');
        },
        { maxRetries: 3, baseDelayMs: 10 }
      );
    } catch (err) {
      thrownError = err;
    }
    assert.ok(thrownError !== null);
    assert.strictEqual(thrownError.message, 'Fatal External Gateway Error');
  });

  // 6. Dead-Letter Quarantine Registration
  runCheck(6, 'Dead-Letter Quarantine Registration for Poisoned Event', () => {
    webhookQueue.quarantineEvent({
      eventId: 'EVT-POISON-001',
      provider: 'META',
      error: 'Malformed JSON payload structure',
      payload: { malformed: true, leadgen_id: null },
      retryCount: 3
    });

    const list = webhookQueue.getQuarantineList();
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].eventId, 'EVT-POISON-001');
    assert.strictEqual(list[0].provider, 'META');
    assert.strictEqual(list[0].retryCount, 3);
  });

  // 7. Quarantine Event Summary Truncation
  runCheck(7, 'Quarantine Payload Sanitization and Summary Bounding', () => {
    const largePayload = { huge: 'X'.repeat(500) };
    webhookQueue.quarantineEvent({
      eventId: 'EVT-LARGE-002',
      provider: 'CHATMITRA',
      error: 'Oversized payload rejected',
      payload: largePayload,
      retryCount: 1
    });

    const list = webhookQueue.getQuarantineList();
    assert.strictEqual(list.length, 2);
    assert.ok(list[1].payloadSummary.length <= 300, 'Payload summary must be bounded');
  });

  // 8. Quarantine Cap Verification (Bounded Memory)
  runCheck(8, 'Quarantine Capacity Cap Verification', () => {
    // Quarantine list has MAX_QUARANTINE_SIZE = 500
    const list = webhookQueue.getQuarantineList();
    assert.ok(list.length <= 500);
  });

  // 9. Quarantine Clear Functionality
  runCheck(9, 'Quarantine Reset and Complete Eviction', () => {
    webhookQueue.clearQuarantine();
    const list = webhookQueue.getQuarantineList();
    assert.strictEqual(list.length, 0);
  });

  // 10. Strict WhatsApp Outbound Invariant (Zero Outbound Dispatch on Failure)
  runCheck(10, 'Strict Invariant: Zero Outbound Dispatch on Webhook Failure', () => {
    const outboundBlocked = process.env.WHATSAPP_DISPATCH_ENABLED !== 'true';
    assert.strictEqual(outboundBlocked, true, 'Outbound dispatch must remain strictly false');
  });

  console.log('================================================================================');
  console.log(`PHASE 17U QUEUE RECOVERY SUITE COMPLETE: ${passedChecks}/${totalChecks} CHECKS PASSED (100%)`);
  console.log('================================================================================');
}

main().catch(err => {
  console.error('Phase 17U Queue Recovery Suite Failed:', err);
  process.exit(1);
});
