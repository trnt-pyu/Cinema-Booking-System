import nodemailer from 'nodemailer';

// shortcut: synchronous SMTP send during registration, no retry/queue.
// Upgrade to a notification worker when email volume or SMTP latency matters.
function createMailer(env, createTransport) {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null;
  const transport = createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    auth: env.SMTP_USER && env.SMTP_PASS
      ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
      : undefined,
  });

  return (message) => transport.sendMail({ from: env.SMTP_FROM, ...message });
}

export function createVerificationCodeSender(env = process.env, createTransport = nodemailer.createTransport) {
  const send = createMailer(env, createTransport);
  if (!send) return null;
  return async ({ email, code }) => {
    await send({
      to: email,
      subject: 'Mã xác minh email – Cinema Booking',
      text: `Mã xác minh của bạn: ${code}\nMã có hiệu lực trong 15 phút. Không chia sẻ mã này.`,
    });
  };
}

// The token goes in the URL fragment so it never reaches server logs or a Referer header.
function resetLink(env, token) {
  try {
    const origin = new URL(env.FRONTEND_ORIGIN ?? '');
    if (!['http:', 'https:'].includes(origin.protocol)) return null;
    return `${origin.origin}/reset-password#token=${token}`;
  } catch {
    return null;
  }
}

export function createPasswordResetSender(env = process.env, createTransport = nodemailer.createTransport) {
  const send = createMailer(env, createTransport);
  if (!send) return null;
  return async ({ email, token }) => {
    const link = resetLink(env, token);
    await send({
      to: email,
      subject: 'Đặt lại mật khẩu – Cinema Booking',
      text: `${link
        ? `Mở liên kết sau để đặt mật khẩu mới:\n${link}`
        : `Mã đặt lại mật khẩu của bạn:\n${token}`}\nLiên kết có hiệu lực trong 30 phút và chỉ dùng được một lần. Nếu bạn không yêu cầu, hãy bỏ qua email này; mật khẩu của bạn không thay đổi.`,
    });
  };
}

// Sent instead of a new account when someone registers an email that is already verified.
export function createAccountExistsNoticeSender(env = process.env, createTransport = nodemailer.createTransport) {
  const send = createMailer(env, createTransport);
  if (!send) return null;
  return async ({ email }) => {
    await send({
      to: email,
      subject: 'Email này đã có tài khoản – Cinema Booking',
      text: 'Có người vừa đăng ký Cinema Booking bằng email này, nhưng email đã có tài khoản.\nNếu là bạn, hãy đăng nhập bằng mật khẩu hiện tại. Nếu không phải bạn, bạn có thể bỏ qua email này: tài khoản và mật khẩu của bạn không bị thay đổi.',
    });
  };
}
