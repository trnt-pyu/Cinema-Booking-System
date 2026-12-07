import { z } from "zod";

export const cinemaSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên rạp").max(255),
  address: z.string().trim().min(1, "Nhập địa chỉ").max(500),
});
export const roomSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên phòng").max(80),
});
