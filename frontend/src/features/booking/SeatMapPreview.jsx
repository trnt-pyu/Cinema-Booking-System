import { useState } from 'react';
import { formatVnd } from '../../lib/format.js';

// Role C: minh họa tương tác phía client, chưa có đồng bộ server/giữ ghế.
const seats = [
  ...[1, 2, 3, 4].map((number) => ({ id: `A${number}`, sold: false, type: 'standard', price: 95000 })),
  ...[5, 6].map((number) => ({ id: `A${number}`, sold: number === 6, type: 'vip', price: 120000 })),
];
export function SeatMapPreview() {
  const [selected, setSelected] = useState([]);
  const toggleSeat = (seat) => {
    if (seat.sold) return;
    setSelected((current) => current.includes(seat.id) ? current.filter((id) => id !== seat.id) : [...current, seat.id]);
  };
  const total = seats.filter((s) => selected.includes(s.id)).reduce((sum, s) => sum + s.price, 0);
  return (
    <section className="space-y-5">
      <div><h1 className="text-2xl font-semibold">Role C – SeatMap Preview</h1><p className="mt-2 text-slate-600">Demo React state tại máy khách. Chưa gọi API, không giữ ghế thật và không tạo booking.</p></div>
      <div className="max-w-md rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-6 rounded border-t-4 border-blue-400 bg-slate-100 py-2 text-center text-xs text-slate-500">MÀN HÌNH</div>
        <div className="flex flex-wrap gap-2">{seats.map((seat) => <button key={seat.id} type="button" aria-label={`Ghế ${seat.id}`} aria-pressed={selected.includes(seat.id)} disabled={seat.sold} onClick={() => toggleSeat(seat)} className={`h-11 w-11 rounded border text-sm font-semibold ${seat.sold ? 'bg-slate-200 text-slate-400' : selected.includes(seat.id) ? 'border-blue-700 bg-blue-600 text-white' : seat.type === 'vip' ? 'border-amber-400 bg-amber-50' : 'border-slate-300 bg-white hover:bg-slate-50'}`}>{seat.id}</button>)}</div>
        <p className="mt-5 text-sm">Đang chọn: {selected.length ? selected.join(', ') : 'Chưa có'}</p>
        <p className="mt-1 font-semibold">Tạm tính minh họa: {formatVnd(total)}</p>
      </div>
    </section>
  );
}
