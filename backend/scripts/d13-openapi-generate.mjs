import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {load} from 'js-yaml';
import {z} from 'zod';
import {extendZodWithOpenApi,OpenAPIRegistry,OpenApiGeneratorV31} from '@asteasolutions/zod-to-openapi';
// Extend Zod before any imported module constructs its runtime schemas.
extendZodWithOpenApi(z);
const {notificationContracts}=await import('../src/modules/notification/notification-contract.js');
const {checkSpec}=await import('./d13-openapi-check.mjs');
const input=new URL('../../docs/openapi.yaml',import.meta.url);
const names={verification:'NotificationVerificationRequest',ticket:'NotificationTicketRequest',cancellation:'NotificationCancellationRequest',passwordReset:'NotificationPasswordResetRequest',accountExists:'NotificationAccountExistsRequest'};
export function generate(source){
  checkSpec(source);
  const spec=load(source),registry=new OpenAPIRegistry();
  for(const [kind,contract] of Object.entries(notificationContracts)){
    const name='D13Runtime'+names[kind];
    const schema=registry.register(name,contract.schema);
    const op=spec.paths[contract.path].post;
    registry.registerPath({method:'post',path:contract.path,summary:op.summary,
      description:op.description,request:{body:{required:true,content:{'application/json':{schema}}}},responses:op.responses});
  }
  const generated=new OpenApiGeneratorV31(registry.definitions).generateDocument({openapi:'3.1.0',info:spec.info});
  for(const [kind,contract] of Object.entries(notificationContracts)){
    const name=names[kind],runtime='D13Runtime'+name;
    assert.ok(generated.paths[contract.path]?.post);
    assert.ok(generated.components.schemas[runtime]);
    // Manual metadata preserves refinements not expressible by zod-to-openapi:
    // email/header sanitation, conditional ticket credentials and strict expiry.
    // The runtime-generated schema is intersected, not used to loosen those rules.
    spec.components.schemas[runtime]=generated.components.schemas[runtime];
    spec.components.schemas[name].allOf=[...(spec.components.schemas[name].allOf||[]),{$ref:'#/components/schemas/'+runtime}];
  }
  return JSON.stringify(spec,null,2)+'\n';
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const output=process.argv[2]||fileURLToPath(new URL('../ci-logs/d13-openapi.json',import.meta.url));
  const source=readFileSync(input,'utf8'),first=generate(source);
  assert.equal(first,generate(source),'OpenAPI generation is not deterministic');
  mkdirSync(dirname(output),{recursive:true});writeFileSync(output,first);
  console.log('D13 generated OpenAPI 3.1 (Notification Zod registry + preserved operation metadata)');
}
