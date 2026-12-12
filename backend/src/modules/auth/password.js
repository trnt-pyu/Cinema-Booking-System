import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { promisify } from 'node:util';
import bcrypt from 'bcrypt';
import { resolvePasswordConfig } from '../../config/auth.js';

// #158 (Role D decision, OWASP "Pre-Hashing Passwords with bcrypt"): the stored value is
// `bcrypt-hmac-sha384$v1$` + bcrypt(cost 12) over base64(HMAC-SHA384(password, AUTH_PASSWORD_PEPPER)).
// The 64-character ASCII input keeps every byte of a password up to the 128-character contract (bcrypt alone reads
// 72 bytes), and the pepper lives outside the database. Hashes written before it are `scrypt$salt$hash`.
// AUTH_PASSWORD_HASH_READ=dual reads both schemes (needs the pepper, whether or not bcrypt writes are on) and
// AUTH_PASSWORD_HASH_WRITE=bcrypt writes bcrypt (needs dual). Defaults are legacy/scrypt, for a database with no bcrypt row.
// After the first bcrypt write, dual stays on and the pepper stays, also on a rolled-back image.
const scrypt = promisify(crypto.scrypt);
const BCRYPT_COST = 12;
export const BCRYPT_HASH_PREFIX = 'bcrypt-hmac-sha384$v1$';

export class PasswordConfigError extends Error {
  constructor() {
    super('AUTH_PASSWORD_PEPPER is not configured');
    this.code = 'AUTH_NOT_CONFIGURED';
  }
}

// Fixed placeholders for an unknown email (#139): same algorithm and cost as real hashes, plaintext thrown away.
const MISSING_SCRYPT_HASH = 'scrypt$a16d0c5e1b7f4a3c9d2e6f8a0b1c3d5e$09bc9366898e6b4fd3fe91d6c061f3b6ea3cfbf3b26cdd735f9e43c902646d59d4e7385f179281100664abb61165d194f205bdf2503ca399dab96811a3f6f2ab';
const MISSING_BCRYPT_HASH = '$2b$12$s/MMRayMuUaa1wdmEjGFs.c8f9/9asOvmf1KT3eiN3sBljxbYGFGm';

const SCRYPT_SHAPE = /^scrypt\$[^$]+\$[0-9a-f]+$/;
const isBcryptScheme = (storedHash) => typeof storedHash === 'string' && storedHash.startsWith(BCRYPT_HASH_PREFIX);

async function verifyScrypt(password, storedHash) {
  const [, salt, hash] = String(storedHash).split('$');
  if (!salt || !hash) return false;
  const derivedKey = await scrypt(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === derivedKey.length && crypto.timingSafeEqual(expected, derivedKey);
}

export function createPasswordHasher(settings = {}) {
  const { valid, readMode, writeMode, pepper } = resolvePasswordConfig({ pepper: settings.pepper, read: settings.read, write: settings.write });
  const bcryptInput = (password) => crypto.createHmac('sha384', pepper).update(String(password), 'utf8').digest('base64');
  // Global and independent of the email or the stored hash, so a bad configuration cannot tell accounts apart.
  const assertReady = () => { if (!valid) throw new PasswordConfigError(); };

  return {
    assertReady,

    // True when a legacy scrypt hash should be replaced after a correct login.
    shouldUpgrade: (storedHash) => valid && writeMode === 'bcrypt' && !isBcryptScheme(storedHash),

    async hash(password) {
      assertReady();
      if (writeMode === 'scrypt') {
        const salt = crypto.randomBytes(16).toString('hex');
        return `scrypt$${salt}$${(await scrypt(password, salt, 64)).toString('hex')}`;
      }
      return BCRYPT_HASH_PREFIX + await bcrypt.hash(bcryptInput(password), BCRYPT_COST);
    },

    // storedHash is undefined for an unknown email. The answer comes only from the real hash; the placeholder work is
    // thrown away, so a request costs the same whichever scheme the account uses. `legacy` reads scrypt only.
    async verify(password, storedHash) {
      assertReady();
      const bcryptAccount = readMode === 'dual' && isBcryptScheme(storedHash);
      // Anything that is not a well-formed scrypt hash (unknown email, bcrypt row seen by `legacy`) runs the placeholder.
      const realScrypt = !bcryptAccount && typeof storedHash === 'string' && SCRYPT_SHAPE.test(storedHash);
      const scryptMatch = await verifyScrypt(password, realScrypt ? storedHash : MISSING_SCRYPT_HASH);
      const scryptOk = realScrypt && scryptMatch;
      if (readMode === 'legacy') return scryptOk;
      const bcryptHash = bcryptAccount ? storedHash.slice(BCRYPT_HASH_PREFIX.length) : MISSING_BCRYPT_HASH;
      const bcryptOk = await bcrypt.compare(bcryptInput(password), bcryptHash);
      return bcryptAccount ? bcryptOk : scryptOk;
    },
  };
}
