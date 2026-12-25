import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mainTexPath = path.join(__dirname, 'main.tex');
const defaultPdfPath = path.join(__dirname, 'CineNova-Final-Report.pdf');

function findLatexCompiler() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(localAppData, 'Programs', 'tectonic', 'tectonic.exe'),
    'tectonic',
    'xelatex',
  ];
  for (const cmd of candidates) {
    if (path.isAbsolute(cmd)) {
      if (fs.existsSync(cmd)) return { bin: cmd, kind: 'tectonic' };
    } else {
      try {
        execFileSync(cmd, ['--version'], { stdio: 'ignore' });
        return { bin: cmd, kind: cmd.includes('tectonic') ? 'tectonic' : 'xelatex' };
      } catch {
        // try next
      }
    }
  }
  throw new Error('No XeLaTeX compiler found (install tectonic or xelatex)');
}

export function buildPdf(outPdfPath = defaultPdfPath) {
  const compiler = findLatexCompiler();
  const outDir = path.dirname(outPdfPath);

  let pages = 0;
  if (compiler.kind === 'tectonic') {
    execFileSync(compiler.bin, ['--outdir', outDir, '--keep-logs', mainTexPath], {
      cwd: __dirname,
      stdio: 'inherit',
      timeout: 300000,
    });
    const produced = path.join(outDir, 'main.pdf');
    if (produced !== outPdfPath && fs.existsSync(produced)) {
      fs.renameSync(produced, outPdfPath);
    }
    const logFile = path.join(outDir, 'main.log');
    if (fs.existsSync(logFile)) {
      const logText = fs.readFileSync(logFile, 'utf8');
      const m = logText.match(/Output written on .*?\((\d+)\s+pages?/i);
      if (m) pages = Number(m[1]);
      fs.unlinkSync(logFile);
    }
  } else {
    for (let pass = 0; pass < 2; pass++) {
      execFileSync(compiler.bin, ['-interaction=nonstopmode', '-halt-on-error', `-output-directory=${outDir}`, mainTexPath], {
        cwd: __dirname,
        stdio: 'inherit',
        timeout: 300000,
      });
    }
    const produced = path.join(outDir, 'main.pdf');
    if (produced !== outPdfPath && fs.existsSync(produced)) {
      fs.renameSync(produced, outPdfPath);
    }
  }

  const buf = fs.readFileSync(outPdfPath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  if (!pages) {
    pages = (buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
  }

  return {
    compiler: compiler.kind,
    pdfPath: outPdfPath,
    bytes: buf.length,
    mb: +(buf.length / (1024 * 1024)).toFixed(2),
    sha256,
    pages,
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const result = buildPdf(defaultPdfPath);
  console.log(JSON.stringify(result, null, 2));
}
