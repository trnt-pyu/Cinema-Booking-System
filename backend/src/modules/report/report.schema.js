import { z } from 'zod';
import { isValidCalendarDate } from '../../utils/vietnam-time.js';

const optionalCalendarDate = (field) => z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, `Định dạng ${field} phải là YYYY-MM-DD`)
  .refine(isValidCalendarDate, `${field} phải là ngày lịch hợp lệ`)
  .optional();

const dateRangeRefinement = [
  ({ fromDate, toDate }) => !fromDate || !toDate || fromDate <= toDate,
  { message: 'toDate phải lớn hơn hoặc bằng fromDate', path: ['toDate'] },
];

export const revenueReportQuerySchema = z.object({
  cinemaId: z.string().uuid('cinemaId phải là UUID hợp lệ').optional(),
  movieId: z.string().uuid('movieId phải là UUID hợp lệ').optional(),
  fromDate: optionalCalendarDate('fromDate'),
  toDate: optionalCalendarDate('toDate'),
}).refine(...dateRangeRefinement);

export const occupancyReportQuerySchema = z.object({
  cinemaId: z.string().uuid('cinemaId phải là UUID hợp lệ').optional(),
  movieId: z.string().uuid('movieId phải là UUID hợp lệ').optional(),
  fromDate: optionalCalendarDate('fromDate'),
  toDate: optionalCalendarDate('toDate'),
}).refine(...dateRangeRefinement);
