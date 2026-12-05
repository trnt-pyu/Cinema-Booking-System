# C-07 - Frontend Booking & Payment UI

This document is the repository handoff for issue #30 and the source material for the requested Google Docs tabs. Screenshots live in [`evidence/C-07`](./evidence/C-07/README.md).

## Tab 05 - Frontend Architecture & UI

### Booking UI architecture

The booking experience is implemented in:

- `frontend/src/features/booking/BookingFlowPage.jsx`
- `frontend/src/features/booking/booking.api.js`
- `frontend/src/features/payment/PaymentResultPage.jsx`

State is split by responsibility:

- TanStack Query owns server data: seat availability, products and customer booking history.
- `useReducer` owns the checkout state machine: `seats -> checkout -> payment -> result`.
- React Hook Form and Zod validate guest identity fields only when the active user is not a Customer.
- Guest checkout credentials and contact details are never stored in browser storage. Customer drafts and pending bookings may be restored from `sessionStorage` using only the account ID, booking metadata and idempotency keys.
- Authentication access tokens remain in React memory. Only the user ID needed to rotate the HttpOnly refresh cookie is stored for the browser session.

### Availability and selection

- Seat availability is fetched from `GET /api/v1/showtimes/:id/seats`.
- The shared seat map refreshes every 30 seconds while the tab is in the foreground and reconciles selected IDs with the latest server status.
- Held, sold, unpriced, incomplete and unavailable couple seats cannot be selected.
- Reciprocal couple seats are selected and removed together.
- Only `409 SEAT_ALREADY_HELD` returns the customer to the seat step and invalidates the availability query; other conflicts preserve the request state and display the server message.

### Responsive evidence

![Booking desktop at 1280](./evidence/C-07/booking-desktop.png)

![Booking tablet at 768](./evidence/C-07/booking-tablet.png)

![Booking mobile at 360](./evidence/C-07/booking-mobile.png)

## Tab 06 - Booking & Payment Flow

### End-to-end flow

1. Select a movie showtime. The public route accepts a Guest or an authenticated Customer.
2. Choose available seats. Couple seats must be selected as a pair.
3. Optionally choose popcorn/combo quantities.
4. Guest enters name, email and phone. Customer skips guest fields and uses the bearer token.
5. `POST /api/v1/bookings` atomically validates seat availability, calculates prices on the server and holds the seats for 10 minutes.
6. The response starts the visible countdown. Customer reloads can restore a booking using the signed-in account; Guest checkout tokens are memory-only, so Guest reloads cannot resume payment and the hold expires within 10 minutes.
7. `POST /api/v1/payments/process` sends a stable Idempotency-Key and the Guest checkout token or Customer bearer token.
8. The result page treats payment as successful only when the backend confirms:
   - booking `status = confirmed`;
   - `paymentStatus = succeeded`;
   - `ticketsIssued > 0`.
9. Failed payment cancels the booking and releases seats. Hold expiry also clears the draft and returns the user to selection.
10. Authenticated Customers can open `/bookings` to see their server-backed, ownership-scoped, paginated booking history.

### Checkout evidence

![Guest checkout and combo selection](./evidence/C-07/checkout-desktop.png)

![Backend-confirmed success result](./evidence/C-07/payment-success.png)

### Configuration

Guest checkout requires `BOOKING_ACCESS_TOKEN_SECRET` in the backend environment. Docker Compose has a local-development fallback, while real environments must provide a separate long random value. Never expose this secret to Vite or client code.

### Validation

Component coverage is in:

- `frontend/src/features/booking/booking.ui.test.jsx`
- `frontend/src/features/booking/SeatMap.test.jsx`
- `frontend/src/features/auth/auth.session.test.jsx`

Validated locally:

- 28 focused Vitest tests passed.
- `npm run lint` passed.
- `npm run build` passed.

The screenshots are generated with API-contract browser mocks. A PostgreSQL checkout acceptance run remains required when Docker/PostgreSQL is available before moving issue #30 to Done.

### Related implementation chain

- #26 - Showtime Seat Availability API.
- #27 - Atomic Seat Holding.
- #28 - Booking Creation and Combo Selection.
- #29 - Payment Simulator and Idempotent Confirmation.
- #105 - C-07 implementation pull request.
