import { NextResponse } from 'next/server';
import { requireRole, sanitizeLeadPayloadForClient } from '@/lib/auth';
import { dashboardCache } from '@/lib/dashboard-cache';
import {
  CrmSheetsService,
  advisorRepository,
  leadRepository,
  SheetsCrmError
} from '@/lib/google-sheets';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireRole(req, ['ADMIN']);
    if (!auth.ok) return auth.response;

    await CrmSheetsService.assertHealthy();
    const resolvedParams = await params;
    const lead = await CrmSheetsService.findHydratedLeadByIdOrPhone(resolvedParams.id);
    if (!lead) {
      return NextResponse.json({ success: false, error: 'Lead not found' }, { status: 404 });
    }

    const body = await req.json();
    const advisorId = String(body.advisorId || body.advisor_id || '').trim();
    const advisorName = String(body.advisorName || body.advisor_name || '').trim();
    const advisorRole = String(body.advisorRole || 'LOAN_ADVISOR').trim();

    if (!advisorId && !advisorName) {
      return NextResponse.json(
        { success: false, error: 'Advisor ID or name is required.' },
        { status: 400 }
      );
    }

    const allAdvisors = await advisorRepository.findAll();
    const match = allAdvisors.find(
      (a) =>
        (advisorId && a.advisor_id === advisorId) ||
        (advisorName && a.advisor_name.toLowerCase() === advisorName.toLowerCase())
    );
    const resolvedAdvisorId = match?.advisor_id || advisorId || 'ADV-SACHIN-01';
    const resolvedAdvisorName = match?.advisor_name || advisorName || 'Sachin Shinde';

    await leadRepository.upsertLead({
      lead_id: lead.leadId,
      customer_id: lead.customerId,
      loan_category: lead.loanType,
      requested_amount: lead.requestedAmount,
      lead_status: lead.stage,
      lead_source: lead.leadSource,
      assigned_advisor_id: resolvedAdvisorId,
      priority: lead.priority
    });

    dashboardCache.invalidateAll();
    const updatedLead = await CrmSheetsService.findHydratedLeadByIdOrPhone(lead.leadId);

    return NextResponse.json({
      success: true,
      leadId: lead.leadId,
      assignedAdvisor: {
        id: resolvedAdvisorId,
        name: resolvedAdvisorName,
        role: match?.role || advisorRole
      },
      lead: updatedLead ? sanitizeLeadPayloadForClient(updatedLead, auth.session) : undefined
    });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const code = error instanceof SheetsCrmError ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof SheetsCrmError ? error.message : error?.message || 'Internal server error';
    return NextResponse.json({ success: false, error: code, message }, { status });
  }
}
