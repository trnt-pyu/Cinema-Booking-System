import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {load} from 'js-yaml';
import {z} from 'zod';
import * as auth from '../src/modules/auth/auth.validation.js';
import {notificationContracts} from '../src/modules/notification/notification-contract.js';

// Resolve only explicit local references; unresolved/cyclic references fail closed.
function dereference(spec, value) {
  const visited=new Set();
  while(value?.$ref){
    const ref=value.$ref;
    assert.ok(ref.startsWith('#/')&&!visited.has(ref),'Invalid/cyclic local reference');
    visited.add(ref);
    value=ref.slice(2).split('/').map(x=>x.replace(/~1/g,'/').replace(/~0/g,'~')).reduce((node,key)=>node?.[key],spec);
    assert.ok(value,'Missing local reference');
  }
  return value;
}

// Targeted JSON DTO structural verification, not a general JSON Schema engine.
// Reject undocumented properties in selected responses as a stricter allowlist
// than JSON Schema's default. Use synthetic HTTP fixtures only; never log values.
export function assertResponseShape(spec, path, method, status, body) {
  const response=dereference(spec,spec.paths[path]?.[method]?.responses?.[String(status)]);
  assert.ok(response,'Undocumented HTTP status: '+method+' '+path+' '+status);
  const schema=response.content?.['application/json']?.schema;
  assert.ok(schema,'Missing JSON response schema: '+method+' '+path+' '+status);
  // allOf composes properties at one object level; enforce each constituent
  // and the union of the declared property names, not separate allowlists.
  function composedKeys(raw,seen=new Set()) {
    const shape=dereference(spec,raw);
    assert.ok(shape&&!seen.has(shape),'Invalid/cyclic DTO composition');
    const next=new Set(seen).add(shape);
    return [...Object.keys(shape.properties||{}),...(shape.allOf||[]).flatMap(part=>composedKeys(part,next))];
  }
  function walk(raw,value,where,allowedKeys) {
    const shape=dereference(spec,raw);
    assert.ok(shape,'Missing DTO schema at '+where);
    if(shape.oneOf||shape.anyOf){
      const variants=shape.oneOf||shape.anyOf;
      const matched=variants.filter(v=>{try{walk(v,value,where);return true}catch{return false}}).length;
      assert.ok(shape.oneOf?matched===1:matched>=1,'DTO union drift at '+where);
      return;
    }
    if(shape.allOf){
      const keys=allowedKeys||new Set(composedKeys(shape));
      const {allOf,...siblings}=shape;
      walk(siblings,value,where,keys);
      for(const part of allOf)walk(part,value,where,keys);
      return;
    }
    const types=Array.isArray(shape.type)?shape.type:[shape.type];
    const isType=type=>type==='null'?value===null:type==='array'?Array.isArray(value):type==='object'?value!==null&&typeof value==='object'&&!Array.isArray(value):type==='integer'?Number.isInteger(value):type==='number'?typeof value==='number'&&Number.isFinite(value):['string','boolean'].includes(type)&&typeof value===type;
    if(shape.type!==undefined)assert.ok(types.some(isType),'DTO type drift at '+where);
    if(Object.hasOwn(shape,'const'))assert.ok(value===shape.const,'DTO const drift at '+where);
    if(shape.enum)assert.ok(shape.enum.includes(value),'DTO enum drift at '+where);
    if(value===null)return;
    if(Array.isArray(value)){
      assert.ok(shape.items,'Missing item schema at '+where);
      for(const item of value)walk(shape.items,item,where+'[]');
    }else if(typeof value==='object'&&(shape.properties||allowedKeys?.size)){
      const properties=shape.properties||{};
      for(const key of shape.required||[])assert.ok(Object.hasOwn(value,key),'Missing required DTO property: '+where+'.'+key);
      for(const key of Object.keys(value)){
        const own=Object.hasOwn(properties,key);
        assert.ok(own||(shape.additionalProperties!==false&&allowedKeys?.has(key)),'Undocumented DTO property: '+where);
        if(own)walk(properties[key],value[key],where+'.'+key);
      }
    }
  }
  walk(schema,body,'response');
}

// Call with the actual HTTP response from the existing integration suites.
export function assertHttpResponse(path,method,status,response){
  assert.equal(response.status,status,method+' '+path+' HTTP status');
  const spec=load(readFileSync(new URL('../../docs/openapi.yaml',import.meta.url),'utf8'));
  assertResponseShape(spec,path,method,status,response.body);
}

export function checkSpec(text,contracts=notificationContracts){
  // js-yaml rejects duplicate mapping keys by default. Do not enable json mode.
  const spec=load(text);
  assert.equal(spec.openapi,'3.1.0');
  assert.ok(spec.paths&&spec.components);
  const methods=new Set(['get','post','put','patch','delete','options','head','trace']);
  const operations=new Set();
  function walk(node){
    if(!node||typeof node!=='object')return;
    if(Object.hasOwn(node,'$ref')){
      const ref=node.$ref;
      assert.ok(typeof ref==='string'&&ref.startsWith('#/'),'Only local references are supported');
      let target=spec;
      for(const part of ref.slice(2).split('/').map(x=>x.replace(/~1/g,'/').replace(/~0/g,'~'))){
        assert.ok(target&&Object.hasOwn(target,part),'Unresolved reference: '+ref);target=target[part];
      }
    }
    for(const value of Object.values(node))walk(value);
  }
  walk(spec);
  for(const [path,item] of Object.entries(spec.paths)){
    assert.ok(path.startsWith('/'));
    for(const [method,op] of Object.entries(item)){
      if(!methods.has(method))continue;
      const key=method.toUpperCase()+' '+path;assert.ok(!operations.has(key));operations.add(key);
      assert.ok(op.responses&&Object.keys(op.responses).length,key+' lacks responses');
      for(const [status,raw] of Object.entries(op.responses)){
        if(!/^[245]\d{2}$/.test(status)||['204','205'].includes(status))continue;
        const response=dereference(spec,raw);
        assert.ok(response.content?.['application/json']?.schema,key+' '+status+' lacks a JSON response schema');
      }
      const parameters=[...(item.parameters||[]),...(op.parameters||[])].map(p=>p.$ref?spec.components.parameters[p.$ref.split('/').at(-1)]:p);
      for(const [,name] of path.matchAll(/\{([^}]+)\}/g))assert.ok(parameters.some(p=>p?.in==='path'&&p.name===name&&p.required===true),key+' missing path parameter '+name);
    }
  }
  // Role B catalog/report endpoints traverse Core's global limiter and JSON parser.
  // Enforce the documented middleware errors for these operations, independently of auth.
  const catalogOperations={
    "/api/v1/movies": [
      "get",
      "post"
    ],
    "/api/v1/movies/search": [
      "get"
    ],
    "/api/v1/movies/{id}": [
      "get",
      "patch",
      "delete"
    ],
    "/api/v1/admin/showtimes": [
      "get"
    ],
    "/api/v1/showtimes": [
      "get",
      "post"
    ],
    "/api/v1/showtimes/{id}": [
      "get",
      "patch"
    ],
    "/api/v1/showtimes/{id}/status": [
      "patch"
    ],
    "/api/v1/prices": [
      "get",
      "post"
    ],
    "/api/v1/prices/{id}": [
      "patch"
    ],
    "/api/v1/products": [
      "get"
    ],
    "/api/v1/admin/products": [
      "get",
      "post"
    ],
    "/api/v1/admin/products/{id}": [
      "patch",
      "delete"
    ],
    "/api/v1/reports/revenue": [
      "get"
    ],
    "/api/v1/reports/occupancy": [
      "get"
    ]
  };
  for(const [path,verbs] of Object.entries(catalogOperations))for(const method of verbs){
    const op=spec.paths[path]?.[method];
    assert.ok(op,'Missing Role B operation: '+method+' '+path);
    const expected={'429':'TooManyRequests'};
    // Public catalog has its own 503 response description; preserve it and verify the shared wire shape.
    const unavailable=dereference(spec,op.responses['503']);
    assert.equal(unavailable?.content?.['application/json']?.schema?.$ref,'#/components/schemas/ErrorResponse','Role B 503 DTO drift: '+method+' '+path);
    assert.equal(unavailable?.headers?.['Retry-After']?.schema?.minimum,1,'Role B 503 retry header drift: '+method+' '+path);
    if(op.requestBody?.content?.['application/json'])Object.assign(expected,{'413':'PayloadTooLarge','415':'UnsupportedMediaType'});
    for(const [status,name] of Object.entries(expected))assert.equal(op.responses[status]?.$ref,'#/components/responses/'+name,'Role B middleware response drift: '+method+' '+path+' '+status);
  }

  // Auth's public JSON wire contracts use the same body keys and required fields as
  // the runtime Zod schemas. Semantic transforms/refinements stay in the runtime
  // (password complexity, normalization); this check does not claim full DTO generation.
  for(const [route,schema,success] of [
    ['register',auth.registerSchema,'202'],['verify-email',auth.verifyEmailSchema,'200'],
    ['login',auth.loginSchema,'200'],['forgot-password',auth.forgotPasswordSchema,'202'],
    ['reset-password',auth.resetPasswordSchema,'200'],
  ]){
    const op=spec.paths['/api/v1/auth/'+route]?.post;
    assert.ok(op,'Missing public Auth operation: '+route);
    assert.deepEqual(op.security,[],'Public Auth security drift: '+route);
    assert.equal(op.requestBody?.required,true,'Auth body must be required: '+route);
    const wire=op.requestBody.content['application/json'].schema;
    const runtime=z.toJSONSchema(schema,{io:'input'});
    assert.deepEqual(Object.keys(wire.properties).sort(),Object.keys(runtime.properties).sort(),'Auth properties drift: '+route);
    assert.deepEqual([...wire.required].sort(),[...runtime.required].sort(),'Auth required drift: '+route);
    for(const name of Object.keys(wire.properties)){
      for(const constraint of ['type','minLength','maxLength']){
        if(wire.properties[name][constraint]!==undefined){
          assert.equal(wire.properties[name][constraint],runtime.properties[name][constraint],'Auth '+constraint+' drift: '+route+'.'+name);
        }
      }
    }
    for(const status of [success,'400','429','503'])assert.ok(op.responses[status],'Missing Auth response: '+route+' '+status);
  }
  for(const route of ['refresh','logout']){
    const op=spec.paths['/api/v1/auth/'+route]?.post;
    assert.ok(op&&!op.requestBody,'Cookie Auth must not expose refresh credentials as JSON body: '+route);
    assert.ok(op.parameters.some(p=>p.in==='header'&&p.name==='X-Session-User'&&p.required===true),'Missing session binding: '+route);
    for(const status of ['200','400','401','403','503'])assert.ok(op.responses[status],'Missing cookie Auth response: '+route+' '+status);
  }
  const names={verification:'NotificationVerificationRequest',ticket:'NotificationTicketRequest',cancellation:'NotificationCancellationRequest',passwordReset:'NotificationPasswordResetRequest',accountExists:'NotificationAccountExistsRequest'};
  const schemas={};
  for(const [kind,contract] of Object.entries(contracts)){
    const name=names[kind];assert.ok(name,'Unregistered Notification contract: '+kind);
    const op=spec.paths[contract.path]?.post;
    assert.ok(op?.description.includes(contract.scope),'Missing Notification operation/scope: '+kind);
    assert.deepEqual(op.security,[{internalApiKey:[],internalServiceToken:[]}]);
    assert.equal(op.requestBody.required,true,'Notification body required: '+kind);
    assert.deepEqual(op.servers?.map(server=>server.url),['http://notification-service:3002'],'Notification internal server drift: '+kind);
    const signedHeaders=['X-Internal-Source','X-Internal-Event-Id','X-Internal-Timestamp','X-Internal-Signature','X-Request-Id','X-Internal-Request-Id-Proof'];
    const params=(op.parameters||[]).map(p=>dereference(spec,p));
    assert.deepEqual(params.filter(p=>p.in==='header'&&p.required===true).map(p=>p.name).sort(),signedHeaders.sort(),'Notification signed header drift: '+kind);
    for(const status of ['202','400','401','409','413','415','429','500','503']){
      const response=dereference(spec,op.responses[status]);
      assert.ok(response,'Missing Notification response: '+kind+' '+status);
      assert.equal(response.headers?.['Cache-Control']?.schema?.const,'no-store','Notification no-store drift: '+kind+' '+status);
      assert.equal(response.content?.['application/json']?.schema?.$ref,'#/components/schemas/'+(status==='202'?'NotificationAccepted':'ErrorResponse'),'Notification response DTO drift: '+kind+' '+status);
    }
    assert.equal(dereference(spec,op.responses['429']).headers?.['Retry-After']?.schema?.minimum,1,'Notification retry header drift: '+kind);
    assert.equal(op.requestBody.content['application/json'].schema.$ref,'#/components/schemas/'+name);
    const generated=z.toJSONSchema(contract.schema,{io:'input'});
    const documented=spec.components.schemas[name];
    assert.deepEqual(Object.keys(documented.properties).sort(),Object.keys(generated.properties).sort(),kind+' properties drift');
    assert.deepEqual([...documented.required].sort(),[...generated.required].sort(),kind+' required drift');
    assert.equal(documented.additionalProperties,false);
    schemas[name]=generated;
  }
  return {operations:[...operations].sort(),schemas};
}
if(process.argv[1]&&new URL('file:'+process.argv[1]).href===import.meta.url){
  const result=checkSpec(readFileSync(new URL('../../docs/openapi.yaml',import.meta.url),'utf8'));
  console.log('D13 OpenAPI structure, references and Notification DTO shape PASS: '+result.operations.length+' operations');
}
