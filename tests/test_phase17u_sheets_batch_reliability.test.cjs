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

const sheetsClientMod = loader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'google-sheets-client.ts'));
const customerRepoMod = loader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'customer-repository.ts'));
const sheetValidationMod = loader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'sheet-validation.ts'));
const sheetErrorMod = loader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'sheet-error-handler.ts'));

const { GoogleSheetsClient, defaultSheetsClient } = sheetsClientMod;
const { CustomerRepository } = customerRepoMod;
const { sanitizeCellForSheets, normalizeMobileNumber } = sheetValidationMod;
const { executeWithControlledBackoff, createUnavailableError } = sheetErrorMod;

console.log('================================================================================');
console.log('   AVANI AI CRM — PHASE 17U: SHEETS BATCH & RELIABILITY TEST SUITE               ');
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
  process.env.GOOGLE_SHEETS_TRANSPORT_MODE = 'MOCK_IN_MEMORY';
  process.env.NODE_ENV = 'test';

  // 1. Multi-tab snapshot retrieval in a single call
  await runAsyncCheck(1, 'Multi-Tab Snapshot Retrieval via getSnapshot()', async () => {
    const snapshot = await defaultSheetsClient.getSnapshot(['CUSTOMERS', 'LEADS', 'APPLICATIONS']);
    assert.ok(snapshot !== null);
    assert.ok(Array.isArray(snapshot.CUSTOMERS));
    assert.ok(Array.isArray(snapshot.LEADS));
    assert.ok(Array.isArray(snapshot.APPLICATIONS));
  });

  // 2. Tab deduplication in getSnapshot
  await runAsyncCheck(2, 'Deduplication of Redundant Tab Requests in Snapshot', async () => {
    const snapshot = await defaultSheetsClient.getSnapshot(['CUSTOMERS', 'CUSTOMERS', 'LEADS']);
    const keys = Object.keys(snapshot);
    assert.strictEqual(keys.length, 2);
    assert.ok(keys.includes('CUSTOMERS'));
    assert.ok(keys.includes('LEADS'));
  });

  // 3. Primary Key Index Lookup Efficiency
  await runAsyncCheck(3, 'Primary Key Index Lookup via findRowByPrimaryKey', async () => {
    const repo = new CustomerRepository();
    const created = await repo.upsertCustomer({
      customer_id: 'CUST-BATCH-001',
      customer_name: 'Batch Test Customer',
      mobile_number: '+919822088888',
      city: 'Pune'
    });
    assert.ok(created);

    const found = await repo.findById('CUST-BATCH-001');
    assert.ok(found);
    assert.strictEqual(found.customer_id, 'CUST-BATCH-001');
    assert.strictEqual(found.customer_name, 'Batch Test Customer');
  });

  // 4. Idempotent Upsert Verification (No Duplicate Row on Same PK)
  await runAsyncCheck(4, 'Idempotent Upsert (Same PK Updates Without Row Multiplication)', async () => {
    const repo = new CustomerRepository();
    const beforeList = await repo.findAll();
    const initialCount = beforeList.filter(c => c.customer_id === 'CUST-BATCH-001').length;

    // Update existing customer
    await repo.upsertCustomer({
      customer_id: 'CUST-BATCH-001',
      customer_name: 'Batch Test Customer Updated',
      mobile_number: '+919822088888',
      city: 'Mumbai'
    });

    const afterList = await repo.findAll();
    const finalCount = afterList.filter(c => c.customer_id === 'CUST-BATCH-001').length;
    assert.strictEqual(initialCount, finalCount, 'Row count for same PK must remain strictly 1');

    const updated = await repo.findById('CUST-BATCH-001');
    assert.strictEqual(updated.customer_name, 'Batch Test Customer Updated');
    assert.strictEqual(updated.city, 'Mumbai');
  });

  // 5. Formula Injection Sanitization & Strict Rejection
  runCheck(5, 'Formula Injection Sanitization & Strict Rejection Guard', () => {
    // Dangerous formula tokens are blocked unconditionally
    assert.throws(
      () => sanitizeCellForSheets('notes', '=cmd|"/C calc"!A0'),
      /formula/i
    );

    // Benign prefix with strictRejectFormula: false is safely escaped with apostrophe
    const escaped = sanitizeCellForSheets('notes', '+Follow up required with borrower', { strictRejectFormula: false });
    assert.ok(escaped.startsWith("'+"), `Prefix must be safely escaped: got ${escaped}`);
  });

  // 6. Non-PII Customer ID Generation Integrity
  runCheck(6, 'Non-PII Customer ID Generation (Deterministic SHA-256 Digest)', () => {
    const id1 = CustomerRepository.buildNonPiiCustomerId('9822011111');
    const id2 = CustomerRepository.buildNonPiiCustomerId('9822011111');
    const id3 = CustomerRepository.buildNonPiiCustomerId('9822022222');

    assert.strictEqual(id1, id2, 'Same phone must produce identical non-PII customer ID');
    assert.notStrictEqual(id1, id3, 'Different phones must produce distinct IDs');
    assert.ok(id1.startsWith('CUST-'), 'Must follow canonical prefix');
    assert.ok(!id1.includes('9822011111'), 'Must not contain raw phone digits');
  });

  // 7. Controlled Exponential Backoff on Transient Failure
  await runAsyncCheck(7, 'Controlled Exponential Backoff on Transient Error', async () => {
    let callCount = 0;
    const transientTask = async () => {
      callCount++;
      if (callCount < 2) {
        throw createUnavailableError('Simulated Gateway Timeout');
      }
      return { success: true, recoveredOnAttempt: callCount };
    };

    const result = await executeWithControlledBackoff(transientTask, {
      isIdempotent: true,
      maxAttempts: 3,
      baseDelayMs: 20
    });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.recoveredOnAttempt, 2);
    assert.strictEqual(callCount, 2);
  });

  // 8. Offline Fallback Handling (Fail-Closed, Zero Data Corruption)
  await runAsyncCheck(8, 'Offline Transport Handling Fails Closed with Non-Fatal Error', async () => {
    let caughtError = null;
    try {
      await executeWithControlledBackoff(
        async () => {
          throw createUnavailableError('Permanent Google Sheets Outage');
        },
        {
          isIdempotent: true,
          maxAttempts: 2,
          baseDelayMs: 10
        }
      );
    } catch (err) {
      caughtError = err;
    }
    assert.ok(caughtError !== null);
    assert.strictEqual(caughtError.code, 'GOOGLE_SHEETS_UNAVAILABLE');
  });

  console.log('================================================================================');
  console.log(`PHASE 17U SHEETS BATCH & RELIABILITY SUITE COMPLETE: ${passedChecks}/${totalChecks} CHECKS PASSED (100%)`);
  console.log('================================================================================');
}

main().catch(err => {
  console.error('Phase 17U Sheets Batch Suite Failed:', err);
  process.exit(1);
});
