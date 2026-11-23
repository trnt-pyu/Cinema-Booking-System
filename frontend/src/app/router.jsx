import { lazy, Suspense } from 'react';
import { createBrowserRouter, Link } from 'react-router';
import { PublicLayout } from '../layouts/PublicLayout.jsx';
import { HomePage } from '../features/home/HomePage.jsx';
import { LoadingState } from '@/components/common/LoadingState';

const DashboardLayout = lazy(() =>
  import('../layouts/DashboardLayout.jsx').then((m) => ({ default: m.DashboardLayout }))
);
const CinemaPlaceholder = lazy(() =>
  import('../features/auth/CinemaPlaceholder.jsx').then((m) => ({ default: m.CinemaPlaceholder }))
);
const MovieListPage = lazy(() =>
  import('../features/movies/MovieListPage.jsx').then((m) => ({ default: m.MovieListPage }))
);
const MovieDetailPage = lazy(() =>
  import('../features/movies/MovieDetailPage.jsx').then((m) => ({ default: m.MovieDetailPage }))
);
const SeatMapPreview = lazy(() =>
  import('../features/booking/SeatMapPreview.jsx').then((m) => ({ default: m.SeatMapPreview }))
);
const TicketLookupPage = lazy(() =>
  import('../features/tickets/TicketLookupPage.jsx').then((m) => ({ default: m.TicketLookupPage }))
);
const TicketDetailPage = lazy(() =>
  import('../features/tickets/TicketDetailPage.jsx').then((m) => ({ default: m.TicketDetailPage }))
);
const UiShowcase = lazy(() =>
  import('../features/showcase/UiShowcase.jsx').then((m) => ({ default: m.UiShowcase }))
);
const AdminPlaceholder = lazy(() =>
  import('../features/admin/AdminPlaceholder.jsx').then((m) => ({ default: m.AdminPlaceholder }))
);
const AdminMoviesPage = lazy(() =>
  import('../features/admin/AdminMoviesPage.jsx').then((m) => ({ default: m.AdminMoviesPage }))
);
const AdminShowtimesPage = lazy(() =>
  import('../features/admin/AdminShowtimesPage.jsx').then((m) => ({ default: m.AdminShowtimesPage }))
);
const AdminPricesPage = lazy(() =>
  import('../features/admin/AdminPricesPage.jsx').then((m) => ({ default: m.AdminPricesPage }))
);
const AdminReportsPage = lazy(() =>
  import('../features/admin/AdminReportsPage.jsx').then((m) => ({ default: m.AdminReportsPage }))
);

function withSuspense(element, message = 'Đang tải trang...') {
  return <Suspense fallback={<LoadingState message={message} />}>{element}</Suspense>;
}

export const routes = [
  {
    element: <PublicLayout />,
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
