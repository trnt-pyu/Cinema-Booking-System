import { z } from 'zod';
import { createPriceSchemas } from '../../../../shared/validation/price.js';
import { createShowtimeSchemas } from '../../../../shared/validation/showtime.js';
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

export const { priceItemSchema, createPriceSchema, updatePriceSchema } = createPriceSchemas(z);
export const { createShowtimeSchema, updateShowtimeSchema, updateShowtimeStatusSchema } = createShowtimeSchemas(z, priceItemSchema);

export const listPricesQuerySchema = z.object({
  showtimeId: z.string().uuid('showtimeId phải là UUID hợp lệ').optional(),
});

export const priceIdParamSchema = z.object({
  id: z.string().uuid('ID bảng giá phải là UUID hợp lệ'),
});
