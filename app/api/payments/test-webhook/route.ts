import { NextResponse } from 'next/server';
import { processPaymentWebhookRequest } from '@/lib/process-payment-webhook';
import {
  getWebhookSecret,
  parsePositiveInt,
  signWebhookPayload,
} from '@/lib/webhook-signature';

export async function POST(request: Request) {
  const secret = getWebhookSecret();
  if (!secret) {
    return NextResponse.json(
      { error: 'Server webhook secret is not configured.' },
      { status: 500 },
    );
  }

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
  const paymentId = parsePositiveInt(record.paymentId);
  const outcome = record.outcome === 'SUCCESS' || record.outcome === 'FAILED' ? record.outcome : null;
  const simulateInvalidSignature = record.invalidSignature === true;

  if (paymentId === null || !outcome) {
    return NextResponse.json(
      { error: 'paymentId and outcome (SUCCESS or FAILED) are required.' },
      { status: 400 },
    );
  }

  // Deterministic event key per payment + outcome so re-sending tests idempotency.
  const eventKey = `payment:${paymentId}:${outcome}`;
  const rawPayload = JSON.stringify({ eventKey, paymentId, outcome });
  const signature = simulateInvalidSignature
    ? 'invalid-signature'
    : signWebhookPayload(rawPayload, secret);

  const webhookRequest = new Request('http://internal/api/webhooks/payment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-webhook-signature': signature,
    },
    body: rawPayload,
  });

  return processPaymentWebhookRequest(webhookRequest);
}
