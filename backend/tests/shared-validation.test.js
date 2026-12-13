import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('shared validation boundary', () => {
  it.each(['auth', 'user', 'cinema', 'booking', 'movie', 'product', 'showtime', 'price'])('%s is dependency-free and browser-safe', async (name) => {
    const source = await readFile(new URL(`../../shared/validation/${name}.js`, import.meta.url), 'utf8');
    expect(source).not.toMatch(/\bimport\b|\brequire\s*\(|\bfrom\s*['"]/);
    expect(source).not.toMatch(/\bprocess\s*\.|node:|secret/i);
  });
});

it('parses guest and admin payloads with their shared factories', async () => {
  const { z } = await import('zod');
  const { createBookingSchemas } = await import('../../shared/validation/booking.js');
  const { createMovieSchemas } = await import('../../shared/validation/movie.js');
  const { createProductSchemas } = await import('../../shared/validation/product.js');
  const { createPriceSchemas } = await import('../../shared/validation/price.js');
  const { createShowtimeSchemas } = await import('../../shared/validation/showtime.js');
  const booking = await import('../src/modules/booking/booking.schema.js');
  const movie = await import('../src/modules/movie/movie.schema.js');
  const product = await import('../src/modules/product/product.schema.js');
  const showtime = await import('../src/modules/showtime/showtime.schema.js');
  const prices = createPriceSchemas(z);
  const id = '11111111-1111-4111-8111-111111111111';
  const pairs = [
    [createBookingSchemas(z).guestSchema, booking.guestSchema, [{ fullName: ' An ', email: 'a@example.com', phone: ' 12345678 ' }, { fullName: 'A', email: 'bad', phone: '1234567' }]],
    [createMovieSchemas(z).createMovieSchema, movie.createMovieSchema, [{ title: ' A ', durationMinutes: '1' }, { title: '', durationMinutes: 0 }]],
    [createProductSchemas(z).createProductSchema, product.createProductSchema, [{ name: ' A ', priceVnd: 2147483647 }, { name: 'A', priceVnd: 2147483648 }]],
    [prices.createPriceSchema, showtime.createPriceSchema, [{ showtimeId: id, seatType: 'vip', amountVnd: '0' }, { showtimeId: id, seatType: 'bad', amountVnd: -1 }]],
    [createShowtimeSchemas(z, prices.priceItemSchema).createShowtimeSchema, showtime.createShowtimeSchema, [{ movieId: id, roomId: id, startsAt: '2026-01-01T00:00:00Z', cleaningBufferMinutes: 120 }, { movieId: id, roomId: id, startsAt: 'bad', cleaningBufferMinutes: 121 }]],
  ];
  for (const [shared, adapter, inputs] of pairs) for (const input of inputs) {
    const a = shared.safeParse(input);
    const b = adapter.safeParse(input);
    expect(a.success).toBe(b.success);
    if (a.success && b.success) expect(a.data).toEqual(b.data);
  }
});
