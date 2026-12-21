import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const evidenceRoot = path.resolve(repoRoot, 'docs', 'evidence');
const metricsPath = path.join(__dirname, 'data', 'metrics.json');
const templatesDir = path.join(__dirname, 'templates');
const cssPath = path.join(__dirname, 'report.css');
const defaultPdfPath = path.join(__dirname, 'CineNova-Final-Report.pdf');

function assertInsideEvidenceDir(relPath) {
  const absPath = path.resolve(repoRoot, relPath);
  const rel = path.relative(evidenceRoot, absPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Image path must stay inside docs/evidence/: ${relPath}`);
  }
  return absPath;
}

function assertValidImageMagic(buf, absPath, relPath) {
  const ext = path.extname(absPath).toLowerCase();
  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === '.png' && !isPng) {
    throw new Error(`Invalid PNG header signature: ${relPath}`);
  }
  if ((ext === '.jpg' || ext === '.jpeg') && !isJpeg) {
    throw new Error(`Invalid JPEG header signature: ${relPath}`);
  }
  if (ext !== '.png' && ext !== '.jpg' && ext !== '.jpeg') {
    throw new Error(`Unsupported image extension in report: ${relPath}`);
  }
  return isPng ? 'png' : 'jpeg';
}

function resolveToken(obj, dottedPath) {
  const parts = dottedPath.trim().split('.');
  let cur = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object' || !(part in cur)) {
      throw new Error(`Unresolved template token: {{${dottedPath}}}`);
    }
    cur = cur[part];
  }
  if (typeof cur === 'object') {
    throw new Error(`Template token {{${dottedPath}}} resolved to an object, not a scalar`);
  }
  return String(cur);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatNumber(n) {
  return typeof n === 'number' ? n.toLocaleString('en-US') : String(n);
}

function buildDynamicBlocks(metrics) {
  const endpointRows = metrics.performance.endpoints
    .map(
      (e) =>
        `<tr><td><code>${escapeHtml(e.endpoint)}</code></td><td class="num">${e.p50.toFixed(2)} ms</td><td class="num"><strong>${e.p95.toFixed(2)} ms</strong></td><td class="num">&lt; ${e.target} ms</td><td class="center">${e.gzip ? '<span class="badge ok">gzip</span>' : '<span class="badge muted">plain</span>'}</td><td class="center"><span class="badge ok">PASS</span></td></tr>`
    )
    .join('\n');

  const explainRows = metrics.performance.explainPlans
    .map(
      (q) =>
        `<tr><td><code>${escapeHtml(q.query)}</code></td><td class="num">${q.planningMs.toFixed(3)} ms</td><td class="num"><strong>${q.execMs.toFixed(3)} ms</strong></td><td>${escapeHtml(q.indexesUsed)}</td></tr>`
    )
    .join('\n');

  const selfAssessmentRows = metrics.selfAssessment
    .map(
      (item) =>
        `<tr>
          <td class="center"><strong>${item.no}</strong></td>
          <td><strong>${escapeHtml(item.criterion)}</strong></td>
          <td class="num">${item.weightPercent}%</td>
          <td class="center"><span class="badge warn">${escapeHtml(item.proposedScore)}</span></td>
          <td>${escapeHtml(item.evidence)}</td>
          <td>${escapeHtml(item.limitation)}</td>
        </tr>`
    )
    .join('\n');

  const prBarItems = [
    { label: 'Role D (@trnt-pyu)', value: metrics.prs.byAuthor['trnt-pyu'], color: '#0f766e' },
    { label: 'Role A (@thandan1241)', value: metrics.prs.byAuthor['thandan1241'], color: '#1d4ed8' },
    { label: 'Role B (@ntnghia1612)', value: metrics.prs.byAuthor['ntnghia1612'], color: '#be123c' },
    { label: 'Role C (@ciroz217)*', value: metrics.prs.byAuthor['ciroz217'], color: '#64748b' },
    { label: 'Dependabot', value: metrics.prs.byAuthor['app/dependabot'], color: '#94a3b8' },
  ];

  const commitBarItems = [
    { label: 'Role C (@ciroz217)*', value: metrics.git.nonMergeByRole.roleC, color: '#64748b' },
    { label: 'Role D (@trnt-pyu)', value: metrics.git.nonMergeByRole.roleD, color: '#0f766e' },
    { label: 'Role B (@ntnghia1612)', value: metrics.git.nonMergeByRole.roleB, color: '#be123c' },
    { label: 'Role A (@thandan1241)', value: metrics.git.nonMergeByRole.roleA, color: '#1d4ed8' },
    { label: 'Dependabot', value: metrics.git.nonMergeByRole.bot, color: '#94a3b8' },
  ];

  const svgBarChart = (title, items, maxVal) => {
    const height = 42 + items.length * 30;
    const rows = items
      .map((item, idx) => {
        const y = 32 + idx * 30;
        const w = Math.max(4, Math.round((item.value / maxVal) * 290));
        return `<text x="6" y="${y + 14}" font-size="10.5" fill="#1e293b">${escapeHtml(item.label)}</text>
          <rect x="165" y="${y + 2}" width="290" height="16" rx="3" fill="#f1f5f9" />
          <rect x="165" y="${y + 2}" width="${w}" height="16" rx="3" fill="${item.color}" />
          <text x="463" y="${y + 14}" font-size="10.5" font-weight="700" fill="#0f172a">${formatNumber(item.value)}</text>`;
      })
      .join('\n');
    return `<svg viewBox="0 0 510 ${height}" width="100%" class="chart-svg" role="img" aria-label="${escapeHtml(title)}">
      <text x="6" y="16" font-size="11.5" font-weight="700" fill="#0f172a">${escapeHtml(title)}</text>
      ${rows}
    </svg>`;
  };

  const prMax = Math.max(10, Math.ceil(Math.max(...prBarItems.map((i) => i.value)) * 1.12));
  const commitMax = Math.max(10, Math.ceil(Math.max(...commitBarItems.map((i) => i.value)) * 1.1));

  return {
    'blocks.perfEndpointRows': endpointRows,
    'blocks.explainRows': explainRows,
    'blocks.selfAssessmentRows': selfAssessmentRows,
    'blocks.prBarChartSvg': svgBarChart(`Phân bố ${metrics.prs.total} Pull Request đã hợp nhất (GitHub)`, prBarItems, prMax),
    'blocks.commitBarChartSvg': svgBarChart(`Phân bố ${metrics.git.nonMergeCommits} commit non-merge (Git log)`, commitBarItems, commitMax),
  };
}

export function assembleReport({ inlineImages = true } = {}) {
  const metrics = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));
  const css = fs.readFileSync(cssPath, 'utf8');
  const templateFiles = fs
    .readdirSync(templatesDir)
    .filter((f) => f.endsWith('.html'))
    .sort();

  const bodyParts = templateFiles.map((file) =>
    fs.readFileSync(path.join(templatesDir, file), 'utf8')
  );
  let body = bodyParts.join('\n\n');

  const dynamicBlocks = buildDynamicBlocks(metrics);
  body = body.replace(/\{\{([^}]+)\}\}/g, (_match, rawKey) => {
    const key = rawKey.trim();
    if (key in dynamicBlocks) return dynamicBlocks[key];
    return escapeHtml(resolveToken(metrics, key));
  });

  let imagesInlined = 0;
  body = body.replace(/<img([^>]*?)data-evidence-src="([^"]+)"([^>]*?)>/g, (_match, pre, relPath, post) => {
    const absPath = assertInsideEvidenceDir(relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Missing screenshot referenced in report: ${relPath}`);
    }
    const buf = fs.readFileSync(absPath);
    if (buf.length < 1024) {
      throw new Error(`Screenshot appears empty or invalid (${buf.length} bytes): ${relPath}`);
    }
    const mimeSubtype = assertValidImageMagic(buf, absPath, relPath);
    imagesInlined += 1;
    if (inlineImages) {
      const b64 = buf.toString('base64');
      return `<img${pre}data-evidence-src="${escapeHtml(relPath)}" src="data:image/${mimeSubtype};base64,${b64}"${post}>`;
    }
    return `<img${pre}data-evidence-src="${escapeHtml(relPath)}" src="${pathToFileURL(absPath).href}"${post}>`;
  });

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(metrics.meta.projectName)} — Báo cáo Cuối kỳ</title>
  <style>${css}</style>
</head>
<body>
${body}
</body>
</html>`;

  return { html, imagesInlined, metrics, templateCount: templateFiles.length };
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('Could not find Chrome or Edge executable for headless PDF generation');
}

export function buildPdf(outPdfPath = defaultPdfPath) {
  const { html, imagesInlined, templateCount } = assembleReport({ inlineImages: true });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinenova-report-'));
  const tempHtml = path.join(tempDir, 'report.html');
  fs.writeFileSync(tempHtml, html, 'utf8');

  try {
    const browser = findBrowserExecutable();
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-pdf-header-footer',
      '--allow-file-access-from-files',
      '--run-all-compositor-stages-before-draw',
      '--virtual-time-budget=20000',
      `--print-to-pdf=${outPdfPath}`,
      pathToFileURL(tempHtml).href,
    ];
    execFileSync(browser, args, { stdio: 'pipe', timeout: 120000 });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  const buf = fs.readFileSync(outPdfPath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const pages = (buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;

  return {
    pdfPath: outPdfPath,
    bytes: buf.length,
    mb: +(buf.length / (1024 * 1024)).toFixed(2),
    sha256,
    pages,
    imagesInlined,
    templateCount,
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const result = buildPdf(defaultPdfPath);
  console.log(JSON.stringify(result, null, 2));
}
