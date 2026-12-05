import { describe, expect, it } from 'vitest';
import { showtimeIdParamSchema } from '../src/modules/showtime/showtime.schema.js';
import { SeatMapService } from '../src/modules/booking/seat-map.service.js';

describe('C-03 seat availability', () => {
  it('validates showtime UUID', () => {
    expect(showtimeIdParamSchema.safeParse({
      id: '11111111-1111-4111-8111-111111111111',
    }).success).toBe(true);
    expect(showtimeIdParamSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
  });

  it('maps seat rows without PII and includes actual seat status', async () => {
    const service = new SeatMapService({
      async findByShowtimeId() {
        return {
          showtimeId: '11111111-1111-4111-8111-111111111111',
          seats: [{
            seatId: '22222222-2222-4222-8222-222222222222',
            rowLabel: 'A',
            seatNumber: 1,
            seatType: 'couple',
            couplePairId: '33333333-3333-4333-8333-333333333333',
            status: 'held',
            amountVnd: 120000,
          }],
        };
      },
    });

    const result = await service.getByShowtimeId('11111111-1111-4111-8111-111111111111');
    expect(result.data[0]).toEqual({
      seatId: '22222222-2222-4222-8222-222222222222',
      rowLabel: 'A',
      seatNumber: 1,
      seatType: 'couple',
      status: 'held',
      amountVnd: 120000,
      couplePairId: '33333333-3333-4333-8333-333333333333',
    });
  });
});
