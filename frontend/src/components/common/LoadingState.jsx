import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Loading state indicator with spinner and optional message.
 */
export function LoadingState({ className, message = 'Đang tải dữ liệu...' }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 py-12 text-slate-500',
        className
      )}
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-8 w-8 animate-spin text-brand" />
      <p className="text-sm">{message}</p>
    </div>
  );
}

/**
 * Skeleton placeholder line for loading states.
 */
export function Skeleton({ className }) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-md bg-slate-200',
        className
      )}
    />
  );
}
