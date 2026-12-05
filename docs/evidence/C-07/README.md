# C-07 - Booking & Payment UI evidence

## Screenshots

- `booking-desktop.png`: booking seat map at 1280px.
- `booking-tablet.png`: booking seat map at 768px.
- `booking-mobile.png`: booking seat map at 360px.
- `checkout-desktop.png`: combo and guest/customer checkout at 1280px.
- `payment-success.png`: success state rendered only from a confirmed backend response.

The screenshots use the documented API response contracts as browser-level mocks. They are UI evidence, not a substitute for the real PostgreSQL checkout acceptance run.

## Acceptance checks

- Guest checkout does not require login.
- Customer checkout uses the authenticated bearer token.
- Seat availability is reconciled with the server every 15 seconds and on a `409`.
- Reload restores an unexpired pending booking from session storage; expired holds are discarded.
- Payment success requires `booking.status = confirmed`, `paymentStatus = succeeded`, and at least one issued ticket.
- Responsive evidence covers 360px, 768px and 1280px.
