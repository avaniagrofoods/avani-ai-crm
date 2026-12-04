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

async function sendSigned(payload, overrideSig, overrideTs) {
  const requestId = `u7b7-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const timestampMs = overrideTs ?? Date.now();
  const payloadJson = JSON.stringify(payload);
  const signature = overrideSig ?? crypto.createHmac('sha256', secret).update(`${timestampMs}.${requestId}.${payloadJson}`).digest('hex');
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId, timestampMs, payloadJson, signature }),
    redirect: 'follow'
  });
  return { http: r.status, body: await r.json().catch(() => null) };
}

(async () => {
  const results = [];
  // 1. Invalid HMAC
  const r1 = await sendSigned({ action: 'HEALTH_CHECK' }, '0'.repeat(64));
  results.push({ test: 'Invalid HMAC', expected: 401, actual: r1.body?.status, code: r1.body?.code });

  // 2. Expired timestamp (10 mins ago)
  const r2 = await sendSigned({ action: 'HEALTH_CHECK' }, undefined, Date.now() - 600000);
  results.push({ test: 'Expired timestamp', expected: 401, actual: r2.body?.status, code: r2.body?.code });

  // 3. Read-only GET_ROW_BY_ID for non-existent synthetic key (proves U7B4 gateway.gs is deployed!)
  const execId = 'U7B7_PROBE';
  const r3 = await sendSigned({
    action: 'GET_ROW_BY_ID',
    tab: 'CUSTOMERS',
    primaryKeyValue: `CUST-U7-${execId}`,
    u7ExecutionId: execId,
    ownershipMarker: `U7_AUTOMATED_TEST:${execId}`
  });
  results.push({ test: 'GET_ROW_BY_ID (deployed check)', expected: 200, actual: r3.body?.status, found: r3.body?.data?.found });

  // 4. Cross-execution GET_ROW_BY_ID
  const r4 = await sendSigned({
    action: 'GET_ROW_BY_ID',
    tab: 'CUSTOMERS',
    primaryKeyValue: `CUST-U7-${execId}`,
    u7ExecutionId: 'OTHER_EXEC',
    ownershipMarker: 'U7_AUTOMATED_TEST:OTHER_EXEC'
  });
  results.push({ test: 'Cross-execution GET_ROW_BY_ID', expected: 403, actual: r4.body?.status, code: r4.body?.code });

  console.log(JSON.stringify(results, null, 2));
})();
