import {describe,it,expect,vi} from 'vitest';
import {validateLocalSeed} from '../scripts/d13-seed-catalog.mjs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {catalogSeedFiles,seedCatalog}=require('../db/catalog-seeds.cjs');
describe('D13 catalog seed boundary',()=>{
  const env={D13_DEMO_SEED:'1',DATABASE_URL:'postgres://synthetic:synthetic@localhost/cinema_dev',NODE_ENV:'development'};
  it('allows only explicitly requested local demo databases',()=>expect(validateLocalSeed(env)).toBe(env.DATABASE_URL));
  it.each([{NODE_ENV:'production'},{D13_DEMO_SEED:'0'},{D12_RUNTIME_ROLE:'d12_core_runtime'},{D11_RUNTIME_ROLE:'d12_notification_runtime'},
    {DATABASE_URL:'postgres://synthetic:synthetic@example.invalid/cinema_dev'},{DATABASE_URL:'postgres://synthetic:synthetic@localhost/cinema_prod'},{DATABASE_URL:env.DATABASE_URL+'?options=bad'},{DATABASE_URL:undefined}])('rejects unsafe seed configuration %j',patch=>expect(()=>validateLocalSeed({...env,...patch})).toThrow());
  it('has a frozen explicit reviewed catalog registry',()=>{expect(Object.isFrozen(catalogSeedFiles)).toBe(true);expect(catalogSeedFiles).toEqual(['00_demo_catalog.cjs','01_movie_catalog.cjs'])});
  it('requires a database transaction',async()=>expect(seedCatalog({})).rejects.toThrow());
  it('propagates transaction failure without retry',async()=>{
    const transaction=vi.fn(async()=>{throw new Error('synthetic')});
    await expect(seedCatalog({transaction})).rejects.toThrow('synthetic');
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
