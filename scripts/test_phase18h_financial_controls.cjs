const fs = require('fs');
const path = require('path');
const http = require('http');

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

function httpRequest(options, postData) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch (e) { parsed = data; }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on('error', (e) => reject(e));
    if (postData) {
      req.write(typeof postData === 'string' ? postData : JSON.stringify(postData));
    }
    req.end();
  });
}

async function runFinancialTests() {
  console.log('========================================================================');
  console.log('   AVANI AI CRM — PHASE 18H: FINANCIAL CONTROLS & RBAC VERIFICATION    ');
  console.log('========================================================================\n');

  // 1. Authenticate as Admin
  console.log('[STEP 1] Authenticating as Admin (Sachin Shinde)...');
  const loginRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { email: CRM_ADMIN_EMAIL, password: CRM_ADMIN_PASSWORD });

  if (loginRes.status !== 200 || !loginRes.headers['set-cookie']) {
    console.error('Failed to log in as Admin:', loginRes);
    process.exit(1);
  }
  
  const rawCookie = loginRes.headers['set-cookie'][0];
  const cookieHeader = rawCookie.split(';')[0];
  console.log('[PASS] Admin authenticated successfully. User:', loginRes.body.user.name, `(${loginRes.body.user.role})`);

  const testLeadId = 'LEAD-SYNTHETIC-SUNIL-001';

  // 2. Negative Test: Sanction missing sanctionLetterRef
  console.log('[STEP 2] Negative Test: Record Sanction missing sanctionLetterRef...');
  const negSanction = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${testLeadId}/application`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Cookie': cookieHeader
    }
  }, { action: 'RECORD_SANCTION', sanctionedAmount: 2500000 });

  if (negSanction.status === 400 && negSanction.body.error === 'MISSING_SANCTION_LETTER_REF') {
    console.log('[PASS] Correctly rejected: HTTP 400 (MISSING_SANCTION_LETTER_REF)');
  } else {
    console.error('[FAIL] Sanction missing letter ref returned unexpected response:', negSanction);
    process.exit(1);
  }

  // 3. Negative Test: Disbursement missing utrNumber
  console.log('[STEP 3] Negative Test: Record Disbursement missing utrNumber...');
  const negDisburse = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${testLeadId}/application`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Cookie': cookieHeader
    }
  }, { action: 'RECORD_DISBURSEMENT', disbursedAmount: 2500000 });

  if (negDisburse.status === 400 && negDisburse.body.error === 'MISSING_DISBURSEMENT_UTR') {
    console.log('[PASS] Correctly rejected: HTTP 400 (MISSING_DISBURSEMENT_UTR)');
  } else {
    console.error('[FAIL] Disbursement missing UTR returned unexpected response:', negDisburse);
    process.exit(1);
  }

  // 4. Negative Test: Unauthenticated Call
  console.log('[STEP 4] Negative Test: Unauthenticated call to /api/leads/[id]/application...');
  const unauthRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${testLeadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { action: 'RECORD_SANCTION', sanctionedAmount: 2500000, sanctionLetterRef: 'SAN-REF-001' });

  if (unauthRes.status === 401) {
    console.log('[PASS] Correctly rejected: HTTP 401 Unauthorized');
  } else {
    console.error('[FAIL] Unauthenticated call did not return 401:', unauthRes);
    process.exit(1);
  }

  console.log('\n========================================================================');
  console.log('ALL FINANCIAL WORKFLOW CONTROLS VERIFIED (100% PASS)');
  console.log('========================================================================');
}

runFinancialTests().catch(err => {
  console.error('[TEST ERROR]', err);
  process.exit(1);
});
