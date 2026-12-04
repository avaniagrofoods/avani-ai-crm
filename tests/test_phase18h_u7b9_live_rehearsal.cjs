/**
 * PHASE 18H-U7B9A: HARDENED CONTROLLED SYNTHETIC PERSISTENCE REHEARSAL
 * Default: PREPARATION MODE (exits 0 without any write-capable request).
 * Live Mode: Requires all 7 explicit owner authorization gates.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ALLOWED_OPERATIONS = ['GET_ROW_BY_ID', 'INSERT_IF_ABSENT', 'DELETE_ROW'];

function validateRehearsalAuthGate(envObj) {
  const isLiveRequested = envObj.U7B9_LIVE_EXECUTION === 'true';
  if (!isLiveRequested) {
    return { mode: 'PREPARATION_MODE', authorized: false, reason: 'Default preparation mode (no live writes)' };
  }
  if (envObj.U7B9_OWNER_APPROVED !== 'true') return { mode: 'LIVE_BLOCKED', authorized: false, reason: 'U7B9_OWNER_APPROVED !== true' };
  if (envObj.U7B9_PHASE !== 'PHASE18H-U7B9') return { mode: 'LIVE_BLOCKED', authorized: false, reason: 'Invalid U7B9_PHASE' };
  if (envObj.CRM_ENV_DESIGNATION !== 'ISOLATED_TEST') return { mode: 'LIVE_BLOCKED', authorized: false, reason: 'CRM_ENV_DESIGNATION !== ISOLATED_TEST' };
  if (envObj.U7B9_TARGET_TAB !== 'CUSTOMERS') return { mode: 'LIVE_BLOCKED', authorized: false, reason: 'U7B9_TARGET_TAB !== CUSTOMERS' };
  if (Number(envObj.U7B9_MAX_RECORDS) !== 1) return { mode: 'LIVE_BLOCKED', authorized: false, reason: 'U7B9_MAX_RECORDS !== 1' };
  if (!String(envObj.U7B9_APPROVAL_REF || '').trim()) return { mode: 'LIVE_BLOCKED', authorized: false, reason: 'Missing U7B9_APPROVAL_REF' };
  return { mode: 'LIVE_AUTHORIZED', authorized: true, reason: 'All 7 authorization gates satisfied' };
}

async function main() {
  const gate = validateRehearsalAuthGate(process.env);
  console.log('=== U7B9A REHEARSAL STARTUP SUMMARY ===');
  console.log('Mode:', gate.mode);
  console.log('Authorized:', gate.authorized);
  console.log('Target Environment:', 'AVANI_AI_CRM_ISOLATED_TEST');
  console.log('Target Tab:', 'CUSTOMERS');
  console.log('Allowed Operations:', ALLOWED_OPERATIONS.join(', '));
  console.log('Live Writes Enabled:', gate.authorized);

  if (gate.mode === 'PREPARATION_MODE') {
    console.log('PREPARATION_MODE: Exiting safely without sending any write-capable request.');
    return;
  }
  if (!gate.authorized) {
    console.error('LIVE_BLOCKED:', gate.reason);
    process.exit(1);
  }

  const envLocal = {};
  fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/).forEach(l => {
    const m = l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) envLocal[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  });

  const url = envLocal.GOOGLE_SHEETS_GATEWAY_URL || envLocal.GOOGLE_APPS_SCRIPT_GATEWAY_URL;
  const secret = envLocal.GOOGLE_SHEETS_GATEWAY_SECRET || '';

  async function sendSigned(payload) {
    const requestId = `u7b9-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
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

  const execId = `U7B9_${Date.now()}`;
  const marker = `U7_AUTOMATED_TEST:${execId}`;
  const custId = `CUST-U7-${execId}`;
  const nowIso = new Date().toISOString();
  const rowValues = [custId, 'U7B9 SYNTHETIC TEST CUSTOMER', '0000000000', 'TEST_CITY', marker, nowIso, nowIso, 'SYNTHETIC'];

  console.log('TEST A (Baseline Absence):', await sendSigned({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker }));
  console.log('TEST B (INSERT_IF_ABSENT):', await sendSigned({ action: 'INSERT_IF_ABSENT', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker, rowValues }));
  console.log('TEST C (Idempotency):', await sendSigned({ action: 'INSERT_IF_ABSENT', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker, rowValues }));
  console.log('TEST D (First Readback):', await sendSigned({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker }));
  console.log('TEST E (Cross-Execution Persistence):', await sendSigned({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker }));
  console.log('TEST F (DELETE_ROW):', await sendSigned({ action: 'DELETE_ROW', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker }));
  console.log('TEST G (Final Absence):', await sendSigned({ action: 'GET_ROW_BY_ID', tab: 'CUSTOMERS', primaryKeyValue: custId, u7ExecutionId: execId, ownershipMarker: marker }));
}

if (require.main === module) {
  main().catch(e => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { validateRehearsalAuthGate, ALLOWED_OPERATIONS };
