/**
 * APR-016 SECTION 7 — SIMPLIFIED LOGICAL MODULE: `meta`
 *
 * Canonical Google Sheets CRM-backed Meta (Facebook Page & Instagram Business)
 * lead and webhook connectivity module. Eliminates legacy MongoDB coupling while
 * preserving signature validation, challenge handshake, consent capture, and
 * canonical 10-category loan classification.
 */

import crypto from 'crypto';
import { classifyLoanCategory } from './chatmitra';
import { parseIndianPhone } from './phone';
import { evaluateCustomerConsentAndPrivacy } from './consent';
import { verifyIncomingWebhookSignature } from './webhooks';

export type MetaChannelSource = 'FACEBOOK_PAGE' | 'INSTAGRAM_BUSINESS' | 'META_LEAD_AD';

export interface SimplifiedMetaLeadInput {
  eventId: string;
  sourcePlatform: MetaChannelSource;
  pageOrAccountId?: string;
  formId?: string;
  fullName: string;
  phone: string;
  email?: string;
  city?: string;
  inquiryText?: string;
  loanProductHint?: string;
  consentGranted: boolean;
}

export interface SimplifiedMetaLeadOutcome {
  success: boolean;
  status: number;
  duplicate?: boolean;
  leadId?: string;
  customerId?: string;
  sourcePlatform: MetaChannelSource;
  canonicalLoanProduct?: string;
  consentStatus: string;
  errorCode?: string;
}

/**
 * Verifies Meta webhook GET challenge handshake (`hub.mode=subscribe`).
 */
export function verifyMetaChallengeHandshake(params: {
  mode?: string | null;
  verifyToken?: string | null;
  challenge?: string | null;
  expectedVerifyToken?: string | null;
}): { ok: boolean; status: number; challengeResponse?: string } {
  const expected = String(params.expectedVerifyToken || '').trim();
  const provided = String(params.verifyToken || '').trim();
  const challenge = String(params.challenge || '');
  if (!expected || params.mode !== 'subscribe' || !provided || !challenge) {
    return { ok: false, status: 403 };
  }
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    return { ok: true, status: 200, challengeResponse: challenge };
  }
  return { ok: false, status: 403 };
}

export function verifyMetaPayloadSignature(rawBody: string, signatureHeader?: string | null, appSecret?: string | null) {
  return verifyIncomingWebhookSignature({
    provider: 'META',
    rawBody,
    signatureHeader,
    secret: appSecret
  });
}

/**
 * Processes a Facebook Page or Instagram Business lead enquiry with strict DPDP consent,
 * E.164 phone validation, deduplication, and canonical loan product mapping.
 */
export function processMetaLeadEnquiry(
  input: SimplifiedMetaLeadInput,
  seenEventIds: Set<string>
): SimplifiedMetaLeadOutcome {
  const eventKey = String(input.eventId || '').trim();
  if (!eventKey) {
    return {
      success: false,
      status: 400,
      sourcePlatform: input.sourcePlatform,
      consentStatus: 'UNKNOWN',
      errorCode: 'MISSING_META_EVENT_ID'
    };
  }

  if (seenEventIds.has(eventKey)) {
    return {
      success: true,
      status: 200,
      duplicate: true,
      sourcePlatform: input.sourcePlatform,
      consentStatus: 'GRANTED'
    };
  }

  const consentCheck = evaluateCustomerConsentAndPrivacy({
    messageText: input.inquiryText,
    consentGranted: input.consentGranted
  });
  if (!consentCheck.allowed) {
    return {
      success: false,
      status: 403,
      sourcePlatform: input.sourcePlatform,
      consentStatus: consentCheck.consentStatus,
      errorCode: consentCheck.reason
    };
  }

  const parsedPhone = parseIndianPhone(input.phone);
  if (!parsedPhone || !/^\+91[6-9]\d{9}$/.test(parsedPhone.formatted)) {
    return {
      success: false,
      status: 400,
      sourcePlatform: input.sourcePlatform,
      consentStatus: consentCheck.consentStatus,
      errorCode: 'INVALID_INDIAN_MOBILE_NUMBER'
    };
  }
  const normalizedPhone = parsedPhone.formatted;

  const classification = classifyLoanCategory(
    `${input.loanProductHint || ''} ${input.inquiryText || ''}`.trim() || 'Personal Loan'
  );
  seenEventIds.add(eventKey);

  const hashSuffix = crypto
    .createHash('sha256')
    .update(`${eventKey}:${normalizedPhone}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();

  return {
    success: true,
    status: 200,
    duplicate: false,
    leadId: `AVL-META-${hashSuffix}`,
    customerId: `CUST-${normalizedPhone.slice(-10)}`,
    sourcePlatform: input.sourcePlatform,
    canonicalLoanProduct: classification.category,
    consentStatus: 'GRANTED'
  };
}

/**
 * Parses raw Meta webhook payload (Leadgen events, Page messaging, Instagram DMs).
 */
export function parseMetaWebhookPayload(body: any): SimplifiedMetaLeadInput[] {
  const inputs: SimplifiedMetaLeadInput[] = [];
  if (!body) return inputs;

  // 1. Direct synthetic / test payload
  if (body.eventId && (body.phone || body.fullName)) {
    inputs.push({
      eventId: String(body.eventId),
      sourcePlatform: body.sourcePlatform || 'META_LEAD_AD',
      pageOrAccountId: body.pageOrAccountId,
      formId: body.formId,
      fullName: body.fullName || 'Prospective Lead',
      phone: body.phone || '',
      email: body.email,
      city: body.city,
      inquiryText: body.inquiryText || body.text || '',
      loanProductHint: body.loanProductHint || body.loanProduct,
      consentGranted: body.consentGranted !== false && body.consent !== false
    });
    return inputs;
  }

  // 2. Official Meta entry array
  if (Array.isArray(body.entry)) {
    for (const entry of body.entry) {
      const pageOrIgId = entry.id;

      // 2A. Leadgen Changes (Lead Ads)
      if (Array.isArray(entry.changes)) {
        for (const change of entry.changes) {
          if (change.field === 'leadgen' && change.value) {
            const val = change.value;
            const eventId = val.leadgen_id ? `META_LEADGEN_${val.leadgen_id}` : `META_CHG_${Date.now()}`;
            inputs.push({
              eventId,
              sourcePlatform: 'META_LEAD_AD',
              pageOrAccountId: String(val.page_id || pageOrIgId || ''),
              formId: String(val.form_id || ''),
              fullName: val.full_name || val.name || 'Meta Lead Ad Applicant',
              phone: val.phone_number || val.phone || '',
              email: val.email,
              city: val.city,
              inquiryText: val.inquiry_text || val.notes || '',
              loanProductHint: val.loan_type || val.product,
              consentGranted: true
            });
          }
        }
      }

      // 2B. Direct Messaging (Facebook Page Messenger or Instagram DM)
      if (Array.isArray(entry.messaging)) {
        for (const msg of entry.messaging) {
          const isInstagram = body.object === 'instagram';
          const sourcePlatform: MetaChannelSource = isInstagram ? 'INSTAGRAM_BUSINESS' : 'FACEBOOK_PAGE';
          const mid = msg.message?.mid || `MID_${Date.now()}_${Math.random().toString(36).substring(7)}`;
          const text = msg.message?.text || '';
          const senderId = msg.sender?.id || '';

          inputs.push({
            eventId: `META_MSG_${mid}`,
            sourcePlatform,
            pageOrAccountId: String(pageOrIgId || ''),
            fullName: msg.sender?.name || (isInstagram ? `Instagram User ${senderId.slice(-4)}` : `Facebook User ${senderId.slice(-4)}`),
            phone: msg.sender?.phone || '',
            inquiryText: text,
            consentGranted: true
          });
        }
      }
    }
  }

  return inputs;
}

/**
 * Persists a verified Meta lead enquiry to canonical Google Sheets CRM.
 * Never connects to or mutates MongoDB.
 */
export async function persistMetaLeadToGoogleSheets(params: {
  input: SimplifiedMetaLeadInput;
  outcome: SimplifiedMetaLeadOutcome;
}): Promise<{
  persisted: boolean;
  customerId: string;
  leadId: string;
}> {
  const { input, outcome } = params;
  if (!outcome.success || outcome.duplicate) {
    return {
      persisted: false,
      customerId: outcome.customerId || '',
      leadId: outcome.leadId || ''
    };
  }

  const { customerRepository, leadRepository, consentRepository, webhookEventRepository } = await import('./google-sheets');

  // 1. Upsert Customer in CUSTOMERS tab (Sheet 1)
  const custRes = await customerRepository.upsertCustomer({
    customer_id: outcome.customerId,
    customer_name: input.fullName,
    mobile_number: input.phone,
    city: input.city,
    enquiry_source: outcome.sourcePlatform,
    record_status: 'ACTIVE'
  });

  const finalCustomerId = custRes.record.customer_id;

  // 2. Upsert Lead in LEADS tab (Sheet 2)
  const leadRes = await leadRepository.upsertLead({
    lead_id: outcome.leadId,
    customer_id: finalCustomerId,
    loan_category: outcome.canonicalLoanProduct || 'Personal Loan',
    lead_source: outcome.sourcePlatform,
    assigned_advisor_id: 'ADV-SACHIN-01',
    lead_status: 'NEW',
    priority: 'HIGH'
  });

  // 3. Record DPDP Consent in CONSENTS tab (Sheet 5)
  await consentRepository.upsertConsent({
    customer_id: finalCustomerId,
    channel: outcome.sourcePlatform,
    consent_status: 'GRANTED',
    consent_source: `${outcome.sourcePlatform}_ENQUIRY`,
    optout_status: 'OPTED_IN'
  }).catch(() => {});

  // 4. Record Webhook Event in WEBHOOK_EVENTS tab (Sheet 7)
  await webhookEventRepository.registerWebhookEventIdempotent({
    event_id: input.eventId,
    provider: outcome.sourcePlatform,
    event_type: 'META_LEAD_ENQUIRY',
    rawPayloadForHashOnly: {
      eventId: input.eventId,
      source: outcome.sourcePlatform,
      leadId: leadRes.record.lead_id,
      customerId: finalCustomerId
    }
  }).catch(() => {});

  return {
    persisted: true,
    customerId: finalCustomerId,
    leadId: leadRes.record.lead_id
  };
}
