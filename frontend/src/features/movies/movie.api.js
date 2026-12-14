// API Client cho Module Movies & Showtimes (Role B)
// Tích hợp cơ chế Fallback Mock Data an toàn khi chạy UI độc lập hoặc khi backend chưa sẵn sàng.

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const CINEMA_PAGE_LIMIT = 50;
const MAX_CINEMA_PAGES = 20;

function isMockEnabled() {
  return import.meta.env.MODE === 'test' || (import.meta.env.DEV && import.meta.env.VITE_DEMO_FALLBACK === 'true');
}

export const FALLBACK_CINEMAS = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    name: 'CGV Vincom Đồng Khởi',
    address: 'Tầng 3, TTTM Vincom Center, 72 Lê Thánh Tôn, Bến Nghé, Quận 1, TP.HCM',
    city: 'Hồ Chí Minh',
  },
  {
    id: '22222222-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    name: 'BHD Star Bitexco',
    address: 'Tầng 3 & 4, Bitexco Financial Tower, 2 Hải Triều, Bến Nghé, Quận 1, TP.HCM',
    city: 'Hồ Chí Minh',
  },
  {
    id: '33333333-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    name: 'Galaxy Cinema Nguyễn Du',
    address: '116 Nguyễn Du, Phường Bến Thành, Quận 1, TP.HCM',
    city: 'Hồ Chí Minh',
  },
];

export const FALLBACK_MOVIES = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Mai',
    durationMinutes: 131,
    posterUrl: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=600&q=80',
    description: 'Câu chuyện về Mai, một người phụ nữ gần 40 tuổi làm nghề massage trị liệu, luôn đối mặt với những định kiến xã hội cho đến khi gặp Dương - chàng nhạc công lãng tử kém tuổi.',
    genre: 'Tâm lý, Tình cảm',
    director: 'Trấn Thành',
    cast: 'Phương Anh Đào, Tuấn Trần, Trấn Thành, Hồng Đào, NSND Việt Anh',
    releaseDate: '2024-02-10',
    rating: 'T18',
    format: '2D',
    language: 'Tiếng Việt - Phụ đề Tiếng Anh',
    trailerUrl: 'https://www.youtube.com/watch?v=demo_mai',
    status: 'now_showing',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Lật Mặt 7: Một Điều Ước',
    durationMinutes: 138,
    posterUrl: 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?auto=format&fit=crop&w=600&q=80',
    description: 'Câu chuyện xúc động về bà Hai 73 tuổi cùng 5 người con, phản ánh tình cảm gia đình mộc mạc và câu hỏi ai sẽ chăm sóc mẹ khi tuổi xế chiều.',
    genre: 'Gia đình, Chính kịch',
    director: 'Lý Hải',
    cast: 'Thanh Hiền, Trương Minh Cường, Đinh Y Nhung, Quách Ngọc Tuyên, Trâm Anh',
    releaseDate: '2024-04-26',
    rating: 'K',
    format: '2D',
    language: 'Tiếng Việt',
    trailerUrl: 'https://www.youtube.com/watch?v=demo_latmat7',
    status: 'now_showing',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    title: 'Dune: Hành Tinh Cát - Phần Hai',
    durationMinutes: 166,
    posterUrl: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=600&q=80',
    description: 'Paul Atreides hợp lực cùng Chani và người Fremen để trả thù những kẻ đã hủy hoại gia đình mình, đồng thời đối diện viễn cảnh tương lai tăm tối.',
    genre: 'Khoa học viễn tưởng, Phiêu lưu',
    director: 'Denis Villeneuve',
    cast: 'Timothée Chalamet, Zendaya, Rebecca Ferguson, Javier Bardem, Austin Butler',
    releaseDate: '2024-03-01',
    rating: 'T16',
    format: 'IMAX',
    language: 'Tiếng Anh - Phụ đề Tiếng Việt',
    trailerUrl: 'https://www.youtube.com/watch?v=demo_dune2',
    status: 'now_showing',
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    title: 'Kung Fu Panda 4',
    durationMinutes: 94,
    posterUrl: 'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?auto=format&fit=crop&w=600&q=80',
    description: 'Po chuẩn bị trở thành Thủ lĩnh Tinh thần của Thung lũng Bình Yên và phải tìm kiếm một Thần Long Đại Hiệp mới trong khi đối đầu với mụ Tắc Kè Hoa quỷ quyệt.',
    genre: 'Hoạt hình, Hành động, Hài hước',
    director: 'Mike Mitchell',
    cast: 'Jack Black, Awkwafina, Viola Davis, Dustin Hoffman',
    releaseDate: '2024-03-08',
    rating: 'P',
    format: '3D',
    language: 'Lồng tiếng Tiếng Việt',
    trailerUrl: 'https://www.youtube.com/watch?v=demo_kfp4',
    status: 'now_showing',
  },
  {
    id: '55555555-5555-4555-8555-555555555555',
    title: 'Avatar 3: Lửa Và Tro Tàn',
    durationMinutes: 190,
    posterUrl: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=600&q=80',
    description: 'Jake Sully và Neytiri tiếp tục khám phá những vùng đất mới trên hành tinh Pandora, đối đầu với Tộc Tro Tàn đầy hiếu chiến.',
    genre: 'Khoa học viễn tưởng, Hành động',
    director: 'James Cameron',
    cast: 'Sam Worthington, Zoe Saldana, Sigourney Weaver, Stephen Lang',
    releaseDate: '2025-12-19',
    rating: 'T13',
    format: 'IMAX',
    language: 'Tiếng Anh - Phụ đề Tiếng Việt',
    trailerUrl: 'https://www.youtube.com/watch?v=demo_avatar3',
    status: 'coming_soon',
  },
  {
    id: '66666666-6666-4666-8666-666666666666',
    title: 'Deadpool & Wolverine',
    durationMinutes: 127,
    posterUrl: 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?auto=format&fit=crop&w=600&q=80',
    description: 'Wade Wilson tái xuất trong cuộc phiêu lưu đa vũ trụ Marvel đầy hài hước và bạo lực, hợp tác bất đắc dĩ cùng Wolverine.',
    genre: 'Hành động, Hài hước, Siêu anh hùng',
    director: 'Shawn Levy',
    cast: 'Ryan Reynolds, Hugh Jackman, Emma Corrin, Matthew Macfadyen',
    releaseDate: '2024-07-26',
    rating: 'T18',
    format: '2D',
    language: 'Tiếng Anh - Phụ đề Tiếng Việt',
    trailerUrl: 'https://www.youtube.com/watch?v=demo_deadpool',
    status: 'coming_soon',
  },
];

export const FALLBACK_SHOWTIMES = [
  {
    id: 'showtime-001',
    movieId: '11111111-1111-4111-8111-111111111111',
    movieTitle: 'Mai',
    cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    cinemaName: 'CGV Vincom Đồng Khởi',
    roomId: 'room-01',
    roomName: 'Phòng Cinema 01 (2D Digital)',
    startsAt: '2026-11-20T10:00:00+07:00',
    endsAt: '2026-11-20T12:11:00+07:00',
    status: 'on_sale',
    prices: [
      { seatType: 'standard', amountVnd: 95000 },
      { seatType: 'vip', amountVnd: 120000 },
      { seatType: 'couple', amountVnd: 220000 },
    ],
  },
  {
    id: 'showtime-002',
    movieId: '11111111-1111-4111-8111-111111111111',
    movieTitle: 'Mai',
    cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    cinemaName: 'CGV Vincom Đồng Khởi',
    roomId: 'room-02',
    roomName: 'Phòng Cinema 02 (2D Gold Class)',
    startsAt: '2026-11-20T14:30:00+07:00',
    endsAt: '2026-11-20T16:41:00+07:00',
    status: 'on_sale',
    prices: [
      { seatType: 'standard', amountVnd: 110000 },
      { seatType: 'vip', amountVnd: 140000 },
      { seatType: 'couple', amountVnd: 250000 },
    ],
  },
  {
    id: 'showtime-003',
    movieId: '11111111-1111-4111-8111-111111111111',
    movieTitle: 'Mai',
    cinemaId: '22222222-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    cinemaName: 'BHD Star Bitexco',
    roomId: 'room-bhd-1',
    roomName: 'Screen 1',
    startsAt: '2026-11-20T18:00:00+07:00',
    endsAt: '2026-11-20T20:11:00+07:00',
    status: 'on_sale',
    prices: [
      { seatType: 'standard', amountVnd: 90000 },
      { seatType: 'vip', amountVnd: 115000 },
      { seatType: 'couple', amountVnd: 210000 },
    ],
  },
  {
    id: 'showtime-004',
    movieId: '33333333-3333-4333-8333-333333333333',
    movieTitle: 'Dune: Hành Tinh Cát - Phần Hai',
    cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    cinemaName: 'CGV Vincom Đồng Khởi',
    roomId: 'room-imax',
    roomName: 'Phòng IMAX Laser 01',
    startsAt: '2026-11-20T19:00:00+07:00',
    endsAt: '2026-11-20T21:46:00+07:00',
    status: 'on_sale',
    prices: [
      { seatType: 'standard', amountVnd: 160000 },
      { seatType: 'vip', amountVnd: 190000 },
      { seatType: 'couple', amountVnd: 350000 },
    ],
  },
  {
    id: 'showtime-005',
    movieId: '22222222-2222-4222-8222-222222222222',
    movieTitle: 'Lật Mặt 7: Một Điều Ước',
    cinemaId: '33333333-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    cinemaName: 'Galaxy Cinema Nguyễn Du',
    roomId: 'room-glx-1',
    roomName: 'Hall A',
    startsAt: '2026-11-20T13:00:00+07:00',
    endsAt: '2026-11-20T15:18:00+07:00',
    status: 'on_sale',
    prices: [
      { seatType: 'standard', amountVnd: 85000 },
      { seatType: 'vip', amountVnd: 110000 },
      { seatType: 'couple', amountVnd: 195000 },
    ],
  },
  {
    id: 'showtime-006',
    movieId: '44444444-4444-4444-8444-444444444444',
    movieTitle: 'Kung Fu Panda 4',
    cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    cinemaName: 'CGV Vincom Đồng Khởi',
    roomId: 'room-03',
    roomName: 'Phòng 3D Kids',
    startsAt: '2026-11-20T09:30:00+07:00',
    endsAt: '2026-11-20T11:04:00+07:00',
    status: 'on_sale',
    prices: [
      { seatType: 'standard', amountVnd: 105000 },
      { seatType: 'vip', amountVnd: 130000 },
    ],
  },
];

function getVietnamHour(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return null;
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  return Number(hourStr);
}

function matchesTimeSlot(startsAt, timeSlot) {
  const hour = getVietnamHour(startsAt);
  if (hour === null) return false;
  if (timeSlot === 'morning') return hour < 12;
  if (timeSlot === 'afternoon') return hour >= 12 && hour < 18;
  if (timeSlot === 'evening') return hour >= 18;
  return true;
}

// Helper lọc dữ liệu fallback
function filterFallbackMovies({ status, genre, format, cinemaId, date, timeSlot, search, q: queryParam, page = 1, limit = 10 }) {
  let list = [...FALLBACK_MOVIES];

  if (status) {
    list = list.filter((m) => m.status === status);
  }
  if (genre) {
    list = list.filter((m) => m.genre?.toLowerCase().includes(genre.toLowerCase()));
  }
  if (format) {
    list = list.filter((m) => m.format?.toLowerCase() === format.toLowerCase());
  }
  if (cinemaId || date || timeSlot) {
    const matchedMovieIds = new Set(
      FALLBACK_SHOWTIMES.filter((st) => {
        if (cinemaId && st.cinemaId !== cinemaId) return false;
        if (date && !String(st.startsAt || '').startsWith(date)) return false;
        if (timeSlot && !matchesTimeSlot(st.startsAt, timeSlot)) return false;
        return true;
      }).map((st) => st.movieId),
    );
    list = list.filter((m) => matchedMovieIds.has(m.id));
  }
  const searchTerm = search || queryParam;
  if (searchTerm) {
    const q = searchTerm.toLowerCase().trim();
    list = list.filter((m) => m.title.toLowerCase().includes(q) || m.director?.toLowerCase().includes(q) || m.cast?.toLowerCase().includes(q));
  }

  const total = list.length;
  const pageNum = Math.max(1, Number(page));
  const limitNum = Math.max(1, Number(limit));
  const offset = (pageNum - 1) * limitNum;
  const data = list.slice(offset, offset + limitNum);

  return {
    data,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  };
}

/**
 * Lấy danh sách phim có phân trang và bộ lọc
 */
export async function getMovies(params = {}) {
  try {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.genre) query.set('genre', params.genre);
    if (params.format) query.set('format', params.format);
    if (params.cinemaId) query.set('cinemaId', params.cinemaId);
    if (params.date) query.set('date', params.date);
    if (params.timeSlot) query.set('timeSlot', params.timeSlot);
    if (params.search || params.q) query.set('q', params.search || params.q);
    if (params.page) query.set('page', params.page);
    if (params.limit) query.set('limit', params.limit);

    const url = `${baseURL}/movies${query.toString() ? `?${query.toString()}` : ''}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (body?.data) return body;
    throw new Error('Invalid response structure');
  } catch (err) {
    if (!isMockEnabled()) throw err;
    // Fallback an toàn
    return filterFallbackMovies(params);
  }
}

/**
 * Tìm kiếm autocomplete phim theo từ khóa
 */
export async function searchMovies(q, limit = 5) {
  if (!q || !q.trim()) return { data: [] };
  try {
    const query = new URLSearchParams({ q: q.trim(), limit: String(limit) });
    const res = await fetch(`${baseURL}/movies/search?${query.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (body?.data) return body;
    throw new Error('Invalid response structure');
  } catch (err) {
    if (!isMockEnabled()) throw err;
    const term = q.trim().toLowerCase();
    const matches = FALLBACK_MOVIES
      .filter((m) => m.title.toLowerCase().includes(term) || m.genre?.toLowerCase().includes(term))
      .slice(0, limit)
      .map((m) => ({
        id: m.id,
        title: m.title,
        durationMinutes: m.durationMinutes,
        posterUrl: m.posterUrl,
        rating: m.rating,
        format: m.format,
        genre: m.genre,
        status: m.status,
      }));
    return { data: matches };
  }
}

/**
 * Lấy chi tiết một bộ phim theo ID
 */
export async function getMovieById(id) {
  try {
    const res = await fetch(`${baseURL}/movies/${id}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (body?.data) return body.data;
    throw new Error('Movie not found');
  } catch (err) {
    if (!isMockEnabled()) throw err;
    const fallback = FALLBACK_MOVIES.find((m) => m.id === id);
    if (fallback) return fallback;
    // Nếu tìm không thấy theo UUID chuẩn, trả về phim đầu tiên để demo UI không vỡ
    return FALLBACK_MOVIES[0];
  }
}

const SHOWTIME_PAGE_LIMIT = 100;
const MAX_SHOWTIME_PAGES = 20;

/**
 * Lấy danh sách suất chiếu theo phim, cụm rạp, ngày (lặp hết các trang có giới hạn khi không chỉ định page/limit)
 */
export async function getShowtimes(params = {}) {
  try {
    const explicitPage = params.page !== undefined || params.limit !== undefined;
    if (explicitPage) {
      const query = new URLSearchParams();
      if (params.movieId) query.set('movieId', params.movieId);
      if (params.cinemaId) query.set('cinemaId', params.cinemaId);
      if (params.date) query.set('date', params.date);
      if (params.status) query.set('status', params.status);
      if (params.page !== undefined) query.set('page', String(params.page));
      if (params.limit !== undefined) query.set('limit', String(params.limit));

      const url = `${baseURL}/showtimes${query.toString() ? `?${query.toString()}` : ''}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (body?.data) return body;
      throw new Error('Invalid response');
    }

    const collected = new Map();
    let lastBody = null;
    for (let page = 1; page <= MAX_SHOWTIME_PAGES; page += 1) {
      const query = new URLSearchParams();
      if (params.movieId) query.set('movieId', params.movieId);
      if (params.cinemaId) query.set('cinemaId', params.cinemaId);
      if (params.date) query.set('date', params.date);
      if (params.status) query.set('status', params.status);
      query.set('page', String(page));
      query.set('limit', String(SHOWTIME_PAGE_LIMIT));

      const url = `${baseURL}/showtimes?${query.toString()}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (!Array.isArray(body?.data)) throw new Error('Invalid response');
      lastBody = body;
      for (const item of body.data) {
        const key = item?.id || `__idx_${collected.size}`;
        if (!collected.has(key)) collected.set(key, item);
      }
      const totalPages = Number(body?.pagination?.totalPages);
      if (body.data.length === 0 || !Number.isFinite(totalPages) || page >= totalPages) {
        break;
      }
      if (page === MAX_SHOWTIME_PAGES && totalPages > MAX_SHOWTIME_PAGES) {
        const limitErr = new Error(
          `Showtimes exceeded maximum pagination limit (${MAX_SHOWTIME_PAGES} pages / ${MAX_SHOWTIME_PAGES * SHOWTIME_PAGE_LIMIT} records)`,
        );
        limitErr.code = 'PAGINATION_LIMIT_EXCEEDED';
        throw limitErr;
      }
    }
    return { ...(lastBody || {}), data: Array.from(collected.values()) };
  } catch (err) {
    if (err?.code === 'PAGINATION_LIMIT_EXCEEDED' || !isMockEnabled()) throw err;
    let list = [...FALLBACK_SHOWTIMES];
    if (params.movieId) {
      list = list.filter((s) => s.movieId === params.movieId);
      // Nếu phim được chọn không có suất sẵn trong mock, tạo suất demo tương ứng
      if (list.length === 0) {
        list = FALLBACK_SHOWTIMES.map((s, idx) => ({
          ...s,
          id: `demo-showtime-${idx + 1}`,
          movieId: params.movieId,
        }));
      }
    }
    if (params.cinemaId) {
      list = list.filter((s) => s.cinemaId === params.cinemaId);
    }
    if (params.status) {
      list = list.filter((s) => s.status === params.status);
    }
    return { data: list };
  }
}

/**
 * Lấy toàn bộ danh sách cụm rạp phục vụ bộ lọc (lặp hết các trang)
 */
export async function getCinemas() {
  try {
    const collected = new Map();

    for (let page = 1; page <= MAX_CINEMA_PAGES; page += 1) {
      const query = new URLSearchParams({
        page: String(page),
        limit: String(CINEMA_PAGE_LIMIT),
      });
      const res = await fetch(`${baseURL}/cinemas?${query.toString()}`);
      if (page === 1 && res.status === 501 && import.meta.env.DEV && !isMockEnabled()) {
        return [{
          id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
          name: 'Rạp mẫu A (Foundation)',
          address: 'Dữ liệu mẫu — đang chờ Role A triển khai Cinema API',
        }];
      }
      if (!res.ok) throw new Error(`Cinema API HTTP ${res.status}`);

      const body = await res.json();
      if (!Array.isArray(body?.data)) throw new Error('Invalid cinema response');

      for (const cinema of body.data) {
        if (cinema?.id && !collected.has(cinema.id)) {
          collected.set(cinema.id, cinema);
        }
      }

      const totalPages = Number(body?.pagination?.totalPages);
      if (body.data.length === 0 || !Number.isFinite(totalPages) || page >= totalPages) {
        break;
      }
    }

    return Array.from(collected.values());
  } catch (error) {
    if (isMockEnabled()) return FALLBACK_CINEMAS;
    throw error;
  }
}

/**
 * Lấy thông tin chi tiết một cụm rạp theo ID (dùng bổ sung option khi cache thiếu)
 */
export async function getCinemaById(id) {
  if (!id) return null;
  try {
    const res = await fetch(`${baseURL}/cinemas/${encodeURIComponent(id)}`);
    if (res.status === 400 || res.status === 404) return null;
    if (!res.ok) throw new Error(`Cinema API HTTP ${res.status}`);
    const body = await res.json();
    return body?.data || null;
  } catch (err) {
    if (isMockEnabled()) {
      const normalizedId = id.toLowerCase();
      return FALLBACK_CINEMAS.find((c) => c.id.toLowerCase() === normalizedId) || null;
    }
    throw err;
  }
}

