export function createCinemaSchemas(z, { frontend = false } = {}) {
const createCinemaSchema = z.object({
  name: z.string().trim().min(1, frontend ? 'Nhập tên rạp' : 'Tên rạp không được để trống').max(255),
  address: z.string().trim().min(1, frontend ? 'Nhập địa chỉ' : 'Địa chỉ không được để trống').max(500),
});

const updateCinemaSchema = createCinemaSchema.partial();

const createRoomSchema = z.object({
  name: z.string().trim().min(1, frontend ? 'Nhập tên phòng' : 'Tên phòng không được để trống').max(80),
});

const updateRoomSchema = createRoomSchema;


return { createCinemaSchema, updateCinemaSchema, createRoomSchema, updateRoomSchema };
}
