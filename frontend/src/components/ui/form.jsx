import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Form wrapper that standardizes spacing, validation summary and action layout.
 * Native validation is disabled so each form can render its own error messages.
 */
const Form = React.forwardRef(
  ({ className, error, actions, children, ...props }, ref) => (
    <form ref={ref} noValidate className={cn('space-y-5', className)} {...props}>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {error}
        </div>
      )}
      <div className="space-y-4">{children}</div>
      {actions && (
        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
          {actions}
        </div>
      )}
    </form>
  )
);
Form.displayName = 'Form';

function FormSection({ title, description, className, children }) {
  return (
    <fieldset className={cn('space-y-4 rounded-xl border border-slate-200 p-4', className)}>
      {title && (
        <legend className="px-1 text-sm font-semibold text-slate-900">{title}</legend>
      )}
      {description && <p className="text-xs text-slate-500">{description}</p>}
      {children}
    </fieldset>
  );
}

function FormActions({ className, ...props }) {
  return (
    <div
      className={cn(
        'flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end',
        className
      )}
      {...props}
    />
  );
}

export { Form, FormSection, FormActions };
