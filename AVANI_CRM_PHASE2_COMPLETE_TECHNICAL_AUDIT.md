# AVANI AI CRM — PHASE 2: COMPLETE TECHNICAL AUDIT

**Date:** 2026-12-04  
**Scope:** AVANI LOAN SERVICES ONLY (Google Sheets + Apps Script Gateway, Gemini AI, WhatsApp outbound disabled).

---

## 1. Architecture Overview
- **Frontend:** Next.js `16.4.6` App Router (`src/app/`), 37 page routes covering CRM (`/crm`, `/leads`, `/contacts`, `/tasks`, `/inbox`, `/campaigns`, `/broadcasts`, `/attribution`, `/settings`) and public/info pages (`/`, `/enquiry`, `/services`, `/about`, `/contact`, `/login`).
- **Backend API:** 50+ Next.js Route Handlers under `src/app/api/` covering auth (`/api/auth/*`), leads & applications (`/api/leads/*`), contacts (`/api/contacts/*`), campaigns & broadcasts (`/api/campaigns/*`, `/api/broadcasts/*`), lenders (`/api/lenders`), dashboard metrics (`/api/dashboard/metrics`), health/diagnostics (`/api/health`, `/api/diagnostics`), and webhooks.
- **Persistence Layer:** Google Sheets via Apps Script Gateway (`src/lib/google-sheets/gateway.gs`, `src/lib/google-sheets/google-sheets-client.ts`, `src/lib/google-sheets/u7-write-guard.ts`).
  - Canonical 9-tab structure (`EXPECTED_TABS`).
  - HMAC-SHA256 request signing + `ALLOWED_SPREADSHEET_ID` + `LockService`.
  - Local in-memory overlay (`shouldUseIsolatedGatewayOverlay()`) when `GOOGLE_SHEETS_LIVE_WRITES_AUTHORIZED !== 'true'`.
- **AI & Messaging:** Gemini-only AI (`src/lib/ai-agent.ts`, `src/lib/ai-qualification.ts`); WhatsApp outbound dispatch disabled (`WHATSAPP_DISPATCH_ENABLED` off).

---

## 2. Security & Compliance Controls
- **Authentication & RBAC:** Session-based auth (`src/lib/auth.ts`, `src/lib/auth-store.ts`), verified by `tests/test_phase18h_s_role_permissions.test.cjs` and `tests/test_phase18h_t_role_security.test.cjs`.
- **DPDP Consent:** Enforced on `POST /api/leads` (`403` on deny).
- **Gateway Write Guard:** `validateU7WriteGuard` wired into `dispatchGatewayRequest` prevents unauthorized live writes.
- **Git & Secret Hygiene:** `.gitignore` excludes `.env`, `.env.*`, `*.env` (except `.env.example` / `.env.staging.example`).
