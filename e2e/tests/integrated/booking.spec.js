import { test, expect } from '@playwright/test';
import { customerFixture, ORIGIN } from '../../fixtures/qa.js';
import { registerCustomer, buy, history, verifyCustomerOrder, verifyTickets, cancelCustomer, cancelGuest } from '../../fixtures/business.js';

test('D10-E2E-03 Customer UI purchase, committed payment, tickets and history', async ({ page, request }) => {
  test.setTimeout(180_000);
  const { user, session } = await registerCustomer(page, request);
  const order = await buy(page, request, { user, mixed: true });
  await verifyTickets(page, request, user, order);
  await verifyCustomerOrder(page, session, order);
  await cancelCustomer(page,request,user,session,order);
});

test('D10-E2E-04 Guest UI purchase, verified tickets, payment failure and same-email isolation', async ({ browser, page, request }) => {
  test.setTimeout(240_000);
  const { user, session } = await registerCustomer(page, request);
  const guestContext = await browser.newContext({ baseURL: ORIGIN });
  guestContext.setDefaultTimeout(15_000);guestContext.setDefaultNavigationTimeout(30_000);
  try {
    const guest = await guestContext.newPage();
    const order = await buy(guest, request, { user, guest: true });
    await verifyTickets(guest, request, user, order);
    const denied = await page.request.get('/api/v1/bookings/' + order.booking.referenceCode, {
      headers: { Authorization: 'Bearer ' + session.accessToken },
    });
    expect(denied.status()).toBe(404);
    const mine = await history(page.request, session);
    expect(mine.some(b => b.referenceCode === order.booking.referenceCode)).toBe(false);
    await cancelGuest(guest,request,user,order);
    const failed = await buy(guest, request, { user: customerFixture(), guest: true, succeed: false });
    expect(failed.booking.bookingId === order.booking.bookingId).toBe(false);
  } finally { await guestContext.close(); }
});
