# D-08 – Staging acceptance evidence

Historical preview: Render Free, Singapore, PostgreSQL 17; deployed commit a7990c4 and public origin https://cinema-booking-staging.onrender.com as reported in PR #97 (2026-11-28). Role A/C follow-up evidence below is retained for its original tested source. Role B local checks passed on the recorded tested tree; candidate acceptance is **pending latest-merge CI and cloud redeployment**; results must be recorded against the exact candidate SHA/tree.

| Acceptance | Historical status / evidence | Role B candidate |
|---|---|---|
| Local production image / smoke | Reported PASS in PR #97; Role C QA logs in role-c-review | Local PASS (28/28 x 3 on tested tree); candidate CI pending |
| Render deployment and exact SHA | a7990c4 shown in Role C dashboard evidence | Pending redeploy |
| HTTPS frontend and SPA route | Reported PASS in PR #97 | Pending |
| Public API and readiness | Role C existing-cloud checks | Pending |
| Swagger UI / OpenAPI | Reported PASS; Role C existing-cloud checks | Pending |
| DB private access and environment | Reported PASS in PR #97; confirm dashboard without secret values | Pending confirmation |
| Bundle scan and security headers | Historical local QA; expanded policy pending | Expanded local smoke/config PASS; cloud headers pending |
| Seed-off redeployment / persistence | Historical reported PASS and Role C local snapshot checks | Pending cloud check |
| CI | Role B review reports 9/9 on e49a8c5 | Pending candidate CI |

Historical source: [PR #97](https://github.com/trnt-pyu/Cinema-Booking-System/pull/97). See [Role C cross-review evidence](role-c-review/README.md). Do not infer missing original attachments or mark a newer source PASS from historical reports.

Record backup/rollback plan and limitations in `docs/deployment.md`. Do not capture env values, database URL/password, tokens, SMTP credentials, live QR or real user PII. Actual rollback is not automatically required; verify prior deploy is available and schema compatibility before using it. No mock screenshots or invented PASS claims. Browser E2E on cookie integration, SMTP and camera remain separate from this preview smoke.

## Role A cross-review follow-up

Status: **Local configuration/policy tests PASS (7/7); CI and integrated Auth acceptance pending**. Role A review at a7990c4 reported no new preview blocker. Auth browser HTTPS, cookies, rotation/logout, CSRF/Origin, proxy/IP/rate limit, SMTP/OTP and A-07 role-change session revocation remain integration gates; no PASS claimed for these flows. See deployment guide and Issues #9/#12.

## Role C database review follow-up

Status: **Local QA and regression PASS; CI and reviewer re-approval pending.** Existing cloud preview read-only checks passed (13/13) on the deployment observed as `a7990c4` in Render; the review patch has not been redeployed.

See [Role C cross-review evidence](role-c-review/README.md) for the tested source tree, actual reports, screenshots and remaining integration gates. Merge simulation is not integrated runtime testing. The historical checklist above is retained; this follow-up does not manufacture or replace original deployment evidence.

## Role B cross-review

Local Role B candidate checks PASS on tested source tree `b6c1fc893e3ffec6cad8a4f58530b979d22fea80` (main baseline `8a71c8e488d95e05b7d4f27097045501177ff479`): configuration 10/10, smoke 28/28 x 3, PostgreSQL migration/seed/persistence, backend 170 unit + 32 integration + 1 D-06, frontend 131 tests and build. See [Role B cross-review evidence](role-b-review/README.md). Newer main merge simulation passed; runtime/CI on the latest merge candidate, cloud redeploy and reviewer approval remain pending. Historical Role A/C evidence is retained.
