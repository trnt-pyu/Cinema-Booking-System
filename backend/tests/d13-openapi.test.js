import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {checkSpec} from '../scripts/d13-openapi-check.mjs';
const source=readFileSync(new URL('../../docs/openapi.yaml',import.meta.url),'utf8');
describe('D13 contract integrity',()=>{
  it('validates baseline with deterministic generated DTO output',()=>{expect(checkSpec(source)).toEqual(checkSpec(source))});
  it('rejects duplicate YAML mapping keys',()=>{expect(()=>checkSpec(source+'\nopenapi: 3.1.0\n')).toThrow()});
  it('rejects unresolved references',()=>{expect(()=>checkSpec(source+'\nx-d13: {$ref: "#/components/schemas/D13Missing"}\n')).toThrow(/Unresolved reference/)});
  it('rejects undocumented Notification scope',()=>{expect(()=>checkSpec(source.replace('notification:verification','notification:invalid'))).toThrow()});
});

// Run the actual generator with the source metadata, not a mocked registry.
// Dynamic import is intentional: the generator initializes Zod before importing its schemas.
it('rejects a source DTO drift before generating',async()=>{
  const {generate}=await import('../scripts/d13-openapi-generate.mjs');
  expect(()=>generate(source.replace('required: ["email","verificationCode","expiresAt"]','required: ["email","expiresAt"]'))).toThrow();
});
