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

async function runStageBAudit() {
  console.log('========================================================================');
  console.log('   AVANI AI CRM — PHASE 18F STAGE B: OWNER ACCEPTANCE BROWSER AUDIT     ');
  console.log('========================================================================');

  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  // 1. Login
  console.log('[STEP 1] Navigating to http://localhost:3000/login...');
  await page.goto('http://localhost:3000/login', { waitUntil: 'domcontentloaded' });
  await page.type('input[type="email"]', CRM_ADMIN_EMAIL);
  await page.type('input[type="password"]', CRM_ADMIN_PASSWORD);
  
  const [loginRes] = await Promise.all([
    page.waitForResponse(res => res.url().includes('/api/auth/login')),
    page.click('button[type="submit"]')
  ]);
  console.log(`[STEP 1] Login Response Status: ${loginRes.status()}`);
  await new Promise(r => setTimeout(r, 1000));

  // 2. Dashboard (/crm)
  console.log('[STEP 2] Inspecting Dashboard (/crm)...');
  await page.goto('http://localhost:3000/crm', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1500));
  const dashboardTitle = await page.title();
  const dashboardText = await page.evaluate(() => document.body.innerText);
  console.log(`[STEP 2] Dashboard Title: ${dashboardTitle}`);
  console.log(`[STEP 2] Dashboard Contains 'Executive Operations Dashboard':`, dashboardText.includes('EXECUTIVE OPERATIONS DASHBOARD'));
  console.log(`[STEP 2] Dashboard Contains 'Sachin Shinde':`, dashboardText.includes('Sachin Shinde'));

  // 3. Leads & Pipeline (/leads)
  console.log('[STEP 3] Inspecting Leads & Pipeline (/leads)...');
  await page.goto('http://localhost:3000/leads', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1500));
  const leadsTitle = await page.title();
  const leadsText = await page.evaluate(() => document.body.innerText);
  console.log(`[STEP 3] Leads Title: ${leadsTitle}`);
  console.log(`[STEP 3] Leads Contains '20 Canonical Stages':`, leadsText.includes('20 Canonical Stages'));
  console.log(`[STEP 3] Leads Contains 'Enquiry':`, leadsText.includes('Enquiry'));
  console.log(`[STEP 3] Leads Contains 'Disbursement':`, leadsText.includes('Disbursement'));

  // 4. Campaigns (/campaigns)
  console.log('[STEP 4] Inspecting Campaigns (/campaigns)...');
  await page.goto('http://localhost:3000/campaigns', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1500));
  const campaignsText = await page.evaluate(() => document.body.innerText);
  console.log(`[STEP 4] Campaigns Contains 'Direct Meta WhatsApp Campaign Engine':`, campaignsText.includes('Direct Meta WhatsApp Campaign Engine'));
  console.log(`[STEP 4] Campaigns Contains Billing Hold Banner:`, campaignsText.includes('Meta WhatsApp Billing Hold Active'));

  // 5. Attribution (/attribution)
  console.log('[STEP 5] Inspecting Attribution & Reports (/attribution)...');
  const attrRes = await page.goto('http://localhost:3000/attribution', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1500));
  console.log(`[STEP 5] Attribution Response Status: ${attrRes.status()}`);
  const attrText = await page.evaluate(() => document.body.innerText);
  console.log(`[STEP 5] Attribution Title: ${await page.title()}`);
  console.log(`[STEP 5] Attribution Content Sample:`, attrText.substring(0, 200).replace(/\n/g, ' '));

  // 6. Test Unauthenticated Rejection
  console.log('[STEP 6] Testing Unauthenticated Session Protection...');
  const incognitoContext = await browser.createBrowserContext();
  const unauthPage = await incognitoContext.newPage();
  await unauthPage.goto('http://localhost:3000/crm', { waitUntil: 'domcontentloaded' });
  const finalUnauthUrl = unauthPage.url();
  console.log(`[STEP 6] Unauthenticated /crm Redirect Target: ${finalUnauthUrl}`);
  console.log(`[STEP 6] Properly Redirected to /login:`, finalUnauthUrl.includes('/login'));

  await browser.close();
  console.log('========================================================================');
  console.log('   STAGE B BROWSER AUDIT COMPLETED SUCCESSFULLY                         ');
  console.log('========================================================================');
}

runStageBAudit().catch(err => {
  console.error('[STAGE B ERROR]', err);
  process.exit(1);
});
