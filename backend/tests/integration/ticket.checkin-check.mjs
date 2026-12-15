import assert from 'node:assert/strict';
import test from 'node:test';
import knex from 'knex';
import request from 'supertest';
import { assertHttpResponse } from '../../scripts/d13-openapi-check.mjs';
import { randomUUID, createHmac } from 'node:crypto';
import { createApp } from '../../src/app.js';
import { bearer, TEST_JWT_SECRET } from '../helpers/auth-token.js';
import { assertDatabase, makeFixtures, cleanupFixtures } from '../../scripts/d07-fixtures.mjs';
import { rotateTicketQrForAuthorizedBooking, createCancellationIntent, TicketServiceError } from '../../src/modules/ticket/ticket.service.js';
import { createTicketLookupService } from '../../src/modules/ticket/ticket.lookup.service.js';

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
  const code = i => ({ticketCode:f.ticketsA[i].manualCode});
  const audit = id => db('ticket_checkins').where({ticket_id:id}).select('*');
  await t.test('actual Staff cookie login, refresh, check-in and logout preserve authorization', async () => {
    const authFixture=await makeFixtures(db);
    const old=process.env.AUTH_JWT_SECRET;
    process.env.AUTH_JWT_SECRET=TEST_JWT_SECRET;
    try {
      const origin='http://localhost:5173';
      const login=await request(app).post('/api/v1/auth/login').set('Origin',origin).send({email:authFixture.staffA.email,password:authFixture.password});
      assert.equal(login.status,200);
      assert.ok(login.body.data.accessToken);
      assert.equal(login.body.data.refreshToken,undefined);
      const sessionUser=login.body.data.userId;
      assert.equal(sessionUser,authFixture.staffA.userId);
      const cookieHeader=login.headers['set-cookie']?.find(value=>value.startsWith('cinema_refresh='));
      assert.ok(cookieHeader && /; HttpOnly/i.test(cookieHeader) && /; SameSite=Strict/i.test(cookieHeader) && /; Path=\/api\/v1\/auth(?:;|$)/i.test(cookieHeader),'Expected scoped HttpOnly refresh cookie');
      const initialCookie=cookieHeader.split(';')[0];
      const shows=token=>request(app).get('/api/v1/check-in/showtimes').set('Authorization',`Bearer ${token}`);
      const before=await shows(login.body.data.accessToken);
      assert.equal(before.status,200);
      assert.deepEqual(before.body.data.map(s=>s.id),[authFixture.showtimes[0]]);
      const refresh=await request(app).post('/api/v1/auth/refresh').set('Origin',origin).set('Cookie',initialCookie).set('X-Session-User',sessionUser);
      assert.equal(refresh.status,200);
      assert.equal(refresh.body.data.refreshToken,undefined);
      const rotated=refresh.headers['set-cookie']?.find(value=>value.startsWith('cinema_refresh='))?.split(';')[0];
      assert.ok(rotated && rotated!==initialCookie,'Refresh cookie must rotate');
      const token=refresh.body.data.accessToken;
      assert.ok(token);
      const after=await shows(token);
      assert.equal(after.status,200);
      assert.deepEqual(after.body.data.map(s=>s.id),[authFixture.showtimes[0]]);
      const submit=ticketId=>request(app).post('/api/v1/tickets/check-in').set('Authorization',`Bearer ${token}`).send({ticketCode:ticketId});
      const foreign=await submit(authFixture.ticketsB[0].manualCode);
      assert.equal(foreign.status,403); assert.equal(foreign.body.error.code,'FORBIDDEN_CINEMA_SCOPE');
      const own=authFixture.ticketsA[0].ticketId;
      const ok=await submit(authFixture.ticketsA[0].manualCode);
      assert.equal(ok.status,200); assert.equal(ok.body.data.status,'used');
      assert.equal((await audit(own)).length,1);
      const logout=await request(app).post('/api/v1/auth/logout').set('Origin',origin).set('Cookie',rotated).set('X-Session-User',sessionUser);
      assert.equal(logout.status,200); assert.equal(logout.body.data.loggedOut,true);
      const reused=await request(app).post('/api/v1/auth/refresh').set('Origin',origin).set('Cookie',rotated).set('X-Session-User',sessionUser);
      assert.equal(reused.status,401);
      // Logout revokes refresh, not necessarily an already-issued unexpired JWT.
      assert.equal((await request(app).get('/api/v1/check-in/showtimes')).status,401);
    } finally {
      if(old===undefined) delete process.env.AUTH_JWT_SECRET; else process.env.AUTH_JWT_SECRET=old;
      await cleanupFixtures(db,authFixture);
    }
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
    const ok=await check(f.staffA,code(0)); assertHttpResponse('/api/v1/tickets/check-in','post',200,ok); assert.equal(ok.body.data.status,'used');
    assert.equal(ok.body.data.seatLabel,'A1'); assert.equal(ok.headers['cache-control'],'no-store');
    const logs=await audit(f.ticketsA[0].ticketId); assert.equal(logs.length,1); assert.equal(logs[0].staff_user_id,f.staffA.userId); assert.equal(logs[0].result,'success');
    const retry=await check(f.staffA,code(0)); assertHttpResponse('/api/v1/tickets/check-in','post',409,retry); assert.equal(retry.body.error.code,'TICKET_ALREADY_CHECKED_IN');
    assert.equal((await audit(f.ticketsA[0].ticketId)).length,1);
  });
  await t.test('parallel QR/manual requests produce one success and one conflict', async () => {
    await db('showtimes').where({id:f.showtimes[0]}).update({status:'started'});
    const results=await Promise.all([check(f.staffA,code(1)),check(f.staffA,{qrCode:f.ticketsA[1].qrCode})]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]); assert.equal((await audit(f.ticketsA[1].ticketId)).length,1);
  });
  await t.test('cancelled, unknown, malformed, and non-confirmed booking rejected', async () => {
    assert.equal((await check(f.staffA,code(2))).status,409);
    assert.equal((await check(f.staffA,{ticketCode:randomUUID()})).status,400);
    assert.equal((await check(f.staffA,{ticketCode: f.ticketsA[4].ticketId})).status,400);
    assert.equal((await check(f.staffA,{ticketCode: 'ctm_v1_'+randomUUID().replaceAll('-','')})).status,404);
    assert.equal((await check(f.staffA,{qrCode:'bad'})).status,404);
    await db('bookings').where({id:f.bookings[0]}).update({status:'cancelled'});
    assert.equal((await check(f.staffA,code(4))).status,409);
    await db('bookings').where({id:f.bookings[0]}).update({status:'confirmed'});
    assert.equal((await audit(f.ticketsA[2].ticketId)).length,0); assert.equal((await audit(f.ticketsA[4].ticketId)).length,0);
  });
  await t.test('rotated QR and manual code are rejected; current QR is accepted by assigned Manager', async () => {
    await db('showtimes').where({id:f.showtimes[0]}).update({status:'completed'});
    const newQr=await db.transaction(trx=>rotateTicketQrForAuthorizedBooking(trx,{ticketId:f.ticketsA[3].ticketId,verifiedBookingId:f.bookings[0]}));
    assert.equal((await check(f.manager,{qrCode:f.ticketsA[3].qrCode})).status,404);
    assert.equal((await check(f.manager,code(3))).status,404);
    assert.equal((await audit(f.ticketsA[3].ticketId)).length,0);
    assert.equal((await check(f.manager,{qrCode:newQr.qrCode})).status,200);
    assert.equal((await check(f.manager,{ticketCode:newQr.manualCode})).status,409);
    assert.equal((await audit(f.ticketsA[3].ticketId)).length,1);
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
  // Use a fresh fixture for each cancellation scenario. Booking B has one valid ticket;
  // Booking A intentionally contains a cancelled ticket for the older D-07 tests.
  async function withCancellationFixture(run) {
    const fresh = await makeFixtures(db);
    const bookingId = fresh.bookings[1];
    try {
      // Cancellation helper is tested with an otherwise eligible future showtime.
      const startsAt=new Date(Date.now()+3*60*60*1000);
      await db('showtimes').where({id:fresh.showtimes[1]}).update({starts_at:startsAt,ends_at:new Date(startsAt.getTime()+100*60*1000)});
      const [payment] = await db('payments').insert({ booking_id: bookingId, amount_vnd: 85000, status: 'succeeded' }).returning('id');
      const ticket = fresh.ticketsB[0];
      const createIntent = () => db.transaction(trx=>createCancellationIntent(trx,{bookingId,paymentId:payment.id}));
      const checkManual = () => check(fresh.staffB,{ticketCode:ticket.manualCode});
      const checkQr = () => check(fresh.staffB,{qrCode:ticket.qrCode});
      const assertUntouched = async () => {
        const stored = await db('tickets').where({id:ticket.ticketId}).first();
        assert.equal(stored.status,'valid'); assert.equal(stored.checked_in_at,null);
        assert.equal((await audit(ticket.ticketId)).length,0);
      };
      await run({fresh,bookingId,payment,ticket,createIntent,checkManual,checkQr,assertUntouched});
    } finally {
      await db('booking_cancellation_intents').where({booking_id:bookingId}).del();
      await db('payments').where({booking_id:bookingId}).del();
      await cleanupFixtures(db,fresh);
    }
  }
  await t.test('legacy ticket without manual hash rejects UUID and can obtain a new manual code', async () => {
    await withCancellationFixture(async ({fresh,bookingId,ticket,assertUntouched})=>{
      await db('tickets').where({id:ticket.ticketId}).update({manual_code_hash:null});
      assert.equal((await check(fresh.staffB,{ticketCode:ticket.ticketId})).status,400);
      assert.equal((await check(fresh.staffB,{ticketCode:ticket.manualCode})).status,404);
      await assertUntouched();
      const rotated=await db.transaction(trx=>rotateTicketQrForAuthorizedBooking(trx,{ticketId:ticket.ticketId,verifiedBookingId:bookingId}));
      assert.equal((await check(fresh.staffB,{qrCode:ticket.qrCode})).status,404);
      assert.equal((await check(fresh.staffB,{ticketCode:rotated.manualCode})).status,200);
      assert.equal((await check(fresh.staffB,{qrCode:rotated.qrCode})).status,409);
      assert.equal((await audit(ticket.ticketId)).length,1);
    });
  });
  await t.test('concurrent rotation and old manual check-in serialize on Booking lock', async () => {
    await withCancellationFixture(async ({fresh,bookingId,ticket,checkManual,assertUntouched})=>{
      const [rotation,attempt]=await Promise.allSettled([
        db.transaction(trx=>rotateTicketQrForAuthorizedBooking(trx,{ticketId:ticket.ticketId,verifiedBookingId:bookingId})),
        checkManual(),
      ]);
      assert.equal(attempt.status,'fulfilled');
      if(rotation.status==='fulfilled') {
        assert.equal(attempt.value.status,404);
        await assertUntouched();
        assert.equal((await check(fresh.staffB,{ticketCode:rotation.value.manualCode})).status,200);
      } else {
        assert.equal(rotation.reason.code,'TICKET_NOT_VALID');
        assert.equal(attempt.value.status,200);
      }
      assert.equal((await audit(ticket.ticketId)).length,1);
    });
  });
  await t.test('pending and refunded intents reject manual/QR, without leaking state to foreign staff', async () => {
    await withCancellationFixture(async ({fresh,bookingId,payment,ticket,createIntent,checkManual,checkQr,assertUntouched})=>{
      assert.equal((await createIntent()).status,'refund_pending');
      const foreign = await check(fresh.staffA,{ticketCode:ticket.manualCode});
      assert.equal(foreign.status,403); assert.equal(foreign.body.error.code,'FORBIDDEN_CINEMA_SCOPE');
      for(const status of ['refund_pending','refunded']) {
        if(status==='refunded') {
          await db('payments').where({id:payment.id}).update({status:'refunded',refunded_at:new Date()});
          assert.equal((await createIntent()).status,'refunded');
        }
        for(const call of [checkManual,checkQr]) {
          const response=await call();
          assert.equal(response.status,409); assert.equal(response.body.error.code,'CANCELLATION_IN_PROGRESS');
        }
        await assertUntouched();
        assert.equal((await db('bookings').where({id:bookingId}).first()).status,'confirmed');
      }
    });
  });
  await t.test('definitive failed refund permits valid check-in; completed cancellation does not', async () => {
    await withCancellationFixture(async ({bookingId,createIntent,checkManual})=>{
      await createIntent();
      await db('booking_cancellation_intents').where({booking_id:bookingId}).update({status:'failed'});
      const response=await checkManual(); assert.equal(response.status,200);
    });
    await withCancellationFixture(async ({fresh,bookingId,payment,ticket,createIntent,checkManual})=>{
      await createIntent();
      const now=new Date();
      // Simulate the final persisted state; this is not a test of the future refund endpoint.
      await db.transaction(async trx=>{
        await trx('payments').where({id:payment.id}).update({status:'refunded',refunded_at:now});
        await trx('bookings').where({id:bookingId}).update({status:'cancelled'});
        await trx('tickets').where({id:ticket.ticketId}).update({status:'cancelled'});
        await trx('showtime_seats').where({showtime_id:fresh.showtimes[1]}).update({status:'available'});
        await trx('booking_cancellation_intents').where({booking_id:bookingId}).update({status:'completed',refunded_at:now,completed_at:now});
      });
      const response=await checkManual(); assert.equal(response.status,409); assert.equal(response.body.error.code,'TICKET_NOT_VALID');
      assert.equal((await audit(ticket.ticketId)).length,0);
    });
  });
  await t.test('check-in first prevents creation of a cancellation intent for a used ticket', async () => {
    await withCancellationFixture(async ({bookingId,ticket,createIntent,checkManual})=>{
      assert.equal((await checkManual()).status,200);
      await assert.rejects(createIntent,err=>err instanceof TicketServiceError && err.code==='TICKET_ALREADY_CHECKED_IN');
      assert.equal(await db('booking_cancellation_intents').where({booking_id:bookingId}).first(),undefined);
      assert.equal((await audit(ticket.ticketId)).length,1);
    });
  });
  await t.test('concurrent cancellation-intent creation and API check-in have exactly one winner', async () => {
    await withCancellationFixture(async ({bookingId,ticket,createIntent,checkManual,assertUntouched})=>{
      const [intentResult,checkResult] = await Promise.allSettled([createIntent(),checkManual()]);
      assert.equal(checkResult.status,'fulfilled');
      const response=checkResult.value;
      if(intentResult.status==='fulfilled') {
        assert.equal(intentResult.value.status,'refund_pending');
        assert.equal(response.status,409); assert.equal(response.body.error.code,'CANCELLATION_IN_PROGRESS');
        await assertUntouched();
      } else {
        assert.ok(intentResult.reason instanceof TicketServiceError);
        assert.equal(intentResult.reason.code,'TICKET_ALREADY_CHECKED_IN');
        assert.equal(response.status,200);
        assert.equal(await db('booking_cancellation_intents').where({booking_id:bookingId}).first(),undefined);
        assert.equal((await db('tickets').where({id:ticket.ticketId}).first()).status,'used');
        assert.equal((await audit(ticket.ticketId)).length,1);
      }
    });
  });
  await t.test('D-06 OTP rotates both credentials while refund pending; D-07 blocks both until definitive refund failure', async () => {
    await withCancellationFixture(async ({fresh,bookingId,ticket,createIntent,checkQr,assertUntouched})=>{
      await createIntent();
      const email=`d07-lookup-${randomUUID()}@example.invalid`;
      const secret=`d07-integration-${randomUUID()}`;
      const lookupIp=`d07-lookup-${randomUUID()}`;
      const verifyIp=`d07-verify-${randomUUID()}`;
      const booking=await db('bookings').where({id:bookingId}).first('reference_code');
      await db('bookings').where({id:bookingId}).update({guest_email:email});
      const sent=[]; const delivered=[];
      const service=createTicketLookupService(db,{secret,mailer:{configured:true,async sendOtp(msg){sent.push(msg);},async sendConfirmation(msg){delivered.push(msg);}},logger:{warn:()=>{}}});
      const keys=[`lookup-ip:${lookupIp}`,`lookup-email:${email}`,`lookup-booking:${bookingId}`,`verify-ip:${verifyIp}`];
      try {
        const start=await service.request({referenceCode:booking.reference_code,email},lookupIp);
        keys.push(`verify-id:${start.lookupId}`);
        assert.equal(sent.length,1);
        const verified=await service.verify({lookupId:start.lookupId,code:sent[0].code},verifyIp);
        assert.equal(verified.booking.referenceCode,booking.reference_code);
        assert.equal(verified.tickets.length,1);
        assert.ok(verified.tickets[0].qrDataUrl.startsWith('data:image/png;base64,'));
        // Use the internal sandbox mailer payload, not a public raw credential.
        // D-06's dedicated regression separately tests the public response policy.
        const currentQr=delivered[0].tickets[0].qrCode;
        assert.ok(currentQr && currentQr!==ticket.qrCode);
        const oldQr=await checkQr(); assert.equal(oldQr.status,404);
        const currentManual=verified.tickets[0].manualCode;
        assert.ok(currentManual && currentManual!==ticket.manualCode);
        assert.equal(currentManual,delivered[0].tickets[0].manualCode);
        assert.equal((await check(fresh.staffB,{ticketCode:ticket.manualCode})).status,404);
        assert.equal((await check(fresh.staffB,{ticketCode:currentManual})).status,409);
        const submit=()=>check(fresh.staffB,{qrCode:currentQr});
        const blocked=await submit();
        assert.equal(blocked.status,409); assert.equal(blocked.body.error.code,'CANCELLATION_IN_PROGRESS');
        await assertUntouched();
        await db('booking_cancellation_intents').where({booking_id:bookingId}).update({status:'failed'});
        const accepted=await check(fresh.staffB,{ticketCode:currentManual}); assert.equal(accepted.status,200);
        assert.equal((await submit()).status,409);
        assert.equal((await audit(ticket.ticketId)).length,1);
      } finally {
        const hashes=keys.map(key=>createHmac('sha256',secret).update(key).digest('hex'));
        await db('ticket_lookup_rate_limits').whereIn('key_hash',hashes).del();
      }
    });
  });
  await t.test('revoking assignment takes effect even with an existing valid JWT', async () => {
    await db('staff_assignments').where({user_id:f.staffA.userId}).del();
    assert.equal((await check(f.staffA,code(4))).status,403);
    assert.equal((await attendees(f.staffA,f.showtimes[0])).status,403);
  });
});
