export function createBookingSchemas(z, { frontend = false } = {}) {
const guestSchema = z.object({
  fullName: z.string().trim().min(2, 'Họ tên phải có ít nhất 2 ký tự.').max(255, 'Họ tên tối đa 255 ký tự.'),
  email: frontend ? z.string().max(255, 'Email tối đa 255 ký tự.').email('Email không hợp lệ.') : z.email('Email guest không hợp lệ').max(255),
  phone: z.string().trim().min(8, 'Số điện thoại không hợp lệ.').max(20, 'Số điện thoại không hợp lệ.'),
});
return { guestSchema };
}
