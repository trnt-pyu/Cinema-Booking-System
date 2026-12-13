import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const backend = fileURLToPath(new URL('../', import.meta.url));
const root = fileURLToPath(new URL('../../', import.meta.url));
const eslint = fileURLToPath(new URL('../node_modules/eslint/bin/eslint.js', import.meta.url));
const config = fileURLToPath(new URL('../eslint.config.js', import.meta.url));
// Preserve both original lint scopes and nonzero exit codes without shell/POSIX syntax.
for (const [cwd, args] of [[backend, ['.']], [root, ['--config', config, 'shared/validation']]]) {
  const result = spawnSync(process.execPath, [eslint, ...args], { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
