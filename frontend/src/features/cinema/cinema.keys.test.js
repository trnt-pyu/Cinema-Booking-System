import { expect, it } from 'vitest';
import { adminCinemaKeys, publicCinemaKeys } from './cinema.keys.js';

it('keeps public and admin cinema query namespaces disjoint for identical parameters', () => {
  const params = { page: 1, limit: 10, q: '' };
  expect(publicCinemaKeys.list(params)).not.toEqual(adminCinemaKeys.list(params));
  expect(publicCinemaKeys.list(params).slice(0, adminCinemaKeys.all.length)).not.toEqual(adminCinemaKeys.all);
  expect(adminCinemaKeys.list(params).slice(0, publicCinemaKeys.lists.length)).not.toEqual(publicCinemaKeys.lists);
});
