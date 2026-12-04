# D-08 — Final cloud and CI verification (PR #97)

Verification date: 2026-11-29 (UTC+07:00). Scope: read-only Cloud Staging Preview.

- Runtime deployed on Render: `ff75ebe473e8410bf21e0e550989cc02cb194bd0` (dashboard Live; manual deployment).
- Latest main at CI verification: `6b820aeae569f4bead49c3a02ee20e29a4e4fa9f`.
- CI synthetic merge commit: `9ac7b645d03fcb3a150417698d1f91f6fd64fa74`; tested staging tree `1a57e94cde94e7bdafc48c0352d0b8fc96eeda04`.
- Earlier local tested tree: `b6c1fc893e3ffec6cad8a4f58530b979d22fea80`; see [historical Role B QA](../README.md) and [Role C QA](../../role-c-review/README.md).
- Cloud: https://cinema-booking-staging.onrender.com (Render Free, Singapore; PostgreSQL 17).

## Results

| Verification | Observed result |
|---|---|
| PR post-push | Local and remote HEAD matched ff75ebe; merge simulation passed |
| Integrated CI | Three workflows, seven jobs successful; staging log confirms config 10/10 and smoke 28/28 x 3 |
| Render deploy | Live at ff75ebe; dashboard duration 1m 2s |
| Startup | Bundle scan passed (34 SPA files); DB connected; migration auto applied=1; preview listening |
| Cloud smoke | 28/28 PASS, 2026-11-29 21:32 ICT; public routes 200, denied routes 403, unknown/internal routes 404 |
| Headers | 8/8 PASS; CSP consistent, HTTPS HSTS present, HTML/API no-store, Swagger max-age=3600, fingerprinted JS immutable/max-age=31536000 |
| Catalog | Six public movie records; before/after raw JSON byte-identical |
| Browser | /movies rendered six films; movies and cinemas requests HTTP 200 |
| Swagger | Rendered read-only documentation; same-origin server shown, Try it out disabled according to banner |
| PostgreSQL | cinema-staging-db Available, PostgreSQL 17, Singapore; zero effective external IP ranges, all internet traffic blocked by PostgreSQL inbound IP rules |

Catalog before/after SHA-256: `808062fb2e7e13d1f443b1e298ebd97143d127ac01dbcda0734ebc4387c31e36`.

## Evidence index

| File | Evidence |
|---|---|
| `07-role-b-post-push-verification.png` | Local/remote HEAD and merge tree |
| `08-role-b-ci-verification.txt` | Directly inspected workflow/job summary and links (not a raw artifact) |
| `09-cloud-catalog-before.json` | Pre-deploy public catalog |
| `10-role-b-render-deployed-sha.png` | Render Live commit |
| `11-role-b-render-runtime-logs.png` | Sanitized application startup log |
| `12-role-b-cloud-smoke-20261129-213222-638.txt` / `12-role-b-cloud-smoke.png` | Actual smoke report and screenshot |
| `13-role-b-cloud-headers-20261129-213349-754.txt` | Actual header report |
| `14-cloud-catalog-after.json` / `14-role-b-cloud-catalog-persistence.png` | Post-deploy catalog and hash comparison |
| `15-role-b-cloud-spa-network.png` | Browser catalog and HTTP 200 requests |
| `16-role-b-cloud-swagger.png` | Read-only Swagger UI |
| `17-role-b-db-private-access.png` / `18-role-b-db-resource.png` | Effective PostgreSQL ingress rules and database resource overview |
| `SHA256SUMS.txt` | Checksums of the evidence files and this README; historical manifests untouched |

## Scope and remaining gates

Cloud verification is against deployed PR HEAD ff75ebe, not the synthetic CI merge commit. Local/CI tracked database snapshots are broader than the public catalog comparison; no full cloud DB snapshot, cloud write test, actual rollback, backup/restore test or direct secret-value audit was performed. No seed execution appears in the supplied redeploy log excerpt; unchanged catalog does not independently prove the seed environment value. Effective PostgreSQL rules block internet access despite permissive inherited workspace/environment rules shown in the screenshot. Role C approved e49a8c5 within Preview scope; Role B re-review and current-head reviewer sign-off remain pending. Auth/OTP, cookie/CSRF, RBAC, proxy/rate-limit/SMTP, Booking/Payment concurrency and callbacks, cancellation/refunds, ticket issuance and separate services remain integration gates. No claim of production readiness or final business E2E acceptance.
