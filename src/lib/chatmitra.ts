import axios from 'axios';
import crypto from 'crypto';
import { evaluateAuthorizedTestRecipient, maskPhoneForLog } from './safeguards';
import { PersistenceState, ProviderDispatchOutcome, resolveInboundMessageType, validateProviderMessageId } from './messaging-contract';
import { redactSensitiveKycPatterns } from './google-sheets/sheet-validation';

/**
 * AVANI AI CRM — Official ChatMitra WhatsApp Platform Integration Adapter
 * 
 * Provides unified, provider-independent WhatsApp dispatch, inbound webhook verification,
 * canonical Indian loan qualification, and payload validation.
 * 
 * Supports ChatMitra official API with full backwards-compatibility aliases for ChatMantra.
 */

export const CHATMITRA_BASE_URL = process.env.CHATMITRA_BASE_URL || process.env.CHATMANTRA_BASE_URL || 'https://api.chatmitra.com';
export const CHATMITRA_BACKEND_URL = process.env.CHATMITRA_BACKEND_URL || process.env.CHATMANTRA_BACKEND_URL || 'https://backend.chatmitra.com';

// Aliases for ChatMantra compatibility
export const CHATMANTRA_BASE_URL = CHATMITRA_BASE_URL;
export const CHATMANTRA_BACKEND_URL = CHATMITRA_BACKEND_URL;

export interface ChatMitraPayload {
  toPhone: string;
  messageText?: string;
  templateName?: string;
  templateParams?: string[];
  language?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'document' | 'video';
  leadId?: string;
  correlationId?: string;
}

export type ChatMantraPayload = ChatMitraPayload;

export interface ChatMitraResponse {
  success: boolean;
  providerAccepted?: boolean;
  providerOutcome?: ProviderDispatchOutcome;
  persistenceState?: PersistenceState;
  httpStatus?: number;
  retryable?: boolean;
  reconciliationRequired?: boolean;
  messageId?: string;
  provider: string;
  status: string;
  rawResponse?: any;
  error?: string;
  isBillingError?: boolean;
  billingCode?: number;
}

export type ChatMantraResponse = ChatMitraResponse;

export interface InboundLoanClassification {
  category: string;
  template: string;
  confidence: number;
}

export interface PayloadValidationResult {
  valid: boolean;
  error?: string;
  msgId?: string;
  fromPhone?: string;
  eventName?: string;
  text?: string;
  profileName?: string;
  messageType?: string;
  isMedia?: boolean;
}

export { 
  normalizeMessageStatus, 
  canTransitionStatus,
  STATUS_DELIVERY_RANK,
  CANONICAL_MESSAGE_STATUSES, 
  type CanonicalMessageStatus 
} from './message-status';

/**
 * Validates HMAC-SHA256 signature from ChatMitra / ChatMantra webhooks.
 * Official header: X-Webhook-Signature (plain hex or sha256= prefix).
 * Also supports Meta-style X-Hub-Signature-256.
 * Uses crypto.timingSafeEqual to protect against timing attacks.
 */
export function verifyChatMitraSignature(
  rawBody: string | Buffer,
  signatureHeader?: string | null,
  secret?: string
): boolean {
  if (!signatureHeader || !secret) return false;
  try {
    const rawString = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
    const expected = crypto.createHmac('sha256', secret).update(rawString).digest('hex');
    const clean = signatureHeader.replace(/^sha256=/, '').trim();
    
    if (clean.length !== expected.length) {
      return false;
    }

    const cleanBuf = Buffer.from(clean, 'hex');
    const expectedBuf = Buffer.from(expected, 'hex');

    if (cleanBuf.length !== expectedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(cleanBuf, expectedBuf);
  } catch {
    return false;
  }
}

export const verifyChatMantraSignature = verifyChatMitraSignature;

/**
 * Normalizes Indian mobile numbers to 91XXXXXXXXXX format for ChatMitra / WABA API.
 */
export function formatChatMitraPhone(phone: string): string {
  const clean = String(phone || '').replace(/[^0-9]/g, '');
  if (clean.length === 10) return `91${clean}`;
  if (clean.startsWith('91') && clean.length === 12) return clean;
  if (clean.startsWith('0') && clean.length === 11) return `91${clean.slice(1)}`;
  return clean;
}

export const formatChatMantraPhone = formatChatMitraPhone;

/**
 * Identifies and classifies loan products from customer inbound messages
 * Supporting AVANI LOAN SERVICES 12 canonical categories:
 * 1. Personal Loan
 * 2. Business Loan
 * 3. Doctor Loan
 * 4. Home Loan
 * 5. Mortgage Loan
 * 6. Education Loan — India
 * 7. Education Loan — Abroad (Global Studies)
 * 8. Loan Against Property (LAP)
 * 9. Working Capital Loan
 * 10. MSME Loan
 * 11. Professional Loan (CA / Doctor / Other Professional)
 * 12. School and College Institutional Funding
 */
export function classifyLoanCategory(text: string): InboundLoanClassification {
  const lower = (text || '').toLowerCase().trim();

  // 1. Doctor Loan
  if (/(\bdoctor\b|\bmbbs\b|\bclinic\b|\bhospital\b|\bmedical practice\b|\bpharma\b|\bmd\b|\bdr\b|\bbds\b|\bbams\b|\bbhms\b|डॉक्टर|दवाखाना|रुग्णालय)/i.test(lower)) {
    return { category: 'Doctor Loan', template: 'doctor_loan_offer', confidence: 0.95 };
  }

  // 2. Professional Loan / CA Professional Loan
  if (/(\bprofessional loan\b|\bca\b|\bchartered accountant\b|\bicai\b|\bcop\b|\baudit firm\b|\btax audit\b|\bca loan\b|\bca professional\b|\blawyer\b|\badvocate\b|\barchitect\b|चार्टर्ड अकाउंटंट|सीए|व्यावसायिक कर्ज)/i.test(lower)) {
    return { category: 'Professional Loan', template: 'ca_professional_loan_welcome', confidence: 0.95 };
  }

  // 3. Education Loan — Abroad / Global Studies
  if (/(\babroad\b|\boverseas\b|\busa\b|\buk\b|\bcanada\b|\bgermany\b|\baustralia\b|\bms abroad\b|\bgre\b|\bielts\b|\btoefl\b|परदेशात शिक्षण|विदेश पढ़ाई)/i.test(lower)) {
    return { category: 'Education Loan — Global Studies', template: 'education_loan_abroad_welcome', confidence: 0.93 };
  }

  // 4. Education Loan — India
  if (/(\btuition\b|\beducation loan\b|\bstudent loan\b|\bcollege fees\b|\bengineering fees\b|\bmba fees\b|\buniversity fees\b|\bstudy\b|\beducation\b|\bneet\b|\bjee\b|\biim\b|\biit\b|शिक्षण कर्ज|एजुकेशन लोन)/i.test(lower)) {
    return { category: 'Education Loan — India', template: 'education_loan_india_welcome', confidence: 0.90 };
  }

  // 5. School and College Institutional Funding
  if (/(\bschool funding\b|\bcollege funding\b|\binstitutional funding\b|\btrust funding\b|\bschool loan\b|\bcollege loan\b|\bcbse school\b|\bicse school\b|\bschool campus\b|\buniversity campus\b|\bengineering college\b|\bmedical college\b|\bpolytechnic\b|\baicte\b|\bugc\b|\btrust school\b|शाळा|शाळे|स्कूल|महाविद्यालय|कॉलेज)/i.test(lower)) {
    return { category: 'School and College Institutional Funding', template: 'school_owner_funding_welcome', confidence: 0.94 };
  }

  // 6. Home Loan
  if (/(\bhome\b|\bhome loan\b|\bflat\b|\bhouse\b|\bconstruction\b|\bresidential\b|\bplot purchase\b|\bapartment\b|गृहकर्ज|घर खरेदी|घर खरीदने|घर|होम लोन)/i.test(lower)) {
    return { category: 'Home Loan', template: 'home_loan_welcome', confidence: 0.90 };
  }

  // 7. Loan Against Property (LAP) / Mortgage Loan
  if (/(\blap\b|\bmortgage\b|\bmortgage loan\b|\bloan against property\b|\bagainst property\b|\bcommercial property\b|\bplot\b|मॉर्गिज|प्रॉपर्टी कर्ज|प्रॉपर्टी तारण कर्ज)/i.test(lower)) {
    return { category: 'Loan Against Property', template: 'lap_loan_welcome', confidence: 0.91 };
  }

  // 8. Business Loan (Matches 'business' or 'business loan' prior to specialized sub-types)
  if (/(\bbusiness\b|\bbusiness loan\b|\bgst\b|\bmachinery\b|\bfirm\b|\btrade\b|\bpvt ltd\b|व्यापार कर्ज|व्यापार|बिझनेस|बिजनेस|धंधा|व्यवसाय|व्यवसायासाठी)/i.test(lower)) {
    return { category: 'Business Loan', template: 'business_loan_welcome', confidence: 0.92 };
  }

  // 9. Working Capital Loan (OD / CC limits, working capital)
  if (/(\bworking capital\b|\bod limit\b|\bcc limit\b|\bcash credit\b|\boverdraft\b|\bworking capital loan\b|वर्किंग कॅपिटल|ओडी लिमिट|सीसी लिमिट)/i.test(lower)) {
    return { category: 'Working Capital Loan', template: 'business_loan_welcome', confidence: 0.90 };
  }

  // 10. MSME Loan
  if (/(\bmsme\b|\budyam\b|\budyog aadhar\b|\bsme loan\b|\bmsme loan\b|\blaghu udyog\b|उद्योग आधार|लघु उद्योग|एमएसएमई)/i.test(lower)) {
    return { category: 'MSME Loan', template: 'business_loan_welcome', confidence: 0.90 };
  }

  // 11. Default: Personal Loan
  return { category: 'Personal Loan', template: 'Avani_Loan_Welcome', confidence: 0.75 };
}

/**
 * Dispatch message via ChatMitra REST API.
 * Respects strict safety gates:
 * - When PROVIDER_MODE !== 'live' or API key is absent, executes in isolated mock mode.
 * - Prevents sending messages to real customers during development/testing.
 */
export async function sendChatMitraMessage(payload: ChatMitraPayload): Promise<ChatMitraResponse> {
  const providerMode = process.env.PROVIDER_MODE || 'mock';
  const apiKey = (process.env.CHATMITRA_API_KEY || process.env.CHATMANTRA_API_KEY || '').trim();
  const formattedPhone = formatChatMitraPhone(payload.toPhone);

  // Safety Gate: Mock Mode / Sandbox
  if (providerMode !== 'live' || !apiKey) {
    const mockId = `CM-MOCK-${Date.now()}-${Math.random().toString(36).substring(7)}`;
    return {
      success: true,
      messageId: mockId,
      provider: 'ChatMitra_Mock',
      status: 'API_ACCEPTED',
      rawResponse: {
        id: mockId,
        mode: 'mock_safety_gate',
        recipient: formattedPhone,
        template: payload.templateName || null,
        messagePreview: payload.messageText ? payload.messageText.substring(0, 50) : null
      }
    };
  }

  // MANDATORY SAFETY INVARIANT: Single-recipient clamp for live testing
  // Under NO circumstances can a live message be sent to any number other than the authorized test contact
  const recipientCheck = providerMode === 'live' ? evaluateAuthorizedTestRecipient(formattedPhone) : null;
  if (recipientCheck && !recipientCheck.allowed) {
    console.error(`[ChatMitra Safety Clamp] Blocked live dispatch attempt to unauthorized recipient: ${recipientCheck.targetMasked}`);
    return {
      success: false,
      provider: 'ChatMitra_SafetyClamp',
      status: 'BLOCKED_UNAUTHORIZED_LIVE_RECIPIENT',
      error: recipientCheck.message
    };
  }

  try {
    let res: any;
    const idempotencyKey = payload.correlationId || `CM-${Date.now()}-${Math.random().toString(36).substring(7)}`;
    const headers: Record<string, string> = {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey
    };

    if (payload.templateName) {
      // Official ChatMitra Developer API for Templates
      res = await axios.post(
        `${CHATMITRA_BACKEND_URL}/developer/api/send_message`,
        {
          recipient_mobile_number: formattedPhone,
          messages: [
            {
              kind: 'template',
              template: {
                name: payload.templateName,
                language: payload.language || 'en',
                components: [
                  {
                    type: 'body',
                    parameters: (payload.templateParams || []).map((p, idx) => ({
                      type: 'text',
                      parameter_name: `param_${idx + 1}`,
                      text: String(p).replace(/[#*~_]/g, '') // Sanitize per ChatMitra text guidelines
                    }))
                  }
                ]
              }
            }
          ]
        },
        {
          headers,
          timeout: 10000
        }
      );
    } else {
      res = await axios.post(
        `${CHATMITRA_BACKEND_URL}/developer/api/send_message`,
        {
          recipient_mobile_number: formattedPhone,
          messages: [
            {
              kind: 'raw',
              payload: {
                type: 'text',
                text: {
                  body: payload.messageText || ''
                }
              }
            }
          ]
        },
        {
          headers,
          timeout: 10000
        }
      );
    }

    const rawMessageId = res.data?.id || res.data?.messages?.[0]?.id;
    const idCheck = validateProviderMessageId(rawMessageId, 'ChatMitra');
    if (!idCheck.valid || !idCheck.value) {
      return {
        success: false,
        providerAccepted: false,
        providerOutcome: 'UNKNOWN_PROVIDER_OUTCOME',
        persistenceState: 'UNKNOWN_PROVIDER_OUTCOME',
        httpStatus: res.status || 200,
        retryable: false,
        reconciliationRequired: true,
        provider: 'ChatMitra_Live',
        status: 'UNKNOWN_PROVIDER_OUTCOME',
        rawResponse: res.data,
        error: `ChatMitra API returned HTTP ${res.status || 200} without a valid message ID (${idCheck.reason || 'MISSING'}); outcome ambiguous, do not blindly resend.`
      };
    }
    return {
      success: true,
      providerAccepted: true,
      providerOutcome: 'PROVIDER_ACCEPTED',
      httpStatus: res.status || 200,
      messageId: idCheck.value,
      provider: 'ChatMitra_Live',
      status: 'API_ACCEPTED',
      rawResponse: res.data
    };
  } catch (err: any) {
    const rawErr = err.response?.data ? JSON.stringify(err.response.data) : (err.message || 'Unknown ChatMitra error');
    const is131042 = String(rawErr).includes('131042') || err.response?.data?.error?.code === 131042;
    if (is131042) {
      console.error('[ChatMitra Billing Error 131042] Meta WhatsApp Cloud API payment eligibility failure: Defunct/missing payment method on WABA. Outbound dispatch blocked until payment method is configured in WhatsApp Manager.');
    }
    const safeErr = redactSensitiveKycPatterns(String(rawErr))
      .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED_TOKEN]')
      .replace(/(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, (m) => maskPhoneForLog(m))
      .slice(0, 240);
    const httpStatus = typeof err.response?.status === 'number' ? err.response.status : undefined;
    const isTimeout = err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT' || Boolean(err.message?.toLowerCase().includes('timeout'));
    return {
      success: false,
      providerAccepted: false,
      providerOutcome: isTimeout ? 'UNKNOWN_PROVIDER_OUTCOME' : 'PROVIDER_REJECTED',
      persistenceState: isTimeout ? 'UNKNOWN_PROVIDER_OUTCOME' : 'PROVIDER_REJECTED',
      httpStatus,
      retryable: is131042 ? false : (!isTimeout && (httpStatus === 429 || (typeof httpStatus === 'number' && httpStatus >= 500))),
      reconciliationRequired: isTimeout,
      provider: 'ChatMitra',
      status: is131042 ? 'BILLING_PAYMENT_REQUIRED' : (isTimeout ? 'TIMEOUT' : 'FAILED'),
      error: is131042
        ? 'Meta Cloud API Error 131042: Payment method missing or ineligible on WhatsApp Business Account. Add payment method in WhatsApp Manager.'
        : safeErr,
      isBillingError: is131042,
      billingCode: is131042 ? 131042 : undefined
    };
  }
}

export const sendChatMantraMessage = sendChatMitraMessage;

/**
 * Convenience helper to dispatch an approved WhatsApp template via ChatMitra
 */
export async function sendChatMitraTemplate(
  phone: string,
  templateName: string,
  params: string[] = [],
  language: string = 'en'
): Promise<ChatMitraResponse> {
  return sendChatMitraMessage({
    toPhone: phone,
    templateName,
    templateParams: params,
    language
  });
}

/**
 * Strict inbound payload validation guard
 * Verifies that required identifiers and sender details exist before processing.
 */
export function validateChatMitraInboundPayload(body: any): PayloadValidationResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Payload must be a non-empty JSON object' };
  }

  const explicitEvent = typeof body.event === 'string' ? body.event.trim() : '';
  const eventName =
    explicitEvent ||
    (typeof body.type === 'string' && body.type.trim().startsWith('message.') ? body.type.trim() : '');

  // 1. Status update payload validation
  if (
    eventName === 'message.status.updated' ||
    eventName === 'message.sent' ||
    eventName === 'message.delivered' ||
    eventName === 'message.read' ||
    eventName === 'message.failed'
  ) {
    const rawMsgId = body.messageId ?? body.id ?? body.data?.id;
    const idCheck = validateProviderMessageId(rawMsgId, 'ChatMitra');
    if (!idCheck.valid || !idCheck.value) {
      return { valid: false, error: 'Missing or invalid messageId in status callback payload', eventName };
    }
    const statusStr = String(
      body.status || (eventName !== 'message.status.updated' ? eventName.replace('message.', '') : '')
    ).trim();
    if (!statusStr) {
      return { valid: false, error: 'Missing status in status callback payload', eventName };
    }
    return { valid: true, msgId: idCheck.value, eventName };
  }

  // Reject explicit unsupported events fail-closed
  if (explicitEvent && explicitEvent !== 'message.received') {
    return { valid: false, error: `Unsupported event type: ${explicitEvent.slice(0, 64)}`, eventName: explicitEvent };
  }

  // 2. Inbound message payload validation
  const rawFrom = body.from || body.recipient_mobile_number || body.phoneNumber || body.phone || body.messages?.[0]?.from;
  if (!rawFrom) {
    return { valid: false, error: 'Missing sender phone number in message payload' };
  }
  const fromPhone = formatChatMitraPhone(String(rawFrom));
  if (!fromPhone || !/^91[6-9]\d{9}$/.test(fromPhone)) {
    return { valid: false, error: 'Invalid sender phone number format' };
  }

  const rawMsgId = body.id ?? body.messageId ?? body.messages?.[0]?.id;
  const idCheck = validateProviderMessageId(rawMsgId, 'ChatMitra');
  if (!idCheck.valid || !idCheck.value) {
    return { valid: false, error: 'Missing or invalid message identifier in inbound message payload' };
  }

  // Task 5H.35 F34-04: Explicit sticker/media classification & invalid media payload guard
  const mediaInfo = resolveInboundMessageType(body);
  if (!mediaInfo.valid) {
    return {
      valid: false,
      error: mediaInfo.error || 'INVALID_MEDIA_PAYLOAD',
      eventName: eventName || 'message.received'
    };
  }

  const text = mediaInfo.isMedia
    ? ''
    : body.text?.body ||
      (typeof body.text === 'string' ? body.text : '') ||
      (typeof body.message === 'string' ? body.message : '') ||
      body.messages?.[0]?.text?.body ||
      '';
  const profileName = body.profile?.name || body.name || body.contacts?.[0]?.profile?.name || 'Customer';

  return {
    valid: true,
    msgId: idCheck.value,
    fromPhone,
    eventName: eventName || 'message.received',
    text,
    profileName,
    messageType: mediaInfo.messageType,
    isMedia: mediaInfo.isMedia
  };
}

export const validateChatMantraInboundPayload = validateChatMitraInboundPayload;

/**
 * Validates the ChatMitra configuration in active process.env
 */
export function validateChatMitraConfig(): { valid: boolean; missing: string[]; configured: Record<string, boolean> } {
  const apiKey = (process.env.CHATMITRA_API_KEY || process.env.CHATMANTRA_API_KEY || '').trim();
  const secret = (process.env.CHATMITRA_WEBHOOK_SECRET || process.env.CHATMANTRA_WEBHOOK_SECRET || '').trim();
  const verifyToken = (process.env.CHATMITRA_VERIFY_TOKEN || process.env.CHATMANTRA_VERIFY_TOKEN || '').trim();
  
  const missing: string[] = [];
  if (!apiKey) missing.push('CHATMITRA_API_KEY');
  if (!secret) missing.push('CHATMITRA_WEBHOOK_SECRET');
  if (!verifyToken) missing.push('CHATMITRA_VERIFY_TOKEN');

  return {
    valid: missing.length === 0,
    missing,
    configured: {
      apiKey: !!apiKey,
      webhookSecret: !!secret,
      verifyToken: !!verifyToken,
      baseUrl: !!(process.env.CHATMITRA_BASE_URL || process.env.CHATMANTRA_BASE_URL)
    }
  };
}
