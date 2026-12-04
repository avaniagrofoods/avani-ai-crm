/**
 * APR-017 SECTION 7 & SECTION 10 — SIMPLIFIED LOGICAL MODULE: `whatsapp`
 *
 * Unified WhatsApp Business communication layer integrating:
 * - Official WhatsApp Business Cloud API & ChatMitra primary dispatch
 * - Consent & multilingual opt-out enforcement prior to every outbound message
 * - Monotonic delivery status transitions (QUEUED -> SENT -> DELIVERED -> READ)
 * - Human advisor handover to Sachin Shinde (+91 72491 08474)
 * - Twilio retired per APR-017 Section 10 ("TWILIO — FINAL OWNER DECISION: DO NOT USE"):
 *   Zero Twilio sending and zero hidden fallback to Twilio in active workflows.
 */

import {
  classifyLoanCategory,
  formatChatMitraPhone,
  normalizeMessageStatus,
  canTransitionStatus,
  validateChatMitraInboundPayload,
  type CanonicalMessageStatus
} from './chatmitra';
import { ADVISOR_CONTACT } from './ai-agent';
import { classifyCustomerEnquiry, enforceComplianceGuardrails } from './ai-agent-compliance';
import { evaluateCustomerConsentAndPrivacy } from './consent';

export {
  classifyLoanCategory,
  formatChatMitraPhone,
  normalizeMessageStatus,
  canTransitionStatus,
  validateChatMitraInboundPayload,
  type CanonicalMessageStatus
};

/**
 * APR-017 Section 10: Twilio sending is permanently disabled in active local/Preview workflows.
 */
export function isTwilioSendingEnabled(): boolean {
  return false;
}

export async function sendMissedCallWhatsApp(phone: string, _name: string): Promise<{
  success: false;
  disabled: true;
  provider: 'TWILIO_RETIRED';
  formattedPhone: string;
  reason: 'TWILIO_DISABLED_BY_OWNER_DECISION_APR017';
}> {
  return {
    success: false,
    disabled: true,
    provider: 'TWILIO_RETIRED',
    formattedPhone: formatChatMitraPhone(phone),
    reason: 'TWILIO_DISABLED_BY_OWNER_DECISION_APR017'
  };
}

export async function sendWhatsAppChecklist(phone: string, _name: string, _loanType: string): Promise<{
  success: false;
  disabled: true;
  provider: 'TWILIO_RETIRED';
  formattedPhone: string;
  reason: 'TWILIO_DISABLED_BY_OWNER_DECISION_APR017';
}> {
  return {
    success: false,
    disabled: true,
    provider: 'TWILIO_RETIRED',
    formattedPhone: formatChatMitraPhone(phone),
    reason: 'TWILIO_DISABLED_BY_OWNER_DECISION_APR017'
  };
}

export interface WhatsAppInboundResult {
  accepted: boolean;
  status: number;
  fromPhone?: string;
  messageId?: string;
  loanCategory?: string;
  enquiryType?: string;
  requiresHumanHandover: boolean;
  advisorContact?: typeof ADVISOR_CONTACT;
  optOutSuppressed: boolean;
  sensitiveKycBlocked: boolean;
  replyDraft?: string;
  errorCode?: string;
}

/**
 * Handles an incoming WhatsApp customer message through ChatMitra qualification,
 * consent/opt-out checks, KYC guardrails, and human advisor handover.
 */
export function handleIncomingWhatsAppEnquiry(payload: Record<string, unknown>): WhatsAppInboundResult {
  const validation = validateChatMitraInboundPayload(payload);
  if (!validation.valid) {
    return {
      accepted: false,
      status: 400,
      requiresHumanHandover: false,
      optOutSuppressed: false,
      sensitiveKycBlocked: false,
      errorCode: validation.error || 'INVALID_WHATSAPP_PAYLOAD'
    };
  }

  const text = String(validation.text || '').trim();
  const consentEval = evaluateCustomerConsentAndPrivacy({
    messageText: text,
    consentGranted: true
  });

  if (consentEval.optOutDetected) {
    return {
      accepted: true,
      status: 200,
      fromPhone: validation.fromPhone,
      messageId: validation.msgId,
      enquiryType: 'OPT_OUT_OR_DECLINE',
      requiresHumanHandover: false,
      optOutSuppressed: true,
      sensitiveKycBlocked: consentEval.sensitiveKycDetected,
      replyDraft: 'Your opt-out preference has been recorded. You will not receive automated messages from AVANI LOAN SERVICES.'
    };
  }

  if (consentEval.sensitiveKycDetected) {
    return {
      accepted: true,
      status: 200,
      fromPhone: validation.fromPhone,
      messageId: validation.msgId,
      enquiryType: 'DOCUMENT_GUIDANCE',
      requiresHumanHandover: false,
      optOutSuppressed: false,
      sensitiveKycBlocked: true,
      replyDraft:
        'For your security and privacy, please do NOT send Aadhaar numbers, PAN numbers, bank statements, or OTPs in WhatsApp chat.'
    };
  }

  const enquiryType = classifyCustomerEnquiry(text);
  const loanClassification = classifyLoanCategory(text);
  const requiresHumanHandover =
    enquiryType === 'HUMAN_ESCALATION' || enquiryType === 'PROHIBITED_COMMITMENT_QUERY';

  const rawDraft = requiresHumanHandover
    ? `Connecting you with our Founder & Chief Loan Advisor, ${ADVISOR_CONTACT.name} (${ADVISOR_CONTACT.phone}), for personalized assistance on your ${loanClassification.category} enquiry.`
    : `Thank you for contacting AVANI LOAN SERVICES regarding ${loanClassification.category}. Please share your city and monthly income range so our advisor can assist you.`;

  const safeDraft = enforceComplianceGuardrails(rawDraft).safeResponse;

  return {
    accepted: true,
    status: 200,
    fromPhone: validation.fromPhone,
    messageId: validation.msgId,
    loanCategory: loanClassification.category,
    enquiryType,
    requiresHumanHandover,
    advisorContact: requiresHumanHandover ? ADVISOR_CONTACT : undefined,
    optOutSuppressed: false,
    sensitiveKycBlocked: false,
    replyDraft: safeDraft
  };
}

/**
 * Prepares an approved outbound WhatsApp notification using ONLY the Official
 * Meta WhatsApp Business Cloud API / ChatMitra primary path (APR-017 Section 10:
 * zero hidden fallback to Twilio).
 */
export function prepareApprovedWhatsAppNotification(params: {
  phone: string;
  recipientName: string;
  templateName: string;
  consentStatus: 'GRANTED' | 'DENIED' | 'WITHDRAWN' | 'OPTED_OUT';
  primaryAvailable?: boolean;
}): {
  allowed: boolean;
  route: 'PRIMARY_WHATSAPP_CLOUD_CHATMITRA' | 'PRIMARY_UNAVAILABLE_NO_TWILIO_FALLBACK' | 'SUPPRESSED';
  formattedPhone: string;
  templateName: string;
  reason: string;
} {
  const formattedPhone = formatChatMitraPhone(params.phone);
  if (params.consentStatus !== 'GRANTED') {
    return {
      allowed: false,
      route: 'SUPPRESSED',
      formattedPhone,
      templateName: params.templateName,
      reason: `OUTBOUND_SUPPRESSED_${params.consentStatus}`
    };
  }
  const primaryOk = params.primaryAvailable !== false;
  if (!primaryOk) {
    return {
      allowed: false,
      route: 'PRIMARY_UNAVAILABLE_NO_TWILIO_FALLBACK',
      formattedPhone,
      templateName: params.templateName,
      reason: 'TWILIO_RETIRED_PRIMARY_WHATSAPP_CLOUD_REQUIRED'
    };
  }
  return {
    allowed: true,
    route: 'PRIMARY_WHATSAPP_CLOUD_CHATMITRA',
    formattedPhone,
    templateName: params.templateName,
    reason: 'PRIMARY_ROUTE_READY'
  };
}
