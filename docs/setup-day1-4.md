# Checklist D1–D4 – Bốn role làm song song

| Ngày | Role A | Role B | Role C | Role D |
|---|---|---|---|---|
| D1 | Review users/cinema schema | Review movie/showtime schema | Review booking states | Repo/branch/Issue PR templates |
| D2 | Auth contract + UI tokens | Layout + catalog contract | SeatMap mock + contract | Compose + Dockerfiles + Ticket contract |
| D3 | UI Showcase + migrations | Movies mock + layout | SeatMap toggle + migrations | CI + health/ready + migration |
| D4 | Review schema + thử chạy | Review routing/UI | Review booking state design | Docker smoke test + PR + docs |

## Cách verify D4

1. Clone source, tạo branch `chore/D-01-foundation`.
2. `cd backend && npm install`; `cd ../frontend && npm install` để tạo lockfiles.
3. Ở root: `docker compose up --build`.
4. Mở `http://localhost:5173`, `http://localhost:5173/booking/demo`, `http://localhost:5173/ui-showcase`.
5. Truy cập `http://localhost:3000/api/v1/health` và `/ready` (HTTP 200).
6. Gọi `/api/v1/movies` phải ra 501 (cố ý chưa implement).
7. `npm run lint`, `npm run test:ci` trong backend/frontend; build FE.
8. Tạo PR, kiểm tra CI và thông báo các role khác pull `main` sau merge.

**Không xem D4 là đã hoàn thành chức năng nghiệp vụ.**
