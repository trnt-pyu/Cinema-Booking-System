import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  formatVnd,
  formatVietnamTime,
  formatVietnamDate,
  formatVietnamDateTime,
  defaultVietnamDateTimeLocal,
  vietnamLocalInputToIso,
} from './format.js';

afterEach(() => {
  vi.restoreAllMocks();
});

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

  it('computes default Vietnam datetime-local and converts input as UTC+7 even on non-UTC+7 devices', () => {
    // 2026-11-25T18:30:00Z + 2h = 2026-11-25T20:30:00Z => 03:30 on 2026-11-26 in Asia/Ho_Chi_Minh
    expect(defaultVietnamDateTimeLocal(2, new Date('2026-11-25T18:30:00.000Z'))).toBe('2026-11-26T03:00');

    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(0); // Simulate UTC browser
    expect(vietnamLocalInputToIso('2026-11-26T20:00')).toBe('2026-11-26T13:00:00.000Z');
    expect(formatVietnamDateTime(vietnamLocalInputToIso('2026-11-26T20:00'))).toBe('20:00 · 26/11/2026');

    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(300); // Simulate UTC-5 browser
    expect(vietnamLocalInputToIso('2026-11-26T20:00')).toBe('2026-11-26T13:00:00.000Z');

    expect(vietnamLocalInputToIso('2026-02-30T10:00')).toBeNull();
    expect(vietnamLocalInputToIso('2026-11-26T25:00')).toBeNull();
  });
});
