import { describe, it, expect, vi } from 'vitest';
import { createNotificationWorkTracker, createNotificationShutdown, createNotificationLifecycle } from '../src/modules/notification/notification-work.js';
import { verifyRestrictedRuntime, readRestrictedRuntimeRole, readNotificationRuntimeRole, preflightRestrictedRuntime } from '../src/config/db-runtime-role.js';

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

describe('D11 startup and signal ordering',()=>{
  it('does not allocate or listen if stop precedes startup',async()=>{
    const start=vi.fn(), shutdown=vi.fn();
    const lifecycle=createNotificationLifecycle({start,shutdown});
    const stopped=lifecycle.stop();
    expect(lifecycle.stop()).toBe(stopped);
    await lifecycle.run(); await stopped;
    expect(start).not.toHaveBeenCalled(); expect(shutdown).toHaveBeenCalledTimes(1);
  });
  it('waits for an in-flight startup probe and never listens after stop',async()=>{
    const gate=deferred(), entered=deferred(), listen=vi.fn(), shutdown=vi.fn();
    const lifecycle=createNotificationLifecycle({
      async start(isStopping){entered.resolve();await gate.promise;if(!isStopping())listen();},
      shutdown,
    });
    const started=lifecycle.run();
    expect(lifecycle.run()).toBe(started);
    await entered.promise;
    const stopped=lifecycle.stop();
    expect(lifecycle.stop()).toBe(stopped);
    expect(shutdown).not.toHaveBeenCalled();
    gate.resolve(); await started; await stopped;
    expect(listen).not.toHaveBeenCalled();expect(shutdown).toHaveBeenCalledTimes(1);
  });
  it('cleans partial startup resources after probe failure while retaining startup rejection',async()=>{
    const gate=deferred(), entered=deferred(), shutdown=vi.fn();
    const lifecycle=createNotificationLifecycle({async start(){entered.resolve();await gate.promise;},shutdown});
    const started=lifecycle.run();
    const rejected=expect(started).rejects.toThrow('probe failed');
    await entered.promise;
    const stopped=lifecycle.stop();
    gate.reject(new Error('probe failed'));
    await rejected; await stopped;
    expect(shutdown).toHaveBeenCalledTimes(1);
  });
});

const role='d12_core_runtime';
const valid={role,login:role,timeout_ms:10000,rolsuper:false,rolcreaterole:false,
  rolcreatedb:false,rolreplication:false,rolbypassrls:false,rolinherit:false,
  rolcanlogin:true,no_membership:true,no_db_owner:true,no_schema_owner:true,no_relation_owner:true,
  can_connect:true,can_use_schema:true,no_db_create:true,no_temp:true,no_schema_create:true,no_extra_acl:true};
const connection = row => ({query:vi.fn(async()=>({rows:[row]}))});
describe('D12 runtime connection preflight',()=>{
  it('accepts only the expected restricted identity and timeout',async()=>{
    await expect(verifyRestrictedRuntime(connection(valid),role,10000)).resolves.toBeUndefined();
  });
  it.each([
    {role:'d12_payment_runtime'},{login:'d12_migrator'},{timeout_ms:0},
    {rolsuper:true},{rolcreaterole:true},{rolcreatedb:true},{rolreplication:true},
    {rolbypassrls:true},{rolinherit:true},{no_membership:false},{no_db_create:false},
    {no_temp:false},{no_schema_create:false},{no_extra_acl:false},{no_extra_acl:undefined},{rolsuper:undefined},{rolcanlogin:false},
    {no_db_owner:false},{no_schema_owner:false},{no_relation_owner:false},
    {can_connect:false},{can_use_schema:false},{no_relation_owner:undefined},
  ])('rejects unsafe or missing metadata %j',async patch=>{
    await expect(verifyRestrictedRuntime(connection({...valid,...patch}),role,10000)).rejects.toThrow('Restricted database identity rejected');
  });
  it('rejects invalid configuration before SQL',async()=>{
    const c=connection(valid);
    await expect(verifyRestrictedRuntime(c,'d12_migrator',10000)).rejects.toThrow('Invalid restricted database role configuration');
    expect(c.query).not.toHaveBeenCalled();
  });
  it('rejects absent identity rows without exposing driver values',async()=>{
    await expect(verifyRestrictedRuntime(connection(null),role,10000)).rejects.toThrow('Restricted database identity rejected');
  });
  it('sanitizes database errors',async()=>{
    const c={query:vi.fn(async()=>{throw new Error('sensitive connection data');})};
    await expect(verifyRestrictedRuntime(c,role,10000)).rejects.toThrow('Restricted database identity could not be verified');
  });
});

describe('D12 opt-in deployment cutover preflight',()=>{
  const env={D12_RUNTIME_ROLE:role,C10_PAYMENT_OWNERSHIP_ENABLED:'true',DATABASE_URL:'postgres://d12_core_runtime:synthetic@127.0.0.1/cinema_test'};
  it('keeps legacy mode explicit and derives only the configured service role',()=>{
    expect(readRestrictedRuntimeRole({},'core-service')).toBeUndefined();
    expect(readRestrictedRuntimeRole(env,'core-service')).toBe(role);
    expect(()=>readRestrictedRuntimeRole(env,'payment-service')).toThrow('Invalid restricted runtime deployment configuration');
  });
  it.each([{D12_RUNTIME_ROLE:''},{D12_RUNTIME_ROLE:'d12_migrator'},{C10_PAYMENT_OWNERSHIP_ENABLED:'false'},{DATABASE_URL:undefined},{DATABASE_URL:'postgres://d12_migrator:synthetic@localhost/cinema_test'},{DATABASE_URL:env.DATABASE_URL+'?options=bad'},{D12_BOOTSTRAP_URL:'synthetic'},{D12_MIGRATOR_URL:'synthetic'}])('rejects invalid deployment input %j',patch=>{
    expect(()=>readRestrictedRuntimeRole({...env,...patch},'core-service')).toThrow('Invalid restricted runtime deployment configuration');
  });
  const database={raw:async()=>({rows:[{role,login:role}]})};
  it('accepts only a verified identity and empty unresolved legacy inventory',async()=>{
    await expect(preflightRestrictedRuntime(database,role,async()=>({ready:true,legacyRefunds:0,legacyNotifications:0}))).resolves.toBeUndefined();
    for(const state of [{ready:false,legacyRefunds:1,legacyNotifications:0},{ready:true,legacyRefunds:0,legacyNotifications:1},{ready:true}]){
      await expect(preflightRestrictedRuntime(database,role,async()=>state)).rejects.toThrow('Restricted runtime preflight failed');
    }
    await expect(preflightRestrictedRuntime(database,'d12_payment_runtime')).rejects.toThrow('Restricted runtime preflight failed');
    await expect(preflightRestrictedRuntime({raw:async()=>{throw Error('secret')}},role)).rejects.toThrow('Restricted runtime preflight failed');
  });
});

describe('Notification restricted runtime configuration',()=>{
  const env={D11_RUNTIME_ROLE:'d12_notification_runtime',NOTIFICATION_DATABASE_URL:'postgres://d12_notification_runtime:synthetic@localhost/cinema_notification'};
  it('accepts exact separate runtime identity and legacy opt-out',()=>{
    expect(readNotificationRuntimeRole(env)).toBe('d12_notification_runtime');
    expect(readNotificationRuntimeRole({})).toBeUndefined();
  });
  it.each([{D11_RUNTIME_ROLE:'notification'},{D11_DB_PASSWORD:'synthetic'},{NOTIFICATION_DATABASE_URL:'postgres://notification:synthetic@localhost/cinema_notification'},{NOTIFICATION_DATABASE_URL:env.NOTIFICATION_DATABASE_URL+'?options=bad'},{NOTIFICATION_DATABASE_URL:'postgres://d12_notification_runtime:synthetic@localhost/cinema_dev'}])('rejects unsafe Notification config %j',patch=>{
    expect(()=>readNotificationRuntimeRole({...env,...patch})).toThrow('Invalid restricted Notification configuration');
  });
});
