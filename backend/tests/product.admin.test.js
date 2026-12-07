import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  listAdminProductsQuerySchema,
  createProductSchema,
  updateProductSchema,
  productIdParamSchema,
} from '../src/modules/product/product.schema.js';
import { ProductService } from '../src/modules/product/product.service.js';
import { ProductRepository } from '../src/modules/product/product.repository.js';
import { BookingRepository, calculateLockedTotals } from '../src/modules/booking/booking.repository.js';
import { authTestDatabase, TEST_JWT_SECRET, bearer } from './helpers/auth-token.js';

const adminAuth = bearer({ role: 'admin' });
const managerAuth = bearer({ role: 'manager', cinemaId: '11111111-1111-4111-8111-111111111111' });
const staffAuth = bearer({ role: 'staff', cinemaId: '11111111-1111-4111-8111-111111111111' });
const customerAuth = bearer({ role: 'customer' });

describe('Product/Combo Admin Schemas', () => {
  it('validates listAdminProductsQuerySchema defaults, bounds, and strictness', () => {
    const defaults = listAdminProductsQuerySchema.parse({});
    expect(defaults).toEqual({ page: 1, limit: 20 });

    const parsed = listAdminProductsQuerySchema.parse({
      page: '2',
      limit: '50',
      q: '  bắp  ',
      isActive: 'false',
    });
    expect(parsed).toEqual({ page: 2, limit: 50, q: 'bắp', isActive: false });

    expect(listAdminProductsQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(listAdminProductsQuerySchema.safeParse({ isActive: 'maybe' }).success).toBe(false);
    expect(listAdminProductsQuerySchema.safeParse({ extra: 'nope' }).success).toBe(false);
  });

  it('validates createProductSchema constraints and rejects unsafe URLs or negative prices', () => {
    const valid = createProductSchema.parse({
      name: '  Combo Gia Đình  ',
      priceVnd: 0,
      imageUrl: 'https://cdn.example.com/combo.png',
      description: '2 bắp + 4 nước',
    });
    expect(valid).toEqual({
      name: 'Combo Gia Đình',
      priceVnd: 0,
      imageUrl: 'https://cdn.example.com/combo.png',
      description: '2 bắp + 4 nước',
      isActive: true,
    });

    expect(createProductSchema.parse({
      name: 'Combo Không Ảnh',
      priceVnd: 50000,
      imageUrl: '   ',
      description: '',
    })).toEqual({
      name: 'Combo Không Ảnh',
      priceVnd: 50000,
      imageUrl: null,
      description: null,
      isActive: true,
    });

    expect(createProductSchema.safeParse({ name: '   ', priceVnd: 50000 }).success).toBe(false);
    expect(createProductSchema.safeParse({ name: 'Combo', priceVnd: -1 }).success).toBe(false);
    expect(createProductSchema.safeParse({ name: 'Combo', priceVnd: 50000.5 }).success).toBe(false);
    expect(createProductSchema.safeParse({ name: 'Combo', priceVnd: 2147483648 }).success).toBe(false);
    expect(createProductSchema.safeParse({
      name: 'Combo',
      priceVnd: 50000,
      imageUrl: 'javascript:alert(1)',
    }).success).toBe(false);
    expect(createProductSchema.safeParse({
      name: 'Combo',
      priceVnd: 50000,
      unknownField: true,
    }).success).toBe(false);
  });

  it('validates updateProductSchema and productIdParamSchema', () => {
    expect(updateProductSchema.parse({ priceVnd: 85000, isActive: false })).toEqual({
      priceVnd: 85000,
      isActive: false,
    });
    expect(updateProductSchema.parse({ imageUrl: '', description: '  ' })).toEqual({
      imageUrl: null,
      description: null,
    });
    expect(updateProductSchema.safeParse({ priceVnd: -10 }).success).toBe(false);
    expect(updateProductSchema.safeParse({ unknown: 1 }).success).toBe(false);

    expect(productIdParamSchema.safeParse({ id: 'ffffffff-ffff-4fff-8fff-fffffffffff1' }).success).toBe(true);
    expect(productIdParamSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
  });
});

describe('Admin Product HTTP API (/api/v1/admin/products)', () => {
  let app;
  let mockRepo;
  const unusedId = 'ffffffff-ffff-4fff-8fff-fffffffffff1';
  const usedId = 'ffffffff-ffff-4fff-8fff-fffffffffff2';

  beforeEach(() => {
    const items = [
      {
        id: unusedId,
        name: 'Combo bắp nước đơn',
        price_vnd: 79000,
        image_url: 'https://cdn.example.com/single.png',
        description: '1 bắp + 1 nước',
        is_active: true,
        used_in_bookings: 0,
        created_at: new Date('2026-12-01T00:00:00Z'),
        updated_at: new Date('2026-12-01T00:00:00Z'),
      },
      {
        id: usedId,
        name: 'Combo bắp nước đôi',
        price_vnd: 129000,
        image_url: null,
        description: null,
        is_active: false,
        used_in_bookings: 4,
        created_at: new Date('2026-12-01T00:00:00Z'),
        updated_at: new Date('2026-12-02T00:00:00Z'),
      },
    ];

    mockRepo = {
      async findMany({ page = 1, limit = 20, q, isActive }) {
        let rows = [...items];
        if (q) {
          rows = rows.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
        }
        if (typeof isActive === 'boolean') {
          rows = rows.filter((p) => p.is_active === isActive);
        }
        const total = rows.length;
        const offset = (page - 1) * limit;
        return { rows: rows.slice(offset, offset + limit), total };
      },
      async findById(id) {
        return items.find((p) => p.id === id) || null;
      },
      async create(payload) {
        const created = {
          id: 'ffffffff-ffff-4fff-8fff-fffffffffff3',
          ...payload,
          used_in_bookings: 0,
          created_at: new Date('2026-12-06T00:00:00Z'),
          updated_at: new Date('2026-12-06T00:00:00Z'),
        };
        items.push(created);
        return created;
      },
      async update(id, payload) {
        const idx = items.findIndex((p) => p.id === id);
        if (idx === -1) return null;
        items[idx] = { ...items[idx], ...payload, updated_at: new Date('2026-12-06T01:00:00Z') };
        return items[idx];
      },
      async countBookingReferences(id) {
        const item = items.find((p) => p.id === id);
        return item ? item.used_in_bookings : 0;
      },
      async delete(id) {
        const idx = items.findIndex((p) => p.id === id);
        if (idx === -1) return 0;
        items.splice(idx, 1);
        return 1;
      },
    };

    app = createApp({ database: authTestDatabase() });
    app.locals.jwtSecret = TEST_JWT_SECRET;
    app.set('productService', new ProductService(mockRepo));
  });

  it('rejects unauthenticated and non-admin requests with 401 and 403', async () => {
    const unauth = await request(app).get('/api/v1/admin/products');
    expect(unauth.status).toBe(401);
    expect(unauth.headers['cache-control']).toBe('no-store');

    for (const authHeader of [customerAuth, staffAuth, managerAuth]) {
      const res = await request(app)
        .get('/api/v1/admin/products')
        .set('Authorization', authHeader);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
      expect(res.headers['cache-control']).toBe('no-store');
    }

    const postForbidden = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', managerAuth)
      .send({ name: 'Combo X', priceVnd: 50000 });
    expect(postForbidden.status).toBe(403);
  });

  it('lists, filters, creates, updates, and deletes unused products for admin', async () => {
    const listRes = await request(app)
      .get('/api/v1/admin/products?isActive=true&q=đơn')
      .set('Authorization', adminAuth);
    expect(listRes.status).toBe(200);
    expect(listRes.headers['cache-control']).toBe('no-store');
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0]).toMatchObject({
      productId: unusedId,
      name: 'Combo bắp nước đơn',
      priceVnd: 79000,
      isActive: true,
      usedInBookings: 0,
    });
    expect(listRes.body.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });

    const createRes = await request(app)
      .post('/api/v1/admin/products')
      .set('Authorization', adminAuth)
      .send({
        name: 'Combo Caramel',
        priceVnd: 95000,
        description: 'Bắp caramel lớn + 1 nước',
        isActive: true,
      });
    expect(createRes.status).toBe(201);
    expect(createRes.headers['cache-control']).toBe('no-store');
    expect(createRes.body.data.name).toBe('Combo Caramel');
    expect(createRes.body.data.priceVnd).toBe(95000);

    const patchRes = await request(app)
      .patch(`/api/v1/admin/products/${unusedId}`)
      .set('Authorization', adminAuth)
      .send({ priceVnd: 85000, isActive: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.priceVnd).toBe(85000);
    expect(patchRes.body.data.isActive).toBe(false);

    const delRes = await request(app)
      .delete(`/api/v1/admin/products/${unusedId}`)
      .set('Authorization', adminAuth);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data).toEqual({ productId: unusedId, deleted: true });
  });

  it('returns 409 RESOURCE_IN_USE when deleting a product referenced by booking_items', async () => {
    const res = await request(app)
      .delete(`/api/v1/admin/products/${usedId}`)
      .set('Authorization', adminAuth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RESOURCE_IN_USE');
  });

  it('maps PostgreSQL 23503 FK race error to 409 RESOURCE_IN_USE without extra count query', async () => {
    let countCalled = false;
    mockRepo.countBookingReferences = async () => {
      countCalled = true;
      return 0;
    };
    mockRepo.delete = async () => {
      const err = new Error('foreign key violation');
      err.code = '23503';
      throw err;
    };

    const res = await request(app)
      .delete(`/api/v1/admin/products/${unusedId}`)
      .set('Authorization', adminAuth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RESOURCE_IN_USE');
    expect(countCalled).toBe(false);
  });

  it('escapes LIKE wildcard characters in ProductRepository.findMany search', async () => {
    const patterns = [];
    const subQuery = {
      whereILike(_col, pattern) {
        patterns.push(pattern);
        return subQuery;
      },
      orWhereILike(_col, pattern) {
        patterns.push(pattern);
        return subQuery;
      },
    };
    const chain = {
      where(fn) {
        if (typeof fn === 'function') fn.call(subQuery);
        return chain;
      },
      clone() { return chain; },
      count() { return chain; },
      first: async () => ({ count: 0 }),
      select() { return chain; },
      orderBy() { return chain; },
      offset() { return chain; },
      limit: async () => [],
    };
    const db = () => chain;
    db.raw = (sql) => sql;

    const repo = new ProductRepository(db);
    await repo.findMany({ q: '50%_off\\x' });
    expect(patterns).toEqual(['%50\\%\\_off\\\\x%', '%50\\%\\_off\\\\x%']);
  });

  it('returns 400 VALIDATION_ERROR and 404 RESOURCE_NOT_FOUND for invalid inputs', async () => {
    const badPatch = await request(app)
      .patch(`/api/v1/admin/products/${unusedId}`)
      .set('Authorization', adminAuth)
      .send({});
    expect(badPatch.status).toBe(400);
    expect(badPatch.body.error.code).toBe('VALIDATION_ERROR');

    const badUuid = await request(app)
      .patch('/api/v1/admin/products/not-a-uuid')
      .set('Authorization', adminAuth)
      .send({ priceVnd: 50000 });
    expect(badUuid.status).toBe(400);

    const missing = await request(app)
      .patch('/api/v1/admin/products/00000000-0000-4000-8000-000000000000')
      .set('Authorization', adminAuth)
      .send({ priceVnd: 50000 });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('fails closed with 503 when database is missing', async () => {
    const appWithoutDb = createApp({ database: undefined });
    appWithoutDb.locals.jwtSecret = TEST_JWT_SECRET;
    const res = await request(appWithoutDb)
      .get('/api/v1/admin/products')
      .set('Authorization', adminAuth);
    expect(res.status).toBe(503);
  });
});

describe('BookingRepository active product filtering', () => {
  it('queries only active products in listProducts', async () => {
    const calls = [];
    const chain = {
      where(cond) { calls.push(['where', cond]); return chain; },
      orderBy(col, dir) { calls.push(['orderBy', col, dir]); return chain; },
      async select(cols) {
        calls.push(['select', cols]);
        return [{ id: 'p1', name: 'Active Combo', price_vnd: 59000, image_url: null }];
      },
    };
    const db = (table) => {
      calls.push(['from', table]);
      return chain;
    };
    const repo = new BookingRepository(db);
    const result = await repo.listProducts();
    expect(result).toHaveLength(1);
    expect(calls).toContainEqual(['where', { is_active: true }]);
  });

  it('rejects inactive combos with 404 PRODUCT_NOT_FOUND in calculateLockedTotals', async () => {
    const calls = [];
    const trx = (table) => {
      calls.push(['from', table]);
      if (table === 'prices') {
        return {
          where() { return this; },
          whereIn() { return this; },
          orderBy() { return this; },
          forUpdate() { return this; },
          select: async () => [{ seat_type: 'standard', price_vnd: 90000 }],
        };
      }
      if (table === 'products') {
        return {
          whereIn(col, vals) { calls.push(['whereIn', col, vals]); return this; },
          where(col, val) { calls.push(['where', col, val]); return this; },
          orderBy() { return this; },
          forUpdate() { return this; },
          select: async () => [],
        };
      }
      throw new Error(`Unexpected table ${table}`);
    };

    const payload = {
      showtimeId: 'st-1',
      combos: [{ productId: '11111111-1111-4111-8111-111111111111', quantity: 1 }],
    };
    const rows = [{ seat_id: 's1', seat_type: 'standard' }];

    await expect(calculateLockedTotals(trx, payload, rows)).rejects.toMatchObject({
      status: 404,
      code: 'PRODUCT_NOT_FOUND',
    });
    expect(calls).toContainEqual(['where', 'is_active', true]);
  });
});
