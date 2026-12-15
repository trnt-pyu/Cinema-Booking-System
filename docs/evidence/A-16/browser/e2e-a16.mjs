import { chromium } from 'playwright';
const BASE = 'http://localhost:5173';
const OUT = process.env.OUT ?? '.';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
const refreshCalls = [];
const track = (p) => p.on('response', (r) => { if (r.url().includes('/api/v1/auth/refresh')) refreshCalls.push(r.status()); });
track(page);

// ---------- #111 session recovery ----------
await page.goto(`${BASE}/login`);
await page.getByLabel('Email').fill('e2e.customer@example.test');
await page.getByLabel('Mật khẩu').fill('E2eCustomer1');
await page.getByRole('button', { name: 'Đăng nhập' }).click();
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 10000 });
check('111 login via UI succeeds and leaves /login', true, page.url());
await page.goto(`${BASE}/profile`);
await page.waitForFunction(() => document.body.innerText.includes('e2e.customer@example.test'), null, { timeout: 10000 });
refreshCalls.length = 0;
await page.reload();
await page.waitForFunction(() => document.body.innerText.includes('e2e.customer@example.test'), null, { timeout: 10000 });
check('111 reload with a valid cookie keeps the session on /profile', page.url().endsWith('/profile'));
check('111 exactly one /auth/refresh, answered 200', refreshCalls.length === 1 && refreshCalls[0] === 200, JSON.stringify(refreshCalls));
await page.screenshot({ path: `${OUT}/111-profile-after-reload.png` });

const storage = await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.fromEntries(Object.entries(sessionStorage)) }));
const jwtLike = JSON.stringify(storage).match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/);
check('111 no access token in localStorage/sessionStorage; sessionStorage holds only the account UUID', storage.local.length === 0 && !jwtLike && Object.keys(storage.session).length === 1 && /^[0-9a-f-]{36}$/.test(Object.values(storage.session)[0]), `local=${storage.local.length} sessionKeys=${Object.keys(storage.session).join(',')}`);
const cookies = await context.cookies();
const rc = cookies.find((c) => c.name === 'cinema_refresh');
check('111 refresh cookie flags: HttpOnly, SameSite=Strict, Path=/api/v1/auth (Secure off on local HTTP)', rc && rc.httpOnly && rc.sameSite === 'Strict' && rc.path === '/api/v1/auth' && rc.secure === false, rc ? `httpOnly=${rc.httpOnly} sameSite=${rc.sameSite} path=${rc.path} secure=${rc.secure}` : 'no cookie');

// two tabs reload at the same time
// A new tab starts as Guest by design (the account UUID lives in per-tab sessionStorage); a second tab of the same session is simulated by giving it the same UUID.
const uuid = await page.evaluate(() => sessionStorage.getItem('cinema.session-user-id'));
const page2 = await context.newPage();
await page2.addInitScript((id) => sessionStorage.setItem('cinema.session-user-id', id), uuid);
track(page2);
await page2.goto(`${BASE}/profile`);
await page2.waitForFunction(() => document.body.innerText.includes('e2e.customer@example.test'), null, { timeout: 10000 });
refreshCalls.length = 0;
await Promise.all([page.reload(), page2.reload()]);
await Promise.all([page.waitForFunction(() => document.body.innerText.includes('e2e.customer@example.test'), null, { timeout: 10000 }), page2.waitForFunction(() => document.body.innerText.includes('e2e.customer@example.test'), null, { timeout: 10000 })]);
check('111 two tabs reloading together both stay signed in (no broken rotation)', refreshCalls.length >= 1 && refreshCalls.every((s) => s === 200), JSON.stringify(refreshCalls));
await page2.close();
await page.reload();
await page.waitForFunction(() => document.body.innerText.includes('e2e.customer@example.test'), null, { timeout: 10000 });
check('111 a further reload after the concurrent rotation still recovers', true);

// expired / revoked cookie -> Guest, no retry loop
await context.clearCookies({ name: 'cinema_refresh' });
refreshCalls.length = 0;
await page.reload();
await page.waitForURL(/\/login/, { timeout: 10000 });
await page.waitForTimeout(3500);
check('111 without the cookie the protected page goes to /login with exactly one rejected refresh and no retry', refreshCalls.length === 1 && refreshCalls[0] >= 400, JSON.stringify(refreshCalls));
await page.screenshot({ path: `${OUT}/111-login-after-expired.png` });
const after = await page.evaluate(() => Object.keys(sessionStorage).length);
check('111 recovery failure clears the stored account UUID', after === 0, `sessionStorage keys=${after}`);

// ---------- #114 public cinema list ----------
const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const g = await guest.newPage();
const apiCalls = [];
g.on('request', (r) => { if (r.url().includes('/api/v1/cinemas')) apiCalls.push(new URL(r.url()).search); });
await g.goto(`${BASE}/cinemas`);
await g.waitForSelector('text=Trang 1 / 2');
const cardCount = () => g.getByRole('link', { name: 'Xem phim tại rạp' }).count();
const cards1 = await cardCount();
check('114 guest opens /cinemas without logging in; first page shows 10 real cinemas', cards1 === 10, `cards=${cards1}`);
check('114 no Admin CRUD controls on the public page', (await g.getByRole('button', { name: /Thêm|Sửa|Xóa cụm rạp|Xoá/ }).count()) === 0);
await g.screenshot({ path: `${OUT}/114-cinemas-1280.png` });
check('114 pagination shows page 1 / 2', await g.getByText('Trang 1 / 2').isVisible());
await g.getByRole('button', { name: 'Sau' }).click();
await g.waitForSelector('text=Trang 2 / 2');
check('114 page 2 shows the remaining 2 cinemas', (await cardCount()) === 2);
await g.screenshot({ path: `${OUT}/114-cinemas-page2-1280.png` });
apiCalls.length = 0;
await g.getByLabel('Tìm theo tên hoặc địa chỉ').fill('  Beta  ');
await g.getByRole('button', { name: 'Tìm kiếm' }).click();
await g.waitForSelector('text=Beta Cinema');
check('114 search trims the keyword, resets to page 1 and finds exactly one cinema', (await cardCount()) === 1 && apiCalls.some((s) => s.includes('q=Beta') && !s.includes('q=%20') && !s.includes('page=2')), JSON.stringify(apiCalls));
await g.screenshot({ path: `${OUT}/114-cinemas-search-1280.png` });
const link = await g.getByRole('link', { name: 'Xem phim tại rạp' }).getAttribute('href');
check('114 "Xem phim tại rạp" links to /movies?cinemaId=<uuid>', /^\/movies\?cinemaId=[0-9a-f-]{36}$/.test(link), link);
await g.getByLabel('Tìm theo tên hoặc địa chỉ').fill('zzzz-không-có');
await g.getByRole('button', { name: 'Tìm kiếm' }).click();
await g.waitForSelector('text=Không tìm thấy cụm rạp phù hợp');
check('114 empty search shows the empty state', true);
await g.screenshot({ path: `${OUT}/114-cinemas-empty-1280.png` });
await g.getByRole('button', { name: 'Xóa từ khóa' }).first().click();
await g.waitForSelector('text=Trang 1 / 2');
check('114 clearing the keyword returns to the default list', (await cardCount()) === 10);
// error + retry
await g.route('**/api/v1/cinemas**', (route) => route.abort());
await g.getByLabel('Tìm theo tên hoặc địa chỉ').fill('Alpha');
await g.getByRole('button', { name: 'Tìm kiếm' }).click();
await g.waitForSelector('text=Thử lại', { timeout: 15000 });
check('114 network failure shows the error state with a retry button', true);
await g.unroute('**/api/v1/cinemas**');
await g.getByRole('button', { name: 'Thử lại' }).click();
await g.waitForSelector('text=Alpha Cinema');
check('114 retry recovers the list', (await cardCount()) === 1);
for (const w of [360, 768]) {
  await g.setViewportSize({ width: w, height: 800 });
  if (await g.getByRole('button', { name: 'Xóa từ khóa' }).count()) await g.getByRole('button', { name: 'Xóa từ khóa' }).first().click();
  await g.waitForSelector('text=Trang 1 / 2');
  const overflow = await g.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  check(`114 no horizontal overflow at ${w}px`, !overflow);
  await g.screenshot({ path: `${OUT}/114-cinemas-${w}.png` });
}
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\nSUMMARY ${results.length - failed.length}/${results.length} passed`);
import { writeFileSync } from 'node:fs';
writeFileSync(`${OUT}/e2e-log.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
