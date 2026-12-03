# D-08 final Preview verification — 2026-12-04 (ICT)

Runtime source `2c080a4884ec7777f5aa3191154f4fd4edefa758`; reviewed main `077d7b44c07c29368db0dd3f9c0b60b07101d3a6`; candidate/CI index tree `b4014929b932f33b8e9a1f4323cac61effd087ae`. CI checked a synthetic merge checkout (`cbbfe54`), not the Render deploy ID. Render dashboard screenshot identifies the runtime source as `2c080a4`, Live at 00:08:11 ICT, with 39 SPA files checked, database connected, one migration applied and Preview listening on port 10000. This is an observed deployment, not a full database snapshot.

| Verification | Result |
|---|---|
| Local configuration and policy | 12/12 PASS |
| Backend CI | 246/246 PASS (including 2 Helmet tests) |
| Frontend CI | 154/154 PASS, lint/build PASS |
| PostgreSQL CI | 40/40 + D-06 1/1 PASS |
| OpenAPI and Compose validation | PASS |
| Development Compose smoke | PASS |
| Production image CI | 40/40 PASS in each of three phases; actual C-03 HTTP 200 in each |
| Staging CI migration/persistence | 11 unique migrations, no pending; tracked row snapshot unchanged |
| Render HTTPS Preview | 39/39 executed checks PASS, one positive SeatMap check SKIP |

Cloud smoke verifies CORS/preflight, ADR-007 error shape, security headers and cache policy, health/readiness, public catalog, Swagger, C-03 missing showtime 404 RESOURCE_NOT_FOUND, blocked mutation 403 and internal callback 404. The positive cloud SeatMap was not executed because no future on-sale showtime was available; no cloud data was altered to manufacture evidence. The disposable production-image CI fixture independently verifies real SeatMap HTTP 200. This does not prove cloud positive SeatMap, full business E2E, production readiness, complete cloud DB preservation or new approval.

## Evidence

- [Original local preparation report](d08-pr97-prepare-5bca167751e2.txt)
- [Original cloud smoke report](d08-final-cloud-smoke-20261204-001142-028.txt) (raw output; runtime SHA is established separately by screenshot)
- [Render deployed SHA and startup logs](01-02-d08-final-render-deployment-and-logs.webp) (single original screenshot satisfies both evidence items)
- [CI verification and selected log lines](ci-verification.txt)
- [SHA-256 manifest](SHA256SUMS.txt)
- [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47157714875) · [Compose smoke](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47157715103) · [Staging image](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47157715117)

Canonical readiness endpoint: `/api/v1/ready`. Render Free + PostgreSQL 17 provisioned; formal provider/plan team sign-off remains to be confirmed. Keep Auth, Booking writes, Payment, attendees and internal routes closed. Historical Role B/C evidence remains unchanged. Re-review, Google Docs handover and final integrated acceptance are separate.
