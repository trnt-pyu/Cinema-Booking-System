import { randomUUID } from 'node:crypto';
import { BookingError } from './booking.service.js';
import {
  createGuestCheckoutToken,
  isGuestCheckoutTokenSecretConfigured,
} from '../payment/guest-checkout-token.js';

export class BookingRepository {
  constructor(db) {
    this.db = db;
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

    await db('showtime_seats')
      .where({ showtime_id: showtimeId, status: 'held' })
      .where('hold_expires_at', '<=', db.fn.now())
      .update({
        status: 'available',
        hold_expires_at: null,
        held_by_booking_id: null,
      });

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
        if (!partner || partner.seat_type !== 'couple') {
          throw new BookingError(400, 'VALIDATION_ERROR', 'Ghế đôi không có cặp hợp lệ.');
        }
      }

      const prices = await trx('prices')
        .where({ showtime_id: payload.showtimeId })
        .whereIn('seat_type', [...new Set(rows.map((row) => row.seat_type))]);
      const priceBySeatType = new Map(prices.map((price) => [price.seat_type, Number(price.amount_vnd)]));
      for (const row of rows) {
        if (!priceBySeatType.has(row.seat_type)) {
          throw new BookingError(409, 'SEAT_PRICE_NOT_FOUND', `Chưa cấu hình giá cho ghế ${row.seat_type}.`);
        }
      }

      const comboItems = [];
      if (payload.combos.length) {
        const productIds = payload.combos.map((combo) => combo.productId);
        const products = await trx('products').whereIn('id', productIds);
        const productById = new Map(products.map((product) => [product.id, product]));
        for (const combo of payload.combos) {
          const product = productById.get(combo.productId);
          if (!product) {
            throw new BookingError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm đã chọn.');
          }
          comboItems.push({
            productId: product.id,
            quantity: combo.quantity,
            unitPriceVnd: Number(product.price_vnd),
          });
        }
      }

      const [booking] = await trx('bookings').insert({
        showtime_id: payload.showtimeId,
        user_id: customer?.userId || null,
        reference_code: `BK-${randomUUID().toUpperCase()}`,
        guest_email: customer ? null : payload.guestInfo.email,
        guest_full_name: customer ? null : payload.guestInfo.fullName,
        guest_phone: customer ? null : payload.guestInfo.phone,
        status: 'pending',
        total_amount_vnd: 0,
      }).returning(['id', 'reference_code']);

      const holdExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
      let seatTotalVnd = 0;
      for (const row of rows) {
        const expired = row.status === 'held'
          && (!row.hold_expires_at || new Date(row.hold_expires_at).getTime() <= Date.now());
        if (expired) {
          await trx('showtime_seats').where({ id: row.id }).update({
            status: 'available',
            held_by_booking_id: null,
            hold_expires_at: null,
          });
        }
        await trx('showtime_seats').where({ id: row.id }).update({
          status: 'held',
          held_by_booking_id: booking.id,
          hold_expires_at: holdExpiresAt,
        });
        const unitPriceVnd = priceBySeatType.get(row.seat_type);
        seatTotalVnd += unitPriceVnd;
        await trx('booking_seats').insert({
          booking_id: booking.id,
          showtime_seat_id: row.id,
          unit_price_vnd: unitPriceVnd,
        });
      }

      const comboTotalVnd = comboItems.reduce(
        (sum, item) => sum + item.unitPriceVnd * item.quantity,
        0,
      );
      const totalAmountVnd = seatTotalVnd + comboTotalVnd;
      await trx('bookings').where({ id: booking.id }).update({ total_amount_vnd: totalAmountVnd });
      for (const item of comboItems) {
        await trx('booking_items').insert({
          booking_id: booking.id,
          product_id: item.productId,
          quantity: item.quantity,
          unit_price_vnd: item.unitPriceVnd,
        });
      }

      let guestCheckoutToken = null;
      if (!customer) {
        const secret = process.env.BOOKING_ACCESS_TOKEN_SECRET;
        if (!isGuestCheckoutTokenSecretConfigured(secret)) {
          throw new BookingError(
            503,
            'GUEST_CHECKOUT_NOT_CONFIGURED',
            'Guest checkout chưa được cấu hình.',
          );
        }
        guestCheckoutToken = createGuestCheckoutToken({
          bookingId: booking.id,
          expiresAt: holdExpiresAt,
        }, secret);
      }

      return {
        data: {
          bookingId: booking.id,
          referenceCode: booking.reference_code,
          status: 'pending',
          totalAmountVnd,
          holdExpiresAt: holdExpiresAt.toISOString(),
          holdRemainingSeconds: 600,
          guestCheckoutToken,
        },
      };
    });
  }
}
