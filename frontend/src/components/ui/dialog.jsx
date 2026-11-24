import * as React from 'react';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';

const DialogContext = React.createContext({
  titleId: undefined,
});

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute('disabled') &&
      !el.hasAttribute('hidden') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      !(typeof el.closest === 'function' && el.closest('[aria-hidden="true"]'))
  );
}

function focusInitialDialogElement(dialogEl) {
  if (!dialogEl) return null;
  const focusables = getFocusableElements(dialogEl);
  const target = focusables[0] ?? dialogEl;
  target.focus?.();
  return target;
}

function restoreDialogFocus(previousEl) {
  if (previousEl && typeof previousEl.focus === 'function' && previousEl.isConnected !== false) {
    previousEl.focus();
    return true;
  }
  return false;
}

function handleDialogKeyDown(
  e,
  dialogEl,
  onClose,
  activeElement = typeof document !== 'undefined' ? document.activeElement : null
) {
  if (e.key === 'Escape') {
    if (onClose) {
      e.preventDefault?.();
      onClose();
    }
    return;
  }

  if (e.key === 'Tab') {
    if (!dialogEl) return;
    const focusables = getFocusableElements(dialogEl);
    if (focusables.length === 0) {
      e.preventDefault?.();
      dialogEl.focus?.();
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const inside =
      typeof dialogEl.contains === 'function'
        ? dialogEl.contains(activeElement)
        : activeElement === dialogEl || focusables.includes(activeElement);

    if (e.shiftKey) {
      if (!inside || activeElement === dialogEl || activeElement === first) {
        e.preventDefault?.();
        last.focus?.();
      }
    } else if (!inside || activeElement === last) {
      e.preventDefault?.();
      first.focus?.();
    }
  }
}

/**
 * Dialog (Modal) component.
 * Controlled via `open` and `onClose` props.
 * Supports Escape close, initial focus, focus trap (Tab/Shift+Tab),
 * focus restoration on close, and automatic `aria-labelledby` linking.
 */
function Dialog({
  open,
  onClose,
  children,
  className,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-label': ariaLabel,
  ...props
}) {
  const generatedTitleId = React.useId();
  const titleId = ariaLabelledBy ?? (ariaLabel ? undefined : generatedTitleId);

  const dialogRef = React.useRef(null);
  const previousFocusRef = React.useRef(null);

  // Initial focus + focus restoration on close/unmount
  React.useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      typeof document !== 'undefined' && document.activeElement
        ? document.activeElement
        : null;

    focusInitialDialogElement(dialogRef.current);

    return () => {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      restoreDialogFocus(prev);
    };
  }, [open]);

  // Escape to close + Tab/Shift+Tab focus trap
  React.useEffect(() => {
    if (!open) return;

    const handler = (e) => {
      handleDialogKeyDown(e, dialogRef.current, onClose);
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);

  const contextValue = React.useMemo(() => ({ titleId }), [titleId]);

  if (!open) return null;

  return (
    <DialogContext.Provider value={contextValue}>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        {/* Overlay */}
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm"
          onClick={onClose}
          aria-hidden="true"
        />
        {/* Content */}
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          aria-labelledby={titleId}
          aria-describedby={ariaDescribedBy}
          tabIndex={-1}
          className={cn(
            'relative z-50 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xl focus:outline-none',
            className
          )}
          {...props}
        >
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="absolute right-4 top-4 rounded-md p-1 text-slate-400 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {children}
        </div>
      </div>
    </DialogContext.Provider>
  );
}

function DialogHeader({ className, ...props }) {
  return (
    <div className={cn('mb-4 flex flex-col space-y-1.5', className)} {...props} />
  );
}

function DialogTitle({ className, id, ...props }) {
  const { titleId } = React.useContext(DialogContext);
  return (
    <h2
      id={id ?? titleId}
      className={cn('text-lg font-semibold leading-none tracking-tight', className)}
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }) {
  return (
    <p
      className={cn('text-sm text-slate-500', className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }) {
  return (
    <div
      className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  getFocusableElements,
  focusInitialDialogElement,
  restoreDialogFocus,
  handleDialogKeyDown,
};
