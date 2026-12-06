# D-12 Phase 1 — Service Authentication Foundation (Refs #122)

## Scope and prerequisites

The original V2 candidate was prepared against D-09 PR #98 and Ticket contract PR #126. Both are now merged; official Phase 1 baseline is `ebeccc8fa4ee1bad9e30117d08eab96a5b41ed08`. The V2 runner snapshots current remote main and fetches only missing PR heads into temporary refs. It merges them into a newly created worktree, never the original checkout. Pre-merge QA is preliminary; use MergedOnly after both prerequisites are on official main and rerun all gates. A clean dependency merge does not prove D-12 is mergeable. No change to business state transitions, schema, public Auth/RBAC, frontend application logic, seat hold, provider, or Ticket business code. The Ticket Lookup integration test uses targeted longer waits without removing assertions. D-11 Notification endpoints are documented in the existing OpenAPI but are not implemented by this phase.

## Authentication matrix

| Method and path | Sender → receiver | Scope | Existing controls retained |
|---|---|---|---|
| PATCH `/internal/v1/bookings/:id/payment-result` | payment-service → core-service | `booking:payment-result` | API key, raw-body HMAC, 300-second timestamp tolerance, stable Payment Event ID, persistent receipt, transaction |
| POST `/internal/v1/bookings/:id/payment-access` | payment-service → core-service | `booking:payment-access` | API key, raw-body HMAC, 300-second timestamp tolerance, existing access checks |
| POST `/internal/v1/payments/refund` | core-service → payment-service | `payment:refund` | API key, original `Idempotency-Key: refund:<paymentId>`, original refund/reconciliation semantics |

All three require `X-Internal-Service-Token`. No token issued by a public endpoint. Only fixed service identities may issue allowlisted scopes. The token is a short-lived Ed25519 JWS compact JWT: `alg=EdDSA`, `typ=service+jwt`, exact `iss/sub/aud/scope`, integer `iat/exp`, random UUIDv4 `jti`. TTL 1–60 seconds, expiration exclusive, no future `iat`; services must synchronize clocks. No user JWT fallback, no algorithm negotiation, no token logging. Fresh token per outbound attempt; token jti is not the business event ID or refund idempotency key. Token is a bearer credential, not a replacement for HMAC or replay receipts. Internal transport must use a trusted private network and TLS when deployed across hosts. Redirects are rejected by the Payment → Core client.

Core order: API key → raw byte read → service token → existing HMAC/source/correlation verification → JSON parsing → existing handler. No parsed body is used for HMAC. Refund keeps its existing JSON parser and API-key guard; adds service token before the refund handler. Refund is not retroactively reclassified as an existing HMAC endpoint. 401 `INVALID_SERVICE_TOKEN` for missing/invalid token with configured receiver; 503 `INTERNAL_AUTH_UNAVAILABLE` if receiver identity is unavailable. Existing API-key and raw-body errors remain independent. No-store on authentication rejection.

## Key provisioning and isolation

Use base64-encoded DER PKCS#8 Ed25519 private keys and SPKI Ed25519 public keys (no PEM newlines). Never reuse the same key pair between services or environments. Each process receives its own signing key and its peer's public key only:

| Process | Own private key | Peer public key |
|---|---|---|
| Core | `D12_CORE_PRIVATE_KEY` | `D12_PAYMENT_PUBLIC_KEY` |
| Payment | `D12_PAYMENT_PRIVATE_KEY` | `D12_CORE_PUBLIC_KEY` |

The two production entrypoints validate key type and parseability at startup before listen; missing/incorrect keys fail closed. App factories used by tests accept explicit identity via `app.locals.serviceIdentity`; absent identity rejects internal calls, allowing non-internal Preview health/public routes to retain existing restrictions. Never expose keys through `VITE_*`, logs, artifacts, browser bundles, or real credentials in examples. `node backend/scripts/d12-generate-keys.mjs --local` from repository root creates a new `.env.d12.local` (ignored by existing `.gitignore`), refuses overwrite, and prints no key. The Compose smoke workflow creates independent ephemeral keys in GitHub runner environment and masks private values. Do not use Compose configuration output without `--quiet` when secrets are loaded. The local key file is restricted to the current user where supported by the OS; on Windows, ensure NTFS ACLs are restricted. Deployment secrets must be provisioned separately through the actual platform secret manager, not local or CI files.

Rotation: arrange a controlled maintenance window, generate a new independent pair for the sender, replace its private key and the receiver public key together, restart both, verify the three flows with new keys and rejection of old keys. The initial format trusts a single peer key per direction; no zero-downtime multi-key rotation claim. Do not restart live services automatically from this package.

## Core refund sender boundary

The repository already has the Payment refund receiver. The Core business cancellation caller is not implemented in this baseline (C-10 owns it). `createPaymentRefundClient` in `src/security/refund-client.js` provides the authenticated transport for that future caller, using a fixed route, existing stable idempotency key, a fresh token, a bounded timeout, and no automatic retries or outcome/state interpretation; the refund integration test uses real tokens and retains the original assertions. Do not implement cancellation in D-12. D-11 will extend the static policy/key registry with a separate Notification identity and exact scopes under its own reviewed contract; current registry rejects all unregistered services/scopes.

## Verification and acceptance status

- Historical V2 preparation: 43/43 native tests and 9 synthetic Git-worktree orchestration tests passed; these were not final integration acceptance.
- Official main baseline: `ebeccc8fa4ee1bad9e30117d08eab96a5b41ed08`. Final tested application source: `36bd88ff7e4c9ece94543235ae64729f8955a591`. Source SHA-256: `eb78b1d7dfc0d85bfe995d4db4f0a212d2972c47e3960f81580a8bc7fd5d5711`.
- On 2026-12-06 08:43–08:46 ICT, all 13 local QA gates passed, including backend, D-09 regression, PostgreSQL, frontend, production build and isolated Compose. The earlier Check-in failures passed on rerun without application changes; the earlier HTTP probe failure passed after correcting the external runner. See [historical final QA evidence](evidence/D-12/phase1-final/README.md).
- PR #135 historical HEAD `60a9091ca93cf2fc26e496c7bfce391526ccfa3e`: CI [47596140776](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47596140776), Docker Compose [47596140990](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47596140990) and D-08 staging [47596140887](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47596140887) completed successfully. These runs do not certify subsequent commits.
- Review follow-up adds isolated runtime probes for all three implemented endpoints (missing/invalid/wrong-scope token, independent API key/HMAC, authenticated DTO validation), service key isolation and credential exposure checks. No business handler changes. Re-run full local QA and CI for the review commit.
- The original PR HEAD review inspected all 29 changed-file patches and seven CI job logs with common credential-pattern checks; no matching private-key, compact JWT, GitHub token or AWS access-key patterns were found in the retrieved text. The follow-up repeats a scoped local PR-history scan and adds isolated runtime probes.
- Review evidence distinguishes scoped pattern scans and synthetic canaries from comprehensive historical secret auditing. Do not claim absence of all possible secrets.
- D-10 PR #99 was not merged on this baseline; D-10 E2E compatibility, C-10 cancellation integration, D-11 Notification integration, cloud deployment, full Phase 2 audit and Phase 3 acceptance remain separate. D-08 Preview restrictions are unchanged.
- A/B/C cross-role review, current CI and resolution of blocking findings remain mandatory. Keep issue #122 open.
