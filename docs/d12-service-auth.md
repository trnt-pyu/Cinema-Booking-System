# D-12 Phase 1 — Service Authentication Foundation (Refs #122)

## Scope and prerequisites

The original V2 candidate was prepared against D-09 PR #98 and Ticket contract PR #126. Both are now merged; the historical initial Phase 1 baseline was `ebeccc8fa4ee1bad9e30117d08eab96a5b41ed08`; the synchronized review baseline is `a9becfd373e28755ecfa249f41869e705abb0edf`. No change to business state transitions, schema, public Auth/RBAC, frontend application logic, seat hold, provider, or Ticket business code. The Ticket Lookup integration test uses targeted longer waits without removing assertions. D-11 Notification endpoints are documented in the existing OpenAPI but are not implemented by this phase.

## Authentication matrix

| Method and path | Sender → receiver | Scope | Existing controls retained |
|---|---|---|---|
| PATCH `/internal/v1/bookings/:id/payment-result` | payment-service → core-service | `booking:payment-result` | API key, raw-body HMAC, 300-second timestamp tolerance, stable Payment Event ID, persistent receipt, transaction |
| POST `/internal/v1/bookings/:id/payment-access` | payment-service → core-service | `booking:payment-access` | API key, raw-body HMAC, 300-second timestamp tolerance, existing access checks |
| POST `/internal/v1/payments/refund` | core-service → payment-service | `payment:refund` | API key, original `Idempotency-Key: refund:<paymentId>`, original refund/reconciliation semantics |

All three require `X-Internal-Service-Token`. No token issued by a public endpoint. Only fixed service identities may issue allowlisted scopes. The token is a short-lived Ed25519 JWS compact JWT: `alg=EdDSA`, `typ=service+jwt`, exact `iss/sub/aud/scope`, integer `iat/exp`, random UUIDv4 `jti`. TTL 1–60 seconds (`exp - iat`), expiration exclusive. Accept a sender clock lead of at most five seconds at `iat` only; reject leads of six seconds or more. No expiration grace. The signed TTL stays at most 60 seconds; the receiver clock may observe up to 65 seconds until the signed expiration when the sender clock is ahead. Services must synchronize clocks. No user JWT fallback, no algorithm negotiation, no token logging. Fresh token per outbound attempt; token jti is not the business event ID or refund idempotency key. Token is a bearer credential and can be reused within its validity window; the `jti` is not stored as a one-time-use nonce. Token authentication is not replay prevention. Payment-result mutations retain the persistent HMAC event receipt; payment-access is an authenticated eligibility check; refund retains business idempotency. Internal transport must use a trusted private network and TLS when deployed across hosts. Redirects are rejected by both the Payment → Core client and the Core → Payment refund client.

Core order: API key → raw byte read → service token → existing HMAC/source/correlation verification → JSON parsing → existing handler. No parsed body is used for HMAC. Refund keeps its existing JSON parser and API-key guard; adds service token before the refund handler. Refund is not retroactively reclassified as an existing HMAC endpoint. 401 `INVALID_SERVICE_TOKEN` for missing/invalid token with configured receiver; 503 `INTERNAL_AUTH_UNAVAILABLE` if receiver identity is unavailable. Existing API-key and raw-body errors remain independent. No-store on authentication rejection.

## Key provisioning and isolation

Use base64-encoded DER PKCS#8 Ed25519 private keys and SPKI Ed25519 public keys (no PEM newlines). Never reuse the same key pair between services or environments. Each process receives its own signing key and its peer's public key only:

| Process | Own private key | Peer public key |
|---|---|---|
| Core | `D12_CORE_PRIVATE_KEY` | `D12_PAYMENT_PUBLIC_KEY` |
| Payment | `D12_PAYMENT_PRIVATE_KEY` | `D12_CORE_PUBLIC_KEY` |

The two production entrypoints validate key type and parseability at startup before listen; missing/incorrect keys fail closed. App factories used by tests accept explicit identity via `app.locals.serviceIdentity`; absent identity rejects internal calls, allowing non-internal Preview health/public routes to retain existing restrictions. Never expose keys through `VITE_*`, logs, artifacts, browser bundles, or real credentials in examples. `node backend/scripts/d12-generate-keys.mjs --local` from repository root creates a new `.env.d12.local` (ignored by existing `.gitignore`), refuses overwrite, and prints no key. For Docker, use `docker compose --env-file .env --env-file .env.d12.local up --build` from the root after preparing `.env`; use the same flags for `down`. For native Node.js, `node backend/scripts/d12-generate-keys.mjs --local-native` creates `.env.d12.core.local` and `.env.d12.payment.local`, containing only the signing key for that process and the peer verification key. The two modes generate independent key sets; do not mix them. Follow the root README for exact native launch commands. The loader trims surrounding whitespace only and names an invalid environment variable without logging its value; strict canonical base64 and Ed25519 type validation remain mandatory. The Compose smoke workflow creates independent ephemeral keys in GitHub runner environment and masks private values. Do not use Compose configuration output without `--quiet` when secrets are loaded. The local key file is restricted to the current user where supported by the OS; on Windows, ensure NTFS ACLs are restricted. Deployment secrets must be provisioned separately through the actual platform secret manager, not local or CI files.

Rotation: arrange a controlled maintenance window, generate a new independent pair for the sender, replace its private key and the receiver public key together, restart both, verify the three flows with new keys and rejection of old keys. The initial format trusts a single peer key per direction; no zero-downtime multi-key rotation claim. Do not restart live services automatically from this package.

## Core refund sender boundary

The repository already has the Payment refund receiver. The Core business cancellation caller is not implemented in this baseline (C-10 owns it). `createPaymentRefundClient` in `src/security/refund-client.js` provides the authenticated transport for that future caller, using a fixed route, existing stable idempotency key, a fresh token, a bounded timeout, and no automatic retries, redirect following or outcome/state interpretation. It returns the original Fetch Response (including non-2xx responses) and propagates transport failures; the same abort signal bounds response-body consumption. A timeout or lost response does not establish whether Payment committed the refund. C-10 owns reconciliation and must retain the same idempotency key for an explicit retry. The refund integration tests use real tokens and retain the original assertions. Do not implement cancellation in D-12. D-11 will extend the static policy/key registry with a separate Notification identity and exact scopes under its own reviewed contract; current registry rejects all unregistered services/scopes.

## Verification and acceptance status

- Historical V2 preparation: 43/43 native tests and 9 synthetic Git-worktree orchestration tests passed; these were not final integration acceptance.
- Historical initial main baseline: `ebeccc8fa4ee1bad9e30117d08eab96a5b41ed08`. Initial final tested application source: `36bd88ff7e4c9ece94543235ae64729f8955a591`. Source SHA-256: `eb78b1d7dfc0d85bfe995d4db4f0a212d2972c47e3960f81580a8bc7fd5d5711`.
- On 2026-12-06 08:43–08:46 ICT, all 13 local QA gates passed, including backend, D-09 regression, PostgreSQL, frontend, production build and isolated Compose. The earlier Check-in failures passed on rerun without application changes; the earlier HTTP probe failure passed after correcting the external runner. See [historical final QA evidence](evidence/D-12/phase1-final/README.md).
- PR #135 historical HEAD `60a9091ca93cf2fc26e496c7bfce391526ccfa3e`: CI [47596140776](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47596140776), Docker Compose [47596140990](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47596140990) and D-08 staging [47596140887](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47596140887) completed successfully. These runs do not certify subsequent commits.
- Review follow-up adds isolated runtime probes for all three implemented endpoints (missing/invalid/wrong-scope token, independent API key/HMAC, authenticated DTO validation), service key isolation and credential exposure checks. No business handler changes. The corresponding local QA and CI results are recorded below.
- The original PR HEAD review inspected all 29 changed-file patches and seven CI job logs with common credential-pattern checks; no matching private-key, compact JWT, GitHub token or AWS access-key patterns were found in the retrieved text. The follow-up repeats a scoped local PR-history scan and adds isolated runtime probes.
- Review evidence distinguishes scoped pattern scans and synthetic canaries from comprehensive historical secret auditing. Do not claim absence of all possible secrets.
- D-10 PR #99 was not merged on this baseline; D-10 E2E compatibility, C-10 cancellation integration, D-11 Notification integration, cloud deployment, full Phase 2 audit and Phase 3 acceptance remain separate. D-08 Preview restrictions are unchanged.
- Review commit `7321ca4f0a7b1f47d048b62d662e1f3bd6b2d6a6` passed 13/13 local QA gates, 17 runtime HTTP assertions, key isolation, log canaries and production bundle scanning (38 files). See [review evidence](evidence/D-12/phase1-review/review-summary.json). PR HEAD `b14e174f74cf16fae96da213e94c716c1735d659` subsequently passed CI [47598059352](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47598059352), Compose [47598059330](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47598059330) and D-08 staging [47598059451](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47598059451). Historical results do not certify the Role A follow-up.
- Role A follow-up addresses bounded iat skew, local provisioning, bearer replay limitations and key diagnostics. New local acceptance evidence is recorded under `evidence/D-12/phase1-role-a/` after successful QA.
- A/B/C cross-role review, current CI and resolution of blocking findings remain mandatory. Keep issue #122 open.

## Final cross-role review follow-up

- Historical Role A tested source `87a30ab3fd5cdbf1013bc7ebd7b737d81062a693` passed 13/13 local gates, 52/52 native tests and 17/17 runtime assertions; see [Role A evidence](evidence/D-12/phase1-role-a/qa-summary.json). Its evidence-only HEAD `3ee145adfaffe53b771cbbb89034831c374475af` passed all three GitHub workflows. These are historical results, not evidence for the synchronized candidate.
- Main synchronization baseline: `a9becfd373e28755ecfa249f41869e705abb0edf` (preserves reviewed C-08 Booking history and movie changes). Role B follow-up aligns API contract error/header documentation, validates refund transport identity shape at construction, reuses the existing Ed25519 key-type guard, and adds mounted-route fail-closed tests for all three internal endpoints plus a native refund factory guard test.
- Role A and B approved the previous HEAD; Role C requested cross-role acceptance and explicit refund boundary confirmation. The cancellation business caller remains C-10 (#120); no cancellation business changes are included in this PR. New HEAD CI and reviewer confirmation remain required; #122 remains open.
- Final CI follow-up builds the frontend with locked dependencies in the isolated Compose runner, with synthetic/ephemeral D-12 test credentials available to the build, and requires a nonempty production bundle scan alongside the 17 HTTP probes and key isolation/log canaries. The runtime script fails closed if the bundle is missing, empty or contains a matching credential. The earlier synchronized HEAD's Compose run did not scan a bundle (`bundleFiles: 0`); its result remains historical. Current CI evidence must show a positive bundle file count before acceptance.

## Role C refund transport verification

The prior native suite already covered direct loopback request URL/method, API key, signed service identity, stable idempotency key, fresh token, wrong key rejection and origin-only URL validation. The dedicated `backend/tests/refund-client.test.js` suite is now executed explicitly in the backend CI job and included in the normal Vitest suite. The existing native and receiver tests remain unchanged.

| Contract | Direct verification |
|---|---|
| POST fixed internal route, exact body and headers | Real loopback server verifies Ed25519 signature, audience and refund scope; repeated explicit calls use fresh JWT and unchanged idempotency key |
| Malformed paymentId / wrong or absent idempotency key | Reject before signing or network |
| Invalid factory configuration | Reject invalid identity, fetch implementation, timeout, key type and origin; sanitized URL diagnostic |
| Redirect | Real HTTP 301/302/303/307/308; no destination request or retry |
| Timeout | Real stalled headers and stalled response body; abort, no automatic retry |
| Network failure | Real socket close after receiving request and injected network rejection; no retry |
| HTTP error / conflict | Return unchanged Response for caller classification, no retry |

The existing `payment.process-check.mjs` receiver regression remains; an additional test uses the actual refund adapter against a loopback Payment Express server backed by isolated PostgreSQL. It checks unauthorized API key and wrong signed identity cause no refund effect, concurrent authenticated first/replay requests return the same refund ID and persist exactly one refund, conflicting payload returns 409, and Booking/Ticket state stays unchanged. It verifies the transport/receiver boundary only, not the C-10 cancellation caller.

OpenAPI now explicitly documents 401 INVALID_SERVICE_TOKEN and 503 INTERNAL_AUTH_UNAVAILABLE through internal response components (existing commit 6a8c749). CI asserts the AND security requirement, exact scope descriptions and response references for all three internal routes. D-09 HMAC/replay and original payment reconciliation regression remain required. This update is additive to the original tests. Actual final-HEAD CI results and cross-role decisions are recorded in PR #135; keep #122 open for Phase 2/3.
