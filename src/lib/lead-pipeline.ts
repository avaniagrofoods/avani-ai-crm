/**
 * AVANI AI CRM — LEAD QUALIFICATION & CONVERSION PIPELINE ENGINE
 *
 * Implements the 11-Stage Lead Lifecycle:
 * NEW -> CONTACTED -> RESPONDED -> QUALIFICATION_IN_PROGRESS -> QUALIFIED ->
 * DOCUMENTS_PENDING -> APPLICATION_READY -> APPLICATION_SUBMITTED ->
 * LENDER_PROCESSING -> SANCTIONED -> DISBURSED
 *
 * Additional Outcomes:
 * NOT_INTERESTED, INVALID_LEAD, DUPLICATE, NOT_ELIGIBLE, FOLLOW_UP_LATER, LOST, CLOSED
 *
 * Transparent Scoring Engine:
 * - Valid contact and service requirement: +10
 * - Responded to first message: +10
 * - Provided basic qualification details: +15
 * - Requested advisor call: +20
 * - Confirmed near-term requirement: +15
 * - Duplicate / Invalid: Disqualified (0)
 */

export type LeadStage =
  | 'NEW'
  | 'CONTACTED'
  | 'RESPONDED'
  | 'QUALIFICATION_IN_PROGRESS'
  | 'QUALIFIED'
  | 'DOCUMENTS_PENDING'
  | 'APPLICATION_READY'
  | 'APPLICATION_SUBMITTED'
  | 'LENDER_PROCESSING'
  | 'SANCTIONED'
  | 'DISBURSED'
  | 'NOT_INTERESTED'
  | 'INVALID_LEAD'
  | 'DUPLICATE'
  | 'NOT_ELIGIBLE'
  | 'FOLLOW_UP_LATER'
  | 'LOST'
  | 'CLOSED';

export interface LeadScoringSignal {
  signalName: string;
  points: number;
  reason: string;
  applied: boolean;
}

export interface LeadScoreResult {
  totalScore: number;
  grade: 'HOT' | 'WARM' | 'COLD' | 'DISQUALIFIED';
  isQualified: boolean;
  breakdown: LeadScoringSignal[];
  explanation: string;
}

export const VALID_STAGE_TRANSITIONS: Record<LeadStage, LeadStage[]> = {
  NEW: ['CONTACTED', 'RESPONDED', 'INVALID_LEAD', 'DUPLICATE', 'NOT_INTERESTED', 'CLOSED'],
  CONTACTED: ['RESPONDED', 'QUALIFICATION_IN_PROGRESS', 'FOLLOW_UP_LATER', 'NOT_INTERESTED', 'LOST', 'CLOSED'],
  RESPONDED: ['QUALIFICATION_IN_PROGRESS', 'QUALIFIED', 'NOT_ELIGIBLE', 'NOT_INTERESTED', 'LOST', 'CLOSED'],
  QUALIFICATION_IN_PROGRESS: ['QUALIFIED', 'DOCUMENTS_PENDING', 'NOT_ELIGIBLE', 'FOLLOW_UP_LATER', 'LOST', 'CLOSED'],
  QUALIFIED: ['DOCUMENTS_PENDING', 'APPLICATION_READY', 'NOT_INTERESTED', 'LOST', 'CLOSED'],
  DOCUMENTS_PENDING: ['APPLICATION_READY', 'QUALIFIED', 'FOLLOW_UP_LATER', 'LOST', 'CLOSED'],
  APPLICATION_READY: ['APPLICATION_SUBMITTED', 'DOCUMENTS_PENDING', 'LOST', 'CLOSED'],
  APPLICATION_SUBMITTED: ['LENDER_PROCESSING', 'APPLICATION_READY', 'LOST', 'CLOSED'],
  LENDER_PROCESSING: ['SANCTIONED', 'NOT_ELIGIBLE', 'LOST', 'CLOSED'],
  SANCTIONED: ['DISBURSED', 'LOST', 'CLOSED'],
  DISBURSED: ['CLOSED'],
  NOT_INTERESTED: ['NEW', 'CLOSED'],
  INVALID_LEAD: ['CLOSED'],
  DUPLICATE: ['CLOSED'],
  NOT_ELIGIBLE: ['FOLLOW_UP_LATER', 'CLOSED'],
  FOLLOW_UP_LATER: ['CONTACTED', 'QUALIFICATION_IN_PROGRESS', 'CLOSED'],
  LOST: ['NEW', 'CLOSED'],
  CLOSED: ['NEW']
};

/**
 * Validates whether moving from current stage to next stage is allowed.
 */
export function validateLeadStageProgression(
  current: LeadStage,
  next: LeadStage
): { allowed: boolean; reason?: string } {
  const allowedNext = VALID_STAGE_TRANSITIONS[current] || [];
  if (!allowedNext.includes(next)) {
    return {
      allowed: false,
      reason: `Illegal lead lifecycle transition from ${current} to ${next}`
    };
  }
  return { allowed: true };
}

/**
 * Calculates transparent point-based lead qualification score.
 */
export function calculateLeadScore(params: {
  hasValidPhone: boolean;
  hasLoanRequirement: boolean;
  hasResponded: boolean;
  hasQualificationDetails: boolean;
  requestedAdvisorCall: boolean;
  hasNearTermRequirement: boolean;
  isDuplicate?: boolean;
  isInvalid?: boolean;
}): LeadScoreResult {
  const breakdown: LeadScoringSignal[] = [];

  // Instant disqualification
  if (params.isDuplicate || params.isInvalid || !params.hasValidPhone) {
    breakdown.push({
      signalName: 'DISQUALIFIED_ENTRY',
      points: 0,
      reason: params.isDuplicate ? 'Duplicate lead record' : 'Invalid contact number or data',
      applied: true
    });
    return {
      totalScore: 0,
      grade: 'DISQUALIFIED',
      isQualified: false,
      breakdown,
      explanation: 'Lead is disqualified due to duplicate or invalid contact credentials.'
    };
  }

  let totalScore = 0;

  // Signal 1: Valid Contact & Loan Requirement (+10)
  if (params.hasValidPhone && params.hasLoanRequirement) {
    totalScore += 10;
    breakdown.push({
      signalName: 'VALID_CONTACT_AND_SERVICE',
      points: 10,
      reason: 'Valid Indian mobile number and recognizable loan service specified',
      applied: true
    });
  }

  // Signal 2: Responded to First Message (+10)
  if (params.hasResponded) {
    totalScore += 10;
    breakdown.push({
      signalName: 'MESSAGE_RESPONSE_RECEIVED',
      points: 10,
      reason: 'Borrower replied to initial outreach or auto-reply',
      applied: true
    });
  }

  // Signal 3: Basic Qualification Details Provided (+15)
  if (params.hasQualificationDetails) {
    totalScore += 15;
    breakdown.push({
      signalName: 'QUALIFICATION_DETAILS_PROVIDED',
      points: 15,
      reason: 'Stated employment type, approximate budget, and location',
      applied: true
    });
  }

  // Signal 4: Explicit Advisor Call Request (+20)
  if (params.requestedAdvisorCall) {
    totalScore += 20;
    breakdown.push({
      signalName: 'EXPLICIT_ADVISOR_REQUEST',
      points: 20,
      reason: 'Customer explicitly asked to speak with an advisor or requested callback',
      applied: true
    });
  }

  // Signal 5: Near-Term Requirement Confirmed (+15)
  if (params.hasNearTermRequirement) {
    totalScore += 15;
    breakdown.push({
      signalName: 'NEAR_TERM_REQUIREMENT',
      points: 15,
      reason: 'Funding required within 15-30 days',
      applied: true
    });
  }

  let grade: 'HOT' | 'WARM' | 'COLD' = 'COLD';
  if (totalScore >= 45) {
    grade = 'HOT';
  } else if (totalScore >= 25) {
    grade = 'WARM';
  }

  const isQualified = totalScore >= 35;
  const explanation = `Score: ${totalScore}/70 (Grade: ${grade}). ${isQualified ? 'Qualified for partner bank advisory.' : 'Awaiting additional qualification responses.'}`;

  return {
    totalScore,
    grade,
    isQualified,
    breakdown,
    explanation
  };
}
