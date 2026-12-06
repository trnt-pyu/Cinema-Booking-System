import { db as defaultDb } from '../../config/db.js';

export class ProductRepository {
  constructor(database = defaultDb) {
    this.db = database;
  }

  #baseSelect() {
    return [
      'p.id',
      'p.name',
      'p.price_vnd',
      'p.image_url',
      'p.description',
      'p.is_active',
      'p.created_at',
      'p.updated_at',
      this.db.raw('COALESCE((SELECT COUNT(*) FROM booking_items bi WHERE bi.product_id = p.id), 0) AS used_in_bookings'),
    ];
  }

  async findMany({ page = 1, limit = 20, q, isActive } = {}) {
    const query = this.db('products as p');

    if (q) {
      const escaped = q.replace(/[\\%_]/g, '\\$&');
      const pattern = `%${escaped}%`;
      query.where(function () {
        this.whereILike('p.name', pattern).orWhereILike('p.description', pattern);
      });
    }

    if (typeof isActive === 'boolean') {
      query.where('p.is_active', isActive);
    }

    const countResult = await query.clone().count({ count: '*' }).first();
    const total = Number(countResult?.count || 0);
    const offset = (page - 1) * limit;

    const rows = await query
      .clone()
      .select(this.#baseSelect())
      .orderBy('p.created_at', 'desc')
      .orderBy('p.name', 'asc')
      .offset(offset)
      .limit(limit);

    return { rows, total };
  }

  async findById(id) {
    return this.db('products as p')
      .where('p.id', id)
      .select(this.#baseSelect())
      .first();
  }

  async countBookingReferences(id) {
    const row = await this.db('booking_items')
      .where({ product_id: id })
      .count({ count: '*' })
      .first();
    return Number(row?.count || 0);
  }

  async create(data) {
    const [created] = await this.db('products')
      .insert(data)
      .returning(['id', 'name', 'price_vnd', 'image_url', 'description', 'is_active', 'created_at', 'updated_at']);
    return { ...created, used_in_bookings: 0 };
  }

  async update(id, data) {
    const [updated] = await this.db('products')
      .where({ id })
      .update({ ...data, updated_at: this.db.fn.now() })
      .returning(['id', 'name', 'price_vnd', 'image_url', 'description', 'is_active', 'created_at', 'updated_at']);
    if (!updated) return null;
    const usedInBookings = await this.countBookingReferences(id);
    return { ...updated, used_in_bookings: usedInBookings };
  }

  async delete(id) {
    return this.db('products').where({ id }).del();
  }
}
