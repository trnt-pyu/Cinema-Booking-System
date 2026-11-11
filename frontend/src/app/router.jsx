import { createBrowserRouter, Link } from 'react-router';
import { PublicLayout } from '../layouts/PublicLayout.jsx';
import { DashboardLayout } from '../layouts/DashboardLayout.jsx';
import { HomePage } from '../features/home/HomePage.jsx';
import { CinemaPlaceholder } from '../features/auth/CinemaPlaceholder.jsx';
import { MoviePlaceholder } from '../features/movies/MoviePlaceholder.jsx';
import { SeatMapPreview } from '../features/booking/SeatMapPreview.jsx';
import { TicketPlaceholder } from '../features/tickets/TicketPlaceholder.jsx';
import { UiShowcase } from '../features/showcase/UiShowcase.jsx';
import { AdminPlaceholder } from '../features/admin/AdminPlaceholder.jsx';

export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/cinemas', element: <CinemaPlaceholder /> },
      { path: '/movies', element: <MoviePlaceholder /> },
      { path: '/booking/demo', element: <SeatMapPreview /> },
      { path: '/tickets', element: <TicketPlaceholder /> },
      { path: '/ui-showcase', element: <UiShowcase /> },
      { path: '*', element: <div><h1 className="text-2xl font-semibold">Không tìm thấy trang</h1><Link to="/" className="text-blue-700 underline">Về trang chủ</Link></div> },
    ],
  },
  { path: '/admin', element: <DashboardLayout />, children: [{ index: true, element: <AdminPlaceholder /> }] },
]);
