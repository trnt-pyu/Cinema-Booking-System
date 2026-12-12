import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {load} from 'js-yaml';
import {z} from 'zod';
import {extendZodWithOpenApi,OpenAPIRegistry,OpenApiGeneratorV31} from '@asteasolutions/zod-to-openapi';
// Extend Zod before any imported module constructs its runtime schemas.
extendZodWithOpenApi(z);
const {notificationContracts}=await import('../src/modules/notification/notification-contract.js');
const {checkSpec}=await import('./d13-openapi-check.mjs');
const movie=await import('../src/modules/movie/movie.schema.js');
const cinema=await import('../src/modules/cinema/cinema.schema.js');
const showtime=await import('../src/modules/showtime/showtime.schema.js');
const product=await import('../src/modules/product/product.schema.js');
const booking=await import('../src/modules/booking/booking.schema.js');
const ticket=await import('../src/modules/ticket/ticket.lookup.schemas.js');
// Body bindings taken from controller validation. Manual metadata remains for
// service authorization, errors, cross-field refinements and transport coercion.
const bodyBindings=[
  ['post','/api/v1/movies','MovieCreate',movie.createMovieSchema],
  ['patch','/api/v1/movies/{id}','MovieUpdate',movie.updateMovieSchema],
  ['post','/api/v1/cinemas','CinemaCreate',cinema.createCinemaSchema],
  ['patch','/api/v1/cinemas/{cinemaId}','CinemaUpdate',cinema.updateCinemaSchema],
  ['post','/api/v1/cinemas/{cinemaId}/rooms','RoomCreate',cinema.createRoomSchema],
  ['patch','/api/v1/rooms/{roomId}','RoomUpdate',cinema.updateRoomSchema],
  ['put','/api/v1/rooms/{roomId}/seats','SeatsReplace',cinema.replaceSeatsSchema],
  ['post','/api/v1/rooms/{roomId}/seats','SeatsReplace',cinema.replaceSeatsSchema],
  ['post','/api/v1/showtimes','ShowtimeCreate',showtime.createShowtimeSchema],
  ['patch','/api/v1/showtimes/{id}','ShowtimeUpdate',showtime.updateShowtimeSchema],
  ['patch','/api/v1/showtimes/{id}/status','ShowtimeStatus',showtime.updateShowtimeStatusSchema],
  ['post','/api/v1/prices','PriceCreate',showtime.createPriceSchema],
  ['patch','/api/v1/prices/{id}','PriceUpdate',showtime.updatePriceSchema],
  ['post','/api/v1/admin/products','ProductCreate',product.createProductSchema],
  ['patch','/api/v1/admin/products/{id}','ProductUpdate',product.updateProductSchema],
  ['post','/api/v1/bookings','BookingCreate',booking.createBookingSchema],
  ['post','/api/v1/bookings/{id}/cancel','BookingCancel',booking.cancelBookingBodySchema],
  ['post','/api/v1/tickets/lookup/request','TicketLookupRequest',ticket.lookupRequestSchema],
  ['post','/api/v1/tickets/lookup/verify','TicketLookupVerify',ticket.lookupVerifySchema],
];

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
  const registered=new Map();
  for(const [method,path,key,body] of bodyBindings){
    const op=spec.paths[path]?.[method];
    assert.ok(op?.requestBody?.content?.['application/json'],method+' '+path+' body binding missing');
    let schema=registered.get(key);
    if(!schema){schema=registry.register('D13Runtime'+key,body);registered.set(key,schema)}
    registry.registerPath({method,path,summary:op.summary,description:op.description,
      request:{body:{required:op.requestBody.required===true,content:{'application/json':{schema}}}},responses:op.responses});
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
  // Catalog/booking/controller schemas can use preprocess, coercion, defaults or
  // context-sensitive validation. Publish the runtime structural view alongside
  // the original wire contract rather than intersecting incompatible representations.
  // The vendor extension is a transparent adapter marker, not a success/error parity claim.
  for(const [method,path,key] of bodyBindings){
    const name='D13Runtime'+key;
    assert.ok(generated.paths[path]?.[method]&&generated.components.schemas[name],method+' '+path+' generation missing');
    spec.components.schemas[name]=generated.components.schemas[name];
    spec.paths[path][method]['x-runtime-request-schema']={$ref:'#/components/schemas/'+name};
  }
  return JSON.stringify(spec,null,2)+'\n';
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const output=process.argv[2]||fileURLToPath(new URL('../ci-logs/d13-openapi.json',import.meta.url));
  const source=readFileSync(input,'utf8'),first=generate(source);
  assert.equal(first,generate(source),'OpenAPI generation is not deterministic');
  mkdirSync(dirname(output),{recursive:true});writeFileSync(output,first);
  const generated=JSON.parse(first);
  const manifest={sourceSha256:createHash('sha256').update(source).digest('hex'),
    generatedSha256:createHash('sha256').update(first).digest('hex'),
    runtimeSchemas:Object.fromEntries(Object.entries(generated.components.schemas).filter(([name])=>name.startsWith('D13Runtime'))),
    runtimeBodyOperations:bodyBindings.map(([method,path,key])=>({method,path,schema:'D13Runtime'+key})),
    notificationOperations:Object.values(notificationContracts).map(x=>x.path)};
  writeFileSync(dirname(output)+'/d13-openapi-manifest.json',JSON.stringify(manifest,null,2)+'\n');
  console.log('D13 generated OpenAPI 3.1: '+bodyBindings.length+' additional runtime body bindings and '+Object.keys(notificationContracts).length+' Notification operations');
}
