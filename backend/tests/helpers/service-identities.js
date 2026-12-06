import { generateKeyPairSync } from 'node:crypto';
import { createServiceIdentity } from '../../src/security/service-token.js';

export function testServiceIdentities() {
  const core = generateKeyPairSync('ed25519');
  const payment = generateKeyPairSync('ed25519');
  return {
    core: createServiceIdentity({ service: 'core-service', privateKey: core.privateKey, peerPublicKey: payment.publicKey }),
    payment: createServiceIdentity({ service: 'payment-service', privateKey: payment.privateKey, peerPublicKey: core.publicKey }),
  };
}
