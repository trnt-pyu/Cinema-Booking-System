import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthProvider.jsx';
import { request } from '../auth/auth.api.js';
import { allCinemas } from '../cinema/cinema.api.js';

function UserEditor({ user, cinemas, currentUserId, onSave, busy }) {
  const [role, setRole] = useState(user.role);
  const [cinemaIds, setCinemaIds] = useState(user.cinemaIds);
  const scoped = role === 'staff' || role === 'manager';
  return <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => { event.preventDefault(); onSave(user.id, { role, cinemaIds: scoped ? cinemaIds : [] }); }}>
    <h2 className="font-semibold">{user.email}</h2>
    <label className="block">Vai trò{' '}<select value={role} onChange={(event) => setRole(event.target.value)} className="rounded border p-1">
      <option value="customer">Customer</option><option value="staff">Staff</option><option value="manager">Manager</option><option value="admin">Admin</option>
    </select></label>
    {scoped && <fieldset><legend>Rạp được phân công</legend>{cinemas.map((cinema) => <label className="block" key={cinema.id}>
      <input type="checkbox" checked={cinemaIds.includes(cinema.id)} onChange={(event) => setCinemaIds(event.target.checked ? [...cinemaIds, cinema.id] : cinemaIds.filter((id) => id !== cinema.id))} /> {cinema.name}
    </label>)}</fieldset>}
    <button className="rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-50" disabled={busy || currentUserId === user.id}>Lưu quyền</button>
    {currentUserId === user.id && <p>Không thể tự thay đổi quyền của mình.</p>}
  </form>;
}

export function AdminUsersPage() {
  const { token, user } = useAuth();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const users = useQuery({ queryKey: ['admin-users', page], queryFn: () => request(`/admin/users?page=${page}`, { token }) });
  const cinemas = useQuery({ queryKey: ['admin-users-cinemas'], queryFn: allCinemas });
  const save = useMutation({ mutationFn: ({ id, values }) => request(`/admin/users/${id}`, { method: 'PUT', token, body: values }), onSuccess: () => client.invalidateQueries({ queryKey: ['admin-users'] }) });
  if (users.isLoading || cinemas.isLoading) return <p>Đang tải…</p>;
  if (users.isError || cinemas.isError) return <p role="alert">Không thể tải danh sách: {(users.error || cinemas.error).message}</p>;
  return <main className="space-y-4"><h1 className="text-2xl font-bold">Quản lý người dùng và phân quyền</h1>
    {save.isError && <p role="alert">{save.error.message}</p>}{save.isSuccess && <p role="status">Đã lưu quyền.</p>}
    {users.data.length === 0 && <p>Không có người dùng trên trang này.</p>}
    {users.data.map((item) => <UserEditor key={`${item.id}:${item.role}:${item.cinemaIds.join(',')}`} user={item} cinemas={cinemas.data} currentUserId={user.id} busy={save.isPending} onSave={(id, values) => save.mutate({ id, values })} />)}
    <div className="flex gap-3"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</button><span>Trang {page}</span><button disabled={users.data.length < 50} onClick={() => setPage(page + 1)}>Trang sau</button></div>
  </main>;
}
