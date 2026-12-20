// Run with S03R_WORK pointing to the isolated application copy, servers already running.
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const dir=dirname(fileURLToPath(import.meta.url));
const require=createRequire(join(process.env.S03R_WORK || '/tmp/cbs-s03r-work','e2e/package.json'));
const { chromium }=require('playwright');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
const cases=[['login','/login'],['register','/register'],['forgot','/forgot-password'],['reset','/reset-password?token=synthetic-invalid-token'],['profile','/profile','customer'],['dashboard','/admin','admin'],['movies','/admin/movies','admin'],['movies-create','/admin/movies','admin','Thêm Phim Mới'],['movies-edit','/admin/movies','admin','Sửa'],['cinemas','/admin/cinemas','admin'],['cinemas-edit','/admin/cinemas','admin','Sửa'],['rooms','/admin/rooms','admin'],['showtimes','/admin/showtimes','admin'],['showtimes-create','/admin/showtimes','admin','Tạo Suất Chiếu Mới'],['combos','/admin/combos','admin'],['combos-create','/admin/combos','admin','Thêm Combo Mới'],['combos-edit','/admin/combos','admin','Sửa']];
const results=[];
for(const width of [360,768,1280]) for(const [name,path,role,action] of cases){
 const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push('pageerror: '+e.message));page.on('console',m=>{if(m.type()==='error')errors.push('console error: '+m.text().replace(/https?:\/\/\S+/g,'[url]').slice(0,200))});
 const row={name,width,path:path.split('?')[0]};
 try{
  if(role){await page.goto('http://127.0.0.1:5180/login');await page.getByLabel('Email',{exact:true}).fill(role+'@s03r.example.invalid');await page.getByLabel('Mật khẩu',{exact:true}).fill(process.env.S03R_PASSWORD||'SyntheticDemo123');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await page.waitForURL('**/profile',{timeout:15000});}
  await page.goto('http://127.0.0.1:5180'+path);await page.waitForTimeout(700);
  if(action){const b=page.getByRole('button',{name:new RegExp(action,'i')}).first();await b.waitFor({state:'visible',timeout:6000});await b.click();await page.waitForTimeout(250)}
  row.urlPath=new URL(page.url()).pathname;
  row.details=await page.evaluate(()=>{
   const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
   const size=[...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea')].filter(visible).filter(e=>{const r=e.getBoundingClientRect();return r.width<24||r.height<24}).map(e=>({tag:e.tagName,text:(e.innerText||e.getAttribute('aria-label')||e.name||'').trim().slice(0,70),width:Math.round(e.getBoundingClientRect().width),height:Math.round(e.getBoundingClientRect().height)}));
   const unlabeled=[...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(visible).filter(e=>!e.labels?.length&&!e.getAttribute('aria-label')&&!e.getAttribute('aria-labelledby')).map(e=>({tag:e.tagName,name:e.name||e.id||e.type}));
   return {scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,smallTargets:size,unlabeled,headings:[...document.querySelectorAll('h1,h2')].filter(visible).map(e=>e.textContent.trim().slice(0,120))};
  });
  let focus=null;for(let i=0;i<40;i++){await page.keyboard.press('Tab');focus=await page.evaluate(()=>{const e=document.activeElement,r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return {main:!!e?.closest('main,[role=main], [role=dialog]'),tag:e?.tagName,text:(e?.innerText||e?.getAttribute('aria-label')||e?.name||'').trim().slice(0,70),outline:s?.outlineStyle,outlineWidth:s?.outlineWidth,boxShadow:s?.boxShadow,visible:!!r&&r.width>0&&r.height>0}});if(focus.main)break}
  row.focus=focus;row.errors=errors;row.screenshot=name+'-'+width+'.png';await page.screenshot({path:join(dir,row.screenshot),fullPage:true});
  row.result=row.urlPath!==path.split('?')[0]?'FAIL route':row.details.scrollWidth>row.details.clientWidth||row.details.smallTargets.length||row.details.unlabeled.length||!row.details.headings.length||!focus?.main||!focus?.visible||((focus.outline==='none'||focus.outlineWidth==='0px')&&focus.boxShadow==='none')||errors.length?'FAIL':'PASS';
 }catch(e){row.result='CHƯA XÁC MINH';row.error=e.message.split('\n')[0].replace(/https?:\/\/\S+/g,'[url]');row.errors=errors;await page.screenshot({path:join(dir,name+'-'+width+'-error.png'),fullPage:true}).catch(()=>{});}
 results.push(row);writeFileSync(join(dir,"results.json"),JSON.stringify({sha:"478e8cbf7cf623c6a8528f25fa7875e2120d255e",timestamp:new Date().toISOString(),results},null,2));console.log(width,name,row.result);await context.close();
}
await browser.close();writeFileSync(join(dir,'results.json'),JSON.stringify({sha:'478e8cbf7cf623c6a8528f25fa7875e2120d255e',timestamp:new Date().toISOString(),results},null,2));writeFileSync(join(dir,'run.txt'),results.map(r=>`${r.width} ${r.name}: ${r.result}${r.error?' — '+r.error:''}`).join('\n')+'\n');
