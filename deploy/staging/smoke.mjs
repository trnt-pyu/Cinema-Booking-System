import assert from 'node:assert/strict';
const origin = process.argv[2];
if (!origin || new URL(origin).origin !== origin) throw new Error('Usage: node deploy/staging/smoke.mjs <origin-without-trailing-slash>');
if (process.argv.length !== 3) throw new Error('Only preview staging is supported');
let count = 0;
let pageCsp;
const noStore = r => assert.match(r.headers.get('cache-control') || '', /\bno-store\b/i);
const policy = r => {
  const csp = r.headers.get('content-security-policy');
  assert.ok(csp);
  if (pageCsp) assert.equal(csp,pageCsp,'API/static CSP differs from staging HTML');
  else pageCsp = csp;
  if(origin.startsWith('https://')) assert.ok(r.headers.get('strict-transport-security'),'HTTPS HSTS missing');
  else assert.equal(r.headers.get('strict-transport-security'),null,'HSTS enabled on local HTTP');
};
async function check(name, path, options, verify) {
  const res = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(90000), ...options });
  const text = await res.text(); await verify(res, text); count++; console.log(`PASS ${name}: HTTP ${res.status}`);
}
const json = (res, text, status=200) => { noStore(res); policy(res); assert.equal(res.status,status); assert.match(res.headers.get('content-type')||'',/application\/json/i); return JSON.parse(text); };
const html = (res,text) => { noStore(res); policy(res); assert.equal(res.status,200); assert.match(res.headers.get('content-type')||'',/text\/html/i); assert.match(text,/<div id="root"/); assert.ok(res.headers.get('content-security-policy')); if(origin.startsWith('https://')) assert.ok(res.headers.get('strict-transport-security'),'HTTPS HSTS header missing'); };
try {
  console.log(`D08 smoke: ${origin} (preview) ${new Date().toISOString()}`);
  await check('SPA home','/',{headers:{Accept:'text/html'}},html);
  await check('SPA direct route','/movies',{headers:{Accept:'text/html'}},html);
  await check('API health','/api/v1/health',{},(r,t)=>assert.equal(json(r,t).status,'ok'));
  await check('PostgreSQL readiness','/api/v1/ready',{},(r,t)=>assert.equal(json(r,t).database,'connected'));
  await check('Movie catalog from API','/api/v1/movies',{},(r,t)=>{const result=json(r,t);assert.ok(Array.isArray(result.data)&&result.data.length>0,'Seeded movie catalog must be nonempty');});
  await check('Swagger UI','/docs/',{},(r,t)=>{assert.equal(r.status,200);assert.match(t,/swagger-ui/);noStore(r);policy(r);});
  await check('Swagger bundle','/docs/swagger-ui-bundle.js',{},(r,t)=>{assert.equal(r.status,200);assert.ok(t.length>10000);policy(r);assert.match(r.headers.get('cache-control')||'',/max-age=3600/);});
  await check('Swagger same-origin contract','/openapi.json',{},(r,t)=>{const s=json(r,t);assert.equal(s.servers[0].url,'/');assert.ok(s.paths['/api/v1/health']);});
  await check('Missing asset not HTML','/assets/d08-missing.js',{headers:{Accept:'text/html'}},(r,t)=>assert.equal(json(r,t,404).error.code,'NOT_FOUND'));
  await check('Environment file not public','/.env.staging',{},(r,t)=>assert.equal(json(r,t,404).error.code,'NOT_FOUND'));
  await check('Internal route blocked','/internal/v1/payments/refund',{},(r,t)=>assert.equal(json(r,t,404).error.code,'NOT_FOUND'));
  await check('Preview blocks login/write','/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'},(r,t)=>assert.equal(json(r,t,403).error.code,'STAGING_PREVIEW_ONLY'));
  await check('Unknown API not SPA','/api/v1/d08-missing',{headers:{Accept:'text/html'}},(r,t)=>assert.equal(json(r,t,404).error.code,'NOT_FOUND'));
  await check('Public asset served','/',{headers:{Accept:'text/html'}},async (r,t)=>{html(r,t);const m=t.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/);assert.ok(m,'SPA JS asset reference missing');const a=await fetch(origin+m[1],{signal:AbortSignal.timeout(90000)});assert.equal(a.status,200);assert.match(a.headers.get('content-type')||'',/javascript/);policy(a);assert.match(a.headers.get('cache-control')||'',/immutable/);assert.match(a.headers.get('cache-control')||'',/max-age=31536000/);assert.ok((await a.text()).length>0);});
  await check('Trusted origin configured','/api/v1/health',{headers:{Origin:origin}},(r,t)=>{json(r,t);assert.equal(r.headers.get('access-control-allow-origin'),origin);});
  await check('Foreign origin not granted','/api/v1/health',{headers:{Origin:'https://untrusted.example.test'}},(r,t)=>{json(r,t);assert.notEqual(r.headers.get('access-control-allow-origin'),'https://untrusted.example.test');assert.notEqual(r.headers.get('access-control-allow-origin'),'*');});
  for (const path of ['/api/v1/movies/search?q=demo','/api/v1/cinemas','/api/v1/showtimes','/api/v1/prices','/api/v1/rooms?cinemaId=aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa','/api/v1/rooms/bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb/seats']) {
    await check('Public catalog '+path,path,{},(r,t)=>assert.ok(Array.isArray(json(r,t).data)));
  }
  await check('Case-insensitive health','/API/V1/HEALTH',{},(r,t)=>assert.equal(json(r,t).status,'ok'));
  await check('Private check-in protected','/api/v1/check-in/showtimes',{},(r,t)=>assert.equal(json(r,t,403).error.code,'STAGING_PREVIEW_ONLY'));
  await check('Private attendees protected','/api/v1/showtimes/dddddddd-dddd-4ddd-dddd-dddddddddddd/attendees',{},(r,t)=>assert.equal(json(r,t,403).error.code,'STAGING_PREVIEW_ONLY'));
  await check('Unknown API mutation not dispatched','/api/v1/d08-missing',{method:'POST'},(r,t)=>assert.equal(json(r,t,404).error.code,'NOT_FOUND'));
  await check('Known catalog mutation blocked','/api/v1/movies',{method:'POST'},(r,t)=>assert.equal(json(r,t,403).error.code,'STAGING_PREVIEW_ONLY'));
  await check('Missing asset no-store','/assets/d08-missing-abcdefgh.js',{},(r,t)=>assert.equal(json(r,t,404).error.code,'NOT_FOUND'));
  console.log('D08 smoke PASS ('+count+'/'+count+')');
} catch (error) { console.error(`D08 smoke FAIL after ${count} checks: ${error.message}`); process.exitCode=1; }
