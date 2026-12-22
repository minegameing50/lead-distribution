import crypto from 'node:crypto';

export const SUBSCRIPTION_AMOUNT_INR = 999;

export function getWebhookSecret(): string | null {
  const secret = process.env['WEBHOOK_SECRET']?.trim();
  return secret ? secret : null;
}

export function formatPaymentReference(paymentId: number): string {
  return `PAY-${String(paymentId).padStart(4, '0')}`;
}

export function signWebhookPayload(rawBody: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): boolean {
  if (!signatureHeader) return false;

  const provided = signatureHeader.trim().replace(/^sha256=/i, '');
  if (!provided) return false;

  const expected = signWebhookPayload(rawBody, secret);

  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function getCurrentQuotaMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export function parsePositiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}
