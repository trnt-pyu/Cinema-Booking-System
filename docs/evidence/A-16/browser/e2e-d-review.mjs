import { chromium } from 'playwright';
import knex from 'knex';
import { writeFileSync } from 'node:fs';
const BASE = 'http://localhost:5173';
const OUT = process.env.OUT ?? '.';
const EMAIL = 'e2e.customer@example.test';
const db = knex({ client: 'pg', connection: process.env.DATABASE_URL });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const user = await db('users').where({ email: EMAIL }).first('id');
const cinemaId = async (name) => (await db('cinemas').where('name', 'like', `${name}%`).first('id')).id;
const withFilm = await cinemaId('Alpha');
const withoutFilm = await cinemaId('Epsilon');
const movie = await db('movies').where({ title: 'Phim E2E tổng hợp' }).first('id');

async function login(context) {
  const page = await context.newPage();
  const refresh = [];
  page.on('response', (r) => { if (r.url().includes('/api/v1/auth/refresh')) refresh.push(r.status()); });
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Mật khẩu').fill('E2eCustomer1');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 10000 });
  await page.goto(`${BASE}/profile`);
  await page.waitForFunction((e) => document.body.innerText.includes(e), EMAIL, { timeout: 10000 });
  return { page, refresh };
}
const settle = (page) => page.waitForTimeout(2500);

// ---------- #111: revoked refresh session (server side) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const { page, refresh } = await login(ctx);
  await db('refresh_sessions').where({ user_id: user.id }).update({ revoked_at: db.fn.now() });
  refresh.length = 0;
  await page.reload();
  await settle(page);
  check('111 a revoked refresh session sends the protected page to /login', new URL(page.url()).pathname === '/login', page.url());
  check('111 revoked: exactly one /auth/refresh, rejected (401), no retry loop', refresh.length === 1 && refresh[0] === 401, JSON.stringify(refresh));
  check('111 revoked: the stored account UUID is cleared', (await page.evaluate(() => Object.keys(sessionStorage).length)) === 0);
  await page.screenshot({ path: `${OUT}/111-revoked-session-login.png` });
  await ctx.close();
}
// ---------- #111: expired refresh session (server side) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const { page, refresh } = await login(ctx);
  await db('refresh_sessions').where({ user_id: user.id }).whereNull('revoked_at').update({ expires_at: new Date(Date.now() - 60_000) });
  refresh.length = 0;
  await page.reload();
  await settle(page);
  check('111 an expired refresh session sends the protected page to /login', new URL(page.url()).pathname === '/login', page.url());
  check('111 expired: exactly one /auth/refresh, rejected (401), no retry loop', refresh.length === 1 && refresh[0] === 401, JSON.stringify(refresh));
  await ctx.close();
}
// ---------- #111: two tabs, one session (shared cookie), logout in one tab ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const { page: a } = await login(ctx);
  const uuid = await a.evaluate(() => sessionStorage.getItem('cinema.session-user-id'));
  const b = await ctx.newPage();
  await b.addInitScript((id) => sessionStorage.setItem('cinema.session-user-id', id), uuid);
  const bRefresh = [];
  b.on('response', (r) => { if (r.url().includes('/api/v1/auth/refresh')) bRefresh.push(r.status()); });
  await b.goto(`${BASE}/profile`);
  await b.waitForFunction((e) => document.body.innerText.includes(e), EMAIL, { timeout: 10000 });
  check('111 a second tab sharing the cookie and account UUID recovers the same session', true, JSON.stringify(bRefresh));
  await a.reload();
  await a.waitForFunction((e) => document.body.innerText.includes(e), EMAIL, { timeout: 10000 });
  check('111 after both tabs rotated, the first tab still recovers', true);
  const logout = a.getByRole('button', { name: /Đăng xuất/ });
  const logoutVisible = (await logout.count()) > 0;
  if (logoutVisible) await logout.first().click(); else await a.evaluate(async () => { await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'include' }); });
  await a.waitForTimeout(1500);
  bRefresh.length = 0;
  await b.reload();
  await settle(b);
  check('111 after logout in one tab, the other tab cannot recover and goes to /login', new URL(b.url()).pathname === '/login', b.url());
  check('111 the other tab got exactly one rejected refresh (no cookie: 400 validation) and did not loop', bRefresh.length === 1 && bRefresh[0] >= 400, JSON.stringify(bRefresh));
  await b.screenshot({ path: `${OUT}/111-second-tab-after-logout.png` });
  await ctx.close();
}

// ---------- #114: Guest and Customer ----------
const cards = async (p) => p.getByRole('link', { name: /Xem phim tại rạp/ }).count();
const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const g = await guestCtx.newPage();
await g.goto(`${BASE}/cinemas`);
await g.getByText('Trang 1 / 2').waitFor();
const guestCards = await cards(g);
const custCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const { page: c } = await login(custCtx);
await c.goto(`${BASE}/cinemas`);
await c.getByText('Trang 1 / 2').waitFor();
const custCards = await cards(c);
check('114 Guest and a signed-in Customer see the same 10 cinemas on page 1', guestCards === 10 && custCards === 10, `guest=${guestCards} customer=${custCards}`);
const adminCtl = async (p) => p.getByRole('button', { name: /Thêm|Sửa|Xóa|Xoá/ }).count();
check('114 neither role sees Admin CRUD controls on /cinemas', (await adminCtl(g)) === 0 && (await adminCtl(c)) === 0);

// search by address (not name)
const searchCalls = [];
g.on('request', (r) => { if (r.url().includes('/api/v1/cinemas') && r.url().includes('q=')) searchCalls.push(new URL(r.url()).searchParams.get('q')); });
await g.getByLabel('Tìm theo tên hoặc địa chỉ').fill('3 Đường mẫu');
await g.getByRole('button', { name: 'Tìm kiếm' }).click();
await g.waitForTimeout(1500);
const byAddress = await cards(g);
const text = await g.locator('body').innerText();
check('114 searching an address finds exactly the cinema at that address (not by name)', byAddress === 1 && /Gamma Cinema|3 Đường mẫu/.test(text) && searchCalls.includes('3 Đường mẫu'), `cards=${byAddress} q=${JSON.stringify(searchCalls)}`);
await g.screenshot({ path: `${OUT}/114-search-by-address-1280.png` });

// Movie filter by cinema UUID, incl. a cinema with no film
async function moviesFor(id) {
  const p = await guestCtx.newPage();
  const calls = [];
  p.on('response', async (r) => { if (/\/api\/v1\/movies\?/.test(r.url()) && r.url().includes('cinemaId=')) { try { calls.push({ url: r.url(), n: (await r.json()).data?.length }); } catch {} } });
  await p.goto(`${BASE}/movies?cinemaId=${id}`);
  await p.waitForTimeout(3000);
  return { p, calls, text: await p.locator('body').innerText() };
}
const hit = await moviesFor(withFilm);
check('114 Movie filter for a cinema with a showtime lists that film (API receives the cinema UUID)', /Phim E2E tổng hợp/.test(hit.text) && hit.calls.some((x) => x.url.includes(`cinemaId=${withFilm}`) && x.n >= 1), JSON.stringify(hit.calls.map((x) => x.n)));
await hit.p.screenshot({ path: `${OUT}/114-movies-for-cinema-with-film-1280.png` });
const miss = await moviesFor(withoutFilm);
check('114 Movie filter for a cinema with no showtime shows no film and the empty state, not an error', !/Phim E2E tổng hợp/.test(miss.text) && miss.calls.some((x) => x.n === 0) && !/lỗi|không thể tải/i.test(miss.text), JSON.stringify(miss.calls.map((x) => x.n)) + ' ' + miss.text.replace(/\s+/g, ' ').slice(0, 160));
await miss.p.screenshot({ path: `${OUT}/114-movies-for-cinema-without-film-1280.png` });

// Showtimes by cinema UUID: pick the day of the screening (tab +3), then the cinema in the select, like a user would
async function showtimesFor(id) {
  const p = await guestCtx.newPage();
  const calls = [];
  p.on('response', async (r) => { if (/\/api\/v1\/showtimes\?/.test(r.url()) && r.url().includes(`cinemaId=${id}`)) { try { calls.push((await r.json()).data?.length); } catch {} } });
  await p.goto(`${BASE}/movies/${movie.id}`);
  await p.getByRole('tab').nth(3).click();
  await p.locator('#cinema-select').selectOption(id);
  await p.waitForTimeout(2500);
  return { p, calls, text: await p.locator('body').innerText() };
}
const sHit = await showtimesFor(withFilm);
const sMiss = await showtimesFor(withoutFilm);
check('114 showtimes requested with the cinema UUID: 1 for the cinema with a screening, 0 for the one without', sHit.calls.includes(1) && sMiss.calls.length > 0 && sMiss.calls.every((n) => n === 0), `hit=${JSON.stringify(sHit.calls)} miss=${JSON.stringify(sMiss.calls)}`);
check('114 the cinema with a screening shows its showtime and the cinema name, no empty message', /🏢 Alpha Cinema Hà Nội \d{2}:\d{2} ~ \d{2}:\d{2} Phòng E2E/.test(sHit.text.replace(/\s+/g, ' ')) && !/Không có suất chiếu nào cho ngày/.test(sHit.text), sHit.text.replace(/\s+/g, ' ').match(/🏢 Alpha Cinema.{0,70}/)?.[0] ?? '');
check('114 a cinema without a screening shows the "no showtime for this cinema" message', /Không có suất chiếu nào cho ngày \S+ tại rạp bạn đã chọn/.test(sMiss.text), sMiss.text.replace(/\s+/g, ' ').match(/Không có suất chiếu[^.]*\./)?.[0] ?? '');
await sHit.p.screenshot({ path: `${OUT}/114-showtimes-cinema-with-screening-1280.png`, fullPage: true });
await sMiss.p.screenshot({ path: `${OUT}/114-showtimes-cinema-without-screening-1280.png`, fullPage: true });

// Keyboard and focus
const k = await guestCtx.newPage();
await k.goto(`${BASE}/cinemas`);
await k.getByText('Trang 1 / 2').waitFor();
await k.getByLabel('Tìm theo tên hoặc địa chỉ').focus();
await k.keyboard.type('Alpha');
await k.keyboard.press('Enter');
await k.waitForTimeout(1500);
check('114 keyboard: typing in the search field and pressing Enter submits the search', (await cards(k)) === 1);
let reached = false; let ring = '';
for (let i = 0; i < 12 && !reached; i += 1) {
  await k.keyboard.press('Tab');
  const info = await k.evaluate(() => { const e = document.activeElement; const s = getComputedStyle(e); return { text: e.innerText || '', outline: s.outlineStyle + ' ' + s.outlineWidth, shadow: s.boxShadow, tag: e.tagName }; });
  if (/Xem phim tại rạp/.test(info.text)) { reached = true; ring = `${info.outline} | ${info.shadow.slice(0, 40)}`; }
}
check('114 keyboard: Tab reaches the "Xem phim tại rạp" link', reached);
const visibleFocus = reached && (!/^none /.test(ring.split('|')[0].trim()) || /rgb/.test(ring.split('|')[1] ?? ''));
check('114 the focused link has a visible focus indicator (outline or ring)', visibleFocus, ring);
await k.screenshot({ path: `${OUT}/114-keyboard-focus-1280.png` });
await k.keyboard.press('Enter');
await k.waitForURL(/\/movies\?cinemaId=[0-9a-f-]{36}/, { timeout: 8000 }).catch(() => {});
check('114 keyboard: Enter on the focused link opens the film list for that cinema', /\/movies\?cinemaId=[0-9a-f-]{36}$/.test(k.url()), k.url());

await browser.close();
await db.destroy();
const failed = results.filter((r) => !r.ok);
console.log(`\nSUMMARY ${results.length - failed.length}/${results.length} passed`);
writeFileSync(`${OUT}/e2e-d-review-log.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
