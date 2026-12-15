import { expect, it } from 'vitest';
import * as fe from './admin.schemas.js';
import * as movie from '../../../../backend/src/modules/movie/movie.schema.js';
import * as product from '../../../../backend/src/modules/product/product.schema.js';
import * as showtime from '../../../../backend/src/modules/showtime/showtime.schema.js';
import { createBookingSchemas } from '../../../../shared/validation/booking.js';
import { z } from 'zod';
import { guestSchema as formGuest } from '../booking/booking.schemas.js';
import { guestSchema as backendGuest } from '../../../../backend/src/modules/booking/booking.schema.js';

// Same shared guest factory the form adapter extends; the form's extra stricter phone format is asserted separately below.
const guestSchema = createBookingSchemas(z, { frontend: true }).guestSchema.extend({ email: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), createBookingSchemas(z, { frontend: true }).guestSchema.shape.email) });
const id = '11111111-1111-4111-8111-111111111111';
const guest = { fullName: ' An ', email: 'an@example.com', phone: ' 12345678 ' };
const film = { title: ' Film ', durationMinutes: '1' };
const combo = { name: ' Combo ', priceVnd: 0, imageUrl: '', description: '' };
const screening = { movieId: id, roomId: id, startsAt: '2026-01-01T12:00:00Z' };
const price = { seatType: 'vip', amountVnd: '0' };
const cases = [
  [guestSchema, backendGuest, guest, true],
  [guestSchema, backendGuest, { ...guest, phone: '1234567' }, false],
  [guestSchema, backendGuest, { ...guest, phone: 'x'.repeat(20) }, true],
  [guestSchema, backendGuest, { ...guest, phone: 'x'.repeat(21) }, false],
  [guestSchema, backendGuest, { ...guest, email: 'bad' }, false],
  [fe.createMovieSchema, movie.createMovieSchema, film, true],
  [fe.createMovieSchema, movie.createMovieSchema, { ...film, title: 'a'.repeat(256) }, false],
  [fe.createMovieSchema, movie.createMovieSchema, { ...film, durationMinutes: 0 }, false],
  [fe.createMovieSchema, movie.createMovieSchema, { ...film, rating: 'bad' }, false],
  [fe.updateMovieSchema, movie.updateMovieSchema, { releaseDate: 'wrong' }, false],
  [fe.createProductSchema, product.createProductSchema, combo, true],
  [fe.createProductSchema, product.createProductSchema, { ...combo, priceVnd: 2147483647 }, true],
  [fe.createProductSchema, product.createProductSchema, { ...combo, priceVnd: 2147483648 }, false],
  [fe.createProductSchema, product.createProductSchema, { ...combo, imageUrl: 'ftp://example.com' }, false],
  [fe.updateProductSchema, product.updateProductSchema, { description: 'a'.repeat(501) }, false],
  [fe.createShowtimeSchema, showtime.createShowtimeSchema, screening, true],
  [fe.createShowtimeSchema, showtime.createShowtimeSchema, { ...screening, cleaningBufferMinutes: 120 }, true],
  [fe.createShowtimeSchema, showtime.createShowtimeSchema, { ...screening, cleaningBufferMinutes: 121 }, false],
  [fe.createShowtimeSchema, showtime.createShowtimeSchema, { ...screening, startsAt: 'bad' }, false],
  [fe.updateShowtimeStatusSchema, showtime.updateShowtimeStatusSchema, { status: 'unknown' }, false],
  [fe.priceItemSchema, showtime.priceItemSchema, price, true],
  [fe.priceItemSchema, showtime.priceItemSchema, { ...price, amountVnd: -1 }, false],
  [fe.createPriceSchema, showtime.createPriceSchema, { ...price, showtimeId: id }, true],
  [fe.createPriceSchema, showtime.createPriceSchema, { ...price, seatType: 'other', showtimeId: id }, false],
  [fe.updatePriceSchema, showtime.updatePriceSchema, { amountVnd: 1.5 }, false],
];
it.each(cases)('parses shared payload %# identically', (front, back, input, expected) => {
  const a = front.safeParse(input);
  const b = back.safeParse(input);
  expect(a.success).toBe(expected);
  expect(b.success).toBe(expected);
  if (a.success && b.success) expect(a.data).toEqual(b.data);
});

it.each([
  [{ rowLabel: ' A ', seatNumber: '1', seatType: 'standard' }, true],
  [{ rowLabel: '12345678', seatNumber: 2147483647, seatType: 'vip' }, true],
  [{ rowLabel: '123456789', seatNumber: 1, seatType: 'standard' }, false],
  [{ rowLabel: 'A', seatNumber: 0, seatType: 'standard' }, false],
])('parses seat payload %# consistently', async (seat, expected) => {
  const { seatSchema } = await import('../cinema/cinema.schemas.js');
  const { replaceSeatsSchema } = await import('../../../../backend/src/modules/cinema/cinema.schema.js');
  const a = seatSchema.safeParse(seat);
  const b = replaceSeatsSchema.safeParse({ seats: [seat] });
  expect(a.success).toBe(expected);
  expect(b.success).toBe(expected);
  if (a.success && b.success) expect(a.data).toEqual(b.data.seats[0]);
});

it('the guest form keeps its stricter Vietnamese phone format on top of the shared server rule', () => {
  expect(formGuest.safeParse({ ...guest, phone: '0912345678' }).success).toBe(true);
  expect(formGuest.safeParse({ ...guest, phone: '12345678' }).success).toBe(false);
  expect(backendGuest.safeParse({ ...guest, phone: '12345678' }).success).toBe(true);
});
