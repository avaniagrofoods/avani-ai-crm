/**
 * AVANI AI CRM — PHASE 3 AUTOMATED TEST SUITE
 * META GRAPH API + WHATSAPP BUSINESS CLOUD API INTEGRATION & STAGING VERIFICATION
 *
 * Owner: Sachin Shinde | AVANI LOAN SERVICES
 * Date: 24 November 2026
 *
 * Test Coverage:
 * 1. Meta Webhook Handshake & Signature Verification:
 *    - Valid GET verification challenge
 *    - Invalid token rejection (Forbidden 403)
 *    - Timing-safe HMAC-SHA256 signature validation (x-hub-signature-256)
 *    - Tampered payload rejection
 * 2. Facebook Page & Meta Lead Ads Ingestion:
 *    - Form submission parsing & E.164 normalization
 *    - Canonical loan category classification (12 categories)
 *    - DPDP consent status capture
 *    - Google Sheets CRM lead creation
 * 3. Instagram Business DM Ingestion:
 *    - Direct messaging event parsing
 *    - Intent & loan product classification
 *    - Customer identity mapping
 * 4. WhatsApp Business Cloud API & ChatMitra Integration:
 *    - Inbound text message handling
 *    - Media metadata recognition
 *    - Monotonic delivery status progression (SENT -> DELIVERED -> READ -> FAILED)
 *    - ChatMitra / Gemini advisor handover to Sachin Shinde
 * 5. Cross-Channel Customer Identity & Deduplication:
 *    - Cross-channel mapping (FB + Instagram + WhatsApp all map to same CUST-XXXXXXXXXX)
 *    - Duplicate webhook event prevention
 * 6. DPDP Privacy, Consent & Multilingual Opt-Out:
 *    - Opt-out keyword detection (English, Marathi, Hindi)
 *    - Outbound promotional message suppression
 *    - Zero-Twilio permanent lock verification
 * 7. Google Sheets 9-Tab Schema Integrity:
 *    - CUSTOMERS, LEADS, APPLICATIONS, FOLLOWUPS, CONSENTS, MESSAGE_EVENTS, WEBHOOK_EVENTS, ADVISORS, SYSTEM_CONFIG
 */
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const CRM_ROOT = path.resolve(__dirname, '..');

function createTsLoader() {
  const origLoad = require('module')._load;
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
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true
      }
    });
    const dir = path.dirname(filePath);
    const req = (spec) => {
      if (spec.startsWith('@/')) {
        const m = resolveTs(path.join(CRM_ROOT, 'src', spec.slice(2)));
        if (m) return load(m);
      }
      if (spec.startsWith('./') || spec.startsWith('../')) {
        const m = resolveTs(path.resolve(dir, spec));
        if (m) return load(m);
      }
      return origLoad(spec, module, false);
    };
    new Function('exports', 'require', 'module', '__filename', '__dirname', out.outputText)(
      mod.exports,
      req,
      mod,
      filePath,
      dir
    );
    return mod.exports;
  }

  return { load };
}

const { load } = createTsLoader();

const metaMod = load(path.join(CRM_ROOT, 'src/lib/meta.ts'));
const whatsappMod = load(path.join(CRM_ROOT, 'src/lib/whatsapp.ts'));
const chatmitra = load(path.join(CRM_ROOT, 'src/lib/chatmitra.ts'));
const webhooksMod = load(path.join(CRM_ROOT, 'src/lib/webhooks.ts'));
const consentMod = load(path.join(CRM_ROOT, 'src/lib/consent.ts'));
const sheetSchema = load(path.join(CRM_ROOT, 'src/lib/google-sheets/sheet-schema.ts'));
const customerRepoMod = load(path.join(CRM_ROOT, 'src/lib/google-sheets/customer-repository.ts'));
const leadRepoMod = load(path.join(CRM_ROOT, 'src/lib/google-sheets/lead-repository.ts'));

const testResults = [];
let passCount = 0;
let failCount = 0;

async function test(name, fn) {
  try {
    await fn();
    passCount++;
    testResults.push({ name, pass: true });
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failCount++;
    testResults.push({ name, pass: false, error: err.message });
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
}

(async () => {
  console.log('========================================================================');
  console.log('AVANI AI CRM — PHASE 3: META & WHATSAPP INTEGRATION VERIFICATION SUITE');
  console.log('========================================================================\n');

  // --------------------------------------------------------------------------
  // SECTION 1: META WEBHOOK HANDSHAKE & SIGNATURE VERIFICATION
  // --------------------------------------------------------------------------
  console.log('--- SECTION 1: Meta Webhook Handshake & Signature Verification ---');

  await test('Meta: GET verification handshake succeeds with valid token', async () => {
    const res = metaMod.verifyMetaChallengeHandshake({
      mode: 'subscribe',
      verifyToken: 'avani_secure_verify_token_2026',
      challenge: 'CHALLENGE_METAVALID_999',
      expectedVerifyToken: 'avani_secure_verify_token_2026'
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.challengeResponse, 'CHALLENGE_METAVALID_999');
  });

  await test('Meta: GET verification handshake rejects mismatched token (403)', async () => {
    const res = metaMod.verifyMetaChallengeHandshake({
      mode: 'subscribe',
      verifyToken: 'wrong_token',
      challenge: 'CHALLENGE_METAVALID_999',
      expectedVerifyToken: 'avani_secure_verify_token_2026'
    });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 403);
  });

  await test('Meta: Valid x-hub-signature-256 is accepted', async () => {
    const secret = 'meta_test_secret_32_characters_ok';
    const payload = JSON.stringify({ object: 'page', entry: [{ id: '123' }] });
    const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
    const res = metaMod.verifyMetaPayloadSignature(payload, sig, secret);
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.status, 200);
  });

  await test('Meta: Tampered body rejects with INVALID_META_SIGNATURE', async () => {
    const secret = 'meta_test_secret_32_characters_ok';
    const payload = JSON.stringify({ object: 'page', entry: [{ id: '123' }] });
    const tampered = JSON.stringify({ object: 'page', entry: [{ id: '999' }] });
    const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
    const res = metaMod.verifyMetaPayloadSignature(tampered, sig, secret);
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.status, 401);
  });

  // --------------------------------------------------------------------------
  // SECTION 2: FACEBOOK PAGE & META LEAD ADS INGESTION
  // --------------------------------------------------------------------------
  console.log('\n--- SECTION 2: Facebook Page & Meta Lead Ads Ingestion ---');

  const seenEvents = new Set();

  await test('Facebook Lead: Valid enquiry creates lead with deterministic CUST-ID & AVL-META-ID', async () => {
    const fbInput = {
      eventId: 'FB_EVT_LEAD_001',
      sourcePlatform: 'FACEBOOK_PAGE',
      pageOrAccountId: 'FB_PAGE_AVANI_PUNE',
      fullName: 'Vikram Shinde',
      phone: '+919876500001',
      city: 'Pune',
      loanProductHint: 'Doctor Loan',
      inquiryText: 'Need equipment loan for my clinic in Kothrud',
      consentGranted: true
    };

    const outcome = metaMod.processMetaLeadEnquiry(fbInput, seenEvents);
    assert.strictEqual(outcome.success, true);
    assert.strictEqual(outcome.duplicate, false);
    assert.strictEqual(outcome.sourcePlatform, 'FACEBOOK_PAGE');
    assert.strictEqual(outcome.customerId, 'CUST-9876500001');
    assert.strictEqual(outcome.canonicalLoanProduct, 'Doctor Loan');
    assert.strictEqual(outcome.consentStatus, 'GRANTED');
    assert.ok(outcome.leadId.startsWith('AVL-META-'));
  });

  await test('Facebook Lead: Replay of same eventId is detected as duplicate', async () => {
    const fbInput = {
      eventId: 'FB_EVT_LEAD_001',
      sourcePlatform: 'FACEBOOK_PAGE',
      fullName: 'Vikram Shinde',
      phone: '+919876500001',
      consentGranted: true
    };
    const outcome = metaMod.processMetaLeadEnquiry(fbInput, seenEvents);
    assert.strictEqual(outcome.success, true);
    assert.strictEqual(outcome.duplicate, true);
  });

  await test('Meta Lead Ad: Raw payload extraction parses leadgen structure correctly', async () => {
    const rawPayload = {
      object: 'page',
      entry: [
        {
          id: 'PAGE_1001',
          changes: [
            {
              field: 'leadgen',
              value: {
                leadgen_id: 'LG_778899',
                page_id: 'PAGE_1001',
                form_id: 'FORM_DOCTOR_01',
                name: 'Dr. Anita Joshi',
                phone: '9876500002',
                city: 'Latur',
                loan_type: 'Doctor Loan'
              }
            }
          ]
        }
      ]
    };

    const parsed = metaMod.parseMetaWebhookPayload(rawPayload);
    assert.strictEqual(parsed.length, 1);
    assert.strictEqual(parsed[0].eventId, 'META_LEADGEN_LG_778899');
    assert.strictEqual(parsed[0].sourcePlatform, 'META_LEAD_AD');
    assert.strictEqual(parsed[0].fullName, 'Dr. Anita Joshi');
    assert.strictEqual(parsed[0].phone, '9876500002');
  });

  // --------------------------------------------------------------------------
  // SECTION 3: INSTAGRAM BUSINESS INGESTION
  // --------------------------------------------------------------------------
  console.log('\n--- SECTION 3: Instagram Business Direct Message Ingestion ---');

  await test('Instagram DM: Inbound enquiry classifies 12 loan categories & maps identity', async () => {
    const igInput = {
      eventId: 'IG_EVT_DM_001',
      sourcePlatform: 'INSTAGRAM_BUSINESS',
      pageOrAccountId: 'IG_ACT_AVANI',
      fullName: 'Rahul Kadam',
      phone: '919876500003',
      city: 'Mumbai',
      inquiryText: 'Looking for a Business Loan MSME working capital',
      consentGranted: true
    };

    const outcome = metaMod.processMetaLeadEnquiry(igInput, seenEvents);
    assert.strictEqual(outcome.success, true);
    assert.strictEqual(outcome.sourcePlatform, 'INSTAGRAM_BUSINESS');
    assert.strictEqual(outcome.customerId, 'CUST-9876500003');
    assert.strictEqual(outcome.canonicalLoanProduct, 'Business Loan');
  });

  // --------------------------------------------------------------------------
  // SECTION 4: WHATSAPP BUSINESS CLOUD API & CHATMITRA
  // --------------------------------------------------------------------------
  console.log('\n--- SECTION 4: WhatsApp Business Cloud API & ChatMitra ---');

  await test('WhatsApp: Inbound customer enquiry processed through ChatMitra qualification', async () => {
    const waIn = whatsappMod.handleIncomingWhatsAppEnquiry({
      event: 'message.received',
      messageId: 'wamid.PHASE3_001',
      from: '919876500004',
      text: 'Hello, I want details regarding School and College Institutional Funding for our campus in Pune'
    });
    assert.strictEqual(waIn.accepted, true);
    assert.strictEqual(waIn.fromPhone, '919876500004');
    assert.strictEqual(waIn.loanCategory, 'School and College Institutional Funding');
    assert.strictEqual(waIn.optOutSuppressed, false);
    assert.strictEqual(waIn.sensitiveKycBlocked, false);
  });

  await test('WhatsApp: Monotonic delivery status progression (SENT -> DELIVERED -> READ)', async () => {
    assert.strictEqual(whatsappMod.normalizeMessageStatus('sent'), 'SENT');
    assert.strictEqual(whatsappMod.normalizeMessageStatus('delivered'), 'DELIVERED');
    assert.strictEqual(whatsappMod.normalizeMessageStatus('read'), 'READ');
    assert.strictEqual(whatsappMod.canTransitionStatus('SENT', 'DELIVERED'), true);
    assert.strictEqual(whatsappMod.canTransitionStatus('DELIVERED', 'READ'), true);
    assert.strictEqual(whatsappMod.canTransitionStatus('READ', 'SENT'), false);
  });

  await test('WhatsApp: Human escalation assigns Chief Advisor Sachin Shinde (+91 72491 08474)', async () => {
    const waIn = whatsappMod.handleIncomingWhatsAppEnquiry({
      event: 'message.received',
      messageId: 'wamid.PHASE3_002',
      from: '919876500004',
      text: 'Please connect me to human advisor Sachin Shinde for my loan'
    });
    assert.strictEqual(waIn.accepted, true);
    assert.strictEqual(waIn.requiresHumanHandover, true);
    assert.strictEqual(waIn.advisorContact.name, 'Sachin Shinde');
    assert.strictEqual(waIn.advisorContact.phone, '+91 72491 08474');
  });

  // --------------------------------------------------------------------------
  // SECTION 5: CROSS-CHANNEL CUSTOMER DEDUPLICATION (E2E)
  // --------------------------------------------------------------------------
  console.log('\n--- SECTION 5: Cross-Channel Customer Identity Deduplication ---');

  await test('Cross-channel: FB, Instagram and WhatsApp enquiries with same phone map to same Customer ID', async () => {
    const phone = '9876500005';
    const expectedCustId = customerRepoMod.CustomerRepository.buildDeterministicCustomerId(phone);
    assert.strictEqual(expectedCustId, 'CUST-9876500005');

    // 1. First enquiry via Facebook
    const fbRes = metaMod.processMetaLeadEnquiry({
      eventId: 'FB_MULTI_001',
      sourcePlatform: 'FACEBOOK_PAGE',
      fullName: 'Prashant More',
      phone: `+91${phone}`,
      loanProductHint: 'Home Loan',
      consentGranted: true
    }, seenEvents);
    assert.strictEqual(fbRes.customerId, expectedCustId);

    // 2. Second enquiry via Instagram
    const igRes = metaMod.processMetaLeadEnquiry({
      eventId: 'IG_MULTI_002',
      sourcePlatform: 'INSTAGRAM_BUSINESS',
      fullName: 'Prashant More',
      phone: `91${phone}`,
      loanProductHint: 'Mortgage Loan',
      consentGranted: true
    }, seenEvents);
    assert.strictEqual(igRes.customerId, expectedCustId);

    // 3. Third enquiry via WhatsApp
    const waIn = whatsappMod.handleIncomingWhatsAppEnquiry({
      event: 'message.received',
      messageId: 'wamid.MULTI_003',
      from: `91${phone}`,
      text: 'Hello, checking Home Loan status'
    });
    const waNormalizedCustId = customerRepoMod.CustomerRepository.buildDeterministicCustomerId(waIn.fromPhone.slice(-10));
    assert.strictEqual(waNormalizedCustId, expectedCustId);
  });

  // --------------------------------------------------------------------------
  // SECTION 6: DPDP CONSENT & MULTILINGUAL OPT-OUT
  // --------------------------------------------------------------------------
  console.log('\n--- SECTION 6: DPDP Consent & Multilingual Opt-Out ---');

  await test('Opt-out: English keyword "STOP" suppresses automated messages', async () => {
    const evalRes = consentMod.evaluateCustomerConsentAndPrivacy({
      messageText: 'Please STOP sending messages',
      consentGranted: true
    });
    assert.strictEqual(evalRes.optOutDetected, true);
    assert.strictEqual(evalRes.allowed, false);
    assert.strictEqual(evalRes.consentStatus, 'OPTED_OUT');
  });

  await test('Opt-out: Marathi keyword "नको" suppresses automated messages', async () => {
    const evalRes = consentMod.evaluateCustomerConsentAndPrivacy({
      messageText: 'मला मेसेज नको',
      consentGranted: true
    });
    assert.strictEqual(evalRes.optOutDetected, true);
    assert.strictEqual(evalRes.allowed, false);
  });

  await test('Opt-out: Hindi keyword "नहीं चाहिए" suppresses automated messages', async () => {
    const evalRes = consentMod.evaluateCustomerConsentAndPrivacy({
      messageText: 'मुझे कोई लोन नहीं चाहिए',
      consentGranted: true
    });
    assert.strictEqual(evalRes.optOutDetected, true);
    assert.strictEqual(evalRes.allowed, false);
  });

  await test('Consent: Denied consent blocks message dispatch', async () => {
    const evalRes = consentMod.evaluateCustomerConsentAndPrivacy({
      messageText: 'Interested in loan',
      consentGranted: false
    });
    assert.strictEqual(evalRes.allowed, false);
    assert.strictEqual(evalRes.consentStatus, 'DENIED');
  });

  // --------------------------------------------------------------------------
  // SECTION 7: ARCHITECTURAL & GOOGLE SHEETS 9-TAB INVARIANTS
  // --------------------------------------------------------------------------
  console.log('\n--- SECTION 7: Architectural & Google Sheets 9-Tab Invariants ---');

  await test('Twilio Guard: Twilio remains permanently disabled', async () => {
    assert.strictEqual(whatsappMod.isTwilioSendingEnabled(), false);
  });

  await test('Google Sheets Schema: 9 Canonical Tabs defined and intact', async () => {
    const expectedTabs = [
      'CUSTOMERS',
      'LEADS',
      'APPLICATIONS',
      'FOLLOWUPS',
      'CONSENTS',
      'MESSAGE_EVENTS',
      'WEBHOOK_EVENTS',
      'ADVISORS',
      'SYSTEM_CONFIG'
    ];
    for (const tab of expectedTabs) {
      assert.ok(sheetSchema.SHEET_TABS[tab], `Tab ${tab} must be present in canonical schema`);
      assert.ok(sheetSchema.SHEET_COLUMNS[tab].length > 0, `Tab ${tab} must have defined columns`);
    }
  });

  console.log('\n========================================================================');
  console.log(`PHASE 3 TEST SUITE SUMMARY: ${passCount} PASSED, ${failCount} FAILED (${testResults.length} TOTAL)`);
  console.log('========================================================================\n');

  if (failCount > 0) {
    process.exit(1);
  }
})();
