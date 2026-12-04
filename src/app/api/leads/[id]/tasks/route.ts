import { NextResponse } from 'next/server';
import { FollowUpTaskEngine, STANDARD_FOLLOWUP_SEQUENCE } from '@/lib/followup-task-engine';
import {
  requireAuth,
  canAccessLead,
  sanitizeLeadPayloadForClient
} from '@/lib/auth';
import { dashboardCache } from '@/lib/dashboard-cache';
import {
  CrmSheetsService,
  followupRepository,
  SheetsCrmError
} from '@/lib/google-sheets';

export async function GET(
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

    const evaluatedTasks = FollowUpTaskEngine.evaluateTaskStatuses(lead.followUpTasks || []);
    return NextResponse.json({ success: true, tasks: evaluatedTasks });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const code = error instanceof SheetsCrmError ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof SheetsCrmError ? error.message : error?.message || 'Internal server error';
    return NextResponse.json({ success: false, error: code, message }, { status });
  }
}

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

    if (lead.isOptedOut || lead.consentStatus === 'DENIED' || lead.consentStatus === 'WITHDRAWN') {
      return NextResponse.json(
        {
          success: false,
          error: 'OPTED_OUT_FOLLOWUP_BLOCKED',
          message: 'DPDP safeguard: Cannot schedule follow-up tasks for an opted-out or consent-withdrawn customer.'
        },
        { status: 403 }
      );
    }

    const body = await req.json();

    if (body.action === 'INITIALIZE_STANDARD_SEQUENCE') {
      const existing = await followupRepository.findByLeadId(lead.leadId);
      const baseTimeMs = Date.now();
      let createdCount = 0;
      let skippedCount = 0;

      for (const seq of STANDARD_FOLLOWUP_SEQUENCE) {
        const deterministicId = `FUP-${lead.leadId}-${seq.code}`;
        const alreadyExists = existing.some(
          (row) =>
            row.followup_id === deterministicId ||
            String(row.followup_type || '').toUpperCase().startsWith(`${seq.code}:`) ||
            (seq.code === 'D0' && row.followup_id === `FUP-${lead.leadId}-D0`)
        );

        if (alreadyExists) {
          skippedCount++;
          continue;
        }

        const dueDateIso = new Date(baseTimeMs + seq.offsetDays * 86400000).toISOString();
        await followupRepository.createOrUpdateFollowup({
          followup_id: deterministicId,
          lead_id: lead.leadId,
          customer_id: lead.customerId,
          advisor_id: lead.assignedAdvisor?.id || 'ADV-SACHIN-01',
          followup_date: dueDateIso,
          followup_type: `${seq.code}: ${seq.title}`,
          followup_status: 'PENDING',
          short_notes: `[${seq.code} | ${seq.priority}] ${seq.title}`
        });
        createdCount++;
      }

      dashboardCache.invalidateAll();
      const updatedLead = await CrmSheetsService.findHydratedLeadByIdOrPhone(lead.leadId);
      const tasks = FollowUpTaskEngine.evaluateTaskStatuses(updatedLead?.followUpTasks || []);

      return NextResponse.json({
        success: true,
        alreadyInitialized: createdCount === 0,
        createdCount,
        skippedCount,
        message:
          createdCount === 0
            ? `D0–D30 Follow-up Sequence already initialized (${skippedCount} existing milestones preserved).`
            : `Initialized ${createdCount} D0–D30 milestones (${skippedCount} existing preserved).`,
        tasks,
        lead: updatedLead ? sanitizeLeadPayloadForClient(updatedLead, auth.session) : undefined
      });
    }

    const title = String(body.title || '').trim();
    const dueDateRaw = String(body.dueDate || '').trim();
    if (!title || !dueDateRaw) {
      return NextResponse.json(
        { success: false, error: 'VALIDATION_ERROR', message: 'Task title and due date are required.' },
        { status: 400 }
      );
    }

    const parsedDue = new Date(dueDateRaw);
    if (isNaN(parsedDue.getTime())) {
      return NextResponse.json(
        { success: false, error: 'INVALID_DUE_DATE', message: 'Due date must be a valid date.' },
        { status: 400 }
      );
    }

    const dueDateDay = parsedDue.toISOString().slice(0, 10);
    const existingTasks = await followupRepository.findByLeadId(lead.leadId);
    const duplicate = existingTasks.find(
      (t) =>
        t.followup_status === 'PENDING' &&
        t.followup_type.trim().toLowerCase() === title.toLowerCase() &&
        String(t.followup_date).slice(0, 10) === dueDateDay
    );
    if (duplicate) {
      return NextResponse.json(
        {
          success: false,
          error: 'DUPLICATE_FOLLOWUP_TASK',
          message: `An identical pending follow-up ("${title}") already exists for ${dueDateDay}.`
        },
        { status: 409 }
      );
    }

    const priority = String(body.priority || 'MEDIUM').toUpperCase();
    const notesText = String(body.notes || '').trim();
    const shortNotes = `[${priority}] ${notesText || title}`;

    const { record } = await followupRepository.createOrUpdateFollowup({
      followup_id: `FUP-${lead.leadId}-${Date.now().toString().slice(-6)}`,
      lead_id: lead.leadId,
      customer_id: lead.customerId,
      advisor_id: lead.assignedAdvisor?.id || 'ADV-SACHIN-01',
      followup_date: parsedDue.toISOString(),
      followup_type: title,
      followup_status: 'PENDING',
      short_notes: shortNotes
    });

    dashboardCache.invalidateAll();
    const updatedLead = await CrmSheetsService.findHydratedLeadByIdOrPhone(lead.leadId);
    const evaluatedTasks = FollowUpTaskEngine.evaluateTaskStatuses(updatedLead?.followUpTasks || []);

    return NextResponse.json({
      success: true,
      task: {
        taskId: record.followup_id,
        title: record.followup_type,
        dueDate: record.followup_date,
        priority,
        status: record.followup_status,
        assignedTo: record.advisor_id,
        notes: record.short_notes
      },
      tasks: evaluatedTasks,
      totalTasks: evaluatedTasks.length,
      lead: updatedLead ? sanitizeLeadPayloadForClient(updatedLead, auth.session) : undefined
    });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const code = error instanceof SheetsCrmError ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof SheetsCrmError ? error.message : error?.message || 'Internal server error';
    return NextResponse.json({ success: false, error: code, message }, { status });
  }
}

export async function PATCH(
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
    const taskId = String(body.taskId || '').trim();
    if (!taskId) {
      return NextResponse.json({ success: false, error: 'taskId is required' }, { status: 400 });
    }

    const existingTask = await followupRepository.findById(taskId);
    if (!existingTask || existingTask.lead_id !== lead.leadId) {
      return NextResponse.json({ success: false, error: 'Task not found for this lead' }, { status: 404 });
    }

    const nextStatusUpper = String(body.status || 'COMPLETED').toUpperCase();
    const validStatus: 'PENDING' | 'COMPLETED' | 'OVERDUE' | 'CANCELLED' =
      nextStatusUpper === 'COMPLETED' ||
      nextStatusUpper === 'CANCELLED' ||
      nextStatusUpper === 'OVERDUE'
        ? nextStatusUpper
        : 'PENDING';

    const { record } = await followupRepository.createOrUpdateFollowup({
      followup_id: existingTask.followup_id,
      lead_id: existingTask.lead_id,
      customer_id: existingTask.customer_id,
      advisor_id: existingTask.advisor_id,
      followup_date: body.dueDate || existingTask.followup_date,
      followup_type: existingTask.followup_type,
      followup_status: validStatus,
      short_notes:
        body.notes !== undefined
          ? String(body.notes)
          : validStatus === 'COMPLETED'
            ? `${existingTask.short_notes} [Done by ${auth.session.name}]`
            : existingTask.short_notes
    });

    dashboardCache.invalidateAll();
    const updatedLead = await CrmSheetsService.findHydratedLeadByIdOrPhone(lead.leadId);
    const evaluatedTasks = FollowUpTaskEngine.evaluateTaskStatuses(updatedLead?.followUpTasks || []);

    return NextResponse.json({
      success: true,
      task: {
        taskId: record.followup_id,
        title: record.followup_type,
        dueDate: record.followup_date,
        status: record.followup_status,
        assignedTo: record.advisor_id,
        notes: record.short_notes
      },
      tasks: evaluatedTasks,
      lead: updatedLead ? sanitizeLeadPayloadForClient(updatedLead, auth.session) : undefined
    });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const code = error instanceof SheetsCrmError ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof SheetsCrmError ? error.message : error?.message || 'Internal server error';
    return NextResponse.json({ success: false, error: code, message }, { status });
  }
}
