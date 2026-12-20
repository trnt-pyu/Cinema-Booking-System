import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button, buttonVariants } from './ui/button.jsx';
import { Input } from './ui/input.jsx';
import { Select } from './ui/select.jsx';
import { Form, FormActions, FormSection } from './ui/form.jsx';
import { LoadingState, Skeleton } from './common/LoadingState.jsx';
import { EmptyState } from './common/EmptyState.jsx';
import { ErrorState } from './common/ErrorState.jsx';

describe('shared design system', () => {
  it('exposes the documented button variants and sizes', () => {
    expect(buttonVariants({ variant: 'destructive', size: 'sm' })).toContain('bg-red-600');
    expect(buttonVariants({ variant: 'outline', size: 'lg' })).toContain('h-12');
  });

  it('renders labeled form controls with accessible validation state', () => {
    const markup = renderToStaticMarkup(
      <>
        <Input id="email" label="Email" error="Email không hợp lệ" />
        <Select id="role" label="Role" error="Role bắt buộc">
          <option value="customer">Customer</option>
        </Select>
      </>,
    );

    expect(markup).toContain('for="email"');
    expect(markup).toContain('aria-invalid="true"');
    expect(markup).toContain('Email không hợp lệ');
    expect(markup).toContain('for="role"');
    expect(markup).toContain('Role bắt buộc');
  });

  it('renders form layout with validation summary and actions', () => {
    const markup = renderToStaticMarkup(
      <Form error="Thông tin chưa hợp lệ" onSubmit={() => {}}>
        <FormSection title="Thông tin nhân viên" description="Bắt buộc nhập email">
          <Input id="form-email" name="email" label="Email" />
        </FormSection>
        <FormActions>
          <Button type="submit">Lưu</Button>
        </FormActions>
      </Form>,
    );

    expect(markup).toContain('noValidate');
    expect(markup).toContain('role="alert"');
    expect(markup).toContain('Thông tin chưa hợp lệ');
    expect(markup).toContain('<fieldset');
    expect(markup).toContain('Thông tin nhân viên');
    expect(markup).toContain('type="submit"');
  });

  it('renders loading, empty, and error states with their semantic roles', () => {
    const markup = renderToStaticMarkup(
      <>
        <LoadingState message="Đang tải rạp..." />
        <Skeleton className="h-4" />
        <EmptyState title="Chưa có rạp" />
        <ErrorState message="Không tải được rạp" />
        <Button type="submit">Lưu</Button>
      </>,
    );

    expect(markup).toContain('role="status"');
    expect(markup).toContain('Đang tải rạp...');
    expect(markup).toContain('py-12 text-slate-600');
    expect(markup).toContain('animate-pulse');
    expect(markup).toContain('Chưa có rạp');
    expect(markup).toContain('role="alert"');
    expect(markup).toContain('Không tải được rạp');
    expect(markup).toContain('type="submit"');
  });
});
