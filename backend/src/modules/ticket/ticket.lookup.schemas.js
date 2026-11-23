import { z } from 'zod';

export const lookupRequestSchema = z.object({
  referenceCode: z.string().trim().min(4).max(80),
  email: z.email().max(255).transform((v) => v.toLowerCase()),
}).strict();

export const lookupVerifySchema = z.object({
  lookupId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
}).strict();
