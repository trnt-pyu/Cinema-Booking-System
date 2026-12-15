// API Client & State Helper cho Phân Hệ Quản Trị Role B (Movies, Showtimes, Prices, Reports)
import { FALLBACK_MOVIES, FALLBACK_CINEMAS, FALLBACK_SHOWTIMES } from '../movies/movie.api.js';

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const USE_MOCK = import.meta.env.MODE === 'test' || (import.meta.env.DEV && import.meta.env.VITE_DEMO_FALLBACK === 'true');

let inMemoryAccessToken = null;

export function setAdminAccessToken(token) {
  inMemoryAccessToken = token || null;
}

export function getAdminAccessToken() {
  // Chỉ lưu Access Token trong bộ nhớ theo docs/requirements.md §7.1 (không đọc localStorage).
  return inMemoryAccessToken;
}

/**
 * Giải mã payload JWT (chỉ phục vụ hiển thị phạm vi UI; backend luôn xác minh chữ ký).
 * @returns {{ userId: string|null, role: string|null, cinemaId: string|null } | null}
 */
export function getCurrentUserFromToken() {
  const token = getAdminAccessToken();
  if (!token) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = typeof globalThis.atob === 'function'
      ? globalThis.atob(padded)
      : globalThis.Buffer?.from(padded, 'base64').toString('utf8');
    if (!json) return null;
    const payload = JSON.parse(json);
    return {
      userId: payload.userId || null,
      role: payload.role || null,
      cinemaId: payload.cinemaId || null,
    };
  } catch {
    return null;
  }
}

function buildAuthHeaders(extra = {}, tokenOverride = null) {
  const token = tokenOverride || getAdminAccessToken();
  const headers = { ...extra };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

// Bộ nhớ đệm cục bộ hỗ trợ mô phỏng CRUD an toàn khi chạy độc lập
let localMovies = [...FALLBACK_MOVIES];
let localShowtimes = [...FALLBACK_SHOWTIMES];

export const FALLBACK_ROOMS = [
  { id: 'room-01', cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', name: 'Phòng Cinema 01 (2D Digital)', totalSeats: 48 },
  { id: 'room-02', cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', name: 'Phòng Cinema 02 (2D Gold Class)', totalSeats: 32 },
  { id: 'room-imax', cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', name: 'Phòng IMAX Laser 01', totalSeats: 64 },
  { id: 'room-bhd-1', cinemaId: '22222222-aaaa-4aaa-aaaa-aaaaaaaaaaaa', name: 'Screen 1 BHD', totalSeats: 40 },
  { id: 'room-glx-1', cinemaId: '33333333-aaaa-4aaa-aaaa-aaaaaaaaaaaa', name: 'Hall A Galaxy', totalSeats: 50 },
];

/**
 * Trích xuất lỗi chuẩn từ API phản hồi ({ error: { code, message } } hoặc { message })
 */
export async function parseErrorResponse(res) {
  const err = await res.json().catch(() => ({}));
  const errMessage = err?.error?.message || err?.message || `HTTP ${res.status}`;
  const errCode = err?.error?.code || err?.code;
  const errorObj = new Error(errMessage);
  errorObj.status = res.status;
  errorObj.code = errCode;
  return errorObj;
}

export async function resendAdminUserVerification(id, token = null) {
  const res = await fetch(`${baseURL}/admin/users/${encodeURIComponent(id)}/resend-verification`, {
    method: 'POST',
    headers: buildAuthHeaders({}, token),
  });
  if (!res.ok) {
    const error = await parseErrorResponse(res);
    error.retryAfter = res.headers?.get('Retry-After');
    throw error;
  }
  const body = await res.json();
  return body.data;
}

/**
 * Tạo phim mới (Admin)
 */
export async function createMovie(payload) {
  try {
    const res = await fetch(`${baseURL}/movies`, {
      method: 'POST',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const data = await res.json();
    return data.data;
  } catch (error) {
    if (!USE_MOCK) throw error;
    if (error.status && error.status >= 400 && error.status < 500) {
      throw error;
    }
    // Fallback CRUD
    const newMovie = {
      id: `mov-${Date.now()}`,
      title: payload.title,
      durationMinutes: Number(payload.durationMinutes || 120),
      posterUrl: payload.posterUrl || 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=600&q=80',
      description: payload.description || '',
      genre: payload.genre || 'Hành động',
      director: payload.director || 'Chưa rõ',
      cast: payload.cast || '',
      releaseDate: payload.releaseDate || new Date().toISOString().split('T')[0],
      rating: payload.rating || 'P',
      format: payload.format || '2D',
      language: payload.language || 'Tiếng Việt',
      trailerUrl: payload.trailerUrl || '',
      status: payload.status || 'now_showing',
    };
    localMovies.unshift(newMovie);
    return newMovie;
  }
}

/**
 * Cập nhật thông tin phim (Admin)
 */
export async function updateMovie(id, payload) {
  try {
    const res = await fetch(`${baseURL}/movies/${id}`, {
      method: 'PATCH',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const data = await res.json();
    return data.data;
  } catch (error) {
    if (!USE_MOCK) throw error;
    if (error.status && error.status >= 400 && error.status < 500) {
      throw error;
    }
    const idx = localMovies.findIndex((m) => m.id === id);
    if (idx !== -1) {
      localMovies[idx] = { ...localMovies[idx], ...payload };
      return localMovies[idx];
    }
    return { id, ...payload };
  }
}

/**
 * Xóa phim (Admin)
 */
export async function deleteMovie(id) {
  try {
    const res = await fetch(`${baseURL}/movies/${id}`, {
      method: 'DELETE',
      headers: buildAuthHeaders(),
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    return true;
  } catch (error) {
    if (!USE_MOCK) throw error;
    if (error.status && error.status >= 400 && error.status < 500) {
      throw error;
    }
    localMovies = localMovies.filter((m) => m.id !== id);
    return true;
  }
}

const SHOWTIME_PAGE_LIMIT = 100;
const MAX_SHOWTIME_PAGES = 20;

/**
 * Lấy danh sách suất chiếu quản trị (lặp hết các trang có giới hạn)
 */
export async function getAdminShowtimes(filters = {}) {
  async function load(status) {
    const collected = new Map();
    for (let page = 1; page <= MAX_SHOWTIME_PAGES; page += 1) {
      const query = new URLSearchParams();
      if (filters.movieId) query.set('movieId', filters.movieId);
      if (filters.cinemaId) query.set('cinemaId', filters.cinemaId);
      if (filters.date) query.set('date', filters.date);
      if (status) query.set('status', status);
      query.set('page', String(page));
      query.set('limit', String(SHOWTIME_PAGE_LIMIT));
      const res = await fetch(`${baseURL}/admin/showtimes?${query.toString()}`, { headers: buildAuthHeaders() });
      if (!res.ok) throw await parseErrorResponse(res);
      const body = await res.json();
      if (!Array.isArray(body?.data)) throw new Error('Invalid showtimes response');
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
    return Array.from(collected.values());
  }
  try {
    if (filters.status) return await load(filters.status);
    const lists = await Promise.all(['draft', 'on_sale', 'started', 'completed'].map(load));
    return lists.flat();
  } catch (error) {
    if (error?.code === 'PAGINATION_LIMIT_EXCEEDED' || !USE_MOCK || error.status === 401 || error.status === 403) throw error;
    let list = [...localShowtimes];
    if (filters.movieId) list = list.filter((s) => s.movieId === filters.movieId);
    if (filters.cinemaId) list = list.filter((s) => s.cinemaId === filters.cinemaId);
    if (filters.status) list = list.filter((s) => s.status === filters.status);
    return list;
  }
}

/**
 * Tạo suất chiếu mới kèm bảng giá và kiểm tra trùng lịch (SHOWTIME_OVERLAP)
 */
export async function createShowtime(payload) {
  try {
    const res = await fetch(`${baseURL}/showtimes`, {
      method: 'POST',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const data = await res.json();
    return data.data;
  } catch (error) {
    if (!USE_MOCK) throw error;
    if (error.status === 409 || error.code === 'SHOWTIME_OVERLAP') {
      throw error;
    }
    // Mô phỏng kiểm tra trùng lịch cục bộ nếu trùng roomId và thời gian
    const reqStart = new Date(payload.startsAt).getTime();
    const movie = localMovies.find((m) => m.id === payload.movieId);
    const durationMin = movie?.durationMinutes || 120;
    const bufferMin = payload.cleaningBufferMinutes || 15;
    const reqEnd = reqStart + (durationMin + bufferMin) * 60 * 1000;

    const overlap = localShowtimes.find((s) => {
      if (s.roomId !== payload.roomId) return false;
      const sStart = new Date(s.startsAt).getTime();
      const sEnd = new Date(s.endsAt).getTime() + (s.cleaningBufferMinutes || 15) * 60 * 1000;
      return reqStart < sEnd && reqEnd > sStart;
    });

    if (overlap) {
      const conflictErr = new Error('Phòng chiếu này đã có suất chiếu khác trong khung giờ đã chọn (kèm 15 phút dọn dẹp). Vui lòng chọn khung giờ khác!');
      conflictErr.status = 409;
      conflictErr.code = 'SHOWTIME_OVERLAP';
      throw conflictErr;
    }

    const room = FALLBACK_ROOMS.find((r) => r.id === payload.roomId);
    const cinema = FALLBACK_CINEMAS.find((c) => c.id === payload.cinemaId);
    const endsAtIso = new Date(reqStart + durationMin * 60 * 1000).toISOString();

    const newShowtime = {
      id: `st-${Date.now()}`,
      movieId: payload.movieId,
      movieTitle: movie?.title || 'Phim mới',
      cinemaId: payload.cinemaId,
      cinemaName: cinema?.name || 'Cụm Rạp',
      roomId: payload.roomId,
      roomName: room?.name || 'Phòng chiếu',
      startsAt: payload.startsAt,
      endsAt: endsAtIso,
      cleaningBufferMinutes: bufferMin,
      status: 'draft',
      prices: payload.prices || [
        { seatType: 'standard', amountVnd: 90000 },
        { seatType: 'vip', amountVnd: 120000 },
        { seatType: 'couple', amountVnd: 220000 },
      ],
    };
    localShowtimes.unshift(newShowtime);
    return newShowtime;
  }
}

/**
 * Cập nhật trạng thái suất chiếu (draft -> on_sale -> started -> completed)
 * Gọi endpoint chuẩn Backend: PATCH /api/v1/showtimes/:id/status
 */
export async function updateShowtimeStatus(id, newStatus) {
  try {
    const res = await fetch(`${baseURL}/showtimes/${id}/status`, {
      method: 'PATCH',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: newStatus }),
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    const data = await res.json();
    return data.data;
  } catch (error) {
    if (!USE_MOCK) throw error;
    if (error.status && error.status >= 400 && error.status < 500) {
      throw error;
    }
    const idx = localShowtimes.findIndex((s) => s.id === id);
    if (idx !== -1) {
      localShowtimes[idx].status = newStatus;
      return localShowtimes[idx];
    }
    return { id, status: newStatus };
  }
}

/**
 * Cập nhật bảng giá cho suất chiếu
 * Lặp qua mảng prices và gọi POST /api/v1/prices (Backend hỗ trợ upsert onConflict merge)
 */
export async function updateShowtimePrices(id, prices = []) {
  try {
    await Promise.all(
      prices.map(async (p) => {
        const res = await fetch(`${baseURL}/prices`, {
          method: 'POST',
          headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            showtimeId: id,
            seatType: p.seatType,
            amountVnd: Number(p.amountVnd ?? p.amount_vnd),
          }),
        });
        if (!res.ok) {
          throw await parseErrorResponse(res);
        }
        return res.json();
      })
    );
    const idx = localShowtimes.findIndex((s) => s.id === id);
    if (idx !== -1) {
      localShowtimes[idx].prices = prices;
    }
    return { id, prices };
  } catch (error) {
    if (!USE_MOCK) throw error;
    if (error.status && error.status >= 400 && error.status < 500) {
      throw error;
    }
    const idx = localShowtimes.findIndex((s) => s.id === id);
    if (idx !== -1) {
      localShowtimes[idx].prices = prices;
      return localShowtimes[idx];
    }
    return { id, prices };
  }
}

/**
 * Lấy danh sách phòng chiếu phục vụ form tạo suất
 */
export async function getRooms(cinemaId) {
  if (USE_MOCK) {
    if (!cinemaId) return FALLBACK_ROOMS;
    return FALLBACK_ROOMS.filter((room) => room.cinemaId === cinemaId);
  }
  if (!cinemaId) return [];
  const res = await fetch(`${baseURL}/rooms?cinemaId=${encodeURIComponent(cinemaId)}`);
  if (res.status === 501 && import.meta.env.DEV) {
    if (cinemaId !== 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa') return [];
    return [{
      id: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
      cinemaId,
      name: 'Phòng 1 (Foundation — dữ liệu mẫu)',
      totalSeats: 6,
    }];
  }
  if (!res.ok) throw await parseErrorResponse(res);
  const body = await res.json();
  if (!Array.isArray(body?.data)) throw new Error('Invalid room response');
  return body.data.filter((room) => room.cinemaId === cinemaId);
}

/**
 * Lấy báo cáo doanh thu (/api/v1/reports/revenue)
 * Xác thực bằng JWT Bearer token; không gửi header giả lập vai trò (x-user-role).
 */
export async function getRevenueReport(params = {}, userRole = 'admin') {
  try {
    const query = new URLSearchParams();
    if (params.cinemaId) query.set('cinemaId', params.cinemaId);
    if (params.movieId) query.set('movieId', params.movieId);
    const fromDate = params.fromDate || params.startDate;
    const toDate = params.toDate || params.endDate;
    if (fromDate) query.set('fromDate', fromDate);
    if (toDate) query.set('toDate', toDate);

    const res = await fetch(`${baseURL}/reports/revenue?${query.toString()}`, {
      headers: buildAuthHeaders(),
    });
    if (!res.ok) throw await parseErrorResponse(res);
    const body = await res.json();
    if (body?.data) return body.data;
    throw new Error('Invalid report response');
  } catch (error) {
    if (!USE_MOCK) throw error;
    // Dữ liệu báo cáo mẫu khớp với logic hệ thống
    const mockRevenue = {
      summary: {
        totalRevenueVnd: 186500000,
        ticketsSold: 1420,
        confirmedBookings: 680,
      },
      byMovie: [
        { movieId: '11111111-1111-4111-8111-111111111111', movieTitle: 'Mai', totalRevenueVnd: 85200000, ticketsSold: 650, confirmedBookings: 310 },
        { movieId: '22222222-2222-4222-8222-222222222222', movieTitle: 'Lật Mặt 7: Một Điều Ước', totalRevenueVnd: 51800000, ticketsSold: 410, confirmedBookings: 195 },
        { movieId: '33333333-3333-4333-8333-333333333333', movieTitle: 'Dune: Hành Tinh Cát - Phần Hai', totalRevenueVnd: 34500000, ticketsSold: 230, confirmedBookings: 115 },
        { movieId: '44444444-4444-4444-8444-444444444444', movieTitle: 'Kung Fu Panda 4', totalRevenueVnd: 15000000, ticketsSold: 130, confirmedBookings: 60 },
      ],
      byCinema: [
        { cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', cinemaName: 'CGV Vincom Đồng Khởi', totalRevenueVnd: 112000000, ticketsSold: 840, confirmedBookings: 410 },
        { cinemaId: '22222222-aaaa-4aaa-aaaa-aaaaaaaaaaaa', cinemaName: 'BHD Star Bitexco', totalRevenueVnd: 48500000, ticketsSold: 380, confirmedBookings: 180 },
        { cinemaId: '33333333-aaaa-4aaa-aaaa-aaaaaaaaaaaa', cinemaName: 'Galaxy Cinema Nguyễn Du', totalRevenueVnd: 26000000, ticketsSold: 200, confirmedBookings: 90 },
      ],
      byDate: [
        { date: '2026-11-10', totalRevenueVnd: 24500000, ticketsSold: 190, confirmedBookings: 90 },
        { date: '2026-11-11', totalRevenueVnd: 28000000, ticketsSold: 215, confirmedBookings: 105 },
        { date: '2026-11-12', totalRevenueVnd: 31500000, ticketsSold: 240, confirmedBookings: 115 },
        { date: '2026-11-13', totalRevenueVnd: 36500000, ticketsSold: 280, confirmedBookings: 130 },
        { date: '2026-11-14', totalRevenueVnd: 66000000, ticketsSold: 495, confirmedBookings: 240 },
      ],
    };

    if (userRole === 'manager' || params.cinemaId) {
      const cItem = (params.cinemaId && mockRevenue.byCinema.find((c) => c.cinemaId === params.cinemaId))
        || mockRevenue.byCinema[0];
      return {
        summary: {
          totalRevenueVnd: cItem.totalRevenueVnd,
          ticketsSold: cItem.ticketsSold,
          confirmedBookings: cItem.confirmedBookings,
        },
        byMovie: mockRevenue.byMovie.map((m) => ({
          ...m,
          totalRevenueVnd: Math.round(m.totalRevenueVnd * 0.6),
          ticketsSold: Math.round(m.ticketsSold * 0.6),
        })),
        byCinema: [cItem],
        byDate: mockRevenue.byDate,
      };
    }

    return mockRevenue;
  }
}

/**
 * Lấy báo cáo tỷ lệ lấp đầy (/api/v1/reports/occupancy)
 * Xác thực bằng JWT Bearer token; không gửi header giả lập vai trò (x-user-role).
 */
export async function getOccupancyReport(params = {}) {
  try {
    const query = new URLSearchParams();
    if (params.cinemaId) query.set('cinemaId', params.cinemaId);
    if (params.movieId) query.set('movieId', params.movieId);
    const fromDate = params.fromDate || params.startDate;
    const toDate = params.toDate || params.endDate;
    if (fromDate) query.set('fromDate', fromDate);
    if (toDate) query.set('toDate', toDate);
    if (params.date) query.set('date', params.date);

    const res = await fetch(`${baseURL}/reports/occupancy?${query.toString()}`, {
      headers: buildAuthHeaders(),
    });
    if (!res.ok) throw await parseErrorResponse(res);
    const body = await res.json();
    if (body?.data) return body.data;
    throw new Error('Invalid occupancy response');
  } catch (error) {
    if (!USE_MOCK) throw error;
    const showtimeItems = [
      {
        showtimeId: 'showtime-001',
        movieTitle: 'Mai',
        cinemaName: 'CGV Vincom Đồng Khởi',
        roomName: 'Phòng Cinema 01 (2D Digital)',
        startsAt: '2026-11-20T10:00:00+07:00',
        totalSeats: 48,
        bookedSeats: 42,
        occupancyRatePercent: 87.5,
      },
      {
        showtimeId: 'showtime-002',
        movieTitle: 'Mai',
        cinemaName: 'CGV Vincom Đồng Khởi',
        roomName: 'Phòng Cinema 02 (2D Gold Class)',
        startsAt: '2026-11-20T14:30:00+07:00',
        totalSeats: 32,
        bookedSeats: 28,
        occupancyRatePercent: 87.5,
      },
      {
        showtimeId: 'showtime-004',
        movieTitle: 'Dune: Hành Tinh Cát - Phần Hai',
        cinemaName: 'CGV Vincom Đồng Khởi',
        roomName: 'Phòng IMAX Laser 01',
        startsAt: '2026-11-20T19:00:00+07:00',
        totalSeats: 64,
        bookedSeats: 58,
        occupancyRatePercent: 90.63,
      },
      {
        showtimeId: 'showtime-003',
        movieTitle: 'Mai',
        cinemaName: 'BHD Star Bitexco',
        roomName: 'Screen 1',
        startsAt: '2026-11-20T18:00:00+07:00',
        totalSeats: 40,
        bookedSeats: 24,
        occupancyRatePercent: 60.0,
      },
      {
        showtimeId: 'showtime-005',
        movieTitle: 'Lật Mặt 7: Một Điều Ước',
        cinemaName: 'Galaxy Cinema Nguyễn Du',
        roomName: 'Hall A',
        startsAt: '2026-11-20T13:00:00+07:00',
        totalSeats: 50,
        bookedSeats: 35,
        occupancyRatePercent: 70.0,
      },
    ];

    for (const item of showtimeItems) { item.status = 'on_sale'; item.movieArchived = false; }
    const mockOccupancy = {
      summary: {
        totalSeats: 320,
        bookedSeats: 228,
        occupancyRatePercent: 71.25,
      },
      showtimes: showtimeItems,
      byShowtime: showtimeItems,
      byCinema: [
        { cinemaId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', cinemaName: 'CGV Vincom Đồng Khởi', totalSeats: 144, bookedSeats: 128, occupancyRatePercent: 88.89 },
        { cinemaId: '22222222-aaaa-4aaa-aaaa-aaaaaaaaaaaa', cinemaName: 'BHD Star Bitexco', totalSeats: 40, bookedSeats: 24, occupancyRatePercent: 60.0 },
        { cinemaId: '33333333-aaaa-4aaa-aaaa-aaaaaaaaaaaa', cinemaName: 'Galaxy Cinema Nguyễn Du', totalSeats: 50, bookedSeats: 35, occupancyRatePercent: 70.0 },
      ],
    };
    return mockOccupancy;
  }
}

/**
 * Quản trị danh mục Combo bắp nước (/api/v1/admin/products)
 */
export async function getAdminProducts(params = {}, token = null) {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(params.limit));
  if (params.q && String(params.q).trim()) query.set('q', String(params.q).trim());
  if (params.isActive !== undefined && params.isActive !== '') {
    query.set('isActive', String(params.isActive));
  }

  const qs = query.toString();
  const res = await fetch(`${baseURL}/admin/products${qs ? `?${qs}` : ''}`, {
    headers: buildAuthHeaders({}, token),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

export async function createAdminProduct(payload, token = null) {
  const res = await fetch(`${baseURL}/admin/products`, {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }, token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const body = await res.json();
  return body.data;
}

export async function updateAdminProduct(id, payload, token = null) {
  const res = await fetch(`${baseURL}/admin/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }, token),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const body = await res.json();
  return body.data;
}

export async function deleteAdminProduct(id, token = null) {
  const res = await fetch(`${baseURL}/admin/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders({}, token),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const body = await res.json();
  return body.data;
}

/**
 * Quản trị danh sách Booking (/api/v1/admin/bookings - C-08 contract)
 */
export async function getAdminBookings(params = {}, token = null) {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.cinemaId) query.set('cinemaId', params.cinemaId);
  if (params.fromDate) query.set('fromDate', params.fromDate);
  if (params.toDate) query.set('toDate', params.toDate);
  if (params.query && String(params.query).trim()) query.set('query', String(params.query).trim());
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(params.limit));
  if (params.sortBy) query.set('sortBy', params.sortBy);
  if (params.sortOrder) query.set('sortOrder', params.sortOrder);

  const qs = query.toString();
  const res = await fetch(`${baseURL}/admin/bookings${qs ? `?${qs}` : ''}`, {
    headers: buildAuthHeaders({}, token),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}
