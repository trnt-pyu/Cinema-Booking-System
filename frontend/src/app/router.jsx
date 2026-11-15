import { createBrowserRouter, Link } from 'react-router';
import { PublicLayout } from '../layouts/PublicLayout.jsx';
import { DashboardLayout } from '../layouts/DashboardLayout.jsx';
import { HomePage } from '../features/home/HomePage.jsx';
import { CinemaPlaceholder } from '../features/auth/CinemaPlaceholder.jsx';
import { MovieListPage } from '../features/movies/MovieListPage.jsx';
import { MovieDetailPage } from '../features/movies/MovieDetailPage.jsx';
import { SeatMapPreview } from '../features/booking/SeatMapPreview.jsx';
import { TicketPlaceholder } from '../features/tickets/TicketPlaceholder.jsx';
import { UiShowcase } from '../features/showcase/UiShowcase.jsx';
import { AdminPlaceholder } from '../features/admin/AdminPlaceholder.jsx';

export const routes = [
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/cinemas', element: <CinemaPlaceholder /> },
      { path: '/movies', element: <MovieListPage /> },
      { path: '/movies/:id', element: <MovieDetailPage /> },
      { path: '/booking/demo', element: <SeatMapPreview /> },
      { path: '/tickets', element: <TicketPlaceholder /> },
      { path: '/ui-showcase', element: <UiShowcase /> },
      {
        path: '*',
        element: (
          <div className="py-12 text-center">
            <h1 className="text-3xl font-bold text-slate-900">404 - Không tìm thấy trang</h1>
            <p className="mt-2 text-slate-600">Đường dẫn bạn yêu cầu không tồn tại.</p>
            <Link to="/" className="mt-4 inline-block px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 transition">
              Về trang chủ
            </Link>
          </div>
        ),
      },
    ],
  },
  {
    path: '/admin',
    element: <DashboardLayout />,
    children: [
      { index: true, element: <AdminPlaceholder /> },
      { path: 'cinemas', element: <AdminPlaceholder title="Quản Lý Cụm Rạp" moduleOwner="Role A (Auth & Cinema)" /> },
      { path: 'rooms', element: <AdminPlaceholder title="Quản Lý Phòng Chiếu & Sơ Đồ Ghế" moduleOwner="Role A (Cinema)" /> },
      { path: 'users', element: <AdminPlaceholder title="Quản Lý Người Dùng & Phân Quyền RBAC" moduleOwner="Role A (Auth)" /> },
      { path: 'movies', element: <AdminPlaceholder title="Quản Lý Danh Mục Phim" moduleOwner="Role B (Movie)" /> },
      { path: 'showtimes', element: <AdminPlaceholder title="Quản Lý Lịch Chiếu Suất" moduleOwner="Role B (Showtime)" /> },
      { path: 'prices', element: <AdminPlaceholder title="Quản Lý Bảng Giá Vé Theo Loại Ghế" moduleOwner="Role B (Pricing)" /> },
      { path: 'reports', element: <AdminPlaceholder title="Báo Cáo Thống Kê & Doanh Thu" moduleOwner="Role B (Reports)" /> },
      { path: 'bookings', element: <AdminPlaceholder title="Quản Lý Đơn Đặt Chỗ" moduleOwner="Role C (Booking)" /> },
      { path: 'payments', element: <AdminPlaceholder title="Quản Lý Giao Dịch Thanh Toán" moduleOwner="Role C (Payment)" /> },
      { path: 'checkin', element: <AdminPlaceholder title="Quản Lý Soát Vé & Khách Khán Giả" moduleOwner="Role D (Ticket & Check-in)" /> },
      { path: 'system', element: <AdminPlaceholder title="Giám Sát Hệ Thống & Nhật Ký Log" moduleOwner="Role D (DevOps)" /> },
    ],
  },
];

export const router = typeof window !== 'undefined' ? createBrowserRouter(routes) : null;
