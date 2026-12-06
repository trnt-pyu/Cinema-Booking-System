import { z } from 'zod';
import { isValidCalendarDate } from '../../utils/vietnam-time.js';

export const bookingIdParamSchema = z.object({
  id: z.uuid('ID booking phải là UUID hợp lệ'),
}).strict();

export const bookingReferenceParamSchema = z.object({
  referenceCode: z.string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,80}$/, 'Mã booking không hợp lệ'),
}).strict();

export const idempotencyKeySchema = z.uuid('Idempotency-Key phải là UUID hợp lệ')
  .transform((value) => value.toLowerCase());

export const cancelBookingBodySchema = z.union([
  z.object({
    lookupId: z.uuid('lookupId phải là UUID hợp lệ'),
    code: z.string().regex(/^\d{6}$/, 'Mã xác minh phải gồm 6 chữ số'),
  }).strict(),
  z.object({}).strict(),
]);

const optionalCalendarDate = (field) => z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, `Định dạng ${field} phải là YYYY-MM-DD`)
  .refine(isValidCalendarDate, `${field} phải là ngày lịch hợp lệ`)
  .optional();

const bookingListFilters = {
  status: z.enum(['pending', 'confirmed', 'cancelled', 'expired']).optional(),
  cinemaId: z.uuid('cinemaId phải là UUID hợp lệ').optional(),
  fromDate: optionalCalendarDate('fromDate'),
  toDate: optionalCalendarDate('toDate'),
  query: z.string().trim().max(80).optional().transform((value) => value || undefined),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

function validateDateRange(schema) {
  return schema.superRefine((filters, ctx) => {
    if (filters.fromDate && filters.toDate && filters.fromDate > filters.toDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['toDate'],
        message: 'toDate phải bằng hoặc sau fromDate',
      });
    }
  });
}

export const customerBookingHistoryQuerySchema = validateDateRange(z.object({
  status: bookingListFilters.status,
  fromDate: bookingListFilters.fromDate,
  toDate: bookingListFilters.toDate,
  page: bookingListFilters.page,
  limit: bookingListFilters.limit,
}).strict());

export const adminBookingListQuerySchema = validateDateRange(z.object({
  ...bookingListFilters,
  sortBy: z.enum([
    'createdAt',
    'startsAt',
    'status',
    'totalAmountVnd',
    'referenceCode',
  ]).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
}).strict());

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
