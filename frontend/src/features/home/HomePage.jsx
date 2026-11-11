import { useQuery } from '@tanstack/react-query';
import { getHealth } from '../../lib/api.js';
export function HomePage() {
  const { data, isPending, isError } = useQuery({ queryKey: ['health'], queryFn: getHealth, retry: false });
  return (
    <section className="space-y-5">
      <p className="text-sm font-semibold uppercase tracking-wider text-blue-700">HCMUS · Web Application Development</p>
      <h1 className="text-3xl font-bold">Cinema Ticket Booking System</h1>
      <p className="max-w-2xl text-slate-600">Bản nền tảng để bốn role phát triển đồng thời. Tất cả dữ liệu về phim, ghế và vé đang là bản mẫu; chưa cho phép đặt vé hoặc thanh toán.</p>
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">Backend health check</h2>
        {isPending && <p className="mt-2 text-slate-500">Đang kiểm tra API...</p>}
        {isError && <p className="mt-2 text-red-700">Không kết nối được API. Kiểm tra backend và Vite proxy.</p>}
        {data && <p className="mt-2 text-green-700">Backend đang chạy: {data.status} · {data.phase}</p>}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {['Role A – Authentication & Cinema', 'Role B – Movie & Showtime', 'Role C – Booking & Payment', 'Role D – Ticketing & DevOps'].map((title) => (
          <div key={title} className="rounded-xl border border-slate-200 bg-white p-4"><strong>{title}</strong><p className="mt-1 text-sm text-slate-500">Đã tạo cấu trúc, đang chờ phát triển nghiệp vụ.</p></div>
        ))}
      </div>
    </section>
  );
}
