import { test, expect } from '@playwright/test';
import { customerFixture, ORIGIN } from '../../fixtures/qa.js';
import { registerCustomer, buy, history, verifyCustomerOrder, verifyTickets, cancelCustomer, cancelGuest } from '../../fixtures/business.js';
import { roleContext, createCinema, createRoomAndSeats, createMovie, createShowtime } from '../../fixtures/management.js';

// Independent real mixed-seat showtime for each booking flow, created via Admin UI.
async function bookingShowtime(browser, request) {
  const admin = await roleContext(browser, 'admin');
  try {
    const cinema = await createCinema(admin.page, request);
    const { room } = await createRoomAndSeats(admin.page, request, cinema.id);
    const movie = await createMovie(admin.page, request);
    return await createShowtime(admin.page, request, { cinemaId: cinema.id, roomId: room.id, movieId: movie.id });
  } finally { await admin.context.close(); }
}

test('D10-E2E-03 Customer UI purchase, committed payment, tickets and history', async ({ browser, page, request }) => {
  test.setTimeout(240_000);
  const show = await bookingShowtime(browser, request);
  const { user, session } = await registerCustomer(page, request);
  const order = await buy(page, request, { user, mixed: true, targetShowtimeId: show.id });
  await verifyCustomerOrder(page, session, order, { fromProfile: true });
  await verifyTickets(page, request, user, order, { fromBookingDetail: true });
  await verifyCustomerOrder(page, session, order);
  await cancelCustomer(page,request,user,session,order);
  await expect(page.getByRole('link', { name: 'Tra cứu vé bảo mật', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Vé điện tử' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Tra cứu vé bảo mật', exact: true })).toHaveCount(0);
});

test('D10-E2E-04 Guest UI purchase, verified tickets, payment failure and same-email isolation', async ({ browser, page, request }) => {
  test.setTimeout(240_000);
  const show = await bookingShowtime(browser, request);
  const { user, session } = await registerCustomer(page, request);
  const guestContext = await browser.newContext({ baseURL: ORIGIN });
  guestContext.setDefaultTimeout(15_000);guestContext.setDefaultNavigationTimeout(30_000);
  try {
    const guest = await guestContext.newPage();
    const order = await buy(guest, request, { user, guest: true, targetShowtimeId: show.id });
    await verifyTickets(guest, request, user, order);
    const denied = await page.request.get('/api/v1/bookings/' + order.booking.referenceCode, {
      headers: { Authorization: 'Bearer ' + session.accessToken },
    });
    expect(denied.status()).toBe(404);
    const mine = await history(page.request, session);
    expect(mine.some(b => b.referenceCode === order.booking.referenceCode)).toBe(false);
    await cancelGuest(guest,request,user,order);
    const failed = await buy(guest, request, { user: customerFixture(), guest: true, succeed: false, targetShowtimeId: show.id });
    expect(failed.booking.bookingId === order.booking.bookingId).toBe(false);
  } finally { await guestContext.close(); }
});
