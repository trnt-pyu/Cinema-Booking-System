import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Error display with an optional retry callback.
 */
export function ErrorState({
  title = 'Đã xảy ra lỗi',
  message = 'Không thể tải dữ liệu. Vui lòng thử lại.',
  onRetry,
  className,
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border border-red-200 bg-red-50 py-12 text-center',
        className
      )}
      role="alert"
    >
      <AlertTriangle className="h-10 w-10 text-red-500" />
      <div>
        <h3 className="text-sm font-semibold text-red-800">{title}</h3>
        <p className="mt-1 text-sm text-red-700">{message}</p>
      </div>
      {onRetry && (
        <Button variant="destructive" size="sm" onClick={onRetry} className="mt-2">
          Thử lại
        </Button>
      )}
    </div>
  );
}
