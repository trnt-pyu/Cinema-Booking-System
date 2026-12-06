import { SERVICE_TOKEN_HEADER } from './service-token.js';

export function requireServiceToken(scope) {
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const identity = req.app.locals.serviceIdentity;
    if (!identity) return res.status(503).json({ error: { code: 'INTERNAL_AUTH_UNAVAILABLE', message: 'Internal authentication is unavailable.', details: null } });
    try {
      req.verifiedServiceIdentity = identity.verify(req.get(SERVICE_TOKEN_HEADER), scope);
    } catch {
      return res.status(401).json({ error: { code: 'INVALID_SERVICE_TOKEN', message: 'Internal authentication failed.', details: null } });
    }
    return next();
  };
}
