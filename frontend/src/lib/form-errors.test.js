import { describe, it, expect, vi } from 'vitest';
import { applyServerFieldErrors } from './form-errors.js';

describe('applyServerFieldErrors pure unit tests (>= 8 cases)', () => {
  it('1. maps matching VALIDATION_ERROR field details into react-hook-form setError', () => {
    const setError = vi.fn();
    applyServerFieldErrors(
      { code: 'VALIDATION_ERROR', details: [{ field: 'email', message: 'Email không hợp lệ.' }] },
      ['email', 'password'],
      setError,
    );
    expect(setError).toHaveBeenCalledWith('email', { type: 'server', message: 'Email không hợp lệ.' });
  });

  it('2. translates mapped server messages via custom messages dictionary', () => {
    const setError = vi.fn();
    applyServerFieldErrors(
      { code: 'VALIDATION_ERROR', details: [{ field: 'password', message: 'WEAK_PASSWORD' }] },
      ['password'],
      setError,
      { WEAK_PASSWORD: 'Mật khẩu phải có ít nhất 8 ký tự.' },
    );
    expect(setError).toHaveBeenCalledWith('password', { type: 'server', message: 'Mật khẩu phải có ít nhất 8 ký tự.' });
  });

  it('3. ignores fields not included in the allowlist', () => {
    const setError = vi.fn();
    applyServerFieldErrors(
      { code: 'VALIDATION_ERROR', details: [{ field: 'role', message: 'Forbidden field' }] },
      ['email', 'password'],
      setError,
    );
    expect(setError).not.toHaveBeenCalled();
  });

  it('4. ignores non-VALIDATION_ERROR codes (409 CONFLICT, 500 INTERNAL_SERVER_ERROR)', () => {
    const setError = vi.fn();
    applyServerFieldErrors({ code: 'CONFLICT', details: [{ field: 'email', message: 'Duplicate' }] }, ['email'], setError);
    applyServerFieldErrors({ code: 'INTERNAL_SERVER_ERROR' }, ['email'], setError);
    expect(setError).not.toHaveBeenCalled();
  });

  it('5. handles null, undefined, or non-array details without throwing', () => {
    const setError = vi.fn();
    expect(() => applyServerFieldErrors(null, ['email'], setError)).not.toThrow();
    expect(() => applyServerFieldErrors(undefined, ['email'], setError)).not.toThrow();
    expect(() => applyServerFieldErrors({ code: 'VALIDATION_ERROR', details: 'raw' }, ['email'], setError)).not.toThrow();
    expect(setError).not.toHaveBeenCalled();
  });

  it('6. skips detail entries whose message is not a string', () => {
    const setError = vi.fn();
    applyServerFieldErrors(
      { code: 'VALIDATION_ERROR', details: [{ field: 'email', message: 123 }, { field: 'email', message: null }] },
      ['email'],
      setError,
    );
    expect(setError).not.toHaveBeenCalled();
  });

  it('7. ignores prototype properties like toString when looking up custom messages', () => {
    const setError = vi.fn();
    applyServerFieldErrors(
      { code: 'VALIDATION_ERROR', details: [{ field: 'email', message: 'toString' }] },
      ['email'],
      setError,
      {},
    );
    expect(setError).toHaveBeenCalledWith('email', { type: 'server', message: 'toString' });
  });

  it('8. applies multiple distinct field errors in order', () => {
    const setError = vi.fn();
    applyServerFieldErrors(
      {
        code: 'VALIDATION_ERROR',
        details: [
          { field: 'email', message: 'Thiếu email' },
          { field: 'phone', message: 'Sai số điện thoại' },
        ],
      },
      ['email', 'phone'],
      setError,
    );
    expect(setError).toHaveBeenCalledTimes(2);
    expect(setError).toHaveBeenNthCalledWith(1, 'email', { type: 'server', message: 'Thiếu email' });
    expect(setError).toHaveBeenNthCalledWith(2, 'phone', { type: 'server', message: 'Sai số điện thoại' });
  });
});
