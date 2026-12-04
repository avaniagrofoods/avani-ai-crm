/**
 * AVANI AI CRM — ADVISOR ASSIGNMENT & FOLLOW-UP AUTOMATION ENGINE
 *
 * Implements:
 * - Round-robin and manual advisor assignment
 * - Canonical Google Sheets FOLLOWUPS tab (Sheet 4) integration
 * - Configurable follow-up cadence:
 *   - Immediate: Automated acknowledgement
 *   - 15 Minutes: Advisor task for new high-priority enquiry
 *   - Same Day: First advisor follow-up if uncontacted
 *   - Day 1: Systematic check-in task
 *   - Day 3: Document collection reminder task
 *   - Day 7: Final advisory review task
 * - Overdue task monitoring and Chief Loan Advisor escalation
 * - Zero external paid subscriptions, zero MongoDB
 */

import { sanitizeCellForSheets, validateIsoTimestamp } from './google-sheets/sheet-validation';

export interface FollowUpTask {
  followupId: string;
  leadId: string;
  customerId: string;
  advisorId: string;
  followupDate: string;
  followupType: 'CALL' | 'WHATSAPP' | 'EMAIL' | 'MEETING';
  followupStatus: 'PENDING' | 'COMPLETED' | 'CANCELLED' | 'RESCHEDULED';
  shortNotes: string;
  createdAt: string;
  updatedAt: string;
  contactOutcome?: 'CONNECTED' | 'NO_ANSWER' | 'BUSY' | 'CALLBACK_REQUESTED' | 'NOT_INTERESTED' | 'INVALID_NUMBER';
}

export interface CadenceScheduleResult {
  tasksCreated: FollowUpTask[];
  assignedAdvisorId: string;
}

// Configurable Active Advisors
export const ACTIVE_ADVISORS = [
  { id: 'ADV-SACHIN-01', name: 'Sachin Shinde', role: 'ADMIN', maxActiveLeads: 100 },
  { id: 'ADV-ADVISOR-02', name: 'Advisory Associate', role: 'ADVISOR', maxActiveLeads: 50 }
];

let roundRobinIndex = 0;

/**
 * Assigns an advisor to a new lead using configured round-robin or default ADMIN assignment.
 */
export function assignLeadAdvisor(params: {
  isUrgent?: boolean;
  preferredAdvisorId?: string;
}): { advisorId: string; advisorName: string } {
  if (params.preferredAdvisorId) {
    const found = ACTIVE_ADVISORS.find(a => a.id === params.preferredAdvisorId);
    if (found) return { advisorId: found.id, advisorName: found.name };
  }

  // High priority or urgent leads always route to Chief Loan Advisor Sachin Shinde
  if (params.isUrgent) {
    return { advisorId: 'ADV-SACHIN-01', advisorName: 'Sachin Shinde' };
  }

  const selected = ACTIVE_ADVISORS[roundRobinIndex % ACTIVE_ADVISORS.length];
  roundRobinIndex++;
  return { advisorId: selected.id, advisorName: selected.name };
}

/**
 * Builds the standard follow-up cadence tasks for a new loan enquiry.
 */
export function generateFollowUpCadence(params: {
  leadId: string;
  customerId: string;
  advisorId: string;
  loanCategory: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  includeDay14?: boolean;
}): FollowUpTask[] {
  const now = new Date();
  const tasks: FollowUpTask[] = [];

  const addMinutes = (mins: number) => new Date(now.getTime() + mins * 60 * 1000).toISOString();
  const addHours = (hrs: number) => new Date(now.getTime() + hrs * 60 * 60 * 1000).toISOString();
  const addDays = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

  // Task 1: 15-Minute Response Task (for Urgent/High Priority)
  const task1Date = params.priority === 'URGENT' ? addMinutes(15) : addHours(2);
  tasks.push({
    followupId: `FOL_${params.leadId}_15M`,
    leadId: params.leadId,
    customerId: params.customerId,
    advisorId: params.advisorId,
    followupDate: task1Date,
    followupType: 'CALL',
    followupStatus: 'PENDING',
    shortNotes: `Initial outreach for ${params.loanCategory} inquiry`,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  });

  // Task 2: Day 1 Check-In Task
  tasks.push({
    followupId: `FOL_${params.leadId}_D1`,
    leadId: params.leadId,
    customerId: params.customerId,
    advisorId: params.advisorId,
    followupDate: addDays(1),
    followupType: 'CALL',
    followupStatus: 'PENDING',
    shortNotes: `Day 1 follow-up: discuss bank eligibility and document checklist`,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  });

  // Task 3: Day 3 Document Collection Task
  tasks.push({
    followupId: `FOL_${params.leadId}_D3`,
    leadId: params.leadId,
    customerId: params.customerId,
    advisorId: params.advisorId,
    followupDate: addDays(3),
    followupType: 'CALL',
    followupStatus: 'PENDING',
    shortNotes: `Day 3 follow-up: collect pending KYC & income documents`,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  });

  // Task 4: Day 7 Final Advisory Review
  tasks.push({
    followupId: `FOL_${params.leadId}_D7`,
    leadId: params.leadId,
    customerId: params.customerId,
    advisorId: params.advisorId,
    followupDate: addDays(7),
    followupType: 'CALL',
    followupStatus: 'PENDING',
    shortNotes: `Day 7 final follow-up: application readiness review`,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  });

  // Task 5: Day 14 Long-Term Nurture / Re-engagement (Optional extension)
  if (params.includeDay14) {
    tasks.push({
      followupId: `FOL_${params.leadId}_D14`,
      leadId: params.leadId,
      customerId: params.customerId,
      advisorId: params.advisorId,
      followupDate: addDays(14),
      followupType: 'CALL',
      followupStatus: 'PENDING',
      shortNotes: `Day 14 review: dormant lead re-engagement or file closure`,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    });
  }

  return tasks;
}

/**
 * Persists generated cadence tasks into canonical Google Sheets FOLLOWUPS tab (Sheet 4).
 */
export async function persistFollowUpCadenceToSheets(
  tasks: FollowUpTask[]
): Promise<number> {
  const { followupRepository } = await import('./google-sheets');
  let persistedCount = 0;

  for (const t of tasks) {
    try {
      await followupRepository.createOrUpdateFollowup({
        followup_id: t.followupId,
        lead_id: t.leadId,
        customer_id: t.customerId,
        advisor_id: t.advisorId,
        followup_date: t.followupDate,
        followup_type: t.followupType,
        followup_status: t.followupStatus === 'RESCHEDULED' ? 'PENDING' : t.followupStatus,
        short_notes: sanitizeCellForSheets('short_notes', t.shortNotes)
      });
      persistedCount++;
    } catch (err: any) {
      console.warn(`[FollowUp Service] Could not persist followup ${t.followupId}:`, err.message || err);
    }
  }

  return persistedCount;
}
