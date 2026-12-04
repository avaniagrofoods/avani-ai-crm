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

async function runRouteIntegrationTests() {
  console.log('=== AVANI AI CRM — CAMPAIGN MODULE & API INTEGRATION TESTS ===');

  // Test 1: Category Rates & GST Validation
  console.log('Test 1: Validating Meta Category Rates (Marketing, Utility, Auth, Service)...');
  const mkt = campaignEngine.calculateCampaignCost(100, 'MARKETING', 'IN');
  assert.strictEqual(mkt.metaUnitRate, 0.7846);
  assert.strictEqual(mkt.totalEstimatedCost, 92.58); // (78.46 + 14.12)

  const utl = campaignEngine.calculateCampaignCost(100, 'UTILITY', 'IN');
  assert.strictEqual(utl.metaUnitRate, 0.35);
  assert.strictEqual(utl.totalEstimatedCost, 41.30); // (35.00 + 6.30)

  const auth = campaignEngine.calculateCampaignCost(100, 'AUTHENTICATION', 'IN');
  assert.strictEqual(auth.metaUnitRate, 0.12);
  assert.strictEqual(auth.totalEstimatedCost, 14.16); // (12.00 + 2.16)

  const srv = campaignEngine.calculateCampaignCost(500, 'SERVICE', 'IN');
  assert.strictEqual(srv.freeTierApplicable, true);
  assert.strictEqual(srv.totalEstimatedCost, 0);
  console.log('✔ Test 1 PASS: All 4 conversation categories accurately priced with 18% GST.');

  // Test 2: Rate Card Metadata & Verification Date
  console.log('Test 2: Verifying Rate Card Metadata...');
  assert.strictEqual(campaignEngine.RATE_CARD_VERIFICATION_DATE, '2026-11-25');
  assert.strictEqual(campaignEngine.RATE_CARD_SOURCE.includes('Meta Business Platform'), true);
  console.log('✔ Test 2 PASS: Rate card source and verification date confirmed.');

  // Test 3: Live Message Dispatch Safety Clamps
  console.log('Test 3: Testing Live Message Dispatch Blocking...');
  const blocked1 = campaignEngine.isLiveCampaignDispatchPermitted();
  assert.strictEqual(blocked1.permitted, false);
  assert.strictEqual(blocked1.code, 'OWNER_APPROVAL_REQUIRED');

  const blocked2 = campaignEngine.isLiveCampaignDispatchPermitted('SEND PLEASE');
  assert.strictEqual(blocked2.permitted, false);
  assert.strictEqual(blocked2.code, 'OWNER_APPROVAL_REQUIRED');
  console.log('✔ Test 3 PASS: Live message dispatch fail-closed clamps verified.');

  // Test 4: Mock Staging Batch Event Generation
  console.log('Test 4: Testing Staging Event Generation for Google Sheets...');
  const contacts = [
    { customerId: 'CUST-01', customerName: 'Rahul Patil', mobileNumber: '919822011223', leadId: 'LEAD-01' },
    { customerId: 'CUST-02', customerName: 'Sachin Shinde', mobileNumber: '917219053645', leadId: 'LEAD-02' }
  ];
  const events = campaignEngine.generateStagingBatchMockEvents(contacts, 'CAMP-101', 'home_loan_welcome');
  assert.strictEqual(events.length, 2);
  assert.strictEqual(events[0].status, 'DRY_RUN_VALIDATED');
  assert.strictEqual(events[0].template_name, 'home_loan_welcome');
  assert.strictEqual(events[1].status, 'DRY_RUN_VALIDATED');
  console.log('✔ Test 4 PASS: Staging mock events ready for Google Sheets MESSAGE_EVENTS.');

  console.log('\n================================================================');
  console.log('🎉 ALL CAMPAIGN MODULE INTEGRATION TESTS PASSED (100% SUCCESS)');
  console.log('================================================================');
}

runRouteIntegrationTests().catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
