export function createShowtimeSchemas(z, priceItemSchema) {
const createShowtimeSchema = z.object({
  movieId: z.string().uuid('movieId phải là UUID hợp lệ'),
  roomId: z.string().uuid('roomId phải là UUID hợp lệ'),
  startsAt: z.string().refine((val) => !isNaN(Date.parse(val)), 'startsAt phải là chuỗi thời gian ISO-8601 hợp lệ'),
  cleaningBufferMinutes: z.coerce.number().int().min(0).max(120).default(15),
  status: z.enum(['draft', 'on_sale']).default('draft'),
  prices: z.array(priceItemSchema).optional().default([]),
});

const updateShowtimeSchema = z.object({
  startsAt: z.string().refine((val) => !isNaN(Date.parse(val)), 'startsAt phải là chuỗi thời gian ISO-8601 hợp lệ').optional(),
  roomId: z.string().uuid('roomId phải là UUID hợp lệ').optional(),
  cleaningBufferMinutes: z.coerce.number().int().min(0).max(120).optional(),
  movieId: z.string().uuid('movieId phải là UUID hợp lệ').optional(),
});

const updateShowtimeStatusSchema = z.object({
  status: z.enum(['draft', 'on_sale', 'started', 'completed']),
});


return { createShowtimeSchema, updateShowtimeSchema, updateShowtimeStatusSchema };
}
