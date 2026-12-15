// Only the unchanged foundation row is hidden. Management and ticket history
// must still resolve these foreign keys.
export function excludeFoundation(query, enabled = process.env.CINENOVA_HIDE_FOUNDATION_FIXTURE === '1') {
  if (enabled) query.whereRaw(
    'NOT (cinemas.id = ? AND cinemas.name IS NOT DISTINCT FROM ? AND cinemas.address IS NOT DISTINCT FROM ?)',
    ['aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', 'Rạp mẫu A', 'Dữ liệu mẫu'],
  );
  return query;
}
