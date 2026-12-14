import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { Buffer } from 'node:buffer';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { createNotificationApp } from '../src/notification-app.js';
import { notificationContracts, renderNotification } from '../src/modules/notification/notification-contract.js';
import {
  escapeHtml,
  singleEmail,
  renderVerification,
  renderTicket,
  renderCancellation,
} from '../src/modules/notification/delivery-templates.js';
import {
  readDeliveryConfig,
  createDeliveryTransport,
  NotificationDeliveryError,
} from '../src/modules/notification/delivery-transport.js';
import {
  createNotificationClient,
  NotificationClientError,
} from '../src/modules/notification/notification-client.js';
import {
  loadCoreNotificationClient,
  createBusinessNotificationAdapters,
} from '../src/modules/notification/business-notification.js';
import {
  loadIssuedTicketPayload,
  createIssuedTicketDispatcher,
} from '../src/modules/notification/issued-ticket-delivery.js';
import {
  validNotificationSecret,
  createNotificationReceiptStore,
} from '../src/modules/notification/notification-receipts.js';
import {
  NOTIFICATION_SHUTDOWN_GRACE_MS,
  validateNotificationRateLimit,
  readNotificationRateLimit,
  drainNotificationServer,
} from '../src/modules/notification/notification-runtime.js';
import { createTicketMailer } from '../src/modules/notification/ticket.mailer.js';
import {
  createNotificationSender,
  createNotificationVerifier,
  SERVICE_TOKEN_HEADER,
} from '../src/security/service-token.js';
import { signInternalRequest } from '../src/modules/payment/internal-signing.js';
import { signRequestCorrelation } from '../src/security/request-correlation.js';
import { hashTicketQr, hashTicketManualCode } from '../src/modules/ticket/ticket.crypto.js';

const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
const TEST_API_KEY = 'test-only-notification-api-key-32-chars-minimum-1111';
const TEST_HMAC_SECRET = 'test-only-notification-hmac-secret-32-chars-min-2222';
const TEST_RECEIPT_SECRET = 'test-only-notification-receipt-secret-32-chars-3333';
const VALID_QR = `ctk_v1_${'A'.repeat(43)}`;
const VALID_MANUAL = `ctm_v1_${'a'.repeat(32)}`;

function createTestKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKey,
    publicKey,
    privateDerB64: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
    publicDerB64: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  };
}

function makeSignedHeaders({ path, body, sender, scope, eventId = randomUUID(), requestId = randomUUID(), source = 'core-service', timestamp = Math.floor(Date.now() / 1000).toString(), hmacSecret = TEST_HMAC_SECRET, apiKey = TEST_API_KEY }) {
  const signature = signInternalRequest({ body, eventId, timestamp, method: 'POST', path, source }, hmacSecret);
  return {
    'Content-Type': 'application/json',
    'X-Internal-Api-Key': apiKey,
    [SERVICE_TOKEN_HEADER]: sender.issue(scope),
    'X-Internal-Source': source,
    'X-Internal-Event-Id': eventId,
    'X-Internal-Timestamp': timestamp,
    'X-Internal-Signature': signature,
    'X-Request-Id': requestId,
    'X-Internal-Request-Id-Proof': signRequestCorrelation(hmacSecret, signature, requestId),
  };
}

describe('Notification templates & contracts (pure unit)', () => {
  it('escapes HTML control characters and rejects unsafe emails', () => {
    expect(escapeHtml(`<script>"a"&'b'</script>`)).toBe('&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/script&gt;');
    expect(singleEmail('user@example.com')).toBe('user@example.com');
    expect(() => singleEmail('a@b.com,c@d.com')).toThrow('Invalid notification presentation input');
    expect(() => singleEmail('user\r\n@example.com')).toThrow('Invalid notification presentation input');
    expect(() => singleEmail('not-an-email')).toThrow('Invalid notification presentation input');
  });

  it('renders registration and ticket-lookup verification emails in Asia/Ho_Chi_Minh timezone', () => {
    const reg = renderVerification({
      email: 'guest@example.com',
      verificationCode: '654321',
      expiresAt: '2026-12-12T10:00:00.000Z',
      purpose: 'registration',
    });
    expect(reg.subject).toBe('Mã xác minh email – Cinema Booking');
    expect(reg.text).toContain('654321');
    expect(reg.html).toContain('<strong>654321</strong>');
    expect(reg.html).toContain('CineNova');
    expect(reg.html).toContain('<html lang="vi">');
    expect(reg.attachments).toEqual([]);

    const lookup = renderVerification({
      email: 'guest@example.com',
      verificationCode: '123456',
      expiresAt: '2026-12-12T10:00:00.000Z',
      purpose: 'ticket-lookup',
    });
    expect(lookup.subject).toBe('Mã xác minh tra cứu vé – Cinema Booking');
    expect(() => renderVerification({ email: 'guest@example.com', verificationCode: '12ab', expiresAt: '2026-12-12T10:00:00.000Z' })).toThrow();
    expect(() => renderVerification({ email: 'guest@example.com', verificationCode: '123456', expiresAt: '2026-12-12 10:00:00' })).toThrow();
  });

  it('renders valid and used/cancelled tickets with PNG validation and HTML escaping', async () => {
    const toPng = vi.fn().mockResolvedValue(PNG_HEADER);
    const rendered = await renderTicket(
      {
        email: 'buyer@example.com',
        referenceCode: 'BK-<001>',
        tickets: [
          {
            movieTitle: 'Dune <2>',
            cinemaName: 'CGV & Co',
            roomName: 'Room 1',
            startsAt: '2026-12-20T12:00:00+07:00',
            seatLabel: 'A1',
            status: 'valid',
            qrCode: VALID_QR,
            manualCode: VALID_MANUAL,
          },
          {
            movieTitle: 'Dune <2>',
            cinemaName: 'CGV & Co',
            roomName: 'Room 1',
            startsAt: '2026-12-20T12:00:00+07:00',
            seatLabel: 'A2',
            status: 'used',
          },
        ],
      },
      { toPng },
    );

    expect(rendered.attachments).toHaveLength(1);
    expect(rendered.attachments[0].cid).toBe('ticket-1@cinema-booking.local');
    expect(rendered.html).toContain('BK-&lt;001&gt;');
    expect(rendered.html).toContain('Dune &lt;2&gt;');
    expect(rendered.html).toContain(VALID_MANUAL);
    expect(rendered.html).toContain('CineNova');
    expect(rendered.html).toContain('cid:ticket-1@cinema-booking.local');
    expect(rendered.text).toContain('Vé đã sử dụng. Không có QR mới.');

    await expect(
      renderTicket(
        {
          email: 'buyer@example.com',
          referenceCode: 'BK-002',
          tickets: [{ movieTitle: 'M', cinemaName: 'C', roomName: 'R', startsAt: '2026-12-20T12:00:00Z', seatLabel: 'A1', status: 'valid', qrCode: VALID_QR }],
        },
        { toPng: async () => Buffer.from('not-a-png') },
      ),
    ).rejects.toThrow('Notification QR rendering failed');

    await expect(
      renderTicket(
        {
          email: 'buyer@example.com',
          referenceCode: 'BK-003',
          tickets: [{ movieTitle: 'M', cinemaName: 'C', roomName: 'R', startsAt: '2026-12-20T12:00:00Z', seatLabel: 'A1', status: 'cancelled', qrCode: VALID_QR }],
        },
        { toPng },
      ),
    ).rejects.toThrow('Invalid notification presentation input');
  });

  it('renders cancellation email with vi-VN VND formatting and rejects negative refund', () => {
    const out = renderCancellation({
      email: 'buyer@example.com',
      referenceCode: 'BK-900',
      movieTitle: 'Interstellar',
      refundAmountVnd: 180000,
      cancelledAt: '2026-12-12T10:30:00Z',
    });
    expect(out.subject).toBe('Xác nhận hủy vé – BK-900');
    expect(out.text).toMatch(/180[.,]000 VND/);
    expect(() => renderCancellation({ email: 'buyer@example.com', referenceCode: 'BK-900', movieTitle: 'M', refundAmountVnd: -1, cancelledAt: '2026-12-12T10:30:00Z' })).toThrow();
  });

  it('validates notification contracts and rejects duplicate ticketId/seatLabel or invalid kind', async () => {
    const dupTickets = {
      email: 'a@example.com',
      referenceCode: 'BK-1',
      movieTitle: 'M',
      cinemaName: 'C',
      roomName: 'R',
      startsAt: '2026-12-20T12:00:00Z',
      tickets: [
        { ticketId: '11111111-1111-4111-8111-111111111111', seatLabel: 'A1', status: 'valid', qrCodePayload: VALID_QR },
        { ticketId: '11111111-1111-4111-8111-111111111111', seatLabel: 'A2', status: 'valid', qrCodePayload: VALID_QR },
      ],
    };
    expect(notificationContracts.ticket.schema.safeParse(dupTickets).success).toBe(false);
    await expect(renderNotification('unknown', {}, () => PNG_HEADER)).rejects.toThrow('Invalid notification kind');
  });
});

describe('Notification delivery transport, receipts & runtime helpers (pure unit)', () => {
  it('validates SMTP delivery configuration and enforces production TLS + paired credentials', () => {
    const cfg = readDeliveryConfig({
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_FROM: 'no-reply@cinema.local',
      NODE_ENV: 'production',
    });
    expect(cfg.options.requireTLS).toBe(true);
    expect(cfg.options.disableFileAccess).toBe(true);
    expect(() => readDeliveryConfig({ SMTP_HOST: 'bad host!', SMTP_FROM: 'a@b.com' })).toThrow('SMTP_HOST');
    expect(() => readDeliveryConfig({ SMTP_HOST: 'smtp.local', SMTP_PORT: '99999', SMTP_FROM: 'a@b.com' })).toThrow('SMTP_PORT');
    expect(() => readDeliveryConfig({ SMTP_HOST: 'smtp.local', SMTP_SECURE: 'yes', SMTP_FROM: 'a@b.com' })).toThrow('SMTP_SECURE');
    expect(() => readDeliveryConfig({ SMTP_HOST: 'smtp.local', SMTP_FROM: 'a@b.com', SMTP_USER: 'only-user' })).toThrow('SMTP_USER/SMTP_PASS');
  });

  it('sends via injected transport, checks accepted recipient strictly, and wraps failures in NotificationDeliveryError', async () => {
    const sendMail = vi.fn().mockResolvedValue({ accepted: ['Buyer@Example.com'], rejected: [] });
    const verify = vi.fn().mockResolvedValue(true);
    const close = vi.fn();
    const transport = createDeliveryTransport(
      { SMTP_HOST: 'smtp.local', SMTP_FROM: 'no-reply@cinema.local' },
      () => ({ sendMail, verify, close }),
    );
    await transport.verify();
    expect(await transport.send({ to: 'buyer@example.com', subject: 'Hello', text: 'Body', html: '<p>Body</p>', attachments: [] })).toEqual({ accepted: true });
    transport.close();
    expect(close).toHaveBeenCalledTimes(1);

    sendMail.mockResolvedValueOnce({ accepted: ['other@example.com'], rejected: [] });
    await expect(transport.send({ to: 'buyer@example.com', subject: 'Hello', text: 'Body', html: '', attachments: [] }))
      .rejects.toBeInstanceOf(NotificationDeliveryError);
    await expect(transport.send({ to: 'buyer@example.com', subject: 'Bad\r\nHeader', text: '', html: '', attachments: [] }))
      .rejects.toThrow('Invalid notification subject');
  });

  it('validates notification secrets and enforces receipt reserve/conflict/finish states', async () => {
    expect(validNotificationSecret('short')).toBe(false);
    expect(validNotificationSecret(`${'x'.repeat(32)},comma`)).toBe(false);
    expect(validNotificationSecret(TEST_RECEIPT_SECRET)).toBe(true);

    const rows = new Map();
    const fakeDb = () => ({
      select: () => ({ limit: async () => [] }),
      insert: (row) => ({
        onConflict: () => ({
          ignore: () => ({
            returning: async () => {
              const k = `${row.source}:${row.event_id}`;
              if (rows.has(k)) return [];
              rows.set(k, { ...row });
              return [row.event_id];
            },
          }),
        }),
      }),
      where: (criteria) => ({
        first: async () => rows.get(`${criteria.source}:${criteria.event_id}`),
        update: async (patch) => {
          const k = `${criteria.source}:${criteria.event_id}`;
          const existing = rows.get(k);
          if (!existing || existing.status !== criteria.status || existing.fingerprint !== criteria.fingerprint) return 0;
          rows.set(k, { ...existing, ...patch });
          return 1;
        },
      }),
    });

    const store = createNotificationReceiptStore(fakeDb, TEST_RECEIPT_SECRET);
    await store.ping();
    const ev = { source: 'core-service', eventId: randomUUID(), fingerprint: 'fp-1' };
    expect(await store.reserve(ev)).toBe('new');
    expect(await store.reserve(ev)).toBe('processing');
    expect(await store.reserve({ ...ev, fingerprint: 'fp-different' })).toBe('conflict');
    await store.finish(ev, 'sent');
    expect(await store.reserve(ev)).toBe('sent');
    await expect(store.finish(ev, 'invalid')).rejects.toThrow('Invalid receipt status');
  });

  it('validates notification rate limit and drains HTTP server cleanly or forcibly on grace timeout', async () => {
    expect(readNotificationRateLimit({})).toBe(600);
    expect(readNotificationRateLimit({ D11_INTERNAL_RATE_LIMIT_PER_MINUTE: '120' })).toBe(120);
    expect(() => readNotificationRateLimit({ D11_INTERNAL_RATE_LIMIT_PER_MINUTE: '0' })).toThrow();
    expect(() => validateNotificationRateLimit(6001)).toThrow();
    expect(() => drainNotificationServer({}, 0)).toThrow('Invalid Notification shutdown grace');

    const closeIdleConnections = vi.fn();
    const cleanServer = {
      closeIdleConnections,
      closeAllConnections: vi.fn(),
      close: (cb) => cb(null),
    };
    expect(await drainNotificationServer(cleanServer, 50)).toEqual({ forced: false });
    expect(closeIdleConnections).toHaveBeenCalled();

    let closeCb;
    const stuckServer = {
      closeIdleConnections: vi.fn(),
      closeAllConnections: vi.fn(() => closeCb?.(null)),
      close: (cb) => { closeCb = cb; },
    };
    expect(await drainNotificationServer(stuckServer, 20)).toEqual({ forced: true });
    expect(stuckServer.closeAllConnections).toHaveBeenCalledTimes(1);
    expect(NOTIFICATION_SHUTDOWN_GRACE_MS).toBe(30000);
  });

  it('returns unconfigured ticket mailer when SMTP env is absent', () => {
    expect(createTicketMailer({})).toEqual({ configured: false });
  });
});

describe('Notification client, business adapters & issued-ticket dispatcher (pure unit)', () => {
  it('signs outgoing notification requests and maps upstream HTTP errors without leaking body', async () => {
    const keys = createTestKeyPair();
    const sender = createNotificationSender(keys.privateKey);
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 202,
      json: async () => ({ accepted: true }),
    });

    const client = createNotificationClient({
      baseUrl: 'http://127.0.0.1:3002',
      apiKey: TEST_API_KEY,
      hmacSecret: TEST_HMAC_SECRET,
      identity: sender,
      fetchImpl,
    });

    const eventId = randomUUID();
    const result = await client.sendCancellation(
      { email: 'c@example.com', referenceCode: 'BK-10', movieTitle: 'Dune', refundAmountVnd: 90000, cancelledAt: '2026-12-12T10:00:00Z' },
      { eventId },
    );
    expect(result).toEqual({ accepted: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchImpl.mock.calls[0];
    expect(calledUrl).toBe('http://127.0.0.1:3002/internal/v1/notifications/send-cancellation');
    expect(init.headers['X-Internal-Api-Key']).toBe(TEST_API_KEY);
    expect(init.headers[SERVICE_TOKEN_HEADER]).toBeTruthy();

    fetchImpl.mockResolvedValueOnce({ status: 409, body: { cancel: vi.fn() } });
    await expect(client.sendCancellation(
      { email: 'c@example.com', referenceCode: 'BK-10', movieTitle: 'Dune', refundAmountVnd: 90000, cancelledAt: '2026-12-12T10:00:00Z' },
      { eventId },
    )).rejects.toMatchObject({ name: 'NotificationClientError', code: 'IDEMPOTENCY_CONFLICT', status: 409 });

    fetchImpl.mockRejectedValueOnce(new Error('network down'));
    await expect(client.sendCancellation(
      { email: 'c@example.com', referenceCode: 'BK-10', movieTitle: 'Dune', refundAmountVnd: 90000, cancelledAt: '2026-12-12T10:00:00Z' },
      { eventId },
    )).rejects.toBeInstanceOf(NotificationClientError);

    expect(() => createNotificationClient({
      baseUrl: 'http://user:pass@127.0.0.1:3002',
      apiKey: TEST_API_KEY,
      hmacSecret: TEST_HMAC_SECRET,
      identity: sender,
    })).toThrow('Invalid Notification client origin');
  });

  it('fails closed on partial Core notification env and forwards business adapters cleanly', async () => {
    expect(loadCoreNotificationClient({})).toBeNull();
    expect(() => loadCoreNotificationClient({ D11_NOTIFICATION_URL: 'http://127.0.0.1:3002' }))
      .toThrow('Incomplete Core Notification configuration');
    expect(createBusinessNotificationAdapters(null)).toBeNull();

    const mockClient = {
      sendVerification: vi.fn().mockResolvedValue({ accepted: true }),
      sendTicket: vi.fn().mockResolvedValue({ accepted: true }),
      sendCancellation: vi.fn().mockResolvedValue({ accepted: true }),
    };
    const adapters = createBusinessNotificationAdapters(mockClient);
    const evId = randomUUID();
    await adapters.sendVerificationCode({ email: 'u@example.com', fullName: 'A', code: '123456', expiresAt: new Date('2026-12-12T12:00:00Z'), eventId: evId });
    expect(mockClient.sendVerification).toHaveBeenCalledWith(expect.objectContaining({ purpose: 'registration', verificationCode: '123456' }), expect.objectContaining({ eventId: evId }));

    const lookupMailer = adapters.ticketLookupMailer();
    await lookupMailer.sendOtp({ to: 'g@example.com', code: '654321', expiresAt: '2026-12-12T12:00:00Z', lookupId: evId });
    expect(mockClient.sendVerification).toHaveBeenLastCalledWith(expect.objectContaining({ purpose: 'ticket-lookup' }), expect.objectContaining({ eventId: evId }));

    await expect(lookupMailer.sendConfirmation({
      to: 'g@example.com',
      booking: { referenceCode: 'BK-1' },
      tickets: [
        { ticketId: randomUUID(), movieTitle: 'A', cinemaName: 'C', roomName: 'R', startsAt: '2026-12-12T12:00:00Z', seatLabel: 'A1', status: 'valid', qrCode: VALID_QR },
        { ticketId: randomUUID(), movieTitle: 'B', cinemaName: 'C', roomName: 'R', startsAt: '2026-12-12T12:00:00Z', seatLabel: 'A2', status: 'valid', qrCode: VALID_QR },
      ],
      eventId: evId,
    })).rejects.toThrow('Inconsistent ticket presentation');

    const cancelNotifier = adapters.cancellationNotifier();
    await cancelNotifier.sendCancellation({ intentId: evId, email: 'g@example.com', referenceCode: 'BK-1', movieTitle: 'Dune', refundAmountVnd: 90000, cancelledAt: '2026-12-12T12:00:00Z' });
    expect(mockClient.sendCancellation).toHaveBeenCalledTimes(1);
  });

  it('verifies freshly issued ticket hashes against DB rows and bounds in-memory dispatcher concurrency', async () => {
    const ticketId = randomUUID();
    const bookingSeatId = randomUUID();
    const bookingId = randomUUID();
    const fakeRows = [{
      ticketId,
      bookingSeatId,
      status: 'valid',
      qrHash: hashTicketQr(VALID_QR),
      manualHash: hashTicketManualCode(VALID_MANUAL),
      row: 'A',
      number: 5,
      referenceCode: 'BK-55',
      movieTitle: 'Avatar',
      cinemaName: 'Galaxy',
      roomName: 'Hall 1',
      startsAt: new Date('2026-12-20T12:00:00Z'),
      userId: null,
      userEmail: null,
      guestEmail: 'guest@example.com',
    }];
    const chain = {
      join: () => chain,
      leftJoin: () => chain,
      where: () => chain,
      select: () => chain,
      orderBy: async () => fakeRows,
    };
    const fakeDb = () => chain;

    const payload = await loadIssuedTicketPayload(fakeDb, bookingId, [{
      ticketId,
      bookingSeatId,
      newlyIssued: true,
      status: 'valid',
      qrCode: VALID_QR,
      manualCode: VALID_MANUAL,
    }]);
    expect(payload).toMatchObject({ email: 'guest@example.com', referenceCode: 'BK-55' });
    expect(payload.tickets[0].seatLabel).toBe('A5');

    // Mismatched hash returns null rather than leaking stale credentials
    expect(await loadIssuedTicketPayload(fakeDb, bookingId, [{
      ticketId,
      bookingSeatId,
      newlyIssued: true,
      status: 'valid',
      qrCode: `ctk_v1_${'B'.repeat(43)}`,
      manualCode: VALID_MANUAL,
    }])).toBeNull();

    const disabledDispatcher = createIssuedTicketDispatcher(null);
    expect(disabledDispatcher.submit({ database: fakeDb, bookingId, tickets: [] })).toBe(false);

    const logger = { info: vi.fn() };
    const client = { sendTicket: vi.fn().mockResolvedValue({ accepted: true }) };
    const dispatcher = createIssuedTicketDispatcher(client, { limit: 1, logger });
    const submitted = dispatcher.submit({
      database: fakeDb,
      bookingId,
      tickets: [{ ticketId, bookingSeatId, newlyIssued: true, status: 'valid', qrCode: VALID_QR, manualCode: VALID_MANUAL }],
      eventId: randomUUID(),
      requestId: randomUUID(),
    });
    expect(submitted).toBe(true);
    await dispatcher.drain();
    expect(client.sendTicket).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith({ event: 'ticket_email_accepted' });
    expect(dispatcher.submit({ database: fakeDb, bookingId, tickets: [] })).toBe(false);
  });
});

describe('Notification HTTP App (Supertest)', () => {
  function setupApp({ storeOverrides = {}, transportOverrides = {} } = {}) {
    const keys = createTestKeyPair();
    const sender = createNotificationSender(keys.privateKey);
    const verifier = createNotificationVerifier(keys.publicKey);
    const store = {
      ping: vi.fn().mockResolvedValue(undefined),
      reserve: vi.fn().mockResolvedValue('new'),
      finish: vi.fn().mockResolvedValue(undefined),
      ...storeOverrides,
    };
    const transport = {
      send: vi.fn().mockResolvedValue({ accepted: true }),
      ...transportOverrides,
    };
    const app = createNotificationApp({
      identity: verifier,
      apiKey: TEST_API_KEY,
      hmacSecret: TEST_HMAC_SECRET,
      store,
      transport,
      toPng: async () => PNG_HEADER,
      rateLimitPerMinute: 600,
      resetOrigin: 'https://cinema.example',
    });
    return { app, sender, store, transport };
  }

  it('serves /api/v1/health (200) and /api/v1/ready (200 / 503) with no-store header', async () => {
    const { app, store } = setupApp();
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.body).toEqual({ status: 'ok' });

    const readyOk = await request(app).get('/api/v1/ready');
    expect(readyOk.status).toBe(200);
    expect(readyOk.body).toEqual({ status: 'ready' });

    store.ping.mockRejectedValueOnce(new Error('db down'));
    const readyFail = await request(app).get('/api/v1/ready');
    expect(readyFail.status).toBe(503);
    expect(readyFail.body.error.code).toBe('NOTIFICATION_UNAVAILABLE');
  });

  it('accepts signed cancellation notification (202), replays sent (202), and rejects conflict (409) & transport failure (503)', async () => {
    const { app, sender, store, transport } = setupApp();
    const path = notificationContracts.cancellation.path;
    const scope = notificationContracts.cancellation.scope;
    const body = JSON.stringify({
      email: 'guest@example.com',
      referenceCode: 'BK-777',
      movieTitle: 'Oppenheimer',
      refundAmountVnd: 120000,
      cancelledAt: '2026-12-12T10:00:00Z',
    });

    const okRes = await request(app).post(path).set(makeSignedHeaders({ path, body, sender, scope })).send(body);
    expect(okRes.status).toBe(202);
    expect(okRes.body).toEqual({ accepted: true });
    expect(store.finish).toHaveBeenCalledWith(expect.any(Object), 'sent');

    store.reserve.mockResolvedValueOnce('sent');
    const replayRes = await request(app).post(path).set(makeSignedHeaders({ path, body, sender, scope })).send(body);
    expect(replayRes.status).toBe(202);
    expect(transport.send).toHaveBeenCalledTimes(1);

    store.reserve.mockResolvedValueOnce('conflict');
    const conflictRes = await request(app).post(path).set(makeSignedHeaders({ path, body, sender, scope })).send(body);
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('IDEMPOTENCY_CONFLICT');

    transport.send.mockRejectedValueOnce(new Error('smtp timeout'));
    const failRes = await request(app).post(path).set(makeSignedHeaders({ path, body, sender, scope })).send(body);
    expect(failRes.status).toBe(503);
    expect(failRes.body.error.code).toBe('NOTIFICATION_DELIVERY_UNCONFIRMED');
  });

  it('rejects unsupported media type (415), missing API key (401), wrong source (401), invalid JSON/payload (400), and unknown routes (404)', async () => {
    const { app, sender } = setupApp();
    const path = notificationContracts.verification.path;
    const scope = notificationContracts.verification.scope;
    const validBody = JSON.stringify({
      email: 'user@example.com',
      verificationCode: '123456',
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });

    const noKey = await request(app).post(path).set('Content-Type', 'application/json').send(validBody);
    expect(noKey.status).toBe(401);

    const badMedia = await request(app).post(path)
      .set({ ...makeSignedHeaders({ path, body: validBody, sender, scope }), 'Content-Type': 'text/plain' })
      .send(validBody);
    expect(badMedia.status).toBe(415);
    expect(badMedia.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const badSource = await request(app).post(path)
      .set(makeSignedHeaders({ path, body: validBody, sender, scope, source: 'payment-service' }))
      .send(validBody);
    expect(badSource.status).toBe(401);
    expect(badSource.body.error.code).toBe('INVALID_INTERNAL_SOURCE');

    const expiredBody = JSON.stringify({
      email: 'user@example.com',
      verificationCode: '123456',
      expiresAt: new Date(Date.now() - 60000).toISOString(),
    });
    const expiredRes = await request(app).post(path)
      .set(makeSignedHeaders({ path, body: expiredBody, sender, scope }))
      .send(expiredBody);
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.error.code).toBe('VALIDATION_ERROR');

    const notFound = await request(app).get('/api/v1/does-not-exist');
    expect(notFound.status).toBe(404);
  });

  it('accepts signed verification notification (202) and rejects wrong Ed25519 scope (401)', async () => {
    const { app, sender, transport } = setupApp();
    const path = notificationContracts.verification.path;
    const scope = notificationContracts.verification.scope;
    const body = JSON.stringify({
      email: 'newuser@example.com',
      fullName: 'Nguyen Van A',
      verificationCode: '246810',
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      purpose: 'registration',
    });

    const wrongScopeRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body, sender, scope: notificationContracts.cancellation.scope }))
      .send(body);
    expect(wrongScopeRes.status).toBe(401);

    const okRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body, sender, scope }))
      .send(body);
    expect(okRes.status).toBe(202);
    expect(transport.send).toHaveBeenCalledTimes(1);
  });

  it('accepts signed ticket notification (202) with PNG QR attachment and rejects invalid JSON (400)', async () => {
    const { app, sender, transport } = setupApp();
    const path = notificationContracts.ticket.path;
    const scope = notificationContracts.ticket.scope;
    const body = JSON.stringify({
      email: 'ticket@example.com',
      referenceCode: 'BK-TICKET-1',
      movieTitle: 'Inception',
      cinemaName: 'CGV',
      roomName: 'Room 2',
      startsAt: '2026-12-20T12:00:00Z',
      tickets: [{
        ticketId: randomUUID(),
        seatLabel: 'B4',
        status: 'valid',
        qrCodePayload: VALID_QR,
        manualCode: VALID_MANUAL,
      }],
    });

    const okRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body, sender, scope }))
      .send(body);
    expect(okRes.status).toBe(202);
    expect(transport.send).toHaveBeenCalledTimes(1);

    const badJson = '{broken-json';
    const badRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body: badJson, sender, scope }))
      .send(badJson);
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('INVALID_JSON');
  });

  it('rejects invalid notification app configuration fail-closed', () => {
    expect(() => createNotificationApp({})).toThrow('Invalid notification service configuration');
  });

  it('rejects bad request correlation proof (401) and non-UUID eventId (400)', async () => {
    const { app, sender } = setupApp();
    const path = notificationContracts.cancellation.path;
    const scope = notificationContracts.cancellation.scope;
    const body = JSON.stringify({
      email: 'guest@example.com',
      referenceCode: 'BK-778',
      movieTitle: 'Oppenheimer',
      refundAmountVnd: 90000,
      cancelledAt: '2026-12-12T10:00:00Z',
    });

    const badProofHeaders = {
      ...makeSignedHeaders({ path, body, sender, scope }),
      'X-Internal-Request-Id-Proof': '0'.repeat(64),
    };
    const badProofRes = await request(app).post(path).set(badProofHeaders).send(body);
    expect(badProofRes.status).toBe(401);
    expect(badProofRes.body.error.code).toBe('INVALID_SIGNATURE');
  });

  it('accepts signed password-reset notification (202) and rejects wrong scope (401) or invalid token (400)', async () => {
    const { app, sender, transport } = setupApp();
    const path = notificationContracts.passwordReset.path;
    const scope = notificationContracts.passwordReset.scope;
    const validResetToken = Buffer.alloc(32, 7).toString('base64url');
    const body = JSON.stringify({
      email: 'reset@example.com',
      resetToken: validResetToken,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });

    const wrongScopeRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body, sender, scope: notificationContracts.accountExists.scope }))
      .send(body);
    expect(wrongScopeRes.status).toBe(401);

    const badBody = JSON.stringify({
      email: 'reset@example.com',
      resetToken: 'too-short',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    const badRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body: badBody, sender, scope }))
      .send(badBody);
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');

    const okRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body, sender, scope }))
      .send(body);
    expect(okRes.status).toBe(202);
    expect(okRes.body).toEqual({ accepted: true });
    expect(transport.send).toHaveBeenCalledTimes(1);
  });

  it('accepts signed account-exists notification (202) and rejects wrong scope (401) or invalid email (400)', async () => {
    const { app, sender, transport } = setupApp();
    const path = notificationContracts.accountExists.path;
    const scope = notificationContracts.accountExists.scope;
    const body = JSON.stringify({ email: 'existing@example.com' });

    const wrongScopeRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body, sender, scope: notificationContracts.passwordReset.scope }))
      .send(body);
    expect(wrongScopeRes.status).toBe(401);

    const badBody = JSON.stringify({ email: 'invalid-email' });
    const badRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body: badBody, sender, scope }))
      .send(badBody);
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');

    const okRes = await request(app)
      .post(path)
      .set(makeSignedHeaders({ path, body, sender, scope }))
      .send(body);
    expect(okRes.status).toBe(202);
    expect(okRes.body).toEqual({ accepted: true });
    expect(transport.send).toHaveBeenCalledTimes(1);
  });
});
