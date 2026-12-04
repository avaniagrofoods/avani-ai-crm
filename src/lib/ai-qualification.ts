/**
 * AVANI AI CRM — GEMINI AI AUTO-REPLY & QUALIFICATION ENGINE
 *
 * Implements controlled conversational qualification for AVANI LOAN SERVICES:
 * - 5 Approved Basic Qualification Questions (Service, Employment, City, Amount, Timeline)
 * - Strict Security Bounds: Zero collection of OTPs, card numbers, passwords, UPI PINs, Aadhaar/PAN
 * - Strict Legal Compliance: Loan advisory & coordination only, never claims to be a bank/lender
 * - Never promises loan approval, guaranteed rates, or guaranteed disbursement
 * - Intelligent Human Handoff (advisor escalation triggers)
 * - ADMIN-configurable AI enable/disable switch
 */

import { AgentEngine } from './ai-agent';
import { classifyLoanCategory } from './chatmitra';

export interface QualificationContext {
  loanService?: string;
  employmentType?: string;
  city?: string;
  approximateAmount?: string;
  timeline?: string;
  humanHandoffRequested?: boolean;
  handoffReason?: string;
  conversationSummary?: string;
}

export interface AiAutoReplyResult {
  replyText: string;
  nextStep: 'ASK_QUALIFICATION' | 'READY_FOR_ADVISOR' | 'ESCALATE_TO_HUMAN';
  context: QualificationContext;
  escalateToHuman: boolean;
  escalationReason?: string;
  suggestedAdvisorAction: string;
}

export const FIVE_QUALIFICATION_QUESTIONS = [
  "Which loan service are you enquiring about today (e.g. Home Loan, Business Loan, Doctor Loan, Personal Loan)?",
  "Are you salaried, self-employed, a business owner, or a practicing professional?",
  "Which city or district in Maharashtra are you located in?",
  "What approximate loan amount are you seeking?",
  "How soon would you like our advisory team to assist you?"
] as const;

export const PROHIBITED_FINANCIAL_PATTERNS = [
  /\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/, // Credit/debit card numbers
  /\b\d{6}\b/, // 6-digit OTP / PIN
  /\b[A-Z]{5}[0-9]{4}[A-Z]{1}\b/, // PAN card regex
  /\b\d{4}\s\d{4}\s\d{4}\b/, // Aadhaar card regex
  /\b(?:cvv|cvc|otp|upi pin|password|net banking)\b/i
];

export const HUMAN_HANDOFF_KEYWORDS = [
  'human', 'advisor', 'agent', 'person', 'call me', 'talk to someone',
  'sachin', 'complaint', 'fraud', 'cheat', 'guarantee', 'urgent'
];

/**
 * Checks if incoming customer text triggers immediate human escalation.
 */
export function checkHumanHandoffTriggers(text: string): {
  required: boolean;
  reason?: string;
} {
  const lower = text.toLowerCase();

  // 1. Explicit Human Request
  for (const kw of HUMAN_HANDOFF_KEYWORDS) {
    if (lower.includes(kw)) {
      return { required: true, reason: `Customer explicitly requested human intervention (${kw})` };
    }
  }

  // 2. Sensitive financial detail entered by user
  for (const pattern of PROHIBITED_FINANCIAL_PATTERNS) {
    if (pattern.test(text)) {
      return {
        required: true,
        reason: 'Sensitive financial information (card/PIN/KYC) detected in unencrypted chat. Handoff to secure advisor protocol.'
      };
    }
  }

  // 3. Guarantee or commitment demanded
  if (lower.includes('guarantee') || lower.includes('promise') || lower.includes('100% pass') || lower.includes('pakka')) {
    return {
      required: true,
      reason: 'Customer requested loan approval guarantee. Escalating to Chief Loan Advisor for compliant advisory disclosure.'
    };
  }

  return { required: false };
}

/**
 * Evaluates conversation state and generates a compliant auto-reply.
 */
export async function generateCompliantAutoReply(params: {
  customerName: string;
  incomingMessage: string;
  currentContext: QualificationContext;
  aiEnabled: boolean;
}): Promise<AiAutoReplyResult> {
  const { customerName, incomingMessage, currentContext, aiEnabled } = params;

  // 1. Check AI toggle switch
  if (!aiEnabled) {
    return {
      replyText: `Hello ${customerName}, thank you for contacting AVANI LOAN SERVICES. Our Chief Loan Advisor Sachin Shinde has received your message and will connect with you shortly.`,
      nextStep: 'READY_FOR_ADVISOR',
      context: currentContext,
      escalateToHuman: true,
      escalationReason: 'AI Auto-reply is paused by ADMIN setting.',
      suggestedAdvisorAction: 'Advisor manual call required.'
    };
  }

  // 2. Check Human Handoff Triggers
  const handoff = checkHumanHandoffTriggers(incomingMessage);
  if (handoff.required) {
    return {
      replyText: `Hello ${customerName}, I have notified our Chief Loan Advisor, Sachin Shinde (+91 72491 08474), who will personally review your enquiry and contact you directly.`,
      nextStep: 'ESCALATE_TO_HUMAN',
      context: { ...currentContext, humanHandoffRequested: true, handoffReason: handoff.reason },
      escalateToHuman: true,
      escalationReason: handoff.reason,
      suggestedAdvisorAction: 'Immediate high-priority human advisor contact required.'
    };
  }

  // 3. Update Context from Incoming Message
  const updatedContext = { ...currentContext };

  if (!updatedContext.loanService) {
    const classified = classifyLoanCategory(incomingMessage);
    if (classified.confidence >= 0.7) {
      updatedContext.loanService = classified.category;
    }
  }

  const lower = incomingMessage.toLowerCase();
  if (!updatedContext.employmentType) {
    if (lower.includes('salaried') || lower.includes('job') || lower.includes('company')) {
      updatedContext.employmentType = 'Salaried';
    } else if (lower.includes('business') || lower.includes('shop') || lower.includes('trading')) {
      updatedContext.employmentType = 'Business Owner';
    } else if (lower.includes('doctor') || lower.includes('hospital') || lower.includes('clinic')) {
      updatedContext.employmentType = 'Doctor / Medical';
    } else if (lower.includes('self-employed') || lower.includes('freelance') || lower.includes('ca')) {
      updatedContext.employmentType = 'Self-Employed / Professional';
    }
  }

  if (!updatedContext.city) {
    const cities = ['pune', 'latur', 'mumbai', 'nagpur', 'nashik', 'aurangabad', 'chhatrapati sambhajinagar', 'solapur', 'kolhapur'];
    for (const c of cities) {
      if (lower.includes(c)) {
        updatedContext.city = c.charAt(0).toUpperCase() + c.slice(1);
        break;
      }
    }
  }

  const amountMatch = incomingMessage.match(/(?:rs\.?|inr|₹)?\s?(\d+(?:[.,]\d+)?\s?(?:lakh|lac|cr|crore|k)?)/i);
  if (amountMatch && !updatedContext.approximateAmount && (lower.includes('lakh') || lower.includes('lac') || lower.includes('cr') || /\d{6,}/.test(incomingMessage))) {
    updatedContext.approximateAmount = amountMatch[1].trim();
  }

  // 4. Formulate Next Question in the 5-Question Sequence
  if (!updatedContext.loanService) {
    return {
      replyText: `Namaste ${customerName}! Welcome to AVANI LOAN SERVICES. To help us guide you to the right lending partner, could you share which loan service you are enquiring about (e.g. Home Loan, Business Loan, Doctor Loan, Personal Loan)?`,
      nextStep: 'ASK_QUALIFICATION',
      context: updatedContext,
      escalateToHuman: false,
      suggestedAdvisorAction: 'Awaiting loan product selection.'
    };
  }

  if (!updatedContext.employmentType) {
    return {
      replyText: `Thank you, ${customerName}. For a ${updatedContext.loanService}, are you salaried, self-employed, a business owner, or a practicing professional?`,
      nextStep: 'ASK_QUALIFICATION',
      context: updatedContext,
      escalateToHuman: false,
      suggestedAdvisorAction: 'Awaiting employment profile.'
    };
  }

  if (!updatedContext.city) {
    return {
      replyText: `Understood! Which city or district in Maharashtra are you or your property located in?`,
      nextStep: 'ASK_QUALIFICATION',
      context: updatedContext,
      escalateToHuman: false,
      suggestedAdvisorAction: 'Awaiting location details.'
    };
  }

  if (!updatedContext.approximateAmount) {
    return {
      replyText: `Thank you. What approximate loan amount are you looking to secure?`,
      nextStep: 'ASK_QUALIFICATION',
      context: updatedContext,
      escalateToHuman: false,
      suggestedAdvisorAction: 'Awaiting loan amount estimate.'
    };
  }

  // 5. Qualification Complete — Hand over to Advisor
  return {
    replyText: `Thank you for sharing your details, ${customerName}! We have recorded your interest in a ${updatedContext.loanService} of approx ₹${updatedContext.approximateAmount} in ${updatedContext.city} (${updatedContext.employmentType}). Our Chief Loan Advisor Sachin Shinde (+91 72491 08474) will review partner bank eligibility and call you shortly.`,
    nextStep: 'READY_FOR_ADVISOR',
    context: updatedContext,
    escalateToHuman: true,
    escalationReason: 'Qualification details collected successfully.',
    suggestedAdvisorAction: 'Review bank eligibility criteria and initiate phone consultation.'
  };
}
