import { z } from 'zod';

const uuid = z.string().uuid('ID phải là UUID hợp lệ');

export const listCinemasQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  q: z.string().trim().min(1).optional(),
});

export const cinemaIdParamSchema = z.object({ id: uuid });
export const cinemaIdPathParamSchema = z.object({ cinemaId: uuid });
export const roomIdParamSchema = z.object({ id: uuid });
export const roomIdPathParamSchema = z.object({ roomId: uuid });

export const createCinemaSchema = z.object({
  name: z.string().trim().min(1, 'Tên rạp không được để trống').max(255),
  address: z.string().trim().min(1, 'Địa chỉ không được để trống').max(500),
}).strict();

export const updateCinemaSchema = createCinemaSchema.partial();

export const createRoomSchema = z.object({
  name: z.string().trim().min(1, 'Tên phòng không được để trống').max(80),
}).strict();

export const updateRoomSchema = createRoomSchema;

const seatSchema = z.object({
  id: uuid.optional(),
  couplePairId: uuid.optional(),
  rowLabel: z.string().trim().min(1, 'Hàng ghế không được để trống').max(8),
  seatNumber: z.coerce.number().int().min(1, 'Số ghế phải lớn hơn 0').max(2147483647, 'Số ghế vượt giới hạn'),
  seatType: z.enum(['standard', 'vip', 'couple']).default('standard'),
}).strict();

export const replaceSeatsSchema = z.object({
  seats: z.array(seatSchema).min(1, 'Cần ít nhất một ghế').max(500),
}).strict().superRefine((value, ctx) => {
  const seen = new Set();
  const ids = new Map();
  value.seats.forEach((seat, index) => {
    if (!seat.id) return;
    const id = seat.id.toLowerCase();
    if (ids.has(id)) ctx.addIssue({ code: 'custom', path: ['seats', index, 'id'], message: 'ID ghế bị trùng.' });
    ids.set(id, seat);
  });
  value.seats.forEach((seat, index) => {
    const key = `${seat.rowLabel}:${seat.seatNumber}`;
    if (seen.has(key)) {
      ctx.addIssue({
        code: 'custom',
        path: ['seats', index],
        message: `Ghế ${seat.rowLabel}${seat.seatNumber} bị trùng trong cùng phòng.`,
      });
    }
    seen.add(key);
    if (seat.seatType !== 'couple') {
      if (seat.couplePairId) ctx.addIssue({ code: 'custom', path: ['seats', index, 'couplePairId'], message: 'Chỉ ghế đôi có ghế ghép cặp.' });
      return;
    }
    const id = seat.id?.toLowerCase();
    const partnerId = seat.couplePairId?.toLowerCase();
    const partner = ids.get(partnerId);
    if (!id || !partnerId || id === partnerId || !partner || partner.seatType !== 'couple' || partner.couplePairId?.toLowerCase() !== id) {
      ctx.addIssue({ code: 'custom', path: ['seats', index, 'couplePairId'], message: 'Ghế đôi phải có ID và liên kết hai chiều với một ghế đôi khác.' });
    }
  });
});
