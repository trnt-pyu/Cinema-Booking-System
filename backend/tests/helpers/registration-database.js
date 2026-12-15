export function duplicateRegistrationDatabase(existing, tokens = []) {
  const state = { user: { email: 'customer@example.com', password_hash: 'original-hash', role: 'customer', authorization_version: 0, updated_at: new Date('2024-01-01'), ...existing }, tokens };
  const database = (table) => ({ where: (criteria) => ({ update: async (patch) => {
    if (table !== 'email_verification_tokens') throw new Error('unexpected table');
    state.tokens.filter((token) => token.id === criteria.id && token.used === criteria.used).forEach((token) => Object.assign(token, patch));
  } }) });
  database.transaction = async (callback) => {
    const user = { ...state.user };
    const pendingTokens = state.tokens.map((token) => ({ ...token }));
    const trx = (table) => ({
      where() { return this; },
      forUpdate() { return this; },
      limit(count) { this.count = count; return this; },
      first: async (...columns) => columns.length ? Object.fromEntries(columns.map(column => [column, user[column]])) : user,
      async select() { return pendingTokens.slice(0, this.count); },
      insert(values) {
        if (table === 'users') {
          return { returning: async () => { throw Object.assign(new Error('duplicate'), { code: '23505' }); } };
        }
        const id = `token-${pendingTokens.length + 1}`;
        pendingTokens.push({ id, used: false, ...values });
        return { returning: async () => [{ id }] };
      },
      update(patch) {
        if (table === 'users') return Object.assign(user, patch);
        const unused = pendingTokens.filter((token) => !token.used);
        unused.forEach((token) => Object.assign(token, patch));
        return { returning: async () => unused };
      },
    });
    const result = await callback(trx);
    state.user = user;
    state.tokens = pendingTokens;
    return result;
  };
  return { database, state };
}
