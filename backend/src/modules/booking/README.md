# booking module

Seat availability, holds, order creation, booking history, cancellation and signed Payment callbacks.

**Endpoints:** GET `/showtimes/:id/seats`, `/bookings/me`, `/bookings/:referenceCode`, `/admin/bookings`, `/products`; POST `/bookings`, `/bookings/:id/cancel`, internal `/bookings/:id/payment-access`; DELETE `/bookings/:id/hold`; signed PATCH `/bookings/:id/payment-result`. Paths are relative to `/api/v1` for public JSON routes and `/internal/v1` for internal routes unless a full prefix is shown. SSR is served without the API prefix. Consult the [OpenAPI contract](../../../../docs/openapi.yaml) for complete parameters/statuses/authentication.

**Data boundary:** Core booking/seat/item and cancellation state: `bookings`, `showtime_seats`, `booking_seats`, `booking_items`; Payment-owned records through reviewed internal contracts in restricted mode. Never widen runtime grants.

**Verification:** From `backend/`, use `npm test` for the relevant unit/HTTP suite; run the documented isolated PostgreSQL/Compose integration commands in [testing.md](../../../../docs/testing.md) for the referenced checks. `booking.*.test.js`, `payment.confirmation.test.js`; PG `booking.*-check.mjs`, `seat-map.api-check.mjs`, `payment.confirmation-check.mjs`. Validate ownership, atomic holds and recovery.

This describes the independent D13 baseline. Final integrated runtime/route/ownership evidence is recorded after #161 merges; no deployment or additional privilege is authorized by this README.
