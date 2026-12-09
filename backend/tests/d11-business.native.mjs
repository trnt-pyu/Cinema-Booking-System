import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { load } from 'js-yaml';
import { z } from 'zod';
import { randomUUID, generateKeyPairSync } from 'node:crypto';
import { Buffer } from 'node:buffer';
import nodemailer from 'nodemailer';
import { createCoreShutdown } from '../src/core-shutdown.js';
import { createRecoveryWorker } from '../src/core-recovery-worker.js';
import { paymentResultHandler } from '../src/modules/booking/payment-confirmation.controller.js';
import { requestTicketLookup, verifyTicketLookup } from '../src/modules/ticket/ticket.lookup.controller.js';
import { verifySignedEvent } from '../src/security/internal-security.js';
import { signInternalRequest } from '../src/modules/payment/internal-signing.js';
import { isLocalRequestId } from '../src/security/request-correlation.js';
import { notificationContracts } from '../src/modules/notification/notification-contract.js';
import { createBusinessNotificationAdapters, loadCoreNotificationClient } from '../src/modules/notification/business-notification.js';
import { createIssuedTicketDispatcher, loadIssuedTicketPayload } from '../src/modules/notification/issued-ticket-delivery.js';
import { createTicketQrCredential, createTicketManualCredential } from '../src/modules/ticket/ticket.crypto.js';

test('optional config is disabled only if every setting is absent',()=>{
  assert.equal(loadCoreNotificationClient({}),null);
  assert.throws(()=>loadCoreNotificationClient({D11_NOTIFICATION_URL:'http://notification-service:3002'}),/Incomplete/);
  const pair=generateKeyPairSync('ed25519');
  const env={D11_NOTIFICATION_URL:'http://notification-service:3002',D11_INTERNAL_API_KEY:'a'.repeat(32),D11_INTERNAL_HMAC_SECRET:'b'.repeat(32),D12_CORE_PRIVATE_KEY:pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64')};
  assert.equal(typeof loadCoreNotificationClient(env).sendTicket,'function');
  assert.throws(()=>loadCoreNotificationClient({...env,D11_INTERNAL_HMAC_SECRET:env.D11_INTERNAL_API_KEY}));
});
test('Auth, D06 and C10 adapters use actual source IDs, expiry, sanitized DTO and request ID',async()=>{
  const calls=[],client=Object.fromEntries(['sendVerification','sendTicket','sendCancellation'].map(k=>[k,async(p,o)=>{calls.push({k,p,o});return {accepted:true}}]));
  const a=createBusinessNotificationAdapters(client),eventId=randomUUID(),requestId=randomUUID(),expiresAt=new Date(Date.now()+600000),email='qa@example.invalid';
  await a.sendVerificationCode({email,code:'012345',expiresAt,eventId},{requestId});
  await a.ticketLookupMailer({requestId}).sendOtp({to:email,code:'067890',expiresAt,lookupId:eventId});
  await a.cancellationNotifier({requestId}).sendCancellation({intentId:eventId,email,referenceCode:'QA-ref',movieTitle:'QA',refundAmountVnd:85000,cancelledAt:expiresAt,ignored:'private'});
  assert.deepEqual(calls.map(c=>c.o),Array(3).fill({eventId,requestId}));
  assert.deepEqual(calls[0].p,{email,verificationCode:'012345',expiresAt:expiresAt.toISOString(),purpose:'registration'});
  assert.equal(calls[1].p.purpose,'ticket-lookup');
  assert.deepEqual(calls[2].p,{email,referenceCode:'QA-ref',movieTitle:'QA',refundAmountVnd:85000,cancelledAt:expiresAt.toISOString()});
  await assert.rejects(a.sendVerificationCode({email,code:'012345',expiresAt}));
  await assert.rejects(a.cancellationNotifier().sendCancellation({email,cancelledAt:expiresAt}));
  assert.equal(calls.length,3);
});
test('issued ticket delivery never regenerates credentials and refuses stale/partial batch',async()=>{
  const issued={ticketId:randomUUID(),bookingSeatId:randomUUID(),status:'valid',newlyIssued:true,...createTicketQrCredential(),...createTicketManualCredential()};
  const row={ticketId:issued.ticketId,bookingSeatId:issued.bookingSeatId,status:'valid',qrHash:issued.qrTokenHash,manualHash:issued.manualCodeHash,row:'A',number:1,referenceCode:'QA',movieTitle:'QA',cinemaName:'QA',roomName:'QA',startsAt:new Date(),userId:null,guestEmail:'qa@example.invalid'};
  const query={join(){return this},leftJoin(){return this},where(){return this},select(){return this},orderBy(){return [row]}};
  const db=()=>query;
  const payload=await loadIssuedTicketPayload(db,randomUUID(),[issued]);
  assert.equal(payload.tickets[0].qrCodePayload,issued.qrCode);
  assert.equal(payload.tickets[0].manualCode,issued.manualCode);
  assert.equal(await loadIssuedTicketPayload(db,randomUUID(),[{...issued,newlyIssued:false}]),null);
  row.qrHash='stale';assert.equal(await loadIssuedTicketPayload(db,randomUUID(),[issued]),null);
  row.qrHash=issued.qrTokenHash;
  const events=[];let release;
  const dispatcher=createIssuedTicketDispatcher({sendTicket:()=>new Promise(ok=>{release=ok})},{limit:1,logger:{info:v=>events.push(v.event)}});
  const input={database:db,bookingId:randomUUID(),tickets:[issued],eventId:randomUUID(),requestId:randomUUID()};
  assert.equal(dispatcher.submit(input),true);
  assert.equal(dispatcher.submit(input),false);
  const drain=dispatcher.drain();await new Promise(ok=>setImmediate(ok));release();await drain;
  assert.equal(dispatcher.submit(input),false);
  assert.ok(events.includes('ticket_email_accepted'));
});

test('adapters reject invalid timestamps before transport and preserve optional fullName', async () => {
  const calls = [];
  const client = {
    async sendVerification(payload) {
      assert.equal(notificationContracts.verification.schema.safeParse(payload).success, true);
      calls.push(payload);
    },
    async sendTicket() { calls.push('ticket'); },
    async sendCancellation() { calls.push('cancellation'); },
  };
  const adapters = createBusinessNotificationAdapters(client);
  const eventId = randomUUID(), email = 'qa@example.invalid';
  const ticket = { movieTitle: 'QA', cinemaName: 'Cinema', roomName: 'Room' };
  for (const invalid of [null, undefined, 0, false, true, '', ' ', 'invalid', '2030-01-01', '2030-02-30T00:00:00Z', '2030-01-01T00:00:00', new Date(NaN)]) {
    await assert.rejects(adapters.sendVerificationCode({ email, code: '012345', eventId, expiresAt: invalid }), /Invalid notification timestamp/);
    await assert.rejects(adapters.ticketLookupMailer().sendOtp({ to: email, code: '012345', lookupId: eventId, expiresAt: invalid }), /Invalid notification timestamp/);
    await assert.rejects(adapters.cancellationNotifier().sendCancellation({ intentId: eventId, cancelledAt: invalid }), /Invalid notification timestamp/);
    await assert.rejects(adapters.ticketLookupMailer().sendConfirmation({ to: email, tickets: [{ ...ticket, startsAt: invalid }], eventId }), /Invalid notification timestamp/);
  }
  assert.equal(calls.length, 0);
  await adapters.sendVerificationCode({ email, fullName: 'QA Name', code: '012345', eventId, expiresAt: '2030-01-01T07:00:00+07:00' });
  assert.deepEqual(calls[0], { email, fullName: 'QA Name', verificationCode: '012345', expiresAt: '2030-01-01T00:00:00.000Z', purpose: 'registration' });
});

test('D06 confirmation maps strict DTO, rejects invalid/partial presentation and preserves status', async () => {
  const calls = [];
  const mailer = createBusinessNotificationAdapters({ async sendTicket(payload, options) {
    assert.equal(notificationContracts.ticket.schema.safeParse(payload).success, true);
    calls.push({ payload, options });
    return { accepted: true };
  } }).ticketLookupMailer({ requestId: randomUUID() });
  const eventId = randomUUID();
  const first = { ticketId: randomUUID(), seatLabel: 'A1', status: 'valid', movieTitle: 'QA', cinemaName: 'Cinema', roomName: 'Room', startsAt: new Date('2030-01-01T00:00:00Z'), ...createTicketQrCredential(), ...createTicketManualCredential() };
  const second = { ...first, ticketId: randomUUID(), seatLabel: 'A2', status: 'used', qrCode: null, manualCode: null };
  const input = { to: 'qa@example.invalid', booking: { referenceCode: 'QA-ref' }, tickets: [first, second], eventId };
  assert.deepEqual(await mailer.sendConfirmation(input), { accepted: true });
  assert.equal(calls[0].options.eventId, eventId);
  assert.ok(isLocalRequestId(calls[0].options.requestId));
  assert.deepEqual(calls[0].payload, { email: input.to, referenceCode: 'QA-ref', movieTitle: 'QA', cinemaName: 'Cinema', roomName: 'Room', startsAt: '2030-01-01T00:00:00.000Z', tickets: [
    { ticketId: first.ticketId, seatLabel: 'A1', status: 'valid', qrCodePayload: first.qrCode, manualCode: first.manualCode },
    { ticketId: second.ticketId, seatLabel: 'A2', status: 'used', qrCodePayload: null, manualCode: null },
  ] });
  for (const tickets of [null, {}, 'invalid', [], [null], [first, { ...second, roomName: 'Other' }]]) {
    await assert.rejects(mailer.sendConfirmation({ ...input, tickets }));
  }
  assert.equal(calls.length, 1);
});

test('disabled dispatcher is silent and invalid null tickets fail before DB access', async () => {
  const events = [];
  const disabled = createIssuedTicketDispatcher(null, { logger: { info: v => events.push(v.event) } });
  assert.equal(disabled.submit({}), false);
  await disabled.drain();
  assert.deepEqual(events, []);
  assert.equal(await loadIssuedTicketPayload(() => assert.fail('Must not query DB'), randomUUID(), [null]), null);
});

test('Core shutdown is idempotent, closes idle sockets and drains delivery before DB', async () => {
  const events = [];
  let closed, release;
  const shutdown = createCoreShutdown({
    server: { close(callback) { events.push('close'); closed = callback; }, closeIdleConnections() { events.push('idle'); } },
    delivery: { drain() { events.push('drain'); return new Promise(resolve => { release = resolve; }); } },
    database: { async destroy() { events.push('db'); } },
    logger: { info() { events.push('log'); }, error() { assert.fail('Unexpected shutdown error'); } },
  });
  const first = shutdown('SIGTERM');
  assert.equal(shutdown('SIGINT'), first);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['log', 'close', 'idle']);
  closed();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['log', 'close', 'idle', 'drain']);
  release();
  await first;
  assert.equal(shutdown('SIGTERM'), first);
  assert.deepEqual(events, ['log', 'close', 'idle', 'drain', 'db']);
});

test('Core shutdown closes DB even when delivery drain rejects', async () => {
  let destroyed = 0, failures = 0;
  const shutdown = createCoreShutdown({
    server: { close(callback) { callback(); } },
    delivery: { async drain() { throw new Error('synthetic drain failure'); } },
    database: { async destroy() { destroyed++; } },
    logger: { info() {}, error() { failures++; } },
  });
  const first = shutdown('SIGTERM');
  await assert.rejects(first, /synthetic drain failure/);
  assert.equal(shutdown('SIGINT'), first);
  assert.deepEqual({ destroyed, failures }, { destroyed: 1, failures: 1 });
});

function mockResponse() {
  return { statusCode: 200, set() { return this; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('legacy D06 mailer reuses one transport and configured REST never falls back', async t => {
  const env = { SMTP_HOST: '127.0.0.1', SMTP_FROM: 'qa@example.invalid', TICKET_LOOKUP_SECRET: 'qa-only-lookup-secret-for-native-regression' };
  const old = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => { for (const [key, value] of Object.entries(old)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const transport = t.mock.method(nodemailer, 'createTransport', () => ({ async sendMail() { assert.fail('Malformed input must not send mail'); } }));
  const app = { get() { return undefined; }, locals: { db: null, businessNotifications: null } };
  const req = { app, body: {}, ip: '127.0.0.1' };
  for (const handler of [requestTicketLookup, verifyTicketLookup, requestTicketLookup]) {
    const res = mockResponse();
    await handler(req, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(transport.mock.callCount(), 1);
  app.locals.businessNotifications = { ticketLookupMailer() { return { configured: false }; } };
  const res = mockResponse();
  await requestTicketLookup(req, res);
  assert.equal(res.statusCode, 503);
  assert.equal(transport.mock.callCount(), 1);
});

test('Payment handler submits only committed new tickets after acknowledgement with normalized event ID', async () => {
  const bookingId = randomUUID(), paymentId = randomUUID(), requestId = randomUUID();
  const tickets = [{ ticketId: randomUUID(), qrCode: 'synthetic-private-qr', manualCode: 'synthetic-private-code', newlyIssued: true, status: 'valid' }];
  const body = { paymentId: paymentId.toUpperCase(), providerReference: 'QA', status: 'succeeded', amountVnd: 85000, paidAt: '2030-01-01T00:00:00Z' };
  const path = '/internal/v1/bookings/' + bookingId + '/payment-result';
  const secret = 'qa-only-internal-signing-secret-for-regression';
  function signed(payload) {
    const raw = JSON.stringify(payload), timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = signInternalRequest({ body: raw, eventId: paymentId, timestamp, method: 'PATCH', path, source: 'payment-service' }, secret);
    return verifySignedEvent({ secret, source: 'payment-service', eventId: paymentId, timestamp, method: 'PATCH', path, rawBody: Buffer.from(raw), signature });
  }
  // Unit boundary: simulate completion of consumeSignedEvent's DB transaction;
  // real persistence and signatures are additionally exercised by Compose smoke.
  let release, committed = false;
  const calls = [];
  const res = mockResponse();
  const database = { transaction() { return new Promise(resolve => { release = () => { committed = true; resolve({ duplicate: false, result: { bookingId, status: 'confirmed', ticketsIssued: 1, deliveryTickets: tickets } }); }; }); } };
  const dispatcher = { submit(input) { assert.equal(committed, true); assert.equal(res.body.status, 'confirmed'); calls.push(input); } };
  const req = { params: { id: bookingId }, body, verifiedInternalEvent: signed(body), app: { locals: { db: database, issuedTicketDelivery: dispatcher } }, id: requestId };
  const work = paymentResultHandler(req, res);
  assert.equal(calls.length, 0);
  assert.equal(res.body, undefined);
  release();
  await work;
  assert.deepEqual(res.body, { bookingId, status: 'confirmed', ticketsIssued: 1 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].database, database);
  assert.equal(calls[0].bookingId, bookingId);
  assert.equal(calls[0].eventId, paymentId);
  assert.equal(calls[0].tickets, tickets);
  assert.ok(isLocalRequestId(calls[0].requestId));

  const failed = { ...body, status: 'failed', paidAt: null };
  const failedRes = mockResponse();
  database.transaction = async () => ({ duplicate: false, result: { bookingId, status: 'cancelled', ticketsIssued: 0, deliveryTickets: [] } });
  await paymentResultHandler({ ...req, body: failed, verifiedInternalEvent: signed(failed) }, failedRes);
  assert.deepEqual(failedRes.body, { bookingId, status: 'cancelled', ticketsIssued: 0 });
  assert.equal(calls.length, 1);

  const duplicateDb = Object.assign(() => ({ where() { return this; }, async first() { return { id: bookingId, status: 'cancelled' }; } }), { async transaction() { return { duplicate: true }; } });
  const duplicateRes = mockResponse();
  await paymentResultHandler({ ...req, body: failed, verifiedInternalEvent: signed(failed), app: { locals: { db: duplicateDb, issuedTicketDelivery: dispatcher } } }, duplicateRes);
  assert.deepEqual(duplicateRes.body, { bookingId, status: 'cancelled', ticketsIssued: 0, duplicate: true });
  assert.equal(calls.length, 1);
});

test('D11 OpenAPI matches runtime DTO shapes and mandatory signed envelope', () => {
  const spec = load(readFileSync(new URL('../../docs/openapi.yaml', import.meta.url), 'utf8'));
  const component = name => spec.components.schemas[name];
  // Resolve only the expected local component category, and fail on dangling,
  // external, chained, or mixed inline/reference entries.
  function resolveComponent(value, category) {
    assert.deepEqual(Object.keys(value), ['$ref']);
    const prefix = '#/components/' + category + '/';
    assert.ok(typeof value.$ref === 'string' && value.$ref.startsWith(prefix));
    const name = value.$ref.slice(prefix.length);
    assert.match(name, /^Notification[A-Za-z0-9]+$/);
    const target = spec.components[category]?.[name];
    assert.ok(target && typeof target === 'object' && !Array.isArray(target) && !Object.hasOwn(target, '$ref'), 'Missing or invalid component: ' + name);
    return target;
  }
  const sharedParameters = ["#/components/parameters/NotificationSource", "#/components/parameters/NotificationEventId", "#/components/parameters/NotificationTimestamp", "#/components/parameters/NotificationSignature", "#/components/parameters/NotificationRequestId", "#/components/parameters/NotificationRequestIdProof"];
  const sharedResponses = {"202":"#/components/responses/NotificationAcceptedResponse","400":"#/components/responses/NotificationInvalidRequest","401":"#/components/responses/NotificationUnauthorized","409":"#/components/responses/NotificationIdempotencyConflict","413":"#/components/responses/NotificationPayloadTooLarge","415":"#/components/responses/NotificationUnsupportedMediaType","429":"#/components/responses/NotificationRateLimited","500":"#/components/responses/NotificationInternalError","503":"#/components/responses/NotificationUnavailable"};
  const uuidPattern = '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}
  const names = { verification: 'NotificationVerificationRequest', ticket: 'NotificationTicketRequest', cancellation: 'NotificationCancellationRequest' };
  const expectedHeaders = ['X-Internal-Source', 'X-Internal-Event-Id', 'X-Internal-Timestamp', 'X-Internal-Signature', 'X-Request-Id', 'X-Internal-Request-Id-Proof'].sort();
  function shape(documented, runtime) {
    assert.equal(documented.type, 'object');
    assert.equal(documented.additionalProperties, false);
    assert.deepEqual(Object.keys(documented.properties).sort(), Object.keys(runtime.properties).sort());
    assert.deepEqual([...documented.required].sort(), [...runtime.required].sort());
  }
  for (const [kind, contract] of Object.entries(notificationContracts)) {
    const op = spec.paths[contract.path].post;
    assert.ok(op.description.includes(contract.scope));
    assert.deepEqual(op.security, [{ internalApiKey: [], internalServiceToken: [] }]);
    assert.deepEqual(op.parameters.map(p => p.$ref), sharedParameters);
    const parameters = op.parameters.map(p => resolveComponent(p, 'parameters'));
    assert.deepEqual(parameters.filter(p => p.in === 'header' && p.required === true).map(p => p.name).sort(), expectedHeaders);
    for (const p of parameters) assert.deepEqual(p.schema, headerSchemas[p.name]);
    assert.equal(op.requestBody.required, true);
    assert.equal(op.requestBody.content['application/json'].schema.$ref, '#/components/schemas/' + names[kind]);
    assert.deepEqual(Object.keys(op.responses).sort(), ['202','400','401','409','413','415','429','500','503'].sort());
    assert.deepEqual(Object.fromEntries(Object.entries(op.responses).map(([status, response]) => [status, response.$ref])), sharedResponses);
    for (const [status, reference] of Object.entries(op.responses)) {
      const response = resolveComponent(reference, 'responses');
      assert.deepEqual(response.headers['Cache-Control'].schema, { type: 'string', const: 'no-store' });
      assert.equal(response.content['application/json'].schema.$ref,
        status === '202' ? '#/components/schemas/NotificationAccepted' : '#/components/schemas/ErrorResponse');
      if (status === '429' || status === '503') {
        assert.deepEqual(response.headers['Retry-After'].schema, { type: 'integer', minimum: 1 });
      } else assert.equal(Object.hasOwn(response.headers, 'Retry-After'), false);
    }
    const runtime = z.toJSONSchema(contract.schema, { io: 'input' });
    const documented = component(names[kind]);
    shape(documented, runtime);
    if (kind === 'ticket') {
      shape(component('NotificationTicketItem'), runtime.properties.tickets.items);
      assert.equal(documented.properties.tickets.minItems, runtime.properties.tickets.minItems);
      assert.equal(documented.properties.tickets.maxItems, runtime.properties.tickets.maxItems);
    }
  }
  const verification = component('NotificationVerificationRequest').properties;
  assert.deepEqual(verification.purpose.enum, ['registration', 'ticket-lookup']);
  assert.equal(verification.purpose.default, 'registration');
  assert.equal(verification.expiresAt.format, 'date-time');
  assert.equal(verification.verificationCode.pattern, '^[0-9]{6}$');
  const ticket = component('NotificationTicketItem');
  assert.deepEqual(ticket.properties.status.enum, ['valid', 'used', 'cancelled']);
  assert.equal(ticket.properties.qrCodePayload.pattern, '^ctk_v1_[A-Za-z0-9_-]{43}$');
  assert.equal(ticket.properties.manualCode.pattern, '^ctm_v1_[0-9a-f]{32}$');
  assert.deepEqual(ticket.allOf[0].then.required, ['qrCodePayload']);
  assert.deepEqual(ticket.allOf[0].else.properties, { qrCodePayload: { type: 'null' }, manualCode: { type: 'null' } });
  assert.equal(component('NotificationCancellationRequest').properties.refundAmountVnd.maximum, Number.MAX_SAFE_INTEGER);
  assert.equal(component('NotificationAccepted').properties.accepted.const, true);
});

test('recovery worker prevents overlap, stops new work and drains active work', async () => {
  let tick, release, calls = 0, cancelled = 0;
  const timer = { unref() {} };
  const worker = createRecoveryWorker({
    recover() { calls++; return new Promise(resolve => { release = resolve; }); },
    onError() { assert.fail('Unexpected recovery error'); },
    schedule(callback, ms) { assert.equal(ms, 5000); tick = callback; return timer; },
    cancel(value) { assert.equal(value, timer); cancelled++; },
  });
  tick();
  tick();
  await Promise.resolve();
  assert.equal(calls, 1);
  worker.stop();
  worker.stop();
  let drained = false;
  const pending = worker.drain().then(() => { drained = true; });
  await Promise.resolve();
  assert.equal(drained, false);
  tick();
  release();
  await pending;
  tick();
  assert.deepEqual({ calls, cancelled, drained }, { calls: 1, cancelled: 1, drained: true });
});

test('recovery worker reports a failed tick and allows later ticks before stop', async () => {
  let tick, calls = 0;
  const errors = [];
  const worker = createRecoveryWorker({
    recover() { calls++; if (calls === 1) throw new Error('synthetic'); },
    onError(error) { errors.push(error.message); },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  await worker.drain();
  assert.equal(calls, 2);
  assert.deepEqual(errors, ['synthetic']);
});

test('Core shutdown stops recovery, drains every active task and closes database only once', async () => {
  const events = [];
  let releaseWorker;
  const worker = {
    stop() { events.push('stop'); },
    drain() { events.push('worker-drain'); return new Promise(resolve => { releaseWorker = resolve; }); },
  };
  const shutdown = createCoreShutdown({
    server: { close(callback) { events.push('close'); callback(); }, closeIdleConnections() { events.push('idle'); } },
    delivery: { async drain() { events.push('delivery-drain'); throw new Error('synthetic drain failure'); } },
    workers: [worker],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  const rejected = assert.rejects(first, /synthetic drain failure/);
  assert.equal(shutdown('SIGINT'), first);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain']);
  releaseWorker();
  await rejected;
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain', 'db', 'error']);
});

test('recovery worker rejects invalid timer configurations and awaits async error reporting', async () => {
  assert.throws(() => createRecoveryWorker(), /Invalid recovery worker configuration/);
  const config = { recover() {}, onError() {} };
  for (const intervalMs of [0, -1, 0.5, 2147483648]) {
    assert.throws(() => createRecoveryWorker({ ...config, intervalMs }), /Invalid recovery worker/);
  }
  assert.throws(() => createRecoveryWorker({ ...config, schedule: null }), /Invalid recovery worker/);
  let tick, release, reports = 0, calls = 0;
  const worker = createRecoveryWorker({
    recover() { calls++; throw new Error('synthetic'); },
    async onError() {
      reports++;
      await new Promise(resolve => { release = resolve; });
      throw new Error('synthetic reporter error');
    },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  let settled = false;
  const drained = worker.drain().then(() => { settled = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false);
  } finally { release(); }
  await drained;
  assert.equal(settled, true);
  assert.deepEqual({ reports, calls }, { reports: 1, calls: 1 });
});

test('shutdown attempts every stop and waits for active recovery even if one stop fails', async () => {
  const events = [];
  let release;
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [
      { stop() { events.push('stop1'); throw new Error('synthetic stop failure'); },
        drain() { events.push('drain1'); return new Promise(resolve => { release = resolve; }); } },
      { stop() { events.push('stop2'); }, async drain() { events.push('drain2'); } },
    ],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic stop failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2']);
  release();
  await rejected;
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2','db','error']);
});

test('shutdown reports HTTP close failure, drains admitted tasks and leaves DB available', async () => {
  const events = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { cb(new Error('synthetic HTTP close failure')); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [{ stop() { events.push('stop'); }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  await assert.rejects(first, /synthetic HTTP close failure/);
  assert.equal(shutdown('SIGINT'), first);
  assert.deepEqual(events, ['stop','delivery','worker','error']);
});

test('shutdown waits for HTTP close callback even if closing idle connections throws', async () => {
  const events = [];
  let closed;
  const shutdown = createCoreShutdown({
    server: { close(cb) { closed = cb; }, closeIdleConnections() { throw new Error('synthetic idle failure'); } },
    delivery: { async drain() { events.push('delivery'); } },
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic idle failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, []);
  closed();
  await rejected;
  assert.deepEqual(events, ['delivery','db','error']);
});

test('real HTTP shutdown waits for an active request and independent recovery worker', { timeout: 5000 }, async () => {
  const events = [];
  let tick, releaseRequest, releaseRecovery, entered;
  const requestEntered = new Promise(resolve => { entered = resolve; });
  const requestGate = new Promise(resolve => { releaseRequest = resolve; });
  const recoveryGate = new Promise(resolve => { releaseRecovery = resolve; });
  const worker = createRecoveryWorker({
    async recover() { events.push('recover'); await recoveryGate; events.push('recovered'); },
    onError(error) { throw error; },
    schedule(callback) { tick = callback; return {}; },
    cancel() { events.push('stop'); },
  });
  const server = createServer((_req, res) => {
    entered();
    void requestGate.then(() => {
      events.push('request-finished');
      res.end('ok');
    });
  });
  server.listen(0, '127.0.0.1');
  let response;
  try {
    await once(server, 'listening');
    tick();
    response = fetch('http://127.0.0.1:' + server.address().port, { headers: { Connection: 'close' } });
    // Register a rejection handler immediately for cleanup on test failure.
    void response.catch(() => {});
    await requestEntered;
    const shutdown = createCoreShutdown({
      server,
      delivery: { async drain() { events.push('delivery'); } },
      workers: [worker],
      database: { async destroy() { events.push('db'); } },
      logger: { info() {}, error() {} },
    });
    const first = shutdown('SIGTERM');
    void first.catch(() => {});
    assert.equal(shutdown('SIGINT'), first);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ['recover','stop']);
    releaseRequest();
    assert.equal(await (await response).text(), 'ok');
    assert.ok(!events.includes('db'));
    releaseRecovery();
    await first;
    assert.ok(events.indexOf('request-finished') < events.indexOf('delivery'));
    assert.ok(events.indexOf('delivery') < events.indexOf('db'));
    assert.ok(events.indexOf('recovered') < events.indexOf('db'));
    assert.equal(events.filter(event => event === 'db').length, 1);
    assert.equal(server.listening, false);
  } finally {
    releaseRequest();
    releaseRecovery();
    await worker.drain();
    server.closeAllConnections?.();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await response?.catch(() => {});
  }
});

test('recovery worker tolerates a scheduler with no timer handle', async () => {
  for (const timer of [undefined, null]) {
    let tick, calls = 0, cancelled = 0;
    const worker = createRecoveryWorker({
      recover() { calls++; }, onError() { assert.fail('Unexpected recovery error'); },
      schedule(callback) { tick = callback; return timer; },
      cancel(value) { assert.equal(value, timer); cancelled++; },
    });
    tick();
    await worker.drain();
    tick();
    assert.deepEqual({ calls, cancelled }, { calls: 1, cancelled: 1 });
  }
});

test('shutdown aggregates multiple failures, drains every task and logs only safe metadata', async () => {
  const stopFailure = new Error('synthetic stop failure');
  const idleFailure = new Error('synthetic idle failure');
  const drainFailure = new Error('synthetic drain failure');
  const events = [], logs = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); }, closeIdleConnections() { throw idleFailure; } },
    delivery: { async drain() { events.push('delivery'); throw drainFailure; } },
    workers: [{ stop() { throw stopFailure; }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error(value) { logs.push(value); } },
  });
  await assert.rejects(shutdown('SIGTERM'), error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [stopFailure, idleFailure, drainFailure]);
    return true;
  });
  assert.deepEqual(events, ['close', 'delivery', 'worker', 'db']);
  assert.deepEqual(logs, [{ event: 'server_shutdown_failed', httpClosed: true, failureCount: 3 }]);
});
;
  const headerSchemas = {
    'X-Internal-Source': { type: 'string', const: 'core-service' },
    'X-Internal-Event-Id': { type: 'string', format: 'uuid', pattern: uuidPattern },
    'X-Internal-Timestamp': { type: 'string', pattern: '^[0-9]{10}
  const names = { verification: 'NotificationVerificationRequest', ticket: 'NotificationTicketRequest', cancellation: 'NotificationCancellationRequest' };
  const expectedHeaders = ['X-Internal-Source', 'X-Internal-Event-Id', 'X-Internal-Timestamp', 'X-Internal-Signature', 'X-Request-Id', 'X-Internal-Request-Id-Proof'].sort();
  function shape(documented, runtime) {
    assert.equal(documented.type, 'object');
    assert.equal(documented.additionalProperties, false);
    assert.deepEqual(Object.keys(documented.properties).sort(), Object.keys(runtime.properties).sort());
    assert.deepEqual([...documented.required].sort(), [...runtime.required].sort());
  }
  for (const [kind, contract] of Object.entries(notificationContracts)) {
    const op = spec.paths[contract.path].post;
    assert.ok(op.description.includes(contract.scope));
    assert.deepEqual(op.security, [{ internalApiKey: [], internalServiceToken: [] }]);
    assert.deepEqual(op.parameters.filter(p => p.in === 'header' && p.required).map(p => p.name).sort(), expectedHeaders);
    assert.equal(op.requestBody.required, true);
    assert.equal(op.requestBody.content['application/json'].schema.$ref, '#/components/schemas/' + names[kind]);
    assert.deepEqual(Object.keys(op.responses).sort(), ['202','400','401','409','413','415','429','500','503'].sort());
    assert.equal(op.responses['202'].content['application/json'].schema.$ref, '#/components/schemas/NotificationAccepted');
    for (const [status, response] of Object.entries(op.responses)) {
      assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
      if (status !== '202') assert.equal(response.content['application/json'].schema.$ref, '#/components/schemas/ErrorResponse');
    }
    const runtime = z.toJSONSchema(contract.schema, { io: 'input' });
    const documented = component(names[kind]);
    shape(documented, runtime);
    if (kind === 'ticket') {
      shape(component('NotificationTicketItem'), runtime.properties.tickets.items);
      assert.equal(documented.properties.tickets.minItems, runtime.properties.tickets.minItems);
      assert.equal(documented.properties.tickets.maxItems, runtime.properties.tickets.maxItems);
    }
  }
  const verification = component('NotificationVerificationRequest').properties;
  assert.deepEqual(verification.purpose.enum, ['registration', 'ticket-lookup']);
  assert.equal(verification.purpose.default, 'registration');
  assert.equal(verification.expiresAt.format, 'date-time');
  assert.equal(verification.verificationCode.pattern, '^[0-9]{6}$');
  const ticket = component('NotificationTicketItem');
  assert.deepEqual(ticket.properties.status.enum, ['valid', 'used', 'cancelled']);
  assert.equal(ticket.properties.qrCodePayload.pattern, '^ctk_v1_[A-Za-z0-9_-]{43}$');
  assert.equal(ticket.properties.manualCode.pattern, '^ctm_v1_[0-9a-f]{32}$');
  assert.deepEqual(ticket.allOf[0].then.required, ['qrCodePayload']);
  assert.deepEqual(ticket.allOf[0].else.properties, { qrCodePayload: { type: 'null' }, manualCode: { type: 'null' } });
  assert.equal(component('NotificationCancellationRequest').properties.refundAmountVnd.maximum, Number.MAX_SAFE_INTEGER);
  assert.equal(component('NotificationAccepted').properties.accepted.const, true);
});

test('recovery worker prevents overlap, stops new work and drains active work', async () => {
  let tick, release, calls = 0, cancelled = 0;
  const timer = { unref() {} };
  const worker = createRecoveryWorker({
    recover() { calls++; return new Promise(resolve => { release = resolve; }); },
    onError() { assert.fail('Unexpected recovery error'); },
    schedule(callback, ms) { assert.equal(ms, 5000); tick = callback; return timer; },
    cancel(value) { assert.equal(value, timer); cancelled++; },
  });
  tick();
  tick();
  await Promise.resolve();
  assert.equal(calls, 1);
  worker.stop();
  worker.stop();
  let drained = false;
  const pending = worker.drain().then(() => { drained = true; });
  await Promise.resolve();
  assert.equal(drained, false);
  tick();
  release();
  await pending;
  tick();
  assert.deepEqual({ calls, cancelled, drained }, { calls: 1, cancelled: 1, drained: true });
});

test('recovery worker reports a failed tick and allows later ticks before stop', async () => {
  let tick, calls = 0;
  const errors = [];
  const worker = createRecoveryWorker({
    recover() { calls++; if (calls === 1) throw new Error('synthetic'); },
    onError(error) { errors.push(error.message); },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  await worker.drain();
  assert.equal(calls, 2);
  assert.deepEqual(errors, ['synthetic']);
});

test('Core shutdown stops recovery, drains every active task and closes database only once', async () => {
  const events = [];
  let releaseWorker;
  const worker = {
    stop() { events.push('stop'); },
    drain() { events.push('worker-drain'); return new Promise(resolve => { releaseWorker = resolve; }); },
  };
  const shutdown = createCoreShutdown({
    server: { close(callback) { events.push('close'); callback(); }, closeIdleConnections() { events.push('idle'); } },
    delivery: { async drain() { events.push('delivery-drain'); throw new Error('synthetic drain failure'); } },
    workers: [worker],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  const rejected = assert.rejects(first, /synthetic drain failure/);
  assert.equal(shutdown('SIGINT'), first);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain']);
  releaseWorker();
  await rejected;
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain', 'db', 'error']);
});

test('recovery worker rejects invalid timer configurations and awaits async error reporting', async () => {
  const config = { recover() {}, onError() {} };
  for (const intervalMs of [0, -1, 0.5, 2147483648]) {
    assert.throws(() => createRecoveryWorker({ ...config, intervalMs }), /Invalid recovery worker/);
  }
  assert.throws(() => createRecoveryWorker({ ...config, schedule: null }), /Invalid recovery worker/);
  let tick, release, reports = 0, calls = 0;
  const worker = createRecoveryWorker({
    recover() { calls++; throw new Error('synthetic'); },
    async onError() {
      reports++;
      await new Promise(resolve => { release = resolve; });
      throw new Error('synthetic reporter error');
    },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  let settled = false;
  const drained = worker.drain().then(() => { settled = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false);
  } finally { release(); }
  await drained;
  assert.equal(settled, true);
  assert.deepEqual({ reports, calls }, { reports: 1, calls: 1 });
});

test('shutdown attempts every stop and waits for active recovery even if one stop fails', async () => {
  const events = [];
  let release;
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [
      { stop() { events.push('stop1'); throw new Error('synthetic stop failure'); },
        drain() { events.push('drain1'); return new Promise(resolve => { release = resolve; }); } },
      { stop() { events.push('stop2'); }, async drain() { events.push('drain2'); } },
    ],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic stop failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2']);
  release();
  await rejected;
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2','db','error']);
});

test('shutdown reports HTTP close failure, drains admitted tasks and leaves DB available', async () => {
  const events = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { cb(new Error('synthetic HTTP close failure')); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [{ stop() { events.push('stop'); }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  await assert.rejects(first, /synthetic HTTP close failure/);
  assert.equal(shutdown('SIGINT'), first);
  assert.deepEqual(events, ['stop','delivery','worker','error']);
});

test('shutdown waits for HTTP close callback even if closing idle connections throws', async () => {
  const events = [];
  let closed;
  const shutdown = createCoreShutdown({
    server: { close(cb) { closed = cb; }, closeIdleConnections() { throw new Error('synthetic idle failure'); } },
    delivery: { async drain() { events.push('delivery'); } },
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic idle failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, []);
  closed();
  await rejected;
  assert.deepEqual(events, ['delivery','db','error']);
});

test('real HTTP shutdown waits for an active request and independent recovery worker', { timeout: 5000 }, async () => {
  const events = [];
  let tick, releaseRequest, releaseRecovery, entered;
  const requestEntered = new Promise(resolve => { entered = resolve; });
  const requestGate = new Promise(resolve => { releaseRequest = resolve; });
  const recoveryGate = new Promise(resolve => { releaseRecovery = resolve; });
  const worker = createRecoveryWorker({
    async recover() { events.push('recover'); await recoveryGate; events.push('recovered'); },
    onError(error) { throw error; },
    schedule(callback) { tick = callback; return {}; },
    cancel() { events.push('stop'); },
  });
  const server = createServer((_req, res) => {
    entered();
    void requestGate.then(() => {
      events.push('request-finished');
      res.end('ok');
    });
  });
  server.listen(0, '127.0.0.1');
  let response;
  try {
    await once(server, 'listening');
    tick();
    response = fetch('http://127.0.0.1:' + server.address().port, { headers: { Connection: 'close' } });
    // Register a rejection handler immediately for cleanup on test failure.
    void response.catch(() => {});
    await requestEntered;
    const shutdown = createCoreShutdown({
      server,
      delivery: { async drain() { events.push('delivery'); } },
      workers: [worker],
      database: { async destroy() { events.push('db'); } },
      logger: { info() {}, error() {} },
    });
    const first = shutdown('SIGTERM');
    void first.catch(() => {});
    assert.equal(shutdown('SIGINT'), first);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ['recover','stop']);
    releaseRequest();
    assert.equal(await (await response).text(), 'ok');
    assert.ok(!events.includes('db'));
    releaseRecovery();
    await first;
    assert.ok(events.indexOf('request-finished') < events.indexOf('delivery'));
    assert.ok(events.indexOf('delivery') < events.indexOf('db'));
    assert.ok(events.indexOf('recovered') < events.indexOf('db'));
    assert.equal(events.filter(event => event === 'db').length, 1);
    assert.equal(server.listening, false);
  } finally {
    releaseRequest();
    releaseRecovery();
    await worker.drain();
    server.closeAllConnections?.();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await response?.catch(() => {});
  }
});

test('recovery worker tolerates a scheduler with no timer handle', async () => {
  for (const timer of [undefined, null]) {
    let tick, calls = 0, cancelled = 0;
    const worker = createRecoveryWorker({
      recover() { calls++; }, onError() { assert.fail('Unexpected recovery error'); },
      schedule(callback) { tick = callback; return timer; },
      cancel(value) { assert.equal(value, timer); cancelled++; },
    });
    tick();
    await worker.drain();
    tick();
    assert.deepEqual({ calls, cancelled }, { calls: 1, cancelled: 1 });
  }
});

test('shutdown aggregates multiple failures, drains every task and logs only safe metadata', async () => {
  const stopFailure = new Error('synthetic stop failure');
  const idleFailure = new Error('synthetic idle failure');
  const drainFailure = new Error('synthetic drain failure');
  const events = [], logs = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); }, closeIdleConnections() { throw idleFailure; } },
    delivery: { async drain() { events.push('delivery'); throw drainFailure; } },
    workers: [{ stop() { throw stopFailure; }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error(value) { logs.push(value); } },
  });
  await assert.rejects(shutdown('SIGTERM'), error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [stopFailure, idleFailure, drainFailure]);
    return true;
  });
  assert.deepEqual(events, ['close', 'delivery', 'worker', 'db']);
  assert.deepEqual(logs, [{ event: 'server_shutdown_failed', httpClosed: true, failureCount: 3 }]);
});
 },
    'X-Internal-Signature': { type: 'string', pattern: '^[a-f0-9]{64}
  const names = { verification: 'NotificationVerificationRequest', ticket: 'NotificationTicketRequest', cancellation: 'NotificationCancellationRequest' };
  const expectedHeaders = ['X-Internal-Source', 'X-Internal-Event-Id', 'X-Internal-Timestamp', 'X-Internal-Signature', 'X-Request-Id', 'X-Internal-Request-Id-Proof'].sort();
  function shape(documented, runtime) {
    assert.equal(documented.type, 'object');
    assert.equal(documented.additionalProperties, false);
    assert.deepEqual(Object.keys(documented.properties).sort(), Object.keys(runtime.properties).sort());
    assert.deepEqual([...documented.required].sort(), [...runtime.required].sort());
  }
  for (const [kind, contract] of Object.entries(notificationContracts)) {
    const op = spec.paths[contract.path].post;
    assert.ok(op.description.includes(contract.scope));
    assert.deepEqual(op.security, [{ internalApiKey: [], internalServiceToken: [] }]);
    assert.deepEqual(op.parameters.filter(p => p.in === 'header' && p.required).map(p => p.name).sort(), expectedHeaders);
    assert.equal(op.requestBody.required, true);
    assert.equal(op.requestBody.content['application/json'].schema.$ref, '#/components/schemas/' + names[kind]);
    assert.deepEqual(Object.keys(op.responses).sort(), ['202','400','401','409','413','415','429','500','503'].sort());
    assert.equal(op.responses['202'].content['application/json'].schema.$ref, '#/components/schemas/NotificationAccepted');
    for (const [status, response] of Object.entries(op.responses)) {
      assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
      if (status !== '202') assert.equal(response.content['application/json'].schema.$ref, '#/components/schemas/ErrorResponse');
    }
    const runtime = z.toJSONSchema(contract.schema, { io: 'input' });
    const documented = component(names[kind]);
    shape(documented, runtime);
    if (kind === 'ticket') {
      shape(component('NotificationTicketItem'), runtime.properties.tickets.items);
      assert.equal(documented.properties.tickets.minItems, runtime.properties.tickets.minItems);
      assert.equal(documented.properties.tickets.maxItems, runtime.properties.tickets.maxItems);
    }
  }
  const verification = component('NotificationVerificationRequest').properties;
  assert.deepEqual(verification.purpose.enum, ['registration', 'ticket-lookup']);
  assert.equal(verification.purpose.default, 'registration');
  assert.equal(verification.expiresAt.format, 'date-time');
  assert.equal(verification.verificationCode.pattern, '^[0-9]{6}$');
  const ticket = component('NotificationTicketItem');
  assert.deepEqual(ticket.properties.status.enum, ['valid', 'used', 'cancelled']);
  assert.equal(ticket.properties.qrCodePayload.pattern, '^ctk_v1_[A-Za-z0-9_-]{43}$');
  assert.equal(ticket.properties.manualCode.pattern, '^ctm_v1_[0-9a-f]{32}$');
  assert.deepEqual(ticket.allOf[0].then.required, ['qrCodePayload']);
  assert.deepEqual(ticket.allOf[0].else.properties, { qrCodePayload: { type: 'null' }, manualCode: { type: 'null' } });
  assert.equal(component('NotificationCancellationRequest').properties.refundAmountVnd.maximum, Number.MAX_SAFE_INTEGER);
  assert.equal(component('NotificationAccepted').properties.accepted.const, true);
});

test('recovery worker prevents overlap, stops new work and drains active work', async () => {
  let tick, release, calls = 0, cancelled = 0;
  const timer = { unref() {} };
  const worker = createRecoveryWorker({
    recover() { calls++; return new Promise(resolve => { release = resolve; }); },
    onError() { assert.fail('Unexpected recovery error'); },
    schedule(callback, ms) { assert.equal(ms, 5000); tick = callback; return timer; },
    cancel(value) { assert.equal(value, timer); cancelled++; },
  });
  tick();
  tick();
  await Promise.resolve();
  assert.equal(calls, 1);
  worker.stop();
  worker.stop();
  let drained = false;
  const pending = worker.drain().then(() => { drained = true; });
  await Promise.resolve();
  assert.equal(drained, false);
  tick();
  release();
  await pending;
  tick();
  assert.deepEqual({ calls, cancelled, drained }, { calls: 1, cancelled: 1, drained: true });
});

test('recovery worker reports a failed tick and allows later ticks before stop', async () => {
  let tick, calls = 0;
  const errors = [];
  const worker = createRecoveryWorker({
    recover() { calls++; if (calls === 1) throw new Error('synthetic'); },
    onError(error) { errors.push(error.message); },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  await worker.drain();
  assert.equal(calls, 2);
  assert.deepEqual(errors, ['synthetic']);
});

test('Core shutdown stops recovery, drains every active task and closes database only once', async () => {
  const events = [];
  let releaseWorker;
  const worker = {
    stop() { events.push('stop'); },
    drain() { events.push('worker-drain'); return new Promise(resolve => { releaseWorker = resolve; }); },
  };
  const shutdown = createCoreShutdown({
    server: { close(callback) { events.push('close'); callback(); }, closeIdleConnections() { events.push('idle'); } },
    delivery: { async drain() { events.push('delivery-drain'); throw new Error('synthetic drain failure'); } },
    workers: [worker],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  const rejected = assert.rejects(first, /synthetic drain failure/);
  assert.equal(shutdown('SIGINT'), first);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain']);
  releaseWorker();
  await rejected;
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain', 'db', 'error']);
});

test('recovery worker rejects invalid timer configurations and awaits async error reporting', async () => {
  const config = { recover() {}, onError() {} };
  for (const intervalMs of [0, -1, 0.5, 2147483648]) {
    assert.throws(() => createRecoveryWorker({ ...config, intervalMs }), /Invalid recovery worker/);
  }
  assert.throws(() => createRecoveryWorker({ ...config, schedule: null }), /Invalid recovery worker/);
  let tick, release, reports = 0, calls = 0;
  const worker = createRecoveryWorker({
    recover() { calls++; throw new Error('synthetic'); },
    async onError() {
      reports++;
      await new Promise(resolve => { release = resolve; });
      throw new Error('synthetic reporter error');
    },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  let settled = false;
  const drained = worker.drain().then(() => { settled = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false);
  } finally { release(); }
  await drained;
  assert.equal(settled, true);
  assert.deepEqual({ reports, calls }, { reports: 1, calls: 1 });
});

test('shutdown attempts every stop and waits for active recovery even if one stop fails', async () => {
  const events = [];
  let release;
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [
      { stop() { events.push('stop1'); throw new Error('synthetic stop failure'); },
        drain() { events.push('drain1'); return new Promise(resolve => { release = resolve; }); } },
      { stop() { events.push('stop2'); }, async drain() { events.push('drain2'); } },
    ],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic stop failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2']);
  release();
  await rejected;
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2','db','error']);
});

test('shutdown reports HTTP close failure, drains admitted tasks and leaves DB available', async () => {
  const events = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { cb(new Error('synthetic HTTP close failure')); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [{ stop() { events.push('stop'); }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  await assert.rejects(first, /synthetic HTTP close failure/);
  assert.equal(shutdown('SIGINT'), first);
  assert.deepEqual(events, ['stop','delivery','worker','error']);
});

test('shutdown waits for HTTP close callback even if closing idle connections throws', async () => {
  const events = [];
  let closed;
  const shutdown = createCoreShutdown({
    server: { close(cb) { closed = cb; }, closeIdleConnections() { throw new Error('synthetic idle failure'); } },
    delivery: { async drain() { events.push('delivery'); } },
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic idle failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, []);
  closed();
  await rejected;
  assert.deepEqual(events, ['delivery','db','error']);
});

test('real HTTP shutdown waits for an active request and independent recovery worker', { timeout: 5000 }, async () => {
  const events = [];
  let tick, releaseRequest, releaseRecovery, entered;
  const requestEntered = new Promise(resolve => { entered = resolve; });
  const requestGate = new Promise(resolve => { releaseRequest = resolve; });
  const recoveryGate = new Promise(resolve => { releaseRecovery = resolve; });
  const worker = createRecoveryWorker({
    async recover() { events.push('recover'); await recoveryGate; events.push('recovered'); },
    onError(error) { throw error; },
    schedule(callback) { tick = callback; return {}; },
    cancel() { events.push('stop'); },
  });
  const server = createServer((_req, res) => {
    entered();
    void requestGate.then(() => {
      events.push('request-finished');
      res.end('ok');
    });
  });
  server.listen(0, '127.0.0.1');
  let response;
  try {
    await once(server, 'listening');
    tick();
    response = fetch('http://127.0.0.1:' + server.address().port, { headers: { Connection: 'close' } });
    // Register a rejection handler immediately for cleanup on test failure.
    void response.catch(() => {});
    await requestEntered;
    const shutdown = createCoreShutdown({
      server,
      delivery: { async drain() { events.push('delivery'); } },
      workers: [worker],
      database: { async destroy() { events.push('db'); } },
      logger: { info() {}, error() {} },
    });
    const first = shutdown('SIGTERM');
    void first.catch(() => {});
    assert.equal(shutdown('SIGINT'), first);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ['recover','stop']);
    releaseRequest();
    assert.equal(await (await response).text(), 'ok');
    assert.ok(!events.includes('db'));
    releaseRecovery();
    await first;
    assert.ok(events.indexOf('request-finished') < events.indexOf('delivery'));
    assert.ok(events.indexOf('delivery') < events.indexOf('db'));
    assert.ok(events.indexOf('recovered') < events.indexOf('db'));
    assert.equal(events.filter(event => event === 'db').length, 1);
    assert.equal(server.listening, false);
  } finally {
    releaseRequest();
    releaseRecovery();
    await worker.drain();
    server.closeAllConnections?.();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await response?.catch(() => {});
  }
});

test('recovery worker tolerates a scheduler with no timer handle', async () => {
  for (const timer of [undefined, null]) {
    let tick, calls = 0, cancelled = 0;
    const worker = createRecoveryWorker({
      recover() { calls++; }, onError() { assert.fail('Unexpected recovery error'); },
      schedule(callback) { tick = callback; return timer; },
      cancel(value) { assert.equal(value, timer); cancelled++; },
    });
    tick();
    await worker.drain();
    tick();
    assert.deepEqual({ calls, cancelled }, { calls: 1, cancelled: 1 });
  }
});

test('shutdown aggregates multiple failures, drains every task and logs only safe metadata', async () => {
  const stopFailure = new Error('synthetic stop failure');
  const idleFailure = new Error('synthetic idle failure');
  const drainFailure = new Error('synthetic drain failure');
  const events = [], logs = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); }, closeIdleConnections() { throw idleFailure; } },
    delivery: { async drain() { events.push('delivery'); throw drainFailure; } },
    workers: [{ stop() { throw stopFailure; }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error(value) { logs.push(value); } },
  });
  await assert.rejects(shutdown('SIGTERM'), error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [stopFailure, idleFailure, drainFailure]);
    return true;
  });
  assert.deepEqual(events, ['close', 'delivery', 'worker', 'db']);
  assert.deepEqual(logs, [{ event: 'server_shutdown_failed', httpClosed: true, failureCount: 3 }]);
});
 },
    'X-Request-Id': { type: 'string', format: 'uuid', pattern: uuidPattern },
    'X-Internal-Request-Id-Proof': { type: 'string', pattern: '^[a-f0-9]{64}
  const names = { verification: 'NotificationVerificationRequest', ticket: 'NotificationTicketRequest', cancellation: 'NotificationCancellationRequest' };
  const expectedHeaders = ['X-Internal-Source', 'X-Internal-Event-Id', 'X-Internal-Timestamp', 'X-Internal-Signature', 'X-Request-Id', 'X-Internal-Request-Id-Proof'].sort();
  function shape(documented, runtime) {
    assert.equal(documented.type, 'object');
    assert.equal(documented.additionalProperties, false);
    assert.deepEqual(Object.keys(documented.properties).sort(), Object.keys(runtime.properties).sort());
    assert.deepEqual([...documented.required].sort(), [...runtime.required].sort());
  }
  for (const [kind, contract] of Object.entries(notificationContracts)) {
    const op = spec.paths[contract.path].post;
    assert.ok(op.description.includes(contract.scope));
    assert.deepEqual(op.security, [{ internalApiKey: [], internalServiceToken: [] }]);
    assert.deepEqual(op.parameters.filter(p => p.in === 'header' && p.required).map(p => p.name).sort(), expectedHeaders);
    assert.equal(op.requestBody.required, true);
    assert.equal(op.requestBody.content['application/json'].schema.$ref, '#/components/schemas/' + names[kind]);
    assert.deepEqual(Object.keys(op.responses).sort(), ['202','400','401','409','413','415','429','500','503'].sort());
    assert.equal(op.responses['202'].content['application/json'].schema.$ref, '#/components/schemas/NotificationAccepted');
    for (const [status, response] of Object.entries(op.responses)) {
      assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
      if (status !== '202') assert.equal(response.content['application/json'].schema.$ref, '#/components/schemas/ErrorResponse');
    }
    const runtime = z.toJSONSchema(contract.schema, { io: 'input' });
    const documented = component(names[kind]);
    shape(documented, runtime);
    if (kind === 'ticket') {
      shape(component('NotificationTicketItem'), runtime.properties.tickets.items);
      assert.equal(documented.properties.tickets.minItems, runtime.properties.tickets.minItems);
      assert.equal(documented.properties.tickets.maxItems, runtime.properties.tickets.maxItems);
    }
  }
  const verification = component('NotificationVerificationRequest').properties;
  assert.deepEqual(verification.purpose.enum, ['registration', 'ticket-lookup']);
  assert.equal(verification.purpose.default, 'registration');
  assert.equal(verification.expiresAt.format, 'date-time');
  assert.equal(verification.verificationCode.pattern, '^[0-9]{6}$');
  const ticket = component('NotificationTicketItem');
  assert.deepEqual(ticket.properties.status.enum, ['valid', 'used', 'cancelled']);
  assert.equal(ticket.properties.qrCodePayload.pattern, '^ctk_v1_[A-Za-z0-9_-]{43}$');
  assert.equal(ticket.properties.manualCode.pattern, '^ctm_v1_[0-9a-f]{32}$');
  assert.deepEqual(ticket.allOf[0].then.required, ['qrCodePayload']);
  assert.deepEqual(ticket.allOf[0].else.properties, { qrCodePayload: { type: 'null' }, manualCode: { type: 'null' } });
  assert.equal(component('NotificationCancellationRequest').properties.refundAmountVnd.maximum, Number.MAX_SAFE_INTEGER);
  assert.equal(component('NotificationAccepted').properties.accepted.const, true);
});

test('recovery worker prevents overlap, stops new work and drains active work', async () => {
  let tick, release, calls = 0, cancelled = 0;
  const timer = { unref() {} };
  const worker = createRecoveryWorker({
    recover() { calls++; return new Promise(resolve => { release = resolve; }); },
    onError() { assert.fail('Unexpected recovery error'); },
    schedule(callback, ms) { assert.equal(ms, 5000); tick = callback; return timer; },
    cancel(value) { assert.equal(value, timer); cancelled++; },
  });
  tick();
  tick();
  await Promise.resolve();
  assert.equal(calls, 1);
  worker.stop();
  worker.stop();
  let drained = false;
  const pending = worker.drain().then(() => { drained = true; });
  await Promise.resolve();
  assert.equal(drained, false);
  tick();
  release();
  await pending;
  tick();
  assert.deepEqual({ calls, cancelled, drained }, { calls: 1, cancelled: 1, drained: true });
});

test('recovery worker reports a failed tick and allows later ticks before stop', async () => {
  let tick, calls = 0;
  const errors = [];
  const worker = createRecoveryWorker({
    recover() { calls++; if (calls === 1) throw new Error('synthetic'); },
    onError(error) { errors.push(error.message); },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  await worker.drain();
  assert.equal(calls, 2);
  assert.deepEqual(errors, ['synthetic']);
});

test('Core shutdown stops recovery, drains every active task and closes database only once', async () => {
  const events = [];
  let releaseWorker;
  const worker = {
    stop() { events.push('stop'); },
    drain() { events.push('worker-drain'); return new Promise(resolve => { releaseWorker = resolve; }); },
  };
  const shutdown = createCoreShutdown({
    server: { close(callback) { events.push('close'); callback(); }, closeIdleConnections() { events.push('idle'); } },
    delivery: { async drain() { events.push('delivery-drain'); throw new Error('synthetic drain failure'); } },
    workers: [worker],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  const rejected = assert.rejects(first, /synthetic drain failure/);
  assert.equal(shutdown('SIGINT'), first);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain']);
  releaseWorker();
  await rejected;
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain', 'db', 'error']);
});

test('recovery worker rejects invalid timer configurations and awaits async error reporting', async () => {
  const config = { recover() {}, onError() {} };
  for (const intervalMs of [0, -1, 0.5, 2147483648]) {
    assert.throws(() => createRecoveryWorker({ ...config, intervalMs }), /Invalid recovery worker/);
  }
  assert.throws(() => createRecoveryWorker({ ...config, schedule: null }), /Invalid recovery worker/);
  let tick, release, reports = 0, calls = 0;
  const worker = createRecoveryWorker({
    recover() { calls++; throw new Error('synthetic'); },
    async onError() {
      reports++;
      await new Promise(resolve => { release = resolve; });
      throw new Error('synthetic reporter error');
    },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  let settled = false;
  const drained = worker.drain().then(() => { settled = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false);
  } finally { release(); }
  await drained;
  assert.equal(settled, true);
  assert.deepEqual({ reports, calls }, { reports: 1, calls: 1 });
});

test('shutdown attempts every stop and waits for active recovery even if one stop fails', async () => {
  const events = [];
  let release;
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [
      { stop() { events.push('stop1'); throw new Error('synthetic stop failure'); },
        drain() { events.push('drain1'); return new Promise(resolve => { release = resolve; }); } },
      { stop() { events.push('stop2'); }, async drain() { events.push('drain2'); } },
    ],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic stop failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2']);
  release();
  await rejected;
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2','db','error']);
});

test('shutdown reports HTTP close failure, drains admitted tasks and leaves DB available', async () => {
  const events = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { cb(new Error('synthetic HTTP close failure')); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [{ stop() { events.push('stop'); }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  await assert.rejects(first, /synthetic HTTP close failure/);
  assert.equal(shutdown('SIGINT'), first);
  assert.deepEqual(events, ['stop','delivery','worker','error']);
});

test('shutdown waits for HTTP close callback even if closing idle connections throws', async () => {
  const events = [];
  let closed;
  const shutdown = createCoreShutdown({
    server: { close(cb) { closed = cb; }, closeIdleConnections() { throw new Error('synthetic idle failure'); } },
    delivery: { async drain() { events.push('delivery'); } },
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic idle failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, []);
  closed();
  await rejected;
  assert.deepEqual(events, ['delivery','db','error']);
});

test('real HTTP shutdown waits for an active request and independent recovery worker', { timeout: 5000 }, async () => {
  const events = [];
  let tick, releaseRequest, releaseRecovery, entered;
  const requestEntered = new Promise(resolve => { entered = resolve; });
  const requestGate = new Promise(resolve => { releaseRequest = resolve; });
  const recoveryGate = new Promise(resolve => { releaseRecovery = resolve; });
  const worker = createRecoveryWorker({
    async recover() { events.push('recover'); await recoveryGate; events.push('recovered'); },
    onError(error) { throw error; },
    schedule(callback) { tick = callback; return {}; },
    cancel() { events.push('stop'); },
  });
  const server = createServer((_req, res) => {
    entered();
    void requestGate.then(() => {
      events.push('request-finished');
      res.end('ok');
    });
  });
  server.listen(0, '127.0.0.1');
  let response;
  try {
    await once(server, 'listening');
    tick();
    response = fetch('http://127.0.0.1:' + server.address().port, { headers: { Connection: 'close' } });
    // Register a rejection handler immediately for cleanup on test failure.
    void response.catch(() => {});
    await requestEntered;
    const shutdown = createCoreShutdown({
      server,
      delivery: { async drain() { events.push('delivery'); } },
      workers: [worker],
      database: { async destroy() { events.push('db'); } },
      logger: { info() {}, error() {} },
    });
    const first = shutdown('SIGTERM');
    void first.catch(() => {});
    assert.equal(shutdown('SIGINT'), first);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ['recover','stop']);
    releaseRequest();
    assert.equal(await (await response).text(), 'ok');
    assert.ok(!events.includes('db'));
    releaseRecovery();
    await first;
    assert.ok(events.indexOf('request-finished') < events.indexOf('delivery'));
    assert.ok(events.indexOf('delivery') < events.indexOf('db'));
    assert.ok(events.indexOf('recovered') < events.indexOf('db'));
    assert.equal(events.filter(event => event === 'db').length, 1);
    assert.equal(server.listening, false);
  } finally {
    releaseRequest();
    releaseRecovery();
    await worker.drain();
    server.closeAllConnections?.();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await response?.catch(() => {});
  }
});

test('recovery worker tolerates a scheduler with no timer handle', async () => {
  for (const timer of [undefined, null]) {
    let tick, calls = 0, cancelled = 0;
    const worker = createRecoveryWorker({
      recover() { calls++; }, onError() { assert.fail('Unexpected recovery error'); },
      schedule(callback) { tick = callback; return timer; },
      cancel(value) { assert.equal(value, timer); cancelled++; },
    });
    tick();
    await worker.drain();
    tick();
    assert.deepEqual({ calls, cancelled }, { calls: 1, cancelled: 1 });
  }
});

test('shutdown aggregates multiple failures, drains every task and logs only safe metadata', async () => {
  const stopFailure = new Error('synthetic stop failure');
  const idleFailure = new Error('synthetic idle failure');
  const drainFailure = new Error('synthetic drain failure');
  const events = [], logs = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); }, closeIdleConnections() { throw idleFailure; } },
    delivery: { async drain() { events.push('delivery'); throw drainFailure; } },
    workers: [{ stop() { throw stopFailure; }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error(value) { logs.push(value); } },
  });
  await assert.rejects(shutdown('SIGTERM'), error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [stopFailure, idleFailure, drainFailure]);
    return true;
  });
  assert.deepEqual(events, ['close', 'delivery', 'worker', 'db']);
  assert.deepEqual(logs, [{ event: 'server_shutdown_failed', httpClosed: true, failureCount: 3 }]);
});
 },
  };
  const names = { verification: 'NotificationVerificationRequest', ticket: 'NotificationTicketRequest', cancellation: 'NotificationCancellationRequest' };
  const expectedHeaders = ['X-Internal-Source', 'X-Internal-Event-Id', 'X-Internal-Timestamp', 'X-Internal-Signature', 'X-Request-Id', 'X-Internal-Request-Id-Proof'].sort();
  function shape(documented, runtime) {
    assert.equal(documented.type, 'object');
    assert.equal(documented.additionalProperties, false);
    assert.deepEqual(Object.keys(documented.properties).sort(), Object.keys(runtime.properties).sort());
    assert.deepEqual([...documented.required].sort(), [...runtime.required].sort());
  }
  for (const [kind, contract] of Object.entries(notificationContracts)) {
    const op = spec.paths[contract.path].post;
    assert.ok(op.description.includes(contract.scope));
    assert.deepEqual(op.security, [{ internalApiKey: [], internalServiceToken: [] }]);
    assert.deepEqual(op.parameters.filter(p => p.in === 'header' && p.required).map(p => p.name).sort(), expectedHeaders);
    assert.equal(op.requestBody.required, true);
    assert.equal(op.requestBody.content['application/json'].schema.$ref, '#/components/schemas/' + names[kind]);
    assert.deepEqual(Object.keys(op.responses).sort(), ['202','400','401','409','413','415','429','500','503'].sort());
    assert.equal(op.responses['202'].content['application/json'].schema.$ref, '#/components/schemas/NotificationAccepted');
    for (const [status, response] of Object.entries(op.responses)) {
      assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
      if (status !== '202') assert.equal(response.content['application/json'].schema.$ref, '#/components/schemas/ErrorResponse');
    }
    const runtime = z.toJSONSchema(contract.schema, { io: 'input' });
    const documented = component(names[kind]);
    shape(documented, runtime);
    if (kind === 'ticket') {
      shape(component('NotificationTicketItem'), runtime.properties.tickets.items);
      assert.equal(documented.properties.tickets.minItems, runtime.properties.tickets.minItems);
      assert.equal(documented.properties.tickets.maxItems, runtime.properties.tickets.maxItems);
    }
  }
  const verification = component('NotificationVerificationRequest').properties;
  assert.deepEqual(verification.purpose.enum, ['registration', 'ticket-lookup']);
  assert.equal(verification.purpose.default, 'registration');
  assert.equal(verification.expiresAt.format, 'date-time');
  assert.equal(verification.verificationCode.pattern, '^[0-9]{6}$');
  const ticket = component('NotificationTicketItem');
  assert.deepEqual(ticket.properties.status.enum, ['valid', 'used', 'cancelled']);
  assert.equal(ticket.properties.qrCodePayload.pattern, '^ctk_v1_[A-Za-z0-9_-]{43}$');
  assert.equal(ticket.properties.manualCode.pattern, '^ctm_v1_[0-9a-f]{32}$');
  assert.deepEqual(ticket.allOf[0].then.required, ['qrCodePayload']);
  assert.deepEqual(ticket.allOf[0].else.properties, { qrCodePayload: { type: 'null' }, manualCode: { type: 'null' } });
  assert.equal(component('NotificationCancellationRequest').properties.refundAmountVnd.maximum, Number.MAX_SAFE_INTEGER);
  assert.equal(component('NotificationAccepted').properties.accepted.const, true);
});

test('recovery worker prevents overlap, stops new work and drains active work', async () => {
  let tick, release, calls = 0, cancelled = 0;
  const timer = { unref() {} };
  const worker = createRecoveryWorker({
    recover() { calls++; return new Promise(resolve => { release = resolve; }); },
    onError() { assert.fail('Unexpected recovery error'); },
    schedule(callback, ms) { assert.equal(ms, 5000); tick = callback; return timer; },
    cancel(value) { assert.equal(value, timer); cancelled++; },
  });
  tick();
  tick();
  await Promise.resolve();
  assert.equal(calls, 1);
  worker.stop();
  worker.stop();
  let drained = false;
  const pending = worker.drain().then(() => { drained = true; });
  await Promise.resolve();
  assert.equal(drained, false);
  tick();
  release();
  await pending;
  tick();
  assert.deepEqual({ calls, cancelled, drained }, { calls: 1, cancelled: 1, drained: true });
});

test('recovery worker reports a failed tick and allows later ticks before stop', async () => {
  let tick, calls = 0;
  const errors = [];
  const worker = createRecoveryWorker({
    recover() { calls++; if (calls === 1) throw new Error('synthetic'); },
    onError(error) { errors.push(error.message); },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  await worker.drain();
  assert.equal(calls, 2);
  assert.deepEqual(errors, ['synthetic']);
});

test('Core shutdown stops recovery, drains every active task and closes database only once', async () => {
  const events = [];
  let releaseWorker;
  const worker = {
    stop() { events.push('stop'); },
    drain() { events.push('worker-drain'); return new Promise(resolve => { releaseWorker = resolve; }); },
  };
  const shutdown = createCoreShutdown({
    server: { close(callback) { events.push('close'); callback(); }, closeIdleConnections() { events.push('idle'); } },
    delivery: { async drain() { events.push('delivery-drain'); throw new Error('synthetic drain failure'); } },
    workers: [worker],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  const rejected = assert.rejects(first, /synthetic drain failure/);
  assert.equal(shutdown('SIGINT'), first);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain']);
  releaseWorker();
  await rejected;
  assert.deepEqual(events, ['stop', 'close', 'idle', 'delivery-drain', 'worker-drain', 'db', 'error']);
});

test('recovery worker rejects invalid timer configurations and awaits async error reporting', async () => {
  const config = { recover() {}, onError() {} };
  for (const intervalMs of [0, -1, 0.5, 2147483648]) {
    assert.throws(() => createRecoveryWorker({ ...config, intervalMs }), /Invalid recovery worker/);
  }
  assert.throws(() => createRecoveryWorker({ ...config, schedule: null }), /Invalid recovery worker/);
  let tick, release, reports = 0, calls = 0;
  const worker = createRecoveryWorker({
    recover() { calls++; throw new Error('synthetic'); },
    async onError() {
      reports++;
      await new Promise(resolve => { release = resolve; });
      throw new Error('synthetic reporter error');
    },
    schedule(callback) { tick = callback; return {}; },
    cancel() {},
  });
  tick();
  await new Promise(resolve => setImmediate(resolve));
  tick();
  let settled = false;
  const drained = worker.drain().then(() => { settled = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false);
  } finally { release(); }
  await drained;
  assert.equal(settled, true);
  assert.deepEqual({ reports, calls }, { reports: 1, calls: 1 });
});

test('shutdown attempts every stop and waits for active recovery even if one stop fails', async () => {
  const events = [];
  let release;
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [
      { stop() { events.push('stop1'); throw new Error('synthetic stop failure'); },
        drain() { events.push('drain1'); return new Promise(resolve => { release = resolve; }); } },
      { stop() { events.push('stop2'); }, async drain() { events.push('drain2'); } },
    ],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic stop failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2']);
  release();
  await rejected;
  assert.deepEqual(events, ['stop1','stop2','close','delivery','drain1','drain2','db','error']);
});

test('shutdown reports HTTP close failure, drains admitted tasks and leaves DB available', async () => {
  const events = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { cb(new Error('synthetic HTTP close failure')); } },
    delivery: { async drain() { events.push('delivery'); } },
    workers: [{ stop() { events.push('stop'); }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const first = shutdown('SIGTERM');
  await assert.rejects(first, /synthetic HTTP close failure/);
  assert.equal(shutdown('SIGINT'), first);
  assert.deepEqual(events, ['stop','delivery','worker','error']);
});

test('shutdown waits for HTTP close callback even if closing idle connections throws', async () => {
  const events = [];
  let closed;
  const shutdown = createCoreShutdown({
    server: { close(cb) { closed = cb; }, closeIdleConnections() { throw new Error('synthetic idle failure'); } },
    delivery: { async drain() { events.push('delivery'); } },
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error() { events.push('error'); } },
  });
  const rejected = assert.rejects(shutdown('SIGTERM'), /synthetic idle failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, []);
  closed();
  await rejected;
  assert.deepEqual(events, ['delivery','db','error']);
});

test('real HTTP shutdown waits for an active request and independent recovery worker', { timeout: 5000 }, async () => {
  const events = [];
  let tick, releaseRequest, releaseRecovery, entered;
  const requestEntered = new Promise(resolve => { entered = resolve; });
  const requestGate = new Promise(resolve => { releaseRequest = resolve; });
  const recoveryGate = new Promise(resolve => { releaseRecovery = resolve; });
  const worker = createRecoveryWorker({
    async recover() { events.push('recover'); await recoveryGate; events.push('recovered'); },
    onError(error) { throw error; },
    schedule(callback) { tick = callback; return {}; },
    cancel() { events.push('stop'); },
  });
  const server = createServer((_req, res) => {
    entered();
    void requestGate.then(() => {
      events.push('request-finished');
      res.end('ok');
    });
  });
  server.listen(0, '127.0.0.1');
  let response;
  try {
    await once(server, 'listening');
    tick();
    response = fetch('http://127.0.0.1:' + server.address().port, { headers: { Connection: 'close' } });
    // Register a rejection handler immediately for cleanup on test failure.
    void response.catch(() => {});
    await requestEntered;
    const shutdown = createCoreShutdown({
      server,
      delivery: { async drain() { events.push('delivery'); } },
      workers: [worker],
      database: { async destroy() { events.push('db'); } },
      logger: { info() {}, error() {} },
    });
    const first = shutdown('SIGTERM');
    void first.catch(() => {});
    assert.equal(shutdown('SIGINT'), first);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ['recover','stop']);
    releaseRequest();
    assert.equal(await (await response).text(), 'ok');
    assert.ok(!events.includes('db'));
    releaseRecovery();
    await first;
    assert.ok(events.indexOf('request-finished') < events.indexOf('delivery'));
    assert.ok(events.indexOf('delivery') < events.indexOf('db'));
    assert.ok(events.indexOf('recovered') < events.indexOf('db'));
    assert.equal(events.filter(event => event === 'db').length, 1);
    assert.equal(server.listening, false);
  } finally {
    releaseRequest();
    releaseRecovery();
    await worker.drain();
    server.closeAllConnections?.();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await response?.catch(() => {});
  }
});

test('recovery worker tolerates a scheduler with no timer handle', async () => {
  for (const timer of [undefined, null]) {
    let tick, calls = 0, cancelled = 0;
    const worker = createRecoveryWorker({
      recover() { calls++; }, onError() { assert.fail('Unexpected recovery error'); },
      schedule(callback) { tick = callback; return timer; },
      cancel(value) { assert.equal(value, timer); cancelled++; },
    });
    tick();
    await worker.drain();
    tick();
    assert.deepEqual({ calls, cancelled }, { calls: 1, cancelled: 1 });
  }
});

test('shutdown aggregates multiple failures, drains every task and logs only safe metadata', async () => {
  const stopFailure = new Error('synthetic stop failure');
  const idleFailure = new Error('synthetic idle failure');
  const drainFailure = new Error('synthetic drain failure');
  const events = [], logs = [];
  const shutdown = createCoreShutdown({
    server: { close(cb) { events.push('close'); cb(); }, closeIdleConnections() { throw idleFailure; } },
    delivery: { async drain() { events.push('delivery'); throw drainFailure; } },
    workers: [{ stop() { throw stopFailure; }, async drain() { events.push('worker'); } }],
    database: { async destroy() { events.push('db'); } },
    logger: { info() {}, error(value) { logs.push(value); } },
  });
  await assert.rejects(shutdown('SIGTERM'), error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [stopFailure, idleFailure, drainFailure]);
    return true;
  });
  assert.deepEqual(events, ['close', 'delivery', 'worker', 'db']);
  assert.deepEqual(logs, [{ event: 'server_shutdown_failed', httpClosed: true, failureCount: 3 }]);
});

test('recovery drain waits for admitted work even when cancelling timer throws', async () => {
  let tick, release, finished = false, calls = 0;
  const cancelError = new Error('synthetic cancellation failure');
  const worker = createRecoveryWorker({
    async recover() {
      calls++;
      await new Promise(resolve => { release = resolve; });
      finished = true;
    },
    onError() { assert.fail('Unexpected recovery error'); },
    schedule(callback) { tick = callback; return {}; },
    cancel() { throw cancelError; },
  });
  tick();
  await Promise.resolve();
  let settled = false;
  const drained = assert.rejects(worker.drain(), error => error === cancelError)
    .then(() => { settled = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false);
    assert.equal(finished, false);
    tick();
    assert.equal(calls, 1);
  } finally { release(); }
  await drained;
  assert.equal(finished, true);
  await worker.drain();
  tick();
  assert.equal(calls, 1);
});
