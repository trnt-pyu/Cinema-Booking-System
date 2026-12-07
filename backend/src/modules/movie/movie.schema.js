import { z } from 'zod';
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

const movieBaseSchema = z.object({
  title: z.string().trim().min(1, 'Tên phim không được để trống').max(255),
  durationMinutes: z.coerce.number().int().min(1, 'Thời lượng phim phải lớn hơn 0'),
  posterUrl: z.string().trim().max(1000).optional().nullable(),
  description: z.string().trim().optional().nullable(),
  genre: z.string().trim().max(150).optional().nullable(),
  director: z.string().trim().max(255).optional().nullable(),
  cast: z.string().trim().optional().nullable(),
  releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày công chiếu phải theo định dạng YYYY-MM-DD').optional().nullable(),
  rating: z.enum(['P', 'K', 'T13', 'T16', 'T18', 'C']),
  format: z.enum(['2D', '3D', 'IMAX']),
  language: z.string().trim().max(100),
  trailerUrl: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(['now_showing', 'coming_soon', 'ended']),
});

export const createMovieSchema = movieBaseSchema.extend({
  rating: z.enum(['P', 'K', 'T13', 'T16', 'T18', 'C']).default('P'),
  format: z.enum(['2D', '3D', 'IMAX']).default('2D'),
  language: z.string().trim().max(100).default('Phụ đề Tiếng Việt'),
  status: z.enum(['now_showing', 'coming_soon', 'ended']).default('now_showing'),
});

export const updateMovieSchema = movieBaseSchema.partial();
