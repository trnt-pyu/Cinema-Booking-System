import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const metricsPath = path.join(__dirname, 'data', 'metrics.json');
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
  'final-checklist',
  'self-assessment',
  'submission-pack',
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

  const imgRegex = /data-evidence-src="([^"]+)"/g;
  let match;
  while ((match = imgRegex.exec(html)) !== null) {
    const relPath = match[1];
    assert.ok(relPath.startsWith('docs/evidence/'), `Image path must stay inside docs/evidence/: ${relPath}`);
    const absPath = path.resolve(repoRoot, relPath);
    assert.ok(fs.existsSync(absPath), `Missing image asset: ${relPath}`);
    assert.ok(fs.statSync(absPath).size > 1024, `Image asset appears empty/corrupt: ${relPath}`);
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

test('docs/final-report markdown docs contain no secrets or local paths', () => {
  const mdFiles = [
    path.join(__dirname, 'README.md'),
    path.join(repoRoot, 'docs', 'evidence', 'S-06', 'final-report-handoff.md'),
    path.join(repoRoot, 'docs', 'evidence', 'S-06', 'submission-form-checklist.md'),
  ];
  for (const file of mdFiles) {
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const { name, regex } of FORBIDDEN_PATTERNS) {
      assert.equal(regex.test(content), false, `Forbidden pattern (${name}) in ${path.basename(file)}`);
    }
  }
});
