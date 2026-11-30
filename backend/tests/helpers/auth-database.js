import { fixtureUsers } from './auth-token.js';

// Resolve signed fixture users to their database role and assignment.
export function createAuthDatabase() {
  return (table) => ({
    where: (criteria) => {
      const { role, cinemaId } = fixtureUsers.get(criteria.id ?? criteria.user_id) ?? {};
      if (table === 'users') {
        return { first: async () => ({ role, email_verified: true, authorization_version: 0 }) };
      }
      return { orderBy: () => ({ select: async () => cinemaId ? [{ cinema_id: cinemaId }] : [] }) };
    },
  });
}
