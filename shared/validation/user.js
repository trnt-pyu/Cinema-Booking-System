export function createUserSchemas(z, registerSchema, { normalizeEmail = false } = {}) {
const profileSchema = z.object({
  fullName: z.string().trim().min(2, 'Họ tên cần ít nhất 2 ký tự.').max(100, 'Họ tên tối đa 100 ký tự.')
    .regex(/^[\p{L}\p{M}][\p{L}\p{M} .’'-]*$/u, 'Họ tên không hợp lệ.').nullable().optional(),
  phone: z.string().trim().regex(/^\+?[0-9]{8,15}$/, 'Nhập từ 8 đến 15 chữ số, có thể bắt đầu bằng +.').nullable().optional(),
}).strict().refine(value => value.fullName !== undefined || value.phone !== undefined);

const updateSchema = z.object({
  role: z.enum(['customer', 'staff', 'manager', 'admin']),
  cinemaIds: z.array(z.string().uuid()).max(100),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.cinemaIds.map((id) => id.toLowerCase())).size !== value.cinemaIds.length ||
      (!['staff', 'manager'].includes(value.role) && value.cinemaIds.length)) {
    ctx.addIssue({ code: 'custom', message: 'Danh sách rạp không hợp lệ cho vai trò này.' });
  }
});

const createStaffSchema = registerSchema.extend({ ...(normalizeEmail ? { email: z.preprocess((value) => typeof value === 'string' ? value.trim().toLowerCase() : value, registerSchema.shape.email) } : {}), cinemaIds: z.array(z.string().uuid()).max(100) }).strict().superRefine((value, ctx) => {
  if (new Set(value.cinemaIds.map((id) => id.toLowerCase())).size !== value.cinemaIds.length) {
    ctx.addIssue({ code: 'custom', message: 'Danh sách rạp bị trùng.' });
  }
});

const patchSchema = z.object({
  role: z.enum(['customer', 'staff', 'manager', 'admin']).optional(),
  cinemaIds: z.array(z.string().uuid()).max(100).optional(),
}).strict().refine((value) => value.role !== undefined || value.cinemaIds !== undefined);

const userIdSchema = z.string().uuid();


return { profileSchema, updateSchema, createStaffSchema, patchSchema, userIdSchema };
}
