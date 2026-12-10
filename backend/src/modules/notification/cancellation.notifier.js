import { createTicketMailer } from './ticket.mailer.js';

export function createCancellationNotifier({
  businessNotifications,
  requestId,
  env = process.env,
  mailerFactory = createTicketMailer,
} = {}) {
  if (env.NOTIFICATION_SERVICE_URL) {
    throw new Error('NOTIFICATION_SERVICE_URL is unsupported; configure D11_NOTIFICATION_URL');
  }
  if (businessNotifications) {
    const adapter = businessNotifications.cancellationNotifier({ requestId });
    return {
      configured: true,
      transport: 'rest',
      sendCancellation: (payload, intentId) => adapter.sendCancellation({ ...payload, intentId }),
    };
  }

  if (['D11_NOTIFICATION_URL', 'D11_INTERNAL_API_KEY', 'D11_INTERNAL_HMAC_SECRET'].some((name) => env[name])) {
    throw new Error('Incomplete Core Notification configuration');
  }
  const mailer = mailerFactory(env);
  if (!mailer.configured || typeof mailer.sendCancellation !== 'function') {
    return { configured: false };
  }
  return { configured: true, transport: 'smtp', sendCancellation: (payload) => mailer.sendCancellation(payload) };
}
