# D-03 – Ticket Database & Booking-to-Ticket Contract

**Project:** Cinema Ticket Booking System
**Owner:** Role D
**Issue:** #35
**Status:** Proposed – Pending A/C Review

## 1. Mục tiêu

Thiết kế dữ liệu và quy tắc nghiệp vụ cho việc phát hành,
tra cứu, hủy và soát vé điện tử.

Ticket thuộc Core Service, sử dụng PostgreSQL và Knex.

## 2. Database Relationships

```mermaid
erDiagram
    BOOKINGS ||--o{ BOOKING_SEATS : contains
    BOOKINGS ||--o{ TICKETS : issues
    SHOWTIME_SEATS ||--o{ BOOKING_SEATS : reserved_by
    BOOKING_SEATS ||--o| TICKETS : generates
    TICKETS ||--o{ TICKET_CHECKINS : records
    USERS ||--o{ TICKET_CHECKINS : performed_by
```

### tickets

| Field           | Type                  | Description                |
| --------------- | --------------------- | -------------------------- |
| id              | UUID, PK              | Ticket identifier          |
| booking_id      | UUID, FK              | Reference to bookings      |
| booking_seat_id | UUID, FK, UNIQUE      | Reference to booking_seats |
| qr_token_hash   | VARCHAR(128), UNIQUE  | QR token hash              |
| manual_code_hash | VARCHAR(64), UNIQUE, nullable | Rotatable manual credential hash |
| status          | VARCHAR(20)           | valid, used, cancelled     |
| issued_at       | TIMESTAMPTZ           | Issuance timestamp         |
| checked_in_at   | TIMESTAMPTZ, nullable | Check-in timestamp         |

### ticket_checkins

| Field         | Type               | Description                |
| ------------- | ------------------ | -------------------------- |
| id            | UUID, PK           | Check-in record identifier |
| ticket_id     | UUID, FK           | Ticket being checked       |
| staff_user_id | UUID, FK, nullable | Staff identifier           |
| result        | VARCHAR(30)        | Recorded check-in result   |
| created_at    | TIMESTAMPTZ        | Record timestamp           |

The structures above reflect the following migrations:

- `20261111000400_ticket.cjs`
- `20261129000100_d07_manual_credential.cjs`

## 3. Ticket State Machine

```mermaid
stateDiagram-v2
    [*] --> valid: Booking confirmed
    valid --> used: Successful check-in
    valid --> cancelled: Valid cancellation
    used --> [*]
    cancelled --> [*]
```

Rules:

- Only confirmed bookings may issue tickets.
- A booking seat can have at most one ticket.
- A used ticket cannot be checked in again.
- A cancelled ticket cannot be checked in.
- Ticket transitions are validated on the backend.
- Cancellation must follow the agreed booking cancellation policy.

## 4. Booking-to-Ticket Contract

Proposed input:

```json
{
  "bookingId": "11111111-1111-4111-8111-111111111111",
  "referenceCode": "BK-DEMO-001",
  "status": "confirmed",
  "showtimeId": "22222222-2222-4222-8222-222222222222",
  "bookingSeatIds": ["33333333-3333-4333-8333-333333333333"]
}
```

The payload is a proposal requiring Role C review.

The service must verify the actual booking and booking seats
in PostgreSQL. It must not trust a client-supplied status.

### Proposed service boundary

`issueTicketsForConfirmedBooking(trx, bookingId)`

Expected behavior:

1. Verify booking exists.
2. Verify booking status is confirmed.
3. Load booking seats from the database.
4. Verify their ownership and showtime relationship.
5. Create one ticket per booking seat.
6. Prevent duplicates using database constraints.
7. Return the issuance result.

For the final integration, Core Service should invoke ticket
issuance as part of the confirmed-booking transaction.

## 5. Idempotency

The database constraint UNIQUE(booking_seat_id) ensures
that duplicate requests cannot create multiple ticket rows
for the same BookingSeat.

The issuance service must also handle concurrent requests
and existing tickets safely.

A repeated request must not generate an additional valid
ticket for the same BookingSeat.

## 6. QR Security

Required properties:

- QR cannot be feasibly guessed or forged.
- QR must not expose customer email, password or JWT.
- The database stores qr_token_hash and manual_code_hash instead of raw credentials.
- Token verification occurs on the backend.
- Used and cancelled tickets are rejected.
- QR token material must not appear in application logs.

The Foundation database supports storing a token hash,
while the existing S-02 API Contract describes signed HMAC
QR payloads.

The final QR format and secure reissue mechanism must
be agreed with Roles A and C before D-05 implementation.

## 7. Guest Ticket Lookup

Planned endpoint:

GET /api/v1/tickets/lookup

Required lookup inputs:

- referenceCode
- email

Rules:

- Verify the booking exists and matches the provided email.
- Return only necessary booking and ticket information.
- Prevent unauthorized disclosure.
- Apply rate limiting.
- Do not expose internal token hashes.

Implementation belongs to D-06.

## 8. Staff Check-in

Planned endpoint:

POST /api/v1/tickets/check-in

Required rules:

- Authenticate Staff/Manager.
- Verify cinema-scoped authorization.
- Verify QR and ticket validity.
- Use the same row-lock order as issuance/cancellation: lock Booking first, then Ticket; re-read Booking and Ticket status after acquiring locks rather than trusting a pre-lock QR lookup.
- If a durable cancellation intent is `refund_pending` or `refunded`, reject check-in with `409 CANCELLATION_IN_PROGRESS`. A definitive `failed` refund does not block check-in; `completed` means the ticket is cancelled and cannot be checked in.
- Atomically update valid to used.
- Record check-in history.
- Reject duplicate check-in with HTTP 409.

Implementation belongs to D-07.

Cancellation and check-in must serialize on the Booking lock before locking
Ticket rows in ascending ticket ID. Cancellation rechecks ticket status and
`ticket_checkins` after locking; check-in rechecks that no cancellation intent
is pending before changing `valid` to `used`. Cancellation intent/outbox
persistence is implemented through `booking_cancellation_intents`
(`20261125000100_c02_cancellation_intents.cjs`) and refund reconciliation requires
the Payment Service implementation.

`createCancellationIntent()` is idempotent for a booking/payment pair: it
returns the same intent fields on creation and retry, and rejects a retry whose
`paymentId` differs from the persisted intent with
`CANCELLATION_PAYMENT_MISMATCH`. Both paths return
`id`, `booking_id`, `payment_id`, `refund_idempotency_key`, `status`,
`refund_id`, `refunded_at`, `created_at`, and `completed_at`. If Payment has
already persisted `status = refunded`, reconciliation copies its authoritative
`refunded_at` to the matching pending intent and advances it to `refunded`; it
does not initiate another provider refund. A missing timestamp or an
incompatible payment/intent state fails with
`PAYMENT_REFUND_TIMESTAMP_MISSING` or
`CANCELLATION_PAYMENT_STATE_MISMATCH`, not a successful fallback.

`failed` is terminal only after the provider definitively confirms that no
refund occurred. It leaves Booking confirmed, Payment succeeded, and Ticket
valid, reopening check-in; the same intent must not automatically retry a
refund afterward. `completed` is written in the same transaction that changes
Payment to refunded, Booking to cancelled, Ticket to cancelled, and held/sold
Seats back to available.

The shared guard helper is not yet wired to a D-07 check-in service/API; it must
be integrated there, not into D-06 QR rotation. `refund_pending` also represents
unknown outcomes and remains blocking until retried/reconciled. Only
`refund_pending` and `refunded` block check-in; D-07 integration and both
Cancellation/Check-in race orders remain Role D follow-up work.
Add PostgreSQL regression coverage for both race orders: check-in commits first
and cancellation rejects without refund; cancellation intent commits first and
check-in returns `409 CANCELLATION_IN_PROGRESS`.

## 9. Pending Decisions

- Role C confirms the BookingSeat payload and service boundary.
- Role A confirms authentication and cinema-scope integration.
- Roles A/C/D agree on QR format and token reissue.
- API Contract and OpenAPI are updated after agreement.
- Schema changes, if necessary, use a new Knex migration.

## 10. Acceptance

- ERD documented.
- State machine documented.
- Booking-to-Ticket contract reviewed.
- Idempotency rules documented.
- QR security decisions documented.
- Required technical documents synchronized.
- Roles A and C have reviewed the contract.
