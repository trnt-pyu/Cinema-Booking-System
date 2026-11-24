import { describe, expect, it } from 'vitest';
import { showtimeSeatParamSchema } from '../src/modules/booking/booking.schema.js';
import { BookingService } from '../src/modules/booking/booking.service.js';

describe('C-03 seat availability', () => {
  it('validates showtime UUID', () => {
    expect(showtimeSeatParamSchema.safeParse({
      id: '11111111-1111-4111-8111-111111111111',
    }).success).toBe(true);
    expect(showtimeSeatParamSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
  });

  it('maps seat rows without PII and includes actual seat status', async () => {
    const service = new BookingService({
      async findShowtimeWithSeatsTransaction() {
        return {
          showtime: { id: '11111111-1111-4111-8111-111111111111' },
          seats: [{
            seat_id: '22222222-2222-4222-8222-222222222222',
            row_label: 'A',
            seat_number: 1,
            seat_type: 'couple',
            couple_pair_id: '33333333-3333-4333-8333-333333333333',
            status: 'held',
            amount_vnd: 120000,
          }],
        };
      },
    });

    const result = await service.listShowtimeSeats('11111111-1111-4111-8111-111111111111');
    expect(result.data[0]).toEqual({
      seatId: '22222222-2222-4222-8222-222222222222',
      rowLabel: 'A',
      seatNumber: 1,
      seatLabel: 'A1',
      seatType: 'couple',
      status: 'held',
      amountVnd: 120000,
      couplePairId: '33333333-3333-4333-8333-333333333333',
    });
  });
});
