# D-06 — Guest Ticket Lookup, Ticket UI and Email Confirmation

**Owner:** Role D. **Issue:** #38. **Status:** Implemented on branch; pending local/CI/sandbox verification and A/C review.

## Source of truth

- D-05 uses opaque `ctk_v1_` + 32 cryptographically random bytes, stores SHA-256 in `tickets.qr_token_hash`. The raw code cannot be reconstructed from a hash.
- `bookings`, `booking_seats`, `tickets`, `ticket_checkins` are from Foundation. D-06 adds a new migration rather than editing Foundation.
- Role C's confirmed-booking/Payment implementation is not merged at the time of this design. Existing Booking API remains stubbed.

## Safe lookup sequence

1. POST `/api/v1/tickets/lookup/request` with `{referenceCode,email}`.
2. Server validates input and checks persistent rate limits for IP/email; looks up only **confirmed** bookings matching email (guest email or account email), with at least one ticket.
3. If found, generate a 6-digit code using `crypto.randomInt`, store only `HMAC-SHA256(lookupId:code)` with 10-minute expiry and 5 attempts; send code via SMTP. All valid requests receive the same generic 202 response regardless of booking existence.
4. POST `/api/v1/tickets/lookup/verify` with `{lookupId,code}`. Server atomically consumes challenge after matching OTP. Failures do not reveal booking metadata.
5. In a transaction, for each `valid` ticket call D-05 `rotateTicketQrForAuthorizedBooking` and return a fresh QR credential with ticket metadata. `used`/`cancelled` tickets have **no** usable QR.
6. Frontend shows QR from server-generated PNG data URI only after verification. It is stored only in volatile React Context state, never in browser URL or localStorage. Browser refresh requires re-verification.
7. After database commit, send ticket confirmation email through Nodemailer (QR PNG attachments via CID). Email failure is recorded without changing Booking/Payment status. Frontend gets `emailSent: false` and can retain its verified QR until the session ends.

## Security and limitations

- Legacy GET `/api/v1/tickets/lookup` is disabled with 410 to prevent exposure using query-string credentials. This is an intentional API contract change requiring Role A/C review.
- OTP challenge IDs are UUIDv4. Lookup rate limiting uses atomic PostgreSQL UPSERT, hashed keys, 15-minute windows. Verification also limits attempts per challenge and IP. Expired rows require scheduled cleanup before sustained production traffic.
- All valid ticket QR tokens are rotated on successful verification; previous QR tokens immediately become invalid. This limits token sharing and means emailed QR can also become invalid after a subsequent lookup.
- No raw QR is logged or saved in database; once returned and emailed, the server cannot reconstruct it.
- QR PNG is delivered to the verified browser and SMTP mailbox; whoever possesses it can present it at gate, subject to ticket state/check-in authorization D-07.
- SMTP sandbox is a test environment. Production must use protected credentials, trusted notification service, secure email deliverability, and audit policies.
- Reference codes must be unpredictable. Role C owns generation and uniqueness; this is a required integration review.
- Guest cancellation must submit the D-06 `{lookupId,code}` directly to `POST /api/v1/bookings/:id/cancel`, not to `/tickets/lookup/verify` first. The cancellation transaction verifies the challenge's booking/email binding, expiry and attempt limit, and consumes the challenge atomically while cancelling/refunding.
- Frontend response is `Cache-Control: no-store`; HTTPS and strict deployment configuration remain required.
- D-06 cannot demonstrate Payment → Booking → Ticket → Email E2E until C-06 is implemented.

## Test plan

| ID | Test | Expected |
|---|---|---|
| D06-01 | Unknown booking/email | Generic 202; no booking metadata |
| D06-02 | Valid confirmed booking | OTP sent to matching email |
| D06-03 | Invalid OTP | 400; retry bounded |
| D06-04 | Correct OTP | Returns verified details and new QR |
| D06-05 | Reusing OTP | 400 |
| D06-06 | Old QR after new lookup | Invalid |
| D06-07 | Used/cancelled ticket | No usable QR |
| D06-08 | SMTP failure | Payment/Booking unaffected; `emailSent: false` |
| D06-09 | Mailpit sandbox | OTP and QR confirmation emails received |
| D06-10 | Frontend responsive | Desktop/mobile, Loading/Error/Empty |
| D06-11 | Rate limiting | HTTP 429 after threshold |
| D06-12 | C-06 E2E | BLOCKED until Role C merged |

## Deployment

Dev-only Mailpit overlay `docker-compose.d06.mailpit.yml`; needs `TICKET_LOOKUP_SECRET` set in root `.env` (minimum 32 bytes, randomly generated). Mailpit web UI at http://localhost:8025 by default.

Run `npm install --save nodemailer qrcode` inside `backend` to update `package.json` and `package-lock.json`; do not edit dependencies by hand. No additional frontend dependency required.
