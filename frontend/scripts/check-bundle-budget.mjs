import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { execSync } from 'node:child_process';

const BUDGET_BYTES = 250 * 1024;
const distDir = resolve(process.cwd(), 'dist');
const indexPath = join(distDir, 'index.html');
const outIndex = process.argv.indexOf('--out');
const outPath = outIndex >= 0 ? process.argv[outIndex + 1] : null;

const html = readFileSync(indexPath, 'utf8');
const assetPaths = new Set();

for (const match of html.matchAll(/<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+\.js)"/gi)) {
  assetPaths.add(match[1]);
}
for (const match of html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="([^"]+\.js)"/gi)) {
  assetPaths.add(match[1]);
}

if (assetPaths.size === 0) {
  console.error('No initial module scripts found in dist/index.html');
  process.exit(1);
}

const visited = new Set();
const queue = [...assetPaths].map((rel) => rel.replace(/^\/+/, ''));
const chunks = [];
let totalRawBytes = 0;
let totalGzipBytes = 0;

while (queue.length > 0) {
  const cleanRel = queue.shift();
  if (visited.has(cleanRel)) continue;
  visited.add(cleanRel);

  const fullPath = join(distDir, cleanRel);
  const buf = readFileSync(fullPath);
  const code = buf.toString('utf8');
  const baseDir = dirname(cleanRel);
  for (const match of code.matchAll(/(?:import|export)\s+[^'"]*?\bfrom\s*['"](\.[^'"]+\.js)['"]|import\s*['"](\.[^'"]+\.js)['"]/g)) {
    const specifier = match[1] || match[2];
    if (!specifier) continue;
    const resolved = join(baseDir, specifier).replace(/\\/g, '/');
    if (!visited.has(resolved)) queue.push(resolved);
  }

  const gzipBytes = gzipSync(buf, { level: 9 }).length;
  totalRawBytes += buf.length;
  totalGzipBytes += gzipBytes;
  chunks.push({
    file: cleanRel,
    rawBytes: buf.length,
    rawKb: Number((buf.length / 1024).toFixed(2)),
    gzipBytes,
    gzipKb: Number((gzipBytes / 1024).toFixed(2)),
  });
}

let sha = 'unknown';
try { sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch { /* ignore */ }

const report = {
  sha,
  measuredAt: new Date().toISOString(),
  route: '/',
  budgetKb: 250,
  budgetBytes: BUDGET_BYTES,
  totalRawKb: Number((totalRawBytes / 1024).toFixed(2)),
  totalGzipKb: Number((totalGzipBytes / 1024).toFixed(2)),
  totalGzipBytes,
  pass: totalGzipBytes <= BUDGET_BYTES,
  chunks: chunks.sort((a, b) => b.gzipBytes - a.gzipBytes),
};

const json = JSON.stringify(report, null, 2);
if (outPath) {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${json}\n`, 'utf8');
}
console.log(json);

if (!report.pass) {
  console.error(`FAIL: Initial JS bundle ${report.totalGzipKb} KB gzip exceeds 250 KB gzip budget.`);
  process.exit(1);
}
process.exit(0);
