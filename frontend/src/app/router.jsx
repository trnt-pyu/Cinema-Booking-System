import { lazy, Suspense } from 'react';
import { createBrowserRouter, Link } from 'react-router';
import { PublicLayout } from '../layouts/PublicLayout.jsx';
import { HomePage } from '../features/home/HomePage.jsx';
import { TicketSessionProvider } from '../features/tickets/TicketSession.jsx';
import { LoadingState } from '@/components/common/LoadingState';

function lazyNamed(loader, exportName) {
  return lazy(() => loader().then((m) => ({ default: m[exportName] })));
}

const DashboardLayout = lazyNamed(() => import('../layouts/DashboardLayout.jsx'), 'DashboardLayout');
const CinemaPlaceholder = lazyNamed(() => import('../features/auth/CinemaPlaceholder.jsx'), 'CinemaPlaceholder');
const MovieListPage = lazyNamed(() => import('../features/movies/MovieListPage.jsx'), 'MovieListPage');
const MovieDetailPage = lazyNamed(() => import('../features/movies/MovieDetailPage.jsx'), 'MovieDetailPage');
const SeatMapPreview = lazyNamed(() => import('../features/booking/SeatMapPreview.jsx'), 'SeatMapPreview');
const TicketLookupPage = lazyNamed(() => import('../features/tickets/TicketLookupPage.jsx'), 'TicketLookupPage');
const TicketDetailPage = lazyNamed(() => import('../features/tickets/TicketDetailPage.jsx'), 'TicketDetailPage');
const UiShowcase = lazyNamed(() => import('../features/showcase/UiShowcase.jsx'), 'UiShowcase');
const AdminPlaceholder = lazyNamed(() => import('../features/admin/AdminPlaceholder.jsx'), 'AdminPlaceholder');
const AdminMoviesPage = lazyNamed(() => import('../features/admin/AdminMoviesPage.jsx'), 'AdminMoviesPage');
const AdminShowtimesPage = lazyNamed(() => import('../features/admin/AdminShowtimesPage.jsx'), 'AdminShowtimesPage');
const AdminPricesPage = lazyNamed(() => import('../features/admin/AdminPricesPage.jsx'), 'AdminPricesPage');
const AdminReportsPage = lazyNamed(() => import('../features/admin/AdminReportsPage.jsx'), 'AdminReportsPage');

function withSuspense(element, message = 'Đang tải trang...') {
  return <Suspense fallback={<LoadingState message={message} />}>{element}</Suspense>;
}

export const routes = [
  {
    element: (
      <TicketSessionProvider>
        <PublicLayout />
      </TicketSessionProvider>
    ),
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/cinemas', element: withSuspense(<CinemaPlaceholder />) },
      { path: '/movies', element: withSuspense(<MovieListPage />) },
      { path: '/movies/:id', element: withSuspense(<MovieDetailPage />) },
      { path: '/booking/demo', element: withSuspense(<SeatMapPreview />) },
      { path: '/tickets', element: withSuspense(<TicketLookupPage />) },
      { path: '/tickets/detail', element: withSuspense(<TicketDetailPage />) },
      { path: '/ui-showcase', element: withSuspense(<UiShowcase />) },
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
    element: withSuspense(<DashboardLayout />, 'Đang tải giao diện quản trị...'),
    children: [
      { index: true, element: withSuspense(<AdminPlaceholder />) },
      { path: 'cinemas', element: withSuspense(<AdminPlaceholder title="Quản Lý Cụm Rạp" moduleOwner="Role A (Auth & Cinema)" />) },
      { path: 'rooms', element: withSuspense(<AdminPlaceholder title="Quản Lý Phòng Chiếu & Sơ Đồ Ghế" moduleOwner="Role A (Cinema)" />) },
      { path: 'users', element: withSuspense(<AdminPlaceholder title="Quản Lý Người Dùng & Phân Quyền RBAC" moduleOwner="Role A (Auth)" />) },
      { path: 'movies', element: withSuspense(<AdminMoviesPage />) },
      { path: 'showtimes', element: withSuspense(<AdminShowtimesPage />) },
      { path: 'prices', element: withSuspense(<AdminPricesPage />) },
      { path: 'reports', element: withSuspense(<AdminReportsPage />) },
      { path: 'bookings', element: withSuspense(<AdminPlaceholder title="Quản Lý Đơn Đặt Chỗ" moduleOwner="Role C (Booking)" />) },
      { path: 'payments', element: withSuspense(<AdminPlaceholder title="Quản Lý Giao Dịch Thanh Toán" moduleOwner="Role C (Payment)" />) },
      { path: 'checkin', element: withSuspense(<AdminPlaceholder title="Quản Lý Soát Vé & Khách Khán Giả" moduleOwner="Role D (Ticket & Check-in)" />) },
      { path: 'system', element: withSuspense(<AdminPlaceholder title="Giám Sát Hệ Thống & Nhật Ký Log" moduleOwner="Role D (DevOps)" />) },
    ],
  },
];

export const router = typeof window !== 'undefined' ? createBrowserRouter(routes) : null;
