import { NextResponse } from 'next/server';
import { CANONICAL_LEAD_STAGES, mapLegacyStatusToStage } from '@/config/pipeline';
import { requireAuth, canAccessLead } from '@/lib/auth';
import { dashboardCache, DashboardMetricsCache } from '@/lib/dashboard-cache';
import { evaluateBulkBroadcastPolicy, getConfiguredAuthorizedTestPhone } from '@/lib/safeguards';
import {
  CrmSheetsService,
  defaultSheetsClient,
  resolveTransportMode,
  MessageEventRow,
  WebhookEventRow,
  SheetsCrmError
} from '@/lib/google-sheets';

export const dynamic = 'force-dynamic';

export interface DashboardFilterParams {
  dateFrom?: string | null;
  dateTo?: string | null;
  loanCategory?: string | null;
  city?: string | null;
  applicantCategory?: string | null;
  leadStatus?: string | null;
  stage?: string | null;
  assignedAdvisor?: string | null;
  source?: string | null;
}

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url || 'http://localhost/api/dashboard/metrics');
  const forceRefresh = searchParams.get('refresh') === 'true' || searchParams.get('bypassCache') === 'true';

  const filterParams: DashboardFilterParams = {
    dateFrom: searchParams.get('dateFrom') || searchParams.get('date'),
    dateTo: searchParams.get('dateTo'),
    loanCategory: searchParams.get('loanCategory'),
    city: searchParams.get('city'),
    applicantCategory: searchParams.get('applicantCategory'),
    leadStatus: searchParams.get('leadStatus'),
    stage: searchParams.get('stage'),
    assignedAdvisor: searchParams.get('assignedAdvisor'),
    source: searchParams.get('source')
  };

  const cacheKey = DashboardMetricsCache.buildCacheKey(auth.session.role, auth.session.sub, filterParams);
  if (!forceRefresh) {
    const cached = dashboardCache.get<any>(cacheKey, auth.session.role, auth.session.sub);
    if (cached) {
      return NextResponse.json(cached, {
        headers: {
          'X-Cache': 'HIT',
          'Cache-Control': 'private, no-cache, must-revalidate'
        }
      });
    }
  }

  try {
    const reqStartMs = Date.now();
    await CrmSheetsService.assertHealthy();

    const snap = await defaultSheetsClient.getSnapshot([
      'LEADS',
      'CUSTOMERS',
      'CONSENTS',
      'APPLICATIONS',
      'FOLLOWUPS',
      'ADVISORS',
      'MESSAGE_EVENTS',
      'WEBHOOK_EVENTS'
    ]);
    const [allLeads] = await Promise.all([
      CrmSheetsService.listHydratedLeads(snap)
    ]);
    const msgEvents = (snap.MESSAGE_EVENTS || []) as unknown as MessageEventRow[];
    const webhookEvents = (snap.WEBHOOK_EVENTS || []) as unknown as WebhookEventRow[];

    let leads = allLeads.filter((l) => canAccessLead(auth.session, l));

    if (filterParams.loanCategory && filterParams.loanCategory !== 'ALL') {
      leads = leads.filter((l) => l.loanType === filterParams.loanCategory);
    }
    if (filterParams.city && filterParams.city !== 'ALL') {
      const cLower = filterParams.city.toLowerCase();
      leads = leads.filter((l) => l.city.toLowerCase() === cLower);
    }
    if (filterParams.stage && filterParams.stage !== 'ALL') {
      leads = leads.filter((l) => l.stage === filterParams.stage);
    }
    if (filterParams.source && filterParams.source !== 'ALL') {
      const sLower = filterParams.source.toLowerCase();
      leads = leads.filter((l) => l.leadSource.toLowerCase().includes(sLower));
    }

    const startOfToday = DashboardMetricsCache.getStartOfTodayIST();
    const now = new Date();

    const stageCounts: Record<string, number> = {};
    for (const s of CANONICAL_LEAD_STAGES) {
      stageCounts[s] = 0;
    }

    const leadsByLoanCategory: Record<string, number> = {};
    const leadsByCity: Record<string, number> = {};

    let newLeadsToday = 0;
    let pendingFollowUpsCount = 0;
    let overdueFollowUpsCount = 0;
    let followUpTasksDueCount = 0;
    let unqualifiedLeadsCount = 0;

    let funnelEnquiries = 0;
    let funnelContacted = 0;
    let funnelQualified = 0;
    let funnelDocsReceived = 0;
    let funnelAppSubmitted = 0;
    let funnelSanctioned = 0;
    let funnelDisbursed = 0;
    let funnelClosedLost = 0;
    let totalDisbursedAmount = 0;
    let totalSanctionedAmount = 0;
    let optedOutCount = 0;

    for (const l of leads) {
      const resolvedStage = l.stage || mapLegacyStatusToStage(l.status);
      stageCounts[resolvedStage] = (stageCounts[resolvedStage] || 0) + 1;

      const cat = l.loanType || 'Personal Loan';
      leadsByLoanCategory[cat] = (leadsByLoanCategory[cat] || 0) + 1;

      const city = l.city || 'Latur';
      leadsByCity[city] = (leadsByCity[city] || 0) + 1;

      if (l.createdAt && new Date(l.createdAt) >= startOfToday) {
        newLeadsToday++;
      }

      funnelEnquiries++;
      if (!['NEW_ENQUIRY', 'CONTACT_PENDING'].includes(resolvedStage)) funnelContacted++;
      if (
        [
          'QUALIFIED',
          'DOCUMENTS_PENDING',
          'DOCUMENTS_RECEIVED',
          'DOCUMENT_VERIFICATION',
          'LENDER_MATCHING',
          'APPLICATION_PREPARATION',
          'APPLICATION_SUBMITTED',
          'LENDER_PROCESSING',
          'ADDITIONAL_DOCUMENTS_REQUIRED',
          'SANCTIONED',
          'DISBURSEMENT_PENDING',
          'DISBURSED'
        ].includes(resolvedStage)
      ) {
        funnelQualified++;
      } else if (['NOT_ELIGIBLE', 'CUSTOMER_NOT_INTERESTED', 'CLOSED_LOST'].includes(resolvedStage)) {
        unqualifiedLeadsCount++;
      }
      if (
        [
          'APPLICATION_SUBMITTED',
          'LENDER_PROCESSING',
          'ADDITIONAL_DOCUMENTS_REQUIRED',
          'SANCTIONED',
          'DISBURSEMENT_PENDING',
          'DISBURSED'
        ].includes(resolvedStage) ||
        l.application?.status === 'SUBMITTED'
      ) {
        funnelAppSubmitted++;
      }
      if (['SANCTIONED', 'DISBURSEMENT_PENDING', 'DISBURSED'].includes(resolvedStage) || l.application?.status === 'SANCTIONED') {
        funnelSanctioned++;
        totalSanctionedAmount += Number(l.application?.appliedAmount || l.requiredLoanAmount || 0);
      }
      if (resolvedStage === 'DISBURSED' || l.application?.status === 'DISBURSED') {
        funnelDisbursed++;
        totalDisbursedAmount += Number(l.application?.appliedAmount || l.requiredLoanAmount || 0);
      }
      if (l.isOptedOut || l.consentStatus === 'DENIED' || l.consentStatus === 'WITHDRAWN') {
        optedOutCount++;
      }
      if (['NOT_ELIGIBLE', 'CUSTOMER_NOT_INTERESTED', 'CLOSED_LOST'].includes(resolvedStage)) {
        funnelClosedLost++;
      }

      const tasks = l.followUpTasks || [];
      let leadHasPendingOrDue = false;
      for (const t of tasks) {
        if (t.status === 'COMPLETED' || t.status === 'CANCELLED') continue;
        const isOverdue = t.status === 'OVERDUE' || (t.dueDate && new Date(t.dueDate) < now);
        if (isOverdue) {
          overdueFollowUpsCount++;
          followUpTasksDueCount++;
          leadHasPendingOrDue = true;
        } else if (t.status === 'PENDING') {
          followUpTasksDueCount++;
          leadHasPendingOrDue = true;
        }
      }
      if (leadHasPendingOrDue) {
        pendingFollowUpsCount++;
      }
    }

    const whatsappTelemetry = {
      mockAttempts: msgEvents.filter((m) => m.provider.toLowerCase().includes('mock')).length,
      providerAccepted: msgEvents.filter((m) => m.direction === 'outbound' && ['SENT', 'DELIVERED', 'READ'].includes(m.delivery_status.toUpperCase())).length,
      delivered: msgEvents.filter((m) => m.direction === 'outbound' && ['DELIVERED', 'READ'].includes(m.delivery_status.toUpperCase())).length,
      failed: msgEvents.filter((m) => m.delivery_status.toUpperCase().includes('FAIL')).length,
      inboundReceived: msgEvents.filter((m) => m.direction === 'inbound').length,
      webhookProcessingErrors: webhookEvents.filter((w) => w.processing_status === 'FAILED').length,
      duplicateWebhookEvents: webhookEvents.filter((w) => w.processing_status === 'DUPLICATE').length,
      pendingDeliveryConfirmations: msgEvents.filter((m) => m.direction === 'outbound' && m.delivery_status.toUpperCase() === 'QUEUED').length
    };

    const leadToAppConversionPct = funnelEnquiries > 0 ? Math.round((funnelAppSubmitted / funnelEnquiries) * 100) : 0;
    const appToSanctionConversionPct = funnelAppSubmitted > 0 ? Math.round((funnelSanctioned / funnelAppSubmitted) * 100) : 0;
    const sanctionToDisbursedConversionPct = funnelSanctioned > 0 ? Math.round((funnelDisbursed / funnelSanctioned) * 100) : 0;

    const bulkPolicy = evaluateBulkBroadcastPolicy();
    const authTestPhone = getConfiguredAuthorizedTestPhone();
    const transportMode = resolveTransportMode();
    const liveCloudWritesAuthorized = process.env.GOOGLE_SHEETS_LIVE_WRITES_AUTHORIZED === 'true';
    const outboundWhatsappEnabled = process.env.WHATSAPP_OUTBOUND_ENABLED === 'true' && process.env.META_WA_BILLING_ACTIVE === 'true';
    const productionHold = process.env.PRODUCTION_DEPLOYMENT_AUTHORIZED !== 'true';
    const sessionSecretConfigured = Boolean(process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 32);
    const isAdmin = auth.session.role === 'ADMIN';

    const safeguards = [
      {
        id: 'whatsapp_outbound',
        name: 'WhatsApp Outbound Messaging',
        status: outboundWhatsappEnabled ? 'ACTIVE' : 'BLOCKED',
        tone: 'amber',
        sourceOfTruth: 'src/lib/safeguards.ts + ENV (WHATSAPP_OUTBOUND_ENABLED / Error 131042)',
        reason: outboundWhatsappEnabled
          ? 'Live outbound messaging enabled.'
          : 'Fail-closed block active: WhatsApp outbound disabled pending Meta WABA billing & owner sign-off.',
        enforced: !outboundWhatsappEnabled
      },
      {
        id: 'live_cloud_writes',
        name: 'Live Google Sheets Cloud Writes',
        status: liveCloudWritesAuthorized ? 'AUTHORIZED' : 'NOT_AUTHORIZED',
        tone: 'amber',
        sourceOfTruth: `src/lib/google-sheets/google-sheets-client.ts (${transportMode})`,
        reason: liveCloudWritesAuthorized
          ? 'Live Google Sheets writes authorized.'
          : 'Write-isolation overlay active: reads seeded cleanly; zero mutations written to live Sheets.',
        enforced: !liveCloudWritesAuthorized
      },
      {
        id: 'production_deploy',
        name: 'Production Deployment Gate',
        status: productionHold ? 'HOLD' : 'OPEN',
        tone: 'amber',
        sourceOfTruth: 'Release Governance Gate (PRODUCTION_DEPLOYMENT_AUTHORIZED)',
        reason: productionHold
          ? 'Production deployment remains strictly on HOLD pending owner UAT sign-off.'
          : 'Deployment authorized.',
        enforced: productionHold
      },
      {
        id: 'auth_session_protection',
        name: 'Session, CSRF & RBAC Protection',
        status: sessionSecretConfigured ? 'ACTIVE' : 'DEGRADED',
        tone: sessionSecretConfigured ? 'emerald' : 'red',
        sourceOfTruth: 'src/lib/auth.ts + src/proxy.ts (HMAC-SHA256 + Role Barriers)',
        reason: sessionSecretConfigured
          ? 'HttpOnly HMAC-SHA256 sessions, CSRF origin check, IDOR guards & disabled-by-default roles enforcing.'
          : 'SESSION_SECRET missing or shorter than 32 characters.',
        enforced: sessionSecretConfigured
      },
      {
        id: 'dpdp_consent_optout',
        name: 'DPDP Act Consent & Opt-Out Guard',
        status: 'ENFORCED',
        tone: 'emerald',
        sourceOfTruth: 'src/lib/optout-engine.ts + CONSENTS Sheet',
        reason: `Multilingual STOP / रोकें / थांबवा opt-out enforcement active (${optedOutCount} opted-out records shielded).`,
        enforced: true
      },
      {
        id: 'bulk_broadcast',
        name: 'Bulk Broadcast Marketing',
        status: bulkPolicy.allowed ? 'ENABLED' : 'BLOCKED',
        tone: bulkPolicy.allowed ? 'amber' : 'emerald',
        sourceOfTruth: 'evaluateBulkBroadcastPolicy() (BULK_BROADCAST_ENABLED + PROVIDER_MODE)',
        reason: bulkPolicy.message || 'Bulk consumer broadcasts blocked in production live mode.',
        enforced: !bulkPolicy.allowed
      },
      {
        id: 'test_recipient_clamp',
        name: 'Authorized Test Recipient Clamp',
        status: authTestPhone.valid ? `CLAMPED (${authTestPhone.masked})` : 'FAIL_CLOSED_UNCONFIGURED',
        tone: authTestPhone.valid ? 'blue' : 'emerald',
        sourceOfTruth: 'getConfiguredAuthorizedTestPhone() (AUTHORIZED_TEST_PHONE_CANONICAL)',
        reason: authTestPhone.valid
          ? `Sandbox dispatches clamped strictly to ${authTestPhone.masked}.`
          : 'AUTHORIZED_TEST_PHONE_CANONICAL unset; non-authorized recipients fail closed (HTTP 403).',
        enforced: true
      }
    ];

    const estExpectedRevenue = Math.round(totalDisbursedAmount * 0.012);
    const responsePayload = {
      success: true,
      databaseOnline: true,
      dataStore: 'GOOGLE_SHEETS',
      transportMode,
      liveCloudWritesAuthorized,
      userRole: auth.session.role,
      serverTimestamp: new Date().toISOString(),
      computeDurationMs: Date.now() - reqStartMs,
      appliedFilters: filterParams,
      kpis: {
        totalLeads: leads.length,
        newLeadsToday,
        qualifiedLeads: funnelQualified,
        unqualifiedLeads: unqualifiedLeadsCount,
        pendingFollowUpsCount,
        followUpTasksDueCount,
        overdueFollowUpsCount,
        optedOutCount,
        leadsByLoanCategory,
        leadsByCity,
        stageCounts
      },
      funnel: {
        enquiries: funnelEnquiries,
        contacted: funnelContacted,
        qualified: funnelQualified,
        documentsReceived: funnelDocsReceived,
        applicationsSubmitted: funnelAppSubmitted,
        sanctioned: funnelSanctioned,
        disbursed: funnelDisbursed,
        closedLost: funnelClosedLost
      },
      revenue: isAdmin
        ? {
            restricted: false,
            totalSanctionedAmount,
            totalDisbursedAmount,
            totalActualRevenueReceived: 0,
            totalOutstandingAmount: estExpectedRevenue
          }
        : {
            restricted: true,
            totalDisbursedAmount: 0,
            totalActualRevenueReceived: 0,
            totalOutstandingAmount: 0
          },
      conversions: {
        leadToAppPct: leadToAppConversionPct,
        appToSanctionPct: appToSanctionConversionPct,
        sanctionToDisbursedPct: sanctionToDisbursedConversionPct
      },
      whatsappTelemetry,
      safeguards
    };

    dashboardCache.set(cacheKey, responsePayload, auth.session.role, auth.session.sub);

    return NextResponse.json(responsePayload, {
      headers: {
        'X-Cache': 'MISS',
        'Cache-Control': 'private, no-cache, must-revalidate'
      }
    });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 503;
    const code = error instanceof SheetsCrmError ? error.code : 'GOOGLE_SHEETS_UNAVAILABLE';
    return NextResponse.json(
      { success: false, databaseOnline: false, error: code, message: error.message },
      { status }
    );
  }
}
