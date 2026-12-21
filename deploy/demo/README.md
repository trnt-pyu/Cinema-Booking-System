# Hướng dẫn quay demo — Cloud Preview + Docker local

**Bản nền:** main `2537273e76dcba0809464de2c7abfa86c0a007f9` (7 workflow push thành công). Chỉ chọn SHA release cuối cùng sau khi PR này merge, CI của SHA đó và recording smoke thành công. Không gán tag trước khi kiểm chứng.

**Quyết định 21/12/2026:** ngân sách 0 USD. Nâng cấp Render Free Preview đọc hiện có và triển khai Vercel Hobby SPA từ cùng SHA main đã nghiệm thu; không tạo thêm service/DB, không mở DB ra ngoài. Cho phép migration và nâng cấp catalog mẫu có kiểm soát; dừng nếu có xung đột. Quay 5 luồng tích hợp trên máy local qua Docker và kiểm tra email bằng Mailpit. Chưa nghiệm thu email trên cloud; chưa nghiệm thu triển khai cloud đầy đủ 3 service.

## Start / stop (Windows PowerShell or terminal)

Prerequisites: Git, Node >=22.22.0, Docker Desktop with Linux containers, Compose >=2.24.4. Use the dedicated project `cinema-d10-recording`; it never deletes volumes. The recording uses fixed loopback ports 56173, 56000, 56001, 56825, so stop conflicting applications before starting.

```powershell
node deploy/demo/recording.mjs start
```

Open http://localhost:56173 (SPA) and http://localhost:56825 (Mailpit sandbox). The wrapper builds the **existing D13** three-service/two-PG stack, with distinct non-owner runtime roles and isolated secrets. It provisions six B12 accounts using the reviewed local-only CLI and verifies their hashes. No real email or payment; the simulator and Mailpit are local only. It refuses remote Docker contexts and does not reuse the normal `cinema-demo` project. The secret file is outside the repo; restrict access and do not record it. POSIX uses mode 0700/0600; Windows NTFS uses ACLs instead (inherited from the user profile). Before showing credentials, check folder/file Properties → Security or `icacls "$HOME/.cinema-d10-recording"` and ensure only your account and necessary system administrators can access them; do not store in shared/synced folders:

```powershell
Get-Content "$HOME/.cinema-d10-recording/accounts.json"
```

Use the corresponding email/password below. No passwords committed.

| Login | Password key | Scope |
|---|---|---|
| admin@cinenova-demo.example.invalid | B12_DEMO_ADMIN_PASSWORD | Admin |
| manager.sg@cinenova-demo.example.invalid | B12_DEMO_MANAGER_SG_PASSWORD | SG + TD |
| manager.hn@cinenova-demo.example.invalid | B12_DEMO_MANAGER_HN_PASSWORD | HN |
| staff.sg@cinenova-demo.example.invalid | B12_DEMO_STAFF_SG_PASSWORD | SG |
| staff.hn@cinenova-demo.example.invalid | B12_DEMO_STAFF_HN_PASSWORD | HN |
| customer@cinenova-demo.example.invalid | B12_DEMO_CUSTOMER_PASSWORD | Customer |

```powershell
node deploy/demo/recording.mjs status
node deploy/demo/recording.mjs stop
```

Stop preserves data and credentials. Never run `down -v` on another project. If volumes already exist but the credential file is missing, restore the original local file; the wrapper will not silently rotate passwords. If the start fails, inspect Docker Desktop and the first failed service; no automatic cleanup or destructive resets. For a stale schedule, use the reviewed B12/S08 schedule-refresh runbook; do not fabricate a successful booking or change existing showtimes.

## Record 5 integrated flows

Use fake addresses only (e.g. a unique demo address with example.invalid). Do not show the password file, tokens, OTP or QR identifiers from actual users. Use separate browser profiles for customer and staff/admin; use separate tickets for check-in vs cancellation.

1. **E2E-01 Admin system setup:** log in as admin; create a uniquely named cinema, room, standard/VIP/couple seats, movie, prices, combo and on-sale showtime. Read back the catalog; demonstrate validation. B12 catalog alone is not proof of this flow.
2. **E2E-02 Customer registration:** register a new synthetic customer, read the recipient-specific OTP from local Mailpit, verify, log in, update profile and reload; show logout and protected-route denial. Password reset is an additional regression.
3. **E2E-03 Customer booking:** select movie/cinema/date/showtime, seats and combos; verify countdown, total, simulator success, confirmed ticket/QR in Mailpit and history after reload. Use a separate booking for payment failure.
4. **E2E-04 Guest booking:** use a clean browser context, complete guest checkout and simulator payment; verify reference/QR, D06 lookup with recipient-specific OTP, invalid lookup rejection and no Customer session or automatic history attachment.
5. **E2E-05 Showtime operation:** manager creates/opens a showtime in their assigned cinema; customer buys a ticket; staff views attendees and checks in, duplicate/wrong-scope denial; manager progresses showtime to started/completed when policy allows, checks revenue/ticket/occupancy from real persisted data. Use the existing D10 isolated QA fixtures if time-sensitive transitions cannot be shown live; do not change the system clock or fake a successful transition.

Additional D10 regression: Customer/Guest cancellation on a separate unused ticket at least 120 minutes ahead; refund, ticket cancellation, seat release and local notification, with checked-in/foreign-owner rejection. Keep separate from check-in ticket.

These are a recording checklist, not claimed PASS results. Run existing integrated D10 Playwright suite independently (it uses disposable QA project and must not target recording or Render data), and retain real evidence with SHA/run ID.

## Cloud Preview (existing D08)

- https://cinema-booking-staging.onrender.com/
- https://cinema-booking-staging.onrender.com/api/v1/health
- https://cinema-booking-staging.onrender.com/api/v1/ready
- https://cinema-booking-staging.onrender.com/docs/

Existing Render service: Free, Singapore; original branch `feat/D-08-cloud-staging`; deployed commit `10125493843b9e4099ec461ea07e7113b81f183c` at audit; Dockerfile `deploy/staging/Dockerfile`; auto deploy disabled. Existing Free PostgreSQL remains private with no external allowlist entries. Expiration shown as 28/12/2026 18:48 ICT at audit; verify again before submission. Không đổi plan, bí mật, DB allowlist, SMTP hoặc mở Auth/ghi. Chỉ đổi branch thành `main` và các flag maintenance sau CI/review. Revision trên là dữ liệu audit, không phải SHA release cuối. HTTPS Preview and observed runtime health do not certify cloud write flows or independent cloud services.

For video: open Preview first, visibly label it read-only; then switch to localhost for live integrated behavior. Không dùng URL localhost làm URL cloud nộp bài. The course requirement for integrated cloud deployment is not satisfied by a split Preview/local recording; this limitation must be stated explicitly. D10 G7/G8 full cloud multi-service/write acceptance stays deferred; Role B should distinguish source/CI, local observed results and cloud Preview in the final report/diagram, and record the deadline/budget decision. No issue closure by this PR.

## Triển khai cloud cùng SHA (0 USD)

Chỉ thực hiện sau khi merge PR, toàn bộ CI của SHA main xanh (bao gồm D08 rehearsal với catalog cũ), và DB Free còn hoạt động. Không tạo thêm database hoặc service. Không bật tính năng/promotion trả phí. Tất cả thao tác Render trên service hiện có, Vercel trên tài khoản cá nhân Hobby. Không ghi credentials vào Git, frontend hoặc video.

1. Chốt SHA main: `git rev-parse origin/main`. Render Dashboard → service `cinema-booking-staging` → Settings: branch `main`, auto-deploy Off, Dockerfile `deploy/staging/Dockerfile`, health check `/api/v1/ready`, instance Free. Không đổi DB networking.
2. Trước deploy, kiểm tra DB name `cinema_staging`, DB còn hạn, và lưu backup nếu cơ chế miễn phí an toàn sẵn có. Không mở IP allowlist để backup. Migrations có thể thay đổi schema; rollback deployment không tự rollback DB. Nếu không có backup, xác nhận rủi ro trước khi chạy.
3. Trong Environment (giữ nguyên mọi secret/URL hiện có): `STAGING_MODE=preview`, `STAGING_MIGRATION_MODE=auto`, `STAGING_SEED_DEMO=true`, `STAGING_CATALOG_UPGRADE=apply`, `B12_ALLOW_CONTROLLED_UPGRADE=1`. Lưu không deploy nếu có lựa chọn. Manual Deploy → Deploy a specific commit → SHA đã chốt. Không reset DB. Startup xác minh database và manifest, chỉ thay seed đã biết; catalog upgrade và seed cùng transaction. Nếu log `D08_CATALOG_CONFLICT` hoặc readiness fail, dừng; không bỏ guard hoặc retry mù.
4. Khi Render healthy, kiểm tra API movies/cinemas/showtimes/seats và poster; kiểm tra 403 khi gọi private/write API, 404 internal. So sánh danh mục và UI với Docker cùng SHA. S08 chủ động giữ tiêu đề legacy cho M02, M03, M05 để bảo toàn dữ liệu; tên hiển thị có thể khác bản Docker fresh (không sửa title/UUID để ép parity). Chuyển flag về `STAGING_MIGRATION_MODE=verify`, `STAGING_SEED_DEMO=false`, `STAGING_CATALOG_UPGRADE=off`, `B12_ALLOW_CONTROLLED_UPGRADE=0`; deploy lại **cùng SHA** nếu cần để áp dụng và kiểm tra readiness lại. Không tự động seed lại.
5. Vercel Dashboard → Add New → Project → import repository `trnt-pyu/Cinema-Booking-System` (Hobby cá nhân). Root Directory `frontend`, bật Include source files outside of the Root Directory (cần `shared/`), framework Vite, Node 22.x hoặc 24.x đáp ứng engines. Build, install, output theo `frontend/vercel.json`. Không thêm environment secrets; `/api/v1/*` dùng rewrite HTTPS tới Render. Chọn Production Branch main, giữ Ignored Build Step `exit 0` cho tới khi Render healthy và CI main xanh; sau đó cho phép build đúng SHA, không bật lại autodeploy tùy tiện. Chỉ deploy đúng SHA release; không bật add-on, custom domain trả phí, hoặc Vercel Pro. Nếu main đã đổi, dừng thay vì deploy lệch SHA.
6. Kiểm tra URL Vercel thật: trang chủ, danh sách phim (poster), chi tiết phim, cụm rạp, suất chiếu, ghế, refresh deep link, SSR share, API health/ready, API private/write bị chặn, API unknown không trả SPA, HTTPS và CSP ngang bằng Render (giữ YouTube embeds). `/internal/:path*` giữ rewrite có chủ đích để trả 404 JSON fail-closed từ Render, không trả HTML SPA; probe một lần bằng `curl -i https://<vercel-host>/internal/v1/payments/refund`, yêu cầu HTTP 404, JSON `error.code=NOT_FOUND` (không gửi token); probe có thể đánh thức Render Free, tránh gọi lặp. Danh sách rewrite SPA cố ý giới hạn theo route/path family; khi thêm route mới, test `router.integration.test.jsx` kiểm tra route đó có rewrite tương ứng, không được thêm catch-all che API hoặc asset. `/share/movies/:id` vẫn tạo canonical/OG theo `FRONTEND_ORIGIN` (Render) cho tới khi có quyết định thay canonical origin; không mô tả là canonical Vercel. Kiểm tra local cùng SHA không có banner Preview và chạy được 5 luồng. Lưu URL, SHA, CI run IDs và kết quả; chỉ sau đó cập nhật link Vercel và tag release. Render vẫn có URL dự phòng (cùng build mode cloud-preview).
7. Giữ nguyên gói Free/Hobby; theo dõi quota và hạn DB đến ngày nộp. Cloud chỉ đọc, không nghiệm thu production isolation, SMTP hay thanh toán thực; ghi rõ trong báo cáo. 

## Cấu hình YAML

Không cần xóa/đổi tên file chỉ vì nhiều cấu hình. Các file sau phục vụ môi trường khác nhau, không chạy đồng thời một cách tùy tiện.

| File | Mục đích |
| --- | --- |
| `../../docker-compose.yml` + `../../docker-compose.override.yml` | Stack local mặc định (D13); override tự nạp khi chạy Compose không dùng `-f`. |
| `compose.recording.yml` | Overlay cuối cho project quay demo riêng. |
| `../../docker-compose.staging.yml` | Rehearsal image D08 Preview; không phải stack cloud tích hợp. |
| `../../docker-compose.d06.mailpit.yml` | Overlay Mailpit cho D06 QA. |
| `../../docker-compose.notification.yml` | Overlay Notification QA. |
| `../../docker-compose.restricted.yml` | Overlay quyền DB restricted cho D12 QA. |
| `../../docker-compose.e2e.yml`, `../../docker-compose.e2e-integrated.yml` | Môi trường E2E test riêng. |
| `../../.github/workflows/` | GitHub Actions (CI, Compose, staging, E2E, security, OpenAPI, recording smoke và automation). |
| `../../redocly.yaml`, `../../docs/openapi.yaml` | Lint và hợp đồng OpenAPI, không phải deploy config. |

Các file đã được giữ nguyên để tránh làm hỏng CI/QA hiện có. `frontend/vercel.json` chỉ triển khai static SPA trên Hobby; không thêm Blueprint, database hay compute trả phí.

## Release checklist

1. Merge PR demo sau khi review và CI xanh; không merge PR QA độc lập để thay thế bản release.
2. Kiểm tra SHA mới nhất của main và toàn bộ workflow push dành cho SHA đó, bao gồm recording smoke (nếu trigger chạy). Nếu recording smoke chưa chạy, chạy workflow từ GitHub Actions trên main.
3. Trên máy quay, checkout đúng SHA đã chọn, chạy `node deploy/demo/recording.mjs start` rồi `status`. Nếu đã có project, dừng bằng `stop` trước khi đổi SHA; không xóa dữ liệu khi chưa xác nhận.
4. Quay đủ năm luồng, kiểm tra Mailpit theo địa chỉ nhận. Dùng dữ liệu và tài khoản giả, giữ mật khẩu ngoài video/Git.
5. Lưu SHA, URL CI, thời điểm smoke và kết quả thực tế. Đánh dấu rõ phần Preview và Docker trong báo cáo; chỉ tạo release tag sau kiểm chứng. Không đóng hoặc tuyên bố PASS toàn bộ cloud G7/G8 nếu chưa deploy/kiểm thử thật.
6. Kiểm tra lại Preview trước nộp; thời hạn DB miễn phí có thể khiến link không hoạt động sau khi hết hạn. Không tự động gia hạn hoặc chuyển sang gói trả phí.

### Nếu sau này có ngân sách triển khai cloud

Kiến trúc mong muốn: Vercel SPA HTTPS → gateway public Core HTTPS → Payment/Notification private trên Render; hai PostgreSQL riêng theo phạm vi nghiệp vụ/notification. Đây là mục tiêu, không phải hạ tầng đã tạo. Không chuyển D13 local bootstrap hoặc B12 local account CLI sang production bằng cách bỏ guard. Cần công cụ migration/seed có kiểm soát cho managed DB, runtime role tách quyền, proxy trust đã kiểm chứng, same-origin cookie/CSRF và public routes allowlist, xác thực nội bộ, SMTP TLS, Swagger public có phạm vi hợp lệ. Sau đó mới tạo và duyệt kế hoạch hạ tầng, cấp secrets ngoài Git, triển khai từ SHA đã merge, chạy toàn bộ smoke/5 luồng cloud và kiểm chứng rollback. Không dùng `trust proxy=true`, không dùng admin DB login cho runtime, không mở Payment/Notification public để né chi phí, không bật local SMTP giả trên cloud.
