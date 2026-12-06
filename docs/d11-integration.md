# D11 — Secure Notification receiver integration candidate

Refs #121, #122, #120. Base ca9b7872da167306e93fce8f808e48b29013171d contains D12 Phase 1 and D11 Foundation. Draft receiver/client integration, not complete Core business integration.

## Proposed contract (cross-role approval required)

Keep three existing POST paths. Dedicated API key, Ed25519 (core-service → notification-service), exact raw HMAC and 300-second window, UUIDv4 event ID generated and retained by Core, authenticated Request ID correlation. No public token issuance. Notification holds only Core's public verification key, no Core private signing key or business database URL.

| Path suffix | Scope | DTO proposal beyond existing OpenAPI |
|---|---|---|
| send-verification | notification:verification | Required actual expiry; optional purpose registration/ticket-lookup; no fabricated expiry |
| send-ticket | notification:ticket | Required movie/cinema/room/startsAt; ticketId, seatLabel, status; qrCodePayload actual Core credential for valid only; optional manualCode; no credentials for used/cancelled |
| send-cancellation | notification:cancellation | Required movieTitle and actual cancelledAt; Core confirms refund/cancellation committed |

Stricter DTOs and scope names are proposed; existing OpenAPI and public contracts remain unchanged pending B/A/C approval.

## Delivery and ownership

Separate notification PostgreSQL database/table; unique (source,event_id), HMAC-keyed fingerprint, processing/sent/unknown. No payload, OTP, QR, recipient or SMTP credentials stored. Reserve before SMTP, no network in receipt transaction. 202 only after SMTP acceptance and sent receipt persist; exact replay returns 202, conflicting payload 409, unconfirmed 503. Processing/unknown never automatically resent. Crash before SMTP may mean no delivery; loss after SMTP acceptance may mean delivered. No exactly-once/inbox delivery claim. Receipt retention, HMAC key rotation and manual reconciliation pending. OTP expiry checked before reservation and send. Core must prevent stale ticket credentials and own rotation and ownership checks.

## Development runtime

Opt-in overlay: docker compose -f docker-compose.yml -f docker-compose.notification.yml up --build. Provision D11_DB_PASSWORD, D11_DATABASE_URL pointing to notification-db/cinema_notification, D11_INTERNAL_API_KEY, D11_INTERNAL_HMAC_SECRET, D11_RECEIPT_SECRET (distinct >=32 bytes), D12_CORE_PUBLIC_KEY and existing D12 keys in ignored env files. Mailpit UI loopback only, port 3002 unpublished. Production dedicated DB role must be provisioned and verified. Overlay config is not proof of full three-service business flows.

## Pending integrations

- A #132/#133: password+OTP, per-recipient quotas, account-exists notice/password reset. Preserve reviewed Auth failure/lock semantics. Agree post-commit/compensation before switching senders.
- C #143: currently API-key-only refund client, conflicts and failed PostgreSQL CI; reuse D12 refund adapter, preserve C10 outcome reconciliation; notification after cancellation commit.
- Ticket issuance: after Payment confirmation and Ticket commit, transient plaintext credentials only; never derive from hashes or invent new QR; preserve D06 and no Booking/Payment mutation on failure.
- B: DTO, error, scope and 202 review, then API Contract/OpenAPI update.
- Full Core business flows, actual three-service runtime, durable retry/reconciliation and final acceptance still required. Dedicated CI exercises actual receiver HTTP, isolated DB receipts and Mailpit, not C10 or Auth business flow. Do not close #121.

Related #109 #110 #132 #133 #143 #135 #141. No modifications to other roles' PRs.

## Network isolation and Compose acceptance

The opt-in overlay attaches Core and Notification to an internal request network, and only Notification plus its own PostgreSQL to a distinct internal receipt network. Notification does not join the business DB network; neither Core nor Payment receives receipt DB credentials. The dedicated Compose job generates ephemeral credentials, starts the actual Core/Payment/Notification server processes, checks container environment names/network isolation and unpublished receiver/receipt ports, then sends a synthetic verification from the Core container, verifies exact replay creates a single Mailpit message and a single sent receipt, and cleans up volumes. This is transport-level runtime acceptance, not the public registration or cancellation business flow.
