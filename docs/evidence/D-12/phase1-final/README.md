# D-12 Phase 1 Final Integration Evidence

## Verified source

- Main baseline: ebeccc8fa4ee1bad9e30117d08eab96a5b41ed08
- Tested source commit: 36bd88ff7e4c9ece94543235ae64729f8955a591
- Source SHA-256: eb78b1d7dfc0d85bfe995d4db4f0a212d2972c47e3960f81580a8bc7fd5d5711
- Branch: feat/D-12-phase1-main-based-20261206012551-7d157715
- QA started: 2026-12-06T01:43:43.774Z
- QA finished: 2026-12-06T01:46:01.830Z
- Result: 13/13 QA gates PASS

## QA gates

| Verification | Result |
|---|---|
| Backend locked dependency install | PASS |
| D12 native suite | PASS |
| Backend lint | PASS |
| Backend test:ci | PASS |
| Backend test:d09 | PASS |
| Backend db:migrate | PASS |
| Backend test:integration | PASS |
| Backend test:d06:integration | PASS |
| Frontend locked dependency install | PASS |
| Frontend lint | PASS |
| Frontend test:ci | PASS |
| Frontend build | PASS |
| Isolated Compose runtime smoke | PASS |

## Verification notes

- Dependencies PR #98 and PR #126 are merged.
- Earlier frontend Check-in failures passed on rerun
  without application source changes.
- The earlier Compose HTTP probe failure passed after
  correcting the external QA runner.
- The final source commit remained unchanged.
- This evidence records the historical tested source, not later commits. The first PR HEAD `60a9091` subsequently passed CI, Compose and staging image checks. Cross-role acceptance remains pending.
- Cloud acceptance and D-11 integration are not claimed.

Issue: Refs #122.
Phase 2 and Phase 3 remain open.
