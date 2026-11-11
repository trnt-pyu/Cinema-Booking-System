import { NavLink, Outlet } from 'react-router';

const links = [
  { to: '/', text: 'Tổng quan' },
  { to: '/cinemas', text: 'Rạp' },
  { to: '/movies', text: 'Phim' },
  { to: '/booking/demo', text: 'Ghế mẫu' },
  { to: '/tickets', text: 'Vé' },
  { to: '/ui-showcase', text: 'UI Showcase' },
  { to: '/admin', text: 'Quản trị' },
];
export function PublicLayout() {
  return (
    <div className="min-h-screen bg-page text-text-main">
      <header className="border-b border-slate-200 bg-white">
        <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-4" aria-label="Điều hướng chính">
          <strong className="mr-2 text-lg">Cinema Booking</strong>
          {links.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) =>
              `rounded-md px-2 py-1 text-sm ${isActive ? 'bg-blue-50 font-semibold text-blue-700' : 'text-slate-600 hover:bg-slate-100'}`}
            >{item.text}</NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8"><Outlet /></main>
      <footer className="mx-auto max-w-6xl px-4 pb-8 text-xs text-slate-500">Foundation D1–D4 · Dữ liệu demo · Chưa có chức năng thật</footer>
    </div>
  );
}
