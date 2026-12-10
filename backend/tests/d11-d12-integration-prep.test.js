import { describe, it, expect, vi } from 'vitest';
import { createNotificationWorkTracker, createNotificationShutdown } from '../src/modules/notification/notification-work.js';
import { verifyRestrictedRuntime } from '../src/config/db-runtime-role.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes,no) => { resolve=yes; reject=no; });
  return { promise, resolve, reject };
}
describe('D11 actual work admission and shutdown', () => {
  it('drains admitted work even after forced socket closure, refuses new work, closes resources once', async () => {
    const work=createNotificationWorkTracker();
    const gate=deferred(), entered=deferred();
    const task=work.run(()=>gate.promise);
    const close=vi.fn(), destroy=vi.fn(), warn=vi.fn();
    const shutdown=createNotificationShutdown({getServer:()=>({}),work,
      getTransport:()=>({close}),getDatabase:()=>({destroy}),logger:{warn},
      drainServer:async()=>{entered.resolve();return {forced:true};}});
    const done=shutdown();
    expect(shutdown()).toBe(done);
    await entered.promise;
    expect(work.run(()=>{throw Error('not admitted');})).toBeNull();
    expect(close).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
    gate.resolve(); await task; await done;
    expect(warn).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
  });
  it('bounds in-flight handler work, releases capacity and refuses work after stop',async()=>{
    const work=createNotificationWorkTracker({maxActive:1}), gate=deferred();
    const task=work.run(()=>gate.promise);
    expect(work.run(()=>{})).toBeNull();
    gate.resolve(); await task;
    await expect(work.run(()=>42)).resolves.toBe(42);
    work.stop(); expect(work.run(()=>{})).toBeNull();
    await work.drain();
    expect(()=>createNotificationWorkTracker({maxActive:0})).toThrow('Invalid Notification work capacity');
  });
  it('drains rejected work without suppressing the caller error', async () => {
    const work=createNotificationWorkTracker(), gate=deferred();
    const task=work.run(()=>gate.promise), assertion=expect(task).rejects.toThrow('failed');
    const drain=work.drain(); gate.reject(new Error('failed'));
    await assertion; await drain;
    expect(work.run(()=>{})).toBeNull();
  });
  it('preserves DB and SMTP if HTTP closure is unproven', async () => {
    const work=createNotificationWorkTracker(), close=vi.fn(), destroy=vi.fn();
    const shutdown=createNotificationShutdown({getServer:()=>({}),work,
      getTransport:()=>({close}),getDatabase:()=>({destroy}),logger:{warn:vi.fn()},
      drainServer:async()=>{throw new Error('raw error');}});
    await expect(shutdown()).rejects.toThrow('Notification HTTP shutdown failed');
    expect(close).not.toHaveBeenCalled(); expect(destroy).not.toHaveBeenCalled();
  });
  it('closes DB even when SMTP close fails, without exposing error text', async () => {
    const work=createNotificationWorkTracker(), destroy=vi.fn();
    const shutdown=createNotificationShutdown({getServer:()=>undefined,work,
      getTransport:()=>({close:()=>{throw new Error('sensitive detail');}}),
      getDatabase:()=>({destroy}),logger:{warn:vi.fn()},drainServer:vi.fn()});
    await expect(shutdown()).rejects.toThrow('Notification resource shutdown failed');
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});

const role='d12_core_runtime';
const valid={role,login:role,timeout_ms:10000,rolsuper:false,rolcreaterole:false,
  rolcreatedb:false,rolreplication:false,rolbypassrls:false,rolinherit:false,
  no_membership:true,no_db_create:true,no_temp:true,no_schema_create:true};
const connection = row => ({query:vi.fn(async()=>({rows:[row]}))});
describe('D12 runtime connection preflight',()=>{
  it('accepts only the expected restricted identity and timeout',async()=>{
    await expect(verifyRestrictedRuntime(connection(valid),role,10000)).resolves.toBeUndefined();
  });
  it.each([
    {role:'d12_payment_runtime'},{login:'d12_migrator'},{timeout_ms:0},
    {rolsuper:true},{rolcreaterole:true},{rolcreatedb:true},{rolreplication:true},
    {rolbypassrls:true},{rolinherit:true},{no_membership:false},{no_db_create:false},
    {no_temp:false},{no_schema_create:false},{rolsuper:undefined},
  ])('rejects unsafe or missing metadata %j',async patch=>{
    await expect(verifyRestrictedRuntime(connection({...valid,...patch}),role,10000)).rejects.toThrow('Restricted database identity rejected');
  });
  it('rejects invalid configuration before SQL',async()=>{
    const c=connection(valid);
    await expect(verifyRestrictedRuntime(c,'d12_migrator',10000)).rejects.toThrow('Invalid restricted database role configuration');
    expect(c.query).not.toHaveBeenCalled();
  });
  it('sanitizes database errors',async()=>{
    const c={query:vi.fn(async()=>{throw new Error('sensitive connection data');})};
    await expect(verifyRestrictedRuntime(c,role,10000)).rejects.toThrow('Restricted database identity could not be verified');
  });
});
