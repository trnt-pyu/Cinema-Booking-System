import { z } from 'zod';

export const showtimeIdParamSchema = z.object({
  id: z.string().uuid('ID suất chiếu phải là UUID hợp lệ'),
});
