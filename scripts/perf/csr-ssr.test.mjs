import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./csr-ssr.mjs', import.meta.url));
const movie = '00000000-0000-4000-8000-000000000001';
const title = 'D08 Synthetic Movie';
test('standalone Chromium benchmark succeeds with visible title and rejects hidden title without partial JSON', { timeout: 120000 }, async t => {
  let hide = false;
  const dir = await mkdtemp(join(tmpdir(), 'd08-perf-regression-'));
  const server = createServer((req, res) => {
    if (req.url === '/api/v1/movies/' + movie) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ data: { title } }));
    } else if (req.url === '/movies/' + movie) {
      res.setHeader('Content-Type', 'text/html');
      // Raw CSR HTML must not contain the title; browser creates it after navigation.
      res.end('<!doctype html><h1></h1><script>document.querySelector("h1").textContent=' + JSON.stringify(title.split('').map(c => c.charCodeAt(0))) + '.map(c=>String.fromCharCode(c)).join("")</script>');
    } else if (req.url === '/share/movies/' + movie) {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html>' + (hide ? '<h1 hidden>' + title + '</h1><h1>Wrong movie</h1>' : '<h1>' + title + '</h1>'));
    } else { res.statusCode = 404; res.end(); }
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const args = out => [script, '--origin', origin, '--movie', movie, '--runs', '1', '--out', out];
  const good = join(dir, 'valid.json');
  await run(process.execPath, args(good), { timeout: 60000 });
  const report = JSON.parse(await readFile(good, 'utf8'));
  for (const target of ['CSR', 'SSR']) {
    assert.equal(report.targets[target].runs.length, 1);
    assert.ok(Number.isFinite(report.targets[target].runs[0].titleVisibleMs) && report.targets[target].runs[0].titleVisibleMs > 0);
    assert.ok(Number.isFinite(report.targets[target].runs[0].ttfbMs) && report.targets[target].runs[0].ttfbMs > 0);
  }
  hide = true;
  const bad = join(dir, 'invalid.json');
  await assert.rejects(run(process.execPath, args(bad), { timeout: 60000 }), error => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, /Movie title did not become visible within 30000 ms/);
    assert.doesNotMatch(error.stdout, /Per target: median/);
    return true;
  });
  await assert.rejects(access(bad), { code: 'ENOENT' });
});
