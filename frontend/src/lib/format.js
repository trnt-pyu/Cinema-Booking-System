const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';

export function formatVnd(value) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(value);
}

export function formatVietnamTime(iso) {
  if (!iso) return '--:--';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: VIETNAM_TIMEZONE,
  });
}

export function formatVietnamDate(iso) {
  if (!iso) return 'N/A';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleDateString('vi-VN', { timeZone: VIETNAM_TIMEZONE });
}

export function formatVietnamDateTime(iso) {
  if (!iso) return 'N/A';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return `${formatVietnamTime(date)} · ${formatVietnamDate(date)}`;
}

/**
 * Default YYYY-MM-DDTHH:00 string in Asia/Ho_Chi_Minh (+07:00) for datetime-local inputs.
 */
export function defaultVietnamDateTimeLocal(hoursAhead = 2, now = new Date()) {
  const target = new Date(now.getTime() + hoursAhead * 60 * 60 * 1000);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: VIETNAM_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    })
      .formatToParts(target)
      .map(({ type, value }) => [type, value]),
  );
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:00`;
}

/**
 * Parse a datetime-local value (YYYY-MM-DDTHH:mm[:ss]) as Asia/Ho_Chi_Minh (+07:00)
 * regardless of the browser/device local timezone, returning UTC ISO string or null.
 */
export function vietnamLocalInputToIso(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] || '0');
  if (hour > 23 || minute > 59 || second > 59) return null;

  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year
    || calendarCheck.getUTCMonth() !== month - 1
    || calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const parsed = new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] || '00'}+07:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
