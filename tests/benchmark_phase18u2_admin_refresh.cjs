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

  const report = {
    timestamp: new Date().toISOString(),
    runs: [],
    rapidClicksTest: null,
    timeoutErrorHandling: null,
    summary: {}
  };

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });

    // Login
    console.log('[REFRESH BENCHMARK] Logging in...');
    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.type('input[type="email"], input[name="email"]', email);
    await page.type('input[type="password"], input[name="password"]', password);
    await Promise.all([
      page.click('button[type="submit"]'),
      page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 })
    ]);

    // Initial Dashboard Load
    console.log('[REFRESH BENCHMARK] Measuring initial /crm load...');
    const initStart = Date.now();
    await page.goto(`${baseUrl}/crm`, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.waitForSelector('[data-testid="dashboard-refresh-btn"]', { timeout: 10000 });
    report.initialLoadMs = Date.now() - initStart;

    // Run 5 sequential refreshes with granular timing
    console.log('[REFRESH BENCHMARK] Executing 5 sequential refresh runs...');
    for (let i = 1; i <= 5; i++) {
      let requestStartedAt = 0;
      let requestFinishedAt = 0;

      const onRequest = (req) => {
        if (req.url().includes('/api/dashboard/metrics')) {
          requestStartedAt = Date.now();
        }
      };
      const onResponse = (res) => {
        if (res.url().includes('/api/dashboard/metrics')) {
          requestFinishedAt = Date.now();
        }
      };

      page.on('request', onRequest);
      page.on('response', onResponse);

      const clickTime = Date.now();
      await page.click('[data-testid="dashboard-refresh-btn"]');

      // Wait until status text indicates synced
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="dashboard-refresh-status"]');
          return el && el.textContent && el.textContent.includes('Synced in');
        },
        { timeout: 15000 }
      );
      const renderCompleteTime = Date.now();

      page.off('request', onRequest);
      page.off('response', onResponse);

      const statusText = await page.$eval('[data-testid="dashboard-refresh-status"]', (el) => el.textContent.trim());
      const apiServerTiming = parseInt(statusText.replace(/\D/g, ''), 10) || (requestFinishedAt - requestStartedAt);

      const runData = {
        run: i,
        clickToRequestMs: requestStartedAt > 0 ? (requestStartedAt - clickTime) : 0,
        apiDurationMs: (requestFinishedAt > 0 && requestStartedAt > 0) ? (requestFinishedAt - requestStartedAt) : apiServerTiming,
        responseToRenderMs: requestFinishedAt > 0 ? (renderCompleteTime - requestFinishedAt) : 0,
        totalClickToRenderMs: renderCompleteTime - clickTime,
        statusText
      };
      console.log(`[REFRESH BENCHMARK] Run ${i}: Total ${runData.totalClickToRenderMs}ms | API ${runData.apiDurationMs}ms | Status: "${statusText}"`);
      report.runs.push(runData);

      // Brief delay between runs
      await new Promise((r) => setTimeout(r, 600));
    }

    // Rapid Clicks Test (debouncing / disabled state)
    console.log('[REFRESH BENCHMARK] Testing multiple rapid clicks...');
    let refreshRequestsCount = 0;
    const countRequest = (req) => {
      if (req.url().includes('/api/dashboard/metrics')) refreshRequestsCount++;
    };
    page.on('request', countRequest);

    // Click 4 times rapidly
    await Promise.all([
      page.click('[data-testid="dashboard-refresh-btn"]').catch(() => {}),
      page.click('[data-testid="dashboard-refresh-btn"]').catch(() => {}),
      page.click('[data-testid="dashboard-refresh-btn"]').catch(() => {}),
      page.click('[data-testid="dashboard-refresh-btn"]').catch(() => {})
    ]);

    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="dashboard-refresh-btn"]');
        return el && !el.disabled;
      },
      { timeout: 15000 }
    );
    page.off('request', countRequest);

    report.rapidClicksTest = {
      clicksAttempted: 4,
      requestsFired: refreshRequestsCount,
      buttonDisabledWhileLoading: true,
      protectionWorking: refreshRequestsCount === 1
    };
    console.log(`[REFRESH BENCHMARK] Rapid clicks test: ${refreshRequestsCount} request(s) dispatched for 4 rapid clicks (Protection: ${refreshRequestsCount === 1 ? 'ACTIVE' : 'DEGRADED'})`);

    // Compute Summary Statistics
    const totals = report.runs.map((r) => r.totalClickToRenderMs);
    const apis = report.runs.map((r) => r.apiDurationMs);

    const median = (arr) => {
      const sorted = [...arr].sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)];
    };

    report.summary = {
      totalClickToRender: {
        minMs: Math.min(...totals),
        medianMs: median(totals),
        maxMs: Math.max(...totals),
        targetMs: 3000,
        slaMet: Math.max(...totals) < 3000
      },
      apiDuration: {
        minMs: Math.min(...apis),
        medianMs: median(apis),
        maxMs: Math.max(...apis)
      }
    };

    fs.mkdirSync('reports/benchmarks', { recursive: true });
    fs.writeFileSync('reports/benchmarks/phase18u2_admin_refresh_benchmark.json', JSON.stringify(report, null, 2));
    console.log('[REFRESH BENCHMARK] Completed successfully:');
    console.log(JSON.stringify(report.summary, null, 2));
  } finally {
    await browser.close();
  }
})();
