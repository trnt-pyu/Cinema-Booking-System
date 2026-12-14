export function createProductSchemas(z) {
const MAX_PRICE_VND = 2147483647;

function isSafeHttpUrl(value) {
  if (/^\/combos\/[0-9]+\.jpg$/.test(value)) return true;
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

const createProductSchema = z.object({
  name: z.string().trim().min(1, 'Tên combo không được để trống').max(255, 'Tên combo tối đa 255 ký tự'),
  priceVnd: z.number({ message: 'Giá combo phải là số nguyên' })
    .int('Giá combo phải là số nguyên')
    .min(0, 'Giá combo không được âm')
    .max(MAX_PRICE_VND, 'Giá combo vượt giới hạn cho phép'),
  imageUrl: optionalImageUrlSchema,
  description: optionalDescriptionSchema,
  isActive: z.boolean().optional().default(true),
}).strict();

const updateProductSchema = z.object({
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

return { createProductSchema, updateProductSchema };
}
