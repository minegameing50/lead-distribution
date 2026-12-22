import { NextResponse } from 'next/server';
import { db } from '@/prisma/db';
import { applyAssignments, selectProvidersForService } from '@/lib/lead-assignment';
import { getCurrentQuotaMonth, parsePositiveInt } from '@/lib/webhook-signature';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const leadId = parsePositiveInt(id);

  if (leadId === null) {
    return NextResponse.json({ error: 'A valid positive integer lead id is required.' }, { status: 400 });
  }

  const currentMonth = getCurrentQuotaMonth();

  try {
    const result = await db.transaction(async (tx) => {
      const lead = await tx.orm.public.Lead.where({ id: leadId }).forUpdate().first();
      if (!lead) {
        return { kind: 'not_found' as const };
      }

      if (lead.status !== 'PENDING') {
        return { kind: 'already_assigned' as const, lead };
      }

      const selection = await selectProvidersForService(tx, lead.serviceId, currentMonth);

      if (selection.kind === 'pending') {
        const updatedLead = await tx.orm.public.Lead.where({ id: lead.id }).updateFirst({
          status: 'PENDING',
          pendingReason: selection.pendingReason,
        });
        return {
          kind: 'still_pending' as const,
          lead: updatedLead ?? { ...lead, pendingReason: selection.pendingReason },
          pendingReason: selection.pendingReason,
        };
      }

      const assignments = await applyAssignments(
        tx,
        lead.id,
        lead.serviceId,
        selection.selectedProviders,
        selection.nextCursor,
        currentMonth,
      );

      const updatedLead = await tx.orm.public.Lead.where({ id: lead.id }).updateFirst({
        status: 'ASSIGNED',
        pendingReason: null,
      });

      return {
        kind: 'assigned' as const,
        lead: updatedLead ?? { ...lead, status: 'ASSIGNED', pendingReason: null },
        assignments,
        providerNames: selection.selectedProviders.map((p) => p.name),
        providerIds: selection.selectedProviders.map((p) => p.id),
        nextCursor: selection.nextCursor,
      };
    });

    if (result.kind === 'not_found') {
      return NextResponse.json({ error: `Lead ${leadId} was not found.` }, { status: 404 });
    }

    if (result.kind === 'already_assigned') {
      return NextResponse.json(
        { error: 'This lead is already assigned.', lead: result.lead },
        { status: 409 },
      );
    }

    if (result.kind === 'still_pending') {
      return NextResponse.json({
        assigned: false,
        lead: result.lead,
        pendingReason: result.pendingReason,
        message: `Still pending: ${result.pendingReason}`,
      });
    }

    return NextResponse.json({
      assigned: true,
      lead: result.lead,
      assignments: result.assignments,
      providerIds: result.providerIds,
      providerNames: result.providerNames,
      nextCursor: result.nextCursor,
      message: `Lead assigned to ${result.providerNames.join(', ')}.`,
    });
  } catch (error) {
    console.error(`POST /api/leads/${leadId}/retry failed:`, error);
    return NextResponse.json({ error: 'Unable to retry assignment.' }, { status: 500 });
  }
}
