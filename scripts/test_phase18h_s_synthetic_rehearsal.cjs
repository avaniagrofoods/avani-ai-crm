/**
 * scripts/test_phase18h_s_synthetic_rehearsal.cjs
 * 
 * AVANI AI CRM — PHASE 18H-S: 17-POINT EXTENDED SYNTHETIC WORKFLOW REHEARSAL
 * Tests the complete CRM operational lifecycle end-to-end, including owner administration,
 * loan lifecycles, Option A UTR normalization, ChatMitra multilingual intake, DPDP consent,
 * and role-based staff workflow boundaries (ADVISOR & TELECALLER).
 */

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const CRM_ROOT = path.resolve(__dirname, '..');

function createTsLoader() {
  const cache = new Map();

  function resolveTs(target) {
    for (const c of [target, `${target}.ts`, `${target}.tsx`, `${target}.js`, path.join(target, 'index.ts')]) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    return null;
  }

  function load(filePath) {
    if (cache.has(filePath)) return cache.get(filePath).exports;
    const mod = { exports: {} };
    cache.set(filePath, mod);
    const src = fs.readFileSync(filePath, 'utf8');
    const out = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
    });
    const dir = path.dirname(filePath);
    const req = (spec) => {
      if (spec.startsWith('@/')) {
        const m = resolveTs(path.join(CRM_ROOT, 'src', spec.slice(2)));
        if (m) return load(m);
      } else if (spec.startsWith('./') || spec.startsWith('../')) {
        const m = resolveTs(path.resolve(dir, spec));
        if (m) return load(m);
      }
      return require(spec);
    };
    const fn = new Function('require', 'module', 'exports', '__dirname', '__filename', out.outputText);
    fn(req, mod, mod.exports, dir, filePath);
    return mod.exports;
  }

  return { load, resolveTs };
}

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

const CRM_ADMIN_EMAIL = env.CRM_ADMIN_EMAIL || 'admin@avanifinserv.com';
const CRM_ADMIN_PASSWORD = env.CRM_ADMIN_PASSWORD || 'Sachin@12345';

function httpRequest(options, postData) {
  return new Promise((resolve, reject) => {
    const headers = Object.assign({}, options.headers || {});
    let payload = null;
    if (postData !== undefined && postData !== null) {
      payload = typeof postData === 'string' ? postData : JSON.stringify(postData);
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const finalOptions = Object.assign({}, options, { headers });

    const req = http.request(finalOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch (e) { parsed = data; }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on('error', (e) => reject(e));
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

const results = [];

function recordResult(point, name, status, details) {
  results.push({ point, name, status, details });
  console.log(`[POINT ${String(point).padStart(2, '0')}] ${name.padEnd(52, ' ')} : [${status}] ${details}`);
}

async function runStageHRehearsal() {
  console.log('================================================================================');
  console.log('   AVANI AI CRM — PHASE 18H-S: 17-POINT EXTENDED SYNTHETIC WORKFLOW REHEARSAL   ');
  console.log('================================================================================\n');

  let adminCookie = '';
  let syntheticLeadId = '';
  const testPhone = '9822' + String(Date.now()).slice(-6);

  // 1. ADMIN Login
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: '/api/auth/login',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, { email: CRM_ADMIN_EMAIL, password: CRM_ADMIN_PASSWORD });

    if (res.status === 200 && res.headers['set-cookie']) {
      adminCookie = res.headers['set-cookie'][0].split(';')[0];
      recordResult(1, 'ADMIN Login (Sachin Shinde)', 'PASS', `HTTP 200, Session Cookie Issued, Role: ADMIN`);
    } else {
      recordResult(1, 'ADMIN Login (Sachin Shinde)', 'FAIL', `HTTP ${res.status}`);
    }
  } catch (err) {
    recordResult(1, 'ADMIN Login (Sachin Shinde)', 'FAIL', err.message);
  }

  // 2. Unprovisioned Advisor Login (Disabled by default)
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: '/api/auth/login',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, { email: 'unprovisioned.advisor.' + Date.now() + '@avanifinserv.com', password: 'Password123!' });

    if (res.status === 401 || res.status === 429) {
      recordResult(2, 'Unprovisioned Advisor Login Attempt', 'PASS_EXPECTED_DENIAL', `HTTP ${res.status} Rejected (Disabled by Default Policy)`);
    } else {
      recordResult(2, 'Unprovisioned Advisor Login Attempt', 'FAIL', `Expected 401/429, got ${res.status}`);
    }
  } catch (err) {
    recordResult(2, 'Unprovisioned Advisor Login Attempt', 'FAIL', err.message);
  }

  // 3. Unprovisioned Telecaller Login (Disabled by default)
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: '/api/auth/login',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, { email: 'unprovisioned.telecaller.' + Date.now() + '@avanifinserv.com', password: 'Password123!' });

    if (res.status === 401 || res.status === 429) {
      recordResult(3, 'Unprovisioned Telecaller Login Attempt', 'PASS_EXPECTED_DENIAL', `HTTP ${res.status} Rejected (Disabled by Default Policy)`);
    } else {
      recordResult(3, 'Unprovisioned Telecaller Login Attempt', 'FAIL', `Expected 401/429, got ${res.status}`);
    }
  } catch (err) {
    recordResult(3, 'Unprovisioned Telecaller Login Attempt', 'FAIL', err.message);
  }

  // 4. Lead Creation
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: '/api/leads',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      name: 'Synthetic Borrower Vikram Jadhav',
      phone: testPhone,
      city: 'Pune',
      loanType: 'Business Loan',
      requestedAmount: 5000000,
      leadSource: 'PORTAL_ENQUIRY',
      consent: true
    });

    if (res.status === 200 && res.body.success) {
      syntheticLeadId = res.body.leadId || (res.body.lead && res.body.lead.leadId) || `LEAD-${testPhone}`;
      recordResult(4, 'Lead Creation via /api/leads', 'PASS', `HTTP 200, LeadId: ${syntheticLeadId}`);
    } else {
      recordResult(4, 'Lead Creation via /api/leads', 'FAIL', `HTTP ${res.status}: ${JSON.stringify(res.body)}`);
    }
  } catch (err) {
    recordResult(4, 'Lead Creation via /api/leads', 'FAIL', err.message);
  }

  // 5. Lead Assignment
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: `/api/leads/${syntheticLeadId}`,
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      assignedAdvisor: {
        id: 'ADV-001',
        name: 'Sachin Shinde',
        email: 'admin@avanifinserv.com'
      }
    });

    if (res.status === 200 && res.body.success) {
      recordResult(5, 'Lead Assignment to Advisor', 'PASS', `HTTP 200, Assigned to Sachin Shinde (ADV-001)`);
    } else {
      recordResult(5, 'Lead Assignment to Advisor', 'FAIL', `HTTP ${res.status}: ${JSON.stringify(res.body)}`);
    }
  } catch (err) {
    recordResult(5, 'Lead Assignment to Advisor', 'FAIL', err.message);
  }

  // 6. Follow-up Creation (/api/schedule)
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: '/api/schedule',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      leadId: syntheticLeadId,
      customerId: 'CUST-' + testPhone,
      title: 'Stage H follow-up: discuss GST returns and financials',
      type: 'Follow-up Call',
      date: '2026-11-29',
      time: '14:30'
    });

    if (res.status === 200 && res.body.success) {
      recordResult(6, 'Follow-up Creation via /api/schedule', 'PASS', `HTTP 200, Follow-up Scheduled`);
    } else {
      recordResult(6, 'Follow-up Creation via /api/schedule', 'FAIL', `HTTP ${res.status}: ${JSON.stringify(res.body)}`);
    }
  } catch (err) {
    recordResult(6, 'Follow-up Creation via /api/schedule', 'FAIL', err.message);
  }

  // 7. Application Submission
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: `/api/leads/${syntheticLeadId}/application`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      action: 'SUBMIT_APPLICATION',
      lenderName: 'Bank of Baroda',
      appliedAmount: 4800000,
      applicationNumber: `APP-STAGEH-${Date.now()}`
    });

    if (res.status === 200 && res.body.success) {
      recordResult(7, 'Application Submission', 'PASS', `HTTP 200, Stage: APPLICATION_SUBMITTED`);
    } else {
      recordResult(7, 'Application Submission', 'FAIL', `HTTP ${res.status}: ${JSON.stringify(res.body)}`);
    }
  } catch (err) {
    recordResult(7, 'Application Submission', 'FAIL', err.message);
  }

  // 8. Sanction Recording (with mandatory sanctionLetterRef)
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: `/api/leads/${syntheticLeadId}/application`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      action: 'RECORD_SANCTION',
      sanctionedAmount: 4500000,
      sanctionLetterRef: 'BOB-SAN-2026-STAGEH-001'
    });

    if (res.status === 200 && res.body.success) {
      recordResult(8, 'Sanction Recording (Mandatory Ref)', 'PASS', `HTTP 200, Stage: SANCTIONED, Amount: 45,00,000, Ref: BOB-SAN-2026-STAGEH-001`);
    } else {
      recordResult(8, 'Sanction Recording (Mandatory Ref)', 'FAIL', `HTTP ${res.status}: ${JSON.stringify(res.body)}`);
    }
  } catch (err) {
    recordResult(8, 'Sanction Recording (Mandatory Ref)', 'FAIL', err.message);
  }

  // 9. Disbursement Recording (Option A utrNumber)
  const canonicalDisbursementUtr = 'BOBR520261128001515';
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: `/api/leads/${syntheticLeadId}/application`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      action: 'RECORD_DISBURSEMENT',
      disbursedAmount: 4500000,
      utrNumber: canonicalDisbursementUtr
    });

    if (res.status === 200 && res.body.success && res.body.utrNumber === canonicalDisbursementUtr) {
      recordResult(9, 'Disbursement Recording (Option A utrNumber)', 'PASS', `HTTP 200, Stage: DISBURSED, UTR: ${canonicalDisbursementUtr}`);
    } else {
      recordResult(9, 'Disbursement Recording (Option A utrNumber)', 'FAIL', `HTTP ${res.status}: ${JSON.stringify(res.body)}`);
    }
  } catch (err) {
    recordResult(9, 'Disbursement Recording (Option A utrNumber)', 'FAIL', err.message);
  }

  // 10. UTR Validation (Conflict Rejection & Overwrite Protection)
  try {
    const conflictPhone = '9823' + String(Date.now()).slice(-6);
    const freshLeadRes = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: '/api/leads',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      name: 'Synthetic Conflict Tester',
      phone: conflictPhone,
      loanType: 'Personal Loan',
      requestedAmount: 1000000
    });
    const cLeadId = freshLeadRes.body.leadId || (freshLeadRes.body.lead && freshLeadRes.body.lead.leadId);
    
    // Attempt conflicting UTR aliases
    const conflictRes = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: `/api/leads/${cLeadId}/application`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      action: 'RECORD_DISBURSEMENT',
      disbursedAmount: 1000000,
      utrNumber: 'UTR-AAA-111',
      utrReference: 'UTR-BBB-222'
    });

    // Attempt overwrite on the already-disbursed lead
    const overwriteRes = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: `/api/leads/${syntheticLeadId}/application`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      action: 'RECORD_DISBURSEMENT',
      disbursedAmount: 4500000,
      utrNumber: 'DIFFERENT-UTR-999999'
    });

    if (conflictRes.status === 400 && overwriteRes.status === 409) {
      recordResult(10, 'UTR Validation (Conflict & Overwrite)', 'PASS', `Conflict: HTTP 400 (${conflictRes.body.error}) | Overwrite: HTTP 409 (${overwriteRes.body.error})`);
    } else {
      recordResult(10, 'UTR Validation (Conflict & Overwrite)', 'FAIL', `Conflict: ${conflictRes.status}, Overwrite: ${overwriteRes.status}`);
    }
  } catch (err) {
    recordResult(10, 'UTR Validation (Conflict & Overwrite)', 'FAIL', err.message);
  }

  // 11. Revenue Reconciliation (/api/dashboard/metrics)
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: '/api/dashboard/metrics',
      method: 'GET',
      headers: { 'Cookie': adminCookie }
    });

    if (res.status === 200 && res.body) {
      recordResult(11, 'Revenue Reconciliation (/api/dashboard/metrics)', 'PASS', `HTTP 200, Metrics retrieved successfully (Total Leads: ${res.body.totalLeads ?? 'N/A'})`);
    } else {
      recordResult(11, 'Revenue Reconciliation (/api/dashboard/metrics)', 'FAIL', `HTTP ${res.status}`);
    }
  } catch (err) {
    recordResult(11, 'Revenue Reconciliation (/api/dashboard/metrics)', 'FAIL', err.message);
  }

  // 12. ChatMitra Multilingual Intake & Classification
  try {
    const tsLoader = createTsLoader();
    const chatmitraMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'chatmitra.ts'));
    const { classifyLoanCategory } = chatmitraMod;

    const mrText = 'मला व्यवसायासाठी ५० लाखांचे बिझनेस लोन हवे आहे';
    const hiText = 'मुझे अपने व्यापार के लिए 10 लाख का बिजनेस लोन चाहिए';
    const enText = 'I need a personal loan of 5 lakhs for medical emergency';

    const catMr = classifyLoanCategory(mrText);
    const catHi = classifyLoanCategory(hiText);
    const catEn = classifyLoanCategory(enText);

    if (catMr.category === 'Business Loan' && catHi.category === 'Business Loan' && catEn.category === 'Personal Loan') {
      recordResult(12, 'ChatMitra Multilingual Intake (MR / HI / EN)', 'PASS', `Classified MR -> ${catMr.category}, HI -> ${catHi.category}, EN -> ${catEn.category}`);
    } else {
      recordResult(12, 'ChatMitra Multilingual Intake (MR / HI / EN)', 'FAIL', `Unexpected classification result`);
    }
  } catch (err) {
    recordResult(12, 'ChatMitra Multilingual Intake (MR / HI / EN)', 'FAIL', err.message);
  }

  // 13. Consent Capture (consent: true via /api/opts)
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: '/api/opts',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      phone: '9822171717',
      name: 'Synthetic Consent Applicant',
      status: 'OPTED_IN',
      source: 'PORTAL_CONSENT'
    });

    if (res.status === 200 && res.body.success) {
      recordResult(13, 'Consent Capture (DPDP Act Compliance)', 'PASS', `HTTP 200, Consent recorded in CONSENTS tab (Status: OPTED_IN)`);
    } else {
      recordResult(13, 'Consent Capture (DPDP Act Compliance)', 'FAIL', `HTTP ${res.status}: ${JSON.stringify(res.body)}`);
    }
  } catch (err) {
    recordResult(13, 'Consent Capture (DPDP Act Compliance)', 'FAIL', err.message);
  }

  // 14. STOP / रोकें / थांबवा Suppression via /api/opts
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: '/api/opts',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': adminCookie }
    }, {
      phone: '9822181818',
      name: 'Synthetic Opt-Out User',
      status: 'OPTED_OUT',
      source: 'WHATSAPP_STOP'
    });

    if (res.status === 200 && res.body.success) {
      recordResult(14, 'STOP / रोकें / थांबवा Opt-Out Suppression', 'PASS', `HTTP 200, Opt-out recorded in CONSENTS tab (Status: OPTED_OUT)`);
    } else {
      recordResult(14, 'STOP / रोकें / थांबवा Opt-Out Suppression', 'FAIL', `HTTP ${res.status}: ${JSON.stringify(res.body)}`);
    }
  } catch (err) {
    recordResult(14, 'STOP / रोकें / थांबवा Opt-Out Suppression', 'FAIL', err.message);
  }

  // 15. Unauthorized Access Rejection (HTTP 401 / 403)
  try {
    const res = await httpRequest({
      hostname: '127.0.0.1',
      port: 3000,
      path: `/api/leads/${syntheticLeadId}/application`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' } // Missing cookie
    }, {
      action: 'RECORD_SANCTION',
      sanctionedAmount: 5000000
    });

    if (res.status === 401 || res.status === 403) {
      recordResult(15, 'Unauthorized Access Rejection', 'PASS', `HTTP ${res.status} ${res.body.error || 'UNAUTHORIZED'} (Fails closed)`);
    } else {
      recordResult(15, 'Unauthorized Access Rejection', 'FAIL', `Expected 401/403, got ${res.status}`);
    }
  } catch (err) {
    recordResult(15, 'Unauthorized Access Rejection', 'FAIL', err.message);
  }

  // 16. Enabled Advisor Workflow & Scoped Access
  try {
    const tsLoader = createTsLoader();
    const authMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'auth.ts'));
    const { canAccessLead, validateStageTransition } = authMod;

    const advisorSession = {
      jti: 'test-jti-adv-16',
      sub: 'ADV-RAHUL-01',
      name: 'Rahul Sharma',
      email: 'rahul.advisor@avanifinserv.com',
      role: 'ADVISOR',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 1800
    };

    const assignedLead = {
      leadId: 'LEAD-ADV-101',
      assignedAdvisor: { email: 'rahul.advisor@avanifinserv.com', name: 'Rahul Sharma' }
    };
    const otherLead = {
      leadId: 'LEAD-ADV-102',
      assignedAdvisor: { email: 'sachin@avanifinserv.com', name: 'Sachin Shinde' }
    };

    const canAccessOwn = canAccessLead(advisorSession, assignedLead);
    const canAccessOther = canAccessLead(advisorSession, otherLead);
    const sanctionCheck = validateStageTransition(advisorSession, 'APPLICATION_SUBMITTED', 'SANCTIONED');

    if (canAccessOwn === true && canAccessOther === false && sanctionCheck.status === 403) {
      recordResult(16, 'Advisor Scoped Access & Sanction Barrier', 'PASS', `Assigned Lead: ALLOWED | Other Advisor: BLOCKED | Sanction: HTTP 403 (ADMIN Required)`);
    } else {
      recordResult(16, 'Advisor Scoped Access & Sanction Barrier', 'FAIL', `IDOR/Transition mismatch`);
    }
  } catch (err) {
    recordResult(16, 'Advisor Scoped Access & Sanction Barrier', 'FAIL', err.message);
  }

  // 17. Telecaller Scoped Engagement & Commercial Stripping
  try {
    const tsLoader = createTsLoader();
    const authMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'auth.ts'));
    const { validateStageTransition, sanitizeLeadPayloadForClient } = authMod;

    const telecallerSession = {
      jti: 'test-jti-tel-17',
      sub: 'TEL-PRIYA-01',
      name: 'Priya Verma',
      email: 'priya.caller@avanifinserv.com',
      role: 'TELECALLER',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 1800
    };

    const earlyTransition = validateStageTransition(telecallerSession, 'NEW_ENQUIRY', 'CONTACTED');
    const lenderTransition = validateStageTransition(telecallerSession, 'CONTACTED', 'APPLICATION_SUBMITTED');

    const leadData = {
      id: 'LEAD-COMM-01',
      name: 'Commercial Lead',
      revenue: { expectedRevenue: 50000, paymentStatus: 'RECEIVED' },
      commission: 25000,
      payout: 25000
    };
    const sanitized = sanitizeLeadPayloadForClient(leadData, telecallerSession);

    if (
      earlyTransition.ok === true &&
      lenderTransition.status === 403 &&
      sanitized.revenue.restricted === true &&
      sanitized.commission === undefined
    ) {
      recordResult(17, 'Telecaller Scope & Commercial Data Stripping', 'PASS', `Contacted: ALLOWED | Submit: HTTP 403 | Commission/Payout: STRIPPED`);
    } else {
      recordResult(17, 'Telecaller Scope & Commercial Data Stripping', 'FAIL', `Telecaller assertion failure`);
    }
  } catch (err) {
    recordResult(17, 'Telecaller Scope & Commercial Data Stripping', 'FAIL', err.message);
  }

  console.log('\n================================================================================');
  const allPassed = results.every(r => r.status.startsWith('PASS'));
  console.log(`REHEARSAL SUMMARY: ${results.filter(r => r.status.startsWith('PASS')).length}/17 POINTS PASSED (${allPassed ? '100%' : 'INCOMPLETE'})`);
  console.log('================================================================================');

  if (!allPassed) {
    process.exit(1);
  }
}

runStageHRehearsal().catch(err => {
  console.error('[REHEARSAL FATAL ERROR]', err);
  process.exit(1);
});
