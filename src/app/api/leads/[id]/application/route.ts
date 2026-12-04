import { NextResponse } from 'next/server';
import {
  requireAuth,
  requireRole,
  canAccessLead
} from '@/lib/auth';
import {
  CrmSheetsService,
  leadRepository,
  applicationRepository,
  SheetsCrmError
} from '@/lib/google-sheets';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    await CrmSheetsService.assertHealthy();
    const resolvedParams = await params;
    const lead = await CrmSheetsService.findHydratedLeadByIdOrPhone(resolvedParams.id);
    if (!lead) {
      return NextResponse.json({ success: false, error: 'Lead not found' }, { status: 404 });
    }

    if (!canAccessLead(auth.session, lead)) {
      return NextResponse.json(
        { success: false, error: 'FORBIDDEN', message: 'You are not assigned to this lead.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { action } = body;

    if (action === 'SUBMIT_APPLICATION') {
      const { lenderName, productName, applicationNumber, appliedAmount } = body;
      if (!lenderName) {
        return NextResponse.json({ success: false, error: 'lenderName is required' }, { status: 400 });
      }
      if (['SANCTIONED', 'DISBURSEMENT_PENDING', 'DISBURSED'].includes(lead.stage || '')) {
        return NextResponse.json(
          { success: false, error: `Cannot submit new application when lead is already in stage ${lead.stage}.` },
          { status: 400 }
        );
      }

      const appId = applicationNumber || `APP-${lead.leadId}`;
      const { record: appRow } = await applicationRepository.upsertApplication({
        application_id: appId,
        lead_id: lead.leadId,
        customer_id: lead.customerId,
        loan_category: productName || lead.loanType,
        requested_amount: appliedAmount ?? lead.requiredLoanAmount ?? '0',
        application_status: 'SUBMITTED',
        lender_status: `${lenderName}: SUBMITTED`,
        assigned_advisor_id: lead.assignedAdvisor.id
      });

      await leadRepository.upsertLead({
        lead_id: lead.leadId,
        customer_id: lead.customerId,
        loan_category: productName || lead.loanType,
        requested_amount: appRow.requested_amount,
        lead_status: 'APPLICATION_SUBMITTED',
        lead_source: lead.leadSource,
        assigned_advisor_id: lead.assignedAdvisor.id,
        priority: lead.priority
      });

      return NextResponse.json({
        success: true,
        leadId: lead.leadId,
        stage: 'APPLICATION_SUBMITTED',
        application: {
          applicationId: appRow.application_id,
          applicationNumber: appRow.application_id,
          lenderName,
          appliedAmount: Number(appRow.requested_amount) || 0,
          status: appRow.application_status,
          lenderStatus: appRow.lender_status
        }
      });
    } else if (action === 'RECORD_SANCTION') {
      const adminCheck = await requireRole(req, ['ADMIN']);
      if (!adminCheck.ok) return adminCheck.response;

      const sanctionRef = String(body.sanctionLetterRef || body.sanctionReference || '').trim();
      if (!sanctionRef) {
        return NextResponse.json(
          { success: false, error: 'MISSING_SANCTION_REFERENCE', message: 'sanctionReference or sanctionLetterRef is mandatory to record a loan sanction.' },
          { status: 400 }
        );
      }

      const numericSanction = Number(body.sanctionedAmount);
      if (!Number.isFinite(numericSanction) || numericSanction <= 0) {
        return NextResponse.json({ success: false, error: 'sanctionedAmount must be greater than 0' }, { status: 400 });
      }

      const { record: appRow } = await applicationRepository.upsertApplication({
        application_id: lead.application?.applicationId || `APP-${lead.leadId}`,
        lead_id: lead.leadId,
        customer_id: lead.customerId,
        loan_category: lead.loanType,
        requested_amount: numericSanction,
        application_status: 'SANCTIONED',
        lender_status: `${lead.application?.lenderName || 'Partner Lender'}: SANCTIONED (Ref: ${sanctionRef})`,
        assigned_advisor_id: lead.assignedAdvisor.id
      });

      await leadRepository.upsertLead({
        lead_id: lead.leadId,
        customer_id: lead.customerId,
        loan_category: lead.loanType,
        requested_amount: numericSanction,
        lead_status: 'SANCTIONED',
        lead_source: lead.leadSource,
        assigned_advisor_id: lead.assignedAdvisor.id,
        priority: lead.priority
      });

      return NextResponse.json({
        success: true,
        leadId: lead.leadId,
        stage: 'SANCTIONED',
        application: appRow
      });
    } else if (action === 'RECORD_DISBURSEMENT') {
      const adminCheck = await requireRole(req, ['ADMIN']);
      if (!adminCheck.ok) return adminCheck.response;

      // Extract and normalize accepted UTR aliases (Option A: utrNumber canonical)
      const aliasCandidates = [
        { key: 'utrNumber', val: typeof body.utrNumber === 'string' || typeof body.utrNumber === 'number' ? String(body.utrNumber).trim() : '' },
        { key: 'utrReference', val: typeof body.utrReference === 'string' || typeof body.utrReference === 'number' ? String(body.utrReference).trim() : '' },
        { key: 'disbursementUtr', val: typeof body.disbursementUtr === 'string' || typeof body.disbursementUtr === 'number' ? String(body.disbursementUtr).trim() : '' },
        { key: 'disbursementReference', val: typeof body.disbursementReference === 'string' || typeof body.disbursementReference === 'number' ? String(body.disbursementReference).trim() : '' }
      ].filter(item => item.val.length > 0);

      // Reject conflicting values if multiple distinct non-empty aliases are supplied
      const distinctUtrValues = Array.from(new Set(aliasCandidates.map(item => item.val)));
      if (distinctUtrValues.length > 1) {
        return NextResponse.json(
          {
            success: false,
            error: 'CONFLICTING_UTR_ALIASES',
            message: `Conflicting disbursement UTR alias values provided: ${aliasCandidates.map(i => `${i.key}="${i.val}"`).join(', ')}.`
          },
          { status: 400 }
        );
      }

      const canonicalUtr = distinctUtrValues[0] || '';
      if (!canonicalUtr) {
        return NextResponse.json(
          {
            success: false,
            error: 'MISSING_DISBURSEMENT_UTR',
            message: 'Bank UTR (utrNumber, utrReference, disbursementUtr, or disbursementReference) is mandatory to record loan disbursement.'
          },
          { status: 400 }
        );
      }

      // Overwrite protection: do not silently overwrite an existing permanent UTR
      const targetAppId = lead.application?.applicationId || `APP-${lead.leadId}`;
      const existingApp = await applicationRepository.findById(targetAppId);
      if (existingApp && existingApp.application_status === 'DISBURSED') {
        const utrMatch = existingApp.lender_status.match(/UTR:\s*([^)]+)/i);
        const existingUtr = utrMatch ? utrMatch[1].trim() : '';
        if (existingUtr && existingUtr !== canonicalUtr) {
          return NextResponse.json(
            {
              success: false,
              error: 'UTR_ALREADY_RECORDED',
              message: `Disbursement UTR is already permanently recorded as "${existingUtr}". Silent overwrite is prohibited.`
            },
            { status: 409 }
          );
        }
      }

      const numericDisbursed = Number(body.disbursedAmount);
      if (!Number.isFinite(numericDisbursed) || numericDisbursed <= 0) {
        return NextResponse.json({ success: false, error: 'disbursedAmount must be greater than 0' }, { status: 400 });
      }

      const { record: appRow } = await applicationRepository.upsertApplication({
        application_id: targetAppId,
        lead_id: lead.leadId,
        customer_id: lead.customerId,
        loan_category: lead.loanType,
        requested_amount: numericDisbursed,
        application_status: 'DISBURSED',
        lender_status: `${lead.application?.lenderName || 'Partner Lender'}: DISBURSED (UTR: ${canonicalUtr})`,
        assigned_advisor_id: lead.assignedAdvisor.id
      });

      await leadRepository.upsertLead({
        lead_id: lead.leadId,
        customer_id: lead.customerId,
        loan_category: lead.loanType,
        requested_amount: numericDisbursed,
        lead_status: 'DISBURSED',
        lead_source: lead.leadSource,
        assigned_advisor_id: lead.assignedAdvisor.id,
        priority: lead.priority
      });

      return NextResponse.json({
        success: true,
        leadId: lead.leadId,
        stage: 'DISBURSED',
        utrNumber: canonicalUtr,
        application: appRow
      });
    }

    return NextResponse.json({ success: false, error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const code = error instanceof SheetsCrmError ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof SheetsCrmError ? error.message : 'Internal server error';
    return NextResponse.json({ success: false, error: code, message }, { status });
  }
}
