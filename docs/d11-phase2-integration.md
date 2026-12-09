# D11 Phase 2 — integration preparation (proposal, not acceptance)

Refs #121, #155, #132, #133, #143, #147, #156, #99.

Reviewed input snapshots: D11 68198c7; registration cf68a97; password reset 692e07d (stacked on registration); cancellation cf1261b; customer history 3ccc3bd; restricted roles c6ea2a0. No owner branch is changed by this preparation. Recheck the final merged source and contract before wiring. This is not an approval of the proposed new endpoints or Auth compensation protocol.

## Implemented in this scoped PR

- Reusable Core recovery worker prevents overlapping ticks, stops scheduling on shutdown and drains the actual active task. Extend Core shutdown to stop workers before HTTP close, wait for all delivery/recovery drains (including if one fails), and destroy the DB once. Existing #155 behavior is preserved when no workers are supplied.
- Eight native regression scenarios: overlap/stop/drain, recovery after error, combined shutdown with failed delivery, invalid timer bounds and async reporter, stop failure isolation, HTTP close failure, idle-close failure, and actual loopback HTTP request plus active recovery. Error handling waits for every drain; a failed HTTP close leaves the DB available because request completion is unproven, reports shutdown failure, and requires supervisor recovery. Successful HTTP close permits exactly one DB destroy after the drains settle.
- The helper is not wired to C10 yet; its server timer ownership and actual shutdown budget must be integrated after #143 and #155 merge. If a startup recovery run is required, admit it through the same worker overlap/stop/drain gate (no separate untracked recovery promise). The current Core shutdown does not impose an internal HTTP deadline; the Notification overlay provides 45s stop grace, not a guarantee of graceful completion. A supervisor may terminate a stalled process after its configured grace period; never destroy the DB solely because the deadline expired. Verify bounded process-level shutdown and recovery semantics before deploying integrated workers. Never destroy the shared DB while recovery is still active. A forced termination or timeout requires explicit recovery semantics, not a false graceful-success claim.

### Follow-up review hardening

Timer handles may be absent in an injected scheduler; missing configuration fails explicitly. Drain waits for asynchronous error reporting and admitted recovery even if timer cancellation fails. Multiple shutdown failures are aggregated with only a safe count and HTTP-closed boolean in logs. The existing Notification OpenAPI operations now reuse six signed-envelope header components and nine response components without changing their resolved definitions. Parity tests resolve strict local references and validate required headers, response codes, cache and retry policy.

## Owner decisions required before application changes

| Owner | Work and constraints |
|---|---|
| A (#132/#133) | Move registration verification delivery out of the transaction. Persist source token UUID/hash/actual expiry; serialize issuance, replacement and redemption on user row. Decide compensation for new Customer, repeated Customer, and Admin-created Staff separately. A failed/late send cannot overwrite newer credentials or undo verification; preserve attempt history, role isolation and uniform public responses (including SMTP/REST outage). #133 already sends after commit; pass actual token ID/expiry and retain failed attempts as used; do not invalidate the earlier delivered link on a failed replacement. |
| A/B/D | Review proposed separate send-password-reset and send-account-exists operations/scopes. Do not overload six-digit OTP DTO. Password reset carries email, raw base64url token and actual expiry (30 min policy), with stable persisted token UUID in envelope; build fragment URL from trusted deployment origin, never arbitrary caller URL. Account-exists notice carries email only; agree stable event/attempt ID and recipient quota before enabling. No plaintext token/OTP in DB, logs, receipts, artifacts, or queue. Existing three endpoints remain unchanged until reviewed extension. |
| C (#143) | Reuse existing completed-intent atomic claim and signed cancellation adapter. Pass intent UUID, actual completed_at and authoritative email/movie/reference/refund amount; preserve booking→ticket lock order and stable refund key. No mail on pending/failed refund, no blind retry or rollback after completed refund. Use app composition-root adapter for both request and recovery paths; unify D11_NOTIFICATION_URL / legacy NOTIFICATION_SERVICE_URL with an explicit fail-closed compatibility policy, never silent SMTP fallback. |
| D/B/C | Resolve app.js, server.js, ticket.lookup.service.js and shared docs semantically after merges. Preserve D06 OTP recovery and C10 check-in guard, separate refund/notification workers and shutdown drain. Keep #156 grants unchanged: restricted C10 Payment lock/extra-column access still needs separately reviewed ADR-016. |

Public registration failure handling requires explicit approval: in cf68a97, sendVerificationCode is awaited inside deliverVerificationCode(trx, ...) and errors return NOTIFICATION_UNAVAILABLE; some quota/role paths skip delivery. Test equal public outcomes for eligible/ineligible accounts during outage instead of assuming all valid requests always return 202. Admin Staff provisioning has a distinct authenticated contract; avoid treating it as public registration.

## Acceptance after owner changes

- Real Core → signed Notification → isolated PostgreSQL receipt → Mailpit registration and Staff verification, account-exists and password reset, replacement races, quota/cooldown and outage semantics.
- C10 Customer/Guest successful full refund → one cancellation email; pending/failed → none; request/worker concurrency, exact replay and ambiguous outcomes. Check authoritative completion time and amount.
- Joint shutdown while refund and notification workers and Ticket delivery are active; no new ticks, DB closes once after drains. Verify actual process SIGTERM within documented Compose grace budget.
- Update OpenAPI strict schemas/security/error matrix and parity tests together with every agreed new operation. Verify no secrets, no direct Notification business DB access, no public internal routes.
- Re-run all original CI regressions, actual three-service Compose and Mailpit on combined final candidate. #99 business Playwright and #156 restricted rollout remain separate gates. Keep #121 open.

## Integration order

Decision (2026-12-09): use #157 → #155 → main as the single D11 integration path. Reviewed #157 (`8ef05ce`) merged into the #155 feature branch at `fe70c60`, bringing the HTTP shutdown race fix and recovery preparation together; no separate cherry-pick or retarget is needed. The combined #155 candidate must be synchronized with current main, pass fresh CI and obtain valid independent approval before merging to main. #132 before #133; #143 scoped shared-DB integration when approved. Independent branches can merge in parallel if all gates pass. Subsequent owner integration must preserve all source changes and resolve shared files. No production rollout or branch-protection bypass.
