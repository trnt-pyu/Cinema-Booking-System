import { z } from 'zod';
import { isValidCalendarDate } from '../../utils/vietnam-time.js';

export const listShowtimesQuerySchema = z.object({
  cinemaId: z.string().uuid('cinemaId phải là UUID hợp lệ').optional(),
  movieId: z.string().uuid('movieId phải là UUID hợp lệ').optional(),
  date: z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Định dạng date phải là YYYY-MM-DD')
    .refine(isValidCalendarDate, 'date phải là ngày lịch hợp lệ')
    .optional(),
  status: z.enum(['draft', 'on_sale', 'started', 'completed']).default('on_sale'),
  page: z.coerce.number().int().min(1, 'page phải >= 1').default(1),
  limit: z.coerce.number().int().min(1, 'limit phải >= 1').max(100, 'limit tối đa 100').default(100),
});

export const showtimeIdParamSchema = z.object({
  id: z.string().uuid('ID suất chiếu phải là UUID hợp lệ'),
});

export const priceItemSchema = z.object({
  seatType: z.enum(['standard', 'vip', 'couple']),
  amountVnd: z.coerce.number().int().min(0, 'Giá vé không được âm'),
});

export const createShowtimeSchema = z.object({
  movieId: z.string().uuid('movieId phải là UUID hợp lệ'),
  roomId: z.string().uuid('roomId phải là UUID hợp lệ'),
  startsAt: z.string().refine((val) => !isNaN(Date.parse(val)), 'startsAt phải là chuỗi thời gian ISO-8601 hợp lệ'),
  cleaningBufferMinutes: z.coerce.number().int().min(0).max(120).default(15),
  status: z.enum(['draft', 'on_sale']).default('draft'),
  prices: z.array(priceItemSchema).optional().default([]),
});

export const updateShowtimeSchema = z.object({
  startsAt: z.string().refine((val) => !isNaN(Date.parse(val)), 'startsAt phải là chuỗi thời gian ISO-8601 hợp lệ').optional(),
  roomId: z.string().uuid('roomId phải là UUID hợp lệ').optional(),
  cleaningBufferMinutes: z.coerce.number().int().min(0).max(120).optional(),
  movieId: z.string().uuid('movieId phải là UUID hợp lệ').optional(),
});

export const updateShowtimeStatusSchema = z.object({
  status: z.enum(['draft', 'on_sale', 'started', 'completed']),
});

export const listPricesQuerySchema = z.object({
  showtimeId: z.string().uuid('showtimeId phải là UUID hợp lệ').optional(),
});

export const createPriceSchema = z.object({
  showtimeId: z.string().uuid('showtimeId phải là UUID hợp lệ'),
  seatType: z.enum(['standard', 'vip', 'couple']),
  amountVnd: z.coerce.number().int().min(0, 'Giá vé không được âm'),
});

export const updatePriceSchema = z.object({
  amountVnd: z.coerce.number().int().min(0, 'Giá vé không được âm'),
});

export const priceIdParamSchema = z.object({
  id: z.string().uuid('ID bảng giá phải là UUID hợp lệ'),
});
