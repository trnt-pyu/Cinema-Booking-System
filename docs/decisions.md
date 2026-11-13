# Project Decisions, Definition of Done & Risks

**Dự án:** Cinema Ticket Booking System  
**Issue liên quan:** S-01 (#43)  
**Trạng thái:** Bản tổng hợp để nhóm xác nhận.

## 1. Nguyên tắc ghi nhận quyết định

Phân biệt ba trạng thái:

- **Theo đề bài:** Yêu cầu đã được giảng viên quy định, nhóm phải tuân thủ.
- **Đang sử dụng trong Foundation:** Đã có trong mã nguồn ban đầu, chưa đồng nghĩa với việc hoàn thành toàn bộ nghiệp vụ.
- **Chờ chốt:** Cần thống nhất phương án hoặc thông số trước khi triển khai.

Một quyết định chỉ được đánh dấu đã thống nhất khi các owner liên quan xác nhận và tài liệu/mã nguồn được cập nhật tương ứng.

## 2. Các quyết định và quy ước kỹ thuật

| Mã | Nội dung | Trạng thái |
|---|---|---|
| ADR-001 | React 19 SPA, Vite, JavaScript/JSX; không sử dụng Next.js cho giao diện chính | Theo đề bài |
| ADR-002 | React Router 8 Data Router, TanStack Query 5; Context/useReducer cho luồng state phù hợp | Theo đề bài; Foundation đã có router/query cơ bản |
| ADR-003 | Tailwind CSS 4, shadcn/ui, bộ component chung; PublicLayout/DashboardLayout | Theo đề bài; Foundation có layout/theme, chưa hoàn thiện shadcn/ui |
| ADR-004 | Backend Node.js 22 LTS trở lên, Express 5, REST JSON; API được mô tả bằng OpenAPI 3.1 | Theo đề bài; Foundation có một backend Express |
| ADR-005 | Hệ thống phải có ba dịch vụ Express: dịch vụ lõi, thanh toán và thông báo | Theo đề bài; chưa tách đủ dịch vụ |
| ADR-006 | PostgreSQL 17, Knex 3 cho migration/seed; giao tiếp DB qua backend | Theo đề bài và Foundation |
| ADR-007 | Tài liệu API dùng chung, thống nhất tên trường, HTTP status và định dạng lỗi | Foundation có bản nháp; chờ chốt toàn bộ contract |
| ADR-008 | JWT, refresh token rotation, RBAC và kiểm tra phạm vi cụm rạp ở server | Theo đề bài; chưa triển khai đầy đủ |
| ADR-009 | Chống đặt trùng ghế bằng transaction/kiểm tra nguyên tử tại DB, không chỉ kiểm tra trên frontend | Yêu cầu nghiệp vụ; chờ thiết kế chi tiết |
| ADR-010 | Payment Simulator trước; chỉ xác nhận booking và phát hành vé sau thanh toán hợp lệ | Theo đề bài/backlog; chưa triển khai |
| ADR-011 | Vé điện tử QR, email xác nhận, tra cứu Guest và Staff Check-in | Theo đề bài/backlog; chưa triển khai |
| ADR-012 | GitHub Issue → branch → Pull Request → review → CI → merge `main` | Đã ghi trong `docs/contributing.md`; cần nhóm xác nhận áp dụng |
| ADR-013 | Docker Compose cho môi trường tích hợp; GitHub Actions cho lint/test/build; cloud cho bản nộp | Theo đề bài; Foundation mới có môi trường phát triển |
| ADR-014 | Giao diện tiếng Việt, mã nguồn và dữ liệu API tiếng Anh; thời gian Asia/Ho_Chi_Minh, tiền VND | Theo đề bài |

## 3. Vấn đề cần chốt trước khi triển khai nghiệp vụ

### 3.1. Kiến trúc ba dịch vụ Express

Đề bài yêu cầu ba dịch vụ: lõi, thanh toán và thông báo. Foundation hiện có một Express backend với các module Auth, Cinema, Movie, Showtime, Booking, Ticket.

Cần thống nhất:

- Module nào thuộc từng dịch vụ.
- API nào được gọi từ frontend và API nào giao tiếp nội bộ.
- Cách chia quyền sở hữu bảng dữ liệu, tránh truy cập trực tiếp vào dữ liệu thuộc dịch vụ khác.
- Cách xác thực lời gọi service-to-service.
- Cách xử lý Booking → Payment → Ticket → Email.
- Cách triển khai, health check, cấu hình môi trường và tài liệu OpenAPI của ba dịch vụ.

Các quyết định này thuộc phần rà soát kiến trúc S-02. Không xem backend Foundation hiện tại là kiến trúc SOA hoàn chỉnh.

### 3.2. API Contract

Quy ước ban đầu trong Foundation là base path `/api/v1`, giao tiếp JSON, tên endpoint và trường dữ liệu bằng tiếng Anh.

Cần thống nhất chính thức:

- Cấu trúc success response và error response.
- HTTP status cho các trường hợp xác thực, phân quyền, dữ liệu không hợp lệ, xung đột đặt ghế và tài nguyên không tồn tại.
- Phân trang, lọc, sắp xếp và chuẩn đặt tên tham số.
- Định dạng ID, ngày giờ và tiền.
- Những endpoint cần JWT và phạm vi quyền.
- Cách duy trì OpenAPI khớp với mã nguồn.

**Vấn đề đã phát hiện:** Trong Foundation, Auth routes hiện khai báo `/register` và `/login` trực tiếp nhưng tài liệu ghi `/auth/register` và `/auth/login`. Role A phải sửa và thống nhất prefix trước khi tích hợp.

### 3.3. Database và migration

Foundation hiện có bốn nhóm migration:

1. Auth/Cinema: `users`, `cinemas`, `rooms`, `seats`.
2. Movie/Showtime: `movies`, `showtimes`, `prices`.
3. Booking: `showtime_seats`, `bookings`, `booking_seats`, `products`, `booking_items`, `payments`.
4. Ticket: `tickets`, `ticket_checkins`.

Cần bổ sung thiết kế chi tiết cho refresh sessions, email verification, phân công nhân viên, trạng thái nghiệp vụ, index, transaction và các ràng buộc còn thiếu. Các bảng bổ sung phải được review theo quan hệ giữa module.

Không tự sửa migration đã chạy trên môi trường dùng chung; dùng migration mới khi cần thay đổi schema.

### 3.4. Booking và Payment

Cần chốt trước khi triển khai C-04 đến C-06:

- Thời gian giữ ghế.
- Quy tắc giữ ghế đôi.
- Cách giải phóng ghế khi hết hạn hoặc thanh toán thất bại.
- Transaction và cơ chế khóa để chống đặt trùng.
- Booking states: `pending`, `confirmed`, `cancelled`, `expired`.
- Payment states: `pending`, `succeeded`, `failed`.
- Idempotency khi tạo/xác nhận giao dịch.
- Chính sách hủy vé và xử lý giao dịch sau khi hủy.

Các trạng thái trên có trong backlog thiết kế. Thời gian giữ ghế và chính sách hủy vé chưa có thông số cuối cùng, không tự đặt giá trị.

### 3.5. Booking → Ticket

Contract mẫu trong Foundation gồm:

- `bookingId`
- `referenceCode`
- `status`
- `showtimeId`
- `seatIds`

Role C và D cần thống nhất payload chính thức, điều kiện phát hành vé, trường hợp request lặp, lỗi khi phát hành và cách đồng bộ kết quả.

Một ghế trong Booking đã xác nhận không được tạo nhiều vé hợp lệ do request lặp. QR token phải được bảo vệ, và Staff Check-in phải kiểm tra quyền cũng như trạng thái vé.

## 4. Definition of Done chung

Một Issue phát triển chỉ được chuyển sang **Done** khi đáp ứng các điều kiện phù hợp với phạm vi của Issue đó:

- [ ] Chức năng hoặc tài liệu đã hoàn thành đúng Acceptance Criteria.
- [ ] Không còn phần mock/stub chưa được thông báo rõ trong phạm vi cần bàn giao.
- [ ] Code đúng module ownership và không làm hỏng module liên quan.
- [ ] Đã xử lý lỗi đầu vào, lỗi nghiệp vụ và phân quyền cần thiết.
- [ ] Có kiểm thử phù hợp; những kết quả được báo cáo đều có bằng chứng thực tế.
- [ ] Đã chạy lint, test và build liên quan; CI đạt nếu áp dụng.
- [ ] API Contract, OpenAPI, DB hoặc tài liệu liên quan đã cập nhật khi có thay đổi.
- [ ] Pull Request liên kết với Issue và đã được người khác review.
- [ ] Pull Request đã merge vào `main`.
- [ ] Issue có ghi kết quả thực hiện và link PR, tài liệu, test evidence.
- [ ] Các module phụ thuộc đã được thông báo về thay đổi.
- [ ] Người phụ trách có thể giải thích phần code, thiết kế và kết quả kiểm thử của mình.

Đối với Issue chỉ làm tài liệu/điều phối như S-01, không yêu cầu có code mới, nhưng vẫn phải có tài liệu, xác nhận và bằng chứng bàn giao.

**Riêng S-01:** Chỉ Done khi ba file `requirements.md`, `roles.md`, `decisions.md` được cập nhật và review; Google Docs chung có nội dung, đã chia sẻ; GitHub Project có Assignees/Estimate/mốc công việc; có danh sách phụ thuộc/rủi ro; cả nhóm xác nhận phân công và Definition of Done.

## 5. Danh sách phụ thuộc và rủi ro

| Mã | Vấn đề | Ảnh hưởng | Hướng xử lý | Phụ trách |
|---|---|---|---|---|
| R-01 | Foundation mới có một backend Express, chưa đáp ứng ba dịch vụ SOA | Kiến trúc và triển khai cuối kỳ | Chốt phân tách dịch vụ, API nội bộ và ownership DB ở S-02 | A/B/C/D |
| R-02 | Auth routes thực tế chưa khớp API Contract | Frontend và backend có thể gọi sai endpoint | Sửa prefix `/auth` và cập nhật OpenAPI | A |
| R-03 | Các module có FK và dùng dữ liệu của nhau | Dễ lỗi migration hoặc sai contract | Review ERD, migration order và contract liên module | A/B/C/D |
| R-04 | Chưa có cơ chế giữ ghế thật và chống đặt trùng | Hai khách có thể cùng chọn một ghế | Thiết kế transaction, locking, expiration và concurrency tests | C |
| R-05 | Booking, Payment, Ticket phụ thuộc liên tiếp | Thanh toán thành công nhưng vé không phát hành hoặc bị tạo trùng | Chốt contract, trạng thái và xử lý request lặp | C/D |
| R-06 | RBAC và phạm vi cụm rạp chưa được triển khai | Staff/Manager có thể truy cập sai dữ liệu | Middleware server-side, ownership checks, security tests | A/B/D |
| R-07 | Chưa có đủ bằng chứng test, cloud và hiệu năng | Không đạt điều kiện nghiệm thu | Phân công tests, CI, deployment và lưu evidence theo Issue | A/B/C/D |
| R-08 | Chưa có Assignee, estimate và xác nhận đầy đủ trên S-01 | Khó kiểm soát tiến độ 24 ngày | Phân công người thật, ước lượng và xác nhận trong GitHub | Cả nhóm |
| R-09 | Nhiều người có thể sửa shared files cùng lúc | Conflict, sai contract hoặc lỗi build | Dùng feature branch, review chéo, không sửa shared files tùy ý | Cả nhóm |
| R-10 | Tài liệu Foundation có chỗ chưa đồng bộ với ZIP | Hướng dẫn triển khai không khớp mã nguồn | Rà soát README, API Contract, OpenAPI và lockfile | A/D |

**Lưu ý R-10:** README hiện ghi ZIP chưa có `package-lock.json`, nhưng bản ZIP được kiểm tra đã chứa lockfile ở cả frontend và backend. Cần sửa hướng dẫn này để tránh gây nhầm lẫn; chưa có kết quả chạy CI thực tế trong dữ liệu được cung cấp.

## 6. Nguyên tắc phối hợp và xử lý blocker

- Mỗi Issue phải có người phụ trách, estimate, trạng thái và mốc công việc.
- Blocker phải được ghi trực tiếp vào Issue, nêu rõ đang chờ ai hoặc dữ liệu gì.
- Thay đổi API/DB dùng chung phải được owner liên quan xác nhận trước khi merge.
- Khi một thay đổi ảnh hưởng phạm vi của người khác, người đề xuất cập nhật tài liệu và thông báo trước.
- Các quyết định chưa đạt đồng thuận giữ trạng thái “Chờ chốt”, không ghi thành quyết định đã thông qua.
- Không đánh dấu test, deployment, review hoặc tài liệu là hoàn thành nếu chưa có bằng chứng.

## 7. Điều kiện bàn giao cuối kỳ

Nhóm cần chuẩn bị đầy đủ:

- Repository có lịch sử commit và Pull Request của các thành viên, cấp quyền truy cập cho giảng viên.
- README hướng dẫn cài đặt, biến môi trường và tài khoản demo theo vai trò.
- URL bản triển khai cloud của SPA và Swagger UI.
- Hệ thống chạy được bằng `docker compose up`, tự khởi tạo CSDL và nạp dữ liệu mẫu.
- OpenAPI, ERD, API/DB documentation.
- Báo cáo PDF với đầy đủ yêu cầu, kiến trúc, bảo mật, kiểm thử, hiệu năng, giao diện và đóng góp.
- Video demo tối đa 15 phút gồm 5 luồng nghiệp vụ chính.
- Bằng chứng kiểm thử, coverage, performance, responsive và CI/CD.


Sau khi từng thành viên xác nhận trong Issue S-01, cập nhật trạng thái tại bảng này và ghi lại những quyết định đã được thông qua.
