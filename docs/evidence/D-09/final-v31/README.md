# D-09 V3.1 — local re-review evidence (05 Dec 2026, UTC+07)

Refs #41, #98, #104, #29. This folder is an evidence-only addition, separate from the tested source commit. Earlier evidence remains unchanged.

## Independent candidate
- Reviewed PR head: `e321d0db16593f8fedb4a6c71129c03826059237`.
- Main: `457103764998ad9b32747b1a88afa608d3d72586`.
- Tested source tree: `05960e8faaadfbbeb7901e1db87f52baa9dc20cd` (17 staged paths).
- Main merge probe was clean and returned the same source tree; this is not a deployed runtime test.
- Backend lint/unit 288/288 (29 files), focused PostgreSQL 24/24, registered integration 42/42, separate D-06 1/1, frontend lint/unit 154/154 (25 files)/build PASS.
- Strict OpenAPI checks: 49 Core operations; additive received_at index upgrade preserves existing receipts; migration idempotency PASS.

## Isolated C-06 compatibility (not PR98 source)
- Pinned C-06 head: `b861140a6fc9742d1ee13b0e7f2d831f246d94f4`.
- Integrated R5 tree: `06e83b1a86016e7242255c0ccaeb829ae90c6a6f`.
- Resolved package.json/app.js in temporary index; restored exact Git blobs; repaired three duplicate response mappings in OpenAPI; added only one Core JWT test-fixture line relative to R4. None of these C-06 integration changes is included in the D-09 source commit.
- Backend lint/unit 331/331 (37 files), callback probe 1/1, focused PostgreSQL 30/30, full integration 93/93 (21 registered files), separate D-06 1/1, frontend lint/unit 154/154/build PASS. Counts overlap; do not sum them as unique tests.
- Real C-06 callback router in isolated QA verified raw-body HMAC; tests covered duplicate/concurrent callbacks, lost response retry, refund idempotency and booking/ticket consistency. No actual external provider or production deployment verified.
- R4 recorded one failed child test (and its failed parent) due to missing Core JWT configuration. R5 added `coreApp.locals.jwtSecret = TEST_JWT_SECRET;` without changing assertions. Earlier R1–R3 failures involved duplicate YAML and archive byte integrity. Original archives remain available separately; see checksums.

## Open gates
- C-06 advanced to `9efcc5f8fe7952c507c23ecffa8bbd122bcce182` at the later GitHub check. R5 does not verify this new head or final merged source.
- Cross-service request-ID correlation: Core local IDs valid; Payment local ID and both outbound headers absent in R5 audit. D-09 helper exists; C-06/Notification client wiring and trusted correlation contract remain pending.
- Integrated OpenAPI `DELETE /api/v1/bookings/{id}/hold` missing 415/429 in R5.
- Re-run final merged integration, verify required CI on new PR head, obtain formal reviews, and keep #41 open. Production trusted ingress, workload/distributed rate-limit acceptance, Notification and any external provider acceptance remain separate. No deployment or merge approval inferred.

## Evidence provenance
- [Independent result excerpts](independent-results.txt)
- [C-06 R5 result excerpts](c06-r5-results.txt)
- [Original archive SHA256](SHA256SUMS-original-archives.txt)

These are selected result excerpts and a summary of local reports, not GitHub CI or a replacement for the original ZIPs. Raw logs and private source snapshots are intentionally not copied into the PR. Retain original success and failure ZIPs for reviewer inspection.
