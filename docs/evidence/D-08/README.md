# D-08 – Staging acceptance evidence

Historical preview: Render Free, Singapore, PostgreSQL 17; deployed commit a7990c4 and public origin https://cinema-booking-staging.onrender.com as reported in PR #97 (2026-11-28). Role A/C follow-up evidence below is retained for its original tested source. Role B local checks, latest merge-candidate CI and cloud redeployment verification passed on 2026-11-29. **Technical Preview checks recorded; reviewer re-approval remains pending.** See [final cloud evidence](role-b-review/cloud-final/README.md).

| Acceptance | Historical status / evidence | Role B candidate |
|---|---|---|
| Local production image / smoke | Reported PASS in PR #97; Role C QA logs in role-c-review | Local and merge-candidate CI PASS (28/28 x 3) |
| Render deployment and exact SHA | a7990c4 shown in Role C dashboard evidence | PASS: ff75ebe Live |
| HTTPS frontend and SPA route | Reported PASS in PR #97 | PASS: browser and cloud smoke |
| Public API and readiness | Role C existing-cloud checks | PASS: cloud smoke |
| Swagger UI / OpenAPI | Reported PASS; Role C existing-cloud checks | PASS: same-origin read-only Swagger |
| DB private access and environment | Reported PASS in PR #97; confirm dashboard without secret values | PASS: zero external IP ranges; runtime readiness PASS (secret values not inspected) |
| Bundle scan and security headers | Historical local QA; expanded policy pending | PASS: cloud bundle scan (34 SPA files), smoke 28/28 and headers 8/8 |
| Seed-off redeployment / persistence | Historical reported PASS and Role C local snapshot checks | PASS: six-movie public catalog byte-identical after redeploy; full cloud DB snapshot not tested |
| CI | Role B review reports 9/9 on e49a8c5 | PASS: three workflows, seven jobs on merge candidate 9ac7b64 |

Historical source: [PR #97](https://github.com/trnt-pyu/Cinema-Booking-System/pull/97). See [Role C cross-review evidence](role-c-review/README.md). Do not infer missing original attachments or mark a newer source PASS from historical reports.

Record backup/rollback plan and limitations in `docs/deployment.md`. Do not capture env values, database URL/password, tokens, SMTP credentials, live QR or real user PII. Actual rollback is not automatically required; verify prior deploy is available and schema compatibility before using it. No mock screenshots or invented PASS claims. Browser E2E on cookie integration, SMTP and camera remain separate from this preview smoke.

## Role A cross-review follow-up

Historical status at original review: **Local configuration/policy tests PASS (7/7); integrated Auth acceptance pending**. Role A review at a7990c4 reported no new preview blocker. Auth browser HTTPS, cookies, rotation/logout, CSRF/Origin, proxy/IP/rate limit, SMTP/OTP and A-07 role-change session revocation remain integration gates; no PASS claimed for these flows. See deployment guide and Issues #9/#12.

## Role C database review follow-up

Historical status: **Local QA and regression PASS.** Existing cloud preview read-only checks passed (13/13) on the deployment observed as `a7990c4` in Render; the review patch had not yet been redeployed at that time. Role C subsequently approved e49a8c5 within Preview scope; see the final cloud evidence for the newer runtime.

See [Role C cross-review evidence](role-c-review/README.md) for the tested source tree, actual reports, screenshots and remaining integration gates. Merge simulation is not integrated runtime testing. The historical checklist above is retained; this follow-up does not manufacture or replace original deployment evidence.

## Role B cross-review

Local Role B candidate checks PASS on tested source tree `b6c1fc893e3ffec6cad8a4f58530b979d22fea80` (main baseline `8a71c8e488d95e05b7d4f27097045501177ff479`): configuration 10/10, smoke 28/28 x 3, PostgreSQL migration/seed/persistence, backend 170 unit + 32 integration + 1 D-06, frontend 131 tests and build. See [Role B cross-review evidence](role-b-review/README.md). Newer main merge simulation and CI passed (merge candidate 9ac7b64); cloud runtime ff75ebe was redeployed and verified. Reviewer re-approval of the latest changes remains pending. Historical Role A/C evidence is retained.

## Current candidate

Reviewed main: `077d7b44c07c29368db0dd3f9c0b60b07101d3a6`. Runtime `2c080a4` observed Live on 2026-12-04 (ICT). Candidate/CI index tree `b4014929b932f33b8e9a1f4323cac61effd087ae`: local policy 12/12, seven CI jobs, production-image smoke 40/40 x 3 and cloud smoke 39/39 executed checks PASS. Cloud positive SeatMap SKIP (no future on-sale showtime); actual HTTP 200 verified in isolated production-image CI. See [current final Preview evidence](final-preview/README.md). Existing Role B/C evidence remains historical. Re-review pending; no full integrated or production acceptance claimed.
