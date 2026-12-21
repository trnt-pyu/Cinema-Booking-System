import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, previewAllowed, previewDisposition, previewPreflightAllowed, spaNavigation, isApi, isInternal } from './config.mjs';
const env = { NODE_ENV:'production', DATABASE_URL:'postgresql://test:qa-only@db:5432/cinema_staging', AUTH_JWT_SECRET:'a'.repeat(64), AUTH_VERIFICATION_PEPPER:'b'.repeat(64), TICKET_LOOKUP_SECRET:'c'.repeat(64), STAGING_LOCAL:'true', FRONTEND_ORIGIN:'http://localhost:5580' };
test('isolated local config and cloud HTTPS', () => {
  assert.equal(loadConfig(env).mode,'preview');
  assert.equal(loadConfig({...env, STAGING_LOCAL:'false', FRONTEND_ORIGIN:'https://staging.example.test'}).origin,'https://staging.example.test');
  assert.throws(()=>loadConfig({...env, STAGING_LOCAL:'false'}));
  assert.throws(()=>loadConfig({...env, DATABASE_URL:'postgresql://test:qa-only@db:5432/cinema_dev'}));
  assert.throws(()=>loadConfig({...env, AUTH_JWT_SECRET:env.TICKET_LOOKUP_SECRET}));
  assert.throws(()=>loadConfig({...env, AUTH_JWT_SECRET:''}));
  assert.throws(()=>loadConfig({...env, STAGING_MODE:'bad'}));
  assert.throws(()=>loadConfig({...env, STAGING_MODE:'integration'}));
  assert.throws(()=>loadConfig({...env, RENDER:'true'}));
});
test('migration policy defaults to auto and supports explicit verify-only startup', () => {
  assert.equal(loadConfig(env).migrationMode, 'auto');
  assert.equal(loadConfig({...env, STAGING_MIGRATION_MODE:'verify'}).migrationMode, 'verify');
  assert.throws(() => loadConfig({...env, STAGING_MIGRATION_MODE:'bad'}));
});
test('preview does not allow auth, ticket lookup, private routes or mutations', () => {
  for (const path of ['/api/v1/health','/api/v1/ready','/api/v1/movies','/api/v1/movies/search']) assert.equal(previewAllowed('GET',path),true);
  for (const path of ['/api/v1/users/me','/api/v1/tickets/lookup','/api/v1/admin','/api/v1/movies/../../users/me']) assert.equal(previewAllowed('GET',path),false);
  assert.equal(previewAllowed('POST','/api/v1/auth/login'),false);
  assert.equal(previewAllowed('POST','/api/v1/movies'),false);
  assert.equal(isApi('/API/v1/health'),true); assert.equal(isInternal('/Internal/v1/payments'),true);
});
test('Role A preview rejects Auth and private APIs for all common HTTP methods', () => {
  const paths = ['/api/v1/auth/login','/api/v1/auth/refresh','/api/v1/auth/logout','/api/v1/auth/register','/api/v1/users/me','/api/v1/admin/users','/api/v1/tickets/check-in','/api/v1/tickets/lookup','/api/v1/bookings','/api/v1/payments'];
  for (const path of paths) for (const method of ['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS']) assert.equal(previewAllowed(method,path),false);
  for (const method of ['POST','PUT','PATCH','DELETE','OPTIONS']) assert.equal(previewAllowed(method,'/api/v1/movies'),false);
  assert.equal(previewAllowed('HEAD','/api/v1/movies'),true);
});
test('Role A cloud origin and separate secrets validation fail closed', () => {
  const cloud = {...env, STAGING_LOCAL:'false', RENDER:'true', FRONTEND_ORIGIN:'https://staging.example.test'};
  assert.equal(loadConfig(cloud).origin,'https://staging.example.test');
  for (const origin of ['http://staging.example.test','https://staging.example.test/','https://staging.example.test/path','https://staging.example.test?x=1','https://user:pass@staging.example.test']) assert.throws(()=>loadConfig({...cloud, FRONTEND_ORIGIN:origin}));
  assert.throws(()=>loadConfig({...cloud, AUTH_VERIFICATION_PEPPER:cloud.AUTH_JWT_SECRET}));
  assert.throws(()=>loadConfig({...cloud, TICKET_LOOKUP_SECRET:'short'}));
  assert.throws(()=>loadConfig({...cloud, STAGING_MODE:'integration'}));
});
test('SPA fallback never masks APIs, internal routes, docs or missing assets', () => {
  assert.equal(spaNavigation('GET','/movies',true),true);
  for (const path of ['/api/v1/unknown','/internal/v1/a','/docs/missing','/assets/missing','/missing.js']) assert.equal(spaNavigation('GET',path,true),false);
  assert.equal(spaNavigation('POST','/movies',true),false);
  assert.equal(spaNavigation('GET','/movies',false),false);
});

import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyPublicBundle } from './bundle-check.mjs';
test('public bundle check rejects exact runtime secrets and forbidden files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'd08-public-'));
  try {
    await writeFile(join(dir,'index.html'), '<html>safe</html>');
    assert.equal(await verifyPublicBundle(dir, env), 1);
    await writeFile(join(dir,'asset.js'), env.AUTH_JWT_SECRET);
    await assert.rejects(verifyPublicBundle(dir, env), /Runtime secret/);
    await rm(join(dir,'asset.js'));
    await writeFile(join(dir,'.env.staging'), 'ignored');
    await assert.rejects(verifyPublicBundle(dir, env), /Disallowed public file/);
  } finally { await rm(dir, { recursive:true, force:true }); }
});


test('Role B: public catalog case-insensitive allowlist and fail-closed dispatch', () => {
  const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  for (const path of ['/api/v1/CINEMAS','/API/V1/HEALTH','/api/v1/rooms','/api/v1/showtimes','/api/v1/prices','/api/v1/movies/search', '/api/v1/cinemas/'+id+'/rooms','/api/v1/rooms/'+id+'/seats']) {
    for (const method of ['GET','HEAD']) assert.equal(previewDisposition(method,path),'allow');
    for (const method of ['POST','PUT','PATCH','DELETE','OPTIONS']) assert.equal(previewDisposition(method,path),'blocked');
  }
  for (const path of ['/api/v1/d08-missing','/api/v2/auth','/api/v1/future-private','/api/v1/movies/../../users/me','/internal/v1/payments/refund']) assert.equal(previewDisposition('GET',path),'not-found');
  for (const path of ['/api/v1/auth/login','/api/v1/users/me','/api/v1/admin/users','/api/v1/check-in/showtimes','/api/v1/showtimes/'+id+'/attendees','/api/v1/bookings','/api/v1/payments','/api/v1/tickets/lookup','/api/v1/reports/revenue']) for (const method of ['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS']) assert.equal(previewDisposition(method,path),'blocked');
  assert.equal(previewDisposition('POST','/api/v1/d08-missing'),'not-found');
  assert.equal(previewDisposition('POST','/api/v1/movies/d08-missing'),'not-found');
  assert.equal(previewDisposition('PATCH','/api/v1/showtimes/'+id+'/status'),'blocked');
  assert.equal(previewDisposition('GET','/movies'),'non-api');
});

test('Role B: cloud DB name must match explicit dedicated name; local guard preserved', () => {
  const cloud = {...env, STAGING_LOCAL:'false', FRONTEND_ORIGIN:'', RENDER_EXTERNAL_URL:'https://staging.example.test'};
  assert.equal(loadConfig(cloud).origin,cloud.RENDER_EXTERNAL_URL);
  assert.equal(loadConfig({...cloud, STAGING_DB_NAME:'cinema_staging_abc', DATABASE_URL:'postgresql://test:qa-only@managed:5432/cinema_staging_abc'}).databaseName,'cinema_staging_abc');
  for(const name of ['cinema_dev','cinema_test','postgres','template0','template1','cinema_prod','cinema_production']) assert.throws(()=>loadConfig({...cloud, STAGING_DB_NAME:name,DATABASE_URL:'postgresql://test:qa-only@db:5432/'+name}));
  assert.throws(()=>loadConfig({...cloud, DATABASE_URL:'postgresql://test:qa-only@db:5432/other'}));
  assert.throws(()=>loadConfig({...env, STAGING_DB_NAME:'other', DATABASE_URL:'postgresql://test:qa-only@db:5432/other'}));
  assert.throws(()=>loadConfig({...env, DATABASE_URL:'postgresql://test:qa-only@remote:5432/cinema_staging'}));
  assert.throws(()=>loadConfig({...cloud, NODE_ENV:'development'}));
  assert.throws(()=>loadConfig({...cloud, RENDER_EXTERNAL_URL:''}));
  assert.throws(()=>loadConfig({...cloud, RENDER_EXTERNAL_URL:'http://staging.example.test'}));
});

test('Role B: bundle rejects source maps, database password and symlink/junction', async () => {
  const dir = await mkdtemp(join(tmpdir(),'d08-role-b-'));
  const outside = await mkdtemp(join(tmpdir(),'d08-role-b-target-'));
  try {
    await writeFile(join(dir,'index.html'),'safe');
    await writeFile(join(dir,'asset.js.map'),'{}');
    await assert.rejects(verifyPublicBundle(dir,env),/Disallowed public file/);
    await rm(join(dir,'asset.js.map'));
    const dbEnv = {...env,DATABASE_URL:'postgresql://demo:unique-test-password@db:5432/cinema_staging'};
    await writeFile(join(dir,'asset.js'),'unique-test-password');
    await assert.rejects(verifyPublicBundle(dir,dbEnv),/Runtime secret/);
    await rm(join(dir,'asset.js'));
    await symlink(outside,join(dir,'link'),process.platform==='win32'?'junction':'dir');
    await assert.rejects(verifyPublicBundle(dir,env),/Unexpected public symlink/);
    await rm(join(dir,'link'),{recursive:true,force:true});
  } finally { await rm(dir,{recursive:true,force:true}); await rm(outside,{recursive:true,force:true}); }
});


test('C-03 Preview: exact seat snapshot read only, private/write/internal routes denied', () => {
  const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  const path = '/api/v1/showtimes/'+id+'/seats';
  for (const method of ['GET','HEAD']) {
    assert.equal(previewDisposition(method,path),'allow');
    assert.equal(previewDisposition(method,path.toUpperCase()+'/'),'allow');
  }
  for (const method of ['POST','PUT','PATCH','DELETE','OPTIONS']) assert.equal(previewDisposition(method,path),'blocked');
  for (const method of ['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS']) {
    assert.notEqual(previewDisposition(method,path+'/extra'),'allow');
    assert.notEqual(previewDisposition(method,'/api/v1/showtimes/'+id+'/attendees'),'allow');
    assert.equal(previewDisposition(method,'/internal/v1/bookings/'+id+'/payment-result'),'not-found');
    assert.equal(previewDisposition(method,'/api/v1/bookings'),'blocked');
  }
  assert.notEqual(previewDisposition('GET','/api/v1/showtimes/not-a-uuid/seats'),'allow');
  assert.notEqual(previewDisposition('GET','/api/v1/showtimes/'+'-'.repeat(36)+'/seats'),'allow');
});

test('Role B: CORS preflight only authorizes exact-origin public reads', () => {
  const trusted = 'https://staging.example.test';
  const seat = '/api/v1/showtimes/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa/seats';
  for (const method of ['GET','HEAD']) assert.equal(previewPreflightAllowed(seat,trusted,method,trusted),true);
  for (const method of ['POST','PUT','PATCH','DELETE','OPTIONS',undefined]) assert.equal(previewPreflightAllowed(seat,trusted,method,trusted),false);
  for (const origin of [undefined,'null','https://untrusted.example.test']) assert.equal(previewPreflightAllowed(seat,origin,'GET',trusted),false);
  for (const path of ['/api/v1/auth/login','/api/v1/bookings','/api/v1/payments','/api/v1/showtimes/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa/attendees','/api/v1/d08-missing','/internal/v1/payments/refund']) assert.equal(previewPreflightAllowed(path,trusted,'GET',trusted),false);
});


test('D-09 bundle rejects configured HMAC secret without exposing it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'd09-hmac-bundle-'));
  const synthetic = 'd09-synthetic-hmac-secret-only-for-test-0123456789';
  const scoped = { ...env, INTERNAL_HMAC_SECRET: synthetic };
  try {
    await writeFile(join(dir, 'index.html'), '<html>safe</html>');
    assert.equal(await verifyPublicBundle(dir, scoped), 1);
    await writeFile(join(dir, 'asset.js'), synthetic);
    await assert.rejects(verifyPublicBundle(dir, scoped), error => {
      assert.equal(error.message, 'Runtime secret detected in public output');
      assert.ok(!error.message.includes(synthetic));
      return true;
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('A-12 Preview: exact movie share reads bypass SPA', () => {
  const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';

  const paths = [
    '/share/movies/' + id,
    '/share/movies/' + id + '/',
    '/SHARE/MOVIES/' + id,
    '/share/movies/not-a-uuid',
    '/share/movies/id.with.dot',
    '/share/movies/id%2Fextra'
  ];

  for (const path of paths) {
    for (const method of ['GET', 'HEAD']) {
      assert.equal(previewAllowed(method, path), true);
      assert.equal(previewDisposition(method, path), 'allow');
      assert.equal(spaNavigation(method, path, true), false);
      assert.equal(spaNavigation(method, path, false), false);
    }
  }
});

test('A-12 Preview: share mutations and preflights remain blocked', () => {
  const path = '/share/movies/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  const origin = 'https://staging.example.test';

  for (const method of [
    'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT'
  ]) {
    assert.equal(previewAllowed(method, path), false);
    assert.equal(previewDisposition(method, path), 'blocked');
    assert.equal(spaNavigation(method, path, true), false);
  }

  for (const requestOrigin of [
    origin, undefined, 'https://untrusted.example.test'
  ]) {
    for (const method of ['GET', 'HEAD', 'POST', 'OPTIONS', undefined]) {
      assert.equal(
        previewPreflightAllowed(path, requestOrigin, method, origin),
        false
      );
    }
  }
});

test('A-12 Preview: invalid share paths fail closed', () => {
  const paths = [
    '/share',
    '/share/',
    '/share/movies',
    '/share/movies/',
    '/share/movies//id',
    '/share/movies/id/extra',
    '/share/movies/id//',
    '/share/unknown',
    '/SHARE/unknown'
  ];

  for (const path of paths) {
    for (const method of [
      'GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'
    ]) {
      assert.equal(previewAllowed(method, path), false);
      assert.equal(previewDisposition(method, path), 'not-found');
      assert.equal(spaNavigation(method, path, true), false);
    }
  }
});

test('A-12 Preview: existing security and SPA boundaries preserved', () => {
  const origin = 'https://staging.example.test';

  assert.equal(previewDisposition('GET', '/shareholder'), 'non-api');
  assert.equal(spaNavigation('GET', '/shareholder', true), true);
  assert.equal(spaNavigation('GET', '/movies', true), true);

  assert.equal(previewDisposition('GET', '/api/v1/movies'), 'allow');
  assert.equal(previewDisposition('POST', '/api/v1/movies'), 'blocked');
  assert.equal(previewDisposition('POST', '/api/v1/auth/login'), 'blocked');
  assert.equal(previewDisposition('GET', '/internal/v1/payments'), 'not-found');

  assert.equal(
    previewPreflightAllowed('/api/v1/movies', origin, 'GET', origin),
    true
  );

  assert.equal(
    previewPreflightAllowed(
      '/api/v1/movies',
      'https://untrusted.example.test',
      'GET',
      origin
    ),
    false
  );
});

test('catalog migration opt-in is restricted to explicitly approved staging seed', () => {
  assert.equal(loadConfig(env).catalogUpgrade, 'off');
  const approved = {...env, STAGING_SEED_DEMO:'true', STAGING_CATALOG_UPGRADE:'apply', B12_ALLOW_CONTROLLED_UPGRADE:'1'};
  assert.equal(loadConfig(approved).catalogUpgrade, 'apply');
  for (const mutation of [{STAGING_SEED_DEMO:'false'}, {B12_ALLOW_CONTROLLED_UPGRADE:'0'}, {STAGING_CATALOG_UPGRADE:'wrong'}]) assert.throws(() => loadConfig({...approved,...mutation}));
});

test('Vercel preview uses one reviewed HTTPS backend and does not mask API with SPA', async () => {
  const {readFile} = await import('node:fs/promises');
  const config = JSON.parse(await readFile(new URL('../../frontend/vercel.json', import.meta.url), 'utf8'));
  assert.match(config.buildCommand, /--mode cloud-preview/);
  assert.match(config.buildCommand, /VITE_DEMO_FALLBACK=false/);
  for (const prefix of ['api','internal','share','docs']) {
    assert.deepEqual(config.rewrites.find(r => r.source === '/' + prefix + '/:path*'), {source:'/' + prefix + '/:path*', destination:'https://cinema-booking-staging.onrender.com/' + prefix + '/:path*'});
  }
  assert.ok(!config.rewrites.some(r=>r.source==='/(.*)' || r.source==='/:path*' || r.source==='/ui-showcase'));
});

test('Vercel cloud-preview CSP preserves the Render protection directives', async () => {
  const {readFile} = await import('node:fs/promises');
  const config = JSON.parse(await readFile(new URL('../../frontend/vercel.json', import.meta.url), 'utf8'));
  const headers = config.headers.find(r => r.source === '/:path*').headers;
  const csp = headers.find(h => h.key.toLowerCase() === 'content-security-policy').value;
  const directives = Object.fromEntries(csp.split(';').map(s => s.trim().split(/\s+/)).map(([key,...values]) => [key,values]));
  assert.deepEqual(directives['script-src'], ["'self'"]);
  assert.deepEqual(directives['script-src-attr'], ["'none'"]);
  assert.deepEqual(directives['connect-src'], ["'self'"]);
  assert.deepEqual(directives['default-src'], ["'self'"]);
  assert.deepEqual(directives['object-src'], ["'none'"]);
  assert.deepEqual(directives['frame-src'], ['https://www.youtube.com','https://www.youtube-nocookie.com']);
  assert.deepEqual(directives['upgrade-insecure-requests'], []);
});
