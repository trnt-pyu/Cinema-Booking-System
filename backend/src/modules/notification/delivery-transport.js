import { singleEmail } from './delivery-templates.js';
const hasControl = value => /[\u0000-\u001f\u007f-\u009f]/u.test(value);
// Factory is injected; actual Nodemailer is supplied by the composition root/runtime smoke.
// No service is mounted until the reviewed D-12 integration is available.
export function readDeliveryConfig(env = process.env) {
  const invalid = name => { throw new Error(`Invalid notification configuration: ${name}`); };
  const host = env.SMTP_HOST;
  if (typeof host !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/u.test(host)) invalid('SMTP_HOST');
  const port = env.SMTP_PORT === undefined ? 587 : Number(env.SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || (env.SMTP_PORT !== undefined && !/^\d+$/u.test(env.SMTP_PORT))) invalid('SMTP_PORT');
  if (env.SMTP_SECURE !== undefined && !['true','false'].includes(env.SMTP_SECURE)) invalid('SMTP_SECURE');
  const secure = env.SMTP_SECURE === 'true';
  const production = env.NODE_ENV === 'production';
  let from;
  try { from = singleEmail(env.SMTP_FROM); } catch { invalid('SMTP_FROM'); }
  const user = env.SMTP_USER, pass = env.SMTP_PASS;
  if ((user != null && typeof user !== 'string') || (pass != null && typeof pass !== 'string')
    || Boolean(user) !== Boolean(pass) || (user && (hasControl(user) || hasControl(pass)))) invalid('SMTP_USER/SMTP_PASS');
  return { from, options: { host, port, secure, requireTLS: production && !secure, tls: { rejectUnauthorized: true }, ...(user ? { auth: { user, pass } } : {}), connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000, disableFileAccess: true, disableUrlAccess: true, logger: false, debug: false } };
}
export class NotificationDeliveryError extends Error {
  constructor() { super('Notification delivery not confirmed'); this.name = 'NotificationDeliveryError'; this.code = 'NOTIFICATION_DELIVERY_UNCONFIRMED'; }
}
export function createDeliveryTransport(env, createTransport) {
  const { from, options } = readDeliveryConfig(env);
  if (typeof createTransport !== 'function') throw new Error('Notification transport factory required');
  let transport;
  try { transport = createTransport(options); } catch { throw new NotificationDeliveryError(); }
  return Object.freeze({
    async verify() { try { await transport.verify(); } catch { throw new NotificationDeliveryError(); } },
    async send(message) {
      const to = singleEmail(message?.to);
      if (typeof message.subject !== 'string' || !message.subject.trim() || message.subject.length > 256 || hasControl(message.subject)) throw new Error('Invalid notification subject');
      // Only an internally rendered message is expected; never forward arbitrary transport options.
      try {
        const info = await transport.sendMail({ from, to, envelope: { from, to: [to] }, subject: message.subject, text: message.text, html: message.html, attachments: message.attachments, disableFileAccess: true, disableUrlAccess: true });
        if (!Array.isArray(info?.accepted) || info.accepted.length !== 1 || typeof info.accepted[0] !== 'string' || info.accepted[0].toLowerCase() !== to.toLowerCase() || (info.rejected?.length ?? 0) !== 0) throw new NotificationDeliveryError();
        return Object.freeze({ accepted: true }); // SMTP acceptance, not delivery to inbox.
      } catch { throw new NotificationDeliveryError(); }
    },
    close() { try { transport.close?.(); } catch { throw new NotificationDeliveryError(); } },
  });
}
