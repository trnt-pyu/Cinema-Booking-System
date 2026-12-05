export function normalizePath(value) {
  return typeof value === 'string'
    ? value.toLowerCase().replace(/\/+$/, '')
    : '';
}
