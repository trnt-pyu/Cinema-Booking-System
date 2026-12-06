# D-09 final Render Preview verification — 2026-12-04 (ICT)

Runtime source: `5bd548ffc34817b50ac113d5a4a34a5d0a1f6454`; reviewed main: `457103764998ad9b32747b1a88afa608d3d72586`. This runtime commit adds only the HMAC secret bundle scan and regression to `30de94e`. Earlier independent and pinned C-06 QA results are in [parent evidence](../README.md). CI used synthetic merge `50872208959c7268dd3dc749c15ba0a33db3153b`, staging index tree `ef8a07cba731037204d762b1f59885fcb4e4d6bb`.

| Verification | Result |
|---|---|
| Backend / frontend CI | 282/282 and 154/154 PASS; lint/build PASS |
| PostgreSQL CI | 41/41 + D-06 1/1 PASS; 12 migrations |
| OpenAPI / Compose validation and development smoke | PASS |
| D-08 production-image configuration | 13/13 PASS including synthetic HMAC secret rejection |
| Production image HTTP smoke | 40/40 x 3 PASS; actual C-03 HTTP 200 each phase |
| Migration idempotency and tracked data preservation | PASS in disposable CI DB |
| Render deployment | Live; source 5bd548f; dashboard timestamp 21:01:15 ICT |
| Render startup | 39 SPA files scanned; configured runtime secret literals and forbidden files not detected; DB connected; auto applied=1; Preview listening on port 10000 |
| Render HTTP smoke | 39/39 executed checks PASS; positive C-03 SeatMap SKIP (no future on-sale showtime) |
| Public movie page before/after | 6 records; SHA-256 unchanged (not full DB snapshot) |
| Core request IDs, OpenAPI inline/reusable 429 | PASS |
| Internal Payment result/access | HTTP 404; Auth/Booking writes blocked |
| Correlated Pino log | PASS for one sampled GET /api/v1/health request; HTTP 200; 1 ms; aborted=false; matching server-generated request ID; synthetic marker absent from visible structured log |

The correlated request ID is `68e7825c-d545-4f23-b9b0-53e1d3b80930` (09:09:26 PM ICT in screenshot). The successful report records marker `D09-PREVIEW-QA-bda9d18e-105c-42c5-b2d1-2e9aee625d3f`. This is a sampled log redaction check, not an exhaustive audit of all logs. The screenshot also shows full route template and request metadata. No real credential is needed for the probe.

The first after-deploy report retains the failed assertion: the runner expected a `$ref` for login's HTTP 429 but the deployed spec defines it inline. The corrected runner verifies the inline login response and reusable component references for refresh/logout; no runtime source change or redeploy was needed for that retry.

## Evidence

- [Render deployment and startup](01-render-deployment-startup.webp)
- [Correlated structured Pino log](02-render-correlated-pino-log.webp)
- [Successful HTTP report](reports/d09-preview-after-2026-12-04T14-09-32-186Z.txt)
- [Original assertion failure](reports/d09-preview-after-2026-12-04T14-06-33-251Z.txt)
- [Predeploy catalog baseline](reports/d09-preview-before.json)
- [CI verification summary](ci-verification.txt) · [CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47348686869) · [Compose](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47348686804) · [Staging image](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/47348686835)
- [Exact-byte checksums](SHA256SUMS.txt)

Original cloud report archive SHA-256: ec707e085535651e6546ebf1b0993651dd4e39ea7da845d12ce3527b7d451f4d. All six entries retained byte-for-byte; the two screenshots are original uploads.

## Acceptance boundary

Read-only HTTPS Preview only. Actual C-06 receiver was tested in the previously pinned detached QA tree, not mounted/deployed in this independent PR. The C-04 fixture-isolated retry is not a PASS of the original combined suite. Real payment gateway integration is an optional extension in `docs/requirements.md` section 5; the mandatory scope is Payment Simulator. Final C-06 integration, Notification integration as applicable, verified production ingress/IP attribution, workload quota validation and a shared limiter if needed for unrestricted deployment remain tracked gates. Public Auth remains closed in Preview. The HMAC bundle regression uses synthetic data; this is not a claim that an active cloud HMAC secret was configured or checked. No full cloud DB snapshot, positive cloud SeatMap, public Auth/Payment E2E, actual provider acceptance, or formal reviewer approval is claimed.
