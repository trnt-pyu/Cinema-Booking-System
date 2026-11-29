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

  async listShowtimeSeats(showtimeId) {
    const result = await this.repository.findShowtimeWithSeatsTransaction(showtimeId);
    if (!result) {
      throw new BookingError(404, 'SHOWTIME_NOT_FOUND', 'Không tìm thấy suất chiếu.');
    }

    return {
      data: result.seats.map((seat) => ({
        seatId: seat.seat_id,
        rowLabel: seat.row_label,
        seatNumber: seat.seat_number,
        seatLabel: `${seat.row_label}${seat.seat_number}`,
        seatType: seat.seat_type,
        status: seat.status,
        amountVnd: seat.amount_vnd == null ? null : Number(seat.amount_vnd),
        couplePairId: seat.couple_pair_id ?? null,
      })),
    };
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

  async listProducts() {
    const products = await this.repository.listProducts();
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
