# API Contract – Bản nháp D1–D4

Base URL: `/api/v1` · Trao đổi JSON. Bản đầu chỉ có health và readiness thực sự hoạt động.

| Method | Path | Owner | D1–D4 |
|---|---|---|---|
| GET | `/health` | D | 200 – working |
| GET | `/ready` | D | 200/503 – working |
| POST | `/auth/register` | A | 501 stub |
| POST | `/auth/login` | A | 501 stub |
| GET | `/cinemas` | A | 501 stub |
| GET | `/rooms` | A | 501 stub |
| GET | `/movies` | B | 501 stub |
| GET | `/movies/:id` | B | 501 stub |
| GET | `/showtimes` | B | 501 stub |
| GET | `/showtimes/:id/seats` | C | 501 stub |
| POST | `/bookings` | C | 501 stub |
| GET | `/tickets/lookup` | D | 501 stub |
| POST | `/tickets/check-in` | D | 501 stub |

Chung cho các endpoint chưa triển khai:

```json
{ "error": { "code": "NOT_IMPLEMENTED", "message": "..." } }
```

Contract đề xuất cho lần tích hợp C → D sau D4 (chưa là public endpoint):

```json
{
  "bookingId": "uuid",
  "referenceCode": "booking-code",
  "status": "confirmed",
  "showtimeId": "uuid",
  "seatIds": ["uuid"]
}
```

**Cần chốt trong ngày 2–4:** status code, phân trang, định dạng lỗi, JWT RBAC, seat hold policy, currency, timezone Asia/Ho_Chi_Minh, idempotency. Không xem contract mẫu là định nghĩa cuối cùng.
