import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import dotenv from 'dotenv';
import knex from 'knex';
import { makeFixtures, cleanupFixtures } from './d07-fixtures.mjs';
import { signTestToken } from '../tests/helpers/auth-token.js';

const project = process.env.C10_COMPOSE_PROJECT;
const envFile = process.env.C10_COMPOSE_ENV_FILE;
if (process.env.C10_QA_ONLY !== '1' || !/^c10-drain-[a-f0-9]{8}$/.test(project || '') || !envFile) {
  throw new Error('Isolated C10 Compose drain acceptance only');
}

const composeArgs = [
  'compose', '--project-name', project, '--env-file', envFile,
  '-f', 'docker-compose.yml', '-f', 'docker-compose.notification.yml',
];

function command(args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.on('error', () => reject(new Error('Docker command failed')));
    child.on('close', code => {
      if (code !== 0) reject(new Error('Docker command failed'));
      else resolve(stdout.trim());
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

function startCommand(args) {
  const child = spawn('docker', args, { stdio: ['ignore', 'ignore', 'ignore'] });
  const done = new Promise((resolve, reject) => {
    child.on('error', () => reject(new Error('Docker command failed')));
    child.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error('Docker command failed'));
    });
  });
  return { child, done };
}

const compose = (...args) => command([...composeArgs, ...args]);
const composeStart = (...args) => startCommand([...composeArgs, ...args]);

async function waitUntil(check, description, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

function holdNotificationReceipts() {
  const child = spawn('docker', [...composeArgs, 'exec', '-T', 'notification-db',
    'psql', '-U', 'notification', '-d', 'cinema_notification', '-qAt', '-v', 'ON_ERROR_STOP=1'],
  { stdio: ['pipe', 'pipe', 'ignore'] });
  let output = '';
  let markerResolve;
  let markerReject;
  const marker = new Promise((resolve, reject) => {
    markerResolve = resolve;
    markerReject = reject;
  });
  const timer = setTimeout(() => markerReject(new Error('Notification lock timed out')), 15000);
  child.stdout.setEncoding('utf8').on('data', chunk => {
    output += chunk;
    if (output.includes('C10_RECEIPT_LOCKED')) {
      clearTimeout(timer);
      markerResolve();
    }
  });
  child.on('error', () => markerReject(new Error('Notification lock process failed')));
  child.on('close', code => {
    if (code !== 0) markerReject(new Error('Notification lock process failed'));
  });
  child.stdin.write('BEGIN;\nLOCK TABLE notification_receipts IN ACCESS EXCLUSIVE MODE;\nSELECT \'C10_RECEIPT_LOCKED\';\n');
  return {
    ready: marker,
    async release() {
      if (child.exitCode !== null) return;
      child.stdin.end('COMMIT;\n\\q\n');
      await new Promise((resolve, reject) => {
        child.once('close', code => code === 0 ? resolve() : reject(new Error('Notification lock release failed')));
        child.once('error', () => reject(new Error('Notification lock release failed')));
      });
    },
  };
}

function heldPaymentLock(database, paymentId) {
  let release;
  let ready;
  let rejectReady;
  const lockReady = new Promise(resolve => { ready = resolve; });
  const lockStarted = new Promise((_, reject) => { rejectReady = reject; });
  const lockReleased = new Promise(resolve => { release = resolve; });
  const transaction = database.transaction(async trx => {
    await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`refund:${paymentId.toLowerCase()}`]);
    ready();
    await lockReleased;
  }).catch(error => {
    rejectReady(error);
    throw error;
  });
  return { ready: Promise.race([lockReady, lockStarted]), release, transaction };
}

function resultCount(result) {
  return Number(result.rows[0].count);
}

async function mailMessages() {
  const output = await compose('exec', '-T', 'backend', 'node', '-e',
    "fetch('http://mailpit:8025/api/v1/messages').then(async response => { if (!response.ok) process.exit(1); console.log(JSON.stringify((await response.json()).messages || [])); })");
  return JSON.parse(output);
}

function messagesFor(messages, address, subject) {
  return messages.filter(message => message.To?.some(to => to.Address === address)
    && message.Subject.startsWith(subject));
}

const fixtures = [];
let database;
let receiptLock;
let paymentLock;
let stopProcess;
let stage = 'configuration';

try {
  const env = dotenv.parse(await readFile(envFile, 'utf8'));
  if (env.C10_PAYMENT_OWNERSHIP_ENABLED !== 'true' || !env.AUTH_JWT_SECRET) {
    throw new Error('Owned C10 configuration is required');
  }
  const dbPort = Number(env.DB_PORT);
  const backendPort = Number(env.BACKEND_PORT);
  if (!Number.isSafeInteger(dbPort) || !Number.isSafeInteger(backendPort)) {
    throw new Error('Compose host ports are required');
  }
  const databaseUrl = `postgres://${encodeURIComponent(env.POSTGRES_USER || 'cinema')}`
    + `:${encodeURIComponent(env.POSTGRES_PASSWORD || 'cinema_local_only')}`
    + `@127.0.0.1:${dbPort}/${env.POSTGRES_DB || 'cinema_dev'}`;
  const db = knex({ client: 'pg', connection: databaseUrl, pool: { min: 0, max: 4 } });
  database = db;
  const backendUrl = `http://127.0.0.1:${backendPort}`;

  async function waitForCore() {
    await waitUntil(async () => {
      try {
        return (await fetch(`${backendUrl}/api/v1/ready`, { signal: AbortSignal.timeout(1000) })).ok;
      } catch {
        return false;
      }
    }, 'Core readiness');
  }

  async function fixture(confirmationStatus) {
    const data = await makeFixtures(db);
    fixtures.push(data);
    data.bookingId = data.bookings[1];
    const startsAt = new Date(Date.now() + 3 * 60 * 60 * 1000);
    await db('showtimes').where({ id: data.showtimes[1] })
      .update({ starts_at: startsAt, ends_at: new Date(startsAt.getTime() + 6000000) });
    await db('bookings').where({ id: data.bookingId })
      .update({ user_id: data.customer.userId, guest_email: null });
    [data.payment] = await db('payments').insert({
      booking_id: data.bookingId, amount_vnd: 85000, status: 'succeeded',
    }).returning('*');
    const now = new Date();
    await db('payment_confirmation_outbox').insert({
      payment_id: data.payment.id,
      event_id: data.payment.id,
      payload: { bookingId: data.bookingId, paymentId: data.payment.id, status: 'succeeded' },
      status: confirmationStatus,
      attempts: confirmationStatus === 'processing' ? 1 : 0,
      lease_token: confirmationStatus === 'processing' ? randomUUID() : null,
      next_attempt_at: confirmationStatus === 'processing' ? new Date(now.getTime() + 3600000) : now,
      completed_at: confirmationStatus === 'completed' ? now : null,
    });
    return data;
  }

  async function cancel(data) {
    const token = signTestToken(
      { role: 'customer', userId: data.customer.userId },
      { secret: env.AUTH_JWT_SECRET },
    );
    return fetch(`${backendUrl}/api/v1/bookings/${data.bookingId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(15000),
    });
  }

  async function stopCore() {
    await compose('stop', '--timeout', '45', 'backend');
    const state = JSON.parse(await command(['inspect', '--format', '{{json .State}}',
      await compose('ps', '-a', '-q', 'backend')]));
    assert.equal(state.ExitCode, 0, 'Core must exit cleanly');
  }

  async function startCore() {
    await compose('start', 'backend');
    await waitForCore();
  }

  stage = 'readiness';
  await waitForCore();
  const priorD11Fixture = await db('bookings as b')
    .leftJoin('users as u', 'u.id', 'b.user_id')
    .whereRaw('COALESCE(u.email, b.guest_email) IN (?, ?)', [
      'd11-business-guest@example.invalid',
      'd11-business-customer@example.invalid',
    ])
    .first('b.id');
  assert.equal(priorD11Fixture, undefined, 'use a fresh Compose database for this one-shot acceptance');
  assert.equal(await compose('exec', '-T', 'backend', 'node', '-e',
    "fetch('http://mailpit:8025/api/v1/messages',{method:'DELETE'}).then(response => { if (!response.ok) process.exit(1); console.log('cleared'); })"),
  'cleared', 'isolated Mailpit mailbox can be cleared');
  stage = 'owned cancellation fixtures';
  const notificationData = await fixture('completed');
  const notificationResponse = await cancel(notificationData);
  assert.equal(notificationResponse.status, 200);
  await waitUntil(async () => {
    const intent = await db('booking_cancellation_intents')
      .where({ booking_id: notificationData.bookingId }).first('notification_status');
    return intent?.notification_status === 'sent';
  }, 'initial cancellation notification');

  const refundData = await fixture('processing');
  assert.equal((await cancel(refundData)).status, 202);
  const refundIntent = await db('booking_cancellation_intents')
    .where({ booking_id: refundData.bookingId }).first('id');
  assert.ok(refundIntent);

  stage = 'active recovery tasks';
  await stopCore();
  paymentLock = heldPaymentLock(db, refundData.payment.id);
  await paymentLock.ready;
  await db('payment_confirmation_outbox').where({ payment_id: refundData.payment.id }).update({
    status: 'completed', lease_token: null, completed_at: db.fn.now(), next_attempt_at: db.fn.now(),
  });
  await db('booking_cancellation_intents').where({ id: refundIntent.id })
    .update({ refund_reconcile_after: db.fn.now() });

  receiptLock = holdNotificationReceipts();
  await receiptLock.ready;
  await db('booking_cancellation_intents').where({ booking_id: notificationData.bookingId })
    .update({ notification_status: 'pending', notification_reconcile_after: null });
  await startCore();
  await waitUntil(async () => {
    const notificationWaiters = Number(await command([...composeArgs, 'exec', '-T',
      'notification-db', 'psql', '-U', 'notification', '-d', 'cinema_notification',
      '-qAt', '-c', "SELECT count(*) FROM pg_stat_activity WHERE datname = 'cinema_notification' AND wait_event_type = 'Lock'"]));
    const paymentWaiters = resultCount(await db.raw(
      "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%pg_advisory_xact_lock%'",
    ));
    return notificationWaiters >= 1 && paymentWaiters >= 1;
  }, 'both recovery workers blocked on their downstreams', 10000);

  stage = 'Ticket dispatcher';
  await compose('exec', '-T', '-e', 'D11_QA_ONLY=1', 'payment-service',
    'node', 'scripts/d11-business-smoke.mjs', 'payment');
  let blockedNotifications = 0;
  for (let attempt = 0; attempt < 5 && blockedNotifications < 3; attempt += 1) {
    blockedNotifications = Number(await command([...composeArgs, 'exec', '-T',
      'notification-db', 'psql', '-U', 'notification', '-d', 'cinema_notification',
      '-qAt', '-c', "SELECT count(*) FROM pg_stat_activity WHERE datname = 'cinema_notification' AND wait_event_type = 'Lock'"]));
    if (blockedNotifications < 3) await sleep(100);
  }
  assert.ok(blockedNotifications >= 3, 'cancellation and both Ticket requests must be blocked in Notification');
  assert.ok(resultCount(await db.raw(
    "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%pg_advisory_xact_lock%'",
  )) >= 1, 'Payment reservation recovery must be blocked');

  stage = 'joint graceful shutdown';
  stopProcess = composeStart('stop', '--timeout', '45', 'backend');
  await sleep(200);
  assert.ok((await compose('logs', '--no-color', '--since', '5s', 'backend'))
    .includes('"event":"server_shutdown"'), 'Core received SIGTERM');
  assert.ok(Number(await command([...composeArgs, 'exec', '-T', 'notification-db',
    'psql', '-U', 'notification', '-d', 'cinema_notification', '-qAt',
    '-c', "SELECT count(*) FROM pg_stat_activity WHERE datname = 'cinema_notification' AND wait_event_type = 'Lock'"])) >= 3);
  const running = await command(['inspect', '--format', '{{.State.Running}}', await compose('ps', '-q', 'backend')]);
  assert.equal(running, 'true', 'Core must remain alive while all three tasks are blocked');

  paymentLock.release();
  await Promise.all([paymentLock.transaction, receiptLock.release()]);
  paymentLock = null;
  receiptLock = null;
  await stopProcess.done;
  stopProcess = null;
  const coreState = JSON.parse(await command(['inspect', '--format', '{{json .State}}',
    await compose('ps', '-a', '-q', 'backend')]));
  assert.equal(coreState.ExitCode, 0, 'joint drain must finish within the Compose grace period');

  stage = 'joint drain state';
  await startCore();
  let jointState;
  try {
    await waitUntil(async () => {
      const row = await db('booking_cancellation_intents').where({ id: refundIntent.id })
        .first('status', 'notification_status');
      const reservation = await db('payment_cancellation_reservations')
        .where({ booking_id: refundData.bookingId }).first('status');
      jointState = `${row?.status || 'missing'}/${row?.notification_status || 'missing'}/${reservation?.status || 'missing'}`;
      return row?.status === 'completed' && reservation?.status === 'refunded';
    }, 'refund recovery completion after graceful drain');
  } catch {
    throw new Error(`Refund recovery state after drain: ${jointState || 'unavailable'}`);
  }
  await waitUntil(async () => {
    const row = await db('booking_cancellation_intents').where({ booking_id: notificationData.bookingId })
      .first('notification_status');
    return row?.notification_status === 'sent';
  }, 'notification worker completion after graceful drain');
  const messages = await mailMessages();
  assert.equal(messagesFor(messages, notificationData.customer.email, 'Xác nhận hủy vé').length, 1, 'cancellation email is not duplicated');
  for (const address of ['d11-business-guest@example.invalid', 'd11-business-customer@example.invalid']) {
    assert.equal(messagesFor(messages, address, 'Vé điện tử').length, 1, 'Ticket email must be delivered once');
  }
  assert.equal((await cancel(refundData)).status, 200, 'replay after recovery succeeds');

  stage = 'restart recovery';
  const restartData = await fixture('processing');
  assert.equal((await cancel(restartData)).status, 202);
  const restartIntent = await db('booking_cancellation_intents')
    .where({ booking_id: restartData.bookingId }).first('id', 'status');
  assert.equal(restartIntent.status, 'preparing');
  await stopCore();
  await startCore();
  await db('payment_confirmation_outbox').where({ payment_id: restartData.payment.id }).update({
    status: 'completed', lease_token: null, completed_at: db.fn.now(), next_attempt_at: db.fn.now(),
  });
  await db('booking_cancellation_intents').where({ id: restartIntent.id })
    .update({ refund_reconcile_after: db.fn.now() });
  await waitUntil(async () => {
    const row = await db('booking_cancellation_intents').where({ id: restartIntent.id })
      .first('status', 'notification_status');
    return row?.status === 'completed' && row.notification_status === 'sent';
  }, 'durable cancellation recovery after restart');
  const finalMessages = await mailMessages();
  assert.equal(messagesFor(finalMessages, restartData.customer.email, 'Xác nhận hủy vé').length, 1);
  console.log('C10 Compose drain/restart PASS: refund, notification and Ticket delivery drained together; durable recovery completed after restart');
} catch (error) {
  console.error(`C10 Compose drain acceptance failed at ${stage}${error?.message ? `: ${error.message}` : ''}`);
  process.exitCode = 1;
} finally {
  if (paymentLock) {
    paymentLock.release();
    await paymentLock.transaction.catch(() => {});
  }
  if (receiptLock) await receiptLock.release().catch(() => {});
  if (stopProcess) await stopProcess.done.catch(() => {});
  if (database) {
    for (const data of fixtures) {
      if (data.bookingId) {
        const intent = await database('booking_cancellation_intents')
          .where({ booking_id: data.bookingId }).first('id');
        if (intent) await database('payment_internal_event_receipts').where({ event_id: intent.id }).del();
        await database('payment_cancellation_reservations').where({ booking_id: data.bookingId }).del();
        await database('booking_cancellation_intents').where({ booking_id: data.bookingId }).del();
      }
      if (data.payment) {
        await database('payment_confirmation_outbox').where({ payment_id: data.payment.id }).del();
        await database('payment_refunds').where({ payment_id: data.payment.id }).del();
        await database('payments').where({ id: data.payment.id }).del();
      }
      await cleanupFixtures(database, data);
    }
    await database.destroy();
  }
}
