export function duplicateRegistrationDatabase(existing, tokens = []) {
  const state = { user: { password_hash: 'original-hash', role: 'customer', ...existing }, tokens };
  const database = () => { throw new Error('unexpected query outside transaction'); };
  database.transaction = async (callback) => {
    const user = { ...state.user };
    const pendingTokens = state.tokens.map((token) => ({ ...token }));
    const trx = (table) => ({
      where() { return this; },
      forUpdate() { return this; },
      limit(count) { this.count = count; return this; },
      first: async () => user,
      async select() { return pendingTokens.slice(0, this.count); },
      insert(values) {
        if (table === 'users') {
          return { returning: async () => { throw Object.assign(new Error('duplicate'), { code: '23505' }); } };
        }
        pendingTokens.push({ used: false, ...values });
        return Promise.resolve();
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
