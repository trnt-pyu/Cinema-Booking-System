# Đo CSR và SSR

Khởi động frontend và API, rồi chạy từ thư mục gốc với UUID của một phim công khai:

```sh
node scripts/perf/csr-ssr.mjs --origin http://localhost:5173 --movie <uuid> --runs 10 --out perf.json
```

Thay `<uuid>` bằng UUID thật. Mặc định dùng 10 lượt mỗi trang, mỗi lượt mở một ngữ cảnh Chrome mới. Node tìm gói `playwright-core` theo cơ chế thông thường. Dùng `PLAYWRIGHT_CORE_PATH` để chỉ định tệp entry của gói, và `CHROME_PATH` để dùng Chrome riêng thay cho Chromium do Playwright quản lý. Có thể thêm `--cpu-throttle <n>` (hệ số từ 1) hoặc `--network fast3g` (150 ms, tải xuống 1,6 Mb/s, tải lên 750 kb/s). Mặc định không giới hạn CPU hay mạng.

Bảng hiển thị trung vị, nhỏ nhất và lớn nhất. Các mốc tính bằng mili giây kể từ khi bắt đầu điều hướng. Script chờ tối đa 30 giây để thấy đúng tên phim hiển thị trong thẻ `h1`, rồi lấy số liệu sau 2 giây. Nếu hết thời gian chờ mà tên phim chưa hiển thị, hoặc thiếu TTFB/title visibility hợp lệ, toàn bộ benchmark thất bại với mã thoát 2; không xuất báo cáo JSON một phần. Số yêu cầu tính theo phản hồi nhận được, số byte tính phần thân phản hồi. Script kiểm tra HTML gốc một lần cho mỗi trang. Dùng `--out` với đường dẫn tệp mới để lưu JSON; nếu tệp đã tồn tại, script thất bại thay vì ghi đè evidence cũ. `null` chỉ biểu thị số liệu tùy chọn không thu được; TTFB và thời gian hiển thị tên phim bắt buộc là số hữu hạn lớn hơn 0.

Chạy `node scripts/perf/csr-ssr.mjs --self-test` để kiểm tra hàm tổng hợp. Sau khi cài Chromium theo `docs/d08-ssr-acceptance.md`, chạy `node --test scripts/perf/csr-ssr.test.mjs` để kiểm tra hồi quy trường hợp tên phim hiển thị và bị ẩn.
