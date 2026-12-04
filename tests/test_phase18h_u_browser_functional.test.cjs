const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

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

(async () => {
  const env = loadEnvLocal();
  const email = process.env.CRM_ADMIN_EMAIL || env.CRM_ADMIN_EMAIL || 'admin@avaniloans.in';
  const password = process.env.CRM_ADMIN_PASSWORD || env.CRM_ADMIN_PASSWORD || '';
  const baseUrl = 'http://127.0.0.1:3000';

  const results = {
    timestamp: new Date().toISOString(),
    consoleErrors: [],
    failedRequests: [],
    checks: {}
  };

  const browserCandidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  const executablePath = browserCandidates.find((p) => fs.existsSync(p));
  const browser = await puppeteer.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        results.consoleErrors.push(msg.text());
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 500) {
        results.failedRequests.push({ url: res.url(), status: res.status() });
      }
    });

    // 1. Login
    console.log('[BROWSER] 1. Authenticating as ADMIN...');
    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.type('input[type="email"], input[name="email"]', email);
    await page.type('input[type="password"], input[name="password"]', password);
    await Promise.all([
      page.click('button[type="submit"]'),
      page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {})
    ]);
    results.checks.login = { passed: !page.url().includes('/login'), url: page.url() };

    // 2. /crm Dashboard Refresh & Usability
    console.log('[BROWSER] 2. Testing /crm Dashboard & Refresh...');
    await page.goto(`${baseUrl}/crm`, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.waitForSelector('[data-testid="dashboard-refresh-btn"]', { timeout: 10000 });

    const btnStyle = await page.$eval('[data-testid="dashboard-refresh-btn"]', (el) => {
      const cs = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return { cursor: cs.cursor, height: rect.height };
    });
    results.checks.buttonUsability = {
      passed: btnStyle.cursor === 'pointer' && btnStyle.height >= 40,
      ...btnStyle
    };

    const t0 = Date.now();
    await page.click('[data-testid="dashboard-refresh-btn"]');
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="dashboard-refresh-status"]');
        return el && el.textContent && el.textContent.includes('Synced in');
      },
      { timeout: 15000 }
    );
    const refreshMs = Date.now() - t0;
    const refreshStatusText = await page.$eval('[data-testid="dashboard-refresh-status"]', (el) => el.textContent);
    results.checks.adminRefresh = { passed: refreshMs < 10000, refreshMs, refreshStatusText };

    // 3. Loan Product Inquiries
    console.log('[BROWSER] 3. Testing Loan Product Inquiries...');
    const inquiryCount = await page.$$eval('[data-testid^="product-inquiry-btn-"]', (els) => els.length);
    results.checks.loanProductInquiries = { passed: inquiryCount > 0, inquiryCount };

    // 4. Operating Safeguards
    console.log('[BROWSER] 4. Testing Operating Safeguards & Live Check...');
    await page.click('[data-testid="safeguard-item-provider-mode"]');
    await page.click('[data-testid="verify-safeguards-btn"]');
    await page.waitForSelector('[data-testid="safeguard-live-check-result"]', { timeout: 10000 });
    const safeguardText = await page.$eval('[data-testid="safeguard-live-check-result"]', (el) => el.textContent);
    results.checks.operatingSafeguards = { passed: Boolean(safeguardText), safeguardText };

    // 5. Navigate to /leads and Create New Lead
    console.log('[BROWSER] 5. Testing /leads Create New Lead workflow...');
    await page.goto(`${baseUrl}/leads`, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.waitForSelector('[data-testid="create-new-lead-btn"]', { timeout: 10000 });

    // Open modal
    await page.click('[data-testid="create-new-lead-btn"]');
    await page.waitForSelector('[data-testid="create-new-lead-modal"]', { timeout: 5000 });

    // Fill form with synthetic data
    const synthPhone = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.type('[data-testid="new-lead-name"]', 'Synthetic Phase18U1 Lead');
    await page.type('[data-testid="new-lead-phone"]', synthPhone);
    await page.type('[data-testid="new-lead-city"]', 'Latur');
    await page.click('[data-testid="submit-new-lead-btn"]');

    // Wait for modal to close and lead list to refresh
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="create-new-lead-modal"]'),
      { timeout: 15000 }
    );
    results.checks.createNewLead = { passed: true, synthPhone };

    // 6. Test Follow-ups Button
    console.log('[BROWSER] 6. Testing Follow-ups quick-action button on lead card...');
    await page.waitForSelector('[data-testid="followups-button"]', { timeout: 10000 });
    await page.click('[data-testid="followups-button"]');

    // Verify TASKS tab is active
    await page.waitForSelector('[data-testid="init-d0-d30-btn"]', { timeout: 5000 });
    results.checks.followupsButton = { passed: true, tab: 'TASKS' };

    // 7. Test Init D0–D30 Sequence
    console.log('[BROWSER] 7. Testing Init D0–D30 Sequence execution...');
    await page.click('[data-testid="init-d0-d30-btn"]');
    // Wait for action notice or task items
    await page.waitForFunction(
      () => {
        const bodyText = document.body.innerText;
        return bodyText.includes('D0–D30') || bodyText.includes('D0:') || bodyText.includes('INITIAL');
      },
      { timeout: 10000 }
    );
    const tasksCount = await page.$$eval('.max-h-\\[220px\\] > div', (els) => els.length);
    results.checks.initD0D30Sequence = { passed: tasksCount > 0, tasksCount };

    // 8. Test Manual Add Lender Workflow
    console.log('[BROWSER] 8. Testing Manual Add Lender in APPLICATION tab...');
    // Switch to APPLICATION tab (Tab 6)
    await page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll('button'));
      const appTab = tabs.find((b) => b.textContent && b.textContent.includes('Lender/Revenue'));
      if (appTab) appTab.click();
    });
    await page.waitForSelector('[data-testid="application-lender-select"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="add-lender-toggle-btn"]', { timeout: 5000 });

    // Open Add Lender modal
    await page.click('[data-testid="add-lender-toggle-btn"]');
    await page.waitForSelector('[data-testid="add-lender-modal"]', { timeout: 5000 });

    // Add a unique synthetic lender
    const synthLenderName = `Synthetic Partner Bank ${Date.now().toString().slice(-4)}`;
    await page.type('[data-testid="lender-name-input"]', synthLenderName);
    await page.type('[data-testid="lender-code-input"]', 'SYNBANK');
    await page.click('[data-testid="submit-lender-btn"]');

    // Wait for modal to close
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="add-lender-modal"]'),
      { timeout: 15000 }
    );

    // Verify lender is present in application dropdown
    const selectOptions = await page.$eval('[data-testid="application-lender-select"]', (el) => {
      return Array.from(el.options).map((o) => o.value);
    });
    const lenderAdded = selectOptions.includes(synthLenderName);

    // Test duplicate validation
    await page.click('[data-testid="add-lender-toggle-btn"]');
    await page.waitForSelector('[data-testid="add-lender-modal"]', { timeout: 5000 });
    await page.type('[data-testid="lender-name-input"]', synthLenderName);
    await page.click('[data-testid="submit-lender-btn"]');
    await page.waitForSelector('[data-testid="add-lender-error"]', { timeout: 5000 });
    const dupErrorText = await page.$eval('[data-testid="add-lender-error"]', (el) => el.textContent);
    await page.click('[data-testid="cancel-lender-btn"]');

    results.checks.manualAddLender = {
      passed: lenderAdded && Boolean(dupErrorText && dupErrorText.includes('already exists')),
      synthLenderName,
      duplicateValidation: dupErrorText
    };

    // Save screenshots and output
    fs.mkdirSync('reports/phase18u_screenshots', { recursive: true });
    await page.screenshot({ path: 'reports/phase18u_screenshots/full_workbench_verified.png' });

    fs.writeFileSync('reports/phase18u_browser_functional_results.json', JSON.stringify(results, null, 2));
    console.log('[BROWSER] Comprehensive functional test completed:');
    console.log(JSON.stringify(results, null, 2));
  } finally {
    await browser.close();
  }
})();
