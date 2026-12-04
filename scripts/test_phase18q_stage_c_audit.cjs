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

async function runStageCAudit() {
  console.log('========================================================================');
  console.log('   AVANI AI CRM — PHASE 18H-Q STAGE C: UTR & ROUTING EDGE CASE AUDIT    ');
  console.log('========================================================================\n');

  // Authenticate as Admin
  console.log('[STEP 1] Authenticating as Admin...');
  const loginRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { email: CRM_ADMIN_EMAIL, password: CRM_ADMIN_PASSWORD });

  assert.strictEqual(loginRes.status, 200);
  const cookieHeader = loginRes.headers['set-cookie'][0].split(';')[0];
  console.log('[PASS] Admin authenticated successfully.\n');

  // 1. ROUTING AUDIT
  console.log('--- SECTION 1: ROUTING REDIRECTS & LOOP PREVENTION ---');

  // Test 1: Direct navigation to /applications
  const r1 = await httpRequest({ hostname: '127.0.0.1', port: 3000, path: '/applications', method: 'GET' });
  console.log(`[R-01] GET /applications -> ${r1.status} (Location: ${r1.headers.location})`);
  assert.strictEqual(r1.status, 307);
  assert.strictEqual(r1.headers.location, '/leads');

  // Test 2: Direct navigation to /followups
  const r2 = await httpRequest({ hostname: '127.0.0.1', port: 3000, path: '/followups', method: 'GET' });
  console.log(`[R-02] GET /followups -> ${r2.status} (Location: ${r2.headers.location})`);
  assert.strictEqual(r2.status, 307);
  assert.strictEqual(r2.headers.location, '/leads');

  // Test 3: Direct navigation to /reports
  const r3 = await httpRequest({ hostname: '127.0.0.1', port: 3000, path: '/reports', method: 'GET' });
  console.log(`[R-03] GET /reports -> ${r3.status} (Location: ${r3.headers.location})`);
  assert.strictEqual(r3.status, 307);
  assert.strictEqual(r3.headers.location, '/attribution');

  // Test 4: Query-string preservation
  const r4 = await httpRequest({ hostname: '127.0.0.1', port: 3000, path: '/applications?view=table&stage=SANCTIONED', method: 'GET' });
  console.log(`[R-04] GET /applications?view=table&stage=SANCTIONED -> ${r4.status} (Location: ${r4.headers.location})`);
  assert.strictEqual(r4.status, 307);
  assert.strictEqual(r4.headers.location, '/leads?view=table&stage=SANCTIONED');

  // Test 5: Destination loop prevention (destination pages must return HTTP 200, not redirect)
  const destLeads = await httpRequest({ hostname: '127.0.0.1', port: 3000, path: '/leads', method: 'GET', headers: { 'Cookie': cookieHeader } });
  console.log(`[R-05] Destination GET /leads -> ${destLeads.status} (Zero redirect loop)`);
  assert.strictEqual(destLeads.status, 200);

  const destAttr = await httpRequest({ hostname: '127.0.0.1', port: 3000, path: '/attribution', method: 'GET', headers: { 'Cookie': cookieHeader } });
  console.log(`[R-06] Destination GET /attribution -> ${destAttr.status} (Zero redirect loop)`);
  assert.strictEqual(destAttr.status, 200);
  console.log('[PASS] Routing redirect suite completed with 100% success.\n');

  // 2. UTR CONTRACT EDGE CASES
  console.log('--- SECTION 2: UTR EDGE CASES, CONFLICTS & OVERWRITE CONTROLS ---');

  // Create fresh synthetic lead
  const testPhone = `9822${Date.now().toString().slice(-6)}`;
  const leadRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/leads',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    name: 'Edge Case Test Borrower',
    phone: testPhone,
    city: 'Latur',
    loanType: 'Business Loan',
    requestedAmount: 1500000
  });

  const leadId = (leadRes.body && (leadRes.body.leadId || (leadRes.body.lead && leadRes.body.lead.leadId))) || `LEAD-${testPhone}`;
  console.log(`[SETUP] Created synthetic lead: ${leadId}`);

  // Submit and Sanction
  await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, { action: 'SUBMIT_APPLICATION', lenderName: 'State Bank of India', appliedAmount: 1500000, applicationNumber: `APP-${Date.now()}` });

  await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, { action: 'RECORD_SANCTION', sanctionedAmount: 1500000, sanctionLetterRef: 'SBI-SANC-2026-901' });

  // Edge Case 1: Empty string UTR
  const ec1 = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, { action: 'RECORD_DISBURSEMENT', disbursedAmount: 1500000, utrNumber: '' });
  console.log(`[UTR-01] Empty string utrNumber -> ${ec1.status} (${ec1.body.error})`);
  assert.strictEqual(ec1.status, 400);
  assert.strictEqual(ec1.body.error, 'MISSING_DISBURSEMENT_UTR');

  // Edge Case 2: Whitespace string UTR
  const ec2 = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, { action: 'RECORD_DISBURSEMENT', disbursedAmount: 1500000, utrReference: '   ' });
  console.log(`[UTR-02] Whitespace utrReference -> ${ec2.status} (${ec2.body.error})`);
  assert.strictEqual(ec2.status, 400);
  assert.strictEqual(ec2.body.error, 'MISSING_DISBURSEMENT_UTR');

  // Edge Case 3: Null value UTR
  const ec3 = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, { action: 'RECORD_DISBURSEMENT', disbursedAmount: 1500000, disbursementUtr: null });
  console.log(`[UTR-03] Null disbursementUtr -> ${ec3.status} (${ec3.body.error})`);
  assert.strictEqual(ec3.status, 400);
  assert.strictEqual(ec3.body.error, 'MISSING_DISBURSEMENT_UTR');

  // Edge Case 4: Duplicate identical aliases (utrNumber and utrReference match)
  const ec4 = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_DISBURSEMENT',
    disbursedAmount: 1500000,
    utrNumber: 'SBIN520261128001122',
    utrReference: 'SBIN520261128001122'
  });
  console.log(`[UTR-04] Duplicate matching aliases -> ${ec4.status} (Stage: ${ec4.body.stage}, UTR: ${ec4.body.utrNumber})`);
  assert.strictEqual(ec4.status, 200);
  assert.strictEqual(ec4.body.stage, 'DISBURSED');
  assert.strictEqual(ec4.body.utrNumber, 'SBIN520261128001122');

  // Edge Case 5: Repeated identical value on already disbursed application (Idempotent replay)
  const ec5 = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_DISBURSEMENT',
    disbursedAmount: 1500000,
    utrReference: 'SBIN520261128001122'
  });
  console.log(`[UTR-05] Idempotent identical replay -> ${ec5.status} (Stage: ${ec5.body.stage})`);
  assert.strictEqual(ec5.status, 200);

  // Edge Case 6: Attempting to overwrite with a different UTR
  const ec6 = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_DISBURSEMENT',
    disbursedAmount: 1500000,
    utrNumber: 'FORGED-UTR-999999'
  });
  console.log(`[UTR-06] Overwrite with different UTR -> ${ec6.status} (${ec6.body.error})`);
  assert.strictEqual(ec6.status, 409);
  assert.strictEqual(ec6.body.error, 'UTR_ALREADY_RECORDED');

  console.log('\n========================================================================');
  console.log('PHASE 18H-Q STAGE C AUDIT COMPLETE: 12/12 CHECKS PASSED (100%)');
  console.log('========================================================================');
}

runStageCAudit().catch(err => {
  console.error('[TEST ERROR]', err);
  process.exit(1);
});
