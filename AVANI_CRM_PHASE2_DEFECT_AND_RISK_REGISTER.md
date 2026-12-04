# AVANI AI CRM — PHASE 2: DEFECT AND RISK REGISTER

**Date:** 2026-12-04  

| ID | Area | Severity | Description | Status / Mitigation |
|----|------|----------|-------------|---------------------|
| R-01 | Working Tree | Medium | Multiple modified and untracked files on `release/apr009-crm-hardening` | Verify via `tsc`, `lint`, `build`, and test suites before committing |
| R-02 | Live Writes | Low (Mitigated) | `GOOGLE_SHEETS_LIVE_WRITES_AUTHORIZED=false` locally | In-memory overlay active; D5 isolated rehearsal passed 4/4 |
| R-03 | Secrets | Low (Mitigated) | `.env.local` present on disk | Excluded by `.gitignore`; must verify `git status` before commit |
| R-04 | Legacy Routes | Low | Webhook/test routes (`/api/test-omnidim`, `/api/forensic-test`) exist | Keep intact unless proven broken; do not break existing test suites |
