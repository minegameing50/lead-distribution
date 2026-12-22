import { processPaymentWebhookRequest } from '@/lib/process-payment-webhook';

export async function POST(request: Request) {
  return processPaymentWebhookRequest(request);
}
