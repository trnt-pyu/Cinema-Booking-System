import express from 'express';
import helmet from 'helmet';
import { createHmac,timingSafeEqual } from 'node:crypto';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import swaggerUi from 'swagger-ui-express';
const cookieName='__Host-d10-demo';
const file=p=>fileURLToPath(new URL('../staging/'+p,import.meta.url));
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function target(path){
  // Raw path only: no encoded segments, dot segments, backslashes or duplicate slashes.
  if(!/^\/[A-Za-z0-9_./-]*$/.test(path)||path.includes('//')||path.split('/').some(x=>x==='.'||x==='..'))return 'deny';
  if(/^\/(?:internal|api\/v1\/internal)(?:\/|$)/i.test(path))return 'deny';
  if(/^\/api\/v1\/payments(?:\/|$)/.test(path))return 3001;
  if(/^\/api\/v1(?:\/|$)/.test(path)||/^\/share(?:\/|$)/.test(path))return 3000;
  return 'static';
}
export function headersFor(req,cfg){
  const h={};
  // Positive allowlist; never accept forwarding, internal signing or hop-by-hop fields.
  for(const k of ['accept','accept-language','authorization','content-type','content-length','origin','referer','user-agent','if-none-match','if-modified-since','range','x-booking-access-token','x-request-id'])if(req.headers[k]!==undefined)h[k]=req.headers[k];
  if(req.headers.cookie)h.cookie=req.headers.cookie.split(';').filter(c=>c.trim().split('=')[0]!==cookieName).join(';');
  h.host=new URL(cfg.origin).host;h['x-forwarded-proto']='https';h['x-forwarded-host']=h.host;
  // Conservative socket identity: no unauthenticated ingress-provided IP chain.
  h['x-forwarded-for']=req.socket.remoteAddress||'127.0.0.1';
  return h;
}
function proxy(req,res,port,cfg){
  const upstream=request({host:'127.0.0.1',port,path:req.originalUrl,method:req.method,headers:headersFor(req,cfg),timeout:25000},r=>{
    res.status(r.statusCode||502);
    for(const [key,value] of Object.entries(r.headers)){
      if(!['connection','transfer-encoding','keep-alive','upgrade','proxy-authenticate','trailer','cache-control','content-security-policy','strict-transport-security'].includes(key)&&value!==undefined)res.setHeader(key,value);
    }
    r.pipe(res);
  });
  upstream.on('timeout',()=>upstream.destroy());
  upstream.on('error',()=>{if(!res.headersSent)res.status(502).json({error:{code:'UPSTREAM_UNAVAILABLE'}});else res.destroy()});
  res.on('close',()=>{if(!res.writableEnded)upstream.destroy()});req.pipe(upstream);
}
export function gateway(cfg,ready){
  const app=express();app.disable('x-powered-by');app.set('case sensitive routing',true);
  app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'",'https:'],imgSrc:["'self'",'data:','blob:','https:'],fontSrc:["'self'",'data:','https:'],connectSrc:["'self'"],frameSrc:['https://www.youtube.com','https://www.youtube-nocookie.com'],workerSrc:["'self'",'blob:'],mediaSrc:["'self'",'blob:','https:']}}}));
  app.use((req,res,next)=>{res.set('Cache-Control','no-store');if(target(req.originalUrl.split('?')[0])==='deny')return res.sendStatus(404);next()});
  app.get('/api/v1/ready',async(_req,res)=>{const ok=await ready();res.status(ok?200:503).json({status:ok?'ready':'unavailable'})});
  app.get('/api/v1/health',(_req,res)=>res.json({status:'ok'}));
  function mac(exp){return createHmac('sha256',cfg.derive('gate-cookie')).update(exp).digest('hex')}
  function authorized(req){const raw=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';const [e,m,...rest]=raw.split('.');return rest.length===0&&/^\d{10}$/.test(e||'')&&Number(e)>Date.now()/1000&&same(m,mac(e))}
  const form='<!doctype html><html lang="vi"><meta charset="utf-8"><title>Cinema – demo</title><h1>Cinema – restricted demo</h1><p>Chỉ dùng dữ liệu giả lập.</p><form method="post" action="/demo-access"><label>Mã truy cập <input name="key" type="password" required autocomplete="off"></label><button>Truy cập</button></form></html>';
  let attempts=0,windowStart=Date.now();
  app.get('/demo-access',(_req,res)=>res.type('html').send(form));
  app.post('/demo-access',express.urlencoded({extended:false,limit:'1kb'}),(req,res)=>{
    if(req.get('origin')!==cfg.origin)return res.sendStatus(403);
    if(Date.now()-windowStart>60000){attempts=0;windowStart=Date.now()}
    if(++attempts>10)return res.sendStatus(429);
    if(!same(req.body?.key,cfg.access))return res.sendStatus(403);
    const exp=String(Math.floor(Date.now()/1000)+4*3600);res.cookie(cookieName,exp+'.'+mac(exp),{secure:true,httpOnly:true,sameSite:'strict',path:'/',maxAge:4*3600000});res.redirect(303,'/');
  });
  app.use((req,res,next)=>{
    if(!authorized(req))return req.method==='GET'&&req.accepts('html')&&!req.path.startsWith('/api/')?res.redirect(303,'/demo-access'):res.sendStatus(403);
    if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.get('origin')!==cfg.origin)return res.sendStatus(403);
    next();
  });
  // Read-only, escaped sandbox inbox. Never proxy Mailpit's admin API or WebSocket.
  app.get('/demo-mail',async(_req,res)=>{
    try{
      const r=await fetch('http://127.0.0.1:8025/api/v1/messages?limit=30',{signal:AbortSignal.timeout(3000)});if(!r.ok)throw Error();
      const data=await r.json();
      const items=(data.messages||[]).map(m=>'<li><a href="/demo-mail/'+encodeURIComponent(m.ID)+'">'+escape(m.Subject)+'</a> — '+escape((m.To||[]).map(t=>t.Address).join(', '))+'</li>').join('');
      res.type('html').send('<!doctype html><meta charset="utf-8"><title>Sandbox inbox</title><h1>Sandbox inbox</h1><p>Không gửi email thật. <a href="/demo-mail">Tải lại</a></p><ul>'+items+'</ul>');
    }catch{res.sendStatus(503)}
  });
  app.get('/demo-mail/:id',async(req,res)=>{
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(req.params.id))return res.sendStatus(404);
    try{const r=await fetch('http://127.0.0.1:8025/api/v1/message/'+req.params.id,{signal:AbortSignal.timeout(3000)});if(!r.ok)return res.sendStatus(404);const m=await r.json();
      const body=escape(m.Text||'');res.type('html').send('<!doctype html><meta charset="utf-8"><title>Sandbox message</title><a href="/demo-mail">Inbox</a><h1>'+escape(m.Subject)+'</h1><pre style="white-space:pre-wrap">'+body+'</pre>');
    }catch{res.sendStatus(503)}
  });
  app.use((req,res,next)=>{const p=target(req.originalUrl.split('?')[0]);return typeof p==='number'?proxy(req,res,p,cfg):next()});
  app.get('/openapi.json',(_req,res)=>res.sendFile(file('swagger/openapi.json')));
  app.get('/docs',(_req,res)=>res.redirect(302,'/docs/'));
  app.use('/docs',express.static(file('swagger'),{index:'index.html',cacheControl:false}));
  app.use('/docs',...swaggerUi.serve);
  app.use(express.static(file('public'),{index:false,redirect:false,cacheControl:false}));
  app.use((req,res)=>req.method==='GET'&&req.accepts('html')&&!req.path.startsWith('/demo-mail')?res.sendFile(file('public/index.html')):res.sendStatus(404));
  app.use((_err,_req,res,_next)=>{if(!res.headersSent)res.sendStatus(400);else res.destroy()});
  return app;
}
