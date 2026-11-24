import assert from 'node:assert/strict';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/app.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';
import { assertDatabase, makeFixtures, cleanupFixtures } from '../../scripts/d07-fixtures.mjs';
import { rotateTicketQrForAuthorizedBooking } from '../../src/modules/ticket/ticket.service.js';

const connection = process.env.TEST_DATABASE_URL;
assertDatabase(connection, ['/cinema_test']);
const db = knex({client:'pg',connection,pool:{min:0,max:8}});
test('D-07 PostgreSQL: RBAC, check-in, concurrency, QR rotation, audit and audience', async t => {
  let f;
  t.after(async () => { try { await cleanupFixtures(db,f); } finally { await db.destroy(); } });
  f = await makeFixtures(db);
  const app = createApp({database:db}); app.locals.jwtSecret = TEST_JWT_SECRET;
  const auth = (req,user,extra={}) => req.set('Authorization',bearer({...user,...extra}));
  const check = (user,body,extra={}) => auth(request(app).post('/api/v1/tickets/check-in'),user,extra).send(body);
  const attendees = (user,showtime,suffix='') => auth(request(app).get(`/api/v1/showtimes/${showtime}/attendees${suffix}`),user);
  const code = i => ({ticketCode:f.ticketsA[i].ticketId});
  const audit = id => db('ticket_checkins').where({ticket_id:id}).select('*');
  await t.test('actual Staff login yields a JWT accepted by scoped API', async () => {
    // Auth service reads the app jwtSecret via auth.routes or environment; set the test-only secret for this test process.
    const old=process.env.AUTH_JWT_SECRET; process.env.AUTH_JWT_SECRET=TEST_JWT_SECRET;
    try {
      const login=await request(app).post('/api/v1/auth/login').set('Origin', 'http://localhost:5173').send({email:f.staffA.email,password:f.password});
      assert.equal(login.status,200);
      const token=login.body.data.accessToken;
      assert.ok(token);
      const result=await request(app).get('/api/v1/check-in/showtimes').set('Authorization',`Bearer ${token}`);
      assert.equal(result.status,200); assert.deepEqual(result.body.data.map(s=>s.id),[f.showtimes[0]]);
    } finally { if(old===undefined) delete process.env.AUTH_JWT_SECRET; else process.env.AUTH_JWT_SECRET=old; }
  });
  await t.test('missing/foreign assignment and customer are denied without side effects', async () => {
    for(const user of [f.staffB,f.unassigned,f.customer]) assert.equal((await check(user,code(0))).status,403);
    assert.equal((await check(f.staffB,{...code(0),cinemaId:f.cinemas[0]},{cinemaId:f.cinemas[0]})).status,403);
    assert.equal((await check(f.staffA,{...code(0),cinemaId:f.cinemas[1]})).status,403);
    assert.equal((await attendees(f.staffA,f.showtimes[1])).status,403);
    assert.equal((await attendees(f.customer,f.showtimes[0])).status,403);
    assert.equal((await audit(f.ticketsA[0].ticketId)).length,0);
    assert.equal((await db('tickets').where({id:f.ticketsA[0].ticketId}).first()).status,'valid');
  });
  await t.test('showtime eligibility filters selector and rejects QR/manual without mutation', async () => {
    const showtimeId = f.showtimes[0];
    try {
      for (const status of ['draft', 'cancelled', 'on_sale', 'started', 'completed']) {
        await db('showtimes').where({id:showtimeId}).update({status});
        const list = await auth(request(app).get('/api/v1/check-in/showtimes'),f.staffA);
        assert.equal(list.status,200);
        const allowed = ['on_sale','started','completed'].includes(status);
        assert.deepEqual(list.body.data.map(s=>s.id),allowed?[showtimeId]:[]);
        assert.equal(list.body.pagination.total,allowed?1:0);
        if (allowed) { assert.equal(list.body.data[0].status,status); continue; }
        for (const payload of [code(0), {qrCode:f.ticketsA[0].qrCode}]) {
          const rejected = await check(f.staffA,payload);
          assert.equal(rejected.status,409);
          assert.equal(rejected.body.error.code,'SHOWTIME_NOT_ELIGIBLE');
        }
        const ticket = await db('tickets').where({id:f.ticketsA[0].ticketId}).first();
        assert.equal(ticket.status,'valid'); assert.equal(ticket.checked_in_at,null);
        assert.equal((await audit(ticket.id)).length,0);
      }
    } finally { await db('showtimes').where({id:showtimeId}).update({status:'on_sale'}); }
  });
  await t.test('manual code succeeds, records exactly one audit, retry is 409', async () => {
    const ok=await check(f.staffA,code(0)); assert.equal(ok.status,200); assert.equal(ok.body.data.status,'used');
    assert.equal(ok.body.data.seatLabel,'A1'); assert.equal(ok.headers['cache-control'],'no-store');
    const logs=await audit(f.ticketsA[0].ticketId); assert.equal(logs.length,1); assert.equal(logs[0].staff_user_id,f.staffA.userId); assert.equal(logs[0].result,'success');
    const retry=await check(f.staffA,code(0)); assert.equal(retry.status,409); assert.equal(retry.body.error.code,'TICKET_ALREADY_CHECKED_IN');
    assert.equal((await audit(f.ticketsA[0].ticketId)).length,1);
  });
  await t.test('parallel QR/manual requests produce one success and one conflict', async () => {
    await db('showtimes').where({id:f.showtimes[0]}).update({status:'started'});
    const results=await Promise.all([check(f.staffA,code(1)),check(f.staffA,{qrCode:f.ticketsA[1].qrCode})]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]); assert.equal((await audit(f.ticketsA[1].ticketId)).length,1);
  });
  await t.test('cancelled, unknown, malformed, and non-confirmed booking rejected', async () => {
    assert.equal((await check(f.staffA,code(2))).status,409);
    assert.equal((await check(f.staffA,{ticketCode:randomUUID()})).status,404);
    assert.equal((await check(f.staffA,{qrCode:'bad'})).status,404);
    await db('bookings').where({id:f.bookings[0]}).update({status:'cancelled'});
    assert.equal((await check(f.staffA,code(4))).status,409);
    await db('bookings').where({id:f.bookings[0]}).update({status:'confirmed'});
    assert.equal((await audit(f.ticketsA[2].ticketId)).length,0); assert.equal((await audit(f.ticketsA[4].ticketId)).length,0);
  });
  await t.test('rotated QR is rejected; current QR is accepted by assigned Manager', async () => {
    await db('showtimes').where({id:f.showtimes[0]}).update({status:'completed'});
    const newQr=await db.transaction(trx=>rotateTicketQrForAuthorizedBooking(trx,{ticketId:f.ticketsA[3].ticketId,verifiedBookingId:f.bookings[0]}));
    assert.equal((await check(f.manager,{qrCode:f.ticketsA[3].qrCode})).status,404);
    assert.equal((await check(f.manager,{qrCode:newQr.qrCode})).status,200);
  });
  await t.test('pending cancellation intent blocks check-in without changing ticket or audit', async () => {
    const [payment] = await db('payments').insert({
      booking_id: f.bookings[0],
      amount_vnd: 85000,
      status: 'succeeded',
    }).returning(['id']);
    try {
      await db('booking_cancellation_intents').insert({
        booking_id: f.bookings[0],
        payment_id: payment.id,
        refund_idempotency_key: `refund:${payment.id}`,
        status: 'refund_pending',
      });
      const ticketId = f.ticketsA[4].ticketId;
      const response = await check(f.staffA, code(4));
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, 'CANCELLATION_IN_PROGRESS');
      assert.equal((await db('tickets').where({id:ticketId}).first()).status, 'valid');
      assert.equal((await audit(ticketId)).length, 0);
    } finally {
      await db('booking_cancellation_intents').where({booking_id:f.bookings[0]}).del();
      await db('payments').where({id:payment.id}).del();
    }
  });
  await t.test('audience is paginated, scoped and contains no PII or QR', async () => {
    const res=await attendees(f.staffA,f.showtimes[0],'?page=1&limit=2'); assert.equal(res.status,200);
    assert.deepEqual(res.body.pagination,{page:1,limit:2,total:5,totalPages:3});
    assert.deepEqual(res.body.data.map(r=>r.status),['used','used']);
    assert.deepEqual(Object.keys(res.body.data[0]).sort(),['checkedInAt','seatLabel','status']);
    assert.equal((await attendees(f.staffA,f.showtimes[0],'?limit=101')).status,400);
    const show=await auth(request(app).get('/api/v1/check-in/showtimes'),f.staffA); assert.equal(show.status,200);
    assert.deepEqual(show.body.data.map(r=>r.id),[f.showtimes[0]]);
  });
  await t.test('revoking assignment takes effect even with an existing valid JWT', async () => {
    await db('staff_assignments').where({user_id:f.staffA.userId}).del();
    assert.equal((await check(f.staffA,code(4))).status,403);
    assert.equal((await attendees(f.staffA,f.showtimes[0])).status,403);
  });
});
