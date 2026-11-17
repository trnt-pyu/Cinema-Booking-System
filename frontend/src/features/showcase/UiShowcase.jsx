import { useState } from 'react';
import {
  Search,
  Plus,
  Mail,
  Film,
  Users,
  Ticket,
  Loader2,
} from 'lucide-react';

// UI primitives
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Form, FormActions } from '@/components/ui/form';

// Common components
import { LoadingState, Skeleton } from '@/components/common/LoadingState';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';

/* ──────────────────────────────────────────────────── */
/* Section wrapper                                      */
/* ──────────────────────────────────────────────────── */
function Section({ title, children }) {
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold text-slate-900 border-b border-slate-200 pb-2">
        {title}
      </h2>
      {children}
    </div>
  );
}

/* ──────────────────────────────────────────────────── */
/* Showcase page                                        */
/* ──────────────────────────────────────────────────── */
export function UiShowcase() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [formError, setFormError] = useState('');

  function handleFormSubmit(event) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get('email');
    setFormError(email ? '' : 'Vui lòng nhập email trước khi lưu.');
  }

  return (
    <section className="mx-auto max-w-5xl space-y-10 p-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold">UI Showcase – Design System</h1>
        <p className="text-sm text-slate-500">
          Component library built with shadcn/ui patterns, Tailwind CSS 4, and CVA.
        </p>
      </div>

      {/* ── Buttons ────────────────────────────────── */}
      <Section title="Button">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="link">Link</Button>
        </div>

        <p className="text-xs font-medium text-slate-500 mt-4">Sizes</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm">Small</Button>
          <Button size="default">Default</Button>
          <Button size="lg">Large</Button>
          <Button size="icon"><Plus className="h-4 w-4" /></Button>
        </div>

        <p className="text-xs font-medium text-slate-500 mt-4">States</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled>Disabled</Button>
          <Button variant="secondary" disabled>Disabled Secondary</Button>
          <Button variant="destructive" disabled>Disabled Destructive</Button>
        </div>

        <p className="text-xs font-medium text-slate-500 mt-4">With icons</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button><Mail className="h-4 w-4" /> Send email</Button>
          <Button variant="outline"><Search className="h-4 w-4" /> Search</Button>
        </div>

        <p className="text-xs font-medium text-slate-500 mt-4">Loading</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled>
            <Loader2 className="h-4 w-4 animate-spin" /> Đang lưu...
          </Button>
          <Button variant="secondary" disabled>
            <Loader2 className="h-4 w-4 animate-spin" /> Đang tải...
          </Button>
        </div>
      </Section>

      {/* ── Input ──────────────────────────────────── */}
      <Section title="Input">
        <div className="grid gap-4 sm:grid-cols-2 max-w-2xl">
          <Input label="Email" placeholder="you@example.com" />
          <Input label="Password" type="password" placeholder="••••••••" />
          <Input label="Disabled" placeholder="Cannot edit" disabled />
          <Input label="With error" placeholder="Wrong value" error="Trường này không hợp lệ" />
        </div>
      </Section>

      {/* ── Textarea ───────────────────────────────── */}
      <Section title="Textarea">
        <div className="grid gap-4 sm:grid-cols-2 max-w-2xl">
          <Textarea label="Mô tả" placeholder="Nhập mô tả phim..." />
          <Textarea label="Disabled" placeholder="Không chỉnh sửa được" disabled />
          <Textarea label="Có lỗi" placeholder="Nội dung" error="Vui lòng nhập ít nhất 10 ký tự" />
        </div>
      </Section>

      {/* ── Select ─────────────────────────────────── */}
      <Section title="Select">
        <div className="grid gap-4 sm:grid-cols-2 max-w-2xl">
          <Select label="Thể loại phim">
            <option value="">Chọn thể loại...</option>
            <option value="action">Hành động</option>
            <option value="comedy">Hài hước</option>
            <option value="drama">Tâm lý</option>
          </Select>
          <Select label="Disabled" disabled>
            <option>Không thể chọn</option>
          </Select>
          <Select label="Có lỗi" error="Vui lòng chọn một giá trị">
            <option value="">Chọn...</option>
          </Select>
        </div>
      </Section>

      {/* ── Form ───────────────────────────────────── */}
      <Section title="Form">
        <Card>
          <CardContent className="pt-6">
            <Form
              onSubmit={handleFormSubmit}
              error={formError}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Input name="email" label="Email" type="email" placeholder="staff@cinema.vn" />
                <Select name="role" label="Vai trò" defaultValue="staff">
                  <option value="staff">Staff</option>
                  <option value="manager">Manager</option>
                  <option value="admin">Admin</option>
                </Select>
                <Input name="cinema" label="Cụm rạp" placeholder="Cinema Center Quận 1" />
                <Input name="phone" label="Số điện thoại (disabled)" defaultValue="090 123 4567" disabled />
              </div>
              <FormActions>
                <Button
                  type="reset"
                  variant="secondary"
                  onClick={() => setFormError('')}
                >
                  Đặt lại
                </Button>
                <Button type="submit">Lưu thay đổi</Button>
              </FormActions>
            </Form>
          </CardContent>
        </Card>
      </Section>

      {/* ── Label ──────────────────────────────────── */}
      <Section title="Label">
        <div className="flex items-center gap-4 max-w-md">
          <Label htmlFor="label-demo" className="shrink-0 whitespace-nowrap">Tên rạp</Label>
          <input
            id="label-demo"
            className="peer flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            placeholder="CGV Vincom..."
          />
        </div>
      </Section>

      {/* ── Badge ──────────────────────────────────── */}
      <Section title="Badge">
        <div className="flex flex-wrap gap-2">
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="destructive">Destructive</Badge>
          <Badge variant="outline">Outline</Badge>
        </div>
      </Section>

      {/* ── Card ───────────────────────────────────── */}
      <Section title="Card">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Phim mới ra mắt</CardTitle>
              <CardDescription>Danh sách phim đang chiếu tuần này</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-600">
                12 phim đang chiếu trên toàn hệ thống rạp.
              </p>
            </CardContent>
            <CardFooter>
              <Button size="sm">Xem thêm</Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-brand" />
                <CardTitle>Người dùng</CardTitle>
              </div>
              <CardDescription>Quản lý tài khoản hệ thống</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">1,245</p>
              <p className="text-xs text-slate-500">+12% so với tháng trước</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Ticket className="h-5 w-5 text-brand" />
                <CardTitle>Đơn vé hôm nay</CardTitle>
              </div>
              <CardDescription>Tổng hợp vé đã bán</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">389</p>
              <p className="text-xs text-slate-500">Doanh thu: 45.2M VNĐ</p>
            </CardContent>
          </Card>
        </div>
      </Section>

      {/* ── Table ──────────────────────────────────── */}
      <Section title="Table">
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mã</TableHead>
                <TableHead>Tên phim</TableHead>
                <TableHead>Thể loại</TableHead>
                <TableHead className="text-right">Doanh thu</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">M-001</TableCell>
                <TableCell>Lật Mặt 8</TableCell>
                <TableCell><Badge variant="secondary">Hành động</Badge></TableCell>
                <TableCell className="text-right">12.5M</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">M-002</TableCell>
                <TableCell>Mai</TableCell>
                <TableCell><Badge variant="secondary">Tâm lý</Badge></TableCell>
                <TableCell className="text-right">8.3M</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">M-003</TableCell>
                <TableCell>Đào, Phở và Piano</TableCell>
                <TableCell><Badge variant="secondary">Lịch sử</Badge></TableCell>
                <TableCell className="text-right">5.7M</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </Card>
      </Section>

      {/* ── Dialog ─────────────────────────────────── */}
      <Section title="Dialog (Modal)">
        <Button onClick={() => setDialogOpen(true)}>
          Mở dialog
        </Button>
        <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)}>
          <DialogHeader>
            <DialogTitle>Xác nhận thao tác</DialogTitle>
            <DialogDescription>
              Bạn có chắc muốn xóa phim này? Hành động không thể hoàn tác.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>
              Hủy bỏ
            </Button>
            <Button variant="destructive" onClick={() => setDialogOpen(false)}>
              Xóa phim
            </Button>
          </DialogFooter>
        </Dialog>
      </Section>

      {/* ── Loading / Empty / Error States ─────────── */}
      <Section title="Loading State">
        <LoadingState />
        <p className="text-xs font-medium text-slate-500 mt-4">Skeleton</p>
        <div className="space-y-2 max-w-md">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-32 w-full" />
        </div>
      </Section>

      <Section title="Empty State">
        <EmptyState
          icon={Film}
          title="Chưa có phim nào"
          description="Nhấn nút bên dưới để thêm phim đầu tiên."
          action={<Button size="sm"><Plus className="h-4 w-4" /> Thêm phim</Button>}
        />
      </Section>

      <Section title="Error State">
        <ErrorState
          title="Lỗi tải dữ liệu"
          message="Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng."
          onRetry={() => window.alert('Retrying...')}
        />
      </Section>

      {/* ── Color Palette Preview ──────────────────── */}
      <Section title="Design Tokens – Color Palette">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {[
            { label: 'Brand', bg: 'bg-brand', hex: '#2563EB' },
            { label: 'Brand Dark', bg: 'bg-brand-dark', hex: '#1D4ED8' },
            { label: 'Page BG', bg: 'bg-page border', hex: '#F8FAFC' },
            { label: 'Slate 900', bg: 'bg-slate-900', hex: '#0F172A' },
            { label: 'Slate 500', bg: 'bg-slate-500', hex: '#64748B' },
            { label: 'Red 600', bg: 'bg-red-600', hex: '#DC2626' },
          ].map((c) => (
            <div key={c.label} className="flex flex-col items-center gap-1">
              <div className={`h-12 w-full rounded-lg ${c.bg}`} />
              <span className="text-xs font-medium">{c.label}</span>
              <span className="text-xs text-slate-400">{c.hex}</span>
            </div>
          ))}
        </div>
      </Section>

      {/* ── Responsive check ───────────────────────── */}
      <Section title="Responsive Breakpoints">
        <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
          <p><strong>Mobile 360px:</strong> Single-column, stacked cards & inputs.</p>
          <p><strong>Tablet 768px:</strong> 2-column grids for cards and forms.</p>
          <p><strong>Desktop 1280px:</strong> 3-column card grids, full-width tables.</p>
          <p className="mt-2 text-xs text-slate-400">Resize the viewport to verify responsive behavior above.</p>
        </div>
      </Section>
    </section>
  );
}
