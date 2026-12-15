import { expect, it } from 'vitest';
import * as backendAuth from '../../../../backend/src/modules/auth/auth.validation.js';
import * as backendCinema from '../../../../backend/src/modules/cinema/cinema.schema.js';
import { loginSchema, registerSchema, verifySchema } from './auth.schemas.js';
import { cinemaSchema, roomSchema } from '../cinema/cinema.schemas.js';

const pairs = {
  login: [loginSchema, backendAuth.loginSchema],
  register: [registerSchema, backendAuth.registerSchema],
  verify: [verifySchema, backendAuth.verifyEmailSchema],
  createCinema: [cinemaSchema, backendCinema.createCinemaSchema],
  updateCinema: [cinemaSchema, backendCinema.updateCinemaSchema],
  createRoom: [roomSchema, backendCinema.createRoomSchema],
  updateRoom: [roomSchema, backendCinema.updateRoomSchema],
};
const email = 'user@example.com';
const password = 'Abcdefg1';
const address = 'Hà Nội';
const longEmail = `user@${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(60)}.com`;

// Only known differences specify a separate backend outcome.
it.each([
  ['login', 'valid credentials', { email, password }, true],
  ['login', 'empty password', { email, password: '' }, false],
  ['login', 'missing email', { password }, false],
  ['login', '128-character password', { email, password: 'a'.repeat(128) }, true],
  ['login', '129-character password', { email, password: 'a'.repeat(129) }, false],
  ['register', 'valid trimmed email', { email: ' User+test@EXAMPLE.com ', password }, true],
  ['register', 'malformed email', { email: 'user@localhost', password }, false],
  ['register', 'consecutive dots in email', { email: 'a..b@example.com', password }, false],
  ['register', 'overlong email', { email: longEmail, password }, false],
  ['register', 'seven-character password', { email, password: 'Abcdef1' }, false],
  ['register', 'missing uppercase', { email, password: 'abcdefg1' }, false],
  ['register', 'missing lowercase', { email, password: 'ABCDEFG1' }, false],
  ['register', 'missing digit', { email, password: 'Abcdefgh' }, false],
  ['register', 'embedded newline', { email, password: 'Abcd1\nefg' }, false],
  ['register', '128-character password', { email, password: password + 'a'.repeat(120) }, true],
  ['register', '129-character password', { email, password: password + 'a'.repeat(121) }, false],
  ['verify', 'valid code', { email, password, code: '012345' }, true],
  ['verify', 'short code', { email, password, code: '12345' }, false],
  ['verify', 'non-numeric code', { email, password, code: '12345a' }, false],
  ['verify', 'missing code', { email, password }, false],
  ['verify', 'missing password', { email, code: '012345' }, false],
  ['verify', 'weak password', { email, password: 'abcdefgh', code: '012345' }, false],
  ['createCinema', 'maximum lengths', { name: 'a'.repeat(255), address: 'b'.repeat(500) }, true],
  ['createCinema', 'overlong name', { name: 'a'.repeat(256), address }, false],
  ['createCinema', 'overlong address', { name: 'Rạp 1', address: 'b'.repeat(501) }, false],
  ['createCinema', 'blank name', { name: ' ', address }, false],
  ['createCinema', 'missing address', { name: 'Rạp 1' }, false],
  ['createCinema', 'unexpected field', { name: 'Rạp 1', address, extra: true }, true, false],
  ['updateCinema', 'full update', { name: 'Rạp 1', address }, true],
  ['updateCinema', 'partial update', { name: 'Rạp 1' }, false, true],
  ['updateCinema', 'empty update object', {}, false, true],
  ['updateCinema', 'unexpected field', { name: 'Rạp 1', address, extra: true }, true, false],
  ['createRoom', 'maximum length', { name: 'a'.repeat(80) }, true],
  ['createRoom', 'overlong name', { name: 'a'.repeat(81) }, false],
  ['createRoom', 'missing name', {}, false],
  ['createRoom', 'unexpected field', { name: 'Phòng 1', extra: true }, true, false],
  ['updateRoom', 'trimmed name', { name: ' Phòng 1 ' }, true],
  ['updateRoom', 'blank name', { name: ' ' }, false],
  ['updateRoom', 'unexpected field', { name: 'Phòng 1', extra: true }, true, false],
])('%s / %s', (form, _scenario, input, frontendExpected, backendExpected = frontendExpected) => {
  const [frontend, backend] = pairs[form];
  const fe = frontend.safeParse(input);
  const be = backend.safeParse(input);
  expect(fe.success).toBe(frontendExpected);
  expect(be.success).toBe(backendExpected);
  // Frontend auth retains the user's email case; compare the equivalent normalized input.
  if (fe.success && be.success) {
    const normalized = fe.data.email ? { ...fe.data, email: fe.data.email.toLowerCase() } : fe.data;
    expect(normalized).toEqual(be.data);
  }
});

// IDs come from selected records, outside the editable frontend form schemas.
it.each([
  ['cinema', backendCinema.cinemaIdParamSchema, { id: '11111111-1111-4111-8111-111111111111' }, true],
  ['cinema', backendCinema.cinemaIdParamSchema, { id: 'not-a-uuid' }, false],
  ['room', backendCinema.roomIdParamSchema, { id: '11111111-1111-4111-8111-111111111111' }, true],
  ['room', backendCinema.roomIdParamSchema, {}, false],
])('checks backend %s route UUIDs separately (%j)', (_resource, schema, input, expected) => {
  expect(schema.safeParse(input).success).toBe(expected);
});
