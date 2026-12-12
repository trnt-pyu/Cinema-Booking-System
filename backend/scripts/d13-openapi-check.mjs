import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {load} from 'js-yaml';
import {z} from 'zod';
import {notificationContracts} from '../src/modules/notification/notification-contract.js';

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
      const parameters=[...(item.parameters||[]),...(op.parameters||[])].map(p=>p.$ref?spec.components.parameters[p.$ref.split('/').at(-1)]:p);
      for(const [,name] of path.matchAll(/\{([^}]+)\}/g))assert.ok(parameters.some(p=>p?.in==='path'&&p.name===name&&p.required===true),key+' missing path parameter '+name);
    }
  }
  const names={verification:'NotificationVerificationRequest',ticket:'NotificationTicketRequest',cancellation:'NotificationCancellationRequest',passwordReset:'NotificationPasswordResetRequest',accountExists:'NotificationAccountExistsRequest'};
  const schemas={};
  for(const [kind,contract] of Object.entries(contracts)){
    const name=names[kind];assert.ok(name,'Unregistered Notification contract: '+kind);
    const op=spec.paths[contract.path]?.post;
    assert.ok(op?.description.includes(contract.scope),'Missing Notification operation/scope: '+kind);
    assert.deepEqual(op.security,[{internalApiKey:[],internalServiceToken:[]}]);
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
