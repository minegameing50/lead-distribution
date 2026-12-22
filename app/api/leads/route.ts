import { NextResponse } from 'next/server';
import { db } from '@/prisma/db';
import {
  applyAssignments,
  selectProvidersForService,
  SERVICE_RULES,
} from '@/lib/lead-assignment';
import { getCurrentQuotaMonth, parsePositiveInt } from '@/lib/webhook-signature';

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'sqlState' in error &&
    error.sqlState === '23505'
  );
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (typeof body !== 'object' || body === null) {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const mobile = typeof record.mobile === 'string' ? record.mobile.trim() : '';
  const serviceId = parsePositiveInt(record.serviceId);
  const city = typeof record.city === 'string' ? record.city.trim() : '';
  const description = typeof record.description === 'string' ? record.description.trim() : '';

  if (!name) {
    return NextResponse.json({ error: 'Customer name is required.' }, { status: 400 });
  }
  if (!mobile) {
    return NextResponse.json({ error: 'Mobile number is required.' }, { status: 400 });
  }
  if (serviceId === null) {
    return NextResponse.json(
      { error: 'A valid positive integer serviceId is required.' },
      { status: 400 },
    );
  }

  if (!SERVICE_RULES[serviceId]) {
    return NextResponse.json(
      { error: `No distribution rule configured for serviceId ${serviceId}.` },
      { status: 400 },
    );
  }

  const currentMonth = getCurrentQuotaMonth();

  try {
    const result = await db.transaction(async (tx) => {
      const existingLead = await tx.orm.public.Lead.first({ mobile, serviceId });
      if (existingLead) {
        return { kind: 'duplicate' as const };
      }

      const service = await tx.orm.public.Service.first({ id: serviceId });
      if (!service) {
        return { kind: 'service_not_found' as const };
      }

      const selection = await selectProvidersForService(tx, serviceId, currentMonth);

      if (selection.kind === 'pending') {
        const lead = await tx.orm.public.Lead.create({
          name,
          mobile,
          city,
          description,
          serviceId,
          status: 'PENDING',
          pendingReason: selection.pendingReason,
        });
        return { kind: 'pending' as const, lead };
      }

      const lead = await tx.orm.public.Lead.create({
        name,
        mobile,
        city,
        description,
        serviceId,
        status: 'ASSIGNED',
        pendingReason: null,
      });

      const assignments = await applyAssignments(
        tx,
        lead.id,
        serviceId,
        selection.selectedProviders,
        selection.nextCursor,
        currentMonth,
      );

      return {
        kind: 'assigned' as const,
        lead,
        assignments,
        providerIds: selection.selectedProviders.map((p) => p.id),
        nextCursor: selection.nextCursor,
      };
    });

    if (result.kind === 'duplicate') {
      return NextResponse.json(
        { error: 'A lead with this mobile number already exists for this service.' },
        { status: 409 },
      );
    }

    if (result.kind === 'service_not_found') {
      return NextResponse.json(
        { error: `Service ${serviceId} was not found.` },
        { status: 404 },
      );
    }

    if (result.kind === 'pending') {
      return NextResponse.json(
        {
          lead: result.lead,
          assignments: [],
          providerIds: [],
        },
        { status: 201 },
      );
    }

    return NextResponse.json(
      {
        lead: result.lead,
        assignments: result.assignments,
        providerIds: result.providerIds,
        nextCursor: result.nextCursor,
      },
      { status: 201 },
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: 'A lead with this mobile number already exists for this service.' },
        { status: 409 },
      );
    }
    console.error('POST /api/leads failed:', error);
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 });
  }
}
