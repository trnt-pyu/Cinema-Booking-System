import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, previewAllowed, spaNavigation, isApi, isInternal } from './config.mjs';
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

import { mkdtemp, writeFile, rm } from 'node:fs/promises';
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
