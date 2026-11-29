import { z } from 'zod';
import { hashTicketQr, hashTicketManualCode } from './ticket.crypto.js';
import { assertBookingAllowsCheckin, TicketServiceError } from './ticket.service.js';

export class CheckinError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new CheckinError(status, code, message); };
const invalid = () => fail(404, 'TICKET_NOT_FOUND', 'Không tìm thấy vé hợp lệ.');
const forbidden = () => fail(403, 'FORBIDDEN_CINEMA_SCOPE', 'Không có quyền truy cập cụm rạp này.');
const uuid = z.uuid();
const CHECKIN_SHOWTIME_STATUSES = ['on_sale', 'started', 'completed'];
export const checkinInput = z.strictObject({
  qrCode: z.string().trim().min(1).max(128).optional(),
  ticketCode: z.string().trim().regex(/^ctm_v1_[0-9a-f]{32}$/).optional(),
  cinemaId: uuid.optional(), // optional legacy hint; never grants access
}).refine(v => Boolean(v.qrCode) !== Boolean(v.ticketCode));
export const pageInput = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// Authorization uses the current DB assignment, not user input or UI state.
// JWT cinemaId, when present, further restricts access. A-07 may populate it later.
async function scope(trx, actor) {
  if (!actor || !uuid.safeParse(actor.userId).success) fail(401, 'UNAUTHORIZED', 'Yêu cầu đăng nhập.');
  if (!['staff', 'manager'].includes(actor.role)) fail(403, 'FORBIDDEN_ROLE', 'Chỉ Staff/Manager được soát vé.');
  const user = await trx('users').where({ id: actor.userId, role: actor.role, email_verified: true }).forShare().first('id', 'email');
  if (!user) fail(403, 'FORBIDDEN_ROLE', 'Tài khoản không còn quyền soát vé.');
  const q = trx('staff_assignments').where({ user_id: user.id, role: actor.role });
  if (actor.cinemaId != null) {
    if (!uuid.safeParse(actor.cinemaId).success) forbidden();
    q.where('cinema_id', actor.cinemaId);
  }
  const assigned = await q.forShare().pluck('cinema_id');
  if (!assigned.length) forbidden();
  return { user, cinemas: assigned };
}
function showtimes(trx) {
  return trx('showtimes as sh').join('rooms as r', 'r.id', 'sh.room_id')
    .join('cinemas as c', 'c.id', 'r.cinema_id').join('movies as m', 'm.id', 'sh.movie_id');
}
function ticketRows(trx) {
  return trx('tickets as t').join('bookings as b', 'b.id', 't.booking_id')
    .join('booking_seats as bs', function () { this.on('bs.id', '=', 't.booking_seat_id').andOn('bs.booking_id', '=', 'b.id'); })
    .join('showtime_seats as ss', function () { this.on('ss.id', '=', 'bs.showtime_seat_id').andOn('ss.showtime_id', '=', 'b.showtime_id'); })
    .join('showtimes as sh', 'sh.id', 'b.showtime_id').join('rooms as r', 'r.id', 'sh.room_id')
    .join('seats as s', function () { this.on('s.id', '=', 'ss.seat_id').andOn('s.room_id', '=', 'r.id'); })
    .join('movies as m', 'm.id', 'sh.movie_id');
}
function pagination(page, limit, total) { return { page, limit, total, totalPages: Math.ceil(total / limit) }; }

export async function checkInTicket(db, actor, raw) {
  const parsed = checkinInput.safeParse(raw);
  if (!parsed.success) fail(400, 'VALIDATION_ERROR', 'Nhập đúng một mã QR hoặc mã vé nhập tay hợp lệ.');
  const input = parsed.data;
  const hash = input.qrCode ? hashTicketQr(input.qrCode) : hashTicketManualCode(input.ticketCode);
  return db.transaction(async trx => {
    const { user, cinemas } = await scope(trx, actor);
    if (!hash) invalid();
    const match = input.qrCode ? { qr_token_hash: hash } : { manual_code_hash: hash };
    const candidate = await trx('tickets').where(match).first('id', 'booking_id');
    if (!candidate) invalid();
    // Same lock order as D-05 issuance/QR rotation and Role C cancellation.
    const booking = await trx('bookings').where({ id: candidate.booking_id }).forUpdate().first('id', 'status');
    if (!booking) invalid();
    const ticket = await trx('tickets').where({ id: candidate.id, ...match }).forUpdate().first('id', 'status', 'checked_in_at');
    if (!ticket) invalid(); // Either credential may have rotated while waiting on the booking lock.
    // Lock only the showtime row so a concurrent status update cannot invalidate this check.
    const row = await ticketRows(trx).where('t.id', ticket.id).forShare('sh').first({
      cinemaId: 'r.cinema_id', showtimeId: 'sh.id', movieTitle: 'm.title', roomName: 'r.name',
      startsAt: 'sh.starts_at', showtimeStatus: 'sh.status', rowLabel: 's.row_label', seatNumber: 's.seat_number',
    });
    if (!row) invalid();
    if (!cinemas.includes(row.cinemaId) || (input.cinemaId && input.cinemaId !== row.cinemaId)) forbidden();
    if (ticket.status === 'used') fail(409, 'TICKET_ALREADY_CHECKED_IN', 'Vé đã được soát.');
    if (ticket.status !== 'valid' || booking.status !== 'confirmed') fail(409, 'TICKET_NOT_VALID', 'Vé không còn hợp lệ.');
    if (!CHECKIN_SHOWTIME_STATUSES.includes(row.showtimeStatus)) fail(409, 'SHOWTIME_NOT_ELIGIBLE', 'Suất chiếu không ở trạng thái cho phép soát vé.');
    // Booking is already locked; the shared cancellation helper uses the same lock order.
    // Check only after authorization so a foreign-cinema actor cannot learn intent state.
    try {
      await assertBookingAllowsCheckin(trx, booking.id);
    } catch (err) {
      if (err instanceof TicketServiceError && err.code === 'CANCELLATION_IN_PROGRESS') {
        fail(409, 'CANCELLATION_IN_PROGRESS', 'Vé đang trong quá trình hủy hoặc hoàn tiền.');
      }
      throw err;
    }
    const checkedInAt = new Date();
    const updated = await trx('tickets').where({ id: ticket.id, status: 'valid' }).update({ status: 'used', checked_in_at: checkedInAt });
    if (updated !== 1) fail(409, 'TICKET_ALREADY_CHECKED_IN', 'Vé đã được soát.');
    await trx('ticket_checkins').insert({ ticket_id: ticket.id, staff_user_id: user.id, result: 'success', created_at: checkedInAt });
    return { ticketId: ticket.id, status: 'used', showtimeId: row.showtimeId, cinemaId: row.cinemaId,
      seatLabel: `${row.rowLabel}${row.seatNumber}`, movieTitle: row.movieTitle, roomName: row.roomName,
      startsAt: row.startsAt, checkedInAt, staffEmail: user.email };
  });
}

export async function listCheckinShowtimes(db, actor, { page, limit }) {
  return db.transaction(async trx => {
    const { cinemas } = await scope(trx, actor);
    const q = showtimes(trx).whereIn('r.cinema_id', cinemas).whereIn('sh.status', CHECKIN_SHOWTIME_STATUSES);
    const { total } = await q.clone().count({ total: 'sh.id' }).first();
    const data = await q.select({ id: 'sh.id', cinemaName: 'c.name', roomName: 'r.name', movieTitle: 'm.title', startsAt: 'sh.starts_at', status: 'sh.status' })
      .orderBy('sh.starts_at', 'desc').orderBy('sh.id').offset((page - 1) * limit).limit(limit);
    return { data, pagination: pagination(page, limit, Number(total)) };
  });
}

export async function listAttendees(db, actor, showtimeId, { page, limit }) {
  if (!uuid.safeParse(showtimeId).success) fail(400, 'VALIDATION_ERROR', 'Mã suất chiếu không hợp lệ.');
  return db.transaction(async trx => {
    const { cinemas } = await scope(trx, actor);
    const showtime = await showtimes(trx).where('sh.id', showtimeId).first('r.cinema_id');
    if (!showtime) fail(404, 'SHOWTIME_NOT_FOUND', 'Không tìm thấy suất chiếu.');
    if (!cinemas.includes(showtime.cinema_id)) forbidden();
    const q = ticketRows(trx).where('sh.id', showtimeId);
    const { total } = await q.clone().count({ total: 't.id' }).first();
    // No guest email, phone, name, booking reference or QR/hash in audience list.
    const rows = await q.select({ rowLabel: 's.row_label', seatNumber: 's.seat_number', status: 't.status', checkedInAt: 't.checked_in_at' })
      .orderBy('s.row_label').orderBy('s.seat_number').orderBy('t.id').offset((page - 1) * limit).limit(limit);
    const data = rows.map(({ rowLabel, seatNumber, ...rest }) => ({ seatLabel: `${rowLabel}${seatNumber}`, ...rest }));
    return { data, pagination: pagination(page, limit, Number(total)) };
  });
}
