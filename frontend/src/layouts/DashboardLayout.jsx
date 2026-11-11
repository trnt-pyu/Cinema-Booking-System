import { Link, Outlet } from 'react-router';
export function DashboardLayout() {
  return (
    <div className="min-h-screen bg-slate-100 md:flex">
      <aside className="w-full bg-slate-900 p-5 text-white md:min-h-screen md:w-64">
        <h1 className="font-semibold">Cinema Admin · Demo</h1>
        <p className="mt-2 text-sm text-slate-300">Layout mẫu cho Role A/B/D.</p>
        <Link to="/" className="mt-6 inline-block rounded border border-slate-500 px-3 py-2 text-sm">Về trang chủ</Link>
      </aside>
      <main className="flex-1 p-4 md:p-8"><Outlet /></main>
    </div>
  );
}
