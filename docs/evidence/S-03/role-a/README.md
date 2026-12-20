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

Ba mốc riêng: log local mục 0b chạy ở `3ba43d4cfc82eae09ca13369a1bc056a3444aef7`; [job D10 sau merge](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825951125/job/153520811229) thuộc `main` `8d57521`; audit responsive chạy trên source `478e8cb`; `559d054` chỉ thêm docs/evidence. Role D đã xác minh log trong review #182 (2026-12-20): 16 PASS, 5 flows, không skip/retry; người cập nhật tài liệu không tự đọc log CI. Không gán kết quả CI cho HEAD PR. [Run lịch sử 49524199398](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49524199398) gắn với PR HEAD `709809e` và merge-test `e98cf02` theo [D-10](../../D-10/README.md), không phải `adef2f1`.

| Tiêu chí #45 | Test D-10 (trong `e2e/tests/`) | Phạm vi và giới hạn |
| --- | --- | --- |
| Admin tạo Cinema/Room/Seat, Movie, Showtime/Price | `integrated/admin.spec.js`, `D10-E2E-01 Admin creates cinema, seats, movie, combo and priced showtime via real UI` | Qua giao diện thật và kiểm tra lại bằng API: suất chiếu có đủ 5 ghế `available` với giá lớn hơn 0 (dữ liệu truyền giữa Cinema và Showtime). |
| Guest xem phim và suất chiếu | `e2e/tests/catalog.spec.js:4-37` F05/F06; `e2e/tests/integrated/booking.spec.js:6-15,27-46` E2E-04 | F05/F06 chỉ kiểm danh sách/chi tiết/tìm kiếm/empty phim. E2E-04 dùng context Guest riêng, thấy và chọn đúng suất mới tạo qua UI: `e2e/fixtures/business.js:55-86` tìm theo ID qua API, mở phim, chọn tab Ngày mai và rạp rồi bấm suất; E2E-01 vẫn đăng nhập Admin (`admin.spec.js:6-33`). Ca âm PG `backend/tests/integration/movie.filter-check.mjs:78-124` loại phim chỉ có suất draft/started khi lọc rạp/ngày; API `backend/tests/showtime.test.js:757-762` từ chối ngày không hợp lệ. Chưa xác minh test loại suất sai ngày/rạp hợp lệ — owner A/B. |
| Register/Login, JWT, refresh, phân quyền | `auth.spec.js:4-71`, `D10-F09` và `D10-F08` | Đăng ký trả 202 ở topology `restricted` (foundation 201), OTP qua Mailpit, đăng nhập, xoay vòng cookie refresh, 403 sai role, đăng xuất; Guest bị chuyển hướng khỏi route bảo vệ. |
| Lỗi phân quyền theo phạm vi rạp | `integrated/operations.spec.js`, `D10-E2E-05` (Manager và Staff theo phạm vi) | Bằng chứng của D-10; Role A vẫn có `a07.rbac-check` và `a07.scope-check` trong mục 0b. |
| Endpoint có OpenAPI | [D13 contract-coverage](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934) | Role D xác minh log review #182 (2026-12-20): 77 operations tại `8d57521`; chưa đối chiếu thủ công từng endpoint, không gán cho HEAD. |
| FK/schema, migration và seed | mục 0b: 37 migration, 3 seed, integration 197/197; [PG CI](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949988/job/153520807280) | Local DB tổng hợp; Role D xác minh PG CI trong review #182 (2026-12-20), `8d57521`, không gán cho HEAD. |

Reset qua email: `backend/scripts/d11-public-auth-qa.mjs:166-189` kiểm HTTP public forgot-password 202 → mail Mailpit → trích `#token=` → reset 200 → dùng lại token 400 → login mật khẩu cũ 401, mật khẩu mới 200; script được gọi tại `backend/scripts/d12-restricted-compose-qa.mjs:234-238`. Role D xác minh log [D12 restricted-compose](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949876/job/153520807575) PASS tại `8d57521`; [role isolation job](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949876/job/153520806831) A09 12/12 PASS theo Role D (`backend/scripts/d12-role-qa.mjs:254`).

E2E UI reset đã có tại QA [#185](https://github.com/trnt-pyu/Cinema-Booking-System/pull/185), HEAD QA `1a89522`: theo thông tin job [50599698828](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/50599698828/job/156131585606), 16/16 PASS, không skip/retry. `e2e/tests/integrated/customer.spec.js:38-99` bấm quên mật khẩu, lấy thư Mailpit thật, trích và mở URL bằng `page.goto` (không bấm link trong giao diện email), kiểm xóa fragment, submit reset 200, dùng lại 400, login cũ 401 và mới 200 cùng user ID. Ba commit tương ứng đã tích hợp vào #182: `c35b758`, `7b36f87`, `b8f392d`. SHA QA khác HEAD #182; chờ CI mới trên HEAD #182. Người cập nhật tài liệu chưa tự đọc log CI, kết quả được ghi theo thông tin job đã cung cấp.

Ảnh và kiểm tra Auth/Admin sau #178 tại [responsive](responsive/README.md): run3 và run4 đều 60/60 FAIL, 0 PASS theo bộ kiểm tự động; frontend HEAD giống `f5be09a` (diff rỗng), nên run4 áp dụng cho source hiện tại, với giới hạn đối chiếu cây chạy nêu tại đó; đây là lượt local trên cây khi đó chưa commit, không phải CI. Các target A được đo đạt hộp 24 px, target chung còn nhỏ. Ảnh [A-09](../../A-09/README.md) là trước #178. Tab 00/08 chưa cập nhật — owner A; checklist đối chiếu trong [docs/testing.md](../../../testing.md) chỉ là bản worktree, chưa cập nhật Issue/Project. Theo review Role D vòng 3, Role B đã sign-off catalog/FK/RBAC tại [#45](https://github.com/trnt-pyu/Cinema-Booking-System/issues/45); sign-off tổng thể A/B/D chưa có; Role D review yêu cầu thay đổi, chưa nghiệm thu. Giữ #45 OPEN.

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
| Responsive/layout | [Auth/Admin run3 và run4](responsive/README.md): mỗi lượt 20 trạng thái × 3 viewport, 60 FAIL theo phép kiểm tự động | Chrome headless HTTP local; run4 áp dụng cho source `f5be09a` theo đối chiếu giới hạn trong báo cáo, target A đo đủ 24px, target chung còn nhỏ; chưa nghiệm thu — owner A/B |
| OpenAPI | Endpoint Auth, Cinema, Room, Seat đã có trong `docs/openapi.yaml` (CI kiểm tra cú pháp) | Role D xác minh [job D13](https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/49825949974/job/153520807934) 77 operations trong review #182 (2026-12-20), `8d57521`; chưa đối chiếu thủ công từng endpoint và không gán cho HEAD. |

## 3. Giới hạn

- Test S-03 mới dùng token ký bằng helper kiểm thử và user chèn thẳng vào DB. Luồng đăng ký, đăng nhập thật được kiểm ở `auth.db-check.mjs`, chưa nối chung trong một test.
- Chưa kiểm tra trên Render, HTTPS thật, hay với SMTP thật.
- Phần Booking, Payment, Ticket thuộc S-04, không nằm trong tài liệu này.
- Chưa đối chiếu từng endpoint OpenAPI với code.
