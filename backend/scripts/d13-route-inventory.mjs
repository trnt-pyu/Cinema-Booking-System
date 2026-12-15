import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {load} from 'js-yaml';
import {createApp} from '../src/app.js';
import {createPaymentApp} from '../src/payment-app.js';
import {createNotificationApp} from '../src/notification-app.js';
import {inspectCapturedRouter} from '../src/config/security-logger.js';

const methods=new Set(['get','post','put','patch','delete','options','head','trace']);
const normalize=path=>path.replace(/:[A-Za-z0-9_]+|\{[^}]+\}/g,'{}');
export function collectRoutes(app){
  const found=new Set();
  function walk(stack,mount=''){
    for(const layer of stack||[]){
      if(layer.route){
        for(const path of Array.isArray(layer.route.path)?layer.route.path:[layer.route.path]){
          assert.equal(typeof path,'string','Non-string route requires reviewed inventory adapter');
          for(const method of Object.keys(layer.route.methods)){
            assert.ok(methods.has(method),'Unsupported route method '+method);
            found.add(method.toUpperCase()+' '+normalize(mount+path));
          }
        }
      }else{
        const captured=inspectCapturedRouter(layer.handle);
        if(captured)walk(captured.router.stack,captured.mount);
        else if(Array.isArray(layer.handle?.stack))walk(layer.handle.stack,mount);
      }
    }
  }
  walk(app.router.stack);
  return [...found].sort();
}
export function inventory(){
  const env={NODE_ENV:'development',FRONTEND_ORIGIN:'http://localhost:5173'};
  const core=createApp({proxyEnv:env});
  const payment=createPaymentApp({proxyEnv:env});
  const notification=createNotificationApp({
    identity:{verify(){}},apiKey:'a'.repeat(32),hmacSecret:'b'.repeat(32),
    store:{async reserve(){throw Error('Inventory only')},async finish(){},async ping(){}},
    transport:{async send(){throw Error('Inventory only')}},toPng:async()=>Buffer.alloc(0),
  });
  const byService={core:collectRoutes(core),payment:collectRoutes(payment),notification:collectRoutes(notification)};
  const runtime=new Set(Object.values(byService).flat());
  // SSR HTML is outside the JSON REST OpenAPI; deliberately keep it visible in evidence.
  const nonRest=[...runtime].filter(x=>x.startsWith('GET /share/'));
  for(const route of nonRest)runtime.delete(route);
  const spec=load(readFileSync(new URL('../../docs/openapi.yaml',import.meta.url),'utf8'));
  const documented=new Set(Object.entries(spec.paths).flatMap(([path,item])=>Object.keys(item).filter(m=>methods.has(m)).map(m=>m.toUpperCase()+' '+normalize(path))));
  const missing=[...runtime].filter(x=>!documented.has(x)).sort();
  const stale=[...documented].filter(x=>!runtime.has(x)).sort();
  return {byService,nonRest,restRuntimeCount:runtime.size,documentedCount:documented.size,missing,stale};
}
if(process.argv[1]&&new URL('file:'+process.argv[1]).href===import.meta.url){
  const result=inventory();
  console.log(JSON.stringify(result,null,2));
  assert.deepEqual(result.missing,[],'Undocumented runtime REST route');
  assert.deepEqual(result.stale,[],'Documented REST route not mounted');
}
