const fs = require('fs');
const path = require('path');

const BASE_URL = 'http://localhost:3000';
const STATE_PATH = path.join(process.cwd(), 'reports', 'benchmarks', 'phase18u3_restart_state.json');

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return {};
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  const out = {};
  for (const line of lines) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) {
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      out[m[1]] = val;
    }
  }
  return out;
}

async function login() {
  const env = loadEnvLocal();
  const email = process.env.CRM_ADMIN_EMAIL || env.CRM_ADMIN_EMAIL || 'admin@avaniloans.in';
  const password = process.env.CRM_ADMIN_PASSWORD || env.CRM_ADMIN_PASSWORD || '';
  const r = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const cookie = r.headers.get('set-cookie');
  if (r.status !== 200 || !cookie) throw new Error(`Login failed: ${r.status}`);
  return cookie.split(';')[0];
}

async function runBeforeRestart() {
  const cookie = await login();
  const headers = { 'Content-Type': 'application/json', Cookie: cookie };
  const uniquePhone = `9888${Math.floor(100000 + Math.random() * 899999)}`;

  // 1. Create Lead
  const leadRes = await fetch(`${BASE_URL}/api/leads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: 'U3 Restart Persistence Lead', phone: uniquePhone, loanType: 'HOME_LOAN', requestedAmount: 1500000 })
  });
  const leadBody = await leadRes.json();
  const leadId = leadBody?.lead?.id || leadBody?.id;

  // 2. Init D0-D30
  const d0Res = await fetch(`${BASE_URL}/api/leads/${leadId}/tasks`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'INITIALIZE_STANDARD_SEQUENCE' })
  });
  const d0Body = await d0Res.json();

  // 3. Create Manual Follow-up
  const fuRes = await fetch(`${BASE_URL}/api/leads/${leadId}/tasks`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'U3 Manual Follow-up', type: 'CALL', dueAt: new Date(Date.now() + 86400000).toISOString() })
  });
  const fuBody = await fuRes.json();

  // 4. Add Custom Lender
  const lenderName = `U3 Restart Bank ${Date.now()}`;
  const lenderRes = await fetch(`${BASE_URL}/api/lenders`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: lenderName, shortCode: 'U3BNK', lenderType: 'Private Bank', categories: ['HOME_LOAN'], minAmount: 100000, maxAmount: 50000000, isActive: true })
  });
  const lenderBody = await lenderRes.json();

  // 5. Read back before restart
  const readLead = await (await fetch(`${BASE_URL}/api/leads/${leadId}`, { headers })).json();
  const readTasks = await (await fetch(`${BASE_URL}/api/leads/${leadId}/tasks`, { headers })).json();
  const readLenders = await (await fetch(`${BASE_URL}/api/lenders`, { headers })).json();

  const state = {
    timestampBefore: new Date().toISOString(),
    leadId,
    lenderName,
    beforeRestart: {
      leadFound: Boolean(readLead?.lead?.id || readLead?.id),
      tasksCount: readTasks?.tasks?.length ?? 0,
      lenderFound: (readLenders?.lenders || []).some(l => l.name === lenderName)
    }
  };
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
  console.log('BEFORE RESTART:', JSON.stringify(state, null, 2));
}

async function runAfterRestart() {
  const state = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  const cookie = await login();
  const headers = { 'Content-Type': 'application/json', Cookie: cookie };

  const readLead = await fetch(`${BASE_URL}/api/leads/${state.leadId}`, { headers });
  const readTasks = await fetch(`${BASE_URL}/api/leads/${state.leadId}/tasks`, { headers });
  const readLenders = await fetch(`${BASE_URL}/api/lenders`, { headers });

  const leadJson = await readLead.json().catch(() => ({}));
  const tasksJson = await readTasks.json().catch(() => ({}));
  const lendersJson = await readLenders.json().catch(() => ({}));

  state.timestampAfter = new Date().toISOString();
  state.afterRestart = {
    leadStatus: readLead.status,
    leadSurvived: readLead.status === 200 && Boolean(leadJson?.lead?.id || leadJson?.id),
    tasksStatus: readTasks.status,
    tasksCount: tasksJson?.tasks?.length ?? 0,
    lenderSurvived: (lendersJson?.lenders || []).some(l => l.name === state.lenderName)
  };
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
  console.log('AFTER RESTART:', JSON.stringify(state, null, 2));
}

const mode = process.argv[2] || 'before';
(mode === 'after' ? runAfterRestart() : runBeforeRestart()).catch(e => {
  console.error(e);
  process.exit(1);
});
