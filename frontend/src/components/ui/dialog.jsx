import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';

function Dialog({ open, onClose, children, className, ...props }) {
  const previousFocus = React.useRef(null);
  const focusAncestors = React.useRef([]);
  React.useLayoutEffect(() => {
    if (open) return undefined;
    const rememberFocus = (element) => {
      previousFocus.current = element;
      focusAncestors.current = [];
      for (let node = element?.parentElement; node; node = node.parentElement) focusAncestors.current.push(node);
    };
    const onFocus = (event) => rememberFocus(event.target);
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [open]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose?.(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <DialogPrimitive.Content
          {...props}
          onOpenAutoFocus={(event) => {
            if (!previousFocus.current) {
              previousFocus.current = document.activeElement;
              for (let node = document.activeElement?.parentElement; node; node = node.parentElement) focusAncestors.current.push(node);
            }
            props.onOpenAutoFocus?.(event);
          }}
          onEscapeKeyDown={(event) => { props.onEscapeKeyDown?.(event); if (!onClose) event.preventDefault(); }}
          onCloseAutoFocus={(event) => {
            props.onCloseAutoFocus?.(event);
            if (event.defaultPrevented) return;
            event.preventDefault();
            const target = previousFocus.current?.isConnected ? previousFocus.current : focusAncestors.current.find((node) => node.isConnected);
            if (target && typeof target.focus === 'function') {
              const hadTabIndex = target.hasAttribute('tabindex');
              if (!hadTabIndex && target !== previousFocus.current) target.setAttribute('tabindex', '-1');
              target.focus();
              if (!hadTabIndex && target !== previousFocus.current) target.removeAttribute('tabindex');
            }
          }}
          className={cn(
            'fixed inset-x-0 top-1/2 z-50 w-[calc(100%-2rem)] max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto -translate-y-1/2 rounded-xl border border-slate-200 bg-white p-6 shadow-xl',
            onClose && 'pr-12',
            className,
            'mx-auto',
          )}
        >
          {onClose && (
            <DialogPrimitive.Close
              className="absolute right-4 top-4 rounded-md p-1 text-slate-400 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          )}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function DialogHeader({ className, ...props }) {
  return <div className={cn('mb-4 flex flex-col space-y-1.5', className)} {...props} />;
}

function DialogTitle({ className, ...props }) {
  return <DialogPrimitive.Title className={cn('text-lg font-semibold leading-none tracking-tight', className)} {...props} />;
}

function DialogDescription({ className, ...props }) {
  return <DialogPrimitive.Description className={cn('text-sm text-slate-500', className)} {...props} />;
}

function DialogFooter({ className, ...props }) {
  return <div className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />;
}

export { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter };
