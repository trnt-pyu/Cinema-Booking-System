import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider.jsx';
import { request } from '../auth/auth.api.js';
import { allCinemas } from '../cinema/cinema.api.js';
import { Dialog, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Input } from '@/components/ui/input.jsx';
import { Select } from '@/components/ui/select.jsx';
import { createStaffSchema, updateSchema } from './user.schemas.js';

function UserEditor({ user, cinemas, currentUserId, onSave, busy }) {
  // The parsed values the admin is asked to confirm; exactly these are sent, never the raw form state.
  const [pending, setPending] = useState(null);
  const [validationError, setValidationError] = useState('');
  const [role, setRole] = useState(user.role);
  const [cinemaIds, setCinemaIds] = useState(user.cinemaIds);
  const scoped = role === 'staff' || role === 'manager';
  return <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => { event.preventDefault(); const parsed = updateSchema.safeParse({ role, cinemaIds: scoped ? cinemaIds : [] }); setValidationError(parsed.success ? '' : parsed.error.issues[0].message); if (parsed.success) setPending(parsed.data); }}>
    <h2 className="font-semibold">{user.email}</h2>
    <Select label="Vai trò" value={role} onChange={(event) => setRole(event.target.value)}>
      <option value="customer">Customer</option><option value="staff">Staff</option><option value="manager">Manager</option><option value="admin">Admin</option>
    </Select>
    {scoped && <fieldset><legend>Rạp được phân công</legend>{cinemas.map((cinema) => <label className="block" key={cinema.id}>
      <input type="checkbox" checked={cinemaIds.includes(cinema.id)} onChange={(event) => setCinemaIds(event.target.checked ? [...cinemaIds, cinema.id] : cinemaIds.filter((id) => id !== cinema.id))} /> {cinema.name}
    </label>)}</fieldset>}
    <Button disabled={busy || currentUserId === user.id}>Lưu quyền</Button>
    {validationError && <p role="alert">{validationError}</p>}
    {currentUserId === user.id && <p>Không thể tự thay đổi quyền của mình.</p>}
    <Dialog open={pending !== null} onClose={() => setPending(null)}>
      <DialogTitle>Xác nhận cập nhật quyền</DialogTitle>
      <DialogDescription>Đổi quyền sẽ thu hồi phiên hiện tại của tài khoản; người dùng phải đăng nhập lại.</DialogDescription>
      <DialogFooter><Button type="button" variant="secondary" onClick={() => setPending(null)}>Hủy</Button><Button type="button" onClick={() => { const values = pending; setPending(null); onSave(user.id, values); }}>Xác nhận</Button></DialogFooter>
    </Dialog>
  </form>;
}

export function AdminUsersPage() {
  const { token, user } = useAuth();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [email, setEmail] = useState('');
  const [validationError, setValidationError] = useState('');
  const [password, setPassword] = useState('');
  const [cinemaIds, setCinemaIds] = useState([]);
  const users = useQuery({ queryKey: ['admin-users', page], queryFn: () => request(`/admin/users?page=${page}`, { token, raw: true }) });
  const cinemas = useQuery({ queryKey: ['admin-users-cinemas'], queryFn: allCinemas });
  const save = useMutation({ mutationFn: ({ id, values }) => request(`/admin/users/${id}`, { method: 'PUT', token, body: values }), onSuccess: () => client.invalidateQueries({ queryKey: ['admin-users'] }) });
  const create = useMutation({ mutationFn: (values) => request('/admin/users', { method: 'POST', token, body: values }), onSuccess: () => { setEmail(''); setPassword(''); setCinemaIds([]); client.invalidateQueries({ queryKey: ['admin-users'] }); } });
  if (users.isLoading || cinemas.isLoading) return <p>Đang tải…</p>;
  if (users.isError || cinemas.isError) return <p role="alert">Không thể tải danh sách: {(users.error || cinemas.error).message}</p>;
  return <section className="space-y-4"><h1 className="text-2xl font-bold">Quản lý người dùng và phân quyền</h1>
    <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => { event.preventDefault(); const parsed = createStaffSchema.safeParse({ email, password, cinemaIds }); setValidationError(parsed.success ? '' : parsed.error.issues[0].message); if (parsed.success) create.mutate(parsed.data); }}>
      <h2 className="font-semibold">Tạo tài khoản Staff</h2>
      <Input label="Email" type="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
      <Input label="Mật khẩu ban đầu" type="password" required minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
      <fieldset><legend>Rạp được phân công</legend>{cinemas.data.map((cinema) => <label className="block" key={cinema.id}><input type="checkbox" checked={cinemaIds.includes(cinema.id)} onChange={(event) => setCinemaIds(event.target.checked ? [...cinemaIds, cinema.id] : cinemaIds.filter((id) => id !== cinema.id))} /> {cinema.name}</label>)}</fieldset>
      <Button disabled={create.isPending}>Tạo Staff</Button><p>Email sẽ nhận mã xác thực trước khi đăng nhập.</p>
      {validationError && <p role="alert">{validationError}</p>}
      {create.isError && <p role="alert">{create.error.message}</p>}{create.isSuccess && <p role="status">Đã tạo Staff và gửi mã xác thực.</p>}
    </form>
    {save.isError && <p role="alert">{save.error.message}</p>}{save.isSuccess && <p role="status">Đã lưu quyền.</p>}
    {users.data.data.length === 0 && <p>Không có người dùng trên trang này.</p>}
    {users.data.data.map((item) => <UserEditor key={`${item.id}:${item.role}:${item.cinemaIds.join(',')}`} user={item} cinemas={cinemas.data} currentUserId={user?.id} busy={save.isPending} onSave={(id, values) => save.mutate({ id, values })} />)}
    <div className="flex gap-3"><Button variant="secondary" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</Button><span>Trang {page}</span><Button variant="secondary" size="sm" disabled={page >= (users.data.pagination?.totalPages ?? 0)} onClick={() => setPage(page + 1)}>Trang sau</Button></div>
  </section>;
}
