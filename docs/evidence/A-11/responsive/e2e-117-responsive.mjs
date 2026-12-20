import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = process.env.OUT || dirname(fileURLToPath(import.meta.url));
const BASE = process.env.R117_BASE || 'http://localhost:5173';
const EMAIL = process.env.R117_EMAIL || 'e2e.customer@example.test';
const PASSWORD = process.env.R117_PASSWORD || (() => { throw new Error('R117_PASSWORD required'); })();
const EXPECTED_CHECKS_PER_VIEWPORT = 20;
const results = [];
function check(width, name, ok, details = {}) {
  results.push({ viewport: width, name, ok: Boolean(ok), details });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${width} ${name} ${JSON.stringify(details)}`);
}
const browser = await chromium.launch({ channel: 'chrome', headless: true });
for (const [width, height] of [[360, 740], [768, 1024], [1280, 800]]) {
  const context = await browser.newContext({ viewport: { width, height }, timezoneId: 'UTC' });
  const page = await context.newPage();
  let cancelAttempts = 0;
  let startsAt = null, totalAmountVnd = null;
  const firstCheck = results.length;
  await page.route('**/*', async route => {
    const request = route.request();
    if (request.method() === 'POST' && /\/cancel\/?$/.test(new URL(request.url()).pathname)) {
      cancelAttempts++;
      return route.abort();
    }
    return route.continue();
  });
  page.on('response', async response => {
    if (response.request().method() !== 'GET' || !/\/api\/.*\/bookings\/E2E-[^/]+$/.test(new URL(response.url()).pathname)) return;
    try {
      const body = await response.json();
      const booking = body.data ?? body;
      startsAt = booking.startsAt ?? booking.showtime?.startsAt ?? null;
      totalAmountVnd = booking.totalAmountVnd ?? null;
    } catch { /* reported by the showtime check */ }
  });
  const overflow = async stage => {
    const values = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: innerWidth }));
    check(width, `${stage}: overflow`, values.scrollWidth <= values.innerWidth, values);
  };
  const heading = async stage => {
    const title = await page.title();
    const headings = await page.locator('main h1').allTextContents();
    check(width, `${stage}: title and h1`, Boolean(title.trim()) && headings.some(h => h.trim()), { title, headings });
  };
  const targets = async (stage, scope) => {
    const items = await scope.locator('a, button, input, select, [role="button"], [role="combobox"]').evaluateAll(elements => elements.filter(e => {
      const s = getComputedStyle(e), r = e.getBoundingClientRect();
      return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
    }).map(e => {
      const r = e.getBoundingClientRect();
      const labelled = (e.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent?.trim() || '').join(' ').trim();
      const name = e.getAttribute('aria-label') || labelled || e.labels?.[0]?.innerText || e.innerText?.trim() || e.value || e.getAttribute('title') || '(không có tên)';
      return { element: e.tagName.toLowerCase(), name, width: +r.width.toFixed(2), height: +r.height.toFixed(2) };
    }));
    const offenders = items.filter(x => x.width < 24 || x.height < 24);
    check(width, `${stage}: targets >= 24x24`, items.length > 0 && offenders.length === 0, { count: items.length, offenders });
  };
  try {
    await page.goto(`${BASE}/login`);
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Mật khẩu').fill(PASSWORD);
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await page.waitForURL(u => !u.pathname.startsWith('/login'));
    await page.goto(`${BASE}/account/bookings`);
    await page.waitForFunction(() => document.body.innerText.includes('E2E-'), null, { timeout: 10000 });
    await overflow('history'); await heading('history'); await targets('history', page.locator('main'));
    await page.screenshot({ path: join(OUT, `117-history-${width}.png`), fullPage: true });
    await page.getByRole('link', { name: 'Xem chi tiết' }).first().click();
    await page.waitForURL(/\/account\/bookings\/E2E-/);
    await page.getByRole('button', { name: 'Hủy đặt vé', exact: true }).waitFor({ timeout: 10000 });
    await overflow('detail'); await heading('detail'); await targets('detail', page.locator('main'));
    const textByLabel = async label => page.locator('dt').filter({ hasText: label }).first().locator('xpath=following-sibling::dd[1]').innerText().catch(() => '');
    const money = await textByLabel('Tổng tiền');
    const expectedMoney = typeof totalAmountVnd === 'number' && Number.isFinite(totalAmountVnd) ? new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(totalAmountVnd) : null;
    check(width, 'detail: Intl VND', expectedMoney !== null && money.replace(/\s/g, '') === expectedMoney.replace(/\s/g, '') && money.includes('₫'), { apiTotalAmountVnd: totalAmountVnd, actual: money, expected: expectedMoney });
    const showtime = await textByLabel('Suất chiếu');
    const date = new Date(startsAt);
    const expectedTime = startsAt && !Number.isNaN(date.getTime()) ? `${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' })} · ${date.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` : null;
    check(width, 'detail: Vietnam showtime', expectedTime !== null && showtime === expectedTime, { apiStartsAt: startsAt, actual: showtime, expected: expectedTime, browserTimezone: 'UTC' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(OUT, `117-detail-${width}.png`), fullPage: true });
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    let reached = false, tabs = 0, previousFocus = null;
    for (; tabs < 100; tabs++) {
      previousFocus = await page.evaluateHandle(() => document.activeElement);
      await page.keyboard.press('Tab');
      if (await page.getByRole('button', { name: 'Hủy đặt vé', exact: true }).evaluate(e => document.activeElement === e)) { reached = true; tabs++; break; }
    }
    check(width, 'keyboard: Tab reaches cancel', reached, { tabs });
    const focusStyle = await page.getByRole('button', { name: 'Hủy đặt vé', exact: true }).evaluate(e => { const s = getComputedStyle(e); return { focused: document.activeElement === e, outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth, outlineColor: s.outlineColor, boxShadow: s.boxShadow }; });
    check(width, 'keyboard: visible focus', focusStyle.focused && ((focusStyle.outlineStyle !== 'none' && focusStyle.outlineStyle !== 'hidden' && parseFloat(focusStyle.outlineWidth) > 0) || focusStyle.boxShadow !== 'none'), focusStyle);
    const focusPosition = await page.evaluate(() => {
      const rect = document.activeElement.getBoundingClientRect();
      const headers = [...document.querySelectorAll('header')].filter(e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return (s.position === 'sticky' || s.position === 'fixed') && r.width > 0 && r.height > 0 && r.top <= 0 && r.bottom > 0; });
      return { top: rect.top, headerHeight: Math.max(0, ...headers.map(e => e.getBoundingClientRect().bottom)) };
    });
    check(width, 'keyboard: focus not obscured by header', focusPosition.top >= focusPosition.headerHeight, focusPosition);
    await page.keyboard.press('Shift+Tab');
    const returnedPrevious = await page.evaluate(previous => document.activeElement === previous, previousFocus);
    check(width, 'keyboard: Shift+Tab returns to previous', reached && returnedPrevious, { returnedPrevious });
    await page.keyboard.press('Tab');
    const cancelFocused = await page.getByRole('button', { name: 'Hủy đặt vé', exact: true }).evaluate(e => document.activeElement === e);
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    const openedByEnter = await dialog.isVisible().catch(() => false) || await dialog.waitFor({ timeout: 2000 }).then(() => true).catch(() => false);
    check(width, 'keyboard: Enter opens dialog', cancelFocused && openedByEnter, { cancelFocused, openedByEnter });
    if (!openedByEnter) throw new Error('Enter did not open dialog');
    await overflow('dialog'); await targets('dialog', dialog);
    const dialogInfo = await dialog.evaluate(e => { const r = e.getBoundingClientRect(); const ids = e.getAttribute('aria-labelledby'); return { box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }, viewport: { width: innerWidth, height: innerHeight }, ariaLabel: e.getAttribute('aria-label'), ariaLabelledby: ids, labelledText: ids?.split(/\s+/).map(id => document.getElementById(id)?.textContent?.trim()).join(' ') || '' }; });
    const buttons = await dialog.locator('button').evaluateAll(es => es.map(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return { name: e.getAttribute('aria-label') || e.innerText.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom, visible: s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }; }));
    check(width, 'dialog: fits and buttons visible', dialogInfo.box.left >= 0 && dialogInfo.box.right <= width && dialogInfo.box.top >= 0 && dialogInfo.box.bottom <= height && buttons.length > 0 && buttons.every(b => b.visible), { box: dialogInfo.box, viewport: dialogInfo.viewport, buttons });
    check(width, 'dialog: accessible name', Boolean(dialogInfo.ariaLabel?.trim() || (dialogInfo.ariaLabelledby && dialogInfo.labelledText.trim())), { ariaLabel: dialogInfo.ariaLabel, ariaLabelledby: dialogInfo.ariaLabelledby, labelledText: dialogInfo.labelledText });
    await page.screenshot({ path: join(OUT, `117-cancel-dialog-${width}.png`), fullPage: true });
    const initialInside = await dialog.evaluate(e => e.contains(document.activeElement));
    const focusSequence = [];
    for (let i = 0; i < buttons.length + 2; i++) {
      await page.keyboard.press('Tab');
      focusSequence.push(await dialog.evaluate(e => ({ inside: e.contains(document.activeElement), name: document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim() || document.activeElement?.tagName })));
    }
    check(width, 'keyboard: dialog focus and Tab cycle', initialInside && focusSequence.every(x => x.inside) && new Set(focusSequence.map(x => x.name)).size >= buttons.length, { initialInside, focusSequence });
    await page.keyboard.press('Escape');
    const closed = await dialog.isHidden();
    // The dialog restores focus after its close transition; allow up to 2 s instead of reading it in the same tick.
    const cancelButton = page.getByRole('button', { name: 'Hủy đặt vé', exact: true });
    const restored = await cancelButton.evaluate(e => new Promise(resolve => {
      const deadline = Date.now() + 2000;
      const poll = () => (e === document.activeElement ? resolve(true) : Date.now() > deadline ? resolve(false) : setTimeout(poll, 50));
      poll();
    }));
    check(width, 'keyboard: Escape closes and restores focus', closed && restored, { closed, restored });
  } catch (error) {
    check(width, 'execution', false, { error: String(error).split('\n')[0] });
  } finally {
    check(width, 'safety: no POST /cancel', cancelAttempts === 0, { blockedAttempts: cancelAttempts });
    const count = results.length - firstCheck;
    if (count !== EXPECTED_CHECKS_PER_VIEWPORT) {
      check(width, 'execution: check count', false, { actual: count, expected: EXPECTED_CHECKS_PER_VIEWPORT });
    }
    await context.close();
  }
}
await browser.close();
writeFileSync(join(OUT, 'e2e-117-responsive-log.json'), JSON.stringify(results, null, 2) + '\n');
console.log(`SUMMARY ${results.filter(r => r.ok).length}/${results.length} passed`);
process.exitCode = results.some(r => !r.ok) ? 1 : 0;
