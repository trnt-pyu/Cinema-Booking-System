# D-05 – Ticket Issuance & Secure QR (Implementation Contract)

**Issue:** #37 · **Owner:** Role D · **Status:** Internal service + C-06 payment-result integration.

## Service boundary

- `issueTicketsForConfirmedBooking(trx, bookingId)` – called **inside the transaction that confirms payment and Booking**. It does not accept payment confirmation directly from public clients.
- `PATCH /internal/v1/bookings/:id/payment-result` – trusted Payment Service callback protected by `X-Internal-Api-Key` and raw-body HMAC. The callback trusts the signed Payment result, locks Booking and its seats, verifies the amount against Booking, confirms/sells them and invokes ticket issuance in one transaction. A failed payment cancels the Booking and releases its still-owned holds without issuing Tickets.
- `verifyTicketQrToken(database, qrCode)` – trusted internal verification primitive. D-07 must authenticate Staff, verify cinema scope, and atomically change `valid` to `used` in a transaction.
- `rotateTicketQrForAuthorizedBooking(trx, { ticketId, verifiedBookingId })` – rotate QR and manual hashes for an **already authorized** booking. D-06 must verify ownership/auth and apply rate limits before invoking it.

## Issuance sequence

1. Role C validates the payment result, ownership of the hold, booking expiry and amount.
2. In the same PostgreSQL transaction, Role C updates Booking to `confirmed` and marks reserved seats as sold.
3. Role C invokes `await issueTicketsForConfirmedBooking(trx, bookingId)`.
4. D-05 locks the Booking row (`SELECT FOR UPDATE`), rechecks `confirmed`, reads BookingSeats and checks the Showtime association.
5. D-05 finds existing Tickets and inserts **only missing** rows; each ticket carries `booking_seat_id`, `booking_id`, `qr_token_hash`, `manual_code_hash` and `valid` status.
6. Core commits. The callback allowlist does not return plaintext QR/manual credentials; delivery continues through the authorized D-06/D-07 flow after commit. Avoid sending email inside an open DB transaction and never log the credentials.
7. On retry the service returns existing ticket IDs with `qrCode: null` and `manualCode: null`; it cannot recover raw credentials stored only as hashes. An authorized, audited rotation/notification flow is required for redelivery.

## QR format and security

- Format: `ctk_v1_` + 32 cryptographically secure random bytes in unpadded Base64url (43 chars).
- Entropy: 256 bits. No PII, email, JWT, Booking ID or payment information embedded.
- Stored value: SHA-256 hex hash (64 chars) in the existing `tickets.qr_token_hash` column (UNIQUE).
- Raw `qrCode` is emitted only once on first issuance or authorized rotation. **Never log or persist raw QR code in app logs.**
- Manual credential: `ctm_v1_` followed by 32 lowercase hex characters (128 random bits); SHA-256 hash only in unique nullable `manual_code_hash`. Returned as `manualCode` on issuance or authorized rotation. No UUID fallback. Both hashes rotate in the same transaction.
- No new public issuance or rotation endpoint is introduced by D-05. Existing public Ticket Lookup/Check-in routes remain owned by D-06/D-07 and must not be reinterpreted as issuance routes.
- A token is invalid when its format/hash does not match or its Ticket is not `valid`.

## Idempotency, concurrency and rollback

- `UNIQUE(booking_seat_id)` prevents duplicate tickets at the database layer.
- Booking row lock serializes concurrent issuance for the **same booking**. Request #2 sees the rows from request #1 and does not duplicate them.
- The caller owns transaction commit/rollback. If the caller rolls back, Ticket inserts roll back with Booking confirmation.
- Repeated calls return the same Ticket IDs with no plaintext token. **Do not silently rotate QR during an ordinary payment callback retry.**
- Reissue only after a trusted ownership verification; prior credential becomes invalid when the hash is rotated.

## Error handling

Service throws `TicketServiceError` for invalid Booking ID, not-found Booking, non-confirmed Booking, empty BookingSeats, Showtime mismatch, Ticket/Booking mismatch, invalid Ticket ID, not-found Ticket or non-valid Ticket. Unexpected database errors propagate to the caller for transaction rollback and sanitized HTTP error mapping. Do not expose raw SQL errors to clients.

## PostgreSQL tests

The dedicated `cinema_test` database is required. Tests cover confirmed, pending, nonexistent Booking, idempotent retries, true concurrent requests, rollback, hash-only storage, invalid QR, authorized rotation and invalidation of the old QR token. Test fixtures are deleted on completion.

## Integration boundary

The callback is an internal Core API, not a public payment or ticket-issuance endpoint. It requires `INTERNAL_API_KEY`, HMAC raw-body verification, a current timestamp and a stable event ID. Payment persists its terminal state before calling it. Core verifies the Booking amount and seat state, but does not query the Payment-owned `payments` table; the signed callback is the trusted Payment result.

The callback response is allowlisted to `bookingId`, `status`, `ticketsIssued` and `confirmedBooking` for successful confirmation. It does not include `qrCode` or `manualCode`. Plaintext delivery credentials remain inside the trusted Ticket issuance/notification boundary.
