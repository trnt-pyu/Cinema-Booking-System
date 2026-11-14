import { useOutletContext, useLocation } from 'react-router';

export function AdminPlaceholder({ title, description, moduleOwner }) {
  const context = useOutletContext();
  const location = useLocation();
  const currentRole = context?.currentRole || 'admin';

  return (
    <div className="space-y-6">
      {/* Top Overview Cards (Chỉ hiện ở trang tổng quan chính /admin) */}
      {location.pathname === '/admin' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Phim Đang Chiếu</div>
            <div className="text-2xl font-bold text-slate-900 mt-2">12 Phim</div>
            <div className="text-xs text-blue-600 mt-1 font-medium">Role B · Quản lý danh mục</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Suất Chiếu Hôm Nay</div>
            <div className="text-2xl font-bold text-slate-900 mt-2">48 Suất</div>
            <div className="text-xs text-blue-600 mt-1 font-medium">Role B · Lịch chiếu & giá</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Đơn Vé Đã Đặt</div>
            <div className="text-2xl font-bold text-slate-900 mt-2">156 Đơn</div>
            <div className="text-xs text-emerald-600 mt-1 font-medium">Role C · Booking & Payment</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tỷ Lệ Check-in</div>
            <div className="text-2xl font-bold text-slate-900 mt-2">94.2%</div>
            <div className="text-xs text-indigo-600 mt-1 font-medium">Role D · Soát vé & QR</div>
          </div>
        </div>
      )}

      {/* Main Container Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {title || (location.pathname === '/admin' ? 'Bảng Điều Khiển Tổng Quan' : `Quản Trị: ${location.pathname}`)}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {description || 'Không gian làm việc quản trị hệ thống Cinema Booking.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs px-2.5 py-1 rounded bg-slate-100 text-slate-700 font-medium border border-slate-200">
              Owner: {moduleOwner || 'Shared Layout (Role B)'}
            </span>
            <span className="text-xs px-2.5 py-1 rounded bg-blue-50 text-blue-700 font-semibold border border-blue-200">
              Vai trò: {currentRole}
            </span>
          </div>
        </div>

        <div className="mt-6 p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-600 space-y-2">
          <p>
            <strong>Đường dẫn hiện tại:</strong> <code className="bg-white px-2 py-0.5 rounded border border-slate-200 text-blue-600 font-mono text-xs">{location.pathname}</code>
          </p>
          <p>
            Layout này được xây dựng bởi <strong>Role B (B-02)</strong> nhằm cung cấp khung giao diện dùng chung chuẩn chỉnh cho tất cả các thành viên (Role A, B, C, D) dễ dàng tích hợp các trang tính năng tiếp theo.
          </p>
        </div>
      </section>
    </div>
  );
}
