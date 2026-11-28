# D-08 – Staging acceptance evidence

Status: **PENDING**. Do not mark PASS before actual execution. No screenshots are included in the initial implementation.

- Provider/plan/region: pending team agreement
- Local production image commit: pending
- Cloud deployed commit: pending
- HTTPS staging origin: pending
- Tested at: pending (date/time and timezone)
- Mode: preview (initial implementation; integration access is not enabled)

| Evidence | What to capture | Result |
|---|---|---|
| `01-local-smoke.txt` | Actual local smoke output + Docker service health (no environment values) | Pending |
| `02-render-deploy.png` | Live deployment and commit in Render, no secret values | Pending |
| `03-cloud-frontend.png` | HTTPS home page with public URL | Pending |
| `04-cloud-spa-and-api.png` | Direct `/movies` refresh and Network `/api/v1/movies` JSON 200 (no auth headers) | Pending |
| `05-cloud-smoke.txt` | Actual remote smoke output, includes health, DB readiness, Swagger, header/route checks | Pending |
| `06-cloud-swagger.png` | `/docs/` rendered and staging origin visible | Pending |
| `07-db-access-and-env.md` | PostgreSQL 17 / same region / external access disabled / secret key names only, no values; record actual bundle scan log and check result | Pending |
| `08-redeploy.png` | Second successful deployment or restart after seed disabled, commit and health confirmed | Pending |
| `09-ci-link.md` | CI workflow URL and exact commit SHA | Pending |

Record backup/rollback plan and limitations in `docs/deployment.md`. Do not capture env values, database URL/password, tokens, SMTP credentials, live QR or real user PII. Actual rollback is not automatically required; verify prior deploy is available and schema compatibility before using it. No mock screenshots or invented PASS claims. Browser E2E on cookie integration, SMTP and camera remain separate from this preview smoke.
