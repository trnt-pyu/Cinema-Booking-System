# Backend: Core, Payment, Notification

Các entry Express ở [Core](src/app.js), [Payment](src/payment-app.js), [Notification](src/notification-app.js); hướng dẫn chạy, seed và tài khoản demo xem [README gốc](../README.md) dòng 7–81, 163–195. Compose dùng Core 3000, Payment 3001 và Notification nội bộ 3002; xem README gốc dòng 25–33. Không cung cấp credential trong repo.

[package.json](package.json) dòng 9–32 khai báo `npm run dev`, `npm start`, `npm run dev:payment`, `npm run start:payment`, `npm test`, `npm run lint`, `npm run test:integration`, `npm run db:migrate`, `npm run db:seed`, `npm run openapi:inventory`. Lệnh integration cần môi trường dữ liệu phù hợp; chưa chạy trong lần sửa tài liệu này. Xem [testing](../docs/testing.md) và [deployment](../docs/deployment.md).

[Ví dụ cấu hình](.env.example) dòng 1–43 liệt kê tên biến `PORT`, `DATABASE_URL`, `FRONTEND_ORIGIN`, biến Auth, Payment, D11/D12 và SMTP; thiết lập giá trị riêng theo hướng dẫn, không công bố secret. Core có `/api/v1/health` và `/api/v1/ready` ([app.js](src/app.js) dòng 94–104); README gốc nêu Payment readiness và cách kiểm Notification nội bộ. Runtime, rollback và môi trường release chưa được kiểm lần này.
