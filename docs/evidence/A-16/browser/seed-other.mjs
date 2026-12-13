import knex from 'knex';
import { createPasswordHasher } from '../../../../backend/src/modules/auth/password.js';
const db = knex({ client: 'pg', connection: process.env.DATABASE_URL });
const hash = await createPasswordHasher({}).hash('E2eOther1234');
await db('users').insert({ email: 'e2e.other@example.test', password_hash: hash, role: 'customer', email_verified: true });
console.log('other customer created'); await db.destroy();
