// For local development or an ephemeral CI runner only. Never use CI keys in deployment.
import { generateKeyPairSync } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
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
} else {
  throw new Error('Use --local from repository root, or --github-env in CI.');
}
