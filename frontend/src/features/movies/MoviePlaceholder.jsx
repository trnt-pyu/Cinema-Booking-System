const movies = [
  { id: 'demo-1', title: 'Phim demo A', duration: 100 },
  { id: 'demo-2', title: 'Phim demo B', duration: 95 },
];
export function MoviePlaceholder() {
  return <section className="space-y-4"><h1 className="text-2xl font-semibold">Role B – Phim mẫu</h1><p className="text-slate-600">Dữ liệu tĩnh để kiểm tra layout; chưa kết nối API phim.</p><div className="grid gap-3 sm:grid-cols-2">{movies.map((movie) => <article key={movie.id} className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">{movie.title}</h2><p className="text-sm text-slate-500">{movie.duration} phút · Demo</p></article>)}</div></section>;
}
