import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { normalizePath } from '../utils/normalize-path.js';

// One exact browser origin, matching Role A's cookie/CSRF contract.
export function trustedOrigin(env = process.env) {
  const value = env.FRONTEND_ORIGIN || (env.NODE_ENV === 'production' ? '' : 'http://localhost:5173');
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid FRONTEND_ORIGIN'); }
  if (!['http:', 'https:'].includes(url.protocol) || value !== url.origin) throw new Error('Invalid FRONTEND_ORIGIN');
  if (env.NODE_ENV === 'production' && url.protocol !== 'https:' && !(env.STAGING_LOCAL === 'true' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('Production FRONTEND_ORIGIN requires HTTPS');
  }
  return url.origin;
}

export function corsOptions(origin) {
  return { origin: (candidate, callback) => callback(null, candidate === origin), credentials: true, exposedHeaders: ['X-Request-Id', 'Retry-After'] };
}

function sendRateLimitError(res, status, { code, message }) {
  return res.status(status).json({ error: { code, message, details: null } });
}

// Per-key fixed windows. Refuse new keys on saturation instead of evicting active counters.
// No shared storage or timer; a deployment with multiple replicas needs a reviewed shared store.
class CapacityExceeded extends Error {}
export class BoundedRateStore {
  constructor({maxKeys,now}) {
    this.maxKeys=maxKeys;this.now=now;this.buckets=new Map();this.lastSweep=-Infinity;
    this.localKeys=true;
  }
  init({windowMs}) { this.windowMs=windowMs; }
  increment(key) {
    const time=this.now();
    if(!Number.isFinite(time))throw new Error('Invalid rate limit clock');
    if(time-this.lastSweep>=Math.min(this.windowMs,1000)){
      for(const [name,bucket] of this.buckets)if(bucket.until<=time)this.buckets.delete(name);
      this.lastSweep=time;
    }
    let bucket=this.buckets.get(key);
    if(bucket&&bucket.until<=time){this.buckets.delete(key);bucket=undefined}
    if(!bucket){
      if(this.buckets.size>=this.maxKeys)throw new CapacityExceeded();
      bucket={count:0,until:time+this.windowMs};this.buckets.set(key,bucket);
    }
    bucket.count++;
    return {totalHits:bucket.count,resetTime:new Date(bucket.until)};
  }
  decrement(key){const bucket=this.buckets.get(key);if(bucket&&bucket.count>0)bucket.count--}
  resetKey(key){this.buckets.delete(key)}
  resetAll(){this.buckets.clear();this.lastSweep=-Infinity}
}
export function createRateLimiter({limit,windowMs,maxKeys=10000,now=Date.now,handler=sendRateLimitError,key}={}){
  if(![limit,windowMs,maxKeys].every(n=>Number.isSafeInteger(n)&&n>0)||windowMs>2147483647||
    typeof now!=='function'||typeof handler!=='function'||(key!==undefined&&typeof key!=='function'))throw new Error('Invalid rate limit config');
  const store=new BoundedRateStore({maxKeys,now});
  const limiter=rateLimit({
    limit,windowMs,store,standardHeaders:false,legacyHeaders:false,
    skip:req=>req.method==='OPTIONS',
    // Honor only Express's validated proxy policy, not raw forwarded headers.
    // Group IPv6 addresses using the library's default /56 policy.
    keyGenerator:req=>{
      if(key===undefined)return ipKeyGenerator(req.ip||req.socket?.remoteAddress||'unknown');
      // A caller may supply a server-authenticated account identity after authorization.
      // Do not fall back to IP on missing identity: that would silently weaken an account quota.
      const value=key(req);
      if(typeof value!=='string'||!value.trim()||value.length>256)throw new Error('Invalid authenticated rate limit key');
      return value;
    },
    handler:(req,res)=>{
      res.set('Retry-After',String(Math.max(1,Math.ceil((req.rateLimit.resetTime.getTime()-now())/1000))));
      res.set('Cache-Control','no-store');
      return handler(res,429,{code:'RATE_LIMITED',message:'Quá nhiều yêu cầu, vui lòng thử lại sau.'});
    },
  });
  return (req,res,next)=>limiter(req,res,error=>{
    if(!(error instanceof CapacityExceeded))return next(error);
    res.set('Retry-After','1');res.set('Cache-Control','no-store');
    return handler(res,503,{code:'SERVICE_UNAVAILABLE',message:'Dịch vụ tạm thời quá tải.'});
  });
}

export function coreApiLimiter(options = {}) {
  const limit = createRateLimiter({ limit: 600, windowMs: 60000, ...options });
  const excluded = new Set(['/health', '/ready', '/tickets/lookup/request', '/tickets/lookup/verify']);
  return (req, res, next) => excluded.has(normalizePath(req.path)) ? next() : limit(req, res, next);
}
