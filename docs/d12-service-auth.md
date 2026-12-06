# D-12 Phase 1 — Service Authentication Foundation (Refs #122)

## Scope and prerequisites

Based on D-09 PR #98 head `53907c5cab729384e02f2e85399e097023976103`, main `b0d033cd3f878a5dde944682a1f72c49c8565cc3`, and Ticket contract PR #126 head `84fed87458caf1316d7c666e9f5a9f1f459140ef` observed at preparation time. The V2 runner snapshots current remote main and fetches only missing PR heads into temporary refs. It merges them into a newly created worktree, never the original checkout. Pre-merge QA is preliminary; use MergedOnly after both prerequisites are on official main and rerun all gates. A clean dependency merge does not prove D-12 is mergeable. No change to business state transitions, schema, public Auth/RBAC, frontend, seat hold, provider, or Ticket code. D-11 Notification endpoints are documented in the existing OpenAPI but are not implemented by this phase.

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

- Native suite (`node --test tests/service-token.native.mjs`): independently executed during package creation; 43/43 passed again on Node 22.16.0 in V2. Nine additional Git-worktree orchestration tests passed on synthetic local Git repositories (stub patcher, not the actual repository). Includes real loopback HTTP for the new refund transport, not the actual repository Payment receiver. This does not establish Node 22.22.0 or integrated runtime compatibility.
- Existing test fixtures are updated to issue real ephemeral service tokens. Existing HMAC, payment, refund, receipt, correlation, and business assertions are not removed.
- New Vitest route tests: intended to verify all three real internal receivers, cross-scope rejection, and independent HMAC/API key controls. Run `npm run test:ci`.
- Full backend, frontend, PostgreSQL and Compose workflow tests must execute on the final integration candidate; no PASS is claimed here for those suites.
- PR #98 and #126 were open at preparation time. D-10 PR #99 remains open. If D-10 is present on the selected main snapshot, V2 applies a guarded, key-only compatibility patch to its Core-only E2E runner and Compose configuration; if absent, no D-10 files are changed. If D-10 merges later, its owner must synchronize with D-12. D-10 E2E acceptance and owner review remain separate gates. D-08 Preview remains restricted; production cloud acceptance and Notification integration are later tasks. Phase 2 (statement_timeout, dependency audits, full compliance audit) and Phase 3 are not delivered here.
- Review by A/B/C, current GitHub mergeability and CI on the final PR are required before approving. Issue #122 stays open for subsequent phases.
