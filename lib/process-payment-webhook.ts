import { NextResponse } from 'next/server';
import { db } from '@/prisma/db';
import {
  formatPaymentReference,
  getCurrentQuotaMonth,
  getWebhookSecret,
  parsePositiveInt,
  SUBSCRIPTION_AMOUNT_INR,
  verifyWebhookSignature,
} from './webhook-signature';

type WebhookOutcome = 'SUCCESS' | 'FAILED';

function parseOutcome(value: unknown): WebhookOutcome | null {
  if (value === 'SUCCESS' || value === 'FAILED') return value;
  return null;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'sqlState' in error &&
    error.sqlState === '23505'
  );
}

async function logWebhookAttemptSafe(entry: {
  eventKey: string | null;
  paymentId: number | null;
  outcome: string;
  signatureValid: boolean;
  processed: boolean;
}) {
  try {
    await db.orm.public.WebhookAttempt.create(entry);
  } catch {
    if (entry.paymentId !== null) {
      try {
        await db.orm.public.WebhookAttempt.create({
          ...entry,
          paymentId: null,
        });
      } catch {
        // Never mask the primary webhook error response due to audit logging failure.
      }
    }
  }
}

export async function processPaymentWebhookRequest(request: Request): Promise<NextResponse> {
  const secret = getWebhookSecret();
  if (!secret) {
    return NextResponse.json(
      { error: 'Server webhook secret is not configured.' },
      { status: 500 },
    );
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: 'Unable to read request body.' }, { status: 400 });
  }

  let parsedBody: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (typeof parsed === 'object' && parsed !== null) {
      parsedBody = parsed as Record<string, unknown>;
    }
  } catch {
    parsedBody = null;
  }

  const eventKey =
    typeof parsedBody?.eventKey === 'string' && parsedBody.eventKey.trim()
      ? parsedBody.eventKey.trim()
      : null;
  const paymentId = parsePositiveInt(parsedBody?.paymentId);
  const outcome = parseOutcome(parsedBody?.outcome);

  const signature = request.headers.get('x-webhook-signature');
  const signatureValid = verifyWebhookSignature(rawBody, signature, secret);

  if (!signatureValid) {
    await logWebhookAttemptSafe({
      eventKey,
      paymentId,
      outcome: outcome ?? 'INVALID_SIGNATURE',
      signatureValid: false,
      processed: false,
    });
    return NextResponse.json(
      {
        error: 'Invalid webhook signature. Payment was stopped and not processed.',
        signatureValid: false,
      },
      { status: 401 },
    );
  }

  if (!parsedBody || !eventKey || paymentId === null || !outcome) {
    await logWebhookAttemptSafe({
      eventKey,
      paymentId,
      outcome: outcome ?? 'INVALID_PAYLOAD',
      signatureValid: true,
      processed: false,
    });
    return NextResponse.json(
      { error: 'Webhook payload requires eventKey, paymentId, and outcome (SUCCESS or FAILED).' },
      { status: 400 },
    );
  }

  const currentMonth = getCurrentQuotaMonth();

  try {
    const result = await db.transaction(async (tx) => {
      const payment = await tx.orm.public.Payment
        .where({ id: paymentId })
        .forUpdate()
        .first();

      if (!payment) {
        await tx.orm.public.WebhookAttempt.create({
          eventKey,
          paymentId: null,
          outcome,
          signatureValid: true,
          processed: false,
        });
        return { kind: 'not_found' as const };
      }

      const existingEvent = await tx.orm.public.PaymentEvent.first({ eventKey });
      if (existingEvent || payment.status !== 'PENDING') {
        await tx.orm.public.WebhookAttempt.create({
          eventKey,
          paymentId: payment.id,
          outcome,
          signatureValid: true,
          processed: false,
        });
        return {
          kind: 'already_processed' as const,
          payment,
        };
      }

      await tx.orm.public.PaymentEvent.create({
        eventKey,
        paymentId: payment.id,
        outcome,
      });

      await tx.orm.public.WebhookAttempt.create({
        eventKey,
        paymentId: payment.id,
        outcome,
        signatureValid: true,
        processed: true,
      });

      const updatedPayment = await tx.orm.public.Payment
        .where({ id: payment.id })
        .updateFirst({
          status: outcome,
          processedAt: new Date(),
        });

      let updatedProvider = null;
      if (outcome === 'SUCCESS') {
        const provider = await tx.orm.public.Provider
          .where({ id: payment.providerId })
          .forUpdate()
          .first();

        if (provider) {
          updatedProvider = await tx.orm.public.Provider
            .where({ id: provider.id })
            .updateFirst({
              used: 0,
              quotaMonth: currentMonth,
            });
        }
      }

      return {
        kind: 'processed' as const,
        outcome,
        payment: updatedPayment ?? { ...payment, status: outcome },
        provider: updatedProvider,
      };
    });

    if (result.kind === 'not_found') {
      return NextResponse.json(
        { error: `Payment ${paymentId} was not found.` },
        { status: 404 },
      );
    }

    if (result.kind === 'already_processed') {
      return NextResponse.json(
        {
          alreadyProcessed: true,
          status: result.payment.status,
          message: 'This payment has already been processed. Quota was not changed.',
          payment: {
            id: result.payment.id,
            reference: formatPaymentReference(result.payment.id),
            providerId: result.payment.providerId,
            amount: SUBSCRIPTION_AMOUNT_INR,
            status: result.payment.status,
          },
        },
        { status: 200 },
      );
    }

    if (result.outcome === 'SUCCESS') {
      return NextResponse.json(
        {
          alreadyProcessed: false,
          outcome: 'SUCCESS',
          message: 'Payment verified and succeeded. Provider quota reset to 10 (used: 0).',
          payment: {
            id: result.payment.id,
            reference: formatPaymentReference(result.payment.id),
            providerId: result.payment.providerId,
            amount: SUBSCRIPTION_AMOUNT_INR,
            status: result.payment.status,
          },
          provider: result.provider,
        },
        { status: 200 },
      );
    }

    return NextResponse.json(
      {
        alreadyProcessed: false,
        outcome: 'FAILED',
        message: 'Payment marked as failed. Provider quota was not changed.',
        payment: {
          id: result.payment.id,
          reference: formatPaymentReference(result.payment.id),
          providerId: result.payment.providerId,
          amount: SUBSCRIPTION_AMOUNT_INR,
          status: result.payment.status,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      await logWebhookAttemptSafe({
        eventKey,
        paymentId,
        outcome,
        signatureValid: true,
        processed: false,
      });
      return NextResponse.json(
        {
          alreadyProcessed: true,
          message: 'This payment has already been processed. Quota was not changed.',
        },
        { status: 200 },
      );
    }

    console.error('Payment webhook failed:', error);
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 });
  }
}
