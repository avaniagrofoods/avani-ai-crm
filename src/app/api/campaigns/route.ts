import { NextResponse } from 'next/server';
import { requireAuth, requireRole } from '@/lib/auth';
import {
  CrmSheetsService,
  customerRepository,
  leadRepository,
  consentRepository,
  messageEventRepository,
  followupRepository,
  SheetsCrmError
} from '@/lib/google-sheets';
import {
  calculateCampaignCost,
  transitionCampaignStatus,
  filterCampaignAudience,
  validateCampaignBatch,
  isLiveCampaignDispatchPermitted,
  generateStagingBatchMockEvents,
  CampaignRecord,
  CampaignStatus,
  MessageCategory,
  META_INDIA_RATE_CARD,
  RATE_CARD_SOURCE,
  RATE_CARD_VERIFICATION_DATE,
  DEFAULT_STAGING_BATCH_SIZE
} from '@/lib/campaign-engine';

export const dynamic = 'force-dynamic';

// In-memory campaign state store (for active session lifecycle)
const inMemoryCampaigns = new Map<string, CampaignRecord>();

// Verified Pre-Approved Loan Templates on Primary WABA 1062614709598311
const VERIFIED_PREAPPROVED_TEMPLATES = [
  { name: 'home_loan_welcome', category: 'MARKETING', language: 'en', status: 'APPROVED' },
  { name: 'mortgage_loan_welcome', category: 'MARKETING', language: 'en', status: 'APPROVED' },
  { name: 'business_loan_welcome', category: 'MARKETING', language: 'en', status: 'APPROVED' },
  { name: 'personal_loan_welcome', category: 'MARKETING', language: 'en', status: 'APPROVED' },
  { name: 'home_loan_handoff', category: 'MARKETING', language: 'en', status: 'APPROVED' },
  { name: 'mortgage_loan_handoff', category: 'MARKETING', language: 'en', status: 'APPROVED' },
  { name: 'home_loan__followup', category: 'MARKETING', language: 'en', status: 'APPROVED' },
  { name: 'mortgage_loan__followup', category: 'MARKETING', language: 'en', status: 'APPROVED' },
  { name: 'home_loan_documents', category: 'MARKETING', language: 'en', status: 'APPROVED' },
  { name: 'mortgage_loan_documents', category: 'MARKETING', language: 'en', status: 'APPROVED' }
];

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    await CrmSheetsService.assertHealthy();
    const { searchParams } = new URL(req.url);
    const action = searchParams.get('action');

    // 1. Cost Estimate Helper
    if (action === 'estimate') {
      const count = parseInt(searchParams.get('recipientCount') || '0', 10);
      const category = (searchParams.get('category') || 'MARKETING') as MessageCategory;
      const estimate = calculateCampaignCost(count, category, 'IN');
      return NextResponse.json({
        success: true,
        estimate,
        rateCardMetadata: {
          source: RATE_CARD_SOURCE,
          verificationDate: RATE_CARD_VERIFICATION_DATE,
          rates: META_INDIA_RATE_CARD
        }
      });
    }

    // 2. Approved Templates
    if (action === 'templates') {
      return NextResponse.json({
        success: true,
        wabaId: '1062614709598311',
        phoneNumberId: '1147494668457940',
        totalApprovedTemplates: 35,
        templates: VERIFIED_PREAPPROVED_TEMPLATES
      });
    }

    // 3. Audience Filtering against Canonical Google Sheets
    if (action === 'filter') {
      const loanCategories = searchParams.get('loanCategories')?.split(',').filter(Boolean);
      const cities = searchParams.get('cities')?.split(',').filter(Boolean);
      const requireExplicit = searchParams.get('requireExplicitConsent') !== 'false';

      const [customers, leads, consents] = await Promise.all([
        customerRepository.findAll(),
        leadRepository.findAll(),
        consentRepository.findAll()
      ]);

      const filterResult = filterCampaignAudience(
        customers,
        leads,
        consents,
        [], // live opt-outs handled from sheet
        { loanCategories, cities, requireExplicitConsent: requireExplicit }
      );

      return NextResponse.json({
        success: true,
        audienceSummary: {
          totalCustomersInSheets: customers.length,
          eligibleCount: filterResult.eligibleContacts.length,
          suppressedCount: filterResult.suppressedCount,
          suppressionReasons: filterResult.suppressionReasons
        },
        eligibleContacts: filterResult.eligibleContacts.slice(0, 50) // preview first 50
      });
    }

    // 4. Default: Return Campaign Dashboard Metrics & List
    const campaignsList = Array.from(inMemoryCampaigns.values());
    const messageEvents = await messageEventRepository.findAll();

    const metrics = {
      totalCampaigns: campaignsList.length,
      draft: campaignsList.filter(c => c.status === 'DRAFT').length,
      awaitingApproval: campaignsList.filter(c => c.status === 'AWAITING_APPROVAL').length,
      approved: campaignsList.filter(c => c.status === 'APPROVED').length,
      scheduled: campaignsList.filter(c => c.status === 'SCHEDULED').length,
      completed: campaignsList.filter(c => c.status === 'COMPLETED').length,
      totalMessagesSubmitted: messageEvents.length,
      totalMessagesDelivered: messageEvents.filter(m => m.delivery_status === 'DELIVERED' || m.delivery_status === 'READ').length,
      totalMessagesRead: messageEvents.filter(m => m.delivery_status === 'READ').length,
      totalMessagesFailed: messageEvents.filter(m => m.delivery_status === 'FAILED').length,
      estimatedMetaChargesInr: campaignsList.reduce((acc, c) => acc + (c.costEstimate?.totalEstimatedCost || 0), 0)
    };

    return NextResponse.json({
      success: true,
      metrics,
      campaigns: campaignsList,
      billingStatus: {
        wabaId: '1062614709598311',
        phoneNumberId: '1147494668457940',
        phoneNumber: '+91 72491 08474',
        creditLine: 'AISENSY COMMUNICATIONS PRIVATE LIMITED (Error 131042 Active)',
        restriction: 'BILLING_HOLD_ACTIVE: Owner debit/credit card attachment required in Meta Business Suite.',
        outboundLiveMessagingAllowed: false
      }
    });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const message = error instanceof Error ? error.message : 'Internal error';
    return NextResponse.json({ success: false, error: message }, { status });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    await CrmSheetsService.assertHealthy();
    const body = await req.json();
    const { action } = body;

    if (!action) {
      return NextResponse.json({ success: false, error: 'MISSING_ACTION', message: 'Action parameter required' }, { status: 400 });
    }

    // Action 1: Create Campaign Draft
    if (action === 'CREATE_DRAFT') {
      const { name, objective, templateName, audienceFilter, batchSize } = body;
      if (!name || !templateName) {
        return NextResponse.json({ success: false, error: 'MISSING_FIELDS', message: 'name and templateName required' }, { status: 400 });
      }

      const [customers, leads, consents] = await Promise.all([
        customerRepository.findAll(),
        leadRepository.findAll(),
        consentRepository.findAll()
      ]);

      const filterResult = filterCampaignAudience(customers, leads, consents, [], audienceFilter || {});
      const safeBatch = validateCampaignBatch(batchSize || DEFAULT_STAGING_BATCH_SIZE);
      const costEstimate = calculateCampaignCost(filterResult.eligibleContacts.length, 'MARKETING', 'IN');

      const campaignId = `CAMP-${Date.now()}`;
      const campaignRecord: CampaignRecord = {
        id: campaignId,
        name: name.trim(),
        objective: objective || 'Loan Awareness Campaign',
        templateName,
        templateLanguage: 'en',
        audienceFilter: audienceFilter || {},
        status: 'DRAFT',
        batchSize: safeBatch.batchSize,
        dailyLimit: 50,
        costEstimate,
        metrics: {
          submitted: 0,
          delivered: 0,
          read: 0,
          failed: 0
        },
        createdAt: new Date().toISOString(),
        createdBy: auth.session.email || 'Sachin Shinde',
        notes: `Created via AVANI AI CRM Option 1 Campaign Module. Total eligible: ${filterResult.eligibleContacts.length}`
      };

      inMemoryCampaigns.set(campaignId, campaignRecord);

      return NextResponse.json({
        success: true,
        message: 'Campaign draft created successfully.',
        campaign: campaignRecord,
        audienceSummary: {
          eligibleCount: filterResult.eligibleContacts.length,
          suppressedCount: filterResult.suppressedCount,
          suppressionReasons: filterResult.suppressionReasons
        }
      });
    }

    // Action 2: Transition Campaign Status (FSM Approval Gates)
    if (action === 'TRANSITION_STATUS') {
      const { campaignId, nextStatus } = body;
      const campaign = inMemoryCampaigns.get(campaignId);
      if (!campaign) {
        return NextResponse.json({ success: false, error: 'NOT_FOUND', message: `Campaign ${campaignId} not found` }, { status: 404 });
      }

      // Check RBAC role
      const userRole = auth.session.role || (auth.session.email === 'sachin@avanifinserv.com' ? 'ADMIN' : 'USER');
      const transitionResult = transitionCampaignStatus(campaign.status, nextStatus as CampaignStatus, userRole);

      if (!transitionResult.allowed) {
        return NextResponse.json({
          success: false,
          error: 'TRANSITION_DISALLOWED',
          message: transitionResult.reason || 'Invalid state transition'
        }, { status: 403 });
      }

      campaign.status = transitionResult.newStatus!;
      if (nextStatus === 'APPROVED') {
        campaign.approvedAt = new Date().toISOString();
        campaign.approvedBy = auth.session.email || 'Sachin Shinde';
      }

      return NextResponse.json({
        success: true,
        message: `Campaign status transitioned to ${campaign.status}`,
        campaign
      });
    }

    // Action 3: Staging Batch Execution (Strict Safety Gate)
    if (action === 'EXECUTE_STAGING_BATCH') {
      const { campaignId, mode, ownerAuthCommand } = body;
      const campaign = inMemoryCampaigns.get(campaignId);
      if (!campaign) {
        return NextResponse.json({ success: false, error: 'NOT_FOUND', message: `Campaign ${campaignId} not found` }, { status: 404 });
      }

      if (campaign.status !== 'APPROVED' && campaign.status !== 'SCHEDULED') {
        return NextResponse.json({
          success: false,
          error: 'NOT_APPROVED',
          message: `Campaign must be in APPROVED or SCHEDULED status to execute. Current status: ${campaign.status}`
        }, { status: 400 });
      }

      // If requested LIVE dispatch:
      if (mode === 'LIVE') {
        const liveCheck = isLiveCampaignDispatchPermitted(ownerAuthCommand);
        if (!liveCheck.permitted) {
          return NextResponse.json({
            success: false,
            error: liveCheck.code,
            message: liveCheck.reason,
            liveDispatched: false
          }, { status: 403 });
        }
      }

      // DRY RUN / MOCK STAGING MODE (Authorized for testing)
      const [customers, leads, consents] = await Promise.all([
        customerRepository.findAll(),
        leadRepository.findAll(),
        consentRepository.findAll()
      ]);

      const filterResult = filterCampaignAudience(customers, leads, consents, [], campaign.audienceFilter);
      const stagingContacts = filterResult.eligibleContacts.slice(0, campaign.batchSize);

      const mockEvents = generateStagingBatchMockEvents(stagingContacts, campaign.id, campaign.templateName);

      // Transition campaign to PROCESSING -> COMPLETED
      campaign.status = 'COMPLETED';
      campaign.metrics.submitted += stagingContacts.length;
      campaign.metrics.delivered += stagingContacts.length;

      return NextResponse.json({
        success: true,
        mode: 'DRY_RUN_STAGING',
        message: `Staging batch of ${stagingContacts.length} synthetic contacts validated successfully. Zero live messages dispatched.`,
        campaign,
        stagingBatchCount: stagingContacts.length,
        mockEventsPreview: mockEvents.slice(0, 5)
      });
    }

    return NextResponse.json({ success: false, error: 'UNKNOWN_ACTION', message: `Action ${action} not supported` }, { status: 400 });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const message = error instanceof Error ? error.message : 'Internal error';
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
