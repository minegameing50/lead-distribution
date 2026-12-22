import { NextResponse } from 'next/server';
import { db } from '@/prisma/db';
import {
  formatPaymentReference,
  parsePositiveInt,
  SUBSCRIPTION_AMOUNT_INR,
} from '@/lib/webhook-signature';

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

  const providerId = parsePositiveInt((body as Record<string, unknown>).providerId);
  if (providerId === null) {
    return NextResponse.json({ error: 'A valid positive integer providerId is required.' }, { status: 400 });
  }

  try {
    const provider = await db.orm.public.Provider.first({ id: providerId });
    if (!provider) {
      return NextResponse.json({ error: `Provider ${providerId} was not found.` }, { status: 404 });
    }

    const payment = await db.orm.public.Payment.create({
      providerId: provider.id,
      status: 'PENDING',
    });

    return NextResponse.json(
      {
        payment: {
          id: payment.id,
          reference: formatPaymentReference(payment.id),
          providerId: payment.providerId,
          providerName: provider.name,
          amount: SUBSCRIPTION_AMOUNT_INR,
          currency: 'INR',
          status: payment.status,
          createdAt:
            payment.createdAt instanceof Date
              ? payment.createdAt.toISOString()
              : String(payment.createdAt),
          processedAt: null,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('POST /api/payments failed:', error);
    return NextResponse.json({ error: 'Unable to create payment.' }, { status: 500 });
  }
}
