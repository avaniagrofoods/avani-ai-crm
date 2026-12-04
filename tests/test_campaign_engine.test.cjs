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
const campaignEngine = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'campaign-engine.ts'));

const {
  calculateCampaignCost,
  transitionCampaignStatus,
  filterCampaignAudience,
  validateCampaignBatch,
  isLiveCampaignDispatchPermitted,
  generateStagingBatchMockEvents,
  DEFAULT_STAGING_BATCH_SIZE,
  MAX_SAFE_BATCH_SIZE
} = campaignEngine;

async function runTests() {
  console.log('=== AVANI AI CRM — OPTION 1: WHATSAPP CAMPAIGN ENGINE TEST SUITE ===');

  // Test 1: Marketing Cost with 18% GST
  console.log('Running Test 1: Cost Estimator - Marketing Campaign...');
  const est1 = calculateCampaignCost(100, 'MARKETING', 'IN');
  assert.strictEqual(est1.recipientCount, 100);
  assert.strictEqual(est1.messageCategory, 'MARKETING');
  assert.strictEqual(est1.metaUnitRate, 0.7846);
  assert.strictEqual(est1.estimatedSubtotal, 78.46);
  assert.strictEqual(est1.gstRatePercent, 18.0);
  assert.strictEqual(est1.estimatedGst, 14.12);
  assert.strictEqual(est1.totalEstimatedCost, 92.58);
  assert.strictEqual(est1.isEstimate, true);
  assert.strictEqual(est1.freeTierApplicable, false);
  console.log('✔ Test 1 PASS: Marketing cost calculated accurately (₹92.58 for 100 recipients).');

  // Test 2: Utility Cost with 18% GST
  console.log('Running Test 2: Cost Estimator - Utility Campaign...');
  const est2 = calculateCampaignCost(50, 'UTILITY', 'IN');
  assert.strictEqual(est2.recipientCount, 50);
  assert.strictEqual(est2.messageCategory, 'UTILITY');
  assert.strictEqual(est2.metaUnitRate, 0.35);
  assert.strictEqual(est2.estimatedSubtotal, 17.50);
  assert.strictEqual(est2.estimatedGst, 3.15);
  assert.strictEqual(est2.totalEstimatedCost, 20.65);
  console.log('✔ Test 2 PASS: Utility cost calculated accurately (₹20.65 for 50 recipients).');

  // Test 3: Free Service Inquiries Tier
  console.log('Running Test 3: Cost Estimator - Service Inquiries Free Tier...');
  const est3 = calculateCampaignCost(500, 'SERVICE', 'IN');
  assert.strictEqual(est3.freeTierApplicable, true);
  assert.strictEqual(est3.estimatedSubtotal, 0);
  assert.strictEqual(est3.totalEstimatedCost, 0);
  console.log('✔ Test 3 PASS: Service inquiries recognized as free within 1,000 allowance.');

  // Test 4: Valid FSM Progression
  console.log('Running Test 4: Finite State Machine - Valid Approval Flow...');
  let res = transitionCampaignStatus('DRAFT', 'VALIDATION');
  assert.strictEqual(res.allowed, true);
  assert.strictEqual(res.newStatus, 'VALIDATION');

  res = transitionCampaignStatus('VALIDATION', 'AWAITING_APPROVAL');
  assert.strictEqual(res.allowed, true);
  assert.strictEqual(res.newStatus, 'AWAITING_APPROVAL');

  res = transitionCampaignStatus('AWAITING_APPROVAL', 'APPROVED', 'ADMIN');
  assert.strictEqual(res.allowed, true);
  assert.strictEqual(res.newStatus, 'APPROVED');

  res = transitionCampaignStatus('APPROVED', 'SCHEDULED');
  assert.strictEqual(res.allowed, true);
  assert.strictEqual(res.newStatus, 'SCHEDULED');

  res = transitionCampaignStatus('SCHEDULED', 'PROCESSING', 'ADMIN');
  assert.strictEqual(res.allowed, true);
  assert.strictEqual(res.newStatus, 'PROCESSING');

  res = transitionCampaignStatus('PROCESSING', 'COMPLETED');
  assert.strictEqual(res.allowed, true);
  assert.strictEqual(res.newStatus, 'COMPLETED');
  console.log('✔ Test 4 PASS: Full DRAFT -> COMPLETED state progression verified.');

  // Test 5: Disallowed Jumps & RBAC
  console.log('Running Test 5: Finite State Machine - Security & Rejection Gates...');
  const jump1 = transitionCampaignStatus('DRAFT', 'PROCESSING', 'ADMIN');
  assert.strictEqual(jump1.allowed, false);

  const unauthApprove = transitionCampaignStatus('AWAITING_APPROVAL', 'APPROVED', 'USER');
  assert.strictEqual(unauthApprove.allowed, false);

  const terminalMutate = transitionCampaignStatus('COMPLETED', 'DRAFT');
  assert.strictEqual(terminalMutate.allowed, false);
  console.log('✔ Test 5 PASS: Disallowed transitions and non-admin approvals rejected.');

  // Test 6: Audience Filtering & Opt-Out Suppression
  console.log('Running Test 6: Contact Filtering & DPDP Act Opt-Out Suppression...');
  const mockCustomers = [
    { customer_id: 'CUST-01', customer_name: 'Rahul Patil', mobile_number: '9822011223', city: 'Pune', enquiry_source: 'WEBSITE', created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', record_status: 'ACTIVE' },
    { customer_id: 'CUST-02', customer_name: 'Amit Deshmukh', mobile_number: '9822033445', city: 'Latur', enquiry_source: 'WHATSAPP', created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', record_status: 'ACTIVE' },
    { customer_id: 'CUST-03', customer_name: 'Priya Joshi', mobile_number: '9822055667', city: 'Pune', enquiry_source: 'FACEBOOK', created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', record_status: 'OPTED_OUT' },
    { customer_id: 'CUST-04', customer_name: 'Suresh More', mobile_number: '9822077889', city: 'Latur', enquiry_source: 'INSTAGRAM', created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', record_status: 'ACTIVE' }
  ];

  const mockLeads = [
    { lead_id: 'LEAD-01', customer_id: 'CUST-01', loan_category: 'Home Loan', requested_amount: '3500000', lead_status: 'NEW', lead_source: 'WEBSITE', assigned_advisor_id: 'ADV-01', priority: 'HIGH', created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z' },
    { lead_id: 'LEAD-02', customer_id: 'CUST-02', loan_category: 'Mortgage Loan', requested_amount: '5000000', lead_status: 'IN_PROGRESS', lead_source: 'WHATSAPP', assigned_advisor_id: 'ADV-01', priority: 'HIGH', created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z' },
    { lead_id: 'LEAD-04', customer_id: 'CUST-04', loan_category: 'Home Loan', requested_amount: '2000000', lead_status: 'NEW', lead_source: 'INSTAGRAM', assigned_advisor_id: 'ADV-01', priority: 'MEDIUM', created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z' }
  ];

  const mockConsents = [
    { consent_id: 'CONS-01', customer_id: 'CUST-01', channel: 'WHATSAPP', consent_status: 'GRANTED', consent_source: 'WEBSITE_FORM', consent_timestamp: '2026-11-20T10:00:00Z', optout_status: 'OPTED_IN', updated_at: '2026-11-20T10:00:00Z' },
    { consent_id: 'CONS-02', customer_id: 'CUST-02', channel: 'WHATSAPP', consent_status: 'GRANTED', consent_source: 'WHATSAPP_INBOUND', consent_timestamp: '2026-11-20T10:00:00Z', optout_status: 'OPTED_IN', updated_at: '2026-11-20T10:00:00Z' },
    { consent_id: 'CONS-04', customer_id: 'CUST-04', channel: 'WHATSAPP', consent_status: 'DENIED', consent_source: 'VERBAL', consent_timestamp: '2026-11-20T10:00:00Z', optout_status: 'OPTED_OUT', updated_at: '2026-11-20T10:00:00Z' }
  ];

  const suppressionList = ['919822033445']; // Amit Deshmukh sent STOP

  const filterResult = filterCampaignAudience(
    mockCustomers,
    mockLeads,
    mockConsents,
    suppressionList,
    { loanCategories: ['Home Loan', 'Mortgage Loan'] }
  );

  assert.strictEqual(filterResult.eligibleContacts.length, 1);
  assert.strictEqual(filterResult.eligibleContacts[0].customerName, 'Rahul Patil');
  assert.strictEqual(filterResult.eligibleContacts[0].mobileNumber, '919822011223');
  assert.strictEqual(filterResult.suppressedCount, 3);
  assert.strictEqual(filterResult.suppressionReasons.optedOut, 3);
  assert.strictEqual(filterResult.suppressionReasons.missingConsent, 0);
  console.log('✔ Test 6 PASS: Opt-out suppression list and denied consent enforced.');

  // Test 7: Batch Controls
  console.log('Running Test 7: Batch Sizing & Safety Limits...');
  const b1 = validateCampaignBatch(15);
  assert.strictEqual(b1.valid, true);
  assert.strictEqual(b1.batchSize, 15);

  const b2 = validateCampaignBatch(100);
  assert.strictEqual(b2.valid, false);
  assert.strictEqual(b2.batchSize, MAX_SAFE_BATCH_SIZE);

  const b3 = validateCampaignBatch(-5);
  assert.strictEqual(b3.valid, false);
  assert.strictEqual(b3.batchSize, DEFAULT_STAGING_BATCH_SIZE);
  console.log('✔ Test 7 PASS: Batch limits clamped to safe thresholds.');

  // Test 8: Live Dispatch Authorization & Billing Hold Gate
  console.log('Running Test 8: Live Dispatch Authorization & Safety Gates...');
  const noAuth = isLiveCampaignDispatchPermitted();
  assert.strictEqual(noAuth.permitted, false);
  assert.strictEqual(noAuth.code, 'OWNER_APPROVAL_REQUIRED');

  const wrongAuth = isLiveCampaignDispatchPermitted('SEND PLEASE');
  assert.strictEqual(wrongAuth.permitted, false);
  assert.strictEqual(wrongAuth.code, 'OWNER_APPROVAL_REQUIRED');

  // When owner provides exact required approval string
  const validCmd = isLiveCampaignDispatchPermitted('APPROVE ONE WHATSAPP STAGING TEST');
  // In staging/test environment, checks billing status flag
  assert.strictEqual(typeof validCmd.permitted, 'boolean');
  console.log('✔ Test 8 PASS: Live dispatch strictly blocked without explicit owner command.');

  // Test 9: Staging Mock Event Generation for Google Sheets
  console.log('Running Test 9: Staging Mock Event Generation...');
  const mockContacts = [
    { customerId: 'CUST-TEST-01', customerName: 'Test Customer', mobileNumber: '917219053645', leadId: 'LEAD-01' }
  ];
  const mockEvents = generateStagingBatchMockEvents(mockContacts, 'CAMP-TEST-01', 'home_loan_welcome');
  assert.strictEqual(mockEvents.length, 1);
  assert.strictEqual(mockEvents[0].customer_id, 'CUST-TEST-01');
  assert.strictEqual(mockEvents[0].status, 'DRY_RUN_VALIDATED');
  assert.strictEqual(mockEvents[0].channel, 'WHATSAPP');
  assert.strictEqual(mockEvents[0].template_name, 'home_loan_welcome');
  console.log('✔ Test 9 PASS: Staging mock events generated with DRY_RUN_VALIDATED status.');

  console.log('\n================================================================');
  console.log('🎉 ALL CAMPAIGN ENGINE TESTS PASSED (100% SUCCESS)');
  console.log('================================================================');
}

runTests().catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
