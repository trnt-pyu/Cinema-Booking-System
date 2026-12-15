import {afterEach,describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {load,dump} from 'js-yaml';
import request from 'supertest';
import {TEST_JWT_SECRET} from './helpers/auth-token.js';
import {paymentHistoryResponse} from '../src/modules/payment/payment-history-contract.js';
import {createApp} from '../src/app.js';
import {toAdminProductDto} from '../src/modules/product/product.service.js';
import {createMovieSchema,updateMovieSchema} from '../src/modules/movie/movie.schema.js';
import {assertResponseShape,checkSpec} from '../scripts/d13-openapi-check.mjs';

const source=readFileSync(new URL('../../docs/openapi.yaml',import.meta.url),'utf8');
const spec=load(source);
const origin='http://localhost:5173';
const userId='11111111-1111-4111-8111-111111111111';
const email='qa@example.test';
const password='FixturePassword1';
const credentials={accessToken:'synthetic-access',refreshToken:'synthetic-refresh',userId,expiresIn:900};
const scenarios=[
  ['register','register',{email,password},{accepted:true},202,'UNAVAILABLE',503,'AUTH_UNAVAILABLE'],
  ['verify-email','verifyEmail',{email,password,code:'123456'},{email,emailVerified:true},200,'INVALID_CODE',400,'INVALID_CODE'],
  ['login','login',{email,password},credentials,200,'UNAUTHORIZED',401,'UNAUTHORIZED'],
  ['forgot-password','requestPasswordReset',{email},{accepted:true},202,'UNAVAILABLE',503,'AUTH_UNAVAILABLE'],
  ['reset-password','resetPassword',{token:'a'.repeat(43),password},{passwordReset:true},200,'INVALID_RESET_TOKEN',400,'INVALID_RESET_TOKEN'],
  ['refresh','refresh',null,credentials,200,'UNAUTHORIZED',401,'UNAUTHORIZED'],
  ['logout','logout',null,{loggedOut:true},200,'SESSION_MISMATCH',401,'UNAUTHORIZED'],
];

function appWith(operation,result) {
  vi.stubEnv('NODE_ENV','test');
  vi.stubEnv('FRONTEND_ORIGIN',origin);
  const app=createApp();
  const invoke=vi.fn(async()=>result);
  app.locals.authService={[operation]:invoke};
  return {app,invoke};
}
function call(app,route,input){
  const req=request(app).post('/api/v1/auth/'+route).set('Origin',origin);
  return input===null?req.set('X-Session-User',userId).set('Cookie','cinema_refresh=synthetic-refresh'):req.send(input);
}
afterEach(()=>vi.unstubAllEnvs());

describe('D13 actual Auth HTTP response contracts (synthetic service results)',()=>{
  it.each(scenarios)('%s successful DTO matches documented status and shape',async(route,operation,input,result,status)=>{
    const {app,invoke}=appWith(operation,result);
    const response=await call(app,route,input);
    expect(response.status).toBe(status);
    expect(invoke).toHaveBeenCalledOnce();
    assertResponseShape(spec,'/api/v1/auth/'+route,'post',response.status,response.body);
    expect(response.headers['cache-control']).toBe('no-store');
    if(route==='login'||route==='refresh'){
      expect(Object.keys(response.body.data).sort()).toEqual(['accessToken','expiresIn','userId']);
      expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
      expect(response.headers['set-cookie'][0]).toContain('SameSite=Strict');
    }
  });
  it.each(scenarios)('%s service error matches documented status and error DTO',async(route,operation,input,_result,_status,error,errorStatus,code)=>{
    const {app,invoke}=appWith(operation,{error});
    const response=await call(app,route,input);
    expect(response.status).toBe(errorStatus);
    expect(invoke).toHaveBeenCalledOnce();
    assertResponseShape(spec,'/api/v1/auth/'+route,'post',response.status,response.body);
    expect(response.body.error.code).toBe(code);
    expect(response.body.error.details).toBeNull();
    expect(response.headers['cache-control']).toBe('no-store');
  });
  it('rejects leaked or undocumented response fields and type drift',()=>{
    const path='/api/v1/auth/login';
    const data={accessToken:'synthetic-access',expiresIn:900,userId};
    expect(()=>assertResponseShape(spec,path,'post',200,{data:{...data,refreshToken:'synthetic-leak'}})).toThrow(/Undocumented DTO/);
    expect(()=>assertResponseShape(spec,path,'post',200,{data:{...data,expiresIn:'900'}})).toThrow(/DTO type drift/);
    expect(()=>assertResponseShape(spec,path,'post',200,{data:{accessToken:'synthetic-access',expiresIn:900}})).toThrow(/Missing required DTO/);
    expect(()=>assertResponseShape(spec,path,'post',201,{data})).toThrow(/Undocumented HTTP status/);
  });
});

describe('D13 Notification signed contract mutations',()=>{
  const path='/internal/v1/notifications/send-verification';
  function mutated(change){const value=load(source);change(value);return dump(value)}
  it('rejects a removed request correlation proof header',()=>{
    expect(()=>checkSpec(mutated(s=>{s.paths[path].post.parameters.pop()}))).toThrow(/signed header drift/);
  });
  it('rejects a missing replay conflict response',()=>{
    expect(()=>checkSpec(mutated(s=>{delete s.paths[path].post.responses['409']}))).toThrow(/Missing Notification response/);
  });
  it('rejects a response that drops the no-store guarantee',()=>{
    expect(()=>checkSpec(mutated(s=>{delete s.components.responses.NotificationAcceptedResponse.headers['Cache-Control']}))).toThrow(/no-store drift/);
  });
  it('rejects a success schema that documents an error instead',()=>{
    expect(()=>checkSpec(mutated(s=>{s.components.responses.NotificationAcceptedResponse.content['application/json'].schema.$ref='#/components/schemas/ErrorResponse'}))).toThrow(/response DTO drift/);
  });
  it('rejects a weakened retry header and public server substitution',()=>{
    expect(()=>checkSpec(mutated(s=>{s.components.responses.NotificationRateLimited.headers['Retry-After'].schema.minimum=0}))).toThrow(/retry header drift/);
    expect(()=>checkSpec(mutated(s=>{s.paths[path].post.servers=[{url:'https://public.example.test'}]}))).toThrow(/internal server drift/);
  });
});

describe('D13 final Payment history and response inventory adapters',()=>{
  it('matches null payment and null confirmation status to the actual Zod wire DTO',()=>{
    const data=[{bookingId:userId,payment:null},{bookingId:'22222222-2222-4222-8222-222222222222',payment:{status:'pending',confirmationStatus:null}}];
    const body=paymentHistoryResponse.parse({data});
    assertResponseShape(spec,'/internal/v1/payments/booking-history','post',200,body);
    expect(()=>assertResponseShape(spec,'/internal/v1/payments/booking-history','post',200,{data:[{bookingId:userId,payment:{status:'unknown',confirmationStatus:null}}]})).toThrow(/enum drift/);
    expect(()=>assertResponseShape(spec,'/internal/v1/payments/booking-history','post',200,{data:[{bookingId:userId,payment:{status:'pending',confirmationStatus:null,secret:'synthetic'}}]})).toThrow(/Undocumented DTO/);
  });
  it('rejects a documented response without its JSON schema',()=>{
    const copy=load(source);
    delete copy.paths['/api/v1/auth/login'].post.responses['200'].content;
    expect(()=>checkSpec(dump(copy))).toThrow(/lacks a JSON response schema/);
  });
});

describe('D13 composed Booking response allowlist',()=>{
  it('accepts both allOf constituents and rejects unknown, missing and mistyped fields',()=>{
    const path='/api/v1/bookings';
    const data={bookingId:userId,referenceCode:'BK-SYNTHETIC',status:'pending',
      totalAmountVnd:90000,holdExpiresAt:'2030-01-01T00:00:00.000Z',
      holdRemainingSeconds:600,seatCount:1,guestCheckoutToken:null};
    expect(()=>assertResponseShape(spec,path,'post',201,{data})).not.toThrow();
    expect(()=>assertResponseShape(spec,path,'post',201,{data:{...data,guestCheckoutToken:'synthetic'}})).not.toThrow();
    expect(()=>assertResponseShape(spec,path,'post',201,{data:{...data,secret:'synthetic'}})).toThrow(/Undocumented DTO/);
    const missing={...data};
    delete missing.guestCheckoutToken;
    expect(()=>assertResponseShape(spec,path,'post',201,{data:missing})).toThrow(/Missing required DTO/);
    expect(()=>assertResponseShape(spec,path,'post',201,{data:{...data,totalAmountVnd:'90000'}})).toThrow(/DTO type drift/);
    expect(()=>assertResponseShape(spec,path,'post',201,{data:{...data,guestCheckoutToken:42}})).toThrow(/DTO type drift/);
  });
});


describe('D13 Role B review: actual middleware and catalog DTOs',()=>{
  const productPath='/api/v1/admin/products';
  const productId=userId;
  const adminOperations=[['get',productPath,productPath],['post',productPath,productPath],['patch',productPath+'/{id}',productPath+'/'+productId],['delete',productPath+'/{id}',productPath+'/'+productId]];
  it.each(adminOperations)('%s admin product returns documented 429 before auth',async(method,path,url)=>{
    const app=createApp({securityOptions:{api:{limit:1,windowMs:60000}}});
    app.locals.jwtSecret=TEST_JWT_SECRET;
    expect((await request(app).get(productPath)).status).toBe(401);
    const response=await request(app)[method](url);
    expect(response.status).toBe(429);
    assertResponseShape(spec,path,method,429,response.body);
    expect(response.body.error.code).toBe('RATE_LIMITED');
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(response.headers['cache-control']).toBe('no-store');
  });
  it.each(adminOperations.filter(([method])=>['post','patch'].includes(method)))('%s admin product documents actual parser 415 and 413',async(method,path,url)=>{
    const app=createApp();
    const unsupported=await request(app)[method](url).set('Content-Type','application/json; charset=iso-8859-1').send('{}');
    expect(unsupported.status).toBe(415);
    assertResponseShape(spec,path,method,415,unsupported.body);
    expect(unsupported.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    const oversized=await request(app)[method](url).send({description:'x'.repeat(103000)});
    expect(oversized.status).toBe(413);
    assertResponseShape(spec,path,method,413,oversized.body);
    expect(oversized.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
  it('rejects missing Role B middleware documentation',()=>{
    for(const [method,path] of adminOperations){
      const copy=load(source);
      delete copy.paths[path][method].responses['429'];
      expect(()=>checkSpec(dump(copy))).toThrow(/Role B middleware response drift/);
    }
    const copy=load(source);
    delete copy.paths[productPath].post.responses['415'];
    expect(()=>checkSpec(dump(copy))).toThrow(/Role B middleware response drift/);
  });
  it('documents nullable movie inputs, enum constraints and create defaults matching runtime',()=>{
    const nullable={posterUrl:null,description:null,genre:null,director:null,cast:null,releaseDate:null,trailerUrl:null};
    const parsed=createMovieSchema.parse({title:'Synthetic movie',durationMinutes:90,...nullable});
    expect(updateMovieSchema.parse(nullable)).toEqual(nullable);
    for(const name of ['MovieInput','MovieUpdateInput']){
      const props=spec.components.schemas[name].properties;
      for(const field of Object.keys(nullable))expect(props[field].type).toEqual(['string','null']);
      for(const field of ['rating','format','status']){
        expect(props[field].enum).toContain(parsed[field]);
        expect(updateMovieSchema.safeParse({[field]:'INVALID'}).success).toBe(false);
        expect(props[field].enum).not.toContain('INVALID');
      }
    }
    for(const field of ['rating','format','status','language'])expect(spec.components.schemas.MovieInput.properties[field].default).toBe(parsed[field]);
  });
  it('matches nullable ProductAdmin timestamps emitted by the actual mapper',()=>{
    const data=toAdminProductDto({id:productId,name:'Synthetic combo',price_vnd:50000,created_at:null,updated_at:'invalid'});
    expect(data.createdAt).toBeNull();
    expect(data.updatedAt).toBeNull();
    assertResponseShape(spec,productPath,'post',201,{data});
    expect(()=>assertResponseShape(spec,productPath,'post',201,{data:{...data,createdAt:42}})).toThrow(/DTO type drift/);
  });
});
