import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalMetadataChecks } from './ssr-metadata.mjs';

const expected = 'https://trusted.example.test/share/movies/00000000-0000-4000-8000-000000000001';
const canonical = '<link rel="canonical" href="' + expected + '">';
const og = '<meta property="og:url" content="' + expected + '">';
const page = (head, body = '') => '<html><head>' + head + '</head><body>' + body + '</body></html>';

test('trusted SSR metadata occurs exactly once in head', () => {
  assert.deepEqual(canonicalMetadataChecks(page(canonical + og), expected), { canonical: true, ogUrl: true });
  assert.deepEqual(canonicalMetadataChecks(page('', canonical + og), expected), { canonical: false, ogUrl: false });
  assert.deepEqual(canonicalMetadataChecks(page(canonical), expected), { canonical: true, ogUrl: false });
  assert.deepEqual(canonicalMetadataChecks(page(og), expected), { canonical: false, ogUrl: true });
});
test('conflicting and duplicate declarations fail even when correct tag is present', () => {
  assert.deepEqual(canonicalMetadataChecks(page(canonical + og + "<link href='https://evil.example.test' rel='canonical'>"), expected), { canonical: false, ogUrl: true });
  assert.deepEqual(canonicalMetadataChecks(page(canonical + og + '<META content="https://evil.example.test" property="OG:URL">'), expected), { canonical: true, ogUrl: false });
  assert.deepEqual(canonicalMetadataChecks(page(canonical + canonical + og + og), expected), { canonical: false, ogUrl: false });
  assert.deepEqual(canonicalMetadataChecks(page(canonical.replace(expected, expected + '/wrong') + og.replace(expected, expected + '/wrong')), expected), { canonical: false, ogUrl: false });
});
