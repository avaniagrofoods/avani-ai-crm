const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'http://127.0.0.1:3000';
function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return {};
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  const out = {};
  for (const line of lines) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) {
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      out[m[1]] = val;
    }
  }
  return out;
}
const envLocal = loadEnvLocal();
const ADMIN_EMAIL = process.env.CRM_ADMIN_EMAIL || envLocal.CRM_ADMIN_EMAIL || 'admin@avaniloans.in';
const ADMIN_PASSWORD = process.env.CRM_ADMIN_PASSWORD || envLocal.CRM_ADMIN_PASSWORD || '';

function findChrome() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

async function run() {
  const results = {
    timestamp: new Date().toISOString(),
    environment: 'LOCAL_TEST_ENVIRONMENT (http://127.0.0.1:3000)',
    checks: {},
    consoleErrors: [],
    failedRequests: []
  };

  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: findChrome(),
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  page.on('console', msg => {
    if (msg.type() === 'error') {
      results.consoleErrors.push(msg.text());
    }
  });
  page.on('requestfailed', req => {
    results.failedRequests.push({ url: req.url(), reason: req.failure()?.errorText });
  });

  try {
    // 1. Login via API in browser context so session cookie is set
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    const loginRes = await page.evaluate(async (email, password) => {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    }, ADMIN_EMAIL, ADMIN_PASSWORD);
    if (loginRes.status !== 200) {
      throw new Error(`Login failed with status ${loginRes.status}: ${JSON.stringify(loginRes.body)}`);
    }
    await page.goto(`${BASE_URL}/crm`, { waitUntil: 'networkidle2' });
    results.checks.login = { status: 'PASS', url: page.url() };

    // 2. Operating Safeguards & Health API
    const healthRes = await page.evaluate(async () => {
      const r = await fetch('/api/health');
      return { status: r.status, body: await r.json() };
    });
    results.checks.healthApi = {
      status: healthRes.status === 200 ? 'PASS' : 'FAIL',
      data: healthRes.body
    };

    // 3. Loan Product Inquiries (/crm)
    await page.goto(`${BASE_URL}/crm`, { waitUntil: 'networkidle2' });
    const productLinks = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('a[href*="/leads?product="]'));
      return links.map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href') }));
    });
    const productResults = [];
    for (const link of productLinks.slice(0, 12)) {
      await page.goto(`${BASE_URL}${link.href}`, { waitUntil: 'networkidle2' });
      const currentUrl = page.url();
      const hasFilter = currentUrl.includes('product=');
      productResults.push({ text: link.text, href: link.href, currentUrl, hasFilter });
    }
    results.checks.loanProductInquiries = {
      status: productLinks.length >= 7 && productResults.every(r => r.hasFilter) ? 'PASS' : 'FAIL',
      linkCount: productLinks.length,
      tested: productResults
    };

    // 4. Create New Lead (/leads)
    await page.goto(`${BASE_URL}/leads`, { waitUntil: 'networkidle2' });
    const createBtnVisible = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      return btns.some(b => b.textContent.includes('Create New Lead') || b.textContent.includes('New Lead'));
    });

    // Test API validation & creation + duplicate rejection
    const uniquePhone = `9999${Math.floor(100000 + Math.random() * 899999)}`;
    const invalidLeadRes = await page.evaluate(async () => {
      const r = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '', phone: '123', product: 'HOME_LOAN' })
      });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    });

    const createLeadRes = await page.evaluate(async (phone) => {
      const r = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'U2 Synthetic Audit Lead',
          phone,
          loanType: 'HOME_LOAN',
          requestedAmount: 2500000,
          city: 'Pune'
        })
      });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    }, uniquePhone);

    const dupLeadRes = await page.evaluate(async (phone) => {
      const r = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'U2 Synthetic Audit Lead Dup',
          phone,
          loanType: 'HOME_LOAN'
        })
      });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    }, uniquePhone);

    const createdLeadId = createLeadRes.body?.lead?.id || createLeadRes.body?.id;
    results.checks.createNewLead = {
      status: createBtnVisible && invalidLeadRes.status >= 400 && (createLeadRes.status === 200 || createLeadRes.status === 201) ? 'PASS' : 'FAIL',
      createBtnVisible,
      invalidLeadStatus: invalidLeadRes.status,
      createLeadStatus: createLeadRes.status,
      createdLeadId,
      duplicateLeadStatus: dupLeadRes.status
    };

    // 5. Follow-ups & D0-D30 Sequence
    if (createdLeadId) {
      const init1 = await page.evaluate(async (id) => {
        const r = await fetch(`/api/leads/${id}/tasks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'INITIALIZE_STANDARD_SEQUENCE' })
        });
        return { status: r.status, body: await r.json().catch(() => ({})) };
      }, createdLeadId);

      const init2 = await page.evaluate(async (id) => {
        const r = await fetch(`/api/leads/${id}/tasks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'INITIALIZE_STANDARD_SEQUENCE' })
        });
        return { status: r.status, body: await r.json().catch(() => ({})) };
      }, createdLeadId);

      const manualTask = await page.evaluate(async (id) => {
        const r = await fetch(`/api/leads/${id}/tasks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'U2 Manual Follow-up',
            type: 'CALL',
            dueAt: new Date(Date.now() + 86400000).toISOString()
          })
        });
        return { status: r.status, body: await r.json().catch(() => ({})) };
      }, createdLeadId);

      const tasksGet = await page.evaluate(async (id) => {
        const r = await fetch(`/api/leads/${id}/tasks`);
        return { status: r.status, body: await r.json().catch(() => ({})) };
      }, createdLeadId);

      results.checks.d0d30AndFollowups = {
        status: init1.status === 200 && init2.status === 200 && (tasksGet.body?.tasks?.length >= 6) ? 'PASS' : 'FAIL',
        init1Created: init1.body?.createdCount ?? init1.body?.tasks?.length,
        init2Created: init2.body?.createdCount ?? 0,
        init2Skipped: init2.body?.skippedCount ?? 'N/A',
        manualTaskStatus: manualTask.status,
        totalTasksAfter: tasksGet.body?.tasks?.length
      };
    }

    // 6. Manual Add Lender (/api/lenders)
    const lenderName = `U2 Audit Bank ${Date.now()}`;
    const lenderList1 = await page.evaluate(async () => {
      const r = await fetch('/api/lenders');
      return { status: r.status, body: await r.json().catch(() => ({})) };
    });
    const addLender1 = await page.evaluate(async (name) => {
      const r = await fetch('/api/lenders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          shortCode: 'U2BNK',
          lenderType: 'Private Bank',
          categories: ['HOME_LOAN'],
          minAmount: 100000,
          maxAmount: 50000000,
          isActive: true
        })
      });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    }, lenderName);
    const addLenderDup = await page.evaluate(async (name) => {
      const r = await fetch('/api/lenders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          shortCode: 'U2BNK',
          lenderType: 'Private Bank',
          categories: ['HOME_LOAN'],
          minAmount: 100000,
          maxAmount: 50000000,
          isActive: true
        })
      });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    }, lenderName);

    results.checks.lenderManagement = {
      status: lenderList1.status === 200 && (addLender1.status === 200 || addLender1.status === 201) && addLenderDup.status === 409 ? 'PASS' : 'FAIL',
      initialCount: lenderList1.body?.lenders?.length,
      addStatus: addLender1.status,
      duplicateStatus: addLenderDup.status
    };

  } finally {
    await browser.close();
  }

  const outDir = path.join(process.cwd(), 'reports', 'benchmarks');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'phase18u2_full_audit_results.json');
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log('AUDIT COMPLETE:', JSON.stringify(results.checks, null, 2));
  console.log('Saved to:', outPath);
}

run().catch(err => {
  console.error('AUDIT FAILED:', err);
  process.exit(1);
});
