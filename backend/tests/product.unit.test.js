import { describe, it, expect, vi } from 'vitest';
import { ProductService, ProductError, toAdminProductDto } from '../src/modules/product/product.service.js';
import {
  listAdminProductsQuerySchema,
  createProductSchema,
  updateProductSchema,
  productIdParamSchema,
} from '../src/modules/product/product.schema.js';

describe('ProductService & Product schemas pure unit tests (>= 8 cases)', () => {
  const sampleRow = {
    id: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
    name: 'Combo Bắp Nước Đơn',
    price_vnd: '79000',
    image_url: 'https://cdn.example.com/combo.png',
    description: '1 bắp + 1 nước',
    is_active: true,
    used_in_bookings: '3',
    created_at: new Date('2026-12-01T10:00:00Z'),
    updated_at: '2026-12-02T10:00:00Z',
  };

  it('1. maps DB product rows cleanly in toAdminProductDto with numeric coercions and ISO dates', () => {
    const dto = toAdminProductDto(sampleRow);
    expect(dto).toEqual({
      productId: sampleRow.id,
      name: 'Combo Bắp Nước Đơn',
      priceVnd: 79000,
      imageUrl: 'https://cdn.example.com/combo.png',
      description: '1 bắp + 1 nước',
      isActive: true,
      usedInBookings: 3,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-02T10:00:00.000Z',
    });
  });

  it('2. handles nullable image/description, invalid date strings, and is_active=false in toAdminProductDto', () => {
    const dto = toAdminProductDto({
      id: 'id-2',
      name: 'Combo Khuyến Mãi',
      price_vnd: 0,
      image_url: undefined,
      description: undefined,
      is_active: false,
      used_in_bookings: 0,
      created_at: 'invalid-date',
      updated_at: null,
    });
    expect(dto).toEqual({
      productId: 'id-2',
      name: 'Combo Khuyến Mãi',
      priceVnd: 0,
      imageUrl: null,
      description: null,
      isActive: false,
      usedInBookings: 0,
      createdAt: null,
      updatedAt: null,
    });
  });

  it('3. lists admin products with exact pagination metadata (including empty totalPages=0)', async () => {
    const repo = {
      findMany: vi.fn()
        .mockResolvedValueOnce({ rows: [sampleRow], total: 21 })
        .mockResolvedValueOnce({ rows: [], total: 0 }),
    };
    const service = new ProductService(repo);

    const page1 = await service.listAdminProducts({ page: 1, limit: 10, q: 'bắp' });
    expect(page1.data).toHaveLength(1);
    expect(page1.pagination).toEqual({ page: 1, limit: 10, total: 21, totalPages: 3 });

    const empty = await service.listAdminProducts({});
    expect(empty.pagination).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });
  });

  it('4. creates a product converting camelCase DTO to snake_case DB payload including 0 VND promo price', async () => {
    const repo = {
      create: vi.fn().mockResolvedValue({ ...sampleRow, price_vnd: 0, is_active: true, used_in_bookings: 0 }),
    };
    const service = new ProductService(repo);
    const created = await service.createProduct({
      name: 'Combo Miễn Phí',
      priceVnd: 0,
      imageUrl: null,
      description: 'Quà tặng thành viên',
      isActive: true,
    });
    expect(repo.create).toHaveBeenCalledWith({
      name: 'Combo Miễn Phí',
      price_vnd: 0,
      image_url: null,
      description: 'Quà tặng thành viên',
      is_active: true,
    });
    expect(created.data.priceVnd).toBe(0);
  });

  it('5. updates only provided partial fields and throws 404 RESOURCE_NOT_FOUND when product does not exist', async () => {
    const repo = {
      update: vi.fn()
        .mockResolvedValueOnce({ ...sampleRow, price_vnd: 95000, is_active: false })
        .mockResolvedValueOnce(null),
    };
    const service = new ProductService(repo);
    const updated = await service.updateProduct(sampleRow.id, { priceVnd: 95000, isActive: false });
    expect(repo.update).toHaveBeenNthCalledWith(1, sampleRow.id, { price_vnd: 95000, is_active: false });
    expect(updated.data).toMatchObject({ priceVnd: 95000, isActive: false });

    await expect(service.updateProduct('missing-id', { priceVnd: 50000 }))
      .rejects.toMatchObject({ status: 404, code: 'RESOURCE_NOT_FOUND' });
  });

  it('6. deletes an unused product cleanly when used_in_bookings is 0', async () => {
    const repo = {
      findById: vi.fn().mockResolvedValue({ ...sampleRow, used_in_bookings: 0 }),
      delete: vi.fn().mockResolvedValue(1),
    };
    const service = new ProductService(repo);
    const res = await service.deleteProduct(sampleRow.id);
    expect(res).toEqual({ data: { productId: sampleRow.id, deleted: true } });
    expect(repo.delete).toHaveBeenCalledWith(sampleRow.id);
  });

  it('7. refuses to delete a product already referenced in bookings (409 RESOURCE_IN_USE) without calling delete', async () => {
    const repo = {
      findById: vi.fn().mockResolvedValue({ ...sampleRow, used_in_bookings: 2 }),
      delete: vi.fn(),
    };
    const service = new ProductService(repo);
    await expect(service.deleteProduct(sampleRow.id))
      .rejects.toMatchObject({ status: 409, code: 'RESOURCE_IN_USE' });
    expect(repo.delete).not.toHaveBeenCalled();
  });

  it('8. translates PostgreSQL FK violation 23503 during concurrent delete into 409 RESOURCE_IN_USE and rethrows unexpected errors', async () => {
    const repo = {
      findById: vi.fn().mockResolvedValue({ ...sampleRow, used_in_bookings: 0 }),
      delete: vi.fn()
        .mockRejectedValueOnce(Object.assign(new Error('fk violation'), { code: '23503' }))
        .mockRejectedValueOnce(new Error('connection lost')),
    };
    const service = new ProductService(repo);
    await expect(service.deleteProduct(sampleRow.id)).rejects.toBeInstanceOf(ProductError);
    await expect(service.deleteProduct(sampleRow.id)).rejects.toThrow('connection lost');
  });

  it('9. rejects deleting a nonexistent product with 404 RESOURCE_NOT_FOUND', async () => {
    const repo = { findById: vi.fn().mockResolvedValue(null), delete: vi.fn() };
    const service = new ProductService(repo);
    await expect(service.deleteProduct(sampleRow.id))
      .rejects.toMatchObject({ status: 404, code: 'RESOURCE_NOT_FOUND' });
  });

  it('10. enforces strict query, param, create, and update Zod bounds for product inputs', () => {
    expect(listAdminProductsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(listAdminProductsQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(createProductSchema.safeParse({ name: 'A', priceVnd: 2147483647 }).success).toBe(true);
    expect(createProductSchema.safeParse({ name: 'A', priceVnd: 2147483648 }).success).toBe(false);
    expect(updateProductSchema.safeParse({ imageUrl: 'ftp://bad.example/img.png' }).success).toBe(false);
    expect(productIdParamSchema.safeParse({ id: sampleRow.id }).success).toBe(true);
    expect(productIdParamSchema.safeParse({ id: '123' }).success).toBe(false);
  });
});
