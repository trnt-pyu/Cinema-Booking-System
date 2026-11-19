import { z } from 'zod';

export const revenueReportQuerySchema = z.object({
  cinemaId: z.string().uuid('cinemaId phải là UUID hợp lệ').optional(),
  movieId: z.string().uuid('movieId phải là UUID hợp lệ').optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Định dạng fromDate phải là YYYY-MM-DD').optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Định dạng toDate phải là YYYY-MM-DD').optional(),
});

export const occupancyReportQuerySchema = z.object({
  cinemaId: z.string().uuid('cinemaId phải là UUID hợp lệ').optional(),
  movieId: z.string().uuid('movieId phải là UUID hợp lệ').optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Định dạng fromDate phải là YYYY-MM-DD').optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Định dạng toDate phải là YYYY-MM-DD').optional(),
});
