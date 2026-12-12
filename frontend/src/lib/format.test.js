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

describe('format.js Intl VND & Asia/Ho_Chi_Minh pure unit tests (>= 10 cases)', () => {
  it('1. formats standard VND amounts without decimal digits', () => {
    const result = formatVnd(95000);
    expect(result).toContain('95');
    expect(result).toContain('000');
    expect(result).toContain('₫');
  });

  it('2. formats 0 VND promo prices cleanly as 0 ₫', () => {
    const result = formatVnd(0);
    expect(result).toContain('0');
    expect(result).toContain('₫');
  });

  it('3. formats large million-scale VND amounts with vi-VN grouping', () => {
    const result = formatVnd(1250000);
    expect(result).toMatch(/1[.,]250[.,]000/);
    expect(result).toContain('₫');
  });

  it('4. formats timestamps in Asia/Ho_Chi_Minh across UTC midnight boundary', () => {
    const utcIso = '2026-11-25T18:30:00.000Z'; // 01:30 on 26/11/2026 in UTC+7
    expect(formatVietnamTime(utcIso)).toBe('01:30');
    expect(formatVietnamDate(utcIso)).toBe('26/11/2026');
    expect(formatVietnamDateTime(utcIso)).toBe('01:30 · 26/11/2026');
  });

  it('5. returns safe placeholders when timestamp inputs are empty or null', () => {
    expect(formatVietnamTime('')).toBe('--:--');
    expect(formatVietnamTime(null)).toBe('--:--');
    expect(formatVietnamDate(null)).toBe('N/A');
    expect(formatVietnamDateTime(undefined)).toBe('N/A');
  });

  it('6. falls back to raw string when given an unparseable timestamp', () => {
    expect(formatVietnamTime('not-a-date')).toBe('not-a-date');
    expect(formatVietnamDate('not-a-date')).toBe('not-a-date');
    expect(formatVietnamDateTime('not-a-date')).toBe('not-a-date');
  });

  it('7. computes default Vietnam datetime-local string accurately across midnight rollover', () => {
    expect(defaultVietnamDateTimeLocal(2, new Date('2026-11-25T18:30:00.000Z'))).toBe('2026-11-26T03:00');
    // 17:00 UTC is 00:00 next day in UTC+7 (tests hour === '24' -> '00' normalization)
    expect(defaultVietnamDateTimeLocal(0, new Date('2026-11-25T17:00:00.000Z'))).toBe('2026-11-26T00:00');
  });

  it('8. converts datetime-local inputs as UTC+7 independently of browser timezone offset', () => {
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(0);
    expect(vietnamLocalInputToIso('2026-11-26T20:00')).toBe('2026-11-26T13:00:00.000Z');
    expect(formatVietnamDateTime(vietnamLocalInputToIso('2026-11-26T20:00'))).toBe('20:00 · 26/11/2026');

    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(300);
    expect(vietnamLocalInputToIso('2026-11-26T20:00')).toBe('2026-11-26T13:00:00.000Z');
  });

  it('9. supports optional seconds in vietnamLocalInputToIso', () => {
    expect(vietnamLocalInputToIso('2026-12-12T19:30:45')).toBe('2026-12-12T12:30:45.000Z');
  });

  it('10. rejects impossible calendar dates, invalid times, and non-strings in vietnamLocalInputToIso', () => {
    expect(vietnamLocalInputToIso('2026-02-30T10:00')).toBeNull();
    expect(vietnamLocalInputToIso('2026-11-26T25:00')).toBeNull();
    expect(vietnamLocalInputToIso('2026-11-26T10:60')).toBeNull();
    expect(vietnamLocalInputToIso(null)).toBeNull();
    expect(vietnamLocalInputToIso('bad-format')).toBeNull();
  });
});
