# Git Workflow

- Một repository, `main` ổn định, mỗi Issue một feature branch ngắn.
- Tên branch: `chore/D-01-foundation`, `feat/A-03-auth`, `feat/C-03-seat-availability`.
- PR vào `main`, thêm Issue ở mô tả `Closes #123`, chờ reviewer + CI.
- Không commit `.env`, secrets, thư mục `node_modules`, dữ liệu PostgreSQL.
- Commit `frontend/package-lock.json` và `backend/package-lock.json` sau khi `npm install`.
- Các migration chỉ bổ sung; thay đổi shared files phải nhờ owner review.
- Ghi rõ AI hỗ trợ khi có sử dụng, tuân thủ quy định học thuật; code và báo cáo cần do nhóm hiểu, kiểm thử và chịu trách nhiệm.

## Commit mẫu

```
chore(devops): add Docker Compose for foundation
feat(ticket): define initial ticket contract
feat(booking): add seat map preview
fix(api): return readiness 503 when db unavailable
```
