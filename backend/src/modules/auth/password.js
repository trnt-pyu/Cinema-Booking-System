import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { promisify } from 'node:util';
import bcrypt from 'bcrypt';
import { isPasswordPepperConfigured } from '../../config/auth.js';

// #158 (Role D decision, OWASP "Pre-Hashing Passwords with bcrypt"): the stored value is
// `bcrypt-hmac-sha384$v1$` + bcrypt(cost 12) over base64(HMAC-SHA384(password, AUTH_PASSWORD_PEPPER)).
// The 64-character ASCII input keeps every byte of a password up to the 128-character contract (bcrypt alone reads
// 72 bytes), and the pepper lives outside the database. Hashes written before it are `scrypt$salt$hash`.
// AUTH_PASSWORD_HASH_WRITE=bcrypt turns bcrypt writes on; the default keeps writing scrypt so an image that can only
// read scrypt can still be rolled back to until every running instance can read bcrypt.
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

const isBcryptScheme = (storedHash) => typeof storedHash === 'string' && storedHash.startsWith(BCRYPT_HASH_PREFIX);

async function verifyScrypt(password, storedHash) {
  const [, salt, hash] = String(storedHash).split('$');
  if (!salt || !hash) return false;
  const derivedKey = await scrypt(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === derivedKey.length && crypto.timingSafeEqual(expected, derivedKey);
}

export function createPasswordHasher({ pepper, writeBcrypt = false } = {}) {
  const hasPepper = isPasswordPepperConfigured(pepper);
  const bcryptInput = (password) => crypto.createHmac('sha384', pepper).update(String(password), 'utf8').digest('base64');

  return {
    // True when a legacy scrypt hash should be replaced after a correct login.
    shouldUpgrade: (storedHash) => writeBcrypt && hasPepper && !isBcryptScheme(storedHash),

    async hash(password) {
      if (!writeBcrypt) {
        const salt = crypto.randomBytes(16).toString('hex');
        return `scrypt$${salt}$${(await scrypt(password, salt, 64)).toString('hex')}`;
      }
      if (!hasPepper) throw new PasswordConfigError();
      return BCRYPT_HASH_PREFIX + await bcrypt.hash(bcryptInput(password), BCRYPT_COST);
    },

    // storedHash is undefined for an unknown email. The answer comes only from the real hash; the placeholder work
    // below is thrown away, so a request costs the same whichever scheme the account uses.
    async verify(password, storedHash) {
      const bcryptAccount = isBcryptScheme(storedHash);
      if (bcryptAccount && !hasPepper) throw new PasswordConfigError();
      const scryptHash = typeof storedHash === 'string' && !bcryptAccount ? storedHash : MISSING_SCRYPT_HASH;
      const scryptOk = await verifyScrypt(password, scryptHash);
      if (!hasPepper) return scryptHash === storedHash && scryptOk;
      const bcryptHash = bcryptAccount ? storedHash.slice(BCRYPT_HASH_PREFIX.length) : MISSING_BCRYPT_HASH;
      const bcryptOk = await bcrypt.compare(bcryptInput(password), bcryptHash);
      return bcryptAccount ? bcryptOk : scryptHash === storedHash && scryptOk;
    },
  };
}
