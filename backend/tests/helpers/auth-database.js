// Fixture user IDs encode their database role and cinema assignment.
export function createAuthDatabase() {
  return (table) => ({
    where: (criteria) => {
      const [, role, cinemaId] = (criteria.id ?? criteria.user_id).split(':');
      if (table === 'users') return { first: async () => ({ role }) };
      return { orderBy: () => ({ select: async () => cinemaId ? [{ cinema_id: cinemaId }] : [] }) };
    },
  });
}
