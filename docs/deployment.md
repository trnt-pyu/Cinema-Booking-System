# Deployment – Development & Cloud Staging (D-02 / D-08)

## D13 local/demo entrypoint (current candidate)

Use Docker Compose 2.24.4+ and `docker compose up --build -d --wait` from the repo root. The automatic override starts `demo-secrets` (network none), two DBs with generated per-DB password files, one-shot `bootstrap` using the reviewed D12 table inventory, non-owner Core/Payment/Notification runtime logins and the frontend. No runtime uses a bootstrap/migrator login. Runtime credentials are per-service read-only volumes and never supplied to frontend. Default project `cinema-demo` is distinct from the legacy `cinema-foundation` volumes; never point local bootstrap at existing cloud DBs.

Host loopback: frontend 5173, Core 3000, Payment 3001, Mailpit UI 8025. Notification REST, SMTP and both DBs stay private. Sample catalog seed is on by default; set `D13_DEMO_SEED=0` to skip inserts (does not delete existing rows). B12 adds reviewed catalog seed files only through the explicit registry. Local catalog reruns are idempotent; run `docker compose stop frontend backend payment-service notification-service`, then `docker compose run --rm --no-deps bootstrap`, then `docker compose up -d --wait` for deliberate rerun of the current local image. Rebuild first for source changes. Never run migrations/seed in restricted runtime containers. `docker compose down` preserves named volumes; `down -v` destructively removes demo DBs and keys. Recover credential-volume loss by restoring the matching local data/key volumes, not by resetting live passwords automatically.

The historical baseline below is selected explicitly with `docker compose -f docker-compose.yml`; D11/D12 acceptance retains the existing explicit notification/restricted overlays and reviewed provisioned credentials. Native mode uses legacy loopback DB, not the demo private DB. The D08 cloud preview remains read-only; final three-service cloud deployment, secrets and provider approval belong to D10. D13 does not enable public Auth/writes or waive cloud/release acceptance.

### D13 rate-limit deployment boundary

The bounded express-rate-limit store (`backend/src/middleware/bounded-rate-store.js`) is an in-memory, per-process Map; "shared" refers to middleware within a process, not shared state between services or replicas. Each protected runtime must remain single-instance (one process/worker per service) for the documented quotas. Restarts reset these in-memory counters; durable account throttling remains separate. Do not scale Core, Payment or Notification horizontally or run clustered workers under this policy. Before any multi-replica release, configure and review a shared atomic rate-limit store with equivalent keys, expiry, bounded capacity, fail-closed behavior and cross-replica/restart tests, and confirm trusted ingress and actual client IP. No distributed rate-limiting implementation or production rollout is claimed by D13. D10 owns release verification.

## Historical D02/D08 scope and status

The local Docker Compose stack runs the React SPA, Core Service, Payment Service and PostgreSQL 17 in a shared development environment. D-08 separately provides a same-origin staging image for the React SPA and Core Express API with PostgreSQL 17; that staging image does not yet deploy Payment or Notification. The repository's existing email integration remains SMTP inside Core, and the planned Notification split must not be reported as deployed. Booking/Payment, check-in and cross-role changes must pass integration as they merge. Render Free and PostgreSQL 17 were provisioned for the recorded preview; formal team sign-off on the provider/plan is not independently confirmed here.

**Staging mode:** `preview` by default, permitting reviewed public catalog reads, C-03 public seat snapshots (GET/HEAD), health and readiness only. Auth, ticket lookup, admin writes and other APIs are blocked until reviewed for public staging. This initial D-08 implementation accepts only `preview`. Opening protected and write APIs requires a separately reviewed deployment change after Auth/OTP, proxy/IP rate-limit validation, SMTP safety and team approval. Internal `/internal/*` endpoints are always blocked from the public server. Synthetic data only, no real customer or payment data. The Swagger UI is read-only and describes the full planned API, not a guarantee all endpoints are implemented.

## 1. Architecture

```mermaid
flowchart LR
  B[Browser HTTPS] --> R[Render TLS endpoint]
  R --> W[Single staging Docker web service]
  W --> F[React static dist + SPA fallback]
  W --> C[Existing Core Express API /api/v1]
  W --> S[Read-only Swagger UI /docs/]
  C --> P[Render PostgreSQL 17 private connection]
  C -. SMTP when approved .-> M[Approved test SMTP provider]
```

Render terminates HTTPS, the Docker web service binds `0.0.0.0:$PORT`. The SPA uses `/api/v1` and no development proxy or cross-origin cookie setup is needed. `deploy/staging/Dockerfile` is multi-stage and reuses both package locks; development Dockerfiles and `docker-compose.yml` are unchanged. No new dependencies are added to Role A/B/C application lockfiles. Swagger UI and YAML parser have a dedicated package.json and package-lock.json under deploy/staging/swagger-deps; the Docker build uses npm ci. All three Node stages use node:22.22.0-alpine. Swagger's served JSON is generated from `docs/openapi.yaml` at build time with a relative server URL; the tracked OpenAPI is not modified.

## 2. Legacy development (S-02; explicit base file only)

The existing Compose runs `frontend`, `backend`, `payment-service` and `db`. The S-02 `notification-service` remains a target architecture service; do not run placeholder service commands for it.

The actual development Compose project is **cinema-foundation**. These are the defaults in docker-compose.yml and .env.example; they bind to loopback on the host.

| Service | Container port | Host port | Persistent storage |
|---|---:|---:|---|
| db (PostgreSQL 17) | 5432 | 5433 | postgres_data -> /var/lib/postgresql/data |
| backend (Core Express) | 3000 | 3000 | backend_node_modules -> /app/node_modules; source bind mount |
| payment-service (Payment Express) | 3001 | 3001 | payment_node_modules -> /app/node_modules; source bind mount |
| frontend (Vite SPA) | 5173 | 5173 | frontend_node_modules -> /app/node_modules; source bind mount |

| Root .env key | Local default / purpose |
|---|---|
| POSTGRES_DB | cinema_dev |
| POSTGRES_USER | cinema |
| POSTGRES_PASSWORD | development-only password from .env.example; never reuse on cloud |
| DB_PORT | 5433 |
| BACKEND_PORT | 3000 |
| PAYMENT_PORT | 3001 |
| FRONTEND_PORT | 5173 |
| BOOKING_ACCESS_TOKEN_SECRET | shared by Core and Payment; at least 32 bytes |
| INTERNAL_API_KEY | shared by Core and Payment |
| INTERNAL_HMAC_SECRET | signs internal requests; at least 32 bytes |
| PAYMENT_SIMULATOR_ENABLED | local/demo only; disable in production |

The Compose services construct DATABASE_URL from the DB settings and host db:5432; FRONTEND_ORIGIN follows FRONTEND_PORT. The frontend uses `API_PROXY_TARGET=http://backend:3000`, `PAYMENT_API_PROXY_TARGET=http://payment-service:3001` and `VITE_API_BASE_URL=/api/v1` on the Compose default network. Payment uses `CORE_SERVICE_URL=http://backend:3000`. Internal `/internal/v1/*` calls use the API key and HMAC secrets with signed raw request bodies, bounded timestamps and replay receipts. For standalone backend use `backend/.env.example`, DATABASE_URL pointing to localhost:5433, exact FRONTEND_ORIGIN, separate AUTH_JWT_SECRET and AUTH_VERIFICATION_PEPPER, optional JWT issuer/audience, approved SMTP settings and all module-required runtime secrets. Never commit actual env files. Compose does not automatically forward arbitrary host secrets; review service environment before Auth testing.

S-02 target architecture retains Core (3000), Payment (3001), Notification (3002), frontend (5173) and PostgreSQL (5432). Future independent services use private networking and reviewed service-discovery/internal authentication configuration; they are not running services in the current Compose file. Do not use fictional service names for current commands or hardcode internal API keys.

### C-10 Notification overlay

Cancellation gửi thông báo chỉ sau khi transaction hủy/refund đã commit. Khi dùng
`docker-compose.notification.yml`, Core gọi endpoint D11 qua URL nội bộ và dùng cùng
event ID ổn định của cancellation intent. Lỗi/timeout D11 chỉ chuyển outbox sang
`unknown`; Booking/Payment/Ticket/Seat đã hoàn tất không bị rollback.

```powershell
docker compose -f docker-compose.yml -f docker-compose.notification.yml up --build
```

Overlay yêu cầu các biến D11 và D12 có trong `.env` local theo
`.env.example`; không commit private key hoặc secret. Mailpit UI chỉ bind loopback.

From repository root (PowerShell, only in an approved development worktree):

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose exec -T backend npm run db:migrate
docker compose exec -T backend npm run db:seed
Invoke-RestMethod http://localhost:3000/api/v1/health
Invoke-RestMethod http://localhost:3000/api/v1/ready
Invoke-RestMethod http://localhost:3000/api/v1/movies
```

The backend startup already runs migrations and seed; the explicit commands above verify repeatability. Run only against the approved dev database. To check persistence, record a query before restart and compare after restart, using the configured POSTGRES_USER/POSTGRES_DB (defaults shown):

```powershell
$before = docker compose exec -T db psql -U cinema -d cinema_dev -tAc 'SELECT COUNT(*) FROM movies'
docker compose restart db backend
# Wait until /api/v1/ready is healthy, then:
$after = docker compose exec -T db psql -U cinema -d cinema_dev -tAc 'SELECT COUNT(*) FROM movies'
if ($before -ne $after) { throw 'Movie count changed after restart' }
```

Local endpoints include the frontend at `http://localhost:5173`, Core health at `http://localhost:3000/api/v1/health`, Core readiness at `http://localhost:3000/api/v1/ready`, and Payment health at `http://localhost:3001/api/v1/health`. Use `docker compose logs --tail=60 backend payment-service` for troubleshooting (redact secrets). Stop with `docker compose down`, never `down -v` on a shared dev database. Movie count is a basic dev smoke check, not the full D-08 snapshot test. D-02 evidence and workflow remain unchanged; never run dev seed against cloud.

## 3. Isolated production-image rehearsal

Windows PowerShell, repository root:

```powershell
# Stage the source changes first; choose a fresh path outside the repository.
node deploy/staging/local-qa.mjs "$env:TEMP/d08-local-smoke.txt"
```

The review QA runner creates a fresh random Compose project, a temporary environment file outside the repository, a loopback-only free port and a fresh PostgreSQL volume. It never reads or overwrites the existing `.env.staging`. It verifies configuration, builds the production image, tests migration/seed and PostgreSQL operations, runs expanded HTTP checks at each of three phases, and verifies the full tracked row snapshot after web-only and web+database container recreation with seed disabled and verify-only migration mode. It removes only its own disposable Compose resources and temporary environment. A PASS report is written outside the repository only after all checks and cleanup succeed. On failure use a fresh report path; inspect the exact project named in output before any manual cleanup. For manual startup (without the complete report):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File deploy/staging/New-D08LocalEnv.ps1
$d08 = @('--env-file','.env.staging','-f','docker-compose.staging.yml','-p','cinema-d08-local')
docker compose @d08 up -d --build --wait --wait-timeout 180
node deploy/staging/smoke.mjs http://localhost:5580
```

If `.env.staging` already exists, keep it; do not generate a different DB password for an existing volume. The DB is `cinema_staging`, private to the Compose project, and only the web port 5580 binds to loopback. Local QA refuses other DB names; cloud requires an explicit matching dedicated STAGING_DB_NAME (default cinema_staging), a valid origin and distinct secrets. Local seed is explicitly enabled in the ignored `.env.staging`, reuses existing catalog seeds, and may be set to false after a successful seed. No dev source mounts or Vite dev server. Stop with `docker compose @d08 down`; no `-v` except disposable CI runner. `docker compose @d08 logs --tail=60 web` for errors; inspect/redact before sharing. Do not print the full Compose config, `.env.staging` or environment.

## 4. Render manual setup

1. Obtain team approval of Render plan. Use a distinct project/environment named staging; only approved team members have dashboard access.
2. Create Render Postgres: version 17, database **cinema_staging**, same region as web service. Use a strong generated password. Remove external IP allowlist entries (no external access). Copy Internal Database URL only into web service secret `DATABASE_URL`. Never place it in screenshots or logs. Do not reuse dev/test/prod DB.
3. Create Web Service from private GitHub repo; grant Render access to only this repository. Select reviewed D-08 branch for first preview (switch to main after merge). Runtime Docker, root directory blank, build context `.`, Dockerfile Path `deploy/staging/Dockerfile`, Docker Command blank. Health Check Path `/api/v1/ready`; disable auto-deploy to choose CI-passing commits manually. Same region as PostgreSQL. Render assigns public HTTPS URL and `PORT`.
4. Configure environment variables below before deployment. `FRONTEND_ORIGIN` can be omitted when Render sets `RENDER_EXTERNAL_URL`; otherwise set exact assigned HTTPS origin without trailing slash. Do not use localhost on cloud. No secrets in frontend `VITE_*` variables or Docker build arguments. Do not set `STAGING_LOCAL=true` in Render.
5. First deploy with `STAGING_SEED_DEMO=true` for this dedicated empty demo DB. Startup connects, runs Knex migrations, then catalog seed. Check sanitized log messages. After seed success change flag to `false` and redeploy; future restarts default to migration auto mode but do not seed. Only the two reviewed catalog scripts are allowlisted; both execute in one transaction. Check health and catalog again. Do not add destructive seed scripts; review future migrations for backward compatibility before deploy.
6. Run smoke command from local terminal against the real HTTPS origin. Record exact deployed commit, URL, date and output in evidence. Check Swagger in browser, public movie catalog and hard refresh `/movies`. Do not claim auth/OTP/check-in while in preview mode. On initial provisioning, Render can start a deploy immediately; ensure all required runtime variables are configured first. Render supplies environment variables as Docker build arguments automatically, but this Dockerfile does not declare or consume secret build arguments.

| Server environment | Purpose |
|---|---|
| `NODE_ENV=production` | Production runtime |
| `DATABASE_URL` | Internal URL targeting the dedicated staging database (secret) |
| `STAGING_DB_NAME` | Exact managed staging database name; defaults to cinema_staging; local stays cinema_staging |
| `AUTH_JWT_SECRET` | Random 32+ byte secret |
| `AUTH_VERIFICATION_PEPPER` | Different random 32+ byte secret |
| `TICKET_LOOKUP_SECRET` | Different random 32+ byte secret |
| `STAGING_MODE=preview` | Safe initial public preview |
| `STAGING_SEED_DEMO` | `true` once, then `false` |
| `STAGING_MIGRATION_MODE` | `auto` (existing preview default) or `verify` (fail closed if metadata is absent or migrations are pending; use after an explicit migration job) |
| `FRONTEND_ORIGIN` | Exact HTTPS origin or Render-provided `RENDER_EXTERNAL_URL` |
| `PORT` | Render-managed, fallback 3000 locally |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional approved test SMTP, backend only, not set for preview |

Render Free is appropriate only for a limited preview: database expires after 30 days, web service may sleep, SMTP ports 25/465/587 are blocked. Confirm current plan, time window and cost before provisioning; upgrade or use approved alternative for email and stable demo. Never use Mailpit's public unauthenticated inbox or real customer addresses. External DB connectivity stays disabled. References: https://render.com/docs/docker ; https://render.com/docs/free ; https://render.com/docs/postgresql-creating-connecting ; https://render.com/docs/deploys .

## 5. URLs and evidence

Initial preview origin reported in PR #97: `https://cinema-booking-staging.onrender.com` (source `a7990c4`; see README). The review runtime `ff75ebe473e8410bf21e0e550989cc02cb194bd0` was redeployed and observed Live on 2026-11-29. Cloud smoke 28/28 and header checks 8/8 passed, the six-movie catalog was unchanged, and PostgreSQL external access was blocked. See [final cloud evidence](evidence/D-08/role-b-review/cloud-final/README.md). The PR merge candidate was tested separately by CI; neither result establishes full business E2E acceptance. Frontend `/`, API `/api/v1/health`, readiness `/api/v1/ready`, Swagger `/docs/`, derived OpenAPI `/openapi.json`. Frontend and API deliberately share one origin. Run `node deploy/staging/smoke.mjs <https-origin>`; it checks real DB readiness and nonempty movie API, SPA refresh, Swagger assets/spec, headers, missing asset, internal-route protection, and preview write gate. The script only verifies preview mode and does not replace Auth/OTP/check-in E2E.

Check browser DevTools Network that movies request is same origin `/api/v1/movies` and response JSON; startup scans SPA and Swagger static files for configured secret literals and rejects forbidden public `.env`, `.map`, `.pem`, `.key` files. Check the sanitized `D08: public bundle check passed` log and the smoke check for `/.env.staging`. This is a focused check, not a comprehensive secret/security audit. Use the generated image, not a development bundle. Evidence checklist: `docs/evidence/D-08/README.md`.

## 6. Redeploy and rollback

After D-08 merge, link Render to `main` (auto-deploy off or only after checks pass if the team chooses). Wait for CI and staging image workflow on the exact commit. Review migrations and seeds before manually deploying a specific commit. Check live health/readiness, movie catalog, SPA/Swagger, logs; record commit and time. For a failing deploy, keep previous healthy deploy; use Render Deploys → rollback to prior successful deploy when schema is compatible. Do not automatically run `knex migrate:rollback` or delete database; app rollback does not undo DB migrations. Back up database before potentially destructive changes, use a forward fix or separately reviewed restore when schema is incompatible. On Free, rollback retention and backup capability are limited; keep disposable synthetic data and use a plan with suitable backups for persistent data. Reference: https://render.com/docs/rollbacks .

### Controlled database maintenance (Role C review)

The default single-instance preview keeps `auto` startup migration for compatibility with the existing deployment. Knex records migration history and uses a migration lock; this does not guarantee compatibility with a previous running application or make every migration transactional. Do not scale or run parallel releases using `auto`. A separately controlled migration job is supported by the same production image:

```text
node staging/db-maintenance.mjs migrate
node staging/db-maintenance.mjs verify
```

Execute from `/app/backend` with the dedicated staging environment and the exact reviewed image, via an authorized one-off job or shell on a provider/plan that supports it. Local Compose equivalents are `docker compose ... run --rm --no-deps web node staging/db-maintenance.mjs migrate` and the same command with `verify`. Do not run an old image against a newer schema; use a single approved migration operator, a reviewed backup/restore strategy and a deployment lock/process. The migrate action does not seed or roll back. Use `STAGING_MIGRATION_MODE=verify` on the web service after the explicit job succeeds; missing metadata or pending migrations stop startup. On the current preview plan keep auto mode until a supported one-off job is available and reviewed. Do not change cloud settings solely to run QA.

Before deploy, inspect every pending migration for additive/backward-compatible changes, constraints and data conversion; use expand/contract for incompatible changes, or a planned maintenance window with the previous app stopped. The database tests verify migration replay/no-op and rollback of an intentionally failing transactional scratch migration, not compatibility of arbitrary future migrations or a real cloud rollback. If migration fails, stop rollout, inspect sanitized migration history/lock and logs, preserve data, and review with schema owner. Never unlock while a migration is active, edit applied migrations or automatically invoke migrate:rollback. Roll back the application only when its schema remains compatible; otherwise use a reviewed forward fix or approved restore. Keep seed off on populated cloud databases; review any new seed file before allowlisting it.

### Review QA acceptance

Local/CI only: synthetic booking/payment records verify PostgreSQL writes, transaction rollback, foreign keys, uniqueness of the existing idempotency-key constraint, preservation of a modified seed record and booking/payment data through two catalog seed reruns, and SHA-256 snapshots of all rows in cinemas, rooms, movies, showtimes, seats, bookings, payments and knex_migrations across container recreation. The database-level uniqueness test is not payment callback idempotency or Booking/Payment E2E. No QA script is copied into the production image. The runner supplies it via stdin only to its disposable local web container. Booking/payment concurrency, hold expiry, callbacks, cancellation, ticket issuance and cloud integration remain Role C/D integration gates.

### Role A cross-review acceptance gates (Issues #9, #12)

Role A reported no new blocker within the read-only preview scope at source commit a7990c4. This is not Auth acceptance or an independent cloud test. The local policy tests exercise rejection of Auth/private routes and mutations, exact HTTPS origins and separate secrets; they do not establish production authentication security.

Before enabling integration mode, jointly verify on the reviewed integrated HTTPS deployment:

- Login, Secure/HttpOnly/SameSite refresh cookie attributes, refresh rotation and reuse rejection, logout/session revocation, and CSRF/Origin checks.
- Trusted proxy topology, actual client IP and rate-limit behavior; approved SMTP/OTP delivery, expiration and abuse controls.
- A-07 cinema-scoped RBAC and IDOR checks; Admin-created Staff accounts; both role elevation and demotion revoke existing refresh sessions and require re-login, per Issue #12.
- Record exact deployed source SHA, actual browser/HTTPS test outcomes and Role A/D sign-off. Do not expose private or write endpoints just to demonstrate Auth in preview.

The disposable QA additionally runs the one-off migration against a fresh database before web startup, verifies it, and tests the no-op path and verify-only restarts. The preceding QA describes the historical local review; the later Render redeployment is recorded in section 5 and final cloud evidence.

## 7. Final integration gates

#85, #89 and #88 (D-07) are merged on the inspected main at 8a71c8e. A-07 and A-08 are present in the reviewed main baseline; cloud Auth/RBAC and Booking/Payment integration remain subject to review. Role A/D verify cookie flags, same-origin CSRF, proxy/IP behavior, OTP rate limits and approved SMTP; Role B verifies production UI; Role C verifies booking/payment and cancellation consistency. Implement and review an integration access policy only after gates are signed off; this build rejects `STAGING_MODE=integration`. Run browser login, timed refresh (not F5 session restoration unless implemented), logout, guest OTP, check-in on actual HTTPS device and future full Booking → Payment → Ticket → Email flow. Add Payment and Notification services to staging as they become implemented; never expose internal APIs publicly. Update README and this document when architecture changes. This initial D-08 configuration is not proof that all five final demo flows work.

## 8. Role B preview policy

Only the reviewed GET/HEAD catalog and public C-03 seat snapshot allowlist reaches Core. Known locked namespaces and catalog mutations return 403 STAGING_PREVIEW_ONLY; unknown API and internal routes return 404 NOT_FOUND without dispatch to Core. Core Helmet defaults remain enabled for normal development; staging applies its policy once. API responses, HTML, OpenAPI and errors remain no-store; fingerprinted SPA assets are immutable for one year and unversioned Swagger JS/CSS have a one-hour cache. Integration mode and Swagger mutation controls remain disabled until Role A/B/C/D integration acceptance. Record local/CI and cloud evidence against exact source identifiers.

## D-08 current main compatibility (reviewed baseline 077d7b4)

A-07, A-08 and C-03 are integrated from main. The canonical readiness endpoint for Issue #40 is `/api/v1/ready` (not a separate `/ready` alias). Preview API errors use the ADR-007 envelope with code, message and details. API CORS is applied before firewall responses; only exact-origin preflights for reviewed GET/HEAD paths return 204, while private, write and unknown requests remain denied. The exact C-03 public seat snapshot route accepts GET/HEAD only; attendees, Auth, booking writes, payment and internal routes remain blocked. Core retains its normal Helmet defaults; staging disables only the duplicate Core Helmet instance. The D-08 CI rehearsal creates a synthetic on-sale showtime in its disposable database only and checks the actual public SeatMap; cloud smoke does not seed, change a showtime status or modify existing rows. If no future on-sale showtime is present, the positive cloud SeatMap check is explicitly skipped and remains pending. Cloud deployment evidence for ff75ebe remains historical. The runtime `2c080a4` was observed Live on Render on 2026-12-04 at 00:08:11 ICT. All seven CI jobs passed; production-image smoke 40/40 x 3 included C-03 HTTP 200. Cloud smoke 39/39 executed checks passed; positive cloud SeatMap skipped due to no future on-sale showtime. One migration was applied during cloud startup; a complete cloud DB snapshot was not verified. See [current final Preview evidence](evidence/D-08/final-preview/README.md). Team provider/plan sign-off, reviewer re-approval and integrated acceptance remain separate.
