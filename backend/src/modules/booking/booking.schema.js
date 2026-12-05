import { z } from 'zod';

export const bookingIdParamSchema = z.object({
  id: z.uuid('ID booking phải là UUID hợp lệ'),
}).strict();

export const customerBookingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
}).strict();

export const idempotencyKeySchema = z.uuid('Idempotency-Key phải là UUID hợp lệ')
  .transform((value) => value.toLowerCase());

export const createBookingSchema = z.object({
  showtimeId: z.uuid('ID suất chiếu phải là UUID hợp lệ'),
  seatIds: z.array(z.uuid('ID ghế phải là UUID hợp lệ')).min(1).max(20),
  combos: z.array(z.object({
    productId: z.uuid('ID sản phẩm phải là UUID hợp lệ'),
    quantity: z.number().int().min(1).max(10),
  }).strict()).max(20).optional().default([]),
  guestInfo: z.object({
    fullName: z.string().trim().min(2).max(255),
    email: z.email('Email guest không hợp lệ').max(255),
    phone: z.string().trim().min(8).max(20),
  }).strict().optional(),
}).strict().superRefine((booking, ctx) => {
  const seatIds = new Set();
  for (const [index, seatId] of booking.seatIds.entries()) {
    const normalizedSeatId = seatId.toLowerCase();
    if (seatIds.has(normalizedSeatId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['seatIds', index],
        message: 'Ghế không được xuất hiện nhiều lần.',
      });
    }
    seatIds.add(normalizedSeatId);
  }

  const productIds = new Set();
  for (const [index, combo] of booking.combos.entries()) {
    const productId = combo.productId.toLowerCase();
    if (productIds.has(productId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['combos', index, 'productId'],
        message: 'Sản phẩm không được xuất hiện nhiều lần.',
      });
    }
    productIds.add(productId);
  }
});
