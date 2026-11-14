# API Contract – Đặc Tả Giao Tiếp Giữa Các Module

Base URL: `/api/v1` · Định dạng trao đổi: JSON · Múi giờ: `Asia/Ho_Chi_Minh` · Đơn vị tiền tệ: `VND`.

## 1. Trạng Thái Triển Khai Theo Module

| Method | Path | Owner | Trạng thái | Mô tả |
|---|---|---|---|---|
| GET | `/health` | D | 200 – Working | Kiểm tra sức khỏe dịch vụ Express |
| GET | `/ready` | D | 200/503 – Working | Kiểm tra kết nối cơ sở dữ liệu PostgreSQL |
| POST | `/auth/register` | A | 501 stub | Đăng ký tài khoản khách hàng |
| POST | `/auth/login` | A | 501 stub | Đăng nhập lấy JWT access & refresh token |
| GET | `/cinemas` | A | 501 stub | Danh sách cụm rạp |
| GET | `/cinemas/:id/rooms` | A | 501 stub | Danh sách phòng chiếu theo rạp |
| **GET** | `/movies` | **B** | **Contract Defined** | Danh sách phim, phân trang, lọc theo status/genre/format |
| **GET** | `/movies/search` | **B** | **Contract Defined** | Tìm kiếm phim & autocomplete gợi ý từ khóa |
| **GET** | `/movies/:id` | **B** | **Contract Defined** | Chi tiết phim, trailer, mô tả và danh sách suất chiếu |
| **POST** | `/movies` | **B** | **Contract Defined** | Admin tạo phim mới |
| **PUT/PATCH** | `/movies/:id` | **B** | **Contract Defined** | Admin cập nhật thông tin phim |
| **DELETE** | `/movies/:id` | **B** | **Contract Defined** | Admin xóa hoặc đổi trạng thái phim |
| **GET** | `/showtimes` | **B** | **Contract Defined** | Lọc lịch chiếu theo cinema_id, movie_id, date |
| **GET** | `/showtimes/:id` | **B** | **Contract Defined** | Chi tiết suất chiếu kèm bảng giá theo loại ghế |
| **POST** | `/showtimes` | **B** | **Contract Defined** | Admin/Manager tạo suất chiếu, validate chống trùng phòng |
| **PUT/PATCH** | `/showtimes/:id` | **B** | **Contract Defined** | Chỉnh sửa suất chiếu hoặc cập nhật trạng thái |
| **GET** | `/reports/revenue` | **B** | **Contract Defined** | Báo cáo doanh thu theo rạp/phim (Admin/Manager) |
| GET | `/showtimes/:id/seats` | C | 501 stub | Sơ đồ ghế và trạng thái giữ chỗ của suất chiếu |
| POST | `/bookings` | C | 501 stub | Tạo đơn đặt vé và giữ ghế tạm thời |
| GET | `/tickets/lookup` | D | 501 stub | Tra cứu thông tin vé qua mã tham chiếu |
| POST | `/tickets/check-in` | D | 501 stub | Soát vé / quét QR check-in tại rạp |

---

## 2. Chi Tiết API Contract Module Role B (Movie & Showtime)

### 2.1. Phim (Movies API)

#### `GET /api/v1/movies`
- **Query Params:**
  - `page`: số trang (default: 1)
  - `limit`: số lượng mỗi trang (default: 10, max: 50)
  - `status`: lọc theo trạng thái (`now_showing`, `coming_soon`, `ended`)
  - `genre`: lọc theo thể loại (e.g. `Action`, `Comedy`)
  - `format`: lọc theo định dạng (`2D`, `3D`, `IMAX`)
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
        "title": "Mai",
        "durationMinutes": 131,
        "posterUrl": "https://example.com/poster.jpg",
        "genre": "Tâm lý, Tình cảm",
        "rating": "T18",
        "format": "2D",
        "language": "Tiếng Việt",
        "releaseDate": "2026-02-10",
        "status": "now_showing"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 10,
      "total": 24,
      "totalPages": 3
    }
  }
  ```

#### `GET /api/v1/movies/search?q=mai&limit=5`
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
        "title": "Mai",
        "durationMinutes": 131,
        "posterUrl": "https://example.com/poster.jpg",
        "rating": "T18",
        "status": "now_showing"
      }
    ]
  }
  ```

#### `GET /api/v1/movies/:id`
- **Response `200 OK`:** Chi tiết phim đầy đủ, kèm trailer và lịch chiếu đang mở bán (`on_sale`).
- **Response `404 Not Found`:** `{ "error": { "code": "MOVIE_NOT_FOUND", "message": "Phim không tồn tại" } }`

#### `POST /api/v1/movies` (Admin)
- **Request Body:**
  ```json
  {
    "title": "Lật Mặt 7: Một Điều Ước",
    "durationMinutes": 138,
    "posterUrl": "https://example.com/latmat7.jpg",
    "description": "Câu chuyện cảm động về tình mẫu tử...",
    "genre": "Gia đình, Tâm lý",
    "director": "Lý Hải",
    "cast": "Thanh Hiền, Trương Minh Cường, Đinh Y Nhung",
    "releaseDate": "2026-04-26",
    "rating": "K",
    "format": "2D",
    "language": "Tiếng Việt",
    "trailerUrl": "https://youtube.com/watch?v=...",
    "status": "now_showing"
  }
  ```
- **Response `201 Created`:** Object phim vừa tạo.
- **Response `400 Bad Request`:** Lỗi validate dữ liệu Zod.

---

### 2.2. Lịch Chiếu & Giá Vé (Showtimes & Prices API)

#### `GET /api/v1/showtimes`
- **Query Params:**
  - `cinemaId` (UUID): Lọc theo cụm rạp
  - `movieId` (UUID): Lọc theo phim
  - `date` (YYYY-MM-DD): Lọc theo ngày chiếu
  - `status`: Mặc định chỉ trả về `on_sale` cho khách hàng, Admin/Manager có thể lọc `draft,on_sale,started,completed`.
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "id": "8f12a3b4-...",
        "movieId": "3fa85f64-...",
        "movieTitle": "Mai",
        "cinemaId": "7d21c4e5-...",
        "cinemaName": "Cinema Center Quận 1",
        "roomId": "5e11b2c3-...",
        "roomName": "Cinema Hall 1",
        "startsAt": "2026-11-15T09:00:00+07:00",
        "endsAt": "2026-11-15T11:11:00+07:00",
        "status": "on_sale",
        "prices": [
          { "seatType": "standard", "amountVnd": 85000 },
          { "seatType": "vip", "amountVnd": 105000 },
          { "seatType": "couple", "amountVnd": 190000 }
        ]
      }
    ]
  }
  ```

#### `POST /api/v1/showtimes` (Admin / Cinema Manager)
- **Request Body:**
  ```json
  {
    "movieId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
    "roomId": "5e11b2c3-4d5e-6f7a-8b9c-0d1e2f3a4b5c",
    "startsAt": "2026-11-15T14:00:00+07:00",
    "cleaningBufferMinutes": 15,
    "status": "draft",
    "prices": [
      { "seatType": "standard", "amountVnd": 85000 },
      { "seatType": "vip", "amountVnd": 105000 },
      { "seatType": "couple", "amountVnd": 190000 }
    ]
  }
  ```
- **Xử lý xung đột lịch chiếu (Acceptance Criteria B-05):**
  - Nếu phòng `roomId` đã có suất chiếu khác giao thoa trong khoảng `[startsAt, endsAt + cleaningBufferMinutes]`, backend trả về:
  - **Response `409 Conflict`:**
    ```json
    {
      "error": {
        "code": "SCHEDULE_CONFLICT",
        "message": "Phòng chiếu đã có lịch trùng trong khoảng thời gian này.",
        "conflictingShowtime": {
          "id": "existing-showtime-id",
          "startsAt": "2026-11-15T13:30:00+07:00",
          "endsAt": "2026-11-15T15:41:00+07:00"
        }
      }
    }
    ```

#### `PATCH /api/v1/showtimes/:id/status` (Manager Operations - B-07)
- Chuyển đổi trạng thái suất chiếu theo quy trình hợp lệ:
  `draft` $\rightarrow$ `on_sale` $\rightarrow$ `started` $\rightarrow$ `completed`.
- Từ chối chuyển đổi trái quy tắc (ví dụ: `completed` quay về `draft`).

---

## 3. Thống Nhất Dữ Liệu Trao Đổi Với Role Khác

```mermaid
flowchart LR
    RoleA["Role A (Cinema/Room)"] -->|roomId, seatTypes: standard, vip, couple| RoleB["Role B (Showtimes & Prices)"]
    RoleB -->|showtimeId, prices per seatType| RoleC["Role C (Booking)"]
    RoleC -->|bookingId, showtimeId, confirmedSeats| RoleD["Role D (Ticket)"]
    RoleB -->|showtimeId, startsAt, endsAt| RoleD
```

- **Role B $\rightarrow$ Role C:** Cung cấp thông tin `showtimeId`, trạng thái `on_sale`, và mảng giá vé `prices: [{ seatType, amountVnd }]`. Role C tính tiền vé dựa trên `amountVnd` này kết hợp sơ đồ ghế `showtime_seats`.
- **Role B $\rightarrow$ Role D:** Cung cấp `startsAt`, `endsAt` để Role D kiểm tra thời hạn hiệu lực của vé khi khách quét mã QR tại rạp (`startsAt - 2h` đến `endsAt`).
