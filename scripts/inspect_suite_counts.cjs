const fs = require('fs');
const { execSync } = require('child_process');

const files = [
  'tests/test_phase13_omnichannel_conversion.test.cjs',
  'tests/test_phase2_gemini_chatmitra.test.cjs',
  'tests/test_phase3_meta_whatsapp_integration.test.cjs',
  'tests/test_phase5_staging_google_sheets_sync.test.cjs',
  'tests/test_webhook_comprehensive_pos_neg.cjs',
  'tests/test_phase17b_complete_e2e_workflow.test.cjs',
  'tests/test_phase17c_sheets_reliability.test.cjs',
  'tests/test_phase17d_security_rbac_privacy.test.cjs',
  'tests/test_phase17e_dashboard_kpi_attribution.test.cjs',
  'tests/test_phase17f_operational_workflow.test.cjs',
  'tests/test_phase17g_controlled_uat.test.cjs',
  'tests/test_phase17h_pilot_simulation.test.cjs'
];

let sum = 0;
files.forEach(f => {
  const out = execSync(`node ${f}`).toString();
  const lines = out.split('\n').filter(l => l.includes('PASS') || l.includes('Summary') || l.includes('SUMMARY'));
  const summaryLine = lines[lines.length - 1] || '';
  console.log(`${f} -> ${summaryLine.trim()}`);
});
