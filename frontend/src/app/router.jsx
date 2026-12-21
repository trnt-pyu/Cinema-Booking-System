import { lazy, Suspense } from 'react';
import { createBrowserRouter, Link, Navigate } from 'react-router';
import { PublicLayout } from '../layouts/PublicLayout.jsx';
import { HomePage } from '../features/home/HomePage.jsx';
import { ProtectedRoute } from '../features/auth/ProtectedRoute.jsx';
import { LoadingState } from '@/components/common/LoadingState';

function lazyNamed(loader, name) { return lazy(() => loader().then(module => ({ default: module[name] }))); }
const DashboardLayoutLazy = lazyNamed(() => import('../layouts/DashboardLayout.jsx'), 'DashboardLayout');
const CinemaListPage = lazyNamed(() => import('../features/cinema/CinemaListPage.jsx'), 'CinemaListPage');
const AuthForm = lazyNamed(() => import('../features/auth/AuthPages.jsx'), 'AuthForm');
const ForgotPasswordPage = lazyNamed(() => import('../features/auth/AuthPages.jsx'), 'ForgotPasswordPage');
const ResetPasswordPage = lazyNamed(() => import('../features/auth/AuthPages.jsx'), 'ResetPasswordPage');
const ProfilePage = lazyNamed(() => import('../features/auth/AuthPages.jsx'), 'ProfilePage');
const BookingHistoryPage = lazyNamed(() => import('../features/account/BookingHistoryPage.jsx'), 'BookingHistoryPage');
const BookingDetailPage = lazyNamed(() => import('../features/account/BookingDetailPage.jsx'), 'BookingDetailPage');
const AdminCinemasPage = lazyNamed(() => import('../features/cinema/AdminCinemaPages.jsx'), 'AdminCinemasPage');
const AdminRoomsPage = lazyNamed(() => import('../features/cinema/AdminCinemaPages.jsx'), 'AdminRoomsPage');
const MovieListPage = lazyNamed(() => import('../features/movies/MovieListPage.jsx'), 'MovieListPage');
const MovieDetailPage = lazyNamed(() => import('../features/movies/MovieDetailPage.jsx'), 'MovieDetailPage');
const SeatMapPreview = lazyNamed(() => import('../features/booking/SeatMapPreview.jsx'), 'SeatMapPreview');
const BookingCheckoutRoute = lazyNamed(() => import('../features/booking/BookingFlowPage.jsx'), 'BookingCheckoutRoute');
const ShowtimeSeatMapPage = lazyNamed(() => import('../features/booking/ShowtimeSeatMapPage.jsx'), 'ShowtimeSeatMapPage');
const TicketLookupPage = lazyNamed(() => import('../features/tickets/TicketLookupPage.jsx'), 'TicketLookupPage');
const TicketDetailPage = lazyNamed(() => import('../features/tickets/TicketDetailPage.jsx'), 'TicketDetailPage');
const UiShowcase = lazyNamed(() => import('../features/showcase/UiShowcase.jsx'), 'UiShowcase');
const DashboardPage = lazyNamed(() => import('../features/admin/DashboardPage.jsx'), 'DashboardPage');
const AdminUsersPage = lazyNamed(() => import('../features/admin/AdminUsersPage.jsx'), 'AdminUsersPage');
const AdminMoviesPage = lazyNamed(() => import('../features/admin/AdminMoviesPage.jsx'), 'AdminMoviesPage');
const AdminShowtimesPage = lazyNamed(() => import('../features/admin/AdminShowtimesPage.jsx'), 'AdminShowtimesPage');
const AdminPricesPage = lazyNamed(() => import('../features/admin/AdminPricesPage.jsx'), 'AdminPricesPage');
const AdminReportsPage = lazyNamed(() => import('../features/admin/AdminReportsPage.jsx'), 'AdminReportsPage');
const AdminCombosPage = lazyNamed(() => import('../features/admin/AdminCombosPage.jsx'), 'AdminCombosPage');
const AdminBookingsPage = lazyNamed(() => import('../features/admin/AdminBookingsPage.jsx'), 'AdminBookingsPage');
const CheckinPage = lazyNamed(() => import('../features/checkin/CheckinPage.jsx'), 'CheckinPage');
function withSuspense(element) { return <Suspense fallback={<LoadingState message="Đang tải trang..." />}>{element}</Suspense>; }

function previewGuard(element) {
  if (import.meta.env.MODE !== 'cloud-preview') return element;
  return <section className="mx-auto max-w-2xl space-y-4 rounded-xl border border-slate-200 bg-white p-8 text-slate-900">
    <h1 className="text-2xl font-bold">Chức năng chỉ có trong demo Docker</h1>
    <p>Cloud Preview chỉ hỗ trợ xem danh mục và sơ đồ ghế. Đăng nhập, đặt vé, thanh toán, tra cứu vé và quản trị được trình diễn trên Docker local.</p>
    <Link to="/movies" className="font-semibold text-blue-700 underline">Xem danh sách phim</Link>
  </section>;
}

export const createAppRoutes = (queryClient) => [
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      {
        path: '/cinemas',
        element: withSuspense(<CinemaListPage />),
        hydrateFallbackElement: <LoadingState message="Đang tải trang..." />,
        loader: queryClient ? async (args) => {
          const { createCinemaListLoader } = await import('../features/cinema/cinema-list.query.js');
          return createCinemaListLoader(queryClient)(args);
        } : undefined,
      },
      { path: '/login', element: previewGuard(withSuspense(<AuthForm key="login" mode="login" />)) },
      { path: '/register', element: previewGuard(withSuspense(<AuthForm key="register" mode="register" />)) },
      { path: '/forgot-password', element: previewGuard(withSuspense(<ForgotPasswordPage />)) },
      { path: '/reset-password', element: previewGuard(withSuspense(<ResetPasswordPage />)) },
      { path: '/verify-email', element: previewGuard(withSuspense(<AuthForm key="verify" mode="verify" />)) },
      { path: '/profile', element: previewGuard(<ProtectedRoute>{withSuspense(<ProfilePage />)}</ProtectedRoute>) },
      { path: '/account/bookings', element: previewGuard(<ProtectedRoute roles={['customer']}>{withSuspense(<BookingHistoryPage />)}</ProtectedRoute>) },
      { path: '/account/bookings/:referenceCode', element: previewGuard(<ProtectedRoute roles={['customer']}>{withSuspense(<BookingDetailPage />)}</ProtectedRoute>) },
      { path: '/movies', element: withSuspense(<MovieListPage />) },
      { path: '/movies/:id', element: withSuspense(<MovieDetailPage />) },
      { path: '/booking/demo', element: import.meta.env.MODE === 'test' ? withSuspense(<SeatMapPreview />) : <Navigate replace to="/movies" /> },
      { path: '/booking/checkout', element: previewGuard(withSuspense(<BookingCheckoutRoute />)) },
      { path: '/booking/showtimes/:showtimeId/seats', element: withSuspense(<ShowtimeSeatMapPage />) },
      { path: '/tickets', element: previewGuard(withSuspense(<TicketLookupPage />)) },
      { path: '/tickets/detail', element: previewGuard(withSuspense(<TicketDetailPage />)) },
      { path: '/ui-showcase', element: import.meta.env.MODE === 'test' ? withSuspense(<UiShowcase />) : <Navigate replace to="/" /> },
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
    element: previewGuard(<ProtectedRoute roles={['admin', 'manager', 'staff']}>{withSuspense(<DashboardLayoutLazy />)}</ProtectedRoute>),
    children: [
      { index: true, element: withSuspense(<DashboardPage />) },
      { path: 'cinemas', element: <ProtectedRoute roles={['admin']}>{withSuspense(<AdminCinemasPage />)}</ProtectedRoute> },
      { path: 'rooms', element: <ProtectedRoute roles={['admin']}>{withSuspense(<AdminRoomsPage />)}</ProtectedRoute> },
      { path: 'users', element: <ProtectedRoute roles={['admin']}>{withSuspense(<AdminUsersPage />)}</ProtectedRoute> },
      { path: 'movies', element: <ProtectedRoute roles={['admin']}>{withSuspense(<AdminMoviesPage />)}</ProtectedRoute> },
      { path: 'showtimes', element: <ProtectedRoute roles={['admin', 'manager']}>{withSuspense(<AdminShowtimesPage />)}</ProtectedRoute> },
      { path: 'prices', element: <ProtectedRoute roles={['admin', 'manager']}>{withSuspense(<AdminPricesPage />)}</ProtectedRoute> },
      { path: 'combos', element: <ProtectedRoute roles={['admin']}>{withSuspense(<AdminCombosPage />)}</ProtectedRoute> },
      { path: 'reports', element: <ProtectedRoute roles={['admin', 'manager']}>{withSuspense(<AdminReportsPage />)}</ProtectedRoute> },
      { path: 'bookings', element: <ProtectedRoute roles={['admin', 'manager']}>{withSuspense(<AdminBookingsPage />)}</ProtectedRoute> },
      { path: 'payments', element: <ProtectedRoute roles={['admin']}>{withSuspense(<Navigate replace to="/admin/bookings" />)}</ProtectedRoute> },
      { path: 'checkin', element: <ProtectedRoute roles={['manager', 'staff']}>{withSuspense(<CheckinPage />)}</ProtectedRoute> },
      { path: 'system', element: <ProtectedRoute roles={['admin']}>{withSuspense(<Navigate replace to="/admin" />)}</ProtectedRoute> },
    ],
  },
];

export const routes = createAppRoutes();

export function createAppRouter(queryClient) {
  return createBrowserRouter(createAppRoutes(queryClient));
}
