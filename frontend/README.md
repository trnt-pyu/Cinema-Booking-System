# Frontend

React/Vite SPA; entry [main.jsx](src/main.jsx) dòng 9–26, router [router.jsx](src/app/router.jsx). [package.json](package.json) dòng 6–16 yêu cầu Node >=22.22.0 và khai báo `npm run dev`, `npm run build`, `npm run preview`, `npm run lint`, `npm test`, `npm run check:bundle`. Không chạy các lệnh này trong lần cập nhật tài liệu.

[.env.example](.env.example) dòng 1–3 có tên `VITE_API_BASE_URL` và `API_PROXY_TARGET`; không đưa secret vào frontend. [README gốc](../README.md) dòng 7–33 mô tả Compose và cổng SPA 5173. Xem [kiến trúc frontend](../docs/frontend-architecture.md) và [deployment](../docs/deployment.md); chưa xác minh runtime release.
