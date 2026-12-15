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
        description: product.description ?? null,
      })),
    };
  }

  static maskEmail(email) {
    if (!email || !email.includes('@')) return null;
    const [local, domain] = email.split('@');
    const visibleLength = local.length <= 1 ? 0 : local.length <= 3 ? 1 : 2;
    const visible = local.slice(0, visibleLength);
    return `${visible}${'*'.repeat(Math.max(1, local.length - visibleLength))}@${domain}`;
  }

  serializeBooking(row, { includeContact = false } = {}) {
    const seats = (row.seats || []).map((seat) => ({
      label: `${seat.row_label}${seat.seat_number}`,
      seatType: seat.seat_type,
      unitPriceVnd: Number(seat.unit_price_vnd || 0),
    }));
    const items = (row.items || []).map((item) => ({
      name: item.product_name,
      quantity: Number(item.quantity || 0),
      unitPriceVnd: Number(item.unit_price_vnd || 0),
    }));
    const ticketByStatus = { valid: 0, used: 0, cancelled: 0 };
    for (const ticket of row.tickets || []) {
      if (Object.hasOwn(ticketByStatus, ticket.status)) {
        ticketByStatus[ticket.status] += 1;
      }
    }
    return {
      bookingId: row.booking_id,
      referenceCode: row.reference_code,
      status: row.status,
      totalAmountVnd: Number(row.total_amount_vnd || 0),
      createdAt: new Date(row.created_at).toISOString(),
      showtime: {
        showtimeId: row.showtime_id,
        startsAt: new Date(row.starts_at).toISOString(),
        movieTitle: row.movie_title,
        movieId: row.movie_id,
        posterUrl: row.poster_url,
        cinemaId: row.cinema_id,
        cinemaName: row.cinema_name,
        roomName: row.room_name,
      },
      seatCount: seats.length,
      seats,
      items,
      payment: row.payment ? {
        status: row.payment.payment_status,
        confirmationStatus: row.payment.confirmation_status || (
          row.payment.payment_status === 'refunded' ? 'refunded' : 'not_required'
        ),
      } : null,
      tickets: {
        count: (row.tickets || []).length,
        byStatus: ticketByStatus,
      },
      // Present only on the Customer detail, which loads the latest cancellation intent.
      ...(Object.hasOwn(row, 'cancellation_status')
        ? { cancellation: row.cancellation_status ? { status: row.cancellation_status } : null }
        : {}),
      ...(includeContact ? {
        customer: {
          type: row.user_id ? 'registered' : 'guest',
          displayName: row.user_id ? null : row.guest_full_name || null,
          emailMasked: BookingService.maskEmail(row.guest_email),
        },
      } : {}),
    };
  }

  resolveCinemaScope(requestedCinemaId, actor) {
    if (actor?.role === 'admin') {
      return requestedCinemaId ? [requestedCinemaId] : undefined;
    }
    if (actor?.role !== 'manager') {
      throw new BookingError(403, 'FORBIDDEN_ROLE', 'Vai trò không được phép xem booking.');
    }
    const allowedCinemaIds = actor.cinemaIds ?? (actor.cinemaId ? [actor.cinemaId] : []);
    if (!allowedCinemaIds.length) {
      throw new BookingError(
        403,
        'FORBIDDEN_CINEMA_SCOPE',
        'Tài khoản quản lý chưa được phân công cụm rạp.',
      );
    }
    if (requestedCinemaId && !allowedCinemaIds.includes(requestedCinemaId)) {
      throw new BookingError(
        403,
        'FORBIDDEN_CINEMA_SCOPE',
        'Quản lý chỉ được phép xem booking của rạp được phân công.',
      );
    }
    return requestedCinemaId ? [requestedCinemaId] : allowedCinemaIds;
  }

  async getCustomerHistory(filters, actor) {
    if (actor?.role !== 'customer' || !actor.userId) {
      throw new BookingError(403, 'FORBIDDEN_ROLE', 'Chỉ Customer được xem lịch sử booking.');
    }
    const result = await this.repository.listBookings({ ...filters, userId: actor.userId });
    return {
      data: result.rows.map((row) => this.serializeBooking(row)),
      pagination: result.pagination,
    };
  }

  async getCustomerBooking(referenceCode, actor) {
    if (actor?.role !== 'customer' || !actor.userId) {
      throw new BookingError(403, 'FORBIDDEN_ROLE', 'Chỉ Customer được xem chi tiết booking.');
    }
    const booking = await this.repository.findCustomerBooking(referenceCode, actor.userId);
    if (!booking) {
      throw new BookingError(
        404,
        'BOOKING_NOT_FOUND',
        'Không tìm thấy booking thuộc tài khoản hiện tại.',
      );
    }
    return { data: this.serializeBooking(booking) };
  }

  async getManagedBookings(filters, actor) {
    const cinemaIds = this.resolveCinemaScope(filters.cinemaId, actor);
    const result = await this.repository.listBookings({
      ...filters,
      cinemaId: undefined,
      cinemaIds,
      includeSummary: true,
    });
    const summary = {
      totalBookings: result.pagination.total,
      byStatus: {
        pending: 0,
        confirmed: 0,
        cancelled: 0,
        expired: 0,
      },
      confirmedRevenueVnd: 0,
    };
    for (const row of result.statusRows) {
      if (Object.hasOwn(summary.byStatus, row.status)) {
        summary.byStatus[row.status] = row.count;
      }
      if (row.status === 'confirmed') {
        summary.confirmedRevenueVnd = row.totalAmountVnd;
      }
    }
    return {
      data: result.rows.map((row) => this.serializeBooking(row, { includeContact: true })),
      pagination: result.pagination,
      summary,
    };
  }
}
