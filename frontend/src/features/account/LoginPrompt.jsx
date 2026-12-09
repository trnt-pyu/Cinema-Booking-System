import { Link, useLocation } from 'react-router';
import { ErrorState } from '@/components/common/ErrorState';

// Expired session: send the user to login and back to the page they were on.
export function LoginPrompt() {
  const { pathname, search } = useLocation();
  return (
    <div className="space-y-3 text-center">
      <ErrorState title="Cần đăng nhập" message="Vui lòng đăng nhập để xem đơn đặt vé." />
      <Link to="/login" state={{ from: pathname + search }} className="inline-block text-blue-700 underline">Đăng nhập</Link>
    </div>
  );
}
