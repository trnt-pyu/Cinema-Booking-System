import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const members = new Set(['@thandan1241', '@ntnghia1612', '@trnt-pyu']);
const rules = readFileSync(new URL('../CODEOWNERS', import.meta.url), 'utf8')
  .split(/\r?\n/).map(line => line.split('#')[0].trim()).filter(Boolean)
  .map(line => line.split(/\s+/));

test('every ownership rule has at least two distinct active collaborators', () => {
  assert.equal(rules[0]?.[0], '*', 'keep the default rule first');
  const seen = new Set();
  for (const [path, ...owners] of rules) {
    assert.ok(!seen.has(path), 'duplicate rule ' + path);
    seen.add(path);
    assert.ok(new Set(owners).size >= 2, 'missing peer for ' + path);
    for (const owner of owners) assert.ok(members.has(owner), 'inactive owner for ' + path);
  }
});

test('booking and payment have both independent peers on client and server', () => {
  for (const area of ['/backend/src/modules/', '/frontend/src/features/']) {
    for (const feature of ['booking', 'payment']) {
      const path = area + feature + '/';
      const rule = rules.find(([pattern]) => pattern === path);
      assert.deepEqual(new Set(rule?.slice(1)), new Set(['@thandan1241', '@ntnghia1612']), path);
    }
  }
});
