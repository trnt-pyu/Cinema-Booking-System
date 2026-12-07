import { cinemaApi } from './cinema.api.js';
import { publicCinemaKeys } from './cinema.keys.js';

const limit = 10;
export const cinemaListStaleTime = 30_000;

export function parseCinemaListSearch(params) {
  const q = params.get('q')?.trim() || '';
  const pageParam = params.get('page') || '';
  const parsedPage = Number(pageParam);
  const page = /^\d+$/.test(pageParam) && Number.isSafeInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  return { page, limit, q };
}

export function cinemaListQuery(params) {
  const { page, limit, q } = params;
  return {
    queryKey: publicCinemaKeys.list(params),
    queryFn: () => cinemaApi.cinemas(page, { limit, q }),
  };
}

export function createCinemaListLoader(client) {
  return async ({ request }) => {
    const params = parseCinemaListSearch(new URL(request.url).searchParams);
    try {
      await client.ensureQueryData({ ...cinemaListQuery(params), staleTime: cinemaListStaleTime, revalidateIfStale: true });
    } catch {
      // The query observer renders the cached error and exposes its retry button.
    }
    return true;
  };
}
