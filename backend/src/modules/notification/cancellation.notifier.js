import { randomUUID } from 'node:crypto';
import { loadNotificationSender } from '../../security/service-token.js';
import { createNotificationClient } from './notification-client.js';
import { createTicketMailer } from './ticket.mailer.js';

export function createCancellationNotifier({
  baseUrl = process.env.D11_NOTIFICATION_URL,
  apiKey = process.env.D11_INTERNAL_API_KEY,
  hmacSecret = process.env.D11_INTERNAL_HMAC_SECRET,
  identity,
  fetchImpl = globalThis.fetch,
  mailer = createTicketMailer(),
} = {}) {
  if (baseUrl) {
    let sender = identity;
    if (!sender) {
      try {
        sender = loadNotificationSender();
      } catch {
        return { configured: false };
      }
    }
    try {
      const client = createNotificationClient({
        baseUrl,
        apiKey,
        hmacSecret,
        identity: sender,
        fetchImpl,
      });
      return {
        configured: true,
        sendCancellation: (payload, intentId) => client.sendCancellation(payload, {
          eventId: intentId,
          requestId: randomUUID(),
        }),
      };
    } catch {
      return { configured: false };
    }
  }
  if (mailer.configured && typeof mailer.sendCancellation === 'function') return mailer;
  return { configured: false };
}
