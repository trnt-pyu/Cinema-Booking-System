import { Writable } from 'node:stream';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createSecurityLogger } from '../src/config/security-logger.js';
import { escapeHtml, renderMovieSharePage, truncateDescription } from '../src/modules/share/share.render.js';

const id = '11111111-1111-4111-8111-111111111111';
const path = `/share/movies/${id}`;
const origin = 'https://cinema.example';
const movie = {
  id, title: 'Mùa hè', description: 'Một bộ phim Việt Nam.', genre: 'Tâm lý',
  director: 'Mai', durationMinutes: 105, releaseDate: '2026-12-06', rating: 'T13',
  format: '2D', language: 'Tiếng Việt', status: 'coming_soon',
  posterUrl: 'https://images.example/poster.jpg?a=1&b=2',
  cast: 'private-cast-marker', showtimes: ['private-showtime-marker'],
  createdAt: 'private-created-marker', updatedAt: 'private-updated-marker',
};

function setup(overrides = {}, { frontendOrigin = origin, ...options } = {}) {
  const app = createApp({
    proxyEnv: { FRONTEND_ORIGIN: frontendOrigin },
    ...options,
  });
  const result = { data: { ...movie, ...overrides } };
  const getMovieInfo = vi.fn().mockResolvedValue(result);
  const getMovieDetail = vi.fn().mockResolvedValue(result);
  app.set('movieService', { getMovieInfo, getMovieDetail });
  return { app, getMovieInfo, getMovieDetail };
}

describe('GET /share/movies/:id', () => {
  it.each(['M01.jpg', 'C26-06.jpeg', 'C26-24.png'])('serves modern local OG art for %s', async file => {
    const posterUrl = '/posters/s08-modern/' + file;
    const { app } = setup({ posterUrl });
    const { text } = await request(app).get(path).expect(200);
    expect(text).toContain('property="og:image" content="' + origin + posterUrl + '"');
    expect(text).toContain('content="summary_large_image"');
  });

  it.each(['../M01.jpg', 'M01.svg', 'M99.jpg', 'C26-06.jpg?host=other'])('rejects unlisted local art %s', async file => {
    const { app } = setup({ posterUrl: '/posters/s08-modern/' + file });
    const { text } = await request(app).get(path).expect(200);
    expect(text).not.toContain('og:image');
  });

  it('serves complete Vietnamese HTML with metadata, public facts and a SPA link', async () => {
    const { app, getMovieInfo } = setup();
    const response = await request(app).get(path).set('Origin', origin).expect(200)
      .expect('Content-Type', 'text/html; charset=utf-8')
      .expect('Cache-Control', 'public, max-age=60')
      .expect('X-Content-Type-Options', 'nosniff');
    const { text, headers } = response;
    for (const markup of [
      '<!doctype html>', '<html lang="vi">', '<title>Mùa hè</title>', '<h1>Mùa hè</h1>',
      '<meta name="description" content="Một bộ phim Việt Nam.">',
      '<meta property="og:type" content="video.movie">',
      '<meta property="og:title" content="Mùa hè">',
      '<meta property="og:description" content="Một bộ phim Việt Nam.">',
      '<meta property="og:locale" content="vi_VN">',
      '<meta property="og:site_name" content="CineNova">',
      `<meta property="og:url" content="${origin}${path}">`,
      `<link rel="canonical" href="${origin}${path}">`,
      '<meta name="twitter:card" content="summary_large_image">',
      '<meta name="twitter:title" content="Mùa hè">',
      '<meta name="twitter:description" content="Một bộ phim Việt Nam.">',
      '<meta property="og:image" content="https://images.example/poster.jpg?a=1&amp;b=2">',
      '<meta name="twitter:image" content="https://images.example/poster.jpg?a=1&amp;b=2">',
      '<img src="https://images.example/poster.jpg?a=1&amp;b=2" alt="Áp phích phim Mùa hè">',
      `<a href="/movies/${id}">Xem phim và đặt vé</a>`,
      '<dd>Tâm lý</dd>', '<dd>Mai</dd>', '<dd>105 phút</dd>', '<dd>2026-12-06</dd>',
      '<dd>T13</dd>', '<dd>2D</dd>', '<dd>Tiếng Việt</dd>', '<dd>Sắp chiếu</dd>',
    ]) expect(text).toContain(markup);
    expect(text).not.toMatch(/<script\b|private-\w+-marker/i);
    expect(headers['set-cookie']).toBeUndefined();
    expect(headers['access-control-allow-origin']).toBeUndefined();
    expect(headers.vary).toBeUndefined();
    expect(headers['content-security-policy']).toContain("img-src 'self' data: https:");
    const api = await request(app).get('/api/v1/health').expect(200);
    expect(api.headers['content-security-policy']).toContain("img-src 'self' data:;");
    expect(getMovieInfo).toHaveBeenCalledExactlyOnceWith(id);
  });

  it('loads an ended movie and formats its database Date without querying showtimes', async () => {
    const first = vi.fn().mockResolvedValue({
      id, title: movie.title, status: 'ended',
      release_date: new Date('2026-12-05T18:00:00Z'),
    });
    const whereNull = vi.fn().mockReturnValue({ first });
    const where = vi.fn().mockReturnValue({ whereNull });
    const database = vi.fn().mockReturnValue({ where });
    const app = createApp({ database, proxyEnv: { FRONTEND_ORIGIN: origin } });

    const { text } = await request(app).get(path).expect(200);
    expect(text).toContain('<dd>Đã ngừng chiếu</dd>');
    expect(text).toContain('<dd>2026-12-06</dd>');
    expect(database).toHaveBeenCalledExactlyOnceWith('movies');
    expect(where).toHaveBeenCalledExactlyOnceWith({ id });
    expect(whereNull).toHaveBeenCalledExactlyOnceWith('archived_at');
    expect(first).toHaveBeenCalledTimes(1);
  });

  it('adds HTTPS posters to a custom share CSP and preserves the API policy', async () => {
    const { app } = setup({}, {
      helmetOptions: { contentSecurityPolicy: { directives: { 'img-src': ["'self'"], frameAncestors: ["'none'"] } } },
    });
    const share = await request(app).get(path).expect(200);
    const api = await request(app).get('/api/v1/health').expect(200);
    expect(share.headers['content-security-policy']).toContain("img-src 'self' https:");
    expect(share.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(api.headers['content-security-policy']).toMatch(/img-src 'self'(?:;|$)/);
  });

  it('returns HTML with retry headers when the share limiter runs out of IP buckets', async () => {
    const { app } = setup({}, { securityOptions: { share: { maxKeys: 1, now: () => 0 } } });
    app.set('trust proxy', ['loopback']);
    await request(app).get(path).set('X-Forwarded-For', '192.0.2.1').expect(200);
    const { text } = await request(app).get(path).set('X-Forwarded-For', '192.0.2.2')
      .expect(503).expect('Content-Type', 'text/html; charset=utf-8')
      .expect('Cache-Control', 'no-store').expect('Retry-After', '1');
    expect(text).toContain('Dịch vụ tạm thời quá tải.');
  });

  it('escapes movie text and quoted attributes without producing event handlers', async () => {
    const payload = '<script>alert(1)</script> "><img src=x onerror=alert(1)> \' & `\u2028';
    const { app } = setup({
      title: payload, description: payload + ' cuối', genre: payload, director: payload, language: payload,
    });
    const { text } = await request(app).get(path).expect(200);
    const escaped = '&lt;script&gt;alert(1)&lt;/script&gt; &quot;&gt;&lt;img src=x onerror=alert(1)&gt; &#39; &amp; &#96;&#8232;';
    const description = escaped.replace('&#8232;', ' cuối');
    expect(text).toContain(`<h1>${escaped}</h1>`);
    expect(text).toContain(`<meta property="og:title" content="${escaped}">`);
    expect(text).toContain(`alt="Áp phích phim ${escaped}">`);
    expect(text).toContain(`<meta name="description" content="${description}">`);
    expect(text).toContain(`<p>${description}</p>`);
    expect(text.split(`<dd>${escaped}</dd>`)).toHaveLength(4);
    expect(text).not.toMatch(/<script\b|<img src=x|\u2028/i);
    const tagsWithoutQuotedValues = (text.match(/<[^>]+>/g) || []).map(tag => tag.replace(/"[^"]*"|'[^']*'/g, ''));
    expect(tagsWithoutQuotedValues.join(' ')).not.toMatch(/\sonerror\s*=/i);
  });

  it.each(['javascript:alert(1)', 'data:image/svg+xml,test', 'http://user:pass@host/x',
    'https://user:pass@host/x', '/poster.png', 'garbage'])('omits unsafe poster %s', async posterUrl => {
    const { app } = setup({ posterUrl });
    const { text } = await request(app).get(path).expect(200);
    expect(text).not.toMatch(/<img\b|og:image|twitter:image/);
    expect(text).toContain('<meta name="twitter:card" content="summary">');
  });

  it('omits empty description tags', async () => {
    const { app } = setup({ description: null });
    const { text } = await request(app).get(path).expect(200);
    expect(text).not.toMatch(/name="description"|og:description|twitter:description/);
  });

  it.each(['invalid-id', '%ZZ'])('returns generic 400 HTML for %s', async invalid => {
    const { app, getMovieInfo } = setup();
    const { text } = await request(app).get(`/share/movies/${invalid}`)
      .expect(400).expect('Content-Type', 'text/html; charset=utf-8').expect('Cache-Control', 'no-store');
    expect(text).toContain('Mã phim không hợp lệ.');
    expect(text).not.toContain(invalid);
    expect(getMovieInfo).not.toHaveBeenCalled();
  });

  it('returns generic 404 HTML for a missing movie', async () => {
    const { app, getMovieInfo } = setup();
    getMovieInfo.mockRejectedValue(Object.assign(new Error('private missing movie detail'), { status: 404 }));
    const { text } = await request(app).get(path)
      .expect(404).expect('Content-Type', 'text/html; charset=utf-8').expect('Cache-Control', 'no-store');
    expect(text).toContain('Không tìm thấy phim.');
    expect(text).not.toMatch(/private missing movie detail|11111111/);
  });

  it('returns generic 500 HTML and logs a fixed event without request or error details', async () => {
    const lines = [];
    const logger = createSecurityLogger(new Writable({
      write(chunk, _encoding, done) { lines.push(chunk.toString()); done(); },
    }));
    const { app, getMovieInfo } = setup({}, { logger });
    getMovieInfo.mockRejectedValue(new Error('private exception details'));
    const { text } = await request(app).get(`${path}?private-query-marker=yes`)
      .set('X-Request-Id', 'private-request-marker')
      .expect(500).expect('Content-Type', 'text/html; charset=utf-8').expect('Cache-Control', 'no-store');
    expect(text).toContain('Lỗi máy chủ.');
    expect(lines.map(line => JSON.parse(line))).toContainEqual(expect.objectContaining({ event: 'share_module_failure' }));
    for (const value of [id, 'private exception details', 'private-query-marker', 'private-request-marker']) {
      expect(text).not.toContain(value);
      expect(lines.join('')).not.toContain(value);
    }
  });

  it('ignores Host, X-Forwarded-Host and query values on direct load and refresh', async () => {
    const { app } = setup();
    const first = await request(app).get(path).expect(200);
    const second = await request(app).get(`${path}?query=private-query-marker`)
      .set('Host', 'evil.example').set('X-Forwarded-Host', 'evil.example').expect(200);
    expect(second.text).toBe(first.text);
    expect(second.text).not.toMatch(/evil\.example|private-query-marker/);
    await request(app).head(path).expect(200).expect('Cache-Control', 'public, max-age=60');
  });

  it('omits page URLs when FRONTEND_ORIGIN is unset', async () => {
    const { app } = setup({}, { frontendOrigin: '' });
    const { text } = await request(app).get(path).expect(200);
    expect(text).not.toMatch(/og:url|rel="canonical"|localhost/);
    expect(text).toContain('property="og:image"');
  });

  it('uses a separate share limit before the API middleware', async () => {
    const { app, getMovieInfo, getMovieDetail } = setup({}, { securityOptions: { api: { limit: 1 }, share: { limit: 1 } } });
    await request(app).get(path).set('Content-Type', 'application/json').send('{').expect(200);
    for (const url of [path, '/share/health', '/share/ready']) {
      const { text } = await request(app).get(url).expect(429)
        .expect('Content-Type', 'text/html; charset=utf-8')
        .expect('Cache-Control', 'no-store').expect('Retry-After', /^\d+$/);
      expect(text).toContain('Quá nhiều yêu cầu');
    }
    await request(app).get(`/api/v1/movies/${id}`).expect(200);
    expect(getMovieInfo).toHaveBeenCalledExactlyOnceWith(id);
    expect(getMovieDetail).toHaveBeenCalledExactlyOnceWith(id);
  });
});

describe('share rendering helpers', () => {
  it('escapes quotes and markup in the Open Graph title attribute', () => {
    const html = renderMovieSharePage({ ...movie, title: '"><img src=x onerror=alert(1)>' });
    expect(html).toContain('<meta property="og:title" content="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;">');
    expect(html).not.toContain('<img src=x');
  });

  it('escapes reserved HTML characters and Unicode line separators', () => {
    expect(escapeHtml('&<>"\'`\u2028\u2029')).toBe('&amp;&lt;&gt;&quot;&#39;&#96;&#8232;&#8233;');
    expect(escapeHtml(null)).toBe('');
  });

  it('collapses whitespace and truncates at a Unicode code point boundary', () => {
    expect(truncateDescription('  Mùa\n hè\t ở\u2028 đây  ')).toBe('Mùa hè ở đây');
    expect(truncateDescription(null)).toBe('');
    expect(truncateDescription('a'.repeat(199) + '🎬')).toBe('a'.repeat(199) + '🎬');
    expect(truncateDescription('a'.repeat(198) + '🎬🎬🎬')).toBe('a'.repeat(198) + '🎬…');
    expect(truncateDescription('a'.repeat(199) + '🎬 thêm')).toBe('a'.repeat(199) + '…');
  });

  it.each(['https://cinema.example/path', 'https://name:password@cinema.example', 'javascript:alert(1)', 'invalid'])(
    'omits canonical and og:url for invalid origin %s', badOrigin => {
      expect(renderMovieSharePage(movie, { origin: badOrigin })).not.toMatch(/og:url|rel="canonical"/);
    },
  );
});
