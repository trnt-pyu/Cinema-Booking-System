import { z } from 'zod';

const MAX_PRICE_VND = 2147483647;

function isSafeHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const optionalImageUrlSchema = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') return null;
  return value;
}, z.string()
  .trim()
  .max(500, 'URL hình ảnh không được vượt quá 500 ký tự')
  .refine(isSafeHttpUrl, 'URL hình ảnh phải bắt đầu bằng http:// hoặc https://')
  .nullable()
  .optional());

const optionalDescriptionSchema = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') return null;
  return value;
}, z.string()
  .trim()
  .max(500, 'Mô tả combo không được vượt quá 500 ký tự')
  .nullable()
  .optional());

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

export const createProductSchema = z.object({
  name: z.string().trim().min(1, 'Tên combo không được để trống').max(255, 'Tên combo tối đa 255 ký tự'),
  priceVnd: z.number({ message: 'Giá combo phải là số nguyên' })
    .int('Giá combo phải là số nguyên')
    .min(0, 'Giá combo không được âm')
    .max(MAX_PRICE_VND, 'Giá combo vượt giới hạn cho phép'),
  imageUrl: optionalImageUrlSchema,
  description: optionalDescriptionSchema,
  isActive: z.boolean().optional().default(true),
}).strict();

export const updateProductSchema = z.object({
  name: z.string().trim().min(1, 'Tên combo không được để trống').max(255, 'Tên combo tối đa 255 ký tự').optional(),
  priceVnd: z.number({ message: 'Giá combo phải là số nguyên' })
    .int('Giá combo phải là số nguyên')
    .min(0, 'Giá combo không được âm')
    .max(MAX_PRICE_VND, 'Giá combo vượt giới hạn cho phép')
    .optional(),
  imageUrl: optionalImageUrlSchema,
  description: optionalDescriptionSchema,
  isActive: z.boolean().optional(),
}).strict();
