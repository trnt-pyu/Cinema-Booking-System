import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('shared validation boundary', () => {
  it.each(['auth', 'user', 'cinema'])('%s is dependency-free and browser-safe', async (name) => {
    const source = await readFile(new URL(`../../shared/validation/${name}.js`, import.meta.url), 'utf8');
    expect(source).not.toMatch(/\bimport\b|\brequire\s*\(|\bfrom\s*['"]/);
    expect(source).not.toMatch(/\bprocess\s*\.|node:|secret/i);
  });
});
