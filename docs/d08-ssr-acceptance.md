# D08 SSR Preview acceptance — #130 / #118

Baseline: `10125493843b9e4099ec461ea07e7113b81f183c`. #142 implemented routing; this follow-up adds repeatable HTTP and browser verification. Historical evidence is unchanged. No expansion of the public firewall.

## Production-image rehearsal
The existing local-qa runner now executes the original smoke and SSR acceptance in all three isolated database/image lifecycle phases. Verify real public movie GET/HEAD, OG/canonical, 60s public cache, no cookies, CSP, invalid/absent IDs, denial of extra paths and unsupported methods, private/internal reads, direct SPA navigation and Swagger. The POST probe is an empty request to the SSR read-only URL, never a booking or other business write.

## Live HTTPS benchmark
The new cloud workflow is read-only, has full action SHA pins and no secret or deployment rights. It probes the fixed approved Render URL for this same-repository PR and manual dispatch (not external forks). Node TLS verification remains enabled. The report stores status, selected non-secret headers and public movie ID/title, never raw HTTP bodies or credentials. It fails on a failed check; skipped benchmark is not a pass.

Chromium measures ten fresh browser contexts per page, alternating CSR and SSR for the same movie, default network/CPU, reporting raw TTFB, FCP, LCP, title visibility, response end, bytes and requests. Require all 20 navigations, correct original HTML and observed movie title. Required title visibility and TTFB must be finite and positive in every run; a title timeout (30 seconds) aborts the standalone CLI with nonzero exit and no partial result. Unexpected navigation/representation and missing snapshots also fail closed. Optional unavailable metrics remain null. Output files must be fresh (exclusive creation). Server may be warm after preflight; fresh browser context is not proof of a cold server. Page content differs; no universal SSR speed claim.

The local-only regression job runs on matching PR paths (including future branches), independent of the live-origin guard. A real loopback Chromium fixture verifies a successful CSR/SSR measurement and a hidden title timeout after an earlier successful sample, with no partial JSON. Metadata tests require a single trusted canonical and og:url in the document head and reject missing, duplicate or conflicting tags. The forwarded-host probe explicitly verifies both trusted URLs plus absence of the injected host.

## Owner deployment provenance
Record the Render dashboard's Live commit SHA, deployment timestamp and sanitized startup/migration/readiness log. A workflow checkout SHA is not runtime SHA. If old, deploy a reviewed green main commit and rerun. Do not enable seed on existing cloud data or public Auth. Download raw HTTP/benchmark artifacts within seven days. Preserve checksums when archiving evidence. Keep #130 open until deployed SHA, HTTPS and benchmark are verified; keep #118 and #42 open for broader acceptance.

Local reproduction from repo root (PowerShell):
```powershell
$origin = 'https://cinema-booking-staging.onrender.com'
$http = Join-Path $env:TEMP ('d08-http-' + [guid]::NewGuid() + '.json')
node deploy/staging/ssr-acceptance.mjs $origin --out $http
if ($LASTEXITCODE -ne 0) { throw 'SSR acceptance failed' }
$movie = (Get-Content $http -Raw | ConvertFrom-Json).movie.id
npm.cmd --prefix scripts/perf ci --ignore-scripts --no-audit --no-fund
node scripts/perf/node_modules/playwright-core/cli.js install chromium
node scripts/perf/csr-ssr.mjs --self-test
node --test deploy/staging/ssr-metadata.test.mjs scripts/perf/csr-ssr.test.mjs
if ($LASTEXITCODE -ne 0) { throw 'Benchmark regression failed' }
node scripts/perf/csr-ssr.mjs --origin $origin --movie $movie --runs 10 --out (Join-Path $env:TEMP ('d08-perf-' + [guid]::NewGuid() + '.json'))
```
