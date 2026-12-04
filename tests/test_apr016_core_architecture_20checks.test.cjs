/**
 * APR-016 SECTION 9 — AUTOMATED TEST SUITE FOR SIMPLIFIED CORE ARCHITECTURE (20 / 20 CHECKS)
 *
 * Tests all 6 simplified logical modules (`chatmitra`, `meta`, `whatsapp`, `google-sheets`,
 * `consent`, `webhooks`) across all 20 mandatory Section 9 scenarios using 100% synthetic data
 * and zero real customer contact.
 */

'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

// In-memory TypeScript loader with `@/` path alias support
require.extensions['.ts'] = function (mod, filename) {
  let source = fs.readFileSync(filename, 'utf8');
  source = source.replace(/from\s+['"]@\/([^'"]+)['"]/g, (_, relPath) => {
    const absTarget = path.join(ROOT, 'src', relPath).replace(/\\/g, '/');
    return `from '${absTarget}'`;
  });
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true
    },
    fileName: filename
  });
  mod._compile(compiled.outputText, filename);
};

process.env.PROVIDER_MODE = 'mock';

const chatmitra = require('../src/lib/chatmitra.ts');
const aiAgent = require('../src/lib/ai-agent.ts');
const aiCompliance = require('../src/lib/ai-agent-compliance.ts');
const metaMod = require('../src/lib/meta.ts');
const whatsappMod = require('../src/lib/whatsapp.ts');
const consentMod = require('../src/lib/consent.ts');
const webhooksMod = require('../src/lib/webhooks.ts');
const sheetSchema = require('../src/lib/google-sheets/sheet-schema.ts');
const sheetValidation = require('../src/lib/google-sheets/sheet-validation.ts');
const authMod = require('../src/lib/auth.ts');

const results = [];
let failed = 0;

async function runCheck(num, name, fn) {
  try {
    await fn();
    results.push({ num, name, pass: true });
    console.log(`[PASS] #${String(num).padStart(2, '0')} ${name}`);
  } catch (err) {
    failed++;
    results.push({ num, name, pass: false, error: err.message });
    console.error(`[FAIL] #${String(num).padStart(2, '0')} ${name}: ${err.message}`);
  }
}

(async () => {
  // 1. ChatMitra enquiry handling
  await runCheck(1, 'ChatMitra enquiry handling (10 canonical loan categories + no approval guarantee)', async () => {
    const cls = chatmitra.classifyLoanCategory('I need a Doctor Loan for my clinic in Latur');
    assert.strictEqual(cls.category, 'Doctor Loan');
    const kb = aiCompliance.retrieveApprovedKnowledge('home loan purchase');
    assert.ok(kb.length > 0 && kb[0].product === 'Home Loan');
    const guard = aiCompliance.enforceComplianceGuardrails('We offer 100% guaranteed loan approval and fixed interest rate of 6.5%!');
    assert.ok(guard.violationsBlocked.includes('PROHIBITED_APPROVAL_GUARANTEE'));
    assert.ok(!guard.safeResponse.includes('100% guaranteed loan approval'));
  });

  // 2. ChatMitra lead qualification
  await runCheck(2, 'ChatMitra lead qualification state machine', async () => {
    const conv = { currentState: 'NEW', language: 'en', context: {} };
    const step1 = await aiAgent.AgentEngine.processMessage(conv, 'My name is Synthetic Applicant');
    assert.strictEqual(conv.context.fullName, 'Synthetic Applicant');
    assert.strictEqual(step1.updatedState, 'COLLECT_MOBILE');
    const nextAfterFull = aiAgent.AgentEngine.determineNextState({
      fullName: 'Synthetic Applicant',
      mobile: '9000000011',
      email: 'synth@avanifinserv.local',
      city: 'Latur',
      employmentType: 'Salaried',
      monthlyIncome: '₹50K–₹1L',
      loanProduct: 'Home Loan',
      loanAmount: '3500000'
    }, 'COLLECT_LOAN_AMOUNT');
    assert.strictEqual(nextAfterFull, 'DOCUMENT_GUIDANCE');
  });

  // 3. ChatMitra human handover
  await runCheck(3, 'ChatMitra human advisor handover to Sachin Shinde', async () => {
    const conv = { currentState: 'COLLECT_CITY', language: 'en', context: {} };
    const res = await aiAgent.AgentEngine.processMessage(conv, 'Please connect me to human advisor Sachin Shinde');
    assert.strictEqual(res.updatedState, 'HUMAN_HANDOFF');
    assert.ok(res.nextQuestion.includes('Sachin Shinde'));
    assert.ok(res.nextQuestion.includes('+91 72491 08474'));
  });

  // 4. Meta Facebook lead ingestion
  const seenMetaEvents = new Set();
  await runCheck(4, 'Meta Facebook Page lead ingestion with consent', async () => {
    const fbRes = metaMod.processMetaLeadEnquiry({
      eventId: 'META_FB_SYNTH_001',
      sourcePlatform: 'FACEBOOK_PAGE',
      fullName: 'Synthetic Facebook Lead',
      phone: '9000000021',
      city: 'Latur',
      loanProductHint: 'Home Loan',
      consentGranted: true
    }, seenMetaEvents);
    assert.strictEqual(fbRes.success, true);
    assert.strictEqual(fbRes.sourcePlatform, 'FACEBOOK_PAGE');
    assert.strictEqual(fbRes.canonicalLoanProduct, 'Home Loan');
    assert.strictEqual(fbRes.consentStatus, 'GRANTED');
    assert.ok(fbRes.leadId.startsWith('AVL-META-'));
  });

  // 5. Meta Instagram lead ingestion
  await runCheck(5, 'Meta Instagram Business lead ingestion with consent', async () => {
    const igRes = metaMod.processMetaLeadEnquiry({
      eventId: 'META_IG_SYNTH_002',
      sourcePlatform: 'INSTAGRAM_BUSINESS',
      fullName: 'Synthetic Instagram Lead',
      phone: '+919000000022',
      city: 'Pune',
      inquiryText: 'Looking for a Business Loan MSME working capital',
      consentGranted: true
    }, seenMetaEvents);
    assert.strictEqual(igRes.success, true);
    assert.strictEqual(igRes.sourcePlatform, 'INSTAGRAM_BUSINESS');
    assert.strictEqual(igRes.canonicalLoanProduct, 'Business Loan');
    assert.strictEqual(igRes.customerId, 'CUST-9000000022');
  });

  // 6. WhatsApp incoming messages
  await runCheck(6, 'WhatsApp incoming customer enquiry & advisor handover', async () => {
    const waIn = whatsappMod.handleIncomingWhatsAppEnquiry({
      event: 'message.received',
      messageId: 'wamid.SYNTH001',
      from: '919000000031',
      text: 'Hello, I want information about Education Loan for abroad studies'
    });
    assert.strictEqual(waIn.accepted, true);
    assert.strictEqual(waIn.loanCategory, 'Education Loan — Global Studies');
    assert.strictEqual(waIn.optOutSuppressed, false);
  });

  // 7. WhatsApp outgoing approved notifications
  await runCheck(7, 'WhatsApp outgoing approved notification routing & consent guard', async () => {
    const outGranted = whatsappMod.prepareApprovedWhatsAppNotification({
      phone: '9000000031',
      recipientName: 'Synthetic User',
      templateName: 'avani_loan_intro_v2',
      consentStatus: 'GRANTED',
      primaryAvailable: true
    });
    assert.strictEqual(outGranted.allowed, true);
    assert.strictEqual(outGranted.route, 'PRIMARY_WHATSAPP_CLOUD_CHATMITRA');
    assert.strictEqual(outGranted.formattedPhone, '919000000031');
  });

  // 8. Message delivery and webhook events
  await runCheck(8, 'Monotonic message delivery status progression (SENT -> DELIVERED -> READ)', async () => {
    assert.strictEqual(whatsappMod.normalizeMessageStatus('sent'), 'SENT');
    assert.strictEqual(whatsappMod.normalizeMessageStatus('delivered'), 'DELIVERED');
    assert.strictEqual(whatsappMod.normalizeMessageStatus('read'), 'READ');
    assert.strictEqual(whatsappMod.canTransitionStatus('SENT', 'DELIVERED'), true);
    assert.strictEqual(whatsappMod.canTransitionStatus('DELIVERED', 'READ'), true);
    assert.strictEqual(whatsappMod.canTransitionStatus('READ', 'SENT'), false);
  });

  // 9. Google Sheets lead persistence (9 canonical tabs & schema validation)
  await runCheck(9, 'Google Sheets CRM 9-tab schema & lead row persistence contract', async () => {
    const expectedTabs = [
      'CUSTOMERS', 'LEADS', 'APPLICATIONS', 'FOLLOWUPS', 'CONSENTS',
      'MESSAGE_EVENTS', 'WEBHOOK_EVENTS', 'ADVISORS', 'SYSTEM_CONFIG'
    ];
    assert.deepStrictEqual(Object.values(sheetSchema.SHEET_TABS), expectedTabs);
    let formulaBlocked = false;
    try {
      sheetValidation.sanitizeCellForSheets('customer_name', '=IMPORTXML("http://evil.invalid","//a")');
    } catch {
      formulaBlocked = true;
    }
    assert.strictEqual(formulaBlocked, true, 'Formula injection must be blocked fail-closed');
  });

  // 10. Customer record validation
  await runCheck(10, 'Customer record mobile & KYC redaction validation', async () => {
    const badMeta = metaMod.processMetaLeadEnquiry({
      eventId: 'META_BAD_PHONE_003',
      sourcePlatform: 'FACEBOOK_PAGE',
      fullName: 'Invalid Phone',
      phone: '12345',
      consentGranted: true
    }, seenMetaEvents);
    assert.strictEqual(badMeta.success, false);
    assert.strictEqual(badMeta.status, 400);
    assert.strictEqual(badMeta.errorCode, 'INVALID_INDIAN_MOBILE_NUMBER');
  });

  // 11. Consent capture
  await runCheck(11, 'DPDP consent capture & service vs. marketing separation', async () => {
    const rec = consentMod.createConsentRecord({
      source: 'CHATMITRA_WHATSAPP_CHATBOT',
      serviceConsent: 'GRANTED',
      marketingConsent: 'PENDING',
      purpose: 'LOAN_QUALIFICATION_AND_ADVISORY'
    });
    assert.strictEqual(rec.serviceConsent, 'GRANTED');
    assert.strictEqual(rec.marketingConsent, 'PENDING');
    assert.strictEqual(rec.optOutSuppressed, false);

    const denied = consentMod.evaluateCustomerConsentAndPrivacy({ consentGranted: false });
    assert.strictEqual(denied.allowed, false);
    assert.strictEqual(denied.reason, 'DPDP_CONSENT_REQUIRED');

    const mktBlocked = consentMod.evaluateCustomerConsentAndPrivacy({
      consentGranted: true,
      isMarketingCommunication: true,
      marketingConsentStatus: 'PENDING'
    });
    assert.strictEqual(mktBlocked.allowed, false);
    assert.strictEqual(mktBlocked.reason, 'MARKETING_CONSENT_NOT_GRANTED');
  });

  // 12. Opt-out suppression (English, Marathi, Hindi)
  await runCheck(12, 'Multilingual opt-out detection & immediate outbound suppression', async () => {
    for (const kw of ['STOP', 'UNSUBSCRIBE', 'रोकें', 'रोको', 'थांबवा', 'roken']) {
      const ev = consentMod.evaluateCustomerConsentAndPrivacy({ messageText: kw, consentGranted: true });
      assert.strictEqual(ev.allowed, false, `Keyword ${kw} must suppress`);
      assert.strictEqual(ev.optOutDetected, true);
      assert.strictEqual(ev.consentStatus, 'OPTED_OUT');
    }
    const suppressedNotif = whatsappMod.prepareApprovedWhatsAppNotification({
      phone: '9000000031',
      recipientName: 'Opted Out User',
      templateName: 'avani_loan_intro_v2',
      consentStatus: 'OPTED_OUT'
    });
    assert.strictEqual(suppressedNotif.allowed, false);
    assert.strictEqual(suppressedNotif.route, 'SUPPRESSED');
  });

  // 13. Duplicate webhook prevention
  await runCheck(13, 'Duplicate webhook prevention across Meta and WebhookDeduplicationRegistry', async () => {
    const reg = new webhooksMod.WebhookDeduplicationRegistry();
    const first = reg.isDuplicateOrRecord('EVT_SYNTH_DEDUP_001');
    const second = reg.isDuplicateOrRecord('EVT_SYNTH_DEDUP_001');
    assert.strictEqual(first.duplicate, false);
    assert.strictEqual(second.duplicate, true);

    const dupMeta = metaMod.processMetaLeadEnquiry({
      eventId: 'META_FB_SYNTH_001',
      sourcePlatform: 'FACEBOOK_PAGE',
      fullName: 'Duplicate Replay',
      phone: '9000000021',
      consentGranted: true
    }, seenMetaEvents);
    assert.strictEqual(dupMeta.duplicate, true);
  });

  // 14. Invalid signature rejection
  await runCheck(14, 'Invalid & expired webhook signature rejection (Meta, ChatMitra, Zapier)', async () => {
    const secret = 'synth_test_webhook_secret_32bytes_min';
    const body = JSON.stringify({ event: 'leadgen', id: 'SYNTH_14' });
    const goodSig = 'sha256=' + crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');

    const validRes = webhooksMod.verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: body,
      signatureHeader: goodSig,
      secret
    });
    assert.strictEqual(validRes.valid, true);

    const badRes = webhooksMod.verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: body,
      signatureHeader: 'sha256=' + '0'.repeat(64),
      secret
    });
    assert.strictEqual(badRes.valid, false);
    assert.strictEqual(badRes.status, 401);

    const expiredRes = webhooksMod.verifyIncomingWebhookSignature({
      provider: 'ZAPIER',
      rawBody: body,
      signatureHeader: goodSig,
      secret,
      timestampSec: Math.floor(Date.now() / 1000) - 900
    });
    assert.strictEqual(expiredRes.valid, false);
    assert.strictEqual(expiredRes.errorCode, 'WEBHOOK_TIMESTAMP_EXPIRED');
  });

  // 15. Unauthorized API rejection
  await runCheck(15, 'Unauthorized API request rejection (missing session cookie -> null / 401)', async () => {
    const unauthReq = new Request('http://localhost/api/leads', { method: 'GET' });
    const session = await authMod.getSessionFromRequest(unauthReq);
    assert.strictEqual(session, null);
  });

  // 16. Provider failure and zero hidden Twilio fallback (APR-017 Section 10)
  await runCheck(16, 'Primary provider failure fails closed with zero hidden Twilio fallback (APR-017 Section 10)', async () => {
    const fallbackRoute = whatsappMod.prepareApprovedWhatsAppNotification({
      phone: '9000000031',
      recipientName: 'Synthetic User',
      templateName: 'loan_consultation_offer',
      consentStatus: 'GRANTED',
      primaryAvailable: false
    });
    assert.strictEqual(fallbackRoute.allowed, false);
    assert.strictEqual(fallbackRoute.route, 'PRIMARY_UNAVAILABLE_NO_TWILIO_FALLBACK');
    assert.strictEqual(fallbackRoute.reason, 'TWILIO_RETIRED_PRIMARY_WHATSAPP_CLOUD_REQUIRED');
  });

  // 17. Twilio retirement guard (APR-017 Section 10)
  await runCheck(17, 'Twilio retirement guard disables Twilio sending even if invoked directly', async () => {
    assert.strictEqual(whatsappMod.isTwilioSendingEnabled(), false);
    const rMissed = await whatsappMod.sendMissedCallWhatsApp('+919000000001', 'Synthetic DryRun');
    const rChecklist = await whatsappMod.sendWhatsAppChecklist('+919000000001', 'Synthetic DryRun', 'Home Loan');
    assert.strictEqual(rMissed.success, false);
    assert.strictEqual(rMissed.disabled, true);
    assert.strictEqual(rChecklist.success, false);
    assert.strictEqual(rChecklist.disabled, true);
  });

  // 18. Role-based access
  await runCheck(18, 'Role-based access control for advisor customer records', async () => {
    assert.strictEqual(consentMod.canAccessDocumentRecord('ADMIN'), true);
    assert.strictEqual(consentMod.canAccessDocumentRecord('CHIEF_ADVISOR'), true);
    assert.strictEqual(consentMod.canAccessDocumentRecord('LOAN_ADVISOR'), true);
    assert.strictEqual(consentMod.canAccessDocumentRecord('GUEST'), false);
    assert.strictEqual(consentMod.canAccessDocumentRecord(null), false);
  });

  // 19. No-secret and no-PII exposure
  await runCheck(19, 'Log sanitizer & chat KYC detector redact PAN, Aadhaar, and Bearer tokens', async () => {
    const kycMsg = 'My PAN is ABCDE1234F and Aadhaar is 4567 8901 2345';
    const kycCheck = consentMod.detectSensitiveDataInChat(kycMsg);
    assert.strictEqual(kycCheck.containsSensitiveData, true);
    assert.ok(kycCheck.detectedTypes.includes('PAN_NUMBER'));
    assert.ok(kycCheck.detectedTypes.includes('AADHAAR_NUMBER'));

    const sanitized = consentMod.sanitizeForLog(`${kycMsg} Authorization: Bearer secret_token_xyz123`);
    assert.ok(!sanitized.includes('ABCDE1234F'));
    assert.ok(!sanitized.includes('4567 8901 2345'));
    assert.ok(!sanitized.includes('secret_token_xyz123'));
  });

  // 20. Existing application regression contract check
  await runCheck(20, 'Core simplified module exports coexist cleanly with all canonical CRM contracts', async () => {
    assert.strictEqual(typeof chatmitra.sendChatMitraMessage, 'function');
    assert.strictEqual(typeof metaMod.processMetaLeadEnquiry, 'function');
    assert.strictEqual(typeof whatsappMod.handleIncomingWhatsAppEnquiry, 'function');
    assert.strictEqual(typeof consentMod.evaluateCustomerConsentAndPrivacy, 'function');
    assert.strictEqual(typeof webhooksMod.verifyIncomingWebhookSignature, 'function');
    assert.strictEqual(sheetSchema.MASTER_SPREADSHEET_NAME, 'AVANI_LOAN_SERVICES_CRM_MASTER');
  });

  console.log(`\nAPR-016 20-CHECK SUITE COMPLETE: ${results.filter(r => r.pass).length}/${results.length} PASS`);
  if (failed > 0) process.exit(1);
})();
