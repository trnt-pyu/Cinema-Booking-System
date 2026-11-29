import { z } from 'zod';

export const showtimeSeatParamSchema = z.object({
  id: z.uuid('ID suất chiếu phải là UUID hợp lệ'),
}).strict();

export const bookingIdParamSchema = z.object({
  id: z.uuid('ID booking phải là UUID hợp lệ'),
}).strict();

export const idempotencyKeySchema = z.uuid('Idempotency-Key phải là UUID hợp lệ');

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
}).strict().superRefine((value, ctx) => {
  const ids = value.combos.map((combo) => combo.productId.toLowerCase());
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['combos'],
      message: 'Sản phẩm trong đơn không được trùng.',
    });
  }
});
