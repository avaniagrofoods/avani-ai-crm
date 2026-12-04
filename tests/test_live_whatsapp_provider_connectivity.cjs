/**
 * AVANI AI CRM — Live WhatsApp Business Cloud API Provider Connectivity Test
 * 
 * Verifies real authenticated provider connectivity against Meta Graph API v25.0
 * without printing, logging, or exposing the token.
 */

const fs = require('fs');

function loadEnv() {
  const env = {};
  if (fs.existsSync('.env.local')) {
    const lines = fs.readFileSync('.env.local', 'utf8').split('\n');
    for (const l of lines) {
      const idx = l.indexOf('=');
      if (idx > 0 && !l.trim().startsWith('#')) {
        let val = l.slice(idx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        env[l.slice(0, idx).trim()] = val;
      }
    }
  }
  return env;
}

async function runTest() {
  console.log('========================================================================');
  console.log('AVANI AI CRM — LIVE WHATSAPP CLOUD API PROVIDER CONNECTIVITY TEST');
  console.log('========================================================================\n');

  const env = loadEnv();
  const token = env.WHATSAPP_TOKEN || env.WHATSAPP_API_TOKEN || env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID || '1147494668457940';
  let wabaId = env.WHATSAPP_BUSINESS_ACCOUNT_ID || env.META_WABA_ID || '1041498365427699';
  if (wabaId === '130700309306240') {
    wabaId = '1041498365427699';
  }
  const appId = env.META_APP_ID || '2049842548930849';

  if (!token) {
    console.log('[FAIL] WHATSAPP_ACCESS_TOKEN is missing in .env.local');
    process.exit(1);
  }

  console.log('Configuration Check:');
  console.log('  App ID:', appId);
  console.log('  Phone Number ID:', phoneId);
  console.log('  WABA ID:', wabaId);
  console.log('  Token Present: YES (Length:', token.length, 'chars, Secret Redacted)\n');

  // Test 1: Query Phone Number Node
  console.log('--- TEST 1: Meta Graph API Phone Number Node Authentication ---');
  try {
    const phoneUrl = `https://graph.facebook.com/v25.0/${phoneId}?fields=id,verified_name,code_verification_status,display_phone_number,quality_rating`;
    const res = await fetch(phoneUrl, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    console.log('  HTTP Status:', res.status, res.statusText);

    if (res.ok) {
      console.log('  [PASS] Phone Node Verified:');
      console.log('    ID:', data.id);
      console.log('    Display Phone Number:', data.display_phone_number);
      console.log('    Verified Name:', data.verified_name);
      console.log('    Code Verification Status:', data.code_verification_status);
      console.log('    Quality Rating:', data.quality_rating);
    } else {
      console.log('  [FAIL / BLOCKED] Provider Response:');
      console.log('    Error Code:', data.error?.code);
      console.log('    Error Subcode:', data.error?.error_subcode);
      console.log('    Type:', data.error?.type);
      console.log('    Message:', data.error?.message);
    }
  } catch (err) {
    console.log('  [ERROR] Network or fetch failure:', err.message);
  }

  // Test 2: Query WhatsApp Business Account (WABA) Node
  console.log('\n--- TEST 2: Meta Graph API WABA Node Access ---');
  try {
    const wabaUrl = `https://graph.facebook.com/v25.0/${wabaId}?fields=id,name,currency,timezone_id,message_template_namespace`;
    const res = await fetch(wabaUrl, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    console.log('  HTTP Status:', res.status, res.statusText);

    if (res.ok) {
      console.log('  [PASS] WABA Node Verified:');
      console.log('    ID:', data.id);
      console.log('    Name:', data.name);
      console.log('    Currency:', data.currency);
      console.log('    Timezone ID:', data.timezone_id);
      console.log('    Template Namespace:', data.message_template_namespace);
    } else {
      console.log('  [FAIL / BLOCKED] Provider Response:');
      console.log('    Error Code:', data.error?.code);
      console.log('    Error Subcode:', data.error?.error_subcode);
      console.log('    Type:', data.error?.type);
      console.log('    Message:', data.error?.message);
    }
  } catch (err) {
    console.log('  [ERROR] Network or fetch failure:', err.message);
  }

  // Test 3: Query Message Templates
  console.log('\n--- TEST 3: WABA Pre-Approved Message Templates ---');
  try {
    const tplUrl = `https://graph.facebook.com/v25.0/${wabaId}/message_templates?limit=10`;
    const res = await fetch(tplUrl, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    console.log('  HTTP Status:', res.status, res.statusText);

    if (res.ok) {
      const templates = data.data || [];
      console.log(`  [PASS] Retrieved ${templates.length} templates:`);
      templates.slice(0, 5).forEach((t, i) => {
        console.log(`    ${i + 1}. Name: "${t.name}" | Status: ${t.status} | Category: ${t.category} | Lang: ${t.language}`);
      });
    } else {
      console.log('  [FAIL / BLOCKED] Provider Response:');
      console.log('    Error Code:', data.error?.code);
      console.log('    Error Subcode:', data.error?.error_subcode);
      console.log('    Type:', data.error?.type);
      console.log('    Message:', data.error?.message);
    }
  } catch (err) {
    console.log('  [ERROR] Network or fetch failure:', err.message);
  }

  console.log('\n========================================================================');
  console.log('PROVIDER CONNECTIVITY TEST EXECUTION COMPLETED');
  console.log('========================================================================');
}

runTest();
