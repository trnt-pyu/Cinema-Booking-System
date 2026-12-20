// Real HTTP against the running Core (3030) and Payment Service (3031): another Customer touching a booking they do not own.
import knex from 'knex';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const OUT = process.env.OUT ?? '.';
const db = knex({ client: 'pg', connection: process.env.DATABASE_URL });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
const login = async (email, password) => {
  const r = await fetch('http://127.0.0.1:3030/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5175' }, body: JSON.stringify({ email, password }) });
  return (await r.json()).data.accessToken;
};
const owner = await login('e2e.customer@example.test', (process.env.FIXTURE_PASSWORD ?? (() => { throw new Error('FIXTURE_PASSWORD required'); })()));
const other = await login('e2e.other@example.test', (process.env.FIXTURE_OTHER_PASSWORD ?? (() => { throw new Error('FIXTURE_OTHER_PASSWORD required'); })()));
const ownerUser = await db('users').where({ email: 'e2e.customer@example.test' }).first('id');
const booking = await db('bookings').where({ user_id: ownerUser.id, status: 'confirmed' }).first(['id']);
const missing = randomUUID();
const call = async (method, base, path, token, body) => {
  const r = await fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) });
  let j = {}; try { j = await r.json(); } catch { /* empty */ }
  // Admit fixed outcomes only; never log a raw response, bearer value or error text.
  if (r.status === 404 && j.error?.code === 'BOOKING_NOT_FOUND') return '404 BOOKING_NOT_FOUND';
  if (r.status === 401 && j.error?.code === 'UNAUTHORIZED') return '401 UNAUTHORIZED';
  if (r.status === 200 && r.ok) return '200 ok';
  return `UNEXPECTED_RESPONSE status=${r.status} code=${j.error?.code ?? 'none'}`;
};
const CORE = 'http://127.0.0.1:3030'; const PAY = 'http://127.0.0.1:3031';
const cases = [
  ['POST /bookings/:id/cancel', (id) => call('POST', CORE, `/api/v1/bookings/${id}/cancel`, other, {})],
  ['DELETE /bookings/:id/hold', (id) => call('DELETE', CORE, `/api/v1/bookings/${id}/hold`, other)],
  ['POST /payments/process', (id) => call('POST', PAY, '/api/v1/payments/process', other, { bookingId: id, paymentMethod: 'simulator_card' })],
  ['GET /payments/:bookingId', (id) => call('GET', PAY, `/api/v1/payments/${id}`, other)],
];
for (const [name, run] of cases) {
  const foreign = await run(booking.id);
  const absent = await run(missing);
  check(`IDOR ${name}: another Customer gets 404 BOOKING_NOT_FOUND, identical to a booking that does not exist`, foreign === '404 BOOKING_NOT_FOUND' && foreign === absent, `foreign=[${foreign}] missing=[${absent}]`);
}
const ownRead = await call('GET', PAY, `/api/v1/payments/${booking.id}`, owner);
check('control: the owner still reads their own payment (200)', ownRead.startsWith('200'), ownRead);
const noAuth = await call('GET', PAY, `/api/v1/payments/${booking.id}`, 'invalid.token.value');
check('control: an invalid token is still 401, not 404', noAuth === '401 UNAUTHORIZED');
const state = await db('bookings').where({ id: booking.id }).first('status');
check('the foreign attempts changed nothing (booking still confirmed)', state.status === 'confirmed', state.status);
await db.destroy();
const failed = results.filter((r) => !r.ok);
console.log(`\nSUMMARY ${results.length - failed.length}/${results.length} passed`);
writeFileSync(`${OUT}/e2e-idor-404-log.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
