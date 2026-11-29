# A-09 – Bằng chứng hoàn thiện Auth & Cinema (Issue #14)

## Ảnh responsive (360 / 768 / 1280 px)

Chụp bằng Chrome headless trên môi trường local, PostgreSQL tạm với dữ liệu seed và tài khoản kiểm thử. Không trang nào trong bộ ảnh bị cuộn ngang. Đây không phải bằng chứng trên staging.

| Màn hình | 360 | 768 | 1280 |
| --- | --- | --- | --- |
| Đăng nhập | [ảnh](login-360.png) | [ảnh](login-768.png) | [ảnh](login-1280.png) |
| Đăng ký | [ảnh](register-360.png) | [ảnh](register-768.png) | [ảnh](register-1280.png) |
| Hồ sơ | [ảnh](profile-360.png) | [ảnh](profile-768.png) | [ảnh](profile-1280.png) |
| Quản lý cụm rạp | [ảnh](admin-cinemas-360.png) | [ảnh](admin-cinemas-768.png) | [ảnh](admin-cinemas-1280.png) |
| Phòng chiếu và sơ đồ ghế (chưa chọn rạp) | [ảnh](admin-rooms-360.png) | [ảnh](admin-rooms-768.png) | [ảnh](admin-rooms-1280.png) |
| Tài khoản và phân quyền | [ảnh](admin-users-360.png) | [ảnh](admin-users-768.png) | [ảnh](admin-users-1280.png) |
| Báo cáo của Manager | [ảnh](manager-reports-360.png) | [ảnh](manager-reports-768.png) | [ảnh](manager-reports-1280.png) |

## Kiểm tra

Số liệu lint, test, build và độ phủ: [testing.md](../../testing.md) mục 8.

## PR của Role A

| PR | Nội dung | Trạng thái khi lập tài liệu |
| --- | --- | --- |
| #59 | A-01 schema và API contract Auth/Cinema | Merged |
| #60 | A-02 Shared Design System | Merged |
| #63 | Tích hợp Role A Auth, Design System và Role B | Merged |
| #70 | A-03 gửi email xác thực | Merged |
| #72 | A-05 API Cinema/Room/Seat | Merged |
| #74 | A-04 JWT và phát hiện tái sử dụng refresh token | Merged |
| #79 | Test SMTP và trợ năng Dialog (#75, #76) | Merged |
| #80 | A-06 UI Auth và quản trị rạp | Merged |
| #87 | Dọn phiên hết hạn (#86) | Merged |
| #89 | Refresh session bằng cookie HttpOnly (#73) | Merged |
| #91 | A-07 quản lý người dùng và RBAC theo rạp | Open, chờ review |

## Chưa hoàn thành

- Demo trên staging: PR `#97` đang chặn luồng Auth, mới kiểm tra local.
- Google Docs tab 03, 04, 05, 08, 11, 12 và phần vấn đáp: do người thực hiện.
