import {
  createHash,
  randomUUID,
} from 'node:crypto';
import { requireVietnamDayBounds } from '../../utils/vietnam-time.js';
import {
  createGuestCheckoutToken,
  isGuestCheckoutTokenSecretConfigured,
  verifyGuestCheckoutToken,
} from '../payment/guest-checkout-token.js';
import { BookingError } from './booking.service.js';

const HOLD_TTL_SECONDS = 10 * 60;
const MAX_AMOUNT_VND = 2147483647;
const MAX_ACTIVE_HOLD_SEATS_PER_OWNER = 20;
const BOOKING_SORT_COLUMNS = Object.freeze({
  createdAt: 'b.created_at',
  startsAt: 'st.starts_at',
  status: 'b.status',
  totalAmountVnd: 'b.total_amount_vnd',
  referenceCode: 'b.reference_code',
});

function escapeLikePattern(value) {
  return String(value)
    .replaceAll('!', '!!')
    .replaceAll('%', '!%')
    .replaceAll('_', '!_');
}

function fingerprintPayload(payload, customer) {
  const seatIds = [...new Set(payload.seatIds.map((id) => id.toLowerCase()))].sort();
  const combos = [...(payload.combos || [])]
    .map((combo) => ({
      productId: combo.productId.toLowerCase(),
      quantity: combo.quantity,
    }))
    .sort((a, b) => a.productId.localeCompare(b.productId));
  const value = {
    showtimeId: payload.showtimeId.toLowerCase(),
    seatIds,
    combos,
    owner: customer
      ? { userId: customer.userId.toLowerCase() }
      : {
          fullName: payload.guestInfo.fullName,
          email: payload.guestInfo.email.toLowerCase(),
          phone: payload.guestInfo.phone,
        },
  };
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function holdOwnerKey(payload, customer) {
  return customer
    ? `booking-hold:user:${customer.userId.toLowerCase()}`
    : `booking-hold:guest:${payload.guestInfo.email.trim().toLowerCase()}`;
}

export function signGuestCheckoutToken(bookingId, expiresAt, now) {
  const expiresAtSeconds = Math.floor(new Date(expiresAt).getTime() / 1000);
  if (expiresAtSeconds <= Math.floor(new Date(now).getTime() / 1000)) {
    throw new BookingError(
      409,
      'BOOKING_HOLD_EXPIRED',
      'Thời gian giữ ghế đã hết hạn.',
    );
  }
  return createGuestCheckoutToken(
    { bookingId, expiresAt, now },
    process.env.BOOKING_ACCESS_TOKEN_SECRET,
  );
}

function isActiveHeldSeat(seat, now) {
  return seat.status === 'held'
    && seat.hold_expires_at
    && new Date(seat.hold_expires_at) > now;
}

function replayMatchesHeldSeats(heldSeats, showtimeId, seatIds, now) {
  return heldSeats.length === seatIds.length
    && heldSeats.every((seat) => (
      seat.showtime_id.toLowerCase() === showtimeId.toLowerCase()
      && seatIds.includes(seat.seat_id)
      && isActiveHeldSeat(seat, now)
    ));
}

async function releaseHeldSeatRows(trx, seatIds) {
  if (seatIds.length === 0) return;
  await trx('showtime_seats')
    .whereIn('id', seatIds)
    .update({
      status: 'available',
      hold_expires_at: null,
      held_by_booking_id: null,
    });
}

function formatBookingCreateResponse(booking, holdExpiresAt, seatCount, guestCheckoutToken, now) {
  const expiresAt = new Date(holdExpiresAt);
  return {
    data: {
      bookingId: booking.id,
      referenceCode: booking.reference_code,
      status: booking.status,
      totalAmountVnd: Number(booking.total_amount_vnd),
      holdExpiresAt: expiresAt.toISOString(),
      holdRemainingSeconds: Math.max(
        0,
        Math.min(HOLD_TTL_SECONDS, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000)),
      ),
      seatCount,
      guestCheckoutToken,
    },
  };
}

async function replayIdempotentHold(
  trx,
  {
    idempotencyKey,
    fingerprint,
    payload,
    customer,
    uniqueSeatIds,
    createGuestCheckoutToken: issueGuestCheckoutToken,
  },
) {
  if (!idempotencyKey) return null;

  await trx.raw(
    'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
    [idempotencyKey],
  );
  const existing = await trx('bookings')
    .where({ hold_idempotency_key: idempotencyKey })
    .forUpdate()
    .first();
  if (!existing) return null;

  if (existing.hold_request_fingerprint !== fingerprint) {
    throw new BookingError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key đã được dùng cho yêu cầu khác.');
  }
  if (existing.status !== 'pending') {
    throw new BookingError(409, 'BOOKING_NOT_PENDING', 'Booking không còn trong thời gian giữ ghế.');
  }

  const replayShowtime = await trx('showtimes')
    .where({ id: existing.showtime_id })
    .first(['status', 'starts_at']);
  const { now: checkedAt } = await trx.select(trx.raw('clock_timestamp() as now')).first();
  if (
    !replayShowtime
    || replayShowtime.status !== 'on_sale'
    || new Date(replayShowtime.starts_at) <= checkedAt
  ) {
    throw new BookingError(409, 'SHOWTIME_NOT_OPEN', 'Suất chiếu không mở để đặt vé.');
  }

  const heldSeats = await trx('showtime_seats')
    .where({ held_by_booking_id: existing.id, status: 'held' })
    .forUpdate()
    .orderBy('id', 'asc')
    .select(['seat_id', 'showtime_id', 'status', 'hold_expires_at']);
  if (!replayMatchesHeldSeats(
    heldSeats,
    payload.showtimeId.toLowerCase(),
    uniqueSeatIds,
    checkedAt,
  )) {
    throw new BookingError(409, 'BOOKING_HOLD_EXPIRED', 'Thời gian giữ ghế đã hết hạn.');
  }

  const firstExpiry = heldSeats.reduce((earliest, seat) => (
    new Date(seat.hold_expires_at) < new Date(earliest) ? seat.hold_expires_at : earliest
  ), heldSeats[0].hold_expires_at);
  return formatBookingCreateResponse(
    existing,
    firstExpiry,
    heldSeats.length,
    customer ? null : issueGuestCheckoutToken(existing.id, firstExpiry, checkedAt),
    checkedAt,
  );
}

async function lockOpenShowtime(trx, showtimeId) {
  const showtime = await trx('showtimes')
    .where({ id: showtimeId })
    .forUpdate().first();
  // An archive can commit while a hold waits on the screening. Recheck under a
  // movie row lock and retain it until the complete booking transaction ends.
  const movie = showtime && await trx('movies').where({ id: showtime.movie_id })
    .whereNull('archived_at').forShare().first('id');
  if (!movie) {
    throw new BookingError(404, 'SHOWTIME_NOT_FOUND', 'Không tìm thấy suất chiếu.');
  }
  const { now } = await trx.select(trx.raw('clock_timestamp() as now')).first();
  if (showtime.status !== 'on_sale' || new Date(showtime.starts_at) <= now) {
    throw new BookingError(409, 'SHOWTIME_NOT_OPEN', 'Suất chiếu không mở để đặt vé.');
  }
  return showtime;
}

async function enforceActiveHoldQuota(trx, payload, customer, seatCount) {
  await trx.raw(
    'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
    [holdOwnerKey(payload, customer)],
  );
  let activeHolds = trx('showtime_seats as ss')
    .join('bookings as b', 'b.id', 'ss.held_by_booking_id')
    .where('b.status', 'pending')
    .where('ss.status', 'held')
    .where('ss.hold_expires_at', '>', trx.raw('clock_timestamp()'));
  activeHolds = customer
    ? activeHolds.where('b.user_id', customer.userId)
    : activeHolds.whereRaw('LOWER(b.guest_email) = ?', [
      payload.guestInfo.email.trim().toLowerCase(),
    ]);
  const { count } = await activeHolds.count({ count: '*' }).first();
  if (Number(count) + seatCount > MAX_ACTIVE_HOLD_SEATS_PER_OWNER) {
    throw new BookingError(
      429,
      'BOOKING_HOLD_LIMIT_EXCEEDED',
      `Mỗi người chỉ được giữ tối đa ${MAX_ACTIVE_HOLD_SEATS_PER_OWNER} ghế đang hoạt động.`,
    );
  }
}

async function lockAndValidateSeats(
  trx,
  { payload, showtime, uniqueSeatIds, releaseExpiredHolds },
) {
  await releaseExpiredHolds(trx, payload.showtimeId);
  const rows = await trx('showtime_seats as ss')
    .join('seats as s', 's.id', 'ss.seat_id')
    .where('ss.showtime_id', payload.showtimeId)
    .where('s.room_id', showtime.room_id)
    .whereIn('s.id', uniqueSeatIds)
    .forUpdate('ss')
    .select(
      'ss.id',
      'ss.status',
      'ss.hold_expires_at',
      'ss.held_by_booking_id',
      's.id as seat_id',
      's.seat_type',
      's.couple_pair_id',
      's.row_label',
      's.seat_number',
    )
    .orderBy('ss.id', 'asc');

  if (rows.length !== uniqueSeatIds.length) {
    throw new BookingError(404, 'SEAT_NOT_FOUND', 'Một hoặc nhiều ghế không thuộc suất chiếu.');
  }
  for (const row of rows) {
    if (row.status !== 'available') {
      throw new BookingError(409, 'SEAT_ALREADY_HELD', 'Ghế đã được giữ hoặc đã bán.');
    }
    if (row.seat_type !== 'couple') continue;
    if (!row.couple_pair_id || !uniqueSeatIds.includes(row.couple_pair_id.toLowerCase())) {
      throw new BookingError(400, 'VALIDATION_ERROR', 'Ghế đôi phải được đặt theo cặp.');
    }
    const partner = rows.find((candidate) => candidate.seat_id === row.couple_pair_id);
    if (
      !partner
      || partner.seat_type !== 'couple'
      || partner.couple_pair_id !== row.seat_id
    ) {
      throw new BookingError(400, 'VALIDATION_ERROR', 'Ghế đôi không có cặp hợp lệ.');
    }
  }
  return rows;
}

export async function calculateLockedTotals(trx, payload, rows) {
  const prices = await trx('prices')
    .where({ showtime_id: payload.showtimeId })
    .whereIn('seat_type', [...new Set(rows.map((row) => row.seat_type))])
    .orderBy('id', 'asc')
    .forUpdate()
    .select(['seat_type', 'amount_vnd']);
  const pricesByType = new Map(prices.map((price) => [price.seat_type, price.amount_vnd]));
  if (rows.some((row) => !pricesByType.has(row.seat_type))) {
    throw new BookingError(409, 'SEAT_PRICE_NOT_CONFIGURED', 'Một hoặc nhiều ghế chưa có giá.');
  }
  for (const row of rows) {
    row.amount_vnd = pricesByType.get(row.seat_type);
  }

  const combos = [];
  const requestedCombos = payload.combos || [];
  if (requestedCombos.length > 0) {
    const quantities = new Map(requestedCombos.map((combo) => [
      combo.productId.toLowerCase(), combo.quantity,
    ]));
    const products = await trx('products')
      .whereIn('id', [...quantities.keys()])
      .where('is_active', true)
      .orderBy('id', 'asc')
      .forUpdate()
      .select(['id', 'price_vnd']);
    if (products.length !== quantities.size) {
      throw new BookingError(404, 'PRODUCT_NOT_FOUND', 'Một hoặc nhiều combo không tồn tại.');
    }
    for (const product of products) {
      combos.push({
        product_id: product.id,
        quantity: quantities.get(product.id),
        unit_price_vnd: product.price_vnd,
      });
    }
  }

  if (rows.some((row) => !Number.isInteger(row.amount_vnd) || row.amount_vnd < 0)) {
    throw new BookingError(409, 'PRICE_INVALID', 'Giá ghế không hợp lệ.');
  }
  const totalAmountVnd = rows.reduce((sum, row) => sum + Number(row.amount_vnd), 0)
    + combos.reduce((sum, combo) => sum + combo.quantity * Number(combo.unit_price_vnd), 0);
  if (!Number.isSafeInteger(totalAmountVnd) || totalAmountVnd > MAX_AMOUNT_VND) {
    throw new BookingError(409, 'BOOKING_AMOUNT_OUT_OF_RANGE', 'Tổng tiền đặt vé vượt giới hạn cho phép.');
  }
  return { combos, totalAmountVnd };
}

async function persistSeatHold(
  trx,
  {
    payload,
    customer,
    idempotencyKey,
    fingerprint,
    rows,
    combos,
    totalAmountVnd,
    createdAt,
    createGuestCheckoutToken: issueGuestCheckoutToken,
  },
) {
  const [booking] = await trx('bookings').insert({
    showtime_id: payload.showtimeId,
    user_id: customer?.userId || null,
    reference_code: `BK-${randomUUID().toUpperCase()}`,
    guest_email: customer ? null : payload.guestInfo.email,
    guest_full_name: customer ? null : payload.guestInfo.fullName,
    guest_phone: customer ? null : payload.guestInfo.phone,
    status: 'pending',
    total_amount_vnd: totalAmountVnd,
    hold_idempotency_key: idempotencyKey,
    hold_request_fingerprint: idempotencyKey ? fingerprint : null,
  }).returning(['id', 'reference_code', 'status', 'total_amount_vnd']);

  const holdExpiresAt = new Date(createdAt.getTime() + HOLD_TTL_SECONDS * 1000);
  await trx('showtime_seats')
    .whereIn('id', rows.map((row) => row.id))
    .update({
      status: 'held',
      held_by_booking_id: booking.id,
      hold_expires_at: holdExpiresAt,
    });
  await trx('booking_seats').insert(
    rows.map((row) => ({
      booking_id: booking.id,
      showtime_seat_id: row.id,
      unit_price_vnd: row.amount_vnd,
    })),
  );
  if (combos.length > 0) {
    await trx('booking_items').insert(
      combos.map((combo) => ({ ...combo, booking_id: booking.id })),
    );
  }

  return formatBookingCreateResponse(
    booking,
    holdExpiresAt,
    rows.length,
    customer ? null : issueGuestCheckoutToken(booking.id, holdExpiresAt, createdAt),
    createdAt,
  );
}

export class BookingRepository {
  constructor(
    db,
    { bookingAccessTokenSecret = process.env.BOOKING_ACCESS_TOKEN_SECRET, paymentHistory, requirePaymentHistory = process.env.D12_RUNTIME_ROLE !== undefined } = {},
  ) {
    this.db = db;
    this.bookingAccessTokenSecret = bookingAccessTokenSecret;
    this.paymentHistory = paymentHistory;
    this.requirePaymentHistory = requirePaymentHistory;
  }

  createGuestCheckoutToken(bookingId, expiresAt, now = Date.now()) {
    const expiresAtSeconds = Math.floor(new Date(expiresAt).getTime() / 1000);
    const nowSeconds = Math.floor(new Date(now).getTime() / 1000);
    if (
      !Number.isFinite(expiresAtSeconds)
      || !Number.isFinite(nowSeconds)
      || expiresAtSeconds <= nowSeconds
    ) {
      throw new BookingError(
        409,
        'BOOKING_HOLD_EXPIRED',
        'Thời gian giữ ghế đã hết hạn.',
      );
    }
    try {
      return createGuestCheckoutToken(
        { bookingId, expiresAt, now },
        this.bookingAccessTokenSecret,
      );
    } catch (error) {
      if (error instanceof Error && error.message.includes('at least 32 bytes')) {
        throw new BookingError(
          503,
          'BOOKING_ACCESS_UNAVAILABLE',
          'Guest checkout chưa được cấu hình.',
        );
      }
      throw error;
    }
  }

  verifyGuestCheckoutToken(token, bookingId, now) {
    if (
      token !== undefined
      && token !== null
      && !isGuestCheckoutTokenSecretConfigured(this.bookingAccessTokenSecret)
    ) {
      throw new BookingError(
        503,
        'BOOKING_ACCESS_UNAVAILABLE',
        'Guest checkout chưa được cấu hình.',
      );
    }
    const claims = verifyGuestCheckoutToken(token, {
      secret: this.bookingAccessTokenSecret,
      now: now.getTime(),
    });
    return claims?.bookingId === bookingId.toLowerCase();
  }

  async releaseExpiredHolds(trx, showtimeId = null) {
    let query = trx('showtime_seats')
      .where({ status: 'held' })
      .where('hold_expires_at', '<=', trx.raw('clock_timestamp()'))
      .whereNotNull('held_by_booking_id');
    if (showtimeId) query = query.where({ showtime_id: showtimeId });

    const candidates = await query.distinct('held_by_booking_id');
    const bookingIds = candidates.map((row) => row.held_by_booking_id).sort();
    if (bookingIds.length === 0) return 0;

    await trx('bookings').whereIn('id', bookingIds).orderBy('id').forUpdate().select('id');

    let expiredQuery = trx('showtime_seats')
      .whereIn('held_by_booking_id', bookingIds)
      .where({ status: 'held' })
      .where('hold_expires_at', '<=', trx.raw('clock_timestamp()'));
    if (showtimeId) expiredQuery = expiredQuery.where({ showtime_id: showtimeId });
    const expired = await expiredQuery.orderBy('id').forUpdate().select('id');
    if (expired.length === 0) return 0;

    await releaseHeldSeatRows(trx, expired.map((row) => row.id));
    await trx('bookings')
      .whereIn('id', bookingIds)
      .where({ status: 'pending' })
      .whereNotExists(function noActiveHold() {
        this.select(trx.raw('1'))
          .from('showtime_seats as active_ss')
          .whereRaw('active_ss.held_by_booking_id = bookings.id')
          .where('active_ss.status', 'held');
      })
      .update({ status: 'expired', updated_at: trx.fn.now() });
    return expired.length;
  }

  bookingListQuery(filters = {}) {
    const query = this.db('bookings as b')
      .join('showtimes as st', 'st.id', 'b.showtime_id')
      .join('movies as m', 'm.id', 'st.movie_id')
      .join('rooms as r', 'r.id', 'st.room_id')
      .join('cinemas as c', 'c.id', 'r.cinema_id');

    if (filters.userId) query.where('b.user_id', filters.userId);
    if (filters.cinemaIds?.length) query.whereIn('c.id', filters.cinemaIds);
    if (filters.status) query.where('b.status', filters.status);
    if (filters.query) {
      const pattern = `%${escapeLikePattern(filters.query.toLowerCase())}%`;
      query.whereRaw("LOWER(b.reference_code) LIKE ? ESCAPE '!'", [pattern]);
    }
    if (filters.fromDate) {
      const bounds = requireVietnamDayBounds(filters.fromDate, 'fromDate');
      query.where('b.created_at', '>=', bounds.startIso);
    }
    if (filters.toDate) {
      const bounds = requireVietnamDayBounds(filters.toDate, 'toDate');
      query.where('b.created_at', '<', bounds.nextStartIso);
    }
    return query;
  }

  async loadPaymentHistory(bookingIds) {
    if (this.paymentHistory) return this.paymentHistory(bookingIds);
    if (this.requirePaymentHistory) throw new BookingError(503, 'PAYMENT_HISTORY_UNAVAILABLE', 'Dịch vụ thanh toán tạm không khả dụng.');
    // Compatibility only for the legacy shared-DB profile. Restricted Core
    // never uses this query and has no corresponding SQL grants.
    return this.db('payments as p')
      .leftJoin('payment_confirmation_outbox as pco', 'pco.payment_id', 'p.id')
      .whereIn('p.booking_id', bookingIds).orderBy('p.booking_id').orderBy('p.created_at', 'desc').orderBy('p.id', 'desc')
      .select('p.booking_id','p.status as payment_status','pco.status as confirmation_status');
  }

  async hydrateBookingRows(rows) {
    if (rows.length === 0) return rows;
    const bookingIds = rows.map((row) => row.booking_id);
    const [seatRows, itemRows, paymentRows, ticketRows] = await Promise.all([
      this.db('booking_seats as bs')
        .join('showtime_seats as ss', 'ss.id', 'bs.showtime_seat_id')
        .join('seats as s', 's.id', 'ss.seat_id')
        .whereIn('bs.booking_id', bookingIds)
        .orderBy('bs.booking_id')
        .orderBy('s.row_label')
        .orderBy('s.seat_number')
        .select(
          'bs.booking_id',
          's.row_label',
          's.seat_number',
          's.seat_type',
          'bs.unit_price_vnd',
        ),
      this.db('booking_items as bi')
        .join('products as p', 'p.id', 'bi.product_id')
        .whereIn('bi.booking_id', bookingIds)
        .orderBy('bi.booking_id')
        .orderBy('p.name')
        .select(
          'bi.booking_id',
          'p.name as product_name',
          'bi.quantity',
          'bi.unit_price_vnd',
        ),
      this.loadPaymentHistory(bookingIds),
      this.db('tickets as t')
        .whereIn('t.booking_id', bookingIds)
        .orderBy('t.booking_id')
        .orderBy('t.status')
        .select('t.booking_id', 't.status'),
    ]);

    const seatsByBooking = new Map();
    for (const seat of seatRows) {
      const bookingSeats = seatsByBooking.get(seat.booking_id) ?? [];
      bookingSeats.push(seat);
      seatsByBooking.set(seat.booking_id, bookingSeats);
    }
    const itemsByBooking = new Map();
    for (const item of itemRows) {
      const bookingItems = itemsByBooking.get(item.booking_id) ?? [];
      bookingItems.push(item);
      itemsByBooking.set(item.booking_id, bookingItems);
    }

    const paymentByBooking = new Map();
    for (const payment of paymentRows) {
      if (!paymentByBooking.has(payment.booking_id)) {
        paymentByBooking.set(payment.booking_id, payment);
      }
    }
    const ticketsByBooking = new Map();
    for (const ticket of ticketRows) {
      const bookingTickets = ticketsByBooking.get(ticket.booking_id) ?? [];
      bookingTickets.push(ticket);
      ticketsByBooking.set(ticket.booking_id, bookingTickets);
    }

    return rows.map((row) => ({
      ...row,
      seats: seatsByBooking.get(row.booking_id) ?? [],
      items: itemsByBooking.get(row.booking_id) ?? [],
      payment: paymentByBooking.get(row.booking_id) ?? null,
      tickets: ticketsByBooking.get(row.booking_id) ?? [],
    }));
  }

  async listBookings(filters = {}) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const baseQuery = this.bookingListQuery(filters);
    const sortColumn = BOOKING_SORT_COLUMNS[filters.sortBy] ?? BOOKING_SORT_COLUMNS.createdAt;
    const sortOrder = filters.sortOrder === 'asc' ? 'asc' : 'desc';
    const [countRow, statusRows] = await Promise.all([
      baseQuery.clone().count({ count: 'b.id' }).first(),
      filters.includeSummary ? baseQuery.clone()
        .select('b.status')
        .sum({ total_amount_vnd: 'b.total_amount_vnd' })
        .count({ count: 'b.id' })
        .groupBy('b.status') : Promise.resolve([]),
    ]);
    const rows = await baseQuery
      .clone()
      .select(
        'b.id as booking_id',
        'b.reference_code',
        'b.status',
        'b.total_amount_vnd',
        'b.created_at',
        'b.user_id',
        'b.guest_email',
        'b.guest_full_name',
        'st.id as showtime_id',
        'st.starts_at',
        'm.title as movie_title',
        'm.id as movie_id',
        'm.poster_url as poster_url',
        'r.name as room_name',
        'c.id as cinema_id',
        'c.name as cinema_name',
      )
      .orderBy(sortColumn, sortOrder)
      .orderBy('b.id', sortOrder)
      .limit(limit)
      .offset((page - 1) * limit);

    const data = await this.hydrateBookingRows(rows);
    return {
      rows: data,
      pagination: {
        page,
        limit,
        total: Number(countRow?.count || 0),
        totalPages: Math.ceil(Number(countRow?.count || 0) / limit),
      },
      statusRows: statusRows.map((row) => ({
        status: row.status,
        count: Number(row.count || 0),
        totalAmountVnd: Number(row.total_amount_vnd || 0),
      })),
    };
  }

  async findCustomerBooking(referenceCode, userId) {
    const rows = await this.bookingListQuery()
      .whereRaw('LOWER(b.reference_code) = ?', [referenceCode.toLowerCase()])
      .where('b.user_id', userId)
      .select(
        'b.id as booking_id',
        'b.reference_code',
        'b.status',
        'b.total_amount_vnd',
        'b.created_at',
        'b.user_id',
        'st.id as showtime_id',
        'st.starts_at',
        'm.title as movie_title',
        'm.id as movie_id',
        'm.poster_url as poster_url',
        'r.name as room_name',
        'c.id as cinema_id',
        'c.name as cinema_name',
      );
    const [booking] = await this.hydrateBookingRows(rows);
    if (!booking) return null;
    // Detail only, after the ownership filter above: the latest cancellation intent lets the UI
    // keep showing "refund pending" after a reload instead of offering the cancel action again.
    const intent = await this.db('booking_cancellation_intents')
      .where({ booking_id: booking.booking_id })
      .orderBy('created_at', 'desc')
      .first(['status']);
    return { ...booking, cancellation_status: intent?.status ?? null };
  }

  async createSeatHold(payload, customer) {
    return this.db.transaction(async (trx) => {
      const idempotencyKey = payload.idempotencyKey || null;
      const uniqueSeatIds = [...new Set(payload.seatIds.map((id) => id.toLowerCase()))];
      const fingerprint = fingerprintPayload(payload, customer);
      const replay = await replayIdempotentHold(trx, {
        idempotencyKey,
        fingerprint,
        payload,
        customer,
        uniqueSeatIds,
        createGuestCheckoutToken: (bookingId, expiresAt, now) => (
          this.createGuestCheckoutToken(bookingId, expiresAt, now)
        ),
      });
      if (replay) return replay;

      const showtime = await lockOpenShowtime(trx, payload.showtimeId);
      await enforceActiveHoldQuota(trx, payload, customer, uniqueSeatIds.length);
      const rows = await lockAndValidateSeats(trx, {
        payload,
        showtime,
        uniqueSeatIds,
        releaseExpiredHolds: (transaction, showtimeId) => (
          this.releaseExpiredHolds(transaction, showtimeId)
        ),
      });
      const { combos, totalAmountVnd } = await calculateLockedTotals(trx, payload, rows);

      const { now: createdAt } = await trx.select(trx.raw('clock_timestamp() as now')).first();
      if (new Date(showtime.starts_at) <= createdAt) {
        throw new BookingError(409, 'SHOWTIME_NOT_OPEN', 'Suất chiếu không mở để đặt vé.');
      }

      return persistSeatHold(trx, {
        payload,
        customer,
        idempotencyKey,
        fingerprint,
        rows,
        combos,
        totalAmountVnd,
        createdAt,
        createGuestCheckoutToken: (bookingId, expiresAt, now) => (
          this.createGuestCheckoutToken(bookingId, expiresAt, now)
        ),
      });
    });
  }

  async releaseSeatHold(bookingId, { customer = null, guestCheckoutToken = null } = {}) {
    return this.db.transaction(async (trx) => {
      const booking = await trx('bookings')
        .where({ id: bookingId })
        .forUpdate()
        .first(['id', 'user_id', 'status']);
      if (!booking) {
        throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');
      }
      const { now: authorizationTime } = await trx.select(trx.raw('clock_timestamp() as now')).first();
      if (customer) {
        if (!booking.user_id || booking.user_id.toLowerCase() !== customer.userId.toLowerCase()) {
          throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');
        }
      } else {
        // A booking owned by an account is not reachable by a guest: same 404 as a missing one.
        if (booking.user_id) {
          throw new BookingError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking.');
        }
        // A missing or invalid guest capability is a credential failure, not an ownership claim.
        if (!this.verifyGuestCheckoutToken(guestCheckoutToken, booking.id, authorizationTime)) {
          throw new BookingError(403, 'BOOKING_FORBIDDEN', 'Không có quyền hủy lượt giữ ghế này.');
        }
      }
      if (booking.status !== 'pending') {
        throw new BookingError(409, 'BOOKING_NOT_PENDING', 'Booking không còn trong trạng thái giữ ghế.');
      }

      const heldSeats = await trx('showtime_seats')
        .where({ held_by_booking_id: booking.id })
        .forUpdate()
        .orderBy('id', 'asc')
        .select(['id', 'status', 'hold_expires_at']);
      const { now } = await trx.select(trx.raw('clock_timestamp() as now')).first();
      if (heldSeats.length === 0 || heldSeats.some((seat) => !isActiveHeldSeat(seat, now))) {
        throw new BookingError(409, 'BOOKING_HOLD_EXPIRED', 'Thời gian giữ ghế đã hết hạn.');
      }

      await releaseHeldSeatRows(trx, heldSeats.map((seat) => seat.id));
      await trx('bookings')
        .where({ id: booking.id, status: 'pending' })
        .update({ status: 'cancelled', updated_at: trx.fn.now() });

      return { data: { bookingId: booking.id, status: 'cancelled', releasedSeatCount: heldSeats.length } };
    });
  }

  async listProducts() {
    return this.db('products')
      .where({ is_active: true })
      .orderBy('name', 'asc')
      .select(['id', 'name', 'price_vnd', 'image_url', 'description']);
  }
}
