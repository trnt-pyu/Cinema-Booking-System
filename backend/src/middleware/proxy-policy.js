import { isIP } from 'node:net';
import { normalizePath } from '../utils/normalize-path.js';

export function loadProxyPolicy(env = process.env) {
  const mode = env.D09_PROXY_MODE || 'direct';
  const raw = env.D09_TRUSTED_PROXY_IPS || '';
  const enabled = env.D09_PUBLIC_AUTH_ENABLED || 'false';
  if (!['direct', 'trusted'].includes(mode) || !['true', 'false'].includes(enabled)) {
    throw new Error('Invalid D09 proxy/auth policy');
  }
  const addresses = raw ? raw.split(',').map((value) => value.trim()) : [];
  if (mode === 'direct' && addresses.length) {
    throw new Error('Direct mode cannot trust proxy addresses');
  }
  if (
    mode === 'trusted'
    && (
      !addresses.length
      || addresses.some((value) => !isIP(value) || value === '0.0.0.0' || value === '::')
    )
  ) {
    throw new Error('D09 requires exact trusted ingress IPs');
  }
  if (enabled === 'true' && mode !== 'trusted') {
    throw new Error('Public Auth requires verified trusted proxy mode');
  }
  return {
    trust: mode === 'trusted' ? addresses : false,
    publicAuth: env.NODE_ENV !== 'production' || enabled === 'true',
  };
}

export function publicAuthGate(policy) {
  return (req, res, next) => {
    if (
      policy.publicAuth
      || (req.method === 'POST' && normalizePath(req.path) === '/logout')
    ) {
      return next();
    }
    res.set('Cache-Control', 'no-store');
    return res.status(503).json({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Public authentication is not enabled.',
        details: null,
      },
    });
  };
}
