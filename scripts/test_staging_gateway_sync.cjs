'use strict';
const axios = require('axios');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const envContent = fs.readFileSync(path.join(__dirname, '..', '.env.staging.local'), 'utf8');
const env = {};
envContent.split('\n').forEach(l => {
  const m = l.match(/^([^#\s][^=]+)=(.*)$/);
  if (m) env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, '');
});

const GATEWAY_URL = env.GOOGLE_SHEETS_GATEWAY_URL;
const GATEWAY_SECRET = env.GOOGLE_SHEETS_GATEWAY_SECRET || env.GATEWAY_HMAC_SECRET;

async function check() {
  const gRes = await axios.get('https://www.google.com');
  const googleServerMs = Date.parse(gRes.headers.date);
  console.log('Google Server Time (ms):', googleServerMs, new Date(googleServerMs).toISOString());
  console.log('Local Host Time (ms):   ', Date.now(), new Date().toISOString());
  console.log('Clock skew (ms):        ', Date.now() - googleServerMs);

  const reqId = 'REQ-LIVE-' + googleServerMs + '-12345';
  const payload = { action: 'HEALTH_CHECK' };
  const payloadJson = JSON.stringify(payload);
  const canonical = googleServerMs + '.' + reqId + '.' + payloadJson;
  const signature = crypto.createHmac('sha256', GATEWAY_SECRET).update(canonical, 'utf8').digest('hex');

  const res = await axios.post(GATEWAY_URL, {
    requestId: reqId,
    timestampMs: googleServerMs,
    payloadJson,
    signature
  }, { headers: { 'Content-Type': 'application/json' }, timeout: 15000 });

  console.log('Response status:', res.status);
  console.log('Response body:', JSON.stringify(res.data, null, 2));

  // Now test if IDEMPOTENCY_CLAIM action is deployed on this live staging gateway
  console.log('\n--- Checking if IDEMPOTENCY_CLAIM is supported on currently deployed gateway ---');
  const reqIdClaim = 'REQ-CLAIM-' + (googleServerMs + 1000) + '-12345';
  const claimPayload = {
    action: 'IDEMPOTENCY_CLAIM',
    scopedKeyHash: 'test-hash-12345',
    payloadHash: 'test-payload-12345',
    operationScope: '/api/public/enquiry:create-lead',
    ownerToken: 'tok-12345'
  };
  const claimJson = JSON.stringify(claimPayload);
  const claimCanonical = (googleServerMs + 1000) + '.' + reqIdClaim + '.' + claimJson;
  const claimSig = crypto.createHmac('sha256', GATEWAY_SECRET).update(claimCanonical, 'utf8').digest('hex');

  const claimRes = await axios.post(GATEWAY_URL, {
    requestId: reqIdClaim,
    timestampMs: googleServerMs + 1000,
    payloadJson: claimJson,
    signature: claimSig
  }, { headers: { 'Content-Type': 'application/json' }, timeout: 15000 });

  console.log('Claim Response status:', claimRes.status);
  console.log('Claim Response body:', JSON.stringify(claimRes.data, null, 2));
}

check().catch(e => {
  console.error('Check failed:', e.response ? e.response.data : e.message);
});
