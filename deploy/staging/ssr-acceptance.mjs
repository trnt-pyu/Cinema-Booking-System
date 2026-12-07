// D08 public Preview acceptance, no credentials or business writes.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { escapeHtml } from '../../backend/src/modules/share/share.render.js';
import { canonicalMetadataChecks } from './ssr-metadata.mjs';

const [origin, flag, out, ...extra] = process.argv.slice(2);
const url = new URL(origin);
const cloud = 'https://cinema-booking-staging.onrender.com';
const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
assert.ok(url.origin === origin && (local || origin === cloud), 'Approved cloud or loopback origin required');
assert.ok(!extra.length && ((!flag && !out) || (flag === '--out' && out)), 'Usage: ssr-acceptance.mjs ORIGIN [--out FILE]');
const report = { origin, timestamp: new Date().toISOString(), checks: [], result: 'FAIL' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noStore = r => assert.match(r.headers.get('cache-control') || '', /\bno-store\b/i);
function policy(r) {
  assert.equal(r.headers.has('set-cookie'), false);
  assert.equal(r.headers.has('x-powered-by'), false);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const csp = r.headers.get('content-security-policy') || '';
  assert.match(csp, /(?:^|;\s*)default-src 'self'(?:;|$)/);
  assert.match(csp, /(?:^|;\s*)script-src 'self'(?:;|$)/);
  assert.match(csp, /(?:^|;\s*)object-src 'none'(?:;|$)/);
  assert.match(csp, /(?:^|;\s*)img-src [^;]*\bhttps:/);
  if (!local) assert.match(r.headers.get('strict-transport-security') || '', /\bmax-age=[1-9]\d*/i);
}
function json(r, body, status, code) {
  assert.equal(r.status, status);
  assert.match(r.headers.get('content-type') || '', /application\/json/i);
  policy(r); noStore(r);
  const parsed = JSON.parse(body);
  if (code) assert.equal(parsed.error?.code, code);
  return parsed;
}
function html(r, status) {
  assert.equal(r.status, status);
  assert.match(r.headers.get('content-type') || '', /text\/html/i);
  policy(r);
}
async function check(name, path, opts, verify, target = origin) {
  const entry = { name, path, method: opts.method || 'GET', result: 'FAIL' };
  report.checks.push(entry);
  try {
    const r = await fetch(target + path, { ...opts, redirect: 'manual', signal: AbortSignal.timeout(90000) });
    entry.status = r.status;
    entry.headers = Object.fromEntries(['content-type','cache-control','content-security-policy','strict-transport-security','x-content-type-options'].map(k => [k,r.headers.get(k)]));
    entry.hasSetCookie = r.headers.has('set-cookie');
    const result = await verify(r, await r.text());
    entry.result = 'PASS';
    console.log('PASS ' + name + ': HTTP ' + r.status);
    return result;
  } catch (e) {
    // No response body, cookie value, assertion actual/expected or credentials in logs.
    entry.error = e.code === 'ERR_ASSERTION' ? 'assertion failed' : 'request or parsing failed';
    console.error('FAIL ' + name + ': ' + (entry.status ?? 'no HTTP response') + ' (' + entry.error + ')');
    throw e;
  }
}
const get = { headers: { Accept: 'text/html' } };
try {
  if (!local) await check('HTTP redirects to HTTPS', '/', {}, r => {
    assert.ok([301,302,307,308].includes(r.status));
    const location = r.headers.get('location');
    assert.ok(location, 'Missing HTTPS redirect location');
    const destination = new URL(location, 'http://' + url.host);
    assert.equal(destination.href, cloud + '/');
  }, 'http://' + url.host);
  await check('Health', '/api/v1/health', {}, (r,t) => assert.equal(json(r,t,200).status,'ok'));
  await check('Readiness', '/api/v1/ready', {}, (r,t) => assert.equal(json(r,t,200).database,'connected'));
  const movies = await check('Public catalog', '/api/v1/movies', {}, (r,t) => {
    const data = json(r,t,200).data;
    assert.ok(Array.isArray(data) && data.length);
    return data;
  });
  const selected = movies.find(m => m && typeof m.id === 'string' && uuid.test(m.id) && typeof m.title === 'string' && m.title.trim());
  if (!selected) {
    report.preconditionError = 'No public movie with a valid UUID and non-empty title';
    assert.fail(report.preconditionError);
  }
  const movie = await check('Public movie detail', '/api/v1/movies/' + selected.id, {}, (r,t) => {
    const m = json(r,t,200).data;
    assert.equal(m.id,selected.id); assert.equal(m.title,selected.title); return m;
  });
  report.movie = { id: movie.id, title: movie.title };
  const path = '/share/movies/' + movie.id;
  const canonical = origin + path;
  const title = escapeHtml(movie.title);
  const cache = r => {
    const c = r.headers.get('cache-control') || '';
    assert.match(c, /\bpublic\b/i); assert.match(c, /\bmax-age=60\b/i);
    assert.doesNotMatch(c, /\b(?:no-store|private)\b/i);
  };
  const ssr = (r,t) => {
    // Diagnostic booleans only; never log HTML, secrets or response bodies.
    const contentType = r.headers.get('content-type') || '';
    const cacheControl = r.headers.get('cache-control') || '';
    const checks = {
      http200: r.status === 200,
      html: /text\/html/i.test(contentType),
      publicCache: /\bpublic\b/i.test(cacheControl) && /\bmax-age=60\b/i.test(cacheControl) && !/\b(?:no-store|private)\b/i.test(cacheControl),
      h1: t.includes('<h1>'+title+'</h1>'),
      ogTitle: t.includes('<meta property="og:title" content="'+title+'">'),
      ogType: t.includes('<meta property="og:type" content="video.movie">'),
      ...canonicalMetadataChecks(t, canonical),
      bookingLink: t.includes('href="/movies/'+movie.id+'"'),
      noScripts: !/<script\b/i.test(t),
      noSpaRoot: !/<div id="root"/i.test(t),
      noCookie: !r.headers.has('set-cookie'),
    };
    report.checks.at(-1).ssrChecks = checks;
    console.log('SSR diagnostics: ' + JSON.stringify(checks));
    html(r,200); cache(r);
    assert.ok(Object.values(checks).every(Boolean), 'SSR representation mismatch');
  };
  await check('SSR GET and metadata', path, get, ssr);
  await check('SSR HEAD', path, {...get,method:'HEAD'}, (r,t) => { html(r,200); cache(r); assert.equal(t,''); });
  await check('SSR trailing slash', path+'/', get, ssr);
  await check('SSR canonical ignores forwarded host', path, {
    headers: { ...get.headers, 'X-Forwarded-Host': 'untrusted.example.test' },
  }, (r, t) => {
    ssr(r, t);
    // Explicitly require exactly one canonical and one og:url, both from trusted origin.
    const checks = canonicalMetadataChecks(t, canonical);
    const forwardedHostAbsent = !t.includes('untrusted.example.test');
    report.checks.at(-1).ssrChecks.forwardedHostAbsent = forwardedHostAbsent;
    console.log('Forwarded-host diagnostics: ' + JSON.stringify({ ...checks, forwardedHostAbsent }));
    assert.ok(checks.canonical && checks.ogUrl && forwardedHostAbsent, 'Trusted canonical metadata mismatch');
  });
  await check('CSR route stays SPA', '/movies/'+movie.id, get, (r,t) => { html(r,200); noStore(r); assert.match(t,/<div id="root"/); assert.ok(!t.includes('<h1>'+title+'</h1>')); });
  const errorPage = (status,message) => (r,t) => {
    html(r,status); noStore(r); assert.ok(t.includes('<h1>'+message+'</h1>'));
    assert.doesNotMatch(t, /<meta property="og:title"|<div id="root"|<script\b/i);
  };
  await check('Invalid UUID', '/share/movies/not-a-uuid', get, errorPage(400,'Mã phim không hợp lệ.'));
  await check('Unknown movie', '/share/movies/'+randomUUID(), get, errorPage(404,'Không tìm thấy phim.'));
  await check('Invalid UUID HEAD', '/share/movies/not-a-uuid', {...get,method:'HEAD'}, (r,t) => { html(r,400); noStore(r); assert.equal(t,''); });
  const deny = (status,code) => (r,t) => json(r,t,status,code);
  await check('Extra share segment', path+'/extra', get, deny(404,'NOT_FOUND'));
  await check('Missing share ID', '/share/movies/', get, deny(404,'NOT_FOUND'));
  await check('Share POST empty body blocked', path, {method:'POST'}, deny(403,'STAGING_PREVIEW_ONLY'));
  await check('Share OPTIONS blocked', path, {method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET'}}, deny(403,'STAGING_PREVIEW_ONLY'));
  await check('Private profile blocked', '/api/v1/users/me', {}, deny(403,'STAGING_PREVIEW_ONLY'));
  await check('Private booking blocked', '/api/v1/bookings', {}, deny(403,'STAGING_PREVIEW_ONLY'));
  await check('Internal route blocked', '/internal/v1/payments/refund', {}, deny(404,'NOT_FOUND'));
  await check('Swagger UI', '/docs/', {}, (r,t) => { html(r,200); noStore(r); assert.match(t,/swagger-ui/); });
  await check('Swagger same-origin contract', '/openapi.json', {}, (r,t) => { const s=json(r,t,200); assert.equal(s.servers[0].url,'/'); assert.ok(s.paths['/api/v1/health']); });
  report.result = 'PASS';
} catch {
  // check() already logs its own sanitized failures; report preconditions separately.
  if (!report.checks.some(entry => entry.result === 'FAIL')) {
    report.preconditionError ??= 'Acceptance failed outside an HTTP check';
    console.error('FAIL D08 SSR precondition: ' + report.preconditionError);
  }
  process.exitCode = 1;
} finally {
  report.passed = report.checks.filter(x => x.result === 'PASS').length;
  console.log('D08 SSR acceptance '+report.result+': '+report.passed+'/'+report.checks.length+' executed');
  if (out) await writeFile(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}
