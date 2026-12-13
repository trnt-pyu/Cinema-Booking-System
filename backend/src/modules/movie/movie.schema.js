import { z } from 'zod';
import { createMovieSchemas } from '../../../../shared/validation/movie.js';
import { isValidCalendarDate } from '../../utils/vietnam-time.js';

export const listMoviesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  status: z.enum(['now_showing', 'coming_soon', 'ended']).optional(),
  genre: z.string().trim().min(1).optional(),
  format: z.enum(['2D', '3D', 'IMAX']).optional(),
  cinemaId: z.string().uuid('cinemaId phải là UUID hợp lệ').optional(),
  date: z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Định dạng date phải là YYYY-MM-DD')
    .refine(isValidCalendarDate, 'date phải là ngày lịch hợp lệ')
    .optional(),
  timeSlot: z.enum(['morning', 'afternoon', 'evening']).optional(),
  q: z.string().trim().min(1).optional(),
});

export const searchMoviesQuerySchema = z.object({
  q: z.string().trim().min(1, 'Từ khóa tìm kiếm không được để trống'),
  limit: z.coerce.number().int().min(1).max(20).default(5),
});

export const movieIdParamSchema = z.object({
  id: z.string().uuid('ID phim phải là UUID hợp lệ'),
});

export const { createMovieSchema, updateMovieSchema } = createMovieSchemas(z);
