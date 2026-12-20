# S-03 – Bằng chứng phần Role A (Auth, Cinema, RBAC)

**Issue:** #45 | **Base:** `main` `4571037` | **Ngày chạy:** 2026-12-04 (kết quả gốc); chạy lại trên `main` `3ba43d4` ngày 2026-12-16, xem mục 0b; đối chiếu bằng chứng D-10 ở mục 0c
**Môi trường:** Linux, Node.js, PostgreSQL 17 (Docker, database `cinema_test` tạm thời), chạy local. Chưa chạy trên cloud.

Tài liệu này bổ sung cho [báo cáo S-03 ở mốc #63](../README.md). Báo cáo đó chưa gồm Cinema/Room, RBAC và phạm vi rạp, nay đã có trên `main`.

## 0. Chạy lại sau khi gộp `main` (2026-12-06)

Nhánh được gộp với `main` `b0d033c` (có thêm booking, payment và D-09). Role A (tác giả) tự chạy lại: backend lint sạch, `vitest` 302/302; frontend lint sạch, 170/170; `npm run test:integration` trên PostgreSQL 17 tạm với `TEST_DATABASE_URL` và các biến môi trường như CI: **100/100 đạt**, gồm `s03.core-flow-check.mjs` ([log](integration-rerun-b0d033c.txt)). Các mục 1 trở xuống là kết quả gốc trên `main` `4571037`, giữ nguyên làm lịch sử. Chưa có reviewer chạy lại độc lập.

## 0b. Chạy lại trên main 3ba43d4 (2026-12-16)

Chạy local tại `3ba43d4cfc82eae09ca13369a1bc056a3444aef7` trên Linux, Node.js 24.22.3 và npm 11.19.1 (CI dùng Node.js 22.22.0). PostgreSQL 17 chạy trong container tạm, dữ liệu và thông tin xác thực tổng hợp. Hai bộ phụ thuộc được cài bằng `npm ci --ignore-scripts --no-audit --no-fund`: [backend](backend-install-3ba43d4.txt), [frontend](frontend-install-3ba43d4.txt). Các lệnh PostgreSQL dùng `DATABASE_URL`, `TEST_DATABASE_URL` và các biến ứng dụng như CI, với cổng local 55433; migration và seed chạy trước integration.

| Lệnh | Kết quả | Log |
| --- | --- | --- |
| Backend `npm run lint` | Đạt, exit 0 | [log](backend-lint-3ba43d4.txt) |
| Backend `npx vitest run` | 87 file, 1.342/1.342 test đạt | [log](backend-tests-3ba43d4.txt) |
| Backend `npm run db:migrate` | 37 migration trên database trống | [log](migrations-3ba43d4.txt) |
| Backend `npm run db:seed` | 3 seed file chạy thành công | [log](seed-3ba43d4.txt) |
| Backend `npm run test:integration` | 197/197 test đạt, không skip | [log](integration-3ba43d4.txt) |
| Backend `npm run test:d06:integration` | 1/1 test đạt | [log](d06-3ba43d4.txt) |
| Frontend `npm run lint` | Đạt, exit 0 | [log](frontend-lint-3ba43d4.txt) |
| Frontend `npx vitest run` | 50 file, 538/538 test đạt | [log](frontend-tests-3ba43d4.txt) |
| Frontend `npm run build` | Đạt; chunk chính `index` 351,71 kB, gzip 109,69 kB | [log](frontend-build-3ba43d4.txt) |

Giới hạn: chỉ chạy local, mỗi lệnh một lần trên database tổng hợp; chưa chạy trình duyệt và chưa có reviewer chạy lại độc lập. Không chạy lại riêng test bcrypt vì bộ backend đã đạt.

## 0c. Đối chiếu bằng chứng trình duyệt của #99 (D-10) với tiêu chí #45 (2026-12-17)

Ba mốc riêng: log local mục 0b chạy ở `3ba43d4cfc82eae09ca13369a1bc056a3444aef7`; [job D10 sau merge](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) thuộc `main` `8d57521`; HEAD PR khi kiểm tra là `85ac6dc1b2660796ad8be107ad9063ee13c78a09` (chưa tính thay đổi chưa commit). Review #182 báo 16 PASS, 5 flows trên job đó; trang job không hiển thị log trong lần đối chiếu này nên số liệu chưa được xác minh độc lập. Không gán kết quả CI cho HEAD PR. [Run lịch sử 49524199398](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49524199398) gắn với PR HEAD `709809e` và merge-test `e98cf02` theo [D-10](../../D-10/README.md), không phải `adef2f1`.

| Tiêu chí #45 | Test D-10 (trong `e2e/tests/`) | Phạm vi và giới hạn |
| --- | --- | --- |
| Admin tạo Cinema/Room/Seat, Movie, Showtime/Price | `integrated/admin.spec.js`, `D10-E2E-01 Admin creates cinema, seats, movie, combo and priced showtime via real UI` | Qua giao diện thật và kiểm tra lại bằng API: suất chiếu có đủ 5 ghế `available` với giá lớn hơn 0 (dữ liệu truyền giữa Cinema và Showtime). |
| Guest xem phim và suất chiếu | `e2e/tests/catalog.spec.js:4-37` F05/F06; `e2e/tests/integrated/booking.spec.js:6-15,27-46` E2E-04 | F05/F06 chỉ kiểm danh sách/chi tiết/tìm kiếm/empty phim. E2E-04 mua vé từ suất Admin tạo bằng context Guest riêng, kiểm vé và phân tách đơn. E2E-01 vẫn đăng nhập Admin khi kiểm UI suất, lọc phim và empty (`admin.spec.js:6-33`); chưa có E2E UI Guest lọc suất mới — owner A/B phối hợp. |
| Register/Login, JWT, refresh, phân quyền | `auth.spec.js:4-71`, `D10-F09` và `D10-F08` | Đăng ký trả 202 ở topology `restricted` (foundation 201), OTP qua Mailpit, đăng nhập, xoay vòng cookie refresh, 403 sai role, đăng xuất; Guest bị chuyển hướng khỏi route bảo vệ. |
| Lỗi phân quyền theo phạm vi rạp | `integrated/operations.spec.js`, `D10-E2E-05` (Manager và Staff theo phạm vi) | Bằng chứng của D-10; Role A vẫn có `a07.rbac-check` và `a07.scope-check` trong mục 0b. |
| Endpoint có OpenAPI | job CI `contract-coverage` (workflow `d13-technical.yml`) và job OpenAPI trong `ci.yml` | Là kiểm tra tĩnh và hợp đồng trong CI, mình chưa đối chiếu từng endpoint thủ công. |
| FK/schema, migration và seed | mục 0b: 37 migration, 3 seed, integration 197/197 | Chạy local, cơ sở dữ liệu tổng hợp. |

Chưa có bằng chứng trình duyệt/email thật cho **quên/đặt lại mật khẩu**: [#133](https://github.com/trnt-pyu/Cinema-Booking-System/pull/133); `backend/tests/integration/auth.reset-check.mjs:21-32,39` dùng sender giả. Owner A kiểm Auth caller/test, phối hợp D kiểm Notification delivery theo [#121](https://github.com/trnt-pyu/Cinema-Booking-System/issues/121). Ảnh Auth/Admin sau #178 chưa có — owner A/B; ảnh [A-09](../../A-09/README.md) là trước đó. Tab 00/08, checklist #45 và xác nhận A/B/D chưa được cập nhật/xác minh trong lần này — owner A/B/D.

## 1. Kết quả chạy

| Hạng mục | Lệnh | Kết quả | Log |
| --- | --- | --- | --- |
| Migration | `npm run db:migrate` | 11 migration áp dụng trên database trống | [migrations.txt](migrations.txt) |
| Seed | `npm run db:seed` | 2 seed file chạy thành công | - |
| Backend lint | `npm run lint` | Exit 0 | [backend-lint.txt](backend-lint.txt) |
| Backend unit | `npx vitest run` | 246/246 | [backend-tests.txt](backend-tests.txt) |
| PostgreSQL integration | `npm run test:integration` | 41/41, gồm test mới S-03 | [integration.txt](integration.txt) |
| D-06 integration | `npm run test:d06:integration` | 1/1 | [d06.txt](d06.txt) |
| Frontend lint | `npm run lint` | Exit 0 | [frontend-lint.txt](frontend-lint.txt) |
| Frontend test | `npx vitest run` | 154/154 | [frontend-tests.txt](frontend-tests.txt) |
| Frontend build | `npm run build` | Thành công, chunk chính 345.67 kB (107.64 kB gzip) | - |

## 2. Đối chiếu công việc của Issue #45

| Công việc | Bằng chứng | Trạng thái |
| --- | --- | --- |
| Register/Login | `auth.db-check.mjs`: đăng ký, xác thực email, đăng nhập, refresh, đăng xuất trên PostgreSQL | Có |
| JWT middleware và protected routes | `s03.core-flow-check.mjs` bước 1: không token trả 401, sai role trả 403 trên 3 endpoint ghi | Có |
| Admin tạo Cinema/Room/Seat | `s03.core-flow-check.mjs` bước 2; CRUD chi tiết ở `cinema.db-check.mjs` | Có |
| Admin tạo Movie | `s03.core-flow-check.mjs` bước 3 (qua API, không chèn trực tiếp DB) | Có |
| Admin tạo Showtime/Price | `s03.core-flow-check.mjs` bước 4: sinh đúng 1 `showtime_seat` cho mỗi ghế; bước 5: trùng lịch trả 409 | Có |
| Guest xem phim và suất chiếu | `s03.core-flow-check.mjs` bước 6: rạp, phim, lọc theo rạp/ngày, suất chiếu, giá, sơ đồ ghế, không lộ dữ liệu cá nhân | Có |
| Dữ liệu truyền giữa các module | Bước 4 và 6: ghế của phòng (Cinema) sinh `showtime_seats` (Showtime); phim hiển thị theo rạp | Có |
| Lỗi phân quyền | Bước 1 và bước 7: Manager của rạp khác bị 403, Manager được phân công tạo được suất chiếu | Có |
| Ràng buộc FK/schema | Bước 8: Room/Cinema đang có suất chiếu không xóa được (409) | Có |
| Migration và seed | Mục 1 (gốc, 11 migration, 2 seed) và mục 0b (`3ba43d4`: 37 migration, 3 seed) | Có |
| Responsive/layout | Ảnh 360/768/1280 của Auth và Admin tại [A-09](../../A-09/README.md) | Ảnh trước #178; chưa có ảnh sau #178 — owner A/B |
| OpenAPI | Endpoint Auth, Cinema, Room, Seat đã có trong `docs/openapi.yaml` (CI kiểm tra cú pháp) | Chưa đối chiếu từng endpoint với code trong đợt này; chưa có log `openapi:check`, `openapi:inventory` hay `openapi:lint` trong thư mục này. Nguồn đối chiếu hiện có là job `contract-coverage` của workflow `d13-technical.yml` (xem [run 49825949974](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974) trên `8d57521`) |

## 3. Giới hạn

- Test S-03 mới dùng token ký bằng helper kiểm thử và user chèn thẳng vào DB. Luồng đăng ký, đăng nhập thật được kiểm ở `auth.db-check.mjs`, chưa nối chung trong một test.
- Chưa kiểm tra trên Render, HTTPS thật, hay với SMTP thật.
- Phần Booking, Payment, Ticket thuộc S-04, không nằm trong tài liệu này.
- Chưa đối chiếu từng endpoint OpenAPI với code.
