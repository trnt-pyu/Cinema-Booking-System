# D13 independent draft (#160)

> Current progress and original requirements: [traceability and acceptance register](d13-requirements-traceability.md). Older pending notes below describe historical implementation stages.

Baseline `ee48d33069f5acb302e6e694573bbf97842a16f3`. No changes to #161, A16 Auth, C10 ownership, B11 tests or B12 dataset. Preserve existing required CI and review protections. This is not final D13 acceptance.

| Requirement | Implementation / evidence | Outstanding |
|---|---|---|
| 3.1 express-rate-limit | Existing locked dependency, bounded per-process store, trusted Express IP, IPv6 /56, 429/503 no-store and Retry-After, D09 regression plus D13 HTTP tests | Reconcile #161 and A16 route quotas; shared store before multi-replica deployment |
| 3.2 coverage | Existing Vitest V8, text/JSON summary/LCOV, scoped to backend src except Core entrypoint per existing command; artifact exact SHA | B11 validates mapping and threshold, frontend/API endpoint case matrix, D10 E2E |
| 3.2 unit cases | Correct requirement to >=8 per module | B11 actual coverage |
| 2.3/3.5 OpenAPI | Strict duplicate-key parse, local reference and path param checks, Notification registry shape parity generated from runtime Zod 4 | Full zod-to-openapi registry, request/response parity, Redocly, Swagger, committed generation/drift check after #161/A16 |
| 3.3 compression | Pending dependency lock and safe route policy | No secret-bearing response compression or HMAC parser change |
| 3.5 root Compose | #161 owns restricted full stack; no competing implementation | Sync #161, B12 seed interface and bootstrap acceptance |
| 4.1 cloud | D10 #99 owns actual deploy, Preview policy preserved | Final public URL/HTTPS/5 flows, technology deviation approval |

Coverage report command does not lower or activate a threshold. The provisional scope is the existing backend/src command, not evidence of the required 60% until B11 final mapping. No unsupported technology exception or production deployment claimed.

## Dependency and additional implementation
CI-generated npm lock delta from runner 150733857999 (read-only checkout, package-lock-only, ignore-scripts); no existing non-root lock entries changed. Add exact versions of compression, swagger-ui-express, zod-to-openapi 8 and Redocly 2. Safe compression only for anonymous JSON catalog GETs, never cookies/Auth/Booking/Ticket/internal/streams/secret-bearing responses; signed raw body parsers unchanged. Staging uses swagger-ui-express for two locked assets and retains the existing read-only CSP-safe custom index/initializer. First-stage OpenAPI generator uses an actual OpenAPIRegistry and OpenApiGeneratorV31 for Notification with explicit manual refinement overlays; all other operation/response metadata preserved. Deterministic output and strict Redocly rules are executed in CI. Full generated source, commit/diff drift and exhaustive runtime inventory remain pending owner contract sync. No unsupported exception claimed.

Runtime inventory introspects the mounted Express router objects, including wrapped routers, and compares normalized REST method/path pairs to the tracked spec. SSR HTML is reported separately; it is not a JSON REST operation. Audit diagnostics expose only npm-controlled package names, severity, numeric advisory IDs and semver fix suggestions; existing D12 audit gate remains unchanged. Coverage runs even when independent contract checks fail, without masking a failing step.

Updated compression to the non-major audited fix 1.8.2 using npm-generated lock delta from runner 150736057030. Staging now builds the generated OpenAPI from backend runtime Zod registry, then derives a same-origin read-only document without operation/path server overrides. The expanded registry binds catalog, cinema, showtime, pricing, product, booking and ticket lookup request bodies; explicit x-runtime-request-schema adapters retain wire metadata where Zod preprocess/coercion or business refinements require separate review. Generated manifest records schema bodies and source/output SHA256, ready for committed drift verification. No claim that every success/error DTO is generated.

Shared catalog seed registry now drives staging maintenance and an explicit local demo command; no content changes or fixture creation. Local validation refuses production/restricted role/non-local URLs; current root Compose remains untouched until #161. Existing staging DB QA is retained for actual migration and seed rerun evidence. Technology inventory: [d13-stack-inventory.md](d13-stack-inventory.md).

Committed generated manifest (snapshot produced by CI job 150737324079) records 19 additional body operation bindings, three Notification operations, runtime structural schemas and source/output SHA256. CI regenerates and diffs exact bytes, verifies a deliberate changed-manifest mutation fails; use `npm run openapi:check-drift` locally. Update the reviewed snapshot after #161/A16 changes; no silent regeneration by CI. Full Auth/C10/D11/C08 success/error parity and cross-role review remain final gates.


## A16 compatibility before owner integration (2026-12-13)

The D13 limiter now accepts an explicit authenticated key callback while retaining IPv6 /56 for default IP keys. A malformed/missing authenticated identity fails closed; it never silently becomes an IP quota. Regression fixtures test same account across IPs, shared NAT, authorization ordering, bounded capacity, expiry and invalid options. A16 owns the actual check-in route; retain its real route tests when merging #161. The OpenAPI checker also compares five public Auth body shapes/required fields/declared bounds against runtime Zod and guards cookie-only session binding and documented error statuses. Mutations must fail. This does not generate full Auth success/error DTOs or replace the source contract. No new route, schema or shared Auth file is modified. Exact CI and the reviewed generated manifest must be verified after final baseline sync; current branch is intentionally independent of the open #170/#161.

## Independent response-contract and README preparation

Add actual mounted Auth HTTP response/status/DTO shape tests with synthetic service results (not PostgreSQL or mail delivery), negative DTO field/type/status mutations, and signed Notification header/response/no-store/retry/internal-server checks. Runtime SQL/business tests are unchanged. Add short documentation for 12 backend modules and three service entrypoints. All six original requirement images were cross-checked; final sync and verification remain necessary. This does not claim complete OpenAPI JSON Schema validation or generated success/error parity for every operation. No owner branch or #161 change.
