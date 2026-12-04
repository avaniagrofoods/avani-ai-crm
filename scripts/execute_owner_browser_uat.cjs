const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

const envPath = path.resolve(__dirname, '..', '.env.local');
const lines = fs.readFileSync(envPath, 'utf8').split('\n');
const env = {};
for (const line of lines) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const idx = trimmed.indexOf('=');
  if (idx !== -1) {
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    env[key] = val;
  }
}

const CRM_ADMIN_EMAIL = env.CRM_ADMIN_EMAIL;
const CRM_ADMIN_PASSWORD = env.CRM_ADMIN_PASSWORD;

async function runBrowserTest() {
  console.log('========================================================================');
  console.log('   AVANI AI CRM — OWNER BROWSER UAT AUTHENTICATED DASHBOARD RUNNER       ');
  console.log('========================================================================');

  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  // 1. Login
  console.log('[STAGE C.1] Navigating to http://localhost:3000/login...');
  await page.goto('http://localhost:3000/login', { waitUntil: 'domcontentloaded' });
  await page.type('input[type="email"]', CRM_ADMIN_EMAIL);
  await page.type('input[type="password"]', CRM_ADMIN_PASSWORD);
  
  console.log('[STAGE C.1] Submitting credentials...');
  const [loginRes] = await Promise.all([
    page.waitForResponse(res => res.url().includes('/api/auth/login')),
    page.click('button[type="submit"]')
  ]);

  console.log(`[STAGE C.1] Login API HTTP Status: ${loginRes.status()}`);
  const cookies = await page.cookies();
  console.log(`[STAGE C.1] Cookies after login:`, cookies.map(c => c.name));

  await new Promise(r => setTimeout(r, 1000));

  // 2. Navigate to CRM Dashboard
  console.log('[STAGE C.2] Navigating to http://localhost:3000/crm...');
  const crmRes = await page.goto('http://localhost:3000/crm', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1000));
  console.log(`[STAGE C.2] /crm Status: ${crmRes.status()}, Final URL: ${page.url()}`);

  const crmTitle = await page.title();
  const crmText = await page.evaluate(() => document.body.innerText.substring(0, 500));
  console.log(`[STAGE C.2] Page Title: ${crmTitle}`);
  console.log(`[STAGE C.2] Page Content Sample:\n---\n${crmText}\n---`);

  // 3. Navigate to Leads
  console.log('[STAGE C.3] Navigating to http://localhost:3000/leads...');
  const leadsRes = await page.goto('http://localhost:3000/leads', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1500));
  console.log(`[STAGE C.3] /leads Status: ${leadsRes.status()}, Final URL: ${page.url()}`);
  const leadsText = await page.evaluate(() => document.body.innerText.substring(0, 500));
  console.log(`[STAGE C.3] Leads Content Sample:\n---\n${leadsText}\n---`);

  // 4. Navigate to Campaigns
  console.log('[STAGE C.4] Navigating to http://localhost:3000/campaigns...');
  const campRes = await page.goto('http://localhost:3000/campaigns', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1500));
  console.log(`[STAGE C.4] /campaigns Status: ${campRes.status()}, Final URL: ${page.url()}`);
  const campText = await page.evaluate(() => document.body.innerText.substring(0, 500));
  console.log(`[STAGE C.4] Campaigns Content Sample:\n---\n${campText}\n---`);

  await browser.close();
  console.log('========================================================================');
}

runBrowserTest().catch(err => {
  console.error('[UAT ERROR]', err);
  process.exit(1);
});
