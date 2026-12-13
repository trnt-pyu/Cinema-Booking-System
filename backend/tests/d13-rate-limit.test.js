import {describe,it,expect} from 'vitest';
import express from 'express';
import request from 'supertest';
import {createRateLimiter,BoundedRateStore} from '../src/middleware/api-hardening.js';

function setup(options={}){
  const app=express();app.set('trust proxy',['loopback']);
  app.use('/fixture',createRateLimiter({limit:2,windowMs:1000,...options}),(_req,res)=>res.sendStatus(204));
  return (ip,method='get')=>request(app)[method]('/fixture').set('X-Forwarded-For',ip);
}
describe('D13 bounded express-rate-limit',()=>{
  it('preserves quota, expiry and retry headers',async()=>{
    let now=1000;const send=setup({now:()=>now});
    await send('192.0.2.1').expect(204);await send('192.0.2.1').expect(204);
    await send('192.0.2.1').expect(429).expect('Retry-After','1').expect('Cache-Control','no-store');
    now=2000;await send('192.0.2.1').expect(204);
  });
  it('does not count preflight',async()=>{
    const send=setup({limit:1});await send('192.0.2.1','options').expect(204);
    await send('192.0.2.1').expect(204);await send('192.0.2.1').expect(429);
  });
  it('groups IPv6 addresses within a /56',async()=>{
    const send=setup({limit:1});await send('2001:db8:1:100::1').expect(204);
    await send('2001:db8:1:1ff::2').expect(429);await send('2001:db8:1:200::1').expect(204);
  });
  it('keeps per-instance counters isolated',async()=>{
    const a=setup({limit:1}),b=setup({limit:1});await a('192.0.2.1').expect(204);
    await a('192.0.2.1').expect(429);await b('192.0.2.1').expect(204);
  });
  it('rejects capacity without eviction and recovers',async()=>{
    let now=0;const send=setup({maxKeys:1,limit:1,now:()=>now});
    await send('192.0.2.1').expect(204);await send('192.0.2.2').expect(503).expect('Retry-After','1');
    await send('192.0.2.1').expect(429);now=1000;await send('192.0.2.2').expect(204);
  });
  it('validates startup options',()=>{
    for(const options of [{limit:0},{windowMs:0},{maxKeys:0},{windowMs:2147483648},{now:null},{handler:null}]){
      expect(()=>createRateLimiter({limit:1,windowMs:1000,...options})).toThrow('Invalid rate limit config');
    }
  });
  it('implements store reset and decrement',()=>{
    const s=new BoundedRateStore({maxKeys:1,now:()=>0});s.init({windowMs:1000});
    expect(s.increment('a').totalHits).toBe(1);s.decrement('a');expect(s.increment('a').totalHits).toBe(1);
    s.resetKey('a');expect(s.increment('b').totalHits).toBe(1);s.resetAll();expect(s.increment('c').totalHits).toBe(1);
  });
  it('keeps the quota atomic for concurrent requests',async()=>{
    const send=setup({limit:2});const results=await Promise.all(Array.from({length:8},()=>send('192.0.2.1')));
    expect(results.filter(r=>r.status===204)).toHaveLength(2);expect(results.filter(r=>r.status===429)).toHaveLength(6);
  });
});

describe('D13 authenticated account key compatibility (A16 check-in handoff)',()=>{
  function accountFixture(options={}){
    const app=express();app.set('trust proxy',['loopback']);
    // Synthetic auth middleware: map fixed fixture credentials to a server-side identity.
    // The test does not authorize any real application account.
    app.use('/fixture',(req,res,next)=>{
      if(req.method==='OPTIONS')return next();
      const actor=({'Bearer fixture-a':'account-a','Bearer fixture-b':'account-b'})[req.get('Authorization')];
      if(!actor)return res.sendStatus(401);
      if(req.get('X-Fixture-Denied')==='1')return res.sendStatus(403);
      req.user={userId:actor};return next();
    },createRateLimiter({limit:2,windowMs:1000,...options,key:req=>'user:'+req.user.userId}),(_req,res)=>res.sendStatus(204));
    return (actor,ip,denied=false,method='post')=>{
      const r=request(app)[method]('/fixture').set('X-Forwarded-For',ip);
      if(actor)r.set('Authorization','Bearer fixture-'+actor);
      if(denied)r.set('X-Fixture-Denied','1');
      return r;
    };
  }
  it('keeps the account quota across different IPs and IPv6 prefixes; isolates accounts on shared NAT',async()=>{
    const send=accountFixture();
    await send('a','192.0.2.1').expect(204);
    await send('a','2001:db8:1:100::1').expect(204);
    await send('a','198.51.100.2').expect(429).expect('Cache-Control','no-store');
    await send('b','192.0.2.1').expect(204);
    await send('b','192.0.2.1').expect(204);
    await send('b','192.0.2.1').expect(429);
  });
  it('does not spend quota on unauthorized, forbidden or preflight requests',async()=>{
    const send=accountFixture({limit:1});
    await send(null,'192.0.2.1').expect(401);
    await send('a','192.0.2.1',true).expect(403);
    await send(null,'192.0.2.1',false,'options').expect(204);
    await send('a','192.0.2.1').expect(204);
    await send('a','192.0.2.1').expect(429);
  });
  it('keeps account counters bounded, does not evict blocked accounts and expires correctly',async()=>{
    let now=0;const send=accountFixture({limit:1,maxKeys:1,now:()=>now});
    await send('a','192.0.2.1').expect(204);
    await send('b','192.0.2.1').expect(503).expect('Retry-After','1');
    await send('a','192.0.2.2').expect(429);
    now=1000;await send('b','192.0.2.1').expect(204);
  });
  it('rejects a non-function key option',()=>{
    expect(()=>createRateLimiter({limit:1,windowMs:1000,key:'user'})).toThrow('Invalid rate limit config');
  });
  it('fails closed on a missing authenticated key instead of silently using IP',async()=>{
    const app=express();
    app.use('/fixture',createRateLimiter({limit:1,windowMs:1000,key:()=>undefined}),(_req,res)=>res.sendStatus(204));
    app.use((_error,_req,res,_next)=>res.sendStatus(500));
    await request(app).get('/fixture').expect(500);
  });
});
