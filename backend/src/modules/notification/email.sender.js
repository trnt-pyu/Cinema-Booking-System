import nodemailer from 'nodemailer';

// shortcut: synchronous SMTP send during registration, no retry/queue.
// Upgrade to a notification worker when email volume or SMTP latency matters.
export function createVerificationCodeSender(env = process.env, createTransport = nodemailer.createTransport) {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null;
  const transport = createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    auth: env.SMTP_USER && env.SMTP_PASS
      ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
      : undefined,
  });

  return async ({ email, code }) => {
    await transport.sendMail({
      from: env.SMTP_FROM,
      to: email,
      subject: 'Mã xác minh email – Cinema Booking',
      text: `Mã xác minh của bạn: ${code}\nMã có hiệu lực trong 15 phút. Không chia sẻ mã này.`,
    });
  };
}
