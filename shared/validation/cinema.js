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


const seatSchema = z.object({
  id: z.string().uuid('ID phải là UUID hợp lệ').optional(),
  couplePairId: z.string().uuid('ID phải là UUID hợp lệ').optional(),
  rowLabel: z.string().trim().min(1, 'Hàng ghế không được để trống').max(8),
  seatNumber: z.coerce.number().int().min(1, 'Số ghế phải lớn hơn 0').max(2147483647, 'Số ghế vượt giới hạn'),
  seatType: z.enum(['standard', 'vip', 'couple']).default('standard'),
});
const createSeatArraySchema = (item) => z.array(item).min(1, 'Cần ít nhất một ghế').max(500);
const seatCountSchema = createSeatArraySchema(z.unknown());
return { createCinemaSchema, updateCinemaSchema, createRoomSchema, updateRoomSchema, seatSchema, seatCountSchema, createSeatArraySchema };
}
