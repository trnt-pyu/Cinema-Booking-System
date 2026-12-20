import { chromium } from 'playwright';
import knex from 'knex';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Run only against a disposable, seeded database; this changes fixture states.
const base = process.env.R117_BASE ?? 'http://localhost:5176';
const out = process.env.OUT ?? '.';
const db = knex({ client: 'pg', connection: process.env.DATABASE_URL });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` ${detail}` : ''}`); };
let browser;
try {
  const user = await db('users').where({email:'e2e.customer@example.test'}).first('id');
  const booking = await db('bookings').where({user_id:user.id,status:'confirmed'}).first('id','reference_code');
  const payment = await db('payments').where({booking_id:booking.id}).first('id');
  browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  await page.goto(`${base}/login`);
  await page.getByLabel('Email').fill('e2e.customer@example.test');
  await page.getByLabel('Mật khẩu').fill(process.env.FIXTURE_PASSWORD ?? (() => { throw new Error('FIXTURE_PASSWORD required'); })());
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await page.waitForURL(u => !u.pathname.startsWith('/login'));
  await page.goto(`${base}/profile`);
  await page.getByRole('main').getByRole('link',{name:'Lịch sử đặt vé'}).click();
  await page.getByText(booking.reference_code,{exact:false}).first().waitFor();
  check('Profile to History contains the seeded booking', true);
  await page.locator(`a[href="/account/bookings/${booking.reference_code}"]`).click();
  await page.getByRole('heading',{name:booking.reference_code,exact:true}).waitFor();
  check('History to Detail matches the seeded reference', new URL(page.url()).pathname.endsWith(booking.reference_code));
  const link = page.getByRole('link',{name:'Tra cứu vé bảo mật'});
  await link.waitFor();
  await page.screenshot({path:join(out,'ticket-journey-detail-1280.png'),fullPage:true});
  await page.setViewportSize({width:360,height:800});
  await page.screenshot({path:join(out,'ticket-journey-detail-360.png'),fullPage:true});
  await page.setViewportSize({width:1280,height:800});
  const exposure = await page.evaluate(() => ({qr:document.querySelectorAll('canvas,img[src^="data:"],svg[data-qr],[data-qr-token],[data-otp]').length, sensitive:/(?:access_token|qr_token|otp)=/i.test(document.documentElement.outerHTML+location.href)}));
  check('Detail has no tested QR/token/OTP patterns', !exposure.qr && !exposure.sensitive && !new URL(page.url()).search);
  await page.locator('body').click({position:{x:1,y:1}});
  let focused = false;
  for(let i=0;i<40;i++){await page.keyboard.press('Tab'); if(await link.evaluate(e=>e===document.activeElement)){focused=true;break;}}
  const focus = await link.evaluate(e=>{const s=getComputedStyle(e);return {style:s.outlineStyle,width:s.outlineWidth,color:s.outlineColor,offset:s.outlineOffset,visible:e.matches(':focus-visible')};});
  await page.screenshot({path:join(out,'ticket-journey-focus-1280.png'),fullPage:true});
  check('Tab reaches ticket link with focus-visible outline', focused && focus.visible && focus.style!=='none' && parseFloat(focus.width)>0, JSON.stringify(focus));
  await link.click();
  await page.waitForURL(u=>u.pathname==='/tickets');
  check('Mouse click activates link at /tickets', !new URL(page.url()).search && !new URL(page.url()).hash);
  await page.goBack();
  await link.waitFor();
  await page.locator('body').click({position:{x:1,y:1}});
  for(let i=0;i<40;i++){await page.keyboard.press('Tab'); if(await link.evaluate(e=>e===document.activeElement)) break;}
  await page.keyboard.press('Enter');
  await page.waitForURL(u=>u.pathname==='/tickets');
  check('Enter activates link: exact /tickets without query or fragment',new URL(page.url()).pathname==='/tickets' && !new URL(page.url()).search && !new URL(page.url()).hash);
  await page.getByLabel('Mã đặt vé').waitFor();
  check('Ticket lookup form visible', await page.getByLabel('Mã đặt vé').isVisible() && await page.getByLabel('Email nhận vé').isVisible());
  const lookupExposure = await page.evaluate(() => ({qr:document.querySelectorAll('canvas,img[src^="data:"],svg[data-qr],[data-qr-token],[data-otp]').length, sensitive:/(?:access_token|qr_token|otp)=/i.test(document.documentElement.outerHTML+location.href)}));
  check('Lookup form has no tested QR/token/OTP patterns', !lookupExposure.qr && !lookupExposure.sensitive);
  await page.screenshot({path:join(out,'ticket-journey-form-1280.png'),fullPage:true});
  await page.setViewportSize({width:360,height:800}); await page.screenshot({path:join(out,'ticket-journey-form-360.png'),fullPage:true}); await page.setViewportSize({width:1280,height:800});
  for(const state of ['pending','refund_pending','refunded','cancelled']) {
    await db('booking_cancellation_intents').where({booking_id:booking.id}).del();
    await db('bookings').where({id:booking.id}).update({status:state==='pending'?'pending':state==='cancelled'?'cancelled':'confirmed'});
    await db('payments').where({id:payment.id}).update({status:state==='refunded'?'refunded':'succeeded'});
    if(state==='refund_pending') await db('booking_cancellation_intents').insert({booking_id:booking.id,payment_id:payment.id,refund_idempotency_key:randomUUID(),status:'refund_pending'});
    await page.goto(`${base}/account/bookings/${booking.reference_code}`);
    await page.getByRole('heading',{name:booking.reference_code,exact:true}).waitFor();
    const section=page.getByRole('region',{name:'Vé điện tử'});
    check(`${state}: no ticket CTA`,await section.getByRole('link').count()===0);
  }
  console.log('OTP/QR: NOT RUN — no local mailbox configured; lookup form only.');
} catch (error) { check('execution completed',false,`${error.name}: ${String(error.message).split('\n')[0]}`); }
finally {
  await browser?.close(); await db.destroy();
  writeFileSync(join(out,'e2e-117-ticket-journey-log.json'),JSON.stringify(results,null,2));
  console.log(`SUMMARY ${results.filter(x=>x.ok).length}/${results.length} passed`);
  if(results.some(x=>!x.ok)) process.exitCode=1;
}
