# D10 recording runbook — Render Preview + local Docker

**Decision 20/12/2026:** keep the existing Render Free read-only Preview. No new Render services, databases, external DB access, paid SMTP or changes to its branch/configuration. Record the five integrated flows separately on a local laptop. This is not the full secure cloud deployment or a production release.

## Start / stop (Windows PowerShell or terminal)

Prerequisites: Git, Node >=22.22.0, Docker Desktop with Linux containers, Compose >=2.24.4. Use the dedicated project `cinema-d10-recording`; it never deletes volumes. The recording uses fixed loopback ports 56173, 56000, 56001, 56825, so stop conflicting applications before starting.

```powershell
node deploy/demo/recording.mjs start
```

Open http://localhost:56173 (SPA) and http://localhost:56825 (Mailpit sandbox). The wrapper builds the **existing D13** three-service/two-PG stack, with distinct non-owner runtime roles and isolated secrets. It provisions six B12 accounts using the reviewed local-only CLI and verifies their hashes. No real email or payment; the simulator and Mailpit are local only. It refuses remote Docker contexts and does not reuse the normal `cinema-demo` project. The secret file is outside the repo; restrict access and do not record it:

```powershell
Get-Content "$HOME/.cinema-d10-recording/accounts.json"
```

Use the corresponding email/password below. No passwords committed.

| Login | Password key | Scope |
|---|---|---|
| admin@cinenova-demo.example.invalid | B12_DEMO_ADMIN_PASSWORD | Admin |
| manager.sg@cinenova-demo.example.invalid | B12_DEMO_MANAGER_SG_PASSWORD | SG + TD |
| manager.hn@cinenova-demo.example.invalid | B12_DEMO_MANAGER_HN_PASSWORD | HN |
| staff.sg@cinenova-demo.example.invalid | B12_DEMO_STAFF_SG_PASSWORD | SG |
| staff.hn@cinenova-demo.example.invalid | B12_DEMO_STAFF_HN_PASSWORD | HN |
| customer@cinenova-demo.example.invalid | B12_DEMO_CUSTOMER_PASSWORD | Customer |

```powershell
node deploy/demo/recording.mjs status
node deploy/demo/recording.mjs stop
```

Stop preserves data and credentials. Never run `down -v` on another project. If volumes already exist but the credential file is missing, restore the original local file; the wrapper will not silently rotate passwords. If the start fails, inspect Docker Desktop and the first failed service; no automatic cleanup or destructive resets. For a stale schedule, use the reviewed B12/S08 schedule-refresh runbook; do not fabricate a successful booking or change existing showtimes.

## Record 5 integrated flows

Use fake addresses only (e.g. a unique demo address with example.invalid). Do not show the password file, tokens, OTP or QR identifiers from actual users. Use separate browser profiles for customer and staff/admin; use separate tickets for check-in vs cancellation.

1. Auth: register a new synthetic customer, retrieve OTP from local Mailpit, verify, login, profile, logout; forgot/reset if required. Confirm unauthenticated access denied.
2. Catalog + admin: show movie/showtime filtering, responsive display; admin/manager CRUD allowed in scope and staff/manager cross-cinema denial. Choose tomorrow's on-sale showtime for book/cancel.
3. Booking and payment: select cinema/movie/showtime, seats + combos, checkout with simulator success; confirm booking and ticket/QR in Mailpit; show payment failure on separate booking. No real payment.
4. Ticket and staff: guest lookup OTP, show ticket, authorized staff check-in in matching cinema, duplicate check-in rejection and wrong-scope denial.
5. Customer/Guest cancellation: separate unused ticket on a future showtime at least 120 minutes away, confirm cancellation and simulated refund, history and sandbox notification; show prohibited cancellation of a checked-in ticket.

These are a recording checklist, not claimed PASS results. Run existing integrated D10 Playwright suite independently (it uses disposable QA project and must not target recording or Render data), and retain real evidence with SHA/run ID.

## Cloud Preview (existing D08)

- https://cinema-booking-staging.onrender.com/
- https://cinema-booking-staging.onrender.com/api/v1/health
- https://cinema-booking-staging.onrender.com/api/v1/ready
- https://cinema-booking-staging.onrender.com/docs/

Existing Render service: Free, Singapore; original branch `feat/D-08-cloud-staging`; deployed commit `10125493843b9e4099ec461ea07e7113b81f183c` at audit; Dockerfile `deploy/staging/Dockerfile`; auto deploy disabled. Existing Free PostgreSQL remains private with no external allowlist entries. Expiration shown as 28/12/2026 18:48 ICT at audit; verify again before submission. Do **not** change environment variables, branch, DB allowlist, public Auth, SMTP, deployment plans or secrets. HTTPS Preview and observed runtime health do not certify cloud write flows or independent cloud services.

For video: open Preview first, visibly label it read-only; then switch to localhost for live integrated behavior. D10 G7/G8 full cloud multi-service/write acceptance stays deferred; Role B should distinguish source/CI, local observed results and cloud Preview in the final report/diagram, and record the deadline/budget decision. No issue closure by this PR.
