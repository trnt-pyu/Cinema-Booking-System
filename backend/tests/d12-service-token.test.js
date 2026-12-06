import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createPaymentApp } from '../src/payment-app.js';
import { testServiceIdentities } from './helpers/service-identities.js';
import { SERVICE_SCOPES as S, SERVICE_TOKEN_HEADER } from '../src/security/service-token.js';
import { signInternalRequest } from '../src/modules/payment/internal-signing.js';
const apiKey = 'd12-test-api-key-at-least-32-bytes';
const secret = 'd12-test-hmac-secret-at-least-32-bytes';
const bookingId = '44444444-4444-4444-8444-444444444444';
const eventId = '55555555-5555-4555-8555-555555555555';
const keys = testServiceIdentities();
function core() {
  const app = createApp();
  app.locals.internalApiKey = apiKey;
  app.locals.internalHmacSecret = secret;
  app.locals.serviceIdentity = keys.core;
  return app;
}
function signed(app, scope, token, signatureOverride) {
  const method = scope === S.paymentAccess ? 'POST' : 'PATCH';
  const path = `/internal/v1/bookings/${bookingId}/${scope === S.paymentAccess ? 'payment-access' : 'payment-result'}`;
  const timestamp = String(Math.floor(Date.now()/1000));
  const body = '{}';
  const call = request(app)[method.toLowerCase()](path).set('Content-Type','application/json').set('X-Internal-Api-Key',apiKey)
    .set('X-Internal-Source','payment-service').set('X-Internal-Event-Id',eventId).set('X-Internal-Timestamp',timestamp)
    .set('X-Internal-Signature', signatureOverride ?? signInternalRequest({body,method,path,eventId,timestamp},secret));
  if (token) call.set(SERVICE_TOKEN_HEADER,token);
  return call.send(body);
}
describe('D-12 actual internal routes',()=>{
  for (const scope of [S.paymentAccess,S.paymentResult]) {
    it(`requires service token for ${scope}`,async()=>expect((await signed(core(),scope)).body.error.code).toBe('INVALID_SERVICE_TOKEN'));
    it(`fails closed without receiver identity for ${scope}`, async () => {
      const app = core();
      delete app.locals.serviceIdentity;
      const response = await signed(app, scope, keys.payment.issue(scope));
      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe('INTERNAL_AUTH_UNAVAILABLE');
      expect(response.headers['cache-control']).toBe('no-store');
    });
    it(`preserves body validation for ${scope}`,async()=>expect((await signed(core(),scope,keys.payment.issue(scope))).body.error.code).toBe('VALIDATION_ERROR'));
    it(`preserves HMAC for ${scope}`,async()=>expect((await signed(core(),scope,keys.payment.issue(scope),'0'.repeat(64))).body.error.code).toBe('INVALID_SIGNATURE'));
  }
  it('rejects payment-access token at payment-result',async()=>expect((await signed(core(),S.paymentResult,keys.payment.issue(S.paymentAccess))).status).toBe(401));
  it('rejects refund without token; preserves validation for authenticated Core',async()=>{
    const app=createPaymentApp({internalApiKey:apiKey});app.locals.serviceIdentity=keys.payment;
    const call=()=>request(app).post('/internal/v1/payments/refund').set('X-Internal-Api-Key',apiKey);
    expect((await call().send({})).body.error.code).toBe('INVALID_SERVICE_TOKEN');
    expect((await call().set(SERVICE_TOKEN_HEADER,keys.core.issue(S.refund)).send({})).body.error.code).toBe('VALIDATION_ERROR');
    expect((await call().set(SERVICE_TOKEN_HEADER,keys.payment.issue(S.paymentResult)).send({})).status).toBe(401);
  });
  it('fails closed for refund without receiver identity', async () => {
    const app = createPaymentApp({ internalApiKey: apiKey });
    delete app.locals.serviceIdentity;
    const response = await request(app).post('/internal/v1/payments/refund')
      .set('X-Internal-Api-Key', apiKey).set(SERVICE_TOKEN_HEADER, keys.core.issue(S.refund)).send({});
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('INTERNAL_AUTH_UNAVAILABLE');
    expect(response.headers['cache-control']).toBe('no-store');
  });
  it('refuses valid service token without API key',async()=>{
    const app=core();const response=await request(app).patch(`/internal/v1/bookings/${bookingId}/payment-result`).set(SERVICE_TOKEN_HEADER,keys.payment.issue(S.paymentResult)).send({});expect(response.status).toBe(401);
  });
});
