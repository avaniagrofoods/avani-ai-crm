const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const env = {};
fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/).forEach(l => {
  const m = l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
});

const url = env.GOOGLE_SHEETS_GATEWAY_URL || env.GOOGLE_APPS_SCRIPT_GATEWAY_URL;
const secret = env.GOOGLE_SHEETS_GATEWAY_SECRET || '';

async function sendSigned(payload) {
  const requestId = `u7b9ed1-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const timestampMs = Date.now();
  const payloadJson = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', secret).update(`${timestampMs}.${requestId}.${payloadJson}`).digest('hex');
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId, timestampMs, payloadJson, signature }),
    redirect: 'follow'
  });
  return { http: r.status, body: await r.json().catch(() => null) };
}

(async () => {
  const execId = `U7B9E_D1_${Date.now()}`;
  const marker = `U7_AUTOMATED_TEST:${execId}`;
  const custId = `CUST-U7-${execId}`;
  const nowIso = new Date().toISOString();
  const rowValues = [custId, 'U7B9E-D SYNTHETIC TEST CUSTOMER', '0000000000', 'TEST_CITY', marker, nowIso, nowIso, 'SYNTHETIC'];

  console.log('EXEC_ID:', execId);
  console.log('CUST_ID:', custId);

  const op1 = await sendSigned({ action: 'INSERT_IF_ABSENT', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker, rowValues });
  console.log('OP1_INSERT_IF_ABSENT:', JSON.stringify(op1));

  const op2 = await sendSigned({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker });
  console.log('OP2_GET_ROW_BY_ID:', JSON.stringify(op2));

  const op3 = await sendSigned({ action: 'DELETE_ROW', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker });
  console.log('OP3_DELETE_ROW:', JSON.stringify(op3));

  const op4 = await sendSigned({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker });
  console.log('OP4_POST_CLEANUP_GET_ROW_BY_ID:', JSON.stringify(op4));
})();
