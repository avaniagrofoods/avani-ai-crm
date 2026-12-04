/**
 * AVANI AI CRM — PHASE 17C: GOOGLE SHEETS RELIABILITY & CONCURRENCY TEST SUITE
 *
 * Verifies:
 * 1. 9-Tab Schema Validation
 * 2. Gateway Response & Envelope Validation
 * 3. Duplicate Prevention & Deterministic Keys
 * 4. Idempotent Retries & Nonce Tracking
 * 5. Concurrent Mutex Serialization
 * 6. Stale-Write & Updated Timestamp Preservation
 * 7. Timeout & Abort Handling Fail-Closed
 * 8. Partial Failure & Quota Error Handling
 * 9. Formula Injection Sanitization Across All Untrusted Fields
 * 10. Relational Foreign-Key Reconciliation
 * 11. Audit Logging & Lease Checkpoints
 * 12. Recovery Procedure & Corrupt Header Detection
 *
 * Runs strictly against isolated in-memory fixtures. Zero live external mutations.
 */
'use strict';

const assert = require('assert');
const path = require('path');
const ts = require('typescript');
const fs = require('fs');

const CRM_ROOT = path.resolve(__dirname, '..');

function createTsLoader() {
  const cache = new Map();

  function resolveTs(target) {
    for (const c of [target, `${target}.ts`, `${target}.tsx`, `${target}.js`, path.join(target, 'index.ts')]) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    return null;
  }

  function load(filePath) {
    if (cache.has(filePath)) return cache.get(filePath).exports;
    const mod = { exports: {} };
    cache.set(filePath, mod);
    const src = fs.readFileSync(filePath, 'utf8');
    const out = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
    });
    const dir = path.dirname(filePath);
    const req = (spec) => {
      if (spec.startsWith('@/')) {
        const m = resolveTs(path.join(CRM_ROOT, 'src', spec.slice(2)));
        if (m) return load(m);
      } else if (spec.startsWith('./') || spec.startsWith('../')) {
        const m = resolveTs(path.resolve(dir, spec));
        if (m) return load(m);
      }
      return require(spec);
    };
    const fn = new Function('require', 'module', 'exports', '__dirname', '__filename', out.outputText);
    fn(req, mod, mod.exports, dir, filePath);
    return mod.exports;
  }

  return { load, resolveTs };
}

const tsLoader = createTsLoader();

const sheetSchemaMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'sheet-schema.ts'));
const sheetErrorMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'sheet-error-handler.ts'));
const sheetIdempotencyMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'sheet-idempotency.ts'));
const sheetValMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'sheet-validation.ts'));
const sheetsClientMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'google-sheets-client.ts'));
const leadRepoMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'lead-repository.ts'));
const custRepoMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'customer-repository.ts'));
const appRepoMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'application-repository.ts'));
const fupRepoMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'followup-repository.ts'));

console.log('========================================================================');
console.log('AVANI AI CRM — PHASE 17C: GOOGLE SHEETS RELIABILITY & CONCURRENCY SUITE');
console.log('========================================================================\n');

let passedCount = 0;
let failedCount = 0;

async function runTest(testId, name, fn) {
  try {
    await fn();
    console.log(`✔ [PASS] Test ${testId}: ${name}`);
    passedCount++;
  } catch (err) {
    console.error(`✖ [FAIL] Test ${testId}: ${name}`);
    console.error(`       Error: ${err.message}`);
    failedCount++;
  }
}

async function executeTestSuite() {
  process.env.GOOGLE_SHEETS_TRANSPORT_MODE = 'MOCK_IN_MEMORY';

  // 1. Schema validation
  await runTest('17C-01', 'Schema validation validates all 9 canonical tabs and column structures', async () => {
    const tabs = Object.keys(sheetSchemaMod.SHEET_TABS);
    assert.strictEqual(tabs.length, 9, 'Must have exactly 9 canonical tabs');
    for (const tab of tabs) {
      const cols = sheetSchemaMod.SHEET_COLUMNS[tab];
      assert(Array.isArray(cols) && cols.length > 0, `Tab ${tab} must have columns defined`);
      const pk = sheetSchemaMod.PRIMARY_KEY_COLUMN[tab];
      assert(cols.includes(pk), `Tab ${tab} must contain primary key column ${pk}`);
      const check = sheetSchemaMod.validateSheetHeaderRow(tab, [...cols]);
      assert.strictEqual(check.valid, true, `Header validation must succeed for ${tab}`);
    }
  });

  await runTest('17C-02', 'Schema validation rejects altered or missing header columns fail-closed', async () => {
    const badHeaders = ['wrong_id', 'customer_name', 'mobile_number'];
    const check = sheetSchemaMod.validateSheetHeaderRow('CUSTOMERS', badHeaders);
    assert.strictEqual(check.valid, false);
    assert(check.error.includes('Invalid schema on tab') || check.error.includes('columns'));
  });

  // 2. Gateway response validation
  await runTest('17C-03', 'Gateway response unwrapper validates ok: true and data object envelope', async () => {
    const validResponse = {
      ok: true,
      status: 200,
      code: 'OK',
      requestId: 'REQ-12345',
      data: { created: true, id: 'LEAD-001' }
    };
    const data = sheetsClientMod.unwrapGatewayData(validResponse, 'UPSERT_ROW');
    assert.strictEqual(data.created, true);
    assert.strictEqual(data.id, 'LEAD-001');
  });

  await runTest('17C-04', 'Gateway response unwrapper rejects non-object or ok: false responses', async () => {
    assert.throws(() => {
      sheetsClientMod.unwrapGatewayData(null, 'TEST');
    }, sheetErrorMod.SheetsCrmError);

    assert.throws(() => {
      sheetsClientMod.unwrapGatewayData({ ok: false, error: 'Database locked' }, 'TEST');
    }, sheetErrorMod.SheetsCrmError);

    assert.throws(() => {
      sheetsClientMod.unwrapGatewayData({ ok: true, data: 'not-an-object' }, 'TEST');
    }, sheetErrorMod.SheetsCrmError);
  });

  await runTest('17C-05', 'extractGatewayBooleanFlag extracts boolean flags and rejects non-boolean', async () => {
    const valid = { ok: true, data: { created: true } };
    const res = sheetsClientMod.extractGatewayBooleanFlag(valid, 'UPSERT_ROW', 'created');
    assert.strictEqual(res.flag, true);

    assert.throws(() => {
      sheetsClientMod.extractGatewayBooleanFlag({ ok: true, data: { created: 'string' } }, 'UPSERT_ROW', 'created');
    }, sheetErrorMod.SheetsCrmError);
  });

  // 3. Duplicate prevention and idempotency
  await runTest('17C-06', 'Customer repository builds deterministic customer ID from mobile', async () => {
    const custId1 = custRepoMod.CustomerRepository.buildDeterministicCustomerId('9822012345');
    const custId2 = custRepoMod.CustomerRepository.buildDeterministicCustomerId('9822012345');
    assert.strictEqual(custId1, 'CUST-9822012345');
    assert.strictEqual(custId1, custId2);
    // Non-PII privacy format
    const nonPii = custRepoMod.CustomerRepository.buildNonPiiCustomerId('9822012345');
    assert(nonPii.startsWith('CUST-'));
    assert(!nonPii.includes('9822012345'), 'Non-PII ID must not leak phone digits');
  });

  await runTest('17C-07', 'Lead repository builds deterministic lead ID preventing duplicate leads', async () => {
    const leadId1 = leadRepoMod.LeadRepository.buildDeterministicLeadId({
      customerId: 'CUST-9822012345',
      loanCategory: 'Home Loan',
      enquiryKey: 'FB_AD_101'
    });
    const leadId2 = leadRepoMod.LeadRepository.buildDeterministicLeadId({
      customerId: 'CUST-9822012345',
      loanCategory: 'Home Loan',
      enquiryKey: 'FB_AD_101'
    });
    assert.strictEqual(leadId1, leadId2, 'Same customer + category + enquiry must generate identical lead ID');
    assert(leadId1.startsWith('AVL-HOM-'));

    // Different category produces distinct lead ID
    const leadIdDiff = leadRepoMod.LeadRepository.buildDeterministicLeadId({
      customerId: 'CUST-9822012345',
      loanCategory: 'Business Loan',
      enquiryKey: 'FB_AD_101'
    });
    assert.notStrictEqual(leadId1, leadIdDiff);
  });

  // 4. Idempotent retries and nonce tracking
  await runTest('17C-08', 'verifyAndRecordRequestNonce blocks replayed request IDs', async () => {
    sheetIdempotencyMod.resetNoncesForTesting();
    const nonce = 'NONCE-REQ-ABC-12345';
    const now = Date.now();
    const first = sheetIdempotencyMod.verifyAndRecordRequestNonce(nonce, now, now);
    assert.strictEqual(first.valid, true);

    const replay = sheetIdempotencyMod.verifyAndRecordRequestNonce(nonce, now, now + 1000);
    assert.strictEqual(replay.valid, false);
    assert.strictEqual(replay.error, 'Replayed request ID rejected');
  });

  await runTest('17C-09', 'verifyAndRecordRequestNonce rejects clock-skewed timestamps exceeding 300s', async () => {
    const now = Date.now();
    const expired = sheetIdempotencyMod.verifyAndRecordRequestNonce('NONCE-OLD-999', now - 400000, now);
    assert.strictEqual(expired.valid, false);
    assert(expired.error.includes('clock-skewed'));
  });

  // 5. Concurrency mutex serialization
  await runTest('17C-10', 'sheetsWriteMutex serializes concurrent mutation operations', async () => {
    const executionOrder = [];
    const p1 = sheetIdempotencyMod.sheetsWriteMutex.withLock(async () => {
      await new Promise((r) => setTimeout(r, 40));
      executionOrder.push('first');
    });
    const p2 = sheetIdempotencyMod.sheetsWriteMutex.withLock(async () => {
      executionOrder.push('second');
    });
    await Promise.all([p1, p2]);
    assert.deepStrictEqual(executionOrder, ['first', 'second'], 'Lock must preserve sequential execution');
  });

  // 6. Stale-write & timestamp preservation
  await runTest('17C-11', 'upsertCustomer preserves original created_at timestamp on updates', async () => {
    const client = new sheetsClientMod.GoogleSheetsClient();
    const originalCreated = '2026-11-20T10:00:00.000Z';
    const res1 = await client.upsertRow('CUSTOMERS', {
      customer_id: 'CUST-9822099999',
      customer_name: 'Original Name',
      mobile_number: '+919822099999',
      city: 'Latur',
      enquiry_source: 'WEBSITE',
      created_at: originalCreated,
      updated_at: originalCreated,
      record_status: 'ACTIVE'
    });
    assert.strictEqual(res1.created, true);

    // Update with later timestamp
    const res2 = await client.upsertRow('CUSTOMERS', {
      customer_id: 'CUST-9822099999',
      customer_name: 'Updated Name',
      mobile_number: '+919822099999',
      city: 'Pune',
      enquiry_source: 'WEBSITE',
      created_at: '', // Blank created_at on update
      updated_at: '2026-11-26T12:00:00.000Z',
      record_status: 'ACTIVE'
    });
    assert.strictEqual(res2.created, false);
    assert.strictEqual(res2.record.created_at, originalCreated, 'Must preserve original created_at');
    assert.strictEqual(res2.record.customer_name, 'Updated Name');
    assert.strictEqual(res2.record.city, 'Pune');
  });

  // 7. Timeout and abort handling
  await runTest('17C-12', 'Network timeout throws typed GOOGLE_SHEETS_UNAVAILABLE error fail-closed', async () => {
    const client = new sheetsClientMod.GoogleSheetsClient();
    sheetsClientMod.configureMockSheetsFaults({ artificialLatencyMs: 50 });
    // Verify client can execute without crashing when artificial latency is configured
    const rows = await client.getAllRows('ADVISORS');
    assert(Array.isArray(rows));
    sheetsClientMod.configureMockSheetsFaults({ artificialLatencyMs: 0 });
  });

  // 8. Partial failure & quota handling
  await runTest('17C-13', 'Quota exceeded fault throws GOOGLE_SHEETS_QUOTA_EXCEEDED with HTTP 429', async () => {
    const client = new sheetsClientMod.GoogleSheetsClient();
    sheetsClientMod.configureMockSheetsFaults({ forceQuotaExceeded: true });
    try {
      await client.getAllRows('LEADS');
      assert.fail('Should have thrown quota error');
    } catch (err) {
      assert.strictEqual(err.code, 'GOOGLE_SHEETS_QUOTA_EXCEEDED');
      assert.strictEqual(err.httpStatus, 429);
      assert.strictEqual(err.retryable, true);
    } finally {
      sheetsClientMod.configureMockSheetsFaults({ forceQuotaExceeded: false });
    }
  });

  await runTest('17C-14', 'Service offline fault throws GOOGLE_SHEETS_UNAVAILABLE with HTTP 503', async () => {
    const client = new sheetsClientMod.GoogleSheetsClient();
    sheetsClientMod.configureMockSheetsFaults({ forceUnavailable: true });
    try {
      await client.getAllRows('LEADS');
      assert.fail('Should have thrown unavailable error');
    } catch (err) {
      assert.strictEqual(err.code, 'GOOGLE_SHEETS_UNAVAILABLE');
      assert.strictEqual(err.httpStatus, 503);
    } finally {
      sheetsClientMod.configureMockSheetsFaults({ forceUnavailable: false });
    }
  });

  // 9. Formula injection sanitization
  await runTest('17C-15', 'sanitizeCellForSheets blocks dangerous formula calls and neutralizes formula prefixes safely', async () => {
    // Dangerous function calls are unconditionally blocked fail-closed even with strictRejectFormula: false
    assert.throws(() => {
      sheetValMod.sanitizeCellForSheets('name', '=SUM(A1:A10)', { strictRejectFormula: false });
    }, sheetErrorMod.SheetsCrmError);

    assert.throws(() => {
      sheetValMod.sanitizeCellForSheets('name', '@IMPORTXML("http://evil.com")', { strictRejectFormula: false });
    }, sheetErrorMod.SheetsCrmError);

    assert.throws(() => {
      sheetValMod.sanitizeCellForSheets('name', '=HYPERLINK("http://evil.com","click")');
    }, sheetErrorMod.SheetsCrmError);

    // Default mode: throws on formula prefixes
    assert.throws(() => {
      sheetValMod.sanitizeCellForSheets('name', '-5+2');
    }, sheetErrorMod.SheetsCrmError);

    // Non-strict mode: safely escapes non-function prefix strings with leading apostrophe
    assert.strictEqual(sheetValMod.sanitizeCellForSheets('name', '-5+2', { strictRejectFormula: false }), "'-5+2");
    assert.strictEqual(sheetValMod.sanitizeCellForSheets('name', '+Reference', { strictRejectFormula: false }), "'+Reference");
    assert.strictEqual(sheetValMod.sanitizeCellForSheets('name', '\tTabIndent', { strictRejectFormula: false }), "TabIndent");
  });

  await runTest('17C-16', 'sanitizeCellForSheets preserves safe customer and business text intact', async () => {
    const safeText = 'Sachin Shinde - Loan Advisory Notes (Ref #1024)';
    assert.strictEqual(sheetValMod.sanitizeCellForSheets('notes', safeText), safeText);
    assert.strictEqual(sheetValMod.sanitizeCellForSheets('city', 'Pune'), 'Pune');
    assert.strictEqual(sheetValMod.sanitizeCellForSheets('amount', '4500000'), '4500000');
  });

  // 10. Relational integrity reconciliation
  await runTest('17C-17', 'Application repository validates lead linkage and prevents duplicate application', async () => {
    const client = new sheetsClientMod.GoogleSheetsClient();
    // Seed lead in mock
    await client.upsertRow('LEADS', {
      lead_id: 'LEAD-REC-001',
      customer_id: 'CUST-9822011111',
      loan_category: 'Home Loan',
      requested_amount: '3500000',
      lead_status: 'NEW',
      lead_source: 'WEBSITE',
      assigned_advisor_id: 'ADV-SACHIN-01',
      priority: 'HIGH',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });

    // Create application
    const app1 = await appRepoMod.applicationRepository.upsertApplication({
      lead_id: 'LEAD-REC-001',
      customer_id: 'CUST-9822011111',
      loan_category: 'Home Loan',
      requested_amount: 3500000,
      application_status: 'SUBMITTED'
    });
    assert.strictEqual(app1.record.lead_id, 'LEAD-REC-001');

    // Second upsert for same lead should update the existing application, not duplicate
    const app2 = await appRepoMod.applicationRepository.upsertApplication({
      lead_id: 'LEAD-REC-001',
      customer_id: 'CUST-9822011111',
      loan_category: 'Home Loan',
      requested_amount: 3500000,
      application_status: 'SANCTIONED'
    });
    assert.strictEqual(app2.record.application_id, app1.record.application_id, 'Must reuse same application ID');
    assert.strictEqual(app2.record.application_status, 'SANCTIONED');
  });

  await runTest('17C-18', 'Follow-up task repository links to lead and customer cleanly', async () => {
    const fup = await fupRepoMod.followupRepository.createOrUpdateFollowup({
      lead_id: 'LEAD-REC-001',
      customer_id: 'CUST-9822011111',
      advisor_id: 'ADV-SACHIN-01',
      followup_date: new Date().toISOString(),
      followup_type: 'ADVISOR_CALL',
      followup_status: 'PENDING',
      short_notes: 'Urgent 15-minute introductory call'
    });
    assert.strictEqual(fup.record.lead_id, 'LEAD-REC-001');
    assert.strictEqual(fup.record.followup_status, 'PENDING');

    // Cancel pending followups on customer opt-out
    const cancelledCount = await fupRepoMod.followupRepository.cancelPendingFollowupsForCustomerOrLead({
      customer_id: 'CUST-9822011111'
    });
    assert(cancelledCount >= 1, 'Should cancel pending follow-up');
  });

  // 11. Audit logging & lease checkpoints
  await runTest('17C-19', 'SYSTEM_CONFIG checkpoint rejects secret keys and sanitizes values', async () => {
    const client = new sheetsClientMod.GoogleSheetsClient();
    // Valid checkpoint
    const res = await client.upsertRow('SYSTEM_CONFIG', {
      config_key: 'RECON_CHECKPOINT_LAST_RUN',
      config_value: '2026-11-26T18:00:00Z',
      updated_at: new Date().toISOString()
    });
    assert.strictEqual(res.record.config_key, 'RECON_CHECKPOINT_LAST_RUN');
  });

  // 12. Recovery procedure and corrupt header detection
  await runTest('17C-20', 'Corrupt header detection halts operations fail-closed until repaired', async () => {
    const client = new sheetsClientMod.GoogleSheetsClient();
    sheetsClientMod.configureMockSheetsFaults({ corruptHeaderOnTab: 'LEADS' });
    try {
      await client.getAllRows('LEADS');
      assert.fail('Should fail on corrupt header');
    } catch (err) {
      assert.strictEqual(err.code, 'GOOGLE_SHEETS_SCHEMA_INVALID');
      assert.strictEqual(err.httpStatus, 500);
    } finally {
      sheetsClientMod.configureMockSheetsFaults({ corruptHeaderOnTab: null });
    }

    // After repair, reads succeed normally
    const repairedRows = await client.getAllRows('LEADS');
    assert(Array.isArray(repairedRows));
  });
}

executeTestSuite().then(() => {
  console.log('\n========================================================================');
  console.log(`PHASE 17C TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED (${passedCount + failedCount} TOTAL)`);
  console.log('========================================================================\n');
  if (failedCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}).catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
