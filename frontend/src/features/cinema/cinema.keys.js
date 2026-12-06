// Public search and admin screens use separate cache namespaces.
export const publicCinemaKeys = {
  lists: ['cinemas', 'public'],
  list: (params) => [...publicCinemaKeys.lists, params],
};

export const adminCinemaKeys = {
  all: ['cinemas', 'admin'],
  list: (params) => [...adminCinemaKeys.all, 'list', params],
  rooms: (cinemaId) => [...adminCinemaKeys.all, 'rooms', cinemaId],
  seats: (roomId) => [...adminCinemaKeys.all, 'seats', roomId],
};

// Movie, showtime and report screens still consume these lookup caches.
export const cinemaLookupKeys = {
  cinemas: ['cinemas'],
  rooms: (cinemaId) => ['rooms', cinemaId],
};

export function invalidateCinemaQueries(client, lookupKey) {
  void client.invalidateQueries({ queryKey: adminCinemaKeys.all });
  void client.invalidateQueries({ queryKey: publicCinemaKeys.lists });
  if (lookupKey) void client.invalidateQueries({ queryKey: lookupKey, exact: true });
}
