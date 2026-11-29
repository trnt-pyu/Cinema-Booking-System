import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { Buffer } from 'node:buffer';
import { BookingError } from './booking.service.js';

const HOLD_TTL_SECONDS = 10 * 60;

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

function requestToken(bookingId, expiresAt) {
  const secret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
  if (!secret) {
    throw new BookingError(503, 'BOOKING_ACCESS_UNAVAILABLE', 'Guest checkout chưa được cấu hình.');
  }
  const raw = `${bookingId.toLowerCase()}.${Math.floor(new Date(expiresAt).getTime() / 1000)}.payment:process`;
  return `${raw}.${createHmac('sha256', secret).update(raw).digest('base64url')}`;
}

function verifyGuestToken(token, bookingId) {
  const secret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
  if (!secret || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [tokenBookingId, expiresAtRaw, scope, signature] = parts;
  if (
    tokenBookingId.toLowerCase() !== bookingId.toLowerCase()
    || scope !== 'payment:process'
    || !/^\d+$/.test(expiresAtRaw)
    || Number(expiresAtRaw) <= Math.floor(Date.now() / 1000)
  ) return false;

  const raw = `${tokenBookingId}.${expiresAtRaw}.${scope}`;
  const expected = createHmac('sha256', secret).update(raw).digest();
  let actual;
  try {
    actual = Buffer.from(signature, 'base64url');
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function bookingResult(booking, holdExpiresAt, seatCount, guestCheckoutToken) {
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
        Math.min(HOLD_TTL_SECONDS, Math.ceil((expiresAt.getTime() - Date.now()) / 1000)),
      ),
      seatCount,
      guestCheckoutToken,
    },
  };
}

export class BookingRepository {
  constructor(db) {
    this.db = db;
  }

  async releaseExpiredHolds(trx, showtimeId = null) {
    let query = trx('showtime_seats')
      .where({ status: 'held' })
      .where('hold_expires_at', '<=', trx.fn.now())
      .whereNotNull('held_by_booking_id');
    if (showtimeId) query = query.where({ showtime_id: showtimeId });

    const expired = await query
      .forUpdate()
      .orderBy('id', 'asc')
      .select(['id', 'held_by_booking_id']);
    const bookingIds = [...new Set(expired.map((row) => row.held_by_booking_id))];
    if (expired.length === 0) return 0;

    await trx('showtime_seats')
      .whereIn('id', expired.map((row) => row.id))
      .where({ status: 'held' })
      .where('hold_expires_at', '<=', trx.fn.now())
      .update({
        status: 'available',
        hold_expires_at: null,
        held_by_booking_id: null,
      });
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

  async findShowtimeWithSeats(showtimeId, trx = null) {
    const db = trx || this.db;
    const showtime = await db('showtimes as sh')
      .join('rooms as r', 'r.id', 'sh.room_id')
      .where('sh.id', showtimeId)
      .first(
        'sh.id',
        'sh.status',
        'sh.room_id',
        'r.name as room_name',
      );

    if (!showtime) return null;

    await this.releaseExpiredHolds(db, showtimeId);

    const seats = await db('showtime_seats as ss')
      .join('seats as s', 's.id', 'ss.seat_id')
      .leftJoin('prices as p', function joinPrice() {
        this.on('p.showtime_id', '=', 'ss.showtime_id')
          .andOn('p.seat_type', '=', 's.seat_type');
      })
      .where('ss.showtime_id', showtimeId)
      .orderBy('s.row_label', 'asc')
      .orderBy('s.seat_number', 'asc')
      .select(
        's.id as seat_id',
        's.row_label',
        's.seat_number',
        's.seat_type',
        's.couple_pair_id',
        'ss.status',
        'p.amount_vnd',
      );

    return { showtime, seats };
  }

  async findShowtimeWithSeatsTransaction(showtimeId) {
    return this.db.transaction((trx) => this.findShowtimeWithSeats(showtimeId, trx));
  }

  async createSeatHold(payload, customer) {
    return this.db.transaction(async (trx) => {
      const idempotencyKey = payload.idempotencyKey || null;
      if (idempotencyKey) {
        await trx.raw(
          'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
          [idempotencyKey],
        );
      }

      const showtime = await trx('showtimes').where({ id: payload.showtimeId }).forUpdate().first();
      if (!showtime) {
        throw new BookingError(404, 'SHOWTIME_NOT_FOUND', 'Không tìm thấy suất chiếu.');
      }
      if (!['on_sale', 'started'].includes(showtime.status)) {
        throw new BookingError(409, 'SHOWTIME_NOT_OPEN', 'Suất chiếu không mở để đặt vé.');
      }

      const uniqueSeatIds = [...new Set(payload.seatIds.map((id) => id.toLowerCase()))];
      if (uniqueSeatIds.length !== payload.seatIds.length) {
        throw new BookingError(400, 'VALIDATION_ERROR', 'Danh sách ghế có ID trùng.');
      }

      const fingerprint = fingerprintPayload(payload, customer);
      if (idempotencyKey) {
        const existing = await trx('bookings')
          .where({ hold_idempotency_key: idempotencyKey })
          .forUpdate()
          .first();
        if (existing) {
          if (existing.hold_request_fingerprint !== fingerprint) {
            throw new BookingError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key đã được dùng cho yêu cầu khác.');
          }
          if (existing.status !== 'pending') {
            throw new BookingError(409, 'BOOKING_NOT_PENDING', 'Booking không còn trong thời gian giữ ghế.');
          }
          const heldSeats = await trx('showtime_seats')
            .where({ held_by_booking_id: existing.id, status: 'held' })
            .forUpdate()
            .orderBy('hold_expires_at', 'desc')
            .select(['hold_expires_at']);
          if (
            heldSeats.length !== uniqueSeatIds.length
            || !heldSeats[0]?.hold_expires_at
            || new Date(heldSeats[0].hold_expires_at).getTime() <= Date.now()
          ) {
            throw new BookingError(409, 'BOOKING_HOLD_EXPIRED', 'Thời gian giữ ghế đã hết hạn.');
          }
          return bookingResult(
            existing,
            heldSeats[0].hold_expires_at,
            heldSeats.length,
            customer ? null : requestToken(existing.id, heldSeats[0].hold_expires_at),
          );
        }
      }

      await this.releaseExpiredHolds(trx, payload.showtimeId);
      const rows = await trx('showtime_seats as ss')
        .join('seats as s', 's.id', 'ss.seat_id')
        .where('ss.showtime_id', payload.showtimeId)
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
        .orderBy('s.id', 'asc');

      if (rows.length !== uniqueSeatIds.length) {
        throw new BookingError(404, 'SEAT_NOT_FOUND', 'Một hoặc nhiều ghế không thuộc suất chiếu.');
      }

      for (const row of rows) {
        const expired = row.status === 'held'
          && (!row.hold_expires_at || new Date(row.hold_expires_at).getTime() <= Date.now());
        if (expired) continue;
        if (row.status !== 'available') {
          throw new BookingError(409, 'SEAT_ALREADY_HELD', 'Ghế đã được giữ hoặc đã bán.');
        }
      }

      for (const row of rows) {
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

      const seatTypes = [...new Set(rows.map((row) => row.seat_type))];
      const prices = await trx('prices')
        .where({ showtime_id: payload.showtimeId })
        .whereIn('seat_type', seatTypes)
        .forUpdate()
        .select(['seat_type', 'amount_vnd']);
      const priceBySeatType = new Map(
        prices.map((price) => [price.seat_type, Number(price.amount_vnd)]),
      );
      if (seatTypes.some((seatType) => !priceBySeatType.has(seatType))) {
        throw new BookingError(
          409,
          'SEAT_PRICE_NOT_CONFIGURED',
          'Một hoặc nhiều ghế chưa có giá.',
        );
      }

      const combos = [];
      const requestedCombos = payload.combos || [];
      if (requestedCombos.length > 0) {
        const quantities = new Map();
        for (const combo of requestedCombos) {
          quantities.set(combo.productId, (quantities.get(combo.productId) || 0) + combo.quantity);
        }
        const products = await trx('products')
          .whereIn('id', [...quantities.keys()])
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
      const totalAmountVnd = rows.reduce(
        (sum, row) => sum + priceBySeatType.get(row.seat_type),
        0,
      )
        + combos.reduce((sum, combo) => sum + combo.quantity * Number(combo.unit_price_vnd), 0);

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

      const holdExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
      for (const row of rows) {
        await trx('showtime_seats').where({ id: row.id }).update({
          status: 'held',
          held_by_booking_id: booking.id,
          hold_expires_at: holdExpiresAt,
        });
        await trx('booking_seats').insert({
          booking_id: booking.id,
          showtime_seat_id: row.id,
          unit_price_vnd: priceBySeatType.get(row.seat_type),
        });
      }

      if (combos.length > 0) {
        await trx('booking_items').insert(
          combos.map((combo) => ({ ...combo, booking_id: booking.id })),
        );
      }

      return bookingResult(
        booking,
        holdExpiresAt,
        rows.length,
        customer ? null : requestToken(booking.id, holdExpiresAt),
      );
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
      if (customer) {
        if (!booking.user_id || booking.user_id.toLowerCase() !== customer.userId.toLowerCase()) {
          throw new BookingError(403, 'BOOKING_FORBIDDEN', 'Bạn không sở hữu lượt giữ ghế này.');
        }
      } else if (
        booking.user_id
        || !verifyGuestToken(guestCheckoutToken, booking.id)
      ) {
        throw new BookingError(403, 'BOOKING_FORBIDDEN', 'Không có quyền hủy lượt giữ ghế này.');
      }
      if (booking.status !== 'pending') {
        throw new BookingError(409, 'BOOKING_NOT_PENDING', 'Booking không còn trong trạng thái giữ ghế.');
      }

      const heldSeats = await trx('showtime_seats')
        .where({ held_by_booking_id: booking.id })
        .forUpdate()
        .orderBy('id', 'asc')
        .select(['id', 'status', 'hold_expires_at']);
      if (
        heldSeats.length === 0
        || heldSeats.some((seat) => (
          seat.status !== 'held'
          || !seat.hold_expires_at
          || new Date(seat.hold_expires_at).getTime() <= Date.now()
        ))
      ) {
        await this.releaseExpiredHolds(trx);
        throw new BookingError(409, 'BOOKING_HOLD_EXPIRED', 'Thời gian giữ ghế đã hết hạn.');
      }

      await trx('showtime_seats')
        .where({ held_by_booking_id: booking.id, status: 'held' })
        .update({
          status: 'available',
          held_by_booking_id: null,
          hold_expires_at: null,
        });
      await trx('bookings')
        .where({ id: booking.id, status: 'pending' })
        .update({ status: 'cancelled', updated_at: trx.fn.now() });

      return { data: { bookingId: booking.id, status: 'cancelled', releasedSeatCount: heldSeats.length } };
    });
  }

  async listProducts() {
    return this.db('products')
      .orderBy('name', 'asc')
      .select(['id', 'name', 'price_vnd', 'image_url']);
  }
}
