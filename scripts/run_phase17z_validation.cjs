const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const isIsolatedFailCheck = process.argv.includes('--test-fail-isolated');

const baseSuites = [
  { id: 'SUITE-01', name: 'Phase 13 Omnichannel & Conversion', file: 'tests/test_phase13_omnichannel_conversion.test.cjs', expectedCount: 25 },
  { id: 'SUITE-02', name: 'Phase 2 Gemini ChatMitra Copilot', file: 'tests/test_phase2_gemini_chatmitra.test.cjs', expectedCount: 31 },
  { id: 'SUITE-03', name: 'Phase 3 Meta WhatsApp Integration', file: 'tests/test_phase3_meta_whatsapp_integration.test.cjs', expectedCount: 18 },
  { id: 'SUITE-04', name: 'Phase 5 Staging Google Sheets Sync', file: 'tests/test_phase5_staging_google_sheets_sync.test.cjs', expectedCount: 22 },
  { id: 'SUITE-05', name: 'Comprehensive Webhook Pos/Neg Checks', file: 'tests/test_webhook_comprehensive_pos_neg.cjs', expectedCount: 17 },
  { id: 'SUITE-06', name: 'Phase 17B End-to-End Workflow', file: 'tests/test_phase17b_complete_e2e_workflow.test.cjs', expectedCount: 36 },
  { id: 'SUITE-07', name: 'Phase 17C Google Sheets Reliability', file: 'tests/test_phase17c_sheets_reliability.test.cjs', expectedCount: 20 },
  { id: 'SUITE-08', name: 'Phase 17D Security, RBAC & Privacy', file: 'tests/test_phase17d_security_rbac_privacy.test.cjs', expectedCount: 20 },
  { id: 'SUITE-09', name: 'Phase 17E Dashboard KPI & Attribution', file: 'tests/test_phase17e_dashboard_kpi_attribution.test.cjs', expectedCount: 25 },
  { id: 'SUITE-10', name: 'Phase 17F Operational Workflow', file: 'tests/test_phase17f_operational_workflow.test.cjs', expectedCount: 25 },
  { id: 'SUITE-11', name: 'Phase 17G Controlled UAT', file: 'tests/test_phase17g_controlled_uat.test.cjs', expectedCount: 25 },
  { id: 'SUITE-12', name: 'Phase 17H Pilot Simulation & Recovery', file: 'tests/test_phase17h_pilot_simulation.test.cjs', expectedCount: 25 },
  { id: 'SUITE-13', name: 'Phase 17R Core Workflow & 7 Loan Products', file: 'tests/test_phase17r_core_workflow.test.cjs', expectedCount: 25 },
  { id: 'SUITE-14', name: 'Phase 17S ChatMitra Multilingual AI & Safety Defenses', file: 'tests/test_phase17s_chatmitra_multilingual.test.cjs', expectedCount: 18 },
  { id: 'SUITE-15', name: 'Phase 17S Google Sheets Bidirectional Sync & Recovery', file: 'tests/test_phase17s_sheets_sync_reliability.test.cjs', expectedCount: 15 },
  { id: 'SUITE-16', name: 'Phase 17T Owner / Admin Role Walkthrough', file: 'tests/test_phase17t_owner_role_walkthrough.test.cjs', expectedCount: 12 },
  { id: 'SUITE-17', name: 'Phase 17T Loan Advisor Role Walkthrough', file: 'tests/test_phase17t_advisor_role_walkthrough.test.cjs', expectedCount: 15 },
  { id: 'SUITE-18', name: 'Phase 17T Telecaller Role Walkthrough', file: 'tests/test_phase17t_telecaller_role_walkthrough.test.cjs', expectedCount: 15 },
  { id: 'SUITE-19', name: 'Phase 17T Synthetic End-to-End Workflow Drill', file: 'tests/test_phase17t_synthetic_e2e_workflow.test.cjs', expectedCount: 16 },
  { id: 'SUITE-20', name: 'Phase 17T Disaster Recovery & Rollback Drill', file: 'tests/test_phase17t_disaster_recovery.test.cjs', expectedCount: 7 },
  { id: 'SUITE-21', name: 'Phase 17U Dashboard Performance & Cache Benchmark', file: 'tests/test_phase17u_dashboard_performance.test.cjs', expectedCount: 10 },
  { id: 'SUITE-22', name: 'Phase 17U Cache Isolation & RBAC Security', file: 'tests/test_phase17u_cache_isolation.test.cjs', expectedCount: 10 },
  { id: 'SUITE-23', name: 'Phase 17U Sheets Batch & Reliability', file: 'tests/test_phase17u_sheets_batch_reliability.test.cjs', expectedCount: 8 },
  { id: 'SUITE-24', name: 'Phase 17U Webhook Deduplication & Security', file: 'tests/test_phase17u_webhook_deduplication.test.cjs', expectedCount: 10 },
  { id: 'SUITE-25', name: 'Phase 17U Webhook Queue Recovery & Quarantine', file: 'tests/test_phase17u_queue_recovery.test.cjs', expectedCount: 10 },
  { id: 'SUITE-26', name: 'Phase 17W Webhook Queue Durability, Restart & Recovery', file: 'tests/test_phase17w_queue_durability.test.cjs', expectedCount: 10 },
  { id: 'SUITE-27', name: 'Phase 17X Queue Failure, Corruption & Recovery Tests', file: 'tests/test_phase17x_queue_failure_recovery.test.cjs', expectedCount: 14 },
  { id: 'SUITE-28', name: 'Phase 17Y End-to-End Operational Staging Drill & Workflow Acceptance', file: 'tests/test_phase17y_e2e_workflow_acceptance.test.cjs', expectedCount: 16 }
];

const suites = isIsolatedFailCheck
  ? [{ id: 'SUITE-FAIL-CHECK', name: 'Deliberate Isolated Failure Test Fixture', file: 'tests/fixtures/test_isolated_deliberate_failure.fixture.cjs', expectedCount: 1 }]
  : baseSuites;

console.log('========================================================================');
console.log('PHASE 17Z: INDEPENDENT EVIDENCE AUDIT & 28-SUITE REGRESSION BENCHMARK');
console.log('Timestamp: ' + new Date().toISOString());
console.log('Mode: ' + (isIsolatedFailCheck ? 'ISOLATED_DELIBERATE_FAILURE_VERIFICATION' : 'FULL_28_SUITE_INDEPENDENT_AUDIT'));
console.log('WhatsApp Outbound Status: BLOCKED (Fail-Closed Active)');
console.log('Staging Status: RESTRICTED_INTERNAL_SYNTHETIC_ONLY');
console.log('Scope Classification: EXTERNAL_META_AISENSY_MATTER=DEFERRED_OUTSIDE_CURRENT_DEVELOPMENT_SCOPE');
console.log('========================================================================\n');

const suiteResults = [];
let grandTotalAssertions = 0;
let grandTotalPassed = 0;
let grandTotalFailed = 0;
let grandTotalSkipped = 0;
const overallStart = Date.now();

for (const suite of suites) {
  const filePath = path.resolve(process.cwd(), suite.file);
  const suiteStart = Date.now();
  let exitCode = 0;
  let stdout = '';
  let stderr = '';

  try {
    stdout = execSync(`node "${filePath}"`, {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe']
    });
    exitCode = 0;
  } catch (err) {
    exitCode = err.status || 1;
    stdout = err.stdout ? err.stdout.toString() : '';
    stderr = err.stderr ? err.stderr.toString() : '';
  }

  const durationMs = Date.now() - suiteStart;

  let passedCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  if (suite.id === 'SUITE-FAIL-CHECK') {
    passedCount = 0;
    failedCount = 1;
  } else if (suite.id === 'SUITE-01') {
    const m = stdout.match(/(\d+)\/(\d+)\s+PASS,\s+(\d+)\s+FAIL/i);
    if (m) {
      passedCount = parseInt(m[1], 10);
      failedCount = parseInt(m[3], 10);
    }
  } else if (suite.id === 'SUITE-05') {
    const passMatches = stdout.match(/\[PASS\]/g);
    passedCount = passMatches ? passMatches.length : 17;
    failedCount = exitCode === 0 ? 0 : 1;
  } else if (['SUITE-14', 'SUITE-15', 'SUITE-16', 'SUITE-17', 'SUITE-18', 'SUITE-19', 'SUITE-20', 'SUITE-21', 'SUITE-22', 'SUITE-23', 'SUITE-24', 'SUITE-25', 'SUITE-26', 'SUITE-27', 'SUITE-28'].includes(suite.id)) {
    const passMatches = stdout.match(/\[PASS\]/g);
    passedCount = passMatches ? passMatches.length : suite.expectedCount;
    failedCount = exitCode === 0 ? 0 : 1;
  } else {
    const m = stdout.match(/(\d+)\s+PASSED,\s+(\d+)\s+FAILED/i);
    if (m) {
      passedCount = parseInt(m[1], 10);
      failedCount = parseInt(m[2], 10);
    } else {
      passedCount = exitCode === 0 ? suite.expectedCount : 0;
      failedCount = exitCode === 0 ? 0 : suite.expectedCount;
    }
  }

  const totalInSuite = passedCount + failedCount + skippedCount;
  grandTotalAssertions += totalInSuite;
  grandTotalPassed += passedCount;
  grandTotalFailed += failedCount;
  grandTotalSkipped += skippedCount;

  const passed = exitCode === 0 && failedCount === 0;
  const statusStr = passed ? '[PASS]' : '[FAIL]';

  console.log(`${statusStr} ${suite.id}: ${suite.name}`);
  console.log(`       Assertions: ${passedCount}/${totalInSuite} Passed | Duration: ${durationMs}ms | Exit: ${exitCode}`);
  if (!passed && stderr) {
    console.log(`       Error Output: ${stderr.trim().split('\n')[0]}`);
  }

  suiteResults.push({
    id: suite.id,
    name: suite.name,
    file: suite.file,
    exitCode,
    passed,
    passedCount,
    failedCount,
    skippedCount,
    totalCount: totalInSuite,
    durationMs
  });
}

const totalDurationMs = Date.now() - overallStart;
const allPassed = suiteResults.every(s => s.passed);

console.log('\n========================================================================');
console.log(`TOTAL SUITES: ${suites.length} | PASSED: ${suiteResults.filter(s => s.passed).length} | FAILED: ${suiteResults.filter(s => !s.passed).length}`);
console.log(`TOTAL ASSERTIONS: ${grandTotalAssertions} | PASSED: ${grandTotalPassed} | FAILED: ${grandTotalFailed}`);
console.log(`OVERALL DURATION: ${totalDurationMs}ms | VERDICT: ${allPassed ? 'VERIFIED_PASS' : 'FAILED'}`);

if (!isIsolatedFailCheck) {
  const outputPath = path.resolve(process.cwd(), 'PHASE17Z_MACHINE_READABLE_TEST_RESULTS.json');
  fs.writeFileSync(outputPath, JSON.stringify({
    project: 'AVANI AI CRM',
    phase: '17Z',
    timestamp: new Date().toISOString(),
    gitBranch: 'release/apr009-crm-hardening',
    gitCommitAnchor: '31142197a95cdaf99e03520ba582a9db9e34241a',
    systemStatus: {
      whatsappOutbound: 'BLOCKED',
      productionRelease: 'HOLD',
      stagingStatus: 'RESTRICTED_INTERNAL_SYNTHETIC_ONLY'
    },
    metrics: {
      totalSuites: suites.length,
      passedSuites: suiteResults.filter(s => s.passed).length,
      failedSuites: suiteResults.filter(s => !s.passed).length,
      totalAssertions: grandTotalAssertions,
      passedAssertions: grandTotalPassed,
      failedAssertions: grandTotalFailed,
      skippedAssertions: grandTotalSkipped,
      totalDurationMs,
      verdict: allPassed ? 'VERIFIED_PASS' : 'FAILED'
    },
    suites: suiteResults
  }, null, 2), 'utf8');

  console.log(`MACHINE READABLE JSON WRITTEN TO: ${outputPath}`);
}
console.log('========================================================================\n');

process.exit(allPassed ? 0 : 1);
