import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import knex from 'knex';
import { openD12RuntimePool } from '../helpers/d12-role-pools.js';
import request from 'supertest';
import { assertHttpResponse } from '../../scripts/d13-openapi-check.mjs';
import { createApp } from '../../src/app.js';
import { createPaymentApp } from '../../src/payment-app.js';
import { createPaymentHistoryClient } from '../../src/modules/booking/payment-history.client.js';
import { testServiceIdentities } from '../helpers/service-identities.js';
import { once } from 'node:events';
import { SERVICE_SCOPES,SERVICE_TOKEN_HEADER } from '../../src/security/service-token.js';
import { signInternalRequest } from '../../src/modules/payment/internal-signing.js';
import { signRequestCorrelation } from '../../src/security/request-correlation.js';
import { paymentHistoryPath } from '../../src/modules/payment/payment-history-contract.js';
import { signTestToken, TEST_JWT_SECRET } from '../helpers/auth-token.js';

const connection = process.env.TEST_DATABASE_URL;
if (!connection) throw new Error('TEST_DATABASE_URL must point to dedicated cinema_test');
if (decodeURIComponent(new URL(connection).pathname.slice(1)) !== 'cinema_test') {
  throw new Error('Refusing to run outside cinema_test');
}

const db = knex({ client: 'pg', connection, pool: { min: 0, max: 6 } });

test('C-08: booking history ownership, manager scope and state read model', async (t) => {
  let coreRestricted, paymentRestricted, paymentServer;
  const tag = randomUUID();
  const created = {
    cinemas: [],
    rooms: [],
    movies: [],
    showtimes: [],
    seats: [],
    showtimeSeats: [],
    users: [],
    bookings: [],
    bookingSeats: [],
    payments: [],
    products: [],
  };

  t.after(async () => {
    try {
      const bookingIds = created.bookings.map((row) => row.id);
      const userIds = created.users.map((row) => row.id);
      const showtimeIds = created.showtimes.map((row) => row.id);
      const roomIds = created.rooms.map((row) => row.id);
      const cinemaIds = created.cinemas.map((row) => row.id);
      if (bookingIds.length) {
        await db('tickets').whereIn('booking_id', bookingIds).del();
        const paymentIds = db('payments').whereIn('booking_id', bookingIds).select('id');
        await db('payment_confirmation_outbox').whereIn('payment_id', paymentIds).del();
        await db('payments').whereIn('booking_id', bookingIds).del();
        await db('booking_items').whereIn('booking_id', bookingIds).del();
        await db('booking_seats').whereIn('booking_id', bookingIds).del();
        await db('bookings').whereIn('id', bookingIds).del();
      }
      if (showtimeIds.length) {
        await db('showtime_seats').whereIn('showtime_id', showtimeIds).del();
        await db('prices').whereIn('showtime_id', showtimeIds).del();
        await db('showtimes').whereIn('id', showtimeIds).del();
      }
      if (roomIds.length) await db('seats').whereIn('room_id', roomIds).del();
      if (userIds.length) await db('staff_assignments').whereIn('user_id', userIds).del();
      if (userIds.length) await db('users').whereIn('id', userIds).del();
      if (roomIds.length) await db('rooms').whereIn('id', roomIds).del();
      if (created.movies.length) {
        await db('movies').whereIn('id', created.movies.map((row) => row.id)).del();
      }
      if (created.products.length) {
        await db('products').whereIn('id', created.products.map((row) => row.id)).del();
      }
      if (cinemaIds.length) await db('cinemas').whereIn('id', cinemaIds).del();
    } finally {
      if(paymentServer?.listening)await new Promise((resolve,reject)=>paymentServer.close(error=>error?reject(error):resolve()));
      await Promise.all([db.destroy(), coreRestricted?.destroy(),paymentRestricted?.destroy()]);
    }
  });

  // Register cleanup before opening runtime connections or constructing the app.
  coreRestricted = await openD12RuntimePool(connection, 'core');
  const app = createApp({ database: coreRestricted ?? db });
  app.locals.jwtSecret = TEST_JWT_SECRET;
  // Real signed HTTP for both regular and restricted integration. No Core SQL fallback.
  paymentRestricted=await openD12RuntimePool(connection,'payment');
  const identities=testServiceIdentities(),apiKey='c08-test-api-key-at-least-32-bytes',hmacSecret='c08-test-hmac-secret-at-least-32-bytes';
  const receiver=createPaymentApp({database:paymentRestricted??db,internalApiKey:apiKey,internalHmacSecret:hmacSecret});
  receiver.locals.serviceIdentity=identities.payment;
  paymentServer=receiver.listen(0,'127.0.0.1');
  await once(paymentServer,'listening');
  const client=createPaymentHistoryClient({baseUrl:'http://127.0.0.1:'+paymentServer.address().port,apiKey,hmacSecret,serviceIdentity:identities.core});
  const batches=[];
  // Exercise the actual new endpoint, not just the shared middleware tests.
  const sampleId=randomUUID();
  function envelope(body,timestamp=String(Math.floor(Date.now()/1000))){
    const eventId=randomUUID(),requestId=randomUUID();
    const signature=signInternalRequest({body,source:'core-service',eventId,timestamp,method:'POST',path:paymentHistoryPath},hmacSecret);
    return {'Content-Type':'application/json','X-Internal-Api-Key':apiKey,[SERVICE_TOKEN_HEADER]:identities.core.issue(SERVICE_SCOPES.paymentHistory),
      'X-Internal-Source':'core-service','X-Internal-Event-Id':eventId,'X-Internal-Timestamp':timestamp,'X-Internal-Signature':signature,
      'X-Request-Id':requestId,'X-Internal-Request-Id-Proof':signRequestCorrelation(hmacSecret,signature,requestId)};
  }
  // Fetch sends the precise signed JSON bytes, without SuperAgent serialization.
  const send=async(body,headers)=>{
    const response=await fetch('http://127.0.0.1:'+paymentServer.address().port+paymentHistoryPath,
      {method:'POST',headers,body,signal:AbortSignal.timeout(5000)});
    return {status:response.status,headers:Object.fromEntries(response.headers),body:await response.json()};
  };
  const sample=JSON.stringify({bookingIds:[sampleId]});
  const authCases=[
    [sample,{...envelope(sample),'X-Internal-Api-Key':'wrong'},401],
    [sample,{...envelope(sample),[SERVICE_TOKEN_HEADER]:identities.core.issue(SERVICE_SCOPES.refund)},401],
    [sample,{...envelope(sample),'X-Internal-Signature':'0'.repeat(64)},401],
    [JSON.stringify({bookingIds:[randomUUID()]}),envelope(sample),401],
    [sample,envelope(sample,String(Math.floor(Date.now()/1000)-3600)),401],
    [sample,{...envelope(sample),'X-Internal-Request-Id-Proof':'0'.repeat(64)},401],
  ];
  for(const [body,headers,status] of authCases){
    const rejected=await send(body,headers);assert.equal(rejected.status,status);assert.equal(rejected.headers['cache-control'],'no-store');
  }
  for(const payload of [{bookingIds:[]},{bookingIds:[sampleId,sampleId]},{bookingIds:Array.from({length:101},()=>randomUUID())},{bookingIds:[sampleId],userId:sampleId}]){
    const body=JSON.stringify(payload);const result=await send(body,envelope(body));
    assert.equal(result.status,400,'signed invalid DTO: '+String(result.body?.error?.code));
  }
  const readOnlyHeaders=envelope(sample);
  for(let i=0;i<2;i++){
    const result=await send(sample,readOnlyHeaders);
    assertHttpResponse('/internal/v1/payments/booking-history','post',200,result);assert.deepEqual(result.body,{data:[{bookingId:sampleId,payment:null}]});
  }
  const mismatch=createPaymentHistoryClient({baseUrl:'http://127.0.0.1:1',apiKey,hmacSecret,serviceIdentity:identities.core,
    fetchImpl:async()=>new Response(JSON.stringify({data:[{bookingId:randomUUID(),payment:null}]}),{status:200})});
  await assert.rejects(mismatch([sampleId]),error=>error.code==='PAYMENT_HISTORY_UNAVAILABLE');
  app.locals.paymentHistory=(ids,requestId)=>{batches.push([...ids]);return client(ids,requestId)};
  if(coreRestricted){
    await assert.rejects(coreRestricted('payments').select('booking_id','status'),error=>error.code==='42501');
    await assert.rejects(coreRestricted('payment_confirmation_outbox').select('payment_id','status'),error=>error.code==='42501');
  }

  const createBookingFixture = async ({
    customer,
    cinema,
    roomName,
    amountVnd,
    status,
    referenceCode,
    paymentStatus = 'succeeded',
    confirmationStatus = 'completed',
    issueTicket = false,
    guestInfo = null,
    item = null,
    createdAt = new Date(),
  }) => {
    const [room] = await db('rooms').insert({
      cinema_id: cinema.id,
      name: `${roomName} ${tag}`,
    }).returning(['id']);
    const [seat] = await db('seats').insert({
      room_id: room.id,
      row_label: 'A',
      seat_number: 1,
      seat_type: 'standard',
    }).returning(['id']);
    const [movie] = await db('movies').insert({
      title: `C08 movie ${tag}`,
      duration_minutes: 100,
    }).returning(['id']);
    const [showtime] = await db('showtimes').insert({
      movie_id: movie.id,
      room_id: room.id,
      starts_at: new Date(Date.now() + 86400000),
      ends_at: new Date(Date.now() + 90000000),
      status: 'on_sale',
    }).returning(['id']);
    const [showtimeSeat] = await db('showtime_seats').insert({
      showtime_id: showtime.id,
      seat_id: seat.id,
      status: status === 'confirmed' ? 'sold' : 'held',
      hold_expires_at: status === 'confirmed' ? null : new Date(Date.now() + 600000),
    }).returning(['id']);
    const [booking] = await db('bookings').insert({
      user_id: customer?.id || null,
      showtime_id: showtime.id,
      reference_code: referenceCode,
      guest_email: customer ? null : guestInfo.email,
      guest_full_name: customer ? null : guestInfo.fullName,
      guest_phone: customer ? null : guestInfo.phone,
      status,
      total_amount_vnd: amountVnd,
      created_at: createdAt,
      updated_at: createdAt,
    }).returning(['id', 'reference_code', 'guest_email']);
    const [bookingSeat] = await db('booking_seats').insert({
      booking_id: booking.id,
      showtime_seat_id: showtimeSeat.id,
      unit_price_vnd: amountVnd,
    }).returning(['id']);
    const [payment] = await db('payments').insert({
      booking_id: booking.id,
      amount_vnd: amountVnd,
      status: paymentStatus,
      idempotency_key: randomUUID(),
      provider_reference: `C08-${tag}-${randomUUID()}`,
      paid_at: paymentStatus === 'succeeded' ? new Date() : null,
    }).returning(['id']);
    await db('payment_confirmation_outbox').insert({
      payment_id: payment.id,
      event_id: randomUUID(),
      payload: { bookingId: booking.id, paymentId: payment.id },
      status: confirmationStatus,
    });
    if (item) {
      await db('booking_items').insert({
        booking_id: booking.id,
        product_id: item.productId,
        quantity: item.quantity,
        unit_price_vnd: item.unitPriceVnd,
      });
    }
    if (issueTicket) {
      await db('tickets').insert({
        booking_id: booking.id,
        booking_seat_id: bookingSeat.id,
        qr_token_hash: `c08-${randomUUID()}`,
        status: 'valid',
      });
    }

    created.cinemas.push(cinema);
    created.rooms.push(room);
    created.movies.push(movie);
    created.showtimes.push(showtime);
    created.seats.push(seat);
    created.showtimeSeats.push(showtimeSeat);
    created.bookings.push(booking);
    created.bookingSeats.push(bookingSeat);
    created.payments.push(payment);
    return booking;
  };

  const [cinemaA] = await db('cinemas').insert({
    name: `C08 Cinema A ${tag}`,
    address: 'Synthetic C08 cinema A',
  }).returning(['id']);
  const [cinemaB] = await db('cinemas').insert({
    name: `C08 Cinema B ${tag}`,
    address: 'Synthetic C08 cinema B',
  }).returning(['id']);
  const [product] = await db('products').insert({
    name: `C08 combo ${tag}`,
    price_vnd: 50000,
  }).returning(['id', 'name']);
  created.products.push(product);
  const users = await db('users').insert([
    {
      email: `c08-customer-a-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'customer',
      email_verified: true,
    },
    {
      email: `c08-customer-b-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'customer',
      email_verified: true,
    },
    {
      email: `c08-manager-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'manager',
      email_verified: true,
    },
    {
      email: `c08-admin-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'admin',
      email_verified: true,
    },
    {
      email: `c08-customer-empty-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'customer',
      email_verified: true,
    },
    {
      email: `c08-manager-empty-${tag}@example.invalid`,
      password_hash: 'integration-test-only',
      role: 'manager',
      email_verified: true,
    },
  ]).returning(['id', 'role', 'email']);
  created.users.push(...users);
  const [customerA, customerB, manager, adminUser, emptyCustomer, unassignedManager] = users;
  await db('staff_assignments').insert({
    user_id: manager.id,
    cinema_id: cinemaA.id,
    role: 'manager',
  });

  const bookingA = await createBookingFixture({
    customer: customerA,
    cinema: cinemaA,
    roomName: 'Room A',
    amountVnd: 180000,
    status: 'pending',
    referenceCode: `BK-C08-A-${tag}`,
    confirmationStatus: 'processing',
    item: {
      productId: product.id,
      quantity: 1,
      unitPriceVnd: 50000,
    },
    createdAt: new Date('2026-02-01T03:00:00.000Z'),
  });
  const bookingB = await createBookingFixture({
    customer: customerB,
    cinema: cinemaB,
    roomName: 'Room B',
    amountVnd: 240000,
    status: 'confirmed',
    referenceCode: `BK-C08-B-${tag}`,
    issueTicket: true,
    createdAt: new Date('2026-01-01T03:00:00.000Z'),
  });
  const guestBooking = await createBookingFixture({
    customer: null,
    cinema: cinemaA,
    roomName: 'Room Guest',
    amountVnd: 100000,
    status: 'pending',
    referenceCode: `BK-C08-GUEST-${tag}`,
    paymentStatus: 'pending',
    confirmationStatus: 'pending',
    guestInfo: {
      email: 'ab@example.com',
      fullName: 'C08 Guest',
      phone: '0901234567',
    },
    createdAt: new Date('2026-03-01T03:00:00.000Z'),
  });
  created.cinemas = created.cinemas.filter(
    (value, index, values) => values.findIndex((item) => item.id === value.id) === index,
  );

  const customerToken = signTestToken({ userId: customerA.id, role: 'customer' });
  const managerToken = signTestToken({ userId: manager.id, role: 'manager', cinemaId: cinemaA.id });
  const adminToken = signTestToken({ userId: adminUser.id, role: 'admin' });
  const assertNoStore = (response) => assert.equal(response.headers['cache-control'], 'no-store');
  const customerHistory = await request(app)
    .get('/api/v1/bookings/me?status=pending&fromDate=2026-02-01&toDate=2026-02-01&page=1&limit=1')
    .set('Authorization', `Bearer ${customerToken}`);
  assertHttpResponse('/api/v1/bookings/me','get',200,customerHistory);
  assertNoStore(customerHistory);
  assert.equal(customerHistory.body.data.length, 1);
  assert.equal(customerHistory.body.data[0].bookingId, bookingA.id);
  assert.equal(customerHistory.body.data[0].status, 'pending');
  assert.deepEqual(customerHistory.body.data[0].payment, {
    status: 'succeeded',
    confirmationStatus: 'processing',
  });
  assert.deepEqual(customerHistory.body.data[0].items, [{
    name: product.name,
    quantity: 1,
    unitPriceVnd: 50000,
  }]);
  assert.equal(customerHistory.body.data[0].customer, undefined);

  const ownerDetail = await request(app)
    .get(`/api/v1/bookings/${bookingA.reference_code}`)
    .set('Authorization', `Bearer ${customerToken}`);
  assertHttpResponse('/api/v1/bookings/{referenceCode}','get',200,ownerDetail);
  assertNoStore(ownerDetail);
  assert.equal(ownerDetail.body.data.bookingId, bookingA.id);

  const emptyHistory = await request(app)
    .get('/api/v1/bookings/me')
    .set('Authorization', `Bearer ${signTestToken({
      userId: emptyCustomer.id,
      role: 'customer',
    })}`);
  assertHttpResponse('/api/v1/bookings/me','get',200,emptyHistory);
  assertNoStore(emptyHistory);
  assert.deepEqual(emptyHistory.body.data, []);
  assert.equal(emptyHistory.body.pagination.total, 0);

  // Same email is not an ownership credential, including when the history is unfiltered.
  await db('bookings').where({ id: guestBooking.id }).update({ guest_email: customerA.email });
  const sameEmail = await request(app).get('/api/v1/bookings/me')
    .set('Authorization', 'Bearer ' + customerToken);
  assertHttpResponse('/api/v1/bookings/me', 'get', 200, sameEmail);
  assertNoStore(sameEmail);
  assert.deepEqual(sameEmail.body.data.map(row => row.bookingId), [bookingA.id]);
  assert.equal(sameEmail.body.pagination.total, 1);
  const deniedGuest = await request(app).get('/api/v1/bookings/' + guestBooking.reference_code)
    .set('Authorization', 'Bearer ' + customerToken);
  assert.equal(deniedGuest.status, 404);
  assertNoStore(deniedGuest);
  const deniedOwner = await request(app).get('/api/v1/bookings/' + bookingA.reference_code)
    .set('Authorization', 'Bearer ' + signTestToken({ userId: customerB.id, role: 'customer' }));
  assert.equal(deniedOwner.status, 404);
  assertNoStore(deniedOwner);
  await db('bookings').where({ id: guestBooking.id }).update({ guest_email: guestBooking.guest_email });

  const batchCount=batches.length;
  const otherBooking = await request(app)
    .get(`/api/v1/bookings/${bookingB.reference_code}`)
    .set('Authorization', `Bearer ${customerToken}`);
  assertHttpResponse('/api/v1/bookings/{referenceCode}','get',404,otherBooking);
  assertNoStore(otherBooking);
  assert.equal(otherBooking.body.error.code, 'BOOKING_NOT_FOUND');
  assert.equal(batches.length,batchCount,'IDOR denial must not call Payment');

  const guest = await request(app).get(`/api/v1/bookings/${bookingA.reference_code}`);
  assert.equal(guest.status, 401);
  assertNoStore(guest);
  const guestAdmin = await request(app).get('/api/v1/admin/bookings');
  assert.equal(guestAdmin.status, 401);
  assertNoStore(guestAdmin);

  const scoped = await request(app)
    .get('/api/v1/admin/bookings?sortBy=totalAmountVnd&sortOrder=asc&limit=100')
    .set('Authorization', `Bearer ${managerToken}`);
  assert.equal(scoped.status, 200);
  assertNoStore(scoped);
  assert.deepEqual(
    scoped.body.data.map((booking) => booking.bookingId),
    [guestBooking.id, bookingA.id],
  );
  assert.equal(scoped.body.summary.totalBookings, 2);

  const outOfScope = await request(app)
    .get(`/api/v1/admin/bookings?cinemaId=${cinemaB.id}`)
    .set('Authorization', `Bearer ${managerToken}`);
  assert.equal(outOfScope.status, 403);
  assertNoStore(outOfScope);
  assert.equal(outOfScope.body.error.code, 'FORBIDDEN_CINEMA_SCOPE');

  const unassigned = await request(app)
    .get('/api/v1/admin/bookings')
    .set('Authorization', `Bearer ${signTestToken({
      userId: unassignedManager.id,
      role: 'manager',
      cinemaId: null,
    })}`);
  assert.equal(unassigned.status, 403);
  assertNoStore(unassigned);
  assert.equal(unassigned.body.error.code, 'FORBIDDEN_CINEMA_SCOPE');

  const admin = await request(app)
    .get('/api/v1/admin/bookings?sortBy=totalAmountVnd&sortOrder=asc&limit=100')
    .set('Authorization', `Bearer ${adminToken}`);
  assertHttpResponse('/api/v1/admin/bookings','get',200,admin);
  assertNoStore(admin);
  assert.deepEqual(
    admin.body.data.map((booking) => booking.totalAmountVnd),
    [100000, 180000, 240000],
  );
  assert.deepEqual(admin.body.data[2].tickets, {
    count: 1,
    byStatus: { valid: 1, used: 0, cancelled: 0 },
  });
  assert.equal(admin.body.data[0].userId, undefined);
  assert.equal(admin.body.data[0].customer.emailMasked, 'a*@example.com');
  assert.equal(admin.body.data[1].customer.emailMasked, null);
  assert.equal(admin.body.data[1].payment.providerReference, undefined);
  assert.equal(admin.body.data[1].payment.idempotencyKey, undefined);

  const filtered = await request(app)
    .get('/api/v1/admin/bookings?status=confirmed&fromDate=2026-01-01&toDate=2026-01-31&query=C08-B')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(filtered.status, 200);
  assertNoStore(filtered);
  assert.deepEqual(filtered.body.data.map((booking) => booking.bookingId), [bookingB.id]);

  const paginated = await request(app)
    .get('/api/v1/admin/bookings?page=2&limit=1')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(paginated.status, 200);
  assertNoStore(paginated);
  assert.equal(paginated.body.pagination.total, 3);
  assert.equal(paginated.body.pagination.totalPages, 3);
  assert.equal(paginated.body.data.length, 1);
  assert.equal(paginated.body.data[0].bookingId, bookingA.id);

  const literalWildcard = await request(app)
    .get('/api/v1/admin/bookings?query=%25')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(literalWildcard.status, 200);
  assert.equal(literalWildcard.body.data.length, 0);

  const invalidSort = await request(app)
    .get('/api/v1/admin/bookings?sortBy=guestEmail')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(invalidSort.status, 400);
  assertNoStore(invalidSort);
  assert.equal(invalidSort.body.error.code, 'VALIDATION_ERROR');

  const injectedSearch = await request(app)
    .get('/api/v1/admin/bookings')
    .query({ query: "' OR 1=1 --" })
    .set('Authorization', `Bearer ${managerToken}`);
  assert.equal(injectedSearch.status, 200);
  assertNoStore(injectedSearch);
  assert.deepEqual(injectedSearch.body.data, []);
  const injectedSort = await request(app)
    .get('/api/v1/admin/bookings')
    .query({ sortBy: 'createdAt; DROP TABLE bookings' })
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(injectedSort.status, 400);
  assert.equal(injectedSort.body.error.code, 'VALIDATION_ERROR');
  assert.equal(Number((await db('bookings').whereIn('id', [bookingA.id, bookingB.id]).count('* as count'))[0].count), 2);
  assert.ok(batches.length>0&&batches.every(ids=>ids.length<=100));
  // Add a later attempt to prove deterministic latest Payment semantics remain unchanged.
  const [later]=await db('payments').insert({booking_id:bookingA.id,amount_vnd:180000,status:'failed',created_at:new Date(Date.now()+60000)}).returning('id');
  const latest=await client([bookingA.id,randomUUID()]);
  assert.deepEqual(latest,[{booking_id:bookingA.id,payment_status:'failed',confirmation_status:null}]);
  await db('payments').where({id:later.id}).del();
  app.locals.paymentHistory=createPaymentHistoryClient({baseUrl:'http://127.0.0.1:'+paymentServer.address().port,apiKey,hmacSecret,serviceIdentity:identities.core,fetchImpl:async()=>{throw new Error('synthetic outage')}});
  const outage=await request(app).get('/api/v1/bookings/me').set('Authorization',`Bearer ${customerToken}`);
  assert.equal(outage.status,503);
  assert.equal(outage.body.error.code,'PAYMENT_HISTORY_UNAVAILABLE');
  assertNoStore(outage);
});
