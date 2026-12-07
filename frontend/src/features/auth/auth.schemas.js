import { z } from "zod";

const email = z.string().trim().max(254, "Email tối đa 254 ký tự").email("Email không hợp lệ");
const passwordMax = z.string().max(128, "Mật khẩu tối đa 128 ký tự");
export const loginSchema = z.object({
  email,
  password: passwordMax.min(1, "Vui lòng nhập mật khẩu"),
});
export const registerSchema = z.object({
  email,
  password: passwordMax
    .min(8, "Mật khẩu cần ít nhất 8 ký tự")
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/,
      "Cần chữ hoa, chữ thường và chữ số",
    ),
});
export const verifySchema = z.object({
  email,
  password: registerSchema.shape.password,
  code: z.string().regex(/^\d{6}$/, "Mã xác thực gồm 6 chữ số"),
});
export const forgotSchema = z.object({ email });
export const resetSchema = z
  .object({
    password: registerSchema.shape.password.max(128, "Tối đa 128 ký tự"),
    confirm: z.string(),
  })
  .refine((values) => values.password === values.confirm, {
    path: ["confirm"],
    message: "Mật khẩu nhập lại không khớp",
  });
