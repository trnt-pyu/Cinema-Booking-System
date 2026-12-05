import { afterEach, describe, expect, it, vi } from 'vitest';
import { cinemaApi } from './cinema.api.js';
afterEach(() => vi.unstubAllGlobals());
describe('cinema API', () => {
  it.each([
    [[], '/api/v1/cinemas?page=1&limit=10'],
    [[2, { limit: 5, q: '  Rạp & phố  ' }], '/api/v1/cinemas?page=2&limit=5&q=R%E1%BA%A1p%20%26%20ph%E1%BB%91'],
    [[3, { q: '' }], '/api/v1/cinemas?page=3&limit=10'],
    [[4, { q: '   ' }], '/api/v1/cinemas?page=4&limit=10'],
  ])('builds the public list URL for arguments %j', async (args, url) => {
    const body = { data: [], pagination: { total: 0 } };
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => body });
    vi.stubGlobal('fetch', fetch);

    await expect(cinemaApi.cinemas(...args)).resolves.toEqual(body);
    expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'GET', headers: {} }));
  });

  it('sends admin credentials and the A-05 seat payload', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
    vi.stubGlobal('fetch', fetch);
    const seats = [{ id: 'a', rowLabel: 'A', seatNumber: 1, seatType: 'couple', couplePairId: 'b' }];
    await cinemaApi.saveSeats('room-1', seats, 'access');
    expect(fetch).toHaveBeenCalledWith('/api/v1/rooms/room-1/seats', expect.objectContaining({ method: 'PUT', headers: expect.objectContaining({ Authorization: 'Bearer access' }), body: JSON.stringify({ seats }) }));
  });
  it('does not hide server failures behind mock data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ error: { code: 'RESOURCE_IN_USE', message: 'Có lịch chiếu' } }) }));
    await expect(cinemaApi.removeRoom('r', 'token')).rejects.toMatchObject({ status: 409, code: 'RESOURCE_IN_USE' });
  });
});
