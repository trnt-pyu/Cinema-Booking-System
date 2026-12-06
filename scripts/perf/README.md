# Đo CSR và SSR

Khởi động frontend và API, rồi chạy từ thư mục gốc với UUID của một phim công khai:

```sh
node scripts/perf/csr-ssr.mjs --origin http://localhost:5173 --movie <uuid> --runs 10 --out perf.json
```

Thay `<uuid>` bằng UUID thật. Mặc định dùng 10 lượt mỗi trang, mỗi lượt mở một ngữ cảnh Chrome mới. Node tìm gói `playwright-core` theo cơ chế thông thường. Dùng `PLAYWRIGHT_CORE_PATH` để chỉ định tệp entry của gói, và `CHROME_PATH` để dùng Chrome riêng thay cho Chromium do Playwright quản lý. Có thể thêm `--cpu-throttle <n>` (hệ số từ 1) hoặc `--network fast3g` (150 ms, tải xuống 1,6 Mb/s, tải lên 750 kb/s). Mặc định không giới hạn CPU hay mạng.

Bảng hiển thị trung vị, nhỏ nhất và lớn nhất. Các mốc tính bằng mili giây kể từ khi bắt đầu điều hướng. Script chờ tối đa 30 giây để thấy tên phim trong tiêu đề trang rồi lấy số liệu sau 2 giây. Số yêu cầu tính theo phản hồi nhận được, số byte tính phần thân phản hồi. Script kiểm tra HTML gốc một lần cho mỗi trang. Dùng `--out` để lưu JSON, trong đó `null` biểu thị số liệu không thu được.

Chạy `node scripts/perf/csr-ssr.mjs --self-test` để kiểm tra hàm tổng hợp.
