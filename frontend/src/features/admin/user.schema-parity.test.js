import { expect, it } from 'vitest';
import * as backend from '../../../../backend/src/modules/user/user.schema.js';
import * as frontend from './user.schemas.js';

const id = 'abcdefab-1234-4abc-8abc-abcdefabcdef';
const ids101 = Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`);
const ids100 = ids101.slice(0, 100);
const staff = { email: ' User@example.com ', password: 'Abcdefg1', cinemaIds: [id] };

it.each([
  ['createStaffSchema', 'valid', staff, true],
  ['createStaffSchema', 'email normalized before validation', { ...staff, email: 'K@example.com' }, true],
  ['createStaffSchema', 'upper-case UUID kept as sent', { ...staff, cinemaIds: [id.toUpperCase()] }, true],
  ['createStaffSchema', 'upper-case email with inner plus and tab', { ...staff, email: '  A.B+Tag@EXAMPLE.COM\t' }, true],
  ['createStaffSchema', 'invalid email', { ...staff, email: 'bad' }, false],
  ['createStaffSchema', 'weak password', { ...staff, password: 'abcdefgh' }, false],
  ['createStaffSchema', 'unknown key', { ...staff, extra: true }, false],
  ['createStaffSchema', 'bad UUID', { ...staff, cinemaIds: ['bad'] }, false],
  ['createStaffSchema', 'duplicates', { ...staff, cinemaIds: [id, id] }, false],
  ['createStaffSchema', 'case-insensitive duplicates', { ...staff, cinemaIds: [id, id.toUpperCase()] }, false],
  ['createStaffSchema', '100 IDs', { ...staff, cinemaIds: ids100 }, true],
  ['createStaffSchema', '101 IDs', { ...staff, cinemaIds: ids101 }, false],
  ['updateSchema', 'staff without scope', { role: 'staff', cinemaIds: [] }, true],
  ['updateSchema', 'manager with scope', { role: 'manager', cinemaIds: [id] }, true],
  ['updateSchema', 'customer with scope', { role: 'customer', cinemaIds: [id] }, false],
  ['updateSchema', 'unknown key', { role: 'staff', cinemaIds: [], extra: true }, false],
  ['updateSchema', 'bad UUID', { role: 'staff', cinemaIds: ['bad'] }, false],
  ['updateSchema', 'duplicates', { role: 'staff', cinemaIds: [id, id] }, false],
  ['updateSchema', 'case-insensitive duplicates', { role: 'staff', cinemaIds: [id, id.toUpperCase()] }, false],
  ['updateSchema', '100 IDs', { role: 'staff', cinemaIds: ids100 }, true],
  ['updateSchema', '101 IDs', { role: 'staff', cinemaIds: ids101 }, false],
  ['updateSchema', 'missing scope', { role: 'staff' }, false],
  ['userIdSchema', 'canonical UUID', id, true],
  ['userIdSchema', 'upper-case UUID', id.toUpperCase(), true],
  ['userIdSchema', 'not a UUID', 'user-1', false],
  ['userIdSchema', 'empty', '', false],
  ['patchSchema', 'role only', { role: 'staff' }, true],
  ['patchSchema', 'scope only', { cinemaIds: [id] }, true],
  ['patchSchema', 'empty', {}, false],
  ['patchSchema', 'unknown key', { role: 'staff', extra: true }, false],
  ['patchSchema', 'bad UUID', { cinemaIds: ['bad'] }, false],
  ['patchSchema', '100 IDs', { cinemaIds: ids100 }, true],
  ['patchSchema', '101 IDs', { cinemaIds: ids101 }, false],
  ['patchSchema', 'duplicates checked after merge', { cinemaIds: [id, id.toUpperCase()] }, true],
  ['patchSchema', 'role and scope checked after merge', { role: 'customer', cinemaIds: [id] }, true],
])('%s / %s', (schema, _scenario, input, expected) => {
  const fe = frontend[schema].safeParse(input);
  const be = backend[schema].safeParse(input);
  expect(fe.success).toBe(expected);
  expect(be.success).toBe(expected);
  // What the form would send must be exactly what the backend would act on (normalized email, UUIDs untouched).
  if (expected) expect(fe.data).toEqual(be.data);
});
