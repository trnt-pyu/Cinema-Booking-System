/**
 * Verify that a YYYY-MM-DD string represents a real calendar date
 * (rejecting overflows like 2026-02-30 or out-of-range values like 2026-99-99).
 */
export function isValidCalendarDate(dateStr) {
  if (typeof dateStr !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year
    && utc.getUTCMonth() === month - 1
    && utc.getUTCDate() === day
  );
}

/**
 * Convert a valid YYYY-MM-DD calendar date in Asia/Ho_Chi_Minh (+07:00) into
 * half-open UTC ISO bounds [startIso, nextStartIso) so SQL range queries
 * remain timezone-independent and index-friendly.
 */
export function vietnamDayBounds(dateStr) {
  if (!isValidCalendarDate(dateStr)) {
    return null;
  }
  const start = new Date(`${dateStr}T00:00:00+07:00`);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { startIso: start.toISOString(), nextStartIso: end.toISOString() };
}

const VIETNAM_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Format a Date or timestamp string into YYYY-MM-DD in Asia/Ho_Chi_Minh (+07:00).
 * Valid YYYY-MM-DD calendar strings are preserved as-is.
 */
export function formatVietnamDateKey(value) {
  if (!value) return 'unknown';
  if (typeof value === 'string' && isValidCalendarDate(value.trim())) {
    return value.trim();
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'unknown';
  const parts = Object.fromEntries(
    VIETNAM_DATE_FORMATTER.formatToParts(date).map(({ type, value: part }) => [type, part]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function requireVietnamDayBounds(dateStr, field = 'date') {
  const bounds = vietnamDayBounds(dateStr);
  if (!bounds) {
    const err = new Error(`${field} phải là ngày lịch hợp lệ theo định dạng YYYY-MM-DD.`);
    err.code = 'VALIDATION_ERROR';
    err.status = 400;
    throw err;
  }
  return bounds;
}
