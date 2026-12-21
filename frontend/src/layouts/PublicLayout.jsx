import { useState } from 'react';
import { NavLink, Link, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../features/auth/AuthProvider.jsx';

const actionClass = 'inline-flex min-h-10 items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700';
const primaryClass = actionClass + ' bg-blue-700 text-white hover:bg-blue-800';
const secondaryClass = actionClass + ' border border-slate-300 text-slate-800 hover:bg-slate-100';

export function PublicLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const cloudPreview = import.meta.env.MODE === 'cloud-preview';
  const [logoutError, setLogoutError] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const canAdmin = ['admin', 'manager', 'staff'].includes(user?.role);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
      setLogoutError(false);
      setMobileMenuOpen(false);
      navigate('/login');
    } catch {
      setLogoutError(true);
    } finally {
      setSigningOut(false);
    }
  }

  function search(event) {
    event.preventDefault();
    if (!searchQuery.trim()) return;
    navigate('/movies?search=' + encodeURIComponent(searchQuery.trim()));
    setSearchQuery('');
    setMobileMenuOpen(false);
  }

  const navLinks = [
    { to: '/', label: 'Trang chủ', end: true },
    { to: '/movies', label: 'Phim' },
    { to: '/cinemas', label: 'Hệ thống cụm rạp' },
    ...(!cloudPreview ? [{ to: '/tickets', label: 'Tra cứu vé' }] : []),
    ...(!cloudPreview && user?.role === 'customer' ? [{ to: '/account/bookings', label: 'Vé của tôi' }] : []),
  ];

  function navClass({ isActive }) {
    return 'block shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ' + (isActive ? 'bg-blue-50 text-blue-800' : 'text-slate-700 hover:bg-slate-100');
  }

  const accountLabel = (user?.fullName || user?.email || 'U').slice(0, 1).toLocaleUpperCase('vi');

  return (
    <div className="flex min-h-screen min-w-0 flex-col bg-slate-50 font-sans text-slate-900">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-blue-700 focus:p-3 focus:text-white">Chuyển tới nội dung chính</a>
      <header onKeyDown={event => {
        if (mobileMenuOpen && event.key === 'Escape') {
          setMobileMenuOpen(false);
          event.currentTarget.querySelector('[aria-controls="mobile-navigation"]').focus();
        }
      }} className="sticky top-0 z-40 border-b border-slate-200 bg-white shadow-sm">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex min-h-16 items-center justify-between gap-3">
            <Link to="/" className="flex shrink-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-blue-700" aria-label="CineNova – Trang chủ">
              <img src="/cinenova.svg" width="40" height="40" alt="" />
              <span className="flex flex-col">
                <span className="text-xl font-black leading-tight tracking-tight">CineNova</span>
                <span className="text-xs text-slate-600">Rạp chiếu phim</span>
              </span>
            </Link>
            <nav className="hidden items-center gap-0.5 xl:flex" aria-label="Điều hướng chính">
              {navLinks.map(item => <NavLink key={item.to} to={item.to} end={item.end} className={navClass}>{item.label}</NavLink>)}
            </nav>
            <div className="hidden shrink-0 items-center gap-2 xl:flex">
              <form onSubmit={search} className="relative">
                <input aria-label="Tìm kiếm nhanh phim và rạp" placeholder="Tìm phim..." value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className="w-32 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-blue-700 2xl:w-40" />
              </form>
              <Link to="/movies?status=now_showing" className={primaryClass}>{cloudPreview ? 'Xem phim' : 'Đặt vé'}</Link>
              {!cloudPreview && (user ? (
                <details className="relative" onBlur={event => {
                  if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
                }} onKeyDown={event => {
                  if (event.key === 'Escape') {
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector('summary').focus();
                  }
                }} onClick={event => {
                  if (event.target.closest('a')) event.currentTarget.open = false;
                }}>
                  <summary aria-label="Tài khoản của tôi" className="flex min-h-10 cursor-pointer list-none items-center gap-1 rounded-full border border-slate-300 p-1.5 pr-3 focus-visible:outline-2 focus-visible:outline-blue-700">
                    <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-900">{accountLabel}</span>
                    <span aria-hidden="true">⌄</span>
                  </summary>
                  <div className="absolute right-0 top-full mt-2 w-64 space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                    <p className="break-all px-2 text-xs text-slate-600">{user.email}</p>
                    <Link to="/profile" className={navClass({ isActive: false })}>Hồ sơ cá nhân</Link>
                    {user.role === 'customer' && <Link to="/account/bookings" className={navClass({ isActive: false })}>Lịch sử đặt vé</Link>}
                    {canAdmin && <Link to="/admin" className={navClass({ isActive: false })}>Quản trị</Link>}
                    <button type="button" disabled={signingOut} onClick={signOut} className={secondaryClass + ' w-full disabled:opacity-50'}>{signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}</button>
                  </div>
                </details>
              ) : <Link to="/login" className={secondaryClass}>Đăng nhập</Link>)}
            </div>
            <button type="button" onClick={() => setMobileMenuOpen(open => !open)} aria-label="Mở menu" aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation" className="rounded-lg border border-slate-300 p-2.5 focus-visible:outline-2 focus-visible:outline-blue-700 xl:hidden">
              <svg aria-hidden="true" className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeWidth="2" d={mobileMenuOpen ? 'M6 6l12 12M6 18L18 6' : 'M4 6h16M4 12h16M4 18h16'} /></svg>
            </button>
          </div>
          {mobileMenuOpen && (
            <nav id="mobile-navigation" aria-label="Điều hướng di động" className="space-y-2 border-t border-slate-200 py-4 xl:hidden">
              <form onSubmit={search} className="flex gap-2">
                <input aria-label="Tìm kiếm nhanh phim và rạp" placeholder="Tìm phim..." value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <button className={secondaryClass}>Tìm</button>
              </form>
              {navLinks.map(item => <NavLink key={item.to} to={item.to} end={item.end} onClick={() => setMobileMenuOpen(false)} className={navClass}>{item.label}</NavLink>)}
              <Link to="/movies?status=now_showing" onClick={() => setMobileMenuOpen(false)} className={primaryClass + ' w-full'}>{cloudPreview ? 'Xem phim' : 'Đặt vé'}</Link>
              {!cloudPreview && (user ? (
                <>
                  <Link to="/profile" onClick={() => setMobileMenuOpen(false)} className={navClass({ isActive: false })}>Hồ sơ</Link>
                  {canAdmin && <Link to="/admin" onClick={() => setMobileMenuOpen(false)} className={navClass({ isActive: false })}>Quản trị</Link>}
                  <button type="button" onClick={signOut} disabled={signingOut} className={secondaryClass + ' w-full disabled:opacity-50'}>{signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}</button>
                </>
              ) : <Link to="/login" onClick={() => setMobileMenuOpen(false)} className={secondaryClass + ' w-full'}>Đăng nhập</Link>)}
            </nav>
          )}
        </div>
      </header>
      {cloudPreview && <p role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">Cloud Preview · Chỉ xem danh mục và sơ đồ ghế. Các giao dịch, tài khoản và email được demo bằng Docker local.</p>}
      {logoutError && <p role="alert" className="mx-auto mt-4 max-w-7xl px-4 text-sm text-red-700">Không thể thu hồi phiên trên máy chủ. Phiên cục bộ đã kết thúc.</p>}
      <main id="main-content" className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Outlet /></main>
      <footer className="mt-auto border-t border-slate-800 bg-slate-900 text-slate-300">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-3"><Link to="/" className="text-xl font-black text-white">CineNova</Link><p className="text-sm leading-relaxed">{cloudPreview ? 'Khám phá phim, suất chiếu và sơ đồ ghế tại CineNova.' : 'Khám phá phim, chọn suất chiếu và đặt vé điện tử tại CineNova.'}</p><p className="text-xs">Lịch chiếu mô phỏng. Thanh toán thử nghiệm, không thu tiền thật.</p></div>
            <div><h2 className="mb-3 text-sm font-semibold text-white">Khám phá</h2><ul className="space-y-2 text-sm"><li><Link to="/movies?status=now_showing" className="hover:text-white hover:underline">Phim đang chiếu</Link></li><li><Link to="/movies?status=coming_soon" className="hover:text-white hover:underline">Phim sắp chiếu</Link></li><li><Link to="/cinemas" className="hover:text-white hover:underline">Cụm rạp</Link></li>{!cloudPreview && <li><Link to="/tickets" className="hover:text-white hover:underline">Tra cứu vé</Link></li>}</ul></div>
            <div><h2 className="mb-3 text-sm font-semibold text-white">{cloudPreview ? 'Thông tin Preview' : 'Thông tin đặt vé'}</h2><p className="text-sm leading-relaxed">{cloudPreview ? 'Cloud Preview chỉ hỗ trợ xem danh mục, suất chiếu và thử chọn ghế. Đặt vé và thanh toán được trình diễn trên Docker local.' : 'Thanh toán được mô phỏng, không trừ tiền thật. Vé đủ điều kiện có thể hủy trước giờ chiếu ít nhất 120 phút và được hoàn tiền theo chính sách hiện hành.'}</p><p className="mt-3 text-xs">Giờ Việt Nam · VND</p></div>
          </div>
          <p className="mt-8 border-t border-slate-700 pt-5 text-xs">© 2026 CineNova · <a href="/media-credits.html" className="underline hover:text-white">Nguồn ảnh và trailer</a></p>
        </div>
      </footer>
    </div>
  );
}
