/**
 * APR-016 SECTION 7 — SIMPLIFIED LOGICAL MODULE: `consent`
 *
 * Centralizes DPDP Act 2023 consent capture, service vs. marketing consent enforcement,
 * immediate multilingual opt-out suppression (English, Marathi, Hindi), and zero-KYC/PII
 * storage guards for AVANI LOAN SERVICES.
 */

import {
  PRIVACY_POLICY_VERSION,
  PRIVACY_NOTICE_TEXT,
  createConsentRecord,
  detectSensitiveDataInChat,
  canAccessDocumentRecord,
  sanitizeForLog,
  type ConsentRecord
} from './consent-privacy';
import { OptOutEngine } from './optout-engine';

export function isOptOutKeyword(text: string): boolean {
  return OptOutEngine.isOptOutMessage(text);
}

export {
  PRIVACY_POLICY_VERSION,
  PRIVACY_NOTICE_TEXT,
  createConsentRecord,
  detectSensitiveDataInChat,
  canAccessDocumentRecord,
  sanitizeForLog,
  OptOutEngine,
  type ConsentRecord
};

export interface ConsentEvaluationResult {
  allowed: boolean;
  consentStatus: 'GRANTED' | 'DENIED' | 'WITHDRAWN' | 'OPTED_OUT';
  optOutDetected: boolean;
  sensitiveKycDetected: boolean;
  detectedKycTypes: string[];
  reason: string;
}

/**
 * Evaluates inbound/outbound customer interaction for consent, opt-out keywords,
 * and sensitive KYC/PII blocking before any CRM persistence or outbound message.
 */
export function evaluateCustomerConsentAndPrivacy(params: {
  messageText?: string;
  consentGranted?: boolean;
  existingConsentStatus?: string;
  isMarketingCommunication?: boolean;
  marketingConsentStatus?: string;
}): ConsentEvaluationResult {
  const text = String(params.messageText || '').trim();
  const optOut = text.length > 0 && isOptOutKeyword(text);
  const kycCheck = detectSensitiveDataInChat(text);
  const existing = String(params.existingConsentStatus || '').toUpperCase();

  if (optOut || existing === 'OPTED_OUT' || existing === 'WITHDRAWN') {
    return {
      allowed: false,
      consentStatus: 'OPTED_OUT',
      optOutDetected: true,
      sensitiveKycDetected: kycCheck.containsSensitiveData,
      detectedKycTypes: kycCheck.detectedTypes,
      reason: 'OPT_OUT_SUPPRESSED'
    };
  }

  if (params.consentGranted === false || existing === 'DENIED') {
    return {
      allowed: false,
      consentStatus: 'DENIED',
      optOutDetected: false,
      sensitiveKycDetected: kycCheck.containsSensitiveData,
      detectedKycTypes: kycCheck.detectedTypes,
      reason: 'DPDP_CONSENT_REQUIRED'
    };
  }

  if (params.isMarketingCommunication) {
    const mkt = String(params.marketingConsentStatus || '').toUpperCase();
    if (mkt !== 'GRANTED') {
      return {
        allowed: false,
        consentStatus: 'GRANTED',
        optOutDetected: false,
        sensitiveKycDetected: kycCheck.containsSensitiveData,
        detectedKycTypes: kycCheck.detectedTypes,
        reason: 'MARKETING_CONSENT_NOT_GRANTED'
      };
    }
  }

  return {
    allowed: true,
    consentStatus: 'GRANTED',
    optOutDetected: false,
    sensitiveKycDetected: kycCheck.containsSensitiveData,
    detectedKycTypes: kycCheck.detectedTypes,
    reason: 'CONSENT_VERIFIED'
  };
}
