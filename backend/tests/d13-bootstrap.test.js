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
  it('has a frozen explicit reviewed catalog registry',()=>{expect(Object.isFrozen(catalogSeedFiles)).toBe(true);expect(catalogSeedFiles).toEqual(['00_demo_catalog.cjs','01_movie_catalog.cjs','02_b12_demo_dataset.cjs'])});
  it('requires a database transaction',async()=>expect(seedCatalog({})).rejects.toThrow());
  it('propagates transaction failure without retry',async()=>{
    const transaction=vi.fn(async()=>{throw new Error('synthetic')});
    await expect(seedCatalog({transaction})).rejects.toThrow('synthetic');
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});

import {generateDemoState,validateDemoState,assertDemoMode} from '../scripts/d13-demo-secrets.mjs';
describe('D13 local demo secret boundary',()=>{
  it('creates independent random secrets and signing keys',()=>{
    const first=generateDemoState(),second=generateDemoState();
    expect(validateDemoState(first)).toBe(first);
    expect(first.jwt).not.toBe(first.verificationPepper);
    expect(first.corePrivate).not.toBe(second.corePrivate);
    expect(first.corePublic).not.toBe(first.paymentPublic);
  });
  it('rejects corrupt, shared or mismatched state without disclosing it',()=>{
    const state=generateDemoState();
    for(const patch of [{jwt:state.booking},{corePublic:state.paymentPublic},{core:'not-a-valid-key'},{extra:'unexpected'}])
      expect(()=>validateDemoState({...state,...patch})).toThrow();
  });
  it('requires explicit development mode',()=>{
    expect(()=>assertDemoMode({NODE_ENV:'development',D13_LOCAL_BOOTSTRAP:'1'})).not.toThrow();
    for(const env of [{NODE_ENV:'production',D13_LOCAL_BOOTSTRAP:'1'},{NODE_ENV:'development'},{}])
      expect(()=>assertDemoMode(env)).toThrow('Local demo bootstrap only');
  });
});
