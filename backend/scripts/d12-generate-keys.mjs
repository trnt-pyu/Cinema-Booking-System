// For local development or an ephemeral CI runner only. Never use CI keys in deployment.
import { generateKeyPairSync } from 'node:crypto';
import { appendFileSync, writeFileSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
const output = [];
for (const name of ['CORE', 'PAYMENT']) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  output.push(`D12_${name}_PRIVATE_KEY=${privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')}`);
  output.push(`D12_${name}_PUBLIC_KEY=${publicKey.export({ format: 'der', type: 'spki' }).toString('base64')}`);
}
if (process.argv[2] === '--github-env' && process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_ENV) {
  for (const line of output.filter(line => line.includes('_PRIVATE_KEY='))) console.log('::add-mask::' + line.slice(line.indexOf('=') + 1));
  appendFileSync(process.env.GITHUB_ENV, output.join('\n') + '\n');
} else if (process.argv[2] === '--local') {
  const target = resolve('.env.d12.local');
  writeFileSync(target, output.join('\n') + '\n', { mode: 0o600, flag: 'wx' });
  console.log('Created .env.d12.local (not printed). Keep this file outside Git history.');
} else if (process.argv[2] === '--local-native') {
  // Both files derive from the same fresh pair set. Never overwrite either file.
  const files = [
    [resolve('.env.d12.core.local'), output.filter(line => /^D12_(CORE_PRIVATE|PAYMENT_PUBLIC)_KEY=/.test(line))],
    [resolve('.env.d12.payment.local'), output.filter(line => /^D12_(PAYMENT_PRIVATE|CORE_PUBLIC)_KEY=/.test(line))],
  ];
  const created = [];
  try {
    for (const [target, lines] of files) {
      const fd = openSync(target, 'wx', 0o600);
      created.push(target);
      try { writeFileSync(fd, lines.join('\n') + '\n'); } finally { closeSync(fd); }
    }
  } catch {
    // Roll back only files created by this invocation; existing files remain untouched.
    for (const target of created) { try { unlinkSync(target); } catch { /* caller must check files */ } }
    throw new Error('Native key generation failed; check file permissions and existing key files. No key values printed.');
  }
  console.log('Created separate Core and Payment local key files (not printed).');
} else {
  throw new Error('Use --local or --local-native from repository root, or --github-env in CI.');
}
