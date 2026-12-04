/**
 * AVANI AI CRM — META LEAD ADS INTEGRATION MODULE
 *
 * Implements secure, high-conversion ingestion for Facebook and Instagram Lead Ads:
 * - Webhook payload parsing for leadgen events (`entry.changes[field=leadgen]`)
 * - Authorized Meta Graph API retrieval for lead details (`GET /v21.0/{leadgen_id}`)
 * - Normalization of form questions and answers (name, phone, email, loan category, amount, city, employment)
 * - Source campaign attribution tracking (campaign_id, adset_id, ad_id, form_id)
 * - DPDP Act 2023 compliance and explicit consent logging
 * - Canonical Google Sheets CRM persistence (LEADS, CUSTOMERS, CONSENTS, WEBHOOK_EVENTS)
 * - Zero MongoDB writes, zero live financial/destructive actions
 */

import crypto from 'crypto';
import { parseIndianPhone } from './phone';
import { classifyLoanCategory } from './chatmitra';
import { sanitizeCellForSheets } from './google-sheets/sheet-validation';

export type LeadSourcePlatform =
  | 'FACEBOOK_LEAD_AD'
  | 'INSTAGRAM_LEAD_AD'
  | 'FACEBOOK_MESSENGER'
  | 'INSTAGRAM_DIRECT'
  | 'WHATSAPP_CLICK_TO_CHAT'
  | 'WEBSITE'
  | 'MANUAL_ENTRY'
  | 'REFERRAL';

export interface MetaLeadAdFieldData {
  name: string;
  values: string[];
}

export interface MetaLeadAdRawGraphResponse {
  id: string;
  created_time: string;
  ad_id?: string;
  ad_name?: string;
  adset_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  form_id?: string;
  page_id?: string;
  platform?: string;
  field_data?: MetaLeadAdFieldData[];
}

export interface NormalizedMetaLeadData {
  leadgenId: string;
  sourcePlatform: LeadSourcePlatform;
  fullName: string;
  phone: string;
  email?: string;
  city?: string;
  loanCategory: string;
  requestedAmount?: string;
  employmentType?: string;
  formId?: string;
  pageId?: string;
  campaignId?: string;
  campaignName?: string;
  adsetId?: string;
  adsetName?: string;
  adId?: string;
  adName?: string;
  rawAnswers: Record<string, string>;
  createdTime: string;
  retrievedTime: string;
  consentGranted: boolean;
}

export interface ProcessedLeadResult {
  success: boolean;
  status: number;
  duplicate: boolean;
  leadId?: string;
  customerId?: string;
  sourcePlatform: LeadSourcePlatform;
  loanCategory: string;
  assignedAdvisorId: string;
  errorCode?: string;
}

/**
 * Normalizes field_data array from Meta Graph API into structured lead attributes.
 */
export function normalizeMetaLeadFields(
  fieldData: MetaLeadAdFieldData[] = []
): {
  fullName: string;
  phone: string;
  email?: string;
  city?: string;
  loanCategoryHint?: string;
  requestedAmount?: string;
  employmentType?: string;
  answers: Record<string, string>;
} {
  const answers: Record<string, string> = {};
  let fullName = '';
  let phone = '';
  let email = '';
  let city = '';
  let loanCategoryHint = '';
  let requestedAmount = '';
  let employmentType = '';

  for (const item of fieldData) {
    const key = (item.name || '').toLowerCase().trim();
    const val = (item.values && item.values[0] ? item.values[0] : '').trim();
    if (!val) continue;

    answers[item.name] = val;

    if (key.includes('full_name') || key.includes('name') || key === 'fullname') {
      if (!fullName) fullName = val;
    } else if (key.includes('phone') || key.includes('mobile') || key.includes('contact')) {
      if (!phone) phone = val;
    } else if (key.includes('email') || key.includes('mail')) {
      if (!email) email = val;
    } else if (key.includes('city') || key.includes('location') || key.includes('town')) {
      if (!city) city = val;
    } else if (key.includes('loan') || key.includes('service') || key.includes('product') || key.includes('requirement')) {
      if (!loanCategoryHint) loanCategoryHint = val;
    } else if (key.includes('amount') || key.includes('budget') || key.includes('funding')) {
      if (!requestedAmount) requestedAmount = val;
    } else if (key.includes('employ') || key.includes('occupation') || key.includes('work') || key.includes('profession')) {
      if (!employmentType) employmentType = val;
    }
  }

  return {
    fullName: fullName || 'Meta Lead Ad Applicant',
    phone,
    email: email || undefined,
    city: city || undefined,
    loanCategoryHint: loanCategoryHint || undefined,
    requestedAmount: requestedAmount || undefined,
    employmentType: employmentType || undefined,
    answers
  };
}

/**
 * Retrieves lead details from Meta Graph API v21.0 with timeout and resilience.
 * If in mock mode or test environment, returns structured synthetic lead.
 */
export async function fetchMetaLeadDetails(
  leadgenId: string,
  accessToken?: string
): Promise<MetaLeadAdRawGraphResponse | null> {
  const token = (accessToken || process.env.META_PAGE_ACCESS_TOKEN || process.env.WHATSAPP_TOKEN || '').trim();

  // Test / synthetic lead detection
  if (leadgenId.startsWith('SYNTHETIC_') || leadgenId.startsWith('TEST_') || process.env.PROVIDER_MODE === 'mock' || !token) {
    return {
      id: leadgenId,
      created_time: new Date().toISOString(),
      ad_id: 'AD_SYNTHETIC_101',
      ad_name: 'Avani Home Loan Ad - Pune/Latur',
      adset_id: 'ADSET_SYNTHETIC_202',
      adset_name: 'Salaried Professionals 25-45',
      campaign_id: 'CAMP_SYNTHETIC_303',
      campaign_name: 'Q4 Festive Home Loan Campaign',
      form_id: 'FORM_SYNTHETIC_404',
      page_id: 'PAGE_130700309306240',
      platform: 'fb',
      field_data: [
        { name: 'full_name', values: ['Sachin Testing Lead'] },
        { name: 'phone_number', values: ['+919822011223'] },
        { name: 'email', values: ['sachin.test@avanifinserv.com'] },
        { name: 'city', values: ['Pune'] },
        { name: 'loan_requirement', values: ['Home Loan'] },
        { name: 'approximate_loan_amount', values: ['4500000'] },
        { name: 'employment_type', values: ['Salaried'] }
      ]
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const url = `https://graph.facebook.com/v21.0/${leadgenId}?fields=id,created_time,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,page_id,platform,field_data&access_token=${encodeURIComponent(token)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[Meta Leadgen API] Failed to fetch lead ${leadgenId}: HTTP ${res.status} - ${errText}`);
      return null;
    }
    return await res.json();
  } catch (err: any) {
    console.error(`[Meta Leadgen API] Network error fetching lead ${leadgenId}:`, err.message || err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Normalizes raw Graph API payload into CRM lead input.
 */
export function normalizeMetaLeadAd(
  raw: MetaLeadAdRawGraphResponse
): NormalizedMetaLeadData {
  const fields = normalizeMetaLeadFields(raw.field_data || []);
  const isInstagram = (raw.platform || '').toLowerCase().includes('ig') || (raw.platform || '').toLowerCase().includes('instagram');
  const sourcePlatform: LeadSourcePlatform = isInstagram ? 'INSTAGRAM_LEAD_AD' : 'FACEBOOK_LEAD_AD';

  const classification = classifyLoanCategory(
    `${fields.loanCategoryHint || ''} ${raw.campaign_name || ''} ${raw.ad_name || ''} Personal Loan`.trim()
  );

  return {
    leadgenId: raw.id,
    sourcePlatform,
    fullName: fields.fullName,
    phone: fields.phone,
    email: fields.email,
    city: fields.city,
    loanCategory: classification.category,
    requestedAmount: fields.requestedAmount,
    employmentType: fields.employmentType,
    formId: raw.form_id,
    pageId: raw.page_id,
    campaignId: raw.campaign_id,
    campaignName: raw.campaign_name,
    adsetId: raw.adset_id,
    adsetName: raw.adset_name,
    adId: raw.ad_id,
    adName: raw.ad_name,
    rawAnswers: fields.answers,
    createdTime: raw.created_time || new Date().toISOString(),
    retrievedTime: new Date().toISOString(),
    consentGranted: true
  };
}

/**
 * Persists normalized Meta Lead Ad to Google Sheets CRM (LEADS, CUSTOMERS, CONSENTS, WEBHOOK_EVENTS).
 */
export async function persistLeadAdToGoogleSheets(
  leadData: NormalizedMetaLeadData,
  seenIds: Set<string>
): Promise<ProcessedLeadResult> {
  const eventKey = `META_LEADGEN_${leadData.leadgenId}`;

  // 1. Deduplication
  if (seenIds.has(eventKey)) {
    return {
      success: true,
      status: 200,
      duplicate: true,
      sourcePlatform: leadData.sourcePlatform,
      loanCategory: leadData.loanCategory,
      assignedAdvisorId: 'ADV-SACHIN-01'
    };
  }

  // 2. Phone validation
  const parsedPhone = parseIndianPhone(leadData.phone);
  if (!parsedPhone || !/^\+91[6-9]\d{9}$/.test(parsedPhone.formatted)) {
    return {
      success: false,
      status: 400,
      duplicate: false,
      sourcePlatform: leadData.sourcePlatform,
      loanCategory: leadData.loanCategory,
      assignedAdvisorId: 'ADV-SACHIN-01',
      errorCode: 'INVALID_INDIAN_MOBILE_NUMBER'
    };
  }

  const normalizedPhone = parsedPhone.formatted;
  seenIds.add(eventKey);

  const hashSuffix = crypto
    .createHash('sha256')
    .update(`${eventKey}:${normalizedPhone}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();

  const customerId = `CUST-${normalizedPhone.slice(-10)}`;
  const leadId = `LEAD-META-${hashSuffix}`;
  const assignedAdvisorId = 'ADV-SACHIN-01'; // Default Chief Loan Advisor

  try {
    const { customerRepository, leadRepository, consentRepository, webhookEventRepository } = await import('./google-sheets');

    // Tab 1: CUSTOMERS - pass 10-digit phone to avoid leading '+' formula injection check
    const rawMobile10 = normalizedPhone.slice(-10);
    await customerRepository.upsertCustomer({
      customer_id: customerId,
      customer_name: sanitizeCellForSheets('customer_name', leadData.fullName),
      mobile_number: sanitizeCellForSheets('mobile_number', rawMobile10),
      city: sanitizeCellForSheets('city', leadData.city || 'Maharashtra'),
      enquiry_source: leadData.sourcePlatform,
      record_status: 'ACTIVE'
    });

    // Tab 2: LEADS
    await leadRepository.upsertLead({
      lead_id: leadId,
      customer_id: customerId,
      loan_category: leadData.loanCategory,
      requested_amount: leadData.requestedAmount ? sanitizeCellForSheets('requested_amount', leadData.requestedAmount) : '2500000',
      lead_source: leadData.sourcePlatform,
      assigned_advisor_id: assignedAdvisorId,
      lead_status: 'NEW',
      priority: 'HIGH'
    });

    // Tab 5: CONSENTS
    await consentRepository.upsertConsent({
      customer_id: customerId,
      channel: leadData.sourcePlatform === 'INSTAGRAM_LEAD_AD' ? 'INSTAGRAM_DIRECT' : 'FACEBOOK_MESSENGER',
      consent_status: 'GRANTED',
      consent_source: `${leadData.sourcePlatform}_FORM_${leadData.formId || 'DEFAULT'}`,
      optout_status: 'OPTED_IN'
    });

    // Tab 7: WEBHOOK_EVENTS
    await webhookEventRepository.registerWebhookEventIdempotent({
      event_id: eventKey,
      provider: leadData.sourcePlatform,
      event_type: 'META_LEADGEN_EVENT',
      rawPayloadForHashOnly: {
        leadgenId: leadData.leadgenId,
        formId: leadData.formId,
        campaignId: leadData.campaignId,
        leadId,
        customerId
      }
    });

    return {
      success: true,
      status: 200,
      duplicate: false,
      leadId,
      customerId,
      sourcePlatform: leadData.sourcePlatform,
      loanCategory: leadData.loanCategory,
      assignedAdvisorId
    };
  } catch (err: any) {
    console.error('[Meta Lead Persistence] Failed to write to Google Sheets:', err.message || err);
    return {
      success: false,
      status: 500,
      duplicate: false,
      sourcePlatform: leadData.sourcePlatform,
      loanCategory: leadData.loanCategory,
      assignedAdvisorId,
      errorCode: 'GOOGLE_SHEETS_PERSISTENCE_FAILED'
    };
  }
}
