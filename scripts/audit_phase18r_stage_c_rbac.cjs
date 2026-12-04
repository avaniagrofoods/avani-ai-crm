const http = require('http');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const envPath = path.resolve(__dirname, '..', '.env.local');
const env = {};
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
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
}

function httpRequest(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch (e) { parsed = data; }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: parsed
        });
      });
    });
    req.on('error', reject);
    if (postData) {
      req.write(typeof postData === 'string' ? postData : JSON.stringify(postData));
    }
    req.end();
  });
}

async function runRbacAudit() {
  console.log('========================================================================');
  console.log('   AVANI AI CRM — PHASE 18H-R STAGE C: ROLE & RBAC AUDIT                ');
  console.log('========================================================================\n');

  const adminEmail = env.CRM_ADMIN_EMAIL || process.env.CRM_ADMIN_EMAIL || 'sachin@avaniloanservices.com';
  const adminPassword = env.CRM_ADMIN_PASSWORD || process.env.CRM_ADMIN_PASSWORD || 'AvaniAdmin2026!';

  // 1. ADMIN AUTHENTICATION & CAPABILITIES
  console.log('--- TEST GROUP 1: ADMIN ROLE VERIFICATION ---');
  const adminLogin = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { email: adminEmail, password: adminPassword });

  console.log(`[ADMIN-01] Admin Login Status: ${adminLogin.status}`);
  assert.strictEqual(adminLogin.status, 200, 'ADMIN must authenticate with HTTP 200');
  const setCookie = adminLogin.headers['set-cookie'];
  const cookieHeader = Array.isArray(setCookie) ? setCookie.map(c => c.split(';')[0]).join('; ') : setCookie.split(';')[0];

  // Admin access to dashboard metrics (revenue / financial overview)
  const adminMetrics = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/dashboard/metrics',
    method: 'GET',
    headers: { 'Cookie': cookieHeader }
  });
  console.log(`[ADMIN-02] Admin Access to Financial Metrics: ${adminMetrics.status} (databaseOnline: ${adminMetrics.body.databaseOnline})`);
  assert.strictEqual(adminMetrics.status, 200);

  // Admin creation of a synthetic lead and full disbursement
  const testPhone = `9822${Date.now().toString().slice(-6)}`;
  const leadRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/leads',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, { name: 'RBAC Test Borrower', phone: testPhone, city: 'Latur', loanType: 'Business Loan', requestedAmount: 2000000 });
  const leadId = (leadRes.body && (leadRes.body.leadId || (leadRes.body.lead && leadRes.body.lead.leadId))) || `LEAD-${testPhone}`;
  console.log(`[ADMIN-03] Admin Synthetic Lead Created: ${leadId}`);

  // Admin Sanction
  const adminSanc = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, { action: 'RECORD_SANCTION', sanctionedAmount: 2000000, sanctionLetterRef: 'SBI-SANC-RBAC-01' });
  console.log(`[ADMIN-04] Admin Sanction Action: ${adminSanc.status} (Stage: ${adminSanc.body.stage})`);
  assert.strictEqual(adminSanc.status, 200);

  // Admin Disbursement (Protected Action)
  const adminDisb = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, { action: 'RECORD_DISBURSEMENT', disbursedAmount: 2000000, utrNumber: 'SBIN520261128008899' });
  console.log(`[ADMIN-05] Admin Disbursement Action: ${adminDisb.status} (Stage: ${adminDisb.body.stage}, UTR: ${adminDisb.body.utrNumber})`);
  assert.strictEqual(adminDisb.status, 200);
  console.log('[PASS] ADMIN capabilities fully verified.\n');

  // 2. ADVISOR & TELECALLER LOGIN INVESTIGATION
  console.log('--- TEST GROUP 2: ADVISOR & TELECALLER LOGIN REJECTION INVESTIGATION ---');

  // Test Advisor Login
  const advLogin = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { email: 'advisor.rahul@avaniloanservices.com', password: 'AdvisorPassword2026!' });
  console.log(`[ROLE-01] Synthetic Advisor Login: ${advLogin.status} (${advLogin.body.error}: ${advLogin.body.message})`);
  assert.strictEqual(advLogin.status, 401);

  // Test Telecaller Login
  const teleLogin = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { email: 'telecaller.priya@avaniloanservices.com', password: 'TelecallerPassword2026!' });
  console.log(`[ROLE-02] Synthetic Telecaller Login: ${teleLogin.status} (${teleLogin.body.error}: ${teleLogin.body.message})`);
  assert.strictEqual(teleLogin.status, 401);

  // 3. UNAUTHORIZED / UNASSIGNED ACCESS ENFORCEMENT
  console.log('\n--- TEST GROUP 3: NON-ADMIN ACCESS DENIALS (IDOR & FINANCIAL BARRIERS) ---');
  // Attempt disbursement without session cookie
  const unauthDisb = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { action: 'RECORD_DISBURSEMENT', disbursedAmount: 2000000, utrNumber: 'FORGED-UTR' });
  console.log(`[ROLE-03] Unauthenticated Disbursement Barrier: ${unauthDisb.status} (${unauthDisb.body.error})`);
  assert.strictEqual(unauthDisb.status, 401);

  // Attempt metrics access without session cookie
  const unauthMetrics = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/dashboard/metrics',
    method: 'GET'
  });
  console.log(`[ROLE-04] Unauthenticated Financial Metrics Barrier: ${unauthMetrics.status} (${unauthMetrics.body.error})`);
  assert.strictEqual(unauthMetrics.status, 401);

  console.log('\n========================================================================');
  console.log('PHASE 18H-R STAGE C AUDIT COMPLETE');
  console.log('========================================================================');
}

runRbacAudit().catch(err => {
  console.error('[AUDIT ERROR]', err);
  process.exit(1);
});
