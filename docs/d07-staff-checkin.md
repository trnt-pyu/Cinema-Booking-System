# D-07 – Staff Ticket Check-in & Audience Management (Issue #39)

## Scope and coordination

- Uses existing D-05 opaque QR (`ctk_v1_…`, SHA-256 hash in DB) and an independent rotatable manual credential (`ctm_v1_` + 32 lowercase hex characters, SHA-256 hash in DB). Ticket UUID is not accepted. A booking reference is NOT a ticket code. Do not expose the manual code in audience listings or public URLs/logs.
- Staff/Manager only. Admin/Customer denied; Role B confirmed matching sidebar visibility to the route and backend in PR #88.
- Authenticate JWT using Role A middleware. Current DB `users.role`, `email_verified` and `staff_assignments` are authoritative; non-null JWT `cinemaId` narrows the allowed cinemas. A-07 owns creating/updating assignments. No changes to Auth or Cinema module.
- Use `bookings.status === confirmed` and `tickets.status === valid`; allow only showtime status `on_sale`, `started`, `completed`. Draft/cancelled return 409 SHOWTIME_NOT_ELIGIBLE without mutation or audit. No new time window is introduced. No change to Booking/Payment/Seat state or schema; C-01 status migration is independent. A future check-in time window requires a separate business decision.
- Lock order: assignment/user authorization, Booking, Ticket, shared Showtime row for status validation. Recheck the selected QR or manual hash after locking. Update Ticket and insert one successful audit in the same transaction. Role C cancellation locks Booking before Ticket. After authorization and eligibility validation, D-07 checks the durable cancellation intent in the same transaction. `refund_pending` and `refunded` return 409 CANCELLATION_IN_PROGRESS without mutation; definitive `failed` allows otherwise valid tickets; completed cancellation is rejected by Booking/Ticket status. Full Cancellation/Payment endpoint E2E remains pending.
- D-07 reuses the merged Role C migration `20261125000100_c02_cancellation_intents.cjs` and shared `assertBookingAllowsCheckin` helper. Migration `20261129000100_d07_manual_credential.cjs` adds a nullable unique `manual_code_hash`. Legacy QR stays valid until authorized rotation; legacy UUID is rejected and verified D-06 lookup issues both new credentials. Deploy migration before new application code. `ticket_checkins` existing fields: ticket_id, staff_user_id, result, created_at. Failed requests do not write success audit or mutate Ticket.
- Audience lists all issued tickets for the selected showtime (including cancelled), only seat label, status, checkedInAt. No guest PII or raw QR. Showtime selector is scoped to assigned cinemas and eligible statuses only; direct audience lookup retains cinema-scoped historical access. Check-in refreshes attendees only and preserves selected showtime and attendee page; manual refresh updates both lists without removing existing data during same-page loading or transient errors. The UI labels retained data as stale and offers retry; authorization failures do not retain the denied list. Page defaults 1 / 20, max limit 100.
- Camera uses jsQR (lazy import); browser secure context (localhost or HTTPS) and permission required. Camera stops on decode, close, unmount. Confirm before sending. Manual code works without camera.
- UI uses the shared AuthProvider (`useAuth`) and Role B error parser, no second AuthProvider. A 401 for the current access token triggers shared logout; a late 401 for a superseded token does not log out the newer session. No automatic replay of check-in POST. A-06 (#80) is merged. Use the official Login UI with isolated seed accounts. #89 cookie sessions are merged; browser login, scheduled refresh, continued check-in and logout were verified on the integrated branch. A-07 assignment management verification remains pending.

## Sequence

```mermaid
sequenceDiagram
    actor Staff
    participant UI
    participant API
    participant DB
    Staff->>UI: Scan QR or enter ticket code
    UI->>API: POST /tickets/check-in + JWT
    API->>DB: Verify user and staff assignments
    API->>DB: Lock Booking then Ticket
    API->>DB: Recheck credential hash, status, cinema and active cancellation intent
    alt authorized and valid
        API->>DB: valid to used + audit (atomic)
        API-->>UI: 200 used
    else rejected
        API-->>UI: 400/401/403/404/409
    end
    UI->>API: GET /showtimes/:id/attendees
    API-->>UI: Scoped pagination
```

## Tests and evidence

No result is claimed by this document until executed in the actual repository. Record commit SHA and test outputs after execution. Do not commit QA credentials, raw QR, bearer tokens, DB URLs/passwords, or customer information.

| Case                                              | Expected                                      |
| ------------------------------------------------- | --------------------------------------------- |
| Staff assigned to cinema A                        | HTTP 200; ticket used; one audit              |
| Retry or concurrent requests                      | HTTP 409; exactly one success audit           |
| Staff from B; forged cinemaId; revoked assignment | HTTP 403; no mutation                         |
| Missing/forged JWT                                | HTTP 401                                      |
| Customer/admin                                    | HTTP 403 (staff/manager scope only)           |
| Invalid/old QR, old manual code, unknown ticket                    | HTTP 404                                      |
| Cancelled ticket/non-confirmed Booking            | HTTP 409                                      |
| Audience pagination                               | correct totals, seat/status/time only         |
| Camera allowed, denied, stopped                   | QR populated, manual fallback, tracks stopped |
| 360px, 768px, 1280px and keyboard                 | usable without unintended horizontal overflow |

Evidence suggested: test summary (no secret), check-in success + audience status, duplicate denial, wrong-cinema denial, camera scan after field cleared/QR hidden, mobile 360px. Use synthetic QA only. Integrated browser QA uses merged A-06/#89; the D-06 #85 hotfix regression passed. A-07 assignment management and full Cancellation/Payment endpoint E2E remain pending.

Google Docs: [Project documentation](https://docs.google.com/document/d/1LoCRUcsI3rrAAoSOoTdPWV5K61aetstnnOWc9O-pVno/edit?usp=sharing), tabs 04, 07, 08.

## Local isolated QA (PowerShell from repository root)

Use a separate Compose project, fresh volumes and ports. Do not run seed against `cinema_dev` or production. Set the following shell variables, not committed config:

```powershell
$env:POSTGRES_DB = 'cinema_d07_qa'
$env:POSTGRES_USER = 'cinema'
$env:POSTGRES_PASSWORD = 'cinema_d07_local_only'
$env:DB_PORT = '5447'
$env:BACKEND_PORT = '3075'
$env:FRONTEND_PORT = '5575'
$env:AUTH_JWT_SECRET = ([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))
$override = Join-Path $env:TEMP 'cinema-d07-qa.yml'
@'
services:
  backend:
    environment:
      AUTH_JWT_SECRET: ${AUTH_JWT_SECRET:?set local QA secret}
    command: sh -c "npm run db:migrate && npm run dev"
'@ | Set-Content -Encoding ascii $override
$d07 = @('-p','cinema-d07-qa','-f','docker-compose.yml','-f',$override)
docker compose @d07 up -d --build
docker compose @d07 ps
```

After readiness returns 200 at `http://localhost:3075/api/v1/ready`, verify the database pathname is `/cinema_d07_qa`, then seed:

```powershell
docker compose @d07 exec -T backend node -e "console.log(new URL(process.env.DATABASE_URL).pathname)"
docker compose @d07 exec -T backend node scripts/d07-seed-qa.mjs
```

Fixture output contains private local test credentials and manual codes; do not capture it as evidence. Camera QR image exists only inside the QA container (`/tmp/d07-qa.png`). Copy to a temporary directory, not the repo:

```powershell
docker compose @d07 cp backend:/tmp/d07-qa.png "$env:TEMP/d07-qa.png"
```

Open `http://localhost:5575/login` and authenticate using the Staff seed email and password. Navigate to `/admin/checkin` through the UI; do not inject a token in DevTools. Seed accounts are QA-only and do not replace A-07 acceptance.

### PostgreSQL integration

Create `cinema_test` inside the same isolated QA Postgres container if missing (never in production). Run migration and tests against it, separately from manual fixtures:

```powershell
docker compose @d07 exec -T db psql -U cinema -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'cinema_test'"
# Only if the preceding query succeeds and returns no 1:
docker compose @d07 exec -T db createdb -U cinema cinema_test
$testUrl = 'postgres://cinema:cinema_d07_local_only@db:5432/cinema_test'
docker compose @d07 exec -T -e "DATABASE_URL=$testUrl" backend npm run db:migrate
docker compose @d07 exec -T -e "DATABASE_URL=$testUrl" -e "TEST_DATABASE_URL=$testUrl" -e "FRONTEND_ORIGIN=http://localhost:5173" backend node --test tests/integration/ticket.checkin-check.mjs
docker compose @d07 exec -T -e "DATABASE_URL=$testUrl" -e "TEST_DATABASE_URL=$testUrl" -e "FRONTEND_ORIGIN=http://localhost:5173" backend npm run test:integration
docker compose @d07 exec -T -e "DATABASE_URL=$testUrl" -e "TEST_DATABASE_URL=$testUrl" -e "FRONTEND_ORIGIN=http://localhost:5173" backend npm run test:d06:integration
```

Stop only the D-07 QA project with `docker compose @d07 down`. Remove the QA image from the temporary folder. No `down -v` is required; never delete other projects' volumes.

## Local QA Results – 24/11/2026

Testing was performed using an isolated PostgreSQL QA environment.

| Verification                            | Result                                 |
| --------------------------------------- | -------------------------------------- |
| Backend unit tests                      | PASS – 141/141                         |
| Frontend unit tests                     | PASS – 48/48                           |
| D-07 PostgreSQL integration             | PASS – 9/9                             |
| Full PostgreSQL integration             | PASS – 21/21                           |
| D-06 regression                         | PASS – 1/1                             |
| Manual ticket check-in                  | PASS                                   |
| Duplicate check-in prevention           | PASS                                   |
| Concurrent check-in prevention          | PASS                                   |
| Cinema-scoped authorization             | PASS                                   |
| Revoked staff assignment                | PASS                                   |
| Cancelled ticket rejection              | PASS                                   |
| QR verification and rotation at backend | PASS                                   |
| Audience pagination and privacy         | PASS                                   |
| Responsive layout                       | Verified on mobile, tablet and desktop |
| Keyboard accessibility                  | PASS – Manual QA                       |
| Camera unavailable fallback             | PASS                                   |
| Physical camera QR scanning             | Not tested in original local run       |

The full PostgreSQL integration suite includes D-07 tests.

Physical camera was independently reported PASS (6/6) by [Role B](https://github.com/trnt-pyu/Cinema-Booking-System/pull/88#issuecomment-7131813391), Chrome/Edge on localhost:5173, isolated cinema_d07_qa, 24/11/2026. Exact tested commit and inverted QR coverage are unconfirmed; this is historical reviewer evidence, not a new integrated-commit run.

The results above are historical, before the Role B follow-up. Auth UI evidence has since been added; Browser login/refresh/check-in/logout and the merged D-06 hotfix regression are verified locally. Full Staff assignment management and Booking Cancellation endpoint E2E remain pending.

## Role B follow-up verification

- [x] PostgreSQL regression: draft/cancelled rejected for QR/manual, no success audit; on_sale/started/completed appear in selector and successful check-ins are covered.
- [x] UI regression: admin navigation hidden, Staff/Manager navigation visible; attendee refresh preserves page and selection.
- [x] Physical camera QA on a supported device (not covered by automated tests).

Record actual results and commit in the evidence index; do not reuse historical PASS counts for the new commit.

Evidence: [D-07 QA Evidence](evidence/D-07/README.md).

## Post-review Verification

Verified commit: `93913f0`

| Test Suite                     | Result       |
| ------------------------------ | ------------ |
| Backend Unit Tests             | 143/143 PASS |
| Frontend Unit Tests            | 64/64 PASS   |
| PostgreSQL Integration         | 22/22 PASS   |
| D-06 PostgreSQL Integration    | 1/1 PASS     |
| Physical Camera QR QA (Role B) | 6/6 PASS     |
| CI & Docker Compose Smoke Test | PASS         |

Physical camera QA was reported by Role B; the exact tested commit remains unconfirmed.

Cancellation integration and final cross-role E2E acceptance remain pending.

Detailed verification results and evidence: [D-07 QA Evidence](evidence/D-07/README.md).

## Main integration follow-up

- Reuse #89 AuthProvider and cookie contract; no second AuthProvider or token injection. Browser F5 loses the in-memory session by current design; scheduled refresh is distinct from F5.
- Reuse #90 cancellation persistence/helper; no changes to D-06 lookup/QR rotation. The D-07 integration test also verifies that D-06 can rotate a QR while cancellation is pending, but the fresh QR cannot be checked in until a definitive refund failure reopens admission.
- D-06 security hotfix #85, shared dialog #79, route lazy loading #81 and SeatMap #92 are included in the reviewed main snapshot. Verify their regression on the integrated branch; do not overwrite their code.
- [x] Local PostgreSQL D-07 API regression (including intent/check-in race).
- [ ] Integrated GitHub CI on the pushed commit.
- [x] Browser login, automatic refresh, continued check-in and logout on integrated branch.
- [ ] A-07 assignment management E2E after implementation.
- [ ] Full Cancellation/Payment E2E after endpoint implementation.
- [x] D-06 #85 merged into main and its updated PostgreSQL regression passed on the integrated D-07 branch.
- [ ] Reviewer sign-off on the integrated commit.

### Local integrated QA — 28/11/2026

Tested source commit `edf74b980c9fa4ec92be53b79101701a845ace30`, tree `a08210f0e3eb381a5af023ef95603fcb126dd938`, integrated main `b99d852d8dce434fab8f7eebef0a60c1ec8a14ad`: 11/11 local regression command groups PASS, including D-07 cancellation guard/concurrency, Auth Cookie integration and D-06 security regression. Browser screenshots show Staff login, scheduled refresh HTTP 200, subsequent A2 check-in HTTP 200, and logout HTTP 200 returning to the login screen. Cookie attributes and revocation are verified by integration tests; the screenshots do not independently establish cookie attributes or direct post-logout protected-route navigation. See [D-07 evidence index](evidence/D-07/README.md) and [local regression report](evidence/D-07/22-integrated-regression.json). Final CI, A-07 assignment-management E2E, full Cancellation/Payment endpoint E2E, and reviewer sign-off remain separate pending checks.
