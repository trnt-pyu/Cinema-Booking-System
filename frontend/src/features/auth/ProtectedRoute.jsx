import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './AuthProvider.jsx';
export function ProtectedRoute({ roles, children }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (roles && !roles.includes(user.role)) return <div role="alert" className="mx-auto max-w-xl p-8">Bạn không có quyền truy cập trang này. <Link to="/" className="underline">Về trang chủ</Link></div>;
  return children || <Outlet />;
}
