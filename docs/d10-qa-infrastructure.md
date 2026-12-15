# D10 QA Infrastructure — integrated acceptance (#42 / #99)

Current operating instructions for the S08-integrated candidate; original Foundation evidence is historical. S08 #178 has merged into main `3ba43d4cfc82eae09ca13369a1bc056a3444aef7`. Previously verified D10 HEAD `709809ee9e80301d5a5e92c219e5196a23a4553f`, merge-test checkout `e98cf02e7c2ca59d3c5c73596feb78767a9c7ea4`: [21/21 checks](https://github.com/trnt-pyu/Cinema-Booking-System/commit/709809ee9e80301d5a5e92c219e5196a23a4553f/checks), [16/16 Playwright and lifecycle PASS](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49524199398). Review-follow-up changes require fresh CI.

## Current QA contract

- Seven runtime containers: frontend, Core, Payment, Notification, business PostgreSQL, separate Notification PostgreSQL, Mailpit. D13 bootstrap generates per-run credentials and read-only runtime mounts; Core/Payment/Notification use separate restricted identities. Negative SQL 42501, readiness, role/session and credential/network separation are required.
- Integrated runner uses root Compose + D13 override + `docker-compose.e2e-integrated.yml` and reviewed S08 catalogue. Partial D13 bootstrap fails closed; restricted topology without S08 fails preflight. Historical Foundation topology remains available only for the corresponding legacy tree and cannot certify the integrated release.
- Unique project/volumes, no host binds or published DB/Payment/Notification ports. Frontend/Core/Mailpit use random loopback ports, re-reserved after build just before startup. Residual port race fails closed. No existing dev/staging resources are touched.
- Real Core/Payment/Notification REST, sandbox email, signed D11 replay and durable receipts, five integrated flows plus 11 Foundation cases. E2E-03 and E2E-04 provision their own showtime and standard/VIP/couple seats via Admin UI in a separate context; no dependency on E2E-01. The D13/S08 seed must still provide active products; the runner provisions six QA role accounts. No mock success.
- Mandatory report contract: 16 integrated cases, no skip, expected failure or retry. Restart compares business and receipt row digests, verifies restricted roles and readiness again. Existing PostgreSQL integration runs in its own CI database, not the browser DB.
- No raw secrets, config, logs, screenshot/trace/video uploads. Safe reporter emits only fixed IDs/statuses/durations/attempts and bounded source locations; diagnostics project allowlisted service names/event/status counts. Native HTML remains local/private.
- On failure/SIGINT/SIGTERM terminate child (POSIX process group), capture sanitized diagnostics, down only this project with volumes and verify zero labelled resources. Windows child termination best effort; SIGKILL/daemon outage/runner eviction may require manual recovery.

## Run (PowerShell)

From repository root, commit or stash changes and verify a clean worktree before running. Runner records HEAD/tree and rejects tracked or nonignored untracked changes without printing filenames. Preflight failures expose fixed reason codes (e.g. DIRTY_WORKTREE, GIT_STATUS_UNAVAILABLE, S08_CATALOG_MISSING, PROJECT_ALREADY_EXISTS) in stderr and qa-summary.json, not raw errors.

```powershell
cd e2e
npm.cmd ci --no-audit --no-fund
npx.cmd playwright install chromium
node --test scripts/qa-utils.test.mjs
$env:D10_QA_TOPOLOGY = 'restricted'
npm.cmd run test:list -- --reporter=list
Remove-Item Env:D10_QA_TOPOLOGY
npm.cmd run test:qa
# Replace <project> with the exact printed project name:
npm.cmd run report -- qa-runs/<project>/playwright-report
```

Optional visible browser: `npm.cmd run test:qa -- --headed`. Full runner deliberately does not accept spec filters. Raw Playwright spec runs are only for debugging with a separately prepared disposable restricted stack, matching loopback origins, per-run demo role credentials and active product seed. Never use a working or production database; partial runs cannot certify mandatory acceptance.

Per-run reports in ignored qa-runs/<project>. CI uploads sanitized JSON/HTML summaries and diagnostics, not native HTML; seven-day retention. Separate Linux CI SIGTERM regression starts another real stack, interrupts after seven healthy services, requires exit 1, FAIL/interrupted/cleanup=true, sanitized diagnostics and zero labelled resources. expected-interruption.json records intentional interruption as lifecycle PASS.

## Forced-interruption recovery (exact abandoned QA project only)
```powershell
$p = 'cinema-d10-e2e-REPLACE_WITH_EXACT_12_HEX'
if ($p -notmatch '^cinema-d10-e2e-[0-9a-f]{12}$') { throw 'Invalid QA project' }
$label = "label=com.docker.compose.project=$p"
docker ps -a --filter $label
docker volume ls --filter $label
docker network ls --filter $label
# Confirm the exact abandoned project first; never prune or remove shared resources.
docker ps -aq --filter $label | ForEach-Object { docker rm -f $_ }
docker network ls -q --filter $label | ForEach-Object { docker network rm $_ }
docker volume ls -q --filter $label | ForEach-Object { docker volume rm $_ }
```

## Review follow-up and remaining acceptance

- Keep E2E on docs-only changes for mandatory exact-candidate checks; artifact upload uses warn when setup fails before reports. Keep existing workflow/job names until branch protection requirements are verified.
- Safe preflight codes, UTF-8 decoding and early integrated test discovery have regression/CI checks. Integrated profile assertions are mandatory; historical F09 retains its original contract only on Foundation topology.
- [Evidence index](evidence/D-10/README.md) and current PR checks identify verified candidate scope. HTTPS Secure cookies, cloud ingress, five cloud flows, deployment/rollback, full traceability and final handover remain release gates under #42. Background refresh timer, password reset/change and A07 details use shared suites where evidenced; browser coverage limitations are not blanket PASS.
