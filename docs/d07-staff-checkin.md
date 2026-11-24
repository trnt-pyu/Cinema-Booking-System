# D-07 – Staff Ticket Check-in & Audience Management (Issue #39)

## Scope and coordination

- Uses existing D-05 opaque QR (`ctk_v1_…`, SHA-256 hash in DB) and the existing Ticket UUID as the manual ticket code. A booking reference is NOT a ticket code. Do not expose the manual code in audience listings or public URLs/logs.
- Staff/Manager only. Admin/Customer denied; Role B confirmed matching sidebar visibility to the route and backend in PR #88.
- Authenticate JWT using Role A middleware. Current DB `users.role`, `email_verified` and `staff_assignments` are authoritative; non-null JWT `cinemaId` narrows the allowed cinemas. A-07 owns creating/updating assignments. No changes to Auth or Cinema module.
- Use `bookings.status === confirmed` and `tickets.status === valid`; allow only showtime status `on_sale`, `started`, `completed`. Draft/cancelled return 409 SHOWTIME_NOT_ELIGIBLE without mutation or audit. No new time window is introduced. No change to Booking/Payment/Seat state or schema; C-01 status migration is independent. No new check-in time window is assumed (requires business decision if needed).
- Lock order: assignment/user authorization, Booking, Ticket, shared Showtime row for status validation. Recheck QR hash after locking. Update Ticket and insert one successful audit in the same transaction. Role C cancellation must lock Booking before Ticket and reject used tickets; integration sign-off remains pending until implemented.
- No schema migration required. `ticket_checkins` existing fields: ticket_id, staff_user_id, result, created_at. Failed requests do not write success audit or mutate Ticket.
- Audience lists all issued tickets for the selected showtime (including cancelled), only seat label, status, checkedInAt. No guest PII or raw QR. Showtime selector is scoped to assigned cinemas and eligible statuses only; direct audience lookup retains cinema-scoped historical access. Check-in refreshes attendees only and preserves selected showtime and attendee page; manual refresh updates both lists without removing existing data during same-page loading. Page defaults 1 / 20, max limit 100.
- Camera uses jsQR (lazy import); browser secure context (localhost or HTTPS) and permission required. Camera stops on decode, close, unmount. Confirm before sending. Manual code works without camera.
- UI reuses Role A/B token helper, no second AuthProvider. A-06 (#80) is merged. Use the official Login UI with isolated seed accounts. Final E2E with #89 cookie sessions and A-07 assignment management remains pending.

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
    API->>DB: Recheck QR, status, cinema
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
| Invalid/old QR, unknown ticket                    | HTTP 404                                      |
| Cancelled ticket/non-confirmed Booking            | HTTP 409                                      |
| Audience pagination                               | correct totals, seat/status/time only         |
| Camera allowed, denied, stopped                   | QR populated, manual fallback, tracks stopped |
| 360px, 768px, 1280px and keyboard                 | usable without unintended horizontal overflow |

Evidence suggested: test summary (no secret), check-in success + audience status, duplicate denial, wrong-cinema denial, camera scan after field cleared/QR hidden, mobile 360px. Use synthetic QA only. Combined branch E2E with A-06/A-07/D-06 and C cancellation is pending until those branches are available.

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
docker compose @d07 exec -T -e "DATABASE_URL=$testUrl" -e "TEST_DATABASE_URL=$testUrl" backend node --test tests/integration/ticket.checkin-check.mjs
docker compose @d07 exec -T -e "DATABASE_URL=$testUrl" -e "TEST_DATABASE_URL=$testUrl" backend npm run test:integration
docker compose @d07 exec -T -e "DATABASE_URL=$testUrl" -e "TEST_DATABASE_URL=$testUrl" backend npm run test:d06:integration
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
| Physical camera QR scanning             | PASS                                   |

The full PostgreSQL integration suite includes D-07 tests.

Physical camera scanning requires additional verification on a device with a supported camera. Backend QR verification and manual ticket entry have been successfully tested.

The results above are historical, before the Role B follow-up. Auth UI evidence has since been added; final cross-role E2E remains subject to #89, Staff assignment management, D-06 hotfix and Booking Cancellation.

## Role B follow-up verification

- [x] PostgreSQL regression: draft/cancelled rejected for QR/manual, no success audit; on_sale/started/completed accepted.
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
