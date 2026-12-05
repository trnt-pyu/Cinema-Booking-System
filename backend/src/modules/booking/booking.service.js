export class BookingError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class BookingService {
  constructor(repository) {
    this.repository = repository;
  }

  async createBooking(payload, customer = null, idempotencyKey = null) {
    if (!customer && !payload.guestInfo) {
      throw new BookingError(401, 'UNAUTHORIZED', 'Customer cần đăng nhập hoặc cung cấp guestInfo.');
    }
    if (customer && payload.guestInfo) {
      throw new BookingError(
        400,
        'VALIDATION_ERROR',
        'Customer không được gửi guestInfo.',
      );
    }

    return this.repository.createSeatHold({ ...payload, idempotencyKey }, customer);
  }

  async releaseBookingHold(bookingId, actor = {}) {
    return this.repository.releaseSeatHold(bookingId, actor);
  }

  async listCustomerBookings(userId, pagination) {
    const { bookings: rows, seats, pagination: pageInfo } = await this.repository.listCustomerBookings(userId, pagination);
    const bookings = new Map();

    for (const row of rows) {
      let booking = bookings.get(row.booking_id);
      if (!booking) {
        booking = {
          bookingId: row.booking_id,
          referenceCode: row.reference_code,
          status: row.status,
          totalAmountVnd: Number(row.total_amount_vnd),
          showtimeId: row.showtime_id,
          startsAt: new Date(row.starts_at).toISOString(),
          movieTitle: row.movie_title,
          cinemaName: row.cinema_name,
          roomName: row.room_name,
          seats: [],
        };
        bookings.set(row.booking_id, booking);
      }
    }

    for (const seat of seats) {
      bookings.get(seat.booking_id)?.seats.push(`${seat.row_label}${seat.seat_number}`);
    }

    return { data: [...bookings.values()], pagination: pageInfo };
  }

  async listProducts() {
    const products = await this.repository.listProducts();
    if (products.some((product) => (
      product.price_vnd == null
      || !Number.isInteger(Number(product.price_vnd))
      || Number(product.price_vnd) < 0
    ))) {
      throw new Error('Invalid product price');
    }
    return {
      data: products.map((product) => ({
        productId: product.id,
        name: product.name,
        priceVnd: Number(product.price_vnd),
        imageUrl: product.image_url ?? null,
      })),
    };
  }
}
