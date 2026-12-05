export class ProductError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function toIsoString(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toAdminProductDto(row) {
  return {
    productId: row.id,
    name: row.name,
    priceVnd: Number(row.price_vnd),
    imageUrl: row.image_url ?? null,
    description: row.description ?? null,
    isActive: row.is_active !== false,
    usedInBookings: Number(row.used_in_bookings || 0),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function toProductDb(payload) {
  const record = {};
  if (payload.name !== undefined) record.name = payload.name;
  if (payload.priceVnd !== undefined) record.price_vnd = payload.priceVnd;
  if (payload.imageUrl !== undefined) record.image_url = payload.imageUrl;
  if (payload.description !== undefined) record.description = payload.description;
  if (payload.isActive !== undefined) record.is_active = payload.isActive;
  return record;
}

export class ProductService {
  constructor(repository) {
    this.repo = repository;
  }

  async listAdminProducts(filters = {}) {
    const page = filters.page || 1;
    const limit = filters.limit || 20;
    const { rows, total } = await this.repo.findMany({ ...filters, page, limit });
    return {
      data: rows.map(toAdminProductDto),
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async createProduct(payload) {
    const created = await this.repo.create(toProductDb(payload));
    return { data: toAdminProductDto(created) };
  }

  async updateProduct(id, payload) {
    const existing = await this.repo.findById(id);
    if (!existing) {
      throw new ProductError(404, 'RESOURCE_NOT_FOUND', 'Combo không tồn tại.');
    }
    const updated = await this.repo.update(id, toProductDb(payload));
    if (!updated) {
      throw new ProductError(404, 'RESOURCE_NOT_FOUND', 'Combo không tồn tại.');
    }
    return { data: toAdminProductDto(updated) };
  }

  async deleteProduct(id) {
    const existing = await this.repo.findById(id);
    if (!existing) {
      throw new ProductError(404, 'RESOURCE_NOT_FOUND', 'Combo không tồn tại.');
    }
    const refs = await this.repo.countBookingReferences(id);
    if (refs > 0) {
      throw new ProductError(
        409,
        'RESOURCE_IN_USE',
        'Combo đã phát sinh đơn đặt vé, không thể xóa. Hãy tạm ngừng bán thay thế.',
      );
    }
    try {
      await this.repo.delete(id);
    } catch (error) {
      if (error?.code === '23503') {
        throw new ProductError(
          409,
          'RESOURCE_IN_USE',
          'Combo đã phát sinh đơn đặt vé, không thể xóa. Hãy tạm ngừng bán thay thế.',
        );
      }
      throw error;
    }
    return { data: { productId: id, deleted: true } };
  }
}
