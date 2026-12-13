import { z } from 'zod';
import { createBookingSchemas } from '../../../../shared/validation/booking.js';

const common = createBookingSchemas(z, { frontend: true }).guestSchema;
export const guestSchema = common.extend({
  email: z.preprocess((value) => typeof value === 'string' ? value.trim() : value, common.shape.email),
  // UI-only: the form keeps its stricter Vietnamese phone format; the server accepts the wider shared 8-20 character rule.
  phone: common.shape.phone.regex(/^0\d{8,10}$/, 'Số điện thoại không hợp lệ.'),
});
