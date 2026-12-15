# D-09 — Logging, API hardening and internal service security

Related issue: #41. Baseline: `b99d852`. Local security verification passed on 28/11/2026; final integrated acceptance remains pending. Keep A-08 (#13), D-06 (#38/#85), D-07 (#39/#88), D-08 (#40/#97) and Role C's payment implementation in scope for final integration.

## Core API implementation

- Pino + pino-http. HTTP log allowlist: server-generated request ID, method, Express route template (not raw path), status, elapsed milliseconds and aborted flag. No request/response body, raw URL/query, headers, IP, cookies, OTP, credentials, customer PII or raw exception. Known sensitive structured keys have secondary redaction. This does not make arbitrary log messages safe; new code must only log constant event names and explicitly allowed metadata. Do not enable SQL/SMTP debug logs in staging. Inspect CI/migration diagnostics before publishing.
- One exact `FRONTEND_ORIGIN`. CORS does not authorize foreign origins; no-Origin clients still reach API authorization. Existing Role A cookie Origin/Referer checks remain unchanged. Production requires HTTPS except explicit isolated `STAGING_LOCAL=true` loopback rehearsal. Helmet and 100 KiB JSON body limit retained. Malformed JSON returns 400, oversize body 413, unexpected errors generic 500. Already-sent responses are terminated rather than dumping an exception.
- Core limiter: 600 requests per minute per socket-derived client IP per process, for `/api/v1` except liveness/readiness and D-06 lookup request/verify (which retain persistent existing independent budgets). Login POST: additionally 30 requests per 15 minutes per IP, including unsuccessful/malformed attempts; 429 `RATE_LIMITED`, `Retry-After`, `Cache-Control: no-store`. Preflights exempt. No arbitrary forwarded-header trust, bounded memory (10,000 active keys per limiter; new keys rejected while full). Fixed-window bursts, shared NAT/proxy, IPv6 rotation, distributed abuse and restart resets are limitations; do not treat this as distributed production protection. No per-email quota is added, to avoid an account-lockout vector. Limits are proposed starting values, review with A/B/C and adjust from measurements. D-06 database limits/OTP behavior are untouched.
- Express defaults to trust proxy=false. Trusted mode accepts only explicitly listed ingress IP addresses. The ingress must replace untrusted forwarding headers and direct access must be restricted. Public Auth in production defaults to disabled (503); enable only after verified ingress attribution, appropriate limiter capacity/store and security approval. Render topology is not verified by local proxy tests. Do not set `trust proxy=true` blindly. D-08 wrapper and public preview gate stay unchanged; wrapper-blocked calls/static requests do not reach Core logger. If proxy collapses client IPs, limits may be shared; verified proxy attribution and a shared persistent limiter are required before opening public write/OTP endpoints.

## Server-to-server: existing contract and proposed signed envelope

S-02 currently specifies `X-Internal-Api-Key` for `/internal/v1/*`. `requireInternalApiKey()` is a reusable constant-time guard, fails closed on missing/weak configuration, never echoes the key. It is not attached to a fake public route. No internal payment/notification or provider webhook route exists on inspected main.

`verifySignedEvent()` and `consumeSignedEvent()` implement a proposed first-party signed envelope, not a replacement for a real provider's webhook specification. Require agreement with Role C before attaching. Each receiver selects the expected source and corresponding secret from trusted configuration, not from arbitrary request input. Use separate keys for API-key authentication and HMAC; inject secrets from the server environment, never `VITE_*`. Capture exact raw request bytes before JSON parsing (limit 100 KiB; reject unsupported encodings and duplicate headers); no re-serialization of parsed JSON for verification. The actual receiver must use the expected method and canonical path (no query), trusted source, event ID, 10-digit Unix seconds timestamp and lowercase hex signature. HMAC-SHA256 signs UTF-8 JSON array `["cinema-internal-v1", source, eventId, timestamp, method, path, sha256(rawBody).hex]`. Clock skew at most 300 seconds either direction. Invalid/missing/tampered/expired input rejected; verification uses constant-time digest comparison. Do not log signatures or raw bytes. No service JWT is introduced; user JWT tests remain separate.

After verification, immediately pass the verified object to `consumeSignedEvent(db, event, handler)`. `internal_event_receipts` primary key `(source, event_id)` persists successful claims across processes/restarts; same event and fingerprint returns duplicate without applying effects, changed method/path/body under same event ID returns 409. The receipt and database-only business effects must commit atomically. If the handler fails the receipt rolls back, allowing retry. Handler must not make external network/refund calls: retain existing payment `Idempotency-Key`, refund reconciliation/outbox semantics and separate provider-specific verification. Return duplicate acknowledgment according to endpoint's agreed contract; helper does not cache arbitrary response bodies. Keep receipt rows until a retention policy covers retry and dispute windows; no automatic destructive cleanup. Per-source credential distribution, timestamp synchronization and schema migration must be reviewed before enabling the route.

## Verification matrix and local results

| Area | Test | Required evidence |
|---|---|---|
| Logging/redaction | Synthetic header/body/query/cookie/exception and successful login canaries | D-09 HTTP tests |
| HTTP hardening | Exact CORS, CSRF, Helmet, invalid origin, JSON errors, rate-limit/reset, spoofed forwarding, bounded buckets | D-09 HTTP tests |
| Internal auth | Missing/wrong/correct API key on fixture only | D-09 HTTP tests |
| Signed envelope | Valid signature, tampered body/path/method/source/ID/time/key, stale/future timestamp | D-09 HMAC unit tests |
| Replay | Concurrent same ID, duplicate, changed payload, rollback and retry on PostgreSQL | `d09-replay-check.mjs` |
| Regression | Full backend/frontend suites, D-06 persistent OTP and auth cookie/CSRF existing tests | Local report + later CI |
| Deployment | `.env` ignored, staged names, D-08 bundle scan and actual HTTPS proxy/SMTP checks | Local report and later integrated staging |

## Remaining gates

Full real callback/webhook, external refund idempotency, service deployment, provider-specific signature/raw-body/headers/status contract, proxy-aware distributed limiting, A-08 and D-07 regression on merged code, D-08 cloud audit and current production bundle verification are pending. Do not tick HMAC/replay for real endpoints until the applicable route is wired and tested; do not mark all secrets safe based on canary checks alone. Do not expose new internal routes publicly. Google Docs handover, PR CI and final review remain pending.

## Local verification — 28/11/2026

All 11 QA command groups passed, including D-09 HTTP/HMAC suites, PostgreSQL replay regression, full backend/frontend regression and D-06 persistent OTP regression. Tested source commit: `deb98122b02648245f7a0c669ca3f2f2f9fa9677`; tested Git tree: `3e24ea59e0819f017ff4054e7a3abb52685a7622`. See [local QA evidence](evidence/D-09/README.md). This does not establish real endpoint, provider webhook or cloud security acceptance.

## Cross-review foundation (pending verification)

Reviewed main `6b820ae`: retain D-07 pre-parser no-store/referrer policy and S-01 error envelope, preserve D-07 and D-09 integration suites. Local proxy tests use a controlled HTTP proxy and separate loopback clients. Actual Payment callback, A-07 revocation, D-08 cloud integration and production proxy evidence remain pending; do not treat this patch as final acceptance.

## Independent PR closure scope

This PR integrates reviewed main `494ee4e` and retains D-09's structured logging, exact-origin CORS, pre-parser D-07 protections, trusted-proxy policy, production public-Auth gate, HMAC primitives and PostgreSQL replay protection. Public Auth must not be enabled without verified ingress and capacity/store.

Historical isolated C-06/A-07/D-08 compatibility runs are linked in [cross-review evidence](evidence/D-09/cross-review/README.md). They do not establish acceptance of the latest unmerged PRs #91, #97 or #104. Payment recovery, shared sender/receiver signing contract and migration ownership are cross-PR integration gates; the actual latest callback and cloud HTTPS/ingress remain unverified. No external provider or distributed rate-limit acceptance is claimed. See #98 review discussion and #104 for owner coordination.

## D-09 V2 review candidate (verification pending)

Reviewed main 457103764998ad9b32747b1a88afa608d3d72586; D-08, A-07 and A-08 preserved. Dedicated POST limits: register 5/15 min, verify-email 10/15 min, bookings 20/min per client per process; exact login POST remains 30/15 min. These initial budgets require team workload validation. When the bounded table is full, new clients receive emergency 503 with Retry-After; active counters remain intact and per-client overflow is 429. This does not eliminate distributed DoS or shared ingress attribution risk. Public Auth remains fail-closed in production except exact POST logout (existing Origin/session contract); D-08 still blocks Auth entirely. Controlled proxy tests do not establish Render ingress topology. Do not enable unrestricted Auth or Booking. Errors log only enumerated name/code, never raw exceptions. HMAC API-key/receipt contract remains compatible in principle with C-06 pinned 0def39cbcb7fc85447b174cffba9d78b39bd927e; real callback verification is a separate isolated QA gate, not a mounted route on this PR. No service JWT introduced.

## D-09 V2 — Current verification (2026-12-04)

The current review candidate integrates main `457103764998ad9b32747b1a88afa608d3d72586`. The earlier verification sections are historical; this update supersedes their pending local-verification status.

Independent tested source tree: `14b5afa2681a244e61c6c119a0c5418763d657b1`. Targeted D-09 36/36, Auth/CORS/Helmet 26/26, clean migrations (12), durable replay 1/1, backend lint and OpenAPI validation passed. Full GitHub CI on the pushed candidate remains a separate verification gate.

Pinned C-06 compatibility tree: `ba045e0a0c26de4f3ed5f646940e6613679152b6` (PR #104 at `0def39cbcb7fc85447b174cffba9d78b39bd927e`). Actual signed Payment callback and simulator reconciliation 25/25 and cross-role unit tests 84/84 passed. The original combined Booking/Auth/Ticket/replay group was 20/30; C-04 passed 19/19 only after per-scenario app fixture isolation in a temporary copy. Default Booking quota 20/21 and D-08 policy checks 12/12 passed separately. The original failed runs are retained. No C-06 implementation is imported into the official candidate.

Public Auth remains fail-closed in production except the existing exact POST logout policy; D-08 Preview continues to block private and internal routes. Production ingress attribution, distributed rate limiting, actual payment provider acceptance and latest cross-PR runtime acceptance remain pending. No new cloud deployment or reviewer approval is claimed.

Evidence: [D-09 V2 verification](evidence/D-09/final-v2/README.md).

## D-09 V3 — Standards follow-up (verification pending)

This patch addresses the 05/12/2026 Role B review of e321d0d. Align the HTTP error contract and reusable OpenAPI 429/415/503 responses without changing quotas or existing D-06 cancellation semantics. SeatMap and Check-in unexpected errors use the shared structured module logger; CORS uses the same injected configuration as proxy policy. Normalize paths without decoding or accepting arbitrary origins. Static internal router prefixes and a locally generated outbound request-ID helper are available for C-06/D-04 integration; no caller-supplied correlation header is trusted. Actual downstream propagation/receiver wiring is not claimed.

The existing deployed replay migration remains unchanged. A new additive migration indexes received_at; no retention deletion policy is introduced. Validate upgrade on a disposable database with an existing receipt, and preserve replay key and idempotency tests. Shared demo proxy/NAT users may consume the same per-IP budget; do not widen production trust or quotas merely for demo.

Final C-06 receiver integration, shared request-ID propagation, production trusted ingress, workload validation and formal approval remain separate gates. Prior V2/Render evidence applies to its pinned source, not to this new candidate.

## V4 candidate — C-06 merged into main

Baseline `92900f6`; earlier sections and reports are historical. Core mounts the actual signed Payment result/access receivers before the public JSON parser. Payment uses the shared limiter (600/minute/IP/process) and a distinct `cinema-payment` logger. Locally generated IDs remain authoritative: Payment's outbound ID is linked in Core logs as `parentReqId` only after the optional `X-Internal-Request-Id-Proof` (HMAC-SHA256 over JSON array `[cinema-request-correlation-v1, envelopeSignature, requestId]`, using the existing internal HMAC key) validates after the business signature. Invalid/missing proof is ignored for correlation; never bypasses business authentication. Neither proof nor envelope signature is logged. Receipt keys, fingerprints, Payment recovery and idempotency semantics are unchanged. Notification SMTP functions are local; future Notification HTTP contract is not claimed as wired. Internal refund uses the existing API-key/idempotency contract; no external provider acceptance is claimed. Production ingress and shared-store limits remain deployment gates. Guest email rotation and demo NAT shared quotas are known limitations. V4 tests/evidence and formal approval remain pending.


## D-09 V4 — verified local integration (2026-12-05)

The V4 local-verification gate above is complete on merge commit `595a63980beaf9c8844536892c80efa045812b91`, exact tree `0ffa377bdd96f202555ec3b8d3b29e30c7b2b857`. All 25 local QA groups passed. See [final integration evidence](evidence/D-09/final-integration/README.md) for results and limitations. Final HEAD CI, formal reviews and applicable cloud/deployment acceptance remain separate. Earlier reports are historical.

Email verification requires the mailbox code and the current account password. An incorrect password returns the same `400 INVALID_CODE` as an incorrect code and leaves the token unused.
