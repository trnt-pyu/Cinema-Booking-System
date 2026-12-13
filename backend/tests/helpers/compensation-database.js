// Small in-memory Knex fake for verification delivery and compensation transactions.
export function compensationDatabase({ user, tokens = [] } = {}) {
  const state = { users: user ? [{ role: 'customer', authorization_version: 0, updated_at: new Date('2024-01-01'), password_hash: 'original-hash', ...user }] : [], tokens: tokens.map((token) => ({ ...token })) };
  let tokenSequence = 0;
  const table = (name) => {
    let filters = [];
    let maximum = Infinity;
    const rows = () => (name === 'users' ? state.users : state.tokens).filter((row) => filters.every((test) => test(row)));
    const query = {
      where(key, operator, value) {
        if (typeof key === 'object') filters.push((row) => Object.entries(key).every(([k, v]) => row[k] === v));
        else filters.push((row) => operator === '>' ? row[key] > value : operator === '<' && row[key] < value);
        return this;
      },
      whereIn(key, values) { filters.push((row) => values.includes(row[key])); return this; },
      forUpdate() { return this; },
      limit(count) { maximum = count; return this; },
      async first() { const row = rows()[0]; return row ? { ...row } : undefined; },
      async select() { return rows().slice(0, maximum).map((row) => ({ ...row })); },
      count() { return { first: async () => ({ count: rows().length }) }; },
      insert(values) {
        if (name === 'users') {
          if (state.users.some((row) => row.email === values.email)) return { returning: async () => { throw Object.assign(new Error('duplicate'), { code: '23505' }); } };
          const row = { id: 'user-1', authorization_version: 0, updated_at: new Date(), ...values };
          state.users.push(row);
          return { returning: async () => [{ ...row }] };
        }
        const row = { id: `token-${++tokenSequence}`, used: false, failed_attempts: 0, ...values };
        state.tokens.push(row);
        return { returning: async () => [{ id: row.id }] };
      },
      update(patch) {
        const changed = rows();
        changed.forEach((row) => Object.assign(row, patch));
        const result = Promise.resolve(changed.length);
        result.returning = async () => changed.map((row) => ({ ...row }));
        return result;
      },
      async delete() {
        const removed = rows();
        if (name === 'users') {
          state.users = state.users.filter((row) => !removed.includes(row));
          state.tokens = state.tokens.filter((row) => !removed.some((deleted) => deleted.id === row.user_id));
        } else state.tokens = state.tokens.filter((row) => !removed.includes(row));
        return removed.length;
      },
    };
    return query;
  };
  const database = (name) => table(name);
  database.transaction = async (callback) => callback(table);
  return { database, state };
}
