// B-12 (#168) isolated real-API synthetic transaction & report reconciliation runner.
// Drives real Core + Payment Simulator HTTP endpoints in an isolated local demo stack.
// Zero direct SQL writes across Payment/Notification ownership; zero secrets/tokens logged.

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { DEMO_ACCOUNTS_SPEC } from './b12-provision-demo-accounts.mjs';

const require = createRequire(import.meta.url);
const {
  B12_CINEMAS,
  deterministicUuid,
  safeCliError,
  formatSafeCliError,
} = require('../db/b12-dataset.cjs');

const ALLOWED_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', 'backend', 'payment-service', 'mailpit']);
const CINEMA_BY_CODE = Object.fromEntries(B12_CINEMAS.map((c) => [c.code, c.id]));
const MANAGER_SG_CINEMAS = new Set([CINEMA_BY_CODE.SG, CINEMA_BY_CODE.TD]);
const MANAGER_HN_CINEMAS = new Set([CINEMA_BY_CODE.HN]);
const MANUAL_TICKET_CODE_RE = new RegExp(`\\b${['ctm', 'v1'].join('_')}_[0-9a-f]{32}\\b`);

export function buildRunTagGuestIdentity(runTag, itemKey) {
  const tagMarker = createHash('sha256')
    .update(String(runTag || 'b12-demo-v1'), 'utf8')
    .digest('hex')
    .slice(0, 8);
  const queryToken = `B12-${tagMarker}-${itemKey}`;
  return {
    tagMarker,
    queryToken,
    email: `guest-b12-${tagMarker}-${itemKey}@cinenova-demo.example.invalid`,
    fullName: `Khách Demo ${queryToken}`,
  };
}

function defaultStateFilePath(coreBaseUrl, runTag) {
  if (process.env.B12_DEMO_TX_STATE_FILE) {
    return process.env.B12_DEMO_TX_STATE_FILE;
  }
  const key = createHash('sha256').update(`${coreBaseUrl}|${runTag}`, 'utf8').digest('hex').slice(0, 12);
  return join(tmpdir(), `b12-tx-checkpoint-${key}.json`);
}

export function computeBookingPayloadDigest({
  showtimeId,
  seatIds = [],
  combos = [],
  actor,
  guestFullName = null,
} = {}) {
  const canonical = {
    showtimeId: String(showtimeId || ''),
    seatIds: [...seatIds].map(String).sort(),
    combos: [...combos]
      .map((c) => ({ productId: String(c.productId || ''), quantity: Number(c.quantity || 0) }))
      .sort((a, b) => a.productId.localeCompare(b.productId)),
    actor: String(actor || ''),
    guestFullName: guestFullName ? String(guestFullName) : null,
  };
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

export function loadTxCheckpoint(statePath, runTag) {
  if (!statePath || !existsSync(statePath)) return { runTag, items: {} };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    throw safeCliError(
      `Corrupted transaction checkpoint at ${statePath}; restore or repair the checkpoint before retrying runTag ${runTag}`,
    );
  }
  if (!parsed || parsed.runTag !== runTag || !parsed.items || typeof parsed.items !== 'object' || Array.isArray(parsed.items)) {
    throw safeCliError(
      `Invalid or mismatched transaction checkpoint runTag at ${statePath} (expected ${runTag}); restore checkpoint before retrying`,
    );
  }
  return parsed;
}

export function saveTxCheckpoint(statePath, state) {
  if (!statePath) return;
  mkdirSync(dirname(statePath), { recursive: true });
  const tmpPath = `${statePath}.tmp-${process.pid}-${randomUUID()}`;
  try {
    writeFileSync(tmpPath, JSON.stringify(state, null, 2), { encoding: 'utf8', flush: true });
    renameSync(tmpPath, statePath);
  } catch (err) {
    try { rmSync(tmpPath, { force: true }); } catch { /* ignore cleanup error */ }
    throw err;
  }
}

export function extractManualTicketCodeFromText(text) {
  if (typeof text !== 'string') return null;
  const match = text.match(MANUAL_TICKET_CODE_RE);
  return match ? match[0] : null;
}

function parseLocalBaseUrl(raw, fallback, label) {
  let parsed;
  try {
    parsed = new URL(raw || fallback);
  } catch {
    throw safeCliError(`Invalid ${label} URL`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !ALLOWED_LOCAL_HOSTS.has(parsed.hostname)) {
    throw safeCliError(`${label} must target an isolated local/Compose host`);
  }
  return parsed.origin;
}

export function validateTransactionRunnerEnv(env = process.env) {
  if (env.NODE_ENV === 'production' || env.B12_DEMO_TRANSACTIONS_ENABLE !== '1') {
    throw safeCliError('Explicit non-production opt-in (B12_DEMO_TRANSACTIONS_ENABLE=1) required');
  }
  const coreBaseUrl = parseLocalBaseUrl(env.CORE_BASE_URL, 'http://127.0.0.1:3000', 'CORE_BASE_URL');
  const paymentBaseUrl = parseLocalBaseUrl(env.PAYMENT_BASE_URL, 'http://127.0.0.1:3001', 'PAYMENT_BASE_URL');
  const mailpitBaseUrl = env.MAILPIT_BASE_URL
    ? parseLocalBaseUrl(env.MAILPIT_BASE_URL, 'http://127.0.0.1:8025', 'MAILPIT_BASE_URL')
    : null;
  const frontendOrigin = env.FRONTEND_ORIGIN || 'http://localhost:5173';

  const passwords = new Map();
  for (const spec of DEMO_ACCOUNTS_SPEC) {
    const val = env[spec.envVar];
    if (typeof val !== 'string' || val.length < 10) {
      throw safeCliError(`Missing out-of-Git demo password env var ${spec.envVar}`);
    }
    passwords.set(spec.key, val);
  }

  return { coreBaseUrl, paymentBaseUrl, mailpitBaseUrl, frontendOrigin, passwords };
}

function seatSortKey(seat) {
  const row = String(seat.rowLabel || '');
  const num = String(seat.seatNumber ?? '').padStart(4, '0');
  return `${row}:${num}:${seat.seatId}`;
}

function seatLabel(seat) {
  return `${seat.rowLabel ?? ''}${seat.seatNumber ?? ''}`;
}

function isPricedSeat(seat) {
  return Boolean(
    seat
    && typeof seat.amountVnd === 'number'
    && Number.isInteger(seat.amountVnd)
    && seat.amountVnd >= 0,
  );
}

export function selectDemoSeatsForShowtime(
  seats = [],
  preferredType = 'standard',
  { slotIndex = 0, requireAvailable = true } = {},
) {
  const ordered = [...seats].sort((a, b) => seatSortKey(a).localeCompare(seatSortKey(b)));
  const byId = new Map(ordered.map((s) => [s.seatId, s]));
  const eligible = (s) => isPricedSeat(s) && (!requireAvailable || s.status === 'available');

  if (preferredType === 'couple') {
    const pairs = [];
    const seen = new Set();
    for (const s of ordered) {
      if (seen.has(s.seatId) || s.seatType !== 'couple' || !eligible(s) || !s.couplePairId) continue;
      const partner = byId.get(s.couplePairId);
      if (partner && partner.seatType === 'couple' && partner.couplePairId === s.seatId && eligible(partner)) {
        seen.add(s.seatId);
        seen.add(partner.seatId);
        pairs.push([s.seatId, partner.seatId]);
      }
    }
    if (pairs[slotIndex]) return pairs[slotIndex];
    if (pairs[0]) return pairs[0];
  }

  const singles = ordered.filter((s) => s.seatType === preferredType && eligible(s) && !s.couplePairId);
  if (singles[slotIndex]) return [singles[slotIndex].seatId];
  if (singles[0]) return [singles[0].seatId];

  const fallbacks = ordered.filter((s) => s.seatType !== 'couple' && eligible(s));
  if (fallbacks[slotIndex]) return [fallbacks[slotIndex].seatId];
  return fallbacks[0] ? [fallbacks[0].seatId] : [];
}

export function reconcileReportSnapshots({
  label,
  beforeRevenue,
  afterRevenue,
  beforeOccupancy,
  afterOccupancy,
  expectedDelta,
  minExpectedTotals = null,
  allowedCinemaIds = null,
}) {
  const beforeRev = beforeRevenue?.summary || {};
  const afterRev = afterRevenue?.summary || {};
  const beforeOcc = beforeOccupancy?.summary || {};
  const afterOcc = afterOccupancy?.summary || {};

  assert.equal(
    Number(afterRev.totalRevenueVnd || 0),
    Number(beforeRev.totalRevenueVnd || 0) + expectedDelta.revenueVnd,
    `${label} revenue delta mismatch`,
  );
  assert.equal(
    Number(afterRev.ticketsSold || 0),
    Number(beforeRev.ticketsSold || 0) + expectedDelta.ticketsSold,
    `${label} ticketsSold delta mismatch`,
  );
  assert.equal(
    Number(afterRev.confirmedBookings || 0),
    Number(beforeRev.confirmedBookings || 0) + expectedDelta.confirmedBookings,
    `${label} confirmedBookings delta mismatch`,
  );

  const totalSeats = Number(afterOcc.totalSeats || 0);
  const bookedSeats = Number(afterOcc.bookedSeats || 0);
  assert.ok(totalSeats > 0, `${label} occupancy totalSeats must be positive`);
  assert.equal(
    bookedSeats,
    Number(beforeOcc.bookedSeats || 0) + expectedDelta.ticketsSold,
    `${label} occupancy bookedSeats delta mismatch`,
  );
  const expectedRate = Number(((bookedSeats / totalSeats) * 100).toFixed(2));
  assert.equal(
    Number(afterOcc.occupancyRatePercent),
    expectedRate,
    `${label} occupancyRatePercent mismatch`,
  );

  if (minExpectedTotals) {
    assert.ok(
      Number(afterRev.totalRevenueVnd || 0) >= minExpectedTotals.revenueVnd,
      `${label} total revenue below confirmed plan total`,
    );
    assert.ok(
      Number(afterRev.ticketsSold || 0) >= minExpectedTotals.ticketsSold,
      `${label} total ticketsSold below confirmed plan total`,
    );
    assert.ok(
      Number(afterRev.confirmedBookings || 0) >= minExpectedTotals.confirmedBookings,
      `${label} confirmedBookings below confirmed plan total`,
    );
  }

  if (allowedCinemaIds) {
    for (const row of afterRevenue?.byCinema || []) {
      assert.ok(allowedCinemaIds.has(row.cinemaId), `${label} revenue leaked cinema ${row.cinemaId}`);
    }
    for (const row of afterOccupancy?.byCinema || []) {
      assert.ok(allowedCinemaIds.has(row.cinemaId), `${label} occupancy leaked cinema ${row.cinemaId}`);
    }
  }

  return {
    totalRevenueVnd: Number(afterRev.totalRevenueVnd || 0),
    ticketsSold: Number(afterRev.ticketsSold || 0),
    confirmedBookings: Number(afterRev.confirmedBookings || 0),
    totalSeats,
    bookedSeats,
    occupancyRatePercent: Number(afterOcc.occupancyRatePercent || 0),
  };
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
    ...options,
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: res.status, ok: res.ok, body, headers: res.headers };
}

async function apiJsonWithRateLimitRetry(url, options = {}, maxRetries = 1) {
  let res = await apiJson(url, options);
  for (let attempt = 0; attempt < maxRetries && res.status === 429; attempt += 1) {
    const retryAfterSec = Number(res.headers?.get?.('retry-after') || 5);
    const waitMs = Math.min(Math.max(Number.isFinite(retryAfterSec) ? retryAfterSec : 5, 1), 65) * 1000;
    await sleep(waitMs);
    res = await apiJson(url, options);
  }
  return res;
}

async function loginRole(coreBaseUrl, frontendOrigin, key, password) {
  const spec = DEMO_ACCOUNTS_SPEC.find((a) => a.key === key);
  const res = await apiJson(`${coreBaseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: frontendOrigin },
    body: JSON.stringify({ email: spec.email, password }),
  });
  assert.equal(res.status, 200, `Login failed for demo role ${key}`);
  assert.ok(res.body?.data?.accessToken, `Missing access token for demo role ${key}`);
  return res.body.data.accessToken;
}

async function fetchTicketCodeFromMailpit(mailpitBaseUrl, referenceCode) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const listRes = await apiJson(`${mailpitBaseUrl}/api/v1/messages`);
    if (listRes.ok && Array.isArray(listRes.body?.messages)) {
      const candidate = listRes.body.messages.find(
        (m) => String(m.Subject || '').includes(referenceCode) || String(m.Snippet || '').includes(referenceCode),
      );
      if (candidate?.ID) {
        const detail = await apiJson(`${mailpitBaseUrl}/api/v1/message/${encodeURIComponent(candidate.ID)}`);
        if (detail.ok) {
          const code = extractManualTicketCodeFromText(detail.body?.Text || detail.body?.HTML || '');
          if (code) return code;
        }
      }
    }
    await sleep(250);
  }
  return null;
}

async function fetchReportPair(coreBaseUrl, token) {
  const [revenueRes, occupancyRes] = await Promise.all([
    apiJson(`${coreBaseUrl}/api/v1/reports/revenue`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
    apiJson(`${coreBaseUrl}/api/v1/reports/occupancy`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
  ]);
  assert.equal(revenueRes.status, 200, 'Failed to read revenue report');
  assert.equal(occupancyRes.status, 200, 'Failed to read occupancy report');
  return { revenue: revenueRes.body?.data, occupancy: occupancyRes.body?.data };
}

export async function listAllOnSaleShowtimes(coreBaseUrl) {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const res = await apiJson(`${coreBaseUrl}/api/v1/showtimes?status=on_sale&page=${page}&limit=100`);
    assert.equal(res.status, 200, 'Failed to list on_sale showtimes');
    const batch = res.body?.data || [];
    rows.push(...batch);
    const totalPages = Number(res.body?.pagination?.totalPages);
    if (!res.body?.pagination || !Number.isFinite(totalPages) || page >= totalPages || batch.length === 0) {
      break;
    }
  }
  return rows;
}

async function listAllAdminBookings(coreBaseUrl, adminToken, { cinemaId = null, query = null } = {}) {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const qs = new URLSearchParams({
      limit: '100',
      page: String(page),
      sortBy: 'createdAt',
      sortOrder: 'desc',
      ...(cinemaId ? { cinemaId } : {}),
      ...(query ? { query } : {}),
    });
    const res = await apiJson(`${coreBaseUrl}/api/v1/admin/bookings?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200, 'Failed to list admin bookings');
    const batch = res.body?.data || [];
    rows.push(...batch);
    const totalPages = Number(res.body?.pagination?.totalPages || 1);
    if (!res.body?.pagination || page >= totalPages || batch.length === 0) break;
  }
  return rows;
}

async function verifyCheckedInPersisted({
  coreBaseUrl,
  staffToken,
  customerToken,
  item,
  existing,
  targetLabels,
}) {
  let expectedUsedCount = 1;
  if (item.actor === 'customer' && customerToken && existing?.referenceCode) {
    const detail = await apiJson(
      `${coreBaseUrl}/api/v1/bookings/${encodeURIComponent(existing.referenceCode)}`,
      { headers: { Authorization: `Bearer ${customerToken}` } },
    );
    assert.equal(detail.status, 200, `Failed to verify customer booking ${existing.referenceCode} ticket status`);
    const b = detail.body?.data;
    assert.equal(b?.bookingId, existing.bookingId, `Checked-in ticket verification bookingId mismatch for ${item.key}`);
    const usedCount = Number(b?.tickets?.byStatus?.used ?? 0);
    assert.ok(usedCount >= 1, `Expected persisted used ticket count >= 1 for ${item.key}`);
    expectedUsedCount = usedCount;
  }

  const labelSet = new Set(targetLabels);
  let matchedSeatsUsed = 0;
  for (let page = 1; ; page += 1) {
    const res = await apiJson(`${coreBaseUrl}/api/v1/showtimes/${item.showtime.id}/attendees?page=${page}&limit=100`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(res.status, 200, `Failed to verify attendees check-in status for ${item.key}`);
    const rows = res.body?.data || [];
    for (const row of rows) {
      const lbl = row.seatLabel || `${row.rowLabel ?? ''}${row.seatNumber ?? ''}`;
      if (labelSet.has(lbl) && row.status === 'used') {
        matchedSeatsUsed += 1;
      }
    }
    const totalPages = Number(res.body?.pagination?.totalPages || 1);
    if (!res.body?.pagination || page >= totalPages || rows.length === 0) break;
  }
  assert.ok(
    matchedSeatsUsed >= expectedUsedCount,
    `Expected >= ${expectedUsedCount} persisted 'used' attendee rows for ${item.key}, got ${matchedSeatsUsed}`,
  );
}

export async function findExistingBookingForRetry({
  coreBaseUrl,
  adminToken,
  customerToken,
  runTag,
  item,
  targetLabels,
  expectedComboName = null,
  checkpointEntry = null,
  expectedIdempotencyKey = null,
  expectedPayloadDigest = null,
}) {
  const expectedKey = [...targetLabels].sort().join(',');

  if (item.actor === 'guest') {
    if (checkpointEntry?.bookingId && checkpointEntry?.referenceCode) {
      if (
        checkpointEntry.runTag && checkpointEntry.runTag !== runTag
        || (expectedIdempotencyKey && checkpointEntry.idempotencyKey !== expectedIdempotencyKey)
        || (expectedPayloadDigest && checkpointEntry.payloadDigest && checkpointEntry.payloadDigest !== expectedPayloadDigest)
      ) {
        throw safeCliError(`Checkpoint mismatch for guest booking ${item.key} (runTag ${runTag}); refusing unsafe retry`);
      }
      const rows = await listAllAdminBookings(coreBaseUrl, adminToken, {
        cinemaId: item.showtime.cinemaId,
        query: checkpointEntry.referenceCode,
      });
      const exact = rows.find((b) => (
        b.bookingId === checkpointEntry.bookingId
        && b.referenceCode === checkpointEntry.referenceCode
        && b.showtime?.showtimeId === item.showtime.id
      ));
      if (exact) return exact;
    }

    const guest = buildRunTagGuestIdentity(runTag, item.key);
    const bookings = await listAllAdminBookings(coreBaseUrl, adminToken, {
      cinemaId: item.showtime.cinemaId,
      query: guest.queryToken,
    });
    return bookings.find((b) => {
      if (b.showtime?.showtimeId !== item.showtime.id) return false;
      if (b.customer?.type !== 'guest' || b.customer?.displayName !== guest.fullName) return false;
      const labels = (b.seats || []).map((s) => s.label).sort().join(',');
      if (labels !== expectedKey) return false;
      if (expectedComboName) {
        return (b.items || []).some((it) => it.name === expectedComboName);
      }
      return (b.items || []).length === 0;
    }) || null;
  }

  // Customer retry: FAIL CLOSED (B12-05). Never match by tuple on /bookings/me without a verified checkpoint
  // binding exact runTag, idempotencyKey, payloadDigest, bookingId, and referenceCode.
  if (
    !checkpointEntry
    || checkpointEntry.runTag !== runTag
    || checkpointEntry.idempotencyKey !== expectedIdempotencyKey
    || (expectedPayloadDigest && checkpointEntry.payloadDigest !== expectedPayloadDigest)
    || !checkpointEntry.bookingId
    || !checkpointEntry.referenceCode
  ) {
    throw safeCliError(
      `Cannot safely identify customer booking ${item.key} for runTag ${runTag} without a verified checkpoint (bookingId/referenceCode/idempotencyKey/payloadDigest); restore checkpoint before retrying`,
    );
  }

  const detail = await apiJson(
    `${coreBaseUrl}/api/v1/bookings/${encodeURIComponent(checkpointEntry.referenceCode)}`,
    { headers: { Authorization: `Bearer ${customerToken}` } },
  );
  if (detail.status !== 200) {
    throw safeCliError(
      `Checkpoint booking ${checkpointEntry.referenceCode} (${item.key}, runTag ${runTag}) could not be loaded (HTTP ${detail.status})`,
    );
  }
  const b = detail.body?.data;
  const labels = (b?.seats || []).map((s) => s.label).sort().join(',');
  const comboOk = expectedComboName
    ? (b?.items || []).some((it) => it.name === expectedComboName)
    : (b?.items || []).length === 0;
  if (
    !b
    || b.bookingId !== checkpointEntry.bookingId
    || b.referenceCode !== checkpointEntry.referenceCode
    || b.showtime?.showtimeId !== item.showtime.id
    || labels !== expectedKey
    || !comboOk
  ) {
    throw safeCliError(
      `Checkpoint booking ${checkpointEntry.referenceCode} failed verification against ${item.key} (${runTag}); aborting fail-closed`,
    );
  }
  return b;
}

async function assertSeatsAvailable(coreBaseUrl, showtimeId, seatIds, contextLabel) {
  const seatsRes = await apiJson(`${coreBaseUrl}/api/v1/showtimes/${showtimeId}/seats`);
  assert.equal(seatsRes.status, 200, `Failed to verify released seats for ${contextLabel}`);
  const byId = new Map((seatsRes.body?.data || []).map((s) => [s.seatId, s]));
  for (const seatId of seatIds) {
    const seat = byId.get(seatId);
    assert.ok(seat, `Seat ${seatId} missing from showtime seat map (${contextLabel})`);
    assert.equal(seat.status, 'available', `Expected seat ${seatId} released back to available (${contextLabel})`);
  }
}

function addMetrics(bucket, cinemaId, revenueVnd, ticketsSold, confirmedBookings) {
  bucket.admin.revenueVnd += revenueVnd;
  bucket.admin.ticketsSold += ticketsSold;
  bucket.admin.confirmedBookings += confirmedBookings;
  if (MANAGER_SG_CINEMAS.has(cinemaId)) {
    bucket.sg.revenueVnd += revenueVnd;
    bucket.sg.ticketsSold += ticketsSold;
    bucket.sg.confirmedBookings += confirmedBookings;
  }
  if (MANAGER_HN_CINEMAS.has(cinemaId)) {
    bucket.hn.revenueVnd += revenueVnd;
    bucket.hn.ticketsSold += ticketsSold;
    bucket.hn.confirmedBookings += confirmedBookings;
  }
}

function createScopedMetrics() {
  return {
    admin: { revenueVnd: 0, ticketsSold: 0, confirmedBookings: 0 },
    sg: { revenueVnd: 0, ticketsSold: 0, confirmedBookings: 0 },
    hn: { revenueVnd: 0, ticketsSold: 0, confirmedBookings: 0 },
  };
}

export async function runDemoTransactions(config) {
  const {
    coreBaseUrl,
    paymentBaseUrl,
    mailpitBaseUrl = null,
    frontendOrigin,
    passwords,
    onProgress = null,
  } = config;
  const runTag = config.runTag || process.env.B12_DEMO_TX_RUN_TAG || 'b12-demo-v1';
  const statePath = config.stateFilePath === false ? null : (config.stateFilePath || defaultStateFilePath(coreBaseUrl, runTag));
  const checkpoint = loadTxCheckpoint(statePath, runTag);

  const tokens = {
    admin: await loginRole(coreBaseUrl, frontendOrigin, 'admin', passwords.get('admin')),
    manager_sg: await loginRole(coreBaseUrl, frontendOrigin, 'manager_sg', passwords.get('manager_sg')),
    manager_hn: await loginRole(coreBaseUrl, frontendOrigin, 'manager_hn', passwords.get('manager_hn')),
    staff_sg: await loginRole(coreBaseUrl, frontendOrigin, 'staff_sg', passwords.get('staff_sg')),
    staff_hn: await loginRole(coreBaseUrl, frontendOrigin, 'staff_hn', passwords.get('staff_hn')),
    customer: await loginRole(coreBaseUrl, frontendOrigin, 'customer', passwords.get('customer')),
  };

  const allOnSaleShowtimes = await listAllOnSaleShowtimes(coreBaseUrl);
  const nowMs = Date.now();
  const futureShowtimes = allOnSaleShowtimes
    .filter((s) => Date.parse(s.startsAt) > nowMs)
    .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)) || String(a.id).localeCompare(String(b.id)));

  const productsRes = await apiJson(`${coreBaseUrl}/api/v1/products`);
  assert.equal(productsRes.status, 200, 'Failed to list active products');
  const activeProducts = productsRes.body?.data || [];
  assert.ok(activeProducts.length >= 2, 'Expected active combos for demo checkout');

  const sgShowtimes = futureShowtimes.filter((s) => s.cinemaId === CINEMA_BY_CODE.SG);
  const hnShowtimes = futureShowtimes.filter((s) => s.cinemaId === CINEMA_BY_CODE.HN);
  const dnShowtimes = futureShowtimes.filter((s) => s.cinemaId === CINEMA_BY_CODE.DN);
  assert.ok(sgShowtimes.length >= 4 && hnShowtimes.length >= 4 && dnShowtimes.length >= 2, 'Insufficient future B-12 showtimes across 3 cinemas');

  // Snapshot pre-run Admin + Manager SG + Manager HN reports for exact delta reconciliation
  const [beforeAdmin, beforeMgrSg, beforeMgrHn] = await Promise.all([
    fetchReportPair(coreBaseUrl, tokens.admin),
    fetchReportPair(coreBaseUrl, tokens.manager_sg),
    fetchReportPair(coreBaseUrl, tokens.manager_hn),
  ]);

  // 13 deterministic real-API scenarios across 3 cinemas (SG, HN, DN)
  // Includes confirmed (customer & guest, standard/vip/couple), checked-in, cancelled/refunded,
  // failed customer payment, and failed guest payment.
  const plan = [
    { key: 'tx01', showtime: sgShowtimes[0], actor: 'customer', seatType: 'standard', seatSlot: 0, comboIdx: 0, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx02', showtime: sgShowtimes[1], actor: 'customer', seatType: 'vip', seatSlot: 0, comboIdx: 1, outcome: 'succeeded', postAction: 'checkin_sg' },
    { key: 'tx03', showtime: sgShowtimes[2], actor: 'customer', seatType: 'couple', seatSlot: 0, comboIdx: 2, outcome: 'succeeded', postAction: 'checkin_sg' },
    { key: 'tx04', showtime: sgShowtimes[3], actor: 'guest', seatType: 'standard', seatSlot: 0, comboIdx: 3, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx05', showtime: hnShowtimes[0], actor: 'customer', seatType: 'vip', seatSlot: 0, comboIdx: 0, outcome: 'succeeded', postAction: 'checkin_hn' },
    { key: 'tx06', showtime: hnShowtimes[1], actor: 'customer', seatType: 'couple', seatSlot: 0, comboIdx: 1, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx07', showtime: hnShowtimes[2], actor: 'guest', seatType: 'vip', seatSlot: 0, comboIdx: 4, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx08', showtime: dnShowtimes[0], actor: 'customer', seatType: 'standard', seatSlot: 0, comboIdx: 0, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx09', showtime: dnShowtimes[1], actor: 'customer', seatType: 'couple', seatSlot: 0, comboIdx: 1, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx10', showtime: sgShowtimes[0], actor: 'customer', seatType: 'standard', seatSlot: 1, comboIdx: null, outcome: 'succeeded', postAction: 'cancel' },
    { key: 'tx11', showtime: hnShowtimes[0], actor: 'customer', seatType: 'standard', seatSlot: 1, comboIdx: null, outcome: 'succeeded', postAction: 'cancel' },
    { key: 'tx12', showtime: hnShowtimes[3], actor: 'customer', seatType: 'standard', seatSlot: 0, comboIdx: null, outcome: 'failed', postAction: 'verify_failed' },
    { key: 'tx13', showtime: hnShowtimes[3], actor: 'guest', seatType: 'standard', seatSlot: 1, comboIdx: null, outcome: 'failed', postAction: 'verify_failed' },
  ];

  const counts = {
    total: 0,
    confirmed: 0,
    checkedIn: 0,
    checkedInSkippedNoMailpit: 0,
    cancelled: 0,
    failedPayment: 0,
    failedGuestPayment: 0,
    reusedOnRetry: 0,
    cinemasCovered: new Set(),
    moviesCovered: new Set(),
  };

  const expectedDelta = createScopedMetrics();
  const planConfirmedTotals = createScopedMetrics();
  const rbacChecks = {
    managerSgBlockedFromHnRevenue: false,
    managerSgBlockedFromHnOccupancy: false,
    managerHnBlockedFromSgRevenue: false,
    customerBlockedFromAdminReports: false,
    staffCrossCinemaAttendeesBlocked: false,
    staffCrossCinemaCheckinBlocked: null,
  };

  for (const item of plan) {
    const seatsRes = await apiJson(`${coreBaseUrl}/api/v1/showtimes/${item.showtime.id}/seats`);
    assert.equal(seatsRes.status, 200, `Failed to read seat map for ${item.key}`);
    const showtimeSeats = seatsRes.body?.data || [];
    const seatsById = new Map(showtimeSeats.map((s) => [s.seatId, s]));
    const bookingIdempotencyKey = deterministicUuid('b12-tx-booking', `${runTag}:${item.key}`);
    const paymentIdempotencyKey = deterministicUuid('b12-tx-payment', `${runTag}:${item.key}`);
    const expectedCombo = item.comboIdx !== null ? activeProducts[item.comboIdx] : null;
    const rawCheckpointEntry = checkpoint.items[item.key] || null;
    if (
      rawCheckpointEntry
      && (rawCheckpointEntry.runTag !== runTag || rawCheckpointEntry.idempotencyKey !== bookingIdempotencyKey)
    ) {
      throw safeCliError(
        `Checkpoint entry mismatch for ${item.key} (expected ${runTag}:${bookingIdempotencyKey}); refusing unsafe retry`,
      );
    }
    const savedCheckpoint = rawCheckpointEntry;

    // Deterministic slot selection (or exact checkpointed seatIds bound to this runTag + idempotencyKey)
    let seatIds = savedCheckpoint?.seatIds?.length
      ? savedCheckpoint.seatIds
      : selectDemoSeatsForShowtime(showtimeSeats, item.seatType, {
        slotIndex: item.seatSlot,
        requireAvailable: false,
      });
    assert.ok(seatIds.length > 0, `No priced seats for ${item.key}`);

    const buildBookingRequest = (chosenSeatIds) => {
      const combosList = expectedCombo
        ? [{ productId: expectedCombo.productId || expectedCombo.id, quantity: 1 }]
        : [];
      const guest = item.actor === 'guest' ? buildRunTagGuestIdentity(runTag, item.key) : null;
      const payloadDigest = computeBookingPayloadDigest({
        showtimeId: item.showtime.id,
        seatIds: chosenSeatIds,
        combos: combosList,
        actor: item.actor,
        guestFullName: guest?.fullName || null,
      });
      const headers = {
        'Content-Type': 'application/json',
        'Idempotency-Key': bookingIdempotencyKey,
      };
      const payload = {
        showtimeId: item.showtime.id,
        seatIds: chosenSeatIds,
        combos: combosList,
      };
      if (item.actor === 'customer') {
        headers.Authorization = `Bearer ${tokens.customer}`;
      } else {
        payload.guestInfo = {
          fullName: guest.fullName,
          email: guest.email,
          phone: '0901234567',
        };
      }
      return { headers, payload, payloadDigest, combosList };
    };

    const recordPendingIntent = (chosenSeatIds, payloadDigest, combosList) => {
      const prior = checkpoint.items[item.key] || {};
      if (prior.payloadDigest && prior.payloadDigest !== payloadDigest) {
        throw safeCliError(
          `Checkpoint payloadDigest mismatch for ${item.key} (runTag ${runTag}); refusing to mutate bound idempotency slot`,
        );
      }
      checkpoint.items[item.key] = {
        ...prior,
        runTag,
        idempotencyKey: bookingIdempotencyKey,
        paymentIdempotencyKey,
        payloadDigest,
        showtimeId: item.showtime.id,
        seatIds: chosenSeatIds,
        combos: combosList,
        actor: item.actor,
      };
      saveTxCheckpoint(statePath, checkpoint);
    };

    let { headers: bookingHeaders, payload: bookingPayload, payloadDigest, combosList } = buildBookingRequest(seatIds);
    // Persist atomic intent BEFORE sending POST /bookings when creating a new fallback or primary booking
    if (!savedCheckpoint) {
      recordPendingIntent(seatIds, payloadDigest, combosList);
    } else if (savedCheckpoint.payloadDigest && savedCheckpoint.payloadDigest !== payloadDigest) {
      throw safeCliError(
        `Checkpoint payloadDigest mismatch for ${item.key} (runTag ${runTag}); restore consistent checkpoint before retrying`,
      );
    }

    let created = await apiJsonWithRateLimitRetry(`${coreBaseUrl}/api/v1/bookings`, {
      method: 'POST',
      headers: bookingHeaders,
      body: JSON.stringify(bookingPayload),
    });

    // If a different earlier runTag sold the deterministic slot, fall back to the next available seat(s)
    if (created.status === 409 && created.body?.error?.code === 'SEAT_ALREADY_HELD') {
      seatIds = selectDemoSeatsForShowtime(showtimeSeats, item.seatType, {
        slotIndex: 0,
        requireAvailable: true,
      });
      assert.ok(seatIds.length > 0, `No available fallback seats for ${item.key}`);
      ({ headers: bookingHeaders, payload: bookingPayload, payloadDigest, combosList } = buildBookingRequest(seatIds));
      checkpoint.items[item.key] = {
        runTag,
        idempotencyKey: bookingIdempotencyKey,
        paymentIdempotencyKey,
        payloadDigest,
        showtimeId: item.showtime.id,
        seatIds,
        combos: combosList,
        actor: item.actor,
      };
      saveTxCheckpoint(statePath, checkpoint);
      created = await apiJsonWithRateLimitRetry(`${coreBaseUrl}/api/v1/bookings`, {
        method: 'POST',
        headers: bookingHeaders,
        body: JSON.stringify(bookingPayload),
      });
    }

    // Exact fingerprint probe when an earlier interrupted run with this same runTag + idempotencyKey
    // fell back to non-default seat(s) (which may still be held OR already sold). Core's replayIdempotentHold
    // returns IDEMPOTENCY_CONFLICT for every wrong seat and 200/BOOKING_NOT_PENDING ONLY for the exact bound seat(s).
    if (created.status === 409 && created.body?.error?.code === 'IDEMPOTENCY_CONFLICT') {
      const probePool = showtimeSeats.filter((s) => s.status === 'held' || s.status === 'sold');
      for (let slot = 0; slot < probePool.length; slot += 1) {
        const candidateSeats = selectDemoSeatsForShowtime(probePool, item.seatType, {
          slotIndex: slot,
          requireAvailable: false,
        });
        if (!candidateSeats.length) break;
        const nextReq = buildBookingRequest(candidateSeats);
        const probeRes = await apiJsonWithRateLimitRetry(`${coreBaseUrl}/api/v1/bookings`, {
          method: 'POST',
          headers: nextReq.headers,
          body: JSON.stringify(nextReq.payload),
        });
        if (probeRes.status !== 409 || probeRes.body?.error?.code !== 'IDEMPOTENCY_CONFLICT') {
          seatIds = candidateSeats;
          ({ headers: bookingHeaders, payload: bookingPayload, payloadDigest, combosList } = nextReq);
          created = probeRes;
          break;
        }
      }
    }

    counts.total += 1;
    counts.cinemasCovered.add(item.showtime.cinemaId);
    counts.moviesCovered.add(item.showtime.movieId);

    // Retry safety: same B12_DEMO_TX_RUN_TAG already finalized this booking
    if (created.status === 409 && created.body?.error?.code === 'BOOKING_NOT_PENDING') {
      counts.reusedOnRetry += 1;
      const targetLabels = seatIds.map((id) => seatLabel(seatsById.get(id)));
      const existing = await findExistingBookingForRetry({
        coreBaseUrl,
        adminToken: tokens.admin,
        customerToken: tokens.customer,
        runTag,
        item,
        targetLabels,
        expectedComboName: expectedCombo?.name || null,
        checkpointEntry: checkpoint.items[item.key] || null,
        expectedIdempotencyKey: bookingIdempotencyKey,
        expectedPayloadDigest: payloadDigest,
      });
      assert.ok(existing, `Could not locate previously finalized booking bound to ${runTag}:${item.key} on retry`);

      const existingAmount = Number(existing.totalAmountVnd || 0);
      const existingSeats = Number(existing.seatCount || seatIds.length);

      if (item.outcome === 'failed') {
        assert.equal(existing.status, 'cancelled', `Retried failed booking ${item.key} must be cancelled`);
        assert.equal(Number(existing.tickets?.count ?? 0), 0, `Retried failed booking ${item.key} must have 0 tickets`);
        await assertSeatsAvailable(coreBaseUrl, item.showtime.id, seatIds, `${item.key} retry`);
        counts.failedPayment += 1;
        if (item.actor === 'guest') counts.failedGuestPayment += 1;
        continue;
      }

      if (item.postAction === 'cancel') {
        if (existing.status === 'confirmed') {
          const cancelRes = await apiJson(`${coreBaseUrl}/api/v1/bookings/${existing.bookingId}/cancel`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${tokens.customer}`,
            },
            body: JSON.stringify({}),
          });
          assert.equal(cancelRes.status, 200, `Cancel booking failed on retry for ${item.key} (HTTP ${cancelRes.status})`);
          addMetrics(expectedDelta, item.showtime.cinemaId, -existingAmount, -existingSeats, -1);
          checkpoint.items[item.key] = { ...checkpoint.items[item.key], postCompleted: true };
          saveTxCheckpoint(statePath, checkpoint);
        } else {
          assert.equal(existing.status, 'cancelled', `Retried cancel booking ${item.key} must be cancelled`);
        }
        counts.cancelled += 1;
        continue;
      }

      assert.equal(existing.status, 'confirmed', `Retried confirmed booking ${item.key} must remain confirmed`);
      counts.confirmed += 1;
      addMetrics(planConfirmedTotals, item.showtime.cinemaId, existingAmount, existingSeats, 1);

      if (item.postAction === 'checkin_sg' || item.postAction === 'checkin_hn') {
        const staffToken = item.postAction === 'checkin_sg' ? tokens.staff_sg : tokens.staff_hn;
        if (Number(existing.tickets?.byStatus?.used ?? 0) >= 1) {
          await verifyCheckedInPersisted({
            coreBaseUrl,
            staffToken,
            customerToken: tokens.customer,
            item,
            existing,
            targetLabels,
          });
          counts.checkedIn += 1;
        } else if (!mailpitBaseUrl) {
          counts.checkedInSkippedNoMailpit += 1;
        } else {
          const ticketCode = await fetchTicketCodeFromMailpit(mailpitBaseUrl, existing.referenceCode);
          assert.ok(ticketCode, `Issued ticket email missing in Mailpit on retry for ${item.key}`);
          const checkinRes = await apiJson(`${coreBaseUrl}/api/v1/tickets/check-in`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${staffToken}`,
            },
            body: JSON.stringify({ ticketCode }),
          });
          assert.ok(
            checkinRes.status === 200 || (checkinRes.status === 409 && checkinRes.body?.error?.code === 'TICKET_ALREADY_CHECKED_IN'),
            `Staff check-in failed on retry for ${item.key} (HTTP ${checkinRes.status})`,
          );
          if (checkinRes.status === 409) {
            await verifyCheckedInPersisted({
              coreBaseUrl,
              staffToken,
              customerToken: tokens.customer,
              item,
              existing,
              targetLabels,
            });
          }
          counts.checkedIn += 1;
        }
      }
      continue;
    }

    assert.ok([200, 201].includes(created.status), `Create booking failed for ${item.key} (HTTP ${created.status})`);
    const booking = created.body?.data;
    assert.ok(booking?.bookingId || booking?.id, `Missing bookingId for ${item.key}`);
    const bookingId = booking.bookingId || booking.id;
    const referenceCode = booking.referenceCode;
    const totalAmountVnd = Number(booking.totalAmountVnd || 0);
    const seatCount = Number(booking.seatCount || seatIds.length);

    checkpoint.items[item.key] = {
      runTag,
      idempotencyKey: bookingIdempotencyKey,
      paymentIdempotencyKey,
      payloadDigest,
      bookingId,
      referenceCode,
      showtimeId: item.showtime.id,
      seatIds,
      combos: combosList,
      totalAmountVnd,
      seatCount,
      actor: item.actor,
      paymentSubmitted: false,
      postCompleted: false,
    };
    saveTxCheckpoint(statePath, checkpoint);
    if (onProgress) await onProgress({ itemKey: item.key, stage: 'after_booking', seatIds, bookingId, referenceCode });

    const paymentHeaders = {
      'Content-Type': 'application/json',
      'Idempotency-Key': paymentIdempotencyKey,
    };
    if (item.actor === 'customer') {
      paymentHeaders.Authorization = `Bearer ${tokens.customer}`;
    } else {
      assert.ok(booking.guestCheckoutToken, `Missing guest guestCheckoutToken for ${item.key}`);
      paymentHeaders['X-Guest-Checkout-Token'] = booking.guestCheckoutToken;
    }

    const payRes = await apiJson(`${paymentBaseUrl}/api/v1/payments/process`, {
      method: 'POST',
      headers: paymentHeaders,
      body: JSON.stringify({
        bookingId,
        paymentMethod: 'simulator_card',
        simulateOutcome: item.outcome,
      }),
    });
    assert.ok([200, 201].includes(payRes.status), `Payment process failed for ${item.key} (HTTP ${payRes.status})`);

    checkpoint.items[item.key] = {
      ...checkpoint.items[item.key],
      paymentSubmitted: true,
      paymentStatus: payRes.body?.data?.status || null,
    };
    saveTxCheckpoint(statePath, checkpoint);
    if (onProgress) {
      await onProgress({
        itemKey: item.key,
        stage: 'after_payment',
        seatIds,
        bookingId,
        referenceCode,
        paymentStatus: payRes.body?.data?.status || null,
      });
    }

    if (item.outcome === 'failed') {
      assert.equal(payRes.body?.data?.status, 'failed', `Expected failed payment status for ${item.key}`);
      if (item.actor === 'customer') {
        const detail = await apiJson(`${coreBaseUrl}/api/v1/bookings/${encodeURIComponent(referenceCode)}`, {
          headers: { Authorization: `Bearer ${tokens.customer}` },
        });
        assert.equal(detail.status, 200);
        assert.equal(detail.body?.data?.status, 'cancelled', `Failed customer booking ${item.key} must be cancelled`);
        assert.equal(Number(detail.body?.data?.tickets?.count ?? 0), 0, 'Failed payment must issue zero tickets');
      } else {
        const adminLookup = await apiJson(
          `${coreBaseUrl}/api/v1/admin/bookings?query=${encodeURIComponent(referenceCode)}`,
          { headers: { Authorization: `Bearer ${tokens.admin}` } },
        );
        assert.equal(adminLookup.status, 200);
        const guestBooking = (adminLookup.body?.data || []).find((b) => b.referenceCode === referenceCode);
        assert.ok(guestBooking, `Failed guest booking ${item.key} missing from admin list`);
        assert.equal(guestBooking.status, 'cancelled', `Failed guest booking ${item.key} must be cancelled`);
        assert.equal(guestBooking.customer?.type, 'guest');
        assert.equal(Number(guestBooking.tickets?.count ?? 0), 0, 'Failed guest payment must issue zero tickets');
        counts.failedGuestPayment += 1;
      }
      await assertSeatsAvailable(coreBaseUrl, item.showtime.id, seatIds, item.key);
      checkpoint.items[item.key] = { ...checkpoint.items[item.key], postCompleted: true };
      saveTxCheckpoint(statePath, checkpoint);
      counts.failedPayment += 1;
      continue;
    }

    if (item.postAction === 'cancel') {
      const cancelRes = await apiJson(`${coreBaseUrl}/api/v1/bookings/${bookingId}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokens.customer}`,
        },
        body: JSON.stringify({}),
      });
      assert.equal(cancelRes.status, 200, `Cancel booking failed for ${item.key} (HTTP ${cancelRes.status})`);
      checkpoint.items[item.key] = { ...checkpoint.items[item.key], postCompleted: true };
      saveTxCheckpoint(statePath, checkpoint);
      counts.cancelled += 1;
      continue;
    }

    counts.confirmed += 1;
    addMetrics(expectedDelta, item.showtime.cinemaId, totalAmountVnd, seatCount, 1);
    addMetrics(planConfirmedTotals, item.showtime.cinemaId, totalAmountVnd, seatCount, 1);

    if (item.postAction === 'checkin_sg' || item.postAction === 'checkin_hn') {
      if (!mailpitBaseUrl) {
        counts.checkedInSkippedNoMailpit += 1;
        continue;
      }
      const ticketCode = await fetchTicketCodeFromMailpit(mailpitBaseUrl, referenceCode);
      assert.ok(ticketCode, `Issued ticket email missing in Mailpit for ${item.key}`);

      // Negative RBAC check: unauthorized cinema staff must be blocked before authorized staff checks in
      const wrongStaffToken = item.postAction === 'checkin_sg' ? tokens.staff_hn : tokens.staff_sg;
      const forbiddenCheckin = await apiJson(`${coreBaseUrl}/api/v1/tickets/check-in`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${wrongStaffToken}`,
        },
        body: JSON.stringify({ ticketCode }),
      });
      assert.equal(forbiddenCheckin.status, 403, `Cross-cinema staff check-in must be rejected for ${item.key}`);
      assert.equal(forbiddenCheckin.body?.error?.code, 'FORBIDDEN_CINEMA_SCOPE');
      rbacChecks.staffCrossCinemaCheckinBlocked = true;

      const staffToken = item.postAction === 'checkin_sg' ? tokens.staff_sg : tokens.staff_hn;
      const checkinRes = await apiJson(`${coreBaseUrl}/api/v1/tickets/check-in`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`,
        },
        body: JSON.stringify({ ticketCode }),
      });
      assert.ok(
        checkinRes.status === 200 || (checkinRes.status === 409 && checkinRes.body?.error?.code === 'TICKET_ALREADY_CHECKED_IN'),
        `Staff check-in failed for ${item.key} (HTTP ${checkinRes.status})`,
      );
      if (checkinRes.status === 409) {
        await verifyCheckedInPersisted({
          coreBaseUrl,
          staffToken,
          customerToken: tokens.customer,
          item,
          existing: { bookingId, referenceCode },
          targetLabels: seatIds.map((id) => seatLabel(seatsById.get(id))),
        });
      }
      checkpoint.items[item.key] = { ...checkpoint.items[item.key], postCompleted: true };
      saveTxCheckpoint(statePath, checkpoint);
      counts.checkedIn += 1;
    }
  }

  // Negative cross-cinema & role RBAC assertions (always run even without Mailpit)
  const [
    mgrSgHnRev,
    mgrSgHnOcc,
    mgrHnSgRev,
    customerRev,
    customerOcc,
    staffHnSgAttendees,
    staffSgHnAttendees,
  ] = await Promise.all([
    apiJson(`${coreBaseUrl}/api/v1/reports/revenue?cinemaId=${CINEMA_BY_CODE.HN}`, {
      headers: { Authorization: `Bearer ${tokens.manager_sg}` },
    }),
    apiJson(`${coreBaseUrl}/api/v1/reports/occupancy?cinemaId=${CINEMA_BY_CODE.HN}`, {
      headers: { Authorization: `Bearer ${tokens.manager_sg}` },
    }),
    apiJson(`${coreBaseUrl}/api/v1/reports/revenue?cinemaId=${CINEMA_BY_CODE.SG}`, {
      headers: { Authorization: `Bearer ${tokens.manager_hn}` },
    }),
    apiJson(`${coreBaseUrl}/api/v1/reports/revenue`, {
      headers: { Authorization: `Bearer ${tokens.customer}` },
    }),
    apiJson(`${coreBaseUrl}/api/v1/reports/occupancy`, {
      headers: { Authorization: `Bearer ${tokens.customer}` },
    }),
    apiJson(`${coreBaseUrl}/api/v1/showtimes/${sgShowtimes[0].id}/attendees`, {
      headers: { Authorization: `Bearer ${tokens.staff_hn}` },
    }),
    apiJson(`${coreBaseUrl}/api/v1/showtimes/${hnShowtimes[0].id}/attendees`, {
      headers: { Authorization: `Bearer ${tokens.staff_sg}` },
    }),
  ]);

  assert.equal(mgrSgHnRev.status, 403, 'Manager SG must not access HN revenue report');
  assert.equal(mgrSgHnRev.body?.error?.code, 'FORBIDDEN_CINEMA_SCOPE');
  rbacChecks.managerSgBlockedFromHnRevenue = true;

  assert.equal(mgrSgHnOcc.status, 403, 'Manager SG must not access HN occupancy report');
  assert.equal(mgrSgHnOcc.body?.error?.code, 'FORBIDDEN_CINEMA_SCOPE');
  rbacChecks.managerSgBlockedFromHnOccupancy = true;

  assert.equal(mgrHnSgRev.status, 403, 'Manager HN must not access SG revenue report');
  assert.equal(mgrHnSgRev.body?.error?.code, 'FORBIDDEN_CINEMA_SCOPE');
  rbacChecks.managerHnBlockedFromSgRevenue = true;

  assert.equal(customerRev.status, 403, 'Customer must not access revenue report');
  assert.equal(customerOcc.status, 403, 'Customer must not access occupancy report');
  rbacChecks.customerBlockedFromAdminReports = true;

  assert.equal(staffHnSgAttendees.status, 403, 'Staff HN must not access SG showtime attendees');
  assert.equal(staffHnSgAttendees.body?.error?.code, 'FORBIDDEN_CINEMA_SCOPE');
  assert.equal(staffSgHnAttendees.status, 403, 'Staff SG must not access HN showtime attendees');
  assert.equal(staffSgHnAttendees.body?.error?.code, 'FORBIDDEN_CINEMA_SCOPE');
  rbacChecks.staffCrossCinemaAttendeesBlocked = true;

  // Exact post-run Admin + Manager SG + Manager HN revenue & occupancy reconciliation
  const [afterAdmin, afterMgrSg, afterMgrHn] = await Promise.all([
    fetchReportPair(coreBaseUrl, tokens.admin),
    fetchReportPair(coreBaseUrl, tokens.manager_sg),
    fetchReportPair(coreBaseUrl, tokens.manager_hn),
  ]);

  const adminReconciled = reconcileReportSnapshots({
    label: 'Admin',
    beforeRevenue: beforeAdmin.revenue,
    afterRevenue: afterAdmin.revenue,
    beforeOccupancy: beforeAdmin.occupancy,
    afterOccupancy: afterAdmin.occupancy,
    expectedDelta: expectedDelta.admin,
    minExpectedTotals: planConfirmedTotals.admin,
  });
  const mgrSgReconciled = reconcileReportSnapshots({
    label: 'Manager SG',
    beforeRevenue: beforeMgrSg.revenue,
    afterRevenue: afterMgrSg.revenue,
    beforeOccupancy: beforeMgrSg.occupancy,
    afterOccupancy: afterMgrSg.occupancy,
    expectedDelta: expectedDelta.sg,
    minExpectedTotals: planConfirmedTotals.sg,
    allowedCinemaIds: MANAGER_SG_CINEMAS,
  });
  const mgrHnReconciled = reconcileReportSnapshots({
    label: 'Manager HN',
    beforeRevenue: beforeMgrHn.revenue,
    afterRevenue: afterMgrHn.revenue,
    beforeOccupancy: beforeMgrHn.occupancy,
    afterOccupancy: afterMgrHn.occupancy,
    expectedDelta: expectedDelta.hn,
    minExpectedTotals: planConfirmedTotals.hn,
    allowedCinemaIds: MANAGER_HN_CINEMAS,
  });

  assert.ok(
    mgrSgReconciled.totalRevenueVnd > 0
    && mgrHnReconciled.totalRevenueVnd > 0
    && mgrSgReconciled.totalRevenueVnd + mgrHnReconciled.totalRevenueVnd < adminReconciled.totalRevenueVnd,
    'Manager SG + HN revenue must be strictly less than Admin total (which includes DN)',
  );

  return {
    status: 'ok',
    runTag,
    transactions: {
      total: counts.total,
      confirmed: counts.confirmed,
      checkedIn: counts.checkedIn,
      checkedInSkippedNoMailpit: counts.checkedInSkippedNoMailpit,
      cancelled: counts.cancelled,
      failedPayment: counts.failedPayment,
      failedGuestPayment: counts.failedGuestPayment,
      reusedOnRetry: counts.reusedOnRetry,
      cinemasCovered: counts.cinemasCovered.size,
      moviesCovered: counts.moviesCovered.size,
    },
    rbacChecks,
    reconciliation: {
      admin: adminReconciled,
      managerSg: mgrSgReconciled,
      managerHn: mgrHnReconciled,
      expectedDelta,
      scopedManagersIsolated: true,
    },
  };
}

async function main() {
  try {
    const config = validateTransactionRunnerEnv(process.env);
    const result = await runDemoTransactions(config);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    const msg = error?.code === 'ERR_ASSERTION' && typeof error?.message === 'string'
      ? error.message.split('\n')[0]
      : formatSafeCliError(error, 'Unexpected runner error');
    console.error(`B-12 demo transactions runner failed: ${msg}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
