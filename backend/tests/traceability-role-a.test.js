import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const DOC = readFileSync(new URL('../../docs/traceability-role-a.md', import.meta.url), 'utf8');
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const lines = DOC.split('\n');

describe('Role A traceability document', () => {
  it('references repository paths that exist', () => {
    const tokens = [...DOC.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    const paths = tokens.filter((token) =>
      !/[{}*\s]/.test(token) && !/^(?:https?:|\/)/.test(token) &&
      (/^(?:backend|frontend|docs|shared)\//.test(token) || /\//.test(token) && /\.[a-z\d]+$/i.test(token)));
    const missing = [...new Set(paths.filter((path) => !existsSync(new URL(`../../${path}`, import.meta.url))))];
    expect(missing, `Missing repository paths: ${missing.join(', ')}`).toEqual([]);
  });
  it('has exactly one complete row for each Role A requirement', () => {
    const rows = lines.filter((line) => /^\| RA-\d{2} \|/.test(line));
    const ids = rows.map((row) => row.split('|')[1].trim());
    expect(ids.sort()).toEqual(Array.from({ length: 45 }, (_, i) => `RA-${String(i + 1).padStart(2, '0')}`));
    for (const row of rows) {
      const index = lines.indexOf(row);
      const header = lines.slice(0, index).findLast((line) => /^\| ID \|/.test(line));
      expect(header, `Missing table header: ${row}`).toBeTruthy();
      const fields = row.split('|').slice(1, -1).map((field) => field.trim());
      expect(fields.length, row).toBe(header.split('|').length - 2);
      expect(fields.every(Boolean), row).toBe(true);
    }
  });
  it('references existing relative Markdown links', () => {
    const links = [...DOC.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map((match) => match[1]);
    const relative = links.filter((link) => !/^(?:[a-z][a-z\d+.-]*:|#|\/)/i.test(link));
    expect(relative.length).toBeGreaterThan(0);
    const missing = relative.filter((link) => !existsSync(resolve(ROOT, 'docs', decodeURIComponent(link.split('#')[0]))));
    expect(missing, `Missing relative links: ${missing.join(', ')}`).toEqual([]);
  });
  it('references existing brace-expanded repository paths', () => {
    const paths = [...DOC.matchAll(/`((?:backend|frontend|docs|shared)\/[^`]*\{[^`{}]+\}[^`]*)`/g)].map((match) => match[1]);
    expect(paths.length).toBeGreaterThan(0);
    const expanded = paths.flatMap((path) => {
      const match = path.match(/^(.*?)\{([^{}]+)\}(.*)$/);
      return match[2].split(',').map((part) => `${match[1]}${part}${match[3]}`);
    });
    const missing = expanded.filter((path) => !existsSync(resolve(ROOT, path)));
    expect(missing, `Missing brace paths: ${missing.join(', ')}`).toEqual([]);
  });
  it('records A-16 delivery through all three PRs', () => {
    expect(DOC).toMatch(/A-16[^\n]*#158[^\n]*#167[^\n]*#170[^\n]*#161/);
  });
  it('records bcrypt-hmac password storage with pepper', () => {
    expect(DOC).toMatch(/bcrypt-hmac[^\n]*pepper/i);
  });
  it('records cookie-parser and one exact Origin policy', () => {
    expect(DOC).toMatch(/cookie-parser[^\n]*(?:một|thống nhất)[^\n]*Origin[^\n]*(?:chính xác|exact)/i);
  });
  it('records shared Zod schemas used by frontend and backend', () => {
    expect(DOC).toMatch(/(?:Zod[^\n]*shared\/validation|shared\/validation[^\n]*Zod)[^\n]*frontend[^\n]*backend/i);
  });
  it('records IDOR 404 for cancellation, hold release and payment while 401 and 403 FORBIDDEN_ROLE remain', () => {
    expect(DOC).toMatch(/IDOR[^\n]*404[^\n]*hủy[^\n]*nhả[^\n]*payment[^\n]*401[^\n]*403[^\n]*FORBIDDEN_ROLE/i);
  });
  it('records the Auth notification caller commit and event identity', () => {
    expect(DOC).toMatch(/notification caller[^\n]*OTP[^\n]*commit[^\n]*sau commit[^\n]*event id[^\n]*token row id/i);
  });
  it('records cancellation UI retaining refund_pending after reload from booking detail', () => {
    expect(DOC).toMatch(/(?:UI|giao diện)[^\n]*refund_pending[^\n]*tải lại[^\n]*cancellation\.status[^\n]*(?:chi tiết|booking detail)/i);
  });
  it('does not describe delivered PRs as currently open or unmerged', () => {
    const stale = lines.filter((line) => /(?:PR\s*)?#(?:99|167|170|161)\b[^\n]{0,100}(?:chưa merge|đang mở)|(?:chưa merge|đang mở)[^\n]{0,100}(?:PR\s*)?#(?:99|167|170|161)\b/i.test(line));
    expect(stale, `Stale PR status: ${stale.join('\n')}`).toEqual([]);
  });
  it('does not present scrypt as the current password algorithm', () => {
    const stale = lines.filter((line) => /(?:mặc định|hiện tại|current)[^\n]{0,50}scrypt|scrypt[^\n]{0,50}(?:mặc định|hiện tại|current)/i.test(line) && !/(?:thay thế|trước đây|lịch sử|rollback)/i.test(line));
    expect(stale, `Stale password claims: ${stale.join('\n')}`).toEqual([]);
  });
  it('records B-12 demo account provisioning and cinema scope', () => {
    const row = lines.find((line) => /^\| RA-45 \|/.test(line)) ?? '';
    for (const fact of ['backend/scripts/b12-provision-demo-accounts.mjs', '#168', '#173',
      'createPasswordHasher', 'backend/tests/integration/b12.seed-acceptance-check.mjs']) {
      expect(row).toContain(fact);
    }
    expect(row).toMatch(/fail[- ]closed/i);
    expect(row).toMatch(/cụm rạp|cinema scope/i);
  });
  it('identifies a valid existing main baseline', () => {
    const baseline = lines.find((line) => line.includes('Mốc đối chiếu cây mã')) ?? '';
    const match = baseline.match(/main\s+`([a-f\d]{7,40})`/i);
    expect(match, 'Missing valid baseline SHA').not.toBeNull();
    const shallow = spawnSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: ROOT, encoding: 'utf8' });
    expect(shallow.status, 'Cannot determine whether repository is shallow').toBe(0);
    if (shallow.stdout.trim() === 'false') {
      const commit = spawnSync('git', ['log', '-1', '--format=%H', match[1]], { cwd: ROOT, encoding: 'utf8' });
      expect(commit.status, `Baseline commit ${match[1]} absent from git log`).toBe(0);
    }
  });
  it('dates measured figures and identifies their command and existing commit', () => {
    const shallow = spawnSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: ROOT, encoding: 'utf8' });
    const isShallow = shallow.status === 0 && shallow.stdout.trim() === 'true';
    const section = DOC.split('## 4. Kiểm thử')[1]?.split('## 4b.')[0] ?? '';
    const measured = section.split('\n').filter((line) =>
      (/^- /.test(line) && /\d+(?:[.,]\d+)?\s*(?:file|test|%|kB|byte)/i.test(line)) ||
      /^\| RA-(?:27|40|41) \|/.test(line));
    expect(measured.length).toBeGreaterThan(0);
    for (const line of measured) {
      expect(line, `Missing date: ${line}`).toMatch(/20\d{2}-\d{2}-\d{2}/);
      expect(line, `Missing command: ${line}`).toMatch(/`(?:cd |npx |npm |gzip )[^`]+`/);
      const hashes = [...line.matchAll(/`([a-f\d]{7,40})`/g)].map((match) => match[1]);
      expect(hashes.length, `Missing commit: ${line}`).toBeGreaterThan(0);
      if (!isShallow) expect(hashes.some((hash) => {
        try {
          execFileSync('git', ['log', '-1', '--format=%H', hash], { cwd: ROOT, stdio: 'pipe' });
          return true;
        } catch {
          return false;
        }
      }), `Commit absent from git log: ${line}`).toBe(true);
    }
  });
});
