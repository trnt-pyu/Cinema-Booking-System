import { getMovieById, getShowtimes } from '../movies/movie.api.js';

// M03 / M05: immutable identities from the demo catalogue, not a hard-coded title or schedule.
const EDITORIAL_IDS = [
  '33333333-3333-4333-8333-333333333333',
  '55555555-5555-4555-8555-555555555555',
];

export async function loadFeaturedMovie() {
  const { data } = await getShowtimes({ status: 'on_sale' });
  const now = Date.now();
  const candidates = new Map();
  for (const row of data) {
    const startsAt = Date.parse(row.startsAt);
    if (row.status !== 'on_sale' || !row.movieId || !(startsAt > now)) continue;
    const previous = candidates.get(row.movieId);
    candidates.set(row.movieId, {
      id: row.movieId,
      firstStartsAt: Math.min(previous?.firstStartsAt ?? startsAt, startsAt),
      lastStartsAt: Math.max(previous?.lastStartsAt ?? startsAt, startsAt),
    });
  }
  const priority = (id) => {
    const index = EDITORIAL_IDS.indexOf(id);
    return index === -1 ? EDITORIAL_IDS.length : index;
  };
  const sorted = [...candidates.values()].sort((a, b) =>
    priority(a.id) - priority(b.id) || a.firstStartsAt - b.firstStartsAt || a.id.localeCompare(b.id),
  );

  for (const candidate of sorted) {
    let movie;
    try {
      movie = await getMovieById(candidate.id);
    } catch (error) {
      // The film may have been archived between the showtime and detail requests.
      if (error?.message === 'HTTP 404') continue;
      throw error;
    }
    if (movie?.id === candidate.id && movie.status === 'now_showing'
      && candidate.lastStartsAt > Date.now()) {
      return { movie, lastStartsAt: candidate.lastStartsAt };
    }
  }
  return null;
}
