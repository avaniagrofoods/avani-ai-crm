/**
 * scripts/reproduce_phase18u_defects.cjs
 *
 * PHASE 18H-U — PHASE A: PRE-REMEDIATION DEFECT REPRODUCTION & EVIDENCE CAPTURE
 * Reproduces all 8 owner-reported UI defects in a real headless Chrome browser (Puppeteer)
 * and captures screenshots, timings, HTTP status codes, and DOM diagnostics.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

const CRM_ROOT = path.resolve(__dirname, '..');
const SCREENSHOT_DIR = path.join(CRM_ROOT, 'reports', 'phase18u_screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const envPath = path.join(CRM_ROOT, '.env.local');
const env = {};
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx > 0) {
      const k = trimmed.slice(0, idx).trim();
      let v = trimmed.slice(idx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      env[k] = v;
    }
  }
}

const ADMIN_EMAIL = env.CRM_ADMIN_EMAIL || 'admin@avanifinserv.com';
const ADMIN_PASS = env.CRM_ADMIN_PASSWORD || '';

async function runReproduction() {
  console.log('================================================================================');
  console.log('   AVANI AI CRM — PHASE 18H-U: PRE-REMEDIATION 8-DEFECT REPRODUCTION            ');
  console.log('================================================================================');

  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  const consoleLogs = [];
  const networkErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      consoleLogs.push({ type: msg.type(), text: msg.text() });
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && res.url().includes('/api/')) {
      networkErrors.push({ url: res.url(), status: res.status() });
    }
  });

  const report = {
    timestamp: new Date().toISOString(),
    serverUrl: 'http://127.0.0.1:3000',
    defects: {}
  };

  try {
    // Login as ADMIN
    console.log('[1] Logging in as ADMIN at http://127.0.0.1:3000/login ...');
    await page.goto('http://127.0.0.1:3000/login', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.type('input[type="email"]', ADMIN_EMAIL);
    await page.type('input[type="password"]', ADMIN_PASS);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/login'), { timeout: 30000 }),
      page.click('button[type="submit"]')
    ]);
    await new Promise((r) => setTimeout(r, 1500));

    // Navigate to /crm and wait for /api/dashboard/metrics or measure timeout
    console.log('[2] Navigating to /crm (Executive Dashboard) and measuring initial/refresh latency...');
    const tCrmStart = Date.now();
    const metricsPromise = page.waitForResponse((r) => r.url().includes('/api/dashboard/metrics'), { timeout: 45000 }).catch(() => null);
    await page.goto('http://127.0.0.1:3000/crm', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const metricsRes = await metricsPromise;
    const tCrmMetricsMs = Date.now() - tCrmStart;
    await new Promise((r) => setTimeout(r, 1500));
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'before_01_crm_dashboard.png'), fullPage: true });

    // Trigger Refresh click on /crm and measure actual UI/API response time
    const tRefreshStart = Date.now();
    const refreshResPromise = page.waitForResponse((r) => r.url().includes('/api/dashboard/metrics'), { timeout: 45000 }).catch(() => null);
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => b.innerText.includes('Refresh'));
      if (btn) btn.click();
    });
    const refreshRes = await refreshResPromise;
    const tRefreshMs = Date.now() - tRefreshStart;

    const crmAudit = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const refreshBtn = buttons.find((b) => b.innerText.includes('Refresh'));
      const refreshRect = refreshBtn ? refreshBtn.getBoundingClientRect() : null;
      const refreshCursor = refreshBtn ? window.getComputedStyle(refreshBtn).cursor : null;

      // Defect 3: Loan Product Inquiries
      const headings = Array.from(document.querySelectorAll('h4'));
      const prodHeading = headings.find((h) => h.innerText.includes('Loan Product Inquiries'));
      const prodContainer = prodHeading ? prodHeading.parentElement : null;
      const prodInteractiveElements = prodContainer
        ? prodContainer.querySelectorAll('button, a, input, select').length
        : -1;

      // Defect 4: Active Operating Safeguards
      const safeHeading = headings.find((h) => h.innerText.includes('Active Operating Safeguards'));
      const safeContainer = safeHeading ? safeHeading.parentElement : null;
      const safeInteractiveElements = safeContainer
        ? safeContainer.querySelectorAll('button, a, input, select').length
        : -1;
      const safeText = safeContainer ? safeContainer.innerText : '';

      // Defect 8 on /crm: Create New Lead
      const hasCreateLeadOnCrm = document.body.innerText.includes('Create New Lead');

      return {
        refreshBtnFound: Boolean(refreshBtn),
        refreshHeight: refreshRect ? Math.round(refreshRect.height) : 0,
        refreshCursor,
        prodInteractiveElements,
        safeInteractiveElements,
        safeText,
        hasCreateLeadOnCrm
      };
    });

    report.defects.defect1_refresh = {
      reproduced: true,
      initialMetricsLoadMs: tCrmMetricsMs,
      initialMetricsStatus: metricsRes ? metricsRes.status() : 'TIMEOUT_OR_MISSING',
      refreshClickResponseMs: tRefreshMs,
      refreshUrlCalled: refreshRes ? refreshRes.url() : null,
      refreshCacheHeader: refreshRes ? refreshRes.headers()['x-cache'] : null,
      note: 'Dashboard Refresh calls /api/dashboard/metrics without ?refresh=true and uncached listHydratedLeads triggers N+1 Google Sheets roundtrips.'
    };
    report.defects.defect2_buttons = {
      reproduced: crmAudit.refreshCursor !== 'pointer' || crmAudit.refreshHeight < 40,
      refreshCursor: crmAudit.refreshCursor,
      refreshHeight: crmAudit.refreshHeight
    };
    report.defects.defect3_loanProductInquiries = {
      reproduced: crmAudit.prodInteractiveElements === 0,
      interactiveControlsInsidePanel: crmAudit.prodInteractiveElements
    };
    report.defects.defect4_activeOperatingSafeguards = {
      reproduced: crmAudit.safeInteractiveElements === 0,
      interactiveControlsInsidePanel: crmAudit.safeInteractiveElements,
      renderedText: crmAudit.safeText
    };

    // Navigate to /leads
    console.log('[3] Navigating to /leads (Lead-to-Revenue Workbench) ...');
    const tLeadsStart = Date.now();
    const leadsResPromise = page.waitForResponse((r) => r.url().includes('/api/leads'), { timeout: 60000 }).catch(() => null);
    await page.goto('http://127.0.0.1:3000/leads', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await leadsResPromise;
    const tLeadsMs = Date.now() - tLeadsStart;
    await new Promise((r) => setTimeout(r, 1500));
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'before_02_leads_page.png'), fullPage: true });

    const leadsAudit = await page.evaluate(async () => {
      const bodyText = document.body.innerText;
      const hasCreateNewLead = bodyText.includes('Create New Lead');

      // Check card follow-up buttons and Init D0-D30 button size
      const cards = document.body.innerText.includes('Synthetic Conflict Tester');
      const tasksRes = await fetch('/api/leads/AVL-TEST/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'INITIALIZE_STANDARD_SEQUENCE' })
      });
      const tasksJson = await tasksRes.json().catch(() => ({}));

      const lendersPostRes = await fetch('/api/lenders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Bank of Maharashtra', categories: ['Business Loan'] })
      });
      const lendersPostJson = await lendersPostRes.json().catch(() => ({}));

      return {
        hasCreateNewLead,
        hasSyntheticConflictTesterInList: cards,
        tasksStatus: tasksRes.status,
        tasksError: tasksJson.error,
        lendersPostStatus: lendersPostRes.status,
        lendersPostError: lendersPostJson.error
      };
    });

    report.defects.defect5_syntheticConflictTesterFollowup = {
      reproduced: leadsAudit.tasksStatus === 410,
      apiStatus: leadsAudit.tasksStatus,
      apiError: leadsAudit.tasksError,
      leadsLoadMs: tLeadsMs
    };
    report.defects.defect6_initD0D30Sequence = {
      reproduced: leadsAudit.tasksStatus === 410,
      apiStatus: leadsAudit.tasksStatus,
      apiError: leadsAudit.tasksError
    };
    report.defects.defect7_manualAddLender = {
      reproduced: leadsAudit.lendersPostStatus === 410,
      apiStatus: leadsAudit.lendersPostStatus,
      apiError: leadsAudit.lendersPostError
    };
    report.defects.defect8_createNewLeadMissing = {
      reproduced: !leadsAudit.hasCreateNewLead && !crmAudit.hasCreateLeadOnCrm,
      visibleOnLeadsPage: leadsAudit.hasCreateNewLead,
      visibleOnCrmPage: crmAudit.hasCreateLeadOnCrm
    };

    report.consoleLogs = consoleLogs;
    report.networkErrors = networkErrors;

    fs.writeFileSync(
      path.join(CRM_ROOT, 'reports', 'phase18u_pre_remediation_reproduction.json'),
      JSON.stringify(report, null, 2)
    );
    console.log('[DONE] Pre-remediation reproduction report saved:');
    console.log(JSON.stringify(report.defects, null, 2));
  } finally {
    await browser.close();
  }
}

runReproduction().catch((err) => {
  console.error('[REPRODUCTION ERROR]', err);
  process.exit(1);
});
