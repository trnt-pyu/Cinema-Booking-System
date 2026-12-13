// B-12 (#168) isolated real-API synthetic transaction & report reconciliation runner.
// Drives real Core + Payment Simulator HTTP endpoints in an isolated local demo stack.
// Zero direct SQL writes across Payment/Notification ownership; zero secrets/tokens logged.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { DEMO_ACCOUNTS_SPEC } from './b12-provision-demo-accounts.mjs';

const require = createRequire(import.meta.url);
const { B12_CINEMAS, deterministicUuid } = require('../db/b12-dataset.cjs');

const ALLOWED_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', 'backend', 'payment-service', 'mailpit']);
const CINEMA_BY_CODE = Object.fromEntries(B12_CINEMAS.map((c) => [c.code, c.id]));
const MANUAL_TICKET_CODE_RE = new RegExp(`\\b${['ctm', 'v1'].join('_')}_[0-9a-f]{32}\\b`);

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
    throw new Error(`Invalid ${label} URL`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !ALLOWED_LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(`${label} must target an isolated local/Compose host`);
  }
  return parsed.origin;
}

export function validateTransactionRunnerEnv(env = process.env) {
  if (env.NODE_ENV === 'production' || env.B12_DEMO_TRANSACTIONS_ENABLE !== '1') {
    throw new Error('Explicit non-production opt-in (B12_DEMO_TRANSACTIONS_ENABLE=1) required');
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
      throw new Error(`Missing out-of-Git demo password env var ${spec.envVar}`);
    }
    passwords.set(spec.key, val);
  }

  return { coreBaseUrl, paymentBaseUrl, mailpitBaseUrl, frontendOrigin, passwords };
}

export function selectDemoSeatsForShowtime(seats = [], preferredType = 'standard') {
  const byId = new Map(seats.map((s) => [s.seatId, s]));
  const isAvailablePriced = (s) =>
    s && s.status === 'available' && typeof s.amountVnd === 'number' && Number.isInteger(s.amountVnd) && s.amountVnd >= 0;

  if (preferredType === 'couple') {
    for (const s of seats) {
      if (s.seatType !== 'couple' || !isAvailablePriced(s) || !s.couplePairId) continue;
      const partner = byId.get(s.couplePairId);
      if (partner && partner.seatType === 'couple' && partner.couplePairId === s.seatId && isAvailablePriced(partner)) {
        return [s.seatId, partner.seatId];
      }
    }
  }

  const single = seats.find((s) => s.seatType === preferredType && isAvailablePriced(s) && !s.couplePairId);
  if (single) return [single.seatId];

  const fallback = seats.find((s) => s.seatType !== 'couple' && isAvailablePriced(s));
  return fallback ? [fallback.seatId] : [];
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
  return { status: res.status, ok: res.ok, body };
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

export async function runDemoTransactions(config) {
  const { coreBaseUrl, paymentBaseUrl, mailpitBaseUrl = null, frontendOrigin, passwords } = config;
  const runTag = process.env.B12_DEMO_TX_RUN_TAG || 'b12-demo-v1';

  const tokens = {
    admin: await loginRole(coreBaseUrl, frontendOrigin, 'admin', passwords.get('admin')),
    manager_sg: await loginRole(coreBaseUrl, frontendOrigin, 'manager_sg', passwords.get('manager_sg')),
    manager_hn: await loginRole(coreBaseUrl, frontendOrigin, 'manager_hn', passwords.get('manager_hn')),
    staff_sg: await loginRole(coreBaseUrl, frontendOrigin, 'staff_sg', passwords.get('staff_sg')),
    staff_hn: await loginRole(coreBaseUrl, frontendOrigin, 'staff_hn', passwords.get('staff_hn')),
    customer: await loginRole(coreBaseUrl, frontendOrigin, 'customer', passwords.get('customer')),
  };

  const showtimesRes = await apiJson(`${coreBaseUrl}/api/v1/showtimes?status=on_sale`);
  assert.equal(showtimesRes.status, 200, 'Failed to list on_sale showtimes');
  const allShowtimes = showtimesRes.body?.data || [];

  const productsRes = await apiJson(`${coreBaseUrl}/api/v1/products`);
  assert.equal(productsRes.status, 200, 'Failed to list active products');
  const activeProducts = productsRes.body?.data || [];
  assert.ok(activeProducts.length >= 2, 'Expected active combos for demo checkout');

  const sgShowtimes = allShowtimes.filter((s) => s.cinemaId === CINEMA_BY_CODE.SG);
  const hnShowtimes = allShowtimes.filter((s) => s.cinemaId === CINEMA_BY_CODE.HN);
  const dnShowtimes = allShowtimes.filter((s) => s.cinemaId === CINEMA_BY_CODE.DN);
  assert.ok(sgShowtimes.length >= 4 && hnShowtimes.length >= 4 && dnShowtimes.length >= 2, 'Insufficient B-12 showtimes across 3 cinemas');

  // 12 deterministic real-API scenarios across 3 cinemas (SG, HN, DN)
  const plan = [
    { key: 'tx01', showtime: sgShowtimes[0], actor: 'customer', seatType: 'standard', comboIdx: 0, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx02', showtime: sgShowtimes[1], actor: 'customer', seatType: 'vip', comboIdx: 1, outcome: 'succeeded', postAction: 'checkin_sg' },
    { key: 'tx03', showtime: sgShowtimes[2], actor: 'customer', seatType: 'couple', comboIdx: 2, outcome: 'succeeded', postAction: 'checkin_sg' },
    { key: 'tx04', showtime: sgShowtimes[3], actor: 'guest', seatType: 'standard', comboIdx: 3, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx05', showtime: hnShowtimes[0], actor: 'customer', seatType: 'vip', comboIdx: 0, outcome: 'succeeded', postAction: 'checkin_hn' },
    { key: 'tx06', showtime: hnShowtimes[1], actor: 'customer', seatType: 'couple', comboIdx: 1, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx07', showtime: hnShowtimes[2], actor: 'guest', seatType: 'vip', comboIdx: 4, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx08', showtime: dnShowtimes[0], actor: 'customer', seatType: 'standard', comboIdx: 0, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx09', showtime: dnShowtimes[1], actor: 'customer', seatType: 'couple', comboIdx: 1, outcome: 'succeeded', postAction: 'none' },
    { key: 'tx10', showtime: sgShowtimes[0], actor: 'customer', seatType: 'standard', comboIdx: null, outcome: 'succeeded', postAction: 'cancel' },
    { key: 'tx11', showtime: hnShowtimes[0], actor: 'customer', seatType: 'standard', comboIdx: null, outcome: 'succeeded', postAction: 'cancel' },
    { key: 'tx12', showtime: hnShowtimes[3], actor: 'customer', seatType: 'standard', comboIdx: null, outcome: 'failed', postAction: 'verify_failed' },
  ];

  const counts = {
    total: 0,
    confirmed: 0,
    checkedIn: 0,
    checkedInSkippedNoMailpit: 0,
    cancelled: 0,
    failedPayment: 0,
    cinemasCovered: new Set(),
    moviesCovered: new Set(),
  };

  for (const item of plan) {
    const seatsRes = await apiJson(`${coreBaseUrl}/api/v1/showtimes/${item.showtime.id}/seats`);
    assert.equal(seatsRes.status, 200, `Failed to read seat map for ${item.key}`);
    const seatIds = selectDemoSeatsForShowtime(seatsRes.body?.data || [], item.seatType);
    assert.ok(seatIds.length > 0, `No available seats for ${item.key}`);

    const bookingHeaders = {
      'Content-Type': 'application/json',
      'Idempotency-Key': deterministicUuid('b12-tx-booking', `${runTag}:${item.key}`),
    };
    const bookingPayload = {
      showtimeId: item.showtime.id,
      seatIds,
      combos: item.comboIdx !== null && activeProducts[item.comboIdx]
        ? [{ productId: activeProducts[item.comboIdx].productId || activeProducts[item.comboIdx].id, quantity: 1 }]
        : [],
    };
    if (item.actor === 'customer') {
      bookingHeaders.Authorization = `Bearer ${tokens.customer}`;
    } else {
      bookingPayload.guestInfo = {
        fullName: 'Khách Demo Tổng Hợp',
        email: `guest-${item.key}@cinenova-demo.example.invalid`,
        phone: '0901234567',
      };
    }

    const created = await apiJson(`${coreBaseUrl}/api/v1/bookings`, {
      method: 'POST',
      headers: bookingHeaders,
      body: JSON.stringify(bookingPayload),
    });
    assert.ok([200, 201].includes(created.status), `Create booking failed for ${item.key} (HTTP ${created.status})`);
    const booking = created.body?.data;
    assert.ok(booking?.bookingId || booking?.id, `Missing bookingId for ${item.key}`);
    const bookingId = booking.bookingId || booking.id;
    const referenceCode = booking.referenceCode;

    const paymentHeaders = {
      'Content-Type': 'application/json',
      'Idempotency-Key': deterministicUuid('b12-tx-payment', `${runTag}:${item.key}`),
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

    counts.total += 1;
    counts.cinemasCovered.add(item.showtime.cinemaId);
    counts.moviesCovered.add(item.showtime.movieId);

    if (item.outcome === 'failed') {
      assert.equal(payRes.body?.data?.status, 'failed');
      // Verify zero ticket issued for failed payment
      const detail = await apiJson(`${coreBaseUrl}/api/v1/bookings/${encodeURIComponent(referenceCode)}`, {
        headers: { Authorization: `Bearer ${tokens.customer}` },
      });
      assert.equal(detail.status, 200);
      assert.equal(Number(detail.body?.data?.tickets?.count ?? 0), 0, 'Failed payment must issue zero tickets');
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
      counts.cancelled += 1;
      continue;
    }

    counts.confirmed += 1;

    if (item.postAction === 'checkin_sg' || item.postAction === 'checkin_hn') {
      if (!mailpitBaseUrl) {
        counts.checkedInSkippedNoMailpit += 1;
        continue;
      }
      const ticketCode = await fetchTicketCodeFromMailpit(mailpitBaseUrl, referenceCode);
      assert.ok(ticketCode, `Issued ticket email missing in Mailpit for ${item.key}`);
      const staffToken = item.postAction === 'checkin_sg' ? tokens.staff_sg : tokens.staff_hn;
      const checkinRes = await apiJson(`${coreBaseUrl}/api/v1/tickets/check-in`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`,
        },
        body: JSON.stringify({ ticketCode }),
      });
      assert.equal(checkinRes.status, 200, `Staff check-in failed for ${item.key} (HTTP ${checkinRes.status})`);
      counts.checkedIn += 1;
    }
  }

  // Reconcile Admin + Manager SG + Manager HN reports against live bookings
  const adminRevenue = await apiJson(`${coreBaseUrl}/api/v1/reports/revenue`, {
    headers: { Authorization: `Bearer ${tokens.admin}` },
  });
  const adminOccupancy = await apiJson(`${coreBaseUrl}/api/v1/reports/occupancy`, {
    headers: { Authorization: `Bearer ${tokens.admin}` },
  });
  const mgrSgRevenue = await apiJson(`${coreBaseUrl}/api/v1/reports/revenue`, {
    headers: { Authorization: `Bearer ${tokens.manager_sg}` },
  });
  const mgrHnRevenue = await apiJson(`${coreBaseUrl}/api/v1/reports/revenue`, {
    headers: { Authorization: `Bearer ${tokens.manager_hn}` },
  });

  assert.equal(adminRevenue.status, 200);
  assert.equal(adminOccupancy.status, 200);
  assert.equal(mgrSgRevenue.status, 200);
  assert.equal(mgrHnRevenue.status, 200);

  const adminTotalVnd = Number(adminRevenue.body?.data?.summary?.totalRevenueVnd || 0);
  const adminTickets = Number(adminRevenue.body?.data?.summary?.ticketsSold || 0);
  const sgTotalVnd = Number(mgrSgRevenue.body?.data?.summary?.totalRevenueVnd || 0);
  const hnTotalVnd = Number(mgrHnRevenue.body?.data?.summary?.totalRevenueVnd || 0);

  assert.ok(adminTotalVnd > 0 && adminTickets >= counts.confirmed, 'Admin report must reflect positive confirmed revenue & tickets');
  assert.ok(sgTotalVnd > 0 && hnTotalVnd > 0 && sgTotalVnd < adminTotalVnd && hnTotalVnd < adminTotalVnd, 'Manager reports must be strictly cinema-scoped');

  return {
    status: 'ok',
    transactions: {
      total: counts.total,
      confirmed: counts.confirmed,
      checkedIn: counts.checkedIn,
      checkedInSkippedNoMailpit: counts.checkedInSkippedNoMailpit,
      cancelled: counts.cancelled,
      failedPayment: counts.failedPayment,
      cinemasCovered: counts.cinemasCovered.size,
      moviesCovered: counts.moviesCovered.size,
    },
    reconciliation: {
      adminTotalRevenueVnd: adminTotalVnd,
      adminTotalTicketsSold: adminTickets,
      managerSgRevenueVnd: sgTotalVnd,
      managerHnRevenueVnd: hnTotalVnd,
      scopedManagersIsolated: sgTotalVnd > 0 && hnTotalVnd > 0 && sgTotalVnd + hnTotalVnd <= adminTotalVnd,
    },
  };
}

async function main() {
  try {
    const config = validateTransactionRunnerEnv(process.env);
    const result = await runDemoTransactions(config);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`B-12 demo transactions runner failed: ${error?.message || 'Unknown error'}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
