import { useRef, useState } from 'react';
import { NavLink, Link, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../features/auth/AuthProvider.jsx';
import { useQuery } from '@tanstack/react-query';
import { allCinemas } from '../features/cinema/cinema.api.js';
import { Select } from '@/components/ui/select.jsx';

export function DashboardLayout() {
  const { user: authUser, logout } = useAuth();
  const navigate = useNavigate();
  const signOut = async () => { try { await logout(); navigate('/login'); } catch { navigate('/login', { state: { logoutError: true } }); } };
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const toggleRef = useRef(null);
  // Closing hides the aside (invisible), so hand focus back to the visible toggle; no-op on md+ where the toggle is display:none.
  const closeSidebar = () => { setSidebarOpen(false); toggleRef.current?.focus(); };
  const currentRole = authUser?.role;
  const [selectedCinemaId, setSelectedCinemaId] = useState('');
  const assignedCinemas = authUser?.cinemaIds || (authUser?.cinemaId ? [authUser.cinemaId] : []);
  const assignedCinemaId = assignedCinemas.includes(selectedCinemaId) ? selectedCinemaId : assignedCinemas[0] || null;
  const { data: cinemas = [] } = useQuery({ queryKey: ['cinemas-all'], queryFn: allCinemas, enabled: currentRole === 'manager' });
  const location = useLocation();
  const multiCinema = ['/admin/reports', '/admin/bookings'].includes(location.pathname);
  const allSelected = multiCinema && selectedCinemaId === 'all';
  const activeCinemaId = allSelected ? '' : assignedCinemaId;

  // Danh mục navigation phân nhóm theo module và vai trò
  const navGroups = [
    {
      title: 'Tổng Quan',
      items: [
        { to: '/admin', label: 'Bảng Điều Khiển', icon: '📊', roles: ['admin', 'manager', 'staff'], end: true },
      ],
    },
    {
      title: 'Quản Lý Rạp & Phòng',
      items: [
        { to: '/admin/cinemas', label: 'Cụm Rạp', icon: '🏢', roles: ['admin'] },
        { to: '/admin/rooms', label: 'Phòng Chiếu & Sơ Đồ', icon: '💺', roles: ['admin'] },
        { to: '/admin/users', label: 'Tài Khoản & RBAC', icon: '👥', roles: ['admin'] },
      ],
    },
    {
      title: 'Phim & Lịch Chiếu',
      items: [
        { to: '/admin/movies', label: 'Quản Lý Phim', icon: '🎬', roles: ['admin'] },
        { to: '/admin/showtimes', label: 'Lịch Chiếu Suất', icon: '🗓️', roles: ['admin', 'manager'] },
        { to: '/admin/prices', label: 'Bảng Giá Vé', icon: '🏷️', roles: ['admin', 'manager'] },
        { to: '/admin/combos', label: 'Combo Bắp Nước', icon: '🍿', roles: ['admin'] },
        { to: '/admin/reports', label: 'Báo Cáo Doanh Thu', icon: '📈', roles: ['admin', 'manager'] },
      ],
    },
    {
      title: 'Đặt Chỗ & Giao Dịch',
      items: [
        { to: '/admin/bookings', label: 'Quản Lý Đơn Vé', icon: '🎟️', roles: ['admin', 'manager'] },
      ],
    },
    {
      title: 'Vận Hành & Soát Vé',
      items: [
        { to: '/admin/checkin', label: 'Soát Vé Check-in', icon: '🔍', roles: ['manager', 'staff'] },
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col md:flex-row text-slate-900 font-sans">
      {/* Mobile Header */}
      <div className="md:hidden bg-slate-900 text-white flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <button
            ref={toggleRef}
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            aria-label="Toggle sidebar"
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <span className="font-bold text-sm">CineNova</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded bg-blue-600/30 text-blue-400 border border-blue-500/30">
            {currentRole}
          </span>
          <Link to="/" className="text-xs text-slate-400 hover:text-white">Trang chủ</Link>
        </div>
      </div>

      {/* Sidebar Overlay (Mobile) */}
      {sidebarOpen && (
        <div
          role="presentation"
          className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-sm md:hidden"
          onClick={closeSidebar}
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed md:sticky top-0 left-0 z-50 h-screen w-64 bg-slate-900 text-slate-300 flex flex-col transition-[transform,visibility] duration-200 ease-in-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full invisible md:visible md:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="p-5 border-b border-slate-800 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <img src="/cinenova.svg" alt="" width="36" height="36" />
            <div>
              <div className="font-bold text-white text-sm leading-none">CineNova</div>
              <div className="text-[10px] text-slate-400 mt-1">Hệ thống Quản trị</div>
            </div>
          </Link>
          <button
            type="button"
            onClick={closeSidebar}
            className="md:hidden p-1.5 rounded-lg text-slate-300 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            aria-label="Đóng menu"
          >
            ✕
          </button>
        </div>

        {/* Nav Items List */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
          {navGroups.map((group) => {
            const filteredItems = group.items.filter((item) => item.roles.includes(currentRole));
            if (filteredItems.length === 0) return null;

            return (
              <div key={group.title}>
                <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  {group.title}
                </div>
                <div className="space-y-0.5">
                  {filteredItems.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={closeSidebar}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition ${
                          isActive
                            ? 'bg-blue-600 text-white shadow-sm font-semibold'
                            : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                        }`
                      }
                    >
                      <span className="text-sm">{item.icon}</span>
                      <span>{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* User Profile & Back to Main */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30 flex items-center justify-center font-bold text-xs">
              {authUser?.email?.slice(0, 2).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-white truncate">{authUser?.email}</p>
              <p className="text-[10px] text-slate-400 capitalize">{currentRole}</p>
            </div>
          </div>
          <button type="button" onClick={signOut} className="mt-3 w-full rounded-md border border-slate-600 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800">Đăng xuất</button>
          <div className="mt-3 pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
            <Link to="/" className="hover:text-white transition flex items-center gap-1">
              <span>← Về trang chủ</span>
            </Link>
            <span className="text-[10px] text-slate-400">v0.1.0</span>
          </div>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30">
          <div>
            <div className="text-xs text-slate-500 font-medium">Bảng Điều Khiển Quản Trị</div>
            <h1 className="text-lg font-bold text-slate-900">
              {location.pathname === '/admin' ? 'Tổng Quan Hệ Thống' : 'Quản Trị Phân Hệ'}
            </h1>
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
            {currentRole === 'manager' && location.pathname !== '/admin/checkin' && (
              <div className="w-full min-w-0 sm:w-72">
                <Select label="Rạp đang quản lý" value={allSelected ? 'all' : assignedCinemaId || ''} title={cinemas.find(c => c.id === activeCinemaId)?.name} onChange={(event) => setSelectedCinemaId(event.target.value)}>
                  {multiCinema && assignedCinemas.length > 0 && <option value="all">Tất cả rạp được phân công</option>}
                  {!assignedCinemaId && <option value="">Chưa được phân công</option>}
                  {assignedCinemas.map((id) => <option key={id} value={id}>{cinemas.find((cinema) => cinema.id === id)?.name || id}</option>)}
                </Select>
                {!multiCinema && assignedCinemas.length > 1 && <p className="mt-1 text-xs text-slate-500">Phân hệ này quản lý theo từng rạp.</p>}
              </div>
            )}
            <span className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full font-medium border border-slate-200">
              Quyền: <strong className="uppercase">{currentRole}</strong>
            </span>
          </div>
        </header>

        {/* Dynamic Page Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet key={`${authUser?.id || authUser?.userId || ''}:${currentRole}:${assignedCinemas.join(',')}:${multiCinema ? 'multi' : activeCinemaId || ''}`} context={{ currentRole, assignedCinemaId: activeCinemaId, assignedCinemaIds: assignedCinemas, selectCinema: setSelectedCinemaId }} />
        </main>
      </div>
    </div>
  );
}
