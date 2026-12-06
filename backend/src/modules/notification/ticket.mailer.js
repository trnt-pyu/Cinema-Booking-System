import nodemailer from 'nodemailer';
import QRCode from 'qrcode';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

export function createTicketMailer(env = process.env) {
  const configured = Boolean(env.SMTP_HOST && env.SMTP_FROM);
  if (!configured) return { configured: false };
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    auth: env.SMTP_USER && env.SMTP_PASS
      ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
      : undefined,
  });
  return {
    configured: true,
    async sendOtp({ to, code }) {
      await transport.sendMail({
        from: env.SMTP_FROM, to,
        subject: 'Mã xác minh tra cứu vé – Cinema Booking',
        text: `Mã xác minh của bạn: ${code}\nMã có hiệu lực trong 10 phút. Không chia sẻ mã này.`,
        html: `<p>Mã xác minh tra cứu vé:</p><p style="font-size:24px;font-weight:bold">${code}</p><p>Có hiệu lực 10 phút. Không chia sẻ mã này.</p>`,
      });
    },
    async sendConfirmation({ to, booking, tickets }) {
      const attachments = [];
      const rows = [];
      for (let i = 0; i < tickets.length; i += 1) {
        const t = tickets[i];
        const cid = `ticket-${i}@cinema-booking.local`;
        const startsAt = t.startsAt ? new Date(t.startsAt).toISOString() : 'Chưa có lịch chiếu';
        if (t.qrCode) {
          attachments.push({
            filename: `ticket-${i + 1}.png`,
            content: await QRCode.toBuffer(t.qrCode, { type: 'png', width: 280 }),
            contentType: 'image/png', cid,
          });
        }
        rows.push(`<li><strong>${escapeHtml(t.movieTitle)}</strong> – ${escapeHtml(t.cinemaName)} / ${escapeHtml(t.roomName)} – ${escapeHtml(startsAt)} – Ghế ${escapeHtml(t.seatLabel)} – ${escapeHtml(t.status)} ${t.qrCode ? `<p><img src="cid:${cid}" alt="QR vé" width="190"/></p>` : '<p>Vé đã sử dụng hoặc bị hủy, không có QR mới.</p>'}${t.manualCode ? `<p>Mã vé nhập thủ công: <code>${escapeHtml(t.manualCode)}</code></p>` : ''}</li>`);
      }
      await transport.sendMail({
        from: env.SMTP_FROM, to,
        subject: `Vé điện tử – ${booking.referenceCode}`,
        text: `Đơn đặt chỗ ${booking.referenceCode}. Chi tiết vé và QR đính kèm (nếu còn hiệu lực).\n${tickets.filter(t => t.manualCode).map(t => `Ghế ${t.seatLabel}: ${t.manualCode}`).join('\n')}`,
        html: `<h2>Vé điện tử</h2><p>Mã đặt chỗ: <strong>${escapeHtml(booking.referenceCode)}</strong></p><ul>${rows.join('')}</ul>`,
        attachments,
      });
    },
    async sendCancellation({
      email,
      referenceCode,
      movieTitle,
      refundAmountVnd,
      cancelledAt,
      idempotencyKey,
    }) {
      const amount = Number(refundAmountVnd).toLocaleString('vi-VN');
      const completedAt = new Date(cancelledAt).toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
      });
      await transport.sendMail({
        from: env.SMTP_FROM,
        to: email,
        messageId: `<${idempotencyKey}@cinema-booking.local>`,
        subject: `Hủy vé và hoàn tiền thành công – ${referenceCode}`,
        text: `Booking ${referenceCode} (${movieTitle}) đã được hủy lúc ${completedAt}. Số tiền hoàn lại: ${amount} VND.`,
        html: `<h2>Hủy vé thành công</h2><p>Mã đặt vé: <strong>${escapeHtml(referenceCode)}</strong></p><p>Phim: ${escapeHtml(movieTitle)}</p><p>Số tiền hoàn: <strong>${amount} VND</strong></p><p>Hoàn tất lúc: ${escapeHtml(completedAt)}</p>`,
      });
    },
  };
}
