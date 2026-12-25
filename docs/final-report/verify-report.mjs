import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const evidenceRoot = path.resolve(repoRoot, 'docs', 'evidence');
const metricsPath = path.join(__dirname, 'data', 'metrics.json');
const chaptersDir = path.join(__dirname, 'chapters');
const mainTexPath = path.join(__dirname, 'main.tex');
const preamblePath = path.join(__dirname, 'preamble.tex');
const pdfPath = path.join(__dirname, 'CineNova-Final-Report.pdf');

const EXPECTED_CHAPTERS = [
  '00-cover-frontmatter.tex',
  '01-requirements.tex',
  '02-architecture.tex',
  '03-api-database.tex',
  '04-frontend.tex',
  '05-features-ui.tex',
  '06-security-testing.tex',
  '07-performance.tex',
  '08-deployment.tex',
  '09-contributions.tex',
  '10-conclusion.tex',
  '11-references.tex',
];

const FORBIDDEN_PATTERNS = [
  { name: 'Windows user path', regex: /C:\\Users\\/i },
  { name: 'macOS user path', regex: /\/Users\/[a-zA-Z0-9_-]+\// },
  { name: 'Private key block', regex: /BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY/ },
  { name: 'Hardcoded JWT secret', regex: /JWT_SECRET\s*=\s*['"]?[A-Za-z0-9+/=_-]{12,}/ },
  { name: 'Hardcoded SMTP password', regex: /SMTP_PASS\s*=\s*['"]?[^\s'"<]+/ },
  { name: 'Connection string with password', regex: /postgres(?:ql)?:\/\/[^:\s'"/]+:[^@\s'"/]+@/i },
  { name: 'Live Stripe key', regex: /sk_live_[A-Za-z0-9]+/ },
  { name: 'Placeholder TBD', regex: /\bTBD\b/ },
  { name: 'Placeholder TODO', regex: /\bTODO\b/ },
  { name: 'Lorem ipsum', regex: /lorem ipsum/i },
];

const FORBIDDEN_INTERNAL_REPORT_PATTERNS = [
  { name: 'Drive 403 note', regex: /copyRequiresWriterPermission|Google Drive.{0,30}403|không tải được đề bài/i },
  { name: 'Internal PR wording', regex: /\bPR này\b/i },
  { name: 'Internal issue status', regex: /giữ Issue #48/i },
  { name: 'Mistranslated idempotency', regex: /lũy nghiệm/i },
  { name: 'Overclaimed WCAG wording', regex: /0 vi phạm WCAG/i },
  { name: 'Unneeded lecturer grant note', regex: /cấp quyền giảng viên/i },
];

test('metrics.json sums and required keys match', () => {
  const metrics = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));
  const prSum = Object.values(metrics.prs.byAuthor).reduce((a, b) => a + b, 0);
  const commitSum = Object.values(metrics.git.nonMergeByRole).reduce((a, b) => a + b, 0);
  assert.equal(prSum, metrics.prs.total, 'PR author counts must sum to total');
  assert.equal(commitSum, metrics.git.nonMergeCommits, 'Role commit counts must sum to nonMergeCommits');
  assert.equal(
    metrics.git.nonMergeCommits + metrics.git.mergeCommits,
    metrics.git.totalCommits,
    'non-merge + merge commits must equal totalCommits'
  );
  assert.equal(metrics.selfAssessment.length, 5, 'Must include exactly the first 5 evaluation criteria');
  assert.deepEqual(
    metrics.selfAssessment.map((c) => c.criterion),
    ['Chức năng', 'Kiến trúc API, tài liệu', 'Kiến trúc front-end', 'Bảo mật, kiểm thử', 'Giao diện, responsive']
  );
});

test('LaTeX source structure is complete and Overleaf-compatible (no obsolete HTML pipeline)', () => {
  assert.ok(fs.existsSync(mainTexPath), 'main.tex must exist');
  assert.ok(fs.existsSync(preamblePath), 'preamble.tex must exist');
  assert.equal(fs.existsSync(path.join(__dirname, 'templates')), false, 'Obsolete HTML templates/ must be removed');
  assert.equal(fs.existsSync(path.join(__dirname, 'report.css')), false, 'Obsolete report.css must be removed');

  const files = fs.readdirSync(chaptersDir).filter((f) => f.endsWith('.tex')).sort();
  assert.deepEqual(files, EXPECTED_CHAPTERS);

  const mainTex = fs.readFileSync(mainTexPath, 'utf8');
  for (const ch of EXPECTED_CHAPTERS) {
    const stem = ch.replace(/\.tex$/, '');
    assert.ok(mainTex.includes(`\\input{chapters/${stem}}`), `main.tex must include ${stem}`);
  }
});

test('LaTeX chapters reference valid evidence images and contain zero secrets or internal clutter', () => {
  let imageCount = 0;
  const imgRegex = /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g;

  for (const file of [mainTexPath, preamblePath, ...EXPECTED_CHAPTERS.map((f) => path.join(chaptersDir, f))]) {
    const content = fs.readFileSync(file, 'utf8');
    const base = path.basename(file);

    for (const { name, regex } of FORBIDDEN_PATTERNS) {
      assert.equal(regex.test(content), false, `Forbidden pattern (${name}) in ${base}`);
    }
    for (const { name, regex } of FORBIDDEN_INTERNAL_REPORT_PATTERNS) {
      assert.equal(regex.test(content), false, `Internal/inaccurate phrase (${name}) in ${base}`);
    }

    let match;
    while ((match = imgRegex.exec(content)) !== null) {
      const rel = match[1];
      if (/^#\d+$/.test(rel)) continue; // skip LaTeX macro parameter
      const abs = path.resolve(evidenceRoot, rel);
      const relToEvidence = path.relative(evidenceRoot, abs);
      assert.ok(
        relToEvidence && !relToEvidence.startsWith('..') && !path.isAbsolute(relToEvidence),
        `Image path must stay inside docs/evidence/: ${rel}`
      );
      assert.ok(fs.existsSync(abs), `Missing image asset referenced in ${base}: ${rel}`);
      const buf = fs.readFileSync(abs);
      assert.ok(buf.length > 1024, `Image asset appears corrupt/empty: ${rel}`);
      imageCount += 1;
    }
  }

  assert.ok(imageCount >= 12, `Expected at least 12 embedded real screenshots, got ${imageCount}`);
});

test('all LaTeX label/ref cross-references resolve cleanly', () => {
  const allTex = EXPECTED_CHAPTERS.map((f) => fs.readFileSync(path.join(chaptersDir, f), 'utf8')).join('\n');
  const labels = new Set([...allTex.matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1]));
  const refs = [...allTex.matchAll(/\\ref\{([^}]+)\}/g)].map((m) => m[1]);
  for (const r of refs) {
    assert.ok(labels.has(r), `Unresolved LaTeX \\ref{${r}}`);
  }
});

test('compiled CineNova-Final-Report.pdf is valid and synced with handover docs', () => {
  assert.ok(fs.existsSync(pdfPath), 'CineNova-Final-Report.pdf must exist');
  const buf = fs.readFileSync(pdfPath);
  assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-', 'Output must be a valid PDF header');
  assert.ok(buf.length > 200 * 1024, `PDF too small (${buf.length} bytes)`);
  assert.ok(buf.length < 30 * 1024 * 1024, `PDF unexpectedly large (${buf.length} bytes)`);

  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const bytesFormatted = buf.length.toLocaleString('en-US');
  const rawPages = (buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
  if (rawPages > 0) {
    assert.ok(rawPages >= 12, `PDF page count unexpectedly low: ${rawPages}`);
  }

  const readmeText = fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8');
  assert.ok(readmeText.includes(sha256), `docs/final-report/README.md SHA-256 mismatch (expected ${sha256})`);
  assert.ok(readmeText.includes(bytesFormatted), `docs/final-report/README.md byte size mismatch (expected ${bytesFormatted})`);
  if (rawPages > 0) {
    assert.ok(readmeText.includes(`\`${rawPages}\` trang`), `docs/final-report/README.md page count mismatch (expected ${rawPages})`);
  }

  const checklistText = fs.readFileSync(path.join(repoRoot, 'docs', 'evidence', 'S-06', 'submission-form-checklist.md'), 'utf8');
  assert.ok(checklistText.includes(sha256), `submission-form-checklist.md SHA-256 mismatch (expected ${sha256})`);
  if (rawPages > 0) {
    assert.ok(checklistText.includes(`\`${rawPages}\` trang`), `submission-form-checklist.md page count mismatch (expected ${rawPages})`);
  }

  for (const file of [
    metricsPath,
    path.join(__dirname, 'README.md'),
    path.join(repoRoot, 'docs', 'evidence', 'S-06', 'final-report-handoff.md'),
    path.join(repoRoot, 'docs', 'evidence', 'S-06', 'submission-form-checklist.md'),
  ]) {
    const content = fs.readFileSync(file, 'utf8');
    for (const { name, regex } of FORBIDDEN_PATTERNS) {
      assert.equal(regex.test(content), false, `Forbidden pattern (${name}) in ${path.basename(file)}`);
    }
  }
});

test('metrics.json matches live repo route inventory and B-11 evidence JSONs', () => {
  const metrics = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));
  const routeInvRaw = execFileSync(
    process.execPath,
    [path.join(repoRoot, 'backend', 'scripts', 'd13-route-inventory.mjs')],
    { cwd: repoRoot, encoding: 'utf8' }
  );
  const routeInv = JSON.parse(routeInvRaw);
  assert.equal(metrics.openapi.mountedRestOps, routeInv.restRuntimeCount);
  assert.equal(routeInv.missing.length, metrics.openapi.missingRoutes);
  assert.equal(routeInv.stale.length, metrics.openapi.staleRoutes);

  const perf = JSON.parse(fs.readFileSync(path.join(repoRoot, 'docs', 'evidence', 'B-11', 'b11-perf-benchmark.json'), 'utf8'));
  assert.ok(metrics.performance.evidenceSha.includes(perf.sha));
  assert.ok(metrics.performance.mode.includes(perf.paymentHistoryMode));

  const qa = JSON.parse(fs.readFileSync(path.join(repoRoot, 'docs', 'evidence', 'B-11', 'b11-live-browser-qa.json'), 'utf8'));
  assert.equal(metrics.lighthouse.performance, qa.lighthouse.performance);
  assert.equal(metrics.lighthouse.accessibility, qa.lighthouse.accessibility);
  assert.equal(metrics.lighthouse.bestPractices, qa.lighthouse.bestPractices);
  assert.equal(metrics.lighthouse.seo, qa.lighthouse.seo);
  assert.equal(metrics.accessibility.cdpChecksPassed, qa.browserChecksPassed);
  assert.equal(metrics.accessibility.cdpChecksTotal, qa.browserChecksTotal);
});
