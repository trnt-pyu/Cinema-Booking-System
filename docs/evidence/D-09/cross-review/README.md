# D-09 cross-review evidence — historical local candidates

These reports are unchanged captures from isolated local candidates. They are **not** test results on the final PR head, latest C-06/A-07 heads, or a deployed cloud runtime. The raw QA report includes failures from earlier candidates; those failures were followed by repair reports and passing reruns. The preflight report describes conflicts, not runtime acceptance.

| Scope | Tested Git tree | Results | Report |
|---|---|---|---|
| Foundation | `959258e1c271f24312ff1b85adb0e6647bb864e9` | 204 backend, 27 focused (subset), 33 PostgreSQL + D-06 1, 131 frontend | `d09-foundation-0b959ba7f627.txt` |
| Payment (provisional) | `a9ce3a115f44ecff909704abbee66a383c6e0356` | 226 backend, 55 PostgreSQL + D-06 1, 131 frontend; signed callback, duplicate/concurrent, lost response, refund simulator | `d09-payment-qa-a24b45c691ca.txt` |
| A-07 + C-06 (provisional) | `bdcaf76444028e0e0b8a4eab194152753653668c` | 237 backend, 59 PostgreSQL + D-06 1, 141 frontend; revoked token denied on Payment process/lookup | `d09-a07-qa-e827339e3a2b.txt` |
| D-08 Preview (pinned) | `8fbf5236ad6a6ee187846349b8787ece64e5763f` | 29/29 smoke x3, actual internal callback HTTP 404, 12 migrations and tracked snapshot preserved | `d09-d08-qa-ac92e06e82cf.txt` |

Baseline main `6b820ae`; provisional C-06 `7ee7d69`; A-07 `0f3bf39`; D-08 `c598000`. Newer C-06 `ee05ce8` and A-07 `4a3088c` are not accepted by these reports. The later source review found overlapping HMAC/replay contracts and duplicate `users.authorization_version` migrations in PRs #91/#104. Their owners must resolve these before combined acceptance. The C-06 recovery/outbox and refund behavior must be preserved, with shared HMAC contract agreed and re-tested. No real payment provider or cloud HTTPS/ingress topology was tested here. Rate limits are per process; public Auth remains gated until ingress and capacity are verified.

See `../final-pr98/` for the independent PR #98 final-source QA (not a combined dependency QA). SHA256SUMS.txt covers historical evidence files, excluding itself.
