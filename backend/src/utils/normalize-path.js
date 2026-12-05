// Match Express path semantics used by Core limiter exemptions and the Auth logout gate.
// Do not decode percent-encoded paths or remove internal path separators.
export function normalizePath(value) {
  return typeof value === 'string' ? value.toLowerCase().replace(/\/+$/, '') : '';
}
