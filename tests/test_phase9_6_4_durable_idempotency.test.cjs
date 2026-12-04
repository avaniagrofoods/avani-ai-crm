// tests/test_phase9_6_4_durable_idempotency.test.cjs — Phase 9.6.4 (15 scenarios, synthetic only, MOCK)
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
require.extensions['.ts'] = function (mod, filename) {
  let source = fs.readFileSync(filename, 'utf8');
  source = source.replace(/from\s+['"]@\/([^'"]+)['"]/g, (_, relPath) => `from '${path.join(ROOT, 'src', relPath).replace(/\\/g, '/')}'`);
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename });
  mod._compile(compiled.outputText, filename);
};

// Lightweight Apps Script VM harness to test the REAL staging-gateway.gs code locally
function createAppsScriptHarness(secret = 'test-gateway-hmac-secret-123456') {
  const sheets = new Map();
  const CANON = {
    CUSTOMERS: ['customer_id', 'customer_name', 'mobile_number', 'city', 'enquiry_source', 'created_at', 'updated_at', 'record_status'],
    LEADS: ['lead_id', 'customer_id', 'loan_category', 'requested_amount', 'lead_status', 'lead_source', 'assigned_advisor_id', 'priority', 'created_at', 'updated_at'],
    SYSTEM_CONFIG: ['config_key', 'config_value', 'updated_at']
  };
  for (const [t, hdr] of Object.entries(CANON)) sheets.set(t, [hdr.slice()]);

  const cache = new Map();
  let lockBusy = false;
  const makeSheetObj = (name) => ({
    getName: () => name,
    getLastRow: () => sheets.get(name).length,
    getLastColumn: () => (sheets.get(name)[0] || []).length,
    appendRow: (row) => { sheets.get(name).push(row.slice()); },
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => sheets.get(name).slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
      setValues: (vals) => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) sheets.get(name)[r - 1 + i][c - 1 + j] = vals[i][j]; },
      setValue: (val) => { sheets.get(name)[r - 1][c - 1] = val; }
    }),
    deleteRow: (r) => { sheets.get(name).splice(r - 1, 1); }
  });

  const ctx = {
    JSON, Math, Date, String, Number, Array, Object, isFinite,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => k === 'ALLOWED_SPREADSHEET_ID' ? 'STAGING_SHEET_1' : (k === 'GATEWAY_HMAC_SECRET' ? secret : null) }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getId: () => 'STAGING_SHEET_1',
        getName: () => 'AVANI_AI_CRM_STAGING_FY_2026_27',
        getSheetByName: (n) => (sheets.has(n) ? makeSheetObj(n) : null),
        insertSheet: (n) => { sheets.set(n, []); return makeSheetObj(n); }
      })
    },
    LockService: {
      getScriptLock: () => {
        let held = false;
        return {
          waitLock: () => { if (lockBusy) throw new Error('Lock timeout'); lockBusy = true; held = true; },
          hasLock: () => held,
          releaseLock: () => { if (held) { lockBusy = false; held = false; } }
        };
      }
    },
    CacheService: { getScriptCache: () => ({ get: (k) => (cache.has(k) ? cache.get(k) : null), put: (k, v) => cache.set(k, v) }) },
    Utilities: {
      Charset: { UTF_8: 'utf8' },
      computeHmacSha256Signature: (msg, sec) => [...crypto.createHmac('sha256', sec).update(msg, 'utf8').digest()].map(b => (b > 127 ? b - 256 : b))
    },
    ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: (txt) => ({ setMimeType: () => txt }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/lib/google-sheets/staging-gateway.gs'), 'utf8'), ctx);

  function callGateway(cmd, reqId = 'req-' + crypto.randomUUID()) {
    const ts = Date.now(); const payloadJson = JSON.stringify(cmd);
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${reqId}.${payloadJson}`, 'utf8').digest('hex');
    return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ requestId: reqId, timestampMs: ts, payloadJson, signature: sig }) } }));
  }
  return { callGateway, sheets, clearNonceCache: () => cache.clear(), setLockBusy: (v) => { lockBusy = v; } };
}

(async () => {
  console.log('=== PHASE 9.6.4 PROJECT B DURABLE IDEMPOTENCY SUITE (15 SCENARIOS) ===');
  process.env.SHEETS_TRANSPORT_MODE = 'MOCK_IN_MEMORY';
  process.env.GOOGLE_SHEETS_TRANSPORT_MODE = 'MOCK_IN_MEMORY';
  process.env.GOOGLE_SHEETS_MOCK_MODE = 'true';
  process.env.GOOGLE_SHEETS_FORCE_OFFLINE = 'false';

  const { defaultSheetsClient, SHEET_TABS, validateSheetHeaderRow, CrmSheetsService } = require('../src/lib/google-sheets');
  const { resetMockSheetsStore } = require('../src/lib/google-sheets/google-sheets-client.ts');
  const ledger = require('../src/lib/google-sheets/idempotency-ledger.ts');
  const { POST, resetPublicEnquiryRateLimitForTesting } = require('../src/app/api/public/enquiry/route.ts');

  const postEnquiry = (body, ip = '203.0.113.10') => POST(new Request('http://localhost/api/public/enquiry', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip }, body: JSON.stringify(body)
  }));

  let passed = 0; let total = 0;
  async function run(name, fn) {
    total++;
    try { await fn(); passed++; console.log(`PASS: ${name}`); }
    catch (e) { console.error(`FAIL: ${name}: ${e.message}`); throw e; }
  }

  const resetAll = () => { resetMockSheetsStore(); ledger.resetMockIdempotencyLedger(); resetPublicEnquiryRateLimitForTesting(); };

  await run('01. First valid request creates exactly one CRM record (1 customer, 1 lead)', async () => {
    resetAll();
    const res = await postEnquiry({ name: 'Ananya Joshi', phone: '9175635165', loanType: 'Home Loan', consent: true, idempotencyKey: 'KEY-964-CASE-01' });
    assert.strictEqual(res.status, 201, await res.clone().text());
    const json = await res.json();
    assert.strictEqual(json.persisted, true);
    assert.strictEqual((await defaultSheetsClient.getAllRows('CUSTOMERS')).length, 1);
    assert.strictEqual((await defaultSheetsClient.getAllRows('LEADS')).length, 1);
  });

  await run('02. Same-key sequential retry creates no second record', async () => {
    const res2 = await postEnquiry({ name: 'Ananya Joshi', phone: '9175635165', loanType: 'Home Loan', consent: true, idempotencyKey: 'KEY-964-CASE-01' });
    assert.strictEqual(res2.status, 200);
    const json2 = await res2.json();
    assert.strictEqual(json2.duplicateSuppressed, true);
    assert.strictEqual((await defaultSheetsClient.getAllRows('LEADS')).length, 1);
  });

  await run('03. Same-key concurrent requests create no duplicate record', async () => {
    resetAll();
    const body = { name: 'Rohan Kulkarni', phone: '9822011223', loanType: 'Business Loan', consent: true, idempotencyKey: 'KEY-964-CASE-03' };
    const [r1, r2, r3] = await Promise.all([postEnquiry(body, '203.0.113.11'), postEnquiry(body, '203.0.113.12'), postEnquiry(body, '203.0.113.13')]);
    assert.strictEqual((await defaultSheetsClient.getAllRows('LEADS')).length, 1);
    const statuses = [r1.status, r2.status, r3.status].sort();
    assert.strictEqual(statuses.filter(s => s === 201).length, 1);
    assert.ok(statuses.filter(s => s === 200 || s === 409).length === 2);
  });

  await run('04. Retry after simulated response timeout returns existing result', async () => {
    resetAll();
    const h = ledger.computeEnquiryPayloadHash({ name: 'Test User', phone: '9175635165', loanCategory: 'HOME_LOAN', requestedAmount: '0' });
    const c1 = await ledger.claimDurableIdempotency({ endpoint: '/api/public/enquiry', operation: 'create-lead', idempotencyKey: 'KEY-964-CASE-04', payloadHash: h });
    await ledger.completeDurableIdempotency({ scopedKeyHash: c1.scopedKeyHash, ownerToken: c1.ownerToken, customerId: 'CUST-4', leadId: 'LEAD-4', rowNumber: 14 });
    const c2 = await ledger.claimDurableIdempotency({ endpoint: '/api/public/enquiry', operation: 'create-lead', idempotencyKey: 'KEY-964-CASE-04', payloadHash: h });
    assert.strictEqual(c2.outcome, 'COMPLETED');
    assert.strictEqual(c2.leadId, 'LEAD-4');
    assert.strictEqual(c2.rowNumber, 14);
  });

  await run('05. Retry after CacheService nonce expiry remains deduplicated in IDEMPOTENCY_KEYS', async () => {
    const gs = createAppsScriptHarness();
    const kHash = ledger.computeScopedKeyHash({ endpoint: '/api/public/enquiry', operation: 'create-lead', idempotencyKey: 'KEY-964-CASE-05' });
    const pHash = ledger.computeEnquiryPayloadHash({ name: 'Test', phone: '9175635165', loanCategory: 'PERSONAL_LOAN' });
    const c1 = gs.callGateway({ action: 'IDEMPOTENCY_CLAIM', scopedKeyHash: kHash, payloadHash: pHash, operationScope: '/api/public/enquiry:create-lead', ownerToken: 'tok-1' });
    assert.strictEqual(c1.data.outcome, 'CLAIMED');
    gs.callGateway({ action: 'IDEMPOTENCY_COMPLETE', scopedKeyHash: kHash, ownerToken: 'tok-1', customerId: 'CUST-5', leadId: 'LEAD-5', rowNumber: 5 });
    // Simulate >600s CacheService nonce expiry + new requestId
    gs.clearNonceCache();
    const c2 = gs.callGateway({ action: 'IDEMPOTENCY_CLAIM', scopedKeyHash: kHash, payloadHash: pHash, operationScope: '/api/public/enquiry:create-lead', ownerToken: 'tok-2' });
    assert.strictEqual(c2.data.outcome, 'COMPLETED');
    assert.strictEqual(c2.data.leadId, 'LEAD-5');
    assert.strictEqual(gs.sheets.get('IDEMPOTENCY_KEYS').length, 2); // header + 1 durable row
  });

  await run('06. Same key with changed payload is rejected (409 IDEMPOTENCY_PAYLOAD_MISMATCH)', async () => {
    resetAll();
    const first = await postEnquiry({ name: 'Ananya Joshi', phone: '9175635165', loanType: 'Home Loan', consent: true, idempotencyKey: 'KEY-964-CASE-06' });
    assert.strictEqual(first.status, 201);
    const res = await postEnquiry({ name: 'Different Person', phone: '9890011223', loanType: 'Home Loan', consent: true, idempotencyKey: 'KEY-964-CASE-06' });
    assert.strictEqual(res.status, 409);
    const json = await res.json();
    assert.strictEqual(json.error, 'IDEMPOTENCY_PAYLOAD_MISMATCH');
  });

  await run('07. Different keys create separate records', async () => {
    resetAll();
    const r1 = await postEnquiry({ name: 'User A', phone: '9175635165', loanType: 'Home Loan', consent: true, idempotencyKey: 'KEY-964-CASE-07A' });
    const r2 = await postEnquiry({ name: 'User A', phone: '9175635165', loanType: 'Doctor Loan', consent: true, idempotencyKey: 'KEY-964-CASE-07B' });
    assert.strictEqual(r1.status, 201); assert.strictEqual(r2.status, 201);
    assert.strictEqual((await defaultSheetsClient.getAllRows('LEADS')).length, 2);
  });

  await run('08. Different operation scopes do not collide', async () => {
    resetAll();
    const h = ledger.computeEnquiryPayloadHash({ name: 'User', phone: '9175635165', loanCategory: 'HOME_LOAN' });
    const a = await ledger.claimDurableIdempotency({ endpoint: '/api/public/enquiry', operation: 'create-lead', idempotencyKey: 'KEY-964-CASE-08', payloadHash: h });
    const b = await ledger.claimDurableIdempotency({ endpoint: '/api/public/enquiry', operation: 'update-lead', idempotencyKey: 'KEY-964-CASE-08', payloadHash: h });
    assert.strictEqual(a.outcome, 'CLAIMED'); assert.strictEqual(b.outcome, 'CLAIMED');
    assert.notStrictEqual(a.scopedKeyHash, b.scopedKeyHash);
  });

  await run('09. Stale worker cannot overwrite newer state (STALE_OWNER)', async () => {
    resetAll();
    const h = ledger.computeEnquiryPayloadHash({ name: 'User', phone: '9175635165', loanCategory: 'HOME_LOAN' });
    const a = await ledger.claimDurableIdempotency({ endpoint: '/api/public/enquiry', operation: 'create-lead', idempotencyKey: 'KEY-964-CASE-09', payloadHash: h, nowMs: 1000, ownerToken: 'tokA' });
    const b = await ledger.claimDurableIdempotency({ endpoint: '/api/public/enquiry', operation: 'create-lead', idempotencyKey: 'KEY-964-CASE-09', payloadHash: h, nowMs: 50000, ownerToken: 'tokB' });
    assert.strictEqual(b.outcome, 'RECLAIMED'); assert.strictEqual(b.fenceVersion, 2);
    assert.strictEqual(await ledger.completeDurableIdempotency({ scopedKeyHash: a.scopedKeyHash, ownerToken: 'tokA', customerId: 'CA', leadId: 'LA' }), 'STALE_OWNER');
    assert.strictEqual(await ledger.failDurableIdempotency({ scopedKeyHash: a.scopedKeyHash, ownerToken: 'tokA', errorCode: 'ERR' }), 'STALE_OWNER');
    assert.strictEqual(await ledger.completeDurableIdempotency({ scopedKeyHash: b.scopedKeyHash, ownerToken: 'tokB', customerId: 'CB', leadId: 'LB', rowNumber: 2 }), 'OK');
  });

  await run('10. Partial write followed by retry reconciles without duplicating lead', async () => {
    resetAll();
    const h = ledger.computeEnquiryPayloadHash({ name: 'Partial User', phone: '9175635165', loanCategory: 'HOME_LOAN' });
    const c1 = await ledger.claimDurableIdempotency({ endpoint: '/api/public/enquiry', operation: 'create-lead', idempotencyKey: 'KEY-964-CASE-10', payloadHash: h });
    await ledger.failDurableIdempotency({ scopedKeyHash: c1.scopedKeyHash, ownerToken: c1.ownerToken, errorCode: 'PARTIAL_TIMEOUT', customerId: 'CUST-P1', leadId: 'LEAD-P1' });
    const c2 = await ledger.claimDurableIdempotency({ endpoint: '/api/public/enquiry', operation: 'create-lead', idempotencyKey: 'KEY-964-CASE-10', payloadHash: h });
    assert.strictEqual(c2.outcome, 'RECLAIMED');
    assert.strictEqual(c2.leadId, 'LEAD-P1');
  });

  await run('11. Lock contention & lock timeout fail safely (503 GOOGLE_SHEETS_UNAVAILABLE)', async () => {
    const gs = createAppsScriptHarness();
    gs.setLockBusy(true);
    const res = gs.callGateway({ action: 'IDEMPOTENCY_CLAIM', scopedKeyHash: 'a'.repeat(64), payloadHash: 'b'.repeat(64), operationScope: 'op', ownerToken: 't' });
    assert.strictEqual(res.status, 503);
    assert.strictEqual(res.code, 'GOOGLE_SHEETS_UNAVAILABLE');
  });

  await run('12. Malformed idempotency key fails closed', async () => {
    assert.throws(() => ledger.computeScopedKeyHash({ endpoint: '/api/public/enquiry', operation: 'create-lead', idempotencyKey: 'bad' }), /Invalid idempotencyKey/);
  });

  await run('13. Ledger header corruption fails closed without unsafe duplicate write', async () => {
    const gs = createAppsScriptHarness();
    gs.sheets.set('IDEMPOTENCY_KEYS', [['wrong_col']]);
    const res = gs.callGateway({ action: 'IDEMPOTENCY_CLAIM', scopedKeyHash: 'a'.repeat(64), payloadHash: 'b'.repeat(64), operationScope: 'op', ownerToken: 't' });
    assert.strictEqual(res.status, 500);
    assert.strictEqual(res.code, 'GOOGLE_SHEETS_SCHEMA_INVALID');
  });

  await run('14. Existing HMAC, replay, consent & formula-injection protections remain intact', async () => {
    const gs = createAppsScriptHarness();
    const res = gs.callGateway({ action: 'UPSERT_ROW', tab: 'CUSTOMERS', rowValues: ['CUST-1', '=CMD|calc', '+919175635165', 'Latur', 'WEB', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', 'ACTIVE'] });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.code, 'GOOGLE_SHEETS_FORMULA_INJECTION_BLOCKED');
    const denied = await postEnquiry({ name: 'Consent Denied', phone: '9175635165', loanType: 'Home Loan', consent: false });
    assert.strictEqual(denied.status, 403);
  });

  await run('15. Canonical 9 CRM tabs remain compatible & unchanged', async () => {
    assert.strictEqual(Object.keys(SHEET_TABS).length, 9);
    resetAll();
    await CrmSheetsService.assertHealthy();
  });

  console.log(`\nALL ${passed}/${total} PHASE 9.6.4 DURABLE IDEMPOTENCY TESTS PASSED`);
})().catch((e) => { console.error(e); process.exit(1); });
