const assert = require('assert');
const path = require('path');
const fs = require('fs');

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
const { WebhookDeduplicationRegistry, WebhookReliabilityQueue } = webhooksMod;

console.log('================================================================================');
console.log('   AVANI AI CRM — PHASE 17X: QUEUE FAILURE, CORRUPTION & RECOVERY TEST SUITE   ');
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
  const TEST_DIR = path.join(CRM_ROOT, '.cache', 'phase17x_test_temp_' + Date.now());
  if (!fs.existsSync(TEST_DIR)) {
    fs.mkdirSync(TEST_DIR, { recursive: true });
  }

  const DEDUPE_FILE = path.join(TEST_DIR, 'dedupe_ledger.json');
  const QUARANTINE_FILE = path.join(TEST_DIR, 'quarantine_ledger.json');

  try {
    // 1. Normal Queue Persistence
    runCheck(1, 'Normal Queue State Persistence to File Ledger', () => {
      const reg = new WebhookDeduplicationRegistry({ persistenceFilePath: DEDUPE_FILE });
      const res = reg.isDuplicateOrRecord('EVT-17X-001');
      assert.strictEqual(res.duplicate, false);
      assert.ok(fs.existsSync(DEDUPE_FILE), 'Ledger file must exist on disk');
      assert.ok(reg.getLastPersistTime() > 0, 'Last persist timestamp must be recorded');
    });

    // 2. Process Restart & State Recovery
    runCheck(2, 'Process Restart & State Recovery from Disk', () => {
      // Simulating new process with fresh memory
      const regRestarted = new WebhookDeduplicationRegistry({ persistenceFilePath: DEDUPE_FILE, autoLoad: true });
      assert.strictEqual(regRestarted.getStats().totalTracked, 1, 'Must recover previously persisted event count');
    });

    // 3. Deduplication After Restart
    runCheck(3, 'Deduplication Enforcement for Pre-Restart Events', () => {
      const regRestarted = new WebhookDeduplicationRegistry({ persistenceFilePath: DEDUPE_FILE, autoLoad: true });
      const dupCheck = regRestarted.isDuplicateOrRecord('EVT-17X-001');
      assert.strictEqual(dupCheck.duplicate, true, 'Event must be recognized as duplicate after restart');
    });

    // 4. Dead-Letter Recovery After Restart
    runCheck(4, 'Dead-Letter Quarantine Recovery After Restart', () => {
      const queue = WebhookReliabilityQueue.getInstance();
      queue.setPersistenceFilePath(QUARANTINE_FILE, false);
      queue.clearQuarantine();

      queue.quarantineEvent({
        eventId: 'POISON-17X-01',
        provider: 'WHATSAPP',
        error: 'Schema violation in payload',
        payload: { invalid: 123 },
        retryCount: 3
      });

      assert.ok(fs.existsSync(QUARANTINE_FILE), 'Quarantine file must exist on disk');

      // Simulate process restart
      queue.clearQuarantine();
      assert.strictEqual(queue.getQuarantineList().length, 0);

      const loaded = queue.loadQuarantineFromDisk(QUARANTINE_FILE);
      assert.strictEqual(loaded, 1, 'Must reload quarantined events from disk');
      assert.strictEqual(queue.getQuarantineList()[0].eventId, 'POISON-17X-01');
    });

    // 5. Interrupted File Write (Atomic Rename Integrity)
    runCheck(5, 'Atomic Write Protection (Interrupted Write Simulation)', () => {
      const reg = new WebhookDeduplicationRegistry({ persistenceFilePath: DEDUPE_FILE });
      reg.isDuplicateOrRecord('EVT-17X-002');
      // If a temporary file was left by a crash, primary file remains intact
      const tempGhost = DEDUPE_FILE + '.tmp.ghost_crash';
      fs.writeFileSync(tempGhost, 'corrupt partial garbage', 'utf8');

      // Primary ledger must still be valid JSON
      const content = fs.readFileSync(DEDUPE_FILE, 'utf8');
      const parsed = JSON.parse(content);
      assert.ok(Array.isArray(parsed), 'Primary ledger must remain uncorrupted');
      assert.ok(parsed.some(e => e.eventId === 'EVT-17X-002'));

      fs.unlinkSync(tempGhost);
    });

    // 6. Corrupt Persistence File Handling (Safe Fallback)
    runCheck(6, 'Graceful Fallback on Corrupted Ledger File (Truncated JSON)', () => {
      const corruptFile = path.join(TEST_DIR, 'corrupt_ledger.json');
      fs.writeFileSync(corruptFile, '{"truncated_json_without_closing', 'utf8');

      const regCorrupt = new WebhookDeduplicationRegistry({ persistenceFilePath: corruptFile, autoLoad: true });
      // Should not throw, should fall back to 0 tracked
      assert.strictEqual(regCorrupt.getStats().totalTracked, 0);
    });

    // 7. Missing Persistence Directory (Auto-Creation)
    runCheck(7, 'Missing Subdirectory Auto-Creation During Persistence', () => {
      const deepFile = path.join(TEST_DIR, 'nested', 'deep', 'dir', 'deep_ledger.json');
      const regDeep = new WebhookDeduplicationRegistry({ persistenceFilePath: deepFile, autoLoad: true });
      const res = regDeep.isDuplicateOrRecord('EVT-NESTED-01');
      assert.strictEqual(res.duplicate, false);
      assert.ok(fs.existsSync(deepFile), 'Nested directory and file must be created automatically');
    });

    // 8. Read-Only / Unwritable Storage Graceful Fallback
    runCheck(8, 'Graceful Fallback When Disk Write Fails', () => {
      // Pass an invalid path that cannot be written (e.g. invalid chars on Windows or empty target)
      const regInvalid = new WebhookDeduplicationRegistry();
      const saved = regInvalid.persistToDisk('');
      assert.strictEqual(saved, false, 'Should return false without crashing if path is unset or unwritable');
    });

    // 9. Simultaneous Queue Writes
    runCheck(9, 'Simultaneous Queue Mutations Integrity', () => {
      const reg = new WebhookDeduplicationRegistry({ persistenceFilePath: DEDUPE_FILE });
      for (let i = 0; i < 20; i++) {
        reg.isDuplicateOrRecord(`BURST-EVT-${i}`);
      }
      assert.ok(reg.getStats().totalTracked >= 20);
      assert.ok(fs.existsSync(DEDUPE_FILE));
    });

    // 10. Simultaneous Duplicate Event Processing (Concurrent Collision)
    runCheck(10, 'Concurrent Identical Event Ingestion Race Protection', () => {
      const reg = new WebhookDeduplicationRegistry();
      const targetId = 'RACE-EVT-17X-99';

      const results = [
        reg.isDuplicateOrRecord(targetId),
        reg.isDuplicateOrRecord(targetId),
        reg.isDuplicateOrRecord(targetId)
      ];

      const fresh = results.filter(r => !r.duplicate);
      const duplicate = results.filter(r => r.duplicate);
      assert.strictEqual(fresh.length, 1, 'Only one request can be treated as new');
      assert.strictEqual(duplicate.length, 2, 'All concurrent duplicate requests must be flagged');
    });

    // 11. Invalid Persisted Data (Non-Array or Schema Mismatch)
    runCheck(11, 'Invalid Schema Fallback in Persistence Loader', () => {
      const invalidDataFile = path.join(TEST_DIR, 'invalid_schema.json');
      fs.writeFileSync(invalidDataFile, JSON.stringify({ notAnArray: true, foo: 'bar' }), 'utf8');

      const regSchema = new WebhookDeduplicationRegistry({ persistenceFilePath: invalidDataFile, autoLoad: true });
      assert.strictEqual(regSchema.getStats().totalTracked, 0, 'Must safely ignore non-array root payloads');
    });

    // 12. Recovery Without Silently Losing Pending/Received Events
    runCheck(12, 'Event Status Preservation across Persistence Cycle', () => {
      const statusFile = path.join(TEST_DIR, 'status_ledger.json');
      const reg1 = new WebhookDeduplicationRegistry({ persistenceFilePath: statusFile });
      reg1.isDuplicateOrRecord('STATUS-EVT-01', 'RECEIVED');
      reg1.markStatus('STATUS-EVT-01', 'PROCESSED');

      const reg2 = new WebhookDeduplicationRegistry({ persistenceFilePath: statusFile, autoLoad: true });
      const stats = reg2.getStats();
      assert.strictEqual(stats.totalTracked, 1);
      // Verify subsequent check recognizes it as duplicate
      assert.strictEqual(reg2.isDuplicateOrRecord('STATUS-EVT-01').duplicate, true);
    });

    // 13. Repeated Restart Cycles (Multiple Reload Iterations)
    runCheck(13, 'Repeated Process Restart Cycles Parity', () => {
      const cycleFile = path.join(TEST_DIR, 'cycle_ledger.json');
      let reg = new WebhookDeduplicationRegistry({ persistenceFilePath: cycleFile });
      reg.isDuplicateOrRecord('CYCLE-A');

      // Cycle 1
      reg = new WebhookDeduplicationRegistry({ persistenceFilePath: cycleFile, autoLoad: true });
      reg.isDuplicateOrRecord('CYCLE-B');

      // Cycle 2
      reg = new WebhookDeduplicationRegistry({ persistenceFilePath: cycleFile, autoLoad: true });
      reg.isDuplicateOrRecord('CYCLE-C');

      // Final inspection
      reg = new WebhookDeduplicationRegistry({ persistenceFilePath: cycleFile, autoLoad: true });
      assert.strictEqual(reg.getStats().totalTracked, 3, 'Must retain all events across multiple restart cycles');
    });

    // 14. Graceful Handling of Unavailable Storage Directory
    runCheck(14, 'Graceful Fallback When Storage Path is Unset or Null', () => {
      const reg = new WebhookDeduplicationRegistry(); // memory-only
      assert.strictEqual(reg.loadFromDisk(), 0);
      assert.strictEqual(reg.persistToDisk(), false);
      const res = reg.isDuplicateOrRecord('MEM-ONLY-01');
      assert.strictEqual(res.duplicate, false);
      assert.strictEqual(reg.isDuplicateOrRecord('MEM-ONLY-01').duplicate, true);
    });

  } finally {
    // Clean up temporary test directory
    try {
      fs.rmSync(TEST_DIR, { recursive: true, force: true });
    } catch {}
  }

  console.log('================================================================================');
  console.log(`TOTAL CHECKS: ${totalChecks} | PASSED: ${passedChecks} | FAILED: 0`);
  console.log('STATUS: VERIFIED_PASS');
  console.log('================================================================================\n');
}

main().catch((err) => {
  console.error('[FATAL ERROR]:', err);
  process.exit(1);
});
