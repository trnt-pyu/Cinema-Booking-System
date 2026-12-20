import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const base=process.env.R117_BASE??'http://localhost:5176', out=process.env.OUT??'.';
const results=[];
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
 for(const [width,height] of [[360,740],[768,1024],[1280,800]]) {
  const page=await browser.newPage({viewport:{width,height}});
  await page.goto(`${base}/login`); await page.getByLabel('Email').fill('e2e.customer@example.test');
  await page.getByLabel('Mật khẩu').fill(process.env.FIXTURE_PASSWORD ?? (() => { throw new Error('FIXTURE_PASSWORD required'); })()); await page.getByRole('button',{name:'Đăng nhập',exact:true}).click(); await page.waitForURL(u=>!u.pathname.startsWith('/login'));
  await page.goto(`${base}/account/bookings`); await page.getByRole('link',{name:'Xem chi tiết'}).first().waitFor();
  async function measure(label,loc){
   await loc.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab'); await page.waitForTimeout(500);
   const value=await loc.evaluate(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {focused:e===document.activeElement,focusVisible:e.matches(':focus-visible'),outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth,outlineColor:s.outlineColor,outlineOffset:s.outlineOffset,boxShadow:s.boxShadow,rect:{width:r.width,height:r.height}}});
   results.push({width,label,...value}); console.log(JSON.stringify(results.at(-1))); await page.screenshot({path:join(out,`focus-${label}-${width}-bf5fd6a.png`),fullPage:true});
  }
  await measure('history-select',page.locator('main select').first());
  await page.getByRole('link',{name:'Xem chi tiết'}).first().click(); await page.getByRole('link',{name:'Tra cứu vé bảo mật'}).waitFor();
  await measure('detail-back',page.getByRole('link',{name:'Quay lại lịch sử đặt vé'}));
  await measure('detail-ticket',page.getByRole('link',{name:'Tra cứu vé bảo mật'}));
  await page.close();
 }
} catch(e) {results.push({error:`${e.name}: ${String(e.message).split('\n')[0]}`});process.exitCode=1;}
finally {await browser.close();writeFileSync(join(out,'focus-117-bf5fd6a.json'),JSON.stringify(results,null,2));}
