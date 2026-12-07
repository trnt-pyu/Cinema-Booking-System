import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const e2e = path.join(root, 'e2e');
const project = `cinema-d10-e2e-${randomBytes(6).toString('hex')}`;
const args = process.argv.slice(2);
if (args.some(arg => arg !== '--headed')) {
  console.error('Usage: npm run test:qa [-- --headed]');
  process.exit(2);
}
const cli = path.join(e2e, 'node_modules', '@playwright', 'test', 'cli.js');
if (!existsSync(cli)) {
  console.error('Run npm ci and npx playwright install chromium in e2e first.');
  process.exit(2);
}
// Core requires its own signing key and a distinct Payment verification key.
// Generate isolated, ephemeral keys; never print or persist either key pair.
const coreKey = generateKeyPairSync('ed25519').privateKey;
const paymentKey = generateKeyPairSync('ed25519').publicKey;
const env = {
  ...process.env,
  D10_CORE_PRIVATE_KEY: coreKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  D10_PAYMENT_PUBLIC_KEY: paymentKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  D10_DB_PASSWORD: randomBytes(24).toString('hex'),
  D10_JWT_SECRET: randomBytes(48).toString('hex'),
  D10_VERIFICATION_PEPPER: randomBytes(48).toString('hex'),
};
const base = ['compose', '-f', 'docker-compose.e2e.yml', '-p', project];
function run(command, argv, cwd = root) {
  const result = spawnSync(command, argv, { cwd, env, stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  return result.status ?? 1;
}
function checked(command, argv, cwd) {
  const status = run(command, argv, cwd);
  if (status !== 0) throw new Error(`${command} ${argv[0]} failed (${status})`);
}
let status = 1;
let started = false;
console.log(`Disposable QA project: ${project}`);
try {
  // Do not upload an old HTML report when infrastructure fails before tests.
  for (const dir of ['playwright-report', 'test-results']) {
    rmSync(path.join(e2e, dir), { recursive: true, force: true });
  }
  checked('docker', [...base, 'config', '--quiet']);
  started = true;
  checked('docker', [...base, 'up', '--build', '-d', '--wait', '--wait-timeout', '240']);
  checked('docker', [...base, 'ps']);
  checked('docker', [...base, 'exec', '-T', 'db', 'psql', '-U', 'cinema_e2e', '-d', 'cinema_e2e', '-v', 'ON_ERROR_STOP=1', '-c', 'SELECT name FROM knex_migrations ORDER BY id;']);
  checked('docker', [...base, 'exec', '-T', 'db', 'psql', '-U', 'cinema_e2e', '-d', 'cinema_e2e', '-v', 'ON_ERROR_STOP=1', '-c', 'SELECT COUNT(*) AS movie_count FROM movies;']);
  status = run(process.execPath, [cli, 'test', ...args], e2e);
} catch (error) {
  console.error(error.message);
} finally {
  if (started) {
    run('docker', [...base, 'ps', '-a']);
    // Only this run's randomly named project and volume are removed.
    const cleanup = run('docker', [...base, 'down', '-v', '--remove-orphans']);
    if (cleanup !== 0) status = 1;
  }
}
process.exitCode = status;
