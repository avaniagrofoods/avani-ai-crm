/**
 * AVANI AI CRM — OPTION 1: DIRECT META WHATSAPP CLOUD API CAMPAIGN ENGINE
 *
 * Implements controlled, low-cost campaign workflows for AVANI LOAN SERVICES:
 * - Strict Finite State Machine approval lifecycle:
 *   DRAFT -> VALIDATION -> AWAITING_APPROVAL -> APPROVED -> SCHEDULED -> PROCESSING -> COMPLETED
 *   (Plus: REJECTED, PAUSED, FAILED, CANCELLED)
 * - DPDP Act 2023 & Meta Compliance: Opt-in enforcement, suppression of opt-outs (STOP, नको, नहीं चाहिए)
 * - Transparent Meta Conversation Cost Estimator with 18% GST breakdown
 * - Conservative Batch Controls (default 10 recipients per staging batch)
 * - Zero reliance on external paid SaaS tools (AiSensy/ChatMitra Pro)
 */

import { formatChatMitraPhone } from './chatmitra';
import { CustomerRow, LeadRow, ConsentRow } from './google-sheets/sheet-schema';

export type CampaignStatus =
  | 'DRAFT'
  | 'VALIDATION'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'SCHEDULED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'PAUSED'
  | 'FAILED'
  | 'CANCELLED';

export type MessageCategory = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION' | 'SERVICE';

export interface CampaignAudienceFilter {
  loanCategories?: string[];
  cities?: string[];
  leadStatuses?: string[];
  assignedAdvisorId?: string;
  requireExplicitConsent?: boolean;
}

export interface CampaignCostEstimate {
  recipientCount: number;
  messageCategory: MessageCategory;
  countryCode: string;
  metaUnitRate: number;
  estimatedSubtotal: number;
  gstRatePercent: number;
  estimatedGst: number;
  totalEstimatedCost: number;
  currency: string;
  isEstimate: true;
  freeTierApplicable: boolean;
  notes: string;
}

export interface CampaignRecord {
  id: string;
  name: string;
  objective: string;
  templateName: string;
  templateLanguage: string;
  templateVariables?: string[];
  audienceFilter: CampaignAudienceFilter;
  status: CampaignStatus;
  batchSize: number;
  dailyLimit: number;
  costEstimate: CampaignCostEstimate;
  actualCost?: number;
  metrics: {
    submitted: number;
    delivered: number;
    read: number;
    failed: number;
  };
  createdAt: string;
  createdBy: string;
  approvedAt?: string;
  approvedBy?: string;
  notes?: string;
}

export interface FilteredContactResult {
  eligibleContacts: {
    customerId: string;
    customerName: string;
    mobileNumber: string;
    leadId?: string;
    loanCategory?: string;
    city?: string;
  }[];
  suppressedCount: number;
  suppressionReasons: {
    optedOut: number;
    missingConsent: number;
    invalidPhone: number;
    duplicate: number;
    statusFiltered: number;
  };
}

/**
 * Verified Meta Cloud API Base Rate Card (India - INR)
 * Source: Meta Business Platform Official Conversation-Based Pricing Rate Card (India - INR)
 * Verification Date: 25 November 2026
 * Note: Subject to Meta rate card updates. Always labeled as an estimate.
 */
export const RATE_CARD_SOURCE = 'Meta Business Platform Official Conversation-Based Pricing Rate Card (India - INR)';
export const RATE_CARD_VERIFICATION_DATE = '2026-11-25';

export const META_INDIA_RATE_CARD = {
  MARKETING: 0.7846, // Approx ₹0.7846 per delivered marketing conversation window (India country code 91)
  UTILITY: 0.35,     // Approx ₹0.3500 per utility conversation window (e.g., account updates, alerts)
  AUTHENTICATION: 0.12, // Approx ₹0.1200 per OTP/authentication conversation window
  SERVICE: 0.30      // User-initiated inquiries: 1,000 free conversations/month per WABA, then ₹0.3000
} as const;

export const DEFAULT_GST_PERCENT = 18.0;
export const DEFAULT_STAGING_BATCH_SIZE = 10;
export const MAX_SAFE_BATCH_SIZE = 50;

/**
 * Calculates estimated campaign costs based on Meta's verified India rate card.
 * Separates Marketing, Utility, Authentication, and Service categories.
 * Explicitly calculates 18% GST and clearly separates free service tier from paid broadcasts.
 */
export function calculateCampaignCost(
  recipientCount: number,
  category: MessageCategory = 'MARKETING',
  countryCode: string = 'IN',
  gstPercent: number = DEFAULT_GST_PERCENT
): CampaignCostEstimate {
  const safeCount = Math.max(0, Math.floor(recipientCount));
  const unitRate = countryCode === 'IN' ? META_INDIA_RATE_CARD[category] : 0.7846;
  const isFreeTier = category === 'SERVICE' && safeCount <= 1000;
  
  const estimatedSubtotal = isFreeTier ? 0 : Number((safeCount * unitRate).toFixed(2));
  const estimatedGst = Number(((estimatedSubtotal * gstPercent) / 100).toFixed(2));
  const totalEstimatedCost = Number((estimatedSubtotal + estimatedGst).toFixed(2));

  return {
    recipientCount: safeCount,
    messageCategory: category,
    countryCode,
    metaUnitRate: unitRate,
    estimatedSubtotal,
    gstRatePercent: gstPercent,
    estimatedGst,
    totalEstimatedCost,
    currency: 'INR',
    isEstimate: true,
    freeTierApplicable: isFreeTier,
    notes: isFreeTier
      ? 'First 1,000 monthly service (user-initiated) conversations are free under Meta policy. Not applicable to outbound marketing broadcasts.'
      : `Rate: ₹${unitRate}/conversation (Verified: ${RATE_CARD_VERIFICATION_DATE}, Source: ${RATE_CARD_SOURCE}) + ${gstPercent}% GST. Actual Meta billing reflects delivered conversation windows.`
  };
}

/**
 * Strict Finite State Machine for campaign approval progression.
 */
export function transitionCampaignStatus(
  current: CampaignStatus,
  next: CampaignStatus,
  userRole?: string
): { allowed: boolean; newStatus?: CampaignStatus; reason?: string } {
  // Terminal states cannot transition
  if (current === 'COMPLETED' || current === 'CANCELLED') {
    return { allowed: false, reason: `Campaign is in terminal state: ${current}` };
  }

  // Admin authorization required for APPROVED and PROCESSING
  if ((next === 'APPROVED' || next === 'PROCESSING') && userRole !== 'ADMIN') {
    return { allowed: false, reason: 'Only an authorized ADMIN (Sachin Shinde) can approve or start campaigns' };
  }

  const validTransitions: Record<CampaignStatus, CampaignStatus[]> = {
    DRAFT: ['VALIDATION', 'CANCELLED'],
    VALIDATION: ['AWAITING_APPROVAL', 'DRAFT', 'REJECTED', 'CANCELLED'],
    AWAITING_APPROVAL: ['APPROVED', 'REJECTED', 'DRAFT', 'CANCELLED'],
    APPROVED: ['SCHEDULED', 'PROCESSING', 'PAUSED', 'CANCELLED'],
    SCHEDULED: ['PROCESSING', 'PAUSED', 'CANCELLED'],
    PROCESSING: ['COMPLETED', 'PAUSED', 'FAILED', 'CANCELLED'],
    PAUSED: ['PROCESSING', 'CANCELLED'],
    REJECTED: ['DRAFT', 'CANCELLED'],
    FAILED: ['DRAFT', 'CANCELLED'],
    COMPLETED: [],
    CANCELLED: []
  };

  const allowedNext = validTransitions[current] || [];
  if (!allowedNext.includes(next)) {
    return {
      allowed: false,
      reason: `Illegal state transition from ${current} to ${next}`
    };
  }

  return { allowed: true, newStatus: next };
}

/**
 * Filters contacts from canonical Google Sheets leads, customers, and consents.
 * Enforces DPDP Act opt-in, suppression lists, and phone formatting.
 */
export function filterCampaignAudience(
  customers: CustomerRow[],
  leads: LeadRow[] = [],
  consents: ConsentRow[] = [],
  suppressionPhones: string[] = [],
  filter: CampaignAudienceFilter = {}
): FilteredContactResult {
  const normalizedSuppression = new Set(
    suppressionPhones.map(p => formatChatMitraPhone(p))
  );

  const consentMap = new Map<string, ConsentRow>();
  for (const c of consents) {
    if (c.customer_id) {
      consentMap.set(c.customer_id, c);
    }
  }

  const leadMap = new Map<string, LeadRow>();
  for (const l of leads) {
    if (l.customer_id && !leadMap.has(l.customer_id)) {
      leadMap.set(l.customer_id, l);
    }
  }

  const seenPhones = new Set<string>();
  const eligibleContacts: FilteredContactResult['eligibleContacts'] = [];

  const reasons = {
    optedOut: 0,
    missingConsent: 0,
    invalidPhone: 0,
    duplicate: 0,
    statusFiltered: 0
  };

  for (const cust of customers) {
    const formattedPhone = formatChatMitraPhone(cust.mobile_number);

    // 1. Validate Phone Number (Must be valid 12-digit Indian number: 91XXXXXXXXXX)
    if (!formattedPhone || formattedPhone.length !== 12 || !formattedPhone.startsWith('91')) {
      reasons.invalidPhone++;
      continue;
    }

    // 2. Prevent Duplicates within Campaign
    if (seenPhones.has(formattedPhone)) {
      reasons.duplicate++;
      continue;
    }

    // 3. Check Suppression List (Opt-outs from STOP / नको / नहीं चाहिए)
    if (normalizedSuppression.has(formattedPhone) || cust.record_status === 'OPTED_OUT') {
      reasons.optedOut++;
      continue;
    }

    // 4. Check Consent Record
    const consent = consentMap.get(cust.customer_id);
    if (consent && consent.optout_status === 'OPTED_OUT') {
      reasons.optedOut++;
      continue;
    }

    if (filter.requireExplicitConsent !== false) {
      if (!consent || consent.consent_status !== 'GRANTED') {
        reasons.missingConsent++;
        continue;
      }
    }

    // 5. Filter by Loan Category
    const lead = leadMap.get(cust.customer_id);
    if (filter.loanCategories && filter.loanCategories.length > 0) {
      if (!lead || !filter.loanCategories.includes(lead.loan_category)) {
        reasons.statusFiltered++;
        continue;
      }
    }

    // 6. Filter by City / Location
    if (filter.cities && filter.cities.length > 0) {
      if (!cust.city || !filter.cities.some(c => c.toLowerCase() === cust.city.toLowerCase())) {
        reasons.statusFiltered++;
        continue;
      }
    }

    // 7. Filter by Assigned Advisor
    if (filter.assignedAdvisorId && lead && lead.assigned_advisor_id !== filter.assignedAdvisorId) {
      reasons.statusFiltered++;
      continue;
    }

    seenPhones.add(formattedPhone);
    eligibleContacts.push({
      customerId: cust.customer_id,
      customerName: cust.customer_name,
      mobileNumber: formattedPhone,
      leadId: lead?.lead_id,
      loanCategory: lead?.loan_category,
      city: cust.city
    });
  }

  const totalSuppressed =
    reasons.optedOut +
    reasons.missingConsent +
    reasons.invalidPhone +
    reasons.duplicate +
    reasons.statusFiltered;

  return {
    eligibleContacts,
    suppressedCount: totalSuppressed,
    suppressionReasons: reasons
  };
}

/**
 * Validates batch sizes against safety clamps.
 */
export function validateCampaignBatch(
  requestedBatchSize: number,
  maxBatchLimit: number = MAX_SAFE_BATCH_SIZE
): { valid: boolean; batchSize: number; error?: string } {
  if (typeof requestedBatchSize !== 'number' || requestedBatchSize <= 0) {
    return {
      valid: false,
      batchSize: DEFAULT_STAGING_BATCH_SIZE,
      error: 'Batch size must be a positive integer'
    };
  }

  if (requestedBatchSize > maxBatchLimit) {
    return {
      valid: false,
      batchSize: maxBatchLimit,
      error: `Requested batch size (${requestedBatchSize}) exceeds safe operational limit (${maxBatchLimit})`
    };
  }

  return { valid: true, batchSize: Math.floor(requestedBatchSize) };
}

/**
 * Validates whether live outbound campaign messaging is legally and technically authorized.
 * Strict Fail-Closed Rule:
 * 1. Checks environment flag LIVE_TEST_AUTHORIZATION.
 * 2. Requires owner explicit command token ('APPROVE ONE WHATSAPP STAGING TEST').
 * 3. Enforces Meta Billing Hold check (Error 131042 resolution).
 */
export function isLiveCampaignDispatchPermitted(authCommand?: string): {
  permitted: boolean;
  code: string;
  reason: string;
} {
  // If owner prompt has not given explicit approval command:
  if (authCommand !== 'APPROVE ONE WHATSAPP STAGING TEST') {
    return {
      permitted: false,
      code: 'OWNER_APPROVAL_REQUIRED',
      reason: 'Live message dispatch is disabled. Requires explicit owner command: "APPROVE ONE WHATSAPP STAGING TEST".'
    };
  }

  // Check live environment authorization flag
  if (process.env.LIVE_TEST_AUTHORIZATION !== 'true') {
    return {
      permitted: false,
      code: 'ENVIRONMENT_DISPATCH_DISABLED',
      reason: 'LIVE_TEST_AUTHORIZATION flag is not true in environment.'
    };
  }

  // Meta WABA 1062614709598311 Billing Hold Check
  if (process.env.META_BILLING_HOLD_ACTIVE === 'true' || process.env.META_WABA_BILLING_STATUS !== 'ACTIVE') {
    return {
      permitted: false,
      code: 'META_BILLING_HOLD_131042',
      reason: 'Meta WABA 1062614709598311 has active billing hold (Error 131042). Owner card attachment required in Meta Business Suite.'
    };
  }

  return {
    permitted: true,
    code: 'DISPATCH_AUTHORIZED',
    reason: 'Explicit owner authorization and active environment confirmed.'
  };
}

/**
 * Generates synthetic staging test events for Google Sheets MESSAGE_EVENTS dry-run verification.
 */
export function generateStagingBatchMockEvents(
  contacts: FilteredContactResult['eligibleContacts'],
  campaignId: string,
  templateName: string
) {
  const now = new Date().toISOString();
  return contacts.map((c, idx) => ({
    event_id: `EVT-${Date.now()}-${idx + 1}`,
    customer_id: c.customerId,
    lead_id: c.leadId || '',
    message_type: 'TEMPLATE',
    channel: 'WHATSAPP',
    direction: 'OUTBOUND',
    template_name: templateName,
    template_language: 'en',
    provider_message_id: `MOCK-WAMID-${Date.now()}-${idx + 1}`,
    status: 'DRY_RUN_VALIDATED',
    cost_estimate_inr: META_INDIA_RATE_CARD.MARKETING,
    event_timestamp: now,
    notes: `Simulated staging batch dispatch for campaign ${campaignId}. Live transport disabled.`
  }));
}
