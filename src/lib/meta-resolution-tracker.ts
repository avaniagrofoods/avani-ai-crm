/**
 * AVANI AI CRM — META ACCOUNT RESOLUTION TRACKER
 * 
 * Internal operational tracker for monitoring and documenting the resolution
 * of external Meta WhatsApp Cloud API billing blocker (Error 131042).
 * 
 * STRICT SAFEGUARD:
 * This tracker is an internal diagnostic and status management record.
 * It NEVER calls external Meta billing APIs, NEVER modifies payment methods,
 * and NEVER alters credit lines.
 */

export type MetaResolutionStatus =
  | 'OPEN'
  | 'INVESTIGATION_REQUIRED'
  | 'OWNER_ACTION_REQUIRED'
  | 'WAITING_FOR_META'
  | 'EVIDENCE_RECEIVED'
  | 'RE_TEST_REQUIRED'
  | 'RESOLVED'
  | 'CLOSED';

export interface MetaResolutionIssue {
  issueReference: 'META-131042';
  affectedService: string;
  lastDiagnosticTimestamp: string;
  errorCode: number;
  safeErrorDescription: string;
  affectedWabaId: string;
  affectedPhoneNumberId: string;
  diagnosticResult: string;
  currentOperationalImpact: string;
  ownerActionRequired: string;
  resolutionEvidence: string[];
  lastReviewDate: string;
  nextReviewDate: string;
  resolutionStatus: MetaResolutionStatus;
  readOnlyChecklist: string[];
}

export const VALID_TRACKER_STATUS_TRANSITIONS: Record<MetaResolutionStatus, MetaResolutionStatus[]> = {
  OPEN: ['INVESTIGATION_REQUIRED', 'OWNER_ACTION_REQUIRED', 'WAITING_FOR_META', 'CLOSED'],
  INVESTIGATION_REQUIRED: ['OWNER_ACTION_REQUIRED', 'WAITING_FOR_META', 'EVIDENCE_RECEIVED', 'CLOSED'],
  OWNER_ACTION_REQUIRED: ['WAITING_FOR_META', 'EVIDENCE_RECEIVED', 'RE_TEST_REQUIRED', 'CLOSED'],
  WAITING_FOR_META: ['EVIDENCE_RECEIVED', 'OWNER_ACTION_REQUIRED', 'CLOSED'],
  EVIDENCE_RECEIVED: ['RE_TEST_REQUIRED', 'INVESTIGATION_REQUIRED', 'CLOSED'],
  RE_TEST_REQUIRED: ['RESOLVED', 'OWNER_ACTION_REQUIRED', 'INVESTIGATION_REQUIRED', 'CLOSED'],
  RESOLVED: ['CLOSED', 'RE_TEST_REQUIRED'],
  CLOSED: ['OPEN', 'RE_TEST_REQUIRED']
};

/**
 * Validates whether a resolution status transition is legitimate.
 */
export function validateTrackerStatusTransition(
  current: MetaResolutionStatus,
  next: MetaResolutionStatus
): { allowed: boolean; reason?: string } {
  const allowedNext = VALID_TRACKER_STATUS_TRANSITIONS[current] || [];
  if (!allowedNext.includes(next)) {
    return {
      allowed: false,
      reason: `Illegal resolution status transition from ${current} to ${next}`
    };
  }
  return { allowed: true };
}

/**
 * Returns current snapshot of the Meta Account Resolution Tracker.
 */
export function getMetaResolutionTracker(): MetaResolutionIssue {
  return {
    issueReference: 'META-131042',
    affectedService: 'WhatsApp Cloud API Direct Outbound Dispatch',
    lastDiagnosticTimestamp: '2026-11-26T18:00:00+05:30',
    errorCode: 131042,
    safeErrorDescription: 'Payment issue with WhatsApp Business Account — third-party partner credit line blocks direct Graph API billing',
    affectedWabaId: '1062614709598311',
    affectedPhoneNumberId: '1147494668457940',
    diagnosticResult: 'Primary WABA 1062614709598311 (under Business Portfolio 130700309306240) is linked to external partner credit line. Direct API outbound requests fail with error 131042.',
    currentOperationalImpact: 'Live outbound WhatsApp messaging is fail-closed BLOCKED. Inbound webhooks, CRM lead capture, Google Sheets synchronization, Gemini ChatMitra qualification, and Dashboard KPIs remain 100% functional.',
    ownerActionRequired: 'In Meta Business Manager (business.facebook.com), owner Sachin Shinde can rebind WABA 1062614709598311 payment method to a direct credit card or request partner credit line release.',
    resolutionEvidence: [
      '2026-11-24: Graph API outbound test failed with code 131042 (Payment issue with WhatsApp Business Account).',
      '2026-11-25: Browser audit confirmed WABA attached to third-party partner credit line.',
      '2026-11-26: Production hold confirmed fail-closed; local mock and CRM flows verified operational.',
      '2026-11-26: Stage B identity reconciliation confirmed Primary WABA 1062614709598311 and Phone Number ID 1147494668457940.'
    ],
    lastReviewDate: '2026-11-26',
    nextReviewDate: '2026-12-03',
    resolutionStatus: 'OWNER_ACTION_REQUIRED',
    readOnlyChecklist: [
      '1. Open Meta Business Settings (business.facebook.com/settings).',
      '2. Navigate to "Accounts" -> "WhatsApp Accounts" -> Select WABA 1062614709598311 (or 1678274387028723).',
      '3. Click "Settings" tab -> "WhatsApp Manager".',
      '4. Inspect "Payment Settings" to verify whether a Direct Credit Card or Partner Credit Line is attached.',
      '5. Verify Phone Number +91 72491 08474 (Phone ID 1147494668457940) certificate status is Connected (Green).',
      '6. DO NOT delete numbers, tokens, or templates.',
      '7. Once payment method is updated, request local diagnostic re-test in CRM.'
    ]
  };
}
