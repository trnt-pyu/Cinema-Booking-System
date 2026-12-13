export function freshRegistrationDatabase({ userId = 'user-1', tokenId = 'token-1' } = {}) {
  const state = { users: [], tokens: [], committed: false, locks: [], tokenReads: [] };
  const matches = (row, criteria) => Object.entries(criteria).every(([key, value]) => row[key] === value);
  const trx = (table) => ({
    insert(values) {
      if (table === 'users') {
        state.users.push({ id: userId, email_verified: false, authorization_version: 0, updated_at: new Date(), ...values });
        return { returning: async () => [{ ...state.users.at(-1) }] };
      }
      state.tokens.push({ id: tokenId, used: false, ...values });
      return { returning: async () => [{ id: tokenId }] };
    },
    where(criteria) {
      const rows = () => (table === 'users' ? state.users : state.tokens).filter((row) => matches(row, criteria));
      return {
        forUpdate: () => ({ first: async () => { state.locks.push({ table, criteria }); return rows()[0]; } }),
        select: async () => { state.tokenReads.push(criteria); return rows().map((row) => ({ ...row })); },
        update: async (patch) => { rows().forEach((row) => Object.assign(row, patch)); },
        delete: async () => {
          const removed = rows();
          state.users = state.users.filter((row) => !removed.includes(row));
          state.tokens = state.tokens.filter((row) => !removed.some((user) => user.id === row.user_id));
        },
      };
    },
  });
  const database = () => { throw new Error('unexpected query outside transaction'); };
  database.transaction = async (callback) => {
    const result = await callback(trx);
    state.committed = true;
    return result;
  };
  return { database, state };
}
