# D13 independent draft (#160)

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
