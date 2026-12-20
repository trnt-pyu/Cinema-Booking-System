# Tổng hợp đóng góp Role A

## Snapshot PR Role A — 20/12/2026

Tại main `75518ad9cff2cd70026484aed9f77a7e290e3416` ngày 20/12/2026 (đã chứa [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182)), danh sách lịch sử Role A gồm **29 mục PR** trong phạm vi thống kê: 28 trước #182 (13 + 15), cộng #182. Đây là số PR, khác số commit bên dưới; không quy mọi thay đổi trong PR phối hợp cho Role A.

- 13 PR: #59, #60, #70, #72, #74, #79, #80, #87, #89, #91, #107, #108, #116. [Danh sách A-09](../../A-09/README.md) ghi các PR đầu và trạng thái lịch sử; `git log 75518ad` ghi merge #108 `1df6586` và #116 `3701725`.
- 15 PR: #112, #113, #124, #125, #128, #132, #133, #136, #137, #138, #147, #162, #163, #167, #170. Git ghi subject gắn số tương ứng, trong đó #170 là merge `239ce8d`; subject một mình chưa chứng minh loại PR hay tác giả mọi thay đổi.
- #182: `75518ad`, subject S-03 / #45; [evidence S-03 Role A](../../S-03/role-a/README.md). PR có phần phối hợp của D, không gán toàn bộ cho A.

Những PR [#179](https://github.com/trnt-pyu/Cinema-Booking-System/pull/179), [#181](https://github.com/trnt-pyu/Cinema-Booking-System/pull/181), [#183](https://github.com/trnt-pyu/Cinema-Booking-System/pull/183), [#184](https://github.com/trnt-pyu/Cinema-Booking-System/pull/184) không tính vào snapshot đã merge này; trạng thái hiện tại từng PR ngoài #179/#181 chưa xác minh độc lập. Snapshot không đếm PR phối hợp #63 được liệt kê riêng trong A-09.

Nguồn: `git log HEAD --format='%h%x09%an%x09%ae%x09%s'` tại `3ba43d4cfc82eae09ca13369a1bc056a3444aef7`. Mọi commit trong bảng reachable từ HEAD. Lọc author `Than` hoặc `thandan1241` cùng email tác giả xuất hiện trong Git; hai tên dùng cùng email. Nhóm theo khóa A-xx (hoặc A01) xuất hiện trực tiếp trong subject, kể cả tên nhánh trong subject merge. Các commit không ghi khóa không được tự gán; danh sách này không chứng minh danh tính GitHub ngoài metadata Git hay bao quát mọi đóng góp không gắn khóa. Hash là dạng rút gọn của Git.

| Issue | Commit | Subject |
|---|---|---|
| A-01 | `0fa78ca` | feat(auth): define A01 auth and cinema contract |
| A-03 | `a376c1a` | fix(role-a): address A-03 review and merge main |
| A-03 | `3bc6d19` | feat(role-a): complete A-03 auth email verification delivery |
| A-04 | `ff034aa` | feat(role-a): A-04 harden JWT (jose iss/aud/exp) and refresh reuse detection |
| A-05 | `56612b4` | fix(role-a): address A-05 review and merge main |
| A-05 | `d796b42` | fix(role-a): address A-05 review findings (PATCH timestamps, room-lock race, seat number bound) |
| A-05 | `f69d390` | feat(role-a): implement A-05 cinema/room/seat management APIs |
| A-06 | `5d142d5` | docs(auth): sync API contract, OpenAPI and A-06 auth notes |
| A-06 | `1a6df4f` | merge: integrate A-06 session provider with cookie auth |
| A-06 | `d8f1359` | Merge pull request #80 from trnt-pyu/feat/A-06-auth-cinema-ui |
| A-06 | `b33358f` | Merge remote-tracking branch 'origin/main' into feat/A-06-auth-cinema-ui |
| A-06 | `0170d60` | docs(role-a): record A-06 integration verification |
| A-07 | `627ed28` | Merge pull request #91 from trnt-pyu/feat/A-07-user-management-rbac |
| A-07 | `15c9278` | merge: sync main into A-07 (resolve docs/decisions.md) |
| A-07 | `48d7fac` | chore(a07): merge main and preserve integration suites |
| A-07 | `949f6db` | fix(auth): address A-07 review follow-ups for UI, error codes and docs |
| A-07 | `8265e60` | merge(auth): integrate main (S-01 #101) into A-07 |
| A-07 | `0f3bf39` | fix(A-07): invalidate access tokens after role changes |
| A-07 | `03040fa` | Merge remote-tracking branch 'origin/main' into feat/A-07-user-management-rbac |
| A-07 | `3d71e0d` | feat(A-07): create staff and revoke sessions on role change |
| A-07 | `f889594` | Merge remote-tracking branch 'origin/main' into feat/A-07-user-management-rbac |
| A-07 | `83fe16f` | fix(A-07): scope reports to all assigned cinemas |
| A-07 | `52a0ee4` | Merge remote-tracking branch 'origin/main' into feat/A-07-user-management-rbac |
| A-07 | `a990191` | fix(A-07): address scoped authorization review |
| A-07 | `da592bb` | merge(a07): integrate main and preserve admin routes |
| A-07 | `2dd9bcc` | feat(A-07): add user management and cinema-scoped RBAC |
| A-08 | `077d7b4` | Merge pull request #107 from trnt-pyu/test/A-08-auth-security-tests |
| A-08 | `7361e7e` | merge: sync A-08 into A-09 |
| A-08 | `9ec4069` | test(A-08): unit-test Cinema service/controller and Admin User routes |
| A-08 | `8415573` | merge: sync A-08 into A-09 |
| A-08 | `ca8c535` | merge: sync A-08 and main into A-09 |
| A-08 | `ec91f1d` | merge: sync main into A-08 (resolve backend/package.json) |
| A-09 | `250634c` | [A-09 follow-up] Reset a forgotten password with an emailed one-time token (#133) |
| A-09 | `36f7d64` | [A-09 follow-up] Return the same response when registering an email that already exists (#132) |
| A-09 | `1df6586` | Merge pull request #108 from trnt-pyu/docs/A-09-auth-cinema-docs |
| A-09 | `1819e54` | docs(a09): add seat-map and verify-email evidence, update Role A PR status |
| A-09 | `d9ca3f8` | Merge remote-tracking branch 'origin/main' into docs/A-09-auth-cinema-docs |
| A-09 | `60f8d48` | docs(auth): add A-09 responsive evidence and Role A PR list |
| A-10 | `b0d033c` | docs(A-10): cập nhật trạng thái merge trong evidence README |
| A-10 | `3701725` | Merge pull request #116 from trnt-pyu/feat/A-10-public-cinema-listing |
| A-10 | `20e8a9f` | Merge main into feat/A-10-public-cinema-listing |
| A-10 | `da7865c` | docs(A-10): note Google Docs tabs updated |
| A-10 | `3353f0e` | docs(A-10): add evidence for public cinema listing |
| A-10 | `e4e70c3` | feat(A-10): public cinema listing with search, pagination and movie navigation |
| A-11 | `2a1ae2a` | [A-11] Customer booking history and booking detail pages (#147) |
| A-11 | `9811b22` | [A-11] Restore the session after a page reload (#124) |
| A-12 | `a9ec6de` | [A-12] Frontend architecture audit and server-rendered movie share page (#125) |
| A-13 | `b17f345` | [A-13] Cover Flow 02 error cases and check OpenAPI against routes in unit tests (#136) |
| A-14 | `49005d1` | fix(ui): stop the global link rule from overriding Tailwind text colors (A-14) (#137) |
| A-15 | `ea92040` | [A-15] Draft the Auth module security report (#138) |
| A-16 | `fec15db` | fix(A-16): keep refund pending after reload, cross-ownership 404 tests |
| A-16 | `a002bf5` | fix(A-16): 404 for bookings the caller does not own; refund_pending browser evidence |
| A-16 | `68cd809` | Merge remote-tracking branch 'origin/feat/D-11-D-12-final-integration' into feat/A-16-auth-notification-caller |
| A-16 | `7890acf` | Merge remote-tracking branch 'origin/feat/D-11-D-12-final-integration' into feat/A-16-auth-notification-caller |
| A-16 | `bdbabe4` | docs(A-16): browser evidence with the real Payment Service, revoked/expired sessions, cinema filters and keyboard |
| A-16 | `8e73174` | Merge remote-tracking branch 'origin/feat/D-11-D-12-final-integration' into feat/A-16-auth-notification-caller |
| A-16 | `1e8bb40` | docs(A-16): current security matrix by route and role, mark old audits historical |
| A-16 | `d447147` | test(A-16): route x role authorization matrix and movie XSS regression |
| A-16 | `819eb8f` | [A-16] Acceptance matrix, browser evidence for #111/#114/#117 and refreshed Auth security report (#158) |
| A-16 | `ec6c149` | [A-16] Admin resend button and fail-closed OTP pepper in production (#158) |
| A-16 | `0845ffc` | Merge #161 head 5dbe4a2 into A-16 caller branch |
| A-16 | `c506f09` | [A-16] Shared Zod for booking guest, movie, product, showtime, price and seat constraints (#158) |
| A-16 | `ed67efa` | [A-16] One FRONTEND_ORIGIN policy: Auth cookie endpoints use trustedOrigin (#158) |
| A-16 | `2821f36` | [A-16] Order-independent compensation for overlapping replacements of an unverified account (#170 re-review) |
| A-16 | `997d95a` | [A-16] Auth compensation: stale OTP never restored, Admin updates respected, resend keeps a valid old code (#170 re-review) |
| A-16 | `c1449d7` | [A-16] One shared Zod source for auth, user and cinema schemas (#158) |
| A-16 | `286deb7` | [A-16] Per-account check-in quota and cookie-parser for the refresh cookie (#158) |
| A-16 | `e08f6bd` | [A-16] Auth caller: lock-guarded compensation, 409 as unconfirmed, request ID, quota policy, flaky CAS test (#170 review) |
| A-16 | `f4420a7` | [A-16] Auth caller for Notification REST: post-commit OTP, reset, account-exists, Staff resend, drain (#158) |
| A-16 | `b517943` | [A-16] User security, shared validation and compliance audits (#158) (#167) |
| A-16 | `ee48d33` | [A-16] Void the email verification code after 5 wrong attempts (#140) (#163) |

## 36 commit còn lại tới `3ba43d4`

Đối chiếu cùng bộ lọc tác giả và tập commit như bảng trên. Phân loại chỉ theo subject trong Git; số `#` được giữ nguyên, không tự kết luận đó là issue hay PR khi subject không nói rõ. Merge commit được liệt kê như commit, không quy toàn bộ thay đổi được merge cho tác giả merge.

| Commit | Tác giả Git | Subject |
| --- | --- | --- |
| `dd2d610` | Than | test(account): prove the cancel in-flight guard sends one request (#117) |
| `4caccdd` | Than | feat(account): Customer cancellation action on booking detail (#117) |
| `e363473` | thandan1241 | fix(auth): run scrypt for unknown emails on login (#139) (#162) |
| `b59fffb` | thandan1241 | [S-07] Role A requirements traceability matrix and coverage evidence (#128) |
| `134c8a7` | thandan1241 | test(S-05): Role A object-level authorization (IDOR) integration test (#113) |
| `caad5d1` | thandan1241 | test(S-03): Role A core-module integration flow and evidence (#112) |
| `f174514` | Than | fix(auth): require strict Bearer header and add Admin User IDOR tests |
| `dcf05ac` | Than | test(auth): add CORS, secret leakage, injection and XSS security tests |
| `4a3088c` | Than | fix(ui): wrap dashboard header so the cinema selector fits at 360px |
| `571969e` | Than | fix(auth): bound email and password length on auth input |
| `ba1fcf8` | Than | fix(auth): fail closed when authorization data is unavailable |
| `99cd1f1` | Than | fix(dialog): address shared dialog review feedback |
| `d071af8` | Than | merge(role-a): integrate main and isolate rollback test |
| `a94f15d` | Than | merge(frontend): integrate B-08 routes and shared dialog |
| `f9d35ad` | thandan1241 | Merge pull request #89 from trnt-pyu/fix/issue-73-refresh-cookie |
| `a6b9478` | Than | test(auth): simplify rollback assertions |
| `a84cf34` | Than | fix(role-a): address dialog and registration review |
| `aed6057` | Than | test(D-07): send trusted origin for staff login |
| `3f58172` | Than | feat: secure refresh sessions with httponly cookies |
| `06c4d6a` | Than | test: cover dialog focus with hidden controls |
| `43a184b` | Than | Merge remote-tracking branch 'origin/main' into fix/auth-dialog-75-76 |
| `426437b` | Than | fix: address SMTP and dialog review feedback |
| `55b5fe2` | Than | fix: clean up expired auth sessions and mount ticket provider |
| `9a3f341` | Than | fix: address auth and cinema review feedback |
| `bcf1223` | Than | test(auth): keep logout compatible with replay detection |
| `809a950` | Than | feat(role-a): add auth and cinema administration UI |
| `96caab9` | Than | fix(ui): manage dialog focus and accessible name |
| `9969e5a` | Than | fix(auth): connect verification email sender |
| `c3c36a7` | Than | fix(auth): require expiry and serialize refresh reuse |
| `5ff8799` | Than | docs(ui): add responsive showcase evidence |
| `8e1425b` | Than | feat(ui): add shared design system components and showcase |
| `46efd18` | Than | fix(auth): harden verification delivery and code storage |
| `eb12636` | Than | fix(auth): resolve review contract gaps |
| `5bb35d2` | Than | fix(auth): reject unknown logout sessions |
| `9fa4fcc` | Than | feat(auth): implement authentication session APIs |
| `17e17f3` | Than | fix(auth): align migration and API contract |

## Commit cùng bộ lọc sau `3ba43d4` tới snapshot `c656775`

`git log 3ba43d4..c656775` có 6 commit của cùng bộ lọc; tổng reachable tới `c656775` là 113 commit theo bộ lọc này. Đây là phạm vi commit lịch sử, không phải số PR hoặc số commit tại HEAD hiện tại.

| Commit | Tác giả Git | Subject |
| --- | --- | --- |
| `c656775` | Than | docs(S-06): hoàn thiện tài liệu Role A cho #48 theo review |
| `11a60bd` | Than | docs(S-06): correct line citations, note remaining Role A items and the A-xx filter limit (Role B review) |
| `f538d3d` | Than | docs(S-06): final deliverables checklist for #48 with owners and honest status (Role D review) |
| `b94cbed` | Than | Merge remote-tracking branch 'origin/main' into docs/S-06-role-a-docs |
| `6a4db7a` | Than | docs(S-06): sync frontend architecture doc with the audited differences on 3ba43d4 |
| `eb7e37f` | Than | docs(S-06): Role A feature READMEs, architecture check, contribution summary |

Metadata tác giả và subject không chứng minh danh tính GitHub hay toàn bộ đóng góp cá nhân. Mapping dưới đây chỉ nêu quan hệ có chứng cứ; danh sách đầy đủ và xác nhận cả nhóm cho tab 11 vẫn chờ owner từng thành viên/cả nhóm.


## Mapping commit, PR và issue có chứng cứ

Các merge commit ghi rõ PR/nhánh được đối chiếu bằng `git log` tại `c656775`. Các commit nguồn trong ba hàng đầu nằm trong parent thứ hai, không nằm trong parent thứ nhất của merge tương ứng (`git merge-base --is-ancestor`); đây là quan hệ lịch sử, không gán đóng góp khác cho Role A. Với merge commit, quan hệ chỉ là commit merge của PR, không quy toàn bộ đóng góp cho tác giả merge; một số merge commit do thành viên khác tạo và được nêu làm chứng cứ, không tính là commit Role A. Hàng #182 dùng subject commit gộp, không phải quan hệ parent thứ hai. Không gán các commit không có bằng chứng liên hệ tới PR.

| Commit / phạm vi | PR | Issue / hạng mục | Căn cứ |
| --- | --- | --- | --- |
| `3bc6d19`, `a376c1a` | [#70](https://github.com/trnt-pyu/Cinema-Booking-System/pull/70) | A-03 | Thuộc nhánh được merge tại `55413f6`; subject merge ghi PR và nhánh. |
| `ff034aa`, `f69d390` | [#74](https://github.com/trnt-pyu/Cinema-Booking-System/pull/74), [#72](https://github.com/trnt-pyu/Cinema-Booking-System/pull/72) | A-04, A-05 | Lần lượt thuộc parent thứ hai của `1c878df` và `e9ec9a8`. |
| `e4e70c3`, `d447147` | [#116](https://github.com/trnt-pyu/Cinema-Booking-System/pull/116), [#170](https://github.com/trnt-pyu/Cinema-Booking-System/pull/170) | A-10, A-16 | Lần lượt thuộc parent thứ hai của `3701725` và `239ce8d`. |
| `1c878df`, `e9ec9a8` | [#74](https://github.com/trnt-pyu/Cinema-Booking-System/pull/74), [#72](https://github.com/trnt-pyu/Cinema-Booking-System/pull/72) | A-04, A-05 | Subject hai merge commit nêu PR và nhánh tương ứng. |
| `d8f1359`, `627ed28`, `077d7b4`, `1df6586`, `3701725` | [#80](https://github.com/trnt-pyu/Cinema-Booking-System/pull/80), [#91](https://github.com/trnt-pyu/Cinema-Booking-System/pull/91), [#107](https://github.com/trnt-pyu/Cinema-Booking-System/pull/107), [#108](https://github.com/trnt-pyu/Cinema-Booking-System/pull/108), [#116](https://github.com/trnt-pyu/Cinema-Booking-System/pull/116) | A-06 đến A-10 tương ứng | Subject từng merge commit nêu PR và nhánh. |
| `eb7e37f`, `6a4db7a`, `b94cbed`, `f538d3d`, `11a60bd`, `c656775` | [#181](https://github.com/trnt-pyu/Cinema-Booking-System/pull/181) | S-06 / [#48](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48) | Git log nhánh `docs/S-06-role-a-docs`; review #181 chỉ rõ HEAD `c656775`. |
| `75518ad` | [#182](https://github.com/trnt-pyu/Cinema-Booking-System/pull/182) | S-03 / [#45](https://github.com/trnt-pyu/Cinema-Booking-System/issues/45) | Subject commit gộp nêu #182; [evidence Role A](../../S-03/role-a/README.md) nêu phạm vi và SHA các lượt kiểm tra. |

Các subject `(#số)` không tự chứng minh số đó là PR hay issue. Các số trong subject A-11–A-15 cần xác minh loại và mapping qua review/PR trước khi dùng làm thống kê chính thức; các commit chưa gắn PR để trống/chờ xác minh. Role A không ký thay người khác.

## Role B — sign-off của chính Role B tại #48

Theo comment `ntnghia1612` ngày 18/12/2026 tại [issue #48](https://github.com/trnt-pyu/Cinema-Booking-System/issues/48), Role B xác nhận PR đã hợp nhất: #50 B-01; #51 B-02; #52 S-02; #53/#54 B-03; #55 B-05; #56 B-07; #57 B-04; #58 B-06/B-09; #61 D+B QA; #68 JWT/RBAC và concurrency; #71 CODEOWNERS/Project; #81 B-08; #83 B-09; #131 sửa #115; #134/#164 B-10; #165 B-11; #173 B-12. Đây là danh sách PR do Role B ký xác nhận, không phải số commit; mapping commit cụ thể của từng PR chưa đối chiếu. Evidence được Role B nêu: [B-11](../../B-11/README.md), [B-12](../../B-12/README.md), [testing](../../../testing.md), [database](../../../database.md), [OpenAPI](../../../openapi.yaml).

Role D và xác nhận tổng thể của cả nhóm: **chờ xác nhận**; Role B đã ký phần của mình, không đại diện các thành viên khác.
