// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AdminCombosPage } from './AdminCombosPage.jsx';

const authFixture = vi.hoisted(() => ({
  token: 'admin-jwt-token',
  user: { id: 'admin-1', role: 'admin', email: 'admin@example.test' },
}));

vi.mock('../auth/AuthProvider.jsx', () => ({
  useAuth: () => ({
    token: authFixture.token,
    user: authFixture.user,
  }),
}));

function renderCombosPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/admin/combos']}>
        <Routes>
          <Route path="/admin/combos" element={<AdminCombosPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AdminCombosPage', () => {
  it('renders loading, combo list, creates, updates, toggles active, and handles 409 RESOURCE_IN_USE on delete', async () => {
    const combos = [
      {
        productId: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
        name: 'Combo bắp nước đơn',
        priceVnd: 79000,
        imageUrl: null,
        description: '1 bắp vừa + 1 nước ngọt',
        isActive: true,
        usedInBookings: 0,
      },
      {
        productId: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
        name: 'Combo bắp nước đôi',
        priceVnd: 129000,
        imageUrl: 'https://cdn.example.com/duo.png',
        description: '1 bắp lớn + 2 nước ngọt',
        isActive: true,
        usedInBookings: 3,
      },
    ];

    const fetchMock = vi.fn(async (url, init = {}) => {
      const target = String(url);
      const method = (init.method || 'GET').toUpperCase();

      if (target.includes('/admin/products') && method === 'GET') {
        const parsed = new URL(target, 'http://localhost');
        const q = parsed.searchParams.get('q') || '';
        const isActive = parsed.searchParams.get('isActive');
        let list = [...combos];
        if (q) list = list.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
        if (isActive === 'true') list = list.filter((c) => c.isActive);
        if (isActive === 'false') list = list.filter((c) => !c.isActive);
        return {
          ok: true,
          json: async () => ({
            data: list,
            pagination: { page: 1, limit: 20, total: list.length, totalPages: list.length ? 1 : 0 },
          }),
        };
      }

      if (target.endsWith('/admin/products') && method === 'POST') {
        const body = JSON.parse(init.body);
        const created = {
          productId: 'ffffffff-ffff-4fff-8fff-fffffffffff3',
          ...body,
          usedInBookings: 0,
        };
        combos.unshift(created);
        return { ok: true, status: 201, json: async () => ({ data: created }) };
      }

      if (target.includes('/admin/products/') && method === 'PATCH') {
        const id = target.split('/').pop();
        const body = JSON.parse(init.body);
        const idx = combos.findIndex((c) => c.productId === id);
        combos[idx] = { ...combos[idx], ...body };
        return { ok: true, json: async () => ({ data: combos[idx] }) };
      }

      if (target.includes('/admin/products/') && method === 'DELETE') {
        const id = target.split('/').pop();
        const item = combos.find((c) => c.productId === id);
        if (item?.usedInBookings > 0) {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              error: {
                code: 'RESOURCE_IN_USE',
                message: 'Combo đã phát sinh đơn đặt vé, không thể xóa. Hãy tạm ngừng bán thay thế.',
              },
            }),
          };
        }
        const idx = combos.findIndex((c) => c.productId === id);
        if (idx >= 0) combos.splice(idx, 1);
        return { ok: true, json: async () => ({ data: { productId: id, deleted: true } }) };
      }

      return { ok: false, status: 404, json: async () => ({ error: { message: 'Not found' } }) };
    });

    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderCombosPage();

    expect(await screen.findByText('Combo bắp nước đơn')).toBeTruthy();
    expect(screen.getByText('Combo bắp nước đôi')).toBeTruthy();

    // Create combo
    await user.click(screen.getByRole('button', { name: /\+ Thêm Combo Mới/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Tên combo/i), 'Combo Caramel');
    const priceInput = within(dialog).getByLabelText(/Giá bán/i);
    await user.clear(priceInput);
    await user.type(priceInput, '99000');
    await user.type(within(dialog).getByLabelText(/Mô tả/i), 'Bắp vị caramel + nước');
    await user.click(within(dialog).getByRole('button', { name: /Lưu Combo/i }));

    expect(await screen.findByText('Combo Caramel')).toBeTruthy();

    // Delete used combo shows 409 error
    const duoRow = screen.getByText('Combo bắp nước đôi').closest('tr');
    await user.click(within(duoRow).getByRole('button', { name: 'Xóa' }));
    const confirmDialog = await screen.findByRole('dialog');
    await user.click(within(confirmDialog).getByRole('button', { name: /Xác nhận xóa/i }));
    expect(await screen.findByText(/Combo đã phát sinh đơn đặt vé/i)).toBeTruthy();

    // Toggle active
    await user.click(within(duoRow).getByRole('button', { name: /Tạm ngưng/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/admin/products/ffffffff-ffff-4fff-8fff-fffffffffff2',
        expect.objectContaining({
          method: 'PATCH',
          headers: expect.objectContaining({ Authorization: 'Bearer admin-jwt-token' }),
        }),
      );
    });
  });

  it('shows error state with retry button when API fails', async () => {
    let fail = true;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (fail) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ error: { message: 'Lỗi máy chủ.' } }),
        };
      }
      return {
        ok: true,
        json: async () => ({ data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
      };
    }));

    const user = userEvent.setup();
    renderCombosPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(/Chưa có combo nào/i)).toBeTruthy();
  });

  it('renders documented Badge styling for active combos and displays server errors inside the modal', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url, init = {}) => {
      const method = (init.method || 'GET').toUpperCase();
      if (method === 'GET') {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                productId: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
                name: 'Combo Đơn',
                priceVnd: 79000,
                imageUrl: null,
                description: null,
                isActive: true,
                usedInBookings: 0,
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
        };
      }
      return {
        ok: false,
        status: 400,
        json: async () => ({ error: { code: 'VALIDATION_ERROR', message: 'Tên combo không hợp lệ từ server.' } }),
      };
    }));

    const user = userEvent.setup();
    renderCombosPage();

    const activeBadge = await screen.findByText('Đang bán', { selector: 'div' });
    expect(activeBadge.className).toContain('bg-emerald-50');
    expect(activeBadge.className).toContain('text-emerald-800');

    await user.click(screen.getByRole('button', { name: /\+ Thêm Combo Mới/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Tên combo/i), 'Combo Lỗi');
    await user.click(within(dialog).getByRole('button', { name: /Lưu Combo/i }));

    const modalAlert = await within(dialog).findByRole('alert');
    expect(modalAlert.textContent).toContain('Tên combo không hợp lệ từ server.');
  });

  it('rejects whitespace-only priceVnd, >500-char imageUrl, and ignores non-http or empty imageUrl in table', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [
          {
            productId: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
            name: 'Combo Safe Img',
            priceVnd: 59000,
            imageUrl: 'javascript:alert(1)',
            description: null,
            isActive: true,
            usedInBookings: 0,
          },
          {
            productId: 'ffffffff-ffff-4fff-8fff-fffffffffff3',
            name: 'Combo No Img',
            priceVnd: 69000,
            imageUrl: null,
            description: null,
            isActive: true,
            usedInBookings: 0,
          },
          {
            productId: 'ffffffff-ffff-4fff-8fff-fffffffffff4',
            name: 'Combo Empty Img',
            priceVnd: 79000,
            imageUrl: '',
            description: null,
            isActive: true,
            usedInBookings: 0,
          },
          {
            productId: 'ffffffff-ffff-4fff-8fff-fffffffffff5',
            name: 'Combo Valid Img',
            priceVnd: 89000,
            imageUrl: 'https://cdn.example.com/valid.png',
            description: null,
            isActive: true,
            usedInBookings: 0,
          },
        ],
        pagination: { page: 1, limit: 20, total: 4, totalPages: 1 },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    renderCombosPage();

    expect(await screen.findByText('Combo Safe Img')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Combo Safe Img' })).toBeNull();
    expect(screen.queryByRole('img', { name: 'Combo No Img' })).toBeNull();
    expect(screen.queryByRole('img', { name: 'Combo Empty Img' })).toBeNull();
    expect(within(screen.getByText('Combo No Img').closest('tr')).getByText('🍿')).toBeTruthy();
    expect(within(screen.getByText('Combo Empty Img').closest('tr')).getByText('🍿')).toBeTruthy();
    const validImg = screen.getByRole('img', { name: 'Combo Valid Img' });
    expect(validImg.getAttribute('src')).toBe('https://cdn.example.com/valid.png');

    await user.click(screen.getByRole('button', { name: /\+ Thêm Combo Mới/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Tên combo/i), 'Combo Test');
    const priceInput = within(dialog).getByLabelText(/Giá bán/i);
    await user.clear(priceInput);
    await user.type(priceInput, '   ');
    fireEvent.change(within(dialog).getByLabelText(/URL hình ảnh/i), {
      target: { value: `https://example.com/${'a'.repeat(500)}` },
    });
    await user.click(within(dialog).getByRole('button', { name: /Lưu Combo/i }));

    expect(within(dialog).getByText('Giá bán phải là số nguyên không âm')).toBeTruthy();
    expect(within(dialog).getByText('URL hình ảnh tối đa 500 ký tự')).toBeTruthy();
  });

  it('edits an existing combo via PATCH and filters list by search query and active status', async () => {
    const combos = [
      {
        productId: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
        name: 'Combo Đơn',
        priceVnd: 79000,
        imageUrl: null,
        description: 'Mô tả cũ',
        isActive: true,
        usedInBookings: 0,
      },
      {
        productId: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
        name: 'Combo Tạm Ngưng',
        priceVnd: 99000,
        imageUrl: null,
        description: null,
        isActive: false,
        usedInBookings: 0,
      },
    ];

    const fetchMock = vi.fn(async (url, init = {}) => {
      const target = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (target.includes('/admin/products') && method === 'GET') {
        const parsed = new URL(target, 'http://localhost');
        const q = parsed.searchParams.get('q') || '';
        const isActive = parsed.searchParams.get('isActive');
        let list = [...combos];
        if (q) list = list.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
        if (isActive === 'true') list = list.filter((c) => c.isActive);
        if (isActive === 'false') list = list.filter((c) => !c.isActive);
        return {
          ok: true,
          json: async () => ({
            data: list,
            pagination: { page: 1, limit: 20, total: list.length, totalPages: list.length ? 1 : 0 },
          }),
        };
      }
      if (target.includes('/admin/products/') && method === 'PATCH') {
        const id = target.split('/').pop();
        const body = JSON.parse(init.body);
        const idx = combos.findIndex((c) => c.productId === id);
        combos[idx] = { ...combos[idx], ...body };
        return { ok: true, json: async () => ({ data: combos[idx] }) };
      }
      return { ok: false, status: 404, json: async () => ({ error: { message: 'Not found' } }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    renderCombosPage();

    const firstRow = (await screen.findByText('Combo Đơn')).closest('tr');
    await user.click(within(firstRow).getByRole('button', { name: 'Sửa' }));
    const dialog = await screen.findByRole('dialog');
    const nameInput = within(dialog).getByLabelText(/Tên combo/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Combo Đơn Premium');
    const priceInput = within(dialog).getByLabelText(/Giá bán/i);
    await user.clear(priceInput);
    await user.type(priceInput, '89000');
    await user.click(within(dialog).getByRole('button', { name: /Lưu Combo/i }));

    expect(await screen.findByText('Combo Đơn Premium')).toBeTruthy();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/admin/products/ffffffff-ffff-4fff-8fff-fffffffffff1',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"priceVnd":89000'),
        }),
      );
    });

    await user.selectOptions(screen.getByLabelText('Trạng thái bán'), 'false');
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('isActive=false'))).toBe(true);
    });
    expect(screen.getByText('Combo Tạm Ngưng')).toBeTruthy();
    expect(screen.queryByText('Combo Đơn Premium')).toBeNull();

    await user.type(screen.getByLabelText('Tìm kiếm combo'), 'Tạm');
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('q=T%E1%BA%A1m') && String(u).includes('isActive=false'))).toBe(true);
    });
  });

  it('invalidates Checkout booking-products query cache when creating or updating a combo', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    vi.stubGlobal('fetch', vi.fn(async (_url, init = {}) => {
      const method = (init.method || 'GET').toUpperCase();
      if (method === 'POST') {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            data: {
              productId: 'ffffffff-ffff-4fff-8fff-fffffffffff9',
              name: 'Combo Mới',
              priceVnd: 65000,
              isActive: true,
              usedInBookings: 0,
            },
          }),
        };
      }
      return { ok: true, json: async () => ({ data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } }) };
    }));

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/combos']}>
          <Routes>
            <Route path="/admin/combos" element={<AdminCombosPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByText(/Chưa có combo nào/i);
    await user.click(screen.getByRole('button', { name: /\+ Thêm Combo Mới/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Tên combo/i), 'Combo Mới');
    const priceInput = within(dialog).getByLabelText(/Giá bán/i);
    await user.clear(priceInput);
    await user.type(priceInput, '65000');
    await user.click(within(dialog).getByRole('button', { name: /Lưu Combo/i }));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['booking-products'] });
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['products'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['admin-products'] });
  });
});
