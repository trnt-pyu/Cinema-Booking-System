# A-07 — Triển khai authorization version

Migration `20261129000200_a07_authorization_version.cjs` thêm `users.authorization_version` với giá trị mặc định 0, không thay đổi role, phân công hoặc session hiện có. Access token mới mang `authVersion`; token phát hành trước migration không có claim được xem là version 0. Khi đổi role, transaction tăng version và thu hồi refresh session. Khi chỉ đổi phân công, version không đổi.

Triển khai: sao lưu theo quy trình môi trường, chạy migration trước khi chạy code mới, sau đó cập nhật toàn bộ instance Core trước khi dựa vào cơ chế vô hiệu hóa token. Instance code cũ không kiểm tra version và trong giai đoạn chạy song song có thể chấp nhận token cũ; tránh thay đổi role hoặc chặn protected traffic cho đến khi mọi instance đã cập nhật. Legacy token version 0 vẫn hoạt động đến hết hạn nếu tài khoản chưa đổi role.

Rollback: code cũ không hiểu version và có thể chấp nhận token role cũ sau khi role khôi phục. Trước khi rollback code, ngăn truy cập protected và xoay `AUTH_JWT_SECRET` để vô hiệu hóa toàn bộ access token; đánh giá và thu hồi refresh sessions nếu cần buộc đăng nhập lại. Sau khi không còn instance code mới phụ thuộc cột, có thể rollback migration để xóa cột; việc xóa mất version và không được làm khi code mới đang chạy.

Đây là hợp đồng cho Core. `verifyAccessToken` chỉ xác minh chữ ký/claims; Booking và Payment phải dùng `authenticate` hoặc `optionalAuthenticate` và kiểm tra role/ownership để xác thực live. S-01 (PR #101) đã được tích hợp. Các branch Booking và Payment của Role C vẫn cần được kiểm chứng riêng.
