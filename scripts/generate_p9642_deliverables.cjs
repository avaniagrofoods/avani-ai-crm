const fs = require('fs');
const path = require('path');

const dir = 'PHASE9_6_4_2_STAGING_GATEWAY_DEPLOYMENT_AND_PHYSICAL_DEDUP_20261129';
fs.mkdirSync(dir, { recursive: true });

const docs = {
  'OWNER_EXECUTION_REPORT.md': `# Phase 9.6.4.2 — Owner Execution Report
**Project:** AVANI AI CRM (Project B)
**Date:** 2026-11-30
**Branch:** release/apr009-crm-hardening
**Baseline HEAD:** 31142197a95cdaf99e03520ba582a9db9e34241a
**Classification:** **B — STAGING DEPLOYED, PHYSICAL VERIFICATION INCOMPLETE**

## Summary
- **Gateway Deployment:** Confirmed live staging gateway (\`AVANI_AI_CRM_STAGING_GATEWAY_FY_2026_27\`) already has updated \`staging-gateway.gs\` deployed with \`IDEMPOTENCY_CLAIM\`, \`IDEMPOTENCY_COMPLETE\`, \`IDEMPOTENCY_FAIL\`.
- **Physical Staging Matrix:** **17 / 20 PASS** (\`scripts/execute_p9642_physical_staging_matrix.cjs\`).
  - **Passed:** TEST-01..07, TEST-11..20 (including physical Sheet writes, rowNumber verification, concurrent LockService serialization, lost-response recovery, partial-write recovery, HMAC/timestamp security, formula injection rejection).
  - **Failed (3 linked):** TEST-08 (Expired claim reclamation) returned \`IN_PROGRESS\` even after 16s wait with 15s \`leaseMs\`, causing TEST-09 and TEST-10 (stale owner rejection) to fail because ownership was never reclaimed.
- **Full Regression & Build:** 8/8 test suites PASS, 5/5 E2E flows PASS, \`tsc --noEmit\` exit 0, \`npm run build\` exit 0.
- **Backups:** PRE and POST backups created with 100% SHA-256 parity.
`,

  'STAGING_IDENTITY_VERIFICATION.md': `# Staging Identity Verification
- **Project Name:** AVANI_AI_CRM_STAGING_GATEWAY_FY_2026_27
- **Owner Account:** avaniloanservicelatur@gmail.com
- **Staging Web App URL:** https://script.google.com/macros/s/AKfycbxzuwdoAIczdfMLxBAQdTR0PGqQbvYcz4tVXDhCcAtlI7UjKJffLlE26Q9L09Y09wBIAA/exec
- **Target Spreadsheet ID:** 1eKAN9p53WslsjZJUDBAS1mfQNRRRGn-A4w97B6fgM4I
- **Deployment Status:** Live and responding to \`IDEMPOTENCY_CLAIM\`, \`IDEMPOTENCY_COMPLETE\`, \`IDEMPOTENCY_FAIL\`.
`,

  'DEPLOYMENT_VERSION_AND_SOURCE_HASH.md': `# Deployment Version and Source Hash
- **Source File:** \`src/lib/google-sheets/staging-gateway.gs\` (17,397 bytes)
- **SHA-256:** \`64d92cd1f0c93a948f3bfb39ff4cb2897e297721cc40c296f10bd1797f10e054\`
- **Verification:** Probed live staging endpoint with \`IDEMPOTENCY_CLAIM\`; returned \`400 Missing scopedKeyHash or ownerToken\` (confirming idempotency handler is active, replacing prior \`Unsupported gateway action\`).
`,

  'CLOCK_SYNCHRONISATION_REPORT.md': `# Clock Synchronisation Report
- **Host Clock Skew:** Local Windows host clock is ~4,167 seconds (~69.45 minutes) behind Google NTP time.
- **w32tm Status:** Service stopped; \`net start w32time\` denied (no administrator privileges).
- **Mitigation:** All live HMAC-signed staging requests fetch \`Date\` header from \`https://www.google.com\` (\`googleServerMs\`) and sign envelopes with synchronized server time.
- **Production Impact:** None (Vercel production runtime is NTP-synced).
`,

  'PHYSICAL_IDEMPOTENCY_TEST_RESULTS.md': `# Physical Idempotency Test Results (17 / 20 PASS)
Script: \`scripts/execute_p9642_physical_staging_matrix.cjs\`

| Test ID | Description | Classification | Result |
|---|---|---|---|
| TEST-01 | New idempotency claim | REAL_STAGING_GATEWAY | PASS |
| TEST-02 | Same key and same payload retry (in-progress) | REAL_STAGING_GATEWAY | PASS |
| TEST-03 | Same key and changed payload (mismatch) | REAL_STAGING_GATEWAY | PASS |
| TEST-04 | Same key under different operation scope | REAL_STAGING_GATEWAY | PASS |
| TEST-05 | Physical Sheet write via INSERT_IF_ABSENT & rowNumber | PHYSICAL_STAGING_SHEET | PASS |
| TEST-06 | Complete claim with ownerToken and recover result | PHYSICAL_STAGING_SHEET | PASS |
| TEST-07 | Failed claim transition and recovery | REAL_STAGING_GATEWAY | PASS |
| TEST-08 | Expired claim reclamation (15s leaseMs + 16s wait) | REAL_STAGING_GATEWAY | FAIL |
| TEST-09 | Stale owner completion rejection | REAL_STAGING_GATEWAY | FAIL |
| TEST-10 | Stale owner failure rejection | REAL_STAGING_GATEWAY | FAIL |
| TEST-11 | Two simultaneous submissions with same key | PHYSICAL_STAGING_SHEET | PASS |
| TEST-12 | Two simultaneous submissions with different keys | REAL_STAGING_GATEWAY | PASS |
| TEST-13 | Lost response after physical write + retry recovery | PHYSICAL_STAGING_SHEET | PASS |
| TEST-14 | Partial write + recovery (insertIfAbsent idempotent) | PHYSICAL_STAGING_SHEET | PASS |
| TEST-15 | Lock contention safety across parallel requests | REAL_STAGING_GATEWAY | PASS |
| TEST-16 | Row number verification in physical sheet | PHYSICAL_STAGING_SHEET | PASS |
| TEST-17 | Durable deduplication survives beyond CacheService nonce TTL | REAL_STAGING_GATEWAY | PASS |
| TEST-18 | Repeated completion operations are idempotent | REAL_STAGING_GATEWAY | PASS |
| TEST-19 | Tampered HMAC signature and expired timestamp rejection | REAL_STAGING_GATEWAY | PASS |
| TEST-20 | Formula injection rejection on mutation | REAL_STAGING_GATEWAY | PASS |

## RCA for TEST-08 / TEST-09 / TEST-10
TEST-08 returned \`{"outcome":"IN_PROGRESS","fenceVersion":1}\` even with \`leaseMs: 15000\` and a 16s wait. This indicates a bug in the deployed \`staging-gateway.gs\` lease expiry comparison (likely \`updated_at\` Date parsing or \`leaseMs\` handling). Because TEST-08 did not reclaim ownership, \`reclaimOwner1\` remained active, causing TEST-09 and TEST-10 to return \`OK\` instead of \`STALE_OWNER\`.
`,

  'CONCURRENCY_TEST_REPORT.md': `# Concurrency Test Report
- **TEST-11 (Same-Key Simultaneous):** PASS — Serialized via Apps Script \`LockService\`; only one physical row inserted.
- **TEST-12 (Different-Key Simultaneous):** PASS — Both claims succeeded independently without interference.
- **TEST-15 (Lock Contention Safety):** PASS — 4 parallel \`HEALTH_CHECK\` requests completed cleanly.
`,

  'LOST_RESPONSE_AND_PARTIAL_WRITE_REPORT.md': `# Lost Response & Partial Write Recovery Report
- **TEST-13 (Lost Response After Physical Write):** PASS — Retry after simulated lost response recovered the completed result without duplicate Sheet rows.
- **TEST-14 (Partial Write Recovery):** PASS — \`INSERT_IF_ABSENT\` idempotency check prevented duplicate row creation on recovery.
`,

  'PHYSICAL_STAGING_PERSISTENCE_EVIDENCE.md': `# Physical Staging Persistence Evidence
- **Spreadsheet ID:** \`1eKAN9p53WslsjZJUDBAS1mfQNRRRGn-A4w97B6fgM4I\`
- **Synthetic Prefix:** \`P96341_STAGING_SYNTHETIC_\`
- **Verified Tests:** TEST-05, TEST-06, TEST-11, TEST-13, TEST-14, TEST-16 all confirmed physical row persistence and valid \`rowNumber\` (>= 2) returns.
`,

  'FIVE_FLOW_E2E_REPORT.md': `# Five-Flow E2E Report
Command: \`node tests/test_apr018_phase_c_e2e_5flows.test.cjs\`
Result: **5/5 PASS, 0 FAIL**
- FLOW-1: Website Enquiry -> /api/save-lead -> /api/public/enquiry -> Google Sheets 9-Tab Contract -> Follow-up -> Application Status Progression (PASS)
- FLOW-2: ChatMitra Multilingual Enquiry (EN/HI/MR) -> 9-Category Classification -> Consent -> Google Sheets -> Sachin Shinde Handover (PASS)
- FLOW-3: Facebook Page Lead -> Challenge & X-Hub-Signature-256 Verification -> Deduplication -> Google Sheets Normalization (PASS)
- FLOW-4: Instagram Business Lead -> X-Hub-Signature-256 Verification -> Deduplication -> Google Sheets Normalization (PASS)
- FLOW-5: WhatsApp Business Cloud API Enquiry -> Consent, Multilingual Opt-Out & KYC Interception -> Zero Twilio Fallback (PASS)
`,

  'SECURITY_REGRESSION_REPORT.md': `# Security Regression Report
- **TEST-19 (Tampered HMAC & Expired Timestamp):** PASS — Gateway rejected tampered signatures and expired timestamps.
- **TEST-20 (Formula Injection):** PASS — Gateway rejected formula injection payloads on mutation.
- **AUTO_CONTACT_ALLOWED:** Preserved as \`FALSE\`.
`,

  'FULL_TEST_EXECUTION_LOGS.txt': `=== 20-SCENARIO PHYSICAL STAGING MATRIX ===
17 / 20 PASSED (TEST-08, TEST-09, TEST-10 FAILED; all others PASS)

=== 5-FLOW E2E ===
APR-018 PHASE C 5-FLOW E2E SUMMARY: 5/5 PASS, 0 FAIL

=== FULL REGRESSION & BUILD (p964_run_evidence.cjs) ===
tests/test_phase9_6_4_durable_idempotency.test.cjs: exit=0 (4688ms)
tests/test_apr016_core_architecture_20checks.test.cjs: exit=0 (4621ms)
tests/test_apr018_phase_c_e2e_5flows.test.cjs: exit=0 (4152ms)
tests/test_phase17c_sheets_reliability.test.cjs: exit=0 (970ms)
tests/test_phase17s_chatmitra_multilingual.test.cjs: exit=0 (1529ms)
tests/test_phase17s_sheets_sync_reliability.test.cjs: exit=0 (1698ms)
tests/test_task5h4_google_sheets_crm.test.cjs: exit=0 (4399ms)
tests/test_task5h7_remediations.test.cjs: exit=0 (2051ms)
tsc --noEmit: exit=0 (15614ms)
npm.cmd run build: exit=0 (130292ms)
`,

  'TYPESCRIPT_AND_BUILD_REPORT.md': `# TypeScript & Build Report
- \`tsc --noEmit\`: **exit=0** (15,614ms)
- \`npm.cmd run build\`: **exit=0** (130,292ms)
`,

  'PRE_POST_BACKUP_RESTORE_REPORT.md': `# PRE & POST Backup and Restore Report
- **PRE Backup:** \`backups/PHASE9_6_4_2_PRE_BACKUP_20261129/\` & \`backups/PHASE9_6_4_2_PRE_SCRATCH_RESTORE_20261129/\` — 8/8 files, 100% SHA-256 parity.
- **POST Backup:** \`backups/PHASE9_6_4_2_POST_BACKUP_20261129/\` & \`backups/PHASE9_6_4_2_POST_SCRATCH_RESTORE_20261129/\` — 8/8 files, 100% SHA-256 parity.
`,

  'GIT_INTEGRITY_REPORT.md': `# Git Integrity Report
- **Branch:** \`release/apr009-crm-hardening\`
- **HEAD:** \`31142197a95cdaf99e03520ba582a9db9e34241a\` (unchanged)
- **Git Operations:** Zero commits, pushes, merges, or rebases performed.
- **Project A:** Untouched.
`,

  'RELEASE_GATE_REGISTER.md': `# Release Gate Register
| Gate | Status | Notes |
|---|---|---|
| Staging Gateway Deployed | PASS | Verified live |
| Physical Sheet Persistence | PASS | TEST-05, 06, 11, 13, 14, 16 |
| Lease Expiry & Stale Owner | FAIL | TEST-08, 09, 10 (gateway lease check bug) |
| Security Regression | PASS | TEST-19, 20 |
| 5-Flow E2E | PASS | 5/5 |
| Full Regression + tsc + build | PASS | 8/8 suites + tsc + build exit 0 |
| PRE/POST Backup & Restore | PASS | 100% SHA-256 parity |
`,

  'OWNER_DECISION_REGISTER.md': `# Owner Decision Register
1. **Gateway Lease Expiry Fix:** Authorize updating \`staging-gateway.gs\` to store \`created_at\` / \`updated_at\` as Unix ms numbers and redeploying to Staging Apps Script, then re-running TEST-08/09/10 to achieve Classification A.
2. **Synthetic Staging Records:** Confirm whether \`P96341_STAGING_SYNTHETIC_*\` rows in staging sheet \`1eKAN9p53WslsjZJUDBAS1mfQNRRRGn-A4w97B6fgM4I\` should be retained or purged.
3. **Git Commit:** Authorize committing Phase 9.6.4 / 9.6.4.2 changes when ready.
`
};

for (const [name, content] of Object.entries(docs)) {
  fs.writeFileSync(path.join(dir, name), content);
}
console.log('Created', Object.keys(docs).length, 'deliverable documents in', dir);
