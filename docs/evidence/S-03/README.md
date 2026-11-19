# S-03 – Core Modules Integration Test Report

**Project:** Cinema Ticket Booking System  
**Issue:** #45 – Integrate Authentication, Cinema, Movie and Showtime Modules  
**Integration PR:** #63  
**Merge commit:** `d2f11b3`  
**Environment:** Windows, Docker Desktop, Docker Compose, PostgreSQL 17, Node.js 22  
**Test date:** Chưa cập nhật

## 1. Phạm vi nghiệm thu

Kiểm tra khả năng hoạt động đồng thời của Authentication, Shared Design System, Movie, Showtime, Pricing và Reports sau khi tích hợp Role A và Role B vào `main`.

Việc nghiệm thu tập trung vào khả năng build, khởi động hệ thống, kết nối database, hoạt động của API và giao diện.

Các chức năng chưa hoàn thiện của Role A/C được ghi nhận riêng, không xem là đã nghiệm thu.

## 2. Source và CI

| Hạng mục                          | Kết quả                     |
| --------------------------------- | --------------------------- |
| Integration Pull Request          | #63 – Merged                |
| Main commit                       | d2f11b3                     |
| CI trên main                      | PASS                        |
| CI trên integration PR            | PASS                        |
| Docker Compose Smoke Test trên PR | PASS                        |
| Kiểm thử Docker local sau merge   | Chưa cập nhật               |
| Review tích hợp                   | Cần đối chiếu với GitHub PR |

**Evidence:**

- Integration PR: https://github.com/trnt-pyu/Cinema-Booking-System/pull/63
- Main CI: https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/44576477680
- PR CI: https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/44576123714
- Docker Smoke: https://github.com/trnt-pyu/Cinema-Booking-System/actions/runs/44576124256

## 3. Kết quả kiểm thử local

## 3. Kết quả kiểm thử local

| Test case                   | Expected result            | Actual result                                                                     | Status |
| --------------------------- | -------------------------- | --------------------------------------------------------------------------------- | ------ |
| S03-01 – Docker Compose     | 3 services khởi động       | Frontend, Backend và PostgreSQL khởi động thành công                              | PASS   |
| S03-02 – Backend Health     | HTTP 200                   | Health API phản hồi HTTP 200                                                      | PASS   |
| S03-03 – Database Readiness | HTTP 200, connected        | Readiness API phản hồi HTTP 200, database connected                               | PASS   |
| S03-04 – Knex Migrations    | 5 migrations áp dụng       | Cả 5 migrations được thực thi thành công                                          | PASS   |
| S03-05 – Backend lint       | Exit code 0                | Backend lint hoàn thành, exit code 0                                              | PASS   |
| S03-06 – Backend tests      | Tests passed               | Backend test suite chạy thành công                                                | PASS   |
| S03-07 – Frontend lint      | Exit code 0                | Frontend lint hoàn thành, exit code 0                                             | PASS   |
| S03-08 – Frontend tests     | Tests passed               | Frontend test suite chạy thành công                                               | PASS   |
| S03-09 – Frontend build     | Build thành công           | Vite production build hoàn thành không có lỗi                                     | PASS   |
| S03-10 – Auth API           | Routes và validation đúng  | Auth endpoints và input validation hoạt động đúng theo các trường hợp đã kiểm thử | PASS   |
| S03-11 – Movie CRUD         | Tạo/đọc dữ liệu PostgreSQL | Movie API thực hiện CRUD và truy vấn dữ liệu PostgreSQL thành công                | PASS   |
| S03-12 – Showtime           | Tạo và kiểm tra trùng lịch | Tạo suất chiếu thành công, phát hiện lịch trùng theo quy tắc kiểm tra             | PASS   |
| S03-13 – Reports API        | Response từ database       | Reports API phản hồi dữ liệu từ PostgreSQL                                        | PASS   |
| S03-14 – Shared UI          | UI Showcase hoạt động      | UI Showcase hiển thị và các component hoạt động                                   | PASS   |
| S03-15 – Frontend/API       | Không báo thành công giả   | Frontend xử lý phản hồi API và không thông báo thành công khi request thất bại    | PASS   |

**Tổng kết:** 15/15 test cases được báo cáo PASS trong đợt kiểm thử local.

**Phạm vi:** Kết quả này áp dụng cho các test case nêu trên, không đồng nghĩa toàn bộ Auth/RBAC, Cinema/Room và Booking/Payment đã được nghiệm thu hoàn chỉnh.

## 4. Các vấn đề còn phụ thuộc

| Module          | Vấn đề                                                                                           | Trạng thái |
| --------------- | ------------------------------------------------------------------------------------------------ | ---------- |
| Authentication  | Cần nghiệm thu toàn bộ Register, Verify Email, Login, Refresh và Logout với Notification Service | Pending    |
| Cinema          | Chưa nghiệm thu đầy đủ quản lý Cinema, Room và Seats bằng API thật                               | Pending    |
| RBAC            | Chưa nghiệm thu quyền Admin/Manager và cinema scope toàn hệ thống                                | Pending    |
| Booking/Payment | Chờ Role C triển khai và tích hợp                                                                | Pending    |
| Ticket/Check-in | Chờ các Issues Role D                                                                            | Pending    |
| Reports         | Chưa thể xác nhận doanh thu thực tế nếu chưa có dữ liệu Booking/Payment                          | Pending    |

## 5. Đánh giá

Các phần Auth, Design System và Role B đã được tích hợp vào `main` thông qua PR #63. CI và Docker Compose Smoke Test của PR đã thành công.

Phạm vi kiểm thử local và chức năng nghiệp vụ phải được xác nhận bằng các log, kết quả test tương ứng.

Hệ thống chưa được xác nhận hoàn thành toàn bộ Core Modules do còn những phụ thuộc về Cinema, RBAC và luồng nghiệp vụ liên quan.

**S-03 status:** In Progress – pending full functional integration acceptance.

## 6. Evidence

- `logs/` – Docker, Health, Readiness, migrations, lint, tests, build.
- GitHub Pull Request #63.
- GitHub Actions CI và Docker Compose Smoke Test.
