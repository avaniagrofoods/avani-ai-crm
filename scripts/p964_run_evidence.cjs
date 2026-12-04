// scripts/p964_run_evidence.cjs — Runs Phase 9.6.4 suite, Project B regressions, tsc --noEmit, and next build
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const B = path.join(__dirname, '..');
const OUT = path.join(B, 'PHASE9_6_4_PROJECT_B_DURABLE_DEDUP_STAGING_20261129');
fs.mkdirSync(OUT, { recursive: true });

const SUITES = [
  'tests/test_phase9_6_4_durable_idempotency.test.cjs',
  'tests/test_apr016_core_architecture_20checks.test.cjs',
  'tests/test_apr018_phase_c_e2e_5flows.test.cjs',
  'tests/test_phase17c_sheets_reliability.test.cjs',
  'tests/test_phase17s_chatmitra_multilingual.test.cjs',
  'tests/test_phase17s_sheets_sync_reliability.test.cjs',
  'tests/test_task5h4_google_sheets_crm.test.cjs',
  'tests/test_task5h7_remediations.test.cjs'
];

const logs = [];
const results = [];
let allOk = true;

for (const f of SUITES) {
  const t0 = performance.now();
  const res = spawnSync(process.execPath, [f], { cwd: B, encoding: 'utf8', maxBuffer: 1 << 26 });
  const ms = Math.round(performance.now() - t0);
  const out = (res.stdout || '') + (res.stderr ? '\n[STDERR]\n' + res.stderr : '');
  logs.push(`=== COMMAND: node ${f} | ExitCode: ${res.status} | DurationMs: ${ms} ===\n${out}\n`);
  if (res.status !== 0) allOk = false;
  results.push({ file: f, exitCode: res.status, durationMs: ms, status: res.status === 0 ? 'PASS' : 'FAIL' });
  console.log(`${f}: exit=${res.status} (${ms}ms)`);
}

// TypeScript check
const t0 = performance.now();
const tsc = spawnSync('npx.cmd', ['tsc', '--noEmit'], { cwd: B, encoding: 'utf8', shell: true, maxBuffer: 1 << 26 });
const tscMs = Math.round(performance.now() - t0);
logs.push(`=== COMMAND: npx.cmd tsc --noEmit | ExitCode: ${tsc.status} | DurationMs: ${tscMs} ===\n${tsc.stdout || ''}\n${tsc.stderr || ''}\n`);
console.log(`tsc --noEmit: exit=${tsc.status} (${tscMs}ms)`);
if (tsc.status !== 0) allOk = false;

// Next build (compile only, never deploy)
const b0 = performance.now();
const bld = spawnSync('npm.cmd', ['run', 'build'], { cwd: B, encoding: 'utf8', shell: true, maxBuffer: 1 << 26 });
const bMs = Math.round(performance.now() - b0);
logs.push(`=== COMMAND: npm.cmd run build | ExitCode: ${bld.status} | DurationMs: ${bMs} ===\n${bld.stdout || ''}\n${bld.stderr || ''}\n`);
console.log(`npm.cmd run build: exit=${bld.status} (${bMs}ms)`);
if (bld.status !== 0) allOk = false;

fs.writeFileSync(path.join(OUT, 'PHASE9_6_4_TEST_EXECUTION_LOGS.txt'), logs.join('\n'), 'utf8');
fs.writeFileSync(path.join(OUT, '_p964_run_summary.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  results,
  tsc: { exitCode: tsc.status, durationMs: tscMs },
  build: { exitCode: bld.status, durationMs: bMs, durationSec: Number((bMs / 1000).toFixed(2)) },
  allOk
}, null, 2));

if (!allOk) process.exit(1);
