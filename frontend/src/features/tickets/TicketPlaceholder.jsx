import { DemoButton } from '../../components/common/DemoButton.jsx';
export function TicketPlaceholder() {
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6"><h1 className="text-2xl font-semibold">Role D – Ticketing & Check-in</h1><p className="text-slate-600">Đã định nghĩa Ticket Contract và API stub; chưa phát hành vé, tạo QR hoặc check-in thật trong Foundation.</p><DemoButton disabled>Tra cứu vé (chưa triển khai)</DemoButton></section>;
}
