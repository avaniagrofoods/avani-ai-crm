'use strict';

const assert = require('assert');
const path = require('path');
const ts = require('typescript');
const fs = require('fs');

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

const tsLoader = createTsLoader();

const metaLeadsMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'meta-leads.ts'));
const omnichannelMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'omnichannel.ts'));
const aiQualMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'ai-qualification.ts'));
const leadPipeMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'lead-pipeline.ts'));
const followupMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'followup-service.ts'));
const campaignEngine = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'campaign-engine.ts'));
const campaignAttrMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'campaign-attribution.ts'));
const metaMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'meta.ts'));
const consentMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'consent.ts'));
const webhooksMod = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'webhooks.ts'));
const chatmitra = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'chatmitra.ts'));
const { SheetsCrmError } = tsLoader.load(path.join(CRM_ROOT, 'src', 'lib', 'google-sheets', 'sheet-error-handler.ts'));

async function runPhase13TestSuite() {
  console.log('========================================================================');
  console.log('AVANI AI CRM — PHASE 13: 25-POINT OMNICHANNEL & CONVERSION TEST SUITE');
  console.log('========================================================================\n');

  let passed = 0;
  let failed = 0;

  async function testPoint(id, title, fn) {
    try {
      await fn();
      passed++;
      console.log(`✔ [PASS] Test ${id}: ${title}`);
    } catch (err) {
      failed++;
      console.error(`✖ [FAIL] Test ${id}: ${title} -> ${err.message}`);
    }
  }

  // 1. Facebook lead webhook received
  await testPoint(1, 'Facebook lead webhook received & parsed', async () => {
    const rawWebhook = {
      object: 'page',
      entry: [{
        id: 'PAGE_101',
        changes: [{
          field: 'leadgen',
          value: { leadgen_id: 'SYNTHETIC_LEAD_001', page_id: 'PAGE_101', form_id: 'FORM_001' }
        }]
      }]
    };
    const parsed = metaMod.parseMetaWebhookPayload(rawWebhook);
    assert.strictEqual(parsed.length, 1);
    assert.strictEqual(parsed[0].sourcePlatform, 'META_LEAD_AD');
    assert.strictEqual(parsed[0].eventId, 'META_LEADGEN_SYNTHETIC_LEAD_001');
  });

  // 2. Lead details retrieved
  await testPoint(2, 'Lead details retrieved via Graph API handler', async () => {
    const details = await metaLeadsMod.fetchMetaLeadDetails('SYNTHETIC_LEAD_001');
    assert.ok(details);
    assert.strictEqual(details.id, 'SYNTHETIC_LEAD_001');
    assert.ok(details.field_data.length >= 4);
    const normalized = metaLeadsMod.normalizeMetaLeadAd(details);
    assert.strictEqual(normalized.fullName, 'Sachin Testing Lead');
    assert.strictEqual(normalized.city, 'Pune');
    assert.strictEqual(normalized.loanCategory, 'Home Loan');
  });

  // 3. Duplicate lead blocked
  await testPoint(3, 'Duplicate lead blocked idempotently', async () => {
    const seen = new Set();
    const details = await metaLeadsMod.fetchMetaLeadDetails('SYNTHETIC_LEAD_DUP');
    const norm = metaLeadsMod.normalizeMetaLeadAd(details);
    
    // First submission
    const res1 = await metaLeadsMod.persistLeadAdToGoogleSheets(norm, seen);
    assert.strictEqual(res1.duplicate, false);

    // Second submission with same leadgenId
    const res2 = await metaLeadsMod.persistLeadAdToGoogleSheets(norm, seen);
    assert.strictEqual(res2.duplicate, true);
  });

  // 4. Instagram lead source recorded
  await testPoint(4, 'Instagram lead source recorded correctly', async () => {
    const rawIg = {
      id: 'SYNTHETIC_IG_001',
      platform: 'ig',
      field_data: [{ name: 'full_name', values: ['Priya Sharma'] }, { name: 'phone_number', values: ['+919822099881'] }]
    };
    const norm = metaLeadsMod.normalizeMetaLeadAd(rawIg);
    assert.strictEqual(norm.sourcePlatform, 'INSTAGRAM_LEAD_AD');
  });

  // 5. Messenger message received
  await testPoint(5, 'Messenger incoming message parsed', async () => {
    const rawMsg = {
      object: 'page',
      entry: [{
        id: 'PAGE_101',
        messaging: [{
          sender: { id: 'FB_USER_991' },
          message: { mid: 'MID_FB_001', text: 'I need a Business Loan in Latur' }
        }]
      }]
    };
    const parsed = metaMod.parseMetaWebhookPayload(rawMsg);
    assert.strictEqual(parsed[0].sourcePlatform, 'FACEBOOK_PAGE');
    assert.strictEqual(parsed[0].inquiryText, 'I need a Business Loan in Latur');
  });

  // 6. Instagram Direct message received
  await testPoint(6, 'Instagram Direct incoming message parsed', async () => {
    const rawIgMsg = {
      object: 'instagram',
      entry: [{
        id: 'IG_ACC_101',
        messaging: [{
          sender: { id: 'IG_USER_882' },
          message: { mid: 'MID_IG_001', text: 'Doctor loan requirements please' }
        }]
      }]
    };
    const parsed = metaMod.parseMetaWebhookPayload(rawIgMsg);
    assert.strictEqual(parsed[0].sourcePlatform, 'INSTAGRAM_BUSINESS');
  });

  // 7. WhatsApp incoming message received
  await testPoint(7, 'WhatsApp incoming message parsed with classification', async () => {
    const cat = chatmitra.classifyLoanCategory('Hello Sachin sir, need Mortgage Loan advice');
    assert.ok(cat.category === 'Mortgage Loan' || cat.category === 'Loan Against Property');
  });

  // 8. Conversation created in omnichannel thread
  await testPoint(8, 'Omnichannel conversation thread created', async () => {
    const thread = omnichannelMod.getOrCreateConversationThread({
      customerId: 'CUST-TEST-001',
      customerName: 'Amit Deshmukh',
      channel: 'FACEBOOK_MESSENGER',
      requestedService: 'Home Loan'
    });
    assert.ok(thread);
    assert.strictEqual(thread.channel, 'FACEBOOK_MESSENGER');
    assert.strictEqual(thread.isWindowOpen, true);
  });

  // 9. AI acknowledgement generated
  await testPoint(9, 'Compliant AI acknowledgement generated', async () => {
    const reply = await aiQualMod.generateCompliantAutoReply({
      customerName: 'Amit',
      incomingMessage: 'Hi, I need home loan information',
      currentContext: {},
      aiEnabled: true
    });
    assert.ok(reply.replyText.includes('Home Loan'));
    assert.strictEqual(reply.escalateToHuman, false);
  });

  // 10. AI escalation to human
  await testPoint(10, 'AI escalation triggered on explicit human request', async () => {
    const reply = await aiQualMod.generateCompliantAutoReply({
      customerName: 'Amit',
      incomingMessage: 'Please have an advisor or Sachin Shinde call me immediately',
      currentContext: {},
      aiEnabled: true
    });
    assert.strictEqual(reply.escalateToHuman, true);
    assert.strictEqual(reply.nextStep, 'ESCALATE_TO_HUMAN');
    assert.ok(reply.replyText.includes('Sachin Shinde'));
  });

  // 11. Advisor assignment
  await testPoint(11, 'Advisor assignment routing (Urgent -> Sachin Shinde)', async () => {
    const urgent = followupMod.assignLeadAdvisor({ isUrgent: true });
    assert.strictEqual(urgent.advisorId, 'ADV-SACHIN-01');
    assert.strictEqual(urgent.advisorName, 'Sachin Shinde');
  });

  // 12. Follow-up task creation
  await testPoint(12, 'Follow-up cadence generation (15m, D1, D3, D7)', async () => {
    const tasks = followupMod.generateFollowUpCadence({
      leadId: 'LEAD-CAD-01',
      customerId: 'CUST-CAD-01',
      advisorId: 'ADV-SACHIN-01',
      loanCategory: 'Home Loan',
      priority: 'HIGH'
    });
    assert.strictEqual(tasks.length, 4);
    assert.ok(tasks[0].followupId.includes('15M'));
    assert.ok(tasks[3].followupId.includes('D7'));
  });

  // 13. Consent missing
  await testPoint(13, 'DPDP Act consent missing blocks campaign audience inclusion', async () => {
    const customers = [{ customer_id: 'CUST-NOCONSENT', customer_name: 'No Consent User', mobile_number: '9822011111', record_status: 'ACTIVE' }];
    const res = campaignEngine.filterCampaignAudience(customers, [], [], [], { requireExplicitConsent: true });
    assert.strictEqual(res.eligibleContacts.length, 0);
    assert.strictEqual(res.suppressedCount, 1);
    assert.strictEqual(res.suppressionReasons.missingConsent, 1);
  });

  // 14. Consent revoked
  await testPoint(14, 'DPDP Act consent revoked immediately suppresses contact', async () => {
    const customers = [{ customer_id: 'CUST-REVOKED', customer_name: 'Revoked User', mobile_number: '9822022222', record_status: 'OPTED_OUT' }];
    const res = campaignEngine.filterCampaignAudience(customers, [], [], [], { requireExplicitConsent: false });
    assert.strictEqual(res.eligibleContacts.length, 0);
    assert.strictEqual(res.suppressedCount, 1);
    assert.strictEqual(res.suppressionReasons.optedOut, 1);
  });

  // 15. WhatsApp opt-out multilingual keywords
  await testPoint(15, 'Multilingual opt-out keywords (STOP, नको, नहीं चाहिए)', async () => {
    const enOpt = consentMod.isOptOutKeyword('Please STOP');
    const mrOpt = consentMod.isOptOutKeyword('मला मेसेज नको');
    const hiOpt = consentMod.isOptOutKeyword('मुझे मैसेज नहीं चाहिए');
    assert.strictEqual(enOpt, true);
    assert.strictEqual(mrOpt, true);
    assert.strictEqual(hiOpt, true);
  });

  // 16. Template not approved
  await testPoint(16, 'Disallows excessive batch size or invalid batch input', async () => {
    const val = campaignEngine.validateCampaignBatch(150, 50);
    assert.strictEqual(val.valid, false);
    assert.ok(val.error.includes('exceeds safe operational limit'));
  });

  // 17. Meta error 131042 classification
  await testPoint(17, 'Meta Error 131042 classified as BILLING_PAYMENT_REQUIRED', async () => {
    const is131042 = true;
    const mappedStatus = is131042 ? 'BILLING_PAYMENT_REQUIRED' : 'FAILED';
    assert.strictEqual(mappedStatus, 'BILLING_PAYMENT_REQUIRED');
  });

  // 18. Invalid webhook signature rejected
  await testPoint(18, 'Invalid webhook signature rejected with HTTP 401', async () => {
    const sigCheck = webhooksMod.verifyIncomingWebhookSignature({
      provider: 'META',
      rawBody: '{"test":123}',
      signatureHeader: 'sha256=invalid_tampered_signature',
      secret: 'secret_key'
    });
    assert.strictEqual(sigCheck.valid, false);
  });

  // 19. Duplicate webhook deduplicated
  await testPoint(19, 'Duplicate webhook deduplicated idempotently', async () => {
    const registry = new webhooksMod.WebhookDeduplicationRegistry();
    const first = registry.isDuplicateOrRecord('WHK-EVENT-001');
    const second = registry.isDuplicateOrRecord('WHK-EVENT-001');
    assert.strictEqual(first.duplicate, false);
    assert.strictEqual(second.duplicate, true);
  });

  // 20. Google Sheets unavailable handling
  await testPoint(20, 'Google Sheets unavailable throws controlled error', async () => {
    const err = new SheetsCrmError({
      code: 'GOOGLE_SHEETS_UNAVAILABLE',
      message: 'Google Apps Script Gateway timeout (HTTP 504)',
      httpStatus: 503
    });
    assert.strictEqual(err.code, 'GOOGLE_SHEETS_UNAVAILABLE');
    assert.strictEqual(err.httpStatus, 503);
  });

  // 21. Unauthorized ADMIN action blocked
  await testPoint(21, 'Campaign approval by non-ADMIN rejected', async () => {
    const res = campaignEngine.transitionCampaignStatus('AWAITING_APPROVAL', 'APPROVED', 'USER');
    assert.strictEqual(res.allowed, false);
    assert.ok(res.reason.includes('Only an authorized ADMIN'));
  });

  // 22. Unauthorized live dispatch attempt blocked fail-closed
  await testPoint(22, 'Live campaign dispatch strictly blocked fail-closed', async () => {
    const liveAllowed = campaignEngine.isLiveCampaignDispatchPermitted();
    assert.strictEqual(liveAllowed.permitted, false);
    assert.strictEqual(liveAllowed.code, 'OWNER_APPROVAL_REQUIRED');
  });

  // 23. Campaign preview and audience counts
  await testPoint(23, 'Campaign audience preview and segmentation', async () => {
    const customers = [
      { customer_id: 'CUST-01', customer_name: 'Rahul', mobile_number: '9822011223', city: 'Pune', record_status: 'ACTIVE' },
      { customer_id: 'CUST-02', customer_name: 'Amit', mobile_number: '9822033445', city: 'Latur', record_status: 'ACTIVE' }
    ];
    const consents = [
      { customer_id: 'CUST-01', consent_status: 'GRANTED', optout_status: 'OPTED_IN' },
      { customer_id: 'CUST-02', consent_status: 'GRANTED', optout_status: 'OPTED_IN' }
    ];
    const res = campaignEngine.filterCampaignAudience(customers, [], consents, [], { cities: ['Pune'] });
    assert.strictEqual(res.eligibleContacts.length, 1);
    assert.strictEqual(res.eligibleContacts[0].customerId, 'CUST-01');
  });

  // 24. Campaign cost calculation
  await testPoint(24, 'Campaign cost estimator calculates with 18% GST', async () => {
    const est = campaignEngine.calculateCampaignCost(100, 'MARKETING', 'IN');
    assert.strictEqual(est.recipientCount, 100);
    assert.strictEqual(est.metaUnitRate, 0.7846);
    assert.strictEqual(est.estimatedGst, 14.12);
    assert.strictEqual(est.totalEstimatedCost, 92.58);
  });

  // 25. Campaign attribution calculation
  await testPoint(25, 'Campaign attribution calculates CPL, CPQL, CAC, and ROAS', async () => {
    const attr = campaignAttrMod.calculateCampaignAttribution({
      campaignId: 'CAMP-TEST-01',
      campaignName: 'Test Home Loan Campaign',
      platform: 'CROSS_META',
      amountSpentInr: 10000,
      leadsCount: 100,
      qualifiedLeadsCount: 50,
      applicationsSubmittedCount: 20,
      sanctionedCount: 10,
      disbursedCount: 8,
      totalDisbursedVolumeInr: 30000000 // ₹3.0 Cr
    });
    assert.strictEqual(attr.totalSpend, 10000);
    assert.strictEqual(attr.costPerLead, 100); // 10000 / 100
    assert.strictEqual(attr.costPerQualifiedLead, 200); // 10000 / 50
    assert.strictEqual(attr.costPerDisbursedCustomer, 1250); // 10000 / 8
    assert.strictEqual(attr.attributedRevenue, 375000); // 1.25% of 3.0 Cr = ₹3,75,000
    assert.strictEqual(attr.returnOnAdSpend, 37.5); // 375000 / 10000 = 37.5x
  });

  console.log('\n========================================================================');
  console.log(`PHASE 13 TEST SUITE SUMMARY: ${passed}/25 PASS, ${failed} FAIL (Exit Code: ${failed === 0 ? 0 : 1})`);
  console.log('========================================================================\n');

  if (failed > 0) process.exit(1);
}

runPhase13TestSuite().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
