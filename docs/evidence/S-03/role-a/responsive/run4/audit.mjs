// Run with S03R_WORK pointing to the isolated application copy, servers already running.
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const dir=dirname(fileURLToPath(import.meta.url));
const require=createRequire(join(process.env.S03R_WORK || '/tmp/cbs-s03r-work','e2e/package.json'));
const { chromium }=require('playwright');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
const cases=[['login','/login'],['register','/register'],['forgot','/forgot-password'],['reset-form','/reset-password#token=synthetic_invalid_token_000000000000000000'],['profile','/profile','customer'],['dashboard','/admin','admin'],['movies','/admin/movies','admin'],['movies-create','/admin/movies','admin','Thêm Phim Mới'],['movies-edit','/admin/movies','admin','Sửa'],['cinemas','/admin/cinemas','admin'],['cinemas-edit','/admin/cinemas','admin','Sửa'],['rooms','/admin/rooms','admin'],['rooms-detail','/admin/rooms','admin'],['rooms-detail-seats','/admin/rooms','admin'],['rooms-detail-edit','/admin/rooms','admin'],['showtimes','/admin/showtimes','admin'],['showtimes-create','/admin/showtimes','admin','Tạo Suất Chiếu Mới'],['combos','/admin/combos','admin'],['combos-create','/admin/combos','admin','Thêm Combo Mới'],['combos-edit','/admin/combos','admin','Sửa']];
const results=[]; const sessions=new Map();
for(const width of [360,768,1280]) for(const [name,path,role,action] of cases){
 const key=width+'-'+(role||'public'); let session=sessions.get(key); if(!session){const context=await browser.newContext({viewport:{width,height:900}}); session={context,page:await context.newPage(),logged:false};sessions.set(key,session)} const {context,page}=session,errors=[]; page.removeAllListeners('pageerror');page.removeAllListeners('console');
 page.on('pageerror',e=>errors.push('pageerror: '+e.message));page.on('console',m=>{if(m.type()==='error')errors.push('console error: '+m.text().replace(/https?:\/\/\S+/g,'[url]').slice(0,200))});
 const row={name,width,path:path.split(/[?#]/)[0]};
 try{
  if(role&&!session.logged){await page.goto('http://127.0.0.1:5181/login');await page.getByLabel('Email',{exact:true}).fill(role+'@s03r.example.invalid');await page.getByLabel('Mật khẩu',{exact:true}).fill(process.env.S03R_PASSWORD||'SyntheticDemo123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await page.waitForURL('**/profile',{timeout:15000});session.logged=true;}
  await page.goto('http://127.0.0.1:5181'+path);await page.waitForTimeout(700);
  if(name.startsWith('rooms-detail')){await page.getByLabel('Cụm rạp',{exact:true}).selectOption({index:1});await page.waitForTimeout(600);if(name==='rooms-detail-seats'){await page.getByRole('button',{name:'Cấu hình ghế'}).first().click();await page.waitForTimeout(500)}if(name==='rooms-detail-edit'){await page.getByRole('button',{name:'Sửa',exact:true}).first().click();await page.waitForTimeout(300)}} if(action){const b=page.getByRole('button',{name:new RegExp(action,'i')}).first();await b.waitFor({state:'visible',timeout:6000});await b.click();await page.waitForTimeout(250)}
  // Wait for the route to render before taking the same DOM measurements.
  await page.locator('h1, h2').first().waitFor({state:'visible',timeout:10000});
  if (name === 'profile') await page.getByRole('link', {name:'Lịch sử đặt vé'}).waitFor({state:'visible',timeout:10000});
  row.urlPath=new URL(page.url()).pathname;
  row.details=await page.evaluate(()=>{
   const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
   const size=[...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea')].filter(visible).filter(e=>{const r=e.getBoundingClientRect();return r.width<24||r.height<24}).map(e=>({tag:e.tagName,text:(e.innerText||e.getAttribute('aria-label')||e.name||'').trim().slice(0,70),width:Math.round(e.getBoundingClientRect().width),height:Math.round(e.getBoundingClientRect().height)}));
   const measuredTargets=[...document.querySelectorAll('a[href],button')].filter(visible).filter(e=>['Đăng ký','Xác thực email','Quên mật khẩu?','Đăng nhập','Quay lại đăng nhập','Lịch sử đặt vé','Đổi mật khẩu qua email','Quản lý phòng','Cấu hình ghế'].includes(e.innerText.trim())).map(e=>({tag:e.tagName,text:e.innerText.trim(),href:e.getAttribute('href'),width:Math.round(e.getBoundingClientRect().width),height:Math.round(e.getBoundingClientRect().height)}));
   const unlabeled=[...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(visible).filter(e=>!e.labels?.length&&!e.getAttribute('aria-label')&&!e.getAttribute('aria-labelledby')).map(e=>({tag:e.tagName,name:e.name||e.id||e.type}));
   return {scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,smallTargets:size,measuredTargets,unlabeled,headings:[...document.querySelectorAll('h1,h2')].filter(visible).map(e=>e.textContent.trim().slice(0,120))};
  });
  let focus=null;for(let i=0;i<40;i++){await page.keyboard.press('Tab');focus=await page.evaluate(()=>{const e=document.activeElement,r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return {main:!!e?.closest('main,[role=main], [role=dialog]'),tag:e?.tagName,text:(e?.innerText||e?.getAttribute('aria-label')||e?.name||'').trim().slice(0,70),outline:s?.outlineStyle,outlineWidth:s?.outlineWidth,boxShadow:s?.boxShadow,visible:!!r&&r.width>0&&r.height>0}});if(focus.main)break}
  row.focus=focus;row.errors=errors;row.screenshot=name+'-'+width+'.png';await page.screenshot({path:join(dir,row.screenshot),fullPage:true});
  row.result=row.urlPath!==path.split(/[?#]/)[0]?'FAIL route':row.details.scrollWidth>row.details.clientWidth||row.details.smallTargets.length||row.details.unlabeled.length||!row.details.headings.length||!focus?.main||!focus?.visible||((focus.outline==='none'||focus.outlineWidth==='0px')&&focus.boxShadow==='none')||errors.length?'FAIL':'PASS';
 }catch(e){row.result='CHƯA XÁC MINH';row.error=e.message.split('\n')[0].replace(/https?:\/\/\S+/g,'[url]');row.errors=errors;await page.screenshot({path:join(dir,name+'-'+width+'-error.png'),fullPage:true}).catch(()=>{});}
 results.push(row);writeFileSync(join(dir,"results.json"),JSON.stringify({sha:"559d054e5dd9e974ebe307ef0c8d622266315c3f + uncommitted AuthPages.jsx, AdminCinemaPages.jsx and ProfilePage.test.jsx",timestamp:new Date().toISOString(),results},null,2));console.log(width,name,row.result);
}
await browser.close();writeFileSync(join(dir,'results.json'),JSON.stringify({sha:'559d054e5dd9e974ebe307ef0c8d622266315c3f + uncommitted AuthPages.jsx, AdminCinemaPages.jsx and ProfilePage.test.jsx',timestamp:new Date().toISOString(),results},null,2));writeFileSync(join(dir,'run.txt'),results.map(r=>`${r.width} ${r.name}: ${r.result}${r.error?' — '+r.error:''}`).join('\n')+'\n');
