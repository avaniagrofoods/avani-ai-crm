const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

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

async function runRemediationTests() {
  console.log('========================================================================');
  console.log('   AVANI AI CRM — PHASE 18H-P REMEDIATION & VERIFICATION TEST SUITE     ');
  console.log('========================================================================\n');

  // Wait 1 second to ensure server is ready
  await new Promise(r => setTimeout(r, 1000));

  // 1. Authenticate as Admin
  console.log('[STEP 1] Authenticating as Admin...');
  const loginRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { email: CRM_ADMIN_EMAIL, password: CRM_ADMIN_PASSWORD });

  assert.strictEqual(loginRes.status, 200);
  assert.ok(loginRes.headers['set-cookie'], 'Must issue session cookie');
  const cookieHeader = loginRes.headers['set-cookie'][0].split(';')[0];
  console.log('[PASS] Admin authenticated successfully.\n');

  // 2. Test Route Redirects
  console.log('--- TEST GROUP A: NEXT.JS ROUTE REDIRECTS (ISS-02) ---');

  // Check /applications redirect
  const redirApp = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/applications',
    method: 'GET'
  });
  console.log(`[CHECK 01] GET /applications -> Status: ${redirApp.status}, Location: ${redirApp.headers.location}`);
  assert.strictEqual(redirApp.status, 307);
  assert.strictEqual(redirApp.headers.location, '/leads');

  // Check /applications with query string
  const redirAppQuery = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/applications?filter=SANCTIONED&page=1',
    method: 'GET'
  });
  console.log(`[CHECK 02] GET /applications?filter=SANCTIONED&page=1 -> Status: ${redirAppQuery.status}, Location: ${redirAppQuery.headers.location}`);
  assert.strictEqual(redirAppQuery.status, 307);
  assert.strictEqual(redirAppQuery.headers.location, '/leads?filter=SANCTIONED&page=1');

  // Check /followups redirect
  const redirFup = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/followups',
    method: 'GET'
  });
  console.log(`[CHECK 03] GET /followups -> Status: ${redirFup.status}, Location: ${redirFup.headers.location}`);
  assert.strictEqual(redirFup.status, 307);
  assert.strictEqual(redirFup.headers.location, '/leads');

  // Check /reports redirect
  const redirReports = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/reports',
    method: 'GET'
  });
  console.log(`[CHECK 04] GET /reports -> Status: ${redirReports.status}, Location: ${redirReports.headers.location}`);
  assert.strictEqual(redirReports.status, 307);
  assert.strictEqual(redirReports.headers.location, '/attribution');
  console.log('[PASS] All 4 route redirect checks passed.\n');

  // 3. Test UTR Alias Normalization & Conflict Checks
  console.log('--- TEST GROUP B: UTR ALIASES, CONFLICT REJECTION & OVERWRITE PROTECTION (CP-10) ---');

  // Create a synthetic lead first to run application actions against
  const leadRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/leads',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    name: 'Synthetic Test Borrower Ramesh',
    phone: '9822998877',
    city: 'Latur',
    loanType: 'Business Loan',
    requestedAmount: 2000000
  });

  const leadId = (leadRes.body && (leadRes.body.leadId || (leadRes.body.lead && leadRes.body.lead.leadId))) || 'LEAD-9822998877';
  console.log(`[SETUP] Synthetic lead created: ${leadId}`);

  // Submit application
  await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'SUBMIT_APPLICATION',
    lenderName: 'Bank of Maharashtra',
    appliedAmount: 2000000,
    applicationNumber: `APP-${Date.now()}`
  });

  // Record Sanction
  await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_SANCTION',
    sanctionedAmount: 2000000,
    sanctionLetterRef: 'BOM-SAN-2026-99'
  });

  // Check 05: Conflicting UTR aliases rejection (HTTP 400)
  const conflictRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_DISBURSEMENT',
    disbursedAmount: 2000000,
    utrNumber: 'UTR-AAA-111',
    utrReference: 'UTR-BBB-222'
  });
  console.log(`[CHECK 05] Conflicting aliases (utrNumber vs utrReference) -> Status: ${conflictRes.status}, Error: ${conflictRes.body.error}`);
  assert.strictEqual(conflictRes.status, 400);
  assert.strictEqual(conflictRes.body.error, 'CONFLICTING_UTR_ALIASES');

  // Check 06: Missing all UTR aliases rejection (HTTP 400)
  const missingRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_DISBURSEMENT',
    disbursedAmount: 2000000
  });
  console.log(`[CHECK 06] Missing UTR aliases -> Status: ${missingRes.status}, Error: ${missingRes.body.error}`);
  assert.strictEqual(missingRes.status, 400);
  assert.strictEqual(missingRes.body.error, 'MISSING_DISBURSEMENT_UTR');

  // Check 07: Successful disbursement using utrReference alias (Option A verification)
  const utrRefRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_DISBURSEMENT',
    disbursedAmount: 2000000,
    utrReference: 'BOMR520261128009988'
  });
  console.log(`[CHECK 07] Disbursement with utrReference alias -> Status: ${utrRefRes.status}, Stage: ${utrRefRes.body.stage}, utrNumber: ${utrRefRes.body.utrNumber}`);
  assert.strictEqual(utrRefRes.status, 200);
  assert.strictEqual(utrRefRes.body.stage, 'DISBURSED');
  assert.strictEqual(utrRefRes.body.utrNumber, 'BOMR520261128009988');

  // Check 08: Overwrite protection (attempting to overwrite with different UTR returns 409)
  const overwriteRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_DISBURSEMENT',
    disbursedAmount: 2000000,
    utrNumber: 'DIFFERENT-UTR-999999'
  });
  console.log(`[CHECK 08] Overwrite protection -> Status: ${overwriteRes.status}, Error: ${overwriteRes.body.error}`);
  assert.strictEqual(overwriteRes.status, 409);
  assert.strictEqual(overwriteRes.body.error, 'UTR_ALREADY_RECORDED');

  console.log('\n========================================================================');
  console.log('ALL REMEDIATION & VERIFICATION CHECKS PASSED (8/8)');
  console.log('========================================================================');
}

runRemediationTests().catch(err => {
  console.error('[TEST ERROR]', err);
  process.exit(1);
});
