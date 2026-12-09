import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { escapeHtml } from '../../backend/src/modules/share/share.render.js';

const TIMEOUT_MS = 30_000;
const SETTLE_MS = 2_000;
const TIMINGS = ['ttfbMs', 'responseEndMs', 'fcpMs', 'lcpMs', 'titleVisibleMs'];
const METRICS = [...TIMINGS, 'transferredBytes', 'requestCount'];
const USAGE = 'node scripts/perf/csr-ssr.mjs --origin http://localhost:5173 --movie <uuid>'
  + ' [--runs 10] [--out file.json] [--cpu-throttle <n>] [--network <fast3g|none>]';

export function summarize(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return { median: null, min: null, max: null };
  const mid = Math.floor(sorted.length / 2);
  return {
    median: sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
    min: sorted[0],
    max: sorted.at(-1),
  };
}

function parseArgs(args) {
  const allowed = new Set(['--origin', '--movie', '--runs', '--out', '--cpu-throttle', '--network']);
  const options = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = args.slice(i, i + 2);
    if (!allowed.has(flag) || options.has(flag) || !value || value.startsWith('--')) {
      throw new Error(`Invalid argument: ${flag}\n${USAGE}`);
    }
    options.set(flag, value);
  }

  const origin = URL.parse(options.get('--origin') ?? '');
  if (!origin || !['http:', 'https:'].includes(origin.protocol) || origin.href !== origin.origin + '/') {
    throw new Error('--origin must be an HTTP(S) origin without credentials, path, query or fragment');
  }
  const movie = options.get('--movie');
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(movie ?? '')) {
    throw new Error('--movie must be a UUID');
  }
  const runs = Number(options.get('--runs') ?? 10);
  if (!Number.isSafeInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
  const cpuThrottle = Number(options.get('--cpu-throttle') ?? 1);
  if (!Number.isFinite(cpuThrottle) || cpuThrottle < 1) throw new Error('--cpu-throttle must be at least 1');
  const network = options.get('--network') ?? 'none';
  if (!['fast3g', 'none'].includes(network)) throw new Error('--network must be fast3g or none');
  return { origin: origin.origin, movie, runs, cpuThrottle, network, out: options.get('--out') };
}

async function fetchDocument(url, read) {
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await read(response);
  } catch (error) {
    throw new Error(`Cannot reach ${url}: ${error.message}`);
  }
}

async function configureThrottling(context, page, { cpuThrottle, network }) {
  if (cpuThrottle === 1 && network === 'none') return;
  const cdp = await context.newCDPSession(page);
  if (cpuThrottle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
  if (network === 'fast3g') {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: 1_600_000 / 8,
      uploadThroughput: 750_000 / 8,
      connectionType: 'cellular3g',
    });
  }
}

// Runs in the browser before page scripts.
function installObservers(title) {
  const metrics = { fcpMs: null, lcpMs: null, titleVisibleMs: null };
  const observers = [];
  function observe(type, update) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return;
    const observer = new PerformanceObserver(list => list.getEntries().forEach(update));
    observer.observe({ type, buffered: true });
    observers.push({ observer, update });
  }

  observe('paint', entry => {
    if (entry.name === 'first-contentful-paint') metrics.fcpMs = entry.startTime;
  });
  observe('largest-contentful-paint', entry => { metrics.lcpMs = entry.startTime; });

  const normalize = text => text.replace(/\s+/gu, ' ').trim();
  const expected = normalize(title);
  function pollTitle() {
    const visible = Array.from(document.querySelectorAll('h1')).some(heading =>
      normalize(heading.innerText) === expected
      && heading.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      && heading.getBoundingClientRect().height > 0
      && heading.getBoundingClientRect().width > 0);
    if (visible) metrics.titleVisibleMs = performance.now();
    else requestAnimationFrame(pollTitle);
  }
  requestAnimationFrame(pollTitle);

  window.__csrSsrPerf = {
    metrics,
    snapshot() {
      for (const { observer, update } of observers) observer.takeRecords().forEach(update);
      const navigation = performance.getEntriesByType('navigation')[0];
      return {
        ttfbMs: navigation?.responseStart || null,
        responseEndMs: navigation?.responseEnd || null,
        ...metrics,
      };
    },
  };
}

function trackResponses(page) {
  const responses = new Map();
  page.on('response', response => responses.set(response.request(), null));
  page.on('requestfinished', request => {
    if (responses.has(request)) {
      responses.set(request, request.sizes().then(sizes => sizes.responseBodySize).catch(() => null));
    }
  });

  return async () => {
    const sizes = await Promise.all([...responses.values()]);
    return {
      requestCount: sizes.length,
      transferredBytes: sizes.every(size => Number.isFinite(size) && size >= 0)
        ? sizes.reduce((total, size) => total + size, 0)
        : null,
    };
  };
}

async function measure(browser, url, title, options) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const readResponses = trackResponses(page);
    await page.addInitScript(installObservers, title);
    await configureThrottling(context, page, options);
    try {
      const response = await page.goto(url, { waitUntil: 'commit', timeout: TIMEOUT_MS });
      if (!response?.ok()) throw new Error(`HTTP ${response?.status() ?? 'response missing'}`);
      if (response.url() !== url) throw new Error('Unexpected navigation URL');
    } catch (error) {
      throw new Error(`Cannot open ${url}: ${error.message}`);
    }

    try {
      const ready = await page.waitForFunction(
        () => Number.isFinite(window.__csrSsrPerf?.metrics.titleVisibleMs),
        null,
        { timeout: TIMEOUT_MS },
      );
      await ready.dispose();
    } catch (error) {
      if (error.name === 'TimeoutError') {
        throw new Error(`Movie title did not become visible within ${TIMEOUT_MS} ms at ${url}`);
      }
      throw error;
    }
    await delay(SETTLE_MS);
    if (page.url() !== url) throw new Error('Unexpected navigation URL after title observation');
    const timings = await page.evaluate(() => window.__csrSsrPerf?.snapshot() ?? null);
    // Never publish a sample whose required observations were lost after the wait.
    if (!Number.isFinite(timings?.titleVisibleMs) || timings.titleVisibleMs <= 0 ||
        !Number.isFinite(timings?.ttfbMs) || timings.ttfbMs <= 0) {
      throw new Error(`Missing or invalid required benchmark timings at ${url}`);
    }
    return { ...timings, ...await readResponses() };
  } finally {
    await context.close();
  }
}

function printSummary(targets) {
  const rows = METRICS.map(metric => {
    const row = { metric };
    for (const [target, { runs }] of Object.entries(targets)) {
      const { median, min, max } = summarize(runs.map(run => run[metric]));
      row[target] = [median, min, max].map(value => value === null ? 'n/a' : Number(value.toFixed(2))).join(' / ');
    }
    return row;
  });
  rows.push({
    metric: 'htmlContainsTitle',
    CSR: String(targets.CSR.htmlContainsTitle),
    SSR: String(targets.SSR.htmlContainsTitle),
  });
  console.log('Per target: median / min / max');
  console.table(rows);
}

async function benchmark(options) {
  const { origin, movie, runs, cpuThrottle, network, out } = options;
  const api = `${origin}/api/v1/movies/${movie}`;
  const { data } = await fetchDocument(api, response => response.json()) ?? {};
  const title = data?.title;
  if (typeof title !== 'string' || !title.trim()) throw new Error(`Movie title missing from ${api}`);

  const targets = {
    CSR: { url: `${origin}/movies/${movie}`, runs: [] },
    SSR: { url: `${origin}/share/movies/${movie}`, runs: [] },
  };
  for (const target of Object.values(targets)) {
    const html = await fetchDocument(target.url, response => response.text());
    target.htmlContainsTitle = html.includes(title) || html.includes(escapeHtml(title));
  }

  // The standalone CLI must enforce the same representation gate as CI.
  if (targets.CSR.htmlContainsTitle || !targets.SSR.htmlContainsTitle) {
    throw new Error('Unexpected original HTML: require CSR without title and SSR with title');
  }

  const modulePath = process.env.PLAYWRIGHT_CORE_PATH || process.env.PLAYWRIGHT_CORE;
  const { chromium } = await import(modulePath ? pathToFileURL(resolve(modulePath)).href : 'playwright-core')
    .catch(error => {
      throw new Error('Could not load Playwright Core. Set PLAYWRIGHT_CORE_PATH to its entry point or make playwright-core available to Node.', { cause: error });
    });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
    args: ['--no-sandbox'],
  }).catch(error => {
    throw new Error(`Could not launch Chromium. Set CHROME_PATH to a working Chrome executable or use Playwright-managed Chromium. ${error.message}`, { cause: error });
  });
  const environment = {
    nodeVersion: process.version,
    chromeVersion: browser.version(),
    runCount: runs,
    cpuThrottle,
    network,
    timestamp: new Date().toISOString(),
  };
  try {
    for (let i = 0; i < runs; i += 1) {
      for (const target of Object.values(targets)) {
        target.runs.push(await measure(browser, target.url, title, options));
      }
    }
  } finally {
    await browser.close();
  }
  if (out) await writeFile(out, JSON.stringify({ environment, movie, title, targets }, null, 2) + '\n', { flag: 'wx' });
  printSummary(targets);
}

async function main(args) {
  if (args.length === 1 && args[0] === '--self-test') {
    const values = [10, null, 2, 6, 4];
    assert.deepEqual(summarize(values), { median: 5, min: 2, max: 10 });
    assert.deepEqual(values, [10, null, 2, 6, 4]);
    assert.deepEqual(summarize([4, 0, 1]), { median: 1, min: 0, max: 4 });
    assert.deepEqual(summarize([null]), { median: null, min: null, max: null });
    console.log('Self-test passed');
    return;
  }
  await benchmark(parseArgs(args));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
