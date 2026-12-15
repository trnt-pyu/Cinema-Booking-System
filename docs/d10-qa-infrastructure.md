# D10 QA Infrastructure — Phase 1/2, #42 / #99

Supersedes environment/runner instructions in the historical Foundation document, not its evidence. Main baseline `55cc4bc2c4ce84bb56bc785d7d111e24b46a91bf`. No application code or shared dev/staging Compose changed.

- Seven containers: frontend, Core, Payment, Notification, business PostgreSQL, separate Notification PostgreSQL, Mailpit. Core/Payment still share the business DB role per main; D12 Phase 3 remains pending.
- Random project, distinct per-run credentials and Ed25519 pairs, separate volumes and internal receipt network. Payment/Notification/DB ports not published. Frontend/Core/Mailpit random loopback ports; three simultaneous reservations then release before Compose bind. Residual port race fails startup rather than falling back to another project. Verify actual project labels, mappings, network and credential separation, health before tests.
- Core currently sends Auth SMTP directly; signed D11 transport probe from Core container exercises actual Notification, SMTP, replay and one sent receipt, not integrated Auth/Booking/Ticket/cancellation delivery. Payment readiness and frontend proxy denial do not establish checkout acceptance.
- Empty explicit env file; no real .env. No raw Compose config, inspect or logs. Failure diagnostics project safe service states and fixed event/status counts from last 100 log lines per service. Unparsed lines counted, not retained. Playwright traces/screenshots/video stay off. Reports use synthetic data only.
- On failure/SIGINT/SIGTERM terminate active child (POSIX process group), capture diagnostics before project-scoped down -v, assert zero labelled containers/volumes/networks. Windows child termination best effort; hard kill/daemon outage/runner eviction cannot guarantee cleanup.
- Keep full PostgreSQL integration suite in its own existing CI DB; do not reset live browser QA DB or start competing processes. E2E all main PRs/pushes intentionally, including docs-only, to avoid skipped final acceptance. No retries or weakened assertions.

## Run (PowerShell)
```powershell
cd e2e
npm.cmd ci --no-audit --no-fund
npx.cmd playwright install chromium
node --test scripts/qa-utils.test.mjs
npm.cmd run test:list
npm.cmd run test:qa
# Replace <project> with exact printed project name:
npm.cmd run report -- qa-runs/<project>/playwright-report
```
Per-run reports in ignored qa-runs/<project>; CI uploads summary (including actual checkout/tree), safe diagnostics and HTML, seven-day retention. A separate Linux CI lifecycle probe starts a second real stack, sends SIGTERM after all seven services are healthy, requires runner exit 1 and FAIL/interrupted/cleanup=true, verifies sanitized diagnostics and zero project-labelled resources again. Its expected-interruption.json marks that intentional failure as a successful lifecycle regression; it is not a failed business test. No secret file is written by runner; Docker container config exists until cleanup.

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

Keep #99 and #42 open. Five business flows, integrated D11 callers, D12, performance/coverage/accessibility and final cloud release remain pending.

### Review follow-up
Keep E2E on docs-only changes for exact-candidate verification; a skipped mandatory check is not acceptance. Artifact upload warns if setup fails before any report exists; the original failure still fails the job. The runner verifies frontend credential separation and Mailpit network isolation symmetrically. Dynamic service-name projection includes one-shot setup services without retaining their raw logs. Random loopback reservation still has a bind race; never fall back to another project's endpoint.

## Integrated restricted QA preparation (before S08 merge)
The same runner now detects the complete D13 bootstrap in the checkout. On a current-main merge-test tree it selects root Compose + D13 override + `docker-compose.e2e-integrated.yml`, with an independent project and no host binds or Payment/DB ports. It reuses the actual migrator, catalogue allowlist, generated private volume credentials and three restricted runtime roles; checks one-shot exit codes, private read-only runtime mounts, role/session/database, ACL/timeout verifier and SQLSTATE 42501 for cross-owner operations. The historic branch without all three D13 files retains Foundation-only topology; partial bootstrap fails closed. Neither path claims five-flow acceptance. The runner checks clean tracked/nonignored worktree and records topology/tree, builds before final port reservation, and retains the same signal/cleanup path. Do not sync S08's unmerged branch; final local/release acceptance requires a reviewed main containing S08 and an integrated restricted run. Existing application, root Compose and production configuration are unchanged.

### Current-main Foundation contract and sanitized reports
The first restricted merge-test run (179253a, run 49487406398) passed seven helper cases, all actual restricted bootstrap/negative SQL, network/readiness and signed Notification probes, then passed 10/11 browser cases. F09 expected obsolete HTTP 201; A16 registration now deliberately returns 202 for both account states to prevent account enumeration. The updated test asserts exact 202 and response fields in integrated mode, still verifies actual OTP/login, verified role/profile, cookie rotation, authorization and logout; legacy topology retains exact 201. S08 profile/menu selectors are selected only when its tracked catalogue is present. CI publishes only fixed case IDs, outcomes, attempts and durations in JSON and sanitized HTML; no raw Playwright errors/steps, DOM snapshots or native HTML report are uploaded. Native HTML remains local-only; keep it private. Runner rejects skipped, expected-failure, missing, duplicate or retried mandatory cases even when Playwright exits zero. These changes require re-verification; no final five-flow PASS claimed.
