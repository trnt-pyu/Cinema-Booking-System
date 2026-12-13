import {describe,it,expect} from 'vitest';
import {assertAuthRuntimeBoundary} from '../src/config/d12-auth-runtime.js';
const env={D12_RUNTIME_ROLE:'d12_core_runtime',AUTH_JWT_SECRET:'j'.repeat(32),AUTH_PASSWORD_PEPPER:'p'.repeat(32),AUTH_VERIFICATION_PEPPER:'v'.repeat(32),AUTH_PASSWORD_HASH_READ:'dual',AUTH_PASSWORD_HASH_WRITE:'bcrypt'};
describe('D12 A16 runtime boundary',()=>{
  it('accepts a valid restricted dual reader and bcrypt writer',()=>expect(()=>assertAuthRuntimeBoundary('core-service',env)).not.toThrow());
  it.each([{AUTH_JWT_SECRET:'short'},{AUTH_PASSWORD_PEPPER:''},{AUTH_PASSWORD_HASH_READ:'legacy'},{AUTH_PASSWORD_HASH_WRITE:'bad'},{D11_INTERNAL_HMAC_SECRET:env.AUTH_PASSWORD_PEPPER},{BOOKING_ACCESS_TOKEN_SECRET:env.AUTH_PASSWORD_PEPPER},{INTERNAL_API_KEY:env.AUTH_PASSWORD_PEPPER}])('rejects invalid Core config %j',patch=>expect(()=>assertAuthRuntimeBoundary('core-service',{...env,...patch})).toThrow());
  it.each(['payment-service','notification-service'])('rejects Core pepper on %s',service=>expect(()=>assertAuthRuntimeBoundary(service,{...env,D12_RUNTIME_ROLE:'d12_payment_runtime'})).toThrow(/Core Auth configuration/));
  it('preserves Payment JWT configuration and Notification key separation',()=>{
    expect(()=>assertAuthRuntimeBoundary('payment-service',{D12_RUNTIME_ROLE:'d12_payment_runtime',AUTH_JWT_SECRET:env.AUTH_JWT_SECRET})).not.toThrow();
    expect(()=>assertAuthRuntimeBoundary('notification-service',{D11_RUNTIME_ROLE:'d12_notification_runtime'})).not.toThrow();
    expect(()=>assertAuthRuntimeBoundary('notification-service',{D11_RUNTIME_ROLE:'d12_notification_runtime',AUTH_JWT_SECRET:env.AUTH_JWT_SECRET})).toThrow();
  });
  it('leaves legacy development configuration unchanged',()=>expect(()=>assertAuthRuntimeBoundary('core-service',{})).not.toThrow());
});
