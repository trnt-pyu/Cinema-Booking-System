# Contributing – Team Development Workflow

## 1. Quy tắc chung

Nhóm phát triển trên một repository GitHub, sử dụng `main` làm nhánh tích hợp ổn định.

Mỗi công việc được quản lý bằng GitHub Issue. Các thành viên phát triển trên branch riêng, tạo Pull Request và thực hiện review trước khi merge.

Mỗi người chịu trách nhiệm với code, tài liệu, kiểm thử và những thay đổi thuộc module mình phụ trách.

## 2. Branch naming

Cấu trúc:

`type/ROLE-ISSUE-description`

Ví dụ:

- `feat/A-03-auth`
- `feat/B-05-showtime`
- `feat/C-04-seat-hold`
- `feat/D-05-ticket`
- `chore/D-01-workflow`
- `docs/D-01-git-history`

Sử dụng `feat` cho chức năng, `fix` cho sửa lỗi, `docs` cho tài liệu, `test` cho kiểm thử, `chore` cho cấu hình và bảo trì.

Các branch mới được tạo từ `main` đã cập nhật. Không tự ý push trực tiếp lên `main` đối với thay đổi cần review.

## 3. Commit convention

Sử dụng định dạng:

`type(scope): description`

Ví dụ:

```text
feat(auth): implement email verification
feat(booking): add seat reservation transaction
fix(ticket): reject duplicate check-in
test(booking): add payment failure tests
docs(devops): update git contribution guidelines
chore(devops): update Docker configuration
ci: improve frontend build checks
```

Commit cần rõ nội dung, không gộp những thay đổi không liên quan nếu có thể tách riêng.

Không commit `.env`, secrets, mật khẩu, API keys, `node_modules`, thư mục build hoặc dữ liệu nhạy cảm.

## 4. Quy trình thực hiện một Issue

1. Nhận Issue và đọc Acceptance Criteria.
2. Xác định các module, API hoặc dữ liệu phụ thuộc.
3. Tạo branch riêng.
4. Thực hiện code và kiểm thử trong phạm vi được phân công.
5. Cập nhật tài liệu nếu thay đổi API, DB hoặc cách sử dụng.
6. Tạo một Draft PR vào `main` khi cần lưu tiến độ. Cập nhật cùng PR khi push.
7. Khi đáp ứng tiêu chí và CI đạt, chuyển sang Ready và mời reviewer độc lập.
8. Xử lý phản hồi, kiểm tra lại CI và xác nhận review trên HEAD trước merge.
9. Merge và cập nhật Issue kèm link PR, kết quả test.

Nếu chưa đáp ứng Acceptance Criteria, giữ Issue ở trạng thái đang thực hiện và ghi rõ phần còn thiếu.

## 5. Pull Request

Mỗi PR cần:

- Liên kết Issue tương ứng.
- Mô tả mục tiêu và nội dung đã làm.
- Nêu các module và file quan trọng bị thay đổi.
- Ghi cách chạy và kiểm tra.
- Ghi kết quả lint/test/build có thật.
- Có hình ảnh hoặc log khi cần chứng minh UI, API, Docker, CI.
- Cập nhật OpenAPI, API Contract và migration nếu thay đổi cấu trúc liên quan.

Sử dụng Pull Request Template tại `.github/pull_request_template.md`.

Không đánh dấu checklist đã hoàn thành khi chưa chạy kiểm tra hoặc chưa có kết quả.

## 6. Review và merge

PR cần được ít nhất một thành viên khác review trước khi merge theo quy trình nhóm thống nhất.

Thay đổi ở module riêng: reviewer kiểm tra đúng chức năng, dữ liệu, lỗi và khả năng tích hợp.

Thay đổi API/Database dùng chung: phải có ý kiến của owner module bị ảnh hưởng.

Role D phụ trách Docker, CI/CD và môi trường. Nếu D là tác giả, A hoặc B rà soát độc lập tác động tích hợp.

Điều kiện merge:

- Đáp ứng Acceptance Criteria của Issue.
- Không còn lỗi nghiêm trọng chưa giải quyết.
- Lint, test, build cần thiết đã đạt.
- CI thành công nếu áp dụng.
- Reviewer đã chấp thuận.
- Tài liệu liên quan đã cập nhật.

Không tự merge chỉ để hoàn thành tiến độ nếu vẫn còn lỗi hoặc xung đột chưa xử lý.

### 6.1. Quy ước trạng thái GitHub Project & Review chéo

Để tránh tình trạng thẻ Issue/PR trên GitHub Project #4 bị đặt sai cột (`Todo`, `In progress`, `In review`, `Done`), cả nhóm thống nhất quy ước chuyển trạng thái sau (được tự động hóa qua `.github/workflows/project-automation.yml` và `.github/CODEOWNERS`):

| Cột Status | Điều kiện hợp lệ | Khi nào chuyển vào cột này | Không được làm |
|---|---|---|---|
| **Todo** | Chưa bắt đầu code | Issue mới tạo, chưa có branch/PR | Để PR đã mở hoặc Issue đã `CLOSED` ở cột `Todo` |
| **In progress** | Đang phát triển hoặc đang sửa theo review | Đã nhận Issue (`assigned`), đang làm trên feature branch, mở **Draft PR**, hoặc PR bị **`CHANGES_REQUESTED`** | Đẩy Issue chưa đụng tới vào `In progress` |
| **In review** | Đã xong code + test, chờ thành viên khác duyệt | Mở PR (không phải Draft), có mô tả & link `#ISSUE`, đã gán Reviewer chéo theo `.github/CODEOWNERS` | Chuyển sang `In review` khi chưa có PR hoặc mới đang code dở |
| **Done** | Hoàn tất và đã tích hợp vào `main` | PR đã **MERGED** vào `main`, CI xanh, Issue đã đạt Acceptance Criteria và **CLOSED** | Chuyển `Done` khi PR chưa merge hoặc mới gửi chờ review |

**Quy tắc liên kết Issue trong PR & Review chéo:**
- Dùng `Closes #ISSUE` khi PR hoàn tất toàn bộ Acceptance Criteria của Issue (GitHub sẽ tự đóng Issue khi merge).
- Dùng `Refs #ISSUE` khi PR chỉ là bản vá/phần phụ liên quan (workflow sẽ **không** kéo ngược các Issue đã `CLOSED` từ `Done` về lại `In review`/`In progress`).
- Mỗi PR phải được **ít nhất 1 thành viên khác Role** review theo ma trận `.github/CODEOWNERS` (A do B hoặc D review, B do A hoặc D review, D do A hoặc B review). Khi sửa shared files (`app.js`, `router.jsx`, `migrations/`, `docs/api-contract.md`, `docs/openapi.yaml`, `.github/`), phải có xác nhận của các owner liên quan trước khi merge.

## 7. Code ownership

| Vai trò hiện tại | Phụ trách | Reviewer độc lập |
| --- | --- | --- |
| A · @thandan1241 | Auth, Cinema, RBAC, Shared Design System | B hoặc D |
| B · @ntnghia1612 | Movie, Showtime, Pricing, Reports, Layout | A hoặc D |
| D · @trnt-pyu | Booking, SeatMap, Payment, Checkout, Ticket, Check-in, Email, hạ tầng | A hoặc B |

Phần việc trước đây của Hoàng Anh (Role C) được ghi nhận trong [lịch sử phân công](roles.md). Role D tiếp nhận công việc còn lại.

Mỗi dòng [CODEOWNERS](../.github/CODEOWNERS) có ít nhất hai người có quyền ghi. Đây là danh sách có thể review. Tác giả không tính là reviewer độc lập. PR S08 của D cần A và B xác nhận trên cùng SHA theo #177. Kiểm tra bằng `node --test .github/scripts/codeowners.test.mjs` và đối chiếu quyền GitHub khi thay đổi nhân sự.

[GitHub dùng CODEOWNERS của nhánh đích](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners) và không tự mời code owner khi PR còn Draft. Trước khi chuyển Ready, kiểm tra quy tắc thực tế trên main. Thay đổi ở nhánh tính năng có hiệu lực với các PR vào main sau khi được tích hợp.

Những file dùng chung như API Contract, OpenAPI, migrations, cấu hình app/router, shared styles và CI phải được trao đổi trước khi sửa.

Code ownership là trách nhiệm quản lý module, không thay thế bằng chứng đóng góp của từng người trong lịch sử Git.

## 8. Quy định về Database và API

- Không tự ý thay đổi endpoint hoặc JSON contract đang được module khác sử dụng.
- Thay đổi schema phải có migration và được review.
- Không sửa migration cũ đã được chạy trên database chung nếu thay đổi làm mất tính tương thích; tạo migration mới.
- Những endpoint bảo vệ cần xác thực và kiểm tra quyền trên server.
- API phải cập nhật OpenAPI hoặc tài liệu liên quan khi có thay đổi.
- Thống nhất base path, status code và định dạng lỗi trước khi triển khai tích hợp.

## 9. Kiểm tra trước Pull Request

Backend:

```bash
cd backend
npm ci
npm run lint
npm run test:ci
```

Frontend:

```bash
cd frontend
npm ci
npm run lint
npm run test:ci
npm run build
```

Các bài test cần PostgreSQL hoặc dịch vụ khác phải chạy với môi trường phù hợp. Không coi unit tests thành công là bằng chứng cho toàn bộ integration/E2E tests.

Kết quả Docker Compose runtime phải được kiểm tra riêng khi Issue yêu cầu.

## 10. Branch protection và bảo mật

Ưu tiên áp dụng các quy định sau nếu cấu hình repository cho phép:

- Không push trực tiếp lên `main`.
- Merge qua Pull Request.
- Có review trước khi merge.
- Yêu cầu CI checks thành công.
- Không force push hoặc xóa `main` ngoài các thao tác quản trị được cho phép.

Trạng thái đã bật hay chưa phải được kiểm tra trong Settings của repository. Không mặc định các quy tắc này đã được kích hoạt.

Sử dụng `.env.example` cho biến cấu hình mẫu và giữ secret thật ngoài repository. Nếu phát hiện secret đã bị commit, phải xử lý và thu hồi/đổi secret trước khi chỉ đơn giản xóa nội dung khỏi file.

## 11. Theo dõi đóng góp

Các thành viên cập nhật Issues, commits, PRs và test evidence để ghi nhận kết quả thực hiện.

Google Docs Tab `11 - Git History & Contributions` tổng hợp các minh chứng này cho báo cáo cuối kỳ.

Chỉ ghi đóng góp có thể xác minh. Trường hợp code được làm chung hoặc push bằng một tài khoản, cần ghi nhận đúng quá trình thực hiện và các bằng chứng bổ sung, không tự chia số commit.

## 12. Definition of Done

Một Issue chỉ hoàn thành khi:

- Acceptance Criteria đã đáp ứng.
- Code hoặc tài liệu đã hoàn thiện trong phạm vi Issue.
- Kiểm thử cần thiết đã thực hiện và kết quả đạt.
- Không còn lỗi nghiêm trọng chưa xử lý.
- Thay đổi API/DB/shared files đã được review.
- PR đã merge nếu có thay đổi repository.
- Issue có link PR, tài liệu và evidence liên quan.
- Người phụ trách có thể giải thích công việc mình thực hiện.

Các Issue chỉ làm tài liệu hoặc điều phối không bắt buộc có mã nguồn mới, nhưng phải có sản phẩm bàn giao và xác nhận tương ứng.

---

## D-04 â€“ CI policy for every Pull Request

All PRs targeting `main` must complete both **CI** and **Docker Compose Smoke Test** workflows. Reviewers check that backend lint/unit tests, frontend lint/unit tests/build, real PostgreSQL integration checks, OpenAPI YAML syntax/paths, Compose configuration and Docker smoke tests pass before merge. Keep a link to the workflow run and associated artifact in the PR.

When backend dependencies change, update and commit `backend/package-lock.json` alongside `backend/package.json` (similarly for frontend). CI uses `npm ci` and Node.js **22.22.0**. The CI PostgreSQL environment is a disposable isolated database called `cinema_test`; never run the integration test against `cinema_dev` or a production database.

If a check fails, inspect its first failed step and fix the actual cause on the branch; do not skip tests or merge red PRs. Workflow permissions default to `contents: read`. Do not place real secrets in workflow YAML or logs.

Technical details, troubleshooting and negative CI test evidence: `docs/ci-debugging.md`.
