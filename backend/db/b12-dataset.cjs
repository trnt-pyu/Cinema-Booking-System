'use strict';

// B-12 (#168) canonical versioned demo dataset builder.
// Pure deterministic definitions (zero network calls, zero DB writes, zero credentials).
// Legacy baseline fixture in 00_demo_catalog.cjs ("Phim demo", "Rạp mẫu A") is preserved separately.

const crypto = require('node:crypto');

const RETROSPECTIVE_VERSION = '2026.12-s08.1';
const MODERN_SELECTION = require('./s08-modern-selection.json');
const DATASET_VERSION = MODERN_SELECTION.targetVersion;
const CLEANING_BUFFER_MINUTES = 15;
const RESTRICTED_RUNTIME_ROLES = Object.freeze([
  'd12_core_runtime',
  'd12_payment_runtime',
  'd12_notification_runtime',
]);

function deterministicUuid(namespace, key) {
  const hash = crypto
    .createHash('sha256')
    .update(`cinema-booking:b12:${namespace}:${key}`, 'utf8')
    .digest();
  // Set RFC 4122 version 5 and variant 10xx bits for strict Zod v4 UUID compatibility
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year
    && dt.getUTCMonth() + 1 === month
    && dt.getUTCDate() === day
  );
}

function resolveVietnamToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function addDaysToDateString(dateStr, offsetDays) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day + offsetDays));
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDayOfWeek(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun, 6=Sat
}

function formatVietnamIsoFromMs(targetMs) {
  // Convert UTC epoch ms to Asia/Ho_Chi_Minh wall-clock (+07:00 fixed offset, no DST)
  const vnMs = targetMs + 7 * 60 * 60_000;
  const dt = new Date(vnMs);
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  const h = String(dt.getUTCHours()).padStart(2, '0');
  const mi = String(dt.getUTCMinutes()).padStart(2, '0');
  return `${y}-${mo}-${d}T${h}:${mi}:00+07:00`;
}

function formatVietnamIso(dateStr, hhmm, addMinutes = 0) {
  const [hour, minute] = hhmm.split(':').map(Number);
  const startUtcMs = Date.parse(`${dateStr}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+07:00`);
  return formatVietnamIsoFromMs(startUtcMs + addMinutes * 60_000);
}

// Exact v1 seed field values from upstream/main:backend/db/seeds/01_movie_catalog.cjs
// Used by b12-upgrade-catalog.mjs to upgrade ONLY unmodified v1 seed fields and preserve Admin edits.
const LEGACY_V1_MOVIE_FINGERPRINTS = Object.freeze({
  '11111111-1111-4111-8111-111111111111': Object.freeze({
    poster_url: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=600&q=80',
    trailer_url: 'https://www.youtube.com/watch?v=demo_mai',
  }),
  '22222222-2222-4222-8222-222222222222': Object.freeze({
    poster_url: 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?auto=format&fit=crop&w=600&q=80',
    trailer_url: 'https://www.youtube.com/watch?v=demo_latmat7',
  }),
  '33333333-3333-4333-8333-333333333333': Object.freeze({
    poster_url: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=600&q=80',
    trailer_url: 'https://www.youtube.com/watch?v=demo_dune2',
  }),
  '44444444-4444-4444-8444-444444444444': Object.freeze({
    poster_url: 'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?auto=format&fit=crop&w=600&q=80',
    trailer_url: 'https://www.youtube.com/watch?v=demo_kfp4',
  }),
  '55555555-5555-4555-8555-555555555555': Object.freeze({
    poster_url: 'https://images.unsplash.com/photo-1478760329108-5c3ed9d495a0?auto=format&fit=crop&w=600&q=80',
    trailer_url: 'https://www.youtube.com/watch?v=demo_avatar3',
  }),
});

// Same works and UUIDs. Use the distributor trailers with the existing local title artwork.
const LEGACY_UPGRADED_MOVIES = Object.freeze([
  Object.freeze({
    id: '11111111-1111-4111-8111-111111111111',
    code: 'M01',
    title: 'Mai',
    duration_minutes: 131,
    poster_url: '/posters/b12-movie-01.svg',
    description: 'Câu chuyện về Mai, một người phụ nữ gần 40 tuổi làm nghề massage trị liệu, luôn đối mặt với những định kiến xã hội cho đến khi gặp Dương.',
    genre: 'Tâm lý, Tình cảm',
    director: 'Trấn Thành',
    cast: 'Phương Anh Đào, Tuấn Trần, Trấn Thành, Hồng Đào',
    release_date: '2024-02-10',
    rating: 'T18',
    format: '2D',
    language: 'Tiếng Việt - Phụ đề Tiếng Anh',
    trailer_url: 'https://www.youtube.com/watch?v=EX6clvId19s',
    status: 'now_showing',
  }),
  Object.freeze({
    id: '22222222-2222-4222-8222-222222222222',
    code: 'M02',
    title: 'Lật Mặt 7: Một Điều Ước',
    duration_minutes: 138,
    poster_url: '/posters/b12-movie-02.svg',
    description: 'Câu chuyện xúc động về bà Hai 73 tuổi cùng 5 người con, phản ánh tình cảm gia đình mộc mạc và câu hỏi ai sẽ chăm sóc mẹ khi tuổi xế chiều.',
    genre: 'Gia đình, Chính kịch',
    director: 'Lý Hải',
    cast: 'Thanh Hiền, Trương Minh Cường, Đinh Y Nhung, Quách Ngọc Tuyên',
    release_date: '2024-04-26',
    rating: 'K',
    format: '2D',
    language: 'Tiếng Việt',
    trailer_url: 'https://www.youtube.com/watch?v=2ozP8jlZdCk',
    status: 'now_showing',
  }),
  Object.freeze({
    id: '33333333-3333-4333-8333-333333333333',
    code: 'M03',
    title: 'Dune: Hành Tinh Cát - Phần Hai',
    duration_minutes: 166,
    poster_url: '/posters/b12-movie-03.svg',
    description: 'Paul Atreides hợp lực cùng Chani và người Fremen để trả thù những kẻ đã hủy hoại gia đình mình, đồng thời đối diện viễn cảnh tương lai tăm tối.',
    genre: 'Khoa học viễn tưởng, Phiêu lưu',
    director: 'Denis Villeneuve',
    cast: 'Timothée Chalamet, Zendaya, Rebecca Ferguson, Javier Bardem',
    release_date: '2024-03-01',
    rating: 'T16',
    format: 'IMAX',
    language: 'Tiếng Anh - Phụ đề Tiếng Việt',
    trailer_url: 'https://www.youtube.com/watch?v=Way9Dexny3w',
    status: 'now_showing',
  }),
  Object.freeze({
    id: '44444444-4444-4444-8444-444444444444',
    code: 'M04',
    title: 'Kung Fu Panda 4',
    duration_minutes: 94,
    poster_url: '/posters/b12-movie-04.svg',
    description: 'Po chuẩn bị trở thành Thủ lĩnh Tinh thần của Thung lũng Bình Yên và phải tìm kiếm một Thần Long Đại Hiệp mới trong khi đối đầu với mụ Tắc Kè Hoa.',
    genre: 'Hoạt hình, Hành động, Hài hước',
    director: 'Mike Mitchell',
    cast: 'Jack Black, Awkwafina, Viola Davis, Dustin Hoffman',
    release_date: '2024-03-08',
    rating: 'P',
    format: 'IMAX',
    language: 'Tiếng Anh - Phụ đề Tiếng Việt',
    trailer_url: 'https://www.youtube.com/watch?v=_inKs4eeHiI',
    status: 'now_showing',
  }),
  Object.freeze({
    id: '55555555-5555-4555-8555-555555555555',
    code: 'M05',
    title: 'Avatar: Fire and Ash',
    duration_minutes: 195,
    poster_url: '/posters/b12-movie-05.svg',
    description: 'Phần tiếp theo trong thiên anh hùng ca Pandora của James Cameron, giới thiệu Tộc Người Tro Tàn - bộ tộc Na vi hung hãn gắn liền với núi lửa.',
    genre: 'Khoa học viễn tưởng, Hành động',
    director: 'James Cameron',
    cast: 'Sam Worthington, Zoe Saldaña, Sigourney Weaver',
    release_date: '2025-12-19',
    rating: 'T13',
    format: 'IMAX',
    language: 'Tiếng Anh - Phụ đề Tiếng Việt',
    trailer_url: 'https://www.youtube.com/watch?v=nb_fFj_0rq8',
    status: 'now_showing',
  }),
]);

// New code namespace for S08 keeps the original B12 UUIDs and transaction history intact.
const RAW_B12_NEW_MOVIES = require('./s08-retrospective.json');

const B12_NEW_MOVIES = Object.freeze(
  RAW_B12_NEW_MOVIES.map((movie) => Object.freeze({
    id: deterministicUuid('movie', movie.code),
    ...movie,
  })),
);

const ALL_B12_QUALITY_MOVIES = Object.freeze([
  ...LEGACY_UPGRADED_MOVIES,
  ...B12_NEW_MOVIES,
]);

// Modern IDs are stable even when an operator changes a movie's status or metadata.
const MODERN_TARGETS = Object.freeze(MODERN_SELECTION.movies.map((movie, index) => Object.freeze({
  ...movie,
  id: index < 5 ? LEGACY_UPGRADED_MOVIES[index].id : deterministicUuid('movie', movie.code),
})));
const MODERN_NEW_IDS = Object.freeze(MODERN_TARGETS.slice(5).map(movie => movie.id));
const RETIRED_MOVIE_IDS = Object.freeze([
  ...require('./b12-original-media.json').slice(5).map(movie => movie.id),
  ...B12_NEW_MOVIES.map(movie => movie.id),
]);
const CATALOG_MOVIE_IDS = Object.freeze([...MODERN_TARGETS.map(movie => movie.id), ...RETIRED_MOVIE_IDS]);

// The checked-in manifest must pass the same identity, metadata and local
// byte checks as a controlled import. No token or network is needed on boot.
async function loadModernCatalog() {
  const { validateModernManifest } = await import('../scripts/s08-modern-preflight.mjs');
  return validateModernManifest(require('./s08-modern-catalog.json'), { courseDemo: true });
}

// Rooms are absent on first bootstrap. A transaction-scoped lock also
// serializes two empty-catalogue writers before either can insert any row.
async function lockCatalogMaintenance(conn) {
  await conn.raw("SELECT pg_advisory_xact_lock(hashtextextended('cinenova:catalog-maintenance', 0))");
}

async function hasModernInstallation(conn) {
  const rows = await conn('catalog_installations').whereIn('version', [DATASET_VERSION]).select('version');
  return rows.length > 0;
}

async function markModernInstallation(conn) {
  await conn('catalog_installations').insert({ version: DATASET_VERSION }).onConflict('version').ignore();
}

async function readModernRoster(conn) {
  const rows = await conn('movies').whereIn('id', CATALOG_MOVIE_IDS).select('id', 'status', 'duration_minutes', 'format', 'archived_at');
  const byId = new Map(rows.map(row => [row.id, row]));
  const installed = await hasModernInstallation(conn);
  if (!installed && !MODERN_NEW_IDS.some(id => byId.has(id))) return null;
  if (!installed && MODERN_TARGETS.some(movie => !byId.has(movie.id))) {
    throw safeCliError('Partial modern catalogue: complete controlled import before schedule refresh');
  }
  if (RETIRED_MOVIE_IDS.some(id => byId.has(id) && byId.get(id).archived_at == null)) {
    throw safeCliError('Mixed catalogue: retire previous titles through the controlled upgrade before schedule refresh');
  }
  // Skip inactive titles before allocating slots. Recheck eligibility under lock before insertion.
  return MODERN_TARGETS.filter(movie => byId.has(movie.id)).map(movie => {
    const row = byId.get(movie.id);
    return { ...row, code: movie.code,
      status: !row.archived_at && movie.status === row.status ? row.status : null };
  });
}

// 4 fictional Vietnamese cinema clusters (CineNova fictional chain — zero real brand affiliation)
const RAW_CINEMAS = [
  {
    code: 'SG',
    name: 'CineNova Sài Gòn Center',
    address: '88 Đồng Khởi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
  },
  {
    code: 'TD',
    name: 'CineNova Thủ Đức Plaza',
    address: '216 Võ Văn Ngân, Phường Bình Thọ, TP. Thủ Đức, TP. Hồ Chí Minh',
  },
  {
    code: 'HN',
    name: 'CineNova Hoàn Kiếm',
    address: '45 Tràng Tiền, Quận Hoàn Kiếm, TP. Hà Nội',
  },
  {
    code: 'DN',
    name: 'CineNova Sông Hàn',
    address: '120 Bạch Đằng, Quận Hải Châu, TP. Đà Nẵng',
  },
];

const B12_CINEMAS = Object.freeze(
  RAW_CINEMAS.map((c) => Object.freeze({
    id: deterministicUuid('cinema', c.code),
    ...c,
  })),
);

const CINEMA_BY_CODE = Object.freeze(Object.fromEntries(B12_CINEMAS.map((c) => [c.code, c])));

// 8 rooms (2 per cinema): Room 1 = 48 seats (6 rows x 8 cols), Room 2 = 64 seats (8 rows x 8 cols)
// Total B-12 seat positions = 4 * (48 + 64) = 448 seats (target 320-640)
const RAW_ROOMS = [
  { code: 'SG-R1', cinemaCode: 'SG', name: 'Phòng 1 - 2D/3D', rows: 6, cols: 8, supportedFormats: ['2D', '3D'] },
  { code: 'SG-R2', cinemaCode: 'SG', name: 'Phòng 2 - IMAX Laser', rows: 8, cols: 8, supportedFormats: ['2D', '3D', 'IMAX'] },
  { code: 'TD-R1', cinemaCode: 'TD', name: 'Phòng 1 - Standard', rows: 6, cols: 8, supportedFormats: ['2D', '3D'] },
  { code: 'TD-R2', cinemaCode: 'TD', name: 'Phòng 2 - Premium 3D', rows: 8, cols: 8, supportedFormats: ['2D', '3D'] },
  { code: 'HN-R1', cinemaCode: 'HN', name: 'Phòng 1 - 2D/3D', rows: 6, cols: 8, supportedFormats: ['2D', '3D'] },
  { code: 'HN-R2', cinemaCode: 'HN', name: 'Phòng 2 - IMAX', rows: 8, cols: 8, supportedFormats: ['2D', '3D', 'IMAX'] },
  { code: 'DN-R1', cinemaCode: 'DN', name: 'Phòng 1 - Standard', rows: 6, cols: 8, supportedFormats: ['2D', '3D'] },
  { code: 'DN-R2', cinemaCode: 'DN', name: 'Phòng 2 - Premium 3D', rows: 8, cols: 8, supportedFormats: ['2D', '3D'] },
];

const B12_ROOMS = Object.freeze(
  RAW_ROOMS.map((r) => Object.freeze({
    id: deterministicUuid('room', r.code),
    cinema_id: CINEMA_BY_CODE[r.cinemaCode].id,
    code: r.code,
    cinemaCode: r.cinemaCode,
    name: r.name,
    rows: r.rows,
    cols: r.cols,
    supportedFormats: Object.freeze([...r.supportedFormats]),
  })),
);

function buildSeatsForRoom(room) {
  const rowLabels = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].slice(0, room.rows);
  const seats = [];
  for (let rIdx = 0; rIdx < rowLabels.length; rIdx += 1) {
    const rowLabel = rowLabels[rIdx];
    const isLastRow = rIdx === rowLabels.length - 1;
    const isStandard = room.rows === 6 ? rIdx < 3 : rIdx < 4;
    const seatType = isLastRow ? 'couple' : (isStandard ? 'standard' : 'vip');

    for (let seatNumber = 1; seatNumber <= room.cols; seatNumber += 1) {
      const id = deterministicUuid('seat', `${room.code}:${rowLabel}${seatNumber}`);
      let couplePairId = null;
      if (seatType === 'couple') {
        const partnerNumber = seatNumber % 2 === 1 ? seatNumber + 1 : seatNumber - 1;
        couplePairId = deterministicUuid('seat', `${room.code}:${rowLabel}${partnerNumber}`);
      }
      seats.push(Object.freeze({
        id,
        room_id: room.id,
        row_label: rowLabel,
        seat_number: seatNumber,
        seat_type: seatType,
        couple_pair_id: couplePairId,
      }));
    }
  }
  return seats;
}

const B12_SEATS = Object.freeze(B12_ROOMS.flatMap(buildSeatsForRoom));

// 6 new active combos (combined with 2 legacy combos in 00_demo_catalog.cjs = 8 total active combos)
const RAW_COMBOS = [
  {
    code: 'CB01',
    name: 'Combo Solo Bắp Phô Mai',
    description: '1 bắp rang phô mai cỡ lớn (64oz) + 1 nước ngọt tươi (22oz), phù hợp cho 1 khách.',
    price_vnd: 89000,
    image_url: '/combos/1230988.jpg',
    is_active: true,
  },
  {
    code: 'CB02',
    name: 'Combo Couple Caramel',
    description: '1 bắp rang caramel siêu lớn (85oz) + 2 nước ngọt tươi (22oz), dành riêng cho cặp đôi.',
    price_vnd: 149000,
    image_url: '/combos/7676087.jpg',
    is_active: true,
  },
  {
    code: 'CB03',
    name: 'Combo Gia Đình CineNova',
    description: '2 bắp rang hai vị (ngọt & phô mai) + 4 nước ngọt tươi + 1 hộp snack khoai tây giòn.',
    price_vnd: 269000,
    image_url: '/combos/7234394.jpg',
    is_active: true,
  },
  {
    code: 'CB04',
    name: 'Combo Trà Đào & Bắp Bơ',
    description: '1 bắp bơ truyền thống (44oz) + 1 trà đào cam sả mát lạnh (22oz).',
    price_vnd: 95000,
    image_url: '/combos/6176530.jpg',
    is_active: true,
  },
  {
    code: 'CB05',
    name: 'Combo Nachos Phô Mai Nóng',
    description: '1 phần bánh bắp Nachos giòn kèm sốt phô mai nóng + 1 nước ngọt có ga (22oz).',
    price_vnd: 109000,
    image_url: '/combos/13305000.jpg',
    is_active: true,
  },
  {
    code: 'CB06',
    name: 'Nước Suối Tinh Khiết 500ml',
    description: '1 chai nước khoáng tinh khiết ướp lạnh 500ml, lựa chọn gọn nhẹ cho mọi suất chiếu.',
    price_vnd: 25000,
    image_url: '/combos/11860559.jpg',
    is_active: true,
  },
];

const B12_COMBOS = Object.freeze(
  RAW_COMBOS.map((c) => Object.freeze({
    id: deterministicUuid('product', c.code),
    name: c.name,
    description: c.description,
    price_vnd: c.price_vnd,
    image_url: c.image_url,
    is_active: c.is_active,
  })),
);

function computePricesForShowtime(showtimeId, format, startHHMM, dateStr) {
  const dow = getDayOfWeek(dateStr);
  const isWeekend = dow === 0 || dow === 6;
  const hour = Number(startHHMM.split(':')[0]);
  const isPrime = hour >= 18;
  const surcharge = (isWeekend ? 15000 : 0) + (isPrime ? 10000 : 0);

  let baseStandard = 75000;
  let baseVip = 95000;
  let baseCouple = 120000;

  if (format === '3D') {
    baseStandard = 95000;
    baseVip = 115000;
    baseCouple = 145000;
  } else if (format === 'IMAX') {
    baseStandard = 135000;
    baseVip = 165000;
    baseCouple = 195000;
  }

  return [
    { showtime_id: showtimeId, seat_type: 'standard', amount_vnd: baseStandard + surcharge },
    { showtime_id: showtimeId, seat_type: 'vip', amount_vnd: baseVip + surcharge },
    { showtime_id: showtimeId, seat_type: 'couple', amount_vnd: baseCouple + surcharge },
  ];
}

const SAFE_ERROR_CODE_RE = /^[A-Z0-9_]{2,32}$/i;

function safeCliError(message) {
  const err = new Error(message);
  err.isSafeCliError = true;
  return err;
}

function formatSafeCliError(error, fallback = 'Unexpected database or runtime error') {
  if (error?.isSafeCliError && typeof error.message === 'string' && error.message.length > 0) {
    return error.message;
  }
  const code = typeof error?.code === 'string' && SAFE_ERROR_CODE_RE.test(error.code)
    ? ` (code: ${error.code})`
    : '';
  return `${fallback}${code}`;
}

function validateMaintenanceCliGuard(env = process.env, { apply = false, confirm = false, operation = 'catalog maintenance' } = {}) {
  if (env.D12_RUNTIME_ROLE !== undefined || env.D11_RUNTIME_ROLE !== undefined) {
    throw safeCliError(`Controlled ${operation} must not run under a restricted runtime role`);
  }
  if (apply && !confirm) {
    throw safeCliError(`Applying controlled ${operation} requires explicit --confirm`);
  }
  if (env.NODE_ENV === 'production') {
    const approved = env.B12_ALLOW_CONTROLLED_UPGRADE === '1'
      || (operation === 'schedule refresh' && env.B12_ALLOW_SCHEDULE_REFRESH === '1');
    if (!approved) {
      throw safeCliError(
        `Production/staging ${operation} requires explicit B12_ALLOW_CONTROLLED_UPGRADE=1 operator approval`,
      );
    }
  }
  if (!env.DATABASE_URL) {
    throw safeCliError(`Explicit DATABASE_URL required for controlled ${operation}`);
  }
  let parsed;
  try {
    parsed = new URL(env.DATABASE_URL);
  } catch {
    throw safeCliError('Invalid DATABASE_URL');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || parsed.pathname.length < 2) {
    throw safeCliError('DATABASE_URL must use postgres:// or postgresql:// with a database name');
  }
  return {
    connection: parsed.href,
    expectedDbName: decodeURIComponent(parsed.pathname.slice(1)),
  };
}

async function verifyActualDbIdentity(conn, {
  expectedDbName = null,
  forbiddenRoles = RESTRICTED_RUNTIME_ROLES,
  allowedDbNames = null,
  requireCatalogWrite = false,
  requireUserProvisionWrite = false,
} = {}) {
  if (typeof conn?.raw !== 'function') {
    throw safeCliError('Unable to verify actual PostgreSQL database identity');
  }
  const privilegeSql = requireUserProvisionWrite
    ? ", has_table_privilege(current_user, 'users', 'SELECT, INSERT') AS can_write_users, has_table_privilege(current_user, 'staff_assignments', 'SELECT, INSERT') AS can_write_assignments"
    : requireCatalogWrite
      ? ", has_table_privilege(current_user, 'movies', 'SELECT, INSERT, UPDATE') AS can_write_movies, has_table_privilege(current_user, 'showtimes', 'SELECT, INSERT, UPDATE') AS can_write_showtimes"
      : '';
  const res = await conn.raw(
    `SELECT current_database() AS db_name, current_user AS current_role, session_user AS session_role${privilegeSql}`,
  );
  const row = res?.rows?.[0];
  if (!row || !row.db_name || !row.current_role) {
    throw safeCliError('Unable to verify actual PostgreSQL database identity');
  }
  if (forbiddenRoles.includes(row.current_role) || forbiddenRoles.includes(row.session_role)) {
    throw safeCliError('Operation refused under restricted runtime database role');
  }
  if (expectedDbName && row.db_name !== expectedDbName) {
    throw safeCliError('Connected database name does not match configured target');
  }
  if (allowedDbNames && !allowedDbNames.includes(row.db_name)) {
    throw safeCliError('Operation is restricted to local cinema_dev/cinema_test databases');
  }
  if (requireCatalogWrite && (!row.can_write_movies || !row.can_write_showtimes)) {
    throw safeCliError('Connected database role lacks required catalog write privileges');
  }
  if (requireUserProvisionWrite && (!row.can_write_users || !row.can_write_assignments)) {
    throw safeCliError('Connected database role lacks required account provisioning privileges');
  }
  return row;
}

function intervalsOverlap(aStartMs, aEndWithBufferMs, bStartMs, bEndWithBufferMs) {
  return aStartMs < bEndWithBufferMs && bStartMs < aEndWithBufferMs;
}

const DEFAULT_INSERT_CHUNK_SIZE = 500;

async function insertChunkedIgnore(conn, table, rows, conflictColumns, returningColumn = 'id') {
  const inserted = [];
  for (let i = 0; i < rows.length; i += DEFAULT_INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + DEFAULT_INSERT_CHUNK_SIZE);
    if (chunk.length === 0) continue;
    const ignored = conn(table).insert(chunk).onConflict(conflictColumns).ignore();
    if (returningColumn && typeof ignored?.returning === 'function') {
      const res = await ignored.returning(returningColumn);
      if (Array.isArray(res)) inserted.push(...res);
    } else {
      const res = await ignored;
      if (Array.isArray(res)) inserted.push(...res);
    }
  }
  return inserted;
}

function filterNonOverlappingOccurrences(candidates = [], existingShowtimes = [], existingAllIds = []) {
  const existingIds = new Set(existingAllIds);
  const byRoom = new Map();

  for (const row of existingShowtimes) {
    if (row?.id) existingIds.add(row.id);
    if (!row || row.status === 'cancelled') continue;
    if (!byRoom.has(row.room_id)) byRoom.set(row.room_id, []);
    const startMs = Date.parse(row.starts_at);
    const endMs = Date.parse(row.ends_at);
    const bufferMs = Number(row.cleaning_buffer_minutes ?? CLEANING_BUFFER_MINUTES) * 60_000;
    byRoom.get(row.room_id).push({ startMs, endWithBufferMs: endMs + bufferMs });
  }

  const toInsert = [];
  const overlaps = [];
  let skippedExisting = 0;
  let skippedOverlap = 0;

  for (const candidate of candidates) {
    if (existingIds.has(candidate.id)) {
      skippedExisting += 1;
      continue;
    }

    const startMs = Date.parse(candidate.starts_at);
    const endMs = Date.parse(candidate.ends_at);
    const bufferMs = Number(candidate.cleaning_buffer_minutes ?? CLEANING_BUFFER_MINUTES) * 60_000;
    const roomSlots = byRoom.get(candidate.room_id) || [];

    const hasOverlap = roomSlots.some((slot) =>
      intervalsOverlap(startMs, endMs + bufferMs, slot.startMs, slot.endWithBufferMs),
    );
    if (hasOverlap) {
      skippedOverlap += 1;
      overlaps.push({
        showtimeId: candidate.id,
        roomId: candidate.room_id,
        startsAt: candidate.starts_at,
        reason: 'room_overlap',
      });
      continue;
    }

    toInsert.push(candidate);
    if (!byRoom.has(candidate.room_id)) byRoom.set(candidate.room_id, []);
    byRoom.get(candidate.room_id).push({ startMs, endWithBufferMs: endMs + bufferMs });
    existingIds.add(candidate.id);
  }

  return { toInsert, overlaps, skippedExisting, skippedOverlap };
}

function prepareScheduleCandidates({
  rawCandidates = [],
  movieMap,
  activeRoomIds,
  seatsByRoom,
  roomSpecById = new Map(B12_ROOMS.map((r) => [r.id, r])),
  nowMs = Date.now(),
  allowHistoricalCompleted = false,
} = {}) {
  const validCandidates = [];
  const pricesByShowtimeId = new Map();
  let skippedPast = 0;
  let skippedInactiveOrMissingMovie = 0;
  let skippedMissingRoomOrSeats = 0;

  for (const cand of rawCandidates) {
    const startMs = Date.parse(cand.starts_at);
    if (!Number.isFinite(startMs)) {
      skippedPast += 1;
      continue;
    }

    if (cand.status === 'completed') {
      if (!allowHistoricalCompleted || startMs >= nowMs) {
        skippedPast += 1;
        continue;
      }
    } else if (startMs <= nowMs) {
      skippedPast += 1;
      continue;
    }

    if (!activeRoomIds.has(cand.room_id) || (seatsByRoom.get(cand.room_id)?.length || 0) === 0) {
      skippedMissingRoomOrSeats += 1;
      continue;
    }

    const movie = movieMap.get(cand.movie_id);
    const duration = Number(movie?.duration_minutes);
    const roomSpec = roomSpecById.get(cand.room_id);
    const validStatus = cand.status === 'on_sale'
      ? movie?.status === 'now_showing'
      : cand.status === 'draft'
        ? movie?.status === 'coming_soon'
        : cand.status === 'completed'
          ? ['now_showing', 'ended'].includes(movie?.status)
          : false;

    if (
      !movie
      || movie.archived_at != null
      || !validStatus
      || !Number.isInteger(duration)
      || duration <= 0
      || (roomSpec && movie.format && !roomSpec.supportedFormats.includes(movie.format))
    ) {
      skippedInactiveOrMissingMovie += 1;
      continue;
    }

    const endMs = startMs + duration * 60_000;
    if (cand.status === 'completed' && endMs > nowMs) {
      skippedPast += 1;
      continue;
    }

    const vnStartIso = formatVietnamIsoFromMs(startMs);
    const vnDate = vnStartIso.slice(0, 10);
    const vnHHMM = vnStartIso.slice(11, 16);
    validCandidates.push({
      ...cand,
      ends_at: formatVietnamIsoFromMs(endMs),
    });
    pricesByShowtimeId.set(
      cand.id,
      computePricesForShowtime(cand.id, movie.format || '2D', vnHHMM, vnDate),
    );
  }

  return {
    validCandidates,
    pricesByShowtimeId,
    skippedPast,
    skippedInactiveOrMissingMovie,
    skippedMissingRoomOrSeats,
  };
}

// Build deterministic non-overlapping showtimes & 3-tier VND prices from referenceDate (Asia/Ho_Chi_Minh).
// Default days=10, startDayOffset=1, includeHistoricalAndDraft=true yields:
//   - 96 future on_sale showtimes across day +1 .. day +10 (covering all 14 now_showing movies & all 4 cinemas / 8 rooms)
//   - 4 draft showtimes on day +11 (for coming_soon movies, hidden from public on_sale)
//   - 4 completed showtimes on day -2/-1 (for ended/now_showing historical reporting)
function buildScheduleOccurrences({
  referenceDate,
  days = 10,
  startDayOffset = 1,
  includeHistoricalAndDraft = true,
  movies = ALL_B12_QUALITY_MOVIES,
} = {}) {
  if (!isValidDateString(referenceDate)) {
    throw safeCliError(`Invalid B-12 referenceDate: ${String(referenceDate)}`);
  }
  if (!Number.isInteger(days) || days < 1 || days > 30) {
    throw safeCliError(`Invalid B-12 schedule days: ${String(days)}`);
  }
  if (!Number.isInteger(startDayOffset) || startDayOffset < 0 || startDayOffset > 7) {
    throw safeCliError(`Invalid B-12 startDayOffset: ${String(startDayOffset)}`);
  }

  const nowShowing = movies.filter((m) => m.status === 'now_showing');
  const imaxMovies = nowShowing.filter((m) => m.format === 'IMAX');
  const imaxNowShowing = imaxMovies.length ? imaxMovies : nowShowing;
  const standardMovies = nowShowing.filter((m) => m.format !== 'IMAX');
  const standardNowShowing = standardMovies.length ? standardMovies : imaxMovies;
  const comingSoon = movies.filter((m) => m.status === 'coming_soon');
  const endedMovies = movies.filter((m) => m.status === 'ended');

  const imaxRooms = B12_ROOMS.filter((r) => r.supportedFormats.includes('IMAX'));
  const nonImaxRooms = B12_ROOMS.filter((r) => !r.supportedFormats.includes('IMAX'));

  const showtimes = [];
  const prices = [];

  function addOccurrence({ room, movie, dateStr, startHHMM, status }) {
    if (!movie || !room.supportedFormats.includes(movie.format)) return;
    const id = deterministicUuid('showtime', `${room.code}|${dateStr}|${startHHMM}|${movie.code}|${status}`);
    const startsAt = formatVietnamIso(dateStr, startHHMM, 0);
    const endsAt = formatVietnamIso(dateStr, startHHMM, movie.duration_minutes);
    showtimes.push({
      id,
      movie_id: movie.id,
      room_id: room.id,
      starts_at: startsAt,
      ends_at: endsAt,
      cleaning_buffer_minutes: CLEANING_BUFFER_MINUTES,
      status,
    });
    prices.push(...computePricesForShowtime(id, movie.format, startHHMM, dateStr));
  }

  // Slots are spaced for long features; actual durations and buffers are also checked against existing rows.
  // Full day (days 1..8) = 2*2 (IMAX rooms) + 6*1 (non-IMAX rooms) = 10 slots/day (80 slots);
  // Tail days (days 9..10) = 2*1 + 6*1 = 8 slots/day (16 slots) -> 96 future on_sale showtimes across 10 days.
  let imaxCursor = 0;
  let stdCursor = 0;

  const nonImaxTimeSlots = ['09:30', '14:15', '19:30', '09:45', '14:30', '19:45'];

  for (let dayIndex = 0; dayIndex < days; dayIndex += 1) {
    const dayOffset = startDayOffset + dayIndex;
    const dateStr = addDaysToDateString(referenceDate, dayOffset);
    const isFullDay = dayIndex < 8;

    for (const room of imaxRooms) {
      const eveningMovie = imaxNowShowing[imaxCursor % imaxNowShowing.length];
      imaxCursor += 1;
      addOccurrence({ room, movie: eveningMovie, dateStr, startHHMM: '19:00', status: 'on_sale' });

      if (isFullDay) {
        const afternoonMovie = standardNowShowing[stdCursor % standardNowShowing.length];
        stdCursor += 1;
        addOccurrence({ room, movie: afternoonMovie, dateStr, startHHMM: '13:30', status: 'on_sale' });
      }
    }

    for (let idx = 0; idx < nonImaxRooms.length; idx += 1) {
      const room = nonImaxRooms[idx];
      const movie = standardNowShowing[stdCursor % standardNowShowing.length];
      stdCursor += 1;
      const slot = nonImaxTimeSlots[(idx + dayOffset) % nonImaxTimeSlots.length];
      addOccurrence({ room, movie, dateStr, startHHMM: slot, status: 'on_sale' });
    }
  }

  if (includeHistoricalAndDraft) {
    // 4 draft showtimes (1 per cinema on day +11) for coming_soon movies — never leaked to public on_sale
    const draftDate = addDaysToDateString(referenceDate, Math.max(days, 10) + 1);
    const draftPairs = [
      { room: B12_ROOMS[1], movie: comingSoon[0], startHHMM: '18:30' },
      { room: B12_ROOMS[3], movie: comingSoon[2], startHHMM: '19:00' },
      { room: B12_ROOMS[5], movie: comingSoon[1], startHHMM: '19:30' },
      { room: B12_ROOMS[7], movie: comingSoon[3], startHHMM: '15:00' },
    ];
    for (const item of draftPairs) {
      // IMAX-only features cannot be drafted into a standard room.
      const movie = item.room.supportedFormats.includes(item.movie?.format)
        ? item.movie : comingSoon.find(m => item.room.supportedFormats.includes(m.format));
      addOccurrence({ ...item, movie, dateStr: draftDate, status: 'draft' });
    }

    // 4 completed showtimes (1 per cinema on day -2/-1) for ended/historical reporting
    const pastDay2 = addDaysToDateString(referenceDate, -2);
    const pastDay1 = addDaysToDateString(referenceDate, -1);
    const completedPairs = [
      { room: B12_ROOMS[0], movie: endedMovies[0], dateStr: pastDay2, startHHMM: '14:00' },
      { room: B12_ROOMS[2], movie: endedMovies[1], dateStr: pastDay2, startHHMM: '18:30' },
      { room: B12_ROOMS[5], movie: endedMovies[2], dateStr: pastDay1, startHHMM: '19:00' },
      { room: B12_ROOMS[6], movie: nowShowing[0], dateStr: pastDay1, startHHMM: '15:00' },
    ];
    for (const item of completedPairs) {
      addOccurrence({ ...item, status: 'completed' });
    }
  }

  return { referenceDate, showtimes, prices };
}

module.exports = {
  DATASET_VERSION,
  RETROSPECTIVE_VERSION,
  loadModernCatalog,
  CLEANING_BUFFER_MINUTES,
  LEGACY_V1_MOVIE_FINGERPRINTS,
  LEGACY_UPGRADED_MOVIES,
  B12_NEW_MOVIES,
  ALL_B12_QUALITY_MOVIES,
  MODERN_TARGETS,
  MODERN_NEW_IDS,
  CATALOG_MOVIE_IDS,
  readModernRoster,
  hasModernInstallation,
  markModernInstallation,
  lockCatalogMaintenance,
  B12_CINEMAS,
  B12_ROOMS,
  B12_SEATS,
  B12_COMBOS,
  deterministicUuid,
  isValidDateString,
  resolveVietnamToday,
  addDaysToDateString,
  formatVietnamIsoFromMs,
  buildScheduleOccurrences,
  intervalsOverlap,
  filterNonOverlappingOccurrences,
  insertChunkedIgnore,
  prepareScheduleCandidates,
  safeCliError,
  formatSafeCliError,
  validateMaintenanceCliGuard,
  verifyActualDbIdentity,
  RESTRICTED_RUNTIME_ROLES,
};
