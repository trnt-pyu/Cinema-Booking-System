import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { LoadingState } from '@/components/common/LoadingState';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cinemaApi } from './cinema.api.js';

const limit = 10;

export function CinemaListPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q')?.trim() || '';
  const pageParam = params.get('page') || '';
  const parsedPage = Number(pageParam);
  const page = /^\d+$/.test(pageParam) && Number.isSafeInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const { data, error, isPending, isError, refetch } = useQuery({
    queryKey: ['cinemas', 'public', { page, limit, q }],
    queryFn: () => cinemaApi.cinemas(page, { limit, q }),
  });

  function updateSearch(keyword, nextPage = 1) {
    const next = new URLSearchParams(params);
    if (keyword) next.set('q', keyword);
    else next.delete('q');
    if (nextPage > 1) next.set('page', String(nextPage));
    else next.delete('page');
    setParams(next);
  }

  function submitSearch(event) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('q');
    const keyword = input.value.trim();
    input.value = keyword;
    updateSearch(keyword);
  }

  const clearSearch = () => updateSearch('');
  const pagination = data?.pagination;

  function renderResults() {
    if (isPending) return <LoadingState message="Đang tải danh sách cụm rạp..." />;
    if (isError) return <ErrorState message={error.message} onRetry={() => refetch()} />;
    if (data.data.length === 0) {
      if (q) {
        return (
          <EmptyState title="Không tìm thấy cụm rạp phù hợp" description="Thử một tên hoặc địa chỉ khác."
            action={<Button onClick={clearSearch}>Xóa từ khóa</Button>} />
        );
      }
      if (page > 1 && pagination.total > 0) {
        return (
          <EmptyState title="Trang này không có cụm rạp" description="Quay về trang đầu để xem danh sách."
            action={<Button onClick={() => updateSearch('')}>Về trang đầu</Button>} />
        );
      }
      return <EmptyState title="Chưa có cụm rạp nào" description="Vui lòng quay lại sau." />;
    }
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.data.map(({ id, name, address }) => (
          <Card key={id} className="flex min-w-0 flex-col items-start gap-3 p-5 break-words">
            <h2 className="w-full text-lg font-semibold text-slate-900">{name}</h2>
            <p className="w-full flex-1 text-sm text-slate-600">{address ?? 'Chưa cập nhật địa chỉ'}</p>
            <Link to={`/movies?cinemaId=${id}`} className={buttonVariants({ variant: 'outline' })}>
              Xem phim tại rạp
            </Link>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <section className="min-w-0 space-y-6 py-8">
      <h1 className="text-3xl font-bold text-slate-900">Cụm rạp</h1>
      <form role="search" onSubmit={submitSearch} className="max-w-xl space-y-2">
        <Input key={q} name="q" defaultValue={q} label="Tìm theo tên hoặc địa chỉ" />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit">Tìm kiếm</Button>
          {q && <Button type="button" variant="secondary" onClick={clearSearch}>Xóa từ khóa</Button>}
        </div>
      </form>
      {renderResults()}
      {!isError && pagination?.totalPages > 1 && (
        <nav aria-label="Phân trang cụm rạp" className="flex flex-wrap items-center justify-center gap-3">
          <Button variant="secondary" disabled={pagination.page <= 1} onClick={() => updateSearch(q, pagination.page - 1)}>Trước</Button>
          <span className="text-sm text-slate-600">Trang {pagination.page} / {pagination.totalPages}</span>
          <Button variant="secondary" disabled={pagination.page >= pagination.totalPages} onClick={() => updateSearch(q, pagination.page + 1)}>Sau</Button>
        </nav>
      )}
    </section>
  );
}
