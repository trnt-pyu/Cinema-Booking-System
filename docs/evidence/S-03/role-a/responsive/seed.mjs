// Run from the isolated backend copy after migrations and standard seeds.
import { createRequire } from 'node:module';
import { join } from 'node:path';
const root=process.env.S03R_WORK||'/tmp/cbs-s03r-work';
const require=createRequire(join(root,'backend/package.json'));
const knex=require('knex');
const {seedCatalog}=require(join(root,'backend/db/catalog-seeds.cjs'));
const {createPasswordHasher}=await import(join(root,'backend/src/modules/auth/password.js'));
if(!process.env.DATABASE_URL) throw Error('Set DATABASE_URL for the isolated synthetic database');
const db=knex({client:'pg',connection:process.env.DATABASE_URL});
try {
 await seedCatalog(db);
 const passwordHash=await createPasswordHasher().hash(process.env.S03R_PASSWORD||'SyntheticDemo123');
 for(const role of ['admin','customer']) await db('users').insert({email:role+'@s03r.example.invalid',password_hash:passwordHash,role,email_verified:true}).onConflict('email').merge({password_hash:passwordHash,role,email_verified:true});
 console.log('Synthetic catalog and accounts prepared');
} finally {await db.destroy()}
