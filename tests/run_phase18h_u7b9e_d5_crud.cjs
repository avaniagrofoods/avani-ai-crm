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
  const requestId = `u7b9ed5-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const timestampMs = Date.now();
  const payloadJson = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', secret).update(`${timestampMs}.${requestId}.${payloadJson}`).digest('hex');
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId, timestampMs, payloadJson, signature }),
    redirect: 'follow'
  });
  return { requestId, http: r.status, body: await r.json().catch(() => null), ts: new Date().toISOString() };
}

(async () => {
  const execId = `U7B9E_D5_${Date.now()}`;
  const marker = `U7_AUTOMATED_TEST:${execId}`;
  const custId = `CUST-U7-${execId}`;
  const nowIso = new Date().toISOString();
  const rowValues = [custId, 'U7B9E-D5 SYNTHETIC TEST CUSTOMER', '0000000000', 'TEST_CITY', marker, nowIso, nowIso, 'SYNTHETIC'];

  console.log('EXEC_ID:', execId);
  console.log('CUST_ID:', custId);

  // OP1: INSERT_IF_ABSENT
  const op1 = await sendSigned({ action: 'INSERT_IF_ABSENT', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker, rowValues });
  console.log('OP1_INSERT_IF_ABSENT:', JSON.stringify(op1));
  if (op1.http !== 200 || !op1.body || !op1.body.ok || op1.body.status !== 200 || op1.body.data?.inserted !== true) {
    console.error('STOP: OP1 did not confirm inserted=true');
    process.exit(1);
  }

  // OP2: GET_ROW_BY_ID
  const op2 = await sendSigned({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker });
  console.log('OP2_GET_ROW_BY_ID:', JSON.stringify(op2));
  if (op2.http !== 200 || !op2.body || !op2.body.ok || op2.body.data?.found !== true || op2.body.data?.row?.[0] !== custId) {
    console.error('STOP: OP2 did not confirm exact inserted record');
    process.exit(1);
  }

  // OP3: DELETE_ROW
  const op3 = await sendSigned({ action: 'DELETE_ROW', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker });
  console.log('OP3_DELETE_ROW:', JSON.stringify(op3));
  if (op3.http !== 200 || !op3.body || !op3.body.ok || op3.body.data?.deleted !== true) {
    console.error('STOP: OP3 did not confirm deleted=true');
    process.exit(1);
  }

  // OP4: POST-CLEANUP GET_ROW_BY_ID
  const op4 = await sendSigned({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker });
  console.log('OP4_POST_CLEANUP_GET_ROW_BY_ID:', JSON.stringify(op4));
  if (op4.http !== 200 || !op4.body || !op4.body.ok || op4.body.data?.found !== false) {
    console.error('STOP: OP4 did not confirm found=false');
    process.exit(1);
  }

  console.log('ALL 4 OPERATIONS PASSED AND VERIFIED!');
})();
