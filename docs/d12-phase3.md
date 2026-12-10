# D12 Phase 3 — role isolation candidate and integrated acceptance register (#122)

Original ownership baseline `52cf69519e317901a4908808aced493c6750427b`; synchronized main `1306b8acbb47d5ec4f544ae4708b597e0823bda8` (includes #151). Scope: prove a restricted PostgreSQL runtime profile without touching existing databases, deployed services, business contracts or other role branches. This is **not** completed integrated Phase 3 or production role rollout.

## Ownership decision (review required)

| Object | Owner / privileges |
|---|---|
| Database/schema/migrations | Separate non-superuser migrator; runtime cannot migrate, create schema objects or temporary tables |
| Core business tables (21 explicit tables) | Core SELECT/INSERT/UPDATE/DELETE; Payment no grants |
| Payment tables | Payment SELECT/INSERT/UPDATE only on payments, payment_refunds, payment_confirmation_outbox, payment_cancellation_reservations |
| Transitional Core read projection | payments.id, booking_id, status, created_at; payment_confirmation_outbox.payment_id, status (C08 actual query) |
| Notification receipts | Existing separate D11 database/network; outside this business database |
| Migration metadata/sequences | Migrator only |
| New objects | No automatic runtime grants; inventory must be reviewed |

The QA bootstrap login creates roles on a fresh, dedicated PostgreSQL cluster only. The SQL PASSWORD literal is restricted to internally generated 64-character lowercase hex and validated before interpolation; never substitute external input or log the credential/SQL. All migrations run using the non-superuser migrator, not either runtime or bootstrap. Database/schema PUBLIC rights are removed. Both runtime roles have no membership, superuser, role/database creation, replication or bypass-RLS privileges. No blanket grants or production credential files. PostgreSQL foreign keys still connect the domains; this is logical/table/column isolation, not physical service data separation. Role privileges apply to the tested database; a shared cluster needs separate CONNECT/default privilege review across other databases. Core and Payment still share the old DATABASE_URL in default Compose until the owner gate below is resolved.

**C10 blocker:** current `ticket.service.js#createCancellationIntent` selects Payment FOR UPDATE. PostgreSQL requires UPDATE privilege for this row lock. The restricted profile denies it (42501), intentionally. The negative SQL assertion proves the privilege boundary, not a working cancellation flow. The sanitized evidence explicitly records `C10_PAYMENT_ROW_LOCK` as `BLOCKED` with `deploymentBlocked: true` after the expected denial. A scoped QA PASS must never be read as C10 acceptance. Deliberately revise this assertion only alongside the reviewed C10 ownership redesign and restricted business regressions. Do not grant arbitrary UPDATE or remove the lock just to pass. Role C/D must design and review a signed Payment-owned REST state/refund contract preserving the cancellation/check-in race and recovery, or a strictly reviewed transitional lock interface; then run C10 with real restricted connections. #143's selectPayment also reads amount_vnd and refunded_at; neither is granted to Core on this baseline. Core booking history read exception must ultimately be replaced with an agreed read projection/REST contract. No claim of final SOA isolation.

## Reproducible evidence
Dedicated workflow provisions disposable PG17, validates exact migrated table inventory, tests effective table/column permissions and actual denied SQL, DDL/role escalation, migration metadata, future-table default-deny, allowed history projection. It reruns the existing C06 Payment/Refund/recovery and C08 history suites unchanged in their business assertions, with distinct real Core/Payment connections while setup/inspection/cleanup use migrator. No mocks substituted for HTTP callbacks in the existing integration scenarios. Summary records counts and pass/fail, never credentials. Do not use this test bootstrap against a local working or cloud database. No changes to default deployment/Compose, auth, booking, refund, ticket or notification application code.

## Integrated security matrix (status before new workflow executes)

| Issue #122 / requirement 3.1 | Existing baseline evidence / new gate | Remaining owner gate |
|---|---|---|
| User JWT tamper/expiry/algorithm, refresh reuse/revocation, memory-only token | Existing A08/auth security suites in CI; not new final coverage | A: #109/#110/#111, #132/#133, #139/#140; exact 15 min/secret length/storage, reset/logout/OTP timing and attempts |
| IDOR/RBAC | Existing S05 IDOR/A07 suites; C08 rerun under Core role | A/B/C: complete route-by-route owner/cinema and 404 matrix, C10 |
| SQL injection / XSS | Existing parameterized queries, validation, D08 and D11 escaping checks | B/C/D: complete raw SQL/sort/input/browser sink audit |
| CSRF/CORS | Existing A08/D09 tests | A/D: all cookie endpoints including new reset, actual HTTPS flags |
| DoS/body limit/pagination | Existing D09 limiter and PG timeout; restricted pools have 10s timeout | A/C/D: OTP/reset/hold/check-in abuse, pageSize <=100 across routes, distributed limiter decision |
| Server-to-server | Existing Ed25519 <=60s, API key/HMAC/timestamp/replay and correlation; C06 actual restricted HTTP/Refund tests; D11 receiver tests | C/D: C10 + #155 after merge, real Auth/cancellation callers, notification reconciliation |
| DTO/errors/cache/HTTPS | Existing D09/SSR/Preview tests; #151 merged with exact-HEAD cloud evidence (workflow 48334196144); deployment identity and raw evidence archival remain separate | A/B/C/D: final cross-service DTO/redaction/no-store and unrestricted cloud acceptance |
| Secrets/dependencies | Existing D12 reachable-history/npm audit and runtime scanner; no new credentials in git | D: full final candidate and artifact/log/SPA bundle scan, triage lower findings |
| Service data ownership | New PG role matrix + C06/C08 test; separate Notification receiver in D11 | C/D: C10 lock blocker and REST read model, migrate/seed lifecycle and credential deployment across all services |
| Integrated final acceptance | #99 Phase 1/2 previously verified | All: D11 callers, #99 mandatory flows, S05 final, #118 and full cloud; review all owner findings |

Issue #122 remains open. Role C confirmed the earlier restricted-pool and cleanup concerns were addressed in the review of `c6ea2a0`; Roles A/B/C approved that scoped QA snapshot. Owner D retains C10 as a deployment blocker, with no grant or application change. New synchronized HEAD still requires CI and a valid independent approval. This file records the proposed architecture decision pending review, not a replacement for docs/decisions.md. On merge and final rollout, document the agreed architecture, migrate existing databases with backup and rollback, inject separate URLs only to their intended processes, and verify actual runtime role plus restricted suites on the final integrated candidate. No production privilege revocation performed.
