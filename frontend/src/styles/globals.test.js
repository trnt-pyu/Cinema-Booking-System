import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// An unlayered `a { color: ... }` beats Tailwind utilities (they live in a cascade layer), so
// `text-white` on a link silently stopped working and the "Đặt Vé" button failed WCAG contrast.
describe('globals.css', () => {
  it('does not set a link color outside a cascade layer', () => {
    const css = readFileSync(new URL('./globals.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/^a\s*(,[^{]*)?\{[^}]*\bcolor\s*:/m);
  });
});
