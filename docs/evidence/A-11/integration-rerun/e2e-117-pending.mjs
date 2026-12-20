import { chromium } from 'playwright';
import knex from 'knex';
import { writeFileSync } from 'node:fs';
const BASE = 'http://localhost:5175';
const OUT = process.env.OUT ?? '.';
const MODE = new URL('./proxy.mode', import.meta.url);
const db = knex({ client: 'pg', connection: process.env.DATABASE_URL });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const state = async (ref) => {
  const b = await db('bookings').where({ reference_code: ref }).first(['id', 'status']);
  const p = await db('payments').where({ booking_id: b.id }).first(['status']);
  const i = await db('booking_cancellation_intents').where({ booking_id: b.id }).orderBy('created_at', 'desc').first(['status', 'refund_reconcile_attempts']);
  const t = await db('tickets').join('booking_seats', 'tickets.booking_seat_id', 'booking_seats.id').where('booking_seats.booking_id', b.id).select('tickets.status');
  return `booking=${b.status} payment=${p?.status} intent=${i?.status ?? 'none'} tickets=${[...new Set(t.map((x) => x.status))].join(',')}`;
};
const user = await db('users').where({ email: 'e2e.customer@example.test' }).first('id');
const target = await db('bookings').where({ user_id: user.id, status: 'confirmed' }).orderBy('created_at').first(['reference_code']);
const ref = target.reference_code;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
const calls = [];
page.on('response', (r) => { if (r.request().method() === 'POST' && /\/cancel$/.test(r.url())) calls.push(r.status()); });
await page.goto(`${BASE}/login`);
await page.getByLabel('Email').fill('e2e.customer@example.test');
await page.getByLabel('Mật khẩu').fill((process.env.FIXTURE_PASSWORD ?? (() => { throw new Error('FIXTURE_PASSWORD required'); })()));
await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
await page.waitForURL((u) => !u.pathname.startsWith('/login'));
const open = async () => { await page.goto(`${BASE}/account/bookings/${ref}`); await page.waitForFunction(() => document.body.innerText.includes('Phim E2E tổng hợp'), null, { timeout: 10000 }); };

// 1. Interrupt the refund call between Core and Payment: the request never reaches Payment.
writeFileSync(MODE, 'drop');
const initial = await state(ref);
check('117 start: confirmed booking, succeeded payment, valid ticket', initial === 'booking=confirmed payment=succeeded intent=none tickets=valid', initial);
await open();
await page.getByRole('button', { name: 'Hủy đặt vé' }).click();
await page.getByRole('dialog').waitFor();
await page.getByRole('button', { name: 'Xác nhận hủy' }).click();
await page.waitForFunction(() => /Đã hủy đặt vé và hoàn tiền|Đã gửi yêu cầu hủy/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
const pendingText = await page.locator('body').innerText();
check('117 the interrupted refund makes Core answer 202 (one cancel request)', calls.length === 1 && calls[0] === 202, JSON.stringify(calls));
check('117 UI shows "Đã gửi yêu cầu hủy, đang chờ hoàn tiền."', /Đã gửi yêu cầu hủy, đang chờ hoàn tiền\./.test(pendingText));
check('117 UI does NOT claim a successful refund before the server confirms it', !/Đã hủy đặt vé và hoàn tiền\./.test(pendingText) && !/Đã hoàn tiền/.test(pendingText));
await page.screenshot({ path: `${OUT}/117-refund-pending-202-1280.png` });
check('refund_pending: secure ticket link is absent', (await page.getByRole('link', {name:'Tra cứu vé bảo mật', exact:true}).count()) === 0);
await page.setViewportSize({width:360,height:800}); await page.screenshot({path:`${OUT}/117-refund-pending-202-360.png`,fullPage:true}); await page.setViewportSize({width:1280,height:800});
const pendingState = await state(ref);
check('117 database while pending: booking still confirmed, payment still succeeded, intent refund_pending, ticket still valid', /^booking=confirmed payment=succeeded intent=refund_pending tickets=valid$/.test(pendingState), pendingState);

// 2. Reload while the outage lasts: the server's cancellation intent must keep the pending state and hide a repeat cancel.
await open();
const reloadedPending = await page.locator('body').innerText();
const cancelOffered = (await page.getByRole('button', { name: 'Hủy đặt vé' }).count()) > 0;
check('117 reload during the outage still shows no refund (booking not cancelled)', !/Đã hoàn tiền/.test(reloadedPending) && !/Đã hủy\b/.test(reloadedPending.replace('Hủy đặt vé', '')));
check('117 reload during the outage shows the server pending state "Đã gửi yêu cầu hủy, đang chờ hoàn tiền."', /Đã gửi yêu cầu hủy, đang chờ hoàn tiền\./.test(reloadedPending));
check('117 reload during the outage hides the cancel action (no repeat cancel)', !cancelOffered);
const detailJson = await page.evaluate(async (r) => {
  const t = await (await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include', headers: { 'X-Session-User': sessionStorage.getItem('cinema.session-user-id') } })).json();
  const d = await (await fetch(`/api/v1/bookings/${r}`, { headers: { Authorization: `Bearer ${t.data.accessToken}` } })).json();
  return d.data?.cancellation;
}, ref);
check('117 the detail API reports cancellation.status refund_pending', detailJson?.status === 'refund_pending', JSON.stringify(detailJson));
await page.screenshot({ path: `${OUT}/117-detail-during-pending-1280.png` });

// 3. Recovery: the link is restored; Core's reconciliation worker retries the same refund idempotently.
writeFileSync(MODE, 'pass');
const started = Date.now();
let final = '';
while (Date.now() - started < 120000) {
  final = await state(ref);
  if (/^booking=cancelled payment=refunded intent=completed tickets=cancelled$/.test(final)) break;
  await new Promise((r) => setTimeout(r, 2000));
}
check('117 after recovery the database reaches cancelled / refunded / completed / tickets cancelled', /^booking=cancelled payment=refunded intent=completed tickets=cancelled$/.test(final), `${final} after ${Math.round((Date.now() - started) / 1000)}s`);
await open();
const recovered = await page.locator('body').innerText();
check('117 after recovery the detail shows "Đã hủy" and "Đã hoàn tiền" from the API', /Đã hủy/.test(recovered) && /Đã hoàn tiền/.test(recovered));
check('117 after recovery no cancel action and no pending note', (await page.getByRole('button', { name: 'Hủy đặt vé' }).count()) === 0 && !/đang chờ hoàn tiền/.test(recovered));
await page.screenshot({ path: `${OUT}/117-detail-after-recovery-1280.png` });
await page.goto(`${BASE}/account/bookings`);
await page.waitForFunction(() => document.body.innerText.includes('E2E-'), null, { timeout: 10000 });
await page.screenshot({ path: `${OUT}/117-history-after-recovery-1280.png` });
const proxyLog = await (await fetch('http://127.0.0.1:3032/__log')).json();
check('117 proof of the interruption: Payment saw no refund while the link was cut, then exactly one after recovery (no duplicate refund)', proxyLog.filter((x) => x.action === 'dropped').length >= 1 && proxyLog.filter((x) => x.action === 'forwarded').length === 1, JSON.stringify(proxyLog.map((x) => x.action)));
await browser.close();
await db.destroy();
const failed = results.filter((r) => !r.ok);
console.log(`\nSUMMARY ${results.length - failed.length}/${results.length} passed`);
writeFileSync(`${OUT}/e2e-117-pending-log.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
