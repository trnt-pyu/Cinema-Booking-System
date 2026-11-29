# D-06 — Guest Ticket Lookup, Ticket UI and Email Confirmation

**Owner:** Role D. **Issue:** #38. **Status:** Post-merge review hotfix; independent D-06 QA and Role A acceptance pending.

## Source of truth

- D-05 uses opaque `ctk_v1_` + 32 cryptographically random bytes, stores SHA-256 in `tickets.qr_token_hash`. The raw code cannot be reconstructed from a hash.
- `bookings`, `booking_seats`, `tickets`, `ticket_checkins` are from Foundation. D-06 adds a new migration rather than editing Foundation.
- Role C's confirmed-booking/Payment implementation is not merged at the time of this design. Existing Booking API remains stubbed.

## Safe lookup sequence

1. POST `/api/v1/tickets/lookup/request` with `{referenceCode,email}`.
2. Server validates input and applies the persistent IP limit before querying. Only **confirmed** bookings matching email (guest email or account email), with at least one ticket, may consume the matched email and booking quotas.
3. If found, generate a 6-digit code using `crypto.randomInt`, store only `HMAC-SHA256(lookupId:code)` with 10-minute expiry and 5 attempts; send code via SMTP. Within the IP limit, matched, unmatched and recipient/booking-throttled requests receive the same generic 202 response; no OTP is sent for unmatched or throttled requests.
4. POST `/api/v1/tickets/lookup/verify` with `{lookupId,code}`. Server atomically consumes challenge after matching OTP. Failures do not reveal booking metadata.
5. In a transaction, for each `valid` ticket call D-05 `rotateTicketQrForAuthorizedBooking` and return fresh QR and manual credentials with ticket metadata. `used`/`cancelled` tickets have **no** usable credentials.
6. Frontend shows QR from server-generated PNG data URI and the manual code only after verification. Both are stored only in volatile React Context state, never in browser URL or localStorage. Browser refresh requires re-verification.
7. After database commit, send ticket confirmation email through Nodemailer (QR PNG attachments via CID plus manual code). Email failure is recorded without changing Booking/Payment status. Verify OTP requires the secret, but does not require the SMTP transport to be available. Frontend gets `emailSent: false` if delivery fails and can retain its verified QR until the session ends.

## Security and limitations

- Legacy GET `/api/v1/tickets/lookup` is disabled with 410 to prevent exposure using query-string credentials. This is an intentional API contract change requiring Role A/C review.
- OTP challenge IDs are UUIDv4. OTP hashes use HMAC-SHA256 and constant-time comparison. Lookup rate limiting uses atomic PostgreSQL UPSERT, HMAC-hashed keys and 15-minute windows. Request limits are 30 per IP, 6 per matched email and 8 per matched booking. Only requests matching a confirmed booking, its email and an existing ticket can consume the email or booking bucket. IP overflow returns 429; matched email/booking overflow returns generic 202 with no challenge or OTP delivery. Verification allows at most 5 attempts per challenge, 25 attempts per IP and 7 attempts per challenge per 15 minutes.
- One-shot retention cleanup script: run `node scripts/d06-cleanup.mjs` from `backend/` with explicit `DATABASE_URL`. It deletes challenges that expired more than 24 hours ago and rate-limit rows with windows older than 24 hours. Schedule separately in deployment; this PR does not install a cron job.
- Both credentials for valid tickets rotate on successful verification; previous QR and manual codes immediately become invalid. This limits token sharing and means emailed QR can also become invalid after a subsequent lookup.
- No raw QR or manual code is logged or saved in database; once returned and emailed, the server cannot reconstruct it.
- QR PNG is delivered to the verified browser and SMTP mailbox; whoever possesses it can present it at gate, subject to ticket state/check-in authorization D-07.
- SMTP sandbox is a test environment. Production must use protected credentials, trusted notification service, secure email deliverability, and audit policies.
- Reference codes must be unpredictable. Role C owns generation and uniqueness; this is a required integration review.
- All Ticket Lookup success/error responses use `Cache-Control: no-store`. Verify responses also include `Referrer-Policy: no-referrer`.
- Raw QR bearer tokens are used only internally for QR PNG generation and confirmation email attachments. API JSON includes `qrDataUrl` and the independently generated `manualCode` for valid tickets (not a redundant `qrCode` property). Both are bearer credentials and must be protected. Both hashes rotate atomically on verified lookup; non-valid tickets receive null credentials. Legacy tickets acquire a manual code on the next verified lookup.
- The root React entry mounts `AppProviders` with `TicketSessionProvider`, sharing in-memory verification data across the two ticket routes. No browser storage is used. HTTPS and strict deployment configuration remain required.
- Guest cancellation is valid only for a booking with `user_id IS NULL`; a Guest OTP never replaces JWT ownership for Customer bookings. Submit `{lookupId,code}` directly to `POST /api/v1/bookings/:id/cancel`, not `/tickets/lookup/verify`. The challenge must bind to the guest booking/email and use the D-06 HMAC, constant-time comparison, 5-attempt and IP/challenge rate limits.
- Failed OTP attempts for cancellation are committed independently before the cancellation transaction returns an error, so a later booking/refund failure cannot roll back the attempt count. Consume a valid challenge atomically when the durable cancellation intent is recorded.
- D-07 check-in and cancellation share lock order Booking then Ticket rows (ordered by ticket ID) and re-read Booking/Ticket status after locks. Only `refund_pending` or `refunded` cancellation intents block D-07 check-in; `failed` means the provider definitively declined the refund and the booking remains usable.
- D-06 OTP verification/QR rotation does not call the D-07 pending-intent guard. Cancellation intents must not cause guest lookup to fail; check-in guard belongs in D-07 `checkInTicket()` after the shared migration/interface is integrated.
- D-06 cannot demonstrate Payment → Booking → Ticket → Email E2E until C-06 is implemented.

## Test plan

| ID     | Test                           | Expected                                                             |
| ------ | ------------------------------ | -------------------------------------------------------------------- |
| D06-01 | Unknown booking/email          | Generic 202; no booking metadata                                     |
| D06-02 | Valid confirmed booking        | OTP sent to matching email                                           |
| D06-03 | Invalid OTP                    | 400; retry bounded                                                   |
| D06-04 | Correct OTP                    | Returns verified details and new QR                                  |
| D06-05 | Reusing OTP                    | 400                                                                  |
| D06-06 | Old QR after new lookup        | Invalid                                                              |
| D06-07 | Used/cancelled ticket          | No usable QR                                                         |
| D06-08 | SMTP failure                   | Payment/Booking unaffected; `emailSent: false`                       |
| D06-09 | Mailpit sandbox                | OTP and QR confirmation emails received                              |
| D06-10 | Frontend responsive            | Desktop/mobile, Loading/Error/Empty                                  |
| D06-11 | Rate limiting                  | IP overflow 429; matched email/booking overflow generic 202, no OTP   |
| D06-13 | App providers                  | /tickets renders; unverified /tickets/detail redirects without crash |
| D06-14 | OTP expiry/attempt limit       | Expired OTP and sixth attempt rejected                               |
| D06-15 | SMTP outage after OTP issuance | Verify succeeds; emailSent false                                     |
| D06-16 | No-store on errors             | 400/429/410 responses not cached                                     |
| D06-17 | Public QR response             | qrDataUrl present, raw qrCode property absent                        |
| D06-12 | C-06 E2E                       | BLOCKED until Role C merged                                          |

## Deployment

Dev-only Mailpit overlay `docker-compose.d06.mailpit.yml`; needs `TICKET_LOOKUP_SECRET` set in root `.env` (minimum 32 bytes, randomly generated). Mailpit web UI at http://localhost:8025 by default.

Run `npm install --save nodemailer qrcode` inside `backend` to update `package.json` and `package-lock.json`; do not edit dependencies by hand. No additional frontend dependency required.

## Post-merge Review Follow-up

### Shared App Providers

AppProviders contains QueryClientProvider, AuthProvider and
TicketSessionProvider at the application root.

Ticket Lookup and Ticket Detail share one in-memory ticket
session across route changes. Authentication and ProtectedRoute
remain available after integrating A-06.

No additional TicketSessionProvider should be mounted in the router.

### Matched Email and Booking Rate-limit Hardening

- IP limit: 30 requests per 15 minutes; applied before the booking query.
- Email limit: 6 matched requests per 15 minutes.
- Booking limit: 8 matched requests per 15 minutes.
- Email and booking quotas are evaluated only after matching a confirmed
  booking, its email and an existing ticket. Unmatched requests consume neither.
- Email quota is evaluated before booking quota. If either is exceeded,
  return generic 202 without creating a challenge or delivering an OTP.
- IP overflow returns HTTP 429. The generic 202 does not indicate that
  a booking exists, that a challenge was created, or that mail was delivered.
- Existing OTP verification and attempt limits remain unchanged.

### Regression Coverage

- Eight unmatched emails do not prevent a legitimate customer
  from receiving an OTP.
- Six nonexistent references with the same real email do not prevent OTP delivery from a different IP.
- Matched email and booking quota overflow suppresses OTP and challenge creation without changing the generic response.
- IP abuse protection still returns 429 for unmatched requests.
- Ticket Lookup renders with shared providers.
- Unverified Ticket Detail redirects to Ticket Lookup.
- Authentication context remains available to ProtectedRoute.

Related: PR #85, PR #87 and PR #81.
