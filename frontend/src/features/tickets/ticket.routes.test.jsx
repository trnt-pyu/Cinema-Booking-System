// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient } from '@tanstack/react-query';

import { AppProviders } from '../../app/AppProviders.jsx';
import { ProtectedRoute } from '../auth/ProtectedRoute.jsx';
import { TicketLookupPage } from './TicketLookupPage.jsx';
import { TicketDetailPage } from './TicketDetailPage.jsx';

afterEach(() => {
  cleanup();
});

function renderWithAppProviders(children, path = '/tickets') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        {children}
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('D-06 Ticket routes: provider regression', () => {
  it('renders ticket lookup with shared app providers', () => {
    const { container } = renderWithAppProviders(
      <TicketLookupPage />,
    );

    expect(
      screen.getByText('Tra cứu vé điện tử'),
    ).toBeTruthy();

    expect(
      container.querySelector('#ticket-reference'),
    ).toBeTruthy();

    expect(
      container.querySelector('#ticket-email'),
    ).toBeTruthy();
  });

  it('redirects unverified ticket detail to ticket lookup', async () => {
    renderWithAppProviders(
      <Routes>
        <Route
          path="/tickets"
          element={<TicketLookupPage />}
        />

        <Route
          path="/tickets/detail"
          element={<TicketDetailPage />}
        />
      </Routes>,
      '/tickets/detail',
    );

    expect(
      await screen.findByText('Tra cứu vé điện tử'),
    ).toBeTruthy();
  });

  it('preserves authentication context for protected routes', async () => {
    renderWithAppProviders(
      <Routes>
        <Route
          path="/login"
          element={<h1>Đăng nhập</h1>}
        />

        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <p>Protected profile</p>
            </ProtectedRoute>
          }
        />
      </Routes>,
      '/profile',
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Đăng nhập',
      }),
    ).toBeTruthy();

    expect(
      screen.queryByText('Protected profile'),
    ).toBeNull();
  });
});