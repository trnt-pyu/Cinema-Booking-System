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
      })),
    };
  }
}
