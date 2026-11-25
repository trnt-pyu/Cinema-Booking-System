/**
 * Convert a YYYY-MM-DD calendar date in Asia/Ho_Chi_Minh (+07:00) into
 * half-open UTC ISO bounds [startIso, nextStartIso) so SQL range queries
 * remain timezone-independent and index-friendly.
 */
export function vietnamDayBounds(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return null;
  }
  const start = new Date(`${dateStr}T00:00:00+07:00`);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { startIso: start.toISOString(), nextStartIso: end.toISOString() };
}
