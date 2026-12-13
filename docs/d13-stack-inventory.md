# D13 technology inventory — integrated candidate

Source: original project requirements section 2.3, 3.1–3.5, 4.1; historical lock inventory reconciled with merged main `b63ed9a` and D13 lock additions. Exact locked versions below establish installation inventory, not complete functional compliance. The requirement calls for 4–5 students, 160 hours total for the group; no inferred individual timesheet.

| Required area | Lockfile | Locked versions |
|---|---|---|
| React 19 | frontend/package-lock.json | react 19.3.1; react-dom 19.3.1 |
| Vite | frontend/package-lock.json | vite 8.3.8 |
| React Router 8 / Query 5 | frontend/package-lock.json | react-router 8.5.1; @tanstack/react-query 5.107.1 |
| Tailwind 4 / Recharts | frontend/package-lock.json | tailwindcss 4.3.5; recharts 3.11.3 |
| React Hook Form / Zod 4 | frontend/package-lock.json | react-hook-form 7.92.0; zod 4.6.7; @hookform/resolvers 7.0.8 |
| Express 5 / PostgreSQL driver / Knex 3 | backend/package-lock.json | express 5.3.0; pg 8.23.1; knex 3.3.0 |
| Zod 4 / OpenAPI / Swagger / Redocly | backend/package-lock.json | zod 4.6.7; @asteasolutions/zod-to-openapi 8.5.0; swagger-ui-express 5.0.1; @redocly/cli 2.91.0 |
| Authentication and middleware | backend/package-lock.json | jose 6.2.18; helmet 8.3.0; cors 2.8.6; express-rate-limit 8.7.5; compression 1.8.2; bcrypt 6.0.0; cookie-parser 1.4.7 |
| Logging and email/QR | backend/package-lock.json | pino 10.4.0; pino-http 11.0.0; nodemailer 10.6.1; qrcode 1.5.4 |
| Backend testing | backend/package-lock.json | vitest 4.1.12; supertest 7.3.2; @vitest/coverage-v8 4.1.12 |
| Frontend testing | frontend/package-lock.json | vitest 4.1.12; @testing-library/react 16.3.3 |

| Requirement | Evidence / boundary | Remaining action |
|---|---|---|
| SPA CSR, SSR only share, shadcn/ui, Flex/Grid, route Data Router | frontend source and existing D08 staging, #151 share route | B11 verifies UI architecture/perf, deployed revision D10; no stack exception inferred |
| Node >=22 LTS, ES module, PostgreSQL 17 | package engines, Docker Compose PostgreSQL 17; CI Node 22.22.0 | Actual root Compose job 151122289279 passed; final candidate checks required |
| Shared FE/BE Zod, bcrypt, cookie-parser | A16 #158/#170/#161 merged; shared/validation, actual bcrypt and cookie-parser imports | Preserve merged owner implementation; exact-HEAD regressions required |
| Zod→OpenAPI, Redocly, Swagger | D13 generated registry, lint, mounted route inventory, staging same-origin read-only UI | Final success/error schema parity after A16/#161, CI drift and review |
| Compression, bounded rate limiting | D13 safe public catalog policy and locked library; retain trusted proxy and account quota | Verify final root/Preview policy and merged #161 route quota; distributed limit requires separate approved store |
| PostgreSQL roles, migration/seed, root Docker Compose | #161 restricted role evidence; D13 catalog seed registry and explicit local command | Default local/demo override + one-shot bootstrap; actual smoke PASS on d37241d, B12 catalog separately owned |
| Git, Docker, Actions, cloud | GitHub CI, D08 existing preview | D10 #99 final deployment topology/HTTPS and five flows; Vercel/Render provider deviation requires approved rationale if retained |
| Playwright, coverage 60%, >=8 unit/module | Existing integration harness and D13 reporting, B11 #159 and D10 #99 | Measure final services/api coverage and actual E2E; no fake PASS |
| Performance, accessibility, responsiveness, video/report | B11/#48/#123 evidence ownership | Measured results only; 360/768/1280 px; report and video <=15 minutes |

Policy: no waiver is approved in this document. WebSocket/autocannon/real payment/LLM/Google login are optional extension scope, not new mandatory gates. 10-minute hold and 120-minute cancellation window are internal business decisions, not claimed as literal teacher-specified thresholds.


## Baseline sync 2026-12-13

Merged main `b517943` (#167): bcrypt 6.0.0 is now present in the D13 lock; HMAC-SHA384 prehash/pepper, dual-reader writer flags and Core/Payment Auth tests are inherited from A16. Cookie-parser and the final shared validation source subsequently landed via #170/#161 (main b63ed9a); preserve the merged implementation, do not introduce a competing one. D13 account-key compatibility preserves the check-in quota and the Auth request-wire checker guards five JSON bodies and cookie session binding. Generated manifest was refreshed from the exact CI diff after #167; existing drift gate stays strict.

## Integrated main sync

Base `b63ed9a` contains merged A16/D11/D12; preserve all owner schema factories, cookie/Origin and rollback, IDOR and restricted ownership. D13 uses the single shared bounded store from #161, exact locks, root local demo bootstrap, three runtime identities and staging generated Swagger. The same-origin preview and cloud topology are not an approved deviation from the course requirements. B11/D10/B12 final metrics remain explicitly out of D13 implementation scope, not waived.
