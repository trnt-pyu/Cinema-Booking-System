import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const expected=readFileSync(new URL('../../docs/openapi.runtime-manifest.json',import.meta.url),'utf8');
const actual=readFileSync(new URL('../ci-logs/d13-openapi-manifest.json',import.meta.url),'utf8');
if(process.argv.includes('--update')){
  writeFileSync(new URL('../../docs/openapi.runtime-manifest.json',import.meta.url),actual);
  console.log('Updated runtime manifest; inspect diff before commit');
} else assert.ok(expected===actual,'Generated OpenAPI manifest drift: review source/schema changes, then regenerate and update the tracked manifest');
console.log('D13 OpenAPI manifest drift check PASS');
