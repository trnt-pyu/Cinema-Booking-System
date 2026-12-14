import http from 'node:http';
import { execSync, spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  const movie = await db('movies').where({ status: 'now_showing' }).orderBy('created_at', 'desc').first('id', 'title');
  const showtime = await db('showtimes')
    .where({ status: 'on_sale' })
    .where('starts_at', '>', db.raw('clock_timestamp()'))
    .orderBy('starts_at', 'asc')
    .first('id', 'movie_id', 'room_id');
  const availableShowtimeSeat = showtime
    ? await db('showtime_seats').where({ showtime_id: showtime.id, status: 'available' }).first('id', 'seat_id')
    : null;

  if (!cinema || !movie || !showtime || !availableShowtimeSeat) {
    throw new Error('Database must be seeded before running B-11 live browser QA.');
  }

  const users = {};
  for (const role of ['admin', 'staff', 'customer']) {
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
    if (role === 'staff') {
      await db('staff_assignments').insert({ user_id: id, cinema_id: cinema.id, role: 'staff' });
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

  return { cinema, movie, showtime, users, booking: { id: bookingId, referenceCode }, created };
}

async function cleanupFixtures(db, created) {
  if (!created) return;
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

async function navigateAndAudit(cdp, baseUrl, path, { width, height, waitMs = 1100, screenshotPath = null, checkText = null, checkKeyboard = false }) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 768,
  });
  cdp.events.length = 0;
  await cdp.send('Page.navigate', { url: `${baseUrl}${path}` });
  await new Promise((r) => setTimeout(r, waitMs));

  if (checkKeyboard) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await new Promise((r) => setTimeout(r, 150));
  }

  const metrics = await cdp.evalJs(`(() => {
    const text = (document.body?.innerText || '').trim();
    const docEl = document.documentElement;
    const active = document.activeElement;
    return {
      path: location.pathname + location.search,
      scrollWidth: docEl.scrollWidth,
      innerWidth: window.innerWidth,
      overflowX: docEl.scrollWidth > window.innerWidth,
      textLength: text.length,
      hasNaN: /\\bNaN\\b|Invalid Date/i.test(text),
      hasVnd: /₫|VND/.test(text),
      activeTag: active ? active.tagName : null,
      textSample: text.slice(0, 400),
    };
  })()`);

  const server500s = cdp.events.filter((e) => (
    e.method === 'Network.responseReceived'
    && e.params?.response?.url?.startsWith(baseUrl)
    && e.params.response.status >= 500
  ));
  const uncaughtErrors = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');

  if (screenshotPath) {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(screenshotPath, Buffer.from(shot.data, 'base64'));
  }

  const textOk = checkText ? new RegExp(checkText, 'i').test(metrics.textSample) || metrics.textLength > 40 : metrics.textLength > 20;
  const pass = !metrics.overflowX && !metrics.hasNaN && server500s.length === 0 && uncaughtErrors.length === 0 && textOk;
  return {
    route: path,
    viewport: `${width}x${height}`,
    overflowX: metrics.overflowX,
    scrollWidth: metrics.scrollWidth,
    innerWidth: metrics.innerWidth,
    hasNaN: metrics.hasNaN,
    hasVnd: metrics.hasVnd,
    activeTagAfterTab: metrics.activeTag,
    server500Count: server500s.length,
    uncaughtErrorsCount: uncaughtErrors.length,
    pass,
  };
}

async function loginThroughUi(cdp, baseUrl, email, password) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `${baseUrl}/login` });
  await new Promise((r) => setTimeout(r, 800));

  await cdp.evalJs(`(() => {
    const setVal = (el, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const emailEl = document.querySelector('input[type="email"]');
    const passEl = document.querySelector('input[type="password"]');
    setVal(emailEl, ${JSON.stringify(email)});
    setVal(passEl, ${JSON.stringify(password)});
    const form = emailEl.closest('form');
    form.querySelector('button[type="submit"]').click();
  })()`);

  for (let i = 0; i < 30; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    const currentPath = await cdp.evalJs('location.pathname');
    if (currentPath !== '/login') return currentPath;
  }
  throw new Error('UI login did not redirect away from /login.');
}

async function logoutViaUiContext(cdp) {
  await cdp.evalJs(`(async () => {
    try { await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'include' }); } catch {}
    sessionStorage.clear();
    localStorage.clear();
  })()`);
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

    coreApp = createApp({ database: db });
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
        checkKeyboard: width === 1280,
        screenshotPath: join(screensDir, `home-${width}.png`),
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/movies', {
        width,
        height,
        screenshotPath: join(screensDir, `movies-${width}.png`),
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, `/movies/${fixtures.movie.id}`, {
        width,
        height,
        screenshotPath: width === 1280 ? join(screensDir, 'movie-detail-1280.png') : null,
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/cinemas', { width, height }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, `/booking/showtimes/${fixtures.showtime.id}/seats`, {
        width,
        height,
        checkKeyboard: width === 1280,
        screenshotPath: width === 360 || width === 1280 ? join(screensDir, `seat-map-${width}.png`) : null,
      }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/login', { width, height }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/register', { width, height }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/forgot-password', { width, height }));
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/tickets', { width, height }));
    }

    // Empty search & 404 checks
    checks.push(await navigateAndAudit(cdp, spaOrigin, '/movies?q=zzz-no-match-b11', { width: 1280, height: 900 }));
    checks.push(await navigateAndAudit(cdp, spaOrigin, '/nonexistent-b11-404', { width: 1280, height: 900 }));

    // Customer flow
    await loginThroughUi(cdp, spaOrigin, fixtures.users.customer.email, fixtures.users.customer.password);
    checks.push(await navigateAndAudit(cdp, spaOrigin, '/account/bookings', {
      width: 360,
      height: 800,
      screenshotPath: join(screensDir, 'customer-bookings-360.png'),
    }));
    checks.push(await navigateAndAudit(cdp, spaOrigin, '/account/bookings', {
      width: 1280,
      height: 900,
      screenshotPath: join(screensDir, 'customer-bookings-1280.png'),
    }));
    await logoutViaUiContext(cdp);

    // Admin tablet & desktop flows
    await loginThroughUi(cdp, spaOrigin, fixtures.users.admin.email, fixtures.users.admin.password);
    for (const adminRoute of [
      '/admin/movies',
      '/admin/showtimes',
      '/admin/prices',
      '/admin/combos',
      '/admin/bookings',
      '/admin/reports',
      '/admin/users',
    ]) {
      const slug = adminRoute.replace('/admin/', '');
      for (const [width, height] of [[768, 1024], [1280, 900]]) {
        checks.push(await navigateAndAudit(cdp, spaOrigin, adminRoute, {
          width,
          height,
          checkKeyboard: width === 1280 && slug === 'movies',
          screenshotPath: join(screensDir, `admin-${slug}-${width}.png`),
        }));
      }
    }
    await logoutViaUiContext(cdp);

    // Staff check-in flow
    await loginThroughUi(cdp, spaOrigin, fixtures.users.staff.email, fixtures.users.staff.password);
    for (const [width, height] of [[768, 1024], [1280, 900]]) {
      checks.push(await navigateAndAudit(cdp, spaOrigin, '/admin/checkin', {
        width,
        height,
        screenshotPath: join(screensDir, `staff-checkin-${width}.png`),
      }));
    }

    let sha = 'unknown';
    try { sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch { /* ignore */ }

    const report = {
      sha,
      measuredAt: new Date().toISOString(),
      environment: `${process.platform} / Node ${process.version} / PostgreSQL + Core + Payment + built SPA`,
      lighthouse,
      browserChecksTotal: checks.length,
      browserChecksPassed: checks.filter((c) => c.pass).length,
      browserChecksFailed: checks.filter((c) => !c.pass).length,
      checks,
      allPassed: lighthouse.pass && checks.every((c) => c.pass),
    };

    writeFileSync(join(outDir, 'b11-live-browser-qa.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify({
      sha: report.sha,
      lighthouse: report.lighthouse,
      browserChecksTotal: report.browserChecksTotal,
      browserChecksPassed: report.browserChecksPassed,
      browserChecksFailed: report.browserChecksFailed,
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

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((error) => {
    console.error(error?.message || 'B-11 live browser QA failed');
    process.exit(1);
  });
