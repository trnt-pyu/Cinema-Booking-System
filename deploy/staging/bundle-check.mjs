import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// This check uses runtime values in memory. No values or filenames are logged on failure.
export async function verifyPublicBundle(directory, env = process.env) {
  const keys = ['DATABASE_URL', 'AUTH_JWT_SECRET', 'AUTH_VERIFICATION_PEPPER', 'TICKET_LOOKUP_SECRET', 'SMTP_PASS', 'INTERNAL_API_KEY', 'INTERNAL_HMAC_SECRET', 'INTERNAL_SERVICE_SECRET', 'BOOKING_ACCESS_TOKEN_SECRET'];
  const secrets = keys.map(key => env[key]).filter(value => typeof value === 'string' && value.length >= 8);
  try {
    const pass = decodeURIComponent(new URL(env.DATABASE_URL).password);
    if (pass.length >= 8) secrets.push(pass);
  } catch { /* configuration validation handles invalid DB URLs */ }
  const needles = [...new Set(secrets)].map(value => Buffer.from(value));
  let checked = 0;
  async function scan(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (/^\.env(?:\.|$)|\.(map|pem|key)$/i.test(entry.name)) throw new Error('Disallowed public file');
      if (entry.isSymbolicLink()) throw new Error('Unexpected public symlink');
      if (entry.isDirectory()) await scan(path);
      else if (entry.isFile()) {
        const content = await readFile(path);
        if (needles.some(needle => content.includes(needle))) throw new Error('Runtime secret detected in public output');
        checked++;
      }
    }
  }
  await scan(directory);
  if (!checked) throw new Error('Empty public bundle');
  return checked;
}
