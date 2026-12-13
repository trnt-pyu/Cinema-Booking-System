import {assertPasswordConfigForProduction,assertUserJwtSecretForProduction,assertVerificationPepperForProduction} from './auth.js';

// A16's pepper belongs exclusively to Core. Restricted QA enforces the same
// password configuration checks as production without enabling public Auth.
export function assertAuthRuntimeBoundary(service,env=process.env){
  const restricted=env.D12_RUNTIME_ROLE!==undefined||env.D11_RUNTIME_ROLE!==undefined;
  if(!restricted&&env.NODE_ENV!=='production')return;
  if(!['core-service','payment-service','notification-service'].includes(service))throw new Error('Unknown Auth runtime service');
  const passwordKeys=['AUTH_PASSWORD_PEPPER','AUTH_PASSWORD_HASH_READ','AUTH_PASSWORD_HASH_WRITE','AUTH_VERIFICATION_PEPPER'];
  if(service!=='core-service'){
    if(passwordKeys.some(k=>env[k]!==undefined&&env[k]!==''))throw new Error('Core Auth configuration must not reach downstream services');
    if(service==='notification-service'&&env.AUTH_JWT_SECRET)throw new Error('Notification must not receive user JWT signing configuration');
    if(service==='payment-service')assertUserJwtSecretForProduction({...env,NODE_ENV:'production'});
    return;
  }
  const strict={...env,NODE_ENV:'production'};
  assertUserJwtSecretForProduction(strict);
  assertPasswordConfigForProduction(strict);
  assertVerificationPepperForProduction(strict);
  const pepper=env.AUTH_PASSWORD_PEPPER;
  if(pepper&&['INTERNAL_API_KEY','INTERNAL_HMAC_SECRET','BOOKING_ACCESS_TOKEN_SECRET','D11_INTERNAL_API_KEY','D11_INTERNAL_HMAC_SECRET','D11_RECEIPT_SECRET','D11_PREVIOUS_RECEIPT_SECRET','D12_CORE_PRIVATE_KEY','D12_PAYMENT_PRIVATE_KEY'].some(k=>env[k]===pepper)){
    throw new Error('Core password pepper must be independent of service credentials');
  }
}
