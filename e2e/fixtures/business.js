import { expect } from '@playwright/test';
import { customerFixture, login, submitAuth, verificationCode, waitForMailpit, waitForMail, recipientMailIds, ORIGIN } from './qa.js';

const auth = token => ({ Authorization: 'Bearer ' + token });
export const contact = { fullName: 'Nguyễn Minh An', phone: '0901234567' };

export async function registerCustomer(page, request, { negativeOtp = false } = {}) {
  const user = customerFixture();
  await waitForMailpit(request);
  await page.goto('/register');
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(user.password);
  expect((await submitAuth(page, 'register', 'Tạo tài khoản')).status()).toBe(202);
  await expect(page).toHaveURL(/\/verify-email$/);
  const code=await verificationCode(request,user.email,/^Mã xác minh email/);
  await page.getByLabel('Mật khẩu',{exact:true}).fill(user.password);
  if(negativeOtp){
    await page.getByLabel('Mã xác thực',{exact:true}).fill(code==='000000'?'000001':'000000');
    const rejected=await submitAuth(page,'verify-email','Xác thực email');
    expect(rejected.status()).toBe(400);
    await expect(page).toHaveURL(/\/verify-email$/);
  }
  await page.getByLabel('Mã xác thực',{exact:true}).fill(code);
  expect((await submitAuth(page, 'verify-email', 'Xác thực email')).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  const session = await login(page, user);
  await expect(page).toHaveURL(/\/profile$/);
  await page.getByRole('button', { name: 'Chỉnh sửa hồ sơ' }).click();
  await page.getByLabel('Họ và tên', { exact: true }).fill(contact.fullName);
  await page.getByLabel('Số điện thoại', { exact: true }).fill(contact.phone);
  expect((await action(page, 'PATCH', '/api/v1/users/me', 'Lưu thay đổi')).status()).toBe(200);
  await expect(page.getByRole('main').getByText(contact.fullName, { exact: true })).toBeVisible();
  const data = await read(page.request, '/api/v1/users/me', session.accessToken);
  expect(data.fullName === contact.fullName && data.phone === contact.phone).toBe(true);
  return { user, session };
}
export async function read(request, url, token) {
  const res = await request.get(url, token ? { headers: auth(token) } : {});
  expect(res.status(), 'real read API status').toBe(200);
  return (await res.json()).data;
}
export async function action(page, method, pathname, button) {
  const pending = page.waitForResponse(r => new URL(r.url()).origin === ORIGIN &&
    new URL(r.url()).pathname === pathname && r.request().method() === method,{timeout:20_000});
  await page.getByRole('button', { name: button, exact: true }).click();
  return pending;
}
export function vietnamDate(offset=0) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const value = type => Number(parts.find(p => p.type === type).value);
  return new Date(Date.UTC(value('year'), value('month') - 1, value('day') + offset)).toISOString().slice(0, 10);
}
const available = s => s.status === 'available' && Number.isSafeInteger(s.amountVnd) && s.amountVnd >= 0;
const seatName = s => s.rowLabel + s.seatNumber;
async function findShowtime(request, mixed, targetShowtimeId) {
  const list = await read(request, '/api/v1/showtimes?status=on_sale&limit=100&date=' + vietnamDate(1));
  for (const showtime of list) {
    if(targetShowtimeId && showtime.id!==targetShowtimeId)continue;
    if (Date.parse(showtime.startsAt) <= Date.now() + 180 * 60_000) continue;
    const seats = (await read(request, '/api/v1/showtimes/' + showtime.id + '/seats')).filter(available);
    const standard = seats.find(s => s.seatType === 'standard');
    if (!standard) continue;
    if (!mixed) return { showtime, chosen: [standard], clicks: [standard] };
    const vip = seats.find(s => s.seatType === 'vip');
    const couple = seats.find(s => s.seatType === 'couple' && seats.some(p => p.seatType === 'couple' &&
      p.seatId === s.couplePairId && p.couplePairId === s.seatId));
    if (vip && couple) return { showtime, chosen: [standard, vip, couple, seats.find(p => p.seatId === couple.couplePairId)], clicks: [standard, vip, couple] };
  }
  throw Error('No real future on-sale showtime with required available seat types');
}
const seatButton = (page, s) => page.getByRole('button', { name: new RegExp('^' +
  ({ standard: 'Ghế thường', vip: 'Ghế VIP', couple: 'Ghế đôi' })[s.seatType] + ' ' + seatName(s) + ',') });
export async function checkSeats(request, showtime, chosen, status) {
  await expect.poll(async () => {
    const current = await read(request, '/api/v1/showtimes/' + showtime.id + '/seats');
    return chosen.every(s => current.find(c => c.seatId === s.seatId)?.status === status);
  }, { message: 'Seat status must match committed transition', timeout: 20_000 }).toBe(true);
}
export async function buy(page, request, { user, guest = false, mixed = false, succeed = true, targetShowtimeId }) {
  const { showtime, chosen, clicks } = await findShowtime(request, mixed, targetShowtimeId);
  await page.goto('/movies?search=' + encodeURIComponent(showtime.movieTitle));
  await page.getByTestId('movie-card-' + showtime.movieId).getByRole('link', { name: showtime.movieTitle, exact: true }).click();
  await expect(page).toHaveURL(new RegExp('/movies/' + showtime.movieId + '$'));
  await page.getByRole('tab', { name: /^Ngày mai/ }).click();
  await page.locator('#cinema-select').selectOption(showtime.cinemaId);
  await page.getByTestId('showtime-slot-' + showtime.id).click();
  await expect(page).toHaveURL(new RegExp('/booking/showtimes/' + showtime.id + '/seats$'));
  for (const s of clicks) await seatButton(page, s).click();
  for (const s of chosen) await expect(seatButton(page, s)).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Tiếp tục đặt vé' }).click();
  await expect(page).toHaveURL(/\/booking\/checkout\?/);
  await page.getByRole('button', { name: 'Chọn combo & thông tin', exact: true }).click();
  const products = await read(request, '/api/v1/products');
  const product = products.find(p => Number.isSafeInteger(p.priceVnd) && p.priceVnd > 0);
  if (!product) throw Error('No real active product');
  await page.getByRole('button', { name: 'Tăng ' + product.name, exact: true }).click();
  await expect(page.getByLabel('Số lượng ' + product.name, { exact: true })).toHaveText('1');
  if (guest) {
    await page.getByLabel('Họ và tên', { exact: true }).fill(contact.fullName);
    await page.getByLabel('Email', { exact: true }).fill(user.email);
    await page.getByLabel('Số điện thoại', { exact: true }).fill(contact.phone);
  } else {
    await expect(page.getByRole('main').getByText(contact.fullName, { exact: true })).toBeVisible();
    await expect(page.getByText(contact.phone, { exact: true })).toBeVisible();
  }
  const total = chosen.reduce((sum, s) => sum + s.amountVnd, product.priceVnd);
  const response = await action(page, 'POST', '/api/v1/bookings', 'Giữ ghế & thanh toán');
  expect(response.status()).toBe(201);
  const sent = response.request().postDataJSON();
  expect([...sent.seatIds].sort()).toEqual(chosen.map(s => s.seatId).sort());
  expect(sent.showtimeId === showtime.id && sent.combos?.some(p => p.productId === product.productId && p.quantity === 1)).toBe(true);
  expect(Boolean(sent.guestInfo)).toBe(guest);
  const booking = (await response.json()).data;
  expect(booking.status).toBe('pending');
  expect(booking.totalAmountVnd).toBe(total);
  expect(booking.seatCount).toBe(chosen.length);
  expect(booking.holdRemainingSeconds).toBeGreaterThan(0);
  expect(booking.holdRemainingSeconds).toBeLessThanOrEqual(600);
  expect(Boolean(booking.guestCheckoutToken)).toBe(guest);
  await expect(page.getByRole('timer')).toBeVisible();
  await checkSeats(request, showtime, chosen, 'held');
  const payment = await action(page, 'POST', '/api/v1/payments/process', succeed ? 'Thanh toán thành công' : 'Mô phỏng thất bại');
  expect(payment.status()).toBe(200);
  const result = (await payment.json()).data;
  expect(result.status).toBe(succeed ? 'succeeded' : 'failed');
  expect(result.confirmationStatus).toBe('completed');
  await expect(page.getByRole('heading', { name: succeed ? 'Booking đã được xác nhận' : 'Thanh toán thất bại', exact: true })).toBeVisible();
  await checkSeats(request, showtime, chosen, succeed ? 'sold' : 'available');
  return { booking, chosen, showtime, product, total };
}
export async function history(request, session) {
  return read(request, '/api/v1/bookings/me?limit=100', session.accessToken);
}
export async function verifyCustomerOrder(page, session, order, { fromProfile = false } = {}) {
  const { booking, total, chosen } = order;
  if (fromProfile) {
    await page.goto('/profile');
    await page.getByRole('main').getByRole('link', { name: 'Lịch sử đặt vé', exact: true }).click();
  } else {
    await page.goto('/account/bookings');
  }
  await expect(page).toHaveURL(/\/account\/bookings$/);
  await expect(page.getByRole('heading', { name: 'Vé của tôi' })).toBeVisible();
  await page.locator('a[href="/account/bookings/' + booking.referenceCode + '"]').click();
  await expect.poll(() => new URL(page.url()).pathname === '/account/bookings/' + booking.referenceCode).toBe(true);
  const detail = await read(page.request, '/api/v1/bookings/' + booking.referenceCode, session.accessToken);
  expect(detail.bookingId === booking.bookingId).toBe(true);
  expect(detail.status).toBe('confirmed');
  expect(detail.totalAmountVnd).toBe(total);
  expect(detail.seatCount).toBe(chosen.length);
  expect(detail.payment.status).toBe('succeeded');
  expect(detail.payment.confirmationStatus).toBe('completed');
  expect(detail.tickets.byStatus.valid).toBe(chosen.length);
}
export async function verifyTickets(page, request, user, order, { fromBookingDetail = false } = {}) {
  const link = page.getByRole('main').getByRole('link', {
    name: fromBookingDetail ? 'Tra cứu vé bảo mật' : 'Tra cứu vé', exact: true,
  });
  if (fromBookingDetail) {
    await expect(link).toHaveAttribute('href', '/tickets');
    await expect(page.getByRole('region', { name: 'Vé điện tử' })
      .locator('img,canvas,svg[data-qr],[data-qr-token],[data-otp]')).toHaveCount(0);
  }
  await link.click();
  await expect(page).toHaveURL(/\/tickets$/);
  await page.getByLabel('Mã đặt vé', { exact: true }).fill(order.booking.referenceCode);
  await page.getByLabel('Email nhận vé', { exact: true }).fill(user.email);
  const subject = /^Mã xác minh tra cứu vé/;
  const previous = await recipientMailIds(request, user.email, subject);
  const pending = await action(page, 'POST', '/api/v1/tickets/lookup/request', 'Gửi mã xác minh');
  expect(pending.status()).toBe(202);
  await page.getByLabel('Mã xác minh gồm 6 chữ số').fill(await verificationCode(request, user.email, subject, previous));
  const verified = await action(page, 'POST', '/api/v1/tickets/lookup/verify', 'Xác minh và xem vé');
  expect(verified.status()).toBe(200);
  const data = (await verified.json()).data;
  expect(data.emailSent).toBe(true);
  // D06 sends the ticket presentation after verified lookup, not at Payment HTTP success.
  const email=await waitForMail(request,user.email,'Vé điện tử – '+order.booking.referenceCode);
  expect(email.Text?.includes(order.booking.referenceCode)).toBe(true);
  const images=[...(email.Attachments||[]),...(email.Inline||[])].filter(a=>a.ContentType==='image/png');
  expect(images.length).toBe(order.chosen.length);
  expect(images.map(a=>a.FileName).sort()).toEqual(Array.from({length:order.chosen.length},(_,i)=>'ticket-'+(i+1)+'.png').sort());
  expect(images.every(a=>typeof a.PartID==='string')).toBe(true);
  expect(data.booking.bookingId === order.booking.bookingId).toBe(true);
  expect(data.tickets.length).toBe(order.chosen.length);
  expect(data.tickets.map(t => t.seatLabel).sort()).toEqual(order.chosen.map(seatName).sort());
  expect(data.tickets.every(t => t.status === 'valid' && t.qrDataUrl?.startsWith('data:image/png;base64,') && t.manualCode)).toBe(true);
  await expect(page).toHaveURL(/\/tickets\/detail$/);
  for(const seat of order.chosen)await expect(page.getByRole('img',{name:'Mã QR cho ghế '+seatName(seat),exact:true})).toBeVisible();
  return data;
}
export async function cancelCustomer(page,request,user,session,order){
  await page.getByRole('button',{name:'Hủy đặt vé',exact:true}).click();
  const response=await action(page,'POST','/api/v1/bookings/'+order.booking.bookingId+'/cancel','Xác nhận hủy');
  expect(response.status()).toBe(200);
  const result=(await response.json()).data;
  expect(result.status).toBe('cancelled');expect(result.paymentStatus).toBe('refunded');
  await expect(page.getByText('Đã hủy đặt vé và hoàn tiền.',{exact:true})).toBeVisible();
  await checkSeats(request,order.showtime,order.chosen,'available');
  const detail=await read(page.request,'/api/v1/bookings/'+order.booking.referenceCode,session.accessToken);
  expect(detail.status).toBe('cancelled');expect(detail.payment.status).toBe('refunded');
  expect(detail.tickets.byStatus.cancelled).toBe(order.chosen.length);
  const email=await waitForMail(request,user.email,'Xác nhận hủy vé – '+order.booking.referenceCode);
  expect(email.Text?.includes(order.booking.referenceCode)).toBe(true);
}
export async function cancelGuest(page,request,user,order){
  const subject=/^Mã xác minh tra cứu vé/;
  const previous=await recipientMailIds(request,user.email,subject);
  const issued=await action(page,'POST','/api/v1/tickets/lookup/request','Gửi mã xác minh để hủy');
  expect(issued.status()).toBe(202);
  await page.getByLabel('Mã xác minh hủy vé').fill(await verificationCode(request,user.email,subject,previous));
  page.once('dialog',dialog=>dialog.accept());
  const response=await action(page,'POST','/api/v1/bookings/'+order.booking.bookingId+'/cancel','Xác nhận hủy và hoàn tiền');
  expect(response.status()).toBe(200);
  const result=(await response.json()).data;
  expect(result.status).toBe('cancelled');expect(result.paymentStatus).toBe('refunded');
  await expect(page.getByText('Đã hủy vé và xác nhận hoàn tiền thành công.',{exact:true})).toBeVisible();
  await expect(page.getByRole('img',{name:/^Mã QR cho ghế /})).toHaveCount(0);
  await checkSeats(request,order.showtime,order.chosen,'available');
  const email=await waitForMail(request,user.email,'Xác nhận hủy vé – '+order.booking.referenceCode);
  expect(email.Text?.includes(order.booking.referenceCode)).toBe(true);
}
