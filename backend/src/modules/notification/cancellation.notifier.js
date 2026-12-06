import { createTicketMailer } from './ticket.mailer.js';

export function createCancellationNotifier({
  baseUrl = process.env.NOTIFICATION_SERVICE_URL,
  internalApiKey = process.env.INTERNAL_API_KEY,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
  mailer = createTicketMailer(),
} = {}) {
  if (baseUrl) {
    return {
      configured: true,
      async sendCancellation(payload) {
        if (!internalApiKey) {
          throw new Error('Notification Service authentication is not configured');
        }
        const response = await fetchImpl(
          `${baseUrl.replace(/\/$/, '')}/internal/v1/notifications/send-cancellation`,
          {
            method: 'POST',
            signal: globalThis.AbortSignal.timeout(timeoutMs),
            headers: {
              'Content-Type': 'application/json',
              'X-Internal-Api-Key': internalApiKey,
              'Idempotency-Key': payload.idempotencyKey,
            },
            body: JSON.stringify({
              email: payload.email,
              referenceCode: payload.referenceCode,
              movieTitle: payload.movieTitle,
              refundAmountVnd: payload.refundAmountVnd,
              cancelledAt: payload.cancelledAt,
            }),
          },
        );
        if (!response.ok) {
          throw new Error(`Notification Service returned ${response.status}`);
        }
      },
    };
  }
  return mailer;
}
