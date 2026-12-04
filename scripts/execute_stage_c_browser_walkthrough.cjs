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

const ROUTES_TO_AUDIT = [
  { path: '/login', name: 'Login Page' },
  { path: '/crm', name: 'Executive Dashboard' },
  { path: '/leads', name: 'Leads & Pipeline' },
  { path: '/applications', name: 'Applications Route' },
  { path: '/followups', name: 'Followups Route' },
  { path: '/campaigns', name: 'WhatsApp Campaigns' },
  { path: '/attribution', name: 'Attribution & Reports' },
  { path: '/reports', name: 'Reports Route' },
  { path: '/settings', name: 'Settings Route' }
];

async function runStageCWalkthrough() {
  console.log('========================================================================');
  console.log('   AVANI AI CRM — PHASE 18G STAGE C: OWNER BROWSER WALKTHROUGH AUDIT    ');
  console.log('========================================================================\n');

  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push({ url: page.url(), text: msg.text() });
    }
  });

  // 1. Initial Login
  console.log('[STAGE C] Logging in as Owner Admin...');
  await page.goto('http://localhost:3000/login', { waitUntil: 'domcontentloaded' });
  await page.type('input[type="email"]', CRM_ADMIN_EMAIL);
  await page.type('input[type="password"]', CRM_ADMIN_PASSWORD);
  
  await Promise.all([
    page.waitForResponse(res => res.url().includes('/api/auth/login')),
    page.click('button[type="submit"]')
  ]);
  await new Promise(r => setTimeout(r, 1000));
  console.log('[STAGE C] Login completed. Session established.\n');

  const auditResults = [];

  for (const item of ROUTES_TO_AUDIT) {
    const targetUrl = `http://localhost:3000${item.path}`;
    console.log(`--- Auditing ${item.name} (${item.path}) ---`);
    try {
      const res = await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await new Promise(r => setTimeout(r, 1000));

      const status = res ? res.status() : 'UNKNOWN';
      const finalUrl = page.url();
      const title = await page.title();
      const textPreview = await page.evaluate(() => document.body.innerText.substring(0, 300).replace(/\n/g, ' '));

      const isNotFound = status === 404 || textPreview.includes('404') || textPreview.includes('This page could not be found');

      console.log(`  HTTP Status: ${status}`);
      console.log(`  Final URL:   ${finalUrl}`);
      console.log(`  Page Title:  ${title}`);
      console.log(`  Is 404:      ${isNotFound}`);
      console.log(`  Text Sample: ${textPreview.substring(0, 120)}...\n`);

      auditResults.push({
        path: item.path,
        name: item.name,
        httpStatus: status,
        finalUrl,
        pageTitle: title,
        isNotFound,
        textPreview
      });
    } catch (err) {
      console.error(`  Error navigating to ${item.path}: ${err.message}\n`);
      auditResults.push({
        path: item.path,
        name: item.name,
        httpStatus: 'ERROR',
        finalUrl: page.url(),
        error: err.message
      });
    }
  }

  // Check Settings page specifically for interactive elements
  console.log('--- Deep Dive on /settings ---');
  await page.goto('http://localhost:3000/settings', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1000));
  const settingsButtons = await page.evaluate(() => Array.from(document.querySelectorAll('button')).map(b => b.innerText.trim()).filter(Boolean));
  console.log('  Settings Buttons found:', settingsButtons);

  // Check Leads page specifically for interactive elements
  console.log('--- Deep Dive on /leads ---');
  await page.goto('http://localhost:3000/leads', { waitUntil: 'domcontentloaded' });
  await new Promise(r => setTimeout(r, 1000));
  const leadsButtons = await page.evaluate(() => Array.from(document.querySelectorAll('button')).map(b => b.innerText.trim()).filter(Boolean).slice(0, 10));
  console.log('  Leads Buttons found (sample):', leadsButtons);

  await browser.close();

  fs.writeFileSync(
    path.join(__dirname, 'stage_c_browser_audit.json'),
    JSON.stringify({ auditResults, consoleErrors }, null, 2),
    'utf8'
  );
  console.log('Stage C browser walkthrough log saved to stage_c_browser_audit.json');
}

runStageCWalkthrough().catch(err => {
  console.error('[STAGE C WALKTHROUGH ERROR]', err);
  process.exit(1);
});
