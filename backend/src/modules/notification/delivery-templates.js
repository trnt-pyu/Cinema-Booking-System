// D-11 independent presentation model. Not a public or internal REST DTO.
import { Buffer } from 'node:buffer';

const htmlChars = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(value) { return String(value).replace(/[&<>"']/g, char => htmlChars[char]); }
const bad = () => new Error('Invalid notification presentation input');
function label(value, max = 256) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/u.test(value)) throw bad();
  return value;
}
export function singleEmail(value) {
  if (typeof value !== 'string' || value.length > 254 || /[\u0000-\u001f\u007f]/u.test(value) || !/^[^\s@,;<>"\\:()\[\]]+@[^\s@,;<>"\\:()\[\]]+\.[^\s@,;<>"\\:()\[\]]+$/u.test(value)) throw bad();
  return value;
}
function time(value) {
  // PostgreSQL timestamps arrive as Date objects; strings still require an explicit zone.
  if (!(value instanceof Date) && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value))) throw bad();
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw bad();
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(date);
}
function money(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw bad();
  return `${new Intl.NumberFormat('vi-VN').format(value)} VND`;
}
export function renderVerification({ email, verificationCode, expiresAt, purpose = 'registration' }) {
  const to = singleEmail(email);
  if (typeof verificationCode !== 'string' || !/^\d{6}$/u.test(verificationCode) || !['registration', 'ticket-lookup'].includes(purpose)) throw bad();
  const expiry = time(expiresAt);
  const subject = purpose === 'registration' ? 'Mã xác minh email – Cinema Booking' : 'Mã xác minh tra cứu vé – Cinema Booking';
  return { to, subject, text: `Mã xác minh của bạn: ${verificationCode}\nHết hạn: ${expiry} (giờ Việt Nam). Không chia sẻ mã này.`, html: `<p>Mã xác minh của bạn: <strong>${escapeHtml(verificationCode)}</strong></p><p>Hết hạn: ${escapeHtml(expiry)} (giờ Việt Nam). Không chia sẻ mã này.</p>`, attachments: [] };
}
export async function renderTicket({ email, referenceCode, tickets }, { toPng } = {}) {
  const to = singleEmail(email), ref = label(referenceCode, 128);
  if (!Array.isArray(tickets) || tickets.length < 1 || tickets.length > 20 || typeof toPng !== 'function') throw bad();
  // Validate all data before QR rendering. This models existing D-06 trusted presentation data,
  // not the proposed D-11 REST DTO. Never derive a new credential or rotate one here.
  const safe = tickets.map(t => {
    if (!t || !['valid','used','cancelled'].includes(t.status)) throw bad();
    const row = { movie: label(t.movieTitle), cinema: label(t.cinemaName), room: label(t.roomName), starts: time(t.startsAt), seat: label(t.seatLabel, 64), status: t.status };
    if (t.status !== 'valid') {
      if (t.qrCode != null || t.manualCode != null) throw bad();
      return row;
    }
    row.qr = label(t.qrCode, 1024);
    if (t.manualCode != null) row.manual = label(t.manualCode, 128);
    return row;
  });
  const attachments = [], rows = [], lines = [];
  for (let i = 0; i < safe.length; i++) {
    const t = safe[i];
    const details = `${t.movie} – ${t.cinema} / ${t.room} – ${t.starts} (giờ Việt Nam) – Ghế ${t.seat}`;
    let html = `<li>${escapeHtml(details)}`;
    let text = details;
    if (t.status === 'valid') {
      let content;
      try { content = await toPng(t.qr, { type: 'png', width: 280 }); } catch { throw new Error('Notification QR rendering failed'); }
      if (!Buffer.isBuffer(content) || content.length < 8 || content.length > 512 * 1024 || !content.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error('Notification QR rendering failed');
      const cid = `ticket-${i + 1}@cinema-booking.local`;
      attachments.push({ filename: `ticket-${i + 1}.png`, content, contentType: 'image/png', cid });
      html += `<p><img src="cid:${cid}" alt="QR vé" width="190"/></p>`;
      text += '\nQR vé đính kèm.';
      if (t.manual) { html += `<p>Mã vé nhập thủ công: <code>${escapeHtml(t.manual)}</code></p>`; text += `\nMã vé nhập thủ công: ${t.manual}`; }
    } else {
      const note = t.status === 'used' ? 'Vé đã sử dụng.' : 'Vé đã hủy.';
      html += `<p>${note} Không có QR mới.</p>`; text += `\n${note} Không có QR mới.`;
    }
    rows.push(`${html}</li>`); lines.push(text);
  }
  return { to, subject: `Vé điện tử – ${ref}`, text: `Mã đặt chỗ: ${ref}\n${lines.join('\n\n')}`, html: `<h2>Vé điện tử</h2><p>Mã đặt chỗ: <strong>${escapeHtml(ref)}</strong></p><ul>${rows.join('')}</ul>`, attachments };
}
// Caller must supply data only after business cancellation completes; template cannot verify DB state.
export function renderCancellation({ email, referenceCode, movieTitle, refundAmountVnd, cancelledAt }) {
  const to = singleEmail(email), ref = label(referenceCode, 128), movie = label(movieTitle), amount = money(refundAmountVnd), date = time(cancelledAt);
  const lines = [`Mã đặt chỗ: ${ref}`, `Phim: ${movie}`, `Số tiền hoàn: ${amount}`, `Thời điểm hủy: ${date} (giờ Việt Nam)`];
  return { to, subject: `Xác nhận hủy vé – ${ref}`, text: lines.join('\n'), html: `<h2>Xác nhận hủy vé</h2>${lines.map(x=>`<p>${escapeHtml(x)}</p>`).join('')}`, attachments: [] };
}

// Auth owns token generation and redemption; Notification only renders.
export function validResetToken(value){
  return typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value)&&
    Buffer.from(value,'base64url').length===32&&Buffer.from(value,'base64url').toString('base64url')===value;
}
export function readResetOrigin(value,{production=false}={}){
  if(value===undefined||value==='')return undefined;
  let url;
  try{url=new URL(value)}catch{throw new Error('Invalid Notification frontend origin')}
  if(url.username||url.password||url.pathname!=='/'||url.search||url.hash||
    !(url.protocol==='https:'||(!production&&url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))))
    throw new Error('Invalid Notification frontend origin');
  return url.origin;
}
export function renderPasswordReset({email,resetToken,expiresAt},resetOrigin){
  const to=singleEmail(email),expiry=time(expiresAt);
  if(!validResetToken(resetToken)||!resetOrigin||readResetOrigin(resetOrigin)!==resetOrigin)throw bad();
  const link=resetOrigin+'/reset-password#token='+resetToken;
  const caution='Liên kết chỉ dùng được một lần. Nếu không yêu cầu, hãy bỏ qua email này.';
  return {to,subject:'Đặt lại mật khẩu – Cinema Booking',
    text:'Mở liên kết sau để đặt mật khẩu mới:\n'+link+'\nHết hạn: '+expiry+' (giờ Việt Nam). '+caution,
    html:'<p>Mở <a href="'+escapeHtml(link)+'">liên kết đặt lại mật khẩu</a>.</p><p>Hết hạn: '+escapeHtml(expiry)+' (giờ Việt Nam). '+escapeHtml(caution)+'</p>',attachments:[]};
}
export function renderAccountExists({email}){
  const to=singleEmail(email);
  const text='Có người vừa đăng ký Cinema Booking bằng email này, nhưng email đã có tài khoản. Nếu là bạn, hãy đăng nhập bằng mật khẩu hiện tại. Nếu không phải bạn, hãy bỏ qua email này; tài khoản và mật khẩu không bị thay đổi.';
  return {to,subject:'Email này đã có tài khoản – Cinema Booking',text,html:'<p>'+escapeHtml(text)+'</p>',attachments:[]};
}
