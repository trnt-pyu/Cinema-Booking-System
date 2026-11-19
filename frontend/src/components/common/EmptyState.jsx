import { InboxIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Empty data placeholder with icon and customizable message.
 */
export function EmptyState({
  icon: Icon = InboxIcon,
  title = 'Không có dữ liệu',
  description = 'Chưa có dữ liệu nào để hiển thị.',
  action,
  className,
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 py-16 text-center',
        className
      )}
    >
      <Icon className="h-10 w-10 text-slate-400" />
      <div>
        <h3 className="text-sm font-medium text-slate-900">{title}</h3>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
