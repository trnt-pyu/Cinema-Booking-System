import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createRateLimiter } from '../../middleware/api-hardening.js';
import { BoundedRateStore, RateStoreCapacityError } from '../../middleware/bounded-rate-store.js';
import { checkinAuth, checkinHandler, attendeesHandler, checkinShowtimesHandler } from './ticket.checkin.controller.js';
import { requestTicketLookup, verifyTicketLookup } from './ticket.lookup.controller.js';

// #158 (Role D design): the global Core limiter is a per-IP edge guard (600/min). Check-in also gets a per-ACCOUNT quota
// keyed on the authenticated userId, after checkinAuth (so 401/403 never spend it) and before the handler (a blocked scan
// never touches ticket state). It is not combined with the IP: changing IP must not reset an account's quota, and Staff of
// one cinema do not share it. 120/min is a proposed default pending Role C's burst/shared-NAT QA. Per process and bounded;
// a shared store belongs to D12/D13.
export function createTicketRouter({ checkin = {}, ingress = {}, lookup = {} } = {}) {
  const ticketRouter = Router();
  // Protect independently mounted routes before authentication/DB work. Core's
  // bounded per-IP edge guard still runs first; retain the account quota and 503 capacity handling.
  const protectedIngress = rateLimit({
    limit: ingress.limit ?? 600, windowMs: ingress.windowMs ?? 60_000,
    store: new BoundedRateStore(ingress),
    standardHeaders: false, legacyHeaders: false,
    handler: (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.set('Retry-After', String(Math.max(1, Math.ceil((req.rateLimit.resetTime.getTime() - (ingress.now ?? Date.now)()) / 1000))));
      return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.', details: null } });
    },
  });
  const checkinAccountLimit = createRateLimiter({ limit: 120, windowMs: 60_000, ...checkin, key: (req) => `user:${req.user.userId}` });

  // D-06: the global edge excludes lookup; bound unauthenticated traffic before the DB.
  // The durable per-IP, recipient and OTP quotas in the service remain authoritative.
  // One recognized express-rate-limit middleware, one bounded store across both POST routes.
  // Keep the durable service quotas separate; never evict an active IP to admit another.
  const lookupIngress = rateLimit({
    limit: lookup.limit ?? 600, windowMs: lookup.windowMs ?? 60_000,
    store: new BoundedRateStore(lookup),
    standardHeaders: false, legacyHeaders: false,
    handler: (req, res) => {
      res.set('Retry-After', String(Math.max(1, Math.ceil((req.rateLimit.resetTime.getTime() - (lookup.now ?? Date.now)()) / 1000))));
      return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu, vui lòng thử lại sau.', details: null } });
    },
  });
  const lookupHeaders = (_req, res, next) => {
    res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer');
    next();
  };
  ticketRouter.post('/tickets/lookup/request', lookupHeaders, lookupIngress, requestTicketLookup);
  ticketRouter.post('/tickets/lookup/verify', lookupHeaders, lookupIngress, verifyTicketLookup);
  ticketRouter.get('/tickets/lookup', (_req, res) => res.set('Cache-Control', 'no-store').status(410).json({
    error: { code: 'LOOKUP_VERIFICATION_REQUIRED', message: 'Sử dụng luồng xác minh email để tra cứu vé.', details: null },
  }));

  // D-07: authenticated, live cinema-scoped check-in and audience listing.
  ticketRouter.post('/tickets/check-in', protectedIngress, ...checkinAuth, checkinAccountLimit, checkinHandler);
  ticketRouter.get('/showtimes/:id/attendees', protectedIngress, ...checkinAuth, attendeesHandler);
  ticketRouter.get('/check-in/showtimes', protectedIngress, ...checkinAuth, checkinShowtimesHandler);
  ticketRouter.use((error, _req, res, next) => {
    if (!(error instanceof RateStoreCapacityError)) return next(error);
    res.set('Retry-After', '1').set('Cache-Control', 'no-store');
    return res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ tạm thời quá tải.', details: null } });
  });
  return ticketRouter;
}
