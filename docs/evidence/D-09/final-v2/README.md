# D-09 V2 — Local review verification (PR #98)

Verified from user-provided raw QA reports dated 2026-12-04. This directory contains historical failed attempts as well as successful reruns. It is not a record of GitHub CI or cloud acceptance of the new candidate.

## Provenance

- Reviewed main: `457103764998ad9b32747b1a88afa608d3d72586`
- Original PR98 HEAD: `5251c7cb09be8da8974e4efdc032536e2b57ed29`
- Pinned C-06 (#104) HEAD: `0def39cbcb7fc85447b174cffba9d78b39bd927e`
- Independent D-09 tested index tree: `14b5afa2681a244e61c6c119a0c5418763d657b1`
- Detached C-06 compatibility index tree: `ba045e0a0c26de4f3ed5f646940e6613679152b6`
- Uploaded reports ZIP SHA-256: `1b81d0674d65f09a6758af0df5157a0082e1ddd6ebc1c487847103dac2318437`

## Independent D-09 candidate

Source: [successful targeted QA](reports/d09-v2-qa-7cdd18513538.txt) and [route-template repair/setup](reports/d09-v2-prepare-23bc80e8bc2a.txt).

| Check | Result |
|---|---|
| Backend lint / locked dependencies | PASS |
| Focused D-09 security, HMAC, proxy, reviewer tests | 36/36 PASS |
| Auth security, CORS and D-08 Helmet | 26/26 PASS |
| Clean PostgreSQL migrations | 12 applied |
| Durable replay, concurrency, conflicting payload, rollback | 1/1 PASS |
| OpenAPI syntax and rate limit references | PASS |
| Disposable database and network cleanup | Exit 0 |

## Pinned C-06 compatibility candidate

Source: [original compatibility QA](reports/d09-v2-c06qa-da2e429ec3d7.txt) and [targeted retry](reports/d09-v2-c04-retry-e994897c31aa.txt).

| Check | Result |
|---|---|
| Seven conflict resolutions match recorded blobs | PASS |
| Backend lint / locked dependencies | PASS |
| Focused D-09 suite | 36/36 PASS (integrated tree) |
| C-06 HTTP/unit and cross-role tests | 84/84 PASS |
| Clean PostgreSQL migrations | 15 applied |
| Actual signed Payment callback and simulator reconciliation | 25/25 PASS |
| Original Booking/Auth/Ticket/replay regression group | 20/30 PASS, 10 FAIL (nine C-04 children and parent) |
| C-04 retry with isolated app fixture | 19/19 PASS (18 children and parent) |
| Default Booking quota probe | 1/1 PASS (20 parser responses then HTTP 429) |
| D-08 configuration and both internal payment paths | 12/12 PASS, policy only |
| Disposable database and network cleanup | Exit 0 |

The original cross-role group also passed A-07/D-07, A-08 PostgreSQL security, C-05 booking creation, C-03 Seat Availability, D-09 replay, and D-06 ticket lookup. The counts overlap and are not summed as unique tests.

### C-04 test fixture adaptation (QA only)

The original C-04 suite reused a single Express app across independent scenarios and exhausted the new default Booking quota (20 requests/minute/IP). The retry changed the shared app declaration to `let app` and instantiated the app and assigned its JWT test secret in `t.beforeEach`. Business assertions and runtime limiter configuration were retained. The separate quota test verified the 21st request is rejected with `RATE_LIMITED`, `Retry-After` and `no-store`.

- Original C-04 canonical Git blob: `9ed223623eaa9ac729caf54515cbd24d5b611540`
- Archived CRLF blob: `a3d11cdf516ca652cc762ade9b80afc804a218d6`
- Canonical source SHA-256: `acede0965e414a9b8c030bfe3c3fa3bdd7808293664ad4f928cdf1a3932225bb`
- Adapted test SHA-256: `344bb92f0acc64e19deaa4c76cf3d72193872a589c6d2221862b68b33a473801`

The retry was performed on an archived temporary copy. Both staged candidate trees remained unchanged. C-04/C-06 owners need to adopt compatible fixture isolation when integrating D-09. This is **not** a claim that the original unmodified combined integration suite passed. The original failures are preserved.

## Scope and remaining gates

- Official candidate contains reviewed main plus D-09 changes, not unmerged C-06 implementation. C-06 callback is mounted and verified in the detached QA candidate only.
- Payment Simulator is not real payment provider acceptance. Production Render trusted ingress topology, distributed rate limiting, workload thresholds, and public Auth acceptance remain separate gates. D-08 policy results do not establish a new cloud runtime deployment.
- Full GitHub CI on the eventual pushed PR98 commit, mergeability of that commit, latest integrated dependency acceptance, and formal reviewer approval are pending. The local report is evidence for re-review, not approval.
- No branch commit, push, merge to main or deployment was performed during these local QA runs, according to the reports.

## Report integrity and history

See `SHA256SUMS.txt` for exact original report bytes. `reports/` contains the nine supplied reports, including the initial merge/line-ending failure, route logging regression failure, successful repair and QA, original C-04 quota failures, the retry's CRLF check failure and final successful retry. The raw logs are not rewritten. The two QA recipe scripts are included as text for reproducibility, not as runtime code or automatically executed tests.
