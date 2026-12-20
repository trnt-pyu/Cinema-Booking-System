# Audit stack và frontend — 2026-12-20

HEAD đọc tĩnh `0fec0c5cc734468820cd092b2f316e8968468f43`. Phiên bản có dấu `^` là khoảng khai báo trong manifest, không phải khẳng định phiên bản đang chạy hoặc lockfile.

| Mục | Kỳ vọng | Thực tế file:dòng | Trạng thái | Action |
|---|---|---|---|---|
| React/Vite/Router/Query | React 19, Vite, Data Router, Query 5 | `frontend/package.json:21-29`, `:42`; `frontend/src/app/router.jsx:103-106` | Khớp manifest | Chưa chạy build. |
| UI/forms | Tailwind 4, shadcn/ui, Recharts, RHF và Zod 4 | `frontend/package.json:28-32`, `:35-42`; `frontend/components.json` | Khớp khai báo | Kiểm tra các form còn dùng pattern khác, không coi manifest là kiểm toàn bộ UI. |
| Node/Express/PG/Knex | Node 22+, Express 5, PostgreSQL 17, Knex 3 | `backend/package.json:6-7`, `:51-57`; `docker-compose.yml:5` | Khớp khai báo | Node của shell khi rà tài liệu (`node --version`) là v24.22.3; không phải phiên bản runtime ứng dụng, runtime chưa kiểm. |
| API toolchain | Zod-to-OpenAPI, Swagger, Redocly | `backend/package.json:60-64`, `:72` | Khớp khai báo | Chưa chạy tooling ở HEAD. |
| Logging/email/QR | Pino, pino-http, Nodemailer, qrcode, Mailpit | `backend/package.json:56-60`; `docker-compose.override.yml:77-78` | Khớp khai báo | `latest` là tag không cố định; `docker-compose.e2e.yml:16-17` dùng phiên bản khác. Chưa đánh giá tương đương ảnh runtime. |
| Testing | Vitest, Supertest, RTL, Playwright | `backend/package.json:70-71`; `frontend/package.json:36`, `:43`; `e2e/package.json:13` | Khớp khai báo | Không suy ra test đã chạy từ dependency. |
| Route tree | Public và admin có guard | `frontend/src/app/router.jsx:38-67`, `:83-98` | Khớp một phần | `/ui-showcase` và `/booking/demo` chỉ hiện trong test mode; Công cụ test nội bộ; `docs/requirements.md:161-165,181-185` không yêu cầu route công khai, chưa đối chiếu ảnh đề gốc đầy đủ. |
| State/Flux | Context, reducer và server state | `frontend/src/features/auth/AuthProvider.jsx:1-6`; `frontend/src/features/booking/BookingFlowPage.jsx:394`; `frontend/src/app/router.jsx:44-49` | Một phần | Chưa chứng minh Booking có Context chung hoặc toàn bộ cache invalidation. |
| CSR/SSR | Có số đo thực tế | `frontend/src/main.jsx:20`; `docs/evidence/A-12/share-page/README.md:18-35`: local `b0d033c`, 10 lượt, FCP trung vị CSR 378 ms, trang share SSR 144 ms | Khớp phép đo lịch sử có giới hạn | Hai trang khác nội dung, không suy ra performance staging/release. |
| Responsive/a11y | 360/768/1280 và WCAG | `docs/traceability-role-a.md:135`; `docs/evidence/B-11/README.md:3` | Một phần | [PR #182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182) đã merge `75518ad`; xem audit responsive S-03. Target size còn triage; chưa chứng minh WCAG AA toàn diện. |
| Form/ảnh | Validation, lazy ảnh và đồng bộ server state | `docs/traceability-role-a.md:131`; `docs/evidence/B-11/README.md:49-58` | Chưa xác minh toàn bộ | Rà từng form, ảnh, cache và hình desktop/mobile trên release. |

## Defect ứng viên

Chưa đủ bằng chứng kết luận defect code. Route showcase render trong test mode; requirements trong repo yêu cầu component dùng chung và component test, không nêu route công khai. Chưa đối chiếu ảnh đề gốc nên chưa xác minh đầy đủ; không kết luận defect.


## Đối chiếu frontend chi tiết

- Cây route public/admin và guard: `frontend/src/app/router.jsx:38-98`; cấu trúc component/provider và sơ đồ xem [kiến trúc](../../../frontend-architecture.md) mục 1. `frontend/src/main.jsx:20-26` mount SPA bằng `createRoot`.
- State: Auth/Ticket Context theo `frontend/src/app/AppProviders.jsx:5`; URL search `frontend/src/features/booking/BookingFlowPage.jsx:379`; Booking dùng reducer/dispatch dòng 394 và invalidate `showtime-seats` dòng 506, 513, 524, 580, 667. Đây là luồng action → reducer → render và đồng bộ server state có ví dụ, không chứng minh mọi invalidation hay Booking Context chung.
- Form: `AuthPages.jsx:67-68` và `BookingFlowPage.jsx:217-218` dùng React Hook Form/Zod; ảnh combo có `loading="lazy"` tại `BookingFlowPage.jsx:201-204`. Chưa audit toàn bộ form/ảnh và hành vi release.
- [Đo CSR/SSR](../../A-12/share-page/README.md) dòng 18–35: `b0d033c`, local n=10 FCP 378/144 ms, LCP 802/224 ms; throttled n=5 FCP 1848/436 ms, LCP 2620/532 ms. CSR và share SSR là hai trang nội dung khác nhau; không suy ra release hay so sánh cùng workload. Evidence S-05 round 9 và matrix security §3.1, API key/HMAC/Ed25519: tham chiếu [PR #183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183), chưa tự đọc artifact round 9, không sao chép số liệu chưa xác minh. [D12 service auth](../../../d12-service-auth.md) mô tả cơ chế sẵn trên nhánh; xác minh release – owner D.
