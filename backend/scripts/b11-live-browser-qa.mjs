import http from 'node:http';
import { execSync, spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { assertSafeBenchmarkDatabaseUrl } from './b11-perf-benchmark.mjs';
import { createDatabase } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { createPaymentApp } from '../src/payment-app.js';
import { createPasswordHasher } from '../src/modules/auth/password.js';
import { createPaymentHistoryClient } from '../src/modules/booking/payment-history.client.js';
import { createServiceIdentity } from '../src/security/service-token.js';
import { createTicketManualCredential, createTicketQrCredential } from '../src/modules/ticket/ticket.crypto.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const COMPRESSIBLE_EXT = new Set(['.html', '.js', '.css', '.json', '.svg']);

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const path of candidates) {
    if (existsSync(path)) return path;
  }
  throw new Error('Google Chrome binary not found for B-11 live browser QA.');
}

function buildStaticAssetMap(distDir) {
  const assets = new Map();
  function walk(currentDir, prefix) {
    for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = join(currentDir, entry.name);
      const urlPath = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(fullPath, urlPath);
      } else if (entry.isFile()) {
        const ext = extname(entry.name);
        assets.set(urlPath, {
          content: readFileSync(fullPath),
          mime: MIME_TYPES[ext] || 'application/octet-stream',
          compressible: COMPRESSIBLE_EXT.has(ext),
          isAsset: urlPath.startsWith('/assets/'),
        });
      }
    }
  }
  walk(distDir, '');
  return assets;
}

function createSpaProxyServer(distDir, getTargets) {
  const staticAssets = buildStaticAssetMap(distDir);
  const indexEntry = staticAssets.get('/index.html');
  if (!indexEntry) {
    throw new Error('frontend/dist/index.html missing from static bundle.');
  }

  return http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (pathname.startsWith('/api/') || pathname.startsWith('/share/')) {
      const { coreOrigin, paymentOrigin } = getTargets();
      const targetOrigin = pathname.startsWith('/api/v1/payments') ? paymentOrigin : coreOrigin;
      const target = new URL(req.url || '/', targetOrigin);
      const upstreamReq = http.request(
        {
          hostname: target.hostname,
          port: target.port,
          path: `${target.pathname}${target.search}`,
          method: req.method,
          headers: { ...req.headers, host: target.host },
        },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
          upstreamRes.pipe(res);
        },
      );
      upstreamReq.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'PROXY_ERROR', message: 'Upstream unavailable' } }));
        }
      });
      req.pipe(upstreamReq);
      return;
    }

    const asset = staticAssets.get(pathname) || indexEntry;
    const headers = {
      'Content-Type': asset.mime,
      'Cache-Control': asset.isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      Vary: 'Accept-Encoding',
    };

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (asset.compressible && acceptEncoding.includes('gzip') && asset.content.length >= 256) {
      headers['Content-Encoding'] = 'gzip';
      res.writeHead(200, headers);
      res.end(gzipSync(asset.content));
      return;
    }

    res.writeHead(200, headers);
    res.end(asset.content);
  });
}

async function createEphemeralFixtures(db) {
  const created = { userIds: [], bookingIds: [], ticketIds: [], bookingSeatIds: [] };
  const hasher = createPasswordHasher();
  const makePassword = () => `Qa${randomBytes(12).toString('hex')}9aZ!`;

  const cinema = await db('cinemas').orderBy('name', 'asc').first('id', 'name');
  const showtime = await db('showtimes as sh')
    .join('movies as m', 'm.id', 'sh.movie_id')
    .join('rooms as r', 'r.id', 'sh.room_id')
    .join('cinemas as c', 'c.id', 'r.cinema_id')
    .join('showtime_seats as ss', 'ss.showtime_id', 'sh.id')
    .whereNull('m.archived_at')
    .where({ 'sh.status': 'on_sale', 'ss.status': 'available' })
    .where('sh.starts_at', '>', db.raw('clock_timestamp()'))
    .groupBy('sh.id', 'sh.movie_id', 'sh.room_id', 'm.title', 'c.name')
    .havingRaw('COUNT(ss.id) >= 2')
    .orderBy('sh.starts_at', 'asc')
    .first(
      'sh.id',
      'sh.movie_id',
      'sh.room_id',
      'm.title as showtimeMovieTitle',
      'c.name as showtimeCinemaName',
    );
  // The legacy draft fixture has no public detail route. Audit the actual on-sale movie.
  const movie = showtime && { id: showtime.movie_id, title: showtime.showtimeMovieTitle };
  const availableShowtimeSeats = showtime
    ? await db('showtime_seats as ss')
      .join('seats as s', 's.id', 'ss.seat_id')
      .where({ 'ss.showtime_id': showtime.id, 'ss.status': 'available' })
      .whereNot({ 's.seat_type': 'couple' })
      .orderBy('s.row_label', 'asc')
      .orderBy('s.seat_number', 'asc')
      .limit(2)
      .select('ss.id', 'ss.seat_id')
    : [];
  const availableShowtimeSeat = availableShowtimeSeats[0] || null;
  const checkoutSeat = availableShowtimeSeats[1] || availableShowtimeSeats[0] || null;

  if (!cinema || !movie || !showtime || !availableShowtimeSeat) {
    throw new Error('Database must be seeded before running B-11 live browser QA.');
  }

  const users = {};
  for (const role of ['admin', 'staff', 'customer', 'manager']) {
    const id = randomUUID();
    const email = `b11-qa-${role}-${id.slice(0, 8)}@example.invalid`;
    const password = makePassword();
    const passwordHash = await hasher.hash(password);
    await db('users').insert({
      id,
      email,
      password_hash: passwordHash,
      role,
      email_verified: true,
    });
    created.userIds.push(id);
    if (role === 'staff' || role === 'manager') {
      await db('staff_assignments').insert({ user_id: id, cinema_id: cinema.id, role });
    }
    users[role] = { id, email, password, role };
  }

  const bookingId = randomUUID();
  const referenceCode = `B11LIVE-${bookingId.slice(0, 8).toUpperCase()}`;
  await db('bookings').insert({
    id: bookingId,
    reference_code: referenceCode,
    user_id: users.customer.id,
    showtime_id: showtime.id,
    status: 'confirmed',
    total_amount_vnd: 90000,
  });
  created.bookingIds.push(bookingId);

  const bookingSeatId = randomUUID();
  await db('booking_seats').insert({
    id: bookingSeatId,
    booking_id: bookingId,
    showtime_seat_id: availableShowtimeSeat.id,
    unit_price_vnd: 90000,
  });
  created.bookingSeatIds.push(bookingSeatId);

  const ticketId = randomUUID();
  const qr = createTicketQrCredential();
  const manual = createTicketManualCredential();
  await db('tickets').insert({
    id: ticketId,
    booking_id: bookingId,
    booking_seat_id: bookingSeatId,
    qr_token_hash: qr.qrTokenHash,
    manual_code_hash: manual.manualCodeHash,
    status: 'valid',
  });
  created.ticketIds.push(ticketId);

  const qaGuestEmail = `b11-qa-guest-${bookingId.slice(0, 8)}@example.invalid`;
  created.qaGuestEmail = qaGuestEmail;

  return {
    cinema,
    movie,
    showtime,
    checkoutSeat,
    qaGuestEmail,
    users,
    booking: { id: bookingId, referenceCode },
    created,
  };
}

async function cleanupFixtures(db, created) {
  if (!created) return;
  if (created.qaGuestEmail) {
    const guestBookings = await db('bookings')
      .whereRaw('LOWER(guest_email) = ?', [created.qaGuestEmail.toLowerCase()])
      .select('id');
    const guestIds = guestBookings.map((b) => b.id);
    if (guestIds.length) {
      await db('showtime_seats')
        .whereIn('held_by_booking_id', guestIds)
        .update({ status: 'available', held_by_booking_id: null, hold_expires_at: null });
      await db('booking_seats').whereIn('booking_id', guestIds).del();
      await db('bookings').whereIn('id', guestIds).del();
    }
  }
  if (created.bookingIds.length) {
    await db('ticket_lookup_challenges').whereIn('booking_id', created.bookingIds).del().catch(() => {});
  }
  if (created.ticketIds.length) {
    await db('tickets').whereIn('id', created.ticketIds).del();
  }
  if (created.bookingSeatIds.length) {
    await db('booking_seats').whereIn('id', created.bookingSeatIds).del();
  }
  if (created.bookingIds.length) {
    await db('bookings').whereIn('id', created.bookingIds).del();
  }
  if (created.userIds.length) {
    await db('staff_assignments').whereIn('user_id', created.userIds).del();
    await db('users').whereIn('id', created.userIds).del();
  }
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new globalThis.WebSocket(wsUrl);
    this.nextId = 0;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolvePromise, rejectPromise) => {
      this.ws.onopen = resolvePromise;
      this.ws.onerror = rejectPromise;
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolvePromise, rejectPromise } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rejectPromise(new Error(msg.error.message));
        else resolvePromise(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}, timeoutMs = 15000) {
    const id = ++this.nextId;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectPromise(new Error(`CDP timeout for ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolvePromise: (val) => { clearTimeout(timer); resolvePromise(val); },
        rejectPromise: (err) => { clearTimeout(timer); rejectPromise(err); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`CDP eval error: ${res.exceptionDetails.text || 'unknown'}`);
    }
    return res.result?.value;
  }

  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

async function launchChromeCdp(chromePath, profileDir) {
  const port = 9231;
  const proc = spawn(chromePath, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 40; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!wsUrl) {
    proc.kill('SIGKILL');
    throw new Error('Failed to connect to headless Chrome CDP.');
  }

  const cdp = new CdpClient(wsUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  return { proc, cdp };
}

async function runLighthouseDesktop(baseUrl, outPath, chromePath) {
  const env = { ...process.env, CHROME_PATH: chromePath };
  const exitCode = await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      'npx',
      [
        '--yes',
        'lighthouse@13',
        `${baseUrl}/`,
        '--preset=desktop',
        '--output=json',
        `--output-path=${outPath}`,
        '--chrome-flags=--headless=new --no-sandbox --disable-gpu',
        '--quiet',
      ],
      { env, stdio: 'inherit', shell: process.platform === 'win32' },
    );
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      rejectPromise(new Error('Lighthouse timed out after 120s'));
    }, 120_000);
    child.on('error', (err) => { clearTimeout(timer); rejectPromise(err); });
    child.on('exit', (code) => { clearTimeout(timer); resolvePromise(code); });
  });
  if (exitCode !== 0 || !existsSync(outPath)) {
    throw new Error(`Lighthouse failed with exit code ${exitCode}`);
  }
  const lhr = JSON.parse(readFileSync(outPath, 'utf8'));
  const perf = Math.round((lhr.categories?.performance?.score || 0) * 100);
  const a11y = Math.round((lhr.categories?.accessibility?.score || 0) * 100);
  const bp = Math.round((lhr.categories?.['best-practices']?.score || 0) * 100);
  const seo = Math.round((lhr.categories?.seo?.score || 0) * 100);
  const cls = lhr.audits?.['cumulative-layout-shift']?.numericValue ?? null;
  const networkItems = lhr.audits?.['network-requests']?.details?.items || [];
  const apiErrors = networkItems.filter((item) => item.url?.includes('/api/') && item.statusCode >= 400);
  const moviesRequests = networkItems.filter((item) => item.url?.includes('/api/v1/movies') && item.statusCode === 200);
  const coldJsScripts = networkItems.filter((item) => item.resourceType === 'Script' && item.url?.startsWith(baseUrl));

  return {
    lighthouseVersion: lhr.lighthouseVersion,
    finalUrl: lhr.finalDisplayedUrl,
    performance: perf,
    accessibility: a11y,
    bestPractices: bp,
    seo,
    cls,
    fcp: lhr.audits?.['first-contentful-paint']?.displayValue || null,
    lcp: lhr.audits?.['largest-contentful-paint']?.displayValue || null,
    apiErrorsCount: apiErrors.length,
    liveMoviesApi200Count: moviesRequests.length,
    coldScriptCount: coldJsScripts.length,
    pass: perf >= 80 && a11y >= 90 && bp >= 90 && (cls === null || cls <= 0.1) && apiErrors.length === 0 && moviesRequests.length >= 1,
  };
}

const LOADING_TEXT_REGEX = /Đang tải\s+(trang|danh sách|hồ sơ|lịch sử|chi tiết|sơ đồ|combo|khôi phục|phim|rạp)/i;
const VND_FORMAT_REGEX = /\d[\d.,]*\s*₫/u;
const VN_TIME_REGEX = /\b(?:[01]\d|2[0-3]):[0-5]\d\b/;
const VN_DATE_OR_YEAR_REGEX = /(?:\b\d{1,2}\/\d{1,2}\/\d{4}\b|\b20\d{2}\b)/;

export function matchesPathname(actualPathname, expectedPath, actualSearch = '', expectedSearch = null) {
  if (expectedPath instanceof RegExp) {
    if (!expectedPath.test(actualPathname)) return false;
  } else if (typeof expectedPath === 'string' && actualPathname !== expectedPath) {
    return false;
  }
  if (expectedSearch instanceof RegExp) {
    return expectedSearch.test(actualSearch);
  }
  if (typeof expectedSearch === 'string' && expectedSearch.length > 0) {
    return String(actualSearch || '').includes(expectedSearch);
  }
  return true;
}

function textPatternMatches(fullText, pattern) {
  if (pattern instanceof RegExp) return pattern.test(fullText);
  return String(fullText || '').toLowerCase().includes(String(pattern).toLowerCase());
}

export function evaluateKeyboardReport(keyboard) {
  if (!keyboard || typeof keyboard !== 'object') {
    return { pass: false, reasons: ['keyboard audit metrics missing'] };
  }
  const stops = Array.isArray(keyboard.stops) ? keyboard.stops : [];
  const reasons = [];
  if (stops.length < 3) {
    reasons.push(`expected >= 3 keyboard Tab steps, got ${stops.length}`);
  }
  const nonBodyStops = stops.filter((stop) => stop && stop.tagName && stop.tagName !== 'BODY');
  if (nonBodyStops.length < 2) {
    reasons.push(`keyboard focus stuck on BODY (${nonBodyStops.length}/${stops.length} non-BODY stops)`);
  }
  const visibleFocusCount = nonBodyStops.filter((stop) => stop.hasVisibleFocus).length;
  if (visibleFocusCount < 1) {
    reasons.push('no Tab stop displayed a visible focus indicator (outline or box-shadow)');
  }
  const finalNonBody = nonBodyStops[nonBodyStops.length - 1] || null;
  return {
    pass: reasons.length === 0,
    reasons,
    tabSteps: stops.length,
    nonBodyStops: nonBodyStops.length,
    visibleFocusCount,
    firstActiveTag: stops[0]?.tagName || null,
    finalActiveTag: finalNonBody?.tagName || stops[stops.length - 1]?.tagName || null,
  };
}

export function evaluateAccessibilityDom(domAudit) {
  if (!domAudit || typeof domAudit !== 'object') {
    return { pass: false, reasons: ['DOM accessibility audit metrics missing'] };
  }
  const reasons = [];
  if (!domAudit.hasMainLandmark) {
    reasons.push('missing <main> or [role="main"] landmark');
  }
  if (Number(domAudit.headingCount || 0) < 1) {
    reasons.push('missing heading element (h1/h2)');
  }
  if (Number(domAudit.unlabeledInputsCount || 0) > 0) {
    reasons.push(`found ${domAudit.unlabeledInputsCount} visible form control(s) without accessible label`);
  }
  if (Number(domAudit.missingAltImagesCount || 0) > 0) {
    reasons.push(`found ${domAudit.missingAltImagesCount} visible <img> without alt attribute`);
  }
  if (Number(domAudit.brokenImagesCount || 0) > 0) {
    reasons.push(`found ${domAudit.brokenImagesCount} broken <img> (naturalWidth === 0)`);
  }
  if (Array.isArray(domAudit.contrastFailures) && domAudit.contrastFailures.length > 0) {
    const sample = domAudit.contrastFailures[0];
    reasons.push(
      `WCAG AA contrast failure (${domAudit.contrastFailures.length}): "${sample.text}" ratio ${sample.ratio} < ${sample.threshold}`,
    );
  }
  return {
    pass: reasons.length === 0,
    reasons,
    hasMainLandmark: Boolean(domAudit.hasMainLandmark),
    hasNavLandmark: Boolean(domAudit.hasNavLandmark),
    headingCount: Number(domAudit.headingCount || 0),
    unlabeledInputsCount: Number(domAudit.unlabeledInputsCount || 0),
    missingAltImagesCount: Number(domAudit.missingAltImagesCount || 0),
    brokenImagesCount: Number(domAudit.brokenImagesCount || 0),
    contrastCheckedCount: Number(domAudit.contrastCheckedCount || 0),
    minContrastRatio: domAudit.minContrastRatio ?? null,
    contrastFailuresCount: Array.isArray(domAudit.contrastFailures) ? domAudit.contrastFailures.length : 0,
  };
}

export function evaluateAuditResult(metrics, events, expectation = {}) {
  const {
    baseUrl = '',
    route = '/',
    expectedPath = null,
    expectedSearch = null,
    expectedTexts = [],
    forbiddenTexts = [],
    expectedApis = [],
    allowedHttpErrorStatuses = [],
    minTextLength = 20,
    checkKeyboard = false,
    checkA11y = true,
    requireVnd = false,
    requireVnTime = false,
    requireQrImage = false,
  } = expectation;

  const reasons = [];
  const fullText = String(metrics?.fullText ?? metrics?.textSample ?? '').trim();
  const textLength = Number.isFinite(metrics?.textLength) ? metrics.textLength : fullText.length;

  if (expectedPath !== null) {
    const pathOk = matchesPathname(metrics?.pathname || '', expectedPath, metrics?.search || '', expectedSearch);
    if (!pathOk) {
      reasons.push(
        `route mismatch: expected ${String(expectedPath)}${expectedSearch ? ` (?${expectedSearch})` : ''}, got ${metrics?.pathname || ''}${metrics?.search || ''}`,
      );
    }
  }

  if (textLength < minTextLength) {
    reasons.push(`rendered text too short (${textLength} < ${minTextLength})`);
  }

  const requiredList = Array.isArray(expectedTexts) ? expectedTexts : (expectedTexts ? [expectedTexts] : []);
  for (const pattern of requiredList) {
    if (!textPatternMatches(fullText, pattern)) {
      reasons.push(`missing expected text: ${String(pattern)}`);
    }
  }

  for (const forbidden of forbiddenTexts) {
    if (textPatternMatches(fullText, forbidden)) {
      reasons.push(`unexpected error/forbidden text rendered: ${String(forbidden)}`);
    }
  }

  if (metrics?.overflowX) {
    reasons.push(`horizontal overflow (${metrics.scrollWidth} > ${metrics.innerWidth})`);
  }
  if (metrics?.hasNaN) {
    reasons.push('rendered NaN or Invalid Date');
  }

  const hasVnd = VND_FORMAT_REGEX.test(fullText);
  const hasVnTime = VN_TIME_REGEX.test(fullText) && VN_DATE_OR_YEAR_REGEX.test(fullText);
  if (requireVnd && !hasVnd) {
    reasons.push('missing VND currency formatting (expected ₫ amount)');
  }
  if (requireVnTime && !hasVnTime) {
    reasons.push('missing Asia/Ho_Chi_Minh date/time formatting (HH:mm + date/year)');
  }
  if (requireQrImage && !metrics?.hasLoadedQrImage) {
    reasons.push('missing rendered ticket QR image (naturalWidth > 0)');
  }

  const normalizedEvents = Array.isArray(events) ? events : [];
  const basePrefix = String(baseUrl || '');
  const networkResponses = normalizedEvents
    .filter((e) => e.method === 'Network.responseReceived' && (!basePrefix || e.params?.response?.url?.startsWith(basePrefix)))
    .map((e) => ({
      url: e.params?.response?.url || '',
      pathname: (() => {
        try { return new URL(e.params.response.url).pathname; } catch { return e.params?.response?.url || ''; }
      })(),
      status: Number(e.params?.response?.status || 0),
    }));

  const server500s = networkResponses.filter((r) => r.status >= 500);
  if (server500s.length > 0) {
    reasons.push(`server 5xx responses (${server500s.length}): ${server500s.map((r) => `${r.status} ${r.pathname}`).join(', ')}`);
  }

  const allowedSet = new Set(allowedHttpErrorStatuses);
  const unexpected4xx = networkResponses.filter((r) => r.status >= 400 && r.status < 500 && !allowedSet.has(r.status));
  if (unexpected4xx.length > 0) {
    reasons.push(`unexpected 4xx responses (${unexpected4xx.length}): ${unexpected4xx.map((r) => `${r.status} ${r.pathname}`).join(', ')}`);
  }

  const loadingFailed = normalizedEvents.filter((e) => (
    e.method === 'Network.loadingFailed'
    && !e.params?.canceled
  ));
  if (loadingFailed.length > 0) {
    reasons.push(`network loadingFailed events (${loadingFailed.length}): ${loadingFailed.map((e) => e.params?.errorText || 'failed').join(', ')}`);
  }

  for (const apiRule of expectedApis) {
    const rule = typeof apiRule === 'string' ? { pathPrefix: apiRule, status: 200 } : apiRule;
    const expectedStatus = rule.status ?? 200;
    const matched = networkResponses.some((r) => r.pathname.startsWith(rule.pathPrefix) && r.status === expectedStatus);
    if (!matched) {
      reasons.push(`expected API call ${rule.pathPrefix} -> ${expectedStatus} not observed`);
    }
  }

  const uncaughtErrors = normalizedEvents.filter((e) => e.method === 'Runtime.exceptionThrown');
  if (uncaughtErrors.length > 0) {
    reasons.push(`uncaught runtime exceptions (${uncaughtErrors.length})`);
  }

  const consoleErrors = normalizedEvents.filter((e) => (
    e.method === 'Runtime.consoleAPICalled'
    && e.params?.type === 'error'
  ));
  if (consoleErrors.length > 0 && allowedSet.size === 0) {
    reasons.push(`console.error calls (${consoleErrors.length})`);
  }

  const keyboardReport = checkKeyboard ? evaluateKeyboardReport(metrics?.keyboard) : null;
  if (keyboardReport && !keyboardReport.pass) {
    reasons.push(...keyboardReport.reasons);
  }

  const a11yReport = checkA11y ? evaluateAccessibilityDom(metrics?.domAudit) : null;
  if (a11yReport && !a11yReport.pass) {
    reasons.push(...a11yReport.reasons);
  }

  return {
    route,
    pathname: metrics?.pathname || '',
    search: metrics?.search || '',
    viewport: metrics?.viewport || '',
    overflowX: Boolean(metrics?.overflowX),
    scrollWidth: metrics?.scrollWidth ?? null,
    innerWidth: metrics?.innerWidth ?? null,
    hasNaN: Boolean(metrics?.hasNaN),
    hasVnd,
    hasVnTime,
    activeTagAfterTab: keyboardReport?.finalActiveTag || null,
    keyboard: keyboardReport,
    a11y: a11yReport,
    server500Count: server500s.length,
    unexpected4xxCount: unexpected4xx.length,
    loadingFailedCount: loadingFailed.length,
    uncaughtErrorsCount: uncaughtErrors.length,
    consoleErrorsCount: consoleErrors.length,
    observedApiStatuses: networkResponses
      .filter((r) => r.pathname.startsWith('/api/'))
      .map((r) => `${r.status} ${r.pathname}`),
    reasons,
    pass: reasons.length === 0,
  };
}

const COLLECT_METRICS_BROWSER_JS = `(() => {
  const fullText = (document.body?.innerText || '').trim();
  const docEl = document.documentElement;
  const active = document.activeElement;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  function parseCssColor(value) {
    if (!value || value === 'none' || value === 'transparent') return [0, 0, 0, 0];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = 'rgba(0, 0, 0, 0)';
    ctx.fillStyle = value;
    if (ctx.fillStyle === 'rgba(0, 0, 0, 0)' && !/0\\)/.test(value)) return [0, 0, 0, 0];
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    return [data[0], data[1], data[2], data[3] / 255];
  }

  function extractGradientColors(bgImage) {
    if (!bgImage || !bgImage.includes('gradient')) return [];
    const tokens = [];
    const prefixes = ['oklch(', 'oklab(', 'rgba(', 'rgb(', 'color('];
    for (let i = 0; i < bgImage.length; i += 1) {
      const slice = bgImage.slice(i);
      if (prefixes.some((p) => slice.startsWith(p))) {
        let depth = 0;
        let end = i;
        for (; end < bgImage.length; end += 1) {
          if (bgImage[end] === '(') depth += 1;
          else if (bgImage[end] === ')') {
            depth -= 1;
            if (depth === 0) {
              tokens.push(bgImage.slice(i, end + 1));
              i = end;
              break;
            }
          }
        }
      }
    }
    return tokens;
  }

  function compositeOver(fg, bg) {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1,
    ];
  }

  function effectiveBackground(el) {
    const layers = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const style = getComputedStyle(cur);
      const bg = parseCssColor(style.backgroundColor);
      if (bg[3] > 0) layers.push(bg);
      const gradColors = extractGradientColors(style.backgroundImage);
      for (const token of gradColors) {
        const parsed = parseCssColor(token);
        if (parsed[3] > 0) {
          layers.push(parsed);
          break;
        }
      }
      if (style.backgroundColor && layers.length && layers[layers.length - 1][3] >= 0.999) break;
      cur = cur.parentElement;
    }
    let result = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i -= 1) {
      result = compositeOver(layers[i], result);
    }
    return result;
  }

  function luminance([r, g, b]) {
    const lin = [r, g, b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }

  function isElementHiddenOrInactive(el) {
    if (el.closest('[aria-hidden="true"], :disabled, [aria-disabled="true"]')) return true;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 2 || rect.height <= 2) return true;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const st = getComputedStyle(cur);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.9) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  const inputs = [...document.querySelectorAll('input:not([type="hidden"]), select, textarea')].filter((el) => !isElementHiddenOrInactive(el));
  let unlabeledInputsCount = 0;
  for (const input of inputs) {
    const id = input.getAttribute('id');
    const hasForLabel = id ? Boolean(document.querySelector('label[for="' + CSS.escape(id) + '"]')) : false;
    const hasWrappingLabel = Boolean(input.closest('label'));
    const hasAria = Boolean(input.getAttribute('aria-label') || input.getAttribute('aria-labelledby') || input.getAttribute('title'));
    if (!hasForLabel && !hasWrappingLabel && !hasAria) unlabeledInputsCount += 1;
  }

  const images = [...document.querySelectorAll('img')].filter((el) => !isElementHiddenOrInactive(el));
  let missingAltImagesCount = 0;
  let brokenImagesCount = 0;
  let pendingImagesCount = 0;
  for (const img of images) {
    const alt = img.getAttribute('alt');
    const role = img.getAttribute('role');
    if (alt === null && role !== 'presentation') missingAltImagesCount += 1;
    const rect = img.getBoundingClientRect();
    const shouldBeLoaded = img.loading !== 'lazy' || (rect.top < window.innerHeight && rect.bottom > 0);
    if (shouldBeLoaded && !img.complete) pendingImagesCount += 1;
    if (shouldBeLoaded && (!img.complete || img.naturalWidth === 0)) brokenImagesCount += 1;
  }

  const qrImg = images.find((img) => /QR/i.test(img.getAttribute('alt') || '') || (img.getAttribute('src') || '').startsWith('data:image/png'));
  const contrastFailures = [];
  let contrastCheckedCount = 0;
  let minContrastRatio = null;
  const textCandidates = [...document.querySelectorAll('h1, h2, h3, p, a, button, label, th, td, dt, dd, strong')].slice(0, 120);
  for (const el of textCandidates) {
    const directText = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ');
    if (!directText || isElementHiddenOrInactive(el)) continue;
    const style = getComputedStyle(el);
    const bg = effectiveBackground(el);
    const rawFg = parseCssColor(style.color);
    const fg = rawFg[3] < 1 ? compositeOver(rawFg, bg) : rawFg;
    const l1 = luminance(fg);
    const l2 = luminance(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const fontSize = parseFloat(style.fontSize) || 14;
    const fontWeight = parseInt(style.fontWeight, 10) || 400;
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const threshold = isLarge ? 3.0 : 4.5;
    contrastCheckedCount += 1;
    if (minContrastRatio === null || ratio < minContrastRatio) minContrastRatio = Number(ratio.toFixed(2));
    if (ratio < threshold && contrastFailures.length < 5) {
      contrastFailures.push({
        tag: el.tagName,
        text: directText.slice(0, 50),
        ratio: Number(ratio.toFixed(2)),
        threshold,
      });
    }
  }

  return {
    readyState: document.readyState,
    pathname: location.pathname,
    search: location.search,
    scrollWidth: docEl.scrollWidth,
    innerWidth: window.innerWidth,
    overflowX: docEl.scrollWidth > window.innerWidth,
    textLength: fullText.length,
    hasNaN: /\\bNaN\\b|Invalid Date/i.test(fullText),
    hasLoadedQrImage: Boolean(qrImg && qrImg.complete && qrImg.naturalWidth > 0),
    activeTag: active ? active.tagName : null,
    fullText,
    domAudit: {
      hasMainLandmark: Boolean(document.querySelector('main, [role="main"]')),
      hasNavLandmark: Boolean(document.querySelector('header, nav, [role="navigation"]')),
      headingCount: document.querySelectorAll('h1, h2').length,
      unlabeledInputsCount,
      missingAltImagesCount,
      brokenImagesCount,
      pendingImagesCount,
      contrastCheckedCount,
      minContrastRatio,
      contrastFailures,
    },
  };
})()`;

async function runKeyboardTabAudit(cdp, steps = 5) {
  await cdp.send('Page.bringToFront').catch(() => {});
  await cdp.evalJs('(() => { try { document.body?.focus(); } catch {} })()');
  const stops = [];
  for (let i = 0; i < steps; i += 1) {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    });
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    });
    await new Promise((r) => setTimeout(r, 90));
    const stop = await cdp.evalJs(`(() => {
      const el = document.activeElement;
      if (!el) return { tagName: null, hasVisibleFocus: false };
      const st = getComputedStyle(el);
      const outlineWidth = parseFloat(st.outlineWidth) || 0;
      const hasOutline = st.outlineStyle !== 'none' && outlineWidth > 0;
      const hasShadow = Boolean(st.boxShadow && st.boxShadow !== 'none');
      const rect = el.getBoundingClientRect();
      return {
        tagName: el.tagName,
        text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 40),
        hasVisibleFocus: (hasOutline || hasShadow || el.matches(':focus-visible')) && rect.width > 0 && rect.height > 0,
      };
    })()`);
    stops.push(stop);
  }
  return { stops };
}

async function waitAndCollectMetrics(cdp, expectation, { timeoutMs = 8000, minWaitMs = 450 } = {}) {
  const start = Date.now();
  await new Promise((r) => setTimeout(r, minWaitMs));

  let metrics = null;
  while (Date.now() - start < timeoutMs) {
    metrics = await cdp.evalJs(COLLECT_METRICS_BROWSER_JS);
    const loading = LOADING_TEXT_REGEX.test(metrics.fullText || '');
    const pathReady = expectation.expectedPath == null
      || matchesPathname(metrics.pathname, expectation.expectedPath, metrics.search, expectation.expectedSearch);
    const textsReady = !expectation.expectedTexts?.length
      || expectation.expectedTexts.every((pattern) => textPatternMatches(metrics.fullText, pattern));
    const apisReady = !expectation.expectedApis?.length
      || expectation.expectedApis.every((rule) => {
        const prefix = typeof rule === 'string' ? rule : rule.pathPrefix;
        const status = typeof rule === 'string' ? 200 : (rule.status ?? 200);
        return cdp.events.some((e) => (
          e.method === 'Network.responseReceived'
          && e.params?.response?.url?.includes(prefix)
          && e.params.response.status === status
        ));
      });
    // A response header can precede React painting the table or a visible image finishing.
    // Keep the original timeout and final assertions, including failed image decodes.
    const timeReady = !expectation.requireVnTime
      || (VN_TIME_REGEX.test(metrics.fullText) && VN_DATE_OR_YEAR_REGEX.test(metrics.fullText));
    if (metrics.readyState === 'complete' && !loading && pathReady && textsReady && apisReady
        && timeReady && !metrics.domAudit?.pendingImagesCount) {
      await new Promise((r) => setTimeout(r, 150));
      metrics = await cdp.evalJs(COLLECT_METRICS_BROWSER_JS);
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return metrics;
}

async function auditCurrentPage(cdp, baseUrl, routeLabel, expectation) {
  const { width, height, screenshotPath = null, checkKeyboard = false } = expectation;
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 768,
  });
  await new Promise((r) => setTimeout(r, 250));
  const metrics = await waitAndCollectMetrics(cdp, expectation, { minWaitMs: 200, timeoutMs: 7000 });
  if (checkKeyboard) {
    metrics.keyboard = await runKeyboardTabAudit(cdp, 5);
  }
  if (screenshotPath) {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(screenshotPath, Buffer.from(shot.data, 'base64'));
  }
  return evaluateAuditResult(
    { ...metrics, viewport: `${width}x${height}` },
    cdp.events,
    { ...expectation, baseUrl, route: routeLabel },
  );
}

async function navigateAndAudit(cdp, baseUrl, path, expectation) {
  const { width, height, screenshotPath = null, checkKeyboard = false } = expectation;
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 768,
  });
  cdp.events.length = 0;
  await cdp.send('Page.navigate', { url: `${baseUrl}${path}` });

  const metrics = await waitAndCollectMetrics(cdp, expectation);
  if (checkKeyboard) {
    metrics.keyboard = await runKeyboardTabAudit(cdp, 5);
  }

  if (screenshotPath) {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(screenshotPath, Buffer.from(shot.data, 'base64'));
  }

  return evaluateAuditResult(
    { ...metrics, viewport: `${width}x${height}` },
    cdp.events,
    { ...expectation, baseUrl, route: path },
  );
}

async function setInputValueViaUi(cdp, selector, value) {
  await cdp.evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('Input not found: ' + ${JSON.stringify(selector)});
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
}

async function loginThroughUi(cdp, baseUrl, email, password) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  cdp.events.length = 0;
  await cdp.send('Page.navigate', { url: `${baseUrl}/login` });
  await waitAndCollectMetrics(cdp, { expectedPath: '/login', expectedTexts: ['Đăng nhập'] }, { minWaitMs: 350, timeoutMs: 6000 });

  await setInputValueViaUi(cdp, 'input[type="email"]', email);
  await setInputValueViaUi(cdp, 'input[type="password"]', password);
  await cdp.evalJs(`(() => {
    document.querySelector('form button[type="submit"]').click();
  })()`);

  for (let i = 0; i < 30; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    const currentPath = await cdp.evalJs('location.pathname');
    if (currentPath !== '/login') return currentPath;
  }
  throw new Error('UI login did not redirect away from /login.');
}

async function logoutViaUiContext(cdp) {
  cdp.events.length = 0;
  await cdp.evalJs(`(() => {
    const account = document.querySelector('header details');
    if (account) account.open = true;
    const signOut = [...document.querySelectorAll('button')].find(el => el.textContent.trim() === 'Đăng xuất');
    if (!signOut) throw new Error('No logout button on the current page');
    signOut.click();
  })()`);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const response = cdp.events.find(e => e.method === 'Network.responseReceived'
      && e.params.response.url.endsWith('/api/v1/auth/logout'))?.params.response;
    if (response) {
      if (response.status !== 200 && response.status !== 204) throw new Error('Logout did not revoke the session.');
      if (await cdp.evalJs("location.pathname === '/login' || !!document.querySelector('header a[href=\"/login\"]')")) return;
    }
    await new Promise(resolvePromise => setTimeout(resolvePromise, 200));
  }
  throw new Error('Browser did not complete logout.');
}

async function runGuestBookingCheckoutFlow(cdp, spaOrigin, fixtures, screensDir) {
  const results = [];
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  cdp.events.length = 0;
  const seatMapPath = `/booking/showtimes/${fixtures.showtime.id}/seats`;
  await cdp.send('Page.navigate', { url: `${spaOrigin}${seatMapPath}` });
  await waitAndCollectMetrics(cdp, {
    expectedPath: seatMapPath,
    expectedTexts: ['Chọn ghế', 'Sơ đồ ghế'],
    expectedApis: [`/api/v1/showtimes/${fixtures.showtime.id}/seats`],
  });

  // Pick a non-couple available seat button (prefer second seat if available) and continue to /booking/checkout
  await cdp.evalJs(`(() => {
    const buttons = [...document.querySelectorAll('button[aria-pressed="false"]:not(:disabled)')];
    const standardOrVip = buttons.filter((b) => !/Ghế đôi/i.test(b.getAttribute('aria-label') || ''));
    const target = standardOrVip[1] || standardOrVip[0] || buttons[0];
    if (!target) throw new Error('No available seat button found on seat map.');
    target.click();
  })()`);

  for (let i = 0; i < 20; i += 1) {
    const hasContinue = await cdp.evalJs('Boolean(document.querySelector(\'a[href*="/booking/checkout"]\'))');
    if (hasContinue) break;
    await new Promise((r) => setTimeout(r, 150));
  }

  cdp.events.length = 0;
  await cdp.evalJs(`(() => {
    const link = document.querySelector('a[href*="/booking/checkout"]');
    if (!link) throw new Error('Continue to checkout link not rendered after seat selection.');
    link.click();
  })()`);

  for (let i = 0; i < 30; i += 1) {
    const hasContinueCheckout = await cdp.evalJs(`(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => /Chọn combo/i.test(b.innerText || ''));
      return Boolean(btn && !btn.disabled);
    })()`);
    if (hasContinueCheckout) break;
    await new Promise((r) => setTimeout(r, 150));
  }

  cdp.events.length = 0;
  await cdp.evalJs(`(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => /Chọn combo/i.test(b.innerText || ''));
    if (!btn) throw new Error('SeatStep continue button (Chọn combo & thông tin) not found on /booking/checkout.');
    btn.click();
  })()`);

  const checkoutDesktop = await auditCurrentPage(cdp, spaOrigin, '/booking/checkout (checkout-step)', {
    width: 1280,
    height: 900,
    expectedPath: '/booking/checkout',
    expectedTexts: ['Đặt vé xem phim', 'Tổng cộng', 'Giữ ghế & thanh toán'],
    expectedApis: ['/api/v1/products'],
    requireVnd: true,
    checkKeyboard: true,
    screenshotPath: join(screensDir, 'booking-checkout-1280.png'),
  });
  results.push(checkoutDesktop);

  cdp.events.length = 0;
  const checkoutMobile = await auditCurrentPage(cdp, spaOrigin, '/booking/checkout (checkout-step)', {
    width: 360,
    height: 800,
    expectedPath: '/booking/checkout',
    expectedTexts: ['Đặt vé xem phim', 'Tổng cộng', 'Giữ ghế & thanh toán'],
    requireVnd: true,
    screenshotPath: join(screensDir, 'booking-checkout-360.png'),
  });
  results.push(checkoutMobile);

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  // Fill guest form and create live booking hold -> payment step
  await setInputValueViaUi(cdp, '#fullName', 'Khach Hang QA B11');
  await setInputValueViaUi(cdp, '#email', fixtures.qaGuestEmail);
  await setInputValueViaUi(cdp, '#phone', '0901234567');
  cdp.events.length = 0;
  await cdp.evalJs(`(() => {
    const submitBtn = document.querySelector('form button[type="submit"]');
    if (!submitBtn) throw new Error('Checkout submit button not found.');
    submitBtn.click();
  })()`);

  const paymentStepDesktop = await auditCurrentPage(cdp, spaOrigin, '/booking/checkout (payment-step)', {
    width: 1280,
    height: 900,
    expectedPath: '/booking/checkout',
    expectedTexts: ['Thanh toán giả lập', 'Thời gian giữ ghế', 'Thanh toán thành công', 'Mô phỏng thất bại'],
    expectedApis: [{ pathPrefix: '/api/v1/bookings', status: 201 }],
    requireVnd: true,
    screenshotPath: join(screensDir, 'booking-payment-1280.png'),
  });
  results.push(paymentStepDesktop);

  return results;
}

async function runGuestTicketOtpLookupFlow(cdp, spaOrigin, fixtures, capturedOtps, screensDir) {
  const results = [];
  const lookupExpectation = {
    expectedPath: '/tickets',
    expectedTexts: ['Tra cứu vé điện tử'],
  };
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  cdp.events.length = 0;
  await cdp.send('Page.navigate', { url: `${spaOrigin}/tickets` });
  await waitAndCollectMetrics(cdp, lookupExpectation);

  await setInputValueViaUi(cdp, '#ticket-reference', fixtures.booking.referenceCode);
  await setInputValueViaUi(cdp, '#ticket-email', fixtures.users.customer.email);
  await cdp.evalJs(`(() => {
    document.querySelector('form button[type="submit"]').click();
  })()`);

  const targetEmail = fixtures.users.customer.email.toLowerCase();
  let otpCode = null;
  for (let i = 0; i < 30; i += 1) {
    const hasOtpInput = await cdp.evalJs('Boolean(document.querySelector("#ticket-code"))');
    otpCode = capturedOtps.get(targetEmail);
    if (hasOtpInput && otpCode) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!otpCode) {
    throw new Error('Ticket lookup OTP was not captured by in-memory notificationClient stub.');
  }

  cdp.events.length = 0;
  await setInputValueViaUi(cdp, '#ticket-code', otpCode);
  await cdp.evalJs(`(() => {
    document.querySelector('form button[type="submit"]').click();
  })()`);

  const ticketDetailDesktop = await auditCurrentPage(cdp, spaOrigin, '/tickets/detail', {
    width: 1280,
    height: 900,
    expectedPath: '/tickets/detail',
    expectedTexts: [
      'Vé điện tử',
      fixtures.booking.referenceCode,
      fixtures.showtime.showtimeMovieTitle,
      fixtures.showtime.showtimeCinemaName,
    ],
    expectedApis: [{ pathPrefix: '/api/v1/tickets/lookup/verify', status: 200 }],
    requireVnTime: true,
    requireQrImage: true,
    checkKeyboard: true,
    screenshotPath: join(screensDir, 'ticket-detail-1280.png'),
  });
  results.push(ticketDetailDesktop);

  // Also audit /tickets/detail mobile 360x800 in the same TicketSession state
  const ticketDetailMobile = await auditCurrentPage(cdp, spaOrigin, '/tickets/detail', {
    width: 360,
    height: 800,
    expectedPath: '/tickets/detail',
    expectedTexts: ['Vé điện tử', fixtures.booking.referenceCode, fixtures.showtime.showtimeMovieTitle],
    requireVnTime: true,
    requireQrImage: true,
    screenshotPath: join(screensDir, 'ticket-detail-360.png'),
  });
  results.push(ticketDetailMobile);

  return results;
}

async function closeHttpServer(server) {
  if (!server) return;
  try { server.closeAllConnections?.(); } catch { /* ignore */ }
  await Promise.race([
    new Promise((resolvePromise) => server.close(resolvePromise)),
    new Promise((resolvePromise) => setTimeout(resolvePromise, 2000)),
  ]);
}

async function main() {
  const outIdx = process.argv.indexOf('--out-dir');
  const outDir = resolve(outIdx >= 0 ? process.argv[outIdx + 1] : 'ci-logs/b11-browser-qa');
  const screensDir = join(outDir, 'screenshots');
  mkdirSync(screensDir, { recursive: true });

  const databaseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  assertSafeBenchmarkDatabaseUrl(databaseUrl, process.env);

  const rootDir = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const distDir = join(rootDir, 'frontend', 'dist');
  if (!existsSync(join(distDir, 'index.html'))) {
    throw new Error('frontend/dist/index.html missing; build frontend before running live browser QA.');
  }

  const db = createDatabase(undefined, { connectionString: databaseUrl });
  const chromePath = findChromeBinary();
  const profileDir = mkdtempSync(join(outDir, 'chrome-prof-'));

  const coreKeys = generateKeyPairSync('ed25519');
  const paymentKeys = generateKeyPairSync('ed25519');
  const coreIdentity = createServiceIdentity({
    service: 'core-service',
    privateKey: coreKeys.privateKey,
    peerPublicKey: paymentKeys.publicKey,
  });
  const paymentIdentity = createServiceIdentity({
    service: 'payment-service',
    privateKey: paymentKeys.privateKey,
    peerPublicKey: coreKeys.publicKey,
  });

  const jwtSecret = randomBytes(32).toString('hex');
  const internalApiKey = randomBytes(32).toString('hex');
  const internalHmacSecret = randomBytes(32).toString('hex');
  const bookingAccessTokenSecret = randomBytes(32).toString('hex');
  process.env.AUTH_JWT_SECRET = jwtSecret;
  process.env.INTERNAL_API_KEY = internalApiKey;
  process.env.INTERNAL_HMAC_SECRET = internalHmacSecret;
  process.env.BOOKING_ACCESS_TOKEN_SECRET = bookingAccessTokenSecret;
  process.env.TICKET_LOOKUP_SECRET = randomBytes(32).toString('hex');

  const capturedOtps = new Map();
  const qaNotificationClient = {
    async sendVerification(payload) {
      if (payload?.email && payload?.verificationCode) {
        capturedOtps.set(String(payload.email).toLowerCase(), String(payload.verificationCode));
      }
      return { accepted: true };
    },
    async sendPasswordReset() { return { accepted: true }; },
    async sendAccountExists() { return { accepted: true }; },
    async sendTicket() { return { accepted: true }; },
    async sendCancellation() { return { accepted: true }; },
  };

  let paymentOrigin = '';
  let coreOrigin = '';
  let paymentApp;
  let coreApp;
  let paymentServer;
  let coreServer;
  let spaServer;
  let fixtures;
  let chrome;

  try {
    spaServer = createSpaProxyServer(distDir, () => ({ coreOrigin, paymentOrigin }));
    await new Promise((resolvePromise) => {
      spaServer.listen(0, '127.0.0.1', resolvePromise);
    });
    const spaOrigin = `http://127.0.0.1:${spaServer.address().port}`;
    process.env.FRONTEND_ORIGIN = spaOrigin;

    paymentApp = createPaymentApp({
      database: db,
      jwtSecret,
      bookingAccessTokenSecret,
      paymentSimulatorEnabled: true,
      internalApiKey,
      internalHmacSecret,
    });
    paymentApp.locals.serviceIdentity = paymentIdentity;
    paymentServer = await new Promise((resolvePromise) => {
      const srv = paymentApp.listen(0, '127.0.0.1', () => resolvePromise(srv));
    });
    paymentOrigin = `http://127.0.0.1:${paymentServer.address().port}`;
    process.env.PAYMENT_SERVICE_URL = paymentOrigin;

    coreApp = createApp({ database: db, notificationClient: qaNotificationClient });
    coreApp.locals.jwtSecret = jwtSecret;
    coreApp.locals.serviceIdentity = coreIdentity;
    coreApp.locals.paymentHistory = createPaymentHistoryClient({
      baseUrl: paymentOrigin,
      apiKey: internalApiKey,
      hmacSecret: internalHmacSecret,
      serviceIdentity: coreIdentity,
    });
    coreServer = await new Promise((resolvePromise) => {
      const srv = coreApp.listen(0, '127.0.0.1', () => resolvePromise(srv));
    });
    coreOrigin = `http://127.0.0.1:${coreServer.address().port}`;

    fixtures = await createEphemeralFixtures(db);

    console.log(`[B11-QA] Servers ready on ${spaOrigin}; running Lighthouse Desktop...`);
    const lighthousePath = join(outDir, 'lighthouse-home-desktop.json');
    const lighthouse = await runLighthouseDesktop(spaOrigin, lighthousePath, chromePath);
    console.log(`[B11-QA] Lighthouse complete: perf=${lighthouse.performance}, a11y=${lighthouse.accessibility}, bp=${lighthouse.bestPractices}`);

    console.log('[B11-QA] Launching headless Chrome CDP checks...');
    chrome = await launchChromeCdp(chromePath, profileDir);
    const { cdp } = chrome;

    const checks = [];
    for (const [width, height] of [[360, 800], [768, 1024], [1280, 900]]) {
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/', {
        width,
        height,
        expectedPath: '/',
        expectedTexts: ['Đặt Vé Xem Phim', 'Phim Đang & Sắp Chiếu'],
        expectedApis: ['/api/v1/movies'],
        checkKeyboard: width === 1280,
        screenshotPath: join(screensDir, `home-${width}.png`),
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/movies', {
        width,
        height,
        expectedPath: '/movies',
        expectedTexts: ['Danh Mục Phim Chiếu Rạp', 'Hiển thị'],
        expectedApis: ['/api/v1/movies'],
        screenshotPath: join(screensDir, `movies-${width}.png`),
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, `/movies/${fixtures.movie.id}`, {
        width,
        height,
        expectedPath: `/movies/${fixtures.movie.id}`,
        expectedTexts: [fixtures.movie.title, 'Lịch Chiếu & Đặt Vé'],
        expectedApis: [`/api/v1/movies/${fixtures.movie.id}`],
        screenshotPath: width === 1280 ? join(screensDir, 'movie-detail-1280.png') : null,
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/cinemas', {
        width,
        height,
        expectedPath: '/cinemas',
        expectedTexts: ['Cụm rạp', fixtures.cinema.name],
        expectedApis: ['/api/v1/cinemas'],
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, `/booking/showtimes/${fixtures.showtime.id}/seats`, {
        width,
        height,
        expectedPath: `/booking/showtimes/${fixtures.showtime.id}/seats`,
        expectedTexts: ['Chọn ghế', 'Sơ đồ ghế', 'MÀN HÌNH'],
        expectedApis: [`/api/v1/showtimes/${fixtures.showtime.id}/seats`],
        requireVnd: true,
        checkKeyboard: width === 1280,
        screenshotPath: width === 360 || width === 1280 ? join(screensDir, `seat-map-${width}.png`) : null,
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/login', {
        width,
        height,
        expectedPath: '/login',
        expectedTexts: ['Đăng nhập', 'Email', 'Mật khẩu'],
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/register', {
        width,
        height,
        expectedPath: '/register',
        expectedTexts: ['Tạo tài khoản', 'Email', 'Mật khẩu'],
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/forgot-password', {
        width,
        height,
        expectedPath: '/forgot-password',
        expectedTexts: ['Quên mật khẩu', 'Gửi hướng dẫn'],
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/tickets', {
        width,
        height,
        expectedPath: '/tickets',
        expectedTexts: ['Tra cứu vé điện tử'],
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/verify-email', {
        width, height, expectedPath: '/verify-email', expectedTexts: ['Xác thực email', 'Email'],
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/reset-password', {
        width, height, expectedPath: '/reset-password',
        expectedTexts: ['Đặt lại mật khẩu', 'Liên kết đặt lại mật khẩu không hợp lệ.'],
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/booking/demo', {
        width, height, expectedPath: '/movies',
        expectedTexts: ['Danh Mục Phim Chiếu Rạp', 'Hiển thị'],
        expectedApis: ['/api/v1/movies'],
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/ui-showcase', {
        width, height, expectedPath: '/',
        expectedTexts: ['Đặt Vé Xem Phim', 'Phim Đang & Sắp Chiếu'],
        expectedApis: ['/api/v1/movies'],
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/nonexistent-b11-404', {
        width, height, expectedPath: '/nonexistent-b11-404',
        expectedTexts: ['404 - Không tìm thấy trang', 'Về trang chủ'],
      }));
    }

    // Empty search & 404 checks
    checks.push(await navigateAndAudit(cdp, spaOrigin, '/movies?q=zzz-no-match-b11', {
      width: 1280,
      height: 900,
      expectedPath: '/movies',
      expectedSearch: 'search=zzz-no-match-b11',
      expectedTexts: ['Không tìm thấy phim phù hợp', 'Xóa tất cả bộ lọc'],
      expectedApis: ['/api/v1/movies'],
    }));

    // End-to-end Guest booking checkout & OTP ticket detail lookup flows
    checks.push(...await runGuestBookingCheckoutFlow(cdp, spaOrigin, fixtures, screensDir));
    checks.push(...await runGuestTicketOtpLookupFlow(cdp, spaOrigin, fixtures, capturedOtps, screensDir));

    // Customer flow
    await loginThroughUi(cdp, spaOrigin, fixtures.users.customer.email, fixtures.users.customer.password);
    for (const [width, height] of [[360, 800], [768, 1024], [1280, 900]]) {
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/account/bookings', {
        width,
        height,
        expectedPath: '/account/bookings',
        expectedTexts: ['Vé của tôi', fixtures.booking.referenceCode],
        expectedApis: ['/api/v1/bookings/me'],
        requireVnd: true,
        requireVnTime: true,
        screenshotPath: join(screensDir, `customer-bookings-${width}.png`),
      }));
    }
    for (const [width, height] of [[360, 800], [768, 1024], [1280, 900]]) {
      checks.push(await navigateAndAudit(cdp, spaOrigin, `/account/bookings/${fixtures.booking.referenceCode}`, {
        width,
        height,
        expectedPath: `/account/bookings/${fixtures.booking.referenceCode}`,
        expectedTexts: [
          'Chi tiết đặt vé',
          fixtures.booking.referenceCode,
          fixtures.showtime.showtimeMovieTitle,
        ],
        expectedApis: [`/api/v1/bookings/${fixtures.booking.referenceCode}`],
        requireVnd: true,
        requireVnTime: true,
        screenshotPath: width === 1280 ? join(screensDir, 'customer-booking-detail-1280.png') : null,
      }));
    }
    for (const [width, height] of [[360, 800], [768, 1024], [1280, 900]]) {
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/profile', {
        width, height,
        expectedPath: '/profile',
        expectedTexts: ['Hồ sơ tài khoản', fixtures.users.customer.email, 'Đã xác thực'],
        expectedApis: ['/api/v1/users/me'],
        screenshotPath: width === 1280 ? join(screensDir, 'profile-1280.png') : null,
      }));
    }
    await logoutViaUiContext(cdp);

    // Admin tablet & desktop flows
    await loginThroughUi(cdp, spaOrigin, fixtures.users.admin.email, fixtures.users.admin.password);
    const dashboard = {
      route: '/admin',
      texts: ['Hoạt động 7 ngày qua', 'Doanh thu đã xác nhận', 'Đơn mới nhất'],
      apis: ['/api/v1/reports/revenue', '/api/v1/reports/occupancy', '/api/v1/admin/bookings'],
      requireVnd: true,
    };
    const adminRoutes = [
      dashboard,
      { route: '/admin/cinemas', texts: ['Quản lý cụm rạp', fixtures.cinema.name], apis: ['/api/v1/cinemas'] },
      { route: '/admin/rooms', texts: ['Phòng chiếu & sơ đồ ghế'], apis: ['/api/v1/cinemas'] },
      { route: '/admin/movies', texts: ['Quản Lý Danh Mục Phim'], apis: ['/api/v1/movies'] },
      { route: '/admin/showtimes', texts: ['Quản Lý Lịch Chiếu Suất'], apis: ['/api/v1/admin/showtimes'] },
      { route: '/admin/prices', texts: ['Quản Lý Bảng Giá Vé Theo Loại Ghế'], apis: ['/api/v1/admin/showtimes'], requireVnd: true, requireVnTime: true },
      { route: '/admin/combos', texts: ['Quản Lý Combo Bắp Nước'], apis: ['/api/v1/admin/products'], requireVnd: true },
      { route: '/admin/bookings', texts: ['Quản Lý Đơn Đặt Vé', fixtures.booking.referenceCode], apis: ['/api/v1/admin/bookings'], requireVnd: true, requireVnTime: true },
      { route: '/admin/reports', texts: ['Báo Cáo Thống Kê & Doanh Thu'], apis: ['/api/v1/reports/revenue'] },
      { route: '/admin/users', texts: ['Quản lý người dùng và phân quyền', fixtures.users.admin.email], apis: ['/api/v1/admin/users'] },
    ];
    for (const item of adminRoutes) {
      const slug = item === dashboard ? 'dashboard' : item.route.replace('/admin/', '');
      for (const [width, height] of [[360, 800], [768, 1024], [1280, 900]]) {
        checks.push(await navigateAndAudit(cdp, spaOrigin, item.route, {
          width,
          height,
          expectedPath: item.route,
          expectedTexts: item.texts,
          expectedApis: item.apis,
          requireVnd: Boolean(item.requireVnd),
          requireVnTime: Boolean(item.requireVnTime),
          checkKeyboard: width === 1280 && slug === 'movies',
          screenshotPath: join(screensDir, `admin-${slug}-${width}.png`),
        }));
      }
    }
    await logoutViaUiContext(cdp);

    await loginThroughUi(cdp, spaOrigin, fixtures.users.manager.email, fixtures.users.manager.password);
    for (const [width, height] of [[360, 800], [768, 1024], [1280, 900]]) {
      checks.push(await navigateAndAudit(cdp, spaOrigin, dashboard.route, {
        width, height, expectedPath: dashboard.route, expectedTexts: dashboard.texts,
        expectedApis: dashboard.apis, requireVnd: true,
        screenshotPath: join(screensDir, `manager-dashboard-${width}.png`),
      }));
      for (const path of dashboard.apis) {
        const calls = cdp.events.filter(e => e.method === 'Network.requestWillBeSent'
          && new URL(e.params.request.url).pathname === path);
        if (!calls.length || calls.some(e => new URL(e.params.request.url).searchParams.get('cinemaId') !== fixtures.cinema.id)) {
          throw new Error('Manager dashboard must request only its assigned cinema.');
        }
      }
    }
    await logoutViaUiContext(cdp);

    // Staff check-in flow
    await loginThroughUi(cdp, spaOrigin, fixtures.users.staff.email, fixtures.users.staff.password);
    for (const [width, height] of [[360, 800], [768, 1024], [1280, 900]]) {
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/admin/checkin', {
        width,
        height,
        expectedPath: '/admin/checkin',
        expectedTexts: ['Soát vé & danh sách khán giả', '1. Soát vé', '2. Danh sách khán giả'],
        expectedApis: ['/api/v1/check-in/showtimes'],
        screenshotPath: join(screensDir, `staff-checkin-${width}.png`),
      }));
    }

    let sha = 'unknown';
    try { sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch { /* ignore */ }

    const failedChecks = checks.filter((c) => !c.pass);
    const report = {
      sha,
      measuredAt: new Date().toISOString(),
      environment: `${process.platform} / Node ${process.version} / PostgreSQL + Core + Payment + built SPA`,
      lighthouse,
      browserChecksTotal: checks.length,
      browserChecksPassed: checks.length - failedChecks.length,
      browserChecksFailed: failedChecks.length,
      checks,
      allPassed: lighthouse.pass && failedChecks.length === 0,
    };

    writeFileSync(join(outDir, 'b11-live-browser-qa.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify({
      sha: report.sha,
      lighthouse: report.lighthouse,
      browserChecksTotal: report.browserChecksTotal,
      browserChecksPassed: report.browserChecksPassed,
      browserChecksFailed: report.browserChecksFailed,
      failedRoutes: failedChecks.map((c) => ({ route: c.route, viewport: c.viewport, reasons: c.reasons })),
      allPassed: report.allPassed,
    }, null, 2));

    if (!report.allPassed) {
      process.exitCode = 1;
    }
  } finally {
    console.log('[B11-QA] Cleaning up servers and fixtures...');
    try { chrome?.cdp?.close(); } catch { /* ignore */ }
    try { chrome?.proc?.kill('SIGKILL'); } catch { /* ignore */ }
    try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
    await cleanupFixtures(db, fixtures?.created).catch(() => {});
    await closeHttpServer(spaServer);
    await closeHttpServer(coreServer);
    await closeHttpServer(paymentServer);
    await db.destroy().catch(() => {});
  }
}

// Also used for targeted, local CDP checks against the isolated Compose stack.
export { findChromeBinary, launchChromeCdp, loginThroughUi, logoutViaUiContext };

const isMainModule = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMainModule) {
  main()
    .then(() => process.exit(process.exitCode || 0))
    .catch((error) => {
      console.error(error?.message || 'B-11 live browser QA failed');
      process.exit(1);
    });
}
