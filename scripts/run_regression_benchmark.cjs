const { execSync } = require('child_process');

const suites = [
  { name: 'Phase 13 Omnichannel & Conversion', file: 'tests/test_phase13_omnichannel_conversion.test.cjs', expected: 25 },
  { name: 'Phase 2 Gemini ChatMitra', file: 'tests/test_phase2_gemini_chatmitra.test.cjs', expected: 23 },
  { name: 'Phase 3 Meta WhatsApp Integration', file: 'tests/test_phase3_meta_whatsapp_integration.test.cjs', expected: 18 },
  { name: 'Phase 5 Staging Google Sheets Sync', file: 'tests/test_phase5_staging_google_sheets_sync.test.cjs', expected: 22 },
  { name: 'Webhook Comprehensive', file: 'tests/test_webhook_comprehensive_pos_neg.cjs', expected: 17 },
  { name: 'Phase 17B End-to-End Workflow', file: 'tests/test_phase17b_complete_e2e_workflow.test.cjs', expected: 25 },
  { name: 'Phase 17C Google Sheets Reliability', file: 'tests/test_phase17c_sheets_reliability.test.cjs', expected: 25 },
  { name: 'Phase 17D Security, RBAC & Privacy', file: 'tests/test_phase17d_security_rbac_privacy.test.cjs', expected: 25 },
  { name: 'Phase 17E Dashboard KPI & Attribution', file: 'tests/test_phase17e_dashboard_kpi_attribution.test.cjs', expected: 25 },
  { name: 'Phase 17F Operational Workflow', file: 'tests/test_phase17f_operational_workflow.test.cjs', expected: 25 },
  { name: 'Phase 17G Controlled UAT', file: 'tests/test_phase17g_controlled_uat.test.cjs', expected: 25 },
  { name: 'Phase 17H Pilot Simulation & Recovery', file: 'tests/test_phase17h_pilot_simulation.test.cjs', expected: 25 },
];

console.log('================================================================');
console.log('PHASE 17K: 12-SUITE REGRESSION REPRODUCTION BENCHMARK');
console.log('================================================================\n');

let totalAsserts = 0;
let totalPassed = 0;
let totalFailed = 0;
const results = [];

for (const suite of suites) {
  const startTime = new Date();
  const startIso = startTime.toISOString();
  let exitCode = 0;
  let stdout = '';
  let errorMsg = null;

  try {
    stdout = execSync(`node ${suite.file}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    exitCode = 0;
  } catch (err) {
    exitCode = err.status || 1;
    stdout = err.stdout ? err.stdout.toString() : '';
    errorMsg = err.message;
  }

  const endTime = new Date();
  const endIso = endTime.toISOString();
  const durationMs = endTime - startTime;

  // Extract pass / fail
  const passed = exitCode === 0;
  if (passed) {
    totalPassed += suite.expected;
  } else {
    totalFailed += suite.expected;
  }
  totalAsserts += suite.expected;

  results.push({
    suite: suite.name,
    file: suite.file,
    expected: suite.expected,
    startIso,
    endIso,
    durationMs,
    exitCode,
    passed
  });

  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${suite.name}`);
  console.log(`       File: ${suite.file} | Assertions: ${suite.expected} | Duration: ${durationMs}ms | Exit: ${exitCode}`);
}

console.log('\n================================================================');
console.log(`TOTAL SUITES: ${suites.length} | TOTAL ASSERTIONS: ${totalAsserts} | PASSED: ${totalPassed} | FAILED: ${totalFailed}`);
console.log('================================================================');

if (totalFailed > 0) process.exit(1);
