import { describe, it, expect } from 'vitest';
import { formatVnd } from './format.js';

describe('formatVnd', () => {
  it('formats currency in VND without decimal digits', () => {
    const result = formatVnd(95000);
    expect(result).toContain('95');
    expect(result).toContain('000');
    expect(result).toContain('₫');
  });
});
