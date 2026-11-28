# Deployment – Development & Cloud Staging (D-02 / D-08)

## Scope and status

D-08 provides a same-origin staging deployment for the currently implemented React SPA and Core Express API with PostgreSQL 17. This is not a completed production release. Payment and Notification are separate planned Express services in `docs/architecture.md`; do not report them as deployed until they exist and pass integration. The repository's existing email integration is SMTP inside Core; S-02's target service split remains required by `docs/requirements.md`. Booking/Payment, check-in and cross-role changes must be validated as they merge. The cloud provider and plan require team agreement.

**Staging mode:** `preview` by default, permitting public catalog reads, health and readiness only. Auth, ticket lookup, admin writes and other APIs are blocked until reviewed for public staging. This initial D-08 implementation accepts only `preview`. Opening protected and write APIs requires a separately reviewed deployment change after Auth/OTP, proxy/IP rate-limit validation, SMTP safety and team approval. Internal `/internal/*` endpoints are always blocked from the public server. Synthetic data only, no real customer or payment data. The Swagger UI is read-only and describes the full planned API, not a guarantee all endpoints are implemented.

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

Render terminates HTTPS, the Docker web service binds `0.0.0.0:$PORT`. The SPA uses `/api/v1` and no development proxy or cross-origin cookie setup is needed. `deploy/staging/Dockerfile` is multi-stage and reuses both package locks; development Dockerfiles and `docker-compose.yml` are unchanged. No new dependencies are added to Role A/B/C application lockfiles. Swagger UI and YAML parser direct versions are pinned in the staging build only; their transitive npm dependencies are not separately locked. Swagger's served JSON is generated from `docs/openapi.yaml` at build time with a relative server URL; the tracked OpenAPI is not modified.

## 2. Development (unchanged)

The existing Compose actually runs `frontend`, `backend` and `db`; the old S-02 service names (`core-service`, `payment-service`, `notification-service`) describe the target architecture, not existing containers. Preserve the target architecture in `docs/architecture.md` and add separate services when their code is available. Do not run placeholder service commands.

From repository root: `docker compose up -d --build` (existing dev services `frontend`, `backend`, `db`). Local UI `http://localhost:5173`; health `http://localhost:3000/api/v1/health`; readiness `http://localhost:3000/api/v1/ready`. Use `docker compose down` to stop without deleting the DB. Never run dev seed against cloud. D-02 evidence and workflow remain unchanged.

## 3. Isolated production-image rehearsal

Windows PowerShell, repository root:

```powershell
# Stage the source changes first; choose a fresh path outside the repository.
node deploy/staging/local-qa.mjs "$env:TEMP/d08-local-smoke.txt"
```

The local runner creates `.env.staging` if missing, runs configuration tests, builds the image, starts the isolated services and runs 16 HTTP smoke checks. It recreates the web container with seed disabled, runs smoke again and verifies that the movie count remains unchanged. It writes a PASS report only after all checks succeed. For manual startup (without the complete report):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File deploy/staging/New-D08LocalEnv.ps1
$d08 = @('--env-file','.env.staging','-f','docker-compose.staging.yml','-p','cinema-d08-local')
docker compose @d08 up -d --build --wait --wait-timeout 180
node deploy/staging/smoke.mjs http://localhost:5580
```

If `.env.staging` already exists, keep it; do not generate a different DB password for an existing volume. The DB is `cinema_staging`, private to the Compose project, and only the web port 5580 binds to loopback. The app refuses other DB names, invalid origin or missing/duplicate secrets. Local seed is explicitly enabled in the ignored `.env.staging`, reuses existing catalog seeds, and may be set to false after a successful seed. No dev source mounts or Vite dev server. Stop with `docker compose @d08 down`; no `-v` except disposable CI runner. `docker compose @d08 logs --tail=60 web` for errors; inspect/redact before sharing. Do not print the full Compose config, `.env.staging` or environment.

## 4. Render manual setup

1. Obtain team approval of Render plan. Use a distinct project/environment named staging; only approved team members have dashboard access.
2. Create Render Postgres: version 17, database **cinema_staging**, same region as web service. Use a strong generated password. Remove external IP allowlist entries (no external access). Copy Internal Database URL only into web service secret `DATABASE_URL`. Never place it in screenshots or logs. Do not reuse dev/test/prod DB.
3. Create Web Service from private GitHub repo; grant Render access to only this repository. Select reviewed D-08 branch for first preview (switch to main after merge). Runtime Docker, root directory blank, build context `.`, Dockerfile Path `deploy/staging/Dockerfile`, Docker Command blank. Health Check Path `/api/v1/ready`; disable auto-deploy to choose CI-passing commits manually. Same region as PostgreSQL. Render assigns public HTTPS URL and `PORT`.
4. Configure environment variables below before deployment. `FRONTEND_ORIGIN` can be omitted when Render sets `RENDER_EXTERNAL_URL`; otherwise set exact assigned HTTPS origin without trailing slash. Do not use localhost on cloud. No secrets in frontend `VITE_*` variables or Docker build arguments. Do not set `STAGING_LOCAL=true` in Render.
5. First deploy with `STAGING_SEED_DEMO=true` for this dedicated empty demo DB. Startup connects, runs Knex migrations, then catalog seed. Check sanitized log messages. After seed success change flag to `false` and redeploy; future restarts still migrate but do not seed. Check health and catalog again. Do not add destructive seed scripts; review future migrations for backward compatibility before deploy.
6. Run smoke command from local terminal against the real HTTPS origin. Record exact deployed commit, URL, date and output in evidence. Check Swagger in browser, public movie catalog and hard refresh `/movies`. Do not claim auth/OTP/check-in while in preview mode. On initial provisioning, Render can start a deploy immediately; ensure all required runtime variables are configured first. Render supplies environment variables as Docker build arguments automatically, but this Dockerfile does not declare or consume secret build arguments.

| Server environment | Purpose |
|---|---|
| `NODE_ENV=production` | Production runtime |
| `DATABASE_URL` | Internal URL targeting `cinema_staging` (secret) |
| `AUTH_JWT_SECRET` | Random 32+ byte secret |
| `AUTH_VERIFICATION_PEPPER` | Different random 32+ byte secret |
| `TICKET_LOOKUP_SECRET` | Different random 32+ byte secret |
| `STAGING_MODE=preview` | Safe initial public preview |
| `STAGING_SEED_DEMO` | `true` once, then `false` |
| `FRONTEND_ORIGIN` | Exact HTTPS origin or Render-provided `RENDER_EXTERNAL_URL` |
| `PORT` | Render-managed, fallback 3000 locally |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional approved test SMTP, backend only, not set for preview |

Render Free is appropriate only for a limited preview: database expires after 30 days, web service may sleep, SMTP ports 25/465/587 are blocked. Confirm current plan, time window and cost before provisioning; upgrade or use approved alternative for email and stable demo. Never use Mailpit's public unauthenticated inbox or real customer addresses. External DB connectivity stays disabled. References: https://render.com/docs/docker ; https://render.com/docs/free ; https://render.com/docs/postgresql-creating-connecting ; https://render.com/docs/deploys .

## 5. URLs and evidence

Public staging origin: **PENDING – fill after actual deploy** (see README staging section). Frontend `/`, API `/api/v1/health`, readiness `/api/v1/ready`, Swagger `/docs/`, derived OpenAPI `/openapi.json`. Frontend and API deliberately share one origin. Run `node deploy/staging/smoke.mjs <https-origin>`; it checks real DB readiness and nonempty movie API, SPA refresh, Swagger assets/spec, headers, missing asset, internal-route protection, and preview write gate. The script only verifies preview mode and does not replace Auth/OTP/check-in E2E.

Check browser DevTools Network that movies request is same origin `/api/v1/movies` and response JSON; startup scans SPA and Swagger static files for configured secret literals and rejects forbidden public `.env`, `.map`, `.pem`, `.key` files. Check the sanitized `D08: public bundle check passed` log and the smoke check for `/.env.staging`. This is a focused check, not a comprehensive secret/security audit. Use the generated image, not a development bundle. Evidence checklist: `docs/evidence/D-08/README.md`.

## 6. Redeploy and rollback

After D-08 merge, link Render to `main` (auto-deploy off or only after checks pass if the team chooses). Wait for CI and staging image workflow on the exact commit. Review migrations and seeds before manually deploying a specific commit. Check live health/readiness, movie catalog, SPA/Swagger, logs; record commit and time. For a failing deploy, keep previous healthy deploy; use Render Deploys → rollback to prior successful deploy when schema is compatible. Do not automatically run `knex migrate:rollback` or delete database; app rollback does not undo DB migrations. Back up database before potentially destructive changes, use a forward fix or separately reviewed restore when schema is incompatible. On Free, rollback retention and backup capability are limited; keep disposable synthetic data and use a plan with suitable backups for persistent data. Reference: https://render.com/docs/rollbacks .

## 7. Final integration gates

#85 and #89 are merged on the inspected main; #88, A-07 and further booking work remain subject to review. Role A/D verify cookie flags, same-origin CSRF, proxy/IP behavior, OTP rate limits and approved SMTP; Role B verifies production UI; Role C verifies booking/payment and cancellation consistency. Implement and review an integration access policy only after gates are signed off; this build rejects `STAGING_MODE=integration`. Run browser login, timed refresh (not F5 session restoration unless implemented), logout, guest OTP, check-in on actual HTTPS device and future full Booking → Payment → Ticket → Email flow. Add Payment and Notification services to staging as they become implemented; never expose internal APIs publicly. Update README and this document when architecture changes. This initial D-08 configuration is not proof that all five final demo flows work.
