// Disposable D-08 local/CI production-image rehearsal. No existing .env is used.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, relative, isAbsolute, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
const root = process.cwd();
const report = process.argv[2] ? resolve(process.argv[2]) : null;
const rel = report ? relative(root, report) : null;
const project = `cinema-d08-qa-${randomBytes(6).toString('hex')}`;
const keys = ['D08_DB_PASSWORD', 'AUTH_JWT_SECRET', 'AUTH_VERIFICATION_PEPPER', 'TICKET_LOOKUP_SECRET'];
const env = { ...process.env };
for (const k of Object.keys(env)) if (k.startsWith('COMPOSE_') || [...keys,'D08_PORT','STAGING_SEED_DEMO','STAGING_MIGRATION_MODE','STAGING_CATALOG_UPGRADE','B12_ALLOW_CONTROLLED_UPGRADE'].includes(k)) delete env[k];
const lines = [];
let temp, compose, ownsProject = false;
function note(s) { lines.push(s); console.log(s); }
function run(exe, args, { input, expect = 0, quiet = false } = {}) {
  const p = spawnSync(exe, args, { env, input, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  if (p.error) throw new Error(`${exe} unavailable (${p.error.code || 'error'})`);
  const out = p.stdout || '', err = p.stderr || '';
  if (!quiet) { process.stdout.write(out); process.stderr.write(err); lines.push(out, err); }
  if (p.status !== expect) throw new Error(`${exe} ${args[0]} exit ${p.status}; expected ${expect}`);
  return out + err;
}
function docker(args, opts) { return run('docker', [...compose, ...args], opts); }
async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
try {
  if (!existsSync('docker-compose.staging.yml') || !existsSync('deploy/staging/db-qa.mjs')) throw new Error('Run from repository root');
  if (!report || !rel || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')))) throw new Error('Supply a fresh report path outside repository');
  if (existsSync(report)) throw new Error('Report already exists');
  if (run('git', ['diff', '--name-only'], { quiet: true }).trim() || run('git', ['ls-files', '--others', '--exclude-standard'], { quiet: true }).trim()) throw new Error('Stage intended source; no unstaged/untracked changes');
  note(`D08 isolated QA ${new Date().toISOString()}`);
  note(`Git HEAD: ${run('git', ['rev-parse','HEAD'], { quiet: true }).trim()}`);
  note(`Git index tree: ${run('git', ['write-tree'], { quiet: true }).trim()}`);
  note(`Compose project: ${project}`);
  const label = `label=com.docker.compose.project=${project}`;
  for (const args of [['ps','-aq','--filter',label],['volume','ls','-q','--filter',label],['network','ls','-q','--filter',label]]) {
    if (run('docker', args, { quiet: true }).trim()) throw new Error('Unexpected existing disposable project resource');
  }
  const port = await freePort();
  const origin = `http://localhost:${port}`;
  temp = mkdtempSync(join(tmpdir(), 'd08-qa-'));
  const envFile = join(temp, '.env.staging');
  let raw = [`D08_PORT=${port}`, ...keys.map(k => `${k}=${randomBytes(32).toString('hex')}`), 'STAGING_SEED_DEMO=true', 'STAGING_MIGRATION_MODE=auto', 'STAGING_CATALOG_UPGRADE=apply', 'B12_ALLOW_CONTROLLED_UPGRADE=1', ''].join('\n');
  writeFileSync(envFile, raw, { flag: 'wx', mode: 0o600 });
  compose = ['compose','--env-file',envFile,'-f','docker-compose.staging.yml','-p',project];
  const qa = readFileSync('deploy/staging/db-qa.mjs','utf8');
  const dbQa = (phase, expected = '') => docker(['exec','-T','-e','D08_DB_QA=true','-e',`D08_QA_PROJECT=${project}`,'-e',`D08_DB_QA_PHASE=${phase}`,'-e',`D08_DB_QA_EXPECTED=${expected}`,'web','node','--input-type=module','-'], { input: qa });
  const smoke = () => {
    run(process.execPath, ['deploy/staging/smoke.mjs', origin]);
    run(process.execPath, ['deploy/staging/ssr-acceptance.mjs', origin]);
  };
  run(process.execPath, ['--test','deploy/staging/config.test.mjs','deploy/staging/ssr-metadata.test.mjs']);
  docker(['config','--quiet']);
  ownsProject = true;
  docker(['build','web']);
  docker(['up','-d','--wait','--wait-timeout','180','db']);
  const negative = docker(['run','--rm','--no-deps','web','node','staging/db-maintenance.mjs','verify'], { expect: 1 });
  if (!negative.includes('D08_MIGRATION_METADATA_MISSING')) throw new Error('Verify-only negative check failed unexpectedly');
  note('PASS verify-only maintenance rejects an unmigrated database (expected failure)');
  const initialMigration = docker(['run','--rm','--no-deps','web','node','staging/db-maintenance.mjs','migrate']);
  if (!/maintenance migrate completed; applied=[1-9]\d*/.test(initialMigration)) throw new Error('Explicit initial migration did not apply migrations');
  const initialVerify = docker(['run','--rm','--no-deps','web','node','staging/db-maintenance.mjs','verify']);
  if (!initialVerify.includes('maintenance verify completed; applied=0')) throw new Error('Explicit migration verification failed');
  note('PASS controlled one-off migration applied on fresh database before web startup');
  // Rehearse both exact legacy seed files from the deployed D08 revision.
  for (const name of ['legacy-base-catalog-fixture.cjs', 'legacy-catalog-fixture.cjs']) {
    const fixture = readFileSync('deploy/staging/' + name, 'utf8');
    docker(['run','--rm','--no-deps','-T','web','node','--input-type=commonjs','-'], {
      input: fixture + '\nconst db = require("knex")({client:"pg",connection:process.env.DATABASE_URL}); exports.seed(db).finally(()=>db.destroy());\n',
    });
  }
  docker(['run','--rm','--no-deps','-T','web','node','--input-type=module','-'], { input: `
    import assert from 'node:assert/strict';
    import {db} from './src/config/db.js';
    import {loadConfig} from './staging/config.mjs';
    import {seedCatalog} from './staging/db-maintenance.mjs';
    try {
      const id='11111111-1111-4111-8111-111111111111';
      const old=await db('movies').where({id}).first();
      const demo=await db('movies').where({id:'cccccccc-cccc-4ccc-cccc-cccccccccccc'}).first();
      assert.equal(demo.title,'Phim demo');
      assert.equal(demo.archived_at,null);
      await db('movies').where({id}).update({title:'Operator edited title'});
      const snapshot=await db('movies').orderBy('id');
      await assert.rejects(seedCatalog(db,loadConfig()), e=>e.code==='D08_CATALOG_CONFLICT');
      assert.deepEqual(await db('movies').orderBy('id'), snapshot);
      await db('movies').where({id}).update({title:old.title});
      console.log('PASS controlled upgrade rejects operator edits without partial movie writes');
    } finally { await db.destroy(); }
  ` });
  docker(['up','-d','--wait','--wait-timeout','180']);
  docker(['exec','-T','web','node','--input-type=module','-'], { input: `
    import assert from 'node:assert/strict';
    import {createRequire} from 'node:module';
    import {db} from './src/config/db.js';
    const {MODERN_TARGETS,hasModernInstallation,B12_CINEMAS}=createRequire(import.meta.url)('./db/b12-dataset.cjs');
    try {
      assert.ok(await hasModernInstallation(db));
      assert.equal((await db('movies').whereIn('id',MODERN_TARGETS.map(m=>m.id)).whereNull('archived_at')).length,24);
      assert.equal((await db('cinemas').whereIn('id',B12_CINEMAS.map(c=>c.id))).length,4);
      const demo=await db('movies').where({id:'cccccccc-cccc-4ccc-cccc-cccccccccccc'}).first();
      assert.equal(demo.title,'Phim demo');
      assert.ok(demo.archived_at,'Legacy demo movie must be archived');
      assert.equal((await db('cinemas').where({id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'}).first()).name,'Rạp mẫu A');
      assert.equal((await db('seats').where({room_id:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'})).length,6);
      assert.equal((await db('showtimes').where({id:'dddddddd-dddd-4ddd-dddd-dddddddddddd'}).first()).movie_id,demo.id);
      const combos=await db('products').whereIn('id',['ffffffff-ffff-4fff-8fff-fffffffffff1','ffffffff-ffff-4fff-8fff-fffffffffff2']).orderBy('id');
      assert.equal(combos.length,2);
      assert.deepEqual(combos.map(x=>[Number(x.price_vnd),x.description,x.image_url]),[[79000,null,null],[129000,null,null]]);
      console.log('PASS controlled legacy movie upgrade, demo archive, preserved legacy fixture and modern seed');
    } finally { await db.destroy(); }
  ` });
  docker(['ps']);
  const seatFixture = docker(['exec','-T','-e','D08_DB_QA=true','-e',`D08_QA_PROJECT=${project}`,'web','node','--input-type=module','-'], { input: readFileSync('deploy/staging/seat-preview-qa.mjs','utf8') });
  const seatMatch = seatFixture.match(/^D08_SEAT_FIXTURE=([a-f0-9-]{36})\r?$/m);
  if (!seatMatch) throw new Error('Disposable C03 fixture missing');
  env.D08_SMOKE_SEAT_ID = seatMatch[1];
  smoke();
  const manual = docker(['exec','-T','web','node','staging/db-maintenance.mjs','migrate']);
  if (!manual.includes('maintenance migrate completed; applied=0')) throw new Error('Explicit migration command was not a no-op');
  note('PASS explicit migration command after initial startup');
  const first = dbQa('before');
  const match = first.match(/^D08_SNAPSHOT=([a-f0-9]{64})\r?$/m);
  if (!match) throw new Error('Database snapshot missing');
  raw = raw.replace('STAGING_SEED_DEMO=true','STAGING_SEED_DEMO=false').replace('STAGING_MIGRATION_MODE=auto','STAGING_MIGRATION_MODE=verify').replace('STAGING_CATALOG_UPGRADE=apply','STAGING_CATALOG_UPGRADE=off').replace('B12_ALLOW_CONTROLLED_UPGRADE=1','B12_ALLOW_CONTROLLED_UPGRADE=0');
  writeFileSync(envFile, raw, { mode: 0o600 });
  const id = service => docker(['ps','-q',service], { quiet: true }).trim();
  const firstWeb = id('web'), firstDb = id('db');
  if (!firstWeb || !firstDb) throw new Error('Initial container IDs missing');
  docker(['up','-d','--no-deps','--force-recreate','--wait','--wait-timeout','180','web']);
  const secondWeb = id('web');
  if (!secondWeb || secondWeb === firstWeb || id('db') !== firstDb) throw new Error('Expected web-only recreation');
  dbQa('after-web', match[1]);
  smoke();
  docker(['stop','web','db']);
  docker(['up','-d','--force-recreate','--wait','--wait-timeout','180']);
  const finalDb = id('db'), finalWeb = id('web');
  if (!finalDb || !finalWeb || finalDb === firstDb || finalWeb === secondWeb) throw new Error('Expected both containers recreated');
  dbQa('after-db', match[1]);
  smoke();
  docker(['ps']);
  note('PASS web and database container recreation with same named volume');
} catch (error) {
  console.error(`D08 local QA stopped: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (ownsProject) {
    try { docker(['down','--volumes','--remove-orphans']); note('PASS disposable QA project cleanup'); }
    catch { console.error(`Cleanup failed for ${project}; do not remove other projects`); process.exitCode = 1; }
  }
  if (temp) rmSync(temp, { recursive: true, force: true });
}
if (!process.exitCode) {
  note('D08 DATABASE REVIEW QA PASS');
  writeFileSync(report, lines.join('\n') + '\n', { flag: 'wx' });
  console.log(`Report saved: ${report}`);
}
