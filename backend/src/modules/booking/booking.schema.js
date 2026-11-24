import { z } from 'zod';

export const showtimeSeatParamSchema = z.object({
  id: z.uuid('ID suất chiếu phải là UUID hợp lệ'),
}).strict();
