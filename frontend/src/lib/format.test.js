import { describe, it, expect } from 'vitest';
import { formatVnd, formatVietnamTime, formatVietnamDate, formatVietnamDateTime } from './format.js';

describe('formatVnd', () => {
  it('formats currency in VND without decimal digits', () => {
    const result = formatVnd(95000);
    expect(result).toContain('95');
    expect(result).toContain('000');
    expect(result).toContain('₫');
  });

  it('formats timestamps in Asia/Ho_Chi_Minh timezone regardless of host locale', () => {
    const utcIso = '2026-11-25T18:30:00.000Z'; // 01:30 on 26/11/2026 in UTC+7
    expect(formatVietnamTime(utcIso)).toBe('01:30');
    expect(formatVietnamDate(utcIso)).toBe('26/11/2026');
    expect(formatVietnamDateTime(utcIso)).toBe('01:30 · 26/11/2026');
  });
});
