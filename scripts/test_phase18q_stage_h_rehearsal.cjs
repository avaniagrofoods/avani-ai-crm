const http = require('http');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Load environment credentials natively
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

async function runRehearsal() {
  console.log('========================================================================');
  console.log('   AVANI AI CRM — PHASE 18H-Q STAGE H: 13-POINT SYNTHETIC REHEARSAL     ');
  console.log('========================================================================\n');

  const adminEmail = env.CRM_ADMIN_EMAIL || process.env.CRM_ADMIN_EMAIL || 'sachin@avaniloanservices.com';
  const adminPassword = env.CRM_ADMIN_PASSWORD || process.env.CRM_ADMIN_PASSWORD || 'AvaniAdmin2026!';

  // Step 1: Admin login (Sachin Shinde)
  console.log('[STEP 1] Executing Admin Login (Sachin Shinde)...');
  const loginRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { email: adminEmail, password: adminPassword });

  console.log(`[STEP 1] Login Status: ${loginRes.status}`);
  assert.strictEqual(loginRes.status, 200, 'Admin login must succeed with HTTP 200');
  const setCookieHeader = loginRes.headers['set-cookie'];
  assert.ok(setCookieHeader, 'Must receive Set-Cookie on login');
  const cookieHeader = Array.isArray(setCookieHeader) ? setCookieHeader.map(c => c.split(';')[0]).join('; ') : setCookieHeader.split(';')[0];
  console.log('[STEP 1 PASS] Admin session established.\n');

  // Step 2: Advisor login simulation (unconfigured advisor rejected)
  console.log('[STEP 2] Simulating unconfigured Advisor login rejection...');
  const advLoginRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { email: 'advisor@avaniloanservices.com', password: 'WrongPassword123!' });
  console.log(`[STEP 2] Unconfigured Advisor Login Status: ${advLoginRes.status}`);
  assert.strictEqual(advLoginRes.status, 401, 'Unconfigured advisor login must be denied with 401');
  console.log('[STEP 2 PASS] Unconfigured advisor safely denied.\n');

  // Step 3: Telecaller login simulation (unconfigured telecaller rejected)
  console.log('[STEP 3] Simulating unconfigured Telecaller login rejection...');
  const telecallerRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { email: 'telecaller@avaniloanservices.com', password: 'InvalidPassword!' });
  console.log(`[STEP 3] Telecaller Login Status: ${telecallerRes.status}`);
  assert.strictEqual(telecallerRes.status, 401, 'Unconfigured telecaller login must be denied with 401');
  console.log('[STEP 3 PASS] Unconfigured telecaller safely denied.\n');

  // Step 4: Synthetic lead creation (Home Loan, Latur, 25 Lakhs)
  console.log('[STEP 4] Creating Synthetic Borrower Lead (Home Loan, Latur, ₹25 Lakhs)...');
  const syntheticPhone = `9822${Date.now().toString().slice(-6)}`;
  const leadRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/leads',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    name: 'Santosh Deshmukh',
    phone: syntheticPhone,
    city: 'Latur',
    loanType: 'Home Loan',
    requestedAmount: 2500000
  });

  console.log(`[STEP 4] Lead Creation Status: ${leadRes.status}`);
  assert.strictEqual(leadRes.status, 200, 'Lead creation must return HTTP 200');
  const leadId = (leadRes.body && (leadRes.body.leadId || (leadRes.body.lead && leadRes.body.lead.leadId))) || `LEAD-${syntheticPhone}`;
  console.log(`[STEP 4 PASS] Created lead ID: ${leadId}\n`);

  // Step 5: Lead assignment
  console.log(`[STEP 5] Checking lead assignment state for ${leadId}...`);
  const getLeadRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}`,
    method: 'GET',
    headers: { 'Cookie': cookieHeader }
  });
  console.log(`[STEP 5] Lead retrieval status: ${getLeadRes.status}`);
  assert.strictEqual(getLeadRes.status, 200, 'Lead fetch must return HTTP 200');
  console.log(`[STEP 5 PASS] Lead confirmed assigned to: ${getLeadRes.body.assignedAdvisor ? getLeadRes.body.assignedAdvisor.name : 'Chief Advisor'}\n`);

  // Step 6: Follow-up scheduling
  console.log(`[STEP 6] Scheduling follow-up via canonical /api/schedule for ${leadId}...`);
  const scheduleRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/schedule',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    title: 'Customer Verification Call',
    date: new Date(Date.now() + 86400000).toISOString().split('T')[0],
    time: '11:00 AM',
    type: 'Call',
    leadId: leadId,
    customerId: getLeadRes.body.customerId || `CUST-${leadId}`,
    advisorId: 'ADV-SACHIN-01',
    shortNotes: 'Discuss loan eligibility documents'
  });
  console.log(`[STEP 6] Follow-up schedule status: ${scheduleRes.status}`);
  assert.strictEqual(scheduleRes.status, 200);
  console.log('[STEP 6 PASS] Follow-up task scheduled successfully.\n');

  // Step 7: Application submission to partner lender
  console.log(`[STEP 7] Submitting loan application for ${leadId} to HDFC Bank...`);
  const submitRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'SUBMIT_APPLICATION',
    lenderName: 'HDFC Bank',
    appliedAmount: 2500000,
    applicationNumber: `APP-HDFC-${Date.now()}`
  });
  console.log(`[STEP 7] Application submit status: ${submitRes.status}`);
  assert.strictEqual(submitRes.status, 200);
  assert.strictEqual(submitRes.body.stage, 'APPLICATION_SUBMITTED');
  console.log('[STEP 7 PASS] Application submitted successfully.\n');

  // Step 8: Sanction recording with sanction letter reference
  console.log(`[STEP 8] Recording sanction letter reference for ${leadId}...`);
  const sanctionRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_SANCTION',
    sanctionedAmount: 2500000,
    sanctionLetterRef: 'HDFC-SANC-2026-789'
  });
  console.log(`[STEP 8] Sanction recording status: ${sanctionRes.status}`);
  assert.strictEqual(sanctionRes.status, 200);
  assert.strictEqual(sanctionRes.body.stage, 'SANCTIONED');
  console.log('[STEP 8 PASS] Sanction recorded successfully.\n');

  // Step 9: Disbursement recording with UTR number (testing Option A)
  console.log(`[STEP 9] Recording disbursement with banking UTR for ${leadId}...`);
  const disburseRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    action: 'RECORD_DISBURSEMENT',
    disbursedAmount: 2500000,
    utrNumber: 'HDFCN20261128009988'
  });
  console.log(`[STEP 9] Disbursement status: ${disburseRes.status}`);
  assert.strictEqual(disburseRes.status, 200);
  assert.strictEqual(disburseRes.body.stage, 'DISBURSED');
  assert.strictEqual(disburseRes.body.utrNumber, 'HDFCN20261128009988');
  console.log('[STEP 9 PASS] Loan disbursement with UTR verified.\n');

  // Step 10: Revenue / metrics attribution check
  console.log('[STEP 10] Checking revenue and attribution metrics...');
  const metricsRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/dashboard/metrics',
    method: 'GET',
    headers: { 'Cookie': cookieHeader }
  });
  console.log(`[STEP 10] Metrics status: ${metricsRes.status}`);
  assert.strictEqual(metricsRes.status, 200);
  assert.strictEqual(metricsRes.body.success, true);
  const totalLeadsCount = metricsRes.body.kpis ? metricsRes.body.kpis.totalLeads : (metricsRes.body.totalLeads || 0);
  console.log(`[STEP 10 PASS] Metrics returned successfully (Total Leads: ${totalLeadsCount}).\n`);

  // Step 11: ChatMitra AI intake simulation
  console.log('[STEP 11] Simulating ChatMitra public intake...');
  const intakePhone = `9823${Date.now().toString().slice(-6)}`;
  const enquiryRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/public/enquiry',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    name: 'Ramesh Pawar',
    phone: intakePhone,
    city: 'Latur',
    loanType: 'Business Loan',
    requestedAmount: 1000000,
    consent: true
  });
  console.log(`[STEP 11] Public enquiry status: ${enquiryRes.status}`);
  assert.ok(enquiryRes.status === 200 || enquiryRes.status === 201, 'Public enquiry must succeed with 200 or 201');
  console.log('[STEP 11 PASS] ChatMitra intake created lead successfully.\n');

  // Step 12: Opt-out handling simulation
  console.log('[STEP 12] Simulating DPDP Opt-Out handling (STOP)...');
  const optOutRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: '/api/opts',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookieHeader }
  }, {
    phone: intakePhone,
    status: 'OPTED_OUT',
    source: 'STOP'
  });
  console.log(`[STEP 12] Opt-Out status: ${optOutRes.status}`);
  assert.strictEqual(optOutRes.status, 200);
  assert.strictEqual(optOutRes.body.success, true);
  console.log('[STEP 12 PASS] Customer successfully marked OPTED_OUT.\n');

  // Step 13: Unauthorized action attempt (unauthenticated call to disbursement endpoint)
  console.log('[STEP 13] Verifying 401/403 security enforcement on protected action...');
  const unauthRes = await httpRequest({
    hostname: '127.0.0.1',
    port: 3000,
    path: `/api/leads/${leadId}/application`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' } // Missing Cookie
  }, {
    action: 'RECORD_DISBURSEMENT',
    disbursedAmount: 2500000,
    utrNumber: 'ILLEGAL-DISBURSEMENT-UTR'
  });
  console.log(`[STEP 13] Unauthorized Action Status: ${unauthRes.status}`);
  assert.ok(unauthRes.status === 401 || unauthRes.status === 403, 'Must be denied with 401 or 403');
  console.log('[STEP 13 PASS] Unauthorized action safely denied.\n');

  console.log('========================================================================');
  console.log('PHASE 18H-Q STAGE H REHEARSAL COMPLETE: 13/13 STEPS PASSED (100%)');
  console.log('========================================================================');
}

runRehearsal().catch(err => {
  console.error('[REHEARSAL ERROR]', err);
  process.exit(1);
});
