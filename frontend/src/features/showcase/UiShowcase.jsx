import { DemoButton } from '../../components/common/DemoButton.jsx';
export function UiShowcase() {
  return <section className="space-y-6">
    <div><h1 className="text-2xl font-semibold">UI Showcase – Foundation</h1><p className="text-sm text-slate-600">Bảng màu & nút mẫu. Role A sẽ tích hợp shadcn/ui và thống nhất theme chính thức.</p></div>
    <div className="flex flex-wrap gap-3"><DemoButton>Primary</DemoButton><DemoButton variant="secondary">Secondary</DemoButton><DemoButton variant="danger">Destructive</DemoButton><DemoButton disabled>Disabled</DemoButton></div>
    <div className="max-w-lg rounded-xl border border-slate-200 bg-white p-5"><label htmlFor="preview-input" className="mb-2 block text-sm font-medium">Ô nhập mẫu</label><input id="preview-input" className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-2 focus:outline-offset-2 focus:outline-blue-500" placeholder="Nhập nội dung..." /></div>
  </section>;
}
