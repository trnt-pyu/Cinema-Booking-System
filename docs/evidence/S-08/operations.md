# CineNova · vận hành danh mục S08.2

## Bản demo sạch

Chạy `docker compose up --build -d --wait` từ gốc repo cho môi trường demo được phép. Khi tạo project QA mới song song, phải dùng tên project, cấu hình cổng và volumes riêng; không chạy lệnh này lên môi trường đang sử dụng nếu chưa xác minh cấu hình. Bootstrap chạy migration và [allowlist](../../../backend/db/catalog-seeds.cjs) với PostgreSQL 17. Seed nạp [manifest đã đối chiếu](../../../backend/db/s08-modern-catalog.json) ở chế độ course-demo. Cần checkout đủ poster trong frontend/public/posters/s08-modern. Backend kiểm tra từng tệp cục bộ khi khởi tạo danh mục trống. Ứng dụng không cần tài khoản hoặc token TMDB. Trailer cần kết nối YouTube.

Bản sạch công khai 24 phim, bốn rạp, tám phòng, 448 ghế, tám sản phẩm. Suất bắt đầu từ ngày mai theo Asia/Ho_Chi_Minh. Lịch S08.2 là mô phỏng. Ngày phát hành có thị trường tương ứng trong releaseRegion. Phim nước ngoài dùng tiếng Anh và phụ đề Việt trong cấu hình demo. Định dạng 2D là lựa chọn tiêu chuẩn. IMAX và 3D chỉ xếp vào phòng tương thích. Dữ liệu có sẵn được giữ khi khởi động lại.

## Nâng cấp B12 hoặc S08.1

1. Sao lưu và thử trên bản sao QA. Kiểm tra tên project, database, quyền và lịch sử. Chạy migration theo knexfile.cjs trước khi nhập. Đặt DATABASE_URL cho riêng tiến trình bảo trì. Các role runtime bị từ chối. Không in URL, không chuyển bí mật qua tham số. Chỉ dùng tài khoản bảo trì được ủy quyền.
2. Chạy trong backend. So sánh danh sách thêm, cập nhật, lưu trữ và xung đột ở hai lệnh sau. Nếu có xung đột, giữ nguyên dữ liệu, đối chiếu từng trường với người quản lý. Không dùng seed để lấp một lần nhập dang dở.

```sh
node scripts/s08-modern-preflight.mjs --manifest=db/s08-modern-catalog.json --course-demo --inventory
node scripts/s08-modern-upgrade.mjs --manifest=db/s08-modern-catalog.json --course-demo --dry-run
```

3. Chỉ sau khi xác nhận kế hoạch trên database được phép, chạy lệnh áp dụng. Kiểm tra lại bằng dry-run. Kỳ vọng không còn thay đổi. Giữ M01–M05 cùng UUID, kể cả tựa dịch cũ. 19 mã C26 dùng UUID riêng. Không đổi phim của suất cũ, không mở bán lại phim lưu trữ. Hai đời catalogue trộn lẫn hoặc thiếu mã phải được xử lý bằng quy trình có kiểm soát. Công cụ b12-upgrade-catalog.mjs là đường nâng cấp B12 sang S08.1 lịch sử, không dùng để nâng cấp S08.2. Không ghi ngược catalogue cũ. Chế độ production/staging cần xác nhận vận hành riêng và không thuộc nghiệm thu local này.

```sh
node scripts/s08-modern-upgrade.mjs --manifest=db/s08-modern-catalog.json --course-demo --apply --confirm
node scripts/s08-modern-upgrade.mjs --manifest=db/s08-modern-catalog.json --course-demo --dry-run
```

4. Chọn ngày tương lai theo giờ Việt Nam. Thay YYYY-MM-DD trong `node scripts/b12-refresh-schedule.mjs --from=YYYY-MM-DD --days=10 --dry-run`. Xem từng khung giờ bị bỏ qua, đặc biệt các suất cũ còn trong phòng. Chỉ đổi --dry-run thành --apply --confirm sau khi kiểm tra. Xác nhận chạy lại thêm 0 suất, giữ đệm 15 phút, số booking, payment, vé, liên kết và lịch sử. Không xóa volume hoặc dịch suất cũ. Cần phục hồi thì dùng bản sao lưu riêng đã kiểm tra.

## Tài khoản QA và giao dịch

- Cấp sáu tài khoản theo [README](../../../README.md) với biến môi trường riêng ngoài Git. B12_DEMO_TRANSACTIONS_ENABLE=1 chỉ dùng trong QA. Đặt CORE_BASE_URL, PAYMENT_BASE_URL, FRONTEND_ORIGIN, MAILPIT_BASE_URL trỏ cùng project. Mỗi B12_DEMO_TX_RUN_TAG đi kèm B12_DEMO_TX_STATE_FILE riêng ngoài Git. Chạy `node scripts/b12-seed-demo-transactions.mjs` từ backend. Dùng lại chính tag và file khi retry. Ba tag riêng có thể tạo 39 đơn nếu còn đủ ghế. Kiểm tra scopedManagersIsolated, expectedDelta, reusedOnRetry, vé, email và trạng thái cuối. Không sửa bảng dịch vụ khác.

## Ảnh và trailer

[Hồ sơ nguồn](modern-media.json) ghi ngày phát hành theo thị trường, đạo diễn, diễn viên và nguồn phân loại. Dune dùng T16 theo [Cục Điện ảnh, mục B.19](https://sodulich.ninhbinh.gov.vn/uploads/images/2024_Danh_muc_phim_T1_75E55E382271F180C65EDD9D26967400_sdk2_.pdf#page=3). C26-11 là Spider-Man: No Way Home. Uncharted chỉ từng nằm trong bản lựa chọn trước lần phát hành đầu. [Coco](https://touchcinema.com/phim/coco) và [Encanto](https://moveek.com/phim/encanto/) dùng P theo các nguồn Việt Nam.

[Media](media.json) và [trang ghi công](../../../frontend/public/media-credits.html) tách 24 poster TMDB khỏi ảnh lịch sử. Hash JPEG tính trên byte gốc. Bản minh họa môn học phi thương mại dùng logo và tuyên bố của TMDB. Quyền sở hữu thuộc bên giữ bản quyền từng tác phẩm. Không có xác nhận cấp phép riêng từ hãng phim. Đánh giá lại phạm vi sử dụng trước khi phân phối khác mục đích.

Chín ảnh [Pexels](https://www.pexels.com/license/) gồm ảnh chính và ảnh thành phần cho tám sản phẩm. Checkout hiển thị ô 66 hoặc 80 px, ghi Hình minh họa. Mô tả quy định số lượng, hương vị và thành phần phụ. Chỉ bổ sung ảnh thành phần nếu cả mã lẫn URL vẫn khớp bản mẫu.

Trailer mở sau thao tác người dùng, dùng youtube-nocookie và có liên kết mở bản gốc. playbackOrigin ghi origin của iframe. embeddingPageOrigin ghi trang nhúng lúc xác minh ban đầu. [Nghiệm thu](acceptance.md) ghi thêm kết quả trong ứng dụng. Không tải lại video vào kho.

## TMDB tùy chọn

Không cần khóa để chạy bản hiện tại. Đăng nhập [TMDB](https://www.themoviedb.org/settings/api) bằng trình duyệt máy tính, mở phần API, đăng ký Developer, mô tả đúng mục đích học tập phi thương mại và đọc điều khoản. Sao chép API Read Access Token vào secret manager hoặc biến môi trường riêng TMDB_READ_ACCESS_TOKEN của tiến trình backend phục vụ nhập dữ liệu. Nếu dùng backend/.env, xác nhận git check-ignore backend/.env trước khi lưu. Không đặt trong VITE_*, mã nguồn, file public, URL, ảnh chụp, log hoặc chat. Thu hồi và tạo lại nếu lộ.

Công cụ s08-prepare-media.mjs đọc biến này từ môi trường tiến trình và chỉ gửi Authorization Bearer tới API TMDB. Từ backend chạy `npm run db:seed:prepare-media -- --output=../.cache/s08/media-import-v1` với một thư mục mới. Giữ manifest.draft.json ngoài Git, đối chiếu nguồn, phân loại, poster và trailer trước khi dùng. Ứng dụng đang chạy không đọc token. Kiểm tra từng quyền ảnh và yêu cầu logo, attribution tại [FAQ](https://developer.themoviedb.org/docs/faq) và [hướng dẫn bắt đầu](https://developer.themoviedb.org/docs/getting-started). Đặt logo được duyệt và thông báo theo TMDB trên trang ghi công khi sử dụng. Khóa không tự cấp quyền phân phối lại mọi tài sản của hãng phim.


### Review follow-up: deleted catalogue titles
Migration `20261215000100_s08_catalog_installation.cjs` adds a migrator-only installation marker. Fresh seed and successful controlled upgrade record it transactionally; restart and schedule refresh use only surviving installed titles and never recreate deleted films. Existing full S08.2 catalogues and prior fresh-seed databases retaining all originally scheduled now-showing identities in B12 rooms are backfilled. An unmarked partial import remains blocked, as does a mixed catalogue with active retired titles. A previously incomplete catalogue without sufficient installation evidence requires explicit operator reconciliation; do not manually insert the marker to bypass validation. Inventory and controlled upgrade flag missing installed IDs as `deleted_after_installation`, rather than restoring them. Core, Payment and Notification runtime roles receive no privileges on the marker table.
