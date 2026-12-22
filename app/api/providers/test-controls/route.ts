import { NextResponse } from 'next/server';
import { db } from '@/prisma/db';
import { getCurrentQuotaMonth, parsePositiveInt } from '@/lib/webhook-signature';

type TestControlAction = 'set_inactive' | 'set_active' | 'fill_quota' | 'reset_quota';

function parseAction(value: unknown): TestControlAction | null {
  if (
    value === 'set_inactive' ||
    value === 'set_active' ||
    value === 'fill_quota' ||
    value === 'reset_quota'
  ) {
    return value;
  }
  return null;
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
  const providerId = parsePositiveInt(record.providerId);
  const action = parseAction(record.action);

  if (providerId === null || !action) {
    return NextResponse.json(
      { error: 'providerId and a valid action (set_inactive, set_active, fill_quota, reset_quota) are required.' },
      { status: 400 },
    );
  }

  try {
    const provider = await db.orm.public.Provider.first({ id: providerId });
    if (!provider) {
      return NextResponse.json({ error: `Provider ${providerId} was not found.` }, { status: 404 });
    }

    const currentMonth = getCurrentQuotaMonth();
    let updated;
    let message: string;

    if (action === 'set_inactive') {
      updated = await db.orm.public.Provider.where({ id: providerId }).updateFirst({
        active: false,
      });
      message = `${provider.name} marked as inactive.`;
    } else if (action === 'set_active') {
      updated = await db.orm.public.Provider.where({ id: providerId }).updateFirst({
        active: true,
      });
      message = `${provider.name} marked as active.`;
    } else if (action === 'fill_quota') {
      updated = await db.orm.public.Provider.where({ id: providerId }).updateFirst({
        used: provider.monthlyQuota,
        quotaMonth: currentMonth,
      });
      message = `${provider.name} quota filled (${provider.monthlyQuota}/${provider.monthlyQuota}).`;
    } else {
      updated = await db.orm.public.Provider.where({ id: providerId }).updateFirst({
        used: 0,
        quotaMonth: currentMonth,
      });
      message = `${provider.name} quota reset (0/${provider.monthlyQuota}).`;
    }

    return NextResponse.json({
      provider: updated,
      message,
    });
  } catch (error) {
    console.error('POST /api/providers/test-controls failed:', error);
    return NextResponse.json({ error: 'Unable to update provider state.' }, { status: 500 });
  }
}
