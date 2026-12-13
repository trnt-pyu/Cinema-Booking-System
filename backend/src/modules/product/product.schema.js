import { z } from 'zod';
import { createProductSchemas } from '../../../../shared/validation/product.js';

const optionalIsActiveFilter = z.preprocess((value) => {
  if (value === undefined || value === '') return undefined;
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return value;
}, z.boolean('isActive phải là true hoặc false').optional());

export const productIdParamSchema = z.object({
  id: z.uuid('ID combo phải là UUID hợp lệ'),
}).strict();

export const listAdminProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional().transform((value) => value || undefined),
  isActive: optionalIsActiveFilter,
}).strict();

export const { createProductSchema, updateProductSchema } = createProductSchemas(z);
