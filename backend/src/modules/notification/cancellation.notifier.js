import { createTicketMailer } from './ticket.mailer.js';

export function createCancellationNotifier({
  baseUrl = process.env.NOTIFICATION_SERVICE_URL,
  mailer = createTicketMailer(),
} = {}) {
  if (baseUrl) {
    return { configured: false, reason: 'D11_INTEGRATION_PENDING' };
  }
  return mailer;
}
