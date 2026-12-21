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
const cssPath = path.join(__dirname, 'report.css');
const templatesDir = path.join(__dirname, 'templates');
const pdfPath = path.join(__dirname, 'CineNova-Final-Report.pdf');

const EXPECTED_TEMPLATES = [
  '01-cover-and-toc.html',
  '02-requirements-and-usecases.html',
  '03-architecture-and-soa.html',
  '04-api-and-database.html',
  '05-frontend-and-ui.html',
  '06-security-and-testing.html',
  '07-performance-and-usability.html',
  '08-deployment-and-ops.html',
  '09-contributions-and-lessons.html',
  '10-self-assessment-and-submission.html',
];

const REQUIRED_SECTION_IDS = [
  'use-cases',
  'soa-architecture',
  'csr-ssr',
  'openapi',
  'database-erd',
  'frontend-architecture',
  'state-management',
  'ui-screenshots',
  'security-matrix',
  'service-auth-comparison',
  'testing-evidence',
  'coverage-report',
  'performance-explain-lighthouse',
  'responsive-a11y',
  'docker-cicd-deployment',
  'contributions',
  'lessons-learned',
  'self-assessment',
];

const FORBIDDEN_INTERNAL_REPORT_PATTERNS = [
  { name: 'Drive 403 note', regex: /copyRequiresWriterPermission|HTTP 403/i },
  { name: 'Internal PR wording', regex: /\bPR này\b/i },
  { name: 'Internal issue status', regex: /giữ Issue #48/i },
  { name: 'Mistranslated idempotency', regex: /lũy nghiệm/i },
  { name: 'Overclaimed WCAG wording', regex: /0 vi phạm WCAG/i },
  { name: 'Unneeded lecturer grant note', regex: /cấp quyền giảng viên/i },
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

test('all 10 HTML template files exist in sequence', () => {
  assert.ok(fs.existsSync(templatesDir), 'templates/ directory must exist');
  const files = fs.readdirSync(templatesDir).filter((f) => f.endsWith('.html')).sort();
  assert.deepEqual(files, EXPECTED_TEMPLATES);
});

test('assembled HTML resolves all tokens, images, required sections, and contains zero secrets', async () => {
  const { assembleReport } = await import('./build-report.mjs');
  const { html, imagesInlined } = assembleReport({ inlineImages: false });

  assert.equal(/\{\{[^}]+\}\}/.test(html), false, 'HTML must contain zero unresolved {{...}} tokens');
  assert.ok(imagesInlined >= 16, `Expected at least 16 referenced screenshots, got ${imagesInlined}`);

  for (const id of REQUIRED_SECTION_IDS) {
    const pattern = new RegExp(`id="${id}"`);
    assert.ok(pattern.test(html), `Missing required section id="${id}"`);
  }

  for (const { name, regex } of FORBIDDEN_PATTERNS) {
    assert.equal(regex.test(html), false, `Forbidden pattern detected in HTML: ${name}`);
  }
  for (const { name, regex } of FORBIDDEN_INTERNAL_REPORT_PATTERNS) {
    assert.equal(regex.test(html), false, `Internal/inaccurate phrase detected in formal report HTML: ${name}`);
  }

  const imgRegex = /data-evidence-src="([^"]+)"/g;
  let match;
  while ((match = imgRegex.exec(html)) !== null) {
    const relPath = match[1];
    const absPath = path.resolve(repoRoot, relPath);
    const relToEvidence = path.relative(evidenceRoot, absPath);
    assert.ok(
      relToEvidence && !relToEvidence.startsWith('..') && !path.isAbsolute(relToEvidence),
      `Image path must stay inside docs/evidence/: ${relPath}`
    );
    assert.ok(fs.existsSync(absPath), `Missing image asset: ${relPath}`);
    const imgBuf = fs.readFileSync(absPath);
    assert.ok(imgBuf.length > 1024, `Image asset appears empty/corrupt: ${relPath}`);
    const ext = path.extname(absPath).toLowerCase();
    const isPng =
      imgBuf.length >= 8 &&
      imgBuf[0] === 0x89 && imgBuf[1] === 0x50 && imgBuf[2] === 0x4e && imgBuf[3] === 0x47 &&
      imgBuf[4] === 0x0d && imgBuf[5] === 0x0a && imgBuf[6] === 0x1a && imgBuf[7] === 0x0a;
    const isJpeg = imgBuf.length >= 3 && imgBuf[0] === 0xff && imgBuf[1] === 0xd8 && imgBuf[2] === 0xff;
    assert.ok(
      (ext === '.png' && isPng) || ((ext === '.jpg' || ext === '.jpeg') && isJpeg),
      `Image asset has invalid magic header: ${relPath}`
    );
  }
});

test('compiled CineNova-Final-Report.pdf is valid, sized properly, and has expected page count', () => {
  assert.ok(fs.existsSync(pdfPath), 'CineNova-Final-Report.pdf must exist');
  const buf = fs.readFileSync(pdfPath);
  assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-', 'Output must be a valid PDF header');
  assert.ok(buf.length > 200 * 1024, `PDF too small (${buf.length} bytes)`);
  assert.ok(buf.length < 30 * 1024 * 1024, `PDF unexpectedly large (${buf.length} bytes)`);

  const text = buf.toString('latin1');
  const pageMatches = text.match(/\/Type\s*\/Page\b(?!s)/g) || [];
  assert.ok(
    pageMatches.length >= 18 && pageMatches.length <= 55,
    `PDF page count out of expected bounds [18..55]: ${pageMatches.length}`
  );
});

test('docs/final-report source files and markdown docs contain no secrets or local paths and match PDF checksum', () => {
  const checkedFiles = [
    metricsPath,
    cssPath,
    path.join(__dirname, 'README.md'),
    path.join(repoRoot, 'docs', 'evidence', 'S-06', 'final-report-handoff.md'),
    path.join(repoRoot, 'docs', 'evidence', 'S-06', 'submission-form-checklist.md'),
  ];
  for (const file of checkedFiles) {
    assert.ok(fs.existsSync(file), `Required handover/source file missing: ${path.relative(repoRoot, file)}`);
    const content = fs.readFileSync(file, 'utf8');
    for (const { name, regex } of FORBIDDEN_PATTERNS) {
      assert.equal(regex.test(content), false, `Forbidden pattern (${name}) in ${path.basename(file)}`);
    }
  }

  const pdfBuf = fs.readFileSync(pdfPath);
  const sha256 = crypto.createHash('sha256').update(pdfBuf).digest('hex');
  const bytesFormatted = pdfBuf.length.toLocaleString('en-US');
  const pages = (pdfBuf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;

  const readmeText = fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8');
  assert.ok(readmeText.includes(sha256), `docs/final-report/README.md SHA-256 mismatch (expected ${sha256})`);
  assert.ok(readmeText.includes(bytesFormatted), `docs/final-report/README.md byte size mismatch (expected ${bytesFormatted})`);
  assert.ok(readmeText.includes(`\`${pages}\` trang`), `docs/final-report/README.md page count mismatch (expected ${pages})`);

  const checklistText = fs.readFileSync(path.join(repoRoot, 'docs', 'evidence', 'S-06', 'submission-form-checklist.md'), 'utf8');
  assert.ok(checklistText.includes(sha256), `submission-form-checklist.md SHA-256 mismatch (expected ${sha256})`);
  assert.ok(checklistText.includes(`\`${pages}\` trang`), `submission-form-checklist.md page count mismatch (expected ${pages})`);
});

test('metrics.json matches live repo route inventory and B-11 evidence JSONs', () => {
  const metrics = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));

  const routeInvRaw = execFileSync(
    process.execPath,
    [path.join(repoRoot, 'backend', 'scripts', 'd13-route-inventory.mjs')],
    { cwd: repoRoot, encoding: 'utf8' }
  );
  const routeInv = JSON.parse(routeInvRaw);
  assert.equal(metrics.openapi.mountedRestOps, routeInv.restRuntimeCount, 'mountedRestOps must match d13-route-inventory.mjs');
  assert.equal(routeInv.missing.length, metrics.openapi.missingRoutes, 'missingRoutes must match route inventory');
  assert.equal(routeInv.stale.length, metrics.openapi.staleRoutes, 'staleRoutes must match route inventory');

  const perf = JSON.parse(fs.readFileSync(path.join(repoRoot, 'docs', 'evidence', 'B-11', 'b11-perf-benchmark.json'), 'utf8'));
  assert.ok(metrics.performance.evidenceSha.includes(perf.sha), `performance.evidenceSha must reference ${perf.sha}`);
  assert.ok(metrics.performance.mode.includes(perf.paymentHistoryMode), `performance.mode must disclose ${perf.paymentHistoryMode}`);

  const qa = JSON.parse(fs.readFileSync(path.join(repoRoot, 'docs', 'evidence', 'B-11', 'b11-live-browser-qa.json'), 'utf8'));
  assert.equal(metrics.lighthouse.performance, qa.lighthouse.performance);
  assert.equal(metrics.lighthouse.accessibility, qa.lighthouse.accessibility);
  assert.equal(metrics.lighthouse.bestPractices, qa.lighthouse.bestPractices);
  assert.equal(metrics.lighthouse.seo, qa.lighthouse.seo);
  assert.equal(metrics.accessibility.cdpChecksPassed, qa.browserChecksPassed);
  assert.equal(metrics.accessibility.cdpChecksTotal, qa.browserChecksTotal);
});
