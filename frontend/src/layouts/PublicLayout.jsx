import { useState } from 'react';
import { NavLink, Link, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../features/auth/AuthProvider.jsx';

export function PublicLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [logoutError, setLogoutError] = useState(false);
  const signOut = async () => { try { await logout(); setLogoutError(false); navigate('/login'); } catch { setLogoutError(true); } };

  const navLinks = [
    { to: '/', label: 'Trang chủ', end: true },
    { to: '/movies', label: 'Phim' },
    { to: '/cinemas', label: 'Cụm Rạp' },
    { to: '/booking/demo', label: 'Đặt vé' },
    { to: '/tickets', label: 'Tra cứu vé' },
    { to: '/ui-showcase', label: 'UI Showcase' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-blue-700 focus:text-white focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        Chuyển tới nội dung chính
      </a>
      {/* Top Banner / Announcement */}
      <div className="bg-slate-900 text-slate-300 text-xs py-1.5 px-4 text-center">
        <span>🎬 Hệ thống đặt vé Cinema Ticket Booking – Trải nghiệm điện ảnh đỉnh cao</span>
      </div>

      {/* Main Header / Navbar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            {/* Logo */}
            <Link to="/" className="flex items-center gap-2.5 group">
              <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 group-hover:bg-blue-700 transition">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z" />
                </svg>
              </div>
              <div className="flex flex-col">
                <span className="font-bold text-lg leading-tight tracking-tight text-slate-900">CinemaBooking</span>
                <span className="text-[10px] text-slate-500 font-medium tracking-wider uppercase">Hệ Thống Rạp Chiếu</span>
              </div>
            </Link>

            {/* Desktop Navigation */}
            <nav className="hidden lg:flex items-center gap-1" aria-label="Điều hướng chính">
              {navLinks.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `px-3 py-2 rounded-lg text-sm font-medium transition ${
                      isActive
                        ? 'bg-blue-50 text-blue-600 font-semibold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>

            {/* Right Action Area */}
            <div className="hidden lg:flex items-center gap-3">
              {/* Quick Search */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (searchQuery.trim()) {
                    navigate(`/movies?search=${encodeURIComponent(searchQuery.trim())}`);
                    setSearchQuery('');
                  }
                }}
                className="relative"
              >
                <input
                  type="text"
                  aria-label="Tìm kiếm nhanh phim và rạp"
                  placeholder="Tìm phim, rạp..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-48 pl-8 pr-3 py-1.5 text-xs bg-slate-100 rounded-full border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition"
                />
                <svg className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </form>

              {user ? <>{user.role === 'customer' && <Link to="/bookings" className="text-sm text-blue-700">Đơn vé</Link>}<Link to="/profile" className="max-w-48 truncate text-sm text-blue-700">{user.email}</Link><button type="button" onClick={signOut} className="text-sm text-slate-700 underline">Đăng xuất</button></> : <Link to="/login" className="text-sm text-blue-700 underline">Đăng nhập</Link>}
              {/* Admin Portal Link */}
              <Link
                to="/admin"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition"
              >
                <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                Quản trị
              </Link>
            </div>

            {/* Mobile Hamburger Button */}
            <div className="flex lg:hidden items-center gap-2">
              <Link
                to="/admin"
                className="px-2.5 py-1 text-xs font-semibold rounded bg-slate-100 text-slate-700"
              >
                Admin
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                aria-label="Mở menu"
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? (
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                ) : (
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                  </svg>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 pt-2 pb-4 space-y-1 shadow-lg">
            {navLinks.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `block px-3 py-2 rounded-lg text-base font-medium transition ${
                    isActive
                      ? 'bg-blue-50 text-blue-600 font-semibold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <div className="pt-2 border-t border-slate-100 mt-2">
              {user ? <>{user.role === 'customer' && <Link to="/bookings" onClick={() => setMobileMenuOpen(false)} className="block px-3 py-2">Đơn vé đã đặt</Link>}<Link to="/profile" onClick={() => setMobileMenuOpen(false)} className="block px-3 py-2">Hồ sơ</Link><button type="button" onClick={() => { setMobileMenuOpen(false); void signOut(); }} className="px-3 py-2">Đăng xuất</button></> : <Link to="/login" onClick={() => setMobileMenuOpen(false)} className="block px-3 py-2">Đăng nhập</Link>}
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-3 py-2 rounded-lg text-slate-700 font-medium hover:bg-slate-100"
              >
                <span>⚙️ Bảng Quản Trị Hệ Thống</span>
              </Link>
            </div>
          </div>
        )}
      </header>

      {logoutError && <p role="alert" className="mx-auto mt-4 max-w-7xl px-4 text-sm text-red-700">Không thể thu hồi phiên trên máy chủ. Phiên cục bộ đã kết thúc.</p>}
      {/* Main Content Area */}
      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <Outlet />
      </main>

      {/* Footer */}
      <footer className="bg-slate-900 text-slate-400 mt-auto border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            {/* Col 1 */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-white font-bold text-base">
                <span className="w-6 h-6 rounded bg-blue-600 flex items-center justify-center text-xs">🎬</span>
                <span>Cinema Booking System</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Nền tảng đặt vé xem phim trực tuyến tiện lợi, nhanh chóng và an toàn. Phục vụ khán giả điện ảnh trên toàn quốc.
              </p>
            </div>

            {/* Col 2 */}
            <div>
              <h2 className="text-xs font-semibold text-white uppercase tracking-wider mb-3">Khám Phá</h2>
              <ul className="space-y-2 text-xs">
                <li><Link to="/movies" className="hover:text-white transition">Phim đang chiếu</Link></li>
                <li><Link to="/movies" className="hover:text-white transition">Phim sắp chiếu</Link></li>
                <li><Link to="/cinemas" className="hover:text-white transition">Hệ thống cụm rạp</Link></li>
                <li><Link to="/tickets" className="hover:text-white transition">Tra cứu vé đặt</Link></li>
              </ul>
            </div>

            {/* Col 3 */}
            <div>
              <h2 className="text-xs font-semibold text-white uppercase tracking-wider mb-3">Quy Định & Hỗ Trợ</h2>
              <ul className="space-y-2 text-xs">
                <li><span className="hover:text-white transition cursor-pointer">Điều khoản sử dụng</span></li>
                <li><span className="hover:text-white transition cursor-pointer">Chính sách thanh toán</span></li>
                <li><span className="hover:text-white transition cursor-pointer">Chính sách đổi trả & hoàn tiền</span></li>
                <li><span className="hover:text-white transition cursor-pointer">Bảo mật thông tin</span></li>
              </ul>
            </div>

            {/* Col 4 */}
            <div>
              <h2 className="text-xs font-semibold text-white uppercase tracking-wider mb-3">Thông Tin Dự Án</h2>
              <p className="text-xs text-slate-300 mb-2">Đồ án môn học · Nhóm 4 thành viên</p>
              <div className="text-[11px] text-slate-300 space-y-1">
                <p>• Role A: Authentication & Cinema</p>
                <p>• Role B: Movie, Showtime & Layout</p>
                <p>• Role C: Booking & Payment</p>
                <p>• Role D: Ticket, Check-in & DevOps</p>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-800 text-center text-xs text-slate-300 flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>© 2026 Cinema Ticket Booking System. Mọi quyền được bảo lưu.</span>
            <span>Múi giờ: Asia/Ho_Chi_Minh · Tiền tệ: VND</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
