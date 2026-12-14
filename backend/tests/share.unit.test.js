import { describe, it, expect, vi } from 'vitest';
import { Writable } from 'node:stream';
import {
  escapeHtml,
  truncateDescription,
  renderMovieSharePage,
  renderShareErrorPage,
} from '../src/modules/share/share.render.js';
import {
  getMovieShareHandler,
  handleShareError,
} from '../src/modules/share/share.controller.js';
import { createSecurityLogger } from '../src/config/security-logger.js';

const baseMovie = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Đào, Phở & Piano',
  description: 'Phim lịch sử về Hà Nội.',
  genre: 'Lịch sử',
  director: 'Phi Tiến Sơn',
  durationMinutes: 100,
  releaseDate: '2024-02-10',
  rating: 'T13',
  format: '2D',
  language: 'Tiếng Việt',
  status: 'now_showing',
  posterUrl: 'https://cdn.example.com/posters/dao.jpg',
};

function mockRes() {
  const headers = {};
  const res = {
    statusCode: 200,
    body: null,
    contentType: null,
    set(key, val) { headers[key.toLowerCase()] = val; return res; },
    status(code) { res.statusCode = code; return res; },
    type(t) { res.contentType = t; return res; },
    send(payload) { res.body = payload; return res; },
    headers,
    headersSent: false,
  };
  return res;
}

describe('share module pure unit tests (>= 8 cases, no HTTP)', () => {
  it('SH1: escapeHtml neutralizes HTML, quotes, backticks, and Unicode line separators', () => {
    expect(escapeHtml('&<>"\'`\u2028\u2029')).toBe('&amp;&lt;&gt;&quot;&#39;&#96;&#8232;&#8233;');
    expect(escapeHtml(undefined)).toBe('');
  });

  it('SH2: truncateDescription collapses whitespace and truncates cleanly at 199 code points + ellipsis', () => {
    expect(truncateDescription('  A\n B\t C  ')).toBe('A B C');
    expect(truncateDescription('x'.repeat(200))).toBe('x'.repeat(200));
    expect(truncateDescription('x'.repeat(201))).toBe(`${'x'.repeat(199)}…`);
  });

  it('SH3: renderMovieSharePage emits OpenGraph, Twitter summary_large_image, and canonical link for valid HTTPS poster & origin', () => {
    const html = renderMovieSharePage(baseMovie, { origin: 'https://cinema.example' });
    expect(html).toContain('<meta property="og:image" content="https://cdn.example.com/posters/dao.jpg">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain(`<link rel="canonical" href="https://cinema.example/share/movies/${baseMovie.id}">`);
    expect(html).toContain('<dt>Trạng thái</dt><dd>Đang chiếu</dd>');
  });

  it('SH4: renderMovieSharePage strips non-HTTPS or credential-bearing poster URLs and falls back to summary card', () => {
    for (const badPoster of ['http://cdn.example.com/p.jpg', 'https://user:pass@cdn.example.com/p.jpg', 'javascript:alert(1)']) {
      const html = renderMovieSharePage({ ...baseMovie, posterUrl: badPoster });
      expect(html).not.toContain('og:image');
      expect(html).toContain('<meta name="twitter:card" content="summary">');
    }
  });

  it('SH5: renderMovieSharePage omits canonical and og:url for invalid origins and maps all status labels', () => {
    const comingSoon = renderMovieSharePage({ ...baseMovie, status: 'coming_soon' }, { origin: 'https://cinema.example/extra' });
    expect(comingSoon).not.toContain('rel="canonical"');
    expect(comingSoon).toContain('<dt>Trạng thái</dt><dd>Sắp chiếu</dd>');

    const ended = renderMovieSharePage({ ...baseMovie, status: 'ended' });
    expect(ended).toContain('<dt>Trạng thái</dt><dd>Đã ngừng chiếu</dd>');
  });

  it('SH6: renderShareErrorPage escapes error messages inside safe HTML shell', () => {
    const html = renderShareErrorPage('<script>alert(1)</script>');
    expect(html).toContain('<title>&lt;script&gt;alert(1)&lt;/script&gt;</title>');
    expect(html).toContain('<h1>&lt;script&gt;alert(1)&lt;/script&gt;</h1>');
  });

  it('SH7: getMovieShareHandler validates UUID param (400 no-store) and renders HTML on 200 (public max-age=60)', async () => {
    const res400 = mockRes();
    await getMovieShareHandler({ params: { id: 'not-a-uuid' }, app: { get: () => '' } }, res400);
    expect(res400.statusCode).toBe(400);
    expect(res400.headers['cache-control']).toBe('no-store');

    const getMovieInfo = vi.fn().mockResolvedValue({ data: baseMovie });
    const app = {
      get: (k) => {
        if (k === 'shareOrigin') return 'https://cinema.example';
        if (k === 'movieService') return { getMovieInfo };
        return undefined;
      },
    };
    const res200 = mockRes();
    await getMovieShareHandler({ params: { id: baseMovie.id }, app }, res200);
    expect(res200.statusCode).toBe(200);
    expect(res200.headers['cache-control']).toBe('public, max-age=60');
    expect(res200.body).toContain('Đào, Phở &amp; Piano');
  });

  it('SH8: handleShareError maps URIError (400), RESOURCE_NOT_FOUND (404), unknown error (500 + safe log), and delegates when headersSent', () => {
    const res400 = mockRes();
    handleShareError(Object.assign(new URIError('bad uri'), { status: 400 }), {}, res400, vi.fn());
    expect(res400.statusCode).toBe(400);

    const res404 = mockRes();
    handleShareError(Object.assign(new Error('missing'), { code: 'RESOURCE_NOT_FOUND' }), {}, res404, vi.fn());
    expect(res404.statusCode).toBe(404);

    const lines = [];
    const logger = createSecurityLogger(new Writable({ write(c, _e, cb) { lines.push(c.toString()); cb(); } }));
    const res500 = mockRes();
    handleShareError(new Error('sensitive-db-error'), { app: { locals: { securityLogger: logger } } }, res500, vi.fn());
    expect(res500.statusCode).toBe(500);
    expect(lines.join('')).not.toContain('sensitive-db-error');

    const next = vi.fn();
    const sentRes = mockRes();
    sentRes.headersSent = true;
    const err = new Error('after');
    handleShareError(err, {}, sentRes, next);
    expect(next).toHaveBeenCalledWith(err);
  });
});
