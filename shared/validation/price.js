export function createPriceSchemas(z) {
const priceItemSchema = z.object({
  seatType: z.enum(['standard', 'vip', 'couple']),
  amountVnd: z.coerce.number().int().min(0, 'Giá vé không được âm'),
});
const createPriceSchema = priceItemSchema.extend({ showtimeId: z.string().uuid('showtimeId phải là UUID hợp lệ') });
const updatePriceSchema = priceItemSchema.pick({ amountVnd: true });
return { priceItemSchema, createPriceSchema, updatePriceSchema };
}
