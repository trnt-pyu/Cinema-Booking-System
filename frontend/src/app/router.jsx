import { createBrowserRouter, Link } from 'react-router';
import { PublicLayout } from '../layouts/PublicLayout.jsx';
import { DashboardLayout } from '../layouts/DashboardLayout.jsx';
import { HomePage } from '../features/home/HomePage.jsx';
import { CinemaPlaceholder } from '../features/auth/CinemaPlaceholder.jsx';
import { AuthForm, ProfilePage } from '../features/auth/AuthPages.jsx';
import { ProtectedRoute } from '../features/auth/ProtectedRoute.jsx';
import { AdminCinemasPage, AdminRoomsPage } from '../features/cinema/AdminCinemaPages.jsx';
import { MovieListPage } from '../features/movies/MovieListPage.jsx';
import { MovieDetailPage } from '../features/movies/MovieDetailPage.jsx';
import { SeatMapPreview } from '../features/booking/SeatMapPreview.jsx';
import { BookingHistoryPage } from '../features/booking/BookingFlowPage.jsx';
import { TicketLookupPage } from '../features/tickets/TicketLookupPage.jsx';
import { TicketDetailPage } from '../features/tickets/TicketDetailPage.jsx';
import { UiShowcase } from '../features/showcase/UiShowcase.jsx';
import { AdminPlaceholder } from '../features/admin/AdminPlaceholder.jsx';
import {
  AdminMoviesPage,
  AdminShowtimesPage,
  AdminPricesPage,
  AdminReportsPage,
} from '../features/admin/index.js';

export const routes = [
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/cinemas', element: <CinemaPlaceholder /> },
      { path: '/login', element: <AuthForm key="login" mode="login" /> },
      { path: '/register', element: <AuthForm key="register" mode="register" /> },
      { path: '/verify-email', element: <AuthForm key="verify" mode="verify" /> },
      { path: '/profile', element: <ProtectedRoute><ProfilePage /></ProtectedRoute> },
      { path: '/movies', element: <MovieListPage /> },
      { path: '/movies/:id', element: <MovieDetailPage /> },
      { path: '/booking/demo', element: <SeatMapPreview /> },
      { path: '/bookings', element: <BookingHistoryPage /> },
      { path: '/tickets', element: <TicketLookupPage /> },
      { path: '/tickets/detail', element: <TicketDetailPage /> },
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
    element: <ProtectedRoute roles={['admin', 'manager', 'staff']}><DashboardLayout /></ProtectedRoute>,
    children: [
      { index: true, element: <AdminPlaceholder /> },
      { path: 'cinemas', element: <ProtectedRoute roles={['admin']}><AdminCinemasPage /></ProtectedRoute> },
      { path: 'rooms', element: <ProtectedRoute roles={['admin']}><AdminRoomsPage /></ProtectedRoute> },
      { path: 'users', element: <ProtectedRoute roles={['admin']}><AdminPlaceholder title="Quản Lý Người Dùng & Phân Quyền RBAC" moduleOwner="Role A (Auth)" /></ProtectedRoute> },
      { path: 'movies', element: <ProtectedRoute roles={['admin']}><AdminMoviesPage /></ProtectedRoute> },
      { path: 'showtimes', element: <ProtectedRoute roles={['admin', 'manager']}><AdminShowtimesPage /></ProtectedRoute> },
      { path: 'prices', element: <ProtectedRoute roles={['admin', 'manager']}><AdminPricesPage /></ProtectedRoute> },
      { path: 'reports', element: <ProtectedRoute roles={['admin', 'manager']}><AdminReportsPage /></ProtectedRoute> },
      { path: 'bookings', element: <ProtectedRoute roles={['admin', 'manager']}><AdminPlaceholder title="Quản Lý Đơn Đặt Chỗ" moduleOwner="Role C (Booking)" /></ProtectedRoute> },
      { path: 'payments', element: <ProtectedRoute roles={['admin']}><AdminPlaceholder title="Quản Lý Giao Dịch Thanh Toán" moduleOwner="Role C (Payment)" /></ProtectedRoute> },
      { path: 'checkin', element: <ProtectedRoute roles={['admin', 'manager', 'staff']}><AdminPlaceholder title="Quản Lý Soát Vé & Khách Khán Giả" moduleOwner="Role D (Ticket & Check-in)" /></ProtectedRoute> },
      { path: 'system', element: <ProtectedRoute roles={['admin']}><AdminPlaceholder title="Giám Sát Hệ Thống & Nhật Ký Log" moduleOwner="Role D (DevOps)" /></ProtectedRoute> },
    ],
  },
];

export const router = typeof window !== 'undefined' ? createBrowserRouter(routes) : null;
